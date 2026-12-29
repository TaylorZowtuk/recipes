# Run `make help` for the list of commands. On the host, each command runs in the toolchain
# container (docker/Dockerfile, compose.yaml); inside it, IN_CONTAINER is set and the recipes
# below the `else` do the work.
SHELL := bash
.SHELLFLAGS := -euo pipefail -c
.DEFAULT_GOAL := help

.PHONY: help setup check fix e2e screenshots api-client lambda build deploy smoke kill-switch-test \
	kill-switch-reset backup-snapshot restore restore-staging migrate migrate-end dev docs docs-serve docs-screenshots browser browser-run browser-stop shell enrich fallback backup \
	bulk-import clean prune gitleaks aws deps nltk-data dev-api dev-web docs-build py-lint py-types py-test ts-lint ts-types ts-test tf \
	tf-test links api-drift sh-lint sh-test workflows

ifeq ($(filter 4.% 5.%,$(MAKE_VERSION)),)
$(error GNU make 4 or later is required (macOS: `brew install make`, then run `gmake`))
endif

help: ## List the commands
	@grep -E '^[a-z0-9-]+:.*## ' $(MAKEFILE_LIST) | awk -F':.*## ' '{printf "  make %-18s %s\n", $$1, $$2}'

ifndef IN_CONTAINER

# The commands share the dependency volumes, so they run one at a time.
.NOTPARALLEL:

# One Compose project per worktree (scripts/project-name.sh), so worktrees never share containers,
# volumes or ports.
top := $(shell git rev-parse --show-toplevel)
export COMPOSE_PROJECT_NAME := $(shell scripts/project-name.sh "$(top)")
export NODE_VERSION := $(patsubst v%,%,$(file < .nvmrc))
# The image's Playwright and browsers follow the version the lockfile resolves.
export PLAYWRIGHT_VERSION := $(shell sed -n "s|^  '@playwright/test@\([^']*\)':$$|\1|p" frontend/pnpm-lock.yaml | sort -u)
ifneq ($(words $(PLAYWRIGHT_VERSION)),1)
$(error Expected one @playwright/test version in frontend/pnpm-lock.yaml, found "$(PLAYWRIGHT_VERSION)")
endif
# Containers run as the host user, so the files they write are the host user's. Rootless Docker
# already maps the container's root to the host user.
ifneq ($(findstring rootless,$(shell docker info -f '{{.SecurityOptions}}' 2>/dev/null)),)
export HOST_UID := 0
export HOST_GID := 0
else
export HOST_UID := $(shell id -u)
export HOST_GID := $(shell id -g)
endif
export GIT_COMMON_DIR := $(shell git rev-parse --path-format=absolute --git-common-dir)
COMPOSE := docker compose
# `make dev STAGING_PROFILE=…` names staging's buckets, which end in the account ID: STAGING_ACCOUNT_ID,
# else AWS_ACCOUNT_ID from the setup wizard's .aws-setup.env, here or in the main checkout.
STAGING_ACCOUNT_ID ?= $(shell cat .aws-setup.env "$(GIT_COMMON_DIR)/../.aws-setup.env" 2>/dev/null | \
	sed -n "s/^AWS_ACCOUNT_ID='\{0,1\}\([0-9]\{12\}\)'\{0,1\}$$/\1/p" | head -n1)
export STAGING_ACCOUNT_ID
# `make browser` opens staging only at exactly its URL, read from .aws-setup.env (here or in the main
# checkout) and nowhere else: `override` ignores STAGING_URL in the environment or on the command line.
override STAGING_URL := $(shell cat .aws-setup.env "$(GIT_COMMON_DIR)/../.aws-setup.env" 2>/dev/null | \
	sed -n "s/^STAGING_URL='\{0,1\}\(https:\/\/[^']*\)'\{0,1\}$$/\1/p" | head -n1)
# Make the volume mountpoints so Docker doesn't create them owned by root, and the shared cache.
PREPARE := mkdir -p frontend/node_modules backend/.venv && docker volume create recipes-cache >/dev/null
RUN = $(PREPARE) && $(COMPOSE) --progress quiet run --rm --build $(RUN_FLAGS) tools
# The same, plus the AWS credentials in the caller's environment (compose.yaml's aws service).
RUN_AWS = $(PREPARE) && $(COMPOSE) --progress quiet run --rm --build -T aws
# scripts/restore.sh in the container, given its arguments as they are, with no second make to
# expand them.
RESTORE = bash -c 'export TF_PLUGIN_CACHE_DIR=$$XDG_CACHE_HOME/terraform-plugins && \
	mkdir -p "$$TF_PLUGIN_CACHE_DIR" && exec scripts/restore.sh "$$@"' restore
