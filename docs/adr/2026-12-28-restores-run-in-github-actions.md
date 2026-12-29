# Restores run in GitHub Actions, and a whole one overwrites staging in place

Supersedes in part the [DynamoDB and backups ADR](2026-09-27-dynamodb-source-of-truth-and-backups.md): where a restore runs, that a whole one empties staging's table first, and that green end-to-end tests alone pass the drill. Its snapshots, retention and pacing stand.

## Decision

- **Restores run in GitHub Actions, prod's included.** One workflow puts one recipe or one Week Plan back on a stack from that stack's own Backup Snapshot, with the stack's deploy role. Prod's waits for the reviewer. Another, the Backup Drill, loads a whole prod snapshot into staging with staging's role, then runs smoke and the deployed e2e tests. Both share the stack's deploy concurrency group.
- **The workflows are thin callers of `make restore` and `make restore-staging`,** which work without them.
- **No command loads a whole snapshot into prod.** That stays a manual procedure.
- **A whole restore writes over staging's table in place,** inside the Updating window, then deletes what the snapshot lacks, except that a Week Plan it lacks is emptied. A failed one leaves staging Updating, and a rerun starts it again.
- **The drill passes only when its workflow is green and a person has looked at staging:** one recipe with its photo, and one Week Plan.
- **A restored recipe's version is a new `collection_version`,** above the table's and the snapshot's, not its own last version plus one.

## Why

Only a GitHub Actions job can assume a deploy role, and nothing local may hold prod credentials. A command alone could therefore never put a recipe back on prod without breaking that rule.

Reads stay open while Updating, and CloudFront keeps every versioned read for a year. Emptying the table first would lose the versions staging has already served, and leave nothing to read for the whole load.

A phone keeps whichever copy of a week has the higher version. A deleted Week Plan starts again at version 0, so a phone would go on showing the old plan, and every edit to it would conflict. An empty plan at a higher version replaces it.

The deployed end-to-end tests open no recipe or photo, and also pass on an empty staging that is still Updating. They show that the app serves, not that the data came back. The restore command checks every item and reads the table back, and only a look by hand shows the data in the app.

A deleted recipe leaves no record of the last version it was served at. The collection's counter moves with every recipe write and is never below any recipe's version, so the next one is always unused.

## Considered options

- **Commands only, run by hand with temporary admin credentials:** kept as the fallback if the public logs cause trouble, by leaking or by hiding too much to debug.
- **Keeping a deleted recipe's last version in the table:** one more item for each deletion, only for restores.

## Consequences

- The workflows' logs are public, so the CLI prints only ids, Mondays, counts, versions, error kinds and snapshot keys.
- After a drill, staging holds the household's recipes and Week Plans.
- Staging's deploy role reads prod's backup bucket and allows 3-hour sessions, so a human re-applies `infra/bootstrap` before the first drill.
