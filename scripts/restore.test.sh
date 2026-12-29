#!/usr/bin/env bash
# Tests scripts/restore.sh and its make targets, run by `make check`: what they refuse, what they
# list, and that every input reaches the CLI as one argument, never as shell or make. terraform, aws,
# uv and docker are stubs, and every name is synthetic.
set -euo pipefail
cd "$(dirname "$0")/.."

stub=$(mktemp -d)
trap 'rm -rf "${stub:?}"' EXIT
export STUB=$stub
failed=0 passed=0

# With TF_HANG, terraform takes half a second.
cat >"$stub/terraform" <<'EOF'
#!/bin/sh
echo "$*" >>"$STUB/terraform.args"
[ -z "${TF_HANG:-}" ] || sleep 0.5
stack=${1##*/}
case $* in
*"output -json"*) cat <<JSON ;;
{"table_name": {"value": "$stack-table"}, "backup_bucket": {"value": "$stack-own-backups"},
 "restore_bucket": {"value": "prod-backups"}, "images_bucket": {"value": "the-images"},
 "distribution_domain": {"value": "d111111abcdef8.cloudfront.net"}}
JSON
esac
EOF
cat >"$stub/aws" <<'EOF'
#!/bin/sh
echo "$*" >"$STUB/aws.args"
[ -z "${AWS_ERROR:-}" ] || { echo "$AWS_ERROR" >&2; exit 254; }
cat "$STUB/keys"
EOF
# uv and docker record their arguments, one to a line. With HANG, uv runs for 5 s or until a SIGTERM.
cat >"$stub/uv" <<'EOF'
#!/bin/bash
[[ -z ${HANG:-} ]] || trap 'echo stopped; exit 1' TERM
printf '%s\n' "$@" >"$STUB/uv.args"
[[ -z ${HANG:-} ]] || for _ in {1..50}; do sleep 0.1; done
exit "${EXIT:-0}"
EOF
cat >"$stub/docker" <<'EOF'
#!/bin/sh
printf '%s\n' "$@" >"$STUB/docker.args"
EOF
chmod +x "$stub/terraform" "$stub/aws" "$stub/uv" "$stub/docker"
# A repo of its own, so .deploy/staging.env isn't written to this one.
git init -q "$stub/repo"
mkdir -p "$stub/repo/backend"
url_file=$stub/repo/.deploy/staging.env
script=$PWD/scripts/restore.sh

# run <arguments>...: the script's exit code in $code and its output in $out.
run() {
  rm -f "${stub:?}/uv.args" "${stub:?}/aws.args" "${stub:?}/terraform.args" "${url_file:?}"
  code=0
  out=$(cd "$stub/repo" && PATH="$stub:$PATH" TF_STATE_BUCKET=state "$script" "$@" 2>&1) || code=$?
}
check() {
  if [[ $2 == "$3" ]]; then
    passed=$((passed + 1))
  else
    printf 'FAIL %s\n want: %s\n got:  %s\n' "$1" "$2" "$3"
    failed=1
  fi
}
# restored <name> <CLI arguments>...: the last run passed exactly these to the CLI.
restored() {
  local name=$1
  shift
  check "$name" "$(printf '%s\n' 0 run --locked --no-dev --quiet python -m recipes.restore "$@")" \
    "$code"$'\n'"$(cat "$stub/uv.args" 2>/dev/null)"
}
# from_stack <name> <stack>: the last run set up that stack's Terraform state, then read its outputs.
from_stack() {
  local tf="-chdir=$stub/repo/infra/stacks/$2"
  check "$1" "$tf init -input=false -reconfigure -backend-config=bucket=state"$'\n'"$tf output -json" \
    "$(cat "$stub/terraform.args")"
}
# refused <name> <message>: the last run failed with the message and never started the CLI.
refused() {
  check "$1" "refused: $2" \
    "$( ((code)) && [[ ! -e $stub/uv.args && $out == *"$2"* ]] && echo "refused: $2" || echo "$code: $out")"
}
# listed <name> <bucket>: the last run listed $keys from the bucket, restoring nothing.
listed() {
  check "$1" "0 $keys" "$code $(tail -n +2 <<<"$out")"
  check "$1: its bucket" yes "$(grep -q -- "--bucket $2 " "$stub/aws.args" && echo yes || echo no)"
  check "$1: restores nothing" yes "$([[ ! -e $stub/uv.args && ! -e $url_file ]] && echo yes || echo no)"
}

snapshot=snapshots/nightly/2026-12-01T100003Z.jsonl.gz
run item prod "$snapshot" r1 ""
restored "a recipe" item --table prod-table --bucket prod-own-backups --snapshot="$snapshot" --recipe=r1
from_stack "a recipe: its stack" prod
run item staging "$snapshot" "" 2026-12-07
restored "a Week Plan" item --table staging-table --bucket staging-own-backups --snapshot="$snapshot" --week=2026-12-07
from_stack "a Week Plan: its stack" staging
run all "$snapshot"
restored "prod's into staging" all --table staging-table --bucket prod-backups --snapshot="$snapshot" --images-bucket the-images
from_stack "prod's into staging: its stack" staging
check "staging's URL" url=https://d111111abcdef8.cloudfront.net "$(cat "$url_file")"
EXIT=1 run all "$snapshot"
check "a failed restore fails, and gives no URL" "1 none" "$code $(cat "$url_file" 2>/dev/null || echo none)"

