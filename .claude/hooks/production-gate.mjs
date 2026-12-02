// Production gate (spec FR-12): the rule engine behind production-gate.sh.
//
// Claude Code runs it before every Bash tool call with JSON on stdin:
//   {"tool_name": "...", "tool_input": {"command": "..."}, "cwd": "..."}
// Exit 0 lets the command run. Exit 2 blocks it, with the reason on stderr.
// Non-Bash tools are always allowed; input it can't read is always blocked.
//
// Rules (FR-12), matched anywhere in the command, across &&, ||, ;, |, & and
// newlines, and inside $(...), backticks, subshells and `bash -c` / `eval`:
//   R1  git push with a refspec whose destination is main or refs/heads/main
//   R2  git push --all / --mirror
//   R3  bare git push, git push <remote>, git push <remote> HEAD, when the
//       current branch is main or its upstream is <remote>/main
//   R4  gh pr merge; gh api paths ending /merge or /merges
//   R5  vercel with --prod / --production, or promote, rollback, alias
//   R6  supabase db push, migration repair, functions deploy, secrets set,
//       unless: no --db-url, every --project-ref allowed, linked ref allowed
//   R7  supabase db reset with --linked, --remote or --db-url, same condition
//   R8  supabase config push, always
//   R9  psql to a *.supabase.co / *.pooler.supabase.com host, unless an
//       allowed ref appears in that psql command
//   R10 unreadable input (and, in the .sh wrapper, no Node)
//
// "Allowed refs" are the lines of allowed-supabase-refs next to this file.
// The linked ref is "$CLAUDE_PROJECT_DIR"/supabase/.temp/project-ref.
// Node built-ins only.

