# Frontend

This page explains how the PWA is built: its structure, routes, API client, state, service worker, offline
cache, live sync, Queued Changes, theme and tests. It ends with the steps to add a screen.

The agents' rules for the frontend are in [`frontend/AGENTS.md`](../../frontend/AGENTS.md). Why the app
caches and syncs as it does: [Offline and sync](../concepts/offline-and-sync.md) and the
[offline cache and sync ADR](../adr/2026-10-01-offline-cache-and-sync.md).

## Stack

| Part | Choice |
| --- | --- |
| UI | React 19, function components, no state library |
| Routing | React Router (`BrowserRouter`) |
| Build | Vite, with `vite-plugin-pwa` in `injectManifest` mode (the service worker is [`src/sw.ts`](../../frontend/src/sw.ts)) |
| API client | `openapi-fetch` on types that `openapi-typescript` generates |
| Lint and format | Biome ([`biome.json`](../../frontend/biome.json)) |
| Types | TypeScript, `tsc -p .` in `make check` |
| Unit tests | Vitest with jsdom, next to the code |
| End-to-end tests | Playwright in `e2e/` |
| Fonts | Baloo 2 (display) and Nunito Sans (body) from `@fontsource`, precached |

The file map, grouped by feature, is in [Repo layout](repo-layout.md#frontend-modules).

## Startup

[`main.tsx`](../../frontend/src/main.tsx) does three things:

1. It calls `startPolling()`: the sync engine polls `/api/sync` now and on its cadence.
2. It loads the fonts and `index.css`.
3. It renders `<App />` in `StrictMode`.

Importing `collection.ts`, `session.ts` and `weeks.ts` creates the app's single stores (see
[State](#state-and-stores)).

## Routes

[`App.tsx`](../../frontend/src/App.tsx) puts every route inside [`Shell`](../../frontend/src/Shell.tsx), the
permanent frame with the four places, the sync banner, the toast and the timer dock.

| Path | Screen | Notes |
| --- | --- | --- |
| `/recipes` | `CollectionScreen` | The Recipes tab |
| `/recipes/:id/:slug?` | `RecipeScreen` | The slug is cosmetic ([`slug.ts`](../../frontend/src/slug.ts)); the id finds the recipe |
| `/week` | `WeekPlanScreen` | The Week tab |
| `/week/:monday/grocery` | `GroceryListScreen` | A week's Grocery List |
| `/fridge` | `FridgeScreen` | The Fridge tab |
| `/sites` | `FavoriteSitesScreen` | The Sites tab |
| `/sign-in` | `SignInScreen` | Sign in with Google |
| `/add` | `AddRecipeScreen` | Add a recipe (Editors) |
| `/kitchen-settings` | `KitchenSettingsScreen` | Kitchen settings (Editors) |
| anything else | redirect to `/recipes` | |

On a deployed stack, CloudFront's `spa.js` function serves `index.html` for every path with no file
extension. The service worker does the same offline (a `NavigationRoute` that skips `/api/`, `/images/` and
`/robots.txt`).

Every screen renders [`Screen`](../../frontend/src/Screen.tsx): the top bar (Back on a pushed screen, the
title, the account button on phones) and `<main>`. It sets `document.title`. After each navigation, `Shell`
moves focus to the new screen's `<h1>` so screen readers announce it. Back goes one step back, or to
Recipes when the screen opened the app ([`back.ts`](../../frontend/src/back.ts)).

## The API client

[`src/api/client.ts`](../../frontend/src/api/client.ts) is the only way to call the API.

| Export | What it is |
| --- | --- |
| `api` | The client for reads and versioned writes. Its paths and bodies are typed from `schema.ts` |
| `queueApi` | A second client, only for replaying Queued Changes. It never triggers a poll when refused, because a poll replays the queue |
| `fetchRaw` | A plain `fetch`, for responses the sync engine keeps whole in the Cache API |
| Type aliases | `Recipe`, `Card`, `WeekPlan` and others, from `components["schemas"]` |

Rules:

- **Never edit [`schema.ts`](../../frontend/src/api/schema.ts).** `make api-client` generates it from FastAPI's
  OpenAPI schema. `make check` (`api-drift`) fails when it is stale.
- **Paths are relative.** The PWA and the API share one origin behind CloudFront. Under `make dev` and
  `make e2e`, Vite proxies `/api` and `/images` to FastAPI.
- **Every write carries `x-amz-content-sha256`.** A middleware hashes the body (or the empty string) with
  SHA-256. CloudFront's OAC needs it, and with the `SameSite=Strict` cookie it blocks cross-site writes.
- **Read an answer with [`writeOutcome.ts`](../../frontend/src/writeOutcome.ts).**

| API answer | `writeRefusal` | What the screen does |
| --- | --- | --- |
| 409 with the API's JSON | `conflict` | Reloads the newer data and tells the Editor |
| 404 on a versioned recipe write (`versionedRefusal`) | `conflict` | The recipe was deleted on another device |
| 403 with the API's JSON `detail` | `not-an-editor` | Asks to sign in |
| 403 without it (the WAF's rate limit), 429, 5xx, network failure | `failed` | Shows a failure; a 429 or 5xx also polls at once, so the banner shows a pause |
| 422 | `invalid` (for a batched list edit) | Shows the API's `detail` |

## State and stores

There is no global state library. Each shared store is a small module with `subscribe` and `getSnapshot`,
read through `useSyncExternalStore`. Pure logic lives in `camelCase.ts` files so Vitest can test it without
React.

| Store | Module | Holds | Kept on the device in |
| --- | --- | --- | --- |
| Sync engine | [`syncEngine.ts`](../../frontend/src/syncEngine.ts), made in [`collection.ts`](../../frontend/src/collection.ts) | The last `/api/sync` answer, the Collection in memory | Cache API: `plateful-data`, `plateful-cards`, `plateful-photos`; `localStorage` `plateful.photos` (photo LRU index) |
| Session | [`session.ts`](../../frontend/src/session.ts) | Whether this device is an Editor, the email, the Google client id | `localStorage` `plateful.role` (the last known role) |
| Week store | [`weekPlan.ts`](../../frontend/src/weekPlan.ts), made in [`weeks.ts`](../../frontend/src/weeks.ts) | The Week Plans this device knows | `localStorage` `plateful.weeks` |
| Grocery queue | [`groceryQueue.ts`](../../frontend/src/groceryQueue.ts) | Queued Changes | `localStorage` `plateful.queue` |
| Fridge | [`fridgeStore.ts`](../../frontend/src/fridgeStore.ts) | The Canonical Ingredients in this device's Fridge | `localStorage` `plateful.fridge` |
| Step ticks | [`stepTicks.ts`](../../frontend/src/stepTicks.ts) | Ticked steps per recipe | `localStorage` `plateful.ticks.<recipe id>` |
| Timers | [`timers.ts`](../../frontend/src/timers.ts) | Running Timers | Memory |
| Cooking text size | [`CookingMode.tsx`](../../frontend/src/CookingMode.tsx) | The chosen size | `localStorage` `plateful.cookingTextSize` |

Components ask only "is this an Editor" (`useIsEditor`, `<EditorOnly>`). How someone signed in stays in
`session.ts` and the API.

Each `localStorage` store treats storage as a convenience: if storage is blocked, the data lasts as long as
the page. The week store and the queue are kept outside the Cache API, because a schema change wipes the
Cache API.

Drafts (Edit, Our Version, Favorite Sites, Kitchen settings) live only in their screen's React state. Cancel
or leaving the screen discards them. Each Draft turns into one batched write (`draftOperations`).

## The sync engine

The engine keeps the phone's copy of the Collection. It polls `/api/sync`, reads the Collection bundle and
recipes from the Cache API first, fetches what is missing and deletes what a newer version supersedes.

```mermaid
sequenceDiagram
    participant E as Sync engine
    participant C as Cache API
    participant API
    E->>API: GET /api/sync?weeks=…
    API-->>E: collection_version 43, schema_version 2
    alt held bundle is 42
        E->>C: match /api/v/collection/43
        C-->>E: (miss)
        E->>API: GET /api/v/collection/43
        API-->>E: bundle
        E->>C: put /api/v/collection/43
        E->>E: prefetch pass (1 request/s)
        E->>C: delete /api/v/collection/42, superseded recipes, unused card photos
    end
```

### What it caches

| Cache | Holds | Filled |
| --- | --- | --- |
| `plateful-data` | The Collection bundle and recipes, under their versioned paths | Everything when the app is installed or an Editor is signed in; else only recipes already opened |
| `plateful-cards` | Card-size photos of the Cards | With the bundle's recipes |
| `plateful-photos` | Full-size photos of recipes opened | On open, least recently opened evicted past 200 MB |

Every cached response is immutable and stored under the path it was fetched from (a redirect is stored under
the path it landed on). The service worker answers `/api/v/*` and `/images/*` from these three caches first,
then the network. Only the engine writes to them.

When the app is installed or an Editor signs in, the engine asks the browser to persist storage
(`navigator.storage.persist()`).

### Poll cadence

| Situation | Interval |
| --- | --- |
| The Week or Grocery List tab is shown to an Editor ("live") | 3 s |
| Any other screen | 60 s |
| No interaction for 5 minutes, live | 60 s |
| No interaction for 5 minutes, elsewhere | 5 minutes |
| The page is hidden | No polls |
| The page becomes visible, gets focus, or the network comes back | Polls at once (at most one poll per 5 s, except on `online`) |

The prefetch sends at most one request a second. A few phones refilling at once, as after a schema change,
stay inside the WAF's limit of 1000 requests per 5 minutes per IP. See the
[idle poll backoff ADR](../adr/2026-11-16-idle-poll-backoff-and-paced-prefetch.md).

An Editor's poll names this week's and next week's Mondays (`?weeks=`). The answer's `weeks` gives each
week's `version` and `grocery_version`; the week store re-reads a week when either moved. A Visitor's
poll names none.

### When the API is unreachable

If a poll fails or there is no bundle, the engine shows the newest cached bundle. A recipe not in the cache
gives `NotAvailableOffline`, and the screen shows `LoadFailed`.

| Condition | `syncStatus` banner (Editors) | `editBlock` |
| --- | --- | --- |
| Offline | **Offline — ticks will sync later.** | `offline` |
| Online, last poll failed (for example, the kill switch tripped) | **Editing is paused.** | `paused` |
| Online, `read_only: "updating"` | **Updating — editing is back in a few minutes.** | `paused` |
| Otherwise | None | Open |

While `editBlock` is not open, every write except a grocery tick and an Extra is off, because only those two
are queued.

## Queued Changes

A Queued Change is a grocery tick, an untick, or an Extra put or removed, waiting for the API. Every other
edit is versioned, so it is never queued.

```mermaid
stateDiagram-v2
    [*] --> Queued: Editor ticks (applied on screen at once)
    Queued --> Sending: flush (in order, one at a time)
    Sending --> [*]: 2xx (saved)
    Sending --> Queued: network failure, 429, 5xx, WAF 403 (stalled, retry later)
    Sending --> WaitForSignIn: API 403 (session ended)
    WaitForSignIn --> Sending: Editor signs in
    Sending --> Dropped: other 4xx (refused for good)
    Dropped --> [*]: Editor told how many
```

- Each change is idempotent, so sending one again after an unknown outcome is safe.
- The screen shows the server's plan with the week's Queued Changes drawn on top (`withQueued`).
- The marker says **N changes waiting to sync.** while any wait.
- Sign-out clears the queue. A session that only lapsed keeps it, and it replays once an Editor signs in.
- Before a schema reload, the app sends the Queued Changes it can. They are kept either way.

See the [grocery version and replay ADR](../adr/2026-12-01-grocery-version-and-replay-sign-in.md).

## Schema changes

[`schemaVersion.ts`](../../frontend/src/schemaVersion.ts) holds the schema version this build reads. It
must equal the backend's `SCHEMA_VERSION` (a test checks it). When `/api/sync` reports a newer one,
[`schemaReload.ts`](../../frontend/src/schemaReload.ts):

1. Does nothing unless it is a safe moment (see [Release switch](#release-switch)). The next poll tries again.
2. Asks the service worker registration to update, and waits for the new worker to install. If none is
   uploaded yet, it tries again on the next poll.
3. Tells the waiting worker to `SKIP_WAITING` and waits for it to take control.
4. Sends the Queued Changes it can.
5. Deletes the three data caches.
6. Reloads the page into the new build.

Without a service worker (an insecure origin), a session mark allows one reload per schema version.
The safe-moment check doesn't change these protections against reloading forever.

A schema reload and the release switch take over one at a time
([`newBuild.ts`](../../frontend/src/newBuild.ts)). A schema reload that starts during a switch waits for
it. If the switch has already put the new build in control, the schema reload does steps 4 to 6 in its
place.

The sync engine also checks at start. It keeps the schema version that wrote the caches in local storage
(`plateful.cacheSchema`). Before it reads anything cached, it deletes the three data caches if that version
isn't its own. This covers a new build reached without a schema reload: a release switch that reloaded
before a poll saw the new schema, or a relaunch into a waiting worker. No version kept counts as schema 2,
since builds from before the check cached schema 1 or 2, which read alike. If storage fails, or there is none, the caches
are kept.

## Release switch

A new build that doesn't change the schema is switched to on return to the foreground, with no prompt
and no banner. See the
[release switch ADR](../adr/2026-12-20-switch-to-a-new-release-on-return-at-a-safe-moment.md).

1. When the document becomes visible, the app calls `registration.update()`. It doesn't check while the
   app stays on screen.
2. If a new worker is installed and waiting, and it is a safe moment, the app sends the Queued Changes it
   can, tells the worker to `SKIP_WAITING` and reloads. Cached data is kept.
3. If it isn't a safe moment, or a schema reload is running, nothing happens. The next return to the
   foreground tries again.
4. A tab whose worker was replaced by another tab's switch remembers that it runs old code, and reloads
   on its next safe return.

A **safe moment** is shared with the schema reload: Cooking mode is closed, the Timer dock holds no Timer
(paused or ringing: Timers live only in the page), and no screen has unsaved input. A screen raises the
app-wide unsaved-input signal while it has some: an open Recipe edit or Review item edit (even before a
field changes), text in Add a recipe's paste box or URL field, Add a recipe's review of an ingested recipe
while it's open, an Extra being typed, or Favorite Sites or Kitchen Settings' Store Categories with unsaved
changes. A new screen with input worth keeping must raise it too.

A phone can run the previous build against a newer API. An API change without a schema bump must keep
working for the previous build, and a breaking change goes through a schema bump.

## The service worker

[`src/sw.ts`](../../frontend/src/sw.ts):

| Part | What it does |
| --- | --- |
| `precacheAndRoute(self.__WB_MANIFEST)` | Precaches the build: JS, CSS, HTML and the WOFF2 fonts |
| `cleanupOutdatedCaches()` | Deletes precaches of older builds |
| `SKIP_WAITING` message | A new build installs beside the old one and takes over when the page asks: on return to the foreground at a safe moment, or for a schema change |
| `clients.claim()` on activate | The first install controls the page that installed it |
| `NavigationRoute` | Every app route opens `index.html` |
| The data route | `/api/v/*` and `/images/*` GETs come from the sync engine's caches, else the network |

`registerType` is `prompt`: the worker never reloads the page by itself. The page asks for the switch only
at a safe moment, so a new build never replaces one in the middle of cooking mode, with a Timer running or
with unsaved input.

Deploys upload `assets/*` as immutable and never delete old assets, because phones on the previous release
and their precaches still ask for them. See [Deploys and environments](../operate/deploys-and-environments.md).

## Theme and design tokens

[`index.css`](../../frontend/src/index.css) holds the design tokens as CSS custom properties on `:root`,
with a `prefers-color-scheme: dark` block that overrides the colours. There is no theme switch in the app:
it follows the device.

| Group | Examples |
| --- | --- |
| Colour | `--bg`, `--surface`, `--text`, `--text-secondary`, `--accent`, `--emphasis`, `--warning`, `--done`, `--field-border` |
| Cooking mode | `--cooking-bg`, `--cooking-text`, `--cooking-progress` |
| Type | `--font-display` (Baloo 2), `--font-body` (Nunito Sans), `--text-recipe-title`, `--text-step`, `--text-cooking-step` |
| Shape and space | `--radius-card`, `--radius-button`, `--radius-pill`, `--space` (4 px), `--gutter`, `--tap` (50 px) |
| Layout | `--rail-width`, `--nav-height`, `--top-bar-height`, `--dock-height`, `--sync-banner-height` |
| Elevation and motion | `--elevation-card`, `--elevation-float`, `--motion`, `--spring` |

Rules:

- Use a token, not a literal colour or size.
- Field borders keep at least 3:1 contrast against `--surface` and `--bg` in both schemes (WCAG 1.4.11).
- The layout switches between the phone (bottom tab bar, top bar with the account button) and desktop
  (left rail with the account button at its foot) with CSS. Both account buttons render; CSS shows one.
- Icons are 2.25 px rounded line icons on a 24 px grid in [`icons.tsx`](../../frontend/src/icons.tsx).

## Testing conventions

| Kind | Where | Rules |
| --- | --- | --- |
| Unit | `src/x.test.ts(x)`, next to `x.ts(x)` | Test logic in plain modules. Stores take their storage and API as arguments, so tests pass fakes |
| End-to-end | `e2e/*.spec.ts` | Real browser, local build, FastAPI on moto. No pixel-diff snapshots |
| PR screenshots | `screenshots/pages.spec.ts` | Add a page here when a UI change needs before/after shots |
| Docs screenshots | `docs-screenshots/` | See [Docs screenshots](docs-screenshots.md) |

More in [Testing](testing.md).

## Add a screen

This example adds a screen at `/pantry`.

1. **Logic first.** Put the screen's rules in `src/pantry.ts`, with `src/pantry.test.ts` next to it.
2. **Component.** Make `src/PantryScreen.tsx`. Render `<Screen title="Pantry">` (add `pushed` for a screen
   you reach from another one). Read data with `useCollection()` (or `useRecipe`, `useWeek`). Handle all
   three `Loaded` states: `loading`, `failed` (render `<LoadFailed>`; `offline` says it is not cached) and
   `ready`.
3. **Editors only.** Wrap Editor controls in `<EditorOnly>`. Disable writes with `useEditBlock()` while
   offline or paused.
4. **Writes.** Call `api.PATCH(…)` and map the answer with `writeOutcome.ts`. After a write that changes the
   Collection, call `reloadCollection()` so the screen shows the new version.
5. **Route.** Add `<Route path="pantry" element={<PantryScreen />} />` inside `Shell` in `App.tsx`. For a new
   place, add it to `tabs` in `Shell.tsx` and an icon to `icons.tsx`.
6. **End-to-end.** Add `e2e/pantry.spec.ts`. To test as an Editor, follow `e2e/sign-in.spec.ts`.
7. **Screenshots.** Add the page to `screenshots/pages.spec.ts`, and run `make screenshots` for the PR.
8. **Check.** Run `make fix` and `make check`. Open the screen with `make dev` on a phone-size window, in
   light and dark.

## Related

- [Backend](backend.md)
- [Offline and sync](../concepts/offline-and-sync.md)
- [Testing](testing.md)
