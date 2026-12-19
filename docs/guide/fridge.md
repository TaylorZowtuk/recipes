# Fridge

The **Fridge** tab finds recipes you can cook with what you have. Add the ingredients you have, and
the tab lists the Ready recipes that use them, the closest first, with what is missing and what you
can swap.

Anyone can use the Fridge: Editors and Visitors, online and offline. It reads only the Collection
on your device, and it saves nothing to the server.

For how the ranking works, see [Fridge matching](../concepts/fridge-matching.md).

## Before you start

- Open the **Fridge** tab in the tab bar (or the rail on a wide screen).

![The empty Fridge tab, with the search field and the hint called out](../images/guide/fridge-empty.png){ width="320" }

| # | Part | What it does |
| --- | --- | --- |
| 1 | **Add what you have** | Searches the ingredients to add. |
| 2 | Hint | *Add what you have, and the recipes you can cook with it show here.* |

## Add what you have

1. Type part of an ingredient's name in **Add what you have** (1), for example `onion`.
2. Up to six suggestions show as chips.

    ![The Fridge search with onion typed and two suggestions: + green onion and + onion](../images/guide/fridge-suggestions.png){ width="320" }

3. Select the chip of the ingredient you have, for example **+ onion** (2).

**Result:** the ingredient goes into your Fridge as a chip, the search clears, and the recipe list
updates at once. Do the steps again for each ingredient.

| What the search finds | Example |
| --- | --- |
| Canonical Ingredients whose name contains the text | `oats` finds **rolled oats**. |
| Canonical Ingredients with a wording that contains the text | `garlic cloves` finds **garlic**, from the Wording Cache. |

Name matches show first, then wording matches, each in alphabetical order. The search offers only
Canonical Ingredients, never free text and never a family (such as "cheese").

| Message under the search | Meaning |
| --- | --- |
| **No Canonical Ingredient matches "**…**".** | No ingredient name or wording has that text. Try a shorter or more general word. |
| *name* **is already in your Fridge.** | Every match is already in the Fridge. |

## Read the results

![The Fridge with seven ingredients, the Clear button, the result count, the Nothing missing group with a swap, and the folded Missing 3+ group called out](../images/guide/fridge-filled.png){ width="320" }

| # | Part | What it does |
| --- | --- | --- |
| 1 | Ingredient chip with **×** | Removes that ingredient from the Fridge. |
| 2 | **Clear** | Removes every ingredient from the Fridge at once. There is no Undo. |
| 3 | Result count | For example **3 recipes use what's in your Fridge**. |
| 4 | Group heading | **Nothing missing**, **Missing 1**, **Missing 2** or **Missing 3+**. |
| 5 | Swap note | **Have** *what you have* **for** *what the recipe asks for*: a Confirmed Substitution covers that ingredient. |
| 6 | **Show N recipes** | Opens the folded **Missing 3+** group. |

Each recipe shows as a Card. Select a Card to open the recipe. Under the Card:

![The Missing 2 group: Lemon Herb Roast Chicken, missing salt and 2 tbsp olive oil](../images/guide/fridge-missing.png){ width="320" }

| Note | Meaning |
| --- | --- |
| **Missing:** *names* (1) | The ingredients you do not have. A line with no Canonical Ingredient shows as written, for example **2 tbsp olive oil**, and always counts as missing. |
| **Have** *X* **for** *Y* | You can use X in place of Y. |

### Which recipes show

| Rule | Effect |
| --- | --- |
| Only Ready recipes | A Pending or Awaiting Review recipe never shows. |
| Only recipes that use at least one Fridge ingredient | A recipe made only of Pantry Staples does not fill the list. |
| Fewest missing first, then most matches, then fewest swaps, then title | The best fits lead. |
| No filters | Use the [Recipes tab](collection.md) for Tags and Difficulty. |

If the Fridge has ingredients but no recipe uses them, the result count says **No Ready recipe uses
what's in your Fridge.**

## Swaps (Confirmed Substitutions)

A recipe line can have Substitutions. The Fridge uses only **Confirmed** ones: the household said
that the swap works.

| You have | The recipe asks for | Result |
| --- | --- | --- |
| The same Canonical Ingredient | milk | Match. |
| A Confirmed substitute of it (for example plain yogurt for milk in Overnight Oats) | milk | Match, and a swap note **Have plain yogurt for milk**. |
| A Confirmed substitute that is a Pantry Staple | butter, with olive oil as substitute | Not missing, and a swap note, also when olive oil is not in the Fridge. It is not a match. |
| Another ingredient of the same family (chicken breast) | chicken thigh | Missing. Families never count. |
| A substitute that is not Confirmed | — | Missing. |

To add or confirm a Substitution, an Editor edits the recipe line. See
[Edit a recipe](edit-a-recipe.md).

## Pantry Staples

The Fridge assumes that you always have your Pantry Staples.

| Situation | Effect |
| --- | --- |
| A recipe needs a Pantry Staple | It is never missing, and it is not a match. |
| You add a Pantry Staple to the Fridge | It has no effect on the results. |
| An Editor makes an ingredient a Pantry Staple | The ranking changes at once on that phone, and on the other phones at their next sync, for every recipe. |

Editors set Pantry Staples in [Kitchen settings](kitchen-settings.md) or from the
[Grocery List](grocery-list.md#item-actions).

## Where the Fridge is kept

| Question | Answer |
| --- | --- |
| Where is it saved? | On this device, in this browser only. |
| Does the other phone see it? | No. Each phone, and each browser, has its own Fridge. It never goes to the server. |
| How long does it stay? | Until you remove the ingredients or select **Clear**. A reload or a restart keeps it. Clearing the browser's site data removes it. |
| Does it work offline? | Yes. It needs only the Collection on the device. |
| Can a Visitor use it? | Yes, the same as an Editor. |
| Does sign-out clear it? | No. |

## Related

- [Fridge matching](../concepts/fridge-matching.md)
- [Grocery List](grocery-list.md)
- [Kitchen settings](kitchen-settings.md)
