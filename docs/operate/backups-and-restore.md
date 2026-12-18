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
| Restore the whole table | Loads every item from a snapshot | The table is lost or badly damaged; a bad release needs undoing across a schema change | Everything since the snapshot is lost |
| Rebuild off AWS | Use the pulled snapshot and images to set up a new account | The AWS account is gone | A new account, new URLs, new secrets |

### Rules for every restore

These rules come from how the app caches and versions data. Break one and phones show stale or
wrong data.

1. **Never reuse a version number.** CloudFront caches `/api/v/collection/<n>` and
   `/api/v/recipes/<id>/<v>/<s>` for a year and is never invalidated. Set each restored recipe's
   `version` (and its Card's `recipe_version`) and each restored Week Plan's `version` and
   `grocery_version` above the current value, and bump `META#collection`. See the
   [path-versioned reads ADR](../adr/2026-10-26-path-versioned-reads-cached-at-cloudfront.md).
2. **Match the schema version.** If the snapshot header's `schema_version` is lower than the table's
   `META#schema`, the items need the upgrade chain (`UPGRADES` in
   [`migrate.py`](../../backend/src/recipes/migrate.py)) first. Never restore items newer than the
   table's schema.
3. **Never restore `META#updating`.** A snapshot taken while the table was Updating has it. Leave it
   out, or delete it after the restore.
4. **Prod writes need prod credentials.** Use AWS CloudShell in the console (no keys on your
   machine), in `us-west-2`. Try the same procedure on staging first.
5. **Take a pre-release snapshot first**, so you can undo the restore: `make backup-snapshot` with
   the stack's credentials, or invoke the function from the console with `{"kind":"pre-release"}`.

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

This is a large, slow job. At 5 WCU, loading about 15 MB takes roughly 50 minutes. Plan it.

1. Take a pre-release snapshot of the current table.
2. Trip the kill switch for the stack (publish to `plateful-<stack>-kill-switch`), so the API does
   not run during the restore. The app becomes read-only. This matters: an API that cold-starts on
   an empty table writes a fresh `META#schema`, `META#collection` and settings over your restore.
3. Read and note the current `collection_version`, every recipe's `version`, and every Week Plan's
   `version` and `grocery_version`.
4. Empty the table, or for a lost table, deploy the stack so Terraform makes it again.
5. Load every snapshot item except `META#updating`, at a pace inside the table's write capacity
   (for example with `aws dynamodb batch-write-item`, 25 items a call, with pauses).
6. Set `META#collection`'s `collection_version` to `max(current, restored) + 1`. Set each recipe's
   `version` and its Card's `recipe_version` above both the noted and the restored values. Do the
   same for each Week Plan's `version` and `grocery_version`, so phones fetch them again.
7. If the snapshot's schema is older than the deployed code, run the upgrade: `make migrate` and
   `make migrate-end` for the stack, with its credentials.
8. Reset the kill switch (`make kill-switch-reset STACK=<stack>` or the workflow).
9. Run `make smoke URL=<stack URL>`. Open the app on a phone.

!!! warning
    Steps 4 and 5 need write access to the table outside the API. For prod, that is admin access.
    Do it in CloudShell, never with keys on a laptop.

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
