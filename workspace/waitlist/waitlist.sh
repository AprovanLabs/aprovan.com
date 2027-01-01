#!/usr/bin/env bash
# Runs the Aprovan Workspace waitlist. See ../README.md.
#   waitlist.sh deploy [--yes]   Create or update the table and the signup endpoint
#   waitlist.sh list             Print signups as CSV, oldest first
#   waitlist.sh count            Print how many people signed up
#   waitlist.sh remove <email>   Delete one signup
#   waitlist.sh url              Print the endpoint the page calls
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
export AWS_DEFAULT_REGION=us-east-2 AWS_PAGER=""
STACK=aprovan-prd-use2-waitlist
TABLE=aprovan-prd-use2-waitlist
die() { echo "waitlist: $*" >&2; exit 1; }
usage() { sed -n '2,7p' "$0" | sed 's/^# \{0,1\}//'; exit 1; }
umask 077

output() {
  aws cloudformation describe-stacks --stack-name "$STACK" \
    --query "Stacks[0].Outputs[?OutputKey=='$1'].OutputValue" --output text
}
signups() {
  aws dynamodb scan --table-name "$TABLE" --consistent-read \
    --filter-expression 'begins_with(id, :p)' \
    --expression-attribute-values '{":p":{"S":"signup#"}}' --output json |
    jq '[.Items[] | {at: .at.S, email: .email.S}] | sort_by(.at)'
}

case "${1:-}" in
  deploy)
    origin="$(jq -r '.site | capture("^(?<o>https://[^/]+)").o' "$HERE/../config.json")"
    [ -n "$origin" ] || die "config.json needs an https site address"
    echo "Create or update stack $STACK in us-east-2 for signups from $origin."
    [ "${2:-}" = --yes ] || { echo "Dry run. Add --yes to go ahead."; exit 0; }
    tmp="$(mktemp -d)"
    trap 'rm -rf "$tmp"' EXIT
    cp "$HERE/handler.cjs" "$tmp/index.js"
    (cd "$tmp" && zip -q code.zip index.js)
    # A new key each deploy only expires challenges issued in the last ten minutes.
    aws cloudformation deploy --stack-name "$STACK" --template-file "$HERE/stack.yml" \
      --capabilities CAPABILITY_IAM --no-fail-on-empty-changeset \
      --parameter-overrides "Origin=$origin" "Key=$(openssl rand -hex 32)" "TableName=$TABLE"
    fn="$(output Function)"
    aws lambda wait function-updated-v2 --function-name "$fn"
    aws lambda update-function-code --function-name "$fn" --zip-file "fileb://$tmp/code.zip" >/dev/null
    aws lambda wait function-updated-v2 --function-name "$fn"
    url="$(output Url)"
    curl -fsS -H "Origin: $origin" "${url}challenge" | jq -e .challenge >/dev/null ||
      die "the endpoint at $url did not answer"
    # An invalid address is refused before anything is stored.
    curl -sS -H "Origin: $origin" -H 'content-type: application/json' -d '{"email":"x"}' "${url}join" |
      jq -e '.error == "email"' >/dev/null || die "the endpoint at $url refused a signup from $origin"
    echo "Waitlist is ready at $url"
    ;;
  list) signups | jq -r '(["signed_up_at", "email"], (.[] | [.at, .email])) | @csv' ;;
  count) signups | jq length ;;
  remove)
    email="$(printf %s "${2:-}" | tr '[:upper:]' '[:lower:]')"
    [[ "$email" == *@* ]] || usage
    old="$(aws dynamodb delete-item --table-name "$TABLE" --return-values ALL_OLD --output json \
      --key "$(jq -nc --arg id "signup#$email" '{id: {S: $id}}')")"
    [ -n "$old" ] && jq -e .Attributes >/dev/null 2>&1 <<<"$old" || die "$email is not on the waitlist"
    echo "Removed $email"
    ;;
  url) output Url || die "run deploy first" ;;
  *) usage ;;
esac
