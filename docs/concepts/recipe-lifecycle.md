# Recipe lifecycle

This page explains how a recipe gets into the Collection and the statuses it moves through. It tells
you why each status exists and what each status changes elsewhere in the app. For the steps, see
[Add a recipe](../guide/add-a-recipe.md) and the tutorial
[Add a recipe and check it](../getting-started/add-and-validate-a-recipe.md).

## Overview

```mermaid
flowchart LR
    S[Source] --> I{Ingest}
    I -->|captured| O[Original<br/>never changes]
    I -->|not captured| Q[Queued Ingest]
    Q -->|Fallback Chain or<br/>pasted page| O
    O --> P[Pending]
    P -->|enrichment,<br/>Add a recipe| AR[Awaiting Review]
    P -->|enrichment,<br/>bulk import| R[Ready]
    AR -->|last Review Item<br/>checked| R
    R -.-> OV[Our Version<br/>has its own status]
```

| Term | What it is | Where you see it |
| --- | --- | --- |
| Source | Where a recipe came from: a website or a spreadsheet. | The site name on the Card. The link on the recipe's **About** tab. |
| Ingest | Bringing a recipe from its Source into the Collection. | **Add a recipe**, or the operator's bulk import. |
| Original | The recipe exactly as ingest captured it. | The recipe view, when Adjust shows the Original. |
| Queued Ingest | A website Source that ingest could not read yet. It reserves the Source. It is not a recipe. | **Waiting to be added** in **Add a recipe** (Editors only). |
| Enrichment Status | Where the recipe is in enrichment: Pending, Awaiting Review or Ready. | Card badges, the Grocery List, the Fridge. |
| Our Version Status | Where the household's own changes are in enrichment. | Review Items in Our Version. |

All terms are in the [glossary](../reference/glossary.md).

## Sources and the Source Guard

Each Source can be in the Collection only once. The **Source Guard** is a record that points at the
recipe or the Queued Ingest that holds the Source. Ingest checks it **before** it fetches anything,
so a known Source never reaches the website again.

Two addresses are the same Source when they are equal after normalisation:

| Rule | Example: these are one Source |
| --- | --- |
| The scheme becomes `https` | `http://example.com/soup` and `https://example.com/soup` |
| The host becomes lower case, without `www.` | `https://WWW.Example.com/soup` and `https://example.com/soup` |
| The default port goes | `https://example.com:443/soup` |
| The fragment and a trailing slash go | `https://example.com/soup/#comments` |
| Tracking parameters go: `utm_*`, `fbclid`, `gclid`, `dclid`, `msclkid`, `mc_cid`, `mc_eid`, `_ga`, `igshid` | `https://example.com/soup?utm_source=news` |
| Other parameters stay, sorted by name. `ref` stays. | `?b=2&a=1` is the same as `?a=1&b=2` |
| The path keeps its case | `/Soup` and `/soup` are **two** Sources |

Code: `website_dedupe_key` in [`backend/src/recipes/ingest.py`](../../backend/src/recipes/ingest.py).

| Event | What happens to the Source Guard |
| --- | --- |
| Delete the recipe | The recipe, its Card and its Source Guard go. You can add the Source again, as a new recipe. |
| Discard the Queued Ingest | The Queued Ingest and its Source Guard go. You can add the Source again. |
| Save a Queued Ingest as a recipe | The Source Guard moves from the Queued Ingest to the new recipe. The Source stays taken. |

!!! note "There is no re-ingest"
    No screen or CLI fetches a saved recipe's Source again. To change a recipe, use
    [Our Version](../guide/our-version.md). If ingest captured a recipe badly, delete the recipe and add
    its Source again. The new recipe loses what the old one had, such as its Our Version and its
    Confirmed facts. See [ADR 2026-12-17](../adr/2026-12-17-no-manual-re-ingest.md).

## Ingest channels

