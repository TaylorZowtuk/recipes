# Repo layout

This page tells you where each part of Plateful lives, and what each file or module does.

## The tree

```text
recipes/
├── AGENTS.md              ← the agents' rules: commands, layout, hard rules (CLAUDE.md includes it)
├── CONTEXT.md             ← the domain glossary
├── Makefile               ← every command; each runs in the toolchain container
├── compose.yaml           ← the toolchain container, and make dev's api and web services
├── compose.staging.yaml   ← added by make dev STAGING_PROFILE=… to point the API at staging
├── mkdocs.yml             ← this documentation site
├── .nvmrc                 ← the Node version
├── .pre-commit-config.yaml← the pre-commit hook: gitleaks only
├── .out-of-scope/         ← ideas decided against, with the reason (for triage)
├── .claude/skills/        ← the repo's Claude Code skills (enrich-pending)
├── .github/workflows/     ← backup-drill.yml, ci.yml, deploy.yml, docs.yml,
│                            kill-switch-reset.yml, restore.yml
├── backend/               ← the API, ingest and the CLIs: one uv project, one `recipes` package
│   ├── AGENTS.md
│   ├── pyproject.toml     ← dependencies and the ruff and pyright settings
│   ├── lambda/run.sh      ← the Lambda handler: uvicorn behind the Lambda Web Adapter
│   ├── src/recipes/       ← the package (one module per row in the table below)
│   │   └── data/          ← the committed FDC Snapshot (CC0), shipped in the Lambda zip
│   └── tests/             ← pytest: TestClient + moto. fixtures/ and pages/ hold synthetic data
├── frontend/              ← the PWA: one pnpm package
│   ├── AGENTS.md
│   ├── index.html
│   ├── vite.config.ts     ← Vite, the PWA plugin (injectManifest, src/sw.ts) and the dev proxy
│   ├── playwright.config.ts
│   ├── biome.json         ← lint and format rules
│   ├── public/            ← icons and robots.txt
│   ├── src/               ← the app (grouped by feature below)
│   │   └── api/           ← client.ts, and schema.ts, which make api-client generates
│   ├── e2e/               ← Playwright specs
│   ├── screenshots/       ← pages.spec.ts, for make screenshots
│   └── docs-screenshots/  ← the annotated screenshots of this site
├── infra/                 ← Terraform
│   ├── AGENTS.md
│   ├── bootstrap/         ← the account's one-time setup
│   ├── modules/           ← shared modules (README.md lists them)
│   ├── stacks/prod/       ← thin caller of modules/stack
│   ├── stacks/staging/    ← the same, plus the dev user and prod's backup bucket's name
│   └── tests/             ← terraform test on mock providers
├── docker/
│   ├── Dockerfile         ← the toolchain image, then the watched browser's image
│   ├── browser.sh         ← runs inside the watched browser's container
│   └── browser-seccomp.json
├── scripts/               ← helpers the Makefile and the workflows call
└── docs/
    ├── adr/               ← the decisions, one dated file each
    ├── agents/            ← how agents use the issue tracker, labels and domain docs
    ├── hooks/             ← the site's MkDocs hook (code links to GitHub)
    └── …                  ← the pages of this site
```

Files that are gitignored but matter:

| Path | What it is |
| --- | --- |
| `.aws-setup.env` | The setup wizard's notes: `AWS_ACCOUNT_ID`, `STAGING_URL`. Never secrets |
| `.screenshots/` | `make screenshots` and `make browser-run` output |
| `.deploy/<stack>.env` | `url=https://<distribution domain>`, written by `make deploy` and `make restore-staging` |
| `backend/dist/lambda.zip`, `frontend/dist/` | The release `make build` makes |
| `backend/packet.json`, `answer.json`, `ask.json`, `substitutes.json` | The enrich and fallback CLIs' packets and answers. They hold recipe text: keep to these names |
| `backend/backups/` | `make backup ARGS='pull … --to backups'` output: the whole Collection |

## Scripts

