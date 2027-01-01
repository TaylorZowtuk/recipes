# Run enrichment and the Fallback Chain

This guide finishes the recipe pipeline's local steps on a stack: it captures waiting
[Queued Ingests](../reference/glossary.md) with the Fallback Chain, then enriches every Pending
recipe and Pending Our Version. A model (usually Claude Code) answers the Work Packets. The CLIs
check every answer before they write anything.

!!! tip "The fast way"
    In Claude Code, say **"enrich pending"** and name the stack. The `enrich-pending` skill
    ([`SKILL.md`](../../.claude/skills/enrich-pending/SKILL.md)) runs every step below, answers the
    packets and reports a summary. Read this page to know what it does and to check its work.

## Where this fits

```mermaid
flowchart LR
    add[Add a recipe / bulk import] -->|plain fetch fails| q[Queued Ingest: waiting]
    add -->|captured| pend[Recipe: Pending]
    q -->|fallback run / apply| pend
    q -->|nothing can read it| np[Queued Ingest: needs a page]
    np -->|Editor pastes the page| pend
    pend -->|enrich packet / apply| ar[Awaiting Review]
    pend -->|enrich apply, bulk import, not llm| ready[Ready]
    ar -->|Editor reviews| ready
```

See the [recipe lifecycle](../concepts/recipe-lifecycle.md) for the whole story, and
[Review enrichment](../guide/review-enrichment.md) for what the Editor does next.

## Before you start

| You need | Detail |
| --- | --- |
| The repo, with `make setup` done | Every command runs in the toolchain container |
| The stack's base URL | See the table below |
| The stack's Service Token, exported as `PLATEFUL_SERVICE_TOKEN` | Only `make enrich`, `make fallback`, `make backup` and `make bulk-import` pass it into the container |
| A model to answer the packets | Claude Code, or any model you paste the packet into |

| Stack | Base URL | Service Token |
| --- | --- | --- |
| local (`make dev` running in the same worktree) | `http://api:8787` | `local-dev-service-token` |
| staging | `STAGING_URL` from `.aws-setup.env` (`https://<distribution domain>`) | "Plateful staging service token" in your password manager |
| prod | Prod's CloudFront URL | "Plateful prod service token" |

Export the token without putting it on a command line or in your shell history:

```sh
read -rs PLATEFUL_SERVICE_TOKEN && export PLATEFUL_SERVICE_TOKEN
```

!!! warning "Packets hold recipe and page text"
    Keep the packet and answer files at these four gitignored names, and delete them when you are
    done: `backend/ask.json`, `backend/substitutes.json`, `backend/packet.json`,
    `backend/answer.json`. Never commit them. The repo is public.

File arguments in `ARGS` are relative to `backend/`. A shell redirect of make's output is relative to
the repo root. Below, `<BASE>` is the base URL.

## Part 1: the Fallback Chain

The Fallback Chain tries three things, in order, on each waiting website Queued Ingest:

```mermaid
flowchart TB
    start[Waiting Queued Ingest] --> br[Headless Chromium loads the page]
    br -->|404 / 410| np1[Needs its page: unreachable]
    br -->|robots / blocked| np2[Needs its page: that reason]
    br -->|rate_limited / server_error / unreachable| sw[Still waiting:<br/>reason recorded, retried next run]
    br -->|loaded| rs[recipe-scrapers on the loaded page]
    rs -->|recipe found| saved["Saved: Pending, extractor playwright+recipe-scrapers"]
    rs -->|no recipe, page has text| llm[Into the Work Packet for the model]
    rs -->|no recipe, no text| np3[Needs its page: no_recipe]
    llm -->|answer checked word for word| saved2[Saved: Pending, extractor llm]
    llm -->|null or rejected| np4[Needs its page: no_recipe]
```

### Steps

1. Run the chain, and save the packet:

    ```sh
    make --no-print-directory fallback ARGS='run <BASE>' > backend/packet.json
    ```

    Progress goes to stderr, one line per Source, then a summary:

    ```text
    https://example.test/soup → saved
    https://example.test/stew → needs the LLM
    https://example.test/pie → needs its page (blocked)
    https://example.test/cake → still waiting (rate_limited)
    Saved 1, 1 for the LLM, 1 need their page, 0 failed, 1 still waiting
    ```

