# API reference

Every endpoint of the Plateful API. The source is [`backend/src/recipes/api.py`](../../backend/src/recipes/api.py)
and [`auth.py`](../../backend/src/recipes/auth.py). The generated TypeScript types are in
[`frontend/src/api/schema.ts`](../../frontend/src/api/schema.ts). The full machine-readable schema is FastAPI's
OpenAPI document: `make shell`, then `cd backend && uv run python -m recipes.openapi`.

How the routes are built is in [Backend](../develop/backend.md). The stored shapes are in the
[Data model](data-model.md).

## Basics

| Fact | Value |
| --- | --- |
| Base | The stack's CloudFront URL. The PWA and the API share one origin. Every path starts with `/api/` |
| Format | JSON in and out |
| Ids | Recipes, Queued Ingests, Canonical Ingredients, entries, Favorite Sites and Confirm Batches are ULIDs (26 Crockford base32 characters). Store Category ids are any string (the defaults are `household`, `produce`, …). Extra ids are made by the client: 1 to 64 of `A-Z a-z 0-9 _ -` |
| Weeks | Named by their Monday, `YYYY-MM-DD`. Any other day is a 422 |
| Times | ISO 8601 with a time zone |

### Who may call what

| Caller | How | Column value below |
| --- | --- | --- |
| Anyone | No cookie, no token | **Visitor** |
| A signed-in Editor | The `plateful_session` cookie (`POST /api/session` sets it) | **Editor** |
| A CLI | `x-plateful-service-token: <token>`; the API compares its SHA-256 with the `service-token-hash` SSM parameter | **Editor** too. Some routes accept **Service Token only** |

A Visitor calling an Editor route gets `403 {"detail": "Only an editor can do that"}`.

### OAC-signed writes

The API runs on a Lambda function URL with `AWS_IAM` auth. CloudFront signs each request to it with an Origin
Access Control (OAC). For a request with a body, the signature needs the body's hash:

- Every `POST`, `PUT`, `PATCH` and `DELETE` through CloudFront must send `x-amz-content-sha256: <hex SHA-256 of
  the body>`, the empty string's hash when there is no body.
- Without it, the function URL refuses the request before it reaches the API.
- The PWA's client adds it to every write. The CLIs add it too. `make smoke` checks an OAC-signed POST.
- With the `SameSite=Strict` cookie, this header is also what stops a cross-site form from writing as an Editor.

### Versioned paths and caching

| Response | `Cache-Control` | Who caches it |
| --- | --- | --- |
| `GET /api/v/…` at the current version | `public, max-age=31536000, immutable` | CloudFront (shared by everyone) and the phone's Cache API |
| A 307 to the current version | `no-store` | Nobody |
| Every other `/api/` response, errors included | `no-store` | Nobody |
| A 500 | `no-store` | Nobody |

- A versioned path holds its whole cache key: `/api/v/collection/{collection_version}` and
  `/api/v/recipes/{id}/{recipe_version}/{schema_version}`.
- A version is digits with no leading zero. `02`, `+2` and `2.0` get 422.
- A versioned path that is percent-encoded anywhere gets 422.
- Routes under `/api/v/` never depend on the caller. A Visitor and an Editor get the same bytes.
- Every response carries `X-Robots-Tag: noindex`.

### Conflicts and versions

Most writes name the version they read. The API writes only if the stored item is still at that version.

| Item | Version field | Sent as |
| --- | --- | --- |
| Recipe | `version` | `version` in the body, or `?version=` on DELETE and on re-enrichment |
| Week Plan | `version` (0 for a week with no plan) | `version` in the body |
| Favorite Sites | `version` | `version` in the body |
| Kitchen settings | `version` | `version` in the body |
| Canonical Ingredient | `version` | `version` in the body |

A stale version gets `409 {"detail": "Version conflict: reload and try again"}`, or a 409 with a route's own
detail. Reload, then try again. Grocery ticks and Extras have no version: they are applied in place, so two
phones never conflict.

### Errors

