# Infrastructure code

This page explains the Terraform in [`infra/`](../../infra/): its roots, modules and tests, the state
bucket, and how to change the infrastructure safely.

What the deployed resources are and how they fit together is in [Architecture](../operate/architecture.md).
How a deploy runs is in [Deploys and environments](../operate/deploys-and-environments.md). The agents'
rules are in [`infra/AGENTS.md`](../../infra/AGENTS.md).

## The two hard limits

| Limit | What it means for a change |
| --- | --- |
| AWS Always Free, and the $1-a-month spend alarm | Read the [hosting ADR](../adr/2026-09-26-aws-hosting-fastapi-react.md) and the [stacks ADR](../adr/2026-09-26-prod-and-staging-stacks.md) before you add a resource |
| The CloudFront Free plan | Only managed cache, origin request and response headers policies, and at most five behaviours. No custom policies |

## Roots

A root is a folder you run `terraform init` and `apply` in. There are four.

```mermaid
flowchart TD
    boot["infra/bootstrap<br/>(human, admin credentials, once)"]
    prod["infra/stacks/prod<br/>(CI, prod deploy role)"]
    stg["infra/stacks/staging<br/>(CI, staging deploy role)"]
    tests["infra/tests<br/>(terraform test, mock providers)"]
    boot -->|"terraform_remote_state:<br/>OAC ids, spend alarm topic"| prod
    boot -->|"terraform_remote_state"| stg
    tests -.->|"loads and checks"| boot
    tests -.-> prod
    tests -.-> stg
```

| Root | Applied by | Makes |
| --- | --- | --- |
| [`bootstrap/`](../../infra/bootstrap/main.tf) | A human, with temporary admin credentials, through the [setup wizard](../operate/first-time-setup.md) | The state bucket, GitHub's OIDC provider, each stack's deploy role and permissions boundary, each stack's three CloudFront OACs, the account's spend alarm and its topic |
| [`stacks/prod/`](../../infra/stacks/prod/main.tf) | The prod deploy job, through `plateful-deploy-prod` | One whole stack, through `modules/stack` |
| [`stacks/staging/`](../../infra/stacks/staging/main.tf) | The staging deploy job, through `plateful-deploy-staging` | One whole stack, plus the dev user behind `make dev STAGING_PROFILE=…` |
| [`tests/`](../../infra/tests/main.tf) | `make check` (`tf-test`) | Nothing. Each run block loads a module or stack and checks it offline |

Bootstrap is the documented exception to "nothing local holds prod credentials". OACs carry no tags and get
generated ids, so no deploy role could be scoped to its own. Bootstrap makes them, and each stack reads their
ids from bootstrap's state.

### The two stacks

The stacks are thin callers of `modules/stack`. Only their values differ:

| Value | prod | staging |
| --- | --- | --- |
| Table capacity (read / write units) | 10 / 10 | 5 / 5 |
| `snapshot_read_units` | 5 (half, the app keeps the rest) | 5 (all of it) |
| `deletion_protection` | `true` | `false` |
| `api_reserved_concurrency` | 3 | 3 |
| Dev user | No | Yes (`modules/dev-user`) |
| State key | `prod/terraform.tfstate` | `staging/terraform.tfstate` |

Both are in `us-west-2` (see the [region ADR](../adr/2026-10-20-region-us-west-2.md)). The WAF web ACL is
in `us-east-1`, through a second provider alias.

Each stack has two variables that `make deploy` and the kill switch use:

| Variable | Default | Set by |
| --- | --- | --- |
| `lambda_zip` | `../../../backend/dist/lambda.zip` | `make build` makes the file |
| `kill_switch_tripped` | `false` | `scripts/deploy.sh` sets `true` while the API reserves 0, so a deploy keeps a tripped switch tripped |

## Modules

[`infra/modules/README.md`](../../infra/modules/README.md) lists every module. In short:

```mermaid
flowchart LR
    stack["stack"] --> access["stack-access<br/>(names, boundary, policies)"]
    stack --> store["store<br/>(table, images bucket, SSM)"]
    stack --> api["api<br/>(Lambda, function URL)"]
    stack --> ks["kill-switch"]
    stack --> backup["backup<br/>(bucket, snapshot Lambda, alarm)"]
    stack --> site["site<br/>(CloudFront, WAF, PWA bucket)"]
    store --> pb["private-bucket"]
    backup --> pb
    site --> pb
    bootstrap["bootstrap"] --> oa["origin-access"]
    bootstrap --> sa["spend-alarm"]
    bootstrap --> gdr["github-deploy-role"]
```

`modules/stack-access` decides every name:

| Resource | Name |
| --- | --- |
| Most resources | `plateful-<stack>-…` |
| Table | `plateful-<stack>` |
| Buckets | `plateful-<stack>-pwa-<account id>`, `plateful-<stack>-images-<account id>`, `plateful-<stack>-backup-<account id>` |
| SSM parameters | `/plateful/<stack>/…` |
| Deploy role | `plateful-deploy-<stack>` (outside the prefix on purpose) |
| State bucket | `plateful-tfstate-<account id>` |

### CloudFront behaviours

`modules/site` makes the distribution. Its behaviours, in order:

| Path | Origin | Cache policy | Origin request policy | Functions |
| --- | --- | --- | --- | --- |
| `/api/v/*` | API function URL | CachingOptimized | None (the whole key is in the path) | `noindex.js` (viewer response) |
| `/api/*` | API function URL | CachingDisabled | AllViewerExceptHostHeader | `noindex.js` |
| `/images/*` | Images bucket | CachingOptimized | None | `noindex.js` |
| Default | PWA bucket | CachingOptimized | None | `spa.js` (viewer request), `noindex.js` |