2. Open `backend/packet.json`. If `items` is empty, go to Part 2.
3. Answer the packet per its `instructions` into `backend/answer.json`. For each item, give the
   recipe on the page exactly as written, or `null` if it has none.
4. Apply the answer:

    ```sh
    make --no-print-directory fallback ARGS='apply <BASE> packet.json answer.json'
    ```

5. If an answer was rejected, read its errors, correct it, and apply again with an answer file of only
   the corrected answers.

**Result:** each saved Source is now a Pending recipe with its Candidate Photos stored and the first
as its centred Preview Photo.

### What `apply` checks before it saves

| Check | Rejected when |
| --- | --- |
| The answer parses as `{"answers": [...]}` | Not that shape |
| Each `id` is in the packet and still a Queued Ingest | Not in the packet, or no longer queued (counted as failed) |
| The Original is valid | Missing fields, wrong types |
| It has ingredients and steps | Either list is empty |
| Every quote is on the page | The title, description, author, each ingredient line, each step, the yield text or a stated time text is not in the item's `text` word for word: whitespace aside, same capitals, not touching another word character |
| Line ids | Two lines share an id |

A rejected answer marks its Queued Ingest as needing its page (`no_recipe`), so the summary counts it
both as needing its page and as failed. A corrected answer applied again saves it: an Editor can also
paste the page in the app. The extractor of a model-read Original is always `llm`, whatever the
answer says.

### Outcomes

| Outcome | Queued Ingest after | Next step |
| --- | --- | --- |
| Saved | Gone; a Pending recipe in its place (Add a recipe channel) | Part 2 |
| For the LLM | Still waiting | Answer and `apply` |
| Needs its page | `needs_page`, with its reason | An Editor pastes the page in **Add a recipe**, or discards it |
| Still waiting | Waiting, reason updated | The next `fallback run` tries again |
| Failed (an error) | Unchanged | Read the error; run again |

`fallback run` exits 1 when any Source failed, but `backend/packet.json` is still the packet: answer
it. A still-waiting Source does not count as failed.

## Part 2: enrichment

Enrichment takes two packets. The first asks which substitutes each recipe itself states. The second
offers choices for every line and step.

```mermaid
sequenceDiagram
    participant O as You / the model
    participant C as enrich CLI
    participant A as API
    C->>A: read Collection and Pending recipes
    C-->>O: Substitutes Packet (ask.json)
    O-->>C: substitutes.json (quotes)
    C->>A: read again; check each quote
    C-->>O: Work Packet (packet.json)
    O-->>C: answer.json (choices)
    C->>A: read again; rebuild the packet; check the answer
    C->>A: PUT /api/recipes/{id}/enrichment (each passing recipe)
    A-->>C: status and Enrichment Issues
```

### Steps

1. Make the Substitutes Packet:

    ```sh
    make --no-print-directory enrich ARGS='substitutes <BASE>' > backend/ask.json
    ```

2. Answer it into `backend/substitutes.json`: for each line, quote each substitute the recipe itself
   states, with `quoted_from` (the line, a step, or `description`).
3. Make the Work Packet:

    ```sh
    make --no-print-directory enrich ARGS='packet <BASE> --substitutes substitutes.json' > backend/packet.json
    ```

    If a quote is wrong, it prints every error and no packet. Fix those quotes and run it again.

4. Answer the Work Packet per its `instructions` into `backend/answer.json`.
5. Apply the answer:

    ```sh
    make --no-print-directory enrich ARGS='apply <BASE> answer.json --substitutes substitutes.json'
    ```

    It prints one line per recipe, with its Enrichment Issues under it:

    ```text
    Tomato soup → awaiting_review
      i3.parse: 2 → 2-3 — the line gives a range
      i5.match: (none) → (none) — olive oil has no match: pick its Canonical Ingredient, or confirm the line as it is
    Spice rub → ready
    Bread → rejected, nothing written:
      i4: 7 isn't a number in the line
    Enriched 2 of 3 answered recipes, 1 failed
    ```

6. Correct each rejected recipe from its errors and apply again. If its offer changed, make a fresh
   packet first.
