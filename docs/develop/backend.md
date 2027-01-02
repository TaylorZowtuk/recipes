# Backend

This page explains how the backend is built: the FastAPI app, sign-in, the store, versioned reads,
ingest, enrichment, edits, images and the FDC Snapshot. It ends with the steps to add an endpoint.

The agents' rules for the backend are in [`backend/AGENTS.md`](../../backend/AGENTS.md). Every endpoint
is in the [API reference](../reference/api.md). Every stored field is in the [Data model](../reference/data-model.md).

## The three apps

One package, [`recipes`](../../backend/src/recipes/), makes three ASGI apps. They differ only in what
[`create_app`](../../backend/src/recipes/api.py) gets.

| App | Where it runs | Table and buckets | Sign-in | The web |
| --- | --- | --- | --- | --- |
| `recipes.api:app` | Lambda, behind CloudFront | The stack's (from `TABLE_NAME`, `IMAGES_BUCKET`, `BACKUP_BUCKET`) | SSM settings (`SSM_PREFIX`) and Google | `PoliteFetcher`: the real web |
| `recipes.local:app` | `make dev`, `make e2e` | moto, seeded with the synthetic Collection | Fake: `fake:<email>` | `FakeWebsite`: only `plateful.test` |
| `recipes.staging:app` | `make dev STAGING_PROFILE=…` | Staging's | Staging's SSM settings and Google | The real web |

The dev apps also serve the images bucket at `/images/*` ([`dev.py`](../../backend/src/recipes/dev.py)),
as CloudFront does on a stack. Lambda's app has no such route.

### How Lambda runs it

```mermaid
sequenceDiagram
    participant CF as CloudFront
    participant URL as Function URL (AWS_IAM)
    participant LWA as Lambda Web Adapter
    participant UV as uvicorn :8080
    participant App as recipes.api:app
    CF->>URL: request, signed with OAC
    URL->>LWA: invoke
    LWA->>UV: HTTP request
    UV->>App: ASGI
    App-->>CF: response (through the same path)
```

- The function is arm64, Python from `backend/.python-version`, 512 MB, a 30 s timeout
  ([`infra/modules/api`](../../infra/modules/api/main.tf)).
- The Lambda Web Adapter layer runs [`backend/lambda/run.sh`](../../backend/lambda/run.sh)
  (`AWS_LAMBDA_EXEC_WRAPPER=/opt/bootstrap`), which starts uvicorn on `$PORT` (8080).