| Script | Called by | What it does |
| --- | --- | --- |
| [`aws-setup.sh`](../../scripts/aws-setup.sh) | The human, on the host | The setup wizard for the AWS and GitHub steps only a person can do |
| [`api-client.sh`](../../scripts/api-client.sh) | `make api-client`, `make check` (`api-drift`) | Prints the OpenAPI schema (`python -m recipes.openapi`) and runs `openapi-typescript` on it |
| [`lambda.sh`](../../scripts/lambda.sh) | `make lambda`, `make build` | Builds a byte-for-byte reproducible arm64 zip: `run.sh`, the package and its runtime wheels |
| [`deploy.sh`](../../scripts/deploy.sh) | `make deploy` | `terraform apply` with the built zip, then uploads the PWA bundle in a safe order |
| [`migrate.sh`](../../scripts/migrate.sh) | `make migrate`, `make migrate-end` | Runs `python -m recipes.migrate run` or `end` on the stack's table |
| [`smoke.sh`](../../scripts/smoke.sh) | `make smoke` | Checks a deployed stack's responses through CloudFront |
| [`kill-switch.sh`](../../scripts/kill-switch.sh) | `make kill-switch-test`, `make kill-switch-reset` | Trips and resets a stack's kill switch |
| [`backup-snapshot.sh`](../../scripts/backup-snapshot.sh) | `make backup-snapshot` | Starts the pre-release Backup Snapshot and waits for it in the bucket |
| [`restore.sh`](../../scripts/restore.sh) | `make restore`, `make restore-staging` | Lists a stack's Backup Snapshots, or runs `python -m recipes.restore` on one |
| [`restore.test.sh`](../../scripts/restore.test.sh) | `make check` (`sh-test`) | Tests what `restore.sh` refuses, and that its inputs are never expanded |
| [`screenshots.sh`](../../scripts/screenshots.sh) | `make screenshots` | Before (`BASE`) and after screenshots of `frontend/screenshots/pages.spec.ts` |
| [`browser.sh`](../../scripts/browser.sh) | `make browser`, `browser-run`, `browser-stop` | The watched browser |
| [`browser.test.sh`](../../scripts/browser.test.sh) | `make check` (`sh-test`) | Tests `browser.sh`'s URL checks |
| [`project-name.sh`](../../scripts/project-name.sh) | The Makefile, `prune.sh` | A worktree's Compose project name |
| [`prune.sh`](../../scripts/prune.sh) | `make prune` | Removes the Docker leftovers of deleted worktrees |
| [`gitleaks.sh`](../../scripts/gitleaks.sh) | The pre-commit hook | Pipes the added lines of the staged diff to `make gitleaks` |

## Backend modules

