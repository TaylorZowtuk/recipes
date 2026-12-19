# Contributing

This page tells you how work moves from an issue to `main`: issues and labels, branches and worktrees, pull
requests, the docs you must keep current, and the rules for working next to other agents.

The canonical rules for agents are in [`AGENTS.md`](../../AGENTS.md) and [`docs/agents/`](../agents/issue-tracker.md).

## Hard rules

These apply to every change, by a person or an agent.

| Rule | What it means |
| --- | --- |
| **The repo is public** | It never holds scraped recipe content, saved web pages or recipe images. Fixtures are synthetic: recipes written for the repo, generated placeholder images, hand-written minimal schema.org HTML. The CC0 FDC Snapshot is the one third-party dataset, and it is not a fixture |
| **No credentials of any kind** | Not only prod's. Local development reaches staging through an AWS profile in `~/.aws`. The pre-commit hook runs gitleaks on every commit |
| **Use the glossary's vocabulary** | Name things in code, tests, issues and PRs with the terms in [`CONTEXT.md`](../../CONTEXT.md). Never use a term from an entry's *Avoid* line |
| **Never run uv, pnpm, pytest or Node on the host** | Use `make` targets or `make shell` |

When ingest turns up a new edge case, consider a synthetic fixture for it (`backend/tests/pages/`).

## Issues

Issues live in GitHub Issues on `TaylorZowtuk/recipes`. Use the `gh` CLI. See
[Issue tracker](../agents/issue-tracker.md).

```mermaid
stateDiagram-v2
    [*] --> needs_triage: new issue
    needs_triage --> needs_info: question for the reporter
    needs_info --> needs_triage: answered
    needs_triage --> ready_for_agent: fully specified slice
    needs_triage --> ready_for_human: needs a person
    needs_triage --> wontfix
    ready_for_agent --> [*]: PR with Closes #n merged
    ready_for_human --> [*]
```

| Label | Meaning |
| --- | --- |
| `needs-triage` | The maintainer needs to evaluate it. Every new issue starts here |
| `needs-info` | Waiting for the reporter |
| `ready-for-agent` | Fully specified. A vertical, demoable slice sized for one agent session |
| `ready-for-human` | Needs a person to do it |
| `wontfix` | Will not be done. Ideas decided against can go in [`.out-of-scope/`](../../.out-of-scope/re-ingest.md) with the reason |

See [Triage labels](../agents/triage-labels.md).

## Branches and worktrees

| Rule | Why |
| --- | --- |
| Work in your own worktree and branch | Another agent may be working in the repo now |
| Leave the main checkout's branch and working tree as you found them | Other sessions use it |
| Give each subagent that may edit, commit or run git its own worktree | The same reason |
| Run `make setup` in a new worktree | It has its own Compose project and volumes |
| Run `make clean` before you delete a worktree | Else its Docker networks and volumes stay. `make prune` cleans up after the fact |

## Pull requests

```mermaid
flowchart LR
    issue["ready-for-agent issue"] --> wt["Worktree + branch"]
    wt --> code["Change + tests"]
    code --> fix["make fix, make check"]
    fix --> shots["make screenshots<br/>(UI changes)"]
    shots --> pr["PR: Closes #n"]
    pr --> ci["CI: check + 8 e2e shards"]
    ci --> merge["Human squash-merges"]
    merge --> deploy["deploy.yml: staging,<br/>then prod on approval"]
```

| Rule | Detail |
| --- | --- |
| Link the issue | Put `Closes #n` in the PR body |
| UI changes | Include before/after screenshots from `make screenshots`. Check the UI in a real browser first (`make dev`) |
| Checks | `check` and `e2e` must pass. `e2e` is the one check branch protection requires; it fails unless every shard passed |
| `main` is protected | Every change reaches it through a PR. Never push to `main` |
| Merge | Squash only (`gh pr merge <pr> --squash`). The human merges |
| After the merge | [`deploy.yml`](../../.github/workflows/deploy.yml) deploys staging, runs smoke, the kill switch test and the deployed e2e tests, then prod after the human approves |

## Keep the docs current

| When your PR | It also updates |
| --- | --- |
| Introduces or changes a domain term | [`CONTEXT.md`](../../CONTEXT.md), in the same PR |
| Departs from an ADR | A new dated ADR in `docs/adr/` (`YYYY-MM-DD-<slug>.md`, never a number). The old ADR gets a "Superseded by …" line at the top. ADRs are never edited silently |
| Changes commands or the layout | [`AGENTS.md`](../../AGENTS.md) (and the folder's own `AGENTS.md`) |
| Changes a behaviour a page on this site describes | That page. Check the user guide, the concepts, the operator pages and the reference |
| Changes an endpoint or its models | The [API reference](../reference/api.md) and, if storage changes, the [Data model](../reference/data-model.md) |
| Adds or changes a make target | The [Make targets](../reference/make-targets.md) page |
| Changes a screen that has docs screenshots | The shots: `make docs-screenshots` |

Write docs pages to the rules in [Writing docs](writing-docs.md). Build the site with `make docs` (strict) to
check it.

## Work next to other agents

Assume another agent is working in this repo right now.

- Use your own worktree and branch.
- Shared GitHub issue bodies, such as the wayfinder map, may change under you. Fetch the body right before you
  edit it, change only your part, then fetch it again to confirm that everyone's edits survived.
- The host is shared: run targeted tests, not the full e2e suite. See
  [Testing](testing.md#etiquette-on-a-shared-host).
- Give a second dev stack its own port: `make dev DEV_PORT=5174`.

## Wayfinder artifacts

Work on a wayfinder ticket leaves one of two kinds of artifact. See
[Wayfinder artifacts](../agents/wayfinder-artifacts.md).

| Kind | Examples | What to do |
| --- | --- | --- |
| One-off | Research, prototypes | Push the branch, open a PR labelled `wayfinder:artifact`, close it at once without merging, link it from the ticket |
| Permanent | ADRs, `CONTEXT.md`, agent docs | Open a normal PR to `main` and leave it open. Tell the human, separately from the rest of your report, that it needs merging and what depends on it |

## The watched browser

For a manual check that needs a person, such as signing in as an Editor on staging, `make browser` shows a
real Chromium to the human through noVNC while you drive it with step scripts. Rules:

- Ask the human first.
- Never in CI, never against prod. Use local `make dev` when the check does not need staging.
- Sign in only with the **test account**, never a household account.
- Never read, print or save cookies, storage, request headers, HARs, traces or tokens.
- Stay under staging's WAF limit and reserved concurrency. Do not run it during a deploy's kill switch test.
- Always run `make browser-stop` when you are done.

Full steps: [`AGENTS.md`](../../AGENTS.md#watched-browser) and the
[watched browser ADR](../adr/2026-10-25-watched-browser.md).

## Related

- [Develop](index.md)
- [Testing](testing.md)
- [Decisions](../reference/decisions.md)
