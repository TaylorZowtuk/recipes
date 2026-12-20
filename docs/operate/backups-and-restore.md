# Backups and restore

Each stack takes a Backup Snapshot of its table every night and copies new images next to it. Prod
also takes one before every release. Once a month, you pull the latest snapshot and the images to a
folder the household controls. This page explains each part, and how to restore.

!!! warning "Restore is manual today"
    The code has no restore command. The [DynamoDB and backups ADR](../adr/2026-09-27-dynamodb-source-of-truth-and-backups.md)
    plans a restore CLI and a staging drill, but they are not built. The [Restore](#restore) section
    gives careful manual procedures. They are not tested by CI.

## What is backed up

| Data | Where it lives | How it is backed up |
| --- | --- | --- |
| Every table item (recipes, Cards, Week Plans, settings, Canonical Ingredients, Wording Cache, Source Guards, Queued Ingests, meta items) | DynamoDB `plateful-<stack>` | Backup Snapshot: one gzipped JSON Lines file of the whole table |
| Recipe photos | S3 `plateful-<stack>-images-<account>` under `images/` | Copied to the backup bucket's `images/`, once each |
| On-device data: cooking progress, Adjust choices, drafts, unsent Queued Changes | The phone | Not backed up |
| SSM parameters | SSM | Not backed up. The wizard can set them again; the Service Token is in your password manager. |
| The PWA bundle and the Lambda code | S3 and Lambda | Not backed up. Any commit on `main` rebuilds them. |
| Terraform state | `plateful-tfstate-<account>` | S3 versioning on the state bucket |

## Schedule and retention

```mermaid
flowchart LR
    eb[EventBridge<br/>10:00 UTC daily] -->|kind: nightly| fn[plateful-&lt;stack&gt;-backup]
    rel[prod deploy job<br/>make backup-snapshot] -->|kind: pre-release| fn
    fn -->|paced Scan| ddb[(Table)]
    fn --> n[snapshots/nightly/]
    fn --> pr[snapshots/pre-release/]
    n -->|first nightly of the UTC month, copied| m[snapshots/monthly/]
    fn -->|new images only| im[images/]
    fn -->|nightly only| metric[Metric NightlyBackupSnapshots]
```

| Kind | When | Stacks | Key | Kept |
| --- | --- | --- | --- | --- |
| Nightly | 10:00 UTC every day (EventBridge rule `plateful-<stack>-backup`, `cron(0 10 * * ? *)`) | Both | `snapshots/nightly/<YYYY-MM-DDTHHMMSSZ>.jsonl.gz` | 30 days |
| Pre-release | Before each prod deploy (`make backup-snapshot STACK=prod`), or by hand | prod (staging by hand only) | `snapshots/pre-release/<time>.jsonl.gz` | 30 days |
| Monthly | A copy of the first nightly of each UTC month | Both | `snapshots/monthly/<time>.jsonl.gz` | 365 days |
| Images | Each run copies the images the backup bucket does not have | Both | `images/<hash>.webp`, `images/<hash>-card.webp` | Forever |

Images never change once stored (the key is the content hash), so an image already in the backup
bucket is up to date.

## The Backup Snapshot function

| Setting | Value |
| --- | --- |
| Function | `plateful-<stack>-backup`, handler `recipes.backup.handler`, from the API's zip |
| Memory, timeout | 512 MB, 15 minutes |
| Async retries | 0: a failed run is one Scan, and its error is in the logs |
| Input | `{"kind": "nightly"}` or `{"kind": "pre-release"}`. Any other kind raises an error. |
| Read pace | `SNAPSHOT_READ_UNITS`: 5 on both stacks (half of prod's 10, all of staging's 5) |
| Permissions | `GetItem` and `Scan` on the table; read the images bucket; read and write the backup bucket. It cannot delete. |
| Logs | `/aws/lambda/plateful-<stack>-backup`, 14 days |

What one run does:

1. Writes a header line, then Scans the table, eventually consistent, in pages of about one second
   of reads, sleeping after each page to stay at the read pace. It retries throttled pages with
   backoff, up to 6 attempts.
2. Writes each page to a gzipped file in `/tmp`, so the snapshot is never all in memory.
3. Uploads it to the backup bucket.
4. If it is a nightly and the month has no monthly snapshot yet, copies it to `snapshots/monthly/`.
5. Copies every image the backup bucket lacks.
6. If it is a nightly, prints one Embedded Metric Format line. CloudWatch turns it into the metric
   `Plateful` / `NightlyBackupSnapshots` (dimension `FunctionName`).

It returns a summary: `backup_snapshot` (the key), `monthly` (the key or null), `items`,
`images_copied`.

### Snapshot format

Line 1 is a header. Every other line is one DynamoDB item exactly as the low-level client returns
it (typed JSON such as `{"S": "…"}` and `{"N": "…"}`), so it loads unchanged into another table.

```json
{"format":"plateful-backup","version":1,"schema_version":2,"table":"plateful-prod","kind":"nightly","taken_at":"2026-12-17T10:00:03Z"}
{"PK":{"S":"CARD"},"SK":{"S":"01J…"},"title":{"S":"…"},…}
```

| Header field | Meaning |
| --- | --- |
| `format` | Always `plateful-backup` |
| `version` | The snapshot format version, `1` |
| `schema_version` | The table's `META#schema` when the snapshot ran (null on an empty table) |
| `table` | The source table |
| `kind` | `nightly` or `pre-release` (a monthly copy keeps `nightly`) |
| `taken_at` | UTC start time |

## Pre-release snapshots

The prod deploy job runs [`scripts/backup-snapshot.sh`](../../scripts/backup-snapshot.sh) before it
changes anything.

1. It reads `backup_function_name` and `backup_bucket` from prod's Terraform outputs. A stack with no
   `backup_function_name` output (deployed before the function existed) is skipped.
2. It invokes the function asynchronously with `{"kind":"pre-release"}`, with no CLI retries.
3. It lists `snapshots/pre-release/` every 15 s for a key newer than its start time (less 60 s for
   clock skew).
4. It passes when one lands. After 16 minutes with none, it fails, and the release stops.

It watches the bucket, not the invocation, because a synchronous invoke holds one idle connection
for the whole Scan, which a runner's NAT drops after a few minutes.

To take one by hand, export credentials for the stack and `TF_STATE_BUCKET`, then run:

```sh
make backup-snapshot STACK=staging
```

## Stale backup alarm

| Setting | Value |
| --- | --- |
| Alarm | `plateful-<stack>-backup` |
| Metric | `Plateful` / `NightlyBackupSnapshots`, `FunctionName=plateful-<stack>-backup`, Sum |
| Window | The last whole UTC day (wall clock window, period 1 day) |
| Fires when | The Sum is under 1. Missing data counts as breaching. |
| Sends | Alarm **and** OK actions to topic `plateful-<stack>-backup` (household email) |
| Warm-up | 2 days after the alarm is made: no evaluation, no actions |

- Only nightlies count. A pre-release snapshot cannot hide a schedule that stopped.
- If a 10:00 UTC nightly fails, the email comes at 00:00 UTC, about 14 hours later.
- The first OK email after the warm-up shows that the alarm works.
- This alarm does not trip the kill switch. Its topic is separate from the spend alarm's.

When the alarm email arrives:

1. Open CloudWatch → **Log groups** → `/aws/lambda/plateful-<stack>-backup`.
2. Find the run near 10:00 UTC. Read its error.
3. Check the EventBridge rule `plateful-<stack>-backup` is enabled.
4. Fix the cause. To check the fix, take a snapshot by hand (`make backup-snapshot STACK=<stack>`).
   A pre-release run does not clear the alarm; the next nightly does.

| Likely cause | Sign in the logs |
| --- | --- |
| Throttled Scan, out of retries | `ProvisionedThroughputExceededException` |
| Timeout (table too big for 15 minutes at the pace) | `Task timed out after 900 seconds` |
| Permission | `AccessDenied` |
| Schedule did not fire | No log stream at all for that day |

## Pull a copy every month

`backup pull` saves the latest Backup Snapshot and every image not already saved to a folder on your
machine, so the household can rebuild the app without this AWS account.

### Before you start

- The stack's Service Token in your password manager.
- The stack's CloudFront URL.
- Space for the whole image set the first time.

### Steps

1. Export the Service Token in your shell. Do not put it on the command line:

    ```sh
    read -rs PLATEFUL_SERVICE_TOKEN && export PLATEFUL_SERVICE_TOKEN
    ```

2. Run the pull from the repo root:

    ```sh
    make backup ARGS='pull https://<prod distribution domain> --to backups'
    ```

3. Read the output:

    ```text
    Saved the Backup Snapshot snapshots/nightly/2026-12-17T100003Z.jsonl.gz
    Images: 12 downloaded, 480 already here, 0 failed
    ```

4. Copy `backend/backups/` to the household's own storage (for example an external drive).

**Result:** `backend/backups/snapshots/<kind>/<time>.jsonl.gz` and `backend/backups/images/…`.

!!! warning
    `backend/backups/` holds the household's whole Collection. It is gitignored. Never commit it, and
    never move it into another tracked folder.

How it works:

```mermaid
sequenceDiagram
    participant C as backup pull
    participant A as API (/api/backup/links)
    participant S as S3 backup bucket
    C->>A: GET /api/backup/links (Service Token)
    A-->>C: latest snapshot link + up to 500 image links, next
    C->>S: GET each link (no token)
    C->>A: GET /api/backup/links?after=<next>
    A-->>C: next page
    Note over C: until next is null
```

| Behaviour | Detail |
| --- | --- |
| Links | Presigned S3 GET links, valid 15 minutes. Each page is downloaded before the next is asked for, so no link goes stale. |
| Which snapshot | The newest of any kind, by the time in its name |
| Files already saved | Skipped (`already here`). Run it again any time; it is safe. |
| Partial downloads | Written to `.<name>.part` and renamed when complete, so an interrupted run never leaves a file a later run would skip |
| Security | The download session never sends the Service Token. The CLI refuses keys outside `snapshots/` and `images/`. |
| Exit code | 1 if the links failed, there was no snapshot, or any download failed |

Under local `make dev`, the backup bucket is inside the API process, so the links list nothing. Under
`make dev STAGING_PROFILE=…`, they point at staging's real bucket. See the
[CLI reference](../reference/cli.md#backup).

## Restore

There is no restore CLI. Pick the procedure that fits.

| Option | What it does | When to use it | What it changes elsewhere |
| --- | --- | --- | --- |
| Do nothing; fix in the app | Edit the recipe or plan again in the app | A small mistake you can remember | Normal edit history |
| Restore one recipe | Puts one recipe and its Card back from a snapshot | A recipe was damaged by an edit or a bad enrichment | Edits to that recipe since the snapshot are lost. Phones reload the Collection. |
| Restore one Week Plan | Puts one week back | A week's plan or ticks were lost | Changes to that week since the snapshot are lost |
| Restore the whole table | Loads every item from a snapshot | The table is lost or badly damaged, and the deployed code stays | Everything since the snapshot is lost |
| Undo a release that changed the schema | Puts staging's table, and prod's if the release reached prod, back at the old schema, then reverts the code | A bad release moved `META#schema` up, and you cannot fix forward | Everything on staging since its snapshot is lost. If the release reached prod, everything on prod since the release's pre-release snapshot is lost too. |
| Rebuild off AWS | Use the pulled snapshot and images to set up a new account | The AWS account is gone | A new account, new URLs, new secrets |

### Rules for every restore

These rules come from how the app caches and versions data. Break one and phones show stale or
wrong data.

1. **Never reuse a version number.** CloudFront caches `/api/v/collection/<n>` and
   `/api/v/recipes/<id>/<v>/<s>` for a year and is never invalidated. Set each restored recipe's
   `version` (and its Card's `recipe_version`) and each restored Week Plan's `version` and
   `grocery_version` above the current value, and bump `META#collection`. See the
   [path-versioned reads ADR](../adr/2026-10-26-path-versioned-reads-cached-at-cloudfront.md).
2. **Match the schema version.** Restore one recipe or one Week Plan only from a snapshot whose
   header `schema_version` equals the table's `META#schema`. A whole-table restore brings the
   snapshot's `META#schema` with it: if that is lower than the deployed code's `SCHEMA_VERSION`
   (in [`models.py`](../../backend/src/recipes/models.py)), the table needs the upgrade chain
   (`UPGRADES` in [`migrate.py`](../../backend/src/recipes/migrate.py)) before the API can start.
   Never restore items newer than the deployed code's schema.
3. **Never restore `META#updating`.** A snapshot taken while the table was Updating has it. Leave it
   out, or delete it after the restore.
4. **Prod writes need prod credentials.** Use AWS CloudShell or the AWS console, in `us-west-2`, so
   no keys are on your machine. Try the same procedure on staging first. Two steps have no
   CloudShell way: `make deploy` for a lost table, and `make migrate` when the Deploy workflow
   cannot run. They are the exception, and need the credentials that
   [Deploy by hand](deploys-and-environments.md#deploy-by-hand) warns about.
5. **Take a pre-release snapshot first**, so you can undo the restore. In CloudShell, invoke the
   stack's function, then wait (up to 15 minutes) for a new key:

    ```sh
    aws lambda invoke --function-name plateful-<stack>-backup --invocation-type Event \
      --cli-binary-format raw-in-base64-out --payload '{"kind":"pre-release"}' /dev/null
    aws s3 ls s3://plateful-<stack>-backup-<account>/snapshots/pre-release/
    ```

    For staging, `make backup-snapshot STACK=staging` with staging's credentials does the same.

### Restore one recipe

Use this when the recipe still exists. These steps run in AWS CloudShell, which has the AWS CLI,
`jq` and `gzip`.

1. Set the names:

    ```sh
    STACK=prod; ACCOUNT=<account id>; ID=<recipe id>
    TABLE=plateful-$STACK; BUCKET=plateful-$STACK-backup-$ACCOUNT
    ```

2. Find and copy the snapshot you want:

    ```sh
    aws s3 ls s3://$BUCKET/snapshots/nightly/
    aws s3 cp s3://$BUCKET/snapshots/nightly/<time>.jsonl.gz snap.jsonl.gz
    gzip -dc snap.jsonl.gz | head -n1
    ```

3. Check the header's `schema_version` equals the table's:

    ```sh
    aws dynamodb get-item --table-name $TABLE --consistent-read \
      --key '{"PK":{"S":"META#schema"},"SK":{"S":"META"}}'
    ```

    If they differ, stop: the items need the upgrade chain.

4. Extract the recipe and its Card:

    ```sh
    gzip -dc snap.jsonl.gz | tail -n +2 | jq -c --arg id "$ID" \
      'select(.PK.S == "RECIPE#\($id)")' > recipe.json
    gzip -dc snap.jsonl.gz | tail -n +2 | jq -c --arg id "$ID" \
      'select(.PK.S == "CARD" and .SK.S == $id)' > card.json
    ```

5. Read the current version, and set the restored one above it:

    ```sh
    NOW=$(aws dynamodb get-item --table-name $TABLE --consistent-read \
      --key "{\"PK\":{\"S\":\"RECIPE#$ID\"},\"SK\":{\"S\":\"RECIPE\"}}" \
      --query Item.version.N --output text)
    NEXT=$((NOW + 1))
    jq -c --arg v "$NEXT" '.version.N = $v' recipe.json > recipe.new.json
    jq -c --arg v "$NEXT" '.recipe_version.N = $v' card.json > card.new.json
    ```

6. Write the recipe and Card, then bump the Collection version:

    ```sh
    aws dynamodb put-item --table-name $TABLE --item file://recipe.new.json
    aws dynamodb put-item --table-name $TABLE --item file://card.new.json
    aws dynamodb update-item --table-name $TABLE \
      --key '{"PK":{"S":"META#collection"},"SK":{"S":"META"}}' \
      --update-expression 'ADD collection_version :one' \
      --expression-attribute-values '{":one":{"N":"1"}}'
    ```

7. Delete the local files: `rm snap.jsonl.gz recipe*.json card*.json`.

**Result:** phones see the new Collection version at their next sync poll and load the restored
recipe.

!!! note
    Canonical Ingredients and Wording Cache entries that the recipe points at are separate items.
    If an enrichment since the snapshot added or changed them, they stay as they are now. If the
    recipe's Card or facts name a Canonical Ingredient that no longer exists, restore that `CANON`
    item too.

### Restore one Week Plan

The same as one recipe, with these differences:

- The item is `PK = WEEK#<monday>`, `SK = WEEK` (Monday as `YYYY-MM-DD`). There is no Card.
- Set both `version` and `grocery_version` to the current value plus 1. If the current item has no
  `grocery_version`, set it to 1.
- Do not bump `META#collection`: Week Plans are not part of the Collection. Phones see the new week
  version at their next sync poll.

### Restore the whole table

Use this when the table is lost or badly damaged, and the code that is deployed now stays. To go
back to older code across a schema change, use
[Undo a release that changed the schema](#undo-a-release-that-changed-the-schema).

This is a large, slow job. At 5 WCU, loading about 15 MB takes roughly 50 minutes. Plan it. Do each
step in CloudShell or the AWS console, unless the step says otherwise.

1. If the table still exists, take a pre-release snapshot of it (rule 5).
2. Trip the kill switch for the stack: in the console, open **SNS** → **Topics** →
   `plateful-<stack>-kill-switch` → **Publish message**, and publish any message. Wait until the
   function `plateful-<stack>-api` reserves 0 (**Configuration** → **Concurrency**). With 0
   reserved, every API call fails, reads too. Phones keep what they have cached, and editors see
   **Editing is paused.** If the API ran during the load, it would read a half-loaded table, and the load
   could overwrite an edit it saved. Deploys keep the switch tripped.
3. Read and note the current `collection_version`, every recipe's `version`, and every Week Plan's
   `version` and `grocery_version`. For a lost table you cannot: see step 6.
4. Empty the table. For a lost table, make it again:
    - CI's deploy cannot do it: prod's job first takes a pre-release snapshot, and `make migrate`
      reads the table. Both fail on a missing table.
    - Run only `make build` and `make deploy STACK=<stack>` by hand, from the head of `main`. Do not
      run `make migrate` or `make backup-snapshot`. Follow
      [Deploy by hand](deploys-and-environments.md#deploy-by-hand) and its warning: this is one of
      the two exceptions in rule 4.
    - The apply makes an empty table, and keeps the kill switch tripped.
5. Load every snapshot item except `META#updating`, at a pace inside the table's write capacity
   (for example with `aws dynamodb batch-write-item`, 25 items a call, with pauses).
6. Set every version above the old values, so phones fetch the restored items again:
    - If you noted them in step 3: set `META#collection`'s `collection_version` to
      `max(current, restored) + 1`. Set each recipe's `version` and its Card's `recipe_version`
      above both the noted and the restored values. Do the same for each Week Plan's `version` and
      `grocery_version`.
    - If you could not note them: add a large margin, for example 1000, to each of these restored
      values. The lost table may have reached higher versions after the snapshot, and CloudFront
      caches each versioned read for a year. A restored item that reuses one of those versions gets
      the old cached response. Use a larger margin for an old snapshot.
7. If the snapshot's `schema_version` is lower than the deployed code's `SCHEMA_VERSION`, upgrade
   the table:
    - Open GitHub → **Actions** → **Deploy** → **Run workflow** on `main`, and approve prod. Its
      `make migrate` upgrades the table with the deploy role. Its smoke step fails while the kill
      switch is tripped; that is expected.
    - Only if the workflow cannot run: `make migrate STACK=<stack>`, then
      `make migrate-end STACK=<stack>`, with the stack's credentials. This is the other exception
      in rule 4. Run them from a checkout of the commit that the stack runs now. This is the
      commit of the last **Deploy** run whose `make deploy` step for this stack passed, even if a
      later step in that job (such as smoke) failed. If a later run's `make deploy` step failed
      after its `terraform apply` finished, the stack runs that later run's commit. If you deployed
      by hand in step 4, it is the commit you deployed. `make migrate` upgrades the table to the
      checkout's `SCHEMA_VERSION`. From a newer commit, it can move the table past the deployed
      code, and the API then refuses to start.
8. Reset the kill switch with the **Kill switch reset** workflow. See
   [Reset the kill switch](cost-guard-and-kill-switch.md#reset-the-kill-switch).
9. Run `make smoke URL=<stack URL>`. Open the app on a phone.

### Undo a release that changed the schema

Use this when a bad release moved `META#schema` up, and you want the code from before it back. A
revert alone fails, for two reasons:

- The revert's staging job runs `make migrate` with the older code on a table at the newer schema.
  It fails with `SchemaMismatch`, so the release stops before prod.
- On prod, the older API refuses to start on the newer table.

So you put the tables back at the old schema first, then merge the revert.

!!! warning
    If the release reached prod, this loses every change made on prod since the bad release's
    pre-release snapshot. If you can fix forward instead, do that. Like the other restores, this
    procedure is not tested by CI.

#### Before you start

1. Read prod's `META#schema`, with the get-item command in
   [Restore one recipe](#restore-one-recipe) step 3 and `TABLE=plateful-prod`. Compare it with the
   bad release's `SCHEMA_VERSION`:

    | Prod's `META#schema` | What happened | What to do |
    | --- | --- | --- |
    | The old version | The release stopped at staging. Prod still runs the older code. | Do only the staging steps (4 to 6). If the bad release's **Deploy** run still waits for approval of prod, open the run and select **Review deployments**, then **Reject**. Never approve it. |
    | The new version | The release reached prod. | Do every step. |

2. Merge nothing else to `main` until the revert has deployed (step 6). Each push to `main` runs the
   **Deploy** workflow. A commit that still has the bad release runs `make migrate` with the newer
   code and moves the restored tables up again.
3. Get these:
    - If the release reached prod: the bad release's pre-release snapshot on prod, the newest key in
      `snapshots/pre-release/` from before its prod deploy. Its header's `schema_version` must be
      the old version.
    - A staging snapshot at the old schema. CI takes no pre-release snapshot on staging, so use the
      last nightly from before the release reached staging. Check its header the same way.
    - A PR that reverts the release, with CI passing. Do not merge it yet.

#### Steps

Steps 1 to 3 and 7 to 8 are for prod. If the release stopped at staging, start at step 4.

1. Trip prod's kill switch (step 2 of [Restore the whole table](#restore-the-whole-table)). Keep
   it tripped until step 7.
2. Take a pre-release snapshot of prod as it is now (rule 5). It keeps the changes since the
   release, in case you need one of them later.
3. Restore prod's table from the bad release's pre-release snapshot, with steps 3 to 6 of
   [Restore the whole table](#restore-the-whole-table). Do not do step 7: the table must stay at
   the old schema.
4. Do the same on staging, from its snapshot: trip staging's kill switch, then steps 3 to 6, and no
   step 7.
5. Reset staging's kill switch with the **Kill switch reset** workflow. The revert's staging job
   needs a working API for its smoke checks, and its kill switch test refuses a tripped switch.
   Until the revert deploys, a new staging API instance refuses to start on the old schema.
6. Merge the revert PR. Staging's `make migrate` finds the old schema and does nothing. Wait for
   staging's job to pass, then approve prod. Prod's `make migrate` also does nothing.
    - If you did steps 1 to 3: the deploy keeps prod's kill switch tripped, so prod's smoke step
      fails on the API checks. That is expected. Continue with step 7.
    - If the release stopped at staging: prod's smoke step passes, and you are done.
7. Reset prod's kill switch with the **Kill switch reset** workflow.
8. Run `make smoke URL=<prod URL>`. Open the app on a phone.

**Result:** both stacks run the code from before the bad release, on tables at its schema.

### Copy images back

Images are only ever added. If the images bucket lost files, copy them back from the backup bucket:

```sh
aws s3 sync s3://plateful-<stack>-backup-<account>/images/ s3://plateful-<stack>-images-<account>/images/
```

## Related

- [Architecture: S3 buckets](architecture.md#s3-buckets)
- [Deploys and environments: roll back](deploys-and-environments.md#roll-back)
- [CLI reference: backup](../reference/cli.md#backup)
- [DynamoDB and backups ADR](../adr/2026-09-27-dynamodb-source-of-truth-and-backups.md)
