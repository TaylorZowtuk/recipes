# First-time setup

This guide sets up a new AWS account and the GitHub repository for Plateful, with the setup wizard
[`scripts/aws-setup.sh`](../../scripts/aws-setup.sh). At the end, both stacks are deployed, on the
CloudFront Free plan, with sign-in configured and the spend guard armed.

!!! warning "Admin credentials"
    The wizard needs short-lived admin credentials for the AWS account. They stay in the wizard's
    memory and go to the toolchain container one command at a time. They are never written to disk.
    This is the one time a person holds credentials that can change prod.

## Before you start

| You need | Why |
| --- | --- |
| Docker running, with Compose v2 | Every AWS and Terraform command runs in the toolchain container (`make aws`) |
| GNU make 4 or later (`gmake` on macOS) | The wizard calls make |
| `gh`, signed in (`gh auth login`) | It sets GitHub environments and their variables |
| Admin access to the AWS account | IAM Identity Center, or an IAM user that can make an access key |
| The repo checked out, on the host | The wizard runs from the repo root |
| A password manager | For the Service Token of each stack |
| A Google account for the household | For the Google Cloud project with the OAuth clients |
| The household's email addresses | For alarm emails and the Editor Allowlist |
| Optional: a fresh Google account | The watched browser's test account (stage 16) |

## Run the wizard

1. Open a terminal on the host, in the repo.
2. Run the wizard:

    ```sh
    scripts/aws-setup.sh
    ```

3. Do each stage as the wizard asks. Press ++enter++ to go on. Press ++ctrl+c++ to stop.

The wizard has 19 stages. It always starts at stage 1 and runs every stage in order. Each stage
first checks what is already done, so a stage that is complete only says so.

!!! tip "Re-run a stage"
    There is no option to start at one stage. To re-run a stage, run the whole wizard again. Done
    stages pass quickly. Press ++enter++ to keep a saved value when a prompt shows
    **[Enter keeps current]**. Stages that need AWS need your credentials again (stage 2).

```mermaid
flowchart TB
    s1[1 Before you start] --> s2[2 Admin credentials] --> s3[3 Bootstrap step 1] --> s4[4 Bootstrap step 2]
    s4 --> s5[5 Lambda quota] --> s6[6 Billing alerts] --> s7[7 Alarm emails]
    s7 --> s8[8 GitHub environments] --> s9[9 Environment values] --> s10[10 First deploy]
    s10 --> s11[11 Free plan] --> s12[12-13 Stack secrets] --> s14[14-15 Groq keys]
    s14 --> s16[16 Test account] --> s17[17 Dev profile] --> s18[18 Check URLs] --> s19[19 Put credentials away]
```

## The stages

### 1. Before you start

| | |
| --- | --- |
| Checks | `docker` exists; GNU make 4 or 5; `gh` is signed in |
| You do | Press ++enter++ to build and check the toolchain image (a few minutes the first time) |
| Writes | Nothing |
| Stops if | A tool is missing. Install it, then run the wizard again. |

### 2. AWS: temporary admin credentials

| | |
| --- | --- |
| You do | Paste `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY` and, for Identity Center, `AWS_SESSION_TOKEN` (hidden input). Confirm the account ID is correct. |
| Checks | STS accepts the keys (it retries for up to a minute for a new key). The region `us-west-2` is enabled. |
| Does | If `us-west-2` is an opt-in region that is off, it offers to enable it and waits |
| Writes | `AWS_ACCOUNT_ID` to `.aws-setup.env` |

Two ways to get credentials:

| Option | How | Clean-up |
| --- | --- | --- |
| IAM Identity Center | AWS access portal → the account → your admin role → **Access keys** | None: they expire |
| IAM user access key | IAM → **Users** → your admin user → **Security credentials** → **Create access key** → **Command Line Interface** | Stage 19 tells you to delete it |

### 3. Bootstrap, step 1: apply with local state

`infra/bootstrap` makes the account-wide resources:

- the Terraform state bucket `plateful-tfstate-<account id>` (versioned)
- GitHub's OIDC provider (it imports an existing one)
- the $1 budget, the billing alarm and the `plateful-spend-alarm` topic, with each stack's kill switch subscribed
- each stack's deploy role, permissions boundary and three OACs

