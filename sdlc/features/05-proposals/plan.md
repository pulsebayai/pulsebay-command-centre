# Plan: Proposals (05)
Spec: ./spec.md (not written yet) · Intent: ./intent.md · Status: stub (Stage 1; the plan is written at Stage 3a)

This file holds only the session log until Stage 3a.

## Session log

#### planner · Stage 1 intent draft · 2026-12-11
- Read: CLAUDE.md, product.md, architecture.md, roadmap.md (worktree and `origin/main`); `.claude/skills/ai-native-sdlc/SKILL.md` (Stage 1); 04 intent.md, spec.md (T1–T9, FR-3, API "05 interface", N8 note, proposed architecture changes 1–7, out of scope) and plan.md (N7/N8 notes); migrations `…000003_settings_reference.sql` (services, tariffs, locations columns, proposal settings), `…000004_leads.sql` (stages, `set_lead_stage`), `…000009_approval_requests.sql` (`check_approval_terms`, `insert_approval_request`, `approved_request_for`, `void_approval`); `web/src/staff/approvals/effect.ts`, `WithdrawSheet.tsx`; proposal mentions in `LeadDetail.tsx`, `Home.tsx`, `Tariffs.tsx`, `Followups.tsx`, `Locations.tsx`. `origin/docs/04-closeout` doesn't exist, so 04's architecture rules were read from 04 spec "Proposed architecture changes". The PRD v1.2 (Claude Docs) wasn't reachable from this session.
- Produced: `sdlc/features/05-proposals/intent.md` (draft, 10 questions for Sankar), this stub. Branch `feat/05-proposals` from `origin/main` 9bd7a69 (upstream unset so a bare push can't target `main`).
- State: done (waiting at the intent gate)
- Assumptions / open issues: [Certain] roadmap.md on `main` still shows 04 holding the schema lock; it must move to 05 on `main` with Sankar's OK. [Certain] 04's 05-interface is fixed (one request per version, `approved_request_for`, `void_approval` only from a `require()`-guarded definer function, lead-first lock order, `lead_overview` column freeze). [Certain] Sankar's 2026-12-10 zero-net decision ("Overall: same as tariff") is carried in as an intent item and metric 6. [Likely] Size is at the 2-week limit; fallback split 05a/05b is named in Constraints. [Uncertain] Whether PRD §4.3/§6.3 already settle questions 4, 5, 7, 8 or 9 differently; the orchestrator should check before the gate.
- Next: orchestrator — check the questions against PRD v1.2 §4.3 and §6.3; Sankar — answer (or confirm) the 10 questions at the intent gate; then orchestrator moves the schema lock from 04 to 05 on `main` and dispatches Stage 2 (architect, designer, then tester), with the architect deciding whether the DB enforces "every line shares a period".