| Ingest Channel | Who starts it | After enrichment | Notes |
| --- | --- | --- | --- |
| **Add a recipe** | An Editor, in the app | Awaiting Review | A recipe that the Fallback Chain or a pasted page finishes is also **Add a recipe**. |
| **Bulk import** | The operator, with the `bulk_import` CLI and the Service Token | Ready (skips review) | An Original that a model read (`llm`) still stops at Awaiting Review. A Source that the plain fetch cannot read becomes a Queued Ingest, and the Fallback Chain finishes it as **Add a recipe**. See [Bulk import](../operate/bulk-import.md). |

Only the Service Token can save a recipe as the bulk import. An Editor in the app cannot skip review.

## Ingest: what the plain fetch does

The API fetches the page once, as `Plateful/1`, obeys robots.txt, and reads the recipe with
`recipe-scrapers`.

```mermaid
flowchart TD
    A[Address] --> V{Valid http or<br/>https address?}
    V -->|no| E1[Error. Nothing stored.]
    V -->|yes| G{Source Guard?}
    G -->|exists| D[Duplicate. Nothing fetched.]
    G -->|none| F[Fetch robots.txt and the page]
    F -->|404 or 410| E2[Error. Nothing stored.]
    F -->|robots.txt refuses,<br/>or private address| NP[Queued Ingest:<br/>needs a page]
    F -->|other failure,<br/>or no recipe found| W[Queued Ingest:<br/>waiting]
    F -->|recipe found| RV[Review screen.<br/>Only photos stored.]
    RV -->|Save recipe| P[Recipe: Pending]
```

| Limit | Value |
| --- | --- |
| Time for the whole fetch | A 14 s deadline. Each read can wait 8 s, each connection 3 s. |
| Redirects | At most 5. The robots.txt of each hop must allow it. |
| Page size | 2 MB after decompression |
| Candidate Photos found | At most 8: the recipe's `image`, then the page's `og:image` |
| What ingest keeps | Only the Original. The page's HTML is never stored. |

A recipe needs a title and at least one ingredient line. Steps can be empty. Details are in
[ADR 2026-10-24, website ingest](../adr/2026-10-24-website-ingest.md).

## The Original

The Original is the recipe as captured: title, description, author, ingredient lines (with their
component headings), steps, yield and Stated Times. Ingest also records the **extractor**:

| Extractor | Captured by |
| --- | --- |
| `recipe-scrapers` | The plain fetch in **Add a recipe** or the bulk import |
| `pasted-page` | A page that an Editor pasted |
| `playwright+recipe-scrapers` | The Fallback Chain's browser |
| `llm` | The Fallback Chain's model. Always stops at Awaiting Review. |

The Original does not change after ingest. Enrichment adds facts **beside** it, and the household's
changes go in Our Version, a layer on top. See
[Our Version and the Original](our-version-and-original.md).

## Queued Ingest states

A Queued Ingest keeps a Source that the plain fetch could not read, so the attempt is not lost. It
has no Card and is not in the Collection, so Visitors and the offline cache never see it.

```mermaid
stateDiagram-v2
    state "Waiting for the fallback" as Waiting
    state "Needs the page pasted in" as NeedsPage
    state "Recipe (Pending)" as Recipe
    [*] --> Waiting: fetch failed, or no recipe found
    [*] --> NeedsPage: robots.txt refuses, or private address
    Waiting --> Waiting: Fallback Chain fails again (reason updated)
    Waiting --> NeedsPage: Fallback Chain cannot read it
    Waiting --> Recipe: Fallback Chain saves it
    Waiting --> Recipe: Editor pastes the page and saves
    NeedsPage --> Recipe: Editor pastes the page and saves
    Waiting --> [*]: Discard
    NeedsPage --> [*]: Discard
```

| Reason, as the list shows it | Code | State it starts in | Can it pass by itself? |
| --- | --- | --- | --- |
| The site doesn’t allow automated fetching | `robots` | Needs a page | No |
| The site turned the request away | `blocked` | Waiting, for an HTTP 403 or another 4xx. Needs a page if the address leads to a private network. | Sometimes |
| The site asked for fewer requests | `rate_limited` | Waiting | Yes |
| The site had an error | `server_error` | Waiting | Yes |
| The site couldn’t be reached | `unreachable` | Waiting | Usually. It also covers redirect loops and pages over 2 MB, which do not pass. |
| No recipe was found on the page | `no_recipe` | Waiting | Sometimes: the Fallback Chain's browser runs the page's scripts |