| Situation | What the stage does |
| --- | --- |
| First run | Writes `infra/bootstrap/backend_override.tf` (local backend), runs `terraform apply`. You read the plan and type `yes`. |
| An earlier run stopped in step 1 | Applies again with local state |
| Step 1 done, state not yet in the bucket | Says so, and leaves it to stage 4 |
| The state bucket exists | Plans `infra/bootstrap` against its S3 state. If there are changes, it shows the plan and you type `yes`. |

!!! warning "OIDC subject check"
    Before it applies, the stage compares GitHub's OIDC subject prefix for the repository with
    `github_subject_prefix` in [`infra/bootstrap/main.tf`](../../infra/bootstrap/main.tf). If they
    differ, it stops. Set the default to the value it prints, then run the wizard again.

!!! tip
    Run the wizard again whenever `infra/bootstrap` changes, for example when a deploy needs a new
    grant in `modules/github-deploy-role`. Stage 3 applies only the difference.

### 4. Bootstrap, step 2: move the state into its bucket

| | |
| --- | --- |
| Does | Removes `backend_override.tf`, then runs `terraform init -migrate-state -force-copy` so the state goes to `s3://plateful-tfstate-<account id>/bootstrap/terraform.tfstate` |
| You do | Confirm deletion of the local `infra/bootstrap/terraform.tfstate*` files |
| Stops if | The state is not in the bucket. Keep the local file and run the wizard again. |

### 5. Lambda concurrency quota

Each API reserves 3 concurrent executions. AWS keeps 100 unreserved for the rest of the account.
The account limit in `us-west-2` must be at least 100 plus every stack's reservation (106 today).
New accounts often start at 10.

| Situation | What the stage does |
| --- | --- |
| Limit is enough | Says so |
| An increase is already requested | Says so, and stops |
| Limit is too low | Offers to request 1000 through Service Quotas (quota `L-B99A9384`), opens the quota page, and stops |

AWS usually answers a quota request within a day, by email. Run the wizard again when the new limit
shows.

### 6. Billing alerts

The billing alarm watches `AWS/Billing EstimatedCharges` in `us-east-1`. AWS publishes that metric
only after you turn on billing alerts, which only the console can do.

1. Open **Billing preferences** → **Alert preferences** → **Edit**.
2. Select **Receive CloudWatch billing alerts**.
3. Select **Update**.

The metric can take a few hours to appear. Until then, the alarm shows **Insufficient data**. The $1
budget works without it.

### 7. Alarm emails

The stage subscribes the household's email addresses to three kinds of SNS topic:

| Topic | Region | Sends |
| --- | --- | --- |
| `plateful-spend-alarm` | `us-east-1` | Budget and billing alarm emails (and trips the kill switches) |
| `plateful-staging-backup` | `us-west-2` | Staging's stale backup alarm |
| `plateful-prod-backup` | `us-west-2` | Prod's stale backup alarm |

1. Type the addresses, separated by spaces. Press ++enter++ for none.
2. Open each **AWS Notification - Subscription Confirmation** email. There is one per address and
   topic.
3. Select **Confirm subscription** in each.
4. Answer **y** to **Check again?** until all are confirmed.

- Addresses already on the spend alarm topic also go to each backup topic.
- A backup topic exists only after its stack's first deploy (stage 10). Run the wizard again after
  stage 10 to subscribe to it.
- The addresses stay in SNS. They are never written to the repo or to `.aws-setup.env`.

The stage then checks that each stack's kill switch has a confirmed subscription to the spend alarm
topic, and, once the stack is deployed, that the kill switch allows that topic to invoke it.

### 8. GitHub environments: staging and prod

| Environment | Deploys from | Required reviewer |
| --- | --- | --- |
| `staging` | `main` only | None |
| `prod` | `main` only | You (the signed-in `gh` user) |

If an environment already has its rules, the wizard asks before it overwrites them, so a wait timer
or reviewer you set by hand stays. Check both on the page the wizard opens.

### 9. GitHub environment values

The wizard sets two variables and one secret on each environment. None of them gives access to
anything. The role ARN is a secret only so that the public logs hide the account ID in it.

