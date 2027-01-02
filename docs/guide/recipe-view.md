# Read a recipe

The recipe screen shows one recipe: its header, its **Ingredients**, its **Steps** and its **About**
facts. This page tells you what each part shows, what each marker means, and what changes when you
are signed in as an [Editor](../reference/glossary.md).

To change how the amounts show (scale, units, version), see [Adjust a recipe](adjust.md). To cook
step by step, see [Cooking mode and timers](cooking-mode-and-timers.md).

## Open a recipe

1. Open the **Recipes** tab.
2. Select a Card.

**Result:** the recipe screen opens. Its address is `/recipes/<id>/<title-as-slug>`. If the recipe
gets a new title, the app corrects the address in place. A link with an old title still works.

| What you see | Why | What to do |
| --- | --- | --- |
| **Loading the recipe…** | The app is getting the recipe. | Wait. |
| **There’s no recipe at this address.** and **Browse the Collection** | No recipe has this ID. | Select **Browse the Collection**. |
| **This recipe is no longer in the Collection.** | An Editor removed it while you had it open. | Go back to the **Recipes** tab. |
| **The recipe couldn’t be loaded.** and **Try again** | A network or server error. | Select **Try again**. |
| **Not available offline.** and **Try again** | You are offline and this device has no copy of the recipe. | Go online, then select **Try again**. See [Install and use offline](install-and-offline.md). |

## The header

![The header of Sesame Noodles with Crispy Tofu, with nine callouts](../images/guide/recipe-view-header.png){ width="320" }

| # | Part | What it shows |
| --- | --- | --- |
| 1 | Plate | The Preview Photo, cut to a circle around its Focal Point. With no Preview Photo, the Empty Plate with the title's first letter. |
| 2 | Source site | The website's name. Only a website Source has one. A spreadsheet Source shows nothing here. |
| 3 | Title | The recipe's title, as captured. |
| 4 | Time and energy line | The Stated Time, then `≈ N kcal per serving`, with a warning if the estimate leaves out ingredients that have an amount. Either part can be missing. |
| 5 | Difficulty | Three meters (**Prep**, **Cook**, **Cleanup**) and **Total N/9**. See [Difficulty](../concepts/difficulty.md). |
| 6 | Tags | Every Tag of the recipe, in stored order. |
| 7 | **Adjust** | Opens the Adjust sheet. See [Adjust a recipe](adjust.md). |
| 8 | **Cook** | Opens Cooking mode. It says **Resume** when a step has a Step tick. It is not shown if the recipe has no steps. See [Cooking mode and timers](cooking-mode-and-timers.md). |
| 9 | Tab bar | The app's four tabs. It is not part of the recipe. |

### The time and energy line

