# The Updating window is a table item, and every deploy runs `migrate` in CI

Extends the [data model ADR](2026-09-29-recipe-data-model.md)'s "Schema versions and migrations", which says a release turns on a read-only "Updating…" window and runs a paced `migrate` but not how, and the [offline cache and sync ADR](2026-10-01-offline-cache-and-sync.md)'s "Read-only modes". Supersedes in part the [DynamoDB and backups ADR](2026-09-27-dynamodb-source-of-truth-and-backups.md), whose API is the only writer: `migrate` writes the table too.

## Decision

- **The switch is a table item, `META#updating`.** While it exists the table is Updating. `migrate run` puts it and `migrate end` deletes it. `GET /api/sync` reads it in the same consistent `BatchGetItem` as `META#collection` and answers `read_only: "updating"`, and each editor write does one extra consistent `GetItem` of it.
- **While Updating, the API answers every editor write with a 503**, `Retry-After: 60` and `{"detail": "updating"}`, from one dependency on the whole `/api` router, so no route can forget it. Reads stay open, and so do sign-in and sign-out, which are on auth's router. A visitor's write is left to its route and still gets a 403.
- **Every deploy runs `migrate` in CI, with the stack's deploy role.** Staging: `make migrate`, `make deploy`, `make migrate-end`. Prod: `make backup-snapshot`, `make migrate`, `make deploy`, `make migrate-end`. When `META#schema` is already this build's version, or missing on a fresh stack, `run` does nothing and opens no window, so most deploys never go read-only.
- **`migrate run`** opens the window, waits 45 s for writes in flight (the API Lambda's 30 s timeout plus a margin), then Scans at 2 RCU and puts each item below the target version through the upgrade chain at 4 WCU, each put conditional on the version it read. A run that stops can be run again: items already upgraded are skipped. Last, it moves `META#schema` up, conditional on the version it started from.
- **A failed deploy leaves the table Updating**, until a later deploy's `migrate-end` or a `make migrate-end` by hand closes it. This is on purpose: once `META#schema` has moved, the old API refuses to cold-start, so it mustn't be asked to write.
- **This is an exception to "The API is the only writer."** `migrate` writes the table directly, like the restore drill, but only in CI with the deploy role, so still nothing local holds prod credentials. The kill switch still makes the whole app read-only: it throttles the API, and `migrate` runs only inside a deploy.
- **A failed sync poll while online greys out edits like offline.** The kill switch showed "Editing is paused." in the banner but left edits on; now they're greyed out too. An edit refused with a 429 or a 5xx polls `/api/sync` at once, so the banner shows without waiting for the next poll. Ticks and Extras don't: they're queued, and the poll replays them. The note under a greyed-out edit says "Editing is paused.", since it can't tell the kill switch from Updating.

## Why

The switch must outlast the gap between `migrate` moving `META#schema` and the new API going live, and it must be read in step with every write. An item in the same table is both: the sync poll reads it at no extra request, and a write's consistent read of it means no write lands after the window opened and the drain ended.

A 503 rather than a 4xx, because a replayed Queued Change is dropped on most 4xx and must instead be kept and retried.

Running it in CI ties the migration to the build that needs it, so no human has to remember to, and the deploy role already writes the stack.

## Considered options

- **An SSM parameter or a Lambda environment variable:** an SSM read on every sync and write costs a call each, and caching it would delay the window past the drain. An environment variable changes only with a deploy, which is too late to close the gap.
- **Running `migrate` by hand from a laptop:** it would need prod credentials locally.
- **Closing the window when a deploy fails:** the old API can't serve writes against the new schema, so there'd be nothing safe to write to.

## Consequences

- A big migration is slow: at 4 WCU, roughly a second per 4 KB item. The deploy job's timeout bounds one run, and the next run resumes.
- A migration can overlap the nightly Backup Snapshot at 10:00 UTC. Both share the table's read units, so both slow down, backing off when throttled, but neither fails.
- A future restore must not bring `META#updating` back from a Backup Snapshot taken while Updating, or must end the window afterwards.
- The upgrade chain, `UPGRADES` in `migrate.py`, is kept forever, and the restore CLI will reuse its `upgrade()`.