## The Fallback Chain

The operator runs the Fallback Chain on their own machine with the `fallback` CLI. It is not part of
the app and does not run by itself. It takes each **waiting** Queued Ingest through these steps, and
stops at the first that gives a recipe:

```mermaid
flowchart LR
    W[Waiting<br/>Queued Ingest] --> B[1. A browser<br/>loads the page]
    B -->|temporary failure| W
    B -->|robots, blocked,<br/>404| NP[Needs a page]
    B --> RS[2. recipe-scrapers<br/>on the loaded page]
    RS -->|recipe| SV[Saved: Pending,<br/>with photos]
    RS -->|no recipe| M[3. A model reads<br/>the page text]
    M -->|answer passes<br/>the check| SL[Saved: Pending,<br/>llm, no photos]
    M -->|no answer, or<br/>check fails| NP
```

- A temporary failure (`rate_limited`, `server_error`, `unreachable`) leaves the Queued Ingest
  waiting, with its reason updated to the latest one. There is no retry limit.
- The CLI accepts a model's answer only if its title, lines and steps appear word for word in the
  page's text.
- A recipe that the chain saves is Pending, and its Ingest Channel is **Add a recipe**.

See [Enrichment and the Fallback Chain](../operate/enrich-and-fallback.md).

## Enrichment Status

Enrichment adds structured facts to a saved recipe: parsed lines, Canonical Ingredients, conversions,
substitutions that the recipe states, step segments and a Suggested Difficulty. The operator runs it
with the `enrich` CLI. It is not automatic. See [Facts and how changes propagate](facts-and-propagation.md).

```mermaid
stateDiagram-v2
    state "Awaiting Review" as AwaitingReview
    [*] --> Pending: Save recipe
    Pending --> AwaitingReview: enrich (Add a recipe, or an llm Original)
    Pending --> Ready: enrich (bulk import)
    AwaitingReview --> Ready: last Review Item confirmed or edited, or own Difficulty set
    Ready --> AwaitingReview: Undo of the Confirm Batch that made it Ready
    Pending --> [*]: Delete
    AwaitingReview --> [*]: Delete
    Ready --> [*]: Delete
```

| Status | What it means | What moves it on | What an Editor sees | What a Visitor sees |
| --- | --- | --- | --- | --- |
| **Pending** | Saved, not enriched. It has no facts. | The operator runs `enrich`. | The Card badge **Enrichment pending**. The recipe shows as written. **Adjust** is off, with "Scaling and units are ready once this recipe is enriched". | The same badge and recipe. |
| **Awaiting Review** | Enriched. An Editor must check the facts. | Confirm or edit the last Review Item of the Original. Or set the recipe's own Difficulty when the Suggested Difficulty is the last item. | Review Items marked in the recipe. The **Needs Review** chip on the Collection. Under that chip, the Card shows **Awaiting Review** and "N to check". | A normal Card with no badge. Adjust works. |
| **Ready** | Enriched and checked. | Nothing. It stays Ready. | A normal recipe. It can still have Review Items: from Our Version, or from an Enrichment Issue that a change on another recipe opened. | A normal recipe. |

These events do **not** change the Enrichment Status:

