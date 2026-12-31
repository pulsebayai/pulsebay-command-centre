# Product: Pulsebay Command Centre
Owner: Sankaranand (Sankar) · Mode: existing · Status: approved · Updated: 2026-12-31

## Vision
One internal system that runs every Pulsebay customer from first enquiry to final exit. Every open item has an owner, a next action and a due date, and the home screen is the list of what's due.

## Target users
- **Pulsebay staff** (front desk, client and billing team): leads, follow-ups, proposals; later onboarding, agreements and invoice periods.
- **Super admins** (Sankar, Raja): commercial control, approvals, team and settings.
- **Landlord partners**: their own locations only, never leads or KYC.
- **Client contacts** (from release 1b): the onboarding portal at onboard.pulsebay.in.

## Core problem
Customers are tracked across the Master Companies sheet, the Converted Leads sheet, inbox threads and Drive folders. Follow-ups depend on memory, so leads go cold without anyone noticing. Prices below tariff go out without approval, and KYC sits in ad-hoc folders. The cost is lost deals, unbilled periods, compliance exposure (DPDP, Aadhaar) and owner time spent chasing status.

## Product metrics
| # | Metric | Target | Baseline |
|---|---|---|---|
| M1 | Open long-term leads with an owner and a next follow-up date | 100% | not measurable in the sheet today |
| M2 | New leads first contacted within 1 working day (median time to first contact tracked) | ≥ 90% | not measured today |
| M3 | Sent proposals that start the day 2, 5, 10 and 20 follow-up plan | 100% | not measured today |
| M4 | Leads tracked in the Converted Leads sheet after release 1a | 0 (sheet read-only) | sheet in daily use |

Later releases add customer-master, onboarding and billing-period metrics (PRD v1.2, section 1.2).

## Principles
1. **Command Centre owns customer identity and commercials.** Hub owns tickets and rooms and gets only a minimal projection. No KYC in Hub.
2. **Statuses are worked out, not typed.** They come from events, dates and workflow steps. Every work item has an owner and a due date.
3. **History is kept.** Prices, billing models and activity are versioned or append-only. Nothing is overwritten.
4. **Least privilege, privacy by design.** Each role sees only what it needs. Masked Aadhaar only. Two-step sign-in for every staff user.
5. **Delivered in steps.** Each release replaces part of a sheet and works on its own. Desktop first; action list, approvals and lookup also work on phones.

## Non-goals (Phase 1)
- Ticket handling or meeting-room booking (stay in Hub).
- Zoho Books sync, branded proposal PDFs, commission reports (Phase 2).
- Live seat and cabin inventory.
- Automated e-sign and e-stamping.
- AI features such as KYC extraction.
- Virtual office (service stopped).

## Current state
- **Users:** release 1a is live at cc.pulsebay.in since 2026-12-31. Staff and the open leads come in next (`sdlc/releases/R1a/go-live-checklist.md`). Real data only in production; dev and staging hold made-up data.
- **Must not break:**
  - two-step sign-in (email code, then authenticator), the fresh-code check and the 60-minute idle sign-out;
  - super-admin team management and the audit log;
  - versioned prices and billing models, never overwritten;
  - lead rules: an owner and follow-up date on every open lead, the duplicate check, and append-only history;
  - landlords never see leads, settings or KYC.
- **Top complaints:** none from users yet. Testing found a scroll lock after saves, now fixed.
