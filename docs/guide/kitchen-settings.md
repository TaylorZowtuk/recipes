# Kitchen settings

Kitchen settings holds the household's shared settings: the Store Categories and their order, and which
Canonical Ingredients are Pantry Staples. This page tells you what each control does, who can change it, and
what each change affects.

## Open Kitchen settings

1. Open the account menu (the account button on a phone, **Account** in the rail on a desktop).
2. Select **Kitchen settings**.

**Result:** the **Kitchen settings** screen opens, with two sections: **Store Categories** and
**Pantry Staples**. It is a pushed screen, so it has a **Back** button.

## Who can change what

| Setting | Visitor | Editor | Scope | Saved |
| --- | --- | --- | --- | --- |
| Store Categories (names, order, add, delete) | Sees the list | Changes it with **Edit**, then **Save N changes** | Household-wide: every device and every Editor | When you select **Save N changes** |
| Pantry Staples | Sees a **Pantry Staple** badge on each staple | Turns each one on or off | Household-wide | At once, one row at a time |

Changes reach the other devices at their next check: within about a minute, or up to 5 minutes on a screen that nobody touched for 5 minutes.

!!! note "No unit or scale setting"
    Kitchen settings has no setting for units, scale or language. To show a recipe in metric or US units, or at
    another scale, use **Adjust** on that recipe. Adjust choices stay on your device and reset when you leave
    the recipe. See [Adjust a recipe](adjust.md).

## What each setting affects

```mermaid
flowchart LR
    SC[Store Categories] --> GL[Grocery List: headings and their order]
    SC --> CI[Canonical Ingredient: its Store Category]
    PS[Pantry Staple] --> GL2[Grocery List: left off, listed under Pantry staples]
    PS --> FR[Fridge matching: ignored]
```

| Change | Grocery List | Fridge | Recipes and review | Who sees it | Undo |
| --- | --- | --- | --- | --- | --- |
| Rename a Store Category | The heading changes on every week's list. | Nothing | The new name shows wherever an Editor picks a Store Category. | Everyone | Rename it back. |
| Reorder Store Categories | The headings show in the new order on every week's list. **Other** is always last. | Nothing | Nothing | Everyone | Move them back. |
| Add a Store Category | A new heading, once a Canonical Ingredient is in it. | Nothing | It is a new choice when an Editor sets an ingredient's Store Category. | Everyone | Delete it. |
| Delete a Store Category | Its items move to the heading you chose. An Extra that named the deleted category, and has no Canonical Ingredient, shows under **Other**. | Nothing | Its Canonical Ingredients move to the category you chose. | Everyone | Add it again, then move each ingredient back by hand. |
| Make an ingredient a Pantry Staple | It goes off every week's list, unless an Extra for it is on that week. It shows under **Pantry staples (N)** for the weeks that use it. | It is ignored: it is never missing and never needed. | Nothing | Every Editor, and the Visitors' Demo lists | Turn it off. |
| Stop an ingredient being a Pantry Staple | It comes back on every week's list that uses it. | It counts again in matching. | Nothing | As above | Turn it on. |

For how the list combines items, see [Grocery aggregation](../concepts/grocery-aggregation.md). For the Fridge,
see [Fridge matching](../concepts/fridge-matching.md).

## Store Categories

A Store Category is a group of items on the Grocery List, for example **Produce** or **Spices**. Each
Canonical Ingredient is in one Store Category. A new Collection starts with **Household**, **Produce**,
**Meat**, **Aisles**, **Spices**, **Dairy**, **Frozen** and **Bakery**.

=== "Visitor"

    ![Kitchen settings for a Visitor: the list of Store Categories, with no Edit button](../images/guide/kitchen-settings-visitor.png){ width="320" }

    A Visitor sees the list (1) in the household's order. There is no **Edit** button.

=== "Editor"

    ![Kitchen settings for an Editor, with the Edit button and the list of Store Categories marked](../images/guide/kitchen-settings-editor.png){ width="320" }

    An Editor sees **Edit** (1) above the list (2).

### Edit the Store Categories

!!! info "Editors only"

Your changes are a Draft. Plateful keeps the Draft on this screen only, and saves all of it together.

!!! warning
    If you select **Cancel**, **Back** or another place before you save, Plateful discards the Draft.

