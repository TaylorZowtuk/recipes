# Amounts, scaling and units

This page explains how Plateful works out each amount that a recipe shows: in the ingredient list,
inside a step, and in Cooking mode. It also explains why some amounts change unit and others never do.

For the controls, see [Adjust a recipe](../guide/adjust.md). The code is in
[`frontend/src/adjust.ts`](../../frontend/src/adjust.ts) and
[`frontend/src/amount.ts`](../../frontend/src/amount.ts).

## Where an amount comes from

Enrichment reads each ingredient line once and stores a parse Fact: a quantity (one number, or a
range), a unit, and the unit's kind (mass, volume or count). It also splits each step into pieces,
and gives each ingredient mention a Step Portion. The app does all the arithmetic on the device,
each time it shows the recipe. Nothing it computes is stored.

```mermaid
flowchart LR
    L["Line: 1-2 green onions"] --> P["Parse Fact: 1–2, no unit, count"]
    S["Step: toss with half the green onions"] --> SP["Step Portion: 0.5"]
    P --> M["× Step Portion × scale"]
    SP --> M
    A["Adjust choices: 2×, units, tapped unit"] --> M
    M --> C["Convert within the kind"]
    C --> F["Format: kitchen fractions, ranges"]
    F --> O["Shown: 1–2 green onions"]
```

If a line has no parse Fact (a Pending recipe, or a line enrichment could not read), the app shows
the line as written and does no arithmetic on it.

## The formula

| Where | Amount shown |
| --- | --- |
| Ingredient list | line quantity × scale |
| Inline in a step, and **In this step** in Cooking mode | line quantity × Step Portion × scale |
| Ratio Recipe with a Batch Size | Batch Size × line's part ÷ sum of parts (× Step Portion in a step) |
| Swapped line | line quantity × substitute's ratio (× Step Portion × scale) |

A range multiplies at both ends. Then the app converts the unit if your choices ask for it, and
formats the number.

### Worked examples

These use the seeded recipe Sesame Noodles with Crispy Tofu.

| Line | Step Portion | Scale | Units | Arithmetic | Shown |
| --- | --- | --- | --- | --- | --- |
| 400 g firm tofu | 1 | 2× | **As written** | 400 × 2 = 800 g | **800 g** |
| 400 g firm tofu | 1 | 2× | **US** | 800 g ÷ 453.6 = 1.76 lb, to the nearest ⅛ | **1¾ lb** |
| 1–2 green onions | 0.5 ("half the green onions") | 1× | **As written** | 1 × 0.5 – 2 × 0.5 | **½–1** |
| 1–2 green onions | 0.5 | 2× | **As written** | 1 × 0.5 × 2 – 2 × 0.5 × 2 | **1–2** |
| 3 tbsp neutral oil | 1 | 2× | **As written** | 6 tbsp = ⅜ cup, a kitchen fraction | **⅜ cup** |
| 3 tbsp neutral oil | 1 | 2× | **Metric** | 6 tbsp, spoons stay spoons | **6 tbsp** |
| 3 tbsp tahini | 1 | 1× | tapped **≈ g** | 3 × 14.8 ml × density | **≈ 45 g** |

![Steps 4 and 5 of Sesame Noodles at 2×](../images/concepts/amounts-step-portion.png){ width="320" }

The line is 1–2 green onions. Step 4 uses half (1) and step 5 uses the rest (2). At 2×, each step
shows 1–2. Across all the steps, a line's Step Portions add up to at most 1.

## What scales and what does not

