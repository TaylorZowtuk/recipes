# Data model

Everything Plateful stores: the DynamoDB items, the recipe document, the images bucket, the backup bucket and
what each device keeps. The source is [`backend/src/recipes/models.py`](../../backend/src/recipes/models.py) and
[`store.py`](../../backend/src/recipes/store.py). The terms are the [glossary](glossary.md)'s. Why the model is
shaped like this: the [recipe data model ADR](../adr/2026-09-29-recipe-data-model.md) and the
[DynamoDB ADR](../adr/2026-09-27-dynamodb-source-of-truth-and-backups.md).

## Overview

```mermaid
flowchart LR
    subgraph ddb["DynamoDB table"]
        recipe["RECIPE#id<br/>Recipe"]
        card["CARD / id<br/>Card"]
        guard["SOURCE#key<br/>Source Guard"]
        ingest["INGEST / id<br/>Queued Ingest"]
        canon["CANON / id<br/>Canonical Ingredient"]
        wording["WORDING / text<br/>Wording"]
        week["WEEK#monday<br/>Week Plan"]
        kitchen["SETTINGS#kitchen"]
        sites["SETTINGS#favorite-sites"]
        meta["META#collection<br/>META#schema<br/>META#updating"]
    end
    images[("images bucket<br/>images/id.webp")]
    backup[("backup bucket<br/>snapshots/, images/")]
    recipe -->|"1:1, derived"| card
    guard -->|"claims for"| recipe
    guard -->|"or reserves for"| ingest
    recipe -->|"line match"| canon
    wording -->|"points at"| canon
    canon -->|"store_category_id"| kitchen
    week -->|"entry recipe_id"| recipe
    recipe -->|"images[].id"| images
    images -.->|"nightly copy"| backup
    ddb -.->|"nightly snapshot"| backup
```

## The table

One table, `plateful-<stack>` (`plateful-local` under `make dev`). The key is a string partition key `PK` and a
string sort key `SK`. There are no secondary indexes. Capacity is provisioned: prod 10/10, staging 5/5.

Every item stores its model's fields as attributes beside `PK` and `SK`, and every item has `schema_version`.
The table holds items of one schema version only (`SCHEMA_VERSION`, now **3**). The API refuses to start on
another.

| Item | `PK` | `SK` | Model | Versioned | Bumps `META#collection` |
| --- | --- | --- | --- | --- | --- |
| Recipe | `RECIPE#<recipe id>` | `RECIPE` | `Recipe` | Yes | Yes |
| Card | `CARD` | `<recipe id>` | `Card` | Written with its recipe | Yes |
| Source Guard | `SOURCE#<dedupe key>` | `SOURCE` | `SourceGuard` | No (created once) | With a recipe; not with a Queued Ingest |
| Queued Ingest | `INGEST` | `<ingest id>` | `QueuedIngest` | No | No |
| Canonical Ingredient | `CANON` | `<canonical id>` | `CanonicalIngredient` | Yes | Yes |
| Wording | `WORDING` | `<normalised wording>` | `Wording` | No | Yes (written with a recipe) |
| Week Plan | `WEEK#<YYYY-MM-DD Monday>` | `WEEK` | `WeekPlan` | `version` (plan) and `grocery_version` (ticks, Extras) | No |
| Kitchen settings | `SETTINGS#kitchen` | `SETTINGS` | `KitchenSettings` | Yes | Yes |
| Favorite Sites | `SETTINGS#favorite-sites` | `SETTINGS` | `FavoriteSites` | Yes | Yes |
| Collection counter | `META#collection` | `META` | `CollectionMeta` | It is the counter | |
| Schema version | `META#schema` | `META` | `SchemaMeta` | Changed only by a migration | No |
| Updating flag | `META#updating` | `META` | (key only) | Present only while Updating | No |

Partitions that one Query lists: `CARD` (the Collection grid), `CANON`, `WORDING` and `INGEST` (ULIDs sort in
queue order).

### Limits

