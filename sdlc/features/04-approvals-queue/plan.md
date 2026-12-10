# Plan: Approvals queue (04)
Spec: ./spec.md (draft, Stage 2 merged 2026-12-10) · Intent: ./intent.md · Status: stub (Stage 1; the plan is written at Stage 3a)

This file holds only the session log until Stage 3a.

## Session log

#### planner · Stage 1 intent draft · 2026-12-09
- Read: CLAUDE.md, product.md, architecture.md, roadmap.md; `.claude/skills/ai-native-sdlc/SKILL.md` (Stage 1); 00b intent.md and plan.md (format, lock wording); migrations `…000001_foundation.sql` (`require`, `mfa_fresh`, `is_super`, `business_events`), `…000003_settings_reference.sql` (tariffs, `set_setting` keys and defaults), `…000004_leads.sql` (`lead_overview.close_or_extend`, close/won/reopen/follow-up functions), `…000008_rls_policy_initplans.sql`; `web/src/staff/leads/LeadDetail.tsx`, `web/src/staff/pages/Home.tsx`, `web/src/staff/auth/Reverify.tsx`, `web/src/staff/settings/Tariffs.tsx`, `web/src/staff/settings/Followups.tsx`. The PRD v1.2 (Claude Docs) wasn't reachable from this session.
- Produced: `sdlc/features/04-approvals-queue/intent.md` (draft), this stub.
- State: done (waiting at the intent gate)
- Assumptions / open issues: [Certain] There is no extend action today; the flag is derived in `lead_overview` and only "Lost" clears it. [Certain] roadmap.md still lists the schema lock as 00b; it must move to 04 on `main` with Sankar's OK. [Likely] The tariff hint ("Deposits and notice follow the tariff unless Sankar or Raja approve otherwise") means price exceptions cover price, deposit and notice. [Uncertain] Whether PRD 4.3 / 6.2 / 6.3 / 7 already settle questions 2, 5, 6 or 7 differently.
- Next: Sankar — answer the 13 "Questions for Sankar" in intent.md (or confirm the recommendations) at the intent gate; then orchestrator moves the schema lock to 04 on `main` and dispatches Stage 2 (architect and designer).

#### planner · Stage 1 intent revised against PRD v1.2 · 2026-12-09
- Read: PRD v1.2 facts relayed by the orchestrator (§4.3 permissions and scope rule, §6.1 Home queue, §6.2/6.3 close-or-extend and price exception, data model ApprovalRequest, email table, risk table, R1a acceptance); intent.md (first draft).
- Produced: intent.md revised. PRD quotes added; a "Settled by PRD v1.2" section (who approves, rejected price, approval scope and voiding, R1a types, notifications); questions cut from 13 to 9; Q7 now recommends (b), extension end to end with price/deposit types defined for 05; notice period is an open question; deposit change is in R1a scope.
- State: done (waiting at the intent gate)
- Assumptions / open issues: [Certain] A price approval is tied to one proposal version (§4.3), so it can't be wired before 05. [Likely] Notice belongs with 05's proposal approval. [Uncertain] Whether the PRD wants a reason on extension decisions (§4.3 says only "Approve").
- Next: Sankar answers or confirms the 9 questions in intent.md; then the orchestrator moves the schema lock to 04 on `main` and dispatches Stage 2.

#### orchestrator · session end · 2026-12-09
- Intent (b2f0e6f, revised against PRD v1.2 in 00367e5) waits at the intent gate: 9 questions for Sankar, each with a recommendation. Not pushed.
- Next session: Sankar answers the 9 questions; after docs PR #14 merges (schema lock released), claim the schema lock for 04 on `main`, then Stage 2 (architect + designer).
- Open from 00b: 12a email arrival time (run 48356498185); 12b three scheduled nightlies from 2026-12-10 02:00 IST (save each summary to 00b `evidence/`).
- Local e2e now works from a worktree without `supabase/.temp` (316 passed, 3.3 min).

#### orchestrator · intent gate · 2026-12-10
- Sankar confirmed all 9 recommendations in intent.md as written (Q7 = option b; Q8 = notice approval with 05). intent.md status → approved.
- Sankar is merging docs PR #14 (00b closeout, releases the schema lock). Next: a docs PR on `main` that moves the schema lock to 04, then Stage 2 (architect + designer in parallel; tester writes the test strategy).
- Note: no scheduled Regression run fired at 02:00 IST on 2026-12-10 (GitHub shows 0 schedule-event runs). Recheck after the 2026-12-11 02:00 IST slot; if it's missing again, investigate under 00b 12b.

