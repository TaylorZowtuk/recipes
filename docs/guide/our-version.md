# Our Version

Keep the household's own changes to a recipe's ingredients and steps, without changing the Original.

!!! info "Editors only"
    Only Editors change Our Version. Every viewer, Visitors too, sees it: the recipe view shows Our
    Version by default.

[Our Version](../reference/glossary.md) is a layer on top of the
[Original](../reference/glossary.md). It can edit, remove and add lines and steps, hold the
household's own substitutes for a line, and carry a note. Each recipe has at most one Our Version.
To understand how the two layers fit together, read
[Our Version and the Original](../concepts/our-version-and-original.md).

## Before you start

- Sign in as an Editor and be online.
- The recipe is enriched. A recipe that shows **Enrichment pending** has no Our Version section in
  Edit.

## See Our Version in a recipe

The seeded Lemon Herb Roast Chicken has an Our Version: less salt, garlic in place of the thyme, an
edited step and a note.

![The roast chicken's ingredients with "was 1 tsp" under the salt and "added in Our Version" under the garlic](../images/guide/our-version-ingredients.png){ width="320" }

![The roast chicken's Steps tab, with "changed in Our Version" under step 3](../images/guide/our-version-steps.png){ width="320" }

| Marker | Where | Meaning |
| --- | --- | --- |
| "was 1 tsp" (ingredients, 1) | Under an edited line | Our Version changed only the amount or unit. The old amount shows with the same Adjust choices. |
| "was *original line*" | Under an edited line | Our Version changed the name, preparation or comment. The Original line shows as written. |
| "added in Our Version" (ingredients, 2) | Under an added line or step | Our Version added it. |
| "changed in Our Version" (steps, 2) | Under an edited step | Our Version replaced the step's text. |
| (nothing) | — | A removed line or step is not shown. |
| **Our Version** heading and the note | **About** tab | The note that Our Version carries. |

An edited or added step shows as you wrote it, with no timers and no scaled amounts, until
enrichment segments it. In the image, step 3 has no review mark and no amounts for this reason.

### Show the Original

1. Select **Adjust**.
2. Under **Version**, select **Original** (2). Select **Our Version** (1) to go back.

   ![The Adjust sheet with the Version choice: Our Version and Original](../images/guide/our-version-adjust.png){ width="320" }

3. Select **Done**.

The choice stays on this device and resets when you leave the recipe. Switching the version also
resets any swaps. See [Adjust a recipe](adjust.md).

## Open the Our Version editor

1. Open the recipe.
2. Select **Edit**.
3. Scroll to **Our Version**.

![The Our Version ingredients in Edit, with the Added, Removed and Changed marks, a row's actions and Add a line](../images/guide/our-version-editor.png){ width="320" }

![The Our Version steps in Edit, with a Changed step, Add a step, the Note and Remove Our Version](../images/guide/our-version-editor-steps.png){ width="320" }

| # | Control | What it does |
| --- | --- | --- |
| 1 | **· Added** | The line is one Our Version adds. |
| 2 | **· Removed** | Our Version removes this line. It stays in the list, struck through, with **Restore**. |
| 3 | Row actions | **Edit**, **Substitutes** (lines only), **Remove**, **Add after**, and **Restore** for an edited or removed row. |
| 4 | **· Changed** | Our Version edits this line. |
| 5 | **Add a line** | Adds a line at the end of the list, or of the Component. |
| 6 | **· Changed** (step) | Our Version edits this step. |
| 7 | **Add a step** | Adds a step at the end. |
| 8 | **Note** | Free text that shows on the **About** tab, up to 5000 characters. |
| 9 | **Remove Our Version** | Removes the whole Our Version on save. |

The editor shows the effective lines and steps: the Original with your changes applied. Above the
steps, a hint says "Changed steps show as you wrote them, without timers or scaled amounts, until
enrichment runs."

!!! note "Nothing saves until Save N changes"
    Each sheet's **Done** puts the change in the Draft only. Select **Save N changes** at the foot
    of Edit to save Our Version with the other changes. **Cancel** discards everything.

## Edit lines

### Edit or add a line

1. Select **Edit** on the row, or **Add after** or **Add a line**.

   ![The Our Version line sheet for "½ tsp kosher salt" with Amount and Done](../images/guide/our-version-line-sheet.png){ width="320" }

2. Fill in the form. It is the same form as a Review line edit: **Amount** (1), **Up to**, **Unit**,
   **Name**, **Preparation**, **Comment**, **Canonical Ingredient**, **FDC food**, **Portion** and
   **Weight**.
   See [The Line fields](review-enrichment.md#the-line-fields) for every field and choice.
3. Select **Done** (2).

| Rule | Why |
| --- | --- |
| An added line must have a Canonical Ingredient ("Choose the line’s Canonical Ingredient."). | A line with no Canonical Ingredient can't be shopped or weighed. |
| A line with a Canonical Ingredient needs an FDC food. | It gives the line its weight and nutrition. |
| The line's text is built from its fields, such as "2 can diced tomatoes, drained". | The app shows a line's parse, so free text could only disagree with it. |
| Nothing is parsed or guessed: your fields are the line's facts, Confirmed, provenance `editor`. | The line is ready to scale, shop and weigh at once. |

!!! warning "A new Canonical Ingredient, FDC food or portion reaches every recipe"
    In Our Version as in review, picking a new Canonical Ingredient, FDC food or portion fixes the
    line's wording for the whole Collection. Other recipes' lines with the same wording change on
    save. See [Facts and how changes propagate](../concepts/facts-and-propagation.md).

### Remove, restore and reorder

| Action | On an Original line | On an added line |
| --- | --- | --- |
| **Remove** | Marks it **Removed**. It stays in the list so you can restore it. Its substitutes are kept for **Restore**. | Drops it. Lines added after it follow the line before it. |
| **Restore** | Brings back the Original line as the Original has it (also for an edited line). | — |
| **Add after** | Adds a line directly after this one, in the same Component. | The same. |

You cannot move a line. To put a line somewhere else, remove it and add it again where you want it.

### What a line change does to the steps

When Our Version removes a line, or changes an edited line's name or Canonical Ingredient, each
unchanged step that mentions that line gets an Enrichment Issue: "Mentions parsley, which Our Version
removed". In such a step, the words for a removed line show as plain text with no amount. A change of
amount, unit, preparation or comment alone does not flag a step: "half the garlic" still reads right
with 4 cloves.

To settle the issue, confirm the step as it is in the recipe view, or edit the step in Our Version.

## Substitutes

A line's household substitutes replace the recipe's own substitutes on that line.

1. Select **Substitutes** on the line's row.

   ![The Substitutes sheet for "2 lemons, halved" with a new substitute's Canonical Ingredient search, its Ratio, Add a substitute and Done](../images/guide/our-version-substitutes-sheet.png){ width="320" }

2. Select **Add a substitute** (3), or change a substitute that is there.
3. For an added substitute, choose its Canonical Ingredient in **Find or create one** (1).
4. Set **Ratio** (2), **Note**, the FDC food and the portion.
5. Select **Done** (4).

| Field | Rules |
| --- | --- |
| Canonical Ingredient | Required for an added substitute. It can be an existing or a new one, but not the line's own ("A substitute can’t be the line’s own Canonical Ingredient."). The substitute is named after it. |
| **Ratio** | How much to use for each 1 of the line, above 0 and at most 10. |
| **Note** | Optional. |
| FDC food | Required ("Choose an FDC food for this substitute: the closest one if none fits."). An added substitute's search starts from its Canonical Ingredient's usual food. A substitute kept from the recipe starts from its wording. |
| Portion | Optional. If it does not fit the line's unit, the form says so and the substitute gets no weight. You can still save. |
| How many | Up to 5 substitutes on one line. |

| Option | What it does | What it changes elsewhere |
| --- | --- | --- |
| Keep the recipe's substitutes as they are | The line shows the recipe's substitutes, as the Original has them. | Nothing. |
| Change, add or remove some | The line shows your list, Confirmed with provenance `editor`. | Every viewer sees them under the line and can cook with one as a swap. Fridge matching uses them. A Pantry Staple substitute covers its need in the Fridge. |
| **Remove** every substitute | The line shows none, even if the recipe gave some. | Fridge matching uses none for this line. |

Substitutes never mark the line **Changed**, never change the Our Version Status, and never reach
another recipe.

## Edit steps

1. Select **Edit** on a step's row, or **Add after** or **Add a step**.

   ![The Our Version step sheet with the Step field and Done](../images/guide/our-version-step-sheet.png){ width="320" }

2. Type the step's text in **Step** (1), up to 2000 characters.
3. Select **Done** (2).

### Why an edited step waits for enrichment

The API cannot read a step's text on save. Segments (which words name a line, a timer or a
temperature) come only from enrichment, which an operator runs (see
[Enrichment and the Fallback Chain](../operate/enrich-and-fallback.md)). So:

| Until enrichment runs | After enrichment runs | After an Editor confirms it |
| --- | --- | --- |
| The step shows your text as written: no timers, no scaled amounts, no review mark. | The step is a Review Item on the **Steps** tab, with segments and uses, counted in Needs Review. | The step has timers and scaled amounts like any other. |

If you give an Original step its own text back, it is no longer an edit. A step whose text does not
change keeps the segments that enrichment gave it.

## The note

Type in **Note**. The note shows on the **About** tab under **Our Version**, only while Our Version
is shown. A note alone is enough to save an Our Version.

## Our Version Status

The recipe's Enrichment Status stays Ready through all of these states, so the recipe stays on the
Grocery List and in fridge matching. The app shows the status by its effects, not as a label.

```mermaid
stateDiagram-v2
    state "Our Version" as OurVersion {
        state "Awaiting Review" as AwaitingReview
        [*] --> Ready: Saved with no new or changed step
        [*] --> Pending: Saved with a new or changed step
        Ready --> Pending: A step is added or edited
        AwaitingReview --> Pending: A step is added or edited
        Pending --> AwaitingReview: Enrichment segments the steps
        Pending --> AwaitingReview: Saved with no new or changed step left
        AwaitingReview --> Ready: Nothing is left to check
        Ready --> AwaitingReview: An Enrichment Issue opens
        Ready --> AwaitingReview: Undo of the batch that made it Ready
    }
    OurVersion --> [*]: Remove Our Version (from any status)
```

If Our Version becomes Awaiting Review with nothing left to check, it becomes Ready at once.
**Remove Our Version** also settles its open Enrichment Issues.

| Status | Meaning | What you see |
| --- | --- | --- |
| Pending | A new or changed step waits for enrichment. | The step shows as written, with "changed in Our Version" or "added in Our Version" and no review mark. |
| Awaiting Review | Our Version has Review Items left to check. | Our Version items on the **Steps** or **Ingredients** tab; the Card counts them under Needs Review, with no **Awaiting Review** badge (that badge is for the recipe). |
| Ready | Nothing of Our Version is left to check. | No Our Version review marks. |

Issues that make a Ready Our Version Awaiting Review:

- a removed or renamed line that an unchanged step mentions;
- a wording that an Editor fixed on another line with another preparation, which gives this line a
  new Canonical Ingredient and leaves its food unconfirmed;
- a wording that an Editor fixed on another line with the same preparation, when none of the food's
  portions fits this line's unit;
- a line whose Step Portions add up past 1 across the effective steps, after the Original's steps
  changed.

See [Settle each kind of Enrichment Issue](review-enrichment.md#settle-each-kind-of-enrichment-issue).

### Review Our Version's items

1. Open the recipe. Keep **Version** at **Our Version**.
2. Open the item on the **Ingredients** or **Steps** tab.
3. Select **Confirm**, or **Edit** for an Our Version line.

| Our Version item | In the review sheet |
| --- | --- |
| A line | **Edit** saves at once, Confirmed, as an Our Version save of that line would. |
| A step | **Confirm** only. To change it, edit its text in Edit, under Our Version. That makes Our Version Pending again. |
| A line's household substitutes | Not shown for review: you change them in Edit. |

## Remove Our Version

!!! warning "Removing Our Version deletes it"
    Saving after **Remove Our Version** deletes every edited and added line and step, the household
    substitutes and the note. You cannot undo it.

1. In Edit, select **Remove Our Version**.
2. Confirm "Remove Our Version? Saving then shows the Original only."

   The section says "Saving removes Our Version and shows the Original." To change your mind, select
   **Keep Our Version**.

3. Select **Save N changes**.

**Result:** The recipe shows the Original only. Our Version's open Enrichment Issues are settled. A
later Our Version never reuses the ids of lines and steps that this one added, so an old issue or
Step tick never lands on a new line or step.

## When the Original changes

The Original's text never changes: there is no re-ingest. But its *facts* can change:

| Change to the Original | Effect on Our Version |
| --- | --- |
| An Editor edits an Original step's Step Portions in review | If a line's portions now add up past 1 across the effective steps, each Our Version step that uses the line gets an Enrichment Issue, and a Ready Our Version becomes Awaiting Review. |
| Re-enrichment of the Original | Our Version's own facts stay. Unchanged steps whose facts are replaced lose their old issues, then get new ones if they mention a line that Our Version removed or renamed, or use a line past 1. |
| An Editor fixes a wording in another recipe | Our Version lines with that wording change, as Original lines do. See [Facts and how changes propagate](../concepts/facts-and-propagation.md). |
| The recipe is deleted | Our Version goes with it. |

## Problems

| Message | Cause | What to do |
| --- | --- | --- |
| A message under a line or step row | The API refused that line or step, for example "Needs a Canonical Ingredient choice". | Edit the row and fix it, then save again. |
| "Save fewer changed lines at once" | One save fixes too many wordings or Canonical Ingredients. | Save in two parts. |
| "An edited recipe is at most … bytes as JSON" | Our Version is too big to store. | Shorten it. |

## Related

- [Our Version and the Original](../concepts/our-version-and-original.md)
- [Review enrichment](review-enrichment.md)
- [Edit a recipe](edit-a-recipe.md)