# Docker signals only the script, which must stop the CLI and wait for it. A background job ignores
# SIGINT until env resets it.
for signal in INT TERM; do
  rm -f "${stub:?}/uv.args" "${url_file:?}"
  (cd "$stub/repo" && HANG=1 PATH="$stub:$PATH" TF_STATE_BUCKET=state \
    exec env --default-signal=INT "$script" all "$snapshot" >"$stub/out" 2>&1) &
  until [[ -e $stub/uv.args ]]; do sleep 0.1; done
  kill -s "$signal" $!
  code=0
  wait $! || code=$?
  check "SIG$signal stops the CLI, and gives no URL" "failed stopped none" \
    "$( ((code)) && echo failed || echo worked) $(cat "$stub/out") $(cat "$url_file" 2>/dev/null || echo none)"
done

rm -f "${stub:?}/uv.args" "${stub:?}/terraform.args"
(cd "$stub/repo" && TF_HANG=1 PATH="$stub:$PATH" TF_STATE_BUCKET=state \
  exec env --default-signal=INT "$script" all "$snapshot" >"$stub/out" 2>&1) &
until [[ -e $stub/terraform.args ]]; do sleep 0.1; done
kill -s INT $!
code=0
wait $! || code=$?
check "SIGINT while Terraform runs restores nothing" "130 no" \
  "$code $([[ -e $stub/uv.args ]] && echo yes || echo no)"

run item prod "$snapshot" "" ""
refused "neither recipe nor week" "name what to restore"
run item prod "$snapshot" r1 2026-12-07
refused "both recipe and week" "one at a time"
for bad in "" . dev ../stacks/prod 'prod; false'; do
  run item "$bad" "$snapshot" r1 ""
  refused "stack '$bad'" "usage: make restore"
done

echo '["snapshots/monthly/2026-12-01T100003Z.jsonl.gz", "snapshots/nightly/2026-12-02T100003Z.jsonl.gz",
  "snapshots/pre-release/2026-12-01T180000Z.jsonl.gz"]' >"$stub/keys"
keys=$'snapshots/nightly/2026-12-02T100003Z.jsonl.gz\nsnapshots/pre-release/2026-12-01T180000Z.jsonl.gz\nsnapshots/monthly/2026-12-01T100003Z.jsonl.gz'
run item prod "" r1 ""
listed "no snapshot lists the stack's own" prod-own-backups
run all ""
listed "no snapshot lists prod's for staging" prod-backups
echo null >"$stub/keys"
run all ""
refused "an empty bucket" "no Backup Snapshots yet"

# The aws CLI's own message can name the bucket, so only its error code is shown.
denied='An error occurred (AccessDenied) when calling the ListObjectsV2 operation: not allowed on prod-backups own-backups'
hint="re-apply infra/bootstrap"
# unnamed <name>: the last run's output names no bucket.
unnamed() { check "$1: names no bucket" no "$([[ $out == *-backups* ]] && echo "$out" || echo no)"; }
AWS_ERROR=$denied run all ""
refused "no access to prod's snapshots" "can't list the Backup Snapshots: AccessDenied"
refused "no access to prod's snapshots: the way out" "$hint"
unnamed "no access to prod's snapshots"
AWS_ERROR=$denied run item prod "" r1 ""
refused "no access to the stack's own" "can't list the Backup Snapshots: AccessDenied"
check "no access to the stack's own: no hint" no "$([[ $out == *"$hint"* ]] && echo yes || echo no)"
unnamed "no access to the stack's own"
AWS_ERROR='Could not connect to the endpoint URL: "https://prod-backups.example/"' run all ""
refused "an error with no code" "can't list the Backup Snapshots: the aws CLI gave no error code"
unnamed "an error with no code"

# The make targets' host half: inputs come from the environment, as the workflows give them, or the
# command line. Any expansion of them would make the file `hacked`.
nasty="a b'c\"d \$(touch $stub/hacked) \$(shell touch $stub/hacked) \`touch $stub/hacked\` ; #\\"
host() {
  rm -f "${stub:?}/docker.args"
  env -u IN_CONTAINER -u MAKEFLAGS -u MAKELEVEL -u MFLAGS PATH="$stub:$PATH" "$@" >/dev/null 2>&1
}
# passed_on <name> <arguments>...: the last make gave the script exactly these.
passed_on() {
  local name=$1
  shift
  check "$name" "$(printf '%s\n' restore "$@")" "$(tail -n $(($# + 1)) "$stub/docker.args")"
}
host STACK=prod SNAPSHOT="$nasty" RECIPE="$nasty" WEEK="$nasty" make restore
passed_on "make restore, from the environment" item prod "$nasty" "$nasty" "$nasty"
host make restore STACK=prod SNAPSHOT="$snapshot" WEEK=2026-12-07
passed_on "make restore, from the command line" item prod "$snapshot" "" 2026-12-07
host SNAPSHOT="$nasty" make restore-staging
passed_on "make restore-staging" all "$nasty"
host SNAPSHOT=$'a\nb' make restore-staging && code=0 || code=$?
check "a newline is refused" "2 no" "$code $(grep -qx all "$stub/docker.args" 2>/dev/null && echo ran || echo no)"

run item prod "$nasty" "$nasty" ""
restored "the script passes them whole" item --table prod-table --bucket prod-own-backups --snapshot="$nasty" --recipe="$nasty"
check "nothing was expanded" no "$([[ -e $stub/hacked ]] && echo yes || echo no)"

echo "restore.test.sh: $passed passed"
exit "$failed"
