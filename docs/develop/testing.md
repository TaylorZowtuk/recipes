# Testing

This page tells you what each check does, how to run the tests you need, and how to behave on a shared
host.

## `make check`

`make check` runs these targets in parallel in the toolchain container (`make -j -O`), after it installs
the dependencies and the NLTK tagger. CI runs the same command on every pull request.

| Target | Tool | What it checks |
| --- | --- | --- |
| The docs build (the same as `make docs`) | MkDocs, `build --strict` | The docs site builds with no warning: every page outside `adr/` and `agents/` is in the nav, and every link, anchor and image resolves |
| `py-lint` | ruff | Every rule (`select = ["ALL"]`) and the formatter (`ruff format --check`) on `backend/` |
| `py-types` | pyright | Strict type checking of `backend/` |
| `py-test` | pytest, 4 xdist workers, `--dist loadgroup` | Every backend test |
| `ts-lint` | Biome | Lint and format of `frontend/` |
| `ts-types` | tsc | `tsc -p .` on `frontend/` |
| `ts-test` | Vitest | Every `src/**/*.test.ts(x)` |
| `tf` | Terraform | `fmt -check`, then `init -backend=false` and `validate` for `bootstrap/` and each stack |
| `tf-test` | Terraform | `terraform test` in `infra/tests/`, on mock providers |
| `links` | lychee | Relative links and `#anchors` in every markdown file (offline; `node_modules`, `.venv` and `.claude` left out) |
| `api-drift` | `scripts/api-client.sh` + diff | `frontend/src/api/schema.ts` matches the API. If not: run `make api-client` |
| `sh-lint` | shellcheck | `scripts/*.sh` and `docker/*.sh` at warning level, and that git records them as executable |
| `sh-test` | bash | `scripts/browser.test.sh`: the watched browser's URL guard. `scripts/restore.test.sh`: what the restore targets refuse, and how they pass their inputs on |
| `workflows` | actionlint | `.github/workflows/*.yml` |

!!! warning "The 60 s budget"
    `make check` must stay under 60 s warm. A new check that is slow belongs in CI's e2e jobs, or must
    run in parallel with the rest. pytest uses 4 workers because GitHub's runners have four CPUs; more
    workers only contend with the other checks.

When `make check` fails:

| Failure | Fix |
| --- | --- |
| A ruff or Biome format error | `make fix` |
| `API client is stale: run make api-client` | `make api-client`, then commit `schema.ts` |
| `Not executable (git update-index --chmod=+x): …` | Run that command for the script |
| A MkDocs warning (strict build) | Fix the page, link or nav entry it names. Run `make docs` to see the warning alone |
| A broken link or anchor | Fix the link. Heading anchors are the heading in lower case, with spaces as hyphens |
| A stale volume (imports that cannot be found in the container) | `make clean`, then `make setup` |

## Backend tests

| Fact | Detail |
| --- | --- |
| Where | [`backend/tests/`](../../backend/tests/), one `test_<area>.py` per area |
| How | Drive the API over HTTP with FastAPI's `TestClient`. Fake AWS with moto (DynamoDB, S3, SSM). Never touch a real stack |
| Fixtures | [`conftest.py`](../../backend/tests/conftest.py): `table`, `store`, `images`, `backups`, `app`, `client` (a Visitor), `editor_client`, `fetcher`, `fdc_snapshot`, `cancellation` (a fake DynamoDB cancellation) |
| Sign-in | Tests inject their own settings and a fake verifier through `create_app(auth=…)` |
| The web | `FakeWeb` in [`tests/fake_web.py`](../../backend/tests/fake_web.py). Its resolver puts every named host on a public address |
| Data | Synthetic only: `tests/fixtures/` (a small FDC Snapshot, a spice sheet, line and review fixtures) and `tests/pages/` (hand-written schema.org HTML) |
| Groups | `xdist_group` keeps tests that share a resource on one worker (`lambda_zip`, `browser`) |
| The Lambda zip | `test_lambda_package.py` builds the zip and starts `run.sh` against moto's server |

To run one test: `make shell`, then `cd backend && uv run pytest tests/test_week_plan.py -k extras`.

## Frontend unit tests

| Fact | Detail |
| --- | --- |
| Where | Next to the code: `src/x.test.ts(x)` |
| Tool | Vitest with jsdom |
| Style | Test the logic modules directly. Stores take their storage, API and clock as arguments, so tests pass fakes. No pixel-diff snapshots |

To run one file: `make shell`, then `cd frontend && pnpm exec vitest run src/grocery.test.ts`.

## End-to-end tests

Playwright runs in the toolchain container, which is built on Microsoft's Playwright image at the version the
lockfile pins.

### What runs where

```mermaid
flowchart LR
    pw["Playwright"] --> preview["vite build + vite preview<br/>127.0.0.1:4173"]
    preview -->|"/api, /images proxy"| api["recipes.e2e_server<br/>recipes.local:app on moto<br/>127.0.0.1:8787"]
    api --> fake["Fake web<br/>plateful.test"]
```

| Run | How | Projects | Tests |
| --- | --- | --- | --- |
| Local build | `make e2e` | All six | All |
| Local build, one shard | `E2E_SHARD=<current>/<total> make e2e` | All six | One shard |
| Deployed stack | `E2E_BASE_URL=<url> make e2e` | `iphone-light`, `desktop-dark` | Only tests tagged `@deployed` |
| Your choice | `make shell`, then `cd frontend && pnpm exec playwright test …` with `--grep`, `--grep-invert` or `--project` | As given | As given |

The six projects are each device in each colour scheme:

