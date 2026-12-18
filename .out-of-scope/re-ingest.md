# Re-ingest

Fetching a saved recipe's Source again, so that an editor can review the new capture and replace the Original with it, is out of scope.

## Why

The household didn't expect to use it, and it would have needed a diff view of the old and new Original and a flow to resolve each Our Version override whose Original line changed or vanished. A recipe's Original stays as it was captured. To change a recipe, edit it in Our Version. To fix a recipe that was captured badly, delete it and ingest its Source again as a new recipe. The decision is recorded in [the no manual re-ingest ADR](../docs/adr/2026-12-17-no-manual-re-ingest.md).

## Prior requests

- TaylorZowtuk/recipes#83
