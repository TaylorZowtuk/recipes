# Writing these docs

These rules apply to every page on this site. They combine two standards:

| Standard | What it controls |
| --- | --- |
| [Diátaxis](https://diataxis.fr/) | Which kind of page you write, and where it goes |
| [ASD-STE100 Simplified Technical English](https://www.asd-ste100.org/) (STE) | How you write each sentence |

The site is published at <https://taylorzowtuk.github.io/recipes/>. Each push to `main` that changes
the docs runs the [Docs workflow](../../.github/workflows/docs.yml), which builds the site strictly and
publishes it. To preview locally, run `make docs-serve`.

## Choose the kind of page

| Kind | Section | Purpose | Reader's question | Form |
| --- | --- | --- | --- | --- |
| Tutorial | Getting started | Teach by doing one complete task | "Show me how it works." | One path, numbered steps, a result at each step |
| How-to guide | User guide, Operate | Do one real task | "How do I …?" | Goal, prerequisites, numbered steps, result |
| Explanation | Concepts | Make the reader understand why | "Why does it work like this?" | Diagrams, tables of causes and effects |
| Reference | Reference | Describe the facts | "What exactly is …?" | Tables and lists, complete, no opinions |

Do not mix kinds on one page. Link to the other kind instead. For example, a how-to guide links to the
concept page that explains *why*, and does not explain it itself.

## Write sentences in STE

| Rule | Do | Do not |
| --- | --- | --- |
| One instruction per sentence | Tap **Adjust**. Select **2×**. | Tap Adjust and then select 2× to double the recipe. |
| Use the imperative for instructions | Open the recipe. | You should open the recipe. |
| Use the active voice | The app saves the tick. | The tick is saved. |
| Keep procedural sentences to 20 words or fewer, descriptive sentences to 25 | | |
| Keep paragraphs to 6 sentences or fewer | | |
| Use one word for one meaning | Always **tap** (phone) or **select** (both) | Press, hit, click, choose interchangeably |
| Put conditions first | If the recipe has no photo, the Card shows the Empty Plate. | The Card shows the Empty Plate if … |
| Use simple tenses | The list updates. | The list will be updated. |
| Do not use idioms or jokes | | |
| Write warnings before the step they apply to | | |

### Words

| Use | For |
| --- | --- |
| **Select** | Choose a control on any device. Use **tap** only on a phone-only page. |
| **Open** | Go to a screen or sheet. |
| **Sheet** | A panel that slides up from the bottom (Adjust, Filters). |
| **Screen** | A full page (a recipe, the Grocery List). |
| **Tab** | One of the four places (Recipes, Week, Fridge, Sites) or a tab inside a recipe. |

UI labels are in **bold**, exactly as the app shows them. Keys are `++enter++`.

### Glossary terms

Use the terms in the [glossary](../reference/glossary.md) exactly, with their capitals: Collection, Card,
Editor, Visitor, Original, Our Version, Review Item, Canonical Ingredient, Pantry Staple and so on. Never use a
term from a glossary entry's *Avoid* line. On the first use on a page, link the term to its glossary entry if
the reader may not know it.

## Prefer structure over prose

Use, in this order of preference:

1. **A table** when you compare options, list choices and their effects, or describe fields.
2. **A numbered list** for a procedure. **A bullet list** for items with no order.
3. **A diagram** (Mermaid) for flows, states, sequences and architecture.
4. **An annotated screenshot** for anything on the screen.
5. **Prose** only to connect the above, in short paragraphs.

### Options tables

When the user has more than one choice, give every choice in a table:

| Option | What it does | When to use it | What it changes elsewhere |
| --- | --- | --- | --- |

### Admonitions

| Type | Use for |
| --- | --- |
| `!!! warning` | Data loss, an action you cannot undo, a cost |
| `!!! note` | A fact the reader can miss without harm |
| `!!! tip` | A faster or better way |
| `!!! info "Editors only"` | A step or control that only signed-in Editors see |

Put an admonition before the step it applies to.

### Diagrams

Use Mermaid in a ` ```mermaid ` fence. Use `flowchart` for flows, `stateDiagram-v2` for statuses,
`sequenceDiagram` for requests between parts. Keep each diagram to about 12 nodes. Use glossary terms as node
labels.

## Screenshots

Every screenshot comes from the script in `frontend/docs-screenshots/`. Never add a hand-made image. See
[Docs screenshots](docs-screenshots.md).

- Mark the controls the text refers to with numbered callouts.
- Refer to a callout in the text with its number in parentheses: "Select **Adjust** (2)."
- After an image with three or more callouts, give a callout table. Its first column is `#`, the
  callout number. Use these columns when the callouts are controls:

  | # | Control | What it does |
  | --- | --- | --- |

  When they are not controls, keep `#` and name the other columns after what they hold, for example
  `| # | Part | What it shows |`.
- For one or two callouts, a table is not necessary: the steps or the text refer to them.

- Write alt text that says what the image shows: `![The Recipes tab with the search field, a Tag chip and a Card marked](../images/guide/collection-overview.png)`.
- The repo is public. Screenshots show only the synthetic Collection. Never a household recipe, never a
  real account, never Google's sign-in pages.

## Truth comes from the code

Check every claim against the code, not against old notes or the spec issue. If the code and an ADR disagree,
the code wins, and the page says what the code does. Link to the code with a relative link
(`../../backend/src/recipes/api.py`); the site turns it into a GitHub link.

## Page template (how-to guide)

```markdown
# <Do the task>

<One sentence: what the reader gets.>

!!! info "Editors only"   ← only if it applies

## Before you start

- <prerequisite>

## Steps

1. <step>
2. <step>

   ![<alt>](../images/…)

**Result:** <what the reader sees now>.

## Options

| Option | What it does | When to use it | What it changes elsewhere |

## Related

- [<Concept page>](../concepts/…)
```
