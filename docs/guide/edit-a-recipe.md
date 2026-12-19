# Edit a recipe

Change a recipe's household data: its Difficulty, its Tags, its Preview Photo and Focal Point, and
its Our Version. You can also delete the recipe.

!!! info "Editors only"
    Visitors see the Difficulty, Tags and photo, but no **Edit** button.

The Original (the recipe as captured) never changes. Everything on this page is the household's own
data, kept next to the Original. To check enrichment's facts, see
[Review enrichment](review-enrichment.md).

## Before you start

- Sign in as an Editor.
- Be online. While you are offline, **Edit** is off and the page says "You’re offline. Edit the
  recipe once you’re back online." While the API is read-only, it says "Editing is paused."

## Open Edit

1. Open the recipe.
2. Select **Edit** (2).

   ![Tomato Lentil Soup's header with its Suggested Difficulty and the Edit button marked](../images/guide/edit-a-recipe-edit-button.png){ width="320" }

**Result:** The recipe's tabs give way to the edit form. The header photo shows your Preview Photo
choice as you change it.

## The edit form

![The edit form: the photo choices, the Focal Point, Difficulty and Tags](../images/guide/edit-a-recipe-form.png){ width="320" }

| # | Field | What it does |
| --- | --- | --- |
| 1 | **Photo** | Choose **No photo** or one of the recipe's Candidate Photos ("1 photo", "3 photos"). |
| 2 | Focal Point | Drag on the photo, or use the arrow keys, to choose the point that the round crop keeps in view. The small plate shows the crop. |
| 3 | **Difficulty** | Rate **Prep**, **Cook** and **Cleanup** from 1 (easy) to 3 (hard), or **Clear Difficulty**. |
| 4 | **Tags** | Type the Tags, separated with commas. |

Under these fields is **Our Version**, for a recipe that is enriched. See [Our Version](our-version.md).

### Photo

| Option | What it does | When to use it | What it changes elsewhere |
| --- | --- | --- | --- |
| **No photo** | The recipe has no Preview Photo. | No Candidate Photo shows the dish well. | The Card and the recipe header show the Empty Plate (an empty plate with the recipe's initial). |
| **Photo N** | That Candidate Photo becomes the Preview Photo, with its Focal Point at the centre. | Usually. | The Card and the header show it, cropped round. |

Every Candidate Photo that ingest stored stays with the recipe, so you can change your choice later.
If the recipe has no photos, the form says "This recipe has no photos."

### Focal Point

The Focal Point is a point on the photo, given as fractions of its width and height. The round crop
puts that point at the same place across and down the plate. The app works out the crop each time it
shows the photo, and stores only the point.

| How | What it does |
| --- | --- |
| Drag with a finger or a mouse | Moves the point to where you drag. |
| Arrow keys (with the photo selected) | Moves the point in small steps. |

The Focal Point affects only how this recipe's photo is cropped on its Card and header.

### Difficulty

| Option | What it does | What it changes elsewhere |
| --- | --- | --- |
| Rate all three | Sets the recipe's own Difficulty. | The Card and header show it (with **Total** 3–9) and the Difficulty filters use it. The Suggested Difficulty stops being a Review Item. If that was the last thing to check, the recipe becomes Ready: "Saved. This recipe is now Ready, so it joins the Grocery List and fridge matching." |
| **Clear Difficulty** | Removes the recipe's own Difficulty. | If enrichment suggested one, the Card shows it again and the filters use it. The label **Suggested** shows only when an Editor has not confirmed the suggestion. An unconfirmed suggestion becomes a Review Item again. |
| Rate only one or two | Not allowed. | The save stops with "Rate all of Prep, Cook and Cleanup, or clear them." |

!!! note "Suggested Difficulty"
    The field shows only the recipe's own Difficulty, never enrichment's suggestion. A suggestion
    that an Editor confirmed in review shows on the Card without the **Suggested** label, but this
    field stays empty. See [Difficulty](../concepts/difficulty.md).

### Tags

Type the Tags as one line, separated with commas: `side, weeknight`.

| Rule | Example |
| --- | --- |
| Tags match without regard to capitals across the Collection. | "WEEKNIGHT" on this recipe becomes "weeknight" if another recipe already has "weeknight". |
| A new Tag keeps the spelling that you type first. | "Sunday" stays "Sunday". |
| Spaces around a Tag and empty Tags are dropped. Repeats are dropped. | `soup, , Soup` saves as `soup`. |

A Tag appears on the recipe header, on its Card (up to four Tags), as a chip on the **Recipes** tab,
and in the **Filters** sheet. A Tag that no recipe uses any more goes from the chips and the
Filters sheet. See [Browse the Collection](collection.md).

## Save or cancel

The edit form is a Draft. Nothing is sent until you save.

![The foot of the edit form: Save 1 change, Cancel and Delete recipe](../images/guide/edit-a-recipe-save.png){ width="320" }

| # | Control | What it does |
| --- | --- | --- |
| 1 | **Save N changes** | Saves every change in one write. N counts the parts you changed: Photo (with its Focal Point), Difficulty, Tags and Our Version. It is off while N is 0. |
| 2 | **Cancel** | Discards the Draft. Leaving the page also discards it. |
| 3 | **Delete recipe** | Deletes the recipe, after a confirmation. |

**Result:** The form closes and the recipe shows your changes. The Card changes at the same time.

## Delete a recipe

!!! warning "You cannot undo a delete"
    Delete removes the recipe, its Our Version and every fact an Editor confirmed on it. The app asks
    "Delete “*title*”? This can’t be undone." first.

1. Open Edit.
2. Select **Delete recipe**.
3. Confirm.

**Result:** The recipe leaves the Collection and the app opens the **Recipes** tab. Its Source is
free again, so you can add it again with **Add a recipe**. There is no other way to fetch a saved
recipe's Source again: to fix a recipe that was captured badly, delete it and add it again.

## What each change affects

| Change | Card | Recipe view | Grocery List | Fridge | Needs Review | Other recipes |
| --- | --- | --- | --- | --- | --- | --- |
| Photo, Focal Point | Yes | Header | No | Card photo | No | No |
| Difficulty | Yes | Header | No | No | Can remove the Suggested Difficulty item | No |
| Tags | Yes | Header | No | No | No | Spelling of a shared Tag |
| Our Version | No | Lines, steps, note | Yes (effective lines) | Yes (effective lines) | Can add items | Only through a fixed wording; see [Facts and how changes propagate](../concepts/facts-and-propagation.md) |
| Delete | Gone | Gone | The recipe's entries list it as not Ready | Gone | Gone | No |

## Problems

| Message | Cause | What to do |
| --- | --- | --- |
| "This recipe changed on another device. Showing the newer version." | Another device saved first. Your Draft is discarded. | Open Edit again and redo your changes. |
| "This recipe was deleted on another device." | Another device deleted it. | Nothing. |
| "Saved, but couldn’t refresh. Reload to see the latest." | The save worked; the reload did not. | Reload the page. |
| "Only the household’s editors can edit recipes. Sign in again." | Your session ended. | Sign in again. The Draft stays. |
| "Couldn’t reach Plateful. Try again." | The network or the API failed. | Try again. The Draft stays. |

## Related

- [Review enrichment](review-enrichment.md)
- [Our Version](our-version.md)
- [Difficulty](../concepts/difficulty.md)
