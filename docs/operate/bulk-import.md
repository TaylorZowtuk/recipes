# Bulk import a sources file

This guide adds many recipes at once from a sources file: a CSV list of website pages and Google
Sheets. Recipes from the bulk import skip Awaiting Review: enrichment takes them straight to Ready.

## Before you start

| You need | Detail |
| --- | --- |
| The repo, with `make setup` done | |
| The stack's base URL | `http://api:8787` (local `make dev`), or the stack's `https://` CloudFront URL |
| The Service Token, exported as `PLATEFUL_SERVICE_TOKEN` | Only the Service Token may save a recipe as the bulk import. A signed-in Editor gets a `403`. |
| A sources file, **outside the repo** | The household's list of sites is private, and the repo is public |

!!! warning "Keep the sources file out of the repo"
    Never put the sources file in the repo or a worktree, and never commit it. The container mounts
    only the repo, so `make bulk-import` reads the file from stdin, which your shell redirects from
    anywhere on the host.

## The sources file

A CSV file with this header row, then one row per Source:

```csv
kind,location,notes
website,https://www.example.com/recipes/tomato-soup,
website,https://www.example.org/pie,"from the autumn list"
spreadsheet,https://docs.google.com/spreadsheets/d/<sheet id>/edit#gid=0,
book,The Example Cookbook p. 42,
```

| Column | Required | What it holds |
| --- | --- | --- |
| `kind` | Yes | `website`, `spreadsheet`, or any other word (skipped). Spaces around it are trimmed. |
| `location` | Yes | For `website`: the page URL. For `spreadsheet`: the Google Sheets link. Spaces around it are trimmed. |
| `notes` | No | Ignored. Use it for your own notes. |

| `kind` | What happens |
| --- | --- |
| `website` | Ingested through the API, as below |
| `spreadsheet` | Each blend in the sheet becomes a Ratio Recipe |
| Anything else (`book`, `video`…) | Skipped, with `skipped (not a website or spreadsheet Source)` |