7. For a large packet, answer a batch of recipes at a time. Make a new packet after each `apply`,
   because each write can change the offers for other recipes (a new Canonical Ingredient or wording
   becomes a candidate elsewhere). Never answer two batches from one packet.

**Result:** each written recipe is Awaiting Review, or Ready. Each written Our Version is Awaiting
Review.

### What goes in the Work Packet

| Part | Holds |
| --- | --- |
| `fdc_release`, `store_categories`, `families` | Shared by every recipe |
| `recipes[]` | Each Pending recipe: its `offer_id`, each line with its parse, the numbers a quantity can be read as, candidate Canonical Ingredients and FDC foods with portions, offered substitutes; each step with the durations and temperatures code found in it (`o1`, `o2`…) and default uses. A temperature without a scale has two offers, `read_as` °F and °C. Two numbers that share a scale ("350-375°F") are one offer, with the second in `second_c` |
| `our_versions[]` | Each Ready recipe whose Our Version Status is Pending: its edited and added steps without Segments, the effective lines with their parses, and `context_steps` (read only) |
| `instructions` | How to answer |

### What the model may choose

The model only chooses among offers. It never writes a number that did not come from the parser,
the FDC Snapshot or the step's text, except:

- each Step Portion (how much of a line a step uses)
- a substitute's ratio
- a suggested Difficulty (prep, cook, cleanup, each 1 to 3)

### What `apply` checks before it writes

`apply` rebuilds the packet from the API and the same substitutes file, then checks each recipe's
answer. One bad choice rejects that recipe only. Nothing of a rejected recipe is written.

| Check | Example error |
| --- | --- |
| The answer is valid JSON of the right shape | `That isn't an answer to a Work Packet: …` |
| The recipe is in the packet | `<id> isn't in the packet` |
| Its `offer_id` matches the rebuilt offer | `its offer changed since the packet: make a new packet and answer that, …` |
| Every line exists and is answered once | `no line i9`, `i2: answered twice` |
| A Canonical Ingredient is one offered, or a new one in a Store Category that exists | `Canonical Ingredient c7 wasn't offered`, `no Store Category x` |
| The FDC food and portion were offered | Food or portion not offered |
| A corrected quantity is a number written in the line | `7 isn't a number in the line` |
| Substitutes were offered, once each, and are not the line's own match | `substitute margarine wasn't offered` |
| Confirmed facts are left out | `an editor confirmed it: leave it out` |
| Steps exist, once each; kept offers were made; uses name real lines | `no step s4`, `offer o3 wasn't made`, `no line i12` |
| At most one reading of a temperature without a scale is kept | `s2: offers o1 and o2 both read 165 degrees: keep at most one` |
| Every offered step is answered | `s3: answer every step` |
| Step Portions are more than 0, and a line's portions add up to at most 1 | `i2: its portions add up to 1.5, more than all of it` |
| At most 5 doubts per line; the write learns no more items than one transaction holds | |

A step the model can't read is answered with no offers and no ingredients. It is stored as plain text
for an Editor to check. A line the model can't match is left out of the answer. The API then gives
the line an Enrichment Issue, which an Editor settles by picking its Canonical Ingredient or by
confirming the line as it is.

The API checks again when it stores the facts (FDC release, ids, segments, portions, sizes). A
refusal prints `<title> → failed: <status> <detail>`.

### What decides the status

| The recipe | Status after `apply` |
| --- | --- |
| Ingest Channel **Add a recipe** | Awaiting Review |
| Ingest Channel **bulk import**, Original not from the model | Ready |
| Ingest Channel **bulk import**, Original extractor `llm` | Awaiting Review |
| An Our Version | Our Version Status Awaiting Review |

A line without a match does not hold back a bulk import's recipe. Its open Enrichment Issue waits in
**Needs Review**.

## When something fails