# $(call quoted,NAME): the variable's value as one shell word, which make and the shell never expand.
define newline


endef
quoted = $(if $(findstring $(newline),$(value $1)),$(error $1 must be one line))'$(subst ','\'',$(value $1))'
unexport STACK SNAPSHOT RECIPE WEEK

setup: ## Build the toolchain image, install dependencies and the pre-commit hook
	$(COMPOSE) build tools
	$(RUN) make deps
	uv tool install --quiet --upgrade pre-commit && uv tool run pre-commit install

check: ## Lint, type-check, unit-test, validate Terraform, check links, build the docs and check API-client drift (in parallel)
	$(RUN) make check

fix: ## Auto-format and apply safe lint fixes
	$(RUN) make fix

e2e: ## Run Playwright against a local build (Vite preview + FastAPI on moto)
	$(RUN) make e2e

screenshots: ## Before/after screenshots for a UI PR (BASE=origin/main by default)
	$(RUN) make screenshots BASE='$(or $(BASE),origin/main)'

api-client: ## Regenerate the committed TypeScript API client from FastAPI's OpenAPI schema
	$(RUN) make api-client

lambda: ## Build the API's Lambda zip into backend/dist/lambda.zip
	$(RUN) make lambda

build: ## Build a release: the Lambda zip and the PWA bundle (frontend/dist) that `make deploy` ships
	$(RUN) make build

deploy: ## Apply STACK=staging|prod and upload its PWA bundle, with the AWS credentials in your env
	$(RUN_AWS) make deploy STACK='$(STACK)'

smoke: ## Check a deployed stack's responses through CloudFront (URL=https://<distribution domain>)
	$(RUN) make smoke URL='$(URL)'

kill-switch-test: ## Trip STACK's kill switch with a test SNS message, then reset it (AWS credentials in your env)
	$(RUN_AWS) make kill-switch-test STACK='$(STACK)'

kill-switch-reset: ## Re-enable STACK's API after its kill switch tripped (check the bill first)
	$(RUN_AWS) make kill-switch-reset STACK='$(STACK)'

backup-snapshot: ## Take a pre-release Backup Snapshot of STACK and wait for it to land in the backup bucket (AWS credentials in your env)
	$(RUN_AWS) make backup-snapshot STACK='$(STACK)'

restore: ## Restore RECIPE=<id> or WEEK=<monday> on STACK from SNAPSHOT=<key>; without SNAPSHOT, list them (AWS credentials in your env)
	$(RUN_AWS) $(RESTORE) item $(call quoted,STACK) $(call quoted,SNAPSHOT) $(call quoted,RECIPE) $(call quoted,WEEK)

restore-staging: ## Load prod's SNAPSHOT=<key> into staging, replacing its data; without SNAPSHOT, list them (AWS credentials in your env)
	$(RUN_AWS) $(RESTORE) all $(call quoted,SNAPSHOT)

migrate: ## Upgrade STACK's table to this checkout's schema version, leaving it Updating (AWS credentials in your env)
	$(RUN_AWS) make migrate STACK='$(STACK)'

migrate-end: ## Close STACK's Updating window, which `make migrate` opened (AWS credentials in your env)
	$(RUN_AWS) make migrate-end STACK='$(STACK)'

dev: ## FastAPI (seeded fake table) + Vite with hot reload on localhost:$DEV_PORT (5173); STAGING_PROFILE=<profile> for staging
	$(PREPARE)
	$(COMPOSE) $(if $(STAGING_PROFILE),-f compose.yaml -f compose.staging.yaml) up --build api web

docs: ## Build the docs site (mkdocs.yml) strictly into site/
	$(RUN) make docs

docs-serve: ## Serve the docs site with live reload on localhost:$DOCS_PORT (8000)
	$(PREPARE)
	$(COMPOSE) up --build docs

docs-screenshots: ## Regenerate the docs' annotated screenshots into docs/images/ (SHOTS=<grep> for some)
	$(RUN) make docs-screenshots SHOTS='$(SHOTS)'

browser: ## A watched browser at URL=<local make dev or staging URL>, seen through noVNC (TIME_LIMIT=2h)
	TIME_LIMIT='$(or $(TIME_LIMIT),2h)' scripts/browser.sh start '$(URL)' '$(STAGING_URL)'

browser-run: ## Run the step script on stdin against the watched browser's page (OUT=.screenshots/browser)
	OUT='$(or $(OUT),.screenshots/browser)' scripts/browser.sh run

browser-stop: ## Stop the watched browser and remove its container and network
	scripts/browser.sh stop

shell: ## A shell in the toolchain container, with dependencies installed
	$(RUN) bash -c 'make deps nltk-data && exec bash'

