# Intent: Name the billing firm on every proposal (11)
Status: approved by the project coordinator · 2026-12-28 · Release 1a · Branch: `claude/project-thread-1an59d`

## Problem
A proposal doesn't say that it isn't binding, that a contract needs a signed agreement, or which of the three firms will bill. A client could treat it as a contract, or be surprised by an invoice from a firm they have never heard of.

## Decision already made
Sankar, 2026-12-28 ("1 to 7 yes", point 4): "Every proposal says it isn't a binding offer, that a contract needs a signed agreement, and which firm will bill." Needed before release 1a. A lawyer still confirms it before real client data goes in.

## Outcome
All three forms a client can receive (the printable page, "Copy text" and the proposal email) carry both sentences and name the billing firm for each location. Nobody can switch this off, edit it or empty it by accident.

## What I checked
- **None of the three forms says any of it today.** The standard terms setting holds one sentence, about GST.
- **The standard terms setting can't do this job.** A super admin can edit or empty it, and each draft keeps a copy from its last save, so older drafts would go out without the new words.
- **The app already knows the firm.** Settings, "Entities & billing", holds a dated billing firm for each location, started from PRD 6.8: Pulsebay Private Limited for HQ, ECR and Mudaliarpet; Boulevard Coworking for Boulevard; M/s. Coworking White Town for White Town. Exact names are checked with the CA before go-live (checklist A8 and D7).
- **A new location can be added without a billing firm.**

## Not included
Agreements, invoices, GST numbers or addresses of the firms on proposals, and any change to the standard terms setting.