| Name | Value |
| --- | --- |
| `DEPLOY_ROLE_ARN` (secret) | `arn:aws:iam::<account id>:role/plateful-deploy-<stack>` |
| `TF_STATE_BUCKET` | `plateful-tfstate-<account id>` |
| `AWS_REGION` | `us-west-2` |

### 10. First deploy of both stacks

| Situation | What the stage does |
| --- | --- |
| Both stacks have Terraform outputs | Says so |
| `deploy.yml` is not on `main` | Stops. Merge the PR that adds it, then run the wizard again. |
| Otherwise | Offers to start a **Deploy** run on `main`, opens it, and watches it |

1. Wait for the `staging` job to pass (deploy, smoke, kill switch test, e2e).
2. Select **Review deployments** → **prod** → **Approve and deploy**.

If the run fails, read its log. If CI cannot do a stack's first apply (for example, the deploy role
lacks a permission), the wizard offers to deploy that stack once from your machine with your admin
credentials (`make build`, then `make deploy STACK=<stack>`). Terraform shows the plan and asks
before it applies.

### 11. CloudFront Free plan, per distribution

For each deployed stack, the wizard offers to subscribe the distribution and its web ACL to the Free
plan:

```sh
aws pricing-plan-manager create-subscription --region us-east-1 --plan-family CloudFront \
  --plan-tier FREE --resource-arns <distribution_arn> <web_acl_arn>
```

Syncing takes 2–5 minutes. A `ValidationException` names a distribution feature the Free plan does
not allow. Check each distribution shows the Free plan on the CloudFront console page the wizard
opens.

### 12–13. Staging secrets, prod secrets

For each stack, the wizard sets the SSM parameters under `/plateful/<stack>/`. A parameter at
version 1 still holds Terraform's placeholder, and the wizard sets it. A parameter above version 1
is already set, and the wizard asks **Replace it?**.

| Parameter | You do | What the wizard stores |
| --- | --- | --- |
| `editor-allowlist` | Type the Editors' emails, comma-separated | The list |
| `session-hmac-key` | Nothing | 32 random bytes from `/dev/urandom`, base64, made in the container and never shown |
| `service-token-hash` | Generate a random password of 40 or more characters in your password manager. Save it as "Plateful &lt;stack&gt; service token". Paste it (hidden). | Only its SHA-256 |
| `google-client-id` | Make the stack's Google OAuth client (below). Paste its client ID. | The client ID |

!!! warning
    Replacing `session-hmac-key` signs every Editor out of that stack.

Make the Google OAuth client:

1. Use one Google Cloud project for Plateful. Create it if you have none. It needs no billing.
2. **Google Auth platform** → **Branding**: app name "Plateful &lt;stack&gt;", your email as support
   and contact.
3. **Audience**: user type **External**, publishing status **Testing**. Never set it to **In
   production**.
4. **Audience** → **Test users**: add the Editors' emails.
5. **Data Access**: add no scopes beyond `openid`, `email` and `profile`.
6. **Clients** → **Create client** → **Web application**, named "Plateful &lt;stack&gt;".
7. **Authorized JavaScript origins**: the stack's CloudFront URL. For staging, also
   `http://localhost:5173` and `http://localhost:<port>` for each other `DEV_PORT` you use.
8. Add no redirect URIs. You need no client secret.

The client ID ends in `.apps.googleusercontent.com`. Google can take a few minutes to apply new
origins. If a stack is not deployed yet, the wizard skips its client ID: run it again after stage 10.

A running Lambda reads the parameters again every 5 minutes.

### 14–15. Staging Groq key, prod Groq key

Optional. With a Groq API key, the API asks Groq's free model to suggest a Store Category for an
Extra it does not know. Without it, the Grocery List works the same, and the Editor picks the
category.

1. Create a free Groq account at `console.groq.com` (no card), or sign in.
2. **API Keys** → **Create API Key**, named "Plateful &lt;stack&gt;". Groq shows it once.
3. Paste it (hidden), or press ++enter++ to skip.

### 16. Test account for the watched browser

`make browser` drives a real Chromium on staging that you watch over noVNC. It needs its own Google
account to sign in.

