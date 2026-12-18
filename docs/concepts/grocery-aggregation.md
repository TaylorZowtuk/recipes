# Grocery aggregation

This page explains how Plateful turns a Week Plan into a Grocery List: which lines count, how
amounts combine, how they round, and why a tick stays or goes when the week changes. For the
screen itself, see [Grocery List](../guide/grocery-list.md).

## The list is computed, not stored

The phone builds the Grocery List each time it shows it. One function in the PWA
([`grocery.ts`](../../frontend/src/grocery.ts)) reads four inputs and returns the list.

```mermaid
flowchart LR
    WP[Week Plan<br/>entries, ticks, Extras] --> F[groceryList]
    R[Ready recipes<br/>effective lines + Facts] --> F
    CI[Canonical Ingredients<br/>Store Category, Pantry Staple] --> F
    KS[Kitchen settings<br/>Store Categories and order] --> F
    F --> GL[Grocery List<br/>items by Store Category,<br/>Other, staples footer, not-Ready banner]
```

| Decision | Why |
| --- | --- |
| The phone computes the list, not the API. | It works offline: every conversion number is already on the recipe, which the phone has cached. |
| Only one implementation. | Two copies (API and phone) would drift apart. |
| Only ticks and Extras are stored, on the Week Plan. | Everything else follows from the plan and the recipes, so a recipe fix shows on every week at once. |

The decision record is [the Grocery List ADR](../adr/2026-09-29-grocery-list-aggregation.md).

## What goes in

```mermaid
flowchart TD
    E[Each entry, all 7 days] --> Q{Recipe Ready?}
    Q -- No --> B[Named in the<br/>not-Ready banner]
    Q -- Yes --> L[Each effective line ×<br/>scale or Batch Size]
    L --> C{Parsed, with a<br/>Canonical Ingredient?}
    C -- No --> O[Own item under Other,<br/>as written]
    C -- Yes --> S{Pantry Staple?}
    S -- Yes, no Extra --> P[Staples footer]
    S -- No, or added back --> G[Combined into one<br/>Grocery Item per<br/>Canonical Ingredient]
```

| Input | Rule |
| --- | --- |
| Entries | Every entry on all seven days counts, past days too. A recipe on two days counts twice. |
| Recipe status | Only Ready recipes count. A recipe that is Pending, Awaiting Review, not loaded or deleted is named in the banner. |
| Lines | The recipe's **effective lines**: the Original with Our Version applied. A line Our Version removed does not count; a line it added does. |
| Scale entry | Each line's amount × the entry's scale (½×, 1×, 1½×, 2×, 3×). |
| Batch Size entry (Ratio Recipe) | Each line's amount is Batch Size × its part ÷ the sum of the parts. |
| Ratio Recipe planned by scale | Every line goes under **Other** as written, because parts are not amounts. |
| A line with no parse or no Canonical Ingredient | Its own item under **Other**, with the recipe's title and, if not 1×, its scale or Batch Size. Its text is not scaled. |

Substitutions do not change the list: the list always asks for the line's own ingredient.

## Combining amounts

Lines combine by **Canonical Ingredient**, never by family: *chicken thigh* and *chicken breast*
stay two items.

| Case | What the app does | Example |
| --- | --- | --- |
| Same kind (two volumes, two weights, two counts in the same unit) | Adds them exactly. | 1 tsp + 1 tbsp cumin = **1⅓ tbsp** |
| Different kinds, and every line can be weighed | Converts all to weight and adds. Shows **≈**. | ½ cup yogurt + 3 oz yogurt = **≈ 7⅜ oz** |
| Different kinds, and a line cannot be weighed | Keeps one subtotal per kind or unit, joined by **+**. | 2 tbsp + 1½–3 green onion = **2 tbsp + 1½–3** |
| A sized package (`1 can (796 ml)`) | Stays a count of packages. Same sizes add; different sizes are separate subtotals. Never converted to weight. | **1 can (796 ml)** |
| A range | Adds the lows and the highs apart. | 1–2 × 1½ = **1½–3** |
| "To taste", or no amount | Adds nothing. Alone, the item shows **to taste**. With amounts, the amounts show. | salt: ½ tsp + to taste + 2 tbsp = **6½ tsp** |

