# Grocery List

Each Week Plan has one Grocery List: everything that the week's recipes need, combined into one row
per ingredient and sorted by Store Category. The household shares it. A tick on one phone shows on
the other phone within seconds, and ticks work offline.

!!! info "Editors only"
    Only a signed-in Editor sees the household's Grocery List. A Visitor sees the list of the
    [Demo](#the-visitors-demo) week.

For a first walk-through, do the tutorial [Plan a week and shop for it](../getting-started/plan-and-shop.md).
For how the app builds the list, see [Grocery aggregation](../concepts/grocery-aggregation.md).

## Open the Grocery List

1. Open the **Week** tab.
2. Go to the week (**‹** or **›**).
3. Select **Grocery List**.

The list is for that week only. Its address is `/week/<Monday>/grocery`, for example
`/week/2026-11-02/grocery`. Select Back to return to the same week on the Week tab.

## The screen

![The Grocery List with the week, the add field, the not-Ready banner, a Store Category, a tick, an amount and the actions button called out](../images/guide/grocery-list-overview.png){ width="320" }

| # | Part | What it does |
| --- | --- | --- |
| 1 | Week label | The week of this list. |
| 2 | **Add to the list** | Adds an [Extra](#add-an-extra): something to buy that no recipe asks for. |
| 3 | **Not on the list until they're Ready:** | The planned recipes that the list leaves out. See [Recipes that are not Ready](#recipes-that-are-not-ready). |
| 4 | Store Category heading | The group, for example **Household** or **Produce**. |
| 5 | Tick (**Bought** *item*) | Ticks the Grocery Item off, or back on. |
| 6 | Amount | The total that the week needs, for example **3**, **2 tbsp + 1½–3**, **≈ 7⅜ oz** or **to taste**. |
| 7 | **⋯** (**Actions for** *item*) | Opens the [item actions](#item-actions). |

Under the categories, a folded **Pantry staples (N)** footer can show. See [Pantry Staples](#pantry-staples).

If the week has no recipes and no Extras, the screen says **Nothing planned this week.**, and
**Add to the list** does not show. Put a recipe on the week first.

## How the list is built

The phone builds the list each time it shows it, from the Week Plan, the recipes and the Kitchen
settings. Nothing is stored except the ticks and the Extras.

| Rule | Effect on the list |
| --- | --- |
| Every entry on all seven days counts, past days too. | A recipe on two days counts twice. |
| Only Ready recipes count. | Other recipes are named in the banner (3). |
| Each recipe gives its effective lines (Our Version, if it has one). | An Our Version change, such as less salt, changes the list. |
| Each entry gives its lines × its scale, or its Batch Size. | Change a scale on the Week tab, and the amounts change here. |
| Lines of one Canonical Ingredient combine into one Grocery Item. | "2 onions" and "1 onion" become **onion 3**. |
| A line with no Canonical Ingredient, or not parsed yet, is its own item under **Other**, as written. | See [Other](#other). |
| Items sort by Store Category in the household's order, then alphabetically. Ticked items go to the end of their category. | Change the order in [Kitchen settings](kitchen-settings.md). |
| Pantry Staples are left out. | They wait in the footer. |

Amounts show in the unit system of the largest part of the total, rounded to a kitchen unit
(4 tsp shows as **1⅓ tbsp**). The device's Metric/US choice in Adjust does not change the list. For
the rules, with a worked example, see [Grocery aggregation](../concepts/grocery-aggregation.md).

### See where an amount comes from

Select the name of an item (not its tick). The item opens and shows each entry that asks for it,
with the recipe, the day and that entry's own amount.

![An opened Grocery Item: onion 5, with the roast chicken's 4 on Monday and the soup's 1 on Tuesday](../images/guide/grocery-list-breakdown.png){ width="320" }

1. The total (1).
2. One row for each entry (2): the recipe, the day and its amount at its scale.

Select the name again to close it. An item that only Extras ask for does not open.

## Tick items off

1. Select the tick (5) to the left of the item.
2. The item gets a strike-through and moves to the end of its category.
3. To put it back on the list, select the tick again.

The tick saves on the phone at once, and then goes to the API. It shows on the other phone
[within about 3 seconds](#ticks-from-the-other-phone).

### When an amount changes after a tick

A tick records **the amount you bought**. If the week then needs a different amount, the item is
unticked again, and a note says what you ticked earlier.

![The Produce category: onion unticked with 3 ticked earlier, and lemon ticked with + added · 2 bags of lemons](../images/guide/grocery-list-ticks.png){ width="320" }

| # | What you see | Why |
| --- | --- | --- |
| 1 | **3 ticked earlier** under **onion 5** | You bought 3 onions. Then a recipe was added or scaled up, and the week now needs 5. |
| 2 | **+ added · 2 bags of lemons** | An Extra joined this item. Its text shows when it says more than the item's name. |
| 3 | A ticked item | The tick matches the current amount. |

| Change to the week | What happens to a tick |
| --- | --- |
| The item's total changes (a recipe added, removed or scaled) | Unticked, with **… ticked earlier**. |
| The total changes back to the ticked amount | Ticked again by itself. |
| An Extra joins or leaves the item | No change: an Extra has no amount. |
| A line moves to another Canonical Ingredient (an Editor fixes a match) | The new item has no tick. The old tick stays hidden. |
| The item leaves the list | The tick stays hidden. It comes back if the item comes back at the same amount. |
| An entry's scale changes, for an **Other** line | Unticked, because the note shows the scale. |

For the reason behind this rule, see [Grocery aggregation](../concepts/grocery-aggregation.md#ticks).

### Ticks from the other phone

While the Grocery List or the Week tab is open on an Editor's phone, the phone checks for changes
about every 3 seconds. Ticks, unticks and Extras from the other phone show without a reload. After
about 5 minutes without a touch or scroll, the check slows to once a minute, and the next touch
speeds it up again.

Two phones can tick at the same time. Both ticks stay: a tick never conflicts with another tick or
with a Week Plan edit.

## Add an Extra

An Extra is something to buy that no recipe asks for, such as paper towels, or a Pantry Staple that
ran out. It is on this week's list only.

1. Type in **Add to the list** (2), for example `paper towels` or `2 L olive oil`.
2. Select **Add**, or press ++enter++.
3. If the app knows the ingredient, it adds the Extra at once (see the table).
4. If the app does not know it, it needs a Store Category. If a suggested category already shows
   under the field, **Add** puts the Extra in that category. If no category shows, the app asks for
   one:

    ![The add field with birthday candles typed and the Store Category list open for a choice](../images/guide/grocery-list-extra-category.png){ width="320" }

    1. Check the text (1).
    2. Select a category in **Store Category for "**…**"** (2).
    3. Select **Add** (3).

**Result:** the Extra is on the list with **+ added**. The field stays focused, so you can type the next one.

| Text | Where the Extra goes |
| --- | --- |
| A wording the Wording Cache knows and is Confirmed, such as `garlic cloves` | Joins that Canonical Ingredient's item, as **+ added**. It adds no amount. |
| The name of a Canonical Ingredient, such as `lemon` | Joins that item. |
| A known name after an amount, such as `2 lemon` or `2 L olive oil` | Joins that item. The full text shows in the note: **+ added · 2 L olive oil**. If neither the name nor a Confirmed wording matches, it does not join: for example `2 lemons` when only *lemon* is known. |
| Anything else, such as `paper towels` | Its own item, in the Store Category you choose. |

| Category choice | How it is made |
| --- | --- |
| Suggested | When you stop typing for a moment, the app asks the API which category fits. If the API has a suggestion, the list shows it already selected. It is a suggestion only. |
| Your choice | Select any category. Your choice replaces the suggestion. |
| No suggestion | In a Read-only mode, in the Demo, or when the API has no answer. Choose one yourself. |

!!! note
    An Extra has no amount of its own. Put the amount in the text if it matters, for example
    `2 L olive oil`. The text can be up to 200 characters. A week can hold up to 200 Extras.

Extras save like ticks: at once on the phone, then to the API, also offline.

## Pantry Staples

A Pantry Staple is a Canonical Ingredient the household always has, such as salt. The Grocery List
leaves Pantry Staples out, and lists the ones this week's recipes use in a folded footer.

![The Pantry staples footer open, with salt and its Add button](../images/guide/grocery-list-staples.png){ width="320" }

1. Select **Pantry staples (N)** (1) to open the footer.
2. If you ran out of one, select **Add** (2) next to it.

**Result:** the staple is on this week's list as **+ added**, with the week's full amount. It is an
Extra, so it is on this week only, and it stays a Pantry Staple. To take it off again, use
**Remove added** in its actions. It goes back to the footer.

If both phones add the same staple, it is on the list once.

To make an ingredient a Pantry Staple, use [**Always have this (pantry staple)**](#item-actions). To
stop it being one, use [Kitchen settings](kitchen-settings.md).

## Item actions

Select **⋯** (7) on an item to open its actions. The sheet shows only the actions that apply.

![The actions of lemon: Always have this (pantry staple), Move to category… and Remove added](../images/guide/grocery-list-actions.png){ width="320" }

| # | Action | Shows for |
| --- | --- | --- |
| 1 | **Always have this (pantry staple)** | An item with a Canonical Ingredient that is not a Pantry Staple. |
| 2 | **Move to category…** | An item with a Canonical Ingredient, or an Extra of its own (text only). |
| 3 | **Remove added** | An item with one or more Extras. |

An **Other** line has no **⋯**: it has no Canonical Ingredient.

### What each action changes

| Action | What it does | Scope | Offline | Undo |
| --- | --- | --- | --- | --- |
| **Always have this (pantry staple)** | Makes the Canonical Ingredient a Pantry Staple. The item leaves the list and goes to the footer. If you added it as an Extra, it stays on this week's list. | **Every week**, both phones, every recipe that uses the ingredient. It shows in Kitchen settings' Pantry Staples. The Fridge stops counting it. | Off | Yes, while online |
| **Move to category…** on an ingredient | Sets the Canonical Ingredient's Store Category. | **Every week**, both phones, every recipe that uses the ingredient, and Extras that join it later. | Off | Yes, while online |
| **Move to category…** on a text-only Extra | Moves that Extra. | **This week only**. | Works (queued) | Yes |
| **Remove added** | Removes the Extras on this item, with the toast **Removed the added** *item*. If the item has recipe amounts, it stays with them. A staple goes back to the footer. | **This week only**. | Works (queued) | Yes |

!!! warning
    **Always have this (pantry staple)** and **Move to category…** on an ingredient change the
    household's shared data for every week, at once. Use **Undo** in the toast if you selected
    one by mistake. The toast stays for about 10 seconds.

### Move an item to another category

1. Select **⋯** on the item.
2. Select **Move to category…**.

    ![The Move to sheet with Produce, the current category, and Frozen selected, and the Move button](../images/guide/grocery-list-move.png){ width="320" }

3. The current category is selected (1). Select the new category (2).
4. Select **Move** (3).

**Result:** a toast says **Moved** *item* **to** *category*, with **Undo**.

### Make an item a Pantry Staple

1. Select **⋯** on the item.
2. Select **Always have this (pantry staple)**.

**Result:** the toast says *item* **is a Pantry Staple now, so it's off the list.** with **Undo**.
If the item had an Extra, the toast says **What you added stays on this week's list.**

### Toasts after an action

| Message | Cause | What to do |
| --- | --- | --- |
| **Undone.** | You selected **Undo**. | Nothing. |
| *The Kitchen settings changed on another device. Showing the newer version.* | The other phone changed the same ingredient first. Nothing saved. There is no Undo. | Look at the list again. Repeat the action if it is still necessary. |
| *The Kitchen settings changed on another device, but couldn't refresh. Reload to see the newer version.* | As above, and the list did not reload. | Reload the page, then repeat the action if it is still necessary. |
| *Saved, but couldn't refresh. Reload to see the latest.* | The change saved, but the list did not reload. | Reload the page. |
| *Only the household's editors can change Kitchen settings. Sign in again.* | Your session ended. | Sign in again. |
| *Couldn't reach Plateful. Try again.* | No answer from the API. Nothing saved. | Try again. |
| *You're offline. Undo once you're back online.* | You are offline, and the Undo changes an ingredient. | Undo after you are back online. |

## Other

**Other** is always the last category. It holds each recipe line that has no Canonical Ingredient,
or that enrichment did not parse yet, as written.

![The Other category with two lines of Tomato Lentil Soup and one of the roast chicken at 2×](../images/guide/grocery-list-other.png){ width="320" }

| What you see | Meaning |
| --- | --- |
| The line as written, for example **2 tbsp olive oil** | The amount is the recipe's, **not** scaled. |
| The recipe's title under it (1) | The recipe that asks for it. |
| **· 2×** after the title | The entry's scale. Multiply the written amount yourself. |
| **· 6 tbsp batch** after the title | A Ratio Recipe planned by Batch Size whose line has no Canonical Ingredient. |

Other lines never combine, also when two lines say the same thing. Each entry's line is its own item.
A Ratio Recipe planned by scale puts all its lines under Other, because parts are not amounts.

To move a line out of Other, an Editor gives it a Canonical Ingredient in
[Review](review-enrichment.md) or [Edit a recipe](edit-a-recipe.md). Then it combines with the
other lines of that ingredient on every week's list.

## Recipes that are not Ready

A recipe that is Pending or Awaiting Review is not on the list, because its lines are not checked
yet. The banner **Not on the list until they're Ready:** names each one.

| In the banner | Meaning | What to do |
| --- | --- | --- |
| The title as a link | The recipe is in the Collection but not Ready. | Select it, then [review it](review-enrichment.md). When it is Ready, its lines join the list. |
| The title as plain text | The recipe is no longer in the Collection. | Remove the entry on the Week tab. |

If the phone cannot load a planned recipe, the screen says **The planned recipes couldn't be
loaded.** with **Try again**, or **Not available offline.** when the phone is offline and does not
have the recipe.

## Read-only modes and Queued Changes

Ticks and Extras are **Queued Changes**. The phone shows them at once, keeps them on the device, and
sends them in order when it can. They work offline, while Plateful is Updating, and while the API does
not answer. Every other action on this screen needs the API.

![The Grocery List offline: the banner with 1 change waiting to sync, the offline note, a ticked item and a greyed-out actions button](../images/guide/grocery-list-offline.png){ width="320" }

| # | What you see |
| --- | --- |
| 1 | The banner: **Offline — ticks will sync later. 1 change waiting to sync.** |
| 2 | **You're offline. Ticks and added items sync later; the rest waits until you're back.** (Or **Editing is paused. Ticks and added items sync later; the rest waits until it's back.**) |
| 3 | A tick made offline. It shows at once. |
| 4 | **⋯** is greyed out on an item with no Extra. |

On an item with an Extra, the actions open, but only **Remove added** works:

![The actions of lemon offline: the pantry staple and move actions greyed out, Remove added available](../images/guide/grocery-list-offline-actions.png){ width="320" }

| Control | Offline or read-only |
| --- | --- |
| Tick and untick | Works. Queued. |
| **Add to the list** | Works. Queued. No category suggestion. |
| **Add** in the Pantry staples footer | Works. Queued. |
| **Remove added**, **Move to category…** on a text-only Extra | Works. Queued. |
| **Always have this (pantry staple)**, **Move to category…** on an ingredient | Off. |

When the phone is back online, it sends the Queued Changes, and the "waiting to sync" marker goes.
While online, the marker does not show for a change on its way.

### Sign in to sync

If your session ended, the API refuses the Queued Changes. The phone keeps them and asks you to
sign in.

![The banner: 1 change waiting to sync, with the Sign in to sync them link](../images/guide/grocery-list-sign-in.png){ width="320" }

1. Select **Sign in to sync them.** (2) in the banner (1).
2. Sign in.

**Result:** the phone sends the changes, and the marker goes.

### Changes that cannot be saved

If the API refuses a Queued Change for good (for example, the week already has 200 Extras), the
phone drops that change, and a toast says **1 offline change couldn't be saved**, with the reason
when there is one. The other changes still go.

!!! warning
    Sign-out discards Queued Changes. If some wait to sync, sign-out asks first: **N changes haven't
    synced and will be lost. Sign out anyway?**

For the full model, see [Offline and sync](../concepts/offline-and-sync.md).

## The Visitor's Demo

A Visitor who opens **Grocery List** on the Week tab sees the list of the Demo week, with
**Demo — changes aren't saved** and *Sign in to see the household's Grocery List.*

![The Demo Grocery List with the Demo banner called out](../images/guide/grocery-list-demo.png){ width="320" }

| What a Visitor can do | What it changes |
| --- | --- |
| Tick, add Extras, add a Pantry Staple back | The Demo on this page only. |
| **Always have this (pantry staple)**, **Move to category…** | The Demo on this page only. The household's Canonical Ingredients do not change. |
| Reload | Brings back the Demo as it was. |

The Demo sends nothing to the API, and it works offline.

## Related

- [Week Plan](week-plan.md)
- [Kitchen settings](kitchen-settings.md): Store Categories, their order, and Pantry Staples
- [Grocery aggregation](../concepts/grocery-aggregation.md)
- [Offline and sync](../concepts/offline-and-sync.md)
