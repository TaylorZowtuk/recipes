# Adjust a recipe

Use the Adjust sheet to change how one recipe shows while you cook it: its scale, its units, its
version, or a Ratio Recipe's Batch Size. Nothing you choose here is saved or shared.

## Before you start

- Open a recipe. See [Read a recipe](recipe-view.md).
- The recipe must be enriched. On a Pending recipe, **Adjust** is disabled and says **Scaling and
  units are ready once this recipe is enriched**.

## Open the Adjust sheet

1. Select **Adjust** under the recipe's Difficulty and Tags.

   ![The Adjust sheet with Scale, Units, Version and Done](../images/guide/adjust-sheet.png){ width="320" }

2. Select a chip in each group that you want to change. Each choice applies at once.
3. Select **Done** (4). You can also press ++escape++ or tap outside the sheet.

| # | Group | Options | Shown when |
| --- | --- | --- | --- |
| 1 | **Scale** | **½×**, **1×**, **1½×**, **2×**, **3×** | The recipe is not a Ratio Recipe. |
| 2 | **Units** | **As written**, **Metric**, **US** | Always, except on a Ratio Recipe that has no Batch Size yet. |
| 3 | **Version** | **Our Version**, **Original** | The recipe has an Our Version. |
| 4 | **Done** | Closes the sheet. | Always. |

**Result:** the button shows what you changed, for example **Adjust · 2× · Metric**. With the
defaults (1×, **As written**, **Our Version**) it shows only **Adjust**.

![Sesame Noodles at 2× in Metric](../images/guide/adjust-applied.png){ width="320" }

| # | What | Detail |
| --- | --- | --- |
| 1 | Button summary | **Adjust · 2× · Metric**. |
| 2 | tahini **6 tbsp** | 3 tbsp × 2. In **Metric**, spoons stay spoons. |
| 3 | firm tofu **800 g** | 400 g × 2. |
| 4 | soy sauce **4 tbsp** | 2 tbsp × 2. |

## Scale

| Option | What it does | When to use it | What it changes elsewhere |
| --- | --- | --- | --- |
| **½×** | Halves every amount. | Cook a half batch. | Ingredient amounts, the inline amounts in steps, Cooking mode's amounts and **In this step**. |
| **1×** | The amounts as the recipe gives them. This is the default. | Cook the recipe as written. | — |
| **1½×** | Multiplies every amount by 1.5. | Feed more people. | As for **½×**. |
| **2×** | Doubles every amount. | Cook a double batch. | As for **½×**. |
| **3×** | Triples every amount. | Cook for a crowd. | As for **½×**. |

The scale does **not** change:

- Durations and Timers.
- Temperatures.
- Nutrition per serving, or the kcal in the header.
- Raw text in a step that enrichment did not split up (for example "2 tbsp warm water").
- The Grocery List. It uses each Week Plan entry's own scale. See [Week Plan](week-plan.md).

