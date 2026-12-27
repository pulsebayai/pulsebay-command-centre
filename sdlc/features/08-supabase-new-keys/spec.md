# Spec: Move to Supabase's new keys (08)
Intent: ./intent.md · Status: approved by the project coordinator, 2026-12-27 · Date: 2026-12-27

## Decisions
| # | Recommendation | Why | Cost |
|---|---|---|---|
| T1 | **New names beside the old ones**, on GitHub and in Vercel | Nothing changes until code asks for the new names, and going back is one revert. Overwriting the old values would switch the nightly tests before the code is ready, and leave a name that says the wrong thing | The owner adds five values, the same number as overwriting |
| T2 | The app reads `VITE_SUPABASE_PUBLISHABLE_KEY`, else `VITE_SUPABASE_ANON_KEY` | Staging can't break between the merge and the owner's step, in either order | One line, removed later (T7) |
| T3 | **`admin` does its own sign-in check; Supabase's is turned off** (`verify_jwt = false`), as `mailer` has it | Supabase doesn't say whether its check keeps working for signed-in users once the old keys are gone. Today the database already decides every request with the caller's own token, and that check is the one that counts | One existing test line changes (C2). A call without a valid sign-in now reaches our code, which refuses it before using the secret key (AC-3) |
| T4 | `admin` prefers the new keys, else the old ones, as `mailer` does | It can be deployed before or after the owner creates the keys | Small duplicate of `mailer`'s rule; each function is deployed on its own |
| T5 | The build stops if a secret key is put in the app's key setting | The owner pastes this value by hand, and everything in the app is public | About ten lines in `vite.config.ts` |
| T6 | Tests keep their internal names `E2E_ANON_KEY` and `E2E_SERVICE_ROLE_KEY` | They name the database role, which hasn't changed. Renaming them touches many tests for no gain | A comment |
| T7 | The leftovers (old-key fallbacks in the app, `admin` and `mailer`) go with 1b's first change | Removing them now means another **Update staging** for the owner and edits in about 30 test files | A few unused lines until then |
| T8 | The old keys are switched off on dev **and** staging before production is created | The only real proof that nothing still uses them. It can be undone | One owner sitting, two clicks |

## Tried on a throwaway local copy (2026-12-27)
Supabase CLI 3.5.0, all 13 migrations. Nothing hosted was touched.

| Tried | Result |
|---|---|
| Publishable key alone reads leads | Refused, `42501`, exactly as the old key |
| Secret key: tables and sign-in administration | Works, whether or not it is also sent as a bearer token. So `row-counts.mjs` and its tests need no change; its snapshot ran green |
| `admin` on the new keys with `verify_jwt = false`: no sign-in | 401 "Sign in first." |
| … with the publishable key as a sign-in | 403, "permission denied for function check_invite_for_account" |
| … with a forged token, and with nonsense | 403 from the database, with raw technical text. FR-3 makes it readable |
| Browser tests (`e2e`, `smoke`) on the new keys, with that `admin` | 111 passed, 0 failed, 1 skipped. That includes signing in with both codes, and inviting someone through `admin`. Resetting an authenticator has no browser test, so AC-4 covers it |

**Not shown by this:** Supabase's hosted gateway, `mailer`, or anything with the old keys switched off. The dev and staging runs cover those.

## User stories & acceptance criteria
- **AC-1 App.** Given both settings, the app sends the new key. Given only the old one, it works as today. Given neither, it logs the same "Missing…" message with the new name.
- **AC-2 `admin` keys.** With `SUPABASE_PUBLISHABLE_KEYS` and `SUPABASE_SECRET_KEYS` present, `admin` uses their `default` keys. If one is missing, empty or unreadable, it uses the old key of that kind.
- **AC-3 `admin` refuses first.** With no sign-in, a key in place of a sign-in, or a forged, expired or non-super-admin token, `admin` answers 401 or 403 **and makes no call with the secret key**.
- **AC-4 `admin` unchanged otherwise.** Creating an account, an already existing login, and resetting an authenticator give the same answers as today.
- **AC-5 No leak.** `npm run build` fails when either key setting holds an `sb_secret_` key or an old `service_role` key. The message names the setting, never the value.
- **AC-6 Workflows.** `regression.yml` reads only `*_SUPABASE_PUBLISHABLE_KEY` and `*_SUPABASE_SECRET_KEY`. `ci.yml` and `local-e2e.sh` take `PUBLISHABLE_KEY` and `SECRET_KEY` from the local stack. The secret key stays in the same three steps as today.
- **AC-7 Proof.** Full dev and staging regressions are green on the new keys, and again after the old keys are switched off.

