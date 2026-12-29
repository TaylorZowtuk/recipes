# Make targets

Every target in the [`Makefile`](../../Makefile). Run `make help` for the short list.

## How a target runs

The `Makefile` has two halves:

| Half | Runs | Does |
| --- | --- | --- |
| Host (`ifndef IN_CONTAINER`) | On your machine | Sets the Compose project, versions and your user ID, then runs the same target in a container |
| Container (`else`) | In the toolchain container, where `IN_CONTAINER` is set | Does the work |

| Container | Used by | Has |
| --- | --- | --- |
| `tools` | Most targets (`$(RUN)`: `docker compose run --rm --build tools`) | The toolchain, the checkout, the dependency volumes, the shared cache. No AWS credentials |
| `aws` | `deploy`, `kill-switch-*`, `backup-snapshot`, `restore`, `restore-staging`, `migrate`, `migrate-end`, `aws` (`$(RUN_AWS)`) | The same, plus the AWS credentials and `TF_STATE_BUCKET` from your environment, passed only when set |
| `api`, `web` | `dev` | FastAPI and Vite, reloading on edits |
| `docs` | `docs-serve` | `mkdocs serve` |
| Watched browser | `browser` | Built and run by `scripts/browser.sh`, never by `docker compose up` |

On the host, targets run one at a time (`.NOTPARALLEL`), because they share the dependency volumes. GNU make
4 or later is required.

## Set up and develop

| Target | Variables | What it does | When to use it |
| --- | --- | --- | --- |
| `make help` | | Lists the targets with a `##` description | To see the commands |
| `make setup` | | Builds the toolchain image, installs dependencies (`make deps`) and installs the pre-commit hook with `uv tool` | Once per checkout or worktree |
| `make dev` | `DEV_PORT` (5173), `STAGING_PROFILE`, `STAGING_ACCOUNT_ID` | Starts `api` (FastAPI on 8787, `recipes.local:app` on moto with the seed) and `web` (Vite) with hot reload at `http://localhost:$DEV_PORT`. With `STAGING_PROFILE`, adds `compose.staging.yaml`: `recipes.staging:app` on staging's table, buckets and SSM parameters, with `~/.aws` mounted read-only | Daily work. See [Develop](../develop/index.md#run-against-staging) |
| `make shell` | | A bash shell in `tools`, with dependencies and the NLTK tagger installed | Anything without a target: one test, adding a dependency, Terraform by hand |

## Check and fix