| Limit | Value | Why |
| --- | --- | --- |
| Item size | 400 KB (DynamoDB) | |
| A recipe as JSON | 390,000 bytes (`MAX_RECIPE_BYTES`) | Room for the item's other attributes |
| An Original as JSON | 350 KiB | |
| Lines or steps | 500 each | |
| A line or step's text | 2000 characters | |
| A label (names, units, ids) | 200 characters | |
| Substitutes per line | 5 | |
| Enrichment Issues per enrichment | 200 | |
| Images per recipe | 20 | |
| Extras per week | 200 | They share the Week Plan item |
| Favorite Sites | 100; a note at most 500 characters | One item |
| A dedupe key | 2000 bytes | Under DynamoDB's 2048-byte key, with the `SOURCE#` prefix |
| Items one transaction learns | 97 (`MAX_LEARNED`) | 100 per transaction, less the recipe, its Card and `META#collection` |

## The recipe

A recipe item holds four kinds of data, kept apart:

```mermaid
flowchart TD
    recipe["Recipe item"]
    recipe --> original["Original<br/>(as captured)"]
    recipe --> facts["facts<br/>(enrichment, keyed by line and step id)"]
    recipe --> ours["our_version<br/>(the household's overlay)"]
    recipe --> household["Household data<br/>tags, difficulty, servings, images, preview"]
    recipe --> state["State<br/>status, issues, versions, batches"]
```

### `Recipe`

| Field | Type | Meaning |
| --- | --- | --- |
| `id` | ULID | The recipe's id |
| `schema_version` | int | The item's schema version |
| `version` | int | Starts at 1; every write adds 1 |
| `source` | `WebsiteSource` or `SpreadsheetSource` | Where it came from |
| `dedupe_key` | string | The Source's dedupe key. Never changes |
| `original` | `Original` | The recipe as captured |
| `tags` | string[] | Tags, in stored order |
| `difficulty` | `Difficulty` or null | The Editor's Difficulty. Wins over the suggestion |
| `servings` | int (1 to 1000) or null | The Editor's servings. Used in place of the Original's `yield.servings` |
| `images` | `Image[]` | Stored photos |
| `preview` | `Preview` or null | The Preview Photo and its Focal Point |
| `status` | `pending`, `awaiting_review`, `ready` | The Enrichment Status |
| `ingest_channel` | `add_a_recipe`, `bulk_import` or null | The Ingest Channel |
| `facts` | `RecipeFacts` | The Original's facts |
| `enrichment_version` | int or null | The `ENRICHMENT_VERSION` that enriched it |
| `fdc_release` | string or null | The FDC Snapshot release its numbers came from |
| `issues` | `EnrichmentIssue[]` | Enrichment Issues, open and resolved |
| `ready_batch` | string or null | The Confirm Batch that made it Ready; undoing that batch moves it back |
| `our_version` | `OurVersion` or null | The household's overlay |
| `our_version_status` | `pending`, `awaiting_review`, `ready` or null | The Our Version Status. Set exactly when `our_version` is |
| `our_version_ready_batch` | string or null | The Confirm Batch that made Our Version Ready |
| `our_version_last_line`, `our_version_last_step` | int | The highest number given to an added line or step id. Outlives Remove Our Version |

### Sources

