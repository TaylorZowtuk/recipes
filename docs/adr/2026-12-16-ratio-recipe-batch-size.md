# A Batch Size turns a Ratio Recipe's parts into amounts as batch × part ÷ Σparts, and a Week Plan entry carries one

A Ratio Recipe's lines are relative parts, so it has no amounts until a Batch Size is chosen. This settles how parts become amounts, which blends have a Batch Size, where one is chosen and how a Week Plan entry stores it. It fills in what the [spreadsheet Source and Ratio Recipes ADR](2026-12-13-spreadsheet-source-and-ratio-recipes.md) left to the Batch Size work, and departs from the [Grocery List aggregation ADR](2026-09-29-grocery-list-aggregation.md) in one place: an entry of a Ratio Recipe may lack a Batch Size. Everything else in the [recipe data model ADR](2026-09-29-recipe-data-model.md) stands, including its `{kind: "batch", quantity, unit}` amount.

## Parts become amounts

A line's amount is `batch × part ÷ Σparts`, in the kind its `ratio_basis` names, where Σparts is the sum of every counted line's part.

- A line without a quantity ("to taste") is left out of Σparts and shown as written.
- A range's part counts at its midpoint in Σparts, and its amount stays a range: `batch × low ÷ Σparts` to `batch × high ÷ Σparts`.
- A swap (a Confirmed substitution, chosen on the device) multiplies its line's part by the substitute's ratio, but Σparts stays the sum before any swap. The other lines keep their amounts, and the total may come to less than the Batch Size.

## Which blends have a Batch Size

The effective lines decide, as the domain core on the phone reads them with their parses:

- **A parts blend**: every line with a quantity is in parts, its unit `part`, `parts` or none (`2 parts garlic powder`, `.125 cardamom`).
- **A measured blend**: every line with a quantity is measured in the basis's kind, and a part is its amount in ml or g (`1 Tbsp paprika`, `1 tsp salt`).
- **A mixed blend**, whose lines mix measures and bare numbers, has no Batch Size. It is planned by scale, like an ordinary recipe, and its lines go to the Grocery List unscaled.

## Batch units

A Batch Size is in one of the units for its basis: by volume `tsp`, `tbsp`, `cup`, `ml` or `l`; by mass `g`, `kg`, `oz` or `lb`. The API's `BatchAmount.unit` is that list, so the generated client has it as a union.

## Week Plan entries

An entry's `amount` is `{kind: "scale", factor}` or `{kind: "batch", quantity, unit}`, `quantity` above 0. `PATCH /api/weeks/{monday}` checks it against the recipe, on a placement and on `set_amount`:

- An ordinary recipe takes only a scale; a batch is refused with 422.
- A Ratio Recipe takes a batch in a unit of its basis's kind (another kind is refused with 422), or a scale, which is how a mixed blend is planned. The client decides which a blend gets from its lines; the API doesn't.
- A placement with no amount starts a Ratio Recipe at its `default_batch`, in a listed unit (one in another unit is converted to tsp or g, to 3 places), and anything else at scale 1.
- An entry whose recipe has been deleted takes only a scale.

## Opening a recipe

A recipe opened from a Week Plan day starts at the entry's Batch Size, passed in the URL as `?batch=<quantity> <unit>`. Opened any other way, it starts at its `default_batch`, or else with no batch chosen, showing parts until one is.

## Schema version 2

Nothing stored changes, but a client built for version 1 reads every entry's amount as a scale. `SCHEMA_VERSION` goes to 2 with an identity step in `migrate.UPGRADES`, so such a client reloads before it meets a batch entry.

## Considered options

- **Σparts after the swap:** rejected. One swap would change every other line's amount and leave the cook short of what the Grocery List bought.
- **The ratio facts on the card:** rejected. The phone has every recipe cached, and which blends have a Batch Size depends on the effective lines, which the card doesn't hold.
- **The API deciding which blends have a Batch Size:** rejected. It depends on Our Version's effective lines and on the parses, which the domain core on the phone already reads; deciding it in one place keeps the two from drifting apart.
- **Asking for a Batch Size for every Ratio Recipe**, as the Grocery List ADR had it: rejected. A mixed blend has no total to divide, so it is planned by scale.
