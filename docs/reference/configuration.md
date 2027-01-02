# Configuration reference

Every setting Plateful reads: environment variables, make variables, SSM parameters, Terraform
variables and outputs, GitHub environment variables and the local `.aws-setup.env` file.

## Environment variables

### API Lambda (`plateful-<stack>-api`)

Set by Terraform ([`modules/stack`](../../infra/modules/stack/main.tf) and
[`modules/api`](../../infra/modules/api/main.tf)).

| Variable | Value | Read by |
| --- | --- | --- |
| `TABLE_NAME` | `plateful-<stack>` | `Store.from_env` |
| `IMAGES_BUCKET` | `plateful-<stack>-images-<account id>` | `ImageStore.from_env` |
| `SSM_PREFIX` | `/plateful/<stack>/` | `Auth.from_env` |
| `BACKUP_BUCKET` | `plateful-<stack>-backup-<account id>` | `BackupBucket.from_env` (presigns `backup pull` links) |
| `AWS_LAMBDA_EXEC_WRAPPER` | `/opt/bootstrap` | The Lambda Web Adapter |
| `PORT` | `8080` | The Web Adapter and `run.sh` |
| `AWS_LWA_READINESS_CHECK_PATH` | `/api/sync` | The Web Adapter's readiness check |

### Kill switch Lambda (`plateful-<stack>-kill-switch`)

| Variable | Value |
| --- | --- |
| `API_FUNCTION_NAME` | `plateful-<stack>-api`: the function whose reserved concurrency it sets to 0 |

### Backup Lambda (`plateful-<stack>-backup`)

| Variable | Value |
| --- | --- |
| `TABLE_NAME` | `plateful-<stack>` |
| `IMAGES_BUCKET` | `plateful-<stack>-images-<account id>` |
| `BACKUP_BUCKET` | `plateful-<stack>-backup-<account id>` |
| `SNAPSHOT_READ_UNITS` | The stack's `snapshot_read_units` (5 on both stacks) |
| `AWS_LAMBDA_FUNCTION_NAME` | Set by Lambda. The stale backup metric's dimension. |

### CLIs

| Variable | Default | Read by | Meaning |
| --- | --- | --- | --- |
| `PLATEFUL_SERVICE_TOKEN` | None (required) | `enrich`, `fallback`, `bulk_import`, `backup pull` | The stack's Service Token. Passed into the container only by `make enrich`, `make fallback`, `make backup`, `make bulk-import`. |
| `AWS_*` credentials, `AWS_REGION` | None | `migrate` | Through `make migrate` and `make migrate-end` only |
| `NLTK_DATA` | `/work/cache/nltk_data` (image) | The ingredient parser | Where the NLTK tagger is cached |

### Local development (`make dev`)

| Variable | Default | Set by | Meaning |
| --- | --- | --- | --- |
| `API_APP` | `recipes.local:app` | `compose.staging.yaml` sets `recipes.staging:app` | The ASGI app `make dev-api` serves |
| `API_URL` | `http://127.0.0.1:8787` | `compose.yaml` sets `http://api:8787` for `web` | Where Vite proxies `/api` and `/images` |
| `AWS_DEFAULT_REGION` | `us-west-2` | `recipes.local` sets it if unset | Region for moto |
| `AWS_PROFILE` | None | `compose.staging.yaml`, from `STAGING_PROFILE` | The staging dev profile |
| `AWS_CONFIG_FILE`, `AWS_SHARED_CREDENTIALS_FILE` | None | `compose.staging.yaml` | `/work/aws/config` and `/work/aws/credentials` (your `~/.aws`, mounted read-only) |
| `TABLE_NAME`, `IMAGES_BUCKET`, `BACKUP_BUCKET`, `SSM_PREFIX` | None | `compose.staging.yaml` | Staging's names, with `STAGING_ACCOUNT_ID` |