The file is UTF-8. A byte order mark at the start (from a spreadsheet's "CSV UTF-8" export) is
removed.

### Spreadsheet Sources

| Rule | Detail |
| --- | --- |
| Link | `https://docs.google.com/spreadsheets/d/<id>/…`. A `gid` in the link (after `#` or `?`) picks the tab; without one, the first tab. |
| Sharing | The sheet must be shared as **Anyone with the link** can view. Otherwise it fails with `the sheet isn't shared as anyone with the link can view`. |
| Layout | Blocks of filled cells down one column: a blend's name, then its lines, ending at the first blank cell. Blocks can sit side by side and start in any row. |
| A blend | A block with a name and at least one line, where every line starts with an amount (`2`, `1.5`, `.5`, `1 1/4`, `1/2`), then an optional measure (`T` is a tablespoon, `t` a teaspoon) |
| Other blocks | Ignored (for example a note at the top). The run says how many it left out. |
| Two blends with one name | The second fails: `another blend in the sheet has this name` |

Each blend is keyed by the sheet's ID and the blend's name, so a re-run skips it.

## Steps

1. Export the Service Token:

    ```sh
    read -rs PLATEFUL_SERVICE_TOKEN && export PLATEFUL_SERVICE_TOKEN
    ```

2. Try the file on staging, or on local `make dev`, first:

    ```sh
    make bulk-import ARGS='https://<staging distribution domain> -' < /abs/path/to/sources.csv
    ```

3. Read the output. Each Source's line goes to stderr as it happens; the summary goes to stdout:

    ```text
    https://www.example.com/recipes/tomato-soup → ingested
    https://www.example.org/pie → queued for the fallback (blocked)
    https://docs.google.com/spreadsheets/d/…/edit#gid=0 [Taco seasoning] → ingested
    The Example Cookbook p. 42 → skipped (not a website or spreadsheet Source)
    Ingested 2, skipped 1, queued 1, failed 0
    Run the fallback to finish the queued Sources: make fallback ARGS='run https://…', or the enrich-pending skill
    ```

4. Run it against prod with prod's URL and token.
5. If anything was queued, run the Fallback Chain. Then enrich. See
   [Enrich and fallback](enrich-and-fallback.md).

**Result:** each ingested Source is a Pending recipe with the Ingest Channel **bulk import**. After
enrichment it is Ready, unless the model read its page.

## What happens to each Source

```mermaid
flowchart TB
    row[website row] --> ing[POST /api/ingest]
    ing -->|409: Source Guard| skip[skipped]
    ing -->|202: plain fetch failed| q[queued: a Queued Ingest]
    ing -->|200: captured| ph[Store each Candidate Photo<br/>POST /api/images]
    ph --> save[POST /api/recipes<br/>ingest_channel: bulk_import]
    save -->|201| ok[ingested: Pending]
    save -->|409| skip
    ing -->|404, other error| fail[failed]
```

| Outcome | Meaning | Counted as |
| --- | --- | --- |
| `ingested` | Saved as a Pending recipe, Ingest Channel bulk import. The first stored photo is its Preview Photo, centred. A photo that fails to store is dropped. | Ingested |
| `skipped (…)` | The Source Guard says the Source is already a recipe or a Queued Ingest, or the row's kind is not ingested | Skipped |
| `queued for the fallback (<reason>)` | The plain fetch could not read it. It is now a Queued Ingest. | Queued |
| `failed: <reason>` | Anything else: a `404`, a network error, a bad sheet | Failed |

Each failure is that Source's, or that blend's, alone. The run goes on.

## The Ingest Channel effect

The Ingest Channel decides where enrichment stops.

| How the recipe was saved | Ingest Channel | Extractor | After enrichment |
| --- | --- | --- | --- |
| Bulk import, plain fetch | bulk import | `recipe-scrapers` | **Ready** |
| Bulk import, spreadsheet blend | bulk import | `spreadsheet` | **Ready** |
| Bulk import queued it; the Fallback Chain's browser read it | Add a recipe | `playwright+recipe-scrapers` | **Awaiting Review** |
| Bulk import queued it; the model read it | Add a recipe | `llm` | **Awaiting Review** |
| Bulk import queued it; an Editor pasted the page | Add a recipe | `pasted-page` | **Awaiting Review** |

A Queued Ingest's recipe is always Add a recipe's, by the API's rule. So a Source on your list that a
plain fetch cannot read waits for review, even when the browser later captured it. See the
[bulk import ADR](../adr/2026-11-25-bulk-import.md).

## Run it again safely

A re-run is safe:

- A Source already in the Collection, or already queued, is skipped by its Source Guard before
  anything is fetched.
- A spreadsheet blend already saved is skipped.
- Only new rows and earlier failures do any work.

To retry failures, run the same file again, or a file with only the failed rows (the summary lists
each one under `Failed:`).

| Option | What it does | When to use it | What it changes elsewhere |
| --- | --- | --- | --- |
| Run the whole file again | Skips what is done; retries the rest | After a network problem, or after you added rows | Nothing for skipped Sources |
| Run a file of only the failed rows | Retries those | A long file with a few failures | The same |
| Discard a Queued Ingest in the app, then re-run | Frees the Source, so the bulk import tries the plain fetch again | A site that was down is back | A recipe saved this way is bulk import again |
| Delete a recipe, then re-run | Frees the Source; ingests it again as a new recipe | A capture went wrong | The old recipe's Our Version, Confirmed facts and Week Plan entries are lost |

!!! note "Rate limits"
    Each Source makes several requests (ingest, each photo, save). A long file against a stack counts
    toward the WAF's 1,000 requests per 5 minutes per IP. If the run starts to fail with `403`, wait
    5 minutes and run it again.

## Exit code

| Code | Meaning |
| --- | --- |
| 0 | No Source failed |
| 1 | At least one Source or blend failed, or the token is not set |
| 2 | Bad arguments (argparse). Through `make`, any failure exits 2. |

## Related

- [CLI reference: bulk_import](../reference/cli.md#bulk_import)
- [Enrich and fallback](enrich-and-fallback.md)
- [Add a recipe](../guide/add-a-recipe.md)
- [Recipe lifecycle](../concepts/recipe-lifecycle.md)
- [Spreadsheet Source ADR](../adr/2026-12-13-spreadsheet-source-and-ratio-recipes.md)