Every module is in [`backend/src/recipes/`](../../backend/src/recipes/). Who uses it:
**API** (the Lambda), **CLI** (run on a developer's machine), **Dev** (`make dev` and tests only),
**Lambda** (another function from the same zip).

| Module | Used by | What it does |
| --- | --- | --- |
| [`api.py`](../../backend/src/recipes/api.py) | API | `create_app`, every route under `/api` except the session, the request and response models, the Updating guard, and the cache and `noindex` middleware |
| [`auth.py`](../../backend/src/recipes/auth.py) | API | Who is an Editor: Google ID token sign-in, the HMAC-signed session cookie, the Service Token, and the `/api/session` routes |
| [`models.py`](../../backend/src/recipes/models.py) | All | The domain model: one Pydantic shape for each DynamoDB item and API body. `SCHEMA_VERSION`, Card upkeep (`card_for`), `effective`, Review Items, Needs Review |
| [`store.py`](../../backend/src/recipes/store.py) | API, Lambda | The single DynamoDB table: keys, versioned writes, transactions, the `META#collection` bump |
| [`ingest.py`](../../backend/src/recipes/ingest.py) | API, CLI | Dedupe keys, the polite fetch (robots.txt, public addresses, size and time limits) and the parse into an Original with recipe-scrapers |
| [`servings.py`](../../backend/src/recipes/servings.py) | API, CLI | `servings_in`: the servings a yield's text gives. Ingest and the upgrade chain both use it |
| [`images.py`](../../backend/src/recipes/images.py) | API | Stores a photo as WebP under its content hash, with a card-size copy |
| [`edits.py`](../../backend/src/recipes/edits.py) | API | An Editor's edit of one Review Item, and how a line's new Canonical Ingredient or FDC food spreads to other recipes |
| [`our_version.py`](../../backend/src/recipes/our_version.py) | API | Saving Our Version whole, editing one Our Version line, re-enrichment against Our Version, and building a line's text from its parse |
| [`step_portions.py`](../../backend/src/recipes/step_portions.py) | API | Keeps each line's Step Portions across the effective steps at most 1, and flags Our Version steps that pass it |
| [`offers.py`](../../backend/src/recipes/offers.py) | API, CLI | The numbers, durations and temperatures found in a step's text (a temperature without a scale as both °F and °C, and two numbers that share a scale as one temperature), which the Work Packet offers and the API checks Segments against |
| [`fdc.py`](../../backend/src/recipes/fdc.py) | API, CLI | The FDC Snapshot: load on first use, search, convert a portion to a density or grams per count. `python -m recipes.fdc build` rebuilds it |
| [`groq.py`](../../backend/src/recipes/groq.py) | API | Asks Groq which Store Category an Extra belongs in: the app's only runtime LLM call |
| [`backup.py`](../../backend/src/recipes/backup.py) | Lambda, API, CLI | The Backup Snapshot handler, the presigned links for `backup pull`, and the `backup pull` CLI |
| [`kill_switch.py`](../../backend/src/recipes/kill_switch.py) | Lambda | Sets the API's reserved concurrency to 0 when the spend alarm fires |
| [`migrate.py`](../../backend/src/recipes/migrate.py) | CLI (deploy) | Schema migrations: the `UPGRADES` chain, the Updating window, `run` and `end` |
| [`restore.py`](../../backend/src/recipes/restore.py) | CLI (GitHub Actions) | Restores one recipe or one Week Plan from a Backup Snapshot, or a whole prod one into staging |
| [`openapi.py`](../../backend/src/recipes/openapi.py) | Dev | Prints the OpenAPI schema for `make api-client` |
| [`client.py`](../../backend/src/recipes/client.py) | CLI | How the CLIs reach a stack's API with the Service Token, which never leaves the API's origin |
| [`enrich.py`](../../backend/src/recipes/enrich.py) | CLI | The enrich CLI: `substitutes`, `packet`, `apply`, `stale` |
| [`packet.py`](../../backend/src/recipes/packet.py) | CLI | The Work Packet, and the checks on a model's answer before anything is written. `ENRICHMENT_VERSION` |
| [`substitutes.py`](../../backend/src/recipes/substitutes.py) | CLI | The Substitutes Packet and the checks on the substitutes file |
| [`parse.py`](../../backend/src/recipes/parse.py) | CLI | The ingredient parser (ingredient-parser-nlp): one line into its parse fact. In the Lambda zip, but its dependency (the `enrich` group) is not, so only the CLI can run it |
| [`fallback.py`](../../backend/src/recipes/fallback.py) | CLI | The Fallback Chain CLI: browser, then recipe-scrapers, then a model, for waiting Queued Ingests |
| [`browser.py`](../../backend/src/recipes/browser.py) | CLI | The Fallback Chain's headless Chromium fetcher, under the same fetch policy. In the Lambda zip, but Playwright (the `fallback` group) is not, so only the CLI can run it |
| [`bulk_import.py`](../../backend/src/recipes/bulk_import.py) | CLI | The bulk import CLI: a sources file's website and spreadsheet Sources |
| [`sheet.py`](../../backend/src/recipes/sheet.py) | CLI | Reads the blends in a Google Sheet's CSV export, each a Ratio Recipe |
| [`seed.py`](../../backend/src/recipes/seed.py) | Dev | The synthetic Collection for `make dev` and the e2e tests |
| [`local.py`](../../backend/src/recipes/local.py) | Dev | The API on a fake stack: moto, the seed, fake sign-in, the fake web at `plateful.test` |
| [`staging.py`](../../backend/src/recipes/staging.py) | Dev | The API on staging's resources, for `make dev STAGING_PROFILE=…` |
| [`dev.py`](../../backend/src/recipes/dev.py) | Dev | The `/images/*` route that only the dev apps serve |
| [`e2e_server.py`](../../backend/src/recipes/e2e_server.py) | Dev | Serves `recipes.local:app` on 127.0.0.1:8787 for Playwright |

The Lambda zip holds every module in `src/recipes/`, but only the runtime dependencies.
`pyproject.toml`'s dependency groups keep the rest out: `dev` (tests and linters), `enrich` (the NLTK-based
parser), `fallback` (Playwright) and `docs` (MkDocs, for the docs site).

## Frontend modules

Every file is in [`frontend/src/`](../../frontend/src/). Each `x.ts` has its test next to it as
`x.test.ts`. Components are `PascalCase.tsx`; logic with no React is `camelCase.ts`.