- The function URL uses `AWS_IAM` auth. Only CloudFront, signing with an Origin Access Control (OAC),
  can call it. See [OAC-signed writes](../reference/api.md#oac-signed-writes).
- Reserved concurrency is 3. The kill switch sets it to 0.

## `create_app`

`create_app` takes a factory for each outside resource, so tests can replace any of them:

| Argument | Default | Tests use |
| --- | --- | --- |
| `store` | `Store.from_env` (DynamoDB, `TABLE_NAME`) | `Store` on moto |
| `auth` | `Auth.from_env` (SSM under `SSM_PREFIX`, Google) | `Auth` with fixed settings and a fake verifier |
| `fetcher` | `PoliteFetcher` | `FakeWeb` in `tests/fake_web.py` |
| `images` | `ImageStore.from_env` (`IMAGES_BUCKET`) | `ImageStore` on moto |
| `backups` | `BackupBucket.from_env` (`BACKUP_BUCKET`) | `BackupBucket` on moto |
| `snapshot` | `fdc.snapshot` (the committed FDC Snapshot) | The synthetic `tests/fixtures/fdc-snapshot.json` |
| `groq` | `Groq` | A fake chooser |

At startup (the `lifespan`), the app opens the store and runs `Store.bootstrap()`:

- On an empty table, it writes `META#schema`, `META#collection`, the Kitchen settings with the
  default Store Categories, and the empty Favorite Sites, in one transaction.
- On a table at another schema version, it raises `SchemaMismatch`. The API does not start.
- It adds the Favorite Sites item to a stack bootstrapped before that item existed.

The app loads the FDC Snapshot only when a route looks a food up, never at import or startup, so a cold
start stays fast.

### Middleware and error handlers

| Part | What it does |
| --- | --- |
| `refuse_while_updating` (a dependency on the whole `/api` router) | While the table is Updating, an Editor's write (any method but GET) gets `503 updating` with `Retry-After: 60`. A Visitor's write still reaches the route, which answers 403 |
| `no_store_by_default` | Every `/api/` response without its own `Cache-Control` gets `no-store`. 422s included |
| `noindex` | Every response gets `X-Robots-Tag: noindex`. CloudFront skips viewer-response functions on a 4xx or 5xx, so the API sets it itself |
| `VersionConflict` handler | `409 {"detail": "Version conflict: reload and try again"}` |
| `RequestValidationError` handler | `422` with each error, without the input (JSON cannot hold the NaN or Infinity that FastAPI accepts) |
| `Exception` handler | `500` with `no-store` and `noindex`, so CloudFront never caches a 500 |

The session routes (`/api/session`) are on `auth.py`'s own router. They are outside the Updating guard,
so sign-in and sign-out always work.

## Routes by area

| Area | Routes | Module |
| --- | --- | --- |
| Sync and reads | `GET /api/sync`, `GET /api/collection`, `GET /api/v/collection/{v}`, `GET /api/recipes/{id}`, `GET /api/v/recipes/{id}/{v}/{schema}` | `api.py` |
| Session | `GET`, `POST`, `DELETE /api/session` | `auth.py` |
| Add a recipe | `POST /api/ingest`, `POST /api/images`, `POST /api/recipes` | `api.py`, `ingest.py`, `images.py` |
| Queued Ingests | `GET /api/queued-ingests`, `POST …/{id}/recipe`, `…/needs-page`, `…/failed-attempt`, `…/pasted-page`, `DELETE …/{id}` | `api.py` |
| Enrichment | `PUT /api/recipes/{id}/enrichment`, `PUT /api/recipes/{id}/our-version/enrichment` | `api.py`, `step_portions.py`, `offers.py` |
| Review | `POST /api/recipes/{id}/confirm`, `POST …/edit`, `POST …/confirm-batches/{batch}/undo`, `GET /api/fdc/foods` | `api.py`, `edits.py`, `fdc.py` |
| Edit a recipe | `PATCH /api/recipes/{id}`, `DELETE /api/recipes/{id}` | `api.py`, `our_version.py` |
| Week and grocery | `GET`, `PATCH /api/weeks/{monday}`, `POST …/ticks`, `PUT`, `DELETE …/extras/{extra_id}`, `POST /api/extras/store-category` | `api.py`, `groq.py` |
| Household settings | `PATCH /api/favorite-sites`, `PATCH /api/kitchen-settings`, `PATCH /api/canonical-ingredients/{id}` | `api.py` |
| Backups | `GET /api/backup/links` | `backup.py` |

## Sign-in

[`auth.py`](../../backend/src/recipes/auth.py) is the only module that knows how someone signed in.
Routes ask one question through a dependency:

| Dependency | Gives | Visitor gets |
| --- | --- | --- |
| `CurrentEditor` | The `Editor`, or `None` | `None` |
| `EditorDep`, or `dependencies=EDITORS_ONLY` | The `Editor` | `403 Only an editor can do that` |

There are two ways to be an Editor:

| Way | Who uses it | What the request carries | `Editor.name` |
| --- | --- | --- | --- |
| Session cookie | People, in the PWA | `plateful_session` cookie | Their email |
| Service Token | The CLIs | `x-plateful-service-token` header | `service-token` |

### Sign in with Google

```mermaid
sequenceDiagram
    participant PWA
    participant GIS as Google Identity Services
    participant API as /api/session
    participant SSM
    participant G as Google certs
    PWA->>API: GET /api/session
    API-->>PWA: {editor: false, google_client_id}
    PWA->>GIS: Sign in with Google (popup)
    GIS-->>PWA: ID token (credential)
    PWA->>API: POST /api/session {credential}
    API->>SSM: GetParameters (cached 5 min)
    API->>G: verify signature, audience, issuer, expiry
    alt verified email on the Editor Allowlist
        API-->>PWA: 200 + Set-Cookie plateful_session
    else not verified, or not on the list
        API-->>PWA: 403
    end
```

### The session cookie

| Property | Value |
| --- | --- |
| Name | `plateful_session` |
| Value | `<base64url payload>.<base64url HMAC-SHA256>`. The payload is `{"email", "iat"}` |
| Signing key | The `session-hmac-key` SSM parameter, base64, at least 32 bytes. The HMAC also signs a fixed context string |
| Attributes | `Path=/api`, `HttpOnly`, `SameSite=Strict`, `Secure` (not under `recipes.local`, because WebKit drops Secure cookies on `http://localhost`) |
| Lifetime | 365 days after it was issued |
| Renewal | Only `GET /api/session` re-issues a valid cookie older than 1 day. No other route sets a cookie, so a request that ends after a sign-out cannot undo it |
| Valid when | The signature matches, `iat` is within the last 365 days (and at most 5 minutes ahead), and the email is still on the Editor Allowlist |

The session is stateless. To sign one person out of every device, remove their email from the
allowlist. To sign everyone out, change the HMAC key.

### Settings from SSM

The API reads five parameters under the stack's `SSM_PREFIX` (`/plateful/<stack>/`) in one call:

| Parameter | Used for | Treated as unset when |
| --- | --- | --- |
| `editor-allowlist` | Comma-separated emails, compared lower-case | No entry has an `@` |
| `session-hmac-key` | Signs session cookies | Not base64, or under 32 bytes |
| `service-token-hash` | SHA-256 hex of the Service Token | Not 64 hex characters |
| `google-client-id` | The audience of the ID token | Empty, or starts with `placeholder` |
| `groq-api-key` | Extras' Store Category suggestion | Empty, or starts with `placeholder` |

- The API keeps the values for 5 minutes. A new value takes effect within 5 minutes.
- If a later read fails, the API keeps the last good values. Only a failed first read fails the request.
- SSM calls time out after 3 s (connect) and 5 s (read), with 2 attempts, inside the 30 s Lambda timeout.
- If `google-client-id` or `session-hmac-key` is unset, sign-in answers `503 Sign-in isn't configured`.

The operator sets these values: see [Access](../operate/access.md) and [Configuration](../reference/configuration.md).

### What the frontend sends

Every write carries `x-amz-content-sha256`, the SHA-256 of its body. CloudFront's OAC needs it to sign
the request. With `SameSite=Strict`, it also stops a cross-site form from writing as an Editor. See
[`frontend/src/api/client.ts`](../../frontend/src/api/client.ts).

## The store

[`store.py`](../../backend/src/recipes/store.py) owns the one DynamoDB table. The API is the table's only
writer (the Backup Snapshot and migrations read and write it from outside the API only at set times).

### Rules every write follows

1. **Every write to shared collection data bumps `META#collection`** in the same transaction. Shared data is
   recipes, Cards, Canonical Ingredients, wordings, Kitchen settings and Favorite Sites. Week Plans and
   Queued Ingests are not shared data: they do not bump it.
2. **Versioned items are written only if their `version` has not changed** (`_save_versioned`: a conditional
   Put, `#version = :expected`). The write stores `version + 1`. A failed condition raises `VersionConflict`,
   which the API answers with 409.
3. **A recipe's `dedupe_key` never changes.** `update_recipe` refuses a change as a `VersionConflict`, because
   it would strand the Source Guard.
4. **A transaction holds at most 100 items.** Enrichment and review write the recipe, its Card and
   `META#collection`, so one write learns at most 97 Canonical Ingredients and wordings (`MAX_LEARNED`).
5. **A transaction that fails only with `TransactionConflict` is retried**, 4 attempts with random backoff.
   Its conditions still guard the retry.

Exceptions to rule 2:

| Write | Why it has no version check |
| --- | --- |
| A grocery tick (`set_grocery_tick`) | `ADD`/`DELETE` on a string set, so two phones ticking at once both keep their ticks. It adds 1 to `grocery_version` |
| An Extra (`set_grocery_extra`, `remove_grocery_extra`) | A map key set or removed in place. It adds 1 to `grocery_version` |
| A Store Category delete's moves (`_move`) | Conditional on the Canonical Ingredient's `store_category_id` instead, so a Pantry Staple change made at the same time is kept |

A Week Plan write (`save_week_plan`) is versioned, but writes only `days` and `version`. Ticks and Extras
change on the same item without moving `version`, so a plan write and a tick never conflict.

### Access patterns

| Pattern | Calls | Used for |
| --- | --- | --- |
| One item by key, consistent | `GetItem` | A recipe, a Canonical Ingredient, a wording, a week, a Source Guard, the Updating flag |
| A whole partition, consistent, paged | `Query PK = :pk` | `CARD`, `CANON`, `WORDING`, `INGEST` |
| Several items, consistent | `BatchGetItem` (100 keys per call, retried) | `/api/sync` (`META#collection` and `META#updating`), watched weeks' versions, every recipe by its Card |
| A write and its companions | `TransactWriteItems` | Every recipe write, with its Card, its Source Guard, learned items and the `META#collection` bump |

Every read is consistent, so a Card is never older than the `collection_version` it is served under.
The table has no secondary indexes and no Scans in the API.

### Deleting a Store Category

A delete moves the category's Canonical Ingredients to another one. If at most 98 move (`MAX_MOVES`), they
move in the same transaction as the Kitchen settings. If more move, they move in chunks first, each chunk
with a check that the Kitchen settings are unchanged, and the settings are written last. A failure part way
leaves the deleted category in place, and a retry moves the rest. See the
[Store Category delete ADR](../adr/2026-11-05-store-category-delete-in-chunks.md).

## Versioned reads and caching

Phones read the Collection and recipes through paths that hold their whole cache key, so CloudFront and
the service worker can keep each response for a year.

```mermaid
sequenceDiagram
    participant Phone
    participant CF as CloudFront
    participant API
    Phone->>CF: GET /api/sync
    CF->>API: (not cached)
    API-->>Phone: {collection_version: 42, schema_version: 3, read_only, weeks}
    Phone->>CF: GET /api/v/collection/42
    alt cached at CloudFront
        CF-->>Phone: 200 (immutable)
    else first request for 42
        CF->>API: GET /api/v/collection/42
        API-->>CF: 200, Cache-Control: public, max-age=31536000, immutable
        CF-->>Phone: 200
    end
    Phone->>CF: GET /api/v/collection/41 (an old version)
    CF->>API: (not cached)
    API-->>Phone: 307 to /api/v/collection/42 (no-store)
```

| Path | Cache key | Answer when the version is current | Answer when it is not |
| --- | --- | --- | --- |
| `/api/v/collection/{collection_version}` | The version | 200, `immutable` | 307 to the current version |
| `/api/v/recipes/{id}/{recipe_version}/{schema_version}` | Id, version, schema version | 200, `immutable` | 307 to the current path |
| `/api/collection`, `/api/recipes/{id}` | None | 307 to the current versioned path | |

Rules for every route under `/api/v/`:

- **It never checks for an Editor.** CloudFront serves the same cached answer to everyone, so an answer
  that depended on the cookie would leak.
- **A version is only digits with no leading zero.** `02`, `+2` or `2.0` would each be a new year-long cache
  key, so they are refused with 422.
- **The path is never percent-encoded.** Starlette decodes a path before routing, so `%31` would be another
  key. The `ONE_SPELLING` dependency refuses it.
- **The app reads the counter first, then the Cards.** The Cards are never older than the version they are
  cached as.

CloudFront has one behaviour for `/api/v/*` (managed CachingOptimized policy, no origin request policy) and
one for every other `/api/*` (CachingDisabled, AllViewerExceptHostHeader). See the
[path-versioned reads ADR](../adr/2026-10-26-path-versioned-reads-cached-at-cloudfront.md).

What the phone does with these reads is in [Frontend](frontend.md#the-sync-engine).

## Ingest

[`ingest.py`](../../backend/src/recipes/ingest.py) turns a URL into an Original. It stores nothing:
saving is a second request.

```mermaid
flowchart TD
    url["POST /api/ingest {url}"] --> key["Dedupe key"]
    key --> guard{"Source Guard?"}
    guard -->|"recipe or Queued Ingest"| dup["409 Duplicate"]
    guard -->|"none"| fetch["PoliteFetcher"]
    fetch -->|"404 / 410"| nf["404"]
    fetch -->|"IngestFailed"| queue["Queued Ingest + Source Guard<br/>202"]
    fetch -->|"page"| parse["recipe-scrapers parse"]
    parse -->|"no recipe"| queue
    parse -->|"Original + Candidate Photos"| review["200 Ingested<br/>(Editor reviews)"]
    review --> images["POST /api/images per photo kept"]
    images --> save["POST /api/recipes<br/>recipe + Card + Source Guard"]
```

### Dedupe key

`website_dedupe_key` normalises a URL so that one page is one Source:

- the scheme becomes `https`, the host is lower case without `www.`, a default port goes,
- the fragment and a trailing slash go,
- `utm_*` and known tracking parameters (`fbclid`, `gclid`, `dclid`, `msclkid`, `mc_cid`, `mc_eid`, `_ga`,
  `igshid`) go, and the other parameters are sorted,
- the path keeps its case,
- a key longer than 2000 bytes is refused.

A spreadsheet entry's key is `<sheet_id>/<entry_name>`.

### The polite fetch

| Rule | Value |
| --- | --- |
| User agent | `Plateful/1 (+https://github.com/TaylorZowtuk/recipes)`; robots.txt agent `Plateful` |
| robots.txt | Read for every hop's origin. 4xx allows everything; 5xx refuses for now (the Source waits) |
| Addresses | Loopback, private and other non-global addresses are never fetched |
| Redirects | Followed by hand, at most 5, each hop checked |
| Time | 3 s connect, 8 s read, 14 s for the whole fetch |
| Size | Page 2 MiB, robots.txt 512 KiB, photo 10 MiB |
| Candidate Photos | At most 8 per page |

A failure maps to a Queued Ingest reason:

| Failure | Reason | Queued Ingest state |
| --- | --- | --- |
| robots.txt refuses | `robots` | `needs_page` |
| The page leads to a non-public address | `blocked` | `needs_page` |
| 403 or another 4xx (not 404, 410 or 429) | `blocked` | `waiting` |
| 429 | `rate_limited` | `waiting` |
| 5xx | `server_error` | `waiting` |
| Timeout, too many redirects, too large, DNS failure | `unreachable` | `waiting` |
| The page has no recipe | `no_recipe` | `waiting` |

A `waiting` Queued Ingest is for the [Fallback Chain](../operate/enrich-and-fallback.md). A `needs_page` one
waits for an Editor to paste the page. The extractor recorded on the Original tells how it was captured:
`recipe-scrapers`, `pasted-page`, `playwright+recipe-scrapers` or `llm`. A spreadsheet entry's Original
has `spreadsheet` ([`sheet.py`](../../backend/src/recipes/sheet.py)).

### The Source Guard

The item `SOURCE#<dedupe key>` claims a Source for exactly one recipe or one Queued Ingest. It is created
with the recipe or Queued Ingest in one transaction (`attribute_not_exists`). The API checks it before any
fetch, so a known Source never reaches the website. Deleting a recipe or discarding a Queued Ingest deletes
its guard, so the Source can be added again.

## Enrichment

Enrichment runs outside the API, in the enrich CLI on a developer's machine. The API only checks and stores.
The full CLI steps are in [Enrich and fallback](../operate/enrich-and-fallback.md) and the
[CLI reference](../reference/cli.md).

```mermaid
sequenceDiagram
    participant CLI as enrich CLI
    participant API
    participant M as Model
    CLI->>API: GET recipes (service token)
    CLI->>M: Substitutes Packet
    M-->>CLI: substitutes file (quotes)
    CLI->>CLI: check each quote is in the recipe
    CLI->>M: Work Packet (candidates only)
    M-->>CLI: answer (choices)
    CLI->>CLI: check every choice was offered
    CLI->>API: PUT /api/recipes/{id}/enrichment
    API->>API: check again, build conversions from the FDC Snapshot
    API-->>CLI: Recipe (Awaiting Review, or Ready)
```

Design rules (see the [enrichment pipeline ADR](../adr/2026-09-26-enrichment-pipeline.md)):

- **The model only chooses.** [`packet.py`](../../backend/src/recipes/packet.py) offers candidates: Canonical
  Ingredients (or a new one in an existing Store Category), FDC foods and portions, quantities written in the
  line, durations and temperatures found in a step ([`offers.py`](../../backend/src/recipes/offers.py)), and
  where a step names a line. The model writes no number except a Step Portion, a substitute's ratio and a
  Suggested Difficulty. A temperature without a scale is offered as °F and as °C, and the model keeps at
  most one. Two numbers that share a scale ("350-375°F") are one offer.
- **The CLI sends only FDC ids** (`fdc_id`, `portion_id`) and the `fdc_release` it read. The API builds
  each conversion and each substitute's numbers from its own FDC Snapshot, and refuses another release.
- **Every Original line id is stable.** Facts are keyed by line and step id, never by position.
- **`ENRICHMENT_VERSION`** in `packet.py` marks what enrichment writes. Bump it when that changes. The
  `stale` command lists recipes at an older version or FDC release.

What `PUT /api/recipes/{id}/enrichment` does:

| Recipe | Result |
| --- | --- |
| Pending, `bulk_import` channel, Original not from an LLM | Ready |
| Pending, any other | Awaiting Review |
| Awaiting Review or Ready (Re-enrichment) | Must send `?version=`. Each Review Item with a Confirmed fact keeps all its facts and open issues; every other item takes the new facts. The status stays |

The route also raises an Enrichment Issue on each of the Original's lines that ends up without a match,
except a line Re-enrichment keeps. Confirming the line as it is settles it. Whether every step was answered
is checked in `enrich apply`, not here.

`?dry_run=true` checks and returns the recipe it would store, and writes nothing. The full list of checks is
in the route's docstring and in the [API reference](../reference/api.md#enrichment).

`PUT /api/recipes/{id}/our-version/enrichment` segments only the Our Version steps that wait for enrich
(edited or added steps with no Segments). The Original's facts stay. Our Version becomes Awaiting Review.

## Review, edits and Our Version

Three write paths change a recipe's facts after enrichment.

| Path | Module | What it stores | Undo |
| --- | --- | --- | --- |
| Confirm (`POST …/confirm`) | `api.py`, `models.py` | Marks listed facts Confirmed in one new Confirm Batch, and resolves their open issues that propose a correction or `settles_on_confirm` | `POST …/confirm-batches/{batch}/undo` |
| Edit (`POST …/edit`) | [`edits.py`](../../backend/src/recipes/edits.py) | The Editor's facts for one Review Item, Confirmed with provenance `editor`, in no Confirm Batch | None. Edit again |
| Our Version (`PATCH …` with `set_our_version`) | [`our_version.py`](../../backend/src/recipes/our_version.py) | The whole Our Version overlay; edited and added lines get Editor facts | Save again, or `remove_our_version` |

### How a line edit spreads

A line's new Canonical Ingredient, FDC food or portion fixes its wording for the whole Collection:

```mermaid
flowchart TD
    edit["Editor picks a Canonical Ingredient<br/>or FDC food for a line"] --> wc["Wording Cache entry<br/>Confirmed"]
    edit --> same["Other lines in this recipe<br/>with the same wording"]
    wc --> others["Every other recipe with<br/>a line of that wording"]
    others --> prep{"Same preparation?"}
    prep -->|"yes"| food["Takes the Canonical Ingredient<br/>and the food, Confirmed;<br/>the portion only if it fits the unit"]
    prep -->|"no, no match yet"| unc["Takes the food, unconfirmed,<br/>+ Enrichment Issue"]
    prep -->|"no, matched"| keep["Keeps its own food<br/>(unconfirmed if the Canonical<br/>Ingredient changed, + issue)"]
```

- The edited recipe is saved first. After that the edit never fails: each other recipe is written at its own
  version. A recipe that kept changing goes in `not_updated`, one that would grow too big in `too_big`.
  Picking the same Canonical Ingredient again retries them.
- A substitute's new food takes its numbers from the FDC Snapshot and reaches no other line or recipe.
- The user-facing effects are in [Facts and how changes propagate](../concepts/facts-and-propagation.md).

### Our Version

Our Version is a whole-line overlay on the Original, keyed by line and step id (see the
[Our Version ADRs](../reference/decisions.md)):

- An edited or added **line** gets the Editor's facts at once (Confirmed). Its text is built from its parse
  (`line_text`). The API never runs the parser; the parser is not in the Lambda zip.
- An edited or added **step** is only text until the enrich CLI segments it. It sets the Our Version Status
  to Pending.
- Removing a line, or changing an edited line's name or Canonical Ingredient, gives each step that uses it an
  Enrichment Issue (no correction proposed), and a Ready Our Version goes back to Awaiting Review.
- `our_version_last_line` and `our_version_last_step` keep the highest added id. They outlive
  Remove Our Version, so no id is given twice and a Step tick never lands on a new step.

[`step_portions.py`](../../backend/src/recipes/step_portions.py) keeps each line's Step Portions across the
effective steps at most 1. A change to the Original alone that passes 1 is not refused: each Our Version step
that uses the line gets an Enrichment Issue.

## Images

[`images.py`](../../backend/src/recipes/images.py) stores each photo once:

| Step | Detail |
| --- | --- |
| Fetch | Through the same polite fetch as the page, at most 10 MiB |
| Decode | JPEG, PNG, WebP or GIF only; at most 24 million pixels |
| Normalise | Rotated upright (EXIF), metadata and colour profile dropped, palette images converted |
| Id | The first 128 bits of the SHA-256 of the fetched bytes (32 hex characters) |
| Store | `images/<id>.webp` (at most 1600 px on the long side) and `images/<id>-card.webp` (400 px wide), WebP quality 80, `Cache-Control: public, max-age=31536000, immutable`. The card copy is written first |

A photo already stored (by id) is not stored again. A recipe can hold at most 20 images. See the
[Candidate Photos ADR](../adr/2026-10-24-candidate-photos-stored-before-save.md).

## The FDC Snapshot

[`fdc.py`](../../backend/src/recipes/fdc.py) holds USDA FoodData Central's Foundation Foods and SR Legacy,
trimmed to what enrichment uses, in
[`backend/src/recipes/data/`](../../backend/src/recipes/data/) (CC0).

- `python -m recipes.fdc build` downloads both pinned releases, checks their SHA-256 and writes the file. The
  same downloads always give the same bytes.
- The file ships in the Lambda zip. The API loads it on first use (`snapshot()`), never at import.
- `GET /api/fdc/foods` searches it for an Editor's food picker. Enrichment and edits copy a food's numbers
  (density, grams per count, nutrition per 100 g) onto the line.
- Tests use the synthetic `tests/fixtures/fdc-snapshot.json`.

## Change the schema

1. Bump `SCHEMA_VERSION` in [`models.py`](../../backend/src/recipes/models.py) and in
   [`frontend/src/schemaVersion.ts`](../../frontend/src/schemaVersion.ts). A test keeps them equal.
2. Add `UPGRADES[N]` in [`migrate.py`](../../backend/src/recipes/migrate.py). It takes one item, as a plain
   dict, from version N to N + 1. Never remove a step: restoring an old Backup Snapshot upgrades its items
   through the whole chain.
3. Add tests in `tests/test_migrate.py` (moto, a fake chain, no waiting).

The deploy runs `make migrate` before the apply and `make migrate-end` after it:

```mermaid
sequenceDiagram
    participant D as Deploy job
    participant T as Table
    participant Old as Old API
    participant New as New API
    D->>T: put META#updating (Updating)
    Note over Old: Editors' writes get 503
    D->>D: wait 45 s (writes in flight drain)
    D->>T: Scan, upgrade each item, put it back
    D->>T: META#schema = N + 1
    D->>New: terraform apply
    D->>T: delete META#updating
    Note over New: writes open again
```

Phones that see a newer `schema_version` in `/api/sync` reload into the new build. A phone can also run
the previous build against a newer API, so a change without a schema bump must keep working for it. See
[Frontend](frontend.md#schema-changes) and the
[Updating window ADR](../adr/2026-12-13-updating-window-and-migrate-in-deploy.md).

## Add an endpoint, end to end

This example adds `GET /api/things` (Editors only).

1. **Model.** Add the response model. A domain shape goes in `models.py` (subclass `Model`, so the generated
   client marks defaulted fields as always present). A request-only shape goes next to its route in `api.py`.
2. **Store.** If the endpoint reads or writes new data, add a method to `Store`. Follow the
   [rules every write follows](#rules-every-write-follows). New item kinds also need a key function, an
   entry in the [Data model](../reference/data-model.md), and maybe a schema change.
3. **Route.** Add the route to `router` in `api.py`:
    - `dependencies=EDITORS_ONLY` for an Editor-only route. Never under `/api/v/`.
    - List every non-200 answer in `responses=` with a description. The OpenAPI schema, and so the
      client, takes them from there.
    - Raise `HTTPException` with a plain-language `detail`. The PWA shows a 422's detail to the Editor.
    - A versioned write raises `VersionConflict` (409) through the store.
4. **Test.** Add a test in `backend/tests/` that drives the route over HTTP with `TestClient` (the `client`
   and `editor_client` fixtures in `conftest.py`) on moto. Test the Visitor's 403 too.
5. **Client.** Run `make api-client`. Commit the regenerated `frontend/src/api/schema.ts`. `make check`
   fails (`api-drift`) if you forget.
6. **Frontend.** Call it through `api` in `src/api/client.ts` (`api.GET("/api/things")`). Export a type
   alias there if screens need it. Map refusals with `writeOutcome.ts`.
7. **Docs.** Add the endpoint to the [API reference](../reference/api.md). Update `CONTEXT.md` if it adds a
   domain term.
8. **Check.** Run `make fix` and `make check`. Check the screen in a real browser with `make dev`.

## Related

- [API reference](../reference/api.md)
- [Data model](../reference/data-model.md)
- [Testing](testing.md)
- [Decisions](../reference/decisions.md)
