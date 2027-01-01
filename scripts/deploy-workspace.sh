#!/usr/bin/env bash
#
# Build the Aprovan Workspace landing page and publish it under workspace/ in
# the shared web bucket. Deploy the waitlist first (workspace/README.md).
#
# Usage:
#   AWS_PROFILE=aprovan scripts/deploy-workspace.sh         # dry run
#   AWS_PROFILE=aprovan scripts/deploy-workspace.sh --yes   # publish

source "$(dirname "${BASH_SOURCE[0]}")/deploy-lib.sh"

SITE="$REPO_ROOT/workspace"
PREFIX="workspace"
ENDPOINT="${WAITLIST_URL:-$("$SITE/waitlist/waitlist.sh" url || true)}"
[[ "$ENDPOINT" == https://* ]] ||
  die "No waitlist endpoint. Run workspace/waitlist/waitlist.sh deploy --yes first."

resolve WEB_BUCKET "$WEB_REGION" "/aprovan/${ENVIRONMENT}/web/bucket" "web bucket"
resolve CLOUDFRONT_DISTRIBUTION_ID "$WEB_REGION" \
  "/aprovan/${ENVIRONMENT}/web/distribution-id" "distribution id"

(cd "$SITE" && node --test waitlist/handler.test.mjs build.test.mjs >/dev/null) ||
  die "Tests failed. Run: cd workspace && node --test"
node "$SITE/build.mjs" "$ENDPOINT"

if [[ "${1:-}" != "--yes" ]]; then
  log "Dry run. Would publish $SITE/dist to s3://$WEB_BUCKET/$PREFIX/. Add --yes to go ahead."
  exit 0
fi

# Assets first, so the page never points at files that aren't there. Earlier
# assets stay for pages already open. workspace/sw.js is left alone: it
# retires the service worker of the app that used to live here.
awscli "$WEB_REGION" s3 sync "$SITE/dist/assets" "s3://$WEB_BUCKET/$PREFIX/assets" \
  --cache-control "public,max-age=31536000,immutable"
awscli "$WEB_REGION" s3 cp "$SITE/dist/index.html" "s3://$WEB_BUCKET/$PREFIX/index.html" \
  --cache-control "public,max-age=0,must-revalidate" \
  --content-type "text/html; charset=utf-8"
awscli "$WEB_REGION" cloudfront create-invalidation \
  --distribution-id "$CLOUDFRONT_DISTRIBUTION_ID" \
  --paths "/$PREFIX" "/$PREFIX/" "/$PREFIX/index.html" \
  --query 'Invalidation.Id' --output text

log "Done. $(node -p "require('$SITE/config.json').site")"