| Status | Body | Meaning |
| --- | --- | --- |
| 307 | | Not the current version: follow `Location` |
| 401 | `{"detail": "Sign-in failed: try again"}` | `POST /api/session`: not a valid Google ID token for this stack |
| 403 | `{"detail": "…"}` | Not an Editor, or a Service-Token-only action |
| 403 | Not the API's JSON | The WAF blocked this IP (rate limit) |
| 404 | `{"detail": "…"}` | No such recipe, entry, Queued Ingest or Canonical Ingredient, or the week has no plan |
| 409 | `{"detail": "…"}`, or `Duplicate` | A version conflict, or the Source is already claimed |
| 413 | `{"detail": "…"}` | A pasted page over 2 MiB |
| 422 | `{"detail": "…"}` or `{"detail": [{"loc", "msg", "type"}, …]}` | Not valid. The detail is plain language and the PWA shows it |
| 429 | | Lambda throttled the API: its reserved concurrency (3) is in use, or the kill switch set it to 0 |
| 502 | `{"detail": "…"}` | A photo could not be fetched |
| 503 | `{"detail": "updating"}` + `Retry-After: 60` | The table is Updating: an Editor's write is refused. Try again later |
| 503 | `{"detail": "…"}` | Sign-in is not configured, or Google cannot be reached |
| 500 | `{"detail": "Internal Server Error"}` | A bug. Never cached |

`Duplicate` (409 from ingest and saves):

| Field | Type | Meaning |
| --- | --- | --- |
| `detail` | string | `Already in the Collection`, `Already waiting to be ingested` or `Try again` |
| `recipe_id` | ULID or null | The recipe that holds the Source |
| `queued_ingest_id` | ULID or null | The Queued Ingest that holds it |

With neither id, the guard was there a moment ago and is not now: try again.

### Rate limits

