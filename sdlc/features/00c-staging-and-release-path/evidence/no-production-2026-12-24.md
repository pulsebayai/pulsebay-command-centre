# AC-2 (V1): the merge caused no production deployment
Checked 2026-12-24, after PR 19 merged to `main` as 4d8f745.

| Check | Result |
|---|---|
| Vercel's build of the merge commit | A Preview: run 51550503922's "Find the Preview" step found it by the commit's SHA, `Deployment 8816322768 ("Preview"): success`. That step accepts only `Preview` environments created by `vercel[bot]` |
| `vercel-production` | Unmoved at `3739eddecc674193c30ec83c4fa267a9b388b9d2` |
| Vercel's status on `vercel-production`'s commit | "Canceled by Ignored Build Step": nothing was deployed |

**Limits.** GitHub's deployments list answers 403 to this session's token, so the full list of environments (plan step 10a's command) was not read. Sankar was not asked to describe Vercel's Deployments page; the first deployment's `dpl_…` id is still not recorded. The production branch and Ignored Build Step settings are as Sankar confirmed them on 2026-12-22. They are checked again before the R1a promote (`sdlc/releases/README.md`, step 6).
