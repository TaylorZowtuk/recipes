# Offline and sync

This page explains how Plateful keeps working with no signal, how a phone finds out that something
changed, and how two phones share a Week Plan and its ticks. For the steps a user takes, see
[Install and use offline](../guide/install-and-offline.md) and
[Grocery List](../guide/grocery-list.md#read-only-modes-and-queued-changes).

The decision records are:

| ADR | Decides |
| --- | --- |
| [Offline cache and sync](../adr/2026-10-01-offline-cache-and-sync.md) | The version counter, what is cached, the poll, which writes queue offline. |
| [Path-versioned reads](../adr/2026-10-26-path-versioned-reads-cached-at-cloudfront.md) | Versioned reads live under `/api/v/` and CloudFront caches them. |
| [Idle poll backoff and paced prefetch](../adr/2026-11-16-idle-poll-backoff-and-paced-prefetch.md) | The poll slows when idle; the prefetch sends one request a second. |
| [Grocery version and replay sign-in](../adr/2026-12-01-grocery-version-and-replay-sign-in.md) | Ticks have their own version; a JSON 403 on replay means "sign in". |

## The parts

```mermaid
flowchart LR
    subgraph Phone
        UI[Screens] --> SE[Sync engine]
        UI --> WS[Week store<br/>localStorage]
        UI --> Q[Queued Changes<br/>localStorage]
        SE --> C[(Cache API:<br/>data, cards, photos)]
        SW[Service worker] --> C
    end
    SE -- "GET /api/sync (never cached)" --> API
    SE -- "GET /api/v/… (cached for good)" --> CF[CloudFront] --> API
    WS -- "GET, PATCH /api/weeks/…" --> API
    Q -- "ticks, Extras" --> API
```

| Part | What it keeps | Where |
| --- | --- | --- |
| Service worker | The app's build (code, styles, fonts), so the app opens offline. | Precache |
| Sync engine | The Collection bundle, recipes, card-size images, opened full-size photos. | Cache API: `plateful-data`, `plateful-cards`, `plateful-photos` |
| Week store | The household's Week Plans as last read or written (Editors only). | `localStorage` `plateful.weeks` |
| Queued Changes | Ticks and Extras not yet taken by the API. | `localStorage` `plateful.queue` |
| Fridge | This device's Fridge. Never sent. | `localStorage` `plateful.fridge` |

## What is cached

| Who | What the phone caches |
| --- | --- |
| Installed app, or a signed-in Editor | **Everything**: the Collection bundle, every recipe and every card-size image. The phone asks the browser to keep the cache (persistent storage). |
| Visitor in a browser tab | Only what they open, and newer versions of those recipes. A recipe never opened shows **Not available offline.** |
| Everyone | Full-size photos when a recipe opens, up to about 200 MB. The least recently opened photos go first. Offline, a recipe whose full photo is not cached shows its card-size photo. |
| Editors | The Week Plans they open. A Visitor's Demo is never cached or synced. |

Every cached read has its versions in the path, so a cached copy never goes stale:

| Read | Path | Cached |
| --- | --- | --- |
| Collection bundle (Cards, Canonical Ingredients, Wording Cache, Kitchen settings, Favorite Sites) | `/api/v/collection/<collection version>` | On the phone and at CloudFront, for good |
| A recipe | `/api/v/recipes/<id>/<recipe version>/<schema version>` | On the phone and at CloudFront, for good |
| Sync status | `/api/sync` | Never |
| Week Plan | `/api/weeks/<Monday>` | Never at CloudFront. On the phone in `plateful.weeks`. |

When a newer version is cached, the phone deletes the older one, and the recipes and images no
longer in the Collection.

### The paced prefetch

The prefetch fetches what is missing, about **one request a second**. It stops while the page is
hidden. A screen's own read (the grid, a recipe you open) never waits behind it. With about 500
recipes, a full fill takes about 17 minutes in the background. Until then, a recipe not yet cached
needs the network.

The pace keeps two phones on the home Wi-Fi under the WAF's limit of about 1,000 requests per
5 minutes per IP address, also after an app update that makes every phone fill again.

## How the phone knows the Collection changed

Every write to shared Collection data (recipes, Cards, Canonical Ingredients, the Wording Cache,
Kitchen settings, Favorite Sites) adds 1 to one counter, the **collection version**, in the same
write. Week Plans do not change it.

```mermaid
sequenceDiagram
    participant P as Phone
    participant CF as CloudFront
    participant A as API
    P->>A: GET /api/sync
    A-->>P: collection_version 42, schema_version 2, read_only null
    Note over P: Holds version 41: it moved
    P->>CF: GET /api/v/collection/42
    CF->>A: (first phone only)
    A-->>CF: bundle, immutable
    CF-->>P: bundle
    Note over P: Compares each Card's recipe_version
    P->>CF: GET /api/v/recipes/{id}/{new version}/2 (changed recipes only, paced)
    CF-->>P: recipe
    Note over P: Deletes the superseded copies
```

### When the phone polls

| Situation | Poll interval |
| --- | --- |
| Editor, Week tab or a Grocery List shown | Every **3 seconds** |
| The same, after about 5 minutes with no touch, scroll, key or pointer movement | Every 60 seconds |
| Any other screen (and every Visitor) | Every **60 seconds** |
| The same, after about 5 idle minutes | Every **5 minutes** |
| The page is hidden (another app, screen off) | Never |
| The app comes back to the front, gets focus, or comes back online | At once |

Any interaction ends the idle slow-down at once. An Editor's poll also asks for this week's and next
week's Week Plan versions.

## Week Plans between phones

Each Week Plan has two counters:

| Counter | Moves when | Used for |
| --- | --- | --- |
| **version** | A Week Plan edit: place, remove, change an amount. | Conflict check: an edit names the version it read. |
| **grocery version** | Every tick, untick, Extra put and Extra removal. | Telling the other phone that ticks or Extras changed. |

A tick never moves **version**, so a tick never makes a Week Plan edit fail. A plan edit never moves
**grocery version**.

```mermaid
sequenceDiagram
    participant A as Phone A (in the store)
    participant API
    participant B as Phone B (Grocery List open)
    A->>A: Tick "onion": shows at once, queued
    A->>API: POST /api/weeks/2026-11-02/ticks
    API-->>A: Week Plan, grocery version 8
    B->>API: GET /api/sync?weeks=2026-11-02&weeks=2026-11-09 (every 3 s)
    API-->>B: weeks: 2026-11-02 → version 3, grocery version 8
    Note over B: Holds grocery version 7: it moved
    B->>API: GET /api/weeks/2026-11-02
    API-->>B: Week Plan with the tick
    B->>B: "onion" shows ticked
```

| Week | How a phone gets the other phone's changes |
| --- | --- |
| This week and next week | Watched: every poll compares both counters and fetches the week if either moved. |
| Any other week | Fetched when it is opened, and when the app gets focus. |

When two answers arrive in any order, the phone keeps the days from the newer **version** and the
ticks and Extras from the newer **grocery version**.

### Week Plan conflicts

A Week Plan edit is sent with the **version** the phone read. If the other phone changed the week
first, the API refuses it (409). The phone then reloads the week and says *This Week Plan changed on
another device. Showing the newer version.* Nothing merges: the user looks again and repeats the
change if necessary. This is why Week Plan edits are never queued offline: a replayed edit could
conflict with no one there to look.

## Queued Changes

Only ticks and Extras queue, because they cannot conflict: each is an add or remove of one item, with
no version check, and sending one twice has the same result.

| Write | Read-only modes |
| --- | --- |
| Tick, untick | Queued |
| Add, move or remove an Extra; add a Pantry Staple back | Queued |
| Week Plan edits, Pantry Staple and Store Category changes, recipe edits, review, Kitchen settings, Favorite Sites | Off (greyed out) |

The phone shows a Queued Change as made at once: it draws the queue on top of the server's copy of
the week. It sends the changes one at a time, in order:

- when the change is made;
- when the app starts;
- when the device comes back online;
- after each poll that says editing is open;
- after an Editor signs in;
- before the app reloads for an update.

```mermaid
stateDiagram-v2
    [*] --> Waiting: tick or Extra
    Waiting --> Sent: send in order
    Sent --> [*]: 2xx, saved
    Sent --> Waiting: no network, timeout, 5xx, 429, WAF 403
    Sent --> HeldForSignIn: API 403 in JSON, session ended
    HeldForSignIn --> Waiting: Editor signs in
    Sent --> Dropped: any other 4xx
    Dropped --> [*]: toast says it could not be saved
```

| Outcome | What the phone does | What the user sees |
| --- | --- | --- |
| Saved | Removes it from the queue, takes the API's copy of the week. | Nothing. |
| Retry (no network, no answer in 15 seconds, server error, throttled, WAF block) | Keeps it and the rest. Tries again at the next trigger. | **N changes waiting to sync.** |
| Sign-in (the API's own JSON 403) | Keeps the whole queue and stops. Reloads the session, which offers sign-in. | **N changes waiting to sync. Sign in to sync them.** |
| Dropped (another 4xx, such as a full list of Extras or a week with no plan) | Removes that change, sends the rest. | **1 offline change couldn't be saved**, with the API's reason for a single change. |

The API never answers a signed-out write with 401. It answers with a JSON 403. The WAF's
rate-limit block is a 403 too, but not JSON, and it is temporary: so the phone tells the two apart by
the body.

### The banner

An Editor sees one slim banner at the top of every screen when editing is off or changes wait.

| State | Banner |
| --- | --- |
| Offline | **Offline — ticks will sync later.** |
| Updating (a Schema Migration runs) | **Updating — editing is back in a few minutes.** |
| The sync poll fails while the network is up (an outage, or the kill switch tripped) | **Editing is paused.** |
| Changes held (any state above, waiting for sign-in, or a replay that will retry) | … **N changes waiting to sync.** |
| Waiting for sign-in | … **Sign in to sync them.** |

![The Week tab while Plateful updates: the Updating banner, and the Editing is paused note over greyed-out controls](../images/concepts/offline-and-sync-updating.png){ width="320" }

While online, a change on its way does not show the marker, so the banner does not flash on each
tick. A Visitor sees no banner, with one exception: if a lapsed Editor's changes still wait on the
device, the banner shows them with **Sign in to sync them.**

If an edit gets a 429 or a server error, the phone polls at once. Then the banner and the greyed-out
controls show a new Updating or API-unreachable state without delay.

### Sign-out

Sign-out deletes the cached Week Plans and the Queued Changes. If changes wait, it asks first:
**N changes haven't synced and will be lost. Sign out anyway?** A session that ends on the server
does not delete the queue: it waits for sign-in.

## App updates

| Update | What happens |
| --- | --- |
| No schema change | The new build installs in the background. When the app comes back to the foreground at a safe moment, it sends the queue it can, takes the new build and reloads, keeping the cached data. There is no prompt. |
| Schema change (`/api/sync` reports a newer schema version) | The phone sends what it can of the queue, takes the new build, deletes the cached data, reloads, and fills the cache again. It waits for the same safe moment: not in Cooking mode, with no Timer, and with no unsaved input. The queue is kept apart from the Cache API, so it survives. Kept Week Plans of the old schema are dropped and read again. If the app reaches the new build some other way, as when it was closed and reopened, it deletes the cached data when it starts. |

## Related

- [Install and use offline](../guide/install-and-offline.md)
- [Grocery List](../guide/grocery-list.md)
- [Week Plan](../guide/week-plan.md)
- [Architecture](../operate/architecture.md)
- [Cost guard and kill switch](../operate/cost-guard-and-kill-switch.md)