A scaled amount can change unit to stay readable. For example, 3 tbsp × 2 shows as **⅜ cup** with
**As written**. See [Amounts, scaling and units](../concepts/amounts-scaling-and-units.md#tidy-spoons-and-cups).

## Units

| Option | What it does | When to use it | What it changes elsewhere |
| --- | --- | --- | --- |
| **As written** | Shows each amount in the unit the recipe uses. A scaled amount can move between spoons and cups, or between g and kg. | You use the recipe's own measures. This is the default. | — |
| **Metric** | Shows cups, fl oz, pints, quarts and gallons as ml or l, and oz and lb as g or kg. Teaspoons and tablespoons stay spoons. Temperatures in °C. | You use a scale and metric jugs. | Inline step amounts, temperatures in steps, Cooking mode. |
| **US** | Shows g and kg as oz or lb, and ml and l as tsp, tbsp or cups. Temperatures in °F. | You use US cups and spoons. | Inline step amounts, temperatures in steps, Cooking mode. |

Units convert only within a kind: a weight to a weight, a volume to a volume. **Metric** never
turns cups of flour into grams. To see a volume as a weight, [tap the amount](#tap-an-amount-to-change-its-unit).

A new unit system resets every line that you tapped to its own unit.

### Temperatures

| Written | **As written** | **Metric** | **US** |
| --- | --- | --- | --- |
| 425°F | 425°F | 220°C | 425°F |
| 200°C | 200°C | 200°C | 390°F |
| 165 degrees, read as °F | 165 degrees (°F) | 75°C | 165°F |
| 180 degrees, read as °C | 180 degrees (°C) | 180°C | 355°F |
| 350-375°F | 350-375°F | 175-190°C | 350-375°F |

A converted temperature is rounded to the nearest 5, as an oven dial shows it. Two numbers that share a scale both
convert. If they come out the same, the number shows once.

When a step gives no scale, enrichment chooses °F or °C from the rest of the recipe. **As written**
shows that choice in brackets.

## Version

!!! note
    The **Version** group shows only on a recipe with an Our Version.

| Option | What it does | When to use it | What it changes elsewhere |
| --- | --- | --- | --- |
| **Our Version** | Shows the household's lines and steps: the Original with Our Version's changes, and its markers (**was …**, **added in Our Version**, **changed in Our Version**). This is the default. | Cook the recipe the way the household makes it. | — |
| **Original** | Shows the recipe exactly as captured, with no markers and no Our Version note. | Compare with the Source, or cook it as written. | Clears your swaps and tapped units. Cooking mode shows the Original's steps. For an Editor, hides Our Version's Review Items. Nutrition uses the Original's lines. The button shows **· Original**. |

Changing the version does not change the recipe for anyone else. The Week Plan, the Grocery List
and the Fridge always use Our Version. See [Our Version and the Original](../concepts/our-version-and-original.md).

## Tap an amount to change its unit

!!! note
    Visitors can tap amounts. An Editor sees amounts as plain text, because each line is a Review
    Item button.

An amount with a dotted underline is a button. Select it to show that one line in another unit.
Select it again to move on. The cycle goes back to the start.

![Tahini shown as a weight and soy sauce with its reason](../images/guide/adjust-tap-weight.png){ width="320" }

| # | What | Detail |
| --- | --- | --- |
| 1 | **≈ 45 g** | 3 tbsp tahini as a weight. A weight from a volume is marked `≈`. |
| 2 | **No weight known for this ingredient yet** | Soy sauce has no trusted weight, so it stays in tbsp. The tap shows why. |

The units a line cycles through, in this order:

1. The unit system you chose in **Units**.
2. The other system (**Metric** or **US**), if the amount looks different in it.
3. **≈ g**, then **≈ oz**, if the line has a trusted weight.

A trusted weight comes from a conversion that is Confirmed with a confidence of at least 0.8 (the
Confidence Threshold).

### Why it stays in this unit

When a volume or count line has no trusted weight, a tap shows one of these reasons:

| Reason | Cause | What makes the weight available |
| --- | --- | --- |
| **No weight known for this ingredient yet** | The line has no density or portion weight from the FDC Snapshot. | An Editor picks an FDC food or portion for the line. See [Review enrichment](review-enrichment.md). |
| **This conversion hasn't been checked yet** | The line has a weight, but no Editor has Confirmed it, or its confidence is below 0.8. | An Editor confirms the conversion. |
| **An editor kept this in the written unit** | An Editor chose to keep the line in its unit. | An Editor changes the conversion. |

A line that is already a weight (g, kg, oz, lb) never shows a reason.

### How long a tap lasts

| Event | Tapped units |
| --- | --- |
| You change the **Scale** | Stay. |
| You change the **Units** | Reset. |
| You change the **Version** | Reset. |
| You leave the recipe | Reset. |

A tapped unit also shows in the steps' inline amounts and in Cooking mode.

## Batch Size (Ratio Recipes)

A Ratio Recipe gives parts. A Batch Size says how much of the blend to make, and turns the parts
into amounts. Each line gets Batch Size × its part ÷ the sum of the parts.

1. Open a Ratio Recipe, for example Smoky Taco Seasoning.
2. Select **Adjust**. The sheet says **Choose a Batch Size to see amounts instead of parts.**
3. Type an amount in **Amount** (1). For example `9 1/2`.
4. Select a unit in **Unit** (2).

   ![The Adjust sheet of a Ratio Recipe with Batch Size fields](../images/guide/adjust-batch-size.png){ width="320" }

5. Optional: choose **Units** (3). This group shows once there is a Batch Size.
6. Select **Done**.

**Result:** the amounts show. With 9½ tbsp, chili powder (3 parts of 9½) is **3 tbsp**, and cayenne
(½ part) is **1½ tsp**. The button shows **Adjust · 9½ tbsp**.

| Field | What you can enter |
| --- | --- |
| **Amount** | A number from 0.001 to 10,000: `6`, `1.5` or `1 1/2`. While the text is not a valid number, the amounts stay at the last valid Batch Size. |
| **Unit** | For parts by volume: **tsp**, **tbsp**, **cup**, **ml**, **l** (starts at **tbsp**). For parts by weight: **g**, **kg**, **oz**, **lb** (starts at **g**). |

### Where the Batch Size starts

| Situation | Starting Batch Size |
| --- | --- |
| You opened the recipe from a Week Plan day | That entry's Batch Size. |
| The Source gives a default Batch Size | The default. For example, Everyday Seasoning Salt starts at **3 tbsp**. |
| Neither | None. The lines show parts. |

![Everyday Seasoning Salt at its default Batch Size](../images/guide/adjust-batch-applied.png){ width="320" }

| # | What | Detail |
| --- | --- | --- |
| 1 | **Adjust · 3 tbsp** | The default Batch Size from the Source. |
| 2 | salt **2 tbsp** | 3 tbsp × 2 tbsp ÷ 3 tbsp. |

### Ratio Recipes with no Batch Size option

Some blends cannot take a Batch Size: a blend that mixes measures and bare numbers, or has a measure
of the other kind, a count or a line not yet parsed. These show their parts as written.

| The blend has an Our Version | What **Adjust** shows |
| --- | --- |
| Yes | Only **Version**. |
| No | No **Adjust** button. |

A Ratio Recipe never scales, and has no Nutrition per serving, even at a Batch Size.

## What is remembered

| Choice | Kept where | How long | Shared? |
| --- | --- | --- | --- |
| Scale, units, version, Batch Size | In the open page only | Until you leave the recipe. They reset when you open it again. | No |
| Tapped units | In the open page only | Until you change units or version, or leave the recipe | No |
| Swaps | In the open page only | Until you change version, or leave the recipe | No |
| Step ticks | This device's storage | Until cleared, or **Finish** in Cooking mode | No |

A link can set the starting scale or Batch Size. A Week Plan day's links do this: `?scale=1.5` or
`?batch=6 tbsp`. A scale that is not one of the five options opens at 1×.

## What the choices affect

| Place | Scale | Units | Version | Batch Size | Tapped unit |
| --- | --- | --- | --- | --- | --- |
| Ingredient amounts | Yes | Yes | Yes | Yes | Yes |
| Inline amounts in steps | Yes | Yes | Yes | Yes | Yes |
| Temperatures in steps | No | Yes | — | No | No |
| Durations and Timers | No | No | Yes (which steps show) | No | No |
| Cooking mode | Yes, fixed when it opens | Yes | Yes | Yes | Yes |
| Nutrition per serving, kcal | No | No | Yes | No | No |
| Grocery List, Week Plan, Fridge | No | No | No | No | No |

## Related

- [Amounts, scaling and units](../concepts/amounts-scaling-and-units.md): how each amount is computed.
- [Cooking mode and timers](cooking-mode-and-timers.md)
- [Cook a recipe](../getting-started/cook-a-recipe.md): a tutorial.
