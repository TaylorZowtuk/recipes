# A week's grocery version tells phones about ticks and Extras, and a JSON 403 on replay means "sign in"

Supersedes in part the [offline cache and sync ADR](2026-10-01-offline-cache-and-sync.md), whose `/api/sync` reports only each watched week's plan `version`, which ticks and Extras never move, and whose replay keeps the queue on a 401, which the API never sends.

## Decision

- Each Week Plan item has a **`grocery_version`**, from 0. Every tick, untick, Extra put and Extra removal adds 1 to it in the same atomic `update_item`, with DynamoDB's `ADD`, so two phones writing at once both count. A tick that was already there, or an untick of one that wasn't, still adds 1. Removing an Extra that isn't there writes nothing and adds nothing.
- These writes still never move the plan's **`version`**, and a plan write never moves `grocery_version`.
- `GET /api/sync` reports, for each watched week, both: `weeks: {<monday>: {version, grocery_version}}`, each 0 for a week with no item. `GET /api/weeks/<monday>` and every week write return `grocery_version` with the plan, so a phone knows which one its cached copy reflects and refetches the week when either moves.
- **Replay and sign-in:** the API answers a signed-out write with a JSON 403 (`{"detail": "Only an editor can do that"}`), never a 401. So when the phone replays its queue, a JSON 403 is the "sign in" case: keep the queue, ask the editor to sign in, and replay afterwards. A 403 that isn't JSON is the WAF's rate-limit block, which is temporary: keep the queue and retry.
- **Sign-out** says what it discards: "3 changes haven't synced and will be lost. Sign out anyway?"
- **The "changes waiting to sync" marker** shows only while changes are held: offline, in a read-only mode, waiting for sign-in, or after a replay that will retry. A change on its way while online doesn't show it, so the marker no longer flashes on every tick.

## Why

A partner ticking groceries in the store has to show up on the other phone, but a tick that moved `version` would 409 any plan edit in flight, which is why ticks were made conflict-free in the first place. A second counter lets the phone notice them at no cost to that: the poll reads both in the same batch read, at no extra RCU.

Counting accepted writes, rather than real changes, keeps each write one unconditional `update_item`. A no-op tick costs only one extra refetch of the week.

The API has only ever sent a 403 to a visitor, so a rule written for a 401 would drop the queue of an editor whose session lapsed. The WAF answers with its own non-JSON 403, which must not drop the queue either.

## Consequences

- A week write's response carries the `grocery_version` the plan was read at, which can be behind if a tick landed meanwhile. A lower number only makes the phone refetch, so no tick is ever missed.
- `/api/sync`'s `weeks` changed shape. No client read the old one: the PWA didn't yet send `weeks=`.