1. Select **Edit**.

    **Result:** each Store Category becomes a row with a name field and buttons.

    ![The Store Categories in Edit, with a row's controls, Add a category, Save 1 change and Cancel marked](../images/guide/kitchen-settings-edit.png){ width="320" }

2. Make your changes. Use the controls in the table below.
3. Select **Save N changes** (7).

    **Result:** Plateful saves the changes together and closes Edit. The list shows the new names and order.

| # | Control | What it does |
| --- | --- | --- |
| 1 | Grip (⋮⋮) | Drag the row up or down with a finger or a mouse. Drag to the top or bottom edge of the window to scroll. |
| 2 | Name field | The category's name, up to 200 characters. |
| 3 | **Move up** | Moves the row up by one. Off on the first row. |
| 4 | **Move down** | Moves the row down by one. Off on the last saved row. |
| 5 | **Delete** | Deletes the row. For a saved category, opens the Delete sheet first. |
| 6 | **Add a category** | Adds an empty row at the foot of the list, and moves the cursor into it. |
| 7 | **Save N changes** | Saves the Draft. *N* counts each rename, each delete, each add, and one for a new order. Off while nothing changed. |
| 8 | **Cancel** | Closes Edit and discards the Draft. |

### Options in Edit

| Option | What it does | When to use it | What it changes elsewhere |
| --- | --- | --- | --- |
| Rename | Changes the name. Spaces at the start and end are removed. | The name does not match your store. | Every Grocery List heading with this category. |
| Reorder (grip, **Move up**, **Move down**) | Changes the order of the saved categories. | Match the order in which you walk through your store. | The order of the headings on every Grocery List. |
| **Add a category** | Adds a category at the end. | Your store has an aisle that the list does not have. | A new choice for each Canonical Ingredient's Store Category. |
| **Delete** | Removes a category and moves its Canonical Ingredients to another. | You do not use the category. | Every ingredient in it moves to the category you choose. |

Rules:

| Rule | Message |
| --- | --- |
| Each category must have a name. | **Each Store Category needs a name.** |
| Two categories cannot have the same name (capitals and spaces at the ends are ignored). | **Two Store Categories have the same name.** |
| A category that you added in this Draft cannot move until it is saved. Save first, then move it. | **It can move once it’s saved.** |
| You cannot delete the last saved category. | **The last saved Store Category can’t be deleted.** |

### Delete a Store Category

!!! info "Editors only"

1. In Edit, select **Delete** on the row.

    If you added this category in the same Draft, it goes at once. Nothing else happens.

    For a saved category, the **Delete** sheet opens:

    ![The Delete Frozen sheet: how many ingredients will move, Move to choices, Delete and Cancel](../images/guide/kitchen-settings-delete.png){ width="320" }

2. Read how many Canonical Ingredients will move (1). For example, **1 Canonical Ingredient will move.**
3. In **Move to** (2), select the category that gets them. You can choose only a saved category.
4. Select **Delete** (3). **Delete** is off until you choose a category.

    **Result:** the row goes from the Draft. Nothing is saved yet.

5. Select **Save N changes**.

    **Result:** the ingredients move, then the category goes.

To keep the category, select **Cancel** (4) in the sheet.

!!! note
    The sheet asks for a target also when no ingredient will move. If you delete two categories in one Draft,
    and the first one's ingredients went to the second, they go on to the second one's target.

### Save messages

| Message | Cause | What happens to the Draft | What to do |
| --- | --- | --- | --- |
| (none) | Saved. | Edit closes. | |
| **Saved, but couldn’t refresh. Reload to see the latest.** | Saved, but the new Collection did not load. | Edit closes. | Reload. |
| **The Kitchen settings changed on another device. Showing the newer version.** | Another Editor saved first. | Discarded. The newer list shows. | Select **Edit** and make your changes again. |
| **The Kitchen settings changed on another device, but couldn’t refresh. Reload to see the newer version.** | As above, and the refresh failed. | Discarded. | Reload, then edit again. |
| The API's reason for the refusal | The API refused the change. This is rare: the app checks the rules above before it saves. | Kept. | Fix what the message names, then select **Save N changes** again. |
| **Only the household’s editors can change Kitchen settings. Sign in again.** | Your session ended. | Kept on the screen. | See [When a session ends during an action](roles-and-sign-in.md#when-a-session-ends-during-an-action). |
| **Couldn’t reach Plateful. Try again.** | No answer from the API. | Kept. | Select **Save N changes** again. |

!!! warning "A large delete can stop part way"
    If a category holds more than about 98 Canonical Ingredients, Plateful moves them in parts. If another
    Editor changes the settings in the middle, the save stops: some ingredients have moved, the category is still
    there, and the rest of your Draft is discarded. Select **Edit** and delete the category again. Plateful moves
    the rest.

## Pantry Staples

A Pantry Staple is a Canonical Ingredient that the household always has, for example salt or olive oil. The
**Pantry Staples** section lists every Canonical Ingredient, confirmed or not, in alphabetical order, with its
Store Category under its name.

=== "Visitor"

    ![The Pantry Staples section for a Visitor, with the search field and a Pantry Staple badge marked](../images/guide/kitchen-settings-staples-visitor.png){ width="320" }

    | # | Control | What it does |
    | --- | --- | --- |
    | 1 | **Search ingredients** | Shows only the ingredients whose name contains the text. |
    | 2 | **Pantry Staple** badge | This ingredient is a Pantry Staple. Ingredients that are not staples have no badge. |

=== "Editor"

    ![The Pantry Staples section for an Editor, with the search field, a Store Category, a selected and an unselected Pantry Staple toggle marked](../images/guide/kitchen-settings-staples-editor.png){ width="320" }

    | # | Control | What it does |
    | --- | --- | --- |
    | 1 | **Search ingredients** | Shows only the ingredients whose name contains the text. |
    | 2 | Store Category | The ingredient's Store Category. |
    | 3 | **✓ Pantry Staple** | On: the ingredient is a Pantry Staple. Select it to turn it off. |
    | 4 | **Pantry Staple** | Off. Select it to make the ingredient a Pantry Staple. |

### Mark or unmark a Pantry Staple

!!! info "Editors only"

1. Optional: type a part of the name in **Search ingredients**.
2. Select **Pantry Staple** on the ingredient's row.

    **Result:** the toggle says **Saving…**, then shows its new state. Plateful saves this one change at once.
    It is not part of the Store Categories Draft, and an open Draft stays as it is.

| Option | What it does | When to use it | What it changes elsewhere |
| --- | --- | --- | --- |
| On (**✓ Pantry Staple**) | Marks the ingredient as always in the kitchen. | You always have it, so you never need it on the list. | Off every week's Grocery List (unless an Extra for it is on that week), listed under **Pantry staples (N)** with an **Add** button; ignored in Fridge matching, except that a Confirmed substitute that is a Pantry Staple covers its need as a swap. |
| Off (**Pantry Staple**) | Treats it as a normal ingredient. | You buy it now and then. | Back on every Grocery List that uses it; counted again in the Fridge. |

!!! tip
    You can also make an ingredient a Pantry Staple from its item on the Grocery List. If a staple runs out,
    open **Pantry staples (N)** on the week's Grocery List and select **Add**. It comes back on that week's list
    as an Extra, and stays a Pantry Staple. See [Grocery List](grocery-list.md).

### Pantry Staple messages

| Message | Cause | What to do |
| --- | --- | --- |
| **No Canonical Ingredients yet.** | Enrichment has not made any Canonical Ingredients. | Nothing. They come with the first enriched recipe. |
| **No Canonical Ingredients match “*text*”.** | No name contains the search text. | Change the text. |
| **Saved, but couldn’t refresh. Reload to see the latest.** | Saved, but the new Collection did not load. | Reload. |
| **The Kitchen settings changed on another device. Showing the newer version.** | The ingredient changed elsewhere first. | Look at the row and select the toggle again if necessary. |
| **The Kitchen settings changed on another device, but couldn’t refresh. Reload to see the newer version.** | As above, and the refresh failed. | Reload, then select the toggle again if necessary. |
| **Only the household’s editors can change Kitchen settings. Sign in again.** | Your session ended. | Sign in again. |
| **Couldn’t reach Plateful. Try again.** | No answer from the API. | Select the toggle again. |

## Offline and other Read-only modes

Kitchen settings is never queued. While the device is offline, while Plateful updates, or while the API does
not answer, **Edit** and the **Pantry Staple** toggles are greyed out, and a note tells you why. An open Draft
stays, but its fields are off until editing is back.

![Kitchen settings offline: the banner, the greyed-out Edit button and the offline note marked](../images/guide/kitchen-settings-offline.png){ width="320" }

| # | Element | Text |
| --- | --- | --- |
| 1 | Sync banner | **Offline — ticks will sync later.** |
| 2 | **Edit** | Greyed out. |
| 3 | Note | **You’re offline. Change the Kitchen settings once you’re back online.** (or **Editing is paused.**) |

## Related

- [Grocery List](grocery-list.md)
- [Grocery aggregation](../concepts/grocery-aggregation.md)
- [Fridge matching](../concepts/fridge-matching.md)
- [Review enrichment](review-enrichment.md): where an Editor confirms a new Canonical Ingredient and its Store Category.
