# Facts and how changes propagate

This page explains what each Editor choice in review and in Our Version changes, and where the
change goes: this line, other lines in the recipe, other recipes, future recipes, the Grocery List,
the Fridge, nutrition and Needs Review. For the steps in the app, see
[Review enrichment](../guide/review-enrichment.md) and [Our Version](../guide/our-version.md).

## The parts

| Part | What it is | Where it lives |
| --- | --- | --- |
| [Fact](../reference/glossary.md) | One piece of enrichment on one line, step or recipe: a parse, a match, a conversion, substitutions, segments, uses, a Suggested Difficulty. | In the recipe, beside the Original. Our Version has its own facts for the lines and steps it edits or adds. |
| Parse | A line's amount, unit, name and preparation. | The line's facts. |
| Match | The line's [Canonical Ingredient](../reference/glossary.md), its FDC food and its FDC portion. | The line's facts. **The FDC food belongs to the line, not to the Canonical Ingredient.** |
| Conversion | The numbers that the FDC food and portion give: a density or grams per count, and nutrients per 100 g. | The line's facts, copied from the FDC Snapshot. |
| Canonical Ingredient | What you buy: one name, a family, a Store Category, and whether it is a Pantry Staple. | The Collection, shared by every recipe. |
| Wording | A line's parsed **name**, in lowercase with spacing tidied and outer punctuation and symbols removed: "Butter.", "▢ butter" and "butter" are the wording *butter*. The preparation is not part of it. | — |
| [Wording Cache](../reference/glossary.md) | Which Canonical Ingredient each wording means, unconfirmed or Confirmed. | The Collection, shared. |

Two lines share a wording only when their names are the same. In the seeded Collection, Garlic Butter
Green Beans has "3 cloves garlic, minced" (wording *garlic*) and the roast chicken's Our Version has
"4 garlic cloves, smashed" (wording *garlic cloves*). These are two wordings, so a choice on one
never reaches the other.

## The two kinds of change

| | Confirm (**Confirm**, **Accept correction**, **Confirm N on this tab**) | Correct (**Edit** and **Save**, or an Our Version line) |
| --- | --- | --- |
| Says | "This is right." | "This is what it should be." |
| Facts | Marked Confirmed. They keep enrichment's provenance and confidence. | The parse is rewritten with your values: provenance `editor`, confidence 1, Confirmed. A match and conversion that you did not change keep their provenance, and are Confirmed. A new pick is yours. |
| Other lines and recipes | Never change. | Change when you pick a new Canonical Ingredient, FDC food or portion. |
| Wording Cache | Confirms the line's wording for its Canonical Ingredient, unless an Editor already confirmed that wording. | The same if nothing new is picked. A new pick *overwrites* the wording, even a Confirmed one. |
| Undo | **Undo** on the toast reverses the Confirm Batch (but not the wording). | No Undo. Edit again. |

## What each choice changes

Each row is one choice. Read across to see where it goes.

**Key:** ✔ changes, — does not change. "Same wording" means lines in the Collection whose parsed name
has the same wording, in the Original and in Our Version.

