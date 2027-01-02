# Review enrichment

Check what enrichment found in a recipe, correct it where it is wrong, and make the recipe Ready.

!!! info "Editors only"
    Visitors see no review marks, no review bars and no Needs Review chip. They see only facts, and
    only the substitutions that an Editor confirmed.

[Enrichment](../reference/glossary.md) adds facts to a recipe after it is saved: how
each ingredient line reads, which [Canonical Ingredient](../reference/glossary.md)
and FDC food it is, which amount each step uses, the timers in each step, and a Suggested Difficulty.
A recipe that came in through **Add a recipe** stops at **Awaiting Review** until an Editor checks
these facts. Only a Ready recipe goes on the Grocery List and into fridge matching.

To learn what each choice on this page changes in other recipes, read
[Facts and how changes propagate](../concepts/facts-and-propagation.md).

## Before you start

- Sign in as an Editor. See [Roles and sign-in](roles-and-sign-in.md).
- Be online. If you are offline, the review controls are off and the page says
  "You’re offline. Review the recipe once you’re back online." While the API is read-only, it says
  "Editing is paused."
- The recipe is enriched. A recipe that shows **Enrichment pending** has no facts to review yet. An
  operator runs enrichment: see [Enrichment and the Fallback Chain](../operate/enrich-and-fallback.md).

## Words on this page

| Term | Meaning |
| --- | --- |
| Fact | One piece of enrichment, such as a line's parse. Each fact records where it came from (`parser`, `llm`, `fdc` or `editor`) and a confidence. |
| [Review Item](../reference/glossary.md) | What you confirm in one tap: a whole line, a line's substitutions, a step, or the Suggested Difficulty. |
| [Confirmed](../reference/glossary.md) | An Editor accepted or corrected the fact. Re-enrichment never changes it. |
| [Enrichment Issue](../reference/glossary.md) | Something enrichment corrected or was unsure about, or something an edit elsewhere left for you to check. It flags its Review Item. |
| [Confirm Batch](../reference/glossary.md) | Everything that one tap on **Confirm**, **Accept correction** or **Confirm N on this tab** confirmed. **Undo** reverses exactly one batch. |

## Find what needs review

