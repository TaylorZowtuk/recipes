# The app switches to a new release when it comes back to the foreground at a safe moment

Supersedes in part the [offline cache and sync ADR](2026-10-01-offline-cache-and-sync.md), whose "App updates" section says updates that don't change the schema "take effect on the next launch". An installed PWA is rarely closed, so an open app stayed on the old build for days.

## Decision

- **The app checks for a new build when it comes back to the foreground** (the document becomes visible) by asking the service worker registration to update. It doesn't check while it stays on screen.
- **If a new build is installed and waiting and it is a safe moment, the app switches at once, with no prompt and no banner.** It sends the Queued Changes it can, tells the new service worker to take over (`SKIP_WAITING`) and reloads. Cached data is kept: only a schema reload, or the check at start below, throws it away.
- **A safe moment** is when all of these hold:
  - Cooking mode isn't open.
  - The Timer dock holds no Timer, paused or ringing, because Timers live only in the page and a reload loses them.
  - No screen has unsaved input: an open Recipe edit or Review item edit (even before a field changes), text in Add a recipe's paste box or URL field, Add a recipe's review of an ingested recipe while it's open, an Extra being typed, or Favorite Sites or Kitchen Settings' Store Categories with unsaved changes. A screen raises an app-wide unsaved-input signal while it has some.
- **If it isn't a safe moment, nothing happens.** The next return to the foreground tries again.
- **The schema reload uses the same check.** `reloadForSchema` waits for a safe moment, where it only waited for Cooking mode to close. Its protections against reloading forever are unchanged.
- **A second tab** whose service worker was replaced by another tab's switch remembers that it runs old code, and reloads on its next safe return.
- **One takeover at a time.** The release switch doesn't start while a schema reload runs, and the next return tries again. A schema reload that starts during a switch waits for it. If that switch has already put the new build in control, the schema reload drops the cached data and reloads in the switch's place.
- **At start, the app drops cached data that a build of another schema wrote.** The sync engine keeps the schema version that wrote the caches (`plateful.cacheSchema` in local storage). Before it reads anything cached, it drops the data, card-size image and photo caches when that version differs from its own, then keeps its own. No version kept counts as schema 2, since builds from before the check cached schema 1 or 2, and schema 2 reads schema 1's data as is; counting it as the current schema would keep an old-shape cache at the next schema change. Storage that fails leaves the caches as they are, because dropping them on every start would leave the app with nothing to show offline.
- **An API change that doesn't bump the schema must keep working for the previous build,** because a phone can run an old build for days while the API is newer. A breaking change goes through a schema bump, which reloads every phone.

## Why

Coming back to the foreground is the moment a person expects the app to start afresh, and a brief reload there costs nothing they can see. The safe-moment check protects the three things a reload would lose: a cooking session, running Timers, and typing that isn't saved. Reusing it for the schema reload means one definition of "safe", which a screen opts into with one signal.

The cached Collection is kept under its version alone, not its schema. A build reached without a schema reload would read old-shape data and break the [offline cache ADR](2026-10-01-offline-cache-and-sync.md)'s rule that the code only handles one shape. With the switch running on every return, that happens whenever a deploy bumps the schema: the switch can reload before the poll's answer shows the new schema, or while a schema reload still sends the Queued Changes. One takeover at a time closes the second case. The check at start closes the first, and a relaunch into a waiting worker, which had the same gap before the switch.

## Considered options

- **Reload at once when a new build is waiting:** it would wipe a Timer, or a half-typed edit, mid-use.
- **A prompt or banner ("Update available"):** it asks a cook with floury hands to decide about something they can't judge, and a banner nobody taps leaves the old build in place.
- **Polling for a new build while the app is visible:** it spends requests against the WAF's limit and the free allowance, and it can't act any sooner, since a screen with unsaved input blocks the switch anyway.
- **Switching when a Timer ends or Cooking mode closes:** each is a moment the person is looking at the screen, so a reload there is seen. Return to the foreground is not.

## Consequences

- A return to the app after a deploy shows one brief reload.
- A device left on a cooking screen, or with a Timer or unsaved input, keeps the old build until a safe return.
- A phone can run the previous build against a newer API, so the backward-compatible rule above binds every API change without a schema bump.
- A new screen with input worth keeping must raise the unsaved-input signal, or a switch can discard it.
- Cached data is dropped in two places: by the schema reload before it reloads, and by the check at start. The schema reload still drops first, so the check usually finds the caches already empty. It only acts when a new build was reached some other way.
- A device whose local storage fails gets no check at start, so a relaunch over a schema change can still read old-shape data there.
