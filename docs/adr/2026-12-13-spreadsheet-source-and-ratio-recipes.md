# The bulk import reads a spreadsheet Source's blends from its CSV export, each a Ratio Recipe with its ratio fields on the Original

The household keeps its spice blends in one Google Sheet. The bulk import now ingests a `spreadsheet` row of the sources file as well as a `website` one: each blend in the sheet becomes a recipe, saved through `POST /api/recipes` as the bulk import. This adds to the [bulk import ADR](2026-11-25-bulk-import.md), which skipped every kind but `website`, and moves `ratio_basis` from the [recipe data model ADR](2026-09-29-recipe-data-model.md)'s per-recipe facts onto the Original. Everything else in them stands.

## Fetching the sheet

A `spreadsheet` row's `location` is the sheet's link as the household pastes it, such as `https://docs.google.com/spreadsheets/d/<id>/edit?usp=sharing`, with `#gid=<n>` when it names a tab. The CLI takes `sheet_id` from the `/d/<id>/` path and fetches `https://docs.google.com/spreadsheets/d/<id>/export?format=csv` (plus `&gid=<n>`) with a plain GET, naming itself with ingest's user agent and sending no token. That needs the sheet shared as anyone with the link can view. A sheet that isn't answers a 401 or 403, or a sign-in page, and the row fails with that reason. A location that isn't a Google Sheets link fails too.

## Which blocks are blends

The export is one tab laid out as a grid of blocks. A block is a run of filled cells down one column: a blend's name, then its lines, ending at the first blank cell. Blocks sit side by side and are stacked down the sheet, so a block can start in any row. The rule:

- A block is a blend when it has a name and at least one line, and every line starts with an amount: `2`, `1.5`, `.5`, `1 1/4` or `1/2`.
- Any other block, such as a note at the top of the sheet, is left out, and the CLI says how many were.
- A blend's lines are its Original's ingredient lines as written (each cell stripped of surrounding spaces), in order, with no steps. Its title and `entry_name` are its name cell, and its extractor is `spreadsheet`.
- A second blend whose name an earlier one in the sheet has fails, and never replaces the first.
- A blend that can't be saved as written, such as one with an amount that divides by zero, measures that total nothing, or a line too long to store, fails alone with why, and the other blends go on.

Each blend is saved with the Source `{kind: spreadsheet, url: <location as given>, sheet_id, entry_name, captured_at}`. The Source Guard keys it `<sheet_id>/<entry_name>`, as the data model ADR says, so a re-run skips every blend already saved: a 201 is ingested, a 409 skipped, and anything else fails that blend alone.

Only the service token, which the bulk import CLI sends, may save a spreadsheet Source; `POST /api/recipes` answers anyone else 403. A spreadsheet Source's `url` can be any link, so an editor could otherwise save a website already in the Collection under a sheet's key, past the website Source Guard, or claim a blend's key before the bulk import reaches it.

## Ratio fields are on the Original

An Original gains `amounts` (`absolute` or `ratio`, `absolute` by default), `ratio_basis` (`volume` or `mass`) and an optional `default_batch`, a Batch Size `{quantity, unit}`. A Ratio Recipe, and only one, has a `ratio_basis`; only a Ratio Recipe has a `default_batch`, in a unit of its basis's kind. These are captured from the Source, not enriched, so they belong on the Original rather than among the facts, and an editor never confirms them. The data model ADR listed `ratio_basis` as a per-recipe fact; this replaces that.

An Original stored before this has none of the fields and loads as `absolute`. Like the [Favorite Sites ADR](2026-11-03-favorite-site-matching-and-startup-creation.md)'s optional card field, they arrive without a schema version bump or a migration: they are optional, defaulted, and change nothing an existing recipe means.

## The default batch comes from a measured blend

Most blends are in parts (`2 parts garlic powder`, `1 part cumin`, or `.125 cardamom`, the part implied), and have no `default_batch`. Some are measured, every line with a volume measure (`1 Tbsp paprika`, `1 1/4 tsp salt`, `1 T onion powder`, `1 t garlic powder`, where `T` is a tablespoon and `t` a teaspoon). Such a blend's `default_batch` is the total of its measures in tsp, a tbsp being 3 tsp and a cup 48. A blend whose every line is weighed (`1 oz`, `250 g`) is by mass, with its total in g as its `default_batch`; any other blend is by volume. A line's measure is a mass or a volume as the ingredient parser's vocabulary (`models.unit_kind`) says, so a blend in mL, L, mg, kg or pounds is measured too, and pint converts each to tsp or g; a total is rounded to 3 decimal places, which drops pint's float noise. `T` and `t` are the one place case matters.

## What this leaves to the Batch Size ticket

Settled in [Ratio Recipe Batch Size](2026-12-16-ratio-recipe-batch-size.md).

How a Ratio Recipe's parts become amounts (on the Week Plan, on the Grocery List and in the recipe view) is left to the Batch Size work.

## Considered options

- **A manually downloaded CSV file in the sources file's place:** rejected. Fetching the export keeps one sources file for every kind, and a re-run reads the sheet as it is now. It costs link sharing on the sheet.
- **`ratio_basis` as a per-recipe fact:** rejected. The sheet says it, nothing infers it, and a fact would ask an editor to confirm what the Source already states.
- **Overwriting a blend with a later blend of the same name:** rejected. Which one the household meant is theirs to settle in the sheet.