import { readFileSync, writeSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { basename, dirname, isAbsolute, join, resolve } from 'node:path';
import { homedir } from 'node:os';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const SUFFIX = "This needs Sankar's explicit OK at that moment. Ask him; he runs it himself in Terminal.";
const MAX_DEPTH = 6;

function block(what) {
  // writeSync: stderr on a pipe can be asynchronous, and we exit straight after.
  writeSync(2, `Blocked by the production gate: ${what}. ${SUFFIX}\n`);
  process.exit(2);
}

// ---------------------------------------------------------------------------
// Shell parsing: split a Bash command string into simple commands.
// Each simple command is { words: string[], raw: string }. Quotes are removed
// from words; redirections and their targets are dropped; heredoc bodies are
// skipped (but $(...) inside an unquoted heredoc is still parsed).
// ---------------------------------------------------------------------------

export function parseShell(src) {
  const cmds = [];
  const n = src.length;
  let i = 0;

  function findBacktickEnd(k) {
    while (k < n && src[k] !== '`') k += src[k] === '\\' ? 2 : 1;
    return Math.min(k, n);
  }

  function scanSubstitutions(a, b) {
    const save = i;
    let j = a;
    while (j < b) {
      const c = src[j];
      if (c === '\\') { j += 2; continue; }
      if (c === '$' && src[j + 1] === '(') { i = j + 2; parseList(')'); j = i; continue; }
      if (c === '`') {
        const e = findBacktickEnd(j + 1);
        cmds.push(...parseShell(src.slice(j + 1, e)));
        j = e + 1;
        continue;
      }
      j++;
    }
    i = save;
  }

  function readHeredocBodies(list) {
    for (const h of list) {
      const bodyStart = i;
      let bodyEnd = n;
      while (i < n) {
        let eol = src.indexOf('\n', i);
        if (eol === -1) eol = n;
        let line = src.slice(i, eol);
        if (h.strip) line = line.replace(/^\t+/, '');
        const lineStart = i;
        i = eol < n ? eol + 1 : n;
        if (line === h.delim) { bodyEnd = lineStart; break; }
      }
      if (h.expand) scanSubstitutions(bodyStart, bodyEnd);
    }
  }

  function parseList(end) {
    let words = [];
    let word = null; // null: no word started
    let quoted = false;
    let start = i;
    let redirect = false; // the next word is a redirection target
    let heredocNext = null; // the next word is a heredoc delimiter
    let pending = []; // heredocs whose bodies start after the next newline

    const add = (t) => { word = (word ?? '') + t; };
    const endWord = () => {
      if (word === null) return;
      if (heredocNext) {
        pending.push({ delim: word, strip: heredocNext.strip, expand: !quoted });
        heredocNext = null;
      } else if (redirect) {
        redirect = false;
      } else {
        words.push(word);
      }
      word = null;
      quoted = false;
    };
    const endCmd = (at) => {
      endWord();
      if (words.length) cmds.push({ words, raw: src.slice(start, at) });
      words = [];
      redirect = false;
      heredocNext = null;
    };

    function readDouble() {
      // i is just past the opening "
      add('');
      while (i < n && src[i] !== '"') {
        const c = src[i];
        if (c === '\\' && i + 1 < n) {
          const d = src[i + 1];
          if ('"\\$`'.includes(d)) add(d);
          else if (d !== '\n') add(c + d);
          i += 2;
          continue;
        }
        if (c === '$' && src[i + 1] === '(') {
          const s = i;
          i += 2;
          parseList(')');
          add(src.slice(s, i));
          continue;
        }
        if (c === '`') {
          const e = findBacktickEnd(i + 1);
          cmds.push(...parseShell(src.slice(i + 1, e)));
          add(src.slice(i, e + 1));
          i = e + 1;
          continue;
        }
        add(c);
        i++;
      }
      i++; // closing quote
    }

    while (i < n) {
      const c = src[i];
      if (end && c === end) { endCmd(i); i++; return; }
      if (c === ' ' || c === '\t' || c === '\r') { endWord(); i++; continue; }
      if (c === '\n') {
        endCmd(i);
        i++;
        if (pending.length) { const p = pending; pending = []; readHeredocBodies(p); }
        start = i;
        continue;
      }
      if (c === '&' && src[i + 1] === '>') {
        // &> and &>> redirect stdout and stderr
        endWord();
        i += src[i + 2] === '>' ? 3 : 2;
        redirect = true;
        continue;
      }
      if (c === ';' || c === '&' || c === '|') { endCmd(i); i++; start = i; continue; }
      if (c === '(') { endCmd(i); i++; parseList(')'); start = i; continue; }
      if (c === ')') { endCmd(i); i++; start = i; continue; } // stray, e.g. a case pattern
      if (c === '<' || c === '>') {
        if (word !== null && !quoted && /^\d+$/.test(word)) word = null; // fd number, as in 2>
        endWord();
        if (src[i + 1] === '(') { i += 2; parseList(')'); continue; } // process substitution
        if (c === '<' && src[i + 1] === '<' && src[i + 2] === '<') { i += 3; redirect = true; continue; }
        if (c === '<' && src[i + 1] === '<') {
          i += 2;
          let strip = false;
          if (src[i] === '-') { strip = true; i++; }
          heredocNext = { strip };
          continue;
        }
        i++;
        while (i < n && (src[i] === '>' || src[i] === '&' || src[i] === '|' || src[i] === '<')) i++;
        redirect = true;
        continue;
      }
      if (c === '#' && word === null) {
        const e = src.indexOf('\n', i);
        i = e === -1 ? n : e;
        continue;
      }
      if (c === '\\') {
        if (src[i + 1] === '\n') { i += 2; continue; }
        add(src[i + 1] ?? '');
        quoted = true;
        i += 2;
        continue;
      }
      if (c === "'") {
        let e = src.indexOf("'", i + 1);
        if (e === -1) e = n;
        add(src.slice(i + 1, e));
        quoted = true;
        i = e + 1;
        continue;
      }
      if (c === '$' && src[i + 1] === "'") {
        // $'...' (ANSI-C quoting): keep the text, unescape \' and \\
        let k = i + 2;
        let t = '';
        while (k < n && src[k] !== "'") {
          if (src[k] === '\\' && k + 1 < n) { t += src[k + 1] === "'" || src[k + 1] === '\\' ? src[k + 1] : src[k] + src[k + 1]; k += 2; continue; }
          t += src[k++];
        }
        add(t);
        quoted = true;
        i = k + 1;
        continue;
      }
      if (c === '"') { i++; readDouble(); quoted = true; continue; }
      if (c === '$' && src[i + 1] === '(') {
        const s = i;
        i += 2;
        parseList(')');
        add(src.slice(s, i));
        continue;
      }
      if (c === '`') {
        const e = findBacktickEnd(i + 1);
        cmds.push(...parseShell(src.slice(i + 1, e)));
        add(src.slice(i, e + 1));
        i = e + 1;
        continue;
      }
      add(c);
      i++;
    }
    endCmd(n);
    if (pending.length) { const p = pending; pending = []; readHeredocBodies(p); }
  }

  parseList(null);
  return cmds;
}

// ---------------------------------------------------------------------------
// Normalising a simple command: drop keywords, VAR=value prefixes and
// wrappers (sudo, env, npx, pnpm dlx, ...) so the real program comes first.
// ---------------------------------------------------------------------------

const KEYWORDS = new Set(['if', 'then', 'else', 'elif', 'fi', 'do', 'done', 'while', 'until', '!', '{', '}', 'time', 'coproc']);
const SHELLS = new Set(['bash', 'sh', 'zsh', 'dash', 'ksh']);

function progName(word) {
  let b = basename(word);
  const at = b.indexOf('@', 1);
  if (at > 0) b = b.slice(0, at); // vercel@latest, supabase@2.1.0
  return b;
}

function skipFlags(w, valueFlags = new Set()) {
  while (w.length && w[0].startsWith('-') && w[0] !== '-') {
    const f = w.shift();
    if (f === '--') break;
    if (valueFlags.has(f)) w.shift();
  }
}

/** Returns { words, scripts }: the program-first words, plus any shell strings to check too. */
function unwrap(input) {
  const w = input.slice();
  const scripts = [];
  for (let guard = 0; guard < 32 && w.length; guard++) {
    const p = w[0];
    if (KEYWORDS.has(p)) { w.shift(); continue; }
    if (/^[A-Za-z_][A-Za-z0-9_]*\+?=/.test(p)) { w.shift(); continue; }
    const b = progName(p);
    if (b === 'sudo' || b === 'doas') {
      w.shift();
      skipFlags(w, new Set(['-u', '-g', '-C', '-D', '-p', '-r', '-t', '-U', '-h', '--user', '--group']));
      continue;
    }
    if (b === 'env') {
      w.shift();
      while (w.length && w[0].startsWith('-') && w[0] !== '-') {
        const f = w.shift();
        if (f === '--') break;
        if (f === '-u' || f === '-C' || f === '--unset' || f === '--chdir') w.shift();
        else if (f === '-S' || f === '--split-string') w.unshift(...(w.shift() ?? '').split(/\s+/).filter(Boolean));
        else if (f.startsWith('--split-string=')) w.unshift(...f.slice(15).split(/\s+/).filter(Boolean));
      }
      continue;
    }
    if (['command', 'builtin', 'exec', 'nohup', 'stdbuf', 'unbuffer'].includes(b)) {
      w.shift();
      skipFlags(w, new Set(['-a']));
      continue;
    }
    if (b === 'nice') { w.shift(); skipFlags(w, new Set(['-n', '--adjustment'])); continue; }
    if (b === 'timeout') {
      w.shift();
      skipFlags(w, new Set(['-s', '-k', '--signal', '--kill-after']));
      w.shift(); // the duration
      continue;
    }
    if (b === 'xargs') {
      w.shift();
      skipFlags(w, new Set(['-I', '-L', '-n', '-P', '-d', '-E', '-s', '-a', '--arg-file', '--delimiter', '--max-args', '--max-procs']));
      continue;
    }
    if (b === 'npx' || b === 'pnpx' || b === 'bunx') {
      w.shift();
      while (w.length && w[0].startsWith('-') && w[0] !== '-') {
        const f = w.shift();
        if (f === '--') break;
        if (f === '-p' || f === '--package') w.shift();
        else if (f === '-c' || f === '--call') { const s = w.shift(); if (s !== undefined) scripts.push(s); }
        else if (f.startsWith('--call=')) scripts.push(f.slice(7));
      }
      continue;
    }
    if (b === 'npm') {
      if (w[1] === 'exec' || w[1] === 'x') {
        w.splice(0, 2);
        while (w.length && w[0].startsWith('-') && w[0] !== '-') {
          const f = w.shift();
          if (f === '--') break;
          if (f === '--package' || f === '-p') w.shift();
          else if (f === '-c' || f === '--call') { const s = w.shift(); if (s !== undefined) scripts.push(s); }
        }
        continue;
      }
      break;
    }
    if (b === 'pnpm' || b === 'yarn' || b === 'bun') {
      w.shift();
      skipFlags(w);
      if (['dlx', 'exec', 'x', 'run'].includes(w[0])) { w.shift(); skipFlags(w); }
      continue;
    }
    break;
  }
  return { words: w, scripts };
}

// ---------------------------------------------------------------------------
// Context: allowed refs, the linked ref, and git state for R3.
// ---------------------------------------------------------------------------

function readAllowedRefs() {
  try {
    return new Set(
      readFileSync(join(HERE, 'allowed-supabase-refs'), 'utf8')
        .split('\n')
        .map((l) => l.trim())
        .filter((l) => l && !l.startsWith('#')),
    );
  } catch {
    return new Set();
  }
}

function readLinkedRef() {
  const projectDir = process.env.CLAUDE_PROJECT_DIR;
  if (!projectDir) return null;
  try {
    return readFileSync(join(projectDir, 'supabase', '.temp', 'project-ref'), 'utf8').trim() || null;
  } catch {
    return null;
  }
}

function resolveDir(base, p) {
  if (p === undefined) return homedir();
  if (p === '~' || p.startsWith('~/')) p = join(homedir(), p.slice(1));
  return isAbsolute(p) ? p : resolve(base, p);
}

function gitOut(dir, args) {
  const r = spawnSync('git', ['-C', dir, ...args], { encoding: 'utf8', timeout: 5000 });
  return !r.error && r.status === 0 ? r.stdout.trim() : null;
}

function branchInfo(dir) {
  const branch = gitOut(dir, ['symbolic-ref', '--quiet', '--short', 'HEAD']);
  if (!branch) return { branch: null };
  return {
    branch,
    merge: gitOut(dir, ['config', '--get', `branch.${branch}.merge`]),
    pushDefault: gitOut(dir, ['config', '--get', 'push.default']),
  };
}

// ---------------------------------------------------------------------------
// Rules. Each check returns a "what" string to block, or null.
// ---------------------------------------------------------------------------

function checkGit(args, ctx) {
  let dir = ctx.cwd;
  let j = 0;
  while (j < args.length && args[j].startsWith('-')) {
    const a = args[j++];
    if (a === '-C') dir = resolveDir(dir, args[j++]);
    else if (['-c', '--git-dir', '--work-tree', '--namespace', '--super-prefix', '--config-env'].includes(a)) j++;
  }
  if (args[j] !== 'push') return null;

  const rest = args.slice(j + 1);
  const positionals = [];
  const valueFlags = new Set(['-o', '--push-option', '--repo', '--receive-pack', '--exec']);
  let all = false;
  for (let k = 0; k < rest.length; k++) {
    const a = rest[k];
    if (a === '--') { positionals.push(...rest.slice(k + 1)); break; }
    if (a.startsWith('-') && a !== '-') {
      if (a === '--all' || a === '--mirror' || a === '--branches') all = true;
      if (valueFlags.has(a)) k++;
      continue;
    }
    positionals.push(a);
  }

  if (all) return 'git push --all or --mirror, which would push main too (rule R2)';

  const refspecs = positionals.slice(1);
  for (const r of refspecs) {
    const t = r.replace(/^\+/, '');
    const dst = t.includes(':') ? t.slice(t.lastIndexOf(':') + 1) : t;
    if (dst === 'main' || dst === 'refs/heads/main') return `a git push to main ("${r}") (rule R1)`;
  }

  const pushesHead = refspecs.some((r) => ['HEAD', '@'].includes(r.replace(/^\+/, '')));
  if (positionals.length <= 1 || pushesHead) {
    const info = branchInfo(dir);
    if (!info.branch) return "a git push where the gate can't tell the current branch, so it might go to main (rule R3)";
    if (info.branch === 'main') return 'a git push from the main branch, which would update main (rule R3)';
    if (info.merge === 'refs/heads/main') return `a git push from ${info.branch}, which tracks main, so it would update main (rule R3)`;
    if (positionals.length <= 1 && !pushesHead && info.pushDefault === 'matching') {
      return 'a git push with push.default=matching, which would also push main (rule R3)';
    }
  }
  return null;
}

function checkGh(args) {
  const pos = args.filter((a) => !a.startsWith('-'));
  for (let k = 0; k + 1 < pos.length; k++) {
    if (pos[k] === 'pr' && pos[k + 1] === 'merge') return 'merging a pull request with gh pr merge (rule R4)';
  }
  const apiAt = args.indexOf('api');
  if (apiAt !== -1) {
    for (const a of args.slice(apiAt + 1)) {
      const path = a.split('?')[0].replace(/\/+$/, '');
      if (/\/merges?$/.test(path)) return `a merge through the GitHub API ("${a}") (rule R4)`;
      if (/mergePullRequest|mergeBranch|enablePullRequestAutoMerge/.test(a)) return 'a merge through the GitHub GraphQL API (rule R4)';
    }
  }
  return null;
}

function checkVercel(args) {
  for (let k = 0; k < args.length; k++) {
    const a = args[k];
    if (a === '--prod' || a === '--production' || a.startsWith('--prod=') || a.startsWith('--production=')) {
      return `a Vercel production deploy (${a.split('=')[0]}) (rule R5)`;
    }
    if (a === '--target=production' || (a === '--target' && args[k + 1] === 'production')) {
      return 'a Vercel production deploy (--target production) (rule R5)';
    }
  }
  const sub = args.filter((a) => !a.startsWith('-')).find((a) => ['promote', 'rollback', 'alias'].includes(a));
  if (sub) return `vercel ${sub}, which changes what production serves (rule R5)`;
  return null;
}

function flagValues(args, name) {
  const out = [];
  for (let k = 0; k < args.length; k++) {
    if (args[k] === name) out.push(args[k + 1] ?? '');
    else if (args[k].startsWith(`${name}=`)) out.push(args[k].slice(name.length + 1));
  }
  return out;
}

function checkSupabase(args, ctx) {
  const pos = args.filter((a) => !a.startsWith('-'));
  const has = (a, b) => pos.some((p, k) => p === a && pos[k + 1] === b);

  if (has('config', 'push')) return "supabase config push, which changes a hosted project's settings (rule R8)";

  let label = null;
  let rule = 'R6';
  if (has('db', 'push')) label = 'supabase db push';
  else if (has('migration', 'repair')) label = 'supabase migration repair';
  else if (has('functions', 'deploy')) label = 'supabase functions deploy';
  else if (has('secrets', 'set')) label = 'supabase secrets set';
  else if (has('secrets', 'unset')) label = 'supabase secrets unset';
  else if (
    has('db', 'reset') &&
    args.some((a) => ['--linked', '--remote', '--db-url'].includes(a.split('=')[0]))
  ) {
    label = 'a reset of a hosted Supabase database (supabase db reset)';
    rule = 'R7';
  }
  if (!label) return null;

  const problems = [];
  if (flagValues(args, '--db-url').length) problems.push('it uses --db-url');
  for (const ref of flagValues(args, '--project-ref')) {
    if (!ctx.allowed.has(ref)) problems.push(`--project-ref ${ref || '(missing)'} is not an allowed project`);
  }
  if (flagValues(args, '--workdir').length) problems.push("it uses --workdir, so the gate can't check the linked project");
  const linked = ctx.linkedRef();
  if (!linked) problems.push('no Supabase project is linked');
  else if (!ctx.allowed.has(linked)) problems.push(`the linked project ${linked} is not an allowed project`);

  if (problems.length) return `${label} against a project other than dev: ${problems.join('; ')} (rule ${rule})`;
  return null;
}

function checkPsql(raw, ctx) {
  if (!/\.supabase\.com?(?![A-Za-z0-9-])/i.test(raw)) return null;
  for (const ref of ctx.allowed) if (raw.includes(ref)) return null;
  return 'psql to a hosted Supabase database other than dev (rule R9)';
}

function analyseScript(script, ctx, depth) {
  if (depth > MAX_DEPTH) return 'a command nested too deeply for the gate to check';
  for (const cmd of parseShell(script)) {
    const what = analyseCommand(cmd, ctx, depth);
    if (what) return what;
  }
  return null;
}

function analyseCommand(cmd, ctx, depth) {
  const { words, scripts } = unwrap(cmd.words);
  for (const s of scripts) {
    const what = analyseScript(s, ctx, depth + 1);
    if (what) return what;
  }
  if (!words.length) return null;
  const prog = progName(words[0]);
  const args = words.slice(1);

  if (SHELLS.has(prog)) {
    const k = args.findIndex((a) => /^-[A-Za-z]*c[A-Za-z]*$/.test(a));
    if (k !== -1 && args[k + 1] !== undefined) return analyseScript(args[k + 1], ctx, depth + 1);
    return null;
  }
  if (prog === 'eval') return analyseScript(args.join(' '), ctx, depth + 1);
  if (prog === 'cd' || prog === 'pushd') {
    const target = args.find((a) => !a.startsWith('-') || a === '-');
    if (target !== '-') ctx.cwd = resolveDir(ctx.cwd, target);
    return null;
  }
  if (prog === 'git') return checkGit(args, ctx);
  if (prog === 'gh') return checkGh(args);
  if (prog === 'vercel') return checkVercel(args);
  if (prog === 'supabase') return checkSupabase(args, ctx);
  if (prog === 'psql') return checkPsql(cmd.raw, ctx);
  return null;
}

// ---------------------------------------------------------------------------

function main() {
  const unreadable = "the hook could not read its input, so it can't tell what the command does (rule R10)";
  let input;
  try {
    input = JSON.parse(readFileSync(0, 'utf8'));
  } catch {
    block(unreadable);
  }
  if (!input || typeof input !== 'object' || typeof input.tool_name !== 'string') block(unreadable);
  if (input.tool_name !== 'Bash') process.exit(0);
  const command = input.tool_input?.command;
  if (typeof command !== 'string') block(unreadable);

  let linkedCache;
  const ctx = {
    cwd: typeof input.cwd === 'string' && isAbsolute(input.cwd) ? input.cwd : process.cwd(),
    allowed: readAllowedRefs(),
    linkedRef: () => (linkedCache === undefined ? (linkedCache = readLinkedRef()) : linkedCache),
  };
  const what = analyseScript(command, ctx, 0);
  if (what) block(what);
  process.exit(0);
}

try {
  main();
} catch {
  block('the gate hit an internal error while checking this command');
}