1. Open the **Recipes** tab.
2. Select **Needs Review · N** (1). N is the number of recipes with a Review Item left to check.

   ![The Collection narrowed to Needs Review, with the chip, a Card's Awaiting Review badge and its counts marked](../images/guide/review-enrichment-needs-review.png){ width="320" }

| # | Control | What it shows |
| --- | --- | --- |
| 1 | **Needs Review · N** | Narrows the grid to the recipes with something left to check. Select it again to show all recipes. The chip shows only when at least one recipe needs review, and it stays while it is pressed. |
| 2 | **Awaiting Review** | The recipe is not Ready yet. It is not on the Grocery List or in fridge matching. |
| 3 | "M to check, incl. N flagged" | M is the number of Review Items left to check. N is how many of them carry an open Enrichment Issue. "incl. N flagged" is left out when N is 0. |

The badge and the counts show on a Card only while **Needs Review** is pressed. The Needs Review
grid has this order:

1. Recipes that are **Awaiting Review**.
2. Then recipes with more open Enrichment Issues.
3. Then by title.

!!! note "A Ready recipe can still need review"
    In the image, Lemon Herb Roast Chicken is Ready (no badge) but has "3 to check". This happens
    when a recipe came in through the bulk import (which skips **Awaiting Review**), when its Our
    Version has steps to check, or when an edit in another recipe left an Enrichment Issue on it. A
    Ready recipe stays Ready while you check these.

## Read the review marks in a recipe

Open the recipe. To an Editor, the recipe view is also the review screen.

![Garlic Butter Green Beans for an Editor: the Ingredients tab with its count, an unchecked line, a flagged line, the Substitutions section and the review bar](../images/guide/review-enrichment-ingredients.png){ width="320" }

| # | Element | What it does |
| --- | --- | --- |
| 1 | Tab count | The number of Review Items left to check on the **Ingredients**, **Steps** or **About** tab. |
| 2 | Unchecked item (empty circle) | A Review Item with a fact that is not Confirmed. Select it to open its sheet. |
| 3 | Flagged item (flag, tinted row) | A Review Item with an open Enrichment Issue. A **new** label marks a line whose Canonical Ingredient nobody confirmed yet. |
| 4 | **Substitutions** "hidden until confirmed" | Each line's substitutions, as one Review Item for each line. Only Editors see this section. |
| 5 | Review bar | What is left on this tab, **Confirm N on this tab**, and how many wordings that confirms, if any (see [Confirm](#confirm)). When only flagged items are left, it says "Tap a flagged item to settle it." The bar goes when the tab has nothing left. |

A tick marks a Confirmed item. A line without facts or an open Enrichment Issue is not a Review Item
and shows its text only. While a line is still to check, it offers no
new swap.

### Which version you review

If the recipe has an [Our Version](our-version.md), the recipe view shows Our Version by default.

| Version shown (**Adjust** > **Version**) | Review Items you see |
| --- | --- |
| **Our Version** | The Original's items for lines and steps that Our Version leaves unchanged, and Our Version's own items for lines and steps that it edits or adds. |
| **Original** | Only the Original's items. Our Version's items are not shown, not counted and not confirmed by **Confirm N on this tab**. |

To review an Original line that Our Version replaces, select **Adjust**, then **Original**.

## The kinds of Review Item

| Review Item | Where | Facts in it | Can you edit it? |
| --- | --- | --- | --- |
| Ingredient line | **Ingredients** | Parse (amount, unit, name, preparation, comment), Canonical Ingredient match with its FDC food and portion, and the weight conversion | Yes: every field. See [Edit a line](#edit-a-line). |
| A line's substitutions | **Ingredients** > **Substitutions** | Each substitute's wording, ratio, note, FDC food and portion | Yes, while the line has at least one substitute. See [Edit substitutions](#edit-substitutions). |
| Step | **Steps** | Segments (which words name a line, a duration or a temperature) and uses (how much of each line the step uses) | Yes, if the step has Step Portions or timers. See [Edit a step](#edit-a-step). An Our Version step: no, see [below](#flagged-our-version-steps). |
| Suggested Difficulty | **About** | Enrichment's guess at Prep, Cook and Cleanup | Yes. Only while the recipe has no Difficulty of its own. |

An open Enrichment Issue always has a Review Item, even when the recipe has no fact for it. For
example, an issue on a line with no match makes that line a Review Item, so that you can settle it.

## Open a Review Item

Select the item. Its sheet opens.

![The sheet for "2 tbsp butter": Parse, Canonical Ingredient, Weight, Enrichment Issue, the new Canonical Ingredient note, the wording note and the buttons](../images/guide/review-enrichment-flagged-sheet.png){ width="320" }

| # | Section | What it shows |
| --- | --- | --- |
| 1 | **Parse** | **Amount**, **Name**, **Preparation**, **Comment** and **Optional**, as the parser read the line. Under each section: the provenance, the confidence and "estimated" if the value is an estimate. |
| 2 | **Canonical Ingredient** | **Name** (with **new** if nobody confirmed it yet), **Family** and **Store Category**. |
| 3 | **Weight** | The density in g/ml, or grams per count, or "Stays in the written unit:" and the reason. Then the FDC food's id, dataset and FDC Snapshot release. |
| 4 | **Enrichment Issue** | "before → after" (or "nothing" for an empty side), and the reason. |
| 5 | New Canonical Ingredient note | "butter is a new Canonical Ingredient. Confirming adds butter for every recipe that uses it." |
| 6 | Wording note | What confirming the line does to its wording. See [The wording note](#the-wording-note). |
| 7 | **Edit** | Opens the edit form in the same sheet. |
| 8 | **Confirm** or **Accept correction** | Confirms the item as one Confirm Batch. The label is **Accept correction** when an open issue proposes a correction. |

To close a sheet, select **Close**, press `++escape++` or select outside it.

### The wording note

Confirming a line can also confirm its *wording* (the line's name) in the
[Wording Cache](../reference/glossary.md). The note says so before you confirm.
**Accept correction** confirms the wording as **Confirm** does, so the note is the same for both.

| Wording | The note says |
| --- | --- |
| Not Confirmed, and confirming the line confirms it | "Later recipes will always match “chicken thighs” to bone-in chicken thigh, even if you undo. If that isn’t always right, edit the name first." |
| Not Confirmed, and confirming the line does not confirm it, or nothing is left to confirm | "“chicken thighs” isn’t Confirmed yet." |
| Confirmed for the line's Canonical Ingredient | "“chicken thighs” is Confirmed as bone-in chicken thigh." |
| Confirmed for another Canonical Ingredient | "“chicken thighs” is Confirmed as bone-in chicken thigh." If confirming the line confirms its match, the note adds "Confirming keeps boneless chicken thigh on this line only." |

A line with no parse, no name or no match has no wording note. Nor do steps, substitutions and the Suggested
Difficulty.

### A step's sheet

A step's sheet shows **Segments** and **Uses**:

![The sheet for a step: its Segments, its Uses and Confirm](../images/guide/review-enrichment-step-sheet.png){ width="320" }

| # | Section | What it shows |
| --- | --- | --- |
| 1 | **Segments** | Each piece of the step's text. A quoted text piece stays as text. "the butter" → butter × 1 names a line and its Step Portion. "1 minute" → 60–60 s is a timer. A temperature shows in °C, with both values when two numbers share a scale: "250-275°F" → 121–135 °C. If the step gives no scale, the sheet also says which one enrichment chose: "200 degrees" → 93 °C, read as °F. |
| 2 | **Uses** | Each line the step uses and its Step Portion: 1 is all of the line, 0.5 is half. |
| 3 | **Confirm** | Confirms the segments and the uses together. |

## Confirm

You can confirm one item or all the unchecked items on a tab.

| Option | What it does | When to use it | What it changes elsewhere |
| --- | --- | --- | --- |
| **Confirm** (in an item's sheet) | Confirms every fact of the item. | The item is right as it is. | See [the table below](#what-confirming-changes). |
| **Accept correction** (in a flagged item's sheet) | Confirms the item and accepts each correction that an open issue proposes. The issue is resolved. | The correction ("margarine → butter") is right. | The same as **Confirm**. |
| **Confirm N on this tab** (review bar) | Confirms every *unchecked* item on the tab. It never confirms a flagged item. | You read the whole tab and every unchecked item is right. | The same as **Confirm**, for each item. |
| **Edit**, then **Save** | Saves your values as Confirmed. | Something is wrong. | Can reach other recipes. See [Edit a line](#edit-a-line). |

When **Confirm N on this tab** confirms wordings too, the review bar says how many, such as "Also
confirms 6 wordings for later recipes." Lines with the same wording count once. Flagged lines and
wordings that are already Confirmed do not count.

After a confirm, a toast says "Confirmed." with **Undo** (1):

![The toast "Confirmed." with its Undo button](../images/guide/review-enrichment-toast.png){ width="320" }

If the confirm left the recipe with nothing to check, the toast says "Confirmed. This recipe is now
Ready, so it joins the Grocery List and fridge matching."

### What confirming changes

| What | Change |
| --- | --- |
| The facts | Confirmed, with `confirmed_by` "editor" (never your email, because recipes are public). Each fact that you confirm keeps the provenance and confidence that enrichment gave it. |
| A line's weight and nutrition | A weight from a volume or a count, and the line's nutrition, show only for a Confirmed conversion with a confidence of at least 0.8 (the Confidence Threshold). So confirming a line can give it a weight and add it to **Nutrition per serving**. See [Amounts, scaling and units](../concepts/amounts-scaling-and-units.md). |
| An unconfirmed Canonical Ingredient | Confirmed in the same batch. The **new** label goes from every line that uses it, in every recipe. |
| The line's wording | Confirmed in the Wording Cache for this Canonical Ingredient, unless an Editor confirmed that wording before. Future enrichment then offers only this Canonical Ingredient for the wording. Other lines with the wording do *not* change. |
| Substitutions | Confirmed substitutes show under the line to every viewer and can be used as a swap. |
| The recipe | Ready if nothing of the Original is left to check. Our Version becomes Ready if it was Awaiting Review and nothing of its own is left. |
| Needs Review | The counts go down. |

### Undo a confirm

Select **Undo** on the toast before it goes.

| Undo reverses | Undo does not reverse |
| --- | --- |
| Each fact that the batch confirmed: it is unconfirmed again. | A fact that was already Confirmed before the batch. |
| Each Enrichment Issue that the batch resolved: it is open again. | A wording that the batch confirmed in the Wording Cache: it stays Confirmed. |
| Each Canonical Ingredient that the batch confirmed and that no other batch confirmed since. | An edit. Edits have no Undo. |
| Ready, if this batch made the recipe (or its Our Version) Ready: it goes back to **Awaiting Review**. | Ready that came from something else, such as setting the recipe's own Difficulty. |

If you are offline, **Undo** is off and the toast says "You’re offline. Undo once you’re back
online." If Undo cannot reach Plateful, the toast says "Couldn’t reach Plateful. Try again." and
keeps **Undo**.

## Edit a line

Use **Edit** when a line's parse, Canonical Ingredient, FDC food, portion or weight is wrong.

!!! warning "An edit is not undoable, and it can change other recipes"
    An edit has no **Undo**. To reverse it, edit the line again. A new Canonical Ingredient, FDC
    food or portion changes every line in the Collection with the same wording. Read
    [Facts and how changes propagate](../concepts/facts-and-propagation.md) before you change one.

1. Open the line's sheet.
2. Select **Edit**. The form opens with the first field selected.

   ![The top of the line form: Line fields, Canonical Ingredient and the FDC food search](../images/guide/review-enrichment-line-form.png){ width="320" }

3. Change the **Line** fields (1), if necessary.
4. Choose the Canonical Ingredient (2).
5. Choose the FDC food (3), the portion and the weight choice.

   ![The bottom of the line form: Portion, Weight and Save](../images/guide/review-enrichment-food-form.png){ width="320" }

6. Select **Save** (6).

**Result:** The sheet closes and a toast says "Saved as Confirmed." If other recipes changed, the
toast adds "N other recipes with the same wording changed too." If the recipe is now Ready, it adds
"This recipe is now Ready, so it joins the Grocery List and fridge matching."

### The Line fields

| Field | What to type | Notes |
| --- | --- | --- |
| **Amount** | A number: "2", "1.5", "1 1/2", or a fraction glyph such as "½". | Leave it empty for no amount, as in "to taste". |
| **Up to** | The upper end of a range, such as 3 for "2–3". | Leave it empty for a single amount. It cannot be below **Amount**. |
| **Unit** | The unit as written, such as tbsp, cup, cloves, can. | Empty for a count with no unit ("2 eggs"). |
| **Name** | The ingredient's name, such as "butter". | Required. The name is the line's *wording*. If you change the wording, you must choose a Canonical Ingredient. |
| **Preparation** | How it is prepared, such as "minced" or "cooked". | Optional. The preparation decides which other lines take an FDC food that you pick. |
| **Comment** | Any other remark on the line, such as "or to taste". | Optional. Empty it to clear the comment. A comment that starts with a package size, such as "796 ml" on "1 can crushed tomatoes", gives the Grocery List the can's size. If you clear it, the Grocery List shows the can without a size. |

### The Canonical Ingredient choices

Under **Canonical Ingredient**, type in **Find or create one** to search by name.

![The Canonical Ingredient choices with a new one being created, and the note that says what it reaches](../images/guide/review-enrichment-new-canonical.png){ width="320" }

| Option | What it does | When to use it | What it changes elsewhere |
| --- | --- | --- | --- |
| **Keep** *name* (1) | Keeps the line's Canonical Ingredient. | The Canonical Ingredient is right. | Nothing, unless you pick a new FDC food or portion. If the Canonical Ingredient was unconfirmed, the save confirms it. |
| The current one again (the chip with its name only) | Keeps the same Canonical Ingredient, but shares it with every line with this wording. | An earlier save said some recipes "weren’t updated", or you want every line with this wording to match it again. | Every line in the Collection with this wording takes it. |
| Another existing one | Matches the line to it, and confirms it if it was unconfirmed. | Enrichment chose the wrong one, for example *ice cream* for "cream". | Every line in the Collection with this wording takes it. |
| **New:** *name* (2) | Creates a Canonical Ingredient, Confirmed. Fill in **New name**, **Family** (a lowercase word that groups it, such as rice or dairy) and **Store Category** (3). | Nothing in the list fits. | Every line in the Collection with this wording takes it. It appears in Kitchen settings and on the Grocery List in its Store Category. |

When you choose anything other than **Keep**, a note (4) says what it reaches. For **New:**, it says
"Every line worded like this one, in every recipe, will use the new Canonical Ingredient." For an
existing one, it names it, for example "Every line worded like this one, in every recipe, will use
butter."

If you change the **Name** to a new wording, **Keep** is not offered. The form says "The name’s
wording changed, so choose its Canonical Ingredient." If an Editor already confirmed a Canonical
Ingredient for the new wording, the form chooses it for you.

!!! note "A line with no Canonical Ingredient"
    A line with no Canonical Ingredient has no match, so it has no FDC food. The form shows **Keep
    none** and no FDC food picker. Such a line goes under "Other" on the Grocery List. You cannot
    rename a Canonical Ingredient in the app: create a new one and pick it instead.

### The FDC food and portion

| Control | What it does |
| --- | --- |
| **Find an FDC food** (3) | Searches the FDC Snapshot (2 to 60 characters). It starts with the Canonical Ingredient's name. |
| Food choices | Up to 10 foods, each with its dataset (Foundation or SR Legacy). A food is required: if none fits, choose the closest. |
| Default food | After you choose another existing Canonical Ingredient, the picker chooses the FDC food of another line in the Collection with that Canonical Ingredient (a Confirmed one first) and says "Chose …, the food the Collection gives this Canonical Ingredient." Check it: it ignores preparation. A new Canonical Ingredient has no default. |
| **Portion** (4) | The food's household measures with their gram weight, such as "1 tbsp (14.2 g)", and **No portion**. |
| Misfit note | If the portion is the wrong kind for the line's unit (a clove for "1 tbsp garlic"), the form says, for example, "This portion is counted in clove, but the line is in tbsp, so the line gets no weight." You can still save. |

| Portion option | What it does | What it changes elsewhere |
| --- | --- | --- |
| A portion that fits the unit | The line gets a weight and nutrition. | Other lines with the wording and the same preparation take the food, and this portion where it fits their unit, or else the food's portion that fits. |
| A portion that does not fit | The line has no weight or nutrition. | As above. |
| **No portion** | The line has no weight or nutrition. | Other lines take the food and a portion that fits them. A line that no portion fits gets an Enrichment Issue asking for one. |

### The Weight choice

**Weight** (5) shows only when you keep the Canonical Ingredient and the portion gives something to
convert by.

| Option | What it does | When to use it | What it changes elsewhere |
| --- | --- | --- | --- |
| **Convert to a weight** | Metric and US units, the Grocery List and nutrition can show the line as a weight. | Usually. | Only this line. |
| **Keep the written unit** | The line stays in its written unit ("kept in the written unit by an editor"). It keeps its weight for nutrition. | A weight is unhelpful, such as for a pinch of saffron. | Only this line. |

### What a line edit saves

| What | Result |
| --- | --- |
| This line's parse | Your values, Confirmed, provenance `editor`, confidence 1. |
| This line's match and conversion | Confirmed. If you kept them, they keep their provenance; if you picked a new Canonical Ingredient, food or portion, they are yours. |
| This line's open Enrichment Issues | Resolved. |
| Other lines | Only if you picked a new Canonical Ingredient, FDC food or portion. See [Facts and how changes propagate](../concepts/facts-and-propagation.md). |

If another recipe changed at the same time, the toast says "N other recipes with the same wording
weren’t updated. Choose *name* again for this line to retry." If a recipe would be too big to
store, it says "N other recipes with the same wording are too big to update."

## Edit a step

1. Open the step's sheet.
2. Select **Edit**.

   ![The step form: Step Portions and a timer](../images/guide/review-enrichment-step-form.png){ width="320" }

3. Change the fields.
4. Select **Save**.

| # | Field | What to type | Rules |
| --- | --- | --- | --- |
| 1 | **Step Portions**, one field for each line the step names, labelled with the words and the line ("the butter", butter) | How much of the line this step uses: 1 is all of it, 1/2 half. | Above 0 and at most 1. Across all the recipe's steps, each line's portions must add up to at most 1, or the save is refused ("The steps use more than all of …"). |
| 2 | **Timer "…"**: **From, minutes** and **To, minutes** | The timer's range in minutes. | Above 0, and **To** not below **From**. A timer need not match the step's words. |

You cannot add or remove segments. Edit is not offered for a step with no Step Portions and no
timers.

You cannot change a temperature here. If enrichment read one in the wrong scale, rewrite the step in
[Our Version](our-version.md) with the scale in its words, for example "200°C".

A Step Portion changes the amount that the step shows: "Melt **1 tbsp** butter" for a portion of
0.5 of "2 tbsp butter". It changes nothing in other recipes.

## Edit substitutions

1. In **Substitutions**, select the line's substitutions.
2. Select **Edit**.

   ![The substitution form: Ratio, Note and the FDC food search](../images/guide/review-enrichment-substitution-form.png){ width="320" }

   ![The foot of the substitution form: Portion, Save and Remove](../images/guide/review-enrichment-substitution-foot.png){ width="320" }

3. Change the fields of one substitute.
4. Select **Save** (5) for that substitute, or **Remove** (6) to remove it.

| # | Field | What it does |
| --- | --- | --- |
| 1 | **Ratio** | How much substitute to use for each 1 of the line, such as 0.75. Above 0 and at most 10. |
| 2 | **Note** | A short tip shown with the substitute, such as "add a pinch more salt". |
| 3 | **Find an FDC food** | The substitute's FDC food. It starts from the substitute's wording. |
| 4 | **Portion** | The substitute's portion. Choose one that fits the *line's* unit, because the substitute replaces the line's amount. If it does not fit, the form says, for example, "This portion is a volume, but the line is in clove, so the substitute gets no weight." You can still save. |

Each substitute saves on its own. When a line has more than one, the form says "Save each substitute
on its own." Removing the last substitute leaves the line with none. A substitute's food and portion
change only that substitute: no other line or recipe. The substitute has no Weight choice; that is
the line's. To add a substitute, use [Our Version](our-version.md#substitutes).

## Confirm or set the Suggested Difficulty

The **About** tab shows **Suggested Difficulty** as a Review Item while the recipe has no Difficulty
of its own.

![Tomato Lentil Soup's About tab with the Suggested Difficulty item and the review bar](../images/guide/review-enrichment-suggested-difficulty.png){ width="320" }

| # | Control | What it does |
| --- | --- | --- |
| 1 | **About** tab, with its count | Shows the recipe's details. The count is the number of Review Items left to check on this tab. |
| 2 | **Suggested Difficulty** (empty circle) | The unchecked Review Item: Prep, Cook and Cleanup with their **Total**, labelled **Suggested**. Select it to open its sheet. |
| 3 | Review bar | What is left on this tab, and **Confirm N on this tab**, which confirms the suggestion with the other unchecked items. |

| Option | What it does | What it changes elsewhere |
| --- | --- | --- |
| **Confirm** | Accepts the suggestion. The Card and the recipe no longer label it "Suggested". | The Difficulty filters use it. Edit still shows no Difficulty of the recipe's own. |
| **Edit**, rate **Prep**, **Cook** and **Cleanup**, **Save** | Saves your rating as the recipe's Difficulty and as the confirmed suggestion. All three are required. | The Card and filters show your rating. |
| Set a Difficulty in [Edit](edit-a-recipe.md#difficulty) | Sets the recipe's own Difficulty. The suggestion stops being a Review Item. | The same. |

See [Difficulty](../concepts/difficulty.md).

## Settle each kind of Enrichment Issue

An open issue flags its Review Item. You settle it in one of two ways: **Accept correction** (or
**Confirm**), or an edit.

| Issue (example reason) | Who raises it | On | How to settle it |
| --- | --- | --- | --- |
| A quantity correction ("2 → 3") | Enrichment | The line's parse | **Accept correction**, or **Edit** the amount. |
| An optional correction | Enrichment | The line's parse | **Accept correction**, or **Edit**. |
| A new Canonical Ingredient ("nothing → butter", "new Canonical Ingredient butter (butter, Dairy)") | Enrichment | The line's match | **Accept correction** to accept the new one, or **Edit** to pick another. |
| A doubt about the match ("nothing → *name*", with enrichment's doubt as the reason) | Enrichment | The line's match | **Accept correction**, or **Edit**. |
| A correction ("margarine → butter", as in the seeded Green Beans) | Enrichment | The line's match | **Accept correction**, or **Edit**. |
| "olive oil has no match: pick its Canonical Ingredient, or confirm the line as it is" | Enrichment | The line's match | **Edit** the line to pick a Canonical Ingredient, or **Confirm** the line as it is. It then goes under "Other" on the Grocery List, as written. |
| "An editor picked … for …, but none of its portions fits its unit, …: pick a portion for it." | An FDC food pick on another line with the same wording | The line's conversion | Only an **Edit** that picks a portion. **Confirm** leaves it open. |
| "An editor picked … for … on a line prepared …. This line …, so it may need another FDC food: pick one for it." | A pick on another line with the same wording but another preparation | The line's match | Only an **Edit** of the line. |
| "Mentions *name*, which Our Version removed" (or "changed") | An Our Version save, or re-enrichment | An Our Version step | **Confirm** the step as it is, or edit the step in Our Version. |
| "Step N uses *name* too, so this step has what's left of it" | Enrichment of Our Version's steps | An Our Version step | **Confirm**, or edit a step. |
| "Step N uses *name* too: together more than all of it" | A change to the Original's steps, or re-enrichment | Each Our Version step that uses the line | Only an edit: bring the line back within 1 in either step, or edit or remove the Our Version step. |

An issue that proposes no correction has no "before → after". The table says whether **Confirm**
settles it. When only an edit settles every open issue on an item, the sheet offers no **Confirm**. If
an item also has a correction, **Accept correction** settles the correction and leaves the edit-only
issue open, so the item stays flagged.

### Flagged Our Version steps

The review sheet cannot edit an Our Version step. When only an edit can settle a flagged Our Version
step, its sheet says "Only an edit settles this: change the step in Edit, under Our Version." See
[Edit steps](our-version.md#edit-steps).

## When the recipe becomes Ready

```mermaid
stateDiagram-v2
    [*] --> Pending: Saved
    Pending --> AwaitingReview: Enriched (Add a recipe, or a model read the page)
    Pending --> Ready: Enriched (bulk import)
    AwaitingReview --> Ready: The last Original Review Item is checked
    Ready --> AwaitingReview: Undo of the batch that made it Ready
```

| The recipe becomes Ready when … | Can Undo move it back? |
| --- | --- |
| A confirm leaves no Original Review Item to check. | Yes: **Undo** of that batch moves it back to **Awaiting Review**. |
| An edit leaves no Original Review Item to check. | No. |
| You set the recipe's own Difficulty in Edit and that was the last item. | No. |

Our Version's Review Items do not keep the recipe from Ready. Our Version has its own
[Our Version Status](our-version.md#our-version-status).

## Problems

| Message | Cause | What to do |
| --- | --- | --- |
| "This recipe changed on another device. Showing the newer version." | Another device changed the recipe first. Nothing was saved. | Check the newer recipe, and do the change again if it is still needed. |
| "Only the household’s editors can review recipes. Sign in again." | Your session ended. | Sign in again. |
| "Couldn’t reach Plateful. Try again." | The network or the API failed. | Try again. An open edit form keeps what you typed. |
| "Choose an FDC food for this line: the closest one if none fits." | A line with a Canonical Ingredient needs a food. | Choose a food. |
| "Give the new Canonical Ingredient a family and a Store Category." | A field of the new Canonical Ingredient is empty. | Fill in **Family** and choose a **Store Category**. |
| "The steps use more than all of …" | The Step Portions add up past 1. | Lower a portion in this or another step. |

## Related

- [Add a recipe and check it](../getting-started/add-and-validate-a-recipe.md)
- [Facts and how changes propagate](../concepts/facts-and-propagation.md)
- [Recipe lifecycle](../concepts/recipe-lifecycle.md)
- [Our Version](our-version.md)
