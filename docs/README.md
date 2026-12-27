# Design documents

The product and technical documents live as Claude Docs in the **Pulsebay Coworking** project on claude.ai, where Sankar and Raja comment on them:

- **Pulsebay Command Centre — PRD v1.2**: what the system does, the roles, the release plan (1a, 1b, 1c) and the decisions taken.
- **Pulsebay Command Centre — Technical design**: architecture, environments, database and security model, S3 file storage, the Hub link, email, and the pull-request plan for release 1a.

## Release 1a — pull requests

1. **Foundation** (merged): staff sign-in (email code + authenticator), roles, invites, team screen, audit log, the portal's front door.
2. **Settings and reference data** (merged): tariffs, services, locations, operating entities and billing models, landlords, lead lists, follow-up rules and holidays.
3. **Leads** (this PR): capture, pipeline, follow-ups, duplicate check, contact attempts, lost reasons, short-term enquiries.
4. Proposals: from the tariff, approval below tariff, PDF, sending by email.
5. Action list and timed rules: the daily "what's due" list and the scheduler.
6. Import of the Converted Leads sheet: dropped on 2026-12-27; the open leads are typed in.