| Target | Variables | What it does | When to use it |
| --- | --- | --- | --- |
| `make check` | | Runs the docs site's strict build (what `make docs` runs), `py-lint`, `py-types`, `py-test`, `ts-lint`, `ts-types`, `ts-test`, `tf`, `tf-test`, `links`, `api-drift`, `sh-lint`, `sh-test` and `workflows` in parallel. Must stay under 60 s warm | Before every push. CI runs it. Each part: [Testing](../develop/testing.md#make-check) |
| `make fix` | | `ruff check --fix` and `ruff format` (backend), `biome check --write` (frontend), `terraform fmt -recursive infra` | Before you commit |
| `make e2e` | `E2E_BASE_URL`, `E2E_SHARD` (`<current>/<total>`), `CI` | Playwright. Without `E2E_BASE_URL`: builds the PWA, serves it with `vite preview` and FastAPI on moto, and runs every spec in six projects. With it: only `@deployed` tests on `iphone-light` and `desktop-dark` against that URL. Takes no other arguments | CI runs it. Locally, run one spec in `make shell` instead. See [Testing](../develop/testing.md#end-to-end-tests) |
| `make screenshots` | `BASE` (`origin/main`) | `scripts/screenshots.sh`: shoots every page in `frontend/screenshots/pages.spec.ts` from the working tree (after) and from `BASE` in a temporary worktree (before), into `.screenshots/` | For a PR that changes UI |
| `make api-client` | | Regenerates `frontend/src/api/schema.ts` from FastAPI's OpenAPI schema | After you change an endpoint or a model it returns. Commit the result |

## Build and release

| Target | Variables | What it does | When to use it |
| --- | --- | --- | --- |
| `make lambda` | | `scripts/lambda.sh`: builds `backend/dist/lambda.zip`, arm64, runtime dependencies only, reproducible | Rarely alone; `make build` runs it |
| `make build` | | `make lambda`, then `vite build` into `frontend/dist` | Before `deploy`. CI's build job runs it once for both stacks |
| `make deploy` | `STACK` (`staging` or `prod`), `TF_STATE_BUCKET`, AWS credentials, `CI` | `scripts/deploy.sh`: `terraform init` and `apply` the stack with the built zip (auto-approved only under `CI`; keeps a tripped kill switch tripped), then uploads `frontend/dist` to the stack's PWA bucket (assets first, `index.html` last). Writes `.deploy/<stack>.env`. Never builds | CI's deploy jobs. By hand only in an emergency |
| `make migrate` | `STACK`, `TF_STATE_BUCKET`, AWS credentials | `scripts/migrate.sh run`: opens the Updating window, upgrades the stack's table to this checkout's schema version, and leaves it Updating. A stack with no `table_name` output yet is skipped | CI runs it before `deploy` |
| `make migrate-end` | `STACK`, `TF_STATE_BUCKET`, AWS credentials | `scripts/migrate.sh end`: closes the Updating window | CI runs it after `deploy`. By hand after a failed deploy left the table Updating |

## Operate a deployed stack

| Target | Variables | What it does | When to use it |
| --- | --- | --- | --- |
| `make smoke` | `URL` (`https://<distribution domain>`) | `scripts/smoke.sh`: checks status, Content-Type, `Cache-Control`, `X-Robots-Tag`, a cache hit on the current Collection version and an OAC-signed POST, through CloudFront, with retries | After a deploy (CI does), or to check a stack is healthy |
| `make kill-switch-test` | `STACK`, `TF_STATE_BUCKET`, AWS credentials | Publishes a test message to the stack's own kill switch topic, waits for the API to reserve 0, checks the API is throttled and the PWA still serves, then resets it. Refuses to run while already tripped | CI runs it on staging on every deploy |
| `make kill-switch-reset` | `STACK`, `TF_STATE_BUCKET`, AWS credentials | Puts back the API's reserved concurrency (`api_reserved_concurrency` output) | After the kill switch tripped and you checked the bill. The [Kill switch reset workflow](../../.github/workflows/kill-switch-reset.yml) runs it with the deploy role |
| `make backup-snapshot` | `STACK`, `TF_STATE_BUCKET`, AWS credentials | Starts the stack's snapshot function with `{"kind":"pre-release"}` and waits up to 16 minutes for a new `snapshots/pre-release/` key. Skips a stack deployed before the function existed | The prod deploy job runs it before `deploy`; a failure stops the release |
| `make restore` | `STACK`, `SNAPSHOT`, `RECIPE` or `WEEK`, `TF_STATE_BUCKET`, AWS credentials | `scripts/restore.sh item`: puts one recipe or one Week Plan back on the stack from its own Backup Snapshot. Without `SNAPSHOT`, lists the keys, newest first, and changes nothing | The [Restore workflow](../../.github/workflows/restore.yml) runs it. By hand only when Actions cannot. See [Backups and restore](../operate/backups-and-restore.md#restore-one-recipe-or-one-week-plan) |
| `make restore-staging` | `SNAPSHOT`, `TF_STATE_BUCKET`, AWS credentials | `scripts/restore.sh all`: replaces everything in staging's table with prod's Backup Snapshot, copies the photos staging lacks, and writes `.deploy/staging.env`. Without `SNAPSHOT`, lists prod's keys and changes nothing | The [Backup drill workflow](../../.github/workflows/backup-drill.yml) runs it, then `smoke` and `e2e`. See [The backup drill](../operate/backups-and-restore.md#the-backup-drill) |

More in [Operate](../operate/index.md).

## Run a CLI

`enrich`, `fallback`, `backup` and `bulk-import` run `python -m recipes.<name> <ARGS>` in `backend/`, with no
TTY, so stdin and stdout are only the CLI's. The full commands are in the [CLI reference](cli.md).

| Target | Module | Example |
| --- | --- | --- |
| `make enrich` | `recipes.enrich` | `make enrich ARGS='substitutes http://api:8787' > backend/ask.json` |
| `make fallback` | `recipes.fallback` | `make fallback ARGS='run <stack URL>' > backend/packet.json` |
| `make backup` | `recipes.backup` | `make backup ARGS='pull <stack URL> --to backups'` |
| `make bulk-import` | `recipes.bulk_import` | `make bulk-import ARGS='<stack URL> -' < /abs/path/to/sources.csv` |

| Variable | Use |
| --- | --- |
| `ARGS` | The CLI's arguments, one line. Your shell splits it at spaces into words, with no globbing; each word reaches the CLI as one argument, never as shell. A newline is refused |
| `PLATEFUL_SERVICE_TOKEN` | Passed into these four targets only, when exported. `local-dev-service-token` for `make dev` |

- File arguments are relative to `backend/`. A host redirect (`> backend/ask.json`) is relative to the repo root.
- `http://api:8787` is `make dev`'s API, when `make dev` runs in the same worktree.
- The container mounts only the checkout, so a file outside it must come in on stdin (`-`).

## Watched browser

| Target | Variables | What it does | When to use it |
| --- | --- | --- | --- |
| `make browser` | `URL` (an origin with no path), `TIME_LIMIT` (`2h`) | Starts Chromium headed on a virtual display, shown through noVNC on 127.0.0.1 behind a one-time password it prints. `URL` must be local `make dev` (`http://localhost:<port>`) or exactly staging's URL from `.aws-setup.env`. Refuses prod, anything else, and CI | A manual check that needs a person. Ask the human first |
| `make browser-run` | `OUT` (`.screenshots/browser`) | Runs the step script on stdin against the running watched browser over CDP | Drive the browser: `make browser-run < step.mjs` |
| `make browser-stop` | | Removes the watched browser's container and network | Always, when you are done |

`STAGING_URL` is read only from `.aws-setup.env` (here or in the main checkout). The `Makefile` ignores it in
the environment or on the command line. See [`AGENTS.md`](../../AGENTS.md#watched-browser).

## Docs

| Target | Variables | What it does | When to use it |
| --- | --- | --- | --- |
| `make docs` | | Builds this site with `mkdocs build --strict` into `site/` | Before a PR that changes docs |
| `make docs-serve` | `DOCS_PORT` (8000) | Serves the site with live reload at `http://localhost:$DOCS_PORT` | While you write docs |
| `make docs-screenshots` | `SHOTS` (a grep) | Runs the Playwright config in `frontend/docs-screenshots/` and writes the annotated shots into `docs/images/` | After a UI change that a docs screenshot shows. See [Docs screenshots](../develop/docs-screenshots.md) |

## Housekeeping

| Target | What it does | When to use it |
| --- | --- | --- |
| `make clean` | Stops the watched browser, then removes this worktree's containers, volumes, networks and images (`docker compose down --volumes --remove-orphans --rmi all`) | Before you delete a worktree, or when a volume goes stale |
| `make prune` | `scripts/prune.sh`: removes the Docker leftovers of every `recipes-*` Compose project with no worktree. Skips a project with a running container; never touches `recipes-cache` | After deleting worktrees without `make clean` |

## Internal targets

These have no `##` description, so `make help` does not list them. You rarely run them yourself.

| Target | Where | What it does |
| --- | --- | --- |
| `gitleaks` | Host | The pre-commit hook: scans the diff on stdin for secrets |
| `aws` | Host | The setup wizard's way into AWS: runs `$CMD` in the `aws` container |
| `deps` | Container | `uv sync --locked` (backend) and `pnpm install --frozen-lockfile` (frontend) |
| `nltk-data` | Container | Fetches the ingredient parser's NLTK tagger once into the shared cache (`$NLTK_DATA`) |
| `dev-api` | Container | `uvicorn $(API_APP)` (default `recipes.local:app`) on 0.0.0.0:8787 with reload |
| `dev-web` | Container | `vite` on 0.0.0.0:5173 |
| `py-lint`, `py-types`, `py-test`, `ts-lint`, `ts-types`, `ts-test`, `tf`, `tf-test`, `links`, `api-drift`, `sh-lint`, `sh-test`, `workflows` | Container | The parts of `make check` |

## Variables

| Variable | Read by | Default | Meaning |
| --- | --- | --- | --- |
| `STACK` | `deploy`, `migrate`, `migrate-end`, `kill-switch-*`, `backup-snapshot`, `restore` | None | `staging` or `prod` |
| `SNAPSHOT` | `restore`, `restore-staging` | None: list the keys | A Backup Snapshot's key, such as `snapshots/nightly/<time>.jsonl.gz` |
| `RECIPE`, `WEEK` | `restore` | None | The recipe's id, or the Week Plan's Monday (`YYYY-MM-DD`). Give one |
| `URL` | `smoke`, `browser` | None | A stack's `https://` URL, or the watched browser's origin |
| `BASE` | `screenshots` | `origin/main` | The ref for the before shots |
| `DEV_PORT` | `dev` | `5173` | The host port for Vite |
| `DOCS_PORT` | `docs-serve` | `8000` | The host port for the docs site |
| `STAGING_PROFILE` | `dev` | None | An AWS profile for staging's dev user, in `~/.aws` |
| `STAGING_ACCOUNT_ID` | `dev` | `AWS_ACCOUNT_ID` from `.aws-setup.env` | Names staging's buckets |
| `TIME_LIMIT` | `browser` | `2h` | When the watched browser stops itself |
| `OUT` | `browser-run` | `.screenshots/browser` | Where step scripts write screenshots |
| `SHOTS` | `docs-screenshots` | None | A grep to shoot only some screenshots |
| `ARGS` | `enrich`, `fallback`, `backup`, `bulk-import` | None | The CLI's arguments |
| `PLATEFUL_SERVICE_TOKEN` | `enrich`, `fallback`, `backup`, `bulk-import` | None | The stack's Service Token |
| `E2E_BASE_URL` | `e2e` | None | Run against a deployed stack |
| `E2E_SHARD` | `e2e` | None | `<current>/<total>` |
| `TF_STATE_BUCKET` | `aws` container targets | None | Bootstrap's `state_bucket` output |
| `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `AWS_SESSION_TOKEN`, `AWS_REGION`, `AWS_DEFAULT_REGION` | `aws` container targets | None | Credentials, passed only when set |
| `CI` | All containers | Empty | Set in GitHub Actions: auto-approves `terraform apply`, retries e2e once, forbids `test.only` |

## Related

- [Develop](../develop/index.md)
- [CLI reference](cli.md)
- [Configuration](configuration.md)
