# Develop Plateful

This page tells you how to run Plateful on your machine and how to work on it every day. It is for
developers and coding agents.

!!! note "The canonical agent instructions"
    [`AGENTS.md`](../../AGENTS.md) and the `AGENTS.md` files in [`backend/`](../../backend/AGENTS.md),
    [`frontend/`](../../frontend/AGENTS.md) and [`infra/`](../../infra/AGENTS.md) are the rules that coding
    agents load. These pages explain and organise the same facts. If the two disagree, the code is
    correct, then `AGENTS.md`.

## Before you start

You need only these on the host:

| Tool | Version | Why |
| --- | --- | --- |
| Docker with Compose v2 | Current | Every command runs in the toolchain container |
| git | Any recent | Worktrees, and the pre-commit hook |
| GNU make | 4 or later | The `Makefile` refuses older versions. On macOS, `brew install make` and run `gmake` |
| uv | Any recent | Only to install and run `pre-commit` |

!!! warning "Never run uv, pnpm, pytest or Node on the host"
    The dependencies live in Docker volumes (`frontend/node_modules`, `backend/.venv`). A host install
    puts a second copy over those volumes. Host editors see empty `node_modules` and `.venv` folders, so
    they show unresolved imports. Trust `make check`, not the editor.

All versions come from the repo:

| What | Pinned in |
| --- | --- |
| Node | [`.nvmrc`](../../.nvmrc) |
| Python | `backend/.python-version` |
| Playwright and its browsers | The `@playwright/test` version in `frontend/pnpm-lock.yaml` |
| Terraform, uv, lychee, gitleaks, actionlint, shellcheck, the AWS CLI | [`docker/Dockerfile`](../../docker/Dockerfile) |

## Set up a checkout for the first time

