# A line left without a match gets an Enrichment Issue, and an answer that leaves out a step is refused

The Work Packet's instructions told the model to leave out a line it can't match and a step it can't read, and `enrich apply` wrote the recipe without a word about either. The first full run on staging left 23 lines unmatched across 10 of its 17 recipes, and none had an Enrichment Issue (TaylorZowtuk/recipes#143). A left-out step was worse: it got no facts, so it wasn't a Review Item, and the recipe could become Ready without an editor learning of it.

## Decision

### A line may have no match, and an editor is told

- When an enrichment is stored, or dry-run, the API raises one open Enrichment Issue on `<line id>.match` for each of the Original's lines that ends up without a match, a line with no parse included. Its reason names the line: "olive oil has no match: pick its Canonical Ingredient, or confirm the line as it is".
- The issue proposes no correction and [settles on confirm](2026-11-23-original-changes-flag-our-version-steps.md). Confirming the line as it is settles it, as does any Review edit of the line. Undoing the Confirm Batch reopens it.
- A line confirmed without a match goes on the Grocery List under Other, as written, as before.
- Re-enrichment never raises it on a line kept because it has a Confirmed fact. On any other line, the new issue replaces the old open one.
- The model still leaves out a line it can't match.

### Every step must be answered

- `enrich apply` refuses a recipe's answer that leaves out any offered step, naming each one ("s3: answer every step"), and writes nothing for that recipe. Our Version's steps already had this rule.
- A step the model can't read is answered with no offers and no ingredients. It's stored as plain text, an unconfirmed Review Item with no Enrichment Issue.
- On re-enrichment, a step an editor confirmed is exempt, and must still be left out.
- The check is in `enrich apply`, not the API route.

## Why

- **Having no match can be right.** The FDC Snapshot may not hold the ingredient, or the line may hold two ("salt and pepper"). Our Version already accepts a line without a Canonical Ingredient, so an editor can accept one in the Original too.
- **The API raises the line's issue** because it sees the facts as stored, kept lines included, and only the API marks an issue as one that settles on confirm.
- **A step always has an answer.** Plain text is a valid one, so a missing step is a mistake in the answer, not a judgment for an editor. An unread step is a Review Item already, so it needs no issue.

## Consequences

- An Add a recipe recipe can't become Ready until an editor has settled each unmatched line. A bulk import's recipe still goes straight to Ready, with the open issue waiting in Needs Review.
- A line with no parse and no match has no fact to confirm. Confirming it settles the issue but doesn't keep the line, so re-enriching the recipe raises the issue again if the line still has no match.
- A line with a parse, confirmed without a match, has a Confirmed fact. Re-enrichment keeps it as it is and doesn't try to match it again.
- `ENRICHMENT_VERSION` goes up to 5. Recipes already stored aren't re-enriched: `enrich stale` lists them, and they get the new issues only when re-enriched.

## Considered options

- **Refuse an answer that leaves out a line:** rejected, because it would push the model to pick a wrong match, or keep the whole recipe Pending for one line.
- **An Enrichment Issue for a left-out step:** rejected, because the model can always answer a step, and Our Version already refuses the same omission.
- **An issue that only an edit settles:** rejected, because a line with no right match could then never be settled honestly.
