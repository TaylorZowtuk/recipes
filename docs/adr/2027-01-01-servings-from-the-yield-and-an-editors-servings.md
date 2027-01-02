# Servings are read from the yield's wording, a Schema Migration fills them in on stored recipes, and an editor's value is used in their place

Supersedes in part the [recipe data model ADR](2026-09-29-recipe-data-model.md), which lists `servings` as an enriched per-recipe fact, and whose Original is immutable. Servings aren't a fact: the Original's are in its `yield`, read by code, and an editor's are a field on the recipe. One Schema Migration also adds to Originals already stored. Everything else there stands, and so does [no manual re-ingest](2026-12-17-no-manual-re-ingest.md): nothing is fetched from a Source again.

Ingest read servings only when a yield was a bare number. "6 servings" and "Serves 6" were stored with no servings, so those recipes showed no Nutrition per serving, and neither enrichment nor an editor could fill them in (TaylorZowtuk/recipes#220).

## Decision

### The yield's text gives the Original's servings

- A bare number or range, or a number or range beside "serves" or "servings", gives servings, in any letter case: "6", "4 to 6", "Serves 6", "6 Servings (5 cups of sauce)". Any other wording ("24 cookies", "5 cups") gives none, and so do a serving's definition ("1 serving = 2 cookies") and zero.
- **A range gives its exact middle:** "4 to 6 servings" is 5 and "4-5 servings" is 4.5. So `yield.servings` may be fractional.
- From a list of yields, ingest takes the first entry that isn't just a number, or the first entry if all are: `["4", "4 to 6"]` is "4 to 6", with 5 servings.
- The yield's text is stored and shown as written.
- The ingest fallback's prompt asks the model for the same: the middle of a range, and none when the text is about something else.

### An editor's servings are a field on the recipe

- `servings` on the recipe is a whole number from 1 to 1000, or null. The `set_servings` edit sets it, and null clears it.
- It is never written to the Original. While it is set, Nutrition per serving divides by it instead of the Original's servings, whether the Original or Our Version is shown. Clearing it goes back to the Original's.
- The Edit recipe screen shows the field, except on a Ratio Recipe, which has no Nutrition per serving. While it is empty, a hint says which servings the Original gives.

### A Schema Migration fills in stored recipes

- Schema version 3's upgrade step rereads the stored yield text of each recipe whose Original has one but no servings, and fills in the number.
- It fetches nothing, and leaves the yield's text and any servings already stored as they are.
- It uses the same parser as ingest, `servings_in` in `servings.py`.

## Why

- **The Original still holds only what its Source said.** The migration adds a reading of text that was already captured. An editor's number is the household's own, so it stays out of the Original, as Difficulty and Tags do.
- **The exact middle matches the rest of the estimate,** which takes the middle of an ingredient line's range. Rounding 4.5 would move every number in the estimate by about a tenth.
- **The schema version has to move.** Phones and CloudFront cache a recipe by its version and schema version. The migration doesn't change a recipe's version, so the new schema version is what makes them read the new servings. The type of `yield.servings` also changes, from a whole number to any number.

## Consequences

- **Between `make migrate` and the new API going live, the old API can't read a recipe given fractional servings such as 4.5.** Its model takes only a whole number. Until the deploy finishes, these return 500:
  - a read of that recipe that neither the phone nor CloudFront has cached;
  - the FDC food picker when it is asked for a Canonical Ingredient's default food (`GET /api/fdc/foods` with `canonical`), because that reads every recipe. One such recipe is enough.

  A failed deploy prolongs this until a later deploy puts the new API live. `make migrate-end` alone doesn't fix it. As in any migration, the old API also refuses to cold-start once `META#schema` has moved. Whole servings read fine, and the Collection is built from Cards, so it isn't affected.
- **A later change to the parser also changes what an old Backup Snapshot gains.** The upgrade chain is kept forever, and its step from version 2 to 3 calls the parser as it is when the restore runs. A recipe restored from a snapshot at version 2 can then get different servings from those this migration gave it.
- A later change to the parser doesn't reach recipes already at version 3. That would need another migration, or an editor.
- Servings already stored from a list of yields stay, even when wrong: `["24", "24 cookies"]` was stored as "24" with 24 servings, and the rest of the list wasn't kept. An editor can set the right number.
- A list whose first entry that isn't just a number has other wording, such as `["6", "6 people"]`, gave 6 servings before and now gives none. An editor can set them.

## Considered options

- **Write the editor's servings into the Original:** rejected. The Original would no longer show what the Source gave, and clearing the field would have nothing to go back to.
- **Keep the editor's servings in Our Version:** rejected. Our Version changes ingredients and steps, and the servings apply to the Original's view too.
- **Round a range's middle to a whole number:** rejected. It would avoid the failed reads during this one deploy, at the cost of a less exact estimate for good.
- **Freeze a copy of the parser in the upgrade step:** rejected. An old snapshot would always gain the same servings, but the rules would be kept twice, and a restored recipe would miss later fixes.
- **Ingest each Source again:** rejected, as in [no manual re-ingest](2026-12-17-no-manual-re-ingest.md). The stored text is enough.
