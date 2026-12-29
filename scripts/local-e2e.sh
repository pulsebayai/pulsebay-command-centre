#!/usr/bin/env bash
# 00c FR-8: the whole e2e suite on the workstation in one command (`cd web && npm run test:e2e:local`).
#
# It starts a throwaway local Supabase stack from a scratch copy of supabase/ that leaves out
# supabase/.temp (which pins dev's service versions), builds the app against it, runs
# `npm run test:e2e` with E2E_TARGET=local (extra arguments pass through to Playwright), then
# stops only that stack (by --workdir) and removes the scratch copy. supabase/.temp is only
# ever read: its checksums are printed before and after, and the run fails if they differ.
#
# Refuses to start unless Docker answers, the Supabase CLI is 3.5.0, no
# supabase_*_pulsebay-command-centre container is running (Sankar's own stack is never touched),
# and no container (running or stopped) or volume named supabase_*_pulsebay-cc-local-e2e exists
# (another run in progress, or a crashed run's leftovers: the script never removes them itself).
# In the scratch copy only, config.toml's project_id becomes pulsebay-cc-local-e2e, so every
# container and volume this script creates, and the trap's stop --no-backup removes, carries that
# name and never a pulsebay-command-centre one. The repo's supabase/config.toml is never written.
# The trap runs stop --no-backup only once 4a has passed (the copy is renamed); if the copy or the
# rename fails, it only removes the scratch folder. Removing the scratch folder and comparing the
# supabase/.temp checksums happen on every exit.
# Keys are read from `supabase status -o json` and never printed; only variable names are.
# `supabase start` prints keys too, so its output goes to a scratch log, shown only (masked) if it fails.
# It leaves a local-stack build in web/dist; `npm run build` restores a dev build.
set -euo pipefail

root=$(cd "$(dirname "$0")/.." && pwd)
scratch_project=pulsebay-cc-local-e2e
temp_dir="$root/supabase/.temp"
scratch=""
built=0
renamed=0
before_sums=""

refuse() {
  echo "local-e2e: $1" >&2
  exit 1
}

# Checksums of every file under supabase/.temp, or "absent".
temp_sums() {
  local sums=""
  if [ -d "$temp_dir" ]; then
    sums=$(find "$temp_dir" -type f -print0 | sort -z | xargs -0 -r sha256sum)
  fi
  if [ -z "$sums" ]; then
    echo "absent"
  else
    printf '%s\n' "$sums"
  fi
}

# One field of the stack's status JSON (read from stdin), printed only into a variable.
json_field() {
  node -e '
    let s = "";
    process.stdin.on("data", (d) => { s += d; });
    process.stdin.on("end", () => {
      const v = JSON.parse(s)[process.argv[1]];
      if (typeof v !== "string" || v === "") process.exit(1);
      process.stdout.write(v);
    });
  ' "$1"
}

# stdin to stdout with every key, secret, token or password value masked: JSON fields named
# *KEY*, *SECRET*, *TOKEN* or *PASSWORD*, any line whose label names one (the rest of the line after
# its first ":" or table bar), JWT-shaped and sb_ tokens, and passwords in URLs. Prints nothing if
# it fails.
mask_secrets() {
  node -e '
    let s = "";
    process.stdin.on("data", (d) => { s += d; });
    process.stdin.on("end", () => {
      const M = "<masked>";
      const label = /key|secret|token|password|jwt/i;
      const out = s.split("\n").map((line) => {
        let l = line.replace(/("[A-Za-z0-9_]*(?:KEY|SECRET|TOKEN|PASSWORD|JWT)[A-Za-z0-9_]*"\s*:\s*)"(?:[^"\\]|\\.)*"/gi, `$1"${M}"`);
        l = l.replace(/eyJ[A-Za-z0-9_-]*\.[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]*)?/g, M);
        l = l.replace(/sb_[A-Za-z]+_[A-Za-z0-9_-]+/g, M);
        l = l.replace(/(:\/\/[^:\/\s@"]+:)[^@\s"\/]+@/g, `$1${M}@`);
        if (!l.includes("{") && label.test(l)) {
          const m = l.match(/^(.*?(?:key|secret|token|password|jwt)[^:│|]*[:│|]\s*)\S.*$/i);
          if (m) l = m[1] + M;
        }
        return l;
      });
      process.stdout.write(out.join("\n"));
    });
  '
}

cleanup() {
  local rc=$?
  trap - EXIT INT TERM
  set +e
  if [ -n "$scratch" ]; then
    # Only a copy that 4a renamed is ever stopped: before that it may still carry this repo's name.
    if [ "$renamed" = 1 ]; then
      echo "local-e2e: stopping the scratch stack"
      supabase --workdir "$scratch" stop --no-backup || true
    fi
    rm -rf "$scratch"
  fi
  local after_sums
  after_sums=$(temp_sums)
  echo "supabase/.temp checksums after:"
  printf '%s\n' "$after_sums"
  if [ "$after_sums" != "$before_sums" ]; then
    echo "local-e2e: supabase/.temp checksums differ between before and after: something wrote to it. Check supabase/.temp before using the dev link." >&2
    rc=1
  fi
  if [ "$built" = 1 ]; then
    echo "local-e2e: web/dist now holds a local-stack build; run 'npm run build' in web/ to restore a dev build."
  fi
  exit "$rc"
}

