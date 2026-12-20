# Cost guard and kill switch

The whole AWS account has a $1-a-month spend guard. When it fires, a kill switch throttles each
stack's API to zero, so nothing metered can keep running. This page explains how it works, what the
household sees, how it is tested, and how to reset it.

## Why $1 and not $0

Almost everything runs inside AWS Always Free. S3 requests are the exception: about a third of a
cent a month. A $0 alarm would fire on normal use. Billing data also lags 6 to 12 hours, so other
controls bound spend in that gap.

| Control | Bound | Where |
| --- | --- | --- |
| API reserved concurrency | At most 3 API calls at once per stack | `api_reserved_concurrency` in each stack |
| WAF rate limit | 1,000 requests per IP per 5 minutes | `rate_limit` in `modules/site` |
| DynamoDB provisioned capacity | Throttles, never bills more | `modules/store` |
| Immutable cache keys | Repeat reads stop at CloudFront | [Architecture](architecture.md#caching-of-path-versioned-reads) |
| **Spend guard** | Throttles the API at $1 a month | `modules/spend-alarm`, `modules/kill-switch` |

See the [hosting ADR](../adr/2026-09-26-aws-hosting-fastapi-react.md).

## How it works, end to end

```mermaid
sequenceDiagram
    participant B as AWS Budget / Billing alarm (us-east-1)
    participant T as SNS plateful-spend-alarm
    participant E as Household email
    participant K as plateful-<stack>-kill-switch
    participant L as Lambda service
    participant A as plateful-<stack>-api
    participant P as Phones
    B->>T: Publish (cost > $1)
    T->>E: Email
    T->>K: Invoke (prod and staging)
    K->>L: PutFunctionConcurrency(api, 0)
    L-->>A: Reserved concurrency 0
    P->>A: GET /api/sync (through CloudFront)
    A-->>P: 429 throttled (or a 5xx from CloudFront)
    Note over P: Editors see "Editing is paused."
```

| Part | Detail |
| --- | --- |
| Budget `plateful-spend-alarm` | Actual cost, monthly, notifies when it is over 100% of $1. AWS sends an actual-cost alert only once per budget period. |
| Alarm `plateful-spend-alarm` | `AWS/Billing` `EstimatedCharges`, `Currency=USD`, Maximum over 6 hours, 1 period, `> 1`, `treat_missing_data = ignore`. It acts only on a change into `ALARM`. |
| Topic `plateful-spend-alarm` (`us-east-1`) | Receives both. Delivers to the household's confirmed emails and to each stack's kill switch. Bootstrap makes the kill switch subscriptions; the deploy roles have no grants on this topic. |
| Topic `plateful-<stack>-kill-switch` (`us-west-2`) | The stack's own topic. A message here trips only that stack. The kill switch test uses it. |
| Function `plateful-<stack>-kill-switch` | [`recipes.kill_switch.handler`](../../backend/src/recipes/kill_switch.py): logs each SNS record's topic, subject and message, then sets the API's reserved concurrency to 0. Its role can change only the API function's concurrency. |
| Lambda | With 0 reserved, Lambda throttles every call to the API, sign-in included |

Both stacks trip at once, because the spend alarm covers the whole account.

## What the household sees

| What | While the kill switch is tripped |
| --- | --- |
| The PWA shell, fonts, icons | Served by CloudFront from S3, as usual |
| Recipe photos | Served by CloudFront from S3, as usual |
| Recipes and the Collection the phone has cached | Open from the phone's offline cache |
| Versioned reads already cached at a CloudFront edge | Served by CloudFront |
| New reads (`/api/sync`, an uncached recipe) | Fail |
| Editor banner | **Editing is paused.** |
| Edits | Greyed out, with the note **Editing is paused.** |
| Grocery ticks and Extras | Queued on the phone as Queued Changes. They sync after the reset. The Grocery List says **Editing is paused. Ticks and added items sync later; the rest waits until it’s back.** |
| Sign in | Fails |
| Visitors | Nothing different is shown; anything that needs the API fails |

The phone treats a failed `/api/sync` poll while online like offline. It cannot tell the kill switch
from another API failure, so the text is the same. See [Install and offline](../guide/install-and-offline.md)
and the [offline and sync concepts](../concepts/offline-and-sync.md).

## When an alarm email arrives

1. Do not reset at once. The alarm means real spend.
2. Open **Billing and Cost Management** → **Bills**. Find the service and the stack that cost money.
3. Open **Cost Explorer** if you need a daily view.
4. Find the cause. Common causes:

    | Cause | Check |
    | --- | --- |
    | A flood of requests | CloudFront metrics, the API's CloudWatch logs |
    | A new resource outside Always Free | The bill's line items |
    | S3 request growth (bulk import, backups) | S3 line items |
    | A free-tier allowance used up | AWS Free Tier usage emails (85% warnings) |

5. Fix the cause. For example, revert a change, remove a resource, or wait for the month to end.
6. [Reset the kill switch](#reset-the-kill-switch).

## Reset the kill switch

The reset puts the API's reserved concurrency back to the stack's `api_reserved_concurrency` output
(3). Reset each tripped stack.

!!! warning "Check the bill first"
    A reset in the same month does not trip again. The billing alarm acts only on a change into
    `ALARM`, and the budget sends its actual-cost alert once per period. If the cause is still there,
    nothing stops the spend until next month.

=== "GitHub workflow (recommended)"

    1. Open the repo on GitHub → **Actions** → **Kill switch reset**.
    2. Select **Run workflow**.
    3. Keep the branch `main`. The job runs only on `main`.
    4. Select the stack: `staging` or `prod`.
    5. Select **Run workflow**.
    6. For prod, approve the `prod` environment (required reviewer).

    The workflow runs in the stack's environment with its deploy role, in the stack's deploy
    concurrency group, so it never runs during a deploy.

=== "make target"

    !!! warning
        This needs credentials that can change the stack's API function. For prod, that breaks the
        rule that nothing local holds prod credentials. Reset prod with the workflow. Use this tab
        for staging, or for prod only when CI is down.

    1. Put the stack's credentials and the state bucket in your shell. `read -rs` keeps each key
       out of your shell history; paste the value, then press ++enter++:

        ```sh
        read -rs AWS_ACCESS_KEY_ID && export AWS_ACCESS_KEY_ID
        read -rs AWS_SECRET_ACCESS_KEY && export AWS_SECRET_ACCESS_KEY
        read -rs AWS_SESSION_TOKEN && export AWS_SESSION_TOKEN
        export AWS_REGION=us-west-2 TF_STATE_BUCKET=plateful-tfstate-<account id>
        ```

    2. Run the reset:

        ```sh
        make kill-switch-reset STACK=<stack>
        ```

    The script reads the function name and the configured value from Terraform outputs, puts the
    concurrency back, reads it again, and fails if it is not the configured value. It refuses when
    the configured value is 0.

**Result:** the script prints `… reserves 3 again: the API is back.` Phones leave **Editing is paused.**
at their next sync poll, and Queued Changes sync.

| Option | What it does | When to use it | What it changes elsewhere |
| --- | --- | --- | --- |
| Kill switch reset workflow | Runs `make kill-switch-reset` in CI with the deploy role | Normal reset | Prod waits for the reviewer |
| `make kill-switch-reset` | The same, from your machine | CI is down | Needs credentials that can change the function |
| A deploy | Keeps the switch tripped. It never resets it. | Not a reset | See [the race](deploys-and-environments.md#what-make-deploy-does) |
| Wait for next month | Nothing resets by itself | Never: a reset is always by hand | |

## Deploys and a tripped switch

Terraform owns the API's reserved concurrency. A plain apply would undo a trip. `make deploy`
therefore reads the reserved concurrency first, and while it is 0 it applies with
`kill_switch_tripped=true`. The deploy log then says:

```text
deploy: the kill switch is tripped (plateful-prod-api reserves 0), so this deploy keeps it tripped.
deploy: check the bill first, then run make kill-switch-reset STACK=prod (infra/AGENTS.md).
```

## The kill switch test

The staging deploy job runs `make kill-switch-test STACK=staging` after smoke and before e2e, on
every release. You can also run it by hand with credentials for a stack.

```mermaid
flowchart TB
    a{API reserves 0 already?} -->|yes| stop1[Refuse: switch is tripped]
    a -->|no| b["GET /api/sync and / must be 200"]
    b -->|403| stop2[Refuse: WAF may block this IP]
    b -->|200| c[Publish to plateful-staging-kill-switch]
    c --> d[Wait up to 240 s for reserve 0]
    d -->|timeout| fail1[Fail: switch did not trip]
    d --> e["/api/sync must be 429 or 5xx"]
    e -->|403| fail2[Fail: WAF, not the throttle]
    e --> f["/ must be 200"]
    f --> g[Reset to configured value]
    g --> ok[Pass]
```

| Behaviour | Detail |
| --- | --- |
| Refuses when tripped | So the test's reset never undoes a real trip |
| Wait | 240 s by default (`KILL_SWITCH_TIMEOUT`). SNS invokes the function asynchronously, and Lambda retries a failed attempt after about 1 and then 2 more minutes. |
| Cleanup | If the test fails after it published, an exit trap resets the concurrency when it reads 0 |
| Real alarm during the test | It is reset with the test. Check the bill after a test that overlapped an alarm email. |
| Order in the job | Before e2e, because e2e uses much of the runner IP's WAF allowance |

If the test fails with "still reserves N after 240s", a late retry may still trip the switch. If the
API later reserves 0, run the reset.

## Check the wiring

A real spend alarm trips nothing unless both of these hold. The deploy's test uses the stack's own
topic, so it passes even when they do not.

| Check | How |
| --- | --- |
| The spend alarm topic has a confirmed Lambda subscription to `arn:aws:lambda:us-west-2:<account>:function:plateful-<stack>-kill-switch` | `aws sns list-subscriptions-by-topic --region us-east-1 --topic-arn <spend alarm topic>` |
| The kill switch's resource policy allows that topic | `aws lambda get-policy --function-name plateful-<stack>-kill-switch` shows `AWS:SourceArn` = the topic |

The setup wizard checks both in stages 7 and 18. If the subscription is missing, re-apply
`infra/bootstrap` (wizard stage 3). If the permission is missing, deploy the stack again.

## What to check first

| Symptom | First check |
| --- | --- |
| Editors see **Editing is paused.** while online | Lambda console → `plateful-<stack>-api` → **Configuration** → **Concurrency**. 0 means tripped. Or `aws lambda get-function-concurrency --function-name plateful-<stack>-api`. |
| You got an alarm email | The bill, then the reserved concurrency of both APIs |
| The switch tripped with no email | The kill switch's log group `/aws/lambda/plateful-<stack>-kill-switch` shows which topic tripped it, with the subject and message |
| A deploy log says the switch is tripped | The bill, then the reset |

## Related

- [Architecture: spend guard](architecture.md#spend-guard-budget-alarms-and-topics)
- [Troubleshooting](troubleshooting.md)
- [Hosting ADR](../adr/2026-09-26-aws-hosting-fastapi-react.md)
- [Updating window ADR](../adr/2026-12-13-updating-window-and-migrate-in-deploy.md) (why edits grey out)