- [Re-enrichment](#re-enrichment). The recipe keeps its status.
- A change in Our Version. Our Version has its own status.
- A fix to a Canonical Ingredient or a wording on another recipe. The fix can open an Enrichment Issue
  on this recipe, which adds a Review Item, but a Ready recipe stays Ready.

When a confirm makes a recipe Ready, the app says "Confirmed. This recipe is now Ready, so it joins
the Grocery List and fridge matching." **Undo** in that message moves the recipe back to Awaiting
Review. For the review itself, see [Review enrichment](../guide/review-enrichment.md).

![A Card in the Collection with the Enrichment pending badge marked](../images/concepts/recipe-lifecycle-pending-card.png){ width="240" }

## Where each status counts

| Place | Pending | Awaiting Review | Ready |
| --- | --- | --- | --- |
| Collection grid | Shown, with **Enrichment pending** | Shown, with no badge | Shown |
| **Needs Review** chip (Editors) | Not counted: no facts yet | Counted and listed first, with the badge **Awaiting Review** | Counted only if Review Items are left |
| Search and Filters | Included | Included | Included |
| Recipe view: **Adjust** (scale, units) | Off | On | On |
| Recipe view: swaps, nutrition | None | Only Confirmed substitutions | Only Confirmed substitutions |
| Cooking mode | Works, with the text as written | Works | Works |
| Week Plan | Can be planned | Can be planned | Can be planned |
| Grocery List | Named under "Not on the list until they’re Ready:" | Named under "Not on the list until they’re Ready:" | Its lines are on the list |
| Fridge matching | Never matched | Never matched | Matched by its Canonical Ingredients |
| A Visitor's Demo week | Never planned | Never planned | Can be planned |

Code: `grocery.ts`, `fridge.ts`, `demoWeek.ts` and `CollectionScreen.tsx` in
[`frontend/src/`](../../frontend/src/).

## Our Version Status

Our Version is the household's own layer of changes on top of the Original. It has its own status, so
the recipe can stay Ready, on the Grocery List and in fridge matching, while the household's edits
wait for enrichment.

```mermaid
stateDiagram-v2
    state "Awaiting Review" as AwaitingReview
    [*] --> Ready: save Our Version with no new step
    [*] --> Pending: save an edited or added step
    Ready --> Pending: save an edited or added step
    Pending --> AwaitingReview: enrich
    AwaitingReview --> Ready: last Our Version Review Item checked
    Ready --> AwaitingReview: an Enrichment Issue opens
```

| Our Version Status | Meaning |
| --- | --- |
| None | The recipe has no Our Version. |
| Pending | An edited or added step waits for enrichment. |
| Awaiting Review | Enriched, or flagged by an Enrichment Issue. An Editor must check it. |
| Ready | Nothing is left to check in Our Version. |

An Enrichment Issue can open on Our Version when a wording is fixed on another line, when an unchanged
step mentions a line that Our Version removed or renamed, when a line's Step Portions add up past 1,
or after re-enrichment. A Pending recipe cannot have an Our Version: make one after enrichment. See
[Our Version](../guide/our-version.md).

## Re-enrichment

Re-enrichment is an explicit operator run of `enrich` with `--recipe <id>` or `--stale` (the recipes
whose Enrichment Version or FDC Snapshot release is out of date). It shows each recipe's fact changes
first, and writes only with `--write`.

| What re-enrichment does | What it never does |
| --- | --- |
| Replaces the facts of each Review Item that has no Confirmed fact | Change a Confirmed fact, or any fact of a Review Item that has one |
| Drops those items' old open Enrichment Issues and adds new ones | Change the recipe's Enrichment Status |
| Checks Our Version's steps against the new facts, and flags them | Change Our Version's own facts |
| Can move a Ready Our Version to Awaiting Review | Fetch the Source again |

## Related

- [Add a recipe](../guide/add-a-recipe.md)
- [Review enrichment](../guide/review-enrichment.md)
- [Facts and how changes propagate](facts-and-propagation.md)
- [Our Version and the Original](our-version-and-original.md)
- [Enrichment and the Fallback Chain](../operate/enrich-and-fallback.md)
- ADRs: [website ingest](../adr/2026-10-24-website-ingest.md),
  [Fallback Chain](../adr/2026-11-05-ingest-fallback-chain.md),
  [failed attempts](../adr/2026-11-10-fallback-records-failed-attempts.md),
  [bulk import](../adr/2026-11-25-bulk-import.md),
  [no manual re-ingest](../adr/2026-12-17-no-manual-re-ingest.md)