A line "can be weighed" when its conversion clears the
[Confidence Threshold](../reference/glossary.md): the conversion is Confirmed,
with a confidence of at least 0.8. A line already in a weight unit always can.

### Rounding and display units

| Kind | Unit system chosen | How it rounds |
| --- | --- | --- |
| Volume, US | The system of the largest contribution. | To cups, tbsp or tsp, the largest that gives a kitchen number (whole, an eighth or a third). 48 tsp shows as **1 cup**. |
| Volume, metric | The system of the largest contribution. | ml, or l from 1000 ml. Whole numbers from 10. |
| Weight, US | The system of the largest contribution. | oz to the nearest ⅛, or lb from 16 oz. |
| Weight, metric | The system of the largest contribution. | g, or kg from 1000 g. |
| Count | — | The count, with the unit in singular or plural. |

The device's Adjust choice (as written, Metric, US) does not apply to the Grocery List.

When you open an item, each row shows that entry's amount as the recipe shows it at that scale or
Batch Size.

## Store Categories and order

| Rule | Detail |
| --- | --- |
| Category of an item | Its Canonical Ingredient's Store Category. |
| Category of an Extra of its own | The category chosen when it was added. |
| Order of categories | The household's order in [Kitchen settings](../guide/kitchen-settings.md). A new Collection starts with Household, Produce, Meat, Aisles, Spices, Dairy, Frozen, Bakery. |
| Category that no longer exists | The item goes under **Other**. |
| **Other** | Always last. |
| Order in a category | Unticked items first, then ticked items; alphabetical in each group. |
| Empty category | Not shown. |

## Pantry Staples and Extras

| Item | Rule |
| --- | --- |
| A Pantry Staple that the week's recipes use | Left out. Listed in the **Pantry staples (N)** footer. |
| A Pantry Staple added back from the footer | An Extra with the id `staple-<Canonical Ingredient>`, so two phones that add it make one Extra. The item shows the week's full amount, with **+ added**. |
| An Extra that matches a Canonical Ingredient | Joins that item. It adds no amount. The note shows **+ added**, then its text if the text says more than the name. |
| An Extra that matches nothing | Its own item in its Store Category, with no amount. |

An Extra matches a Canonical Ingredient when its text, the text without a leading amount
(`2 lemons`), or the text without the amount and one unit word (`2 L olive oil`) is a Confirmed
wording in the Wording Cache or a Canonical Ingredient's name.

## Ticks

A tick is stored as a text key on the Week Plan, in the form `<item key>|<amount fingerprint>`.

| Item | Item key | Amount fingerprint |
| --- | --- | --- |
| Combined Grocery Item | `c:<Canonical Ingredient id>` | The total in base units, for example `count:3` or `g:300+ml:473.18`. Empty for **to taste**. |
| **Other** line | `o:<entry id>:<line id>` | The entry's scale (`x2`, empty at 1×) or Batch Size (`b:6 tbsp`). |
| Extra of its own | `x:<Extra id>` | Empty. |

An item shows as ticked only when a stored tick has its key **and** its current fingerprint.

**Why the amount is in the tick:** a tick answers "did I buy *this much*?" If you ticked "onion 2",
then someone adds a recipe with a third onion, a tick on the item alone would send you home one
onion short. With the amount in the key, the item comes back unticked, with **2 ticked earlier**.

| Event | Effect | Why |
| --- | --- | --- |
| The total changes | Unticked, with **… ticked earlier** (the largest older tick). | The fingerprint changed. |
| The total changes back | Ticked again. | The old tick matches again. |
| An Extra joins the item | No change. | An Extra adds no amount. |
| An editor moves a line to another Canonical Ingredient | The tick is lost. | The item key changed. |
| The item leaves the list | The tick stays stored, hidden. | Deleting it could race the other phone. Old ticks are small. |
| Two phones tick at once | Both ticks stay. | Ticks are set adds and removes with no version check. |

Ticks and Extras move the week's **grocery version**, never its plan **version**, so a tick never
conflicts with a Week Plan edit. See [Offline and sync](offline-and-sync.md).

## Worked example

This week uses the synthetic Collection's recipes. The table shows what the Grocery List shows.