| Device | Engine | Projects |
| --- | --- | --- |
| iPhone 15 | WebKit | `iphone-light`, `iphone-dark` |
| Pixel 7 | Chromium | `pixel-light`, `pixel-dark` |
| Desktop Chrome | Chromium | `desktop-light`, `desktop-dark` |

In CI ([`ci.yml`](../../.github/workflows/ci.yml)), after `check` passes, eight parallel jobs each run one
shard and upload a Playwright report. The `e2e` job, which branch protection requires, passes only when every
shard passed. CI retries a failed test once; locally there are no retries. A run against a deployed stack
records no traces, because its report is a public artifact and traces hold headers and storage.

### The `@deployed` tag

Tag a test `@deployed` (`test(title, { tag: "@deployed" }, …)`) only when it tests what only a deployed
stack shows:

- the real API through CloudFront,
- the headers and assets CloudFront serves,
- the service worker against real caching.

Each tagged test costs about 46 requests (23 in each of the two projects) of the WAF's per-IP limit (1000 per
5 minutes) on every staging deploy. Forgetting the tag costs deployed coverage, never WAF headroom. Today
`home.spec.ts` and `shell.spec.ts` hold the tagged tests.

### Fake sign-in

To test as an Editor, do what [`e2e/sign-in.spec.ts`](../../frontend/e2e/sign-in.spec.ts) does:

1. Stub `https://accounts.google.com/gsi/client` with `page.route`, with a fake that draws a button and
   hands the callback a credential.
2. Block service workers in that context (`test.use({ serviceWorkers: "block" })`). In WebKit, `page.route`
   stops seeing requests once a service worker registers.
3. Sign in with the credential `fake:editor@example.com`. `fake:<other email>` is a real account that is not
   an Editor; `fake-unverified:<email>` is an unverified one.
4. Skip the spec when `E2E_BASE_URL` is set. Only the local API accepts fake credentials.

### The fake web

Under `make e2e` and `make dev`, `PoliteFetcher` is replaced by `FakeWebsite`
([`local.py`](../../backend/src/recipes/local.py)). Every host but `plateful.test` is unreachable.

| URL on `https://plateful.test` | Result |
| --- | --- |
| `/<slug>` (any other path) | A synthetic recipe page titled after the last path segment, with three Candidate Photos |
| `/missing/…` | 404: nothing is stored |
| `/blocked/…` | 403: a waiting Queued Ingest |
| `/robots-denied/…` | robots.txt refuses it: a Queued Ingest that needs its page |
| `/no-recipe/…` | A page with no recipe: a waiting Queued Ingest |
| `/no-servings/<slug>` | The same recipe page, whose yield, "1 large pot", gives no servings |
| `/photos/<name>.png` | A generated placeholder photo (`-square` 800×800, `-wide` 1600×900, else 1200×800) |
| `/photos/missing/…` | 404 |

Each Source can be ingested once on the run's one shared server. So an add-recipe spec gives every page a path
unique to the project and attempt (`testInfo.project.name`, `retry` and `repeatEachIndex`), is not
`@deployed`, and skips when `E2E_BASE_URL` is set.

### The seeded Collection

[`seed.py`](../../backend/src/recipes/seed.py) writes the synthetic Collection. Specs rely on some of its
recipes:

| Recipe | Why specs use it |
| --- | --- |
| Sesame Noodles with Crispy Tofu (`E2E_RECIPE_ID`) | A Ready recipe with Components |
| Tomato Lentil Soup | Its only Difficulty is a Suggested Difficulty |
| Garlic Butter Green Beans | Awaiting Review, with a new Canonical Ingredient, a conversion, an open Enrichment Issue, a Confirmed substitute, two numbers that share a scale (250-275°F) and a temperature without a scale |
| Overnight Oats | Lines in cups and ounces (Adjust units) and a Confirmed substitute (Fridge swap) |
| Lemon Herb Roast Chicken | Has an Our Version, with an edited step waiting for enrich and a note |
| Smoky Taco Seasoning, Everyday Seasoning Salt | Ratio Recipes from a spreadsheet Source (Batch Size) |

Every project shares the seeded data. A spec that writes must not break another project's spec: write to
something only it uses, or stub the answer.

### Etiquette on a shared host

- **Run the specs you changed, not the full suite.** Use `--project` and a file path. Leave the full suite
  to CI.
- **Never run `make e2e` against staging by hand** unless you must. It shares the WAF limit with every
  other request from this machine, and with deploys.
- **Do not rerun a suite to chase an unrelated timeout.** Report it. A flaky test is a bug to fix, not a
  reason to retry.

## Screenshots for a pull request

A PR that changes UI includes before and after screenshots.

1. Add any new page to [`frontend/screenshots/pages.spec.ts`](../../frontend/screenshots/pages.spec.ts). Each
   entry names a path and options (sign in as an Editor, open a tab, click, go offline, and others; see the
   comment at the top of the file).
2. Run `make screenshots` (or `make screenshots BASE=<ref>`; the default is `origin/main`).
3. Find the images in `.screenshots/before/<viewport>-<scheme>/` and `.screenshots/after/…`. A page new in
   your branch has no before image.
4. Attach them to the PR.

## Screenshots for these docs

The annotated screenshots on this site come from a Playwright script in `frontend/docs-screenshots/`.
Run `make docs-screenshots` (or `SHOTS=<grep>` for some). See [Docs screenshots](docs-screenshots.md).

## Infra tests

See [Infrastructure code](infrastructure-code.md#tests).

## Related

- [Develop](index.md)
- [Contributing](contributing.md)
- [Make targets](../reference/make-targets.md)