enrich: ## Run the enrich CLI with ARGS (argv, file paths relative to backend/), without a TTY
fallback: ## Run the fallback CLI with ARGS (argv, file paths relative to backend/), without a TTY
backup: ## Run the backup CLI with ARGS (argv, file paths relative to backend/), without a TTY
bulk-import: ## Run the bulk import CLI with ARGS, e.g. ARGS='<base URL> -' < sources.csv, without a TTY
# stdin and stdout are only the CLI's, and only these runs see PLATEFUL_SERVICE_TOKEN. ARGS stays
# unexpanded: make neither exports it nor expands it, refuses it with a newline, and the host shell
# splits it at spaces into words, unglobbed, each reaching the CLI as one argument, never as shell.
unexport ARGS
enrich fallback backup bulk-import: RUN_FLAGS := -T -e PLATEFUL_SERVICE_TOKEN
enrich fallback backup bulk-import:
	$(if $(findstring $(newline),$(value ARGS)),$(error ARGS must be one line))
	@set -f && args='$(subst ','\'',$(value ARGS))' && $(RUN) bash -c 'make --no-print-directory \
		deps nltk-data >&2 && cd backend && exec uv run --locked --quiet python -m recipes.$(subst -,_,$@) "$$@"' \
		bash $$args

clean: ## Remove this worktree's containers, volumes, networks and images (run before deleting a worktree)
	scripts/browser.sh stop
	$(COMPOSE) down --volumes --remove-orphans --rmi all
	@# The watched browser's image is behind a Compose profile, which `down` doesn't see.
	docker image rm --force "$$COMPOSE_PROJECT_NAME-browser-image" >/dev/null 2>&1 || true

prune: ## Remove the containers, volumes, networks and images of worktrees that no longer exist
	scripts/prune.sh

gitleaks: RUN_FLAGS := -T
gitleaks: # The pre-commit hook: scan the diff on stdin for secrets
	@$(RUN) gitleaks stdin --redact --verbose --no-banner

aws: # The setup wizard's way into AWS: run $$CMD in the toolchain with the AWS credentials in your env
	@$(RUN_AWS) bash -c "$$CMD"

else

