# Plan: Approvals queue (04)
Spec: ./spec.md (not written yet) · Intent: ./intent.md · Status: stub (Stage 1; the plan is written at Stage 3a)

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