# 1. Docker and the CLI version.
docker info >/dev/null 2>&1 || refuse "Docker is not answering (docker info failed). Start Docker and try again."
# From a neutral folder: run inside the repo, the CLI writes supabase/.temp/cli-latest.
cli_version=$( (cd / && supabase --version 2>/dev/null) | head -n 1 | tr -d '[:space:]' || true)
[ "$cli_version" = "3.5.0" ] || refuse "the Supabase CLI is ${cli_version:-missing}, expected 3.5.0."

# 2. Never touch a stack that is already running under this project's name.
running=$(docker ps --format '{{.Names}}' 2>/dev/null | grep -E '^supabase_.*_pulsebay-command-centre$' || true)
if [ -n "$running" ]; then
  refuse "a local Supabase stack for this project is already running ($(echo "$running" | head -n 1)). Stop it first; this script will not touch it."
fi

# 2(b). Never reuse or remove a scratch stack that already exists: another run may be using it, or
# a crashed run left it. Containers (running or stopped) are named before volumes.
scratch_names=$( {
  docker ps -a --format '{{.Names}}' 2>/dev/null | grep -E "^supabase_.*_${scratch_project}\$" || true
  docker volume ls --format '{{.Name}}' 2>/dev/null | grep -E "^supabase_.*_${scratch_project}\$" || true
} )
if [ -n "$scratch_names" ]; then
  refuse "a scratch stack named ${scratch_project} already exists ($(echo "$scratch_names" | head -n 1)). Another local-e2e run may be in progress; if none is, remove the leftovers with: docker ps -a --format '{{.Names}}' | grep -E '^supabase_.*_${scratch_project}\$' | xargs -r docker rm -f; docker volume ls --format '{{.Name}}' | grep -E '^supabase_.*_${scratch_project}\$' | xargs -r docker volume rm"
fi

# 3. supabase/.temp checksums before.
before_sums=$(temp_sums)
echo "supabase/.temp checksums before:"
printf '%s\n' "$before_sums"

# 4 and 5. Scratch copy of supabase/ without .temp; clean up on any exit.
scratch=$(mktemp -d)
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
tar -C "$root" --exclude=.temp -cf - supabase | tar -C "$scratch" -xf -

# 4a. In the scratch copy only, rename the project so the scratch stack's containers and volumes
# never share names with this repo's own stacks; every other line stays byte-identical.
scratch_config="$scratch/supabase/config.toml"
sed -i "s/^project_id[[:space:]]*=.*\$/project_id = \"${scratch_project}\"/" "$scratch_config"
id_lines=$(grep -E '^project_id' "$scratch_config" || true)
# On failure the scratch copy may still carry this repo's project name, so it is removed and
# forgotten first: the trap must not run stop --no-backup under that name.
if [ "$id_lines" != "project_id = \"${scratch_project}\"" ]; then
  rm -rf "$scratch"
  scratch=""
  refuse "could not set project_id in the scratch config.toml."
fi
# From here on the trap may stop the scratch stack: the copy carries only the scratch name.
renamed=1

# 5a. Made-up settings for the files function (16). They point it at the stand-in for Amazon S3 that
# Playwright starts; the function's code accepts such an address only for localhost.
if [ -d "$scratch/supabase/functions/files" ]; then
  cp "$root/tests/tools/fixtures/files.env" "$scratch/supabase/functions/.env"
fi

# 6. Start the stack (CI's list; Mailpit kept) and reset the database. start prints the stack's
# status, keys included, so its output goes to a file in the scratch folder: nothing of it is
# shown on success, and on failure it is shown with every key and secret value masked.
start_log="$scratch/start.log"
start_rc=0
echo "local-e2e: starting the scratch stack"
supabase --workdir "$scratch" start -x studio,imgproxy,storage-api,realtime,logflare,vector,supavisor,postgres-meta >"$start_log" 2>&1 || start_rc=$?
if [ "$start_rc" != 0 ]; then
  echo "local-e2e: supabase start failed (exit $start_rc). Its output, with key and secret values masked:" >&2
  mask_secrets <"$start_log" >&2 || echo "local-e2e: (the output could not be masked, so it is not shown)" >&2
  exit 1
fi
rm -f "$start_log"
supabase --workdir "$scratch" db reset --local

# 7. URL and keys from the stack's status (never printed).
status_json=$(supabase --workdir "$scratch" status -o json 2>/dev/null)
api_url=$(printf '%s' "$status_json" | json_field API_URL) || refuse "supabase status -o json has no API_URL."
publishable_key=$(printf '%s' "$status_json" | json_field PUBLISHABLE_KEY) || refuse "supabase status -o json has no PUBLISHABLE_KEY."
secret_key=$(printf '%s' "$status_json" | json_field SECRET_KEY) || refuse "supabase status -o json has no SECRET_KEY."
unset status_json

# 8. Build against the local stack.
cd "$root/web"
echo "local-e2e: building with VITE_SUPABASE_URL, VITE_SUPABASE_PUBLISHABLE_KEY and VITE_APP_ENV=dev"
built=1
VITE_SUPABASE_URL="$api_url" VITE_SUPABASE_PUBLISHABLE_KEY="$publishable_key" VITE_APP_ENV=dev npm run build

# 9. The e2e suite, with any extra Playwright arguments.
echo "local-e2e: running test:e2e with E2E_TARGET=local, E2E_SUPABASE_URL, E2E_ANON_KEY and E2E_SERVICE_ROLE_KEY"
E2E_TARGET=local E2E_SUPABASE_URL="$api_url" E2E_ANON_KEY="$publishable_key" E2E_SERVICE_ROLE_KEY="$secret_key" npm run test:e2e -- "$@"