| Scales | Does not scale |
| --- | --- |
| Ingredient amounts | Durations and Timers |
| Inline amounts in steps | Temperatures |
| **In this step** in Cooking mode | Numbers in raw step text ("2 tbsp warm water") |
| | Nutrition per serving (it is per serving) |
| | A Ratio Recipe's parts |
| | The Grocery List (it uses each Week Plan entry's scale) |

## Honest conversion

The app converts only when the result is true. It follows three rules.

1. **Within a kind only.** **Metric** and **US** turn a weight into a weight and a volume into a
   volume. A cup of flour never becomes grams by choosing **Metric**.
2. **Spoons stay spoons in Metric.** Teaspoons and tablespoons are the same size in both systems.
   **Metric** converts cups, fl oz, pints, quarts, gallons, oz and lb.
3. **A weight from a volume or count needs a trusted conversion.** Only a tap offers **≈ g** or
   **≈ oz**, and only when the line's conversion clears the Confidence Threshold.

### What each unit system does

| Written unit | **As written** | **Metric** | **US** |
| --- | --- | --- | --- |
| tsp, tbsp | Same unit. Scaled: tidied in spoons and cups. | Same unit. Scaled: tidied in tsp and tbsp only. | Same unit. Scaled: tidied in spoons and cups. |
| cup, fl oz, pint, quart, gallon | Same unit. Scaled cups: tidied in spoons and cups. | ml, or l from 1000 ml | Same unit. Scaled cups: tidied in spoons and cups. |
| oz, lb | Same unit | g, or kg from 1000 g | oz, or lb from 16 oz |
| g, kg, ml, l, cl, dl | Same unit at 1×. Scaled: g/kg or ml/l. | g/kg or ml/l | oz/lb, or tsp/tbsp/cup |
| A count ("2 lemons", "3 cloves") | The number. Scaled: the unit becomes singular or plural. | Same | Same |
| Parts (Ratio Recipe, no Batch Size) | Parts as written | Same | Same |

### Weights from volumes and counts

A volume or a count becomes a weight only with a conversion from the
[FDC Snapshot](../reference/glossary.md): a density (g per ml) for a
volume, or a portion weight (g per one) for a count. The conversion is trusted only when all are true:

- An Editor has Confirmed it.
- Its confidence is at least 0.8 (the Confidence Threshold).
- No Editor chose to keep the line in its written unit.

For a count, the portion must fit the line's unit: a "clove" portion for a line in cloves, or a bare
count ("large", "medium", "each") for a line with no unit.

```mermaid
flowchart TD
    A["Volume or count line"] --> B{"Has a density or portion?"}
    B -- No --> R1["Stays: No weight known for this ingredient yet"]
    B -- Yes --> C{"Editor kept the written unit?"}
    C -- Yes --> R3["Stays: An editor kept this in the written unit"]
    C -- No --> D{"Confirmed and confidence ≥ 0.8?"}
    D -- No --> R2["Stays: This conversion hasn't been checked yet"]
    D -- Yes --> W["A tap offers ≈ g and ≈ oz"]
```

The same trust rule decides which lines count in Nutrition per serving. An Editor who confirms a
conversion makes the weight available in the tap and adds the line to the nutrition estimate, for
everyone. See [Facts and how changes propagate](facts-and-propagation.md).

## Formatting

| Rule | Example |
| --- | --- |
| A number uses a kitchen fraction when it is within 0.01 of one: ⅛ ¼ ⅓ ⅜ ½ ⅝ ⅔ ¾ ⅞. | 1.5 → **1½** |
| Otherwise, a decimal of at most two places. | 1.37 → **1.37** |
| A range has an en dash between its ends. | **1–2** |
| "cup" becomes "cups" above 1. | **1½ cups** |
| Metric: g or ml, whole from 10. | 118.3 → **118 ml** |
| Metric under 10: two decimals if written in metric, one if converted. | **2.5 g**, **7.4 ml** |
| Metric from 1000: kg or l with up to two decimals. | 1250 g → **1.25 kg** |
| US weight: oz to the nearest ⅛, never below ⅛. lb from 16 oz. | **1¾ lb** |
| A tiny US weight. | **under ⅛ oz** |
| A weight from a volume or count is marked approximate. | **≈ 45 g** |

### Tidy spoons and cups

When a scaled amount is in spoons or cups, the app picks the measure that a cook would use.

| A measure is possible when | Measure |
| --- | --- |
| The amount is at least ¼ cup (low end at least ⅛ cup), or more than 1 cup | cup |
| The amount is at least 1 tbsp, and not above 1 cup when cups are possible | tbsp |
| The amount is not above 1 cup when cups are possible | tsp |

The app tries the possible measures from largest to smallest. It uses the first one where the amount
is a whole number or a kitchen fraction. If none fits exactly, it uses the largest possible measure
and rounds to the nearest ⅛ (or keeps a third).

| Scaled amount | Shown | Why |
| --- | --- | --- |
| 2 tbsp × 2 = 4 tbsp | **¼ cup** | 4 tbsp is exactly ¼ cup. |
| 3 tbsp × 2 = 6 tbsp | **⅜ cup** | 6 tbsp is exactly ⅜ cup. |
| ½ tbsp (a Batch Size share) | **1½ tsp** | Less than 1 tbsp, so tsp. |

In **Metric**, cups are not possible for a spoon line, so 6 tbsp stays **6 tbsp**.

## Temperatures

A temperature in a step stores its °C value and its words as written. Two numbers that share a
scale are one temperature, which stores both °C values.

For a temperature written with its scale:

| Choice | Rule |
| --- | --- |
| **As written** | The words as written. |
| **Metric** | As written if in °C. If in °F, converted to °C and rounded to the nearest 5. |
| **US** | As written if in °F. If in °C, converted to °F and rounded to the nearest 5. |

Example: 425°F shows as **220°C** in **Metric** (425°F is 218°C, and 218 rounds to 220).

Some steps give a temperature without a scale, such as "165 degrees" or "350°". Enrichment then reads
it as °F or °C from the rest of the recipe, and the app names the scale it was read in:

| Written | Read as | **As written** | **Metric** | **US** |
| --- | --- | --- | --- | --- |
| 165 degrees | °F | **165 degrees (°F)** | **75°C** | **165°F** |
| 180 degrees | °C | **180 degrees (°C)** | **180°C** | **355°F** |

The scale is not stored. If the stored °C value is the number written, the temperature was read as °C.
If not, it was read as °F. See [the decision](../adr/2026-12-31-unscaled-temperatures-are-offered-in-both-scales.md).

Two numbers that share a scale both convert, each to the nearest 5. The joining words stay, and the
scale shows once, at the end. If both numbers come out the same, it shows once:

| Written | **As written** | **Metric** | **US** |
| --- | --- | --- | --- |
| 350-375°F | **350-375°F** | **175-190°C** | **350-375°F** |
| 180-190°C | **180-190°C** | **180-190°C** | **355-375°F** |
| 345-350°F | **345-350°F** | **175°C** | **345-350°F** |
| 350 to 375 degrees, read as °F | **350 to 375 degrees (°F)** | **175 to 190°C** | **350 to 375°F** |

For the wordings that count as two numbers with one scale, and those that do not, see
[the decision](../adr/2026-12-31-two-numbers-that-share-a-scale-are-one-temperature.md).

## Ratio Recipes and Batch Size

A Ratio Recipe's lines are parts of a blend. Its parts are by volume or by weight (its basis).

```mermaid
flowchart LR
    P["Lines: 3 parts chili, 2 paprika, 2 cumin, 1 garlic, 1 oregano, ½ cayenne"] --> S["Sum of parts: 9½"]
    B["Batch Size: 9½ tbsp"] --> D["Batch ÷ sum = 1 tbsp per part"]
    S --> D
    D --> A["chili 3 tbsp, cayenne ½ tbsp = 1½ tsp"]
```

| Blend | Its parts | Sum of parts | Batch Size possible? |
| --- | --- | --- | --- |
| All lines in parts ("3 parts chili powder") | The numbers | The sum of the numbers | Yes |
| All lines measured in the basis's kind ("2 tbsp salt", "1 tbsp cumin") | The measures in ml or g | The total, here 3 tbsp | Yes. The Source's total can be the default Batch Size. |
| Mixed measures and bare numbers, a measure of the other kind, a count, a line not yet parsed, or no parts | — | — | No. It shows its parts, and the Week Plan plans it by scale. |

A range counts at its middle in the sum. A line with no amount is not counted.

| Batch Size | In the unit system |
| --- | --- |
| tsp or tbsp | Amounts in spoons no larger than the Batch Size's unit. With **Metric**, they stay spoons. |
| cup | Amounts in spoons and cups. With **Metric**, ml or l. |
| ml or l | ml or l. With **US**, spoons and cups. |
| A weight | g or kg, or oz or lb, by the unit system. |

A Ratio Recipe never takes a scale. It never has Nutrition per serving, even at a Batch Size.

## Related

- [Adjust a recipe](../guide/adjust.md)
- [Read a recipe](../guide/recipe-view.md)
- [Grocery aggregation](grocery-aggregation.md): how the Grocery List adds amounts across recipes.
- [Facts and how changes propagate](facts-and-propagation.md)