## Functional requirements
- **FR-1** `web/src/shared/supabase.ts`: T2.
- **FR-2** `web/vite.config.ts`: T5. It also refuses an old-style key whose role is `service_role`.
- **FR-3** `supabase/functions/admin/`: the logic moves from `index.ts` to `handle.ts`, with its two clients passed in, so the tests can run it (as `mailer`'s `send.ts`). A 401 from the database becomes 401 "Your session expired. Please sign in again."
- **FR-4** `supabase/config.toml`: `verify_jwt = false` for `admin`, with the reason.
- **FR-5** `regression.yml`, `ci.yml`, `scripts/local-e2e.sh`: AC-6.
- **FR-6** README.md, `web/.env.example` and `sdlc/releases/README.md`: new names. For production: the publishable key only, and the old keys switched off at once if the project has them.

## Data model changes
None. No migration, no schema lock.

## Security
- The secret key has the same power as `service_role` and stays where that is today: `admin`, `mailer` and the test process in GitHub.
- T3 removes an outer check. What remains: our own check for a sign-in, then the database's check of the token's signature, the super admin role, two-step sign-in and a code from the last 10 minutes. AC-3 tests the order.
- `mailer` switches to the new key by itself once dev and staging have one. The hosted check "email job ran" covers it.

## Backward compatibility
Old and new keys work together throughout. Order: owner adds the values, dev is tested from the branch, merge, **Update staging**, staging is tested, old keys off, both are tested again. To go back: switch the old keys on again, or revert the merge.

## Changes to existing tests
| # | File | Change | Why it isn't weaker |
|---|---|---|---|
| C1 | `tests/hooks/repo-config.test.mjs` (11 lines) and its fixture `regression-fr1.yml` (8 lines) | The secrets' names, and the build setting's name | Same rules, same steps, same exact comparison |
| C2 | `tests/tools/mailer-send.test.mjs`, line 215 | `admin`'s `verify_jwt` from `true` to `false`; the test's title | Replaced by AC-3's cases, which test the refusal itself |
| C3 | `tests/tools/local-e2e.test.mjs` | The stand-in for `supabase status` also returns the new keys, and those are expected | Still checks that the right key arrives and that none is printed |

## Test strategy
| AC | Test |
|---|---|
| 1 | new cases in a new file, `web/src/shared/supabase-key.test.ts` |
| 2, 3, 4 | new `tests/tools/admin-handle.test.mjs`; 4 is written first, against today's behaviour. Existing browser tests for Team |
| 5 | new `tests/tools/build-key-guard.test.mjs` |
| 6 | C1, C3, and one new check that no workflow or script reads the old names |
| 7 | GitHub runs, summaries copied to `evidence/` |

## Proposed architecture changes
In architecture.md, after the merge, on a documents-only change: the debt row on old keys is closed, and one decision-log row for T1 to T4.

## Risks
| Risk | Answer |
|---|---|
| A value is pasted in the wrong place | The build guard for the public one. A wrong GitHub value fails the first check in the run, before any test |
| Vercel uses a new setting only for builds made after it was added | The merge itself makes a new build |
| Something outside the repository uses an old key | None known. Switching off shows it, and it can be undone |
| Supabase retires the old keys before we finish | Only dev and staging would stop, until this is merged |

## Out of scope
As in the intent.
