# Your steps: Supabase's new keys
27 December 2026 · Draft. **Start a part only when Claude asks for it in the thread.** Times are estimates.

**Never paste a key into a chat.** Copy each one straight from Supabase into GitHub or Vercel. If a page looks different from what is written here, stop and tell Claude.

## Part 1. Add the new keys (about 15 minutes, once)
Nothing changes for anyone yet, and the old keys keep working.

**A. Dev**
1. Open [dev's API keys](https://supabase.com/dashboard/project/jaqwsprupfztbsondmpc/settings/api-keys) (Supabase, the Gmail account, project **pulsebay-cc-dev**, Settings → API Keys).
2. If you see **Create new API keys**, press it. You should then have a **publishable** key and a **secret** key, both named `default`.
3. In another tab, open [GitHub's page for a new secret](https://github.com/pulsebayai/pulsebay-command-centre/settings/secrets/actions/new) and add these two:

| Name | Value |
|---|---|
| `DEV_SUPABASE_PUBLISHABLE_KEY` | dev's publishable key, starts with `sb_publishable_` |
| `DEV_SUPABASE_SECRET_KEY` | dev's secret key, starts with `sb_secret_` |

**B. Staging**
1. Open [staging's API keys](https://supabase.com/dashboard/project/texcenwknwziuqgunmzr/settings/api-keys) (project **pulsebay-cc-staging**) and do the same.
2. Add these two on GitHub:

| Name | Value |
|---|---|
| `STAGING_SUPABASE_PUBLISHABLE_KEY` | staging's publishable key |
| `STAGING_SUPABASE_SECRET_KEY` | staging's secret key |

**C. Vercel**
1. Open Vercel, project **pulsebay-cc**, **Settings → Environment Variables**.
2. Add `VITE_SUPABASE_PUBLISHABLE_KEY` with **staging's publishable** key, for **Preview only**. Never the secret key here: anyone who opens the site can see this value.

Leave every old entry where it is. Tell Claude "part 1 done".

## Part 2. Update staging
When Claude asks, run **Update staging** as usual: first with the box unticked, then ticked. If you haven't yet run it for the approval and proposal emails, this one run does both.

## Part 3. Switch off the old keys (about 5 minutes)
Only after Claude says that dev and staging are proven. It can be undone in the same place.
1. On [dev's API keys](https://supabase.com/dashboard/project/jaqwsprupfztbsondmpc/settings/api-keys), find the legacy keys (`anon`, `service_role`) and disable them.
2. Do the same on [staging's](https://supabase.com/dashboard/project/texcenwknwziuqgunmzr/settings/api-keys).
3. Tell Claude "part 3 done". Claude runs all the tests again. If something fails, Claude asks you to switch them on again.

You can then delete the four old GitHub secrets (`DEV_` and `STAGING_`, ending in `SUPABASE_ANON_KEY` and `SUPABASE_SERVICE_ROLE_KEY`) and Vercel's `VITE_SUPABASE_ANON_KEY`. That is tidying, not a must.

---

# For production: changes to `release-1a/owner-steps.md`
Not yet made there. The thread "Prepare the first release" keeps that file and gets this once the plan is approved.

- **Step 2, point 6** becomes: "Open **Settings → API Keys**. There must be a publishable and a secret key, both named `default`; press **Create new API keys** if they are missing. If legacy `anon` and `service_role` keys are listed, disable them now: nothing in production uses them. Don't send any key."
- **Step 3:** the commands stay the same. Both functions pick up the new keys by themselves.
- **Step 6, part A:** the second row becomes `VITE_SUPABASE_PUBLISHABLE_KEY`, "production's publishable key, starts with `sb_publishable_`. **Never** the one that starts with `sb_secret_`". There is no `VITE_SUPABASE_ANON_KEY` in production.