| Day | Entry | Status |
| --- | --- | --- |
| Mon | Lemon Herb Roast Chicken, 1× (Our Version: ½ tsp salt, no thyme, 4 garlic cloves added) | Ready |
| Tue | Tomato Lentil Soup, 1× | Ready |
| Wed | Overnight Oats, 1½× | Ready |
| Thu | Garlic Butter Green Beans, 1× | Awaiting Review |
| Fri | Everyday Seasoning Salt, Batch Size 3 tbsp (2 parts salt : 1 part cumin) | Ready |
| Sat | Smoky Taco Seasoning, Batch Size 6 tbsp (its lines have no Canonical Ingredient) | Ready |

| Grocery Item | From | Shows | Rule |
| --- | --- | --- | --- |
| onion | chicken 2 + soup 1 | **3** | Same kind, added. |
| garlic | chicken's Our Version line, 4 cloves | **4** | Our Version's added line counts. No thyme: the removed line does not count. |
| lemon | chicken 2 | **2** | |
| whole chicken | chicken 1 | **1** | |
| salt | chicken ½ tsp + soup "to taste" + seasoning salt 2 tbsp | **6½ tsp** | Our Version's ½ tsp, not the Original's 1 tsp. "To taste" adds nothing. Batch Size 3 tbsp × 2 ÷ 3 = 2 tbsp. |
| ground cumin | soup 1 tsp + seasoning salt 1 tbsp | **1⅓ tbsp** | 4 tsp, shown in tbsp. |
| milk | oats ½ cup × 1½ | **¾ cup** | Scaled. |
| rolled oats | oats ½ cup × 1½ | **¾ cup** | |
| maple syrup | oats 1 tbsp × 1½ | **1½ tbsp** | |
| plain yogurt | soup ½ cup + oats 2 oz × 1½ | **≈ 7⅜ oz** | A volume and a weight; both conversions clear the Confidence Threshold, so all becomes weight. The cup is the largest part and is US, so it shows in oz. |
| berries | oats "to serve", no amount | **to taste** | |
| crushed tomatoes | soup 1 can (796 ml) | **1 can (796 ml)** | A package stays a package. |
| red lentils, vegetable broth, green onion | soup | **1 cup**, **4 cups**, **2 tbsp** | |
| Other: 2 tbsp olive oil | chicken | as written, with **Lemon Herb Roast Chicken** | No Canonical Ingredient. |
| Other: 1 tbsp olive oil, 2 carrots, diced | soup | as written, with **Tomato Lentil Soup** | No Canonical Ingredient. They do not combine. |
| Other: 3 parts chili powder … 1/2 part cayenne | taco seasoning | as written, with **Smoky Taco Seasoning · 6 tbsp batch** | No Canonical Ingredient, so the parts are not turned into amounts. |
| — | green beans | Named in the banner | Not Ready. |

The Spices category of this list, with both items open:

![The Spices category: ground cumin 1⅓ tbsp from the soup and the seasoning salt, and salt 6½ tsp from the chicken, the soup (to taste) and the seasoning salt](../images/concepts/grocery-aggregation-example.png){ width="320" }

## What changes the list

| Change | Who makes it | Where | Effect on the list |
| --- | --- | --- | --- |
| Add, remove or scale an entry | Editor | Week Plan | This week only. |
| A recipe becomes Ready | Editor | Review | Every week that plans it. |
| Our Version edits a line | Editor | Our Version | Every week that plans the recipe. |
| A line gets a Canonical Ingredient | Editor | Review, Edit | Every week: the line leaves **Other** and combines. |
| A Canonical Ingredient's Store Category | Editor | Grocery List actions, Kitchen settings | Every week. |
| A Pantry Staple | Editor | Grocery List actions, Kitchen settings | Every week: the item moves to the footer. |
| Store Category order, rename, delete | Editor | Kitchen settings | Every week. |
| An Extra | Editor | Grocery List | This week only. |

## Related

- [Grocery List](../guide/grocery-list.md)
- [Amounts, scaling and units](amounts-scaling-and-units.md)
- [Facts and how changes propagate](facts-and-propagation.md)
- [Offline and sync](offline-and-sync.md)
