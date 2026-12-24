# 00c C1 · CSP click-through (FR-6.3) · 2026-12-23

- **Who:** Sankar, by hand, browser console open, "Preserve log" on, console filtered on `Content-Security`.
- **Where:** Preview of the pushed branch head e3930bc, `https://pulsebay-aian9riwu-pulsebay-ai.vercel.app` (staging Supabase). The `main` alias was not used: `main` serves no CSP yet.
- **Header served** (checked by the orchestrator with `curl -sI`): `content-security-policy-report-only: default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; …` (phase 1 value, unchanged by 8c apart from the key).
- **Route list followed:** sign in (email code, authenticator); Home; Leads; one lead; Enquiries; Approvals; Team; every Settings tab; then, in a private window, a fresh invitee's first sign-in up to the authenticator enrol screen (QR code).
- **Result reported by Sankar:** "no CSP message". 0 CSP console lines on any route.
- **Consequence:** step 8a done; nothing for the architect; 8c (f10bb18) may be pushed and 8e S2 dispatched.