| Feature | Files | What they do |
| --- | --- | --- |
| App frame | `main.tsx`, `App.tsx`, `Shell.tsx`, `Screen.tsx`, `Sheet.tsx`, `Tabs.tsx`, `Toast.tsx`, `LoadFailed.tsx`, `icons.tsx`, `index.css`, `back.ts`, `online.ts` | Startup, routes, the four places, the sync banner, screens, sheets, tabs, toasts, the design tokens |
| API | `api/client.ts`, `api/schema.ts`, `writeOutcome.ts` | The typed client, the OAC body hash, and what an API answer means |
| Collection | `CollectionScreen.tsx`, `FiltersSheet.tsx`, `cardFilters.ts`, `TagList.tsx`, `titleSearch.ts`, `fold.ts`, `Plate.tsx`, `photo.ts`, `DifficultyMeters.tsx`, `statedTime.ts`, `needsReview.ts`, `slug.ts` | The Recipes tab: Cards, search, Tag chips, Filters, the Empty Plate, Needs Review counts |
| Recipe | `RecipeScreen.tsx`, `recipeComponents.ts`, `StepPieces.tsx`, `stepText.ts`, `amount.ts`, `nutrition.ts` | A recipe's header, Ingredients, Steps and About, Components, amounts in steps, Nutrition per serving |
| Adjust | `AdjustSheet.tsx`, `adjust.ts`, `BatchSize.tsx` | The Adjust choices: version, scale, units, Batch Size |
| Cooking | `CookingMode.tsx`, `cookingMode.ts`, `TimerDock.tsx`, `timers.ts`, `timerSound.ts`, `wakeLock.ts`, `stepTicks.ts`, `swaps.ts`, `RecipeSwaps.test.tsx` | Cooking mode, Timers, the alarm sound, the screen wake lock, Step ticks, swaps |
| Edit a recipe | `RecipeEditor.tsx`, `RecipeFields.tsx`, `editRecipe.ts` | The Edit sheet's Draft: Preview Photo and Focal Point, Difficulty, Servings, Tags, delete |
| Our Version | `OurVersionEditor.tsx`, `ourVersionDraft.ts`, `ourVersion.ts` | The Our Version editor and `effective` (the overlay on the Original) |
| Review | `ReviewSheet.tsx`, `ItemEditForm.tsx`, `review.ts`, `factEdits.ts` | Review Items, confirm, Confirm Batches and undo, the edit forms for a line, step, substitute and Difficulty |
| Add a recipe | `AddRecipeScreen.tsx`, `addRecipe.ts`, `PhotoPicker.test.tsx` | Ingest, Queued Ingests, paste the page, Candidate Photos |
| Week | `WeekPlanScreen.tsx`, `DaySheet.tsx`, `weekPlan.ts`, `weeks.ts`, `weekDates.ts`, `demoWeek.ts`, `DemoBanner.tsx` | The Week Plan, its device store, calendar arithmetic, the Visitor's Demo |
| Grocery | `GroceryListScreen.tsx`, `grocery.ts`, `groceryActions.ts`, `groceryQueue.ts` | The Grocery List's aggregation, Extras, Pantry Staples, item actions, Queued Changes |
| Fridge | `FridgeScreen.tsx`, `fridge.ts`, `fridgeStore.ts` | The Fridge and its matching |
| Sites | `FavoriteSitesScreen.tsx`, `favoriteSites.ts` | The Sites tab and its Draft |
| Kitchen settings | `KitchenSettingsScreen.tsx`, `kitchenSettings.ts` | Store Categories and Pantry Staples |
| Sync and offline | `syncEngine.ts`, `collection.ts`, `sw.ts`, `syncStatus.ts`, `schemaReload.ts`, `schemaVersion.ts`, `releaseSwitch.ts`, `newBuild.ts`, `safeMoment.ts`, `unsavedInput.ts` | The cache, the poll, the service worker, the banners, the schema reload, the release switch and its safe moment |
| Auth | `session.ts`, `SignInScreen.tsx`, `googleIdentity.ts`, `AccountMenu.tsx`, `accountMenu.ts` | Sign in and out, the remembered role, the account menu |

Test-only helpers: `nutrition.fixtures.ts`, `review.fixtures.ts`, and in `e2e/`, `stubCollection.ts`.

## Infra

| Path | What it is |
| --- | --- |
| [`infra/bootstrap/`](../../infra/bootstrap/main.tf) | The account's one-time root: state bucket, GitHub OIDC, spend alarm, deploy roles, OACs |
| [`infra/modules/`](../../infra/modules/README.md) | One directory per module. The README has a table of them |
| [`infra/stacks/prod/`](../../infra/stacks/prod/main.tf), [`infra/stacks/staging/`](../../infra/stacks/staging/main.tf) | Each stack's values, calling `modules/stack` |
| [`infra/tests/`](../../infra/tests/main.tf) | `terraform test` runs on mock providers |

See [Infrastructure code](infrastructure-code.md).

## Related

- [Backend](backend.md), [Frontend](frontend.md), [Infrastructure code](infrastructure-code.md)
- [Make targets](../reference/make-targets.md)
