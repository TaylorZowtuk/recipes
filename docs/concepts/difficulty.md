# Difficulty

Difficulty says how hard a recipe is. Plateful rates it in three parts, because a recipe can be easy
to cook but hard to clean up. This page explains the parts, where a Difficulty comes from, and how
the app uses it.

## The three meters

![The Difficulty meters of Sesame Noodles, with four callouts](../images/concepts/difficulty-meters.png){ width="400" }

| # | Meter | Rates | Scale |
| --- | --- | --- | --- |
| 1 | **Prep** | The work before cooking: chopping, measuring, mixing. | 1 (easy) to 3 (hard) |
| 2 | **Cook** | The cooking itself: heat, timing, attention. | 1 to 3 |
| 3 | **Cleanup** | The pots, pans and mess after. | 1 to 3 |
| 4 | **Total N/9** | Total Difficulty: Prep + Cook + Cleanup. | 3 to 9 |

Each meter shows three dots, filled up to its rating. Screen readers hear one sentence, for example
"Difficulty: Prep 2 of 3, Cook 2 of 3, Cleanup 2 of 3, total 6 of 9".

Difficulty is separate from the Stated Time. A slow stew can be easy, and a quick stir-fry can be hard.

## Where a Difficulty comes from

A recipe can have two Difficulties at once: the household's own, and enrichment's suggestion.

| Source | Who sets it | How |
| --- | --- | --- |
| The household's Difficulty | An Editor | In **Edit** (see [Edit a recipe](../guide/edit-a-recipe.md)) or when adding a recipe (see [Add a recipe](../guide/add-a-recipe.md)). Rate all three parts, or none. **Clear Difficulty** removes it. |
| Suggested Difficulty | Enrichment | Enrichment reads the steps and Stated Times and rates each part 1–3. It is a Fact, unconfirmed until an Editor confirms it. A Pending recipe has none yet. |

The app shows one Difficulty, chosen like this:

```mermaid
flowchart TD
    A{"Has the household's Difficulty?"} -- Yes --> H["Show it"]
    A -- No --> B{"Has a Suggested Difficulty?"}
    B -- No --> N["Show no Difficulty"]
    B -- Yes --> C{"Confirmed by an Editor?"}
    C -- Yes --> HC["Show it as the recipe's Difficulty"]
    C -- No --> S["Show it, marked Suggested"]
```

The household's Difficulty always wins. Enrichment never changes it.

![Tomato Lentil Soup with a Suggested Difficulty](../images/concepts/difficulty-suggested.png){ width="320" }

**Suggested** (1) beside the total tells you that the Difficulty is enrichment's guess.

## Confirm or change a Suggested Difficulty

!!! info "Editors only"

An Editor sees the suggestion as a Review Item on the recipe's **About** tab.

![The Suggested Difficulty Review Item on the About tab](../images/concepts/difficulty-review.png){ width="320" }

| # | Control | What it does |
| --- | --- | --- |
| 1 | **Suggested Difficulty** Review Item | Opens its sheet, with the suggestion and enrichment's confidence. From the sheet, confirm it or edit it. |
| 2 | Review bar | **Confirm 1 on this tab** confirms every unchecked item on the tab, the suggestion included. |

| Choice | What it does | When to use it | What it changes elsewhere |
| --- | --- | --- | --- |
| Confirm the suggestion | Makes the suggestion the recipe's Difficulty. **Suggested** goes away. | The suggestion is right. | The Card and the header drop **Suggested**. The Review Item is done, so Needs Review counts one less. Re-enrichment keeps it. |
| Edit the suggestion in its sheet | Sets the household's Difficulty to your ratings. | The suggestion is wrong. | As for confirm. It also settles any open Enrichment Issue on the suggestion. |
| Set a Difficulty in **Edit** | Sets the household's Difficulty. | At any time, with or without a suggestion. | The suggestion's Review Item goes away. |
| **Clear Difficulty** in **Edit** | Removes the household's Difficulty. | The rating no longer fits and you want none. | If there is a suggestion, it shows again (marked **Suggested** unless it was Confirmed). |

A Difficulty belongs to the recipe, not to a version. Our Version and the Original show the same one.

## Where Difficulty shows

| Place | What shows | Suggested marked? |
| --- | --- | --- |
| Card on the **Recipes** tab | The three meters and the total | Yes |
| Recipe header | The three meters and the total | Yes |
| **About** tab, for an Editor | **Suggested Difficulty** Review Item, when the recipe has no household Difficulty | Yes |
| Review Item sheet | The suggestion and its confidence | Yes |
| **Edit** form | **Difficulty**: **Prep**, **Cook**, **Cleanup**, each **1**, **2** or **3** | — |

A recipe with no Difficulty shows no meters.

## How the filters use Difficulty

The **Filters** sheet on the **Recipes** tab has two Difficulty filters. See
[Browse the Collection](../guide/collection.md).

![The Filters sheet with the Difficulty filters](../images/concepts/difficulty-filters.png){ width="320" }

| # | Filter | Options | Keeps a recipe when |
| --- | --- | --- | --- |
| 1 | **Total Difficulty at most** | **Any**, **4**, **5**, **6**, **7** | Its Total Difficulty is at most the number. |
| 2 | **Easy** (**Rated 1 of 3**) | **Prep**, **Cook**, **Cleanup**, each on or off | Each part you turned on is rated 1. |

| Fact | Detail |
| --- | --- |
| Which Difficulty the filters use | The one the Card shows: the household's, or else the suggestion, Confirmed or not. |
| A recipe with no Difficulty | Drops out while any Difficulty filter is set. |
| Several filters | A recipe must pass all of them. |

For example, **Total Difficulty at most 5** with **Easy Cleanup** keeps, among others, Overnight Oats
(1+1+1 = 3, Cleanup 1) and Tomato Lentil Soup (suggested 2+1+1 = 4, Cleanup 1). It drops Sesame
Noodles (total 6) and Lemon Herb Roast Chicken (total 5, but Cleanup 2).

## Related

- [Read a recipe](../guide/recipe-view.md)
- [Review enrichment](../guide/review-enrichment.md)
- [Browse the Collection](../guide/collection.md)
- [Facts and how changes propagate](facts-and-propagation.md)
