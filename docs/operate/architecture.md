# Architecture

This page describes the AWS resources of a Plateful stack, how a request moves through them, and
why they are built this way.

## Summary

| Fact | Value |
| --- | --- |
| Cloud | One AWS account (the household's, Always Free offers only) |
| Region | `us-west-2` for everything, except the WAF web ACL, the budget, the billing alarm and the spend alarm topic, which must be in `us-east-1` |
| Stacks | `staging` and `prod`, in the same account, each a call of [`modules/stack`](../../infra/modules/stack/main.tf) |
| Entry point | One CloudFront distribution per stack, on the flat-rate **Free plan** |
| API | FastAPI in one zip Lambda (arm64), run by the AWS Lambda Web Adapter, reached only through an `AWS_IAM` function URL |
| Data | One DynamoDB table per stack (provisioned, no indexes), three private S3 buckets per stack |
| Secrets | Five SecureString parameters per stack in SSM Parameter Store (Standard tier) |
| Infrastructure as code | Terraform, state in an S3 bucket with S3's native lock file |
| Deploys | GitHub Actions, one OIDC deploy role per stack, no stored AWS keys |
| Budget | $1 a month for the whole account, enforced by a kill switch |

## The whole picture

```mermaid
flowchart TB
    phone[Phone or browser] -->|HTTPS| cf
    subgraph edge[CloudFront, global]
        waf[WAF web ACL<br/>1,000 req / 5 min / IP]
        cf[Distribution<br/>4 behaviours]
        waf --- cf
    end
    cf -->|"/api/v/* (cached)<br/>/api/* (uncached)"| url[Lambda function URL<br/>AWS_IAM, OAC-signed]
    cf -->|"/images/*"| img[(S3 images bucket)]
    cf -->|"everything else"| pwa[(S3 PWA bucket)]
    url --> api[API Lambda<br/>FastAPI + Web Adapter]
    api --> ddb[(DynamoDB table)]
    api --> img
    api --> ssm[SSM parameters]
    api -.presigned links.-> bkp[(S3 backup bucket)]
    snap[Backup Lambda] --> bkp
    snap --> ddb
    ks[Kill switch Lambda] -->|reserved concurrency 0| api
```

## CloudFront

CloudFront is the only public entry point. The PWA and the API share one origin, so there is no
CORS, and the session cookie is first-party.

### Behaviours

The Free plan allows at most five behaviours and only managed policies. The distribution uses four.

| Order | Path | Origin | Methods | Cache policy | Origin request policy | Functions |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | `/api/v/*` | API (function URL) | GET, HEAD | `Managed-CachingOptimized` | None | `noindex` (viewer response) |
| 2 | `/api/*` | API (function URL) | All | `Managed-CachingDisabled` | `Managed-AllViewerExceptHostHeader` | `noindex` (viewer response) |
| 3 | `/images/*` | Images bucket | GET, HEAD | `Managed-CachingOptimized` | None | `noindex` (viewer response) |
| Default | `*` | PWA bucket | GET, HEAD | `Managed-CachingOptimized` | None | `spa` (viewer request), `noindex` (viewer response) |

Every behaviour also uses `Managed-SecurityHeadersPolicy`, compression, and HTTP/2 and HTTP/3. The
API and images behaviours are `https-only`. The default behaviour redirects HTTP to HTTPS.

### CloudFront Functions

| Function | Event | What it does | Why |
| --- | --- | --- | --- |
| `plateful-<stack>-spa` ([`spa.js`](../../infra/modules/site/spa.js)) | Viewer request, default behaviour | If the last part of the path has no `.`, it serves `/index.html` | App routes such as `/recipes/abc` open the PWA. A distribution-wide error page would also turn the API's 403 and 404 into `index.html`. |
| `plateful-<stack>-noindex` ([`noindex.js`](../../infra/modules/site/noindex.js)) | Viewer response, all behaviours | Adds `X-Robots-Tag: noindex` | Keeps the household's site out of search engines. The Free plan forbids custom response headers policies. |

!!! note
    CloudFront does not run a viewer-response function when the origin answers 400 or more. The
    API therefore sets `X-Robots-Tag: noindex` on its own responses too.

### Caching of path-versioned reads

The Collection and each recipe have a version number. The API puts every part of the cache key in
the path, so CloudFront can cache a read for a year with a managed policy.

```mermaid
sequenceDiagram
    participant P as Phone
    participant C as CloudFront
    participant A as API Lambda
    participant D as DynamoDB
    P->>C: GET /api/sync
    C->>A: (uncached)
    A->>D: read META#collection, META#updating
    A-->>P: collection_version 42
    P->>C: GET /api/v/collection/42
    alt First request at this edge
        C->>A: forward
        A->>D: Query cards and settings
        A-->>C: 200, Cache-Control immutable
        C-->>P: 200 (X-Cache Miss)
    else Later requests
        C-->>P: 200 from the edge (X-Cache Hit)
    end
```

| Request | Answer | Cached at the edge |
| --- | --- | --- |
| `GET /api/collection` | `307` to `/api/v/collection/<current>`, `no-store` | No |
| `GET /api/v/collection/<n>`, `n` current | `200`, `Cache-Control: public, max-age=31536000, immutable` | Yes, up to a year |
| `GET /api/v/collection/<n>`, `n` old | `307` to the current version, `no-store` | Up to 1 s (the policy's minimum TTL) |
| `GET /api/recipes/<id>` | `307` to `/api/v/recipes/<id>/<version>/<schema version>` | No |
| `GET /api/v/recipes/<id>/<v>/<s>`, current | `200`, `immutable` | Yes, up to a year |
| A `502` or `504` from Lambda | No `Cache-Control` | Up to 10 s (CloudFront's error caching minimum) |

Rules that follow from this:

- No route under `/api/v/*` checks for an Editor. No cookie reaches it, so every viewer gets the same
  answer.
- A deploy never invalidates CloudFront. A version number is never reused.
- The PWA files outside `assets/` are `no-cache`, so CloudFront revalidates them after the default
  behaviour's 1 s minimum TTL. Files in `assets/` have content hashes in their names.

See the [path-versioned reads ADR](../adr/2026-10-26-path-versioned-reads-cached-at-cloudfront.md).

### Origin Access Control (OAC)

Every origin uses OAC. The buckets are private and the function URL uses `AWS_IAM` auth. Nobody can
go around CloudFront's cache and the WAF to reach a metered service.

| Origin | OAC name | Who allows CloudFront |
| --- | --- | --- |
| API function URL | `plateful-<stack>-api` | Two Lambda permissions: `lambda:InvokeFunctionUrl` and `lambda:InvokeFunction` (via function URL), both for this distribution's ARN only |
| PWA bucket | `plateful-<stack>-pwa` | Bucket policy: `s3:GetObject` for `cloudfront.amazonaws.com` with `AWS:SourceArn` = this distribution |
| Images bucket | `plateful-<stack>-images` | The same bucket policy |

!!! warning "Writes must carry the body's SHA-256"
    OAC signs a write to the function URL only when the request has `x-amz-content-sha256` set to the
    SHA-256 of the body. Without it, the function URL answers `403`. The PWA and the CLIs send it on
    every `POST`, `PUT` and `PATCH`. `make smoke` checks this.

The OACs are made by `infra/bootstrap`, not by the stack. OACs have no tags and get generated IDs, so
no deploy role can be scoped to its own. Each stack reads its OAC IDs from bootstrap's state with
`terraform_remote_state`.

### WAF rate limit

| Setting | Value |
| --- | --- |
| Web ACL name | `plateful-<stack>`, in `us-east-1`, scope `CLOUDFRONT` |
| Rules | One: `rate-limit` |
| Limit | 1,000 requests per IP in a 300 s window (`rate_limit` in [`modules/site`](../../infra/modules/site/main.tf)) |
| Action | Block, with WAF's default `403` (the Free plan allows no custom response) |
| Default action | Allow |
| Metrics, sampled requests | Off |

Two phones on one home network polling `/api/sync` every 3 s make about 200 requests in 5 minutes.
If you change the poll, change the limit too. See the
[offline cache and sync ADR](../adr/2026-10-01-offline-cache-and-sync.md).

### The Free plan

The Free plan is a flat $0 subscription per distribution, with no overage charges. It includes the
WAF. It is not set in Terraform: the setup wizard subscribes each distribution and its web ACL with
`aws pricing-plan-manager create-subscription`. The account can hold three Free plan distributions.

| The Free plan forbids | So the stack uses |
| --- | --- |
| Custom cache, origin request and response headers policies | Managed policies, and CloudFront Functions for `noindex` and SPA routing |
| More than five behaviours | Four behaviours |
| Custom WAF responses | WAF's default `403` |

## Lambda and the Web Adapter

| Function | Handler | Memory | Timeout | Reserved concurrency | Triggered by |
| --- | --- | --- | --- | --- | --- |
| `plateful-<stack>-api` | `run.sh` (FastAPI through the [Lambda Web Adapter](https://github.com/awslabs/aws-lambda-web-adapter) layer `LambdaAdapterLayerArm64:30`) | 512 MB | 30 s | 3 (`api_reserved_concurrency`), or 0 while the kill switch is tripped | Its function URL, from CloudFront only |
| `plateful-<stack>-kill-switch` | `recipes.kill_switch.handler` | 128 MB | 10 s | None | SNS: the stack's own topic and the account's spend alarm topic |
| `plateful-<stack>-backup` | `recipes.backup.handler` | 512 MB | 900 s | None (async retries 0) | EventBridge at 10:00 UTC, and `make backup-snapshot` |

- All three run from the same zip, `backend/dist/lambda.zip`, which `make lambda` builds. The zip
  holds the `recipes` package and its runtime dependencies as arm64 wheels. It leaves out the
  ingredient parser and the fallback's browser: those run only in the local CLIs.
- The runtime follows `backend/.python-version` (`python3.14` today).
- Terraform owns the code (`filename` and `source_code_hash`), so a new zip is a planned change.
- The Web Adapter's readiness check is `/api/sync` (`AWS_LWA_READINESS_CHECK_PATH`), because FastAPI
  answers `404` on `/`.
- Each function has its own log group, `/aws/lambda/<function name>`, kept for 14 days.
- On a cold start the API checks the table's schema version. If the table is at another version, the
  API refuses to start. On an empty table it writes the first items (`META#schema`,
  `META#collection`, the Kitchen settings with the default Store Categories, the Favorite Sites).

Lambda instead of API Gateway: API Gateway's free allowance was a 12-month offer, and it has expired
for this account. See the [hosting ADR](../adr/2026-09-26-aws-hosting-fastapi-react.md).

## DynamoDB

One table per stack, named `plateful-<stack>`.

| Setting | prod | staging |
| --- | --- | --- |
| Billing mode | Provisioned, no auto scaling | Provisioned, no auto scaling |
| Read / write capacity | 10 / 10 | 5 / 5 |
| Keys | `PK` (string), `SK` (string) | The same |
| Secondary indexes | None | None |
| Deletion protection | On | Off |
| Point-in-time recovery | Off (nightly snapshots instead) | Off |
| Encryption | AWS-owned key (free) | The same |

Prod and staging together stay at or below 25 RCU and 25 WCU, the Always Free amount. Excess traffic
throttles instead of billing.

### Items

| Partition key (`PK`) | Sort key (`SK`) | What it holds |
| --- | --- | --- |
| `CARD` | `<recipe id>` | A recipe's Card: title, site, time, Difficulty, Tags, status, Preview Photo. One Query reads the whole grid. |
| `RECIPE#<recipe id>` | `RECIPE` | The full recipe: Source, Original, Our Version, facts, Enrichment Issues |
| `SOURCE#<dedupe key>` | `SOURCE` | The Source Guard: points at the recipe or the Queued Ingest that claims the Source |
| `INGEST` | `<ingest id>` | A Queued Ingest. ULIDs sort in queue order. |
| `CANON` | `<id>` | A Canonical Ingredient, with its Pantry Staple flag |
| `WORDING` | `<wording>` | A Wording Cache entry |
| `WEEK#<monday>` | `WEEK` | A Week Plan with its grocery ticks and Extras |
| `SETTINGS#kitchen` | `SETTINGS` | Kitchen settings (Store Categories) |
| `SETTINGS#favorite-sites` | `SETTINGS` | Every Favorite Site |
| `META#collection` | `META` | The Collection version, bumped by every write to shared data |
| `META#schema` | `META` | The table's schema version |
| `META#updating` | `META` | Present only while the table is Updating (a Schema Migration runs) |

See the [data model reference](../reference/data-model.md) and the
[DynamoDB and backups ADR](../adr/2026-09-27-dynamodb-source-of-truth-and-backups.md).

## S3 buckets

Every bucket is private (public access blocked) with SSE-S3 encryption.

| Bucket | Holds | Versioned | Lifecycle | Read by | Written by |
| --- | --- | --- | --- | --- | --- |
| `plateful-<stack>-pwa-<account id>` | The PWA bundle | No | None (old `assets/` stay on purpose) | CloudFront (OAC) | `make deploy` |
| `plateful-<stack>-images-<account id>` | Recipe photos as `images/<content hash>.webp` and `images/<content hash>-card.webp` | No (keys never change) | None | CloudFront (OAC), the backup Lambda | The API (`POST /api/images`) |
| `plateful-<stack>-backup-<account id>` | `snapshots/nightly/`, `snapshots/pre-release/`, `snapshots/monthly/`, `images/` | No | Nightly and pre-release expire after 30 days, monthly after 365 days, `images/` never. Incomplete uploads abort after 1 day. | The API (to presign `backup pull` links) | The backup Lambda only |
| `plateful-tfstate-<account id>` | Terraform state for `bootstrap/`, `staging/` and `prod/` | Yes | None | Deploy roles (own key), stacks (bootstrap key, read only) | Terraform |

The PWA bucket has `force_destroy` on. The others do not.

## SSM parameters

Five SecureString parameters per stack, under `/plateful/<stack>/`. Terraform makes each one with the
placeholder `placeholder-set-by-hand` as a write-only value, at version 1. Terraform never stores or
reverts the real value. The setup wizard sets them.

| Parameter | Holds | If unset (placeholder) |
| --- | --- | --- |
| `editor-allowlist` | The Editors' Google email addresses, comma-separated | Nobody can sign in |
| `session-hmac-key` | 32 random bytes, base64: the session cookie signing key | Nobody can sign in |
| `service-token-hash` | The hex SHA-256 of the stack's Service Token | The CLIs are Visitors |
| `google-client-id` | The stack's Google OAuth web client ID (not secret) | Sign-in answers `503` |
| `groq-api-key` | Optional Groq API key, for the Extra Store Category suggestion | No suggestion; the Editor picks the category |

The API reads all five with one `GetParameters` call when it first needs them, and again after 5
minutes. A change takes effect within 5 minutes. If a later read fails, the API keeps the last good
values. See [Access](access.md) and the [Configuration reference](../reference/configuration.md#ssm-parameters).

## Spend guard: budget, alarms and topics

```mermaid
flowchart LR
    budget[AWS Budget<br/>actual cost > $1/month] --> topic
    alarm[CloudWatch alarm<br/>EstimatedCharges > 1] --> topic
    topic[SNS plateful-spend-alarm<br/>us-east-1] --> email[Household email]
    topic --> ksp[prod kill switch]
    topic --> kss[staging kill switch]
    stopic[SNS plateful-staging-kill-switch] --> kss
    ptopic[SNS plateful-prod-kill-switch] --> ksp
    ksp --> apip[prod API: reserve 0]
    kss --> apis[staging API: reserve 0]
```

| Resource | Region | Made by | Purpose |
| --- | --- | --- | --- |
| Budget `plateful-spend-alarm` | Global (billing) | `bootstrap/` | Fires when actual monthly cost passes $1 |
| Alarm `plateful-spend-alarm` | `us-east-1` | `bootstrap/` | `EstimatedCharges` (Maximum, 6 h period) > 1 USD, missing data ignored |
| Topic `plateful-spend-alarm` | `us-east-1` | `bootstrap/` | Emails the household and trips both kill switches |
| Topic `plateful-<stack>-kill-switch` | `us-west-2` | The stack | Trips only that stack. The kill switch test uses it. |
| Alarm `plateful-<stack>-backup` | `us-west-2` | The stack | Fires when a whole UTC day has no completed nightly Backup Snapshot |
| Topic `plateful-<stack>-backup` | `us-west-2` | The stack | Emails the household about the stale backup alarm |

The household's email subscriptions are made by the setup wizard, never in Terraform, because the
repo is public. See [Cost guard and kill switch](cost-guard-and-kill-switch.md).

## IAM and deploy roles

```mermaid
flowchart LR
    job[GitHub Actions job<br/>in environment 'prod'] -->|OIDC token| sts[AWS STS]
    sts -->|AssumeRoleWithWebIdentity| role[plateful-deploy-prod]
    role -->|may change only| res["plateful-prod-* resources<br/>table plateful-prod<br/>/plateful/prod/*<br/>distributions tagged Stack=prod<br/>state key prod/"]
```

| Role or user | Made by | Trusts | May do |
| --- | --- | --- | --- |
| `plateful-deploy-<stack>` | `bootstrap/` | GitHub OIDC, subject `<github_subject_prefix>:environment:<stack>`, audience `sts.amazonaws.com` | Change the stack's prefixed resources, its table and parameters, the distributions tagged with its `Stack`, and its own state key. Read bootstrap's state. |
| Permissions boundary `plateful-<stack>-boundary` | `bootstrap/` | Not applicable | The most any role or user in the stack may do: its data, its logs, throttle its own API, write its backups |
| `plateful-<stack>-api` (role) | The stack | Lambda | The stack's data policy: read and write the table and images bucket, read the backup bucket, read `/plateful/<stack>/*` |
| `plateful-<stack>-kill-switch` (role) | The stack | Lambda | `Put/GetFunctionConcurrency` on the API function only, and its logs |
| `plateful-<stack>-backup` (role) | The stack | Lambda | `GetItem` and `Scan` on the table, read the images bucket, read and write (never delete) the backup bucket |
| `plateful-staging-dev` (user) | The staging stack | Not applicable | The staging data policy only. Its access key is made by the setup wizard, for `make dev STAGING_PROFILE=…`. |

- The deploy roles live in `bootstrap/` so that a deploy cannot widen its own permissions. A new
  kind of AWS resource needs a new grant in
  [`modules/github-deploy-role`](../../infra/modules/github-deploy-role/main.tf), applied by a human
  through `bootstrap/`.
- The OIDC subject uses GitHub's immutable form (owner and repository by name and ID). A renamed or
  re-created repository cannot assume the roles.
- Every name comes from [`modules/stack-access`](../../infra/modules/stack-access/main.tf).

## Prod and staging

| | prod | staging |
| --- | --- | --- |
| Who uses it | The household | The operator and CI, before each release |
| Table capacity | 10 RCU / 10 WCU | 5 RCU / 5 WCU |
| Snapshot read units | 5 (half the table) | 5 (all of it) |
| Table deletion protection | On | Off |
| Deploy approval | Required reviewer | None |
| Kill switch test on each release | No | Yes |
| e2e tests on each release | No | Yes (`@deployed` tests) |
| Pre-release Backup Snapshot | Yes | No |
| Dev IAM user | No | Yes (`plateful-staging-dev`) |
| Google OAuth origins | Its CloudFront URL | Its CloudFront URL and `http://localhost:5173` |
| Watched browser allowed | Never | Yes |

Both stacks share the account's Lambda and DynamoDB free allowances, the $1 budget and the spend
alarm. See the [stacks ADR](../adr/2026-09-26-prod-and-staging-stacks.md) and the
[region ADR](../adr/2026-10-20-region-us-west-2.md).

## Terraform layout

| Root | State key | Applied by | Holds |
| --- | --- | --- | --- |
| [`infra/bootstrap`](../../infra/bootstrap/main.tf) | `bootstrap/terraform.tfstate` | A human, with temporary admin credentials | State bucket, GitHub OIDC provider, deploy roles and boundaries, OACs, spend alarm |
| [`infra/stacks/staging`](../../infra/stacks/staging/main.tf) | `staging/terraform.tfstate` | CI (`plateful-deploy-staging`) | `modules/stack` and `modules/dev-user` |
| [`infra/stacks/prod`](../../infra/stacks/prod/main.tf) | `prod/terraform.tfstate` | CI (`plateful-deploy-prod`) | `modules/stack` |

Each root's S3 backend leaves out the bucket name. Initialise with
`terraform init -backend-config="bucket=plateful-tfstate-<account id>"`. See
[Infrastructure code](../develop/infrastructure-code.md) and the
[Terraform section of the configuration reference](../reference/configuration.md#terraform).

## Why it is built this way

| Choice | Reason | ADR |
| --- | --- | --- |
| AWS, not Cloudflare | Lambda runs real CPython for scraping and parsing, on an account the household already has | [Hosting](../adr/2026-09-26-aws-hosting-fastapi-react.md) |
| CloudFront Free plan | $0 flat rate with WAF; no overage | [Hosting](../adr/2026-09-26-aws-hosting-fastapi-react.md) |
| Function URL, not API Gateway | API Gateway's free offer expired | [Hosting](../adr/2026-09-26-aws-hosting-fastapi-react.md) |
| DynamoDB, provisioned | Always Free, conditional writes, throttles instead of billing | [DynamoDB and backups](../adr/2026-09-27-dynamodb-source-of-truth-and-backups.md) |
| Two stacks in one account | A second account would not get the Free plan or the legacy free tier | [Stacks](../adr/2026-09-26-prod-and-staging-stacks.md) |
| `us-west-2` | Supersedes the first choice, `ca-west-1` | [Region](../adr/2026-10-20-region-us-west-2.md) |
| SSM, not Secrets Manager | Standard parameters are free | [Hosting](../adr/2026-09-26-aws-hosting-fastapi-react.md) |
| Versions in the path | Managed cache policies only; query strings would forward `Host`, which a function URL rejects | [Path-versioned reads](../adr/2026-10-26-path-versioned-reads-cached-at-cloudfront.md) |
| Reserved concurrency 3 and a kill switch | Bound spend during the 6–12 hour lag of billing alarms | [Hosting](../adr/2026-09-26-aws-hosting-fastapi-react.md) |