| What you see | Cause | Fix |
| --- | --- | --- |
| `Set PLATEFUL_SERVICE_TOKEN to the stack's service token` | Not exported in this shell | Export it, run again |
| `Couldn't list the Queued Ingests: 403 …`, or `→ failed: 403 {'detail': 'Only an editor can do that'}` | Wrong token for this stack: the API treats you as a Visitor. Reads still work, so `substitutes` and `packet` succeed. | Check the token matches the stack |
| `The base URL must be https, or http on 127.0.0.1, api, localhost: <url>` | A plain-http URL to a stack | Use the `https://` CloudFront URL |
| `The substitutes file doesn't match the recipes:` | A quote is not where it says | Fix the quote in `substitutes.json` |
| `→ rejected, nothing written:` | A choice was not offered | Correct the answer from the errors, apply again |
| `its offer changed since the packet` | Another write changed the recipe or its candidates | Make a new packet, answer it |
| `→ failed: 409 …` | The recipe changed since its packet | Make a new packet |
| `→ failed: 503 {'detail': 'updating'}` | The stack is Updating (a deploy runs) | Wait, run again |
| `→ failed: 429` or `5xx`, or a `403` that is not the API's JSON | The kill switch, or the WAF rate limit | See [Troubleshooting](troubleshooting.md) |
| `make` exits 2 | Any CLI failure. A redirect has still emptied or overwritten its file. | Read stderr above make's own lines |

Every failure is per recipe or per Source. The others go on.

## Re-enrich recipes

Re-enrichment runs enrichment again over recipes that are not Pending. It enriches only the
Original. Our Version's own facts stay as they are.

1. List stale recipes (an older Enrichment Version or FDC Snapshot release):

    ```sh
    make --no-print-directory enrich ARGS='stale <BASE>'
    ```

2. Run the same three commands as Part 2 with one of these on **each** of them:

    | Option | What it does | When to use it | What it changes elsewhere |
    | --- | --- | --- | --- |
    | `--stale` | Works on every recipe `stale` lists | After `ENRICHMENT_VERSION` changes or a new FDC Snapshot ships | Every stale recipe's unconfirmed facts |
    | `--recipe <id>` (repeat for more) | Works on those recipes | One recipe enriched badly | Only those recipes. A Pending or unknown id is refused. |

3. `apply` first does a dry run. It prints each recipe's changes to facts and open Enrichment Issues,
   and writes nothing:

    ```text
    Tomato soup:
      i3.match changed: tomato (FDC 123) → plum tomato (FDC 456)
      issue added: i3.match: (none) → plum tomato — …
    Checked 1 of 1 answered recipes, 0 failed
    Nothing written: rerun apply with --write to write these changes
    ```

4. Check the changes. If you agree, run `apply` again with `--write`.

| What re-enrichment keeps | What it replaces |
| --- | --- |
| Every Review Item with a Confirmed fact, whole, with its open issues | Every other item's facts and open issues |
| The recipe's Enrichment Status | The Enrichment Version and FDC release |
| Resolved issues | |

- A recipe that changed in any way since its packet is refused, because its offer changed. Make a
  fresh packet, answer it and dry-run it again.
- Leave out the steps an Editor confirmed. Every other step must be answered.
- A line that still has no match gets a new Enrichment Issue in place of its old open one, unless the
  line is kept because it has a Confirmed fact. A line with no parse and no match has no fact to
  confirm, so its issue comes back even after an Editor confirmed the line.
- Re-enrichment checks Our Version's steps against the new facts. A step that now mentions a line
  Our Version removed or renamed, or a line used past 1 across the effective steps, gets an
  Enrichment Issue, and a Ready Our Version becomes Awaiting Review.
- `--recipe` and `--stale` exclude each other. `--write` without one of them is refused.

See [Facts and propagation](../concepts/facts-and-propagation.md) for what each fact change affects.

## Clean up

1. Delete the four files:

    ```sh
    rm -f backend/ask.json backend/substitutes.json backend/packet.json backend/answer.json
    ```

2. Unset the token: `unset PLATEFUL_SERVICE_TOKEN`.

## Related

- [CLI reference: enrich and fallback](../reference/cli.md)
- [Bulk import](bulk-import.md)
- [Enrichment pipeline ADR](../adr/2026-09-26-enrichment-pipeline.md)
- [Ingest Fallback Chain ADR](../adr/2026-11-05-ingest-fallback-chain.md)
- [Fallback records failed attempts ADR](../adr/2026-11-10-fallback-records-failed-attempts.md)
