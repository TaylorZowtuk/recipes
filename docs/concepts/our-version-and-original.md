# Our Version and the Original

This page explains why a recipe has two layers, how Our Version sits on the Original, which layer
each screen uses, and what happens to Our Version when the Original's facts change. For the steps in
the app, see [Our Version](../guide/our-version.md).

## Two layers

| Layer | What it is | Who changes it |
| --- | --- | --- |
| [Original](../reference/glossary.md) | The recipe exactly as captured from its Source: title, lines, steps, times, yield. | Nobody. It never changes after ingest, except [once, for servings](#why-the-original-never-changes). |
| The Original's facts | Enrichment's parse, match, conversion, substitutions, segments and uses for the Original's lines and steps. | Enrichment, re-enrichment, and Editors in review. |
| [Our Version](../reference/glossary.md) | The household's edited, removed and added lines and steps, its substitutes for a line, and a note. | Editors, in Edit. |
| Our Version's facts | The facts of the lines and steps Our Version edits or adds, and a line's household substitutes. | Editors (lines, substitutes) and enrichment (steps). |

### Why the Original never changes

- It is the record of what the Source said. You can always see it with **Adjust** > **Original**.
- Re-enrichment needs a fixed text to enrich again.
- There is no re-ingest: nothing fetches a saved recipe's Source again. To fix a badly captured
  recipe, delete it and add it again. To change a recipe the household's way, use Our Version.

There was one exception. A Schema Migration filled in the servings of recipes stored without them. It
read them from the Original's own stored Yield text, and fetched nothing. See the
[servings ADR](../adr/2027-01-01-servings-from-the-yield-and-an-editors-servings.md).

An Editor's servings are not part of either layer. They are stored on the recipe, like Difficulty and
Tags, and are used in place of the Original's servings. See
[Edit a recipe](../guide/edit-a-recipe.md#servings).

## How Our Version is built on the Original

The app works out the **effective lines** (and steps) each time it shows a recipe. The API and the
PWA use the same rule.

```mermaid
flowchart LR
    O[Original lines and steps] --> R[Leave out what Our Version removes]
    R --> E[Replace what Our Version edits, with its text and facts]
    E --> A[Put each added one after the one it follows]
    A --> S[Replace a line's substitutes with Our Version's, if it holds some]
    S --> F[Effective lines and steps]
```

| Line or step | Text | Facts |
| --- | --- | --- |
| Unchanged | The Original's | The Original's |
| Unchanged, with household substitutes | The Original's | The Original's, with Our Version's substitutes in place of the Original's (an empty list shows none) |
| Edited | Our Version's | Our Version's: for a line, the Editor's facts; for a step, none until enrichment segments it |
| Added | Our Version's | The same as edited |
| Removed | Not shown | Not shown |

Our Version's facts are one map, addressed like the Original's with `our_version.` in front: the
added garlic line in the roast chicken is `i7`, and its match is `our_version.i7.match`. An Enrichment
Issue on an Our Version fact names it that way, and its Review Item is `our_version.i7`.

### Steps that mention a removed line

An unchanged step keeps the Original's segments. If a segment names a line that Our Version removed,
the effective step shows that segment's words as plain text, with no amount, and the step's uses drop
the line. The step also gets an Enrichment Issue ("Mentions fresh thyme, which Our Version removed"),
because its words may no longer read right.

### Step Portions across both layers

A line's Step Portions add up to at most 1 across the effective steps. The two layers keep this rule
in different ways:

| Where the excess comes from | What happens |
| --- | --- |
| The Original's own steps go past 1 | Refused, in review and in re-enrichment. |
| Enrichment of Our Version's steps goes past 1 | The new segment is stored at what's left, and the step gets an issue that **Confirm** settles. |
| A change to the Original's steps takes the effective total past 1 | Not refused. Each Our Version step that uses the line gets an issue that only an edit settles. While it is open, the total can be past 1. |

## Which layer each screen uses

| Screen | Layer | Notes |
| --- | --- | --- |
| Recipe view | Our Version by default; the Original with **Adjust** > **Version** > **Original** | The choice stays on the device and resets on leaving the recipe. Switching resets swaps. |
| Cooking mode | The version that Adjust shows when you open it | Fixed while Cooking mode is open. |
| Nutrition per serving | The version shown, with any swaps | Only lines with a Confirmed conversion at a confidence of at least 0.8. Divided by the Editor's servings if set, else the Original's, in both versions. |
| Grocery List | Always Our Version's effective lines | Only for Ready recipes. Adjust does not change it. |
| Fridge matching | Always Our Version's effective lines | Only for Ready recipes. Confirmed substitutes, Our Version's in place of the recipe's. |
| Needs Review and review marks | Both: the Original's items and Our Version's items | The recipe view in **Original** hides Our Version's items. |
| Card | — | The Card's fridge index uses the effective lines. |

## Two statuses

| Status | Of | Values | Effect |
| --- | --- | --- | --- |
| Enrichment Status | The recipe (the Original) | Pending, Awaiting Review, Ready | Only Ready recipes go on the Grocery List and into fridge matching. |
| Our Version Status | Our Version | Pending, Awaiting Review, Ready, or none | No effect on the Grocery List or the Fridge: the recipe stays in both while Our Version waits. |

An Our Version line is the Editor's and is Confirmed at once, so it shops and scales at once. Only
an Our Version *step* waits for enrichment, because only enrichment can segment a step. See
[Our Version Status](../guide/our-version.md#our-version-status) for the transitions.

## When the Original's facts change

```mermaid
sequenceDiagram
    participant E as Editor or operator
    participant O as Original's facts
    participant V as Our Version
    E->>O: Review edit of a step, or re-enrichment
    O-->>V: Check the unchanged steps again
    V-->>V: New issues if a step mentions a removed or renamed line, or uses a line past 1
    V-->>V: Ready becomes Awaiting Review if a new issue is open
    V-->>V: Awaiting Review becomes Ready if the change settles the last issue
```

| Change | Our Version's own facts | Our Version's issues |
| --- | --- | --- |
| A review edit of an Original line | Unchanged, unless the edit fixes a wording that an Our Version line has (then that line changes as any line with the wording does) | A line prepared another way, with no match or another Canonical Ingredient, gets an issue asking for its food. A line prepared the same way gets an issue asking for a portion if none fits its unit. |
| A review edit of an Original step's Step Portions | Unchanged | Over-use issues on Our Version steps that use the line, or settled when the line is back within 1. |
| Re-enrichment | Unchanged | Issues on unchanged steps whose facts it replaced are settled; new mention and over-use issues are raised. |
| A wording fixed in another recipe | Lines with the wording can change: same preparation takes the food, Confirmed (with an issue if no portion fits its unit); another preparation changes only if it has no match or another Canonical Ingredient, and then is unconfirmed, with an issue. | A Ready Our Version becomes Awaiting Review if it gains an issue. |

### Re-enrichment

Re-enrichment enriches only the Original. It never touches Our Version's facts. After it writes the
Original's new facts, it checks Our Version's unchanged steps as an Our Version save would:

1. It settles the open issues of each unchanged step whose facts it replaced, because those issues
   were about facts that are gone.
2. It gives an issue to each such step that mentions a line Our Version removed, or edited to another
   name or Canonical Ingredient.
3. It flags each Our Version step that uses a line past 1 across the effective steps, and settles
   such a flag whose line is back within 1.
4. A Ready Our Version with a new open issue becomes Awaiting Review. An Awaiting Review Our Version
   with nothing left to check becomes Ready.

## Removing Our Version

Removing Our Version deletes the layer and settles its open issues. The recipe remembers the highest
line and step numbers that any Our Version added, so a later Our Version never reuses an id. An old
issue never lands on a new line, and a Step tick never marks a new step done.

## Related

- [Our Version](../guide/our-version.md)
- [Facts and how changes propagate](facts-and-propagation.md)
- [Recipe lifecycle](recipe-lifecycle.md)
- ADRs: [Our Version's lines are the Editor's](../adr/2026-11-18-our-version-lines-are-the-editors-steps-wait-for-enrich.md),
  [Our Version's facts are one map](../adr/2026-11-21-our-version-facts-are-one-map.md),
  [Original changes flag Our Version steps](../adr/2026-11-23-original-changes-flag-our-version-steps.md),
  [no manual re-ingest](../adr/2026-12-17-no-manual-re-ingest.md)