| Choice | This line | Same wording, this recipe | Same wording, other recipes | Future ingests | Grocery List | Fridge | Nutrition | Needs Review | Confirmed? | Re-enrichment can change it? | Undo |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Confirm a line as suggested | ✔ facts Confirmed | — | — | ✔ wording Confirmed: only this Canonical Ingredient is offered | ✔ if the recipe becomes Ready | ✔ if the recipe becomes Ready | ✔ the line gets a weight if its conversion's confidence is at least 0.8 | ✔ one item fewer | Yes | No | **Undo** (wording stays) |
| Accept a new Canonical Ingredient (as suggested) | ✔ | — | — (but the **new** label goes everywhere) | ✔ the Canonical Ingredient and the wording are Confirmed | ✔ if Ready | ✔ if Ready | as above | ✔ | Yes | No | **Undo** (the Canonical Ingredient is unconfirmed again, unless another batch confirmed it) |
| Edit the parse only (amount, unit, preparation), keep the Canonical Ingredient and food | ✔ | — | — | ✔ wording Confirmed if it was not | ✔ amounts | — | ✔ | ✔ | Yes | No | Edit again |
| Pick another existing Canonical Ingredient | ✔ | ✔ | ✔ | ✔ wording overwritten | ✔ the lines move to that Grocery Item | ✔ the lines need that Canonical Ingredient | ✔ for lines that take the food | ✔ items can be flagged in other recipes | Yes for this line; other lines see [below](#who-takes-what) | No | Pick again |
| Create a new Canonical Ingredient | ✔ | ✔ | ✔ | ✔ | ✔ a new Grocery Item in its Store Category | ✔ | ✔ | ✔ | Yes | No | Pick another (the new one stays in the Collection) |
| Pick the current Canonical Ingredient again | ✔ | ✔ | ✔ only lines that do not have it yet, or have the same preparation | ✔ wording Confirmed | ✔ | ✔ | ✔ | ✔ | Yes | No | Pick again |
| Change the line's **Name** (a new wording) | ✔ | ✔ lines with the *new* wording | ✔ lines with the *new* wording | ✔ the new wording is Confirmed; the old wording is unchanged | ✔ | ✔ | ✔ | ✔ | Yes | No | Edit again |
| Pick an FDC food, keep the Canonical Ingredient | ✔ | ✔ same preparation; also, unconfirmed, unmatched lines and lines with another Canonical Ingredient (see [below](#who-takes-what)) | ✔ as for this recipe | ✔ wording Confirmed | amounts by weight | — | ✔ | ✔ | Yes | No | Pick again |
| Pick an FDC portion, keep the food | ✔ | ✔ as for an FDC food | ✔ as for an FDC food | ✔ | amounts by weight | — | ✔ | ✔ portion issues | Yes | No | Pick again |
| **Keep the written unit** / **Convert to a weight** | ✔ | — | — | — | ✔ how the amount shows | — | — (a kept line keeps its weight) | — | Yes | No | Choose the other option |
| Edit a substitute (ratio, note, FDC food, portion) or remove it | ✔ that substitute | — | — | — | — | ✔ the line's substitutes are now Confirmed | ✔ when cooked as a swap | ✔ | Yes | No | Edit again |
| Edit a step's Step Portions or timers | ✔ that step | — | — | — | — | — | — | ✔ can flag Our Version steps | Yes | No | Edit again |
| Confirm or set the Suggested Difficulty | the recipe | — | — | — | — | — | — | ✔ | Yes | No | **Undo** (confirm) or edit |
| Make a Canonical Ingredient a Pantry Staple | — (not a fact) | ✔ every line with it | ✔ every recipe, every wording | ✔ | ✔ left off, listed under **Pantry staples** | ✔ ignored as a need; as a Confirmed substitute it covers its need | — | — | Not a fact | No | Unmark it in Kitchen settings |
| Edit or add an Our Version line | ✔ the effective line | ✔ (the Original's lines too) when you pick something new | ✔ when you pick something new | ✔ when you pick something new | ✔ (the Grocery List uses Our Version) | ✔ | ✔ | ✔ steps that mention it can be flagged | Yes | No (re-enrichment never changes Our Version's facts) | **Restore**, then save |
| Edit or add an Our Version step | ✔ the effective step | — | — | — | — | — | — | ✔ after enrichment | Not until reviewed | No | **Restore**, then save |

## Who takes what

When you pick a new Canonical Ingredient, FDC food or portion, the API fixes the wording: the Wording
Cache records your Canonical Ingredient for the wording, Confirmed. Then each other line with that
wording, in this recipe and in every other, gets a share of your pick. What it gets depends on its
**preparation** and its **unit**.

```mermaid
flowchart TD
    A[A line with the same wording] --> B{Same preparation?}
    B -- Yes --> C[Takes the Canonical Ingredient and the FDC food, Confirmed]
    C --> D{A portion fits its unit?}
    D -- Yes --> E[Takes that portion: weight and nutrition]
    D -- No --> F[No portion, and an Enrichment Issue asking for one]
    B -- No --> G{Has a match?}
    G -- No --> H[Takes the Canonical Ingredient and the food, unconfirmed, and an issue asking for its food]
    G -- Yes --> I{Its Canonical Ingredient changes?}
    I -- Yes --> J[Takes the Canonical Ingredient, keeps its own food, unconfirmed, and an issue asking for its food]
    I -- No --> K[Left as it is]
```

| Line | Canonical Ingredient | FDC food | Portion | Confirmed? | Enrichment Issue |
| --- | --- | --- | --- | --- | --- |
| The line you edit | Yours | Yours | Yours | Yes | Its issues are resolved |
| Same preparation | Yours | Yours | Yours if it fits the line's unit, else the food's first that fits, else none | Yes | "…none of its portions fits …: pick a portion for it." when none fits |
| Other preparation, no match yet | Yours | Yours | One that fits, if any | No | "…may need another FDC food: pick one for it." |
| Other preparation, Canonical Ingredient changes | Yours | Its own (kept) | Its own | No (the match) | "…may need another FDC food: pick one for it." |
| Other preparation, same Canonical Ingredient | Unchanged | Unchanged | Unchanged | Unchanged | None |

How a portion "fits":

| Line's unit | A portion fits when … |
| --- | --- |
| A weight (g, oz) | Always: a weight needs no portion. |
| A volume (tsp, tbsp, cup) | The portion gives a density. Any volume portion works for every volume unit. |
| A count word (cloves, can) | The portion is counted in the same word, ignoring capitals and plurals. |
| No unit ("2 eggs") | The portion is a generic count (each, piece, unit, item) or a size (small, medium, large, extra large, jumbo). |
| No amount ("salt, to taste") | Always: no portion can give it a weight. |

Preparation is compared like a wording: lowercase, spacing collapsed, outer punctuation and symbols removed. No
preparation matches only no preparation. So "butter" and "butter, softened" are different
preparations: a pick on one does not give the other its food.

### Why the food follows the preparation

The Canonical Ingredient is what you buy. The FDC food is what is in the bowl. "3 cups cooked rice"
and "1 cup rice" are both bought as *rice*, so they share a Grocery Item. But cooked rice is about
205 kcal a cup and dry rice about 675 kcal a cup. The parser puts "cooked" in the preparation, so the
preparation decides who shares a food.

A line with no preparation always shares its food with every other line with the same wording and no
preparation. "3 sprigs thyme" (fresh) and "1/2 tsp thyme" (dried) share one food until you give one
of them a preparation ("dried") or a different wording ("dried thyme").

## Examples from the seeded Collection

### Accept butter in Garlic Butter Green Beans

The Green Beans line "2 tbsp butter" is flagged: enrichment corrected margarine to a new Canonical
Ingredient, *butter*. You select **Accept correction**.

| Where | What changes |
| --- | --- |
| This line | Parse, match and conversion Confirmed. The issue is resolved. Its conversion has a confidence of 0.8, so "2 tbsp butter" can now show as about 28 g and counts in nutrition. |
| *butter* | Confirmed. The **new** label goes from every line that uses it. |
| Wording *butter* | Confirmed for *butter*. |
| Other recipes | Nothing: no other seeded line says "butter". |
| The next recipe you add with "½ cup butter, softened" | Enrichment is offered only *butter* for it. The model cannot choose another or create one. |
| **Undo** | *butter* and the line are unconfirmed again and the issue reopens. The wording *butter* stays Confirmed. |

If you had selected **Edit** and created **New:** "salted butter" instead, *salted butter* would be
the line's Canonical Ingredient, the wording *butter* would point to *salted butter* for every line
in the Collection, and the next recipe with "butter" would be offered only *salted butter*. *butter*
would stay in the Collection, unconfirmed.

The edit sheet tells you this reach before you save:

![The Canonical Ingredient part of a line's edit sheet, with Keep butter, the butter choice and the reach note marked](../images/concepts/facts-and-propagation-reach.png)

| # | Control | What it does |
| --- | --- | --- |
| 1 | **Keep butter** | Keeps the line's current Canonical Ingredient. |
| 2 | **butter** | A Canonical Ingredient that matches the search. Select it to use it for this line. |
| 3 | Reach note | Says which lines take your pick: here, every line worded like this one, in every recipe. |

### Match the olive oil in Tomato Lentil Soup

Tomato Lentil Soup's "1 tbsp olive oil" and the roast chicken's "2 tbsp olive oil" are parsed but have
no Canonical Ingredient, so each is on the Grocery List under "Other", as written. The Collection has
an unused Canonical Ingredient *olive oil* that is a Pantry Staple.

You edit the soup's line, choose *olive oil*, pick the FDC food "Oil, olive, salad or cooking" and
the portion "1 tablespoon", and save.

| Where | What changes |
| --- | --- |
| The soup's line | Matched to *olive oil*, the food and portion, Confirmed. It now has a weight and counts in nutrition. |
| *olive oil* | Confirmed. |
| Wording *olive oil* | Confirmed for *olive oil*, overwriting whatever was there. |
| The roast chicken's "2 tbsp olive oil" | Same wording, same preparation (none), no match yet: it takes *olive oil*, the food and the tablespoon portion (a volume portion fits tbsp), Confirmed. The toast says "1 other recipe with the same wording changed too." |
| The roast chicken's Our Version | Our Version leaves the olive oil line unchanged, so it shows the Original's new facts. |
| Grocery List | Both lines leave "Other". *olive oil* is a Pantry Staple, so it goes under **Pantry staples** and is not bought, unless you add it back as an Extra. |
| Fridge | Pantry Staples are ignored as needs. |
| Nutrition | Both recipes' **Nutrition per serving** now include the oil. |

### Pick a portion for the green onions

Tomato Lentil Soup's "2 tbsp sliced green onions" and Sesame Noodles' "1-2 green onions, sliced"
have the same wording (*green onions*) and the same preparation (*sliced*). Both match *green onion*
with the food "Onions, young green, tops only", unconfirmed. The food's portions are "1 tbsp",
"1 stalk" and "1 cup chopped".

You edit the soup's line and pick the portion "1 cup chopped", and save.

| Where | What changes |
| --- | --- |
| The soup's line | Your portion, Confirmed. A volume portion gives a density, so 2 tbsp still has a weight. |
| The noodles' line | Same preparation, so it takes the food, Confirmed. Its unit is none, and none of the food's portions is a generic count or a size, so it gets no portion and an Enrichment Issue: "An editor picked Onions, young green, tops only for green onions, but none of its portions fits a count with no unit, so this line has no weight: pick a portion for it." |
| Sesame Noodles | Stays Ready, but now shows as flagged under Needs Review. **Confirm** does not settle the issue: only an edit that picks a portion does. |

### Lines in the same recipe

The roast chicken has "1 tsp kosher salt" in the Original and "½ tsp kosher salt" in Our Version.
They have the same wording and preparation. If you pick a new FDC food on the Our Version line, the
Original's line in the same recipe takes it too, and so does every other recipe's "kosher salt".

## The Wording Cache over time

```mermaid
stateDiagram-v2
    [*] --> Unconfirmed: Enrichment learns a wording
    Unconfirmed --> Unconfirmed: A later enrichment maps it elsewhere
    Unconfirmed --> Confirmed: An Editor confirms a line with it
    Unconfirmed --> Confirmed: An Editor picks a Canonical Ingredient, food or portion
    Confirmed --> Confirmed: An Editor picks again (overwrites)
```

| Wording state | What enrichment does with it |
| --- | --- |
| Not cached | The model chooses among candidates, or creates a new Canonical Ingredient. |
| Unconfirmed | The cached Canonical Ingredient is offered first, marked as the wording's earlier choice. The model checks it and may choose another. |
| Confirmed | It is the only candidate. The model cannot create a new one. Enrichment never replaces a Confirmed wording. Only an Editor's pick does. |

Undo of a Confirm Batch never unconfirms a wording.

## Re-enrichment

An operator can run enrichment again over recipes. It changes only the Original's facts.

| Fact | After re-enrichment |
| --- | --- |
| A Review Item with any Confirmed fact | Kept whole, with its open issues. |
| A Review Item with no Confirmed fact | Takes the new facts and issues. Its old open issues are dropped. |
| Our Version's own facts | Never change. |
| Our Version's unchanged steps | Checked again: see [Our Version and the Original](our-version-and-original.md#re-enrichment). |
| The recipe's Enrichment Status | Unchanged. |

So everything you confirm or correct survives re-enrichment.

## Where each screen reads the facts

| Screen | Reads |
| --- | --- |
| Recipe view, Cooking mode | The version that **Adjust** shows (Our Version by default). |
| Grocery List | Ready recipes only, always Our Version's effective lines. One Grocery Item per Canonical Ingredient; a line with none goes under "Other". See [Grocery aggregation](grocery-aggregation.md). |
| Fridge | Ready recipes only, the effective lines' Canonical Ingredients and their Confirmed substitutes. See [Fridge matching](fridge-matching.md). |
| Nutrition per serving | The version shown, with swaps. Only lines whose conversion is Confirmed with a confidence of at least 0.8. Divided by the Editor's servings if set, else the Original's. |
| Needs Review | Every Review Item, the Original's and Our Version's. |

## Related

- [Review enrichment](../guide/review-enrichment.md)
- [Our Version and the Original](our-version-and-original.md)
- [Amounts, scaling and units](amounts-scaling-and-units.md)
- ADRs: [wording cache](../adr/2026-10-28-wording-cache-learns-unconfirmed.md),
  [editing review facts](../adr/2026-11-11-editing-review-facts.md),
  [editors pick FDC foods](../adr/2026-11-11-editors-pick-fdc-foods.md),
  [food picks spread by preparation](../adr/2026-11-12-food-picks-spread-by-preparation.md),
  [the FDC food stays on the line](../adr/2026-11-13-fdc-food-stays-on-the-line.md)