Under `recipes.local` (plain `make dev`), the settings are fixed in
[`local.py`](../../backend/src/recipes/local.py): Editor `editor@example.com`, Google credential
`fake:<email>`, client ID `local-dev-client`, Service Token `local-dev-service-token`.

### Playwright (`make e2e`, `make screenshots`)

| Variable | Default | Meaning |
| --- | --- | --- |
| `E2E_BASE_URL` | None (local build) | Run against a deployed stack: only `@deployed` tests, on `iphone-light` and `desktop-dark`, no traces |
| `E2E_SHARD` | None | `<current>/<total>`: run one shard |
| `E2E_ALL_PROJECTS` | Set by the config | Run every project (local runs, or when `--project` is given) |
| `CI` | Empty | Forbids `.only`, retries once, writes the HTML report |
| `APP_ROOT` | `..` | The checkout to test (`make screenshots` points it at the base branch) |
| `PLAYWRIGHT_TEST_DIR` | `e2e` | The test folder |
| `SCREENSHOT_DIR` | None | Where `make screenshots` writes |

### Toolchain image ([`docker/Dockerfile`](../../docker/Dockerfile))

| Variable | Value |
| --- | --- |
| `IN_CONTAINER` | `1`: the Makefile runs its in-container recipes |
| `HOME` | `/work/home` |
| `XDG_CACHE_HOME` | `/work/cache` (the shared `recipes-cache` volume) |
| `UV_CACHE_DIR`, `UV_PYTHON_INSTALL_DIR`, `UV_LINK_MODE` | `/work/cache/uv`, `/work/cache/python`, `copy` |
| `pnpm_config_store_dir`, `pnpm_config_confirm_modules_purge` | `/work/cache/pnpm-store`, `false` |
| `NLTK_DATA` | `/work/cache/nltk_data` |
| `COREPACK_ENABLE_DOWNLOAD_PROMPT`, `PYTHONDONTWRITEBYTECODE` | `0`, `1` |
| `TF_PLUGIN_CACHE_DIR` | Set by the Makefile per target, under `$XDG_CACHE_HOME` |

### Scripts

| Variable | Default | Read by | Meaning |
| --- | --- | --- | --- |
| `TF_STATE_BUCKET` | None (required) | `deploy.sh`, `kill-switch.sh`, `backup-snapshot.sh`, `migrate.sh`, `restore.sh` | `plateful-tfstate-<account id>` |
| `CI` | Empty | `deploy.sh` | When set: `terraform apply -input=false -auto-approve`, `TF_IN_AUTOMATION=1`. `browser.sh` refuses to run. |
| `KILL_SWITCH_TIMEOUT` | `240` | `kill-switch.sh` | Seconds to wait for the trip. `make kill-switch-test` does not pass it into the container, so it applies only when you run the script directly. |
| `BASE` | `origin/main` | `screenshots.sh` | The "before" ref |
| `TIME_LIMIT` | `2h` | `browser.sh` | The watched browser stops after this |
| `OUT` | `.screenshots/browser` | `browser.sh run` | Where step scripts write screenshots |

## Make variables

Pass these on the command line: `make deploy STACK=<stack>`.

