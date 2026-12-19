# Fridge matching

This page explains how the Fridge tab decides which recipes to show and in which order. For the
screen, see [Fridge](../guide/fridge.md).

## Where it runs

Matching runs on the phone, with no AI model and no API call. One function
([`fridge.ts`](../../frontend/src/fridge.ts)) reads the Cards the phone already has, the Canonical
Ingredients and this device's Fridge.

```mermaid
flowchart LR
    API[API writes the recipe] --> IDX[Fridge index on the Card<br/>needs, optional, unresolved]
    IDX --> M[fridgeMatches on the phone]
    CI[Canonical Ingredients<br/>Pantry Staple flags] --> M
    FR[This device's Fridge] --> M
    M --> G[Groups: Nothing missing,<br/>Missing 1, 2, 3+]
```

| Decision | Why |
| --- | --- |
| On the phone | It works offline, and while the API is read-only. |
| From an index on each Card | The phone does not have to download every full recipe. |
| Pantry Staples applied at match time, not in the index | A new Pantry Staple takes effect with no Card rewritten: at once on the Editor's phone, and at the next sync on the others. |
| No free text, no AI | Visitors use the Fridge, so a public AI call could spend the free quota, and it could not work offline. |

The decision records are [Fridge matching](../adr/2026-10-01-fridge-matching.md) and
[A Pantry Staple substitute covers its need](../adr/2026-11-29-a-pantry-staple-substitute-covers-its-need.md).

## The Fridge index

Each time the API writes a recipe, it writes a fridge index onto the recipe's Card, from the
recipe's **effective lines** (Our Version applied), across all Components.

| Part | What goes in | Example (Lemon Herb Roast Chicken) |
| --- | --- | --- |
| **needs** | Each Canonical Ingredient that a line requires, once, with the substitutes of its **Confirmed** Substitutions. | whole chicken, lemon, onion, salt, garlic |
| **optional** | The Canonical Ingredients of lines with no amount ("to taste") or marked optional ("to serve", "for garnish"), unless another line needs the same ingredient. | — |
| **unresolved** | Lines with no parse or no Canonical Ingredient, as written. | "2 tbsp olive oil" |

A "to taste" or optional line with no Canonical Ingredient is left out. A Card written before the
index existed has none, and is not matched until the recipe is written again.

## What counts as having a need

For each need, the app checks in this order, and stops at the first that applies:

```mermaid
flowchart TD
    N[A need] --> S{Is it a Pantry Staple?}
    S -- Yes --> I[Ignored: not missing,<br/>not a match]
    S -- No --> E{Exact Canonical Ingredient<br/>in the Fridge?}
    E -- Yes --> M[Match]
    E -- No --> H{A Confirmed substitute in the Fridge<br/>that is not a Pantry Staple?}
    H -- Yes --> MS[Match + swap]
    H -- No --> P{A Confirmed substitute<br/>that is a Pantry Staple?}
    P -- Yes --> SW[Swap only: had,<br/>but not a match]
    P -- No --> X[Missing]
```

| Line kind | Missing? | Counts as a match? |
| --- | --- | --- |
| Need, exact ingredient in the Fridge | No | Yes |
| Need, a Confirmed substitute in the Fridge | No, with a swap note | Yes |
| Need, a Confirmed substitute that is a Pantry Staple | No, with a swap note | No |
| Need that is a Pantry Staple | No | No |
| Need, nothing in the Fridge covers it | Yes | No |
| Optional line | Never | Only when it is in the Fridge (and not a Pantry Staple) |
| Unresolved line | Always, shown as written | No |

Families never count: *chicken breast* does not cover *chicken thigh*. A family is enrichment's
grouping, and it is too broad (feta and parmesan are both *cheese*). A Confirmed Substitution is the
household saying that one swap works.

## Which recipes show, and in which order

1. Only **Ready** recipes are matched.
2. Only recipes with **at least one match** show. So Pantry Staples alone, or a staple swap alone,
   never list a recipe.
3. The app sorts the recipes by these keys, in order:

    | Key | Order |
    | --- | --- |
    | Missing | Fewest first |
    | Matches | Most first |
    | Swaps | Fewest first |
    | Title | Alphabetical |

4. The app puts each recipe in a group by its missing count: **Nothing missing**, **Missing 1**,
   **Missing 2**, **Missing 3+**. The **Missing 3+** group starts folded.

## Worked example

The Fridge holds: garlic, lemon, maple syrup, onion, plain yogurt, rolled oats, whole chicken.

| Recipe | Matches | Missing | Swaps | Group |
| --- | --- | --- | --- | --- |
| Overnight Oats | rolled oats, plain yogurt, maple syrup, and milk by swap (4) | — (berries are optional) | **Have plain yogurt for milk** | Nothing missing |
| Lemon Herb Roast Chicken | whole chicken, lemon, onion, garlic (4) | salt, **2 tbsp olive oil** (unresolved) | — | Missing 2 |
| Tomato Lentil Soup | onion, plain yogurt (2) | red lentils, crushed tomatoes, vegetable broth, ground cumin, green onion, and two unresolved lines | — | Missing 3+ |
| Sesame Noodles with Crispy Tofu | 0 | — | — | Not shown |

![The Nothing missing group with Overnight Oats and its swap note, Have plain yogurt for milk](../images/concepts/fridge-matching-example.png){ width="320" }

The roast chicken's thyme is not a need, because its Our Version removed that line, and its garlic
is a need, because Our Version added it.

## What changes the results

| Change | Who | Effect |
| --- | --- | --- |
| Add or remove a Fridge ingredient | Anyone, on this device | This device only, at once. |
| Make an ingredient a Pantry Staple | Editor | Every device, at the next sync: it stops being missing anywhere. |
| Confirm a Substitution | Editor | Its recipe gets a new index, so the swap counts on every device. |
| Give a line a Canonical Ingredient | Editor | The line moves from unresolved to a need. |
| Change Our Version | Editor | The index follows the effective lines. |
| A recipe becomes Ready | Editor | It can show. |

## Related

- [Fridge](../guide/fridge.md)
- [Grocery aggregation](grocery-aggregation.md)
- [Our Version and the Original](our-version-and-original.md)
