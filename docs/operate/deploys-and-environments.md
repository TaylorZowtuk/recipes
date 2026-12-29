# Deploys and environments

A push to `main` releases Plateful: one build goes to staging, is tested there, and then goes to
prod after you approve it. This page explains each job and step, how to deploy by hand, and how to
roll back.

## The pipeline

[`.github/workflows/deploy.yml`](../../.github/workflows/deploy.yml) runs on every push to `main`,
and on **Run workflow** (`workflow_dispatch`).

```mermaid
flowchart TB
    push[Push to main] --> build
    subgraph build[Job: build]
        b1[make build] --> b2[Upload artifact 'release':<br/>lambda.zip + frontend/dist]
    end
    build --> staging
    subgraph staging[Job: staging, environment staging]
        s1[make migrate STACK=staging] --> s2[make deploy STACK=staging]
        s2 --> s3[make migrate-end STACK=staging] --> s4[make smoke URL=staging]
        s4 --> s5[make kill-switch-test STACK=staging] --> s6[make e2e against staging]
    end
    staging --> gate{You approve<br/>the prod environment}
    gate --> prod
    subgraph prod[Job: prod, environment prod]
        p1[make backup-snapshot STACK=prod] --> p2[make migrate STACK=prod]
        p2 --> p3[make deploy STACK=prod] --> p4[make migrate-end STACK=prod]
        p4 --> p5[make smoke URL=prod]
    end
```

### Jobs

| Job | Needs | Environment | Timeout | Concurrency group | What it does |
| --- | --- | --- | --- | --- | --- |
| `build` | Nothing | None | 20 min | None | `make build` in the toolchain container. Uploads `backend/dist/lambda.zip` and `frontend/dist/` as the `release` artifact. |
| `staging` | `build` | `staging` | 60 min | `deploy-staging` | Downloads `release`, assumes staging's deploy role, then the six steps below |
| `prod` | `build`, `staging` | `prod` | 60 min | `deploy-prod` | Runs only on `refs/heads/main`. Waits for the required reviewer. Downloads the same `release` (never rebuilds), assumes prod's deploy role, then the five steps below. |

### Staging job steps