| Variable | Used by | Default | Meaning |
| --- | --- | --- | --- |
| `STACK` | `deploy`, `kill-switch-test`, `kill-switch-reset`, `backup-snapshot`, `migrate`, `migrate-end`, `restore` | None (required) | `staging` or `prod` (a folder under `infra/stacks/`) |
| `SNAPSHOT` | `restore`, `restore-staging` | None | A Backup Snapshot's key, such as `snapshots/nightly/<time>.jsonl.gz`. Without it, the target lists the keys and changes nothing. |
| `RECIPE`, `WEEK` | `restore` | None (one is required with `SNAPSHOT`) | The recipe's id, or the Week Plan's Monday (`YYYY-MM-DD`) |
| `URL` | `smoke` | None (required) | `https://<distribution domain>` |
| `URL` | `browser` | None (required) | `http://localhost:<port>`, `http://127.0.0.1:<port>`, or exactly `STAGING_URL` |
| `ARGS` | `enrich`, `fallback`, `backup`, `bulk-import` | None | The CLI's arguments, one line |
| `DEV_PORT` | `dev` | `5173` | Host port for the Vite dev server (on `127.0.0.1`) |
| `STAGING_PROFILE` | `dev` | None | Run against staging with this `~/.aws` profile (static keys, region set) |
| `STAGING_ACCOUNT_ID` | `dev` | `AWS_ACCOUNT_ID` from `.aws-setup.env` | Names staging's buckets |
| `STAGING_URL` | `browser` | From `.aws-setup.env` only | Cannot be set on the command line or in the environment (`override`) |
| `BASE` | `screenshots` | `origin/main` | The "before" ref |
| `TIME_LIMIT` | `browser` | `2h` | |
| `OUT` | `browser-run` | `.screenshots/browser` | |
| `E2E_BASE_URL`, `E2E_SHARD` | `e2e` | None | Passed into the container when set |

Environment variables the containers receive:

| Container (compose service) | Receives from your environment |
| --- | --- |
| `tools` (most targets) | `CI`, `E2E_BASE_URL`, `E2E_SHARD`; plus `PLATEFUL_SERVICE_TOKEN` for the four CLI targets |
| `aws` (`deploy`, `kill-switch-*`, `backup-snapshot`, `migrate`, `migrate-end`, `restore`, `restore-staging`, and the wizard's `make aws`) | `CI`, `TF_STATE_BUCKET`, `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `AWS_SESSION_TOKEN`, `AWS_REGION`, `AWS_DEFAULT_REGION` |
| `api`, `web` (`make dev`) | `CI`; `api` also gets the staging settings with `STAGING_PROFILE` |

The Makefile also sets `COMPOSE_PROJECT_NAME` (one per worktree), `NODE_VERSION` (from `.nvmrc`),
`PLAYWRIGHT_VERSION` (from `frontend/pnpm-lock.yaml`), `HOST_UID`, `HOST_GID` and `GIT_COMMON_DIR`.
Do not set them yourself.

## SSM parameters

Each stack has five SecureString parameters (Standard tier) under `/plateful/<stack>/`. Terraform
writes `placeholder-set-by-hand` once (version 1) as a write-only value and never reverts a real
value. The API reads all five in one `GetParameters` call, keeps them 5 minutes, and keeps the last
good values if a later read fails.

| Name | Format | Placeholder or invalid means | Set by |
| --- | --- | --- | --- |
| `editor-allowlist` | Emails, comma-separated; entries without `@` are ignored; case-insensitive | Nobody is an Editor | Wizard stages 12–13 and 16 |
| `session-hmac-key` | Base64 of at least 32 bytes | Nobody can sign in (`503`) | Wizard stages 12–13 |
| `service-token-hash` | 64 lowercase hex characters (SHA-256 of the token) | The Service Token is refused | Wizard stages 12–13 |
| `google-client-id` | `….apps.googleusercontent.com` | Sign-in answers `503` **Sign-in isn't configured** | Wizard stages 12–13 |
| `groq-api-key` | Groq API key | No Store Category suggestion for Extras | Wizard stages 14–15 (optional) |

A value that starts with `placeholder` counts as unset for `google-client-id` and `groq-api-key`.

## Terraform

### Stack roots: `infra/stacks/prod`, `infra/stacks/staging`

Variables:

| Variable | Type | Default | Meaning |
| --- | --- | --- | --- |
| `lambda_zip` | string | `../../../backend/dist/lambda.zip` | The API's zip, built by `make lambda` |
| `api_reserved_concurrency` | number | `3` | The API's reserved concurrency; the kill switch reset restores it. Must be 0–10. |
| `kill_switch_tripped` | bool | `false` | `make deploy` sets it while the API reserves 0, so the apply keeps it at 0 |

Fixed values passed to `modules/stack`:

| Value | prod | staging |
| --- | --- | --- |
| `read_capacity` / `write_capacity` | 10 / 10 | 5 / 5 |
| `snapshot_read_units` | 5 | 5 |
| `deletion_protection` | `true` | `false` |
| Backend key | `prod/terraform.tfstate` | `staging/terraform.tfstate` |
| Default tags | `Project=plateful`, `Stack=prod` | `Project=plateful`, `Stack=staging` |

Outputs:

| Output | Meaning | Used by |
| --- | --- | --- |
| `distribution_domain` | `<id>.cloudfront.net` | `deploy.sh` (the URL), `kill-switch.sh`, `restore.sh`, the wizard |
| `distribution_id` | CloudFront distribution ID | |
| `distribution_arn` | For the Free plan subscription | The wizard |
| `web_acl_arn` | For the Free plan subscription | The wizard |
| `pwa_bucket` | The PWA bucket | `deploy.sh` |
| `images_bucket` | The images bucket | `restore.sh`, the wizard |
| `function_name` | The API function (older name, kept for old state) | `deploy.sh` fallback |
| `api_function_name` | The API function | `deploy.sh`, `kill-switch.sh` |
| `api_reserved_concurrency` | The configured value to restore | `kill-switch.sh reset` |
| `kill_switch_topic_arn` | The stack's own kill switch topic | `kill-switch.sh test` |
| `table_name` | The table | `migrate.sh`, `restore.sh`, the wizard |
| `backup_bucket` | The backup bucket | `backup-snapshot.sh`, `restore.sh` |
| `restore_bucket` (staging only) | Prod's backup bucket, which the backup drill loads from | `restore.sh` |
| `backup_function_name` | The snapshot function | `backup-snapshot.sh` |
| `deploy_role_arn` | The stack's deploy role | |
| `dev_user` (staging only) | `plateful-staging-dev` | The wizard (stage 17) |

`modules/stack` also outputs `access`, `api_applied_reserved_concurrency`, `kill_switch`, `backup`,
`api_environment` and `table_capacity`, which the offline tests in `infra/tests` read.

### Bootstrap root: `infra/bootstrap`

| Variable | Type | Default | Meaning |
| --- | --- | --- | --- |
| `github_subject_prefix` | string | `repo:TaylorZowtuk@43101199/recipes@1386669274` | The repository part of GitHub's OIDC `sub` claim. Read it with `gh api repos/<owner>/<repo>/actions/oidc/customization/sub --jq .sub_claim_prefix`. |
| `stacks` | set(string) | `["prod", "staging"]` | Stacks to make deploy roles and OACs for; each is also a GitHub environment |

| Output | Meaning |
| --- | --- |
| `state_bucket` | `plateful-tfstate-<account id>`; the value of `TF_STATE_BUCKET` |
| `deploy_role_arns` | Each stack's deploy role ARN |
| `origin_access_control_ids` | Each stack's OAC IDs (`api`, `pwa`, `images`), read by the stack |
| `spend_alarm_topic_arn` | The account's spend alarm topic, read by each stack |

### Module variables

Variables with defaults are the ones you can tune. The others are wiring.

| Module | Variable | Default | Meaning |
| --- | --- | --- | --- |
| `stack` | `stack`, `read_capacity`, `write_capacity`, `snapshot_read_units`, `deletion_protection`, `lambda_zip` | None | From the stack root |
| `stack` | `api_reserved_concurrency` | `3` | 0–10 |
| `stack` | `kill_switch_tripped` | `false` | |
| `api` | `memory_size` | `512` | MB |
| `api` | `timeout` | `30` | Seconds. `migrate.py`'s drain assumes 30. |
| `api` | `log_retention_days` | `14` | |
| `api` | `function_name`, `zip_path`, `runtime`, `lwa_layer_arn`, `reserved_concurrency`, `environment`, `data_policy_json`, `permissions_boundary_arn` | None | Wiring |
| `site` | `rate_limit` | `1000` | Requests per IP per 5 minutes before WAF blocks it. Change it with the phones' 3 s sync poll. |
| `site` | `prefix`, `pwa_bucket`, `images_bucket`, `images_bucket_arn`, `images_bucket_regional_domain_name`, `function_name`, `function_url_domain`, `origin_access_control_ids` | None | Wiring |
| `store` | `read_capacity`, `write_capacity` | None | Prod and staging together at most 25 each |
| `store` | `table_name`, `images_bucket`, `ssm_prefix`, `deletion_protection` | None | |
| `backup` | `read_units` | None | The Scan's pace |
| `backup` | `log_retention_days` | `14` | |
| `backup` | `name`, `bucket`, `zip_path`, `runtime`, `table_name`, `table_arn`, `images_bucket`, `images_bucket_arn`, `permissions_boundary_arn` | None | Wiring |
| `kill-switch` | `log_retention_days` | `14` | |
| `kill-switch` | `name`, `zip_path`, `runtime`, `api_function_name`, `api_function_arn`, `account_topic_arn`, `permissions_boundary_arn` | None | Wiring |
| `private-bucket` | `versioned` | `false` | `true` for the state bucket |
| `private-bucket` | `force_destroy` | `false` | `true` for the PWA bucket |
| `private-bucket` | `name` | None | |
| `spend-alarm` | `account_id`, `kill_switch_arns` | None | The limit is fixed at $1 in the module |
| `github-deploy-role` | `stack`, `account_id`, `region`, `subject_prefix`, `oidc_provider_arn`, `state_bucket` | None | |
| `stack-access` | `stack`, `account_id`, `region` | None | Decides every name |
| `origin-access` | `names` | None | |
| `dev-user` | `name`, `data_policy_json`, `permissions_boundary_arn` | None | |

Fixed values in the modules: the Lambda Web Adapter layer `LambdaAdapterLayerArm64:30`; the runtime
`python<backend/.python-version>`; the backup schedule `cron(0 10 * * ? *)`; snapshot retention 30
(nightly, pre-release) and 365 (monthly) days; the stale backup alarm's 2-day warm-up.

### Resource names

From [`modules/stack-access`](../../infra/modules/stack-access/main.tf):

| Resource | Name |
| --- | --- |
| Prefix | `plateful-<stack>` |
| Table | `plateful-<stack>` |
| Buckets | `plateful-<stack>-pwa-<account>`, `plateful-<stack>-images-<account>`, `plateful-<stack>-backup-<account>` |
| Functions (and roles, log groups) | `plateful-<stack>-api`, `plateful-<stack>-kill-switch`, `plateful-<stack>-backup` |
| SNS topics | `plateful-<stack>-kill-switch`, `plateful-<stack>-backup`, and the account's `plateful-spend-alarm` |
| EventBridge rule, alarm | `plateful-<stack>-backup` |
| CloudFront Functions | `plateful-<stack>-spa`, `plateful-<stack>-noindex` |
| WAF web ACL | `plateful-<stack>` |
| OACs | `plateful-<stack>-api`, `plateful-<stack>-pwa`, `plateful-<stack>-images` |
| Permissions boundary | `plateful-<stack>-boundary` |
| Deploy role | `plateful-deploy-<stack>` (outside the prefix on purpose) |
| SSM path | `/plateful/<stack>/` |
| State bucket | `plateful-tfstate-<account>` |
| Dev user | `plateful-staging-dev` |

## GitHub

### Environment variables

Set by the setup wizard (stage 9) on each environment, `staging` and `prod`:

| Variable | Value | Read by |
| --- | --- | --- |
| `TF_STATE_BUCKET` | `plateful-tfstate-<account>` | `deploy.yml`, `kill-switch-reset.yml`, `restore.yml`, `backup-drill.yml` |
| `AWS_REGION` | `us-west-2` | The same |

### Environments

| Environment | Branch policy | Required reviewer | Used by |
| --- | --- | --- | --- |
| `staging` | `main` only | None | `deploy.yml` `staging` job, `kill-switch-reset.yml`, `restore.yml`, `backup-drill.yml` |
| `prod` | `main` only | The operator | `deploy.yml` `prod` job, `kill-switch-reset.yml`, `restore.yml` |
| `github-pages` | `main` only | None | `docs.yml` `deploy` job. GitHub made it when Pages was turned on. |

### Secrets

Set by the setup wizard (stage 9) on each environment, `staging` and `prod`:

| Secret | Value | Read by |
| --- | --- | --- |
| `DEPLOY_ROLE_ARN` | `arn:aws:iam::<account>:role/plateful-deploy-<stack>` | `deploy.yml`, `kill-switch-reset.yml`, `restore.yml`, `backup-drill.yml` |

It gives no access. It is a secret only so that the public logs hide the account ID in it. There are
no AWS keys in GitHub: deploys use OIDC.

### Workflows

| Workflow | Trigger | Inputs |
| --- | --- | --- |
| [`backup-drill.yml`](../../.github/workflows/backup-drill.yml) | Manual | `snapshot`: a key in prod's backup bucket; empty lists them |
| [`ci.yml`](../../.github/workflows/ci.yml) | Pull requests, manual | None |
| [`deploy.yml`](../../.github/workflows/deploy.yml) | Push to `main`, manual | None |
| [`docs.yml`](../../.github/workflows/docs.yml) | Push to `main` that changes the docs site or its toolchain, manual | None |
| [`kill-switch-reset.yml`](../../.github/workflows/kill-switch-reset.yml) | Manual | `stack`: `staging` or `prod` |
| [`restore.yml`](../../.github/workflows/restore.yml) | Manual | `stack`; `snapshot`: a key in its backup bucket, empty lists them; `recipe`: an id, or `week`: a Monday |

## `.aws-setup.env`

The setup wizard writes this file at the repo root (gitignored, mode 600). It holds no secrets. Make
reads it in the current worktree, or else in the main checkout.

| Key | Written at | Read by |
| --- | --- | --- |
| `AWS_ACCOUNT_ID` | Stage 2 | `make dev STAGING_PROFILE=…` (as the default `STAGING_ACCOUNT_ID`) |
| `STAGING_URL` | Stage 16 | `make browser`; the `enrich-pending` skill |
| `STAGING_PROFILE` | Stage 17 | You |

## Fixed values in the code

| Value | Where | Meaning |
| --- | --- | --- |
| 5 minutes | `auth.SETTINGS_TTL` | How long the API keeps the SSM parameters |
| 365 days, 1 day | `auth.SESSION_LIFETIME`, `auth.REISSUE_AFTER` | Session lifetime and renewal |
| `plateful_session` | `auth.SESSION_COOKIE` | Cookie name |
| `x-plateful-service-token` | `auth.SERVICE_TOKEN_HEADER` | Service Token header |
| 15 minutes | `backup.LINK_SECONDS` | `backup pull` link lifetime |
| 500 | `backup.IMAGE_LINKS_PER_PAGE` | Image links per page |
| 60 s | `api.RETRY_AFTER_SECONDS` | `Retry-After` on a `503` while Updating |
| 45 s, 2 RCU, 4 WCU | `migrate` defaults | The Updating window's drain and pace |
| 11 | `packet.ENRICHMENT_VERSION` | The current Enrichment Version |

## Related

- [CLI reference](cli.md)
- [Make targets](make-targets.md)
- [Architecture](../operate/architecture.md)
- [First-time setup](../operate/first-time-setup.md)
