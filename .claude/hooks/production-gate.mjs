// Production gate (spec FR-12): the rule engine behind production-gate.sh.
//
// Claude Code runs it before every Bash tool call with JSON on stdin:
//   {"tool_name": "...", "tool_input": {"command": "..."}, "cwd": "..."}
// Exit 0 lets the command run. Exit 2 blocks it, with the reason on stderr.
// Non-Bash tools are always allowed; input it can't read is always blocked.
//
// Rules (FR-12), matched anywhere in the command, across &&, ||, ;, |, & and
// newlines, and inside $(...), backticks, subshells and `bash -c` / `eval`:
//   R1  git push with a refspec whose destination counts as main: main,
//       heads/main, refs/heads/main, any refspec with *, the bare : refspec.
//       In R1, R1b, R3 and R4 the production branch vercel-production (also
//       heads/ and refs/heads/) counts exactly like main (00c FR-9)
//   R1b git -c / --config-env with push.default, remote.*.push, branch.*.merge
//       (before push) or alias.* (any subcommand); GIT_CONFIG_* variables on
//       a git command, or set earlier in the same command line; git config
//       writes of those keys
//   R2  git push --all / --mirror
//   R3  bare git push, git push <remote>, git push <remote> HEAD, when the
//       current branch is main or its upstream is <remote>/main; with no
//       refspec, also push.default=matching or a remote.<r>.push to main
//   R4  gh pr merge; gh api paths ending /merge or /merges; GraphQL merge and
//       ref mutations (inline or -F query=@file), and createRef of a main ref;
//       non-GET gh api writes to git/refs/heads/main, branches/main/**,
//       contents/* unless a body branch field names a usable branch other than
//       main; ref creation (git/refs with ref=refs/heads/main) and a branch
//       rename to main
//       One merge is allowed (Sankar, 2026-12-24): the whole command is exactly
//         gh api -X PUT repos/pulsebayai/pulsebay-command-centre/pulls/<n>/merge
//           -f merge_method=merge -f sha=<40 hex>
//       (on one line), and the gate itself reads from GitHub that the pull
//       request is ready: see mergeProblem()
//   R5  vercel / vc with --prod / --production, or promote, rollback, alias
//   R6  supabase db push, migration repair, functions deploy/delete,
//       secrets set/unset, unless the allowed-ref condition holds
//   R7  supabase db reset, migration up/down with --linked, --remote or
//       --db-url, same condition
//   R8  supabase config push and projects delete, always
//   R9  psql to a *.supabase.co / *.pooler.supabase.com host, unless an
//       allowed ref appears in that psql command
//   R10 unreadable input (and, in the .sh wrapper, no Node)
//   R11 supabase link to a missing or non-allowed ref
//   R12 a prod regression dispatch: gh workflow run (or the workflow
//       dispatches API, or a gh alias set that expands to one) with a target
//       field of prod in any form (-f/-F/--field/--raw-field, attached or with
//       =, quoted inside, upper case), a target value the gate can't read ($,
//       backticks, quotes, @file), or JSON inputs (--json, --input -) that are
//       not on the allow-list: a piped echo/printf of one literal word, a
//       here-string or a quoted-delimiter heredoc, with no $ or backtick, that
//       parses as JSON with at most one target key (decoded, any case) whose
//       value is dev or staging; an earlier exec with < blocks; an --input
//       file blocks, and so does --json/--input - with no pipe, here-string
//       or heredoc on the gh command itself (F1). Any gh alias set for
//       workflow run, dispatches or actions/workflows, or whose first word is
//       workflow or api (F2), and gh alias import, block (00c FR-9, B1-B6)
//   R13 starting the "Update staging" workflow, which changes staging: gh workflow run or the
//       workflow dispatches API naming update-staging.yml or "Update staging", in any case and
//       with or without apply
//   R4/R12 match full-URL gh api endpoints (https://host/, api/v3/) like paths
//       (B9); createRef with no literal name and git/refs ref=@file block (B7, B8, F3)
//
// "Allowed refs" are the lines of allowed-supabase-refs next to this file.
// The linked ref is found by walking up from the tracked cwd to the first
// directory with supabase/config.toml or supabase/.temp/project-ref, falling
// back to "$CLAUDE_PROJECT_DIR"/supabase/.temp/project-ref.
// Same-command variables: names set by export/declare/typeset/local/readonly
// or a stand-alone NAME=v earlier in the command line count for every later
// command (one add-only set per hook run).
// The hook only decides; it never runs the command. Node built-ins only.

