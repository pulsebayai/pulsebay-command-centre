# Intent: Move to Supabase's new keys
Author: Claude · Status: approved by the project coordinator, 2026-12-27 · Date: 2026-12-27
Roadmap item: 08-supabase-new-keys · Release: R1a, before production is created · Moves product metric: none (keeps the app running)

## Problem
The app, the `admin` function, the workflows and the tests sign in to Supabase with its two old keys, `anon` and `service_role`. Supabase is retiring them "in early 2027", weeks after our release. If production is built on them it may stop soon after go-live, or never start: Supabase's pages disagree on whether a new project still gets them.

## Proposed outcome
Dev, staging and production run on the new keys only: a *publishable* key in the browser and a *secret* key on the server. The old keys are switched off on dev and staging, which proves that nothing uses them. Production never uses them.

## What Supabase's documentation says (read 2026-12-27, from copies saved 1 to 27 December)
| Question | Answer | Confidence |
|---|---|---|
| When do the old keys stop? | The two current guides say deprecated "in early 2027", with no day, and don't say whether that means switched off. The older announcement says deleted "late 2026, TBC" | **Pages disagree.** Treat it as any day from January |
| Do new projects get them? | The announcement says that projects created from November 2025 don't. The current guides don't say | **Not confirmed.** This plan works either way |
| Do both kinds work side by side? | Yes, until we switch the old ones off. The migration guide says that switching off can be undone | Confirmed |
| Do existing projects have the new ones? | Only if someone pressed **Create new API keys** in the dashboard | Confirmed. I can't see whether dev and staging have them |
| What do functions receive? | `SUPABASE_PUBLISHABLE_KEYS` and `SUPABASE_SECRET_KEYS`, each a small JSON list with a key called `default`, beside the old variables | Confirmed, and seen in the local copy |
| Can Supabase still check callers before a function runs (`verify_jwt`)? | The new keys aren't sign-in tokens, so they must not be sent as one. An open Supabase change (PR 50301) says the check can't be passed by any *key* once the old keys are off. It doesn't mention signed-in *users* | **Unclear for users.** So we stop relying on it (T3) |
| Are sign-ins affected? | No. People keep their sign-in, and their tokens are signed separately. Moving to newer signing keys is a different, optional change | Confirmed |

One page about local and hosted differences (supabase/cli issue 8331) could not be read: the fetch service was at its limit.

## Users & systems affected
Nobody sees a change. Affected: the web app, `admin`, CI, the regression workflow, the local test script. `mailer` already prefers the new key (06b). Nothing in the database: its roles are still called `anon` and `service_role`, and no migration is needed.

## Success metrics
1. With the old keys switched off, the full dev and staging regressions pass, all 14 hosted checks included.
2. Production is created without an old key in Vercel, GitHub or a function.
3. The owner needs two short sittings before production, plus the usual **Update staging**.

## Constraints
- The old keys keep working until dev and staging are proven on the new ones.
- Secret keys go straight from Supabase into GitHub, typed by the owner. None in a chat.
- The merge must not change which migrations **Update staging** lists.

## Behaviour that must not change
Two-step sign-in, the fresh-code check, the 60-minute sign-out, invites and authenticator resets by super admins only, and who can read what.

## Out of scope
- New signing keys for sign-in tokens on dev and staging.
- Supabase's `@supabase/server` library: it refuses tokens signed the older way, and we need little of it.
- Separate named keys per use. One `default` key of each kind is enough.

## Open questions
None for the owner. The technical choices are in the spec.
