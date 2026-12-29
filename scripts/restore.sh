#!/usr/bin/env bash
# Restores from a Backup Snapshot, with the AWS credentials and TF_STATE_BUCKET in the caller's
# environment, like scripts/deploy.sh. With no snapshot key, both list the keys there are, newest
# first, and change nothing.
#   item <stack> <snapshot> <recipe id> <monday>: put one recipe or one Week Plan back on the stack
#        from its own snapshot (one of the last two is empty): `make restore`.
#   all <snapshot>: make staging hold what prod's snapshot does, and write its URL to
#        .deploy/staging.env for the workflow: `make restore-staging`.
# The output may be public: it never holds an item's content.
set -euo pipefail

die() { echo "restore: $*" >&2; exit 1; }

action=${1:-}
case $action in
  item) stack=${2:-} snapshot=${3:-} recipe=${4:-} week=${5:-} from=backup_bucket ;;
  all) stack=staging snapshot=${2:-} from=restore_bucket ;;
  *) die "usage: scripts/restore.sh item <stack> <snapshot> <recipe id> <monday> | all <snapshot>" ;;
esac
[[ $stack == staging || $stack == prod ]] ||
  die "usage: make restore STACK=<prod|staging> SNAPSHOT=<key> RECIPE=<id>|WEEK=<monday>"
if [[ $action == item && -n $snapshot ]]; then
  [[ -n $recipe || -n $week ]] || die "name what to restore: RECIPE=<id> or WEEK=<monday>"
  [[ -z $recipe || -z $week ]] || die "RECIPE and WEEK are both set: restore one at a time"
fi
[[ -n ${TF_STATE_BUCKET:-} ]] || die "set TF_STATE_BUCKET to infra/bootstrap's state_bucket output"

repo=$(git rev-parse --show-toplevel)
# Otherwise bash ignores a SIGINT that only it gets while Terraform runs, and goes on to restore.
trap 'exit 130' INT
tf() { terraform -chdir="$repo/infra/stacks/$stack" "$@"; }
tf init -input=false -reconfigure -backend-config="bucket=$TF_STATE_BUCKET" >/dev/null
outputs=$(tf output -json)
output() {
  jq -er --arg name "$1" '.[$name].value' <<<"$outputs" || die "$stack has no $1 output: deploy it first"
}
bucket=$(output "$from")

if [[ -z $snapshot ]]; then
  # The aws CLI's message can name the bucket, which ends in the account ID, so only its code is shown.
  errors=$(mktemp)
  trap 'rm -f "${errors:?}"' EXIT
  listed=$(aws s3api list-objects-v2 --bucket "$bucket" --prefix snapshots/ --query 'Contents[].Key' \
    --output json 2>"$errors") || {
    code="the aws CLI gave no error code" hint=
    [[ ! $(<"$errors") =~ An\ error\ occurred\ \(([A-Za-z]+)\) ]] || code=${BASH_REMATCH[1]}
    [[ $action != all ]] ||
      hint=". If staging can't read prod's backups, re-apply infra/bootstrap (scripts/aws-setup.sh)"
    die "can't list the Backup Snapshots: $code$hint"
  }
  keys=$(jq -r '. // [] | sort_by(split("/")[-1]) | reverse[]' <<<"$listed")
  [[ -n $keys ]] || die "there are no Backup Snapshots yet"
  echo "restore: no SNAPSHOT given, so nothing is restored. The Backup Snapshots, newest first:"
  echo "$keys"
  exit 0
fi

table=$(output table_name)
args=(--table "$table" --bucket "$bucket" --snapshot="$snapshot")
if [[ $action == all ]]; then
  images=$(output images_bucket)
  domain=$(output distribution_domain)
  args+=(--images-bucket "$images")
elif [[ -n $recipe ]]; then
  args+=(--recipe="$recipe")
else
  args+=(--week="$week")
fi
# Docker signals only this script, and bash would hold a signal until a foreground CLI ended. So the
# CLI runs in the background, where SIGINT is ignored, and any signal reaches it as SIGTERM.
(cd "$repo/backend" && exec uv run --locked --no-dev --quiet python -m recipes.restore "$action" "${args[@]}") &
cli=$!
trap 'kill -TERM "$cli" 2>/dev/null || true' INT TERM
code=0
wait "$cli" || code=$?
# A signal ends the wait before the CLI has ended.
while kill -0 "$cli" 2>/dev/null; do
  code=0
  wait "$cli" || code=$?
done
((code == 0)) || exit "$code"

if [[ $action == all ]]; then
  mkdir -p "$repo/.deploy"
  echo "url=https://$domain" >"$repo/.deploy/staging.env"
fi