import { existsSync, readFileSync, writeSync } from 'node:fs';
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
      h.body = src.slice(bodyStart, bodyEnd);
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
    let pipeFrom = null; // the command whose stdout feeds the next command (a | b)
    let lastCmd = null; // the command the latest endCmd pushed
    let hereString = false; // the redirection target is a here-string (<<<)
    let heres = []; // this command's here-string words
    let cmdHeredocs = []; // this command's heredocs ({ delim, expand, body })

    const add = (t) => { word = (word ?? '') + t; };
    const endWord = () => {
      if (word === null) return;
      if (heredocNext) {
        const h = { delim: word, strip: heredocNext.strip, expand: !quoted, body: null };
        pending.push(h);
        cmdHeredocs.push(h);
        heredocNext = null;
      } else if (redirect) {
        if (hereString) heres.push(word);
        redirect = false;
        hereString = false;
      } else {
        words.push(word);
      }
      word = null;
      quoted = false;
    };
    const endCmd = (at) => {
      endWord();
      lastCmd = null;
      if (words.length) {
        lastCmd = { words, raw: src.slice(start, at), pipeFrom, heres, heredocs: cmdHeredocs };
        cmds.push(lastCmd);
      }
      pipeFrom = null;
      heres = [];
      cmdHeredocs = [];
      hereString = false;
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
      if (c === '|' && src[i + 1] === '|') { endCmd(i); i += 2; start = i; continue; }
      if (c === '|') {
        endCmd(i);
        // A subshell or group ends with no words of its own: its output can't be read.
        pipeFrom = lastCmd ?? { words: [], raw: '', unknown: true };
        i += src[i + 1] === '&' ? 2 : 1;
        start = i;
        continue;
      }
      if (c === ';' || c === '&') { endCmd(i); i++; start = i; continue; }
      if (c === '(') { endCmd(i); i++; parseList(')'); start = i; continue; }
      if (c === ')') { endCmd(i); i++; start = i; continue; } // stray, e.g. a case pattern
      if (c === '<' || c === '>') {
        if (word !== null && !quoted && /^\d+$/.test(word)) word = null; // fd number, as in 2>
        endWord();
        if (src[i + 1] === '(') { i += 2; parseList(')'); continue; } // process substitution
        if (c === '<' && src[i + 1] === '<' && src[i + 2] === '<') { i += 3; redirect = true; hereString = true; continue; }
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

/**
 * Returns { words, scripts, assigns }: the program-first words, any shell strings to check too,
 * and the names of VAR=value assignments seen before the program (also as `env` arguments).
 */
function unwrap(input) {
  const w = input.slice();
  const scripts = [];
  const assigns = [];
  for (let guard = 0; guard < 32 && w.length; guard++) {
    const p = w[0];
    if (KEYWORDS.has(p)) { w.shift(); continue; }
    if (/^[A-Za-z_][A-Za-z0-9_]*\+?=/.test(p)) { assigns.push(p.slice(0, p.search(/\+?=/))); w.shift(); continue; }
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
  return { words: w, scripts, assigns };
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

function readRefFile(root) {
  try {
    return readFileSync(join(root, 'supabase', '.temp', 'project-ref'), 'utf8').trim() || null;
  } catch {
    return null;
  }
}

/**
 * The linked ref for a directory, as the CLI finds it: walk up from dir (included) to the first
 * directory with supabase/config.toml or supabase/.temp/project-ref, and read that project's
 * .temp/project-ref (missing or empty: not linked). No such directory: $CLAUDE_PROJECT_DIR's.
 */
function readLinkedRef(dir) {
  let d = resolve(dir);
  for (;;) {
    if (existsSync(join(d, 'supabase', 'config.toml')) || existsSync(join(d, 'supabase', '.temp', 'project-ref'))) {
      return readRefFile(d);
    }
    const up = dirname(d);
    if (up === d) break;
    d = up;
  }
  const projectDir = process.env.CLAUDE_PROJECT_DIR;
  return projectDir ? readRefFile(projectDir) : null;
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
    remote: gitOut(dir, ['config', '--get', `branch.${branch}.remote`]),
    merge: gitOut(dir, ['config', '--get', `branch.${branch}.merge`]),
    pushDefault: gitOut(dir, ['config', '--get', 'push.default']),
  };
}

// ---------------------------------------------------------------------------
// Rules. Each check returns a "what" string to block, or null.
// ---------------------------------------------------------------------------

// 00c FR-9: the production branch counts exactly like main.
const MAIN_BRANCHES = ['main', 'vercel-production'];
const MAIN_NAMES = new Set(MAIN_BRANCHES.flatMap((b) => [b, `heads/${b}`, `refs/heads/${b}`]));
const isMainName = (name) => MAIN_NAMES.has(name);
const MAIN_ALT = MAIN_BRANCHES.join('|');

// R1: a refspec whose destination counts as main.
function countsAsMain(refspec) {
  const t = refspec.replace(/^\+/, '');
  if (t === ':' || t.includes('*')) return true; // "matching" and wildcards push main too
  const dst = t.includes(':') ? t.slice(t.lastIndexOf(':') + 1) : t;
  return isMainName(dst);
}

// R1b: config keys that can send a push to main.
const PUSH_KEY = /^(push\.default|remote\..+\.push|branch\..+\.merge)$/;
const ALIAS_KEY = /^alias\./;

// R1b (d): `git config` that writes push.default, remote.*.push, branch.*.merge or alias.*.
function checkGitConfig(rest) {
  const READS = ['--get', '--get-all', '--get-regexp', '--get-urlmatch', '--list', '-l', '--unset', '--unset-all', '--get-color', '--get-colorbool'];
  const VALUE_FLAGS = new Set(['-f', '--file', '--blob', '--type', '--default', '--comment', '--value']);
  const pos = [];
  for (let k = 0; k < rest.length; k++) {
    const a = rest[k];
    if (a === '--') { pos.push(...rest.slice(k + 1)); break; }
    if (a.startsWith('-') && a !== '-') {
      if (READS.includes(a)) return null;
      if (VALUE_FLAGS.has(a)) k++;
      continue;
    }
    pos.push(a);
  }
  let key;
  if (pos[0] === 'set') {
    if (pos.length < 3) return null;
    key = pos[1];
  } else if (['get', 'list', 'unset', 'remove-section', 'rename-section', 'edit', 'get-color', 'get-colorbool'].includes(pos[0])) {
    return null;
  } else {
    if (pos.length < 2) return null; // `git config <key>` alone is a read
    key = pos[0];
  }
  const k = key.toLowerCase();
  if (PUSH_KEY.test(k) || ALIAS_KEY.test(k)) {
    return `git config setting ${key}, which can send a later git push to main (rule R1b)`;
  }
  return null;
}

function checkGit(args, ctx, assigns) {
  const gitConfigVar = assigns.find((v) => v.startsWith('GIT_CONFIG_'));
  if (gitConfigVar) return `a git command with ${gitConfigVar} set, which can change where a push goes (rule R1b)`;
  const earlierVar = [...ctx.setVars].find((v) => v.startsWith('GIT_CONFIG_'));
  if (earlierVar) {
    return `a git command after ${earlierVar} was set earlier in the same command, which can change where a push goes (rule R1b)`;
  }

  let dir = ctx.cwd;
  const configKeys = [];
  let j = 0;
  while (j < args.length && args[j].startsWith('-')) {
    const a = args[j++];
    if (a === '-C') dir = resolveDir(dir, args[j++]);
    else if (a === '-c' || a === '--config-env') configKeys.push(args[j++] ?? '');
    else if (a.startsWith('--config-env=')) configKeys.push(a.slice('--config-env='.length));
    else if (['--git-dir', '--work-tree', '--namespace', '--super-prefix'].includes(a)) j++;
  }
  const sub = args[j];
  for (const kv of configKeys) {
    const key = kv.split('=')[0].toLowerCase();
    if (ALIAS_KEY.test(key)) return `a git alias set on the command line (${key}), which could expand to a push to main (rule R1b)`;
    if (sub === 'push' && PUSH_KEY.test(key)) return `a git push with ${key} overridden on the command line, which can send it to main (rule R1b)`;
  }
  if (sub === 'config') return checkGitConfig(args.slice(j + 1));
  if (sub !== 'push') return null;

  const rest = args.slice(j + 1);
  const positionals = [];
  const valueFlags = new Set(['-o', '--push-option', '--repo', '--receive-pack', '--exec']);
  let all = false;
  let repo = null; // --repo <r> / --repo=<r>: every positional is then a refspec
  for (let k = 0; k < rest.length; k++) {
    const a = rest[k];
    if (a === '--') { positionals.push(...rest.slice(k + 1)); break; }
    if (a.startsWith('-') && a !== '-') {
      if (a === '--all' || a === '--mirror' || a === '--branches') all = true;
      if (a === '--repo') repo = rest[k + 1] ?? '';
      else if (a.startsWith('--repo=')) repo = a.slice('--repo='.length);
      if (valueFlags.has(a)) k++;
      continue;
    }
    positionals.push(a);
  }

  if (all) return 'git push --all or --mirror, which would push main too (rule R2)';

  const refspecs = repo !== null ? positionals : positionals.slice(1);
  const remoteArg = repo !== null ? repo : positionals[0];
  for (const r of refspecs) {
    if (countsAsMain(r)) return `a git push to main ("${r}") (rule R1)`;
  }

  const pushesHead = refspecs.some((r) => ['HEAD', '@'].includes(r.replace(/^\+/, '')));
  const noRefspec = refspecs.length === 0;
  if (noRefspec || pushesHead) {
    const info = branchInfo(dir);
    if (!info.branch) return "a git push where the gate can't tell the current branch, so it might go to main (rule R3)";
    if (MAIN_BRANCHES.includes(info.branch)) return `a git push from the ${info.branch} branch, which would update ${info.branch} (rule R3)`;
    if (isMainName(info.merge ?? '') && (info.merge ?? '').startsWith('refs/heads/')) {
      return `a git push from ${info.branch}, which tracks ${info.merge.slice('refs/heads/'.length)}, so it would update it (rule R3)`;
    }
    if (noRefspec && info.pushDefault === 'matching') {
      return 'a git push with push.default=matching, which would also push main (rule R3)';
    }
    if (noRefspec) {
      const remote = remoteArg || info.remote || 'origin';
      const configured = gitOut(dir, ['config', '--get-all', `remote.${remote}.push`]);
      const toMain = (configured ?? '').split('\n').map((l) => l.trim()).filter(Boolean).find(countsAsMain);
      if (toMain) return `a git push that the repo's remote.${remote}.push ("${toMain}") sends to main (rule R3)`;
    }
  }
  return null;
}

// R4, the one allowed merge (Sankar, 2026-12-24): matched against the whole command, so nothing
// can be added before, after or inside it.
const MERGE_REPO = 'pulsebayai/pulsebay-command-centre';
const MERGE_FORM = new RegExp(`^gh api -X PUT repos/${MERGE_REPO}/pulls/([1-9][0-9]{0,8})/merge -f merge_method=merge -f sha=([0-9a-f]{40})$`);
const PAGE = 100;

/** A read-only `gh api <path>`, parsed. Throws when GitHub doesn't answer with JSON. */
function ghRead(path) {
  const r = spawnSync('gh', ['api', path], { encoding: 'utf8', timeout: 10000, maxBuffer: 32 * 1024 * 1024 });
  if (r.error || r.status !== 0) throw new Error('gh failed');
  return JSON.parse(r.stdout);
}

/** Why pull request n at commit sha is not ready to merge, or null. Fails closed. */
function mergeProblem(n, sha) {
  try {
    const repo = `repos/${MERGE_REPO}`;
    const pr = ghRead(`${repo}/pulls/${n}`);
    if (pr.state !== 'open' || pr.merged !== false) return 'it is not open';
    if (pr.draft !== false) return 'it is a draft';
    if (pr.base?.ref !== 'main') return 'it is not into main';
    if (pr.head?.repo?.full_name !== MERGE_REPO) return 'its branch is in another repository';
    if (pr.head.sha !== sha) return 'the commit named is not its latest commit';
    if (pr.mergeable !== true) return 'it has a conflict, or GitHub has not worked that out yet';

    const checks = ghRead(`${repo}/commits/${sha}/check-runs?per_page=${PAGE}`);
    const runs = checks.check_runs;
    if (!Array.isArray(runs) || !(checks.total_count <= PAGE)) return "it has checks the gate can't read (more than one page)";
    const bad = runs.find((c) => c.status !== 'completed' || !['success', 'skipped', 'neutral'].includes(c.conclusion));
    if (bad) return `its check "${bad.name}" is not green`;
    if (!runs.some((c) => c.name === 'all-green' && c.app?.slug === 'github-actions' && c.conclusion === 'success')) {
      return 'its latest commit has no green all-green check';
    }
    const status = ghRead(`${repo}/commits/${sha}/status`);
    if (status.total_count !== 0 && status.state !== 'success') return 'a commit status on its latest commit is not green';

    const reviews = ghRead(`${repo}/pulls/${n}/reviews?per_page=${PAGE}`);
    if (!Array.isArray(reviews) || reviews.length >= PAGE) return "it has reviews the gate can't read";
    const latest = new Map(); // reviewer → their last verdict (a comment doesn't change it)
    for (const r of reviews) if (r.state !== 'COMMENTED') latest.set(r.user?.login, r.state);
    if ([...latest.values()].includes('CHANGES_REQUESTED')) return 'a reviewer is asking for changes';
    return null;
  } catch {
    return "the gate can't read its state from GitHub";
  }
}

// R4: GraphQL mutations that merge or move a branch.
const GRAPHQL_WRITES = /\b(mergePullRequest|mergeBranch|enablePullRequestAutoMerge|updateRefs?|deleteRef|createCommitOnBranch)\b/;

// gh field flags (gh api, gh workflow run): -f/--raw-field send strings, -F/--field typed values.
const FIELD_FLAGS = new Set(['-f', '-F', '--field', '--raw-field']);

/** One field flag at args[k]: { field, typed, next } (next: the index after it), or null. */
function readField(args, k) {
  const a = args[k];
  if (FIELD_FLAGS.has(a)) return { field: args[k + 1] ?? '', typed: a === '-F' || a === '--field', next: k + 2 };
  if (a.startsWith('--field=')) return { field: a.slice('--field='.length), typed: true, next: k + 1 };
  if (a.startsWith('--raw-field=')) return { field: a.slice('--raw-field='.length), typed: false, next: k + 1 };
  if (/^-[fF]./.test(a)) return { field: a.slice(2), typed: a[1] === 'F', next: k + 1 };
  return null;
}

const splitField = (f) => {
  const eq = f.indexOf('=');
  return eq === -1 ? [f, ''] : [f.slice(0, eq), f.slice(eq + 1)];
};

// R12: a target value that is prod, or one the gate can't read (built at run time, quoted
// inside the word, or read from a file).
function prodTarget(value) {
  const t = value.trim().toLowerCase();
  return t === 'prod' || t === 'production' || value.startsWith('@') || /[$`"']/.test(value);
}

// R12: "target": "prod" as a JSON key and value pair, with any spacing or escaped quotes.
const JSON_PROD = /\\*"target\\*"\s*:\s*\\*"\s*prod(uction)?\s*\\*"/i;
const R12 = (how) => `a prod regression dispatch (${how}); Claude never dispatches prod, Sankar runs prod smoke himself (rule R12)`;

// R12: the target values a JSON dispatch may carry. No target at all is the workflow default (dev).
const JSON_TARGETS = new Set(['dev', 'staging']);

/** Why JSON text is not an allowed dispatch input, or null (00c B1–B5 allow-list). */
function jsonTargetProblem(text) {
  let data;
  try {
    data = JSON.parse(text.trim());
  } catch {
    return "JSON inputs the gate can't parse";
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) return 'JSON inputs that are not an object';
  // Every key in the text, decoded (so \u escapes and case variants can't hide a second target).
  let keys = 0;
  for (const m of text.matchAll(/"((?:[^"\\]|\\.)*)"\s*:/g)) {
    let k;
    try { k = JSON.parse(`"${m[1]}"`); } catch { return "JSON inputs with a key the gate can't read"; }
    if (k.toLowerCase() === 'target') keys++;
  }
  if (keys > 1) return 'JSON inputs with more than one target key';
  const values = [];
  const walk = (o) => {
    if (!o || typeof o !== 'object') return;
    for (const [k, v] of Object.entries(o)) {
      if (k.toLowerCase() === 'target') values.push(v);
      walk(v);
    }
  };
  walk(data);
  for (const v of values) if (typeof v !== 'string' || !JSON_TARGETS.has(v)) return `JSON inputs with target ${JSON.stringify(v)}`;
  return null;
}

/**
 * R12: JSON inputs on stdin, as an allow-list (00c B1–B5). Allowed only when every source is
 * visibly literal: a piped echo (no flags) or printf (no % or \) of one literal word with no $
 * or backtick; a here-string or a quoted-delimiter heredoc with no $ or backtick; and the text
 * parses as JSON whose target, if any, is dev or staging. A redirected file, another command, a
 * subshell or group, or an earlier `exec` with < blocks.
 */
function stdinJsonProblem(cmd, ctx, what) {
  const no = (why) => R12(`${what} with ${why}`);
  if (JSON_PROD.test(ctx.command)) return no('JSON inputs holding "target": "prod"');
  if (/(^|[\s;&|({])exec\b[^;&|\n]*</.test(ctx.command)) return no("stdin redirected by an earlier exec, which the gate can't read");
  if (/(^|[^<])<(?![<(])/.test(cmd.raw.replace(/<<<?/g, '')) || /<\(/.test(cmd.raw)) {
    return no("JSON inputs from a redirected file or command, which the gate can't read");
  }
  const texts = [];
  if (cmd.pipeFrom) {
    const from = cmd.pipeFrom.unknown ? [] : unwrap(cmd.pipeFrom.words).words;
    const prog = from.length ? progName(from[0]) : '';
    const arg = from[1];
    if (prog !== 'echo' && prog !== 'printf') return no(`JSON inputs piped from ${prog || 'a subshell or group'}, which the gate can't read`);
    if (from.length !== 2 || arg.startsWith('-')) return no(`a ${prog} that is not one literal word`);
    if (/[$`]/.test(cmd.pipeFrom.raw)) return no(`a ${prog} built at run time ($ or a backtick)`);
    if (prog === 'printf' && /[%\\]/.test(arg)) return no('a printf with a format or an escape');
    texts.push(arg);
  }
  for (const h of cmd.heres ?? []) {
    if (/[$`]/.test(cmd.raw)) return no('a here-string built at run time ($ or a backtick)');
    texts.push(h);
  }
  for (const h of cmd.heredocs ?? []) {
    if (h.expand) return no('a heredoc whose delimiter is not quoted');
    if (/[$`]/.test(h.body ?? '')) return no('a heredoc holding $ or a backtick');
    texts.push(h.body ?? '');
  }
  // F1: no source on the gh command itself (a bare --json, or stdin from an enclosing loop,
  // function, subshell or shell the gate can't follow).
  if (!cmd.pipeFrom && !(cmd.heres ?? []).length && !(cmd.heredocs ?? []).length) {
    return no('no stdin source on the command that the gate can read');
  }
  for (const t of texts) {
    const why = jsonTargetProblem(t);
    if (why) return no(why);
  }
  return null;
}

// R13: the workflow that updates staging, by file name, path or display name.
const R13 = 'starting the "Update staging" workflow, which only Sankar does, on GitHub (rule R13)';
const isUpdateStaging = (name) => /(^|\/)update-staging(\.ya?ml)?$|^update staging$/i.test(name.trim());

// R12: gh workflow run <workflow> with a prod target. R13: gh workflow run "Update staging".
function checkWorkflowRun(rest, cmd, ctx) {
  let json = false;
  for (let k = 0; k < rest.length;) {
    const f = readField(rest, k);
    if (f) {
      const [name, value] = splitField(f.field);
      if (name.trim().toLowerCase() === 'target' && prodTarget(value)) return R12(`gh workflow run with target=${value}`);
      if (JSON_PROD.test(value)) return R12('gh workflow run with a field holding "target": "prod"');
      k = f.next;
      continue;
    }
    if (rest[k] === '--json') json = true;
    if (rest[k] === '--ref' || rest[k] === '-r') { k += 2; continue; }
    if (isUpdateStaging(rest[k])) return R13;
    k++;
  }
  if (json) return stdinJsonProblem(cmd, ctx, 'gh workflow run --json');
  return null;
}

function checkGh(args, ctx, cmd = { raw: '', pipeFrom: null }) {
  const pos = args.filter((a) => !a.startsWith('-'));
  for (let k = 0; k + 1 < pos.length; k++) {
    if (pos[k] === 'pr' && pos[k + 1] === 'merge') return 'merging a pull request with gh pr merge (rule R4)';
  }
  // R12: gh workflow run (the first two positionals).
  const wfAt = args.findIndex((a, k) => a === 'workflow' && args[k + 1] === 'run');
  if (wfAt !== -1 && !args.slice(0, wfAt).includes('api')) return checkWorkflowRun(args.slice(wfAt + 2), cmd, ctx);
  // R12 (B6): gh alias import can define anything, unseen.
  if (pos[0] === 'alias' && pos[1] === 'import') return R12('gh alias import, whose aliases the gate can\'t check');
  // R12 (gaps G9, B6): gh alias set <name> <expansion>; any workflow run or dispatches alias
  // blocks whatever its target, since a later call can add the rest.
  if (pos[0] === 'alias' && pos[1] === 'set' && pos[3] !== undefined) {
    const expansion = pos[3];
    // F2: also any alias whose first word is workflow or api (a later call adds the rest).
    if (/workflow\s+run|dispatches|actions\/workflows/.test(expansion) || /^\s*(workflow|api)(\s|$)/.test(expansion)) {
      return R12('a gh alias for workflow, api, workflow run or the dispatches API');
    }
    if (expansion.startsWith('!')) return analyseScript(expansion.slice(1), ctx, 1);
    if (args.includes('--shell') || args.includes('-s')) return analyseScript(expansion, ctx, 1);
    for (const c of parseShell(expansion)) {
      const what = checkGh(c.words, ctx, c);
      if (what) return `a gh alias that runs ${what}`;
    }
    return null;
  }
  const apiAt = args.indexOf('api');
  if (apiAt === -1) return null;
  const apiArgs = args.slice(apiAt + 1);
  for (const a of apiArgs) {
    const path = a.split('?')[0].replace(/\/+$/, '');
    if (/\/auto_merge$/.test(path)) return `turning on auto-merge through the GitHub API ("${a}") (rule R4)`;
    if (/\/merges?$/.test(path)) return `a merge through the GitHub API ("${a}") (rule R4)`;
    if (/mergePullRequest|mergeBranch|enablePullRequestAutoMerge/.test(a)) return 'a merge through the GitHub GraphQL API (rule R4)';
  }

  // Parse gh api: method, endpoint, fields, --input.
  const VALUE_FLAGS = new Set(['-X', '--method', '-H', '--header', '-q', '--jq', '-t', '--template', '--hostname', '--cache', '-p', '--preview']);
  let method = null;
  let endpoint = null;
  let input = false;
  let inputFile = null;
  const fields = []; // "name=value" strings
  const typed = []; // per field: true for -F / --field, whose values gh converts
  for (let k = 0; k < apiArgs.length; k++) {
    const a = apiArgs[k];
    const f = readField(apiArgs, k);
    if (f) { fields.push(f.field); typed.push(f.typed); k = f.next - 1; continue; }
    if (a === '-X' || a === '--method') { method = apiArgs[++k] ?? ''; continue; }
    if (a.startsWith('--method=')) { method = a.slice('--method='.length); continue; }
    if (/^-X./.test(a)) { method = a.slice(2); continue; }
    if (a === '--input') { input = true; inputFile = apiArgs[++k] ?? ''; continue; }
    if (a.startsWith('--input=')) { input = true; inputFile = a.slice('--input='.length); continue; }
    if (VALUE_FLAGS.has(a)) { k++; continue; }
    if (a.startsWith('-') && a !== '-') continue;
    if (endpoint === null) endpoint = a;
  }
  method = (method || (fields.length || input ? 'POST' : 'GET')).toUpperCase();
  // B9: a full URL (GitHub or an Enterprise host's api/v3) is matched like its path.
  const ep = (endpoint ?? '').replace(/^https?:\/\/[^/]+\/+/i, '').replace(/^\/+/, '').replace(/^api\/v3\/+/, '');
  const qAt = ep.indexOf('?');
  const epPath = (qAt === -1 ? ep : ep.slice(0, qAt)).replace(/\/+$/, '');
  const epQuery = qAt === -1 ? '' : ep.slice(qAt + 1);
  const fieldValues = (want) => fields.map((f, k) => [...splitField(f), typed[k]]).filter(([name]) => name === want);

  if (epPath === 'graphql') {
    if (input) return "a GitHub GraphQL call with --input, which the gate can't read (rule R4)";
    for (const f of fields) {
      const eq = f.indexOf('=');
      if (eq === -1 || f.slice(0, eq) !== 'query') continue;
      let text = f.slice(eq + 1);
      if (text.startsWith('@')) {
        const file = text.slice(1);
        if (file === '-') return "a GitHub GraphQL query read from stdin, which the gate can't read (rule R4)";
        try {
          text = readFileSync(isAbsolute(file) ? file : resolve(ctx.cwd, file), 'utf8');
        } catch {
          return `a GitHub GraphQL query from a file the gate can't read ("${file}") (rule R4)`;
        }
      }
      const m = GRAPHQL_WRITES.exec(text);
      if (m) return `a GitHub GraphQL ${m[1]} mutation, which can change main (rule R4)`;
      // 00c FR-9 (gaps G1, B7): createRef of a ref that counts as main, or whose name the gate
      // can't read (not a string literal, or one with $ or a backtick).
      if (/\bcreateRef\b/.test(text)) {
        if (new RegExp(`["'](refs/heads/)?(${MAIN_ALT})["'\\\\]`).test(text)) {
          return 'a GitHub GraphQL createRef of a branch that counts as main (rule R4)';
        }
        const names = [...text.matchAll(/\bname\s*:\s*("((?:[^"\\]|\\.)*)"|[^\s,})]*)/g)];
        // F3: no literal name at all (e.g. createRef(input: $i)) is unreadable too.
        if (names.length === 0) return "a GitHub GraphQL createRef whose name the gate can't read (rule R4)";
        for (const m of names) {
          if (m[2] === undefined || /[$`]/.test(m[2])) return "a GitHub GraphQL createRef whose name the gate can't read (rule R4)";
        }
      }
    }
    return null;
  }

  // R12: the workflow dispatches API (any workflow, by file name, path or id).
  if (method !== 'GET' && /^repos\/[^/]+\/[^/]+\/actions\/workflows\/.+\/dispatches$/.test(epPath)) {
    let workflow = epPath.split('/actions/workflows/')[1].replace(/\/dispatches$/, '');
    try { workflow = decodeURIComponent(workflow); } catch { /* compare as given */ }
    if (isUpdateStaging(workflow)) return R13;
    for (const [name, value] of fields.map(splitField)) {
      if (name.replace(/\s+/g, '').toLowerCase() === 'inputs[target]' && prodTarget(value)) return R12(`the dispatches API with inputs[target]=${value}`);
      if (JSON_PROD.test(value)) return R12('the dispatches API with a field holding "target": "prod"');
    }
    if (input) {
      if (inputFile !== '-') return R12(`the dispatches API with --input ${inputFile || '(none)'}, a file the gate doesn't read`);
      return stdinJsonProblem(cmd, ctx, 'the dispatches API with --input -');
    }
    return null;
  }

  if (method === 'GET') return null;
  if (new RegExp(`^repos/[^/]+/[^/]+/git/refs/heads/(${MAIN_ALT})$`).test(epPath)) {
    return `a ${method} to ${epPath.slice(epPath.lastIndexOf('heads/') + 6)}'s ref through the GitHub API ("${endpoint}") (rule R4)`;
  }
  // 00c FR-9: creating a ref that counts as main.
  if (/^repos\/[^/]+\/[^/]+\/git\/refs$/.test(epPath)) {
    if (input) return `a ${method} to git/refs with --input, so the gate can't see the ref (rule R4)`;
    if (fieldValues('ref').some(([, v]) => isMainName(v) || v.startsWith('@'))) return `creating a branch that counts as main through the GitHub API ("${endpoint}") (rule R4)`;
  }
  if (new RegExp(`^repos/[^/]+/[^/]+/branches/(${MAIN_ALT})(/.*)?$`).test(epPath)) {
    return `a ${method} to the main branch through the GitHub API ("${endpoint}") (rule R4)`;
  }
  // 00c FR-9 (gap G2): renaming any branch to one that counts as main.
  if (/^repos\/[^/]+\/[^/]+\/branches\/.+\/rename$/.test(epPath)) {
    if (input) return `a branch rename with --input, so the gate can't see the new name (rule R4)`;
    if (fieldValues('new_name').some(([, v]) => isMainName(v) || v.startsWith('@'))) return `renaming a branch to one that counts as main ("${endpoint}") (rule R4)`;
  }
  if (/^repos\/[^/]+\/[^/]+\/contents\/.+/.test(epPath)) {
    if (input) return `a ${method} to repository contents with --input, so the gate can't see the branch (rule R4)`;
    const onMain = `a ${method} to repository contents that may land on main through the GitHub API ("${endpoint}") (rule R4)`;
    // Only a body field named exactly `branch` can name another branch; a query branch can only add a block.
    const bodyBranches = [];
    fields.forEach((f, k) => {
      const eq = f.indexOf('=');
      if ((eq === -1 ? f : f.slice(0, eq)) === 'branch') bodyBranches.push({ v: eq === -1 ? '' : f.slice(eq + 1), typed: typed[k] });
    });
    if (bodyBranches.length === 0) return onMain;
    const unusable = (v) => isMainName(v) || v.trim() === '' || v.startsWith('@');
    for (const { v, typed: t } of bodyBranches) {
      if (unusable(v)) return onMain;
      if (t && /^(true|false|null|[+-]?\d+)$/.test(v)) return onMain; // gh -F sends these as non-strings
    }
    for (const pair of epQuery.split('&')) {
      const eq = pair.indexOf('=');
      let key = eq === -1 ? pair : pair.slice(0, eq);
      try { key = decodeURIComponent(key); } catch { /* compare as given */ }
      if (key !== 'branch') continue;
      let v;
      try { v = decodeURIComponent(eq === -1 ? '' : pair.slice(eq + 1)); } catch { return onMain; }
      if (unusable(v)) return onMain;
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

// --remote=<v>, or the next word after a bare --remote when it looks like a ref or a URL.
function remoteValues(args) {
  const out = [];
  for (let k = 0; k < args.length; k++) {
    const a = args[k];
    if (a.startsWith('--remote=')) out.push(a.slice('--remote='.length));
    else if (a === '--remote' && args[k + 1] !== undefined && (/^[a-z]{20}$/.test(args[k + 1]) || args[k + 1].includes('://'))) {
      out.push(args[k + 1]);
    }
  }
  return out;
}

function checkSupabase(args, ctx, assigns) {
  const pos = args.filter((a) => !a.startsWith('-'));
  const has = (a, b) => pos.some((p, k) => p === a && pos[k + 1] === b);

  if (has('config', 'push')) return "supabase config push, which changes a hosted project's settings (rule R8)";
  if (has('projects', 'delete')) return 'supabase projects delete, which deletes a hosted project and cannot be undone (rule R8)';

  const linkAt = args.indexOf('link');
  if (linkAt !== -1 && pos[0] === 'link') {
    const after = args.slice(linkAt + 1);
    let ref = flagValues(after, '--project-ref')[0];
    if (ref === undefined) {
      const LINK_VALUE_FLAGS = new Set(['-p', '--password', '--workdir', '--profile', '--dns-resolver', '-o', '--output']);
      for (let k = 0; k < after.length; k++) {
        const a = after[k];
        if (a.startsWith('-')) { if (LINK_VALUE_FLAGS.has(a)) k++; continue; }
        ref = a;
        break;
      }
    }
    if (!ref) return 'supabase link with no project ref, so the gate cannot tell which project it links (rule R11)';
    if (!ctx.allowed.has(ref)) return `supabase link to ${ref}, which is not an allowed project (rule R11)`;
    return null;
  }

  const remoteFlag = args.some((a) => ['--linked', '--remote', '--db-url'].includes(a.split('=')[0]));
  let label = null;
  let rule = 'R6';
  if (has('db', 'push')) label = 'supabase db push';
  else if (has('migration', 'repair')) label = 'supabase migration repair';
  else if (has('functions', 'deploy')) label = 'supabase functions deploy';
  else if (has('functions', 'delete')) label = 'supabase functions delete';
  else if (has('secrets', 'set')) label = 'supabase secrets set';
  else if (has('secrets', 'unset')) label = 'supabase secrets unset';
  else if (has('db', 'reset') && remoteFlag) {
    label = 'a reset of a hosted Supabase database (supabase db reset)';
    rule = 'R7';
  } else if ((has('migration', 'up') || has('migration', 'down')) && remoteFlag) {
    label = `supabase migration ${has('migration', 'up') ? 'up' : 'down'} on a hosted database`;
    rule = 'R7';
  }
  if (!label) return null;

  const problems = [];
  if (flagValues(args, '--db-url').length) problems.push('it uses --db-url');
  for (const v of remoteValues(args)) {
    if (v.includes('://')) problems.push('it uses a database URL with --remote');
    else if (/^[a-z]{20}$/.test(v) && !ctx.allowed.has(v)) problems.push(`--remote ${v} is not an allowed project`);
  }
  for (const ref of flagValues(args, '--project-ref')) {
    if (!ctx.allowed.has(ref)) problems.push(`--project-ref ${ref || '(missing)'} is not an allowed project`);
  }
  if (flagValues(args, '--workdir').length) problems.push("it uses --workdir, so the gate can't check the linked project");
  const supaVar = assigns.find((v) => v.startsWith('SUPABASE_'));
  if (supaVar) problems.push(`${supaVar} is set, which can point the CLI at another project`);
  const earlierVar = [...ctx.setVars].find((v) => v.startsWith('SUPABASE_'));
  if (earlierVar) problems.push(`${earlierVar} was set earlier in the same command, which can point the CLI at another project`);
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

// Same-command variables: export/declare/typeset/local/readonly operands, whatever the flags.
const DECLARERS = new Set(['export', 'declare', 'typeset', 'local', 'readonly']);

function analyseCommand(cmd, ctx, depth) {
  const { words, scripts, assigns } = unwrap(cmd.words);
  for (const s of scripts) {
    const what = analyseScript(s, ctx, depth + 1);
    if (what) return what;
  }
  if (!words.length) {
    // A stand-alone NAME=v command: the names count for every later command.
    for (const v of assigns) ctx.setVars.add(v);
    return null;
  }
  const prog = progName(words[0]);
  const args = words.slice(1);

  if (DECLARERS.has(prog)) {
    for (const a of args) {
      if (a.startsWith('-') || a.startsWith('+')) continue;
      const m = /^[A-Za-z_][A-Za-z0-9_]*/.exec(a);
      if (m) ctx.setVars.add(m[0]);
    }
    return null;
  }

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
  if (prog === 'git') return checkGit(args, ctx, assigns);
  if (prog === 'gh') return checkGh(args, ctx, cmd);
  if (prog === 'vercel' || prog === 'vc') return checkVercel(args);
  if (prog === 'supabase') return checkSupabase(args, ctx, assigns);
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

  // The linked ref is cached per directory, because a cd can change it within one command.
  const linkedCache = new Map();
  const ctx = {
    command, // the whole command line (R12 reads JSON inputs from it)
    cwd: typeof input.cwd === 'string' && isAbsolute(input.cwd) ? input.cwd : process.cwd(),
    allowed: readAllowedRefs(),
    setVars: new Set(), // names set earlier in this command line (add-only)
    linkedRef() {
      if (!linkedCache.has(this.cwd)) linkedCache.set(this.cwd, readLinkedRef(this.cwd));
      return linkedCache.get(this.cwd);
    },
  };
  const merge = MERGE_FORM.exec(command.trim());
  if (merge) {
    const why = mergeProblem(merge[1], merge[2]);
    if (why) block(`merging pull request ${merge[1]}: ${why} (rule R4)`);
    process.exit(0);
  }
  const what = analyseScript(command, ctx, 0);
  if (what) block(what);
  process.exit(0);
}

try {
  main();
} catch {
  block('the gate hit an internal error while checking this command');
}