| Step | Command | Fails when |
| --- | --- | --- |
| 1 | `make migrate STACK=staging` | The table is at a newer schema than this build, or a write fails. See [Schema migrations](#schema-migrations). |
| 2 | `make deploy STACK=staging` | Terraform fails, or the bundle has a file type with no known Content-Type |
| 3 | `make migrate-end STACK=staging` | The `META#updating` delete fails |
| 4 | `make smoke URL=<staging URL>` | Any [smoke check](#smoke-checks) fails 6 times |
| 5 | `make kill-switch-test STACK=staging` | The switch does not trip, the API is not throttled, or the PWA does not serve. See [Cost guard and kill switch](cost-guard-and-kill-switch.md#the-kill-switch-test). |
| 6 | `make e2e` with `E2E_BASE_URL=<staging URL>` | A test tagged `@deployed` fails on `iphone-light` or `desktop-dark`. The Playwright report is uploaded as `staging-playwright-report`. |

Steps 1 to 6 are one job on purpose: no newer run can deploy between this run's deploy and its tests.

### Prod job steps

| Step | Command | Fails when |
| --- | --- | --- |
| 1 | `make backup-snapshot STACK=prod` | No new `snapshots/pre-release/` file lands within 16 minutes. The release stops here, before any change. |
| 2 | `make migrate STACK=prod` | As for staging |
| 3 | `make deploy STACK=prod` | As for staging |
| 4 | `make migrate-end STACK=prod` | As for staging |
| 5 | `make smoke URL=<prod URL>` | As for staging |

### Credentials

Each deploy job uses `aws-actions/configure-aws-credentials` with the environment's variables and its one secret:

| Name | Use |
| --- | --- |
| `DEPLOY_ROLE_ARN` (secret) | The role the job assumes through GitHub OIDC (`id-token: write`). It is a secret only so that the public logs hide the account ID in it. |
| `AWS_REGION` | `us-west-2` |
| `TF_STATE_BUCKET` | Passed to every make target that runs Terraform |

No AWS key is stored in GitHub. A deploy role trusts only jobs that run in its own GitHub
environment, and both environments allow only the `main` branch.

## Approve a release

1. Open the repo on GitHub → **Actions** → **Deploy** → the run.
2. Wait for the `staging` job to pass.
3. Optional: open staging's URL on a phone and check the change, or run
   [the backup drill](backups-and-restore.md#the-backup-drill) to check it on the household's data.
4. Select **Review deployments**.
5. Select **prod**.
6. Select **Approve and deploy**.

**Result:** the `prod` job starts with the pre-release Backup Snapshot.

| Option | What it does | When to use it | What it changes elsewhere |
| --- | --- | --- | --- |
| Approve | Deploys the tested build to prod | Staging passed and looks right | The household gets the release |
| Reject | Ends the run; prod stays as it is | Staging shows a problem | Nothing. Fix it on `main`; the next push starts a new run. |
| Do nothing | The run waits for the reviewer until GitHub's environment wait limit ends it | You are not ready | A newer run queued behind it replaces it in the `deploy-prod` group |

## Concurrency

| Rule | Effect |
| --- | --- |
| One deploy at a time per stack | Groups `deploy-staging` and `deploy-prod` |
| `cancel-in-progress: false` | A running apply is never cancelled, so the state is never left locked or half-applied |
| Queued runs | GitHub keeps one pending run per group. A newer run replaces an older pending one. |
| The **Kill switch reset** and **Restore** workflows | Use the same group as the stack's deploy, so they never run during a deploy |
| The **Backup drill** workflow | Uses `deploy-staging`, so a deploy to staging waits until the drill ends |

## What `make deploy` does

[`scripts/deploy.sh`](../../scripts/deploy.sh) is the whole deploy, in CI and by hand. It never
builds.

```mermaid
flowchart TB
    a[Check lambda.zip, dist/index.html,<br/>TF_STATE_BUCKET] --> b[terraform init<br/>-backend-config=bucket=…]
    b --> c{API reserves 0?}
    c -->|yes| d[apply with<br/>kill_switch_tripped=true]
    c -->|no| e[apply]
    d --> f[Check every file in dist<br/>has a Content-Type]
    e --> f
    f --> g[Upload assets/* immutable]
    g --> h[Upload other files no-cache]
    h --> i[Upload index.html no-cache]
    i --> j[Write .deploy/&lt;stack&gt;.env:<br/>url=https://…]
```

| Stage | Detail |
| --- | --- |
| Checks | `backend/dist/lambda.zip` and `frontend/dist/index.html` exist, and `TF_STATE_BUCKET` is set |
| Apply | With `CI` set: `-input=false -auto-approve`. By hand: Terraform shows the plan and asks. |
| Kill switch | It reads the API's reserved concurrency first. If it is 0, it applies with `-var kill_switch_tripped=true`, so the apply keeps the API at 0, and says so. |
| Upload order | `assets/*` with `Cache-Control: public, max-age=31536000, immutable`, then every other file except `index.html` with `no-cache`, then `index.html` with `no-cache` |
| Content-Type | From the file extension: `.html`, `.js`, `.mjs`, `.css`, `.json`, `.map`, `.webmanifest`, `.txt`, `.svg`, `.png`, `.ico`, `.webp`, `.woff2`, `.woff`. Any other extension fails the deploy before anything uploads. |
| Old files | Never deleted. Phones on the last release, and their service workers, still ask for old assets. |
| Invalidation | None. `no-cache` files revalidate within 1 s, and asset names change with their content. |
| Output | `.deploy/<stack>.env` with `url=https://<distribution domain>`, which the workflow reads |

!!! warning "Race with the kill switch"
    The script reads the reserved concurrency before the apply refreshes state. If the kill switch
    trips in that window (about 10–30 s), the apply undoes the trip, and the alarm does not fire
    again. After a deploy that overlapped a spend alarm email, check the API still reserves 0.

## Schema migrations

Every deploy runs `make migrate` before `make deploy` and `make migrate-end` after it
([`scripts/migrate.sh`](../../scripts/migrate.sh), `python -m recipes.migrate`).

| Table state | `make migrate` | Users see |
| --- | --- | --- |
| No `table_name` output (stack never deployed) | Skips | Nothing |
| No `META#schema` (fresh table) | Does nothing | Nothing |
| At this build's schema version | Does nothing, opens no window | Nothing (most deploys) |
| Older schema version | Puts `META#updating`, waits 45 s, upgrades each old item (2 RCU, 4 WCU), moves `META#schema` up | Editors see **Updating — editing is back in a few minutes.** Writes get `503`. |
| Newer schema version | Fails with `SchemaMismatch` and writes nothing | Nothing |

`make migrate-end` deletes `META#updating`. A failed deploy leaves the table Updating until a later
deploy's `migrate-end`, or until you run `make migrate-end STACK=<stack>` by hand. This is on
purpose: once `META#schema` has moved, the old API refuses to start. See the
[Updating window ADR](../adr/2026-12-13-updating-window-and-migrate-in-deploy.md).

## Smoke checks

[`scripts/smoke.sh`](../../scripts/smoke.sh) checks a deployed stack through CloudFront. Each check
tries up to 6 times, 10 s apart. Every check also needs `X-Robots-Tag: noindex`.

| # | Request | Expects | Proves |
| --- | --- | --- | --- |
| 1 | `GET /week` | `200`, `text/html` | SPA routing on the default behaviour |
| 2 | `GET /robots.txt` | `200`, `text/plain`, `no-cache` | Static files and their upload headers |
| 3 | `GET /sw.js` | `200`, `text/javascript`, `no-cache` | The service worker is served |
| 4 | `GET /manifest.webmanifest` | `200`, `application/manifest+json`, `no-cache` | The PWA manifest |
| 5 | `GET /index.html` | `200`, `text/html`, `no-cache` | The entry page |
| 6 | The first `/assets/*.js` named in `index.html` | `200`, `text/javascript`, `max-age=31536000`, `immutable` | Content-hashed assets |
| 7 | `GET /api/does-not-exist` | `404`, `application/json`, body has `"detail"` | `/api/*` reaches FastAPI, not `index.html` |
| 8 | `GET /api/sync` | `200`, `application/json`, body has `"collection_version"` | The API and DynamoDB answer |
| 9 | `GET /api/collection`, following its `307` | `200`, `application/json` | The versioned Collection read (fills the edge cache) |
| 10 | The same again | `200`, `immutable`, `X-Cache: Hit from cloudfront`, body has `"favorite_sites"` | CloudFront caches the current Collection version |
| 11 | `GET /api/session` | `200`, `application/json`, `no-store`, body has `"google_client_id"` | The API reads its SSM parameters (with KMS decryption) |
| 12 | `POST /api/sync` with `x-amz-content-sha256` of the empty body | `405`, `application/json`, body has `"Method Not Allowed"` | OAC signs writes. A `403` here means it did not. |

The script prints `ok` or `FAIL` per check and exits 1 if any failed.

## After a release

1. Open the prod URL on a phone.
2. Switch away from the installed app and back. A new build takes over on return, unless Cooking mode, a Timer or unsaved input is open.
3. Check the Recipes tab loads.

## Deploy by hand

Deploy by hand only when CI cannot, for example a stack's first apply that needs a grant the deploy
role does not have yet.

!!! warning
    A manual deploy needs AWS credentials that can change the stack. For prod that means temporary
    admin credentials, which break the rule that nothing local holds prod credentials. Prefer a fix
    on `main` and a normal run.

1. Put temporary credentials and the state bucket in your shell. `read -rs` keeps each key out of
   your shell history; paste the value, then press ++enter++:

    ```sh
    read -rs AWS_ACCESS_KEY_ID && export AWS_ACCESS_KEY_ID
    read -rs AWS_SECRET_ACCESS_KEY && export AWS_SECRET_ACCESS_KEY
    read -rs AWS_SESSION_TOKEN && export AWS_SESSION_TOKEN
    export AWS_REGION=us-west-2 AWS_DEFAULT_REGION=us-west-2
    export TF_STATE_BUCKET=plateful-tfstate-<account id>
    ```

2. Build the release:

    ```sh
    make build
    ```

3. For prod only, take a pre-release snapshot. If it fails, stop:

    ```sh
    make backup-snapshot STACK=prod
    ```

4. Open the Updating window if the schema changed (it does nothing otherwise):

    ```sh
    make migrate STACK=<stack>
    ```

5. Deploy. Read the plan, then type `yes`:

    ```sh
    make deploy STACK=<stack>
    ```

6. Close the window, then check the stack:

    ```sh
    make migrate-end STACK=<stack>
    make smoke URL=https://<distribution domain>
    ```

Only `make deploy`, `make migrate`, `make migrate-end`, `make kill-switch-test`,
`make kill-switch-reset`, `make backup-snapshot`, `make restore` and `make restore-staging` pass AWS
credentials into the container. The setup wizard's stage 10 can do the first deploy for you.

## Roll back

There is no rollback command, and no way to deploy an older build through the workflow: both
environments accept only `main`, and **Run workflow** builds the head of `main`.

| Option | What it does | When to use it | What it changes elsewhere |
| --- | --- | --- | --- |
| Revert on `main` (recommended) | Open a PR that reverts the bad commit, merge it. The normal pipeline builds, tests on staging and, after approval, deploys prod. | Any bad release whose schema version did not change | Old content-hashed assets are still in the bucket, so phones move back on their next safe return to the foreground |
| Fix forward | Merge a fix to `main` | The fix is small and clear | Same as a revert |
| Manual deploy of an older checkout | `make build` and `make deploy` from an older commit, with admin credentials | Only when CI is broken and prod is down | Breaks the "no local prod credentials" rule. The next push to `main` deploys `main` again. |

!!! warning "A release that changed the schema cannot be rolled back by code alone"
    If the bad release moved `META#schema` up, older code refuses the table: the revert's staging
    `make migrate` fails with `SchemaMismatch`, and an older API refuses to start. The upgrade chain
    only goes forward. Fix forward if you can. Otherwise put both tables back at the old schema from
    Backup Snapshots, then merge the revert: see
    [Undo a release that changed the schema](backups-and-restore.md#undo-a-release-that-changed-the-schema).
    That procedure loses prod's changes since the release, and CI does not test it.

Infrastructure changes roll back the same way: revert the Terraform change on `main`. A change to
`infra/bootstrap` is applied by a human with the setup wizard (stage 3), not by CI.

## Staging and prod differences in the pipeline

| | staging | prod |
| --- | --- | --- |
| Starts | After `build`, at once | After `staging` passes, and your approval |
| Pre-release Backup Snapshot | No | Yes, and a failure stops the release |
| Smoke checks | Yes | Yes |
| Kill switch test | Yes | No |
| e2e tests | Yes, `@deployed` only, 2 projects | No |
| Branch | `main` only | `main` only, and the job checks `refs/heads/main` too |

For every other difference, see [Architecture](architecture.md#prod-and-staging).

## CI on pull requests

[`.github/workflows/ci.yml`](../../.github/workflows/ci.yml) runs on every PR. It never touches a
stack.

| Job | What it does |
| --- | --- |
| `check` | `make check` |
| `e2e-shard` (8 shards) | `make e2e` with `E2E_SHARD=<n>/8`, against a local build on moto. Uploads `playwright-report-<n>`. |
| `e2e` | The required check. It passes only if every shard passed. |

## Related

- [Cost guard and kill switch](cost-guard-and-kill-switch.md)
- [Backups and restore](backups-and-restore.md)
- [Troubleshooting](troubleshooting.md)
- [Make targets](../reference/make-targets.md)
- [Stacks ADR](../adr/2026-09-26-prod-and-staging-stacks.md)
