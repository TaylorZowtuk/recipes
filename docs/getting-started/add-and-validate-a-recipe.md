# Add a recipe and check it

In this tutorial, you add a recipe from a website and follow it until it is ready to cook and shop
for. At the end, you check it on its Card, in the recipe view, on the Grocery List and in the Fridge.

!!! info "Editors only"
    You must be signed in as an Editor. See [Roles and sign-in](../guide/roles-and-sign-in.md).

## The path

```mermaid
flowchart LR
    A[1. Paste the<br/>address] --> B[2. Review what<br/>ingest found]
    B --> C[3. Photo and<br/>Focal Point]
    C --> D[4. Save]
    D --> E[Pending]
    E -->|5. operator runs<br/>enrichment| F[Awaiting Review]
    F -->|6. check each<br/>Review Item| G[Ready]
    G --> H[7. Check Card, recipe,<br/>Grocery List, Fridge]
```

| Step | Who | Time |
| --- | --- | --- |
| 1–4. Add the recipe | You, in the app | 2 minutes |
| 5. Enrichment | The operator, with a CLI on their computer | When they next run it |
| 6. Review | You, in the app | 2–10 minutes |
| 7. Check | You, in the app | 2 minutes |

The screenshots use the synthetic Collection from `make dev` and its fake web at
`https://plateful.test/`. From step 5, they show the synthetic recipe **Garlic Butter Green Beans**,
which waits for review.

## Before you start

- Be online.
- Find one recipe page on a website. Copy its address.

## 1. Paste the address

1. Select **Account**.
2. Select **Add a recipe**.
3. Paste the address in **Recipe web address** (1).
4. Select **Fetch** (2).

   ![Add a recipe with an address in the field, and the Fetch button and the Waiting to be added list marked](../images/getting-started/add-and-validate-fetch.png){ width="320" }

**Result:** After a few seconds, the review screen opens.

