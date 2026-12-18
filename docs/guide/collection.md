# Browse the Collection

The **Recipes** tab shows the Collection: one Card for each recipe. This page tells you what each part of a
Card means, and how to find a recipe with the search field, the Tag chips and the Filters sheet.

## The Recipes tab

![The Recipes tab with the search field, Filters, the Tag chips, the count and a Card marked](../images/guide/collection-overview.png){ width="320" }

| # | Control | What it does |
| --- | --- | --- |
| 1 | Search field (**Search recipes**) | Shows only the recipes whose title contains the text. |
| 2 | **Filters** | Opens the Filters sheet. With filters set, it shows how many: **Filters · 2**. |
| 3 | Tag chips | One chip for each Tag in the Collection, in alphabetical order. The row scrolls sideways. |
| 4 | Count | How many recipes show, or why none show. |
| 5 | Card | One recipe. Select it to open the recipe. |

### Order

The Cards are always in alphabetical order of title. The order ignores capitals and accents. There is no other
sort order. Under the **Needs Review** chip, the order changes (see [Needs Review](#needs-review)).

### Updates

The Collection updates by itself when an Editor changes it on another device. The screen keeps the old
Cards until the new ones have loaded.

## Card anatomy

![One Card with its photo, title, site, time, Difficulty and Tags marked](../images/guide/collection-card.png){ width="240" }

| # | Part | What it shows | When it is missing |
| --- | --- | --- | --- |
| 1 | Preview Photo | The photo an Editor picked, cut to a circle around its Focal Point. | If the recipe has no photo, or the photo does not load, the Empty Plate shows: a plate with the first letter of the title. |
| 2 | Title | The recipe's title as captured from its Source. | Never. A long title stops after three lines with "…". |
| 3 | Site | The name of the website the recipe came from, as the page gives it, or else the website's host. | Recipes from other Sources (for example a spreadsheet). |
| – | Time (under the site) | One total time from the Stated Times: the stated total, or else prep plus cook. Examples: **45 min**, **1 hr 15 min**, **3 hr**. | If the Source gave no total, and not both prep and cook. |
| 4 | Difficulty | Three meters, **Prep**, **Cook** and **Cleanup**, each with 1 to 3 filled dots, and **Total** *n*/9. | If the recipe has no Difficulty and no Suggested Difficulty. |
| 5 | Tags | Up to four of the recipe's Tags. More Tags fold into one chip, for example **+2**. | If the recipe has no Tags. |

### Card states

Some Cards show more:

| Mark | Meaning | Who sees it |
| --- | --- | --- |
| Empty Plate (1) | The recipe has no Preview Photo. | Everyone |
| **Enrichment pending** (2) | The recipe is saved, but enrichment did not run yet. It is not on Grocery Lists and not in Fridge matching. See [Recipe lifecycle](../concepts/recipe-lifecycle.md). | Everyone |
| **Suggested** after the Total | The Difficulty is enrichment's guess, not an Editor's. An Editor confirms it in review. See [Difficulty](../concepts/difficulty.md). | Everyone |
| **+ Week** | Places the recipe on a day of this week. | Editors |
| **✓ Mon, Wed** (the days) | The recipe is on these days of this calendar week. Select it to change the days. | Editors |
| **Awaiting Review** and **M to check, incl. N flagged** | Review counts. | Editors, under the **Needs Review** chip only |

=== "Pending, no photo"

    ![A Card with the Empty Plate and the Enrichment pending badge](../images/guide/collection-card-states.png){ width="240" }

=== "Suggested Difficulty"

    ![A Card whose Difficulty is labelled Suggested](../images/guide/collection-card-suggested.png){ width="240" }

## Search by title

1. Select the search field.
2. Type a part of the title, for example `tofu`.

    **Result:** only the Cards whose title contains the text show.

| Rule | Example |
| --- | --- |
| Matches any part of the title | `lent` finds **Tomato Lentil Soup**. |
| Ignores capitals | `TOFU` finds **Sesame Noodles with Crispy Tofu**. |
| Ignores accents | `creme` finds a title with *crème*. |
| Ignores spaces before and after the text | ` oats ` finds **Overnight Oats**. |
| Searches the title only | Ingredients, Tags and sites are not searched. Use the Tag chips for Tags. |

To clear the search, delete the text, or select the clear button in the field.

## Filter by Tag

Select a Tag chip. The chip shows a tick, and only the recipes with that Tag stay. Select it again to remove it.

| Option | What it does | When to use it | What it changes elsewhere |
| --- | --- | --- | --- |
| One Tag chip | Shows the recipes with that Tag. | Find a kind of recipe, for example **weeknight**. | The **Filters** count goes up by one. The same Tag is selected in the Filters sheet. |
| Two or more Tag chips | Shows only the recipes that have **all** the selected Tags. | Narrow down, for example **weeknight** and **vegetarian**. | Each Tag adds one to the **Filters** count. |

Tags match without regard to capitals. Each Tag shows once, with the spelling it was first used with. An Editor
adds Tags to a recipe. See [Edit a recipe](edit-a-recipe.md).

## The Filters sheet

1. Select **Filters**.

    **Result:** the Filters sheet opens. Each change applies at once.

    ![The top of the Filters sheet with Tags, Total Difficulty at most and Easy marked](../images/guide/collection-filters.png){ width="320" }

    ![The bottom of the Filters sheet with Stated Time at most, Clear and Show 1 recipe marked](../images/guide/collection-filters-bottom.png){ width="320" }

2. Set the filters that you want.
3. Select **Show N recipes** (6) to close the sheet. You can also push `++escape++` or select a point outside the sheet.

| # | Control | What it does |
| --- | --- | --- |
| 1 | **Tags** | The same Tags as the chip row. Only shows if the Collection has Tags. |
| 2 | **Total Difficulty at most** | Keeps the recipes whose Total Difficulty is at most the value. |
| 3 | **Easy** (**Rated 1 of 3**) | Keeps the recipes rated 1 on each part you select. |
| 4 | **Stated Time at most** | Keeps the recipes whose total time is at most the value. |
| 5 | **Clear** | Removes every filter in the sheet, Tags included. The sheet stays open. |
| 6 | **Show N recipes** | Closes the sheet. It says how many recipes match, or **No recipes match**. |

### Filter options

| Filter | Options | What it does | When to use it | What it changes elsewhere |
| --- | --- | --- | --- | --- |
| **Total Difficulty at most** | **Any**, **4**, **5**, **6**, **7** | Keeps recipes with Prep + Cook + Cleanup at most the number. **Any** turns it off. | Find easy recipes overall. A Total of 3 is the easiest; 9 is the hardest. | Recipes without a Difficulty disappear while it is set. |
| **Easy** · **Prep** | On or off | Keeps recipes whose Prep is 1. | Little chopping or setup. | As above. |
| **Easy** · **Cook** | On or off | Keeps recipes whose Cook is 1. | Little attention at the stove. | As above. |
| **Easy** · **Cleanup** | On or off | Keeps recipes whose Cleanup is 1. | Few dishes to wash. | As above. |
| **Stated Time at most** | **Any**, **15 min**, **30 min**, **45 min**, **1 hr**, **2 hr** | Keeps recipes whose Card time is at most the value. **Any** turns it off. | Find quick recipes. | Recipes without a Card time disappear while it is set. |

### How filters combine

All filters apply together: a Card must pass every one.

```mermaid
flowchart LR
    A[All Cards] --> B[Has every selected Tag]
    B --> C[Total Difficulty and Easy parts]
    C --> D[Stated Time]
    D --> E[Title contains the search text]
    E --> F[Cards shown]
```

| Rule | Detail |
| --- | --- |
| Tags | A Card must have every selected Tag. |
| Difficulty filters | Use the Editor's Difficulty, or else the Suggested Difficulty. A Card with neither drops out while any Difficulty filter is set. |
| Time filter | Uses the time on the Card. A Card with no time drops out while the time filter is set. |
| Search | Applies on top of all the filters. |
| **Filters · N** | Counts one for each selected Tag and one for each other filter that is set. The search is not counted. |

![The Collection with a search, Filters · 1 and the weeknight chip, showing 1 recipe](../images/guide/collection-filters-active.png){ width="320" }

| # | Control | State |
| --- | --- | --- |
| 1 | Search field | `tofu` |
| 2 | **Filters · 1** | One filter is set: the **weeknight** Tag. |
| 3 | **weeknight** | Selected. |
| 4 | Count | **1 recipe** |

!!! note
    Search, Tags and filters reset when you leave the **Recipes** tab, for example when you open a recipe and
    come back.

## Empty results and other messages

| Message in the count line | Cause | What to do |
| --- | --- | --- |
| **Loading the Collection…** | The first load is not done. | Wait. |
| **N recipes**, **1 recipe** | Normal. | |
| **No recipes match “*text*”.** | No title contains the search text. | Change the search text. |
| **No recipes match these filters.** | No recipe passes the filters. | Open **Filters** and select **Clear**, or remove a Tag chip. |
| **No recipes match “*text*” and these filters.** | Search and filters together leave nothing. | Clear the search or the filters. |
| **The Collection is empty.** | The Collection has no recipes. | An Editor adds one: [Add a recipe](add-a-recipe.md). |
| **The Collection couldn’t be loaded.** with **Try again** | The load failed and the device has no copy. | Select **Try again**. |
| **Not available offline.** with **Try again** | Offline, and the device has no copy. | Go online and select **Try again**. |

![The count line saying No recipes match “pizza”.](../images/guide/collection-no-match.png){ width="320" }

## For Editors

!!! info "Editors only"
    The controls in this section show only when you are signed in as an Editor.

![The Collection for an Editor on a desktop, with the Needs Review chip, a + Week button and the review dot marked](../images/guide/collection-editor.png)

| # | Control | What it does |
| --- | --- | --- |
| 1 | **Needs Review · N** | The first chip in the row. *N* is how many recipes have Review Items left to check. Select it to show only those recipes. |
| 2 | **+ Week** | Opens a sheet to place the recipe on a day of this week. See [Week Plan](week-plan.md). |
| 3 | Red dot on **Recipes** | Shows while any recipe needs review, on every screen. |

### Needs Review

1. Select **Needs Review · N**.

    **Result:** the chip shows a tick. Only the recipes with Review Items left to check show. Each Card shows its
    review counts.

    ![The Needs Review chip selected, with the Awaiting Review badge and review counts marked](../images/guide/collection-needs-review.png){ width="320" }

| # | Mark | Meaning |
| --- | --- | --- |
| 1 | **✓ Needs Review · 4** | The chip is on. It stays in the row while it is on, also when the count reaches 0, so that you can turn it off. |
| 2 | **Awaiting Review** | The recipe's Enrichment Status. It joins Grocery Lists and Fridge matching only when it becomes Ready. |
| 3 | **3 to check** or **4 to check, incl. 1 flagged** | Review Items left to check. *Flagged* items have an open Enrichment Issue. A Ready recipe can still have items to check from its Our Version. |

Under **Needs Review**, the order is: Awaiting Review recipes first, then the recipes with the most open
Enrichment Issues, then by title. Search, Tags and filters still apply. To review a recipe, open it. See
[Review enrichment](review-enrichment.md).

## Related

- [Read a recipe](recipe-view.md)
- [Difficulty](../concepts/difficulty.md)
- [Recipe lifecycle](../concepts/recipe-lifecycle.md)
- [Fridge](fridge.md): the Fridge shows the same Cards, sorted by what you can cook.