1. Clone the repo, or make a worktree (see [Worktrees](#worktrees-and-compose-projects)).
2. Start Docker.
3. Run `make setup`.

    `make setup` builds the toolchain image, installs the backend and frontend dependencies into their
    volumes, and installs the pre-commit hook (gitleaks) with `uv tool`.

4. Run `make check` to make sure that everything passes before you change anything.

**Result:** the checkout is ready. The first commit in a fresh worktree waits for the image to build,
because the pre-commit hook runs gitleaks from the same image.

## The daily loop

```mermaid
flowchart LR
    dev["make dev<br/>(leave it running)"] --> edit["Edit code"]
    edit --> look["Check in the browser<br/>localhost:5173"]
    look --> test["Run a targeted test<br/>(make shell)"]
    test --> edit
    test --> fix["make fix"]
    fix --> check["make check"]
    check --> pr["Commit, open a PR"]
```

### Run the app

Run `make dev`. It starts two containers:

| Container | What runs | Reloads on edit |
| --- | --- | --- |
| `api` | FastAPI (`recipes.local:app`) on port 8787, on a fake DynamoDB and S3 (moto) | Yes. Each reload starts a fresh synthetic Collection |
| `web` | The Vite dev server, which proxies `/api` and `/images` to `api` | Yes, with hot module replacement |

Open <http://localhost:5173>. To use another port, run `make dev DEV_PORT=5174`.

The fake stack under `make dev`:

| Thing | Value |
| --- | --- |
| The Collection | The synthetic seed in [`backend/src/recipes/seed.py`](../../backend/src/recipes/seed.py) |
| The Editor | `editor@example.com`. The sign-in screen accepts the Google credential `fake:<email>` (`fake-unverified:<email>` for an unverified account) |
| The Service Token | `local-dev-service-token`, in the `x-plateful-service-token` header |
| The web, for Add a recipe | `https://plateful.test/<slug>` serves a synthetic recipe. See [Fake web](testing.md#the-fake-web) |
| Images | Stored in moto's bucket and served at `/images/*` by the dev app |
| Backups | An empty bucket: `backup pull` lists nothing |

### Check and fix

| Command | When | What it does |
| --- | --- | --- |
| `make fix` | Before you commit | Formats and applies safe lint fixes: ruff (backend), biome (frontend), `terraform fmt` (infra) |
| `make check` | Before you push, and after `make fix` | Runs the docs site's strict build and every lint, type check, unit test, Terraform check, link check and the API-client drift check in parallel. It must stay under 60 s warm. See [Testing](testing.md) |

### Run one test

Open a shell in the toolchain container with `make shell`, then run the test you need:

| To run | Command (in `make shell`) |
| --- | --- |
| One backend test file | `cd backend && uv run pytest tests/test_sync.py` |
| One backend test | `cd backend && uv run pytest tests/test_sync.py -k <name>` |
| One frontend unit test | `cd frontend && pnpm exec vitest run src/syncStatus.test.ts` |
| One e2e spec, one project | `cd frontend && pnpm exec playwright test e2e/week-plan.spec.ts --project iphone-light` |

!!! warning "The host is shared"
    Do not run the full e2e suite locally. Run the specs you changed, and let CI run the rest. See
    [Testing](testing.md#etiquette-on-a-shared-host).

### Add a dependency

1. Run `make shell`.
2. Run `cd frontend && pnpm add <package>`, or `cd backend && uv add <package>`.
3. Restart `make dev`.

## Which command do I run when

| I want to | Run |
| --- | --- |
| Set up a new checkout or worktree | `make setup` |
| See the app with hot reload | `make dev` |
| See the app on staging's data | `make dev STAGING_PROFILE=<profile>` |
| Format my code | `make fix` |
| Check everything before a push | `make check` |
| Run one test, or any tool without a make target | `make shell` |
| Change an endpoint or a model the API returns | Edit, then `make api-client`, then commit `frontend/src/api/schema.ts` |
| Take before/after screenshots for a UI PR | `make screenshots` |
| Regenerate the docs' screenshots | `make docs-screenshots` |
| Build and preview these docs | `make docs`, `make docs-serve` |
| Run end-to-end tests the way CI does | Leave it to CI. Locally, run one spec in `make shell` |
| Run the enrich, fallback, backup or bulk import CLI | `make enrich ARGS='…'` (and `fallback`, `backup`, `bulk-import`). See [CLI reference](../reference/cli.md) |
| Check a manual step that needs a person signed in | `make browser URL=<url>`, then `make browser-stop` |
| Free Docker resources of this worktree | `make clean` |
| Free Docker resources of deleted worktrees | `make prune` |

Every target, with its variables: [Make targets](../reference/make-targets.md).

## Run against staging

`make dev STAGING_PROFILE=<profile>` runs the same two containers, but the API uses staging's real
data in place of the fake.

```mermaid
flowchart LR
    browser["Your browser<br/>localhost:5173"] --> web["web: Vite"]
    web --> api["api: recipes.staging:app"]
    api -->|"~/.aws, read-only"| aws["Staging: table, images bucket,<br/>backup bucket, SSM /plateful/staging/"]
```

| Setting | Value |
| --- | --- |
| App | `recipes.staging:app`: the stack's API, plus the images bucket served at `/images/*` |
| Credentials | `~/.aws`, mounted read-only into the `api` container |
| Table | `plateful-staging` |
| Buckets | `plateful-staging-images-<account id>`, `plateful-staging-backup-<account id>` |
| SSM prefix | `/plateful/staging/` |
| Account ID | `STAGING_ACCOUNT_ID`, or else `AWS_ACCOUNT_ID` in the setup wizard's `.aws-setup.env` (in this checkout or the main one). With neither, `make dev` stops and says so |

The profile must:

- use static keys (SSO would need to write its cache, and the mount is read-only),
- set a region,
- belong to staging's dev user, which the setup wizard makes.

!!! warning "Name only the staging profile"
    The container can read the whole of `~/.aws`. Never name prod's profile.

To sign in against staging from `localhost`, staging's Google OAuth client must list
`http://localhost:5173`, and `http://localhost:<port>` for any other `DEV_PORT`, as JavaScript origins.
The [setup wizard](../operate/first-time-setup.md) asks for them.

## Worktrees and Compose projects

Each worktree gets its own Docker Compose project, so worktrees and agents can run commands at the
same time.

| Item | Per worktree or shared |
| --- | --- |
| Compose project name | Per worktree: `recipes-<folder>-<hash of path>` ([`scripts/project-name.sh`](../../scripts/project-name.sh)) |
| Toolchain image, containers, network | Per worktree |
| `node_modules` and `.venv` volumes | Per worktree |
| Tool caches (`recipes-cache` volume) | Shared by every worktree; each tool locks its own cache |
| Published ports | Only `make dev` (`DEV_PORT`, default 5173), `make docs-serve` (`DOCS_PORT`, default 8000) and `make browser` (a free port Docker picks) |

Inside one worktree, make runs the commands one at a time (`.NOTPARALLEL`), because they share the
dependency volumes. Containers run as your user, so the files they write are yours.

To run two dev stacks at once, give the second its own port: `make dev DEV_PORT=5174`.

## Clean up

| Command | Removes | When |
| --- | --- | --- |
| `make clean` | This worktree's containers, volumes, networks and images, and its watched browser | Before you delete a worktree. Also when a volume goes stale |
| `make prune` | The Docker leftovers of every worktree that no longer exists | When you deleted a worktree without `make clean`. It skips a project with a running container and never touches `recipes-cache` |

!!! tip "Docker network pool"
    Each worktree's Compose project makes its own network. Deleted worktrees that keep their networks can
    use up Docker's address pool, and then `make` and commits fail. Run `make prune`.

## Related

- [Repo layout](repo-layout.md)
- [Testing](testing.md)
- [Contributing](contributing.md)
- [Make targets](../reference/make-targets.md)
