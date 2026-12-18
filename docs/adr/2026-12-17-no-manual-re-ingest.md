# There is no manual re-ingest: the Original stays as captured

Supersedes in part three ADRs, which assumed an editor could fetch a saved recipe's Source again and review the result:

- the [enrichment pipeline ADR](2026-09-26-enrichment-pipeline.md)'s Re-ingest bullet, where a reviewed re-ingest re-enriches the Original and keeps Confirmed facts on unchanged lines;
- the [recipe data model ADR](2026-09-29-recipe-data-model.md)'s line ids on re-ingest (an unchanged line keeps its id, a changed one gets a new id), its Our Version override that is kept and flagged when a re-ingest changes or removes its Original line, and the re-ingest as one reason the raw HTML isn't kept;
- the [candidate photos ADR](2026-10-24-candidate-photos-stored-before-save.md)'s photo offered again on a re-ingest, in its Dedupe bullet.

Everything else in those ADRs stands. Line ids are still assigned at ingest, never reused, and continued by Our Version additions. The raw HTML still isn't kept, because it's the site's whole copyrighted page. Photo dedupe still stores the same photo found on two Sources once.

## Decision

- **No endpoint, CLI or screen fetches a Source again for a recipe that's already saved.** Ingesting a Source that's already in the Collection is still refused by its Source Guard.
- **A recipe's Original stays as it was captured.** Review edits and Re-enrichment work as before.
- **A household that wants to change a recipe does it in Our Version.**
- **A badly captured recipe is deleted and ingested again,** as a new recipe.

## Why

The household didn't expect to use it. Building it would have needed an editor-facing diff of the old and new Original, and a flow to resolve each Our Version override whose Original line changed or vanished: a lot of design for a flow nobody expected to use.

Our Version already covers a change the household wants. Deleting the recipe and ingesting its Source again covers a capture that went wrong, at the cost of whatever the old recipe had gathered, such as its Our Version and Confirmed facts.
