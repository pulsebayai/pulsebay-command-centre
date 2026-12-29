# The Amazon set-up for customer files (feature 16)

Two CloudFormation templates. Each is run in the browser by an owner of the account. Nothing here holds a password or a key.

| File | Account | What it makes |
|---|---|---|
| `backup.json` | the backup account, **first** | the locked copy, its key, and an email to both super admins for every removal, changed setting and root sign-in |
| `main.json` | the main account, second | the bucket, its key, the virus scan, the copying, and the app's user |

Both take `Use`:

| `Use` | What for | Lock | Backup |
|---|---|---|---|
| `drill` | the file restore test, made-up files | 1 day | yes |
| `test` | dev and staging, made-up files, a folder each | none | no: run `main.json` only |
| `real` | production | **90 days, which nobody can shorten or undo** | yes |

Order: `drill`, then the restore test, and only when that has passed, `real`. `test` can be made at any time.

Buckets and keys are kept when a stack is deleted. A bucket's name is used once in the whole world, so make `test` and `real` **before** the app with these names in its security header (`web/vercel.json`) goes live. If a name is taken, it is changed in both places.

The app's access key is made by hand in the console, for the one user in the stack, and goes straight into Supabase's secrets. It isn't in the template, because it would then show in the stack.

`tests/tools/aws-templates.test.mjs` works out who may do what, without an AWS account. Change it first.