TF_ROOTS := infra/bootstrap $(wildcard infra/stacks/*)

deps:
	cd backend && uv sync --locked --quiet
	cd frontend && pnpm install --frozen-lockfile --silent

# The ingredient parser's NLTK tagger, fetched once into the shared cache so the enrich CLI and its
# tests then run offline. nltk.download returns False on a failed download rather than raising.
NLTK_TAGGER := averaged_perceptron_tagger_eng
nltk-data: deps
	[ -f "$$NLTK_DATA/taggers/$(NLTK_TAGGER)/$(NLTK_TAGGER).weights.json" ] || (cd backend && \
		uv run --locked python -c 'import os, sys, nltk; sys.exit(not nltk.download( \
			"$(NLTK_TAGGER)", download_dir=os.environ["NLTK_DATA"], quiet=True))')

check: deps nltk-data
	@$(MAKE) --no-print-directory -j -O docs-build py-lint py-types py-test ts-lint ts-types ts-test tf tf-test links \
		api-drift sh-lint sh-test workflows
	@echo "make check: all passed"

fix: deps
	cd backend && uv run --locked ruff check --fix . ../docs/hooks && uv run --locked ruff format . ../docs/hooks
	cd frontend && pnpm exec biome check --write .
	terraform fmt -recursive infra

e2e: deps
	cd frontend && pnpm exec playwright test

screenshots: deps
	scripts/screenshots.sh

api-client: deps
	scripts/api-client.sh frontend/src/api/schema.ts

lambda: deps
	scripts/lambda.sh backend/dist/lambda.zip

build: lambda
	cd frontend && pnpm exec vite build

# No deps: deploy runs only Terraform and the AWS CLI, on what `make build` already made.
deploy: export TF_PLUGIN_CACHE_DIR := $(XDG_CACHE_HOME)/terraform-plugins
deploy:
	mkdir -p $$TF_PLUGIN_CACHE_DIR
	scripts/deploy.sh '$(STACK)'

# No deps, like deploy: Terraform's outputs name the function, topic and configured concurrency.
kill-switch-test kill-switch-reset: export TF_PLUGIN_CACHE_DIR := $(XDG_CACHE_HOME)/terraform-plugins
kill-switch-test kill-switch-reset:
	mkdir -p $$TF_PLUGIN_CACHE_DIR
	scripts/kill-switch.sh $(patsubst kill-switch-%,%,$@) '$(STACK)'

# No deps, like deploy: the stack's backup_function_name output names the function.
backup-snapshot: export TF_PLUGIN_CACHE_DIR := $(XDG_CACHE_HOME)/terraform-plugins
backup-snapshot:
	mkdir -p $$TF_PLUGIN_CACHE_DIR
	scripts/backup-snapshot.sh '$(STACK)'

# Only the backend's runtime dependencies, no dev group: `uv run --locked --no-dev` in the script
# syncs them. The stack's table_name output names the table.
migrate migrate-end: export TF_PLUGIN_CACHE_DIR := $(XDG_CACHE_HOME)/terraform-plugins
migrate migrate-end:
	mkdir -p $$TF_PLUGIN_CACHE_DIR
	scripts/migrate.sh $(if $(filter migrate-end,$@),end,run) '$(STACK)'

smoke:
	scripts/smoke.sh '$(URL)'

# The API on a seeded fake table (recipes.local), or on staging's with STAGING_PROFILE.
dev-api:
	cd backend && uv run --locked uvicorn $(or $(API_APP),recipes.local:app) --host 0.0.0.0 --port 8787 --reload
dev-web:
	cd frontend && pnpm install --frozen-lockfile --silent && pnpm exec vite --host 0.0.0.0 --port 5173 --strictPort

# The docs site, from the backend's venv (its docs group). mkdocs.yml's paths are relative to itself.
# check runs docs-build alongside the other checks, after its own deps.
docs: deps docs-build
docs-build:
	cd backend && NO_MKDOCS_2_WARNING=1 uv run --locked mkdocs build --strict -f ../mkdocs.yml
docs-serve: deps
	cd backend && NO_MKDOCS_2_WARNING=1 uv run --locked mkdocs serve -f ../mkdocs.yml -a 0.0.0.0:8000
docs-screenshots: deps
	cd frontend && pnpm exec playwright test -c docs-screenshots/playwright.config.ts $(if $(SHOTS),--grep '$(SHOTS)')

# The docs site's hooks (docs/hooks/) run in the backend's venv, so they're checked with it.
py-lint:
	cd backend && uv run --locked ruff check . ../docs/hooks && uv run --locked ruff format --check . ../docs/hooks
py-types:
	cd backend && uv run --locked pyright . ../docs/hooks
# Four pytest-xdist workers: GitHub's runners have four CPUs, and more workers here only contend
# with the other checks. loadgroup keeps each xdist_group's tests on one worker.
py-test:
	cd backend && uv run --locked pytest -q -n 4 --dist loadgroup
ts-lint:
	cd frontend && pnpm exec biome check .
ts-types:
	cd frontend && pnpm exec tsc -p .
ts-test:
	cd frontend && pnpm exec vitest run
tf: export TF_PLUGIN_CACHE_DIR := $(XDG_CACHE_HOME)/terraform-plugins
tf:
	terraform fmt -check -recursive infra
	mkdir -p $$TF_PLUGIN_CACHE_DIR
	for s in $(TF_ROOTS); do \
		terraform -chdir=$$s init -backend=false -input=false >/dev/null && terraform -chdir=$$s validate -no-color || exit 1; \
	done
# infra/tests checks the modules and stacks offline, in its own root so it runs alongside tf.
tf-test: export TF_PLUGIN_CACHE_DIR := $(XDG_CACHE_HOME)/terraform-plugins-test
tf-test:
	mkdir -p $$TF_PLUGIN_CACHE_DIR
	terraform -chdir=infra/tests init -backend=false -input=false >/dev/null
	terraform -chdir=infra/tests test -no-color
links:
	lychee --offline --no-progress --include-fragments --exclude-path node_modules --exclude-path .venv --exclude-path .claude '**/*.md' '.out-of-scope/*.md'
# SC1087 is off: the wizard library at the top of scripts/aws-setup.sh writes `$$e[Enter …`, the
# escape variable followed by a bracket, which shellcheck mistakes for an array index.
sh-lint:
	shellcheck --severity=warning --exclude=SC1087 scripts/*.sh docker/*.sh
	@# make and the workflows exec these directly, so git must record them as executable.
	@bad=$$(git ls-files -s -- 'scripts/*.sh' 'docker/*.sh' | awk '$$1 != "100755" {print $$4}'); \
	[ -z "$$bad" ] || { echo "Not executable (git update-index --chmod=+x): $$bad"; exit 1; }
sh-test:
	scripts/browser.test.sh
	scripts/restore.test.sh
workflows:
	actionlint
api-drift:
	tmp=$$(mktemp) && trap 'rm -f $$tmp' EXIT && scripts/api-client.sh $$tmp && \
	diff -u frontend/src/api/schema.ts $$tmp || { echo "API client is stale: run make api-client"; exit 1; }

endif
