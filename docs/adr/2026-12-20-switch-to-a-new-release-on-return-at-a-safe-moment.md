# The app switches to a new release when it comes back to the foreground at a safe moment

Supersedes in part the [offline cache and sync ADR](2026-10-01-offline-cache-and-sync.md), whose "App updates" section says updates that don't change the schema "take effect on the next launch". An installed PWA is rarely closed, so an open app stayed on the old build for days.

## Decision

- **The app checks for a new build when it comes back to the foreground** (the document becomes visible) by asking the service worker registration to update. It doesn't check while it stays on screen.
- **If a new build is installed and waiting and it is a safe moment, the app switches at once, with no prompt and no banner.** It sends the Queued Changes it can, tells the new service worker to take over (`SKIP_WAITING`) and reloads. Cached data is kept: only a schema reload throws it away.
- **A safe moment** is when all of these hold:
  - Cooking mode isn't open.
  - The Timer dock holds no Timer, paused or ringing, because Timers live only in the page and a reload loses them.
  - No screen has unsaved input: an open Recipe edit or Review item edit (even before a field changes), text in Add a recipe's paste box or URL field, Add a recipe's review of an ingested recipe while it's open, an Extra being typed, or Favorite Sites or Kitchen Settings' Store Categories with unsaved changes. A screen raises an app-wide unsaved-input signal while it has some.
- **If it isn't a safe moment, nothing happens.** The next return to the foreground tries again.
- **The schema reload uses the same check.** `reloadForSchema` waits for a safe moment, where it only waited for Cooking mode to close. Its protections against reloading forever are unchanged.
- **A second tab** whose service worker was replaced by another tab's switch remembers that it runs old code, and reloads on its next safe return.
- **An API change that doesn't bump the schema must keep working for the previous build,** because a phone can run an old build for days while the API is newer. A breaking change goes through a schema bump, which reloads every phone.

## Why

Coming back to the foreground is the moment a person expects the app to start afresh, and a brief reload there costs nothing they can see. The safe-moment check protects the three things a reload would lose: a cooking session, running Timers, and typing that isn't saved. Reusing it for the schema reload means one definition of "safe", which a screen opts into with one signal.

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
