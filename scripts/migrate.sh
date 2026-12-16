#!/usr/bin/env bash
# Schema migrations on one stack ($1: run or end, $2: staging or prod), with the AWS credentials and
# TF_STATE_BUCKET in the caller's environment, like scripts/deploy.sh: `make migrate STACK=<stack>`
# and `make migrate-end STACK=<stack>`. The deploy jobs run `run` right before `make deploy` and
# `end` right after it, so the table is Updating (the API refuses writes) through the apply.
#   run: upgrade the table to this checkout's schema version, opening the Updating window first;
#        a table already there, or not yet bootstrapped, opens none.
#   end: close the Updating window, if one is open.
# The table comes from the stack's table_name output; a stack never deployed has none, and is skipped.
set -euo pipefail

die() { echo "migrate: $*" >&2; exit 1; }
say() { echo "migrate: $*"; }

action=${1:-}
stack=${2:-}
repo=$(git rev-parse --show-toplevel)
root=$repo/infra/stacks/$stack
[[ $action == run || $action == end ]] || die "usage: scripts/migrate.sh <run|end> <stack>"
target=migrate
[[ $action == run ]] || target=migrate-end
[[ -n $stack && -d $root ]] || die "usage: make $target STACK=<$(ls "$repo/infra/stacks" | paste -sd '|')>"
[[ -n ${TF_STATE_BUCKET:-} ]] || die "set TF_STATE_BUCKET to infra/bootstrap's state_bucket output"

tf() { terraform -chdir="$root" "$@"; }
tf init -input=false -reconfigure -backend-config="bucket=$TF_STATE_BUCKET" >/dev/null
# A state that can't be read fails here; only a missing output means there's no table yet.
table=$(tf output -json | jq -r '.table_name.value // empty')
if [[ -z $table ]]; then
  say "$stack has no table_name output yet (its table comes with this deploy), so there's nothing to migrate. Skipping."
  exit 0
fi

cd "$repo/backend"
uv run --locked --no-dev --quiet python -m recipes.migrate "$action" --table "$table"