The managed policies that key on query strings also forward `Host`, which a function URL rejects. So
versioned reads put their cache key in the path. Every behaviour also has the managed security headers response policy, and only `/api/*` allows writes. See the
[path-versioned reads ADR](../adr/2026-10-26-path-versioned-reads-cached-at-cloudfront.md).

## State

| Fact | Value |
| --- | --- |
| Bucket | `plateful-tfstate-<account id>`, made by bootstrap |
| Keys | `bootstrap/terraform.tfstate`, `prod/terraform.tfstate`, `staging/terraform.tfstate` |
| Locking | S3's native lock file (`use_lockfile = true`) |
| Backend config | Each root's S3 backend leaves out the bucket. Init with `terraform init -backend-config="bucket=plateful-tfstate-<account id>"` |
| Who can read what | A deploy role may change only its own state key, and may only read bootstrap's |
| In the environment | `TF_STATE_BUCKET`, which `make deploy` and the other stack targets read |

Bootstrap is applied in two steps, because the state bucket must exist before state can live in it. The
wizard does both. The manual steps are in [`infra/AGENTS.md`](../../infra/AGENTS.md#human-steps).

## Tests

`make check` runs two Terraform targets, both offline, with no AWS credentials:

| Target | Runs |
| --- | --- |
| `tf` | `terraform fmt -check -recursive infra`, then `init -backend=false` and `validate` in `bootstrap/` and each stack |
| `tf-test` | `terraform test` in `infra/tests/`, against mock providers |

The test files:

| File | Checks |
| --- | --- |
| [`stack.tftest.hcl`](../../infra/tests/stack.tftest.hcl) | The Free plan and capacity rules: provisioned DynamoDB at the stacks' capacities, managed CloudFront policies only, at most five behaviours, `/api/v/*` ahead of `/api/*` with no origin request policy, `noindex.js` on every behaviour, `spa.js` on the default only, bootstrap's OAC on every origin. The spend guard: reserved concurrency, the WAF rate limit, the kill switch's wiring. The backups: lifecycle rules, the snapshot function's grants, schedule and alarm. Both stacks, tripped and not, and bootstrap |
| [`deploy-role.tftest.hcl`](../../infra/tests/deploy-role.tftest.hcl) | The deploy role's policy |
| [`spend-alarm.tftest.hcl`](../../infra/tests/spend-alarm.tftest.hcl) | The budget, the billing alarm and the subscriptions |

Add a run block when a module gains a rule that a later edit could break.

To run them alone: `make shell`, then `terraform -chdir=infra/tests init -backend=false && terraform -chdir=infra/tests test`.

## Change the infrastructure safely

1. **Check the limits.** Is the resource inside Always Free? Does it fit the CloudFront Free plan? Does it
   need an alarm? (The account has 10 free alarms and 10 free custom metrics; the stacks use 3 and 2.)
2. **Put shared resources in a module.** Keep `stacks/prod` and `stacks/staging` as thin callers with their
   own values.
3. **Name it through `stack-access`.** Every IAM role or user a stack makes must carry the stack's permissions
   boundary.
4. **Grant the deploy role.** A new kind of resource or AWS call needs a matching grant in
   `modules/github-deploy-role`. That module is applied through `bootstrap/`, so a human must re-apply
   bootstrap (re-run the wizard) **before** the first deploy that needs it.
5. **Add a test.** Add or extend a run block in `infra/tests/`.
6. **Build the zip.** The Lambda code is owned by Terraform (`filename` and `source_code_hash` from
   `backend/dist/lambda.zip`). Run `make build` before any `plan` or `apply`.
7. **Run `make fix` and `make check`.**
8. **Open the PR.** After the merge, the deploy applies staging, runs smoke, the kill switch test and the
   deployed e2e tests, then waits for approval to apply prod.

### Provider and Terraform versions

| Item | Where | How to change |
| --- | --- | --- |
| Terraform | The `hashicorp/terraform` image in `docker/Dockerfile`. Each root's `required_version` is `~> 1.16` | Dependabot bumps the image |
| AWS provider | `required_providers` in each root (`~> 6.69`) | After a change, run `terraform providers lock -platform=linux_amd64 -platform=linux_arm64 -platform=darwin_arm64` in that root (in `make shell`), and commit its `.terraform.lock.hcl`. `tests/` is a root too |

### Changes that need care

| Change | Why | What to do |
| --- | --- | --- |
| An OAC | OACs live in bootstrap | Apply bootstrap before the stacks' next deploy |
| The spend alarm topic | Stacks read `spend_alarm_topic_arn` from bootstrap | Apply bootstrap first |
| `api_reserved_concurrency` or the WAF `rate_limit` | Two phones' 3 s polls on one home IP make about 200 requests per 5 minutes; the limit is 1000 | Change them together. The account needs a Lambda concurrency limit of at least 106 (100 stay unreserved) |
| A new file type in the PWA | `deploy.sh` refuses an unknown extension before it uploads anything | Add it to `content_type` in `scripts/deploy.sh` |
| An SSM parameter | Terraform writes a placeholder at version 1 and never reverts a value set later | Set the real value with `aws ssm put-parameter --overwrite` |
| The table's schema | Items change shape | Follow [Change the schema](backend.md#change-the-schema) |

## Related

- [Architecture](../operate/architecture.md)
- [Deploys and environments](../operate/deploys-and-environments.md)
- [Cost guard and kill switch](../operate/cost-guard-and-kill-switch.md)
- [Configuration](../reference/configuration.md)