If a message shows, or the recipe goes to **Waiting to be added** (3), see
[Add a recipe: Messages](../guide/add-a-recipe.md#messages) and
[Waiting to be added](../guide/add-a-recipe.md#waiting-to-be-added).

## 2. Review what ingest found

The review screen shows the Original: the recipe exactly as the page gives it. You cannot change the
text here.

![The review screen with the hero plate, the title and the photo picker marked](../images/getting-started/add-and-validate-review.png){ width="320" }

1. Read the title (2) and the site name.
2. Scroll down. Read the Prep, Cook and Total times and the Yield.
3. Read the **Ingredients** tab. Select **Steps** and read the steps.
4. Compare them with the page.

**Result:** You know that ingest captured the recipe correctly.

!!! tip
    If ingest captured the recipe badly, select **Start over**. You can fix small problems in the
    lines and steps later in [Our Version](../guide/our-version.md). The Original never changes after
    you save.

## 3. Choose a Preview Photo and its Focal Point

1. Wait until the photos are in. "Getting the photos…" changes to "N photos".
2. Select a photo (3 in the review screen image). Or select **No photo** for the Empty Plate.
3. Scroll to the large photo. Drag the ring (1) to the part of the food to show.
4. Look at the small plate (2) and the plate at the top (1 in the review screen image). They show the
   round crop.

   ![The Focal Point picker, with the Focal Point ring and the small round preview marked](../images/getting-started/add-and-validate-focal.png){ width="320" }

**Result:** The plates show the food where you want it.

## 4. Rate it, tag it and save it

1. Optional: in **Difficulty** (1), rate **Prep**, **Cook** and **Cleanup** from 1 to 3. Rate all
   three, or none.
2. Optional: in **Tags** (2), type tags with commas between them, for example `weeknight, rice`.
3. Select **Save recipe** (3).

   ![Difficulty rated, two tags typed and the Save recipe button marked](../images/getting-started/add-and-validate-save.png){ width="320" }

**Result:** The Collection opens. Your recipe's Card shows **Enrichment pending** (1).

![The new recipe's Card with the Enrichment pending badge marked](../images/getting-started/add-and-validate-pending-card.png){ width="200" }

The recipe is **Pending**. It has no facts yet, so Plateful shows it as written. The image shows
another Pending recipe from the synthetic Collection, which looks the same:

![A Pending recipe, with the note under Adjust and the ingredient lines marked](../images/getting-started/add-and-validate-pending-recipe.png){ width="320" }

| # | What you see | Why |
| --- | --- | --- |
| 1 | **Adjust** is off: "Scaling and units are ready once this recipe is enriched" | Plateful cannot scale or convert a line until enrichment parses it |
| 2 | Lines as written, with no markers | No facts, so nothing to review yet |

You can already cook it and add it to a day of the Week Plan. It is not on the Grocery List yet.

## 5. Enrichment runs

Enrichment reads each line and step and adds structured facts: the amount, unit and ingredient of
each line, its Canonical Ingredient and FDC food, conversions, substitutions that the recipe states,
the ingredients each step uses, timers, and a Suggested Difficulty.

Enrichment is **not** automatic. The operator runs the `enrich` CLI on their computer, with a model
answering a Work Packet. Ask your operator to run it, or see
[Enrichment and the Fallback Chain](../operate/enrich-and-fallback.md).

**Result:** The recipe is **Awaiting Review**. The **Needs Review** chip (1) on the Collection counts
it.

![The Collection with the Needs Review chip marked](../images/getting-started/add-and-validate-needs-review-chip.png){ width="320" }

1. Select **Needs Review**.

   The Collection shows only recipes that have something to check, Awaiting Review first.

   ![A Card under Needs Review, with the Awaiting Review badge and the count to check marked](../images/getting-started/add-and-validate-needs-review.png){ width="200" }

   | # | What it shows |
   | --- | --- |
   | 1 | **Awaiting Review**: enrichment ran, and nobody has checked it yet |
   | 2 | "4 to check, incl. 1 flagged": the Review Items left, and how many of them have an Enrichment Issue |

2. Select the Card.

## 6. Check each Review Item

On the recipe, each Review Item is marked. The **Ingredients** and **Steps** tabs show a count of what
is left on them.

![The recipe Awaiting Review, with a flagged ingredient line, the count left on this tab and the Confirm button marked](../images/getting-started/add-and-validate-review-bar.png){ width="320" }

| # | Control | What it does |
| --- | --- | --- |
| 1 | A flagged line | An Enrichment Issue: enrichment changed something, or found no match for the line, and says why. Select it to see the issue and settle it. |
| 2 | "3 to check, incl. 1 flagged" | What is left **on this tab** |
| 3 | **Confirm N on this tab** | Confirms every unflagged item on this tab at once. Flagged items are left: select each one. |

1. Select each marked line. Check its amount, unit, ingredient and conversion in the sheet.
2. If an item is wrong, edit it in the sheet. If it is right, confirm it.
3. Select the flagged item. Read the issue. Accept the correction, or edit it. If the line
   has no match, pick its Canonical Ingredient, or confirm the line as it is.
4. When every item on the tab is right, select **Confirm N on this tab**.
5. Select **Steps**. Do the same for each step.
6. Select **About**. If the recipe has a Suggested Difficulty, confirm it or set your own.

The full controls and the impact of each choice, such as confirming a new Canonical Ingredient, are
in [Review enrichment](../guide/review-enrichment.md). Some fixes reach other recipes: see
[Facts and how changes propagate](../concepts/facts-and-propagation.md).

**Result:** When you check the last item, the app says "Confirmed. This recipe is now Ready, so it
joins the Grocery List and fridge matching." (1).

![The message that the recipe is now Ready, with the Undo button marked](../images/getting-started/add-and-validate-ready-toast.png){ width="320" }

!!! tip
    **Undo** (2) reverses that one confirm, and the recipe goes back to Awaiting Review.

## 7. Check the recipe everywhere

From here, the screenshots show Garlic Butter Green Beans as if you had confirmed its last item.

### On the Card and in the recipe view

1. Open the Collection. The Card has no **Enrichment pending** badge.
2. Open the recipe. Select **Adjust**. Select **2×**. The amounts double.

### On the Grocery List

1. Open the **Week** tab. Add the recipe to a day. See [Week Plan](../guide/week-plan.md).
2. Open the week's Grocery List.

![The Grocery List with a line of the recipe marked, and the note of recipes that are not Ready marked](../images/getting-started/add-and-validate-grocery.png){ width="320" }

| # | What it shows |
| --- | --- |
| 1 | A line matched to a Canonical Ingredient, under its Store Category (here **Dairy**) |
| 2 | "Not on the list until they’re Ready:": planned recipes that are still Pending or Awaiting Review |

Lines with no Canonical Ingredient are under **Other**, with the recipe's name. See
[Grocery List](../guide/grocery-list.md).

### In the Fridge

1. Open the **Fridge** tab.
2. Add an ingredient of the recipe, for example butter (1).

![The Fridge with butter in it, and the recipe that uses it marked](../images/getting-started/add-and-validate-fridge.png){ width="320" }

**Result:** The recipe (2) is in the list. Only Ready recipes match. See [Fridge](../guide/fridge.md).

## How to know each part is right

| Part | Where to check | It is right when | If it is not |
| --- | --- | --- | --- |
| Address | **Add a recipe** | The review screen opens | See [Messages](../guide/add-a-recipe.md#messages) |
| Title, author, site | Review screen | They match the page | **Start over**. After you save, Our Version cannot change these: delete the recipe and add it again. |
| Ingredient lines and steps | Review screen, both tabs | Every line and step is there, in order, with component headings | Delete the recipe later and add it again, or use Our Version |
| Times and Yield | Review screen | They match the page | Our Version cannot change these. Delete and add again. If only the servings are missing or wrong, set them in [Edit a recipe](../guide/edit-a-recipe.md#servings). |
| Preview Photo and Focal Point | Both plates on the review screen | The food is in the round crop | Change it later in [Edit a recipe](../guide/edit-a-recipe.md) |
| Saved | Collection | The Card shows **Enrichment pending** | Read the message on the review screen |
| Enriched | Collection | The **Needs Review** chip counts the recipe | Ask the operator to run enrichment |
| Each line's parse | Review sheet of each line | Amount, unit, ingredient and preparation are right | Edit the item |
| Each line's Canonical Ingredient and conversion | Review sheet of each line | The ingredient and its grams are right | Pick another Canonical Ingredient or FDC food. See [Review enrichment](../guide/review-enrichment.md). |
| Each step | **Steps** tab | Ingredient mentions and timers are right | Edit the step's item |
| Difficulty | Card and **About** tab | Not "Suggested", or the suggestion is confirmed | Confirm it or set your own |
| Ready | Recipe | "This recipe is now Ready" shows. The recipe has no Review Items left. | Check the tabs' counts |
| Scaling | Recipe, **Adjust** | **2×** doubles the amounts | Check the line's parse |
| Grocery List | Week's Grocery List | Its lines are on the list. It is not under "Not on the list until they’re Ready:" | Finish the review |
| Fridge | **Fridge** tab | The recipe shows for one of its ingredients | Check that the line has a Canonical Ingredient |

## Next steps

- [Cook a recipe](cook-a-recipe.md)
- [Plan a week and shop for it](plan-and-shop.md)
- [Our Version](../guide/our-version.md): make the recipe your own
- [Recipe lifecycle](../concepts/recipe-lifecycle.md): why the statuses exist