| Rule | Why |
| --- | --- |
| A fresh Google account, used for nothing else | Agents type into it |
| Never a household account | |
| Never on prod's Editor Allowlist | The wizard checks prod's list and refuses the address if it is there |

The stage:

1. Writes `STAGING_URL` to `.aws-setup.env`. `make browser` reads staging's URL only from there.
2. Asks for the test account's email. Press ++enter++ to skip.
3. Refuses it if prod's allowlist is unset, unreadable, or holds the address.
4. Adds it to `/plateful/staging/editor-allowlist`.
5. Asks you to add it under **Audience** → **Test users** in the Google project.

Both OAuth clients are in one project, so the test account is a test user for prod's client too.
Prod's allowlist keeps it out of prod, and each API accepts only ID tokens for its own client.

### 17. Staging dev profile for make dev

Terraform makes the IAM user `plateful-staging-dev`, with access to staging's data only. This stage
makes its access key for `make dev STAGING_PROFILE=<profile>`.

1. Type a profile name, or press ++enter++ for `plateful-staging-dev`.
2. Confirm **Create an access key**.
3. In another terminal, run `make dev STAGING_PROFILE=<profile>`. Open `http://localhost:5173`.
   Check the page loads. Stop it with ++ctrl+c++.

| Writes | Where |
| --- | --- |
| `STAGING_PROFILE` | `.aws-setup.env` |
| `[<profile>]` with the key ID and secret | `~/.aws/credentials` (mode 600) |
| `[profile <profile>]` with `region = us-west-2` | `~/.aws/config` |

The stage then checks the key from the container: its identity is the dev user; it can read
staging's table, images bucket and parameters; it gets `AccessDenied` on prod's table and images
bucket (only once prod is deployed). If a check fails, the wizard stops.

To make a new key, delete the profile's section in `~/.aws/credentials` and the old key in IAM, then
run the wizard again. The user can have at most two keys.

### 18. Check both URLs

For each deployed stack, the wizard runs `make smoke URL=<url>` and opens `<url>/week`. It checks the
kill switch subscriptions again. Open both URLs on a phone too.

### 19. Put the admin credentials away

The wizard forgets the credentials.

| If you used | Do this |
| --- | --- |
| An IAM user access key | **Security credentials** → **Access keys** → the key → **Actions** → **Deactivate**, then **Delete** |
| Identity Center | Nothing. They expire. |

The wizard then lists everything it wrote and everything still to do by hand.

## What the wizard writes

| Where | What | Secret |
| --- | --- | --- |
| `.aws-setup.env` (repo root, gitignored, mode 600) | `AWS_ACCOUNT_ID`, `STAGING_URL`, `STAGING_PROFILE` | No |
| `~/.aws/credentials`, `~/.aws/config` | The staging dev profile | Yes (staging only) |
| SSM `/plateful/<stack>/*` | The five parameters | Yes |
| SNS | Email subscriptions | No |
| GitHub | `staging` and `prod` environments, their rules and variables | No |
| AWS | Bootstrap resources, the Free plan subscriptions, an optional quota request | No |

Other tools read `.aws-setup.env` too:

| Key | Read by |
| --- | --- |
| `AWS_ACCOUNT_ID` | `make dev STAGING_PROFILE=…`, to name staging's buckets (unless `STAGING_ACCOUNT_ID` is set) |
| `STAGING_URL` | `make browser`, and the `enrich-pending` skill |
| `STAGING_PROFILE` | You, as the value for `make dev STAGING_PROFILE=…` |

Make reads `.aws-setup.env` in the current worktree, or else in the main checkout.

## When to run the wizard again

| Event | Stages that matter |
| --- | --- |
| A PR changed `infra/bootstrap` or `modules/github-deploy-role` | 3 |
| A stack was deployed for the first time | 7 (backup topics), 11, 12–13 (client ID), 16, 17 |
| You want a new staging dev key | 17 (after you delete the old one) |
| You want to replace a secret | 12–15 (answer **y** to **Replace it?**) |
| A new household email for alarms | 7 |

For one parameter, you can also use the AWS CLI directly. See [Access](access.md).

## Related

- [Architecture](architecture.md)
- [Deploys and environments](deploys-and-environments.md)
- [Access](access.md)
- [Configuration reference](../reference/configuration.md)