| Part | Where it comes from | When it is missing |
| --- | --- | --- |
| Stated Time, for example `30 min` or `1 hr 45 min` | The Source's total time. If there is no total, prep + cook (only when the Source gives both). Rounded to the minute. | The Source gives no total, and does not give both prep and cook. |
| `≈ N kcal per serving` | The Nutrition per serving estimate (see [The About tab](#the-about-tab)). It changes when you swap an ingredient or change the version. It does **not** change with the scale. | The recipe has no servings, is a Ratio Recipe, is Pending, or no line can be weighed. |
| `, N ingredients not counted` | How many lines with an amount the estimate leaves out, so the real number is probably higher. Optional lines count here too, and so does a line that Plateful could not read, because its amount is unknown. It changes with a swap or the version, and **not** with the scale. | Every line with an amount is counted, or there is no kcal. A line with no amount, such as "salt, to taste", gives no warning. |

### The Plate and the Focal Point

The Focal Point is the spot of the photo that the round crop keeps in view. An Editor sets it when
they pick the Preview Photo (see [Edit a recipe](edit-a-recipe.md)). The device works out the crop
each time, so the same point stays in view on a Card and in the header.

If the full-size photo cannot load (for example, offline and not cached), the header shows the
smaller Card photo. If that fails too, it shows the Empty Plate.

## The tabs

The recipe has three tabs: **Ingredients**, **Steps** and **About**. **Ingredients** opens first. On a
keyboard, use the arrow keys, ++home++ and ++end++ to move between tabs. A link to a step (for
example, from a Timer) opens the **Steps** tab at that step.

## The Ingredients tab

![The Ingredients tab of Sesame Noodles, with six callouts](../images/guide/recipe-view-ingredients.png){ width="320" }

| # | Part | What it shows |
| --- | --- | --- |
| 1 | Component heading | The name of a Component, such as **For the sauce**. A recipe with no Components has no headings. |
| 2 | Name | The ingredient's name, as enrichment read it from the line. |
| 3 | Amount | The amount, with your Adjust choices. A dotted underline means that you can select it to see another unit (see [Tap an amount](adjust.md#tap-an-amount-to-change-its-unit)). |
| 4 | Remark | The line's remark, after a comma: here **or to taste**. |
| 5 | Preparation | How to prepare it, after a comma: here **cubed**. |
| 6 | Range | A range shows both ends with an en dash: **1–2**. |

Each line shows one of two forms:

| Form | When | Example |
| --- | --- | --- |
| Name, preparation and remark on the left, amount on the right | Enrichment read the line (it has a parse Fact). | **tahini** … **3 tbsp** |
| The line exactly as written, as one piece of text | The recipe is Pending, or enrichment could not read this line. | **900 g stewing beef, cubed** |

A line with no amount (for example **berries, to serve**) shows no amount. Amounts use kitchen
fractions where one fits (⅛, ¼, ⅓, ⅜, ½, ⅝, ⅔, ¾, ⅞). See
[Amounts, scaling and units](../concepts/amounts-scaling-and-units.md).

### Substitutions under a line

When an Editor has Confirmed a line's Substitutions, every viewer sees them under the line.

![The milk line of Overnight Oats with its Substitution and the Swap button](../images/guide/recipe-view-substitute.png){ width="320" }

| # | Part | What it shows |
| --- | --- | --- |
| 1 | Substitution | `or <substitute> (×<ratio>) · <note>`. The ratio is how much of the substitute to use for 1 of the line. |
| 2 | **⇄ Swap** | Shows the recipe with this substitute in place of the line. |

To swap an ingredient:

1. Select **⇄ Swap** under the line.

**Result:** the line shows the substitute.

![Overnight Oats after the swap, with four callouts](../images/guide/recipe-view-swapped.png){ width="320" }

| # | Part | What changed |
| --- | --- | --- |
| 1 | Name | The substitute's name. The amount is the line's amount × the ratio: ½ cup × ¾ = ⅜ cup. |
| 2 | `in place of <name> · <note>` | Tells you which line the substitute replaces. |
| 3 | **⇄ Swap back** | Puts the original line back. |
| 4 | kcal | The estimate now uses the substitute's nutrients. |

| A swap changes | A swap does not change |
| --- | --- |
| The line, the amounts in the steps that use it, Cooking mode (if you open it after the swap), Nutrition per serving | The recipe for anyone else, the Grocery List, the Fridge. Nothing is saved. |

A swap lasts until you leave the recipe or change the **Version** in Adjust. A line still waiting
for an Editor's check offers no new swap, but a swap made before stays.

## The Steps tab

![The Steps tab of Sesame Noodles, with five callouts](../images/guide/recipe-view-steps.png){ width="320" }

| # | Part | What it does |
| --- | --- | --- |
| 1 | Step tick | Marks the step done. Select it again to clear it. A ticked step dims. |
| 2 | Raw step | A step that enrichment did not split up shows its text as written. Its amounts (here **2 tbsp** warm water) do not scale. |
| 3 | Inline amount (bold) | The amount of an ingredient that this step uses, with your Adjust choices. |
| 4 | Duration | A button. Select it to start a Timer. See [Timers](cooking-mode-and-timers.md#timers). |
| 5 | Part of a line | "half the green onions" shows half the line's amount: 1–2 × ½ = ½–1. |

Steps are numbered through the whole recipe, across Components. Each Component's steps have their
own heading.

### What makes a step show amounts

Enrichment splits a step into pieces: text, ingredient mentions, durations and temperatures. Each
ingredient mention carries a Step Portion: the share of the line that the mention uses.

| Piece | How it shows |
| --- | --- |
| Ingredient mention | The line's amount × the Step Portion × the scale, in bold, then the ingredient's short name. |
| Duration | A Timer button with the words as written, for example **8-10 minutes**. Durations never scale. |
| Temperature | As written, or converted to the unit system you chose in Adjust. If the step gives no scale, **As written** adds the scale that enrichment chose in brackets, for example **165 degrees (°F)**. Two numbers that share a scale convert together: 350-375°F shows as **175-190°C**. |
| Text | As written. |

A step shows its raw text in these cases:

- The recipe is Pending.
- Enrichment found no single line in the step (for example, "the sauce ingredients").
- The step is one that Our Version changed or added, and enrichment has not run on it yet.

See [Amounts, scaling and units](../concepts/amounts-scaling-and-units.md) for how an amount is computed.

### Step ticks

| Fact | Detail |
| --- | --- |
| Where they are kept | On this device only. Other people and other devices do not see them. |
| How long they last | Until you clear them, or select **Finish** in Cooking mode. They stay when you close the app. |
| What they change | The **Cook** button says **Resume**. Cooking mode opens at the first step without a tick. |
| Offline | They work offline. The app never sends them to the server. |

If an Editor removes a step, its tick does nothing. Step IDs are never reused.

## The About tab

![The About tab of Sesame Noodles, with four callouts](../images/guide/recipe-view-about.png){ width="320" }

| # | Part | What it shows |
| --- | --- | --- |
| 1 | Facts | **Prep**, **Cook** and **Total** Stated Times, and **Yield**, as the Source wrote them. A time in the ISO form (`PT1H15M`) shows as `1 hr 15 min`. |
| 2 | **Nutrition per serving** | **Calories**, **Protein**, **Fat**, **Carbs** and **Sodium**, each marked `≈`. A nutrient that a counted line does not know is left out. |
| 3 | **Not counted:** | The lines the estimate leaves out: no amount, or no trusted weight. The header's warning can give a smaller number, because it does not include lines with no amount. |
| 4 | **Source** | A link to where the recipe came from (website, or spreadsheet entry). It opens in a new tab. |

Other rows can show in the facts list:

| Row | When |
| --- | --- |
| **Parts** (**by volume** or **by weight**) | The recipe is a Ratio Recipe. |
| **Default batch** | The Ratio Recipe's Source gives a default Batch Size. |

Nutrition per serving:

- Uses the middle of a range.
- Uses every line, optional lines too.
- Counts a line only if its weight is known from a conversion that is Confirmed and has a
  confidence of at least 0.8 (the Confidence Threshold).
- Never scales. It is per serving, so 2× gives the same numbers.
- Is missing if the recipe has no servings, is a Ratio Recipe, is Pending, or no line can be counted.

!!! note
    In the seeded example, only the tahini line has a Confirmed conversion, so most lines are
    **Not counted**, the estimate is low and the header says `8 ingredients not counted`. An
    Editor improves the estimate by confirming conversions in
    [Review enrichment](review-enrichment.md).

## Our Version markers

When a recipe has an [Our Version](../concepts/our-version-and-original.md), the screen shows Our
Version by default. Quiet markers tell you what Our Version changed. To see the recipe as captured,
choose **Original** in [Adjust](adjust.md#version).

![Lemon Herb Roast Chicken's ingredients, with two markers](../images/guide/recipe-view-our-version.png){ width="320" }

![Lemon Herb Roast Chicken's steps, with an enriched step and a changed step](../images/guide/recipe-view-our-version-steps.png){ width="320" }

![The About tab of Lemon Herb Roast Chicken with the Our Version note](../images/guide/recipe-view-our-version-about.png){ width="320" }

| Marker | Where | Meaning |
| --- | --- | --- |
| **added in Our Version** | Under a line or step | Our Version added it. The Original does not have it. (Ingredients image, 1.) |
| **was 1 tsp** (an amount) | Under a line | Our Version changed only the amount or unit. The old amount uses the same scale and units. (Ingredients image, 2.) |
| **was** + the old line as written | Under a line | Our Version changed the name, preparation or remark. |
| **changed in Our Version** | Under a step | Our Version changed the step's text. Until enrichment runs on it, it shows as raw text with no bold amounts and no Timer buttons. (Steps image, 2. Compare the enriched step, 1.) |
| *(no marker, line missing)* | — | Our Version removed the line or step. Choose **Original** to see it. |
| **Our Version** section with a note | Top of **About** | The household's note about Our Version. It shows only with Our Version chosen. (About image, 1.) |

A step that mentions a line Our Version removed shows those words as plain text, with no amount.

## Pending recipes

A Pending recipe has not been enriched yet. Enrichment adds the Facts that make amounts scale and
convert. See [Recipe lifecycle](../concepts/recipe-lifecycle.md).

![A Pending recipe, with four callouts](../images/guide/recipe-view-pending.png){ width="320" }

| # | Part | What you see |
| --- | --- | --- |
| 1 | Plate | This recipe has no Preview Photo, so the Empty Plate shows. |
| 2 | **Adjust** | Disabled. |
| 3 | Note | **Scaling and units are ready once this recipe is enriched** |
| 4 | Lines | Each line exactly as written. |

On a Pending recipe:

- Steps show their raw text, with no Timer buttons.
- There is no Difficulty unless an Editor set one, no kcal and no nutrition.
- A `?scale=` link opens it at 1×.
- **Cook** works. Cooking mode shows the steps as written.
- The Card on the **Recipes** tab shows **Enrichment pending**.

## Ratio Recipes

A Ratio Recipe gives parts, not amounts, for example a spice blend.

![Smoky Taco Seasoning, a Ratio Recipe in parts](../images/guide/recipe-view-ratio.png){ width="320" }

| # | Part | What it shows |
| --- | --- | --- |
| 1 | Parts | **3 parts**: the line's share of the blend. |
| 2 | Part fraction | **½ part**. |
| 3 | **Adjust** | Opens a Batch Size field in place of the scale. |

Parts never scale. To turn them into amounts, choose a Batch Size in Adjust. See
[Batch Size](adjust.md#batch-size-ratio-recipes) and
[Amounts, scaling and units](../concepts/amounts-scaling-and-units.md#ratio-recipes-and-batch-size).

## What Editors see

!!! info "Editors only"
    Signed-in Editors see more controls. A Visitor sees none of them.

![Garlic Butter Green Beans as an Editor sees it, with six callouts](../images/guide/recipe-view-editor.png){ width="320" }

| # | Control | What it does | Read more |
| --- | --- | --- | --- |
| 1 | **Edit** | Opens the Edit form in place of the tabs: Preview Photo, Difficulty, Tags and Our Version. Disabled in a Read-only mode (offline, Updating, or the API not answering). | [Edit a recipe](edit-a-recipe.md), [Our Version](our-version.md) |
| 2 | **Add to a day** | Places the recipe on a day of the Week Plan. | [Week Plan](week-plan.md) |
| 3 | Tab count | The number of Review Items left to check on that tab. | [Review enrichment](review-enrichment.md) |
| 4 | Review Item | A line, step or Suggested Difficulty is a button with a mark: empty circle (**Unchecked**), flag (**Flagged**) or tick (**Confirmed**). Select it to open its sheet. | [Review enrichment](review-enrichment.md) |
| 5 | **new** | The line matches a Canonical Ingredient that no Editor has Confirmed yet. | [Facts and how changes propagate](../concepts/facts-and-propagation.md) |
| 6 | Review bar | **N to check, incl. N flagged** and **Confirm N on this tab**. | [Review enrichment](review-enrichment.md) |

Other differences for an Editor:

| Difference | Detail |
| --- | --- |
| Amounts are plain text | An Editor cannot tap an amount to change its unit. A line with Facts is a Review Item button instead. |
| **Substitutions** section, **hidden until confirmed** | At the end of **Ingredients**: each line's suggested Substitutions, as `<substitute> ≈ ×<ratio> for <name>`. Visitors see Substitutions only after an Editor confirms them. |
| **Suggested Difficulty** on **About** | Enrichment's Difficulty, as a Review Item, when the recipe has no Editor Difficulty. See [Difficulty](../concepts/difficulty.md). |
| Timers in a Review Item step | The step's Timer buttons show in a row under the step, after a clock icon, because the step itself is a button. |
| With **Original** chosen | Our Version's own Review Items are not shown or counted. |

## Related

- [Adjust a recipe](adjust.md)
- [Cooking mode and timers](cooking-mode-and-timers.md)
- [Amounts, scaling and units](../concepts/amounts-scaling-and-units.md)
- [Difficulty](../concepts/difficulty.md)
- [Our Version and the Original](../concepts/our-version-and-original.md)