| Field | `WebsiteSource` | `SpreadsheetSource` |
| --- | --- | --- |
| `kind` | `"website"` | `"spreadsheet"` |
| `url` | The URL as pasted (http or https, at most 2000 characters) | The Google Sheets link |
| `site_name` | The site's name, or its host | |
| `sheet_id` | | The id in the link's `/d/<id>/` |
| `entry_name` | | The blend's name in the sheet |
| `captured_at` | When it was captured | When it was captured |
| Dedupe key | The normalised URL ([rules](../develop/backend.md#dedupe-key)) | `<sheet_id>/<entry_name>` |

### `Original`

The recipe exactly as captured. Nothing edits it after the save. The one exception is the Schema Migration to
version 3, which filled in missing `yield.servings` from the stored yield text (see the
[servings ADR](../adr/2027-01-01-servings-from-the-yield-and-an-editors-servings.md)). To change a recipe, use
Our Version. To fix a bad capture, delete the recipe and add the Source again (see the
[no manual re-ingest ADR](../adr/2026-12-17-no-manual-re-ingest.md)).

| Field | Type | Meaning |
| --- | --- | --- |
| `title` | string (at most 300) | |
| `description` | string (at most 5000) or null | |
| `author` | string or null | |
| `extractor` | string | `recipe-scrapers`, `pasted-page`, `playwright+recipe-scrapers` or `llm` for a website Source; `spreadsheet` for a spreadsheet entry |
| `ingredients` | `[{id, component, text}]` | Ingredient lines. `id` is stable (`i1`, `i2`, …); `component` names its Component, or null |
| `steps` | `[{id, component, text}]` | Steps, ids `s1`, `s2`, … |
| `yield` | `{text, servings, unit}` or null | `text` as written. `servings` is a number, or null when the text gives none: "Serves 6" is 6, "4-5 servings" is 4.5 (a range's middle), "24 cookies" is null |
| `stated_times` | `{prep, cook, total}`, each `{text, seconds}` or null | Stated Times |
| `amounts` | `absolute` or `ratio` | `ratio` for a Ratio Recipe: amounts are parts |
| `ratio_basis` | `volume`, `mass` or null | Set exactly for a Ratio Recipe |
| `default_batch` | `{quantity, unit}` or null | A Ratio Recipe's Batch Size from its Source, in a unit of its basis |

### Household data

| Field | Shape |
| --- | --- |
| `Difficulty` | `{prep, cook, cleanup}`, each 1 to 3 |
| `Image` | `{id, width, height, origin}`. `id` is 32 hex characters, the content hash; `origin` is the URL it was fetched from |
| `Preview` | `{image_id, focal_x, focal_y}`. `focal_x` and `focal_y` are 0 to 1, from the left and top |

### Facts

Facts sit apart from the Original, keyed by line and step id. A fact's **path** is its id:

| Path | Fact |
| --- | --- |
| `i3.parse` | `facts.ingredients["i3"].parse` |
| `i3.match`, `i3.conversion`, `i3.substitutions` | The line's match, conversion and substitutions |
| `s2.segments`, `s2.uses` | The step's Segments and uses |
| `difficulty` | The Suggested Difficulty |
| `our_version.i4.parse` | `our_version.facts.ingredients["i4"].parse` |

A Review Item groups facts: a line's `parse`, `match` and `conversion` are one item (`i3`); its
`substitutions` are their own item (`i3.substitutions`); a step's `segments` and `uses` are one item (`s2`);
`difficulty` is one.

Every fact carries:

| Field | Type | Meaning |
| --- | --- | --- |
| `provenance` | `source`, `parser`, `fdc`, `llm`, `editor` | Where it came from |
| `confidence` | 0 to 1 | |
| `estimated` | bool | A guess, not read from the Source |
| `confirmed` | bool | Confirmed by an Editor |
| `confirmed_by` | string or null | Always `editor`, never an email: recipes are public and cached for good |
| `confirmed_at` | datetime or null | |
| `confirm_batch` | string or null | The Confirm Batch that confirmed it. Null for an edit |

```mermaid
flowchart LR
    line["Ingredient line i3"] --> parse["parse<br/>quantity, unit, unit_kind,<br/>name, preparation, comment, optional"]
    line --> match["match<br/>canonical_id, fdc_id, portion_id"]
    line --> conv["conversion<br/>fdc_id, density or grams per count,<br/>refused, per_100g"]
    line --> subs["substitutions<br/>items: wording, canonical_id,<br/>ratio, note, fdc numbers"]
    step["Step s2"] --> seg["segments<br/>text, ingredient (ref, portion),<br/>duration (low_s, high_s),<br/>temperature (c, second_c)"]
    step --> uses["uses<br/>[{ref, portion}]"]
```

| Fact | Fields (beyond the common ones) |
| --- | --- |
| `ParseFact` | `quantity` (`{low, high}` or null for no amount), `unit`, `unit_kind` (`mass`, `volume`, `count`), `name`, `short_name`, `preparation`, `comment`, `optional` |
| `MatchFact` | `canonical_id`, `fdc_id` (every match has a food: the closest when none fits), `portion_id` |
| `ConversionFact` | `fdc_id`, `dataset` (`foundation`, `sr_legacy`), `release`, `density_g_per_ml`, `grams_per_count`, `count_unit`, `refused` (why it does not convert), `per_100g` (`kcal`, `protein_g`, `fat_g`, `carbs_g`, `sodium_mg`) |
| `SubstitutionsFact` | `items`: up to 5 of `{wording, canonical_id, ratio (over 0, at most 10), note, fdc_id, portion_id, fdc}` (`fdc` holds the numbers). Only Our Version holds an empty list |
| `SegmentsFact` | `segments`: in order, together exactly the step's text. `{t: "text", v}`, `{t: "ingredient", ref, written, portion}`, `{t: "duration", low_s, high_s, written}`, `{t: "temperature", c, second_c, written}`. `second_c` is the second of two numbers that share a scale ("350-375°F"), in whole °C and not always the higher; null for a single temperature. When `written` has no scale, `c` equal to its first number means it was read as °C, otherwise °F |
| `UsesFact` | `uses`: `[{ref, portion}]`. Across all steps, a line's portions add up to at most 1 |
| `DifficultyFact` | `prep`, `cook`, `cleanup` |

### Enrichment Issues

| Field | Type | Meaning |
| --- | --- | --- |
| `id` | ULID | |
| `fact_id` | string | The path it is on, for example `i3.match` |
| `before`, `after` | string or null | The correction it proposes. Both null: it proposes none |
| `reason` | string | |
| `model` | string or null | The model that raised it |
| `status` | `open`, `resolved` | |
| `confirm_batch` | string or null | The batch that resolved it |
| `settles_on_confirm` | bool | Confirming the fact as it is resolves it |
| `line_id` | string or null | For steps that together use more than all of a line: that line |

### Our Version

A whole-line overlay on the Original, by line and step id.

| Field | Type | Meaning |
| --- | --- | --- |
| `ingredients.edit` | map of line id → `{text, component}` | Lines it replaces |
| `ingredients.remove` | line id[] | Lines it removes |
| `ingredients.add` | `[{id, after, text, component}]` | Lines it adds, after the effective line `after` names (null for first) |
| `steps.edit`, `steps.remove`, `steps.add` | The same, for steps | An edited or added step is only text until enrich segments it |
| `facts` | `RecipeFacts` | Facts of edited and added lines and steps, at the same paths as the Original's. Also a line's household substitutions, which replace the Original's |
| `note` | string (at most 5000) or null | The household's note |
| `edited_at` | datetime | |

The **effective lines** are the Original's lines with Our Version's edits, removals and additions applied
(`models.effective`, and `effective` in [`frontend/src/ourVersion.ts`](../../frontend/src/ourVersion.ts)).
A Segment for a line no longer among them shows as its text, with no amount.

### `Card`

Derived from its recipe and nothing else, on every recipe write (`card_for`).

| Field | Type | Meaning |
| --- | --- | --- |
| `id`, `schema_version` | | As the recipe |
| `title` | string | The Original's title |
| `site_name` | string or null | A website recipe's site |
| `host` | string or null | A website recipe's host, for Favorite Site counts |
| `stated_seconds` | int or null | The stated total, else prep + cook |
| `difficulty` | `Difficulty` or null | The Editor's, else the suggestion |
| `difficulty_suggested` | bool | It is the suggestion |
| `tags` | string[] | |
| `status`, `our_version_status` | | As the recipe |
| `preview` | `Preview` or null | |
| `needs_review` | `{open_issues, unconfirmed, flagged}` | Open issues; Review Items left to check; those carrying an open issue |
| `recipe_version` | int | The recipe's `version`, which names its versioned path |
| `fridge` | `{needs: [{c, subs}], optional, unresolved}` or null | What the Fridge matches on: each needed Canonical Ingredient with its Confirmed substitutes, optional ones, and lines with no match |

## Shared collection items

### `CanonicalIngredient`

| Field | Type | Meaning |
| --- | --- | --- |
| `id` | ULID | |
| `name` | string | The one name every wording maps to |
| `family` | string, lower case | For example `chicken` |
| `store_category_id` | string | One of the Kitchen settings' Store Categories |
| `pantry_staple` | bool | A Pantry Staple |
| `confirmed` | bool | An Editor confirmed it |
| `confirm_batch` | string or null | The batch that confirmed it; undo reverts it |
| `version`, `schema_version` | int | |

### `Wording` (the Wording Cache)

| Field | Type | Meaning |
| --- | --- | --- |
| `wording` | string | The normalised name: lower case, whitespace collapsed, surrounding punctuation and symbols ("▢", "•") stripped. Plurals stay |
| `canonical_id` | ULID | Its Canonical Ingredient |
| `confirmed` | bool | Once true, enrichment can no longer replace it (`attribute_not_exists(PK) OR confirmed = false`) |
| `schema_version` | int | |

See the [wording cache ADR](../adr/2026-10-28-wording-cache-learns-unconfirmed.md).

### `KitchenSettings`

| Field | Type | Meaning |
| --- | --- | --- |
| `store_categories` | `[{id, name}]` | In Grocery List order. A new stack starts with Household, Produce, Meat, Aisles, Spices, Dairy, Frozen, Bakery (ids are the names in lower case) |
| `version`, `schema_version` | int | |

### `FavoriteSites`

| Field | Type | Meaning |
| --- | --- | --- |
| `sites` | `[{id, name, address, note}]` | In Sites tab order. `address` is kept as written; only its host is matched. `note` is empty when there is none |
| `version`, `schema_version` | int | |

## Add-a-recipe items

### `SourceGuard`

| Field | Type | Meaning |
| --- | --- | --- |
| `recipe_id` | ULID or null | The recipe taken from this Source |
| `queued_ingest_id` | ULID or null | The Queued Ingest that reserves it |
| `schema_version` | int | |

Exactly one of the two ids is set.

### `QueuedIngest`

| Field | Type | Meaning |
| --- | --- | --- |
| `id` | ULID | |
| `source` | `Source` | |
| `dedupe_key` | string | |
| `state` | `waiting`, `needs_page` | `waiting` is for the Fallback Chain; `needs_page` waits for an Editor to paste the page |
| `reason` | `robots`, `blocked`, `rate_limited`, `server_error`, `unreachable`, `no_recipe` | Why the automated ingest stopped |
| `queued_at` | datetime | |
| `schema_version` | int | |

```mermaid
stateDiagram-v2
    [*] --> waiting: fetch failed (may pass)
    [*] --> needs_page: robots.txt or non-public address
    waiting --> waiting: failed-attempt (rate_limited, server_error, unreachable)
    waiting --> needs_page: every fallback failed
    waiting --> [*]: fallback saves the recipe
    needs_page --> [*]: Editor pastes the page and saves
    waiting --> [*]: discarded
    needs_page --> [*]: discarded
```

## Week Plans and grocery state

Week Plans are private to the household's Editors. They are not shared collection data, so they never bump
`META#collection` and never appear in the Collection bundle.

### `WeekPlan`

| Field | Type | Meaning |
| --- | --- | --- |
| `week_start` | `YYYY-MM-DD` | The Monday |
| `days` | 7 lists of `WeekPlanEntry` | Monday to Sunday |
| `version` | int | Plan writes. 0 for a week with no item |
| `grocery_ticks` | string[] (a string set) | Ticked Grocery Items. Absent until the first tick |
| `grocery_extras` | map of Extra id → `GroceryExtra` | Absent until the first Extra |
| `grocery_version` | int | Tick and Extra writes. Absent until the first |
| `schema_version` | int | |

| `WeekPlanEntry` field | Meaning |
| --- | --- |
| `entry_id` | ULID, the same for the entry's life (tick keys use it) |
| `recipe_id` | The recipe |
| `recipe_title` | A copy, so the week survives a deleted recipe |
| `amount` | `{kind: "scale", factor}` (0.5, 1, 1.5, 2 or 3) or `{kind: "batch", quantity, unit}` for a Ratio Recipe |

| `GroceryExtra` field | Meaning |
| --- | --- |
| `text` | 1 to 200 characters. No amount field: the text says it if it matters |
| `canonical_id` | The Canonical Ingredient its wording matched, or null |
| `store_category_id` | Where it shows |

A tick string is an item key (`c:<canonical id>` a Canonical Ingredient, `o:<entry id>:<line id>` an unmatched line of one entry,
`x:<extra id>` an Extra), then `|`
and the amount it was ticked at. The API treats it as opaque. How the PWA builds the list:
[Grocery aggregation](../concepts/grocery-aggregation.md).

## Meta items

| Item | Fields | Meaning |
| --- | --- | --- |
| `META#collection` | `collection_version`, `schema_version` | Bumped by every write to shared collection data. Names `/api/v/collection/{v}` |
| `META#schema` | `schema_version` | The schema version of every item. Only `migrate` changes it |
| `META#updating` | (key only) | Present only while Updating: the API refuses Editors' writes |

## Images bucket

`plateful-<stack>-images-<account id>`, private, served by CloudFront at `/images/*`.

| Key | Content |
| --- | --- |
| `images/<id>.webp` | The photo, upright, at most 1600 px on its long side, WebP quality 80 |
| `images/<id>-card.webp` | The card-size copy, 400 px wide |

`<id>` is the first 32 hex characters of the SHA-256 of the bytes as fetched. Both objects have
`Cache-Control: public, max-age=31536000, immutable` and never change. Stored photos are never deleted.

## Backup bucket

`plateful-<stack>-backup-<account id>`, private. See [Backups and restore](../operate/backups-and-restore.md).

| Key | Written | Kept |
| --- | --- | --- |
| `snapshots/nightly/<YYYY-MM-DDTHHMMSSZ>.jsonl.gz` | Each night at 10:00 UTC | 30 days |
| `snapshots/pre-release/<…>.jsonl.gz` | Before each prod deploy | 30 days |
| `snapshots/monthly/<…>.jsonl.gz` | A copy of the first nightly of each UTC month | 365 days |
| `images/<id>.webp`, `images/<id>-card.webp` | Copied from the images bucket after each snapshot, only those missing | Never expire |

A Backup Snapshot is gzipped JSON Lines:

| Line | Content |
| --- | --- |
| 1 | Header: `{"format": "plateful-backup", "version": 1, "schema_version", "table", "kind", "taken_at"}` |
| 2 onwards | One item each, exactly as DynamoDB's low-level client returns it (`{"PK": {"S": …}, …}`), so sets and numbers load unchanged into another table |

`backup pull` saves each key under the folder you name (`--to`), so a local copy has the same layout.

## On each device

The PWA keeps these on the device, never on the server (see [Frontend](../develop/frontend.md#state-and-stores)):

| Store | Key | Holds |
| --- | --- | --- |
| Cache API | `plateful-data`, `plateful-cards`, `plateful-photos` | Versioned reads and photos, under their paths |
| `localStorage` | `plateful.role` | The last known role and email |
| `localStorage` | `plateful.weeks` | Week Plans last read, by Monday |
| `localStorage` | `plateful.queue` | Queued Changes |
| `localStorage` | `plateful.fridge` | The Fridge's Canonical Ingredient ids |
| `localStorage` | `plateful.ticks.<recipe id>` | Step ticks |
| `localStorage` | `plateful.photos` | The full-size photo cache's index |
| `localStorage` | `plateful.cacheSchema` | The schema version that wrote the Cache API caches |
| `localStorage` | `plateful.cookingTextSize` | Cooking mode's text size |
| `sessionStorage` | `plateful.reloadedForSchema` | One schema reload per version, without a service worker |

## Related

- [API reference](api.md)
- [Backend](../develop/backend.md)
- [Facts and how changes propagate](../concepts/facts-and-propagation.md)
