# Troubleshooting

Find the symptom, then work through the check and the fix. Each row links to the page with the
details.

## Useful first checks

| Check | Command or place |
| --- | --- |
| Is the API up? | `make smoke URL=https://<distribution domain>` |
| Is the kill switch tripped? | `aws lambda get-function-concurrency --function-name plateful-<stack>-api` (0 = tripped) |
| Is the table Updating? | `aws dynamodb get-item --table-name plateful-<stack> --key '{"PK":{"S":"META#updating"},"SK":{"S":"META"}}'` (an item = Updating) |
| What did the API log? | CloudWatch → **Log groups** → `/aws/lambda/plateful-<stack>-api` |
| What did the last deploy do? | GitHub → **Actions** → **Deploy** → the run |

Run AWS CLI commands in AWS CloudShell (`us-west-2`), so no keys are on your machine.

## Runbooks

### The app and the API

| Symptom | Likely cause | Check | Fix |
| --- | --- | --- | --- |
| Editors see **Editing is paused.** while online; edits are greyed out | Kill switch tripped (spend alarm), or the API fails | Reserved concurrency of `plateful-<stack>-api`; the API's logs | Tripped: check the bill, then [reset the kill switch](cost-guard-and-kill-switch.md#reset-the-kill-switch). Otherwise read the logs. |
| Editors see **Updating — editing is back in a few minutes.** for a long time | A deploy failed after `make migrate`, so the table stayed Updating | The last Deploy run; the `META#updating` item | Fix and re-run the deploy, or run `make migrate-end STACK=<stack>` with the stack's credentials. See [Schema migrations](deploys-and-environments.md#schema-migrations). On staging, a failed backup drill does this too: [run it again](backups-and-restore.md#when-it-fails). |
| Every API call fails (CloudFront `502` or `503`); the API's logs say `The table is at schema version N, but this API handles M` | The API code and the table's schema differ (a rollback across a schema change, or a restore) | `META#schema` against `SCHEMA_VERSION` in `models.py` | Deploy code at the table's schema version. See [Roll back](deploys-and-environments.md#roll-back). |
| Sign-in answers `403` **That Google account isn't an editor here** | The email is not on the stack's Editor Allowlist, or Google says it is unverified | `/plateful/<stack>/editor-allowlist` | [Add the Editor](access.md#add-or-remove-an-editor). Wait 5 minutes. |
| Sign-in answers `401` **Sign-in failed: try again** | The ID token is not for this stack's client, or expired | `google-client-id` matches the client the browser used | Sign in again. Check the client ID. |
| Sign-in answers `503` **Sign-in isn't configured** | `google-client-id` or `session-hmac-key` still holds the placeholder | `aws ssm get-parameter --name /plateful/<stack>/google-client-id` (version 1 = placeholder) | Run wizard stage 12 or 13 |
| Sign-in answers `503` **Google can't be reached: try again later** | Google's keys could not be fetched | Retry | Wait and retry |
| The Google button fails with an origin error | The page's origin is not an authorized JavaScript origin | The OAuth client's origins | Add the origin (for example `http://localhost:<port>`). Wait a few minutes. |
| A signed-in Editor became a Visitor | Email removed from the allowlist, `session-hmac-key` replaced, or the cookie is a year old | The allowlist | Sign in again |
| An API write answers `403` with an empty or non-JSON body | OAC refused it: the request lacks `x-amz-content-sha256` of its body | Smoke check 12 | A client bug. The PWA and the CLIs send it; a custom script must too. |
| An API write answers `403` **Only an editor can do that** | No valid cookie or Service Token | Is the token right for this stack? | Sign in, or export the right `PLATEFUL_SERVICE_TOKEN` |
| Any request answers `403` from CloudFront, for every path, for minutes | The WAF rate limit blocks your IP (over 1,000 requests in 5 minutes) | Stop all tools on this network | Wait 5 minutes. Reduce parallel runs (e2e, bulk import, smoke, the watched browser). |
| An API write answers `429`, or CloudFront `502`/`503` | Lambda throttled: kill switch, or more than 3 calls at once | Reserved concurrency | Kill switch: reset it. Otherwise retry. |
| An API write answers `409` **Version conflict: reload and try again** | Another write changed the item first | None | The app reloads and shows the newer state. Try again. |
| Recipe photos do not show; `/images/…` answers `403` | The image is not in the images bucket (S3 answers 403 for a missing key through OAC) | `aws s3 ls s3://plateful-<stack>-images-<account>/images/<hash>.webp` | Copy it back from the backup bucket. See [Copy images back](backups-and-restore.md#copy-images-back). |
| Photos missing under local `make dev` only | Local images live in moto, which restarts with every reload | None | Expected. Under `make dev STAGING_PROFILE=…`, images come from staging. |
| The phone shows the old version after a deploy | The app switches to a new build when it comes back to the foreground, but only at a safe moment: not in Cooking mode, with a Timer, or with unsaved input | Leave Cooking mode, clear or finish the Timer and any open edit, then switch away and back | Switch to another app and back. Closing and reopening it also works. A schema change reloads it the same way. |
| The site shows `index.html` for an `/api/…` path | A behaviour or the SPA function is wrong | Smoke check 7 | Check `modules/site`. Only the default behaviour runs the SPA function. |
| Search engines index the site | `X-Robots-Tag` missing | Any smoke check prints it | Check the `noindex` function and the API's middleware |

### Deploys

| Symptom | Likely cause | Check | Fix |
| --- | --- | --- | --- |
| The deploy failed during `terraform apply` | A permission the deploy role lacks (`AccessDenied`), a resource conflict, or a timeout | The job log | `AccessDenied`: add the grant in `modules/github-deploy-role`, apply bootstrap with the wizard (stage 3), re-run the deploy. Other errors: fix and push. |
| The deploy stopped mid-apply (runner died, timeout) | Terraform may hold the S3 lock file | The log says `Error acquiring the state lock` on the next run | Make sure no deploy of that stack runs. Then delete the lock file in CloudShell: `aws s3 rm s3://plateful-tfstate-<account>/<stack>/terraform.tfstate.tflock`. Re-run the deploy. A half-applied stack converges on the next apply. If the table is left Updating, the next deploy's `migrate-end` closes it. |
| `deploy: no Content-Type for <file>: add its extension to content_type` | The bundle has a new file type | The file name | Add the extension to `content_type` in `scripts/deploy.sh` |
| `deploy: couldn't read <fn>'s reserved concurrency…` | The deploy role cannot call `GetFunctionConcurrency`, or AWS failed | The message | Re-run. If it repeats, check the deploy role's grants. |
| The deploy log says the kill switch is tripped | It is | The bill | Check the bill, then reset |
| `migrate: … newer than this code's N` | The table is at a newer schema than the build (a revert across a schema change) | `META#schema` | Fix forward. See [Roll back](deploys-and-environments.md#roll-back). |
| `backup-snapshot: no new snapshot … after 16 minutes, so the release stops here` | The snapshot function failed or ran too long | `/aws/lambda/plateful-prod-backup` | Fix the cause. Re-run the prod job. |
| The prod job waits | It needs your approval | **Review deployments** | [Approve a release](deploys-and-environments.md#approve-a-release) |
| The prod job never starts | Staging failed, or the run is not on `main` | The run's graph | Fix staging |
| Smoke: `FAIL /api/collection -> … X-Cache '…', want Hit from cloudfront` | The edge did not cache yet, or the Collection moved between tries | Run smoke again | Usually passes on a re-run. If it never passes, check the `/api/v/*` behaviour. |
| Smoke: `FAIL POST /api/sync: status 403, want 405` | OAC does not sign writes | The function URL's two Lambda permissions in `modules/site` | Re-apply the stack |
| Smoke: `FAIL /api/session …` | SSM read failed (permissions, KMS) or the API cannot start | The API's logs | Fix the cause in the logs |
| Smoke: status `000` | DNS or the distribution is not ready (first deploy) | Wait; smoke retries 6 times over a minute | Run smoke again after a few minutes |
| Kill switch test: `answers 403 before the test` | The WAF rate limit blocks the runner's IP | None | Re-run the job after 5 minutes |
| Kill switch test: `still reserves 3 after 240s` | The spend alarm wiring or the kill switch failed | `/aws/lambda/plateful-staging-kill-switch` | Fix it. If the API later reserves 0, reset it. |
| Kill switch test: `already reserves 0` | The switch is tripped | The bill | Reset, then re-run |
| e2e against staging fails | A real bug, or WAF pressure | The `staging-playwright-report` artifact | Fix the bug and push. If it is a timeout unrelated to the change, re-run the job once. |

### Recipe pipeline

| Symptom | Likely cause | Check | Fix |
| --- | --- | --- | --- |
| A Queued Ingest stays **waiting** | Nobody ran the Fallback Chain, or each run hits a temporary failure (`rate_limited`, `server_error`, `unreachable`) | Its reason in **Add a recipe**; `fallback run` output | Run `make fallback ARGS='run <BASE>'`. After a few still-waiting runs, paste the page in the app. |
| A Queued Ingest **needs a page** | Robots, blocked, a `404`, or no recipe the tools can read | Its reason | An Editor pastes the page's HTML in **Add a recipe**, or discards it |
| `fallback run` fails to start the browser | The toolchain image's browsers are missing | `make setup` | Run `make setup`, then again |
| `→ rejected, nothing written:` from `enrich apply` | The answer chose something not offered | The printed errors | Correct the answer; apply again. See [what apply checks](enrich-and-fallback.md#what-apply-checks-before-it-writes). |
| `its offer changed since the packet` | Another write changed the recipe or its candidates | None | Make a new packet and answer it |
| `The substitutes file doesn't match the recipes:` | A quote is not in the place it names | The listed quotes | Fix `substitutes.json` |
| `→ failed: 422 …` from `enrich apply` | The API refused the facts (for example another FDC release) | The detail | Rebuild from a current checkout so the FDC Snapshot matches the API's |
| Bulk import: `failed: the sheet isn't shared as anyone with the link can view` | Sheet sharing | The sheet's **Share** settings | Share as **Anyone with the link** → **Viewer** |
| Bulk import recipes stop at Awaiting Review | They were queued and finished by the Fallback Chain, or the model read them | The recipe's extractor | Expected. See [the Ingest Channel effect](bulk-import.md#the-ingest-channel-effect). |
| `Set PLATEFUL_SERVICE_TOKEN to the stack's service token` | Not exported, or not passed | `echo ${PLATEFUL_SERVICE_TOKEN:+set}` | Export it, then use a target that passes it |

### Backups and alarms

| Symptom | Likely cause | Check | Fix |
| --- | --- | --- | --- |
| Stale backup alarm email | A nightly failed or did not run | `/aws/lambda/plateful-<stack>-backup` | See [Stale backup alarm](backups-and-restore.md#stale-backup-alarm) |
| `backup pull` prints `No Backup Snapshot to save yet` | No snapshot in the bucket (new stack, or local `make dev`) | `aws s3 ls s3://plateful-<stack>-backup-<account>/snapshots/ --recursive` | Wait for the first nightly, or take one by hand |
| `backup pull`: `Couldn't download …: 403` | The 15-minute link expired (a very slow connection) | Run it again | It skips what it has. Run it again. |
| No alarm emails ever arrive | Subscriptions not confirmed | SNS console → the topic → **Subscriptions** | Run wizard stage 7. Confirm each email. |
| Billing alarm stays **Insufficient data** | Billing alerts are off, or the metric is new | Billing preferences | Turn on CloudWatch billing alerts (wizard stage 6) |

### Local development

| Symptom | Likely cause | Check | Fix |
| --- | --- | --- | --- |
| Every `make` target, and the pre-commit hook, fails with `all predefined address pools have been fully subnetted` | Old worktrees left their Compose networks behind | `docker network ls \| grep recipes-` | Run `make prune`. Always run `make clean` before you delete a worktree. |
| Disk fills up | Old worktrees' volumes and images | `docker system df` | `make prune` |
| Editors' language servers show unresolved imports | `node_modules` and `.venv` are Docker volumes, empty on the host | None | Expected. Trust `make check`. |
| `make dev STAGING_PROFILE=…` stops: set `STAGING_ACCOUNT_ID` | No account ID | `.aws-setup.env` | Set `STAGING_ACCOUNT_ID`, or run the wizard |
| `make dev` port in use | Another worktree's dev stack | None | `make dev DEV_PORT=5174` (add the origin to staging's OAuth client if you sign in) |
| `make browser` refuses the URL | It accepts only `http://localhost:<port>`, `http://127.0.0.1:<port>` or exactly `STAGING_URL` | `.aws-setup.env` | Use an allowed URL. Prod is always refused. |
| A volume seems stale (old dependencies) | Docker volume out of date | None | `make clean`, then run the command again |

## Related

- [Operate index](index.md)
- [Configuration reference](../reference/configuration.md)
- [CLI reference](../reference/cli.md)
