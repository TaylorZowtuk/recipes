# Operate Plateful

This section is for the operator: the person who looks after the household's two AWS stacks,
**staging** and **prod**. It tells you what to do, and when.

!!! note "You and the household"
    The operator is usually one of the two [Editors](../reference/glossary.md). The household uses
    the app. The operator keeps the stacks running, safe and inside the $1-a-month budget.

## What you look after

```mermaid
flowchart LR
    gh[GitHub: main branch] -->|push| ci[Deploy workflow]
    ci --> stg[staging stack]
    ci -->|you approve| prod[prod stack]
    prod --> bk[(Backup bucket)]
    bk -->|backup pull, monthly| home[Folder the household controls]
    alarm[$1 spend alarm] -->|trips| ks[Kill switch]
    ks --> stg
    ks --> prod
```

| Part | What it is | Page |
| --- | --- | --- |
| Two stacks | One AWS account, region `us-west-2`, one stack for checks and one for the household | [Architecture](architecture.md) |
| Releases | A push to `main` deploys staging, then prod after your approval | [Deploys and environments](deploys-and-environments.md) |
| Spend guard | A $1 budget and alarm that throttle the API when they fire | [Cost guard and kill switch](cost-guard-and-kill-switch.md) |
| Backups | Nightly and pre-release Backup Snapshots, plus your monthly off-AWS copy | [Backups and restore](backups-and-restore.md) |
| Recipe pipeline | The local CLIs that finish Queued Ingests and enrich Pending recipes | [Enrich and fallback](enrich-and-fallback.md), [Bulk import](bulk-import.md) |
| Access | Who can edit, and the token the CLIs use | [Access](access.md) |

## Routine

| When | Task | How | Page |
| --- | --- | --- | --- |
| Once, for a new account | Set up AWS and GitHub | Run `scripts/aws-setup.sh` on the host | [First-time setup](first-time-setup.md) |
| Each merge to `main` | Watch staging's job. Approve prod. | GitHub Actions → **Deploy** → **Review deployments** | [Deploys and environments](deploys-and-environments.md#approve-a-release) |
| After each prod release | Open prod on a phone. Check that it loads. | Browser | [Deploys and environments](deploys-and-environments.md#after-a-release) |
| When recipes are Pending, or Sources are queued | Run the Fallback Chain, then enrichment | `make fallback`, `make enrich`, or the `enrich-pending` skill | [Enrich and fallback](enrich-and-fallback.md) |
| Monthly | Pull the latest Backup Snapshot and new images | `make backup ARGS='pull <prod URL> --to backups'` | [Backups and restore](backups-and-restore.md#pull-a-copy-every-month) |
| Sometimes, while a release waits for approval of prod | Check that prod's backups restore | **Backup drill** workflow, then a look at staging by hand | [Backups and restore](backups-and-restore.md#the-backup-drill) |
| When a recipe or a week was damaged or lost | Put it back from a Backup Snapshot | **Restore** workflow | [Backups and restore](backups-and-restore.md#restore-one-recipe-or-one-week-plan) |
| Monthly | Look at the AWS bill | Billing and Cost Management → **Bills** | [Cost guard and kill switch](cost-guard-and-kill-switch.md) |
| When a spend alarm email arrives | Check the bill. Reset the kill switch. | **Kill switch reset** workflow | [Cost guard and kill switch](cost-guard-and-kill-switch.md#reset-the-kill-switch) |
| When a stale backup email arrives | Read the snapshot function's logs | CloudWatch Logs | [Backups and restore](backups-and-restore.md#stale-backup-alarm) |
| When a household member gets a new Google account | Change the Editor Allowlist | `aws ssm put-parameter` | [Access](access.md#add-or-remove-an-editor) |
| When the Service Token may have leaked | Rotate it | `aws ssm put-parameter` and your password manager | [Access](access.md#rotate-the-service-token) |
| When you have a list of Sources to add | Bulk import them | `make bulk-import` | [Bulk import](bulk-import.md) |
| After an enrichment change or a new FDC Snapshot | Re-enrich stale recipes | `make enrich ARGS='stale …'` | [Enrich and fallback](enrich-and-fallback.md#re-enrich-recipes) |
| When something breaks | Find the symptom | Runbook table | [Troubleshooting](troubleshooting.md) |

## Rules that always apply

- **Never hold prod AWS credentials on a laptop.** Only CI deploys prod, through GitHub OIDC. The
  setup wizard's temporary admin credentials are the one exception.
- **The repo is public.** Never commit email addresses, the Service Token, a sources file, a Work
  Packet, a Backup Snapshot or a recipe image.
- **Run every command through `make`.** Never run uv, pnpm, pytest or Node on the host. See
  [Make targets](../reference/make-targets.md).
- **Keep the WAF limit in mind.** Each stack blocks an IP after 1,000 requests in 5 minutes. All
  your tools on one network share that limit.

## Related

- [CLI reference](../reference/cli.md)
- [Configuration reference](../reference/configuration.md)
- [Decisions (ADRs)](../reference/decisions.md)