| Limit | Value | What you see |
| --- | --- | --- |
| WAF, per IP | 1000 requests per 5 minutes | 403 from the WAF (not the API's JSON) |
| Lambda reserved concurrency | 3 concurrent requests per stack | 429 |
| Kill switch tripped | Reserved concurrency 0 | Every API call throttled (429 or 5xx); the PWA and images still serve |
| Updating | During a schema migration | 503 on Editors' writes |

## Sync and reads

### `GET /api/sync`

| | |
| --- | --- |
| Auth | Visitor |
| Query | `weeks` (repeatable): Mondays to watch, at most 8. Read only for an Editor |
| Response | `Sync` |
| Errors | 422: an Editor named a non-Monday or more than 8 weeks |

`Sync`:

| Field | Type | Meaning |
| --- | --- | --- |
| `collection_version` | int | The current `META#collection` counter |
| `schema_version` | int | The API's `SCHEMA_VERSION`. A phone with an older build reloads |
| `read_only` | `"updating"` or null | `"updating"` while a migration runs |
| `weeks` | map of Monday → `{version, grocery_version}`, or null | Each watched week's versions, 0 for a week with no plan. Null for a Visitor |

### `GET /api/collection`

Visitor. `307` to `/api/v/collection/{current}`.

### `GET /api/v/collection/{collection_version}`

| | |
| --- | --- |
| Auth | Visitor |
| Response | `Collection` (immutable), or 307 to the current version |

`Collection`:

| Field | Type | Meaning |
| --- | --- | --- |
| `collection_version` | int | The version |
| `cards` | `Card[]` | Every recipe's Card, in id order |
| `canonical_ingredients` | `CanonicalIngredient[]` | Every Canonical Ingredient |
| `wordings` | `Wording[]` | The Wording Cache |
| `kitchen_settings` | `KitchenSettings` | Store Categories in Grocery List order |
| `favorite_sites` | `CountedSites` | `{version, sites}`; each site has `recipe_count`, the Cards on its host, computed on read |

### `GET /api/recipes/{recipe_id}`

Visitor. `307` to `/api/v/recipes/{id}/{version}/{schema_version}`. 404 if there is no such recipe.

### `GET /api/v/recipes/{recipe_id}/{recipe_version}/{schema_version}`

Visitor. The `Recipe` (immutable), or 307 to its current path. 404 if there is no such recipe.

## Session

These routes are outside the Updating guard.

### `GET /api/session`

| | |
| --- | --- |
| Auth | Visitor |
| Response | `Session`: `{editor: bool, email: string or null, google_client_id: string or null}` |
| Side effect | Re-issues a valid session cookie older than 1 day, so it lasts a year after last use |

`google_client_id` is null when sign-in is not configured.

### `POST /api/session`

| | |
| --- | --- |
| Auth | Visitor |
| Body | `{credential}`: a Google ID token from Sign in with Google |
| Response | `Session`, and `Set-Cookie: plateful_session` |
| Errors | 401 `Sign-in failed: try again` (not a valid token for this stack); 403 `That Google account isn't an editor here` (unverified, or not on the Editor Allowlist); 503 (sign-in not configured, or Google unreachable) |

### `DELETE /api/session`

Visitor. Signs out on this device: deletes the cookie. `204`.

## Add a recipe

### `POST /api/ingest`

| | |
| --- | --- |
| Auth | Editor |
| Body | `{url}`: `http` or `https`, at most 2000 characters |
| Response 200 | `Ingested`: `{source: WebsiteSource, original: Original, candidate_photos: url[]}`. Nothing is stored |
| Response 202 | `QueuedIngest`: the page could not be captured, so it was queued and its Source reserved |
| Errors | 404 `That page isn't on the website` (404 or 410; nothing queued); 409 `Duplicate` (checked before any fetch); 422 not an http(s) URL with a host |

### `POST /api/images`

| | |
| --- | --- |
| Auth | Editor |
| Body | `{url}`: one of the Candidate Photos |
| Response | `Image`: `{id, width, height, origin}`. Stored as WebP, full size and card size |
| Errors | 404 the photo is not there; 422 `That photo is too large` (over 10 MiB or 24 million pixels) or `That isn't a photo`; 502 `That photo couldn't be fetched (<reason>)` (includes robots.txt) |

### `POST /api/recipes`

| | |
| --- | --- |
| Auth | Editor. `ingest_channel: "bulk_import"` and a `spreadsheet` Source need the **Service Token only** |
| Body | `NewRecipe` (below) |
| Response | `201 Recipe`, Pending, at version 1, with its Card and Source Guard |
| Errors | 403 bulk import or spreadsheet Source without the Service Token; 409 `Duplicate`; 422 not valid, the preview is not one of its images, or `Store each image with POST /api/images first` |

`NewRecipe`:

| Field | Type | Default | Meaning |
| --- | --- | --- | --- |
| `source` | `WebsiteSource` or `SpreadsheetSource` | | Where it came from |
| `original` | `Original` | | What ingest captured |
| `difficulty` | `{prep, cook, cleanup}` (each 1 to 3) or null | null | The Editor's Difficulty |
| `tags` | string[] (at most 50, each at most 100 characters) | `[]` | Trimmed, empty ones dropped, each spelled as an existing Tag of the same case-folded text |
| `images` | `Image[]` (at most 20, each once) | `[]` | Photos stored by `POST /api/images` |
| `preview` | `{image_id, focal_x, focal_y}` or null | null | The Preview Photo, one of `images`; the Focal Point from 0 to 1 |
| `ingest_channel` | `"add_a_recipe"` or `"bulk_import"` | `"add_a_recipe"` | `bulk_import` skips Awaiting Review after enrichment |

## Queued Ingests

### `GET /api/queued-ingests`

Editor. Every Queued Ingest, oldest first: `QueuedIngest[]`.

### `POST /api/queued-ingests/{ingest_id}/pasted-page`

| | |
| --- | --- |
| Auth | Editor |
| Body | `{html}`: the page's HTML, at most 2 MiB as UTF-8. Never stored, logged or echoed |
| Response | `Ingested`, scraped as the site the Source is on. Nothing is stored; saving it with `POST …/recipe` finishes the Queued Ingest |
| Errors | 404 no such Queued Ingest; 413 over 2 MiB; 422 `No recipe found in that page`, not valid text, or the Source is not a website |

### `POST /api/queued-ingests/{ingest_id}/recipe`

| | |
| --- | --- |
| Auth | Editor |
| Body | `NewRecipe`. Its Source must be the Queued Ingest's, a website, and `ingest_channel` must be `add_a_recipe` |
| Response | `201 Recipe`, Pending. The Source Guard moves to the recipe and the Queued Ingest goes, in one transaction |
| Errors | 404 no such Queued Ingest; 409 another save got there first; 422 not valid, not its Source, an image is not stored, or not Add a recipe's |

### `POST /api/queued-ingests/{ingest_id}/needs-page`

| | |
| --- | --- |
| Auth | Editor (the fallback CLI) |
| Body | `{reason}`: `robots`, `blocked`, `rate_limited`, `server_error`, `unreachable` or `no_recipe` |
| Response | `QueuedIngest`, now `needs_page`. One that already needs its page is unchanged |
| Errors | 404 |

### `POST /api/queued-ingests/{ingest_id}/failed-attempt`

| | |
| --- | --- |
| Auth | Editor (the fallback CLI) |
| Body | `{reason}`: `rate_limited`, `server_error` or `unreachable` (reasons that may pass) |
| Response | `QueuedIngest`, still `waiting`, with the new reason. One that needs its page is unchanged |
| Errors | 404 |

### `DELETE /api/queued-ingests/{ingest_id}`

| | |
| --- | --- |
| Auth | Editor |
| Response | `204`. The Queued Ingest and its Source Guard go, so the Source can be ingested again |
| Errors | 404; 409 it no longer holds its Source Guard |

## Enrichment

The enrich CLI calls these with the Service Token. See [CLI reference](cli.md) and
[Backend: Enrichment](../develop/backend.md#enrichment).

### `PUT /api/recipes/{recipe_id}/enrichment`

| | |
| --- | --- |
| Auth | Editor |
| Query | `dry_run` (bool, default false): check and return the result, write nothing. `version` (int): required unless the recipe is Pending |
| Body | `Enrichment`: `{enrichment_version, fdc_release, facts, issues, canonical_ingredients, wordings}` |
| Response | `Recipe`. A Pending recipe becomes Awaiting Review, or Ready for a `bulk_import` recipe whose Original no LLM extracted. A re-enriched recipe keeps its status |
| Errors | 404; 409 (no `version` for a non-Pending recipe, a stale `version`, a new Canonical Ingredient's id is taken, or an Editor confirmed a wording); 422 (below) |

The API refuses the body (422) unless:

- `fdc_release` is the API's FDC Snapshot release, and every match and substitute names a food it has, with
  no portion or one of that food's;
- every fact and Enrichment Issue is for one of the recipe's lines or steps;
- every step's Segments are its text exactly and name only its lines, no step uses a line twice, and every
  duration or temperature Segment is one the code finds in the step's text (for a temperature without a
  scale, its °F or its °C reading; for two numbers that share a scale, both numbers);
- a step with Segments has uses equal to its Segments' Step Portions summed per line, and each line's
  portions across the steps add up to at most 1 (with any kept steps');
- every issue arrives open, in no Confirm Batch, without `settles_on_confirm`;
- substitutions and a Suggested Difficulty arrive from the LLM, estimated and unconfirmed, and no substitute
  is its line's own Canonical Ingredient;
- every wording is the normalised name of a parsed line, and it learns at most 97 items;
- every Canonical Ingredient named exists or is new here, every new one's Store Category exists, and every new
  Canonical Ingredient and wording is unconfirmed and at the current schema version;
- the enriched recipe is at most 390,000 bytes as JSON.

The API adds one open Enrichment Issue on `<line id>.match` for each of the Original's lines that ends up
without a match, a line with no parse included, in a dry run too. It proposes no correction and
`settles_on_confirm`. A line that Re-enrichment keeps never gets a new one.

The API accepts a body that lacks facts for a step. `enrich apply` is what refuses an answer that leaves
one out.

On Re-enrichment, each Review Item with a Confirmed fact keeps all its facts and open issues. Every other
item takes the new facts and issues. Resolved issues stay.

### `PUT /api/recipes/{recipe_id}/our-version/enrichment`

| | |
| --- | --- |
| Auth | Editor |
| Query | `dry_run` |
| Body | `{version, steps}`: each Our Version step waiting for enrich (edited or added, no Segments), by id, with its `segments` and `uses` |
| Response | `Recipe`, its Our Version now Awaiting Review. The Original's facts stay |
| Errors | 404; 409 stale `version`, or Our Version is not Pending; 422 a step is not waiting, a waiting step is missing or has no Segments, a fact arrives Confirmed, the step facts fail the Original's step checks against the effective lines, or too big |

A Segment that takes a line past all of it with the other effective steps is stored at what is left (or as
text when nothing is left), with an Enrichment Issue that confirming the step settles.

## Review

### `POST /api/recipes/{recipe_id}/confirm`

| | |
| --- | --- |
| Auth | Editor |
| Body | `{version, fact_ids}`: fact paths, for example `i3.match`, `s2.uses`, `difficulty`, `our_version.i4.parse` |
| Response | `ConfirmedBatch`: `{recipe, confirm_batch, ready}`. `ready` is true when this batch moved the recipe from Awaiting Review to Ready |
| Errors | 404; 409 the recipe, or a Canonical Ingredient or wording it confirms, changed; 422 a path is not a fact nor named by an open issue, every listed fact is already Confirmed with nothing to settle, or too many Canonical Ingredients and wordings for one write |

Confirming a match also confirms its Canonical Ingredient (stamped with the batch) and the wording of its
line's name. An issue that proposes no correction, other than one that `settles_on_confirm`, stays open:
only an edit settles it.

### `POST /api/recipes/{recipe_id}/confirm-batches/{batch}/undo`

| | |
| --- | --- |
| Auth | Editor |
| Response | `Recipe`: the batch's facts unconfirmed, its issues reopened, the recipe (or its Our Version) back to Awaiting Review if the batch made it Ready, and each Canonical Ingredient it confirmed unconfirmed if it still carries the batch. Wordings stay |
| Errors | 404 no such recipe, or nothing on it is in the batch; 409 the recipe or a Canonical Ingredient changed |

### `POST /api/recipes/{recipe_id}/edit`

| | |
| --- | --- |
| Auth | Editor |
| Body | `{version, edit}`. `edit` is one of the kinds below |
| Response | `EditedFact`: `{recipe, ready, also_updated, not_updated, too_big}` (the last three are recipe ids) |
| Errors | 404; 409 the recipe, or a Canonical Ingredient or wording it confirms, changed, or the recipe is Pending; 422 (no such line, step or substitute; portions or timers that do not fit; a wording change without a Canonical Ingredient choice; a Canonical Ingredient without a food, or the reverse; a food or portion not in the FDC Snapshot; too big) |

| `kind` | Fields | Edits |
| --- | --- | --- |
| `line` | `line_id`, `quantity` (`{low, high}` or null), `unit`, `name`, `preparation`, `fdc_id`, `portion_id`, `canonical` (`{kind: "existing", id}` or `{kind: "new", name, family, store_category_id}`, optional), `keep_weight` (optional) | One line's facts. `line_id` `our_version.i3` edits an Our Version line |
| `step` | `step_id`, `portions` (one per ingredient Segment, each over 0 and at most 1), `durations` (`{low_s, high_s}` per duration Segment) | One step's Step Portions and Timers |
| `substitution` | `line_id`, `index`, `ratio` (over 0, at most 10), `note`, `fdc_id`, `portion_id` | One substitute of a line |
| `remove_substitution` | `line_id`, `index` | Removes one substitute |
| `difficulty` | `prep`, `cook`, `cleanup` (1 to 3) | The Difficulty, also saved as the confirmed suggestion |

An edit is Confirmed with provenance `editor`, in no Confirm Batch (no undo). A line's new Canonical
Ingredient, FDC food or portion fixes its wording across the Collection: see
[Facts and how changes propagate](../concepts/facts-and-propagation.md).

### `GET /api/fdc/foods`

| | |
| --- | --- |
| Auth | Editor |
| Query | `q` (2 to 60 characters, required); `canonical` (a Canonical Ingredient id); `fdc_id` (the line's own food); `unit` (the line's written unit, empty for none); `unit_kind` (`mass`, `volume` or `count`); `amount` (bool, default true; false for a line with no amount) |
| Response | `FdcFoods`: `{foods, default_fdc_id}`. At most 10 foods, best first. Each food: `{fdc_id, dataset, description, portions}`; each portion has `density_g_per_ml`, `grams_per_count`, `count_unit` and `fits` (null when no `unit` was given) |
| Errors | 422 `q` length or `canonical` not an id |

With `canonical`, the food already matched to that Canonical Ingredient in the Collection (a Confirmed one
first) is `default_fdc_id` and comes first. With `fdc_id`, that food comes next.

## Edit a recipe

### `PATCH /api/recipes/{recipe_id}`

| | |
| --- | --- |
| Auth | Editor |
| Body | `{version, operations}`: at least one operation, each `op` at most once, not both Our Version ops |
| Response | `Recipe`, with its Card, in one write. A recipe Awaiting Review with nothing left to review becomes Ready |
| Errors | 404; 409 stale, a Canonical Ingredient or wording Our Version confirms changed, or the recipe is Pending (no Our Version yet); 422 `Refused` |

| `op` | Fields | Does |
| --- | --- | --- |
| `set_tags` | `tags` | Replaces the Tags |
| `set_difficulty` | `difficulty` or null | Sets or clears the Editor's Difficulty |
| `set_servings` | `servings` (a whole number, 1 to 1000) or null | Sets the Editor's servings, used in place of the Original's, or goes back to the Original's. The Original does not change |
| `set_preview` | `preview` or null | Sets the Preview Photo and Focal Point, or none |
| `set_our_version` | `our_version`: `{ingredients: {edit, remove, add, substitutions}, steps: {edit, remove, add}, note}` | Saves Our Version whole |
| `remove_our_version` | | Removes Our Version and settles its open issues |

`Refused` (422) has `detail` as a string, as FastAPI's validation errors, or as `[{msg, part, id}]`: the one
Our Version line or step it refused, by the id the draft gave it (`part` is `ingredients` or `steps`).

### `DELETE /api/recipes/{recipe_id}?version=<n>`

Editor. Deletes the recipe, its Card and its Source Guard, so its Source can be added again. `204`.
404 no such recipe; 409 it changed.

## Week and grocery

All need an Editor. A Visitor sees a Demo week, which the PWA builds and never sends.

### `GET /api/weeks/{monday}`

The `WeekPlan`, or an empty one at version 0 if nothing was ever placed. 422 not a Monday.

### `PATCH /api/weeks/{monday}`

| | |
| --- | --- |
| Body | `{version, operations}` (1 to 100), applied in order in one write. Version 0 creates the plan |
| Response | `WeekPlan` at `version + 1` |
| Errors | 404 no such recipe to place, or no such entry; 409 stale; 422 not a Monday, or not valid (for example, a Batch Size for a recipe that is not a Ratio Recipe) |

| `op` | Fields | Does |
| --- | --- | --- |
| `place` | `day` (0 Monday to 6 Sunday), `recipe_id`, `amount` (optional) | Adds the recipe at the end of the day. With no `amount`: a Ratio Recipe's default batch, else scale 1 |
| `remove` | `entry_id` | Removes the entry. Removing every entry keeps the plan |
| `set_amount` | `entry_id`, `amount` | Changes the amount. A deleted recipe's entry takes only a scale |

`amount` is `{kind: "scale", factor}` with `factor` one of 0.5, 1, 1.5, 2, 3, or `{kind: "batch", quantity,
unit}` for a Ratio Recipe (`tsp`, `tbsp`, `cup`, `ml`, `l` by volume; `g`, `kg`, `oz`, `lb` by mass;
quantity 0.001 to 10,000).

### `POST /api/weeks/{monday}/ticks`

| | |
| --- | --- |
| Body | `{op: "tick" or "untick", tick}`. `tick` is opaque: an item key (`c:`, `o:` or `x:`), then `\|` and the amount it was ticked at, at most 256 characters |
| Response | `WeekPlan`. Applied in place, at no version. Adds 1 to `grocery_version`, even when nothing changed |
| Errors | 404 the week has no plan; 422 |

### `PUT /api/weeks/{monday}/extras/{extra_id}`

| | |
| --- | --- |
| Body | `GroceryExtra`: `{text (1 to 200 characters), canonical_id (or null), store_category_id}` |
| Response | `WeekPlan`. Adds the Extra, or replaces the one with this id (how it moves category). In place, at no version; adds 1 to `grocery_version` |
| Errors | 404 the week has no plan; 422 the Store Category or Canonical Ingredient is not there, or the week already has 200 Extras |

### `DELETE /api/weeks/{monday}/extras/{extra_id}`

`WeekPlan`. Removes the Extra in place. Removing one that is not there changes nothing. 404 the week has no
plan.

### `POST /api/extras/store-category`

| | |
| --- | --- |
| Body | `{text}`: an Extra that matched no wording or Canonical Ingredient |
| Response | `{store_category_id}`: the Store Category Groq suggests, or null. Nothing is stored |

Null when there is no Groq key, no Store Categories, or Groq fails or answers anything else.

## Household settings

### `PATCH /api/favorite-sites`

| | |
| --- | --- |
| Auth | Editor |
| Body | `{version, operations}`, applied in order in one write. The list must hold together only after all of them |
| Response | `CountedSites` |
| Errors | 409 stale; 422 not valid, a site that is not there, two sites on one host, or more than 100 sites |

| `op` | Fields |
| --- | --- |
| `add` | `name` (1 to 200), `address` (URL), `note` (at most 500, default empty). Added at the end; the API makes its id |
| `rename` | `id`, `name` |
| `set_address` | `id`, `address` |
| `set_note` | `id`, `note` |
| `reorder` | `ids`: each site present at that point, once |
| `delete` | `id` |

### `PATCH /api/kitchen-settings`

| | |
| --- | --- |
| Auth | Editor |
| Body | `{version, operations}`: Store Category changes, applied in order. Names must differ only after all of them |
| Response | `KitchenSettings` |
| Errors | 409 the settings or a moved Canonical Ingredient changed; 422 not valid, no such category, deleting the last one, moving a category into itself, or two with one name |

| `op` | Fields |
| --- | --- |
| `add` | `name`. Added at the end; the API makes its id |
| `rename` | `id`, `name` |
| `reorder` | `ids` |
| `delete` | `id`, `move_to`: a saved category that still exists; its Canonical Ingredients move there |

### `PATCH /api/canonical-ingredients/{canonical_id}`

| | |
| --- | --- |
| Auth | Editor |
| Body | `{version, operations}`: `{op: "set_pantry_staple", pantry_staple}` and `{op: "set_store_category", store_category_id}` |
| Response | `CanonicalIngredient` |
| Errors | 404; 409 it, or the Kitchen settings (for a Store Category change), changed; 422 |

## Backups

### `GET /api/backup/links`

| | |
| --- | --- |
| Auth | Editor (the `backup pull` CLI) |
| Query | `after`: the `next` of the previous page |
| Response | `BackupLinks`: `{backup_snapshot: {key, url} or null, images: [{key, url}] (at most 500), next (or null on the last page), expires_in (900)}` |

Each link is a presigned S3 GET into the backup bucket, good for 15 minutes.

## Related

- [Backend](../develop/backend.md)
- [Data model](data-model.md)
- [CLI reference](cli.md)
