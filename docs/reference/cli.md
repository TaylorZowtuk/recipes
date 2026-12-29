# CLI reference

The backend ships seven command-line programs, all modules of the `recipes` package in `backend/`.

| CLI | Purpose | Make target | Talks to |
| --- | --- | --- | --- |
| [`enrich`](#enrich) | Enrich Pending recipes and Our Versions; re-enrich | `make enrich ARGS='…'` | The API, with the Service Token |
| [`fallback`](#fallback) | Run the Fallback Chain on waiting Queued Ingests | `make fallback ARGS='…'` | The API, with the Service Token, and websites through Chromium |
| [`bulk_import`](#bulk_import) | Ingest a sources file as the bulk import | `make bulk-import ARGS='…'` | The API, with the Service Token, and Google Sheets |
| [`backup`](#backup) | `backup pull`: save the latest Backup Snapshot and images; also the snapshot Lambda | `make backup ARGS='…'` | The API, with the Service Token, and S3 links |
| [`migrate`](#migrate) | Schema Migrations | `make migrate`, `make migrate-end` | DynamoDB directly, with AWS credentials |
| [`restore`](#restore) | Restore from a Backup Snapshot | `make restore`, `make restore-staging` | DynamoDB and S3 directly, with AWS credentials |
| [`fdc`](#fdc) | Rebuild the FDC Snapshot | None (`make shell`) | USDA FoodData Central downloads |

## How to run them

=== "From the host (make)"

    ```sh
    make enrich ARGS='substitutes http://api:8787' > backend/ask.json
    ```

    | Rule | Detail |
    | --- | --- |
    | Targets | `make enrich`, `make fallback`, `make backup`, `make bulk-import` run `python -m recipes.<name> <ARGS>` in `backend/`, in the toolchain container |
    | `ARGS` | One line. The host shell splits it at spaces into words; each word reaches the CLI as one argument. No globbing, no shell expansion. A newline in `ARGS` is refused. |
    | Paths in `ARGS` | Relative to `backend/` |
    | Shell redirects | Relative to where you run make (the repo root) |
    | No TTY | stdin and stdout are only the CLI's, so pipes and redirects work. Make's own dependency lines go to stderr. |
    | `PLATEFUL_SERVICE_TOKEN` | Passed into the container only for these four targets, when exported |
    | Exit code | Make exits 2 for any CLI failure |
    | Files outside the repo | The container mounts only the repo. Feed them on stdin: `make bulk-import ARGS='<url> -' < /abs/path/sources.csv` |

=== "Inside make shell"

    ```sh
    make shell
    cd backend
    PLATEFUL_SERVICE_TOKEN=local-dev-service-token uv run python -m recipes.enrich substitutes http://api:8787 > ask.json
    ```

    Use this for `fdc`, or to run several commands in a row. `make shell` passes no AWS credentials
    and no `PLATEFUL_SERVICE_TOKEN` from the host.

### Base URLs

Every API-facing CLI takes `base_url` first. `checked_base_url` accepts it only if:

- it is `https://…`, or
- it is `http://` on `localhost`, `127.0.0.1` or `api`.

Otherwise it exits with `The base URL must be https, or http on 127.0.0.1, api, localhost: <url>`.
A trailing `/` is removed.

| Target | Base URL |
| --- | --- |
| `make dev` in the same worktree, from `make enrich` or `make shell` | `http://api:8787` |
| A stack | `https://<distribution domain>` (its CloudFront URL) |

### The Service Token

The API-facing CLIs read `PLATEFUL_SERVICE_TOKEN`. If it is unset or empty, they exit 1 with
`Set PLATEFUL_SERVICE_TOKEN to the stack's service token`. They send it as the
`x-plateful-service-token` header. They follow a redirect only to the same scheme, host and port,
so the token goes nowhere else. Each request body is JSON, sent with `x-amz-content-sha256` (its
SHA-256), which CloudFront's OAC needs. Each request times out after 60 s.

## enrich

```text
python -m recipes.enrich {stale,substitutes,packet,apply} …
```

Hands a model a Work Packet of every Pending recipe and every Pending Our Version, then checks the
model's answer and writes each recipe's facts through the API. Source:
[`enrich.py`](../../backend/src/recipes/enrich.py), [`packet.py`](../../backend/src/recipes/packet.py),
[`substitutes.py`](../../backend/src/recipes/substitutes.py).

### enrich stale

```text
python -m recipes.enrich stale BASE_URL
```

Lists each enriched (not Pending) recipe whose Enrichment Version or FDC release is not the current
one. Writes nothing.

| Argument | Type | Default | Meaning |
| --- | --- | --- | --- |
| `BASE_URL` | URL | Required | The API's base URL |

stdout, one line per recipe:
`<id> <title>: enrichment version <n or none>, FDC release <release or none> (now <n>, <release>)`.

### enrich substitutes

```text
python -m recipes.enrich substitutes BASE_URL [--recipe ID ... | --stale]
```

Prints the Substitutes Packet (JSON) for every Pending recipe, or the chosen ones. Writes nothing.
Does not load the FDC Snapshot unless `--stale` is given.

| Argument | Type | Default | Meaning |
| --- | --- | --- | --- |
| `BASE_URL` | URL | Required | The API's base URL |
| `--recipe ID` | Recipe id, repeatable | None | Re-enrich these recipes instead of the Pending ones. A Pending or unknown id is refused. |
| `--stale` | Flag | Off | Re-enrich every recipe `stale` lists |

`--recipe` and `--stale` exclude each other.

### enrich packet

```text
python -m recipes.enrich packet BASE_URL [--substitutes FILE] [--recipe ID ... | --stale]
```

Checks the substitutes file's quotes against the recipes, then prints the Work Packet (JSON).
Writes nothing. Without `--recipe` or `--stale`, the packet also holds `our_versions`: every Ready
recipe whose Our Version Status is Pending.

| Argument | Type | Default | Meaning |
| --- | --- | --- | --- |
| `BASE_URL` | URL | Required | The API's base URL |
| `--substitutes FILE` | Path | None | The substitutes file (the answer to the Substitutes Packet). Without it, nothing is offered as a substitute. |
| `--recipe ID` | Recipe id, repeatable | None | As for `substitutes` |
| `--stale` | Flag | Off | As for `substitutes` |

A bad quote prints every error to stderr under `The substitutes file doesn't match the recipes:`, and
no packet.

### enrich apply

```text
python -m recipes.enrich apply BASE_URL ANSWER [--substitutes FILE] [--write] [--recipe ID ... | --stale]
```

Rebuilds the packet from the API and the same substitutes file, checks the answer against it, and
writes each recipe whose offer has not changed and whose every choice was offered.

| Argument | Type | Default | Meaning |
| --- | --- | --- | --- |
| `BASE_URL` | URL | Required | The API's base URL |
| `ANSWER` | Path, or `-` | Required | The model's answer. `-` reads stdin. |
| `--substitutes FILE` | Path | None | The same substitutes file the packet was made with |
| `--write` | Flag | Off | Re-enrichment only: write the changes the dry run printed. Refused without `--recipe` or `--stale` (Pending recipes are written without it). |
| `--recipe ID` | Recipe id, repeatable | None | Re-enrich these recipes |
| `--stale` | Flag | Off | Re-enrich the stale recipes |

stdout:

| Line | Meaning |
| --- | --- |
| `<title> → awaiting_review` or `→ ready` | Written, with each Enrichment Issue indented under it |
| `<title> → Our Version awaiting_review` | An Our Version written, with the issues it added |
| `<title> → rejected, nothing written:` | The check failed; each error indented under it |
| `<title> → failed: <status> <body>` | The API refused the write |
| `<title>:` then change lines | Re-enrichment's dry run: each fact `added`, `removed` or `changed`, each open issue `added` or `dropped`, the version and release changes |
| `Enriched N of M answered recipes, F failed` | Summary |
| `Checked N of M answered recipes, F failed` and `Nothing written: rerun apply with --write …` | Summary of a re-enrichment dry run |
| `That isn't an answer to a Work Packet: …` | The answer does not parse |

The answer's shape (the `Answer` model in `packet.py`):

```json
{
  "model": "<the model's name>",
  "recipes": [
    {
      "recipe_id": "…", "offer_id": "…",
      "lines": [{"line_id": "i1", "canonical": {"id": "…"}, "fdc_id": 123, "portion_id": 456}],
      "steps": [{"step_id": "s1", "keep": ["o1"], "ingredients": [{"ref": "i1", "written": "the onion", "portion": 1}]}],
      "difficulty": {"prep": 1, "cook": 2, "cleanup": 1}
    }
  ],
  "our_versions": [{"recipe_id": "…", "offer_id": "…", "steps": []}]
}
```

### enrich exit codes

| Code | When |
| --- | --- |
| 0 | Everything passed |
| 1 | The token is unset; the base URL is refused; the API could not give the recipes; a substitutes file does not parse or match; the answer does not parse; any recipe was rejected or failed |
| 2 | Bad arguments (argparse), including `--write` without `--recipe` or `--stale` |

### enrich examples

```sh
make --no-print-directory enrich ARGS='substitutes http://api:8787' > backend/ask.json
make --no-print-directory enrich ARGS='packet http://api:8787 --substitutes substitutes.json' > backend/packet.json
make --no-print-directory enrich ARGS='apply http://api:8787 answer.json --substitutes substitutes.json'
make --no-print-directory enrich ARGS='stale https://<staging domain>'
make --no-print-directory enrich ARGS='apply https://<staging domain> answer.json --stale --write'
cat backend/answer.json | make --no-print-directory enrich ARGS='apply http://api:8787 -'
```

## fallback

```text
python -m recipes.fallback {run,apply} …
```

Takes each waiting website Queued Ingest through a headless Chromium, then recipe-scrapers on the
loaded page, then a model. Source: [`fallback.py`](../../backend/src/recipes/fallback.py). The CLI
writes no file: a page's HTML goes no further than the capture, and the packet goes to stdout.

### fallback run

```text
python -m recipes.fallback run BASE_URL
```

| Argument | Type | Default | Meaning |
| --- | --- | --- | --- |
| `BASE_URL` | URL | Required | The API's base URL |

| Stream | Content |
| --- | --- |
| stdout | The fallback Work Packet: `{"instructions": "…", "items": [{"id", "url", "text"}]}`. Printed even when some Sources failed. |
| stderr | One line per Source: `→ saved`, `→ needs the LLM`, `→ needs its page (<reason>)`, `→ still waiting (<reason>)`, `→ failed: <error>`. Then `Saved N, N for the LLM, N need their page, N failed, N still waiting`. |

Only Queued Ingests in state `waiting` with a website Source are tried. A Source's failure is that
Source's alone.

### fallback apply

```text
python -m recipes.fallback apply BASE_URL PACKET ANSWER
```

| Argument | Type | Default | Meaning |
| --- | --- | --- | --- |
| `BASE_URL` | URL | Required | The API's base URL |
| `PACKET` | Path | Required | The packet `run` printed |
| `ANSWER` | Path, or `-` | Required | The model's answer: `{"answers": [{"id": "…", "original": {…} or null}]}`. `-` reads stdin. |

stderr: `→ saved`, `→ no recipe, needs its page`, `→ rejected, needs its page:` with the errors,
`→ no longer queued`, `→ isn't in the packet`, `→ failed: <error>`, then
`Saved N, N need their page, N failed`.

### fallback exit codes

| Code | When |
| --- | --- |
| 0 | No Source failed (still-waiting Sources do not count) |
| 1 | The token is unset; the base URL is refused; the Queued Ingests could not be listed; a packet or answer does not parse; any Source failed or any answer was rejected |
| 2 | Bad arguments |

### fallback examples

```sh
make --no-print-directory fallback ARGS='run https://<staging domain>' > backend/packet.json
make --no-print-directory fallback ARGS='apply https://<staging domain> packet.json answer.json'
```

## bulk_import

```text
python -m recipes.bulk_import BASE_URL SOURCES
```

Ingests each `website` and `spreadsheet` row of a sources file as the bulk import. Source:
[`bulk_import.py`](../../backend/src/recipes/bulk_import.py), [`sheet.py`](../../backend/src/recipes/sheet.py).
See [Bulk import](../operate/bulk-import.md) for the file format.

| Argument | Type | Default | Meaning |
| --- | --- | --- | --- |
| `BASE_URL` | URL | Required | The API's base URL |
| `SOURCES` | Path, or `-` | Required | The CSV sources file (header `kind,location,notes`), UTF-8; a leading BOM is removed. `-` reads stdin. |

| Stream | Content |
| --- | --- |
| stderr | One line per Source or blend: `→ ingested`, `→ skipped (<reason>)`, `→ queued for the fallback (<reason>)`, `→ failed: <reason>`; and `→ N blocks that aren't blends left out` for a sheet |
| stdout | `Ingested N, skipped N, queued N, failed N`; then `Failed:` with each failure; then, when anything was queued, `Run the fallback to finish the queued Sources: …` |

| Code | When |
| --- | --- |
| 0 | No Source or blend failed |
| 1 | The token is unset, the base URL is refused, or any Source or blend failed |
| 2 | Bad arguments |

```sh
make bulk-import ARGS='https://<staging domain> -' < /abs/path/to/sources.csv
```

## backup

```text
python -m recipes.backup pull BASE_URL --to FOLDER
```

Saves the latest Backup Snapshot and every backed-up image not already in `FOLDER`, through the
API's short-lived download links. Source: [`backup.py`](../../backend/src/recipes/backup.py). See
[Backups and restore](../operate/backups-and-restore.md#pull-a-copy-every-month).

| Argument | Type | Default | Meaning |
| --- | --- | --- | --- |
| `pull` | Subcommand | Required | The only subcommand |
| `BASE_URL` | URL | Required | The API's base URL |
| `--to FOLDER` | Path | Required | The folder to save into. Made if missing. Files go at their bucket keys under it (`snapshots/<kind>/…`, `images/…`). |

| Stream | Content |
| --- | --- |
| stdout | `Saved the Backup Snapshot <key>`, `Already have the Backup Snapshot <key>` or `No Backup Snapshot to save yet`; then `Images: N downloaded, N already here, N failed` |
| stderr | Errors: `Couldn't get the download links: …`, `Couldn't download <key>: …`, `Refused '<key>': it isn't a snapshot or an image`, `Couldn't make the folder …` |

| Code | When |
| --- | --- |
| 0 | The snapshot was saved or already there, and no image failed |
| 1 | The token is unset, the base URL is refused, the links failed, there was no snapshot, or any download failed |
| 2 | Bad arguments |

```sh
make backup ARGS='pull https://<prod domain> --to backups'   # saves into backend/backups/ (gitignored)
```

### The snapshot Lambda handler

`recipes.backup.handler(event, context)` is the Lambda entry point, not a CLI. It runs in
`plateful-<stack>-backup`.

| Input | Meaning |
| --- | --- |
| `{"kind": "nightly"}` | A nightly snapshot. Also kept as the monthly one if it is the month's first. Counts toward the stale backup metric. |
| `{"kind": "pre-release"}` | A pre-release snapshot |
| Anything else | `ValueError: A snapshot is nightly or pre-release, not <kind>` |

| Environment variable | Meaning |
| --- | --- |
| `TABLE_NAME` | The table to Scan |
| `BACKUP_BUCKET` | Where to write |
| `IMAGES_BUCKET` | Where to copy images from |
| `SNAPSHOT_READ_UNITS` | Read units per second to pace the Scan to |
| `AWS_LAMBDA_FUNCTION_NAME` | Set by Lambda; the metric's dimension |

It returns `{"backup_snapshot": <key>, "monthly": <key or null>, "items": N, "images_copied": N}`.
Start it with `make backup-snapshot STACK=<stack>`.

## migrate

```text
python -m recipes.migrate {run,end} --table TABLE [options]
```

Moves the table to this code's schema version, inside the Updating window. Source:
[`migrate.py`](../../backend/src/recipes/migrate.py). The deploy runs it through
[`scripts/migrate.sh`](../../scripts/migrate.sh), which reads `--table` from the stack's
`table_name` output and skips a stack with none. It uses the AWS credentials in the environment
(the deploy role in CI).

| Subcommand | What it does |
| --- | --- |
| `run` | If `META#schema` is missing or already current, does nothing. If it is newer, exits 1 with `SchemaMismatch`. Otherwise puts `META#updating`, waits for the drain, Scans and upgrades each older item (conditional on its version), then moves `META#schema` up. A stopped run can run again. |
| `end` | Deletes `META#updating`, if present |

| Option | Subcommand | Type | Default | Meaning |
| --- | --- | --- | --- | --- |
| `--table` | both | String | Required | The stack's DynamoDB table |
| `--drain-seconds` | `run` | Float | 45 | Wait after opening the window, for writes in flight (the API's 30 s timeout plus 15 s) |
| `--read-units` | `run` | Float | 2.0 | Read pace of the Scan |
| `--write-units` | `run` | Float | 4.0 | Write pace of the upgrades |

Progress goes to stderr, each line starting `migrate:`.

```sh
make migrate STACK=staging        # scripts/migrate.sh run staging
make migrate-end STACK=staging    # scripts/migrate.sh end staging
```

## restore

```text
python -m recipes.restore item --table TABLE --bucket BUCKET --snapshot KEY (--recipe ID | --week MONDAY)
python -m recipes.restore all --table plateful-staging --bucket BUCKET --snapshot KEY --images-bucket BUCKET
```

Restores from a Backup Snapshot. Source: [`restore.py`](../../backend/src/recipes/restore.py). The
**Restore** and **Backup drill** workflows run it through
[`scripts/restore.sh`](../../scripts/restore.sh), which reads the table and the buckets from the
stack's Terraform outputs. It uses the AWS credentials in the environment (the deploy role in CI). See
[Backups and restore](../operate/backups-and-restore.md#restore).

| Subcommand | What it does |
| --- | --- |
| `item` | Puts one recipe (with its Card and Source Guard) or one Week Plan back, in one transaction, upgraded to this code's schema version and at versions above any the stack has served. Refuses a table that is Updating or at another schema version. |
| `all` | Makes staging's table hold what the snapshot does, and copies the images its bucket lacks. A Week Plan the snapshot lacks is emptied, not deleted, so its versions never go back. Checks every item first, then loads inside the Updating window, paced to the table's capacity, and reads the table back. If the load fails, the table stays Updating: run it again. |

| Option | Subcommand | Type | Default | Meaning |
| --- | --- | --- | --- | --- |
| `--table` | both | String | Required | The stack's DynamoDB table. `all` refuses any but `plateful-staging`. |
| `--bucket` | both | String | Required | The backup bucket: the stack's own for `item`, prod's for `all` |
| `--snapshot` | both | String | Required | The snapshot's key in the bucket |
| `--recipe` | `item` | Recipe id | This or `--week` | The recipe to restore |
| `--week` | `item` | `YYYY-MM-DD` | This or `--recipe` | The Monday of the Week Plan to restore |
| `--images-bucket` | `all` | String | Required | Staging's images bucket |

| Stream | Content |
| --- | --- |
| stdout | `Restored …`: what was restored, and at which versions |
| stderr | Progress, each line starting `restore:` or `migrate:`; `Restore failed: …` with the reason |

The output can be public, so it holds ids, Mondays, counts, versions and snapshot keys, never an
item's content.

| Code | When |
| --- | --- |
| 0 | Restored |
| 1 | Refused or failed |
| 2 | Bad arguments |

```sh
make restore STACK=staging                                   # lists staging's snapshot keys
make restore STACK=staging SNAPSHOT=<key> RECIPE=<recipe id>
make restore STACK=staging SNAPSHOT=<key> WEEK=2026-12-14
make restore-staging SNAPSHOT=<key>                          # a whole prod snapshot into staging
```

## fdc

```text
python -m recipes.fdc build [--out FOLDER]
```

Downloads the two pinned USDA FoodData Central releases, checks each one's SHA-256, trims them to
what enrichment uses and writes the FDC Snapshot. The same downloads always give the same bytes.
Source: [`fdc.py`](../../backend/src/recipes/fdc.py).

| Argument | Type | Default | Meaning |
| --- | --- | --- | --- |
| `build` | Subcommand | Required | The only subcommand |
| `--out FOLDER` | Path | `backend/src/recipes/data/` | Where to write `<release>.json.gz` |

| Pinned input | Release |
| --- | --- |
| Foundation Foods CSV | `2026-04-30` |
| SR Legacy CSV | `2018-04` |
| Release name | `foundation-2026-04-30+sr_legacy-2018-04` |

stdout: `<path>: N foods, N bytes`. A checksum mismatch exits 1 with
`<url> has sha256 <digest>, not the pinned <sha>`. A download error exits 1 with a traceback.

```sh
make shell
cd backend && uv run python -m recipes.fdc build
```

!!! note
    The FDC Snapshot ships in the Lambda zip. The CLI and the API must use the same release, or the
    API refuses an enrichment with `422`. After a new snapshot, deploy, then re-enrich with
    `--stale`.

## Related

- [Make targets](make-targets.md)
- [Configuration](configuration.md)
- [Enrich and fallback](../operate/enrich-and-fallback.md)