#### designer · Stage 2 UX flows & screens · 2026-12-10
- Read: CLAUDE.md, product.md, architecture.md (UI rules), intent.md (approved), this plan's log; `web/src/shared/ui.tsx`, `shared/format.ts`, `staff/Layout.tsx`, `staff/pages/Home.tsx`, `staff/pages/Team.tsx`, `staff/leads/LeadDetail.tsx`, `staff/leads/LeadsPage.tsx`, `staff/auth/Reverify.tsx`, settings refusal pattern. `sdlc/product/references/` doesn't exist, so no ui-reference.md was created or changed.
- Produced: `sdlc/features/04-approvals-queue/spec-ux.draft.md` (flows A ask, A4 withdraw, C queue and decision; lead-page banner, Extensions card and history; Home "Approvals" and "My requests"; nav count; commercial-effect block; named states S-…; exact copy; AC-U1–AC-U10; data needs; open questions A-1–A-6, P-1–P-5). Commit pending: the designer has no shell, so the orchestrator commits it with this entry.
- State: done
- Assumptions / open issues: [Certain] Decisions happen only on `/approvals`, so the fresh-code check and "already decided" handling live in one place; the lead page links there. [Certain] The old banner sentence "Super-admin extensions arrive with the approvals queue." is removed; any test asserting it must be updated by the tester. [Likely] One waiting extension per lead (A-1). [Likely] AC-U3 (focus moves, is trapped and returns) needs a change to the shared `Sheet` (P-1). [Uncertain] Behaviour when a waiting lead stops being flagged, or its date passes before a decision (P-2, P-3); the draft recommends notes and a disabled Approve, not auto-closing.
- Next: orchestrator — commit the draft and this entry, merge the draft into spec.md's "UX flows & screens"; architect — answer A-1–A-6; planner — take AC-U1–AC-U10 into the AC list and settle P-1–P-5 (P-2, P-3, P-5 are functional, so they go to Sankar).

#### architect · Stage 2 technical draft · 2026-12-10
- Read: CLAUDE.md, product.md, architecture.md, roadmap.md (main: schema lock 04); intent.md (approved), this plan's log; migrations 000001–000008 (`require`, `mfa_fresh`, `is_super`, `audit_row`, `log_event`, `set_reason`, working-day helpers, `setting_int`, `lead_overview`, close/won functions, 00b grants and InitPlan policies); `tests/{run.sh,reset.sh,shim.sql,grants.sql,rls.sql,leads.sql}`, `tests/db-junit.mjs` (MIN_CHECKS 362), `tests/parity/manifest.sql`, `regression.yml` parity step, `web/e2e` run-scope and service-client use; `LeadDetail.tsx`, `Home.tsx`, `leads/data.ts`, `Layout.tsx`, `main.tsx`, `Reverify.tsx`; 00b spec (format).
- Produced: `sdlc/features/04-approvals-queue/spec-arch.draft.md` (ACs 1–18, FR-1 full migration `20261210000009_approval_requests.sql`, FR-2–4, NFRs, data model, existing code, back-compat, API incl. the 05 and 06 interfaces, proposed architecture.md items, risks, out of scope).
- State: done
- Assumptions / open issues: [Certain] One table with write-once decision columns (guard trigger), status derived in `approval_overview`; won/lost close waiting requests by trigger on `leads`, so lead functions stay unchanged; no `service_role` grants, so `tests/grants.sql` stays unedited. [Certain] `tests/rls.sql`'s "exactly 38 policies" check must be updated, equally strictly, to 40, and `MIN_CHECKS` raised. [Likely] Q4 read as: silence isn't reset by an extension, so a still-silent lead is flagged again on `extend_until + 1`; overdue from the 3rd working day after the request (Mon → Thu). [Uncertain] Self-approval blocks only the requester, not the lead owner (Q1's example is ambiguous). [Uncertain] FR-1 SQL wasn't executed (no Postgres server in this workspace); the tester's first red run proves it, and fixes before any hosted push are an architect amendment.
- Next: orchestrator — merge with the designer's UX section into spec.md, list conflicts (copy of DB messages, any leads-list "Extended" badge, the three functional readings above) for Sankar's gate; then tester writes the Test strategy against AC-1–18.

#### architect · Stage 2 merge and FR-1 proof · 2026-12-10
- Read: `spec-ux.draft.md` (e7bca1f), `spec-arch.draft.md` (725e8d2), `web/src/shared/{supabase.ts,format.ts,ui.tsx}`, `web/src/staff/settings/data.ts` (`useAction`), `tests/foundation.sql` helpers.
- Produced: `sdlc/features/04-approvals-queue/spec.md` (both drafts merged; drafts deleted). FR-1 revised to the designer's copy, with hint codes (`refuse()`), `lead_extension_state`, `closed_because`, `decision_working_days`, overdue `>` setting, Approve refused once the date is today or earlier (P-3), reason ≥ 10 for asking. A-1 to A-6 answered; copy alignment and the designer's readings listed; 7 open questions for Sankar; planner notes (P-1).
- Proof: Postgres 16.16 in Docker (`pb-04arch`, port 5434, stopped afterwards), scratch copy only. Shim + all 9 migrations + seed applied; every migration re-run twice with no error; `tests/run.sh` failed only on rls.sql "exactly 38 policies" (as specified); with the equally strict 38 → 40 update on the scratch copy, exit 0 and 362 ok, including the `act`-aggregate plan check. Behavioural smoke run (made-up data, incl. a two-session decide race) all passed. The first draft failed the proof: appending columns to `lead_overview` broke migration 4's second run ("cannot drop columns from view"); fixed by moving those columns to `lead_extension_state`.
- State: done
- Assumptions / open issues: [Certain] No migration may change `lead_overview`'s column list while migration 4 is re-run in CI; architecture.md's `lead_overview` rule is wrong as written (Proposed architecture changes item 4) and matters for 07. [Likely] Database-built copy couples wording to the migration; the hint codes keep screen logic independent. [Uncertain] The `en-IN` "Sept" vs Postgres "Sep" mismatch (cosmetic).
- Next: orchestrator — Stage 2 gate with Sankar on Q1–Q7 in spec.md; planner rules on P-1 scope; tester writes the Test strategy (AC-1 to AC-19, AC-U1 to AC-U10), including the rls.sql 38 → 40 update and the new `MIN_CHECKS`.
