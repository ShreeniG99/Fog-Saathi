#!/usr/bin/env bash
# Deploy FogSaathi to AWS: SAM stack (backend), then upload the website to S3.
# Needs: AWS CLI logged in, AWS SAM CLI, Node.js. Run from the project root.
# Usage: bash scripts/deploy.sh            (uses GOOGLE_MAPS_API_KEY if set)
set -euo pipefail

STACK="${STACK_NAME:-fogsaathi}"
REGION="${AWS_REGION:-ap-south-1}"
KEY="${GOOGLE_MAPS_API_KEY:-}"
PROFILE="${AWS_PROFILE:-fogsaathi}"
export AWS_PROFILE="$PROFILE"

echo "Checking AWS profile $PROFILE in $REGION"
ACCOUNT=$(aws sts get-caller-identity --profile "$PROFILE" --region "$REGION" --query Account --output text)
if [ -z "${EXPECTED_AWS_ACCOUNT_ID:-}" ] || [ "$ACCOUNT" != "$EXPECTED_AWS_ACCOUNT_ID" ]; then
  echo "Set EXPECTED_AWS_ACCOUNT_ID to the target account ID. Profile $PROFILE currently resolves to $ACCOUNT." >&2
  exit 1
fi

echo "1/4 Build the site and Lambda bundles"
npm ci
npm run build

echo "2/4 Deploy the backend stack $STACK in $REGION"
PARAMS=()
if [ -n "$KEY" ]; then
  PARAMS=(--parameter-overrides "GoogleMapsApiKey=$KEY")
fi
sam deploy \
  --profile "$PROFILE" \
  --stack-name "$STACK" \
  --region "$REGION" \
  --resolve-s3 \
  --capabilities CAPABILITY_IAM \
  --no-confirm-changeset \
  "${PARAMS[@]}"

echo "3/4 Upload the website"
BUCKET=$(aws cloudformation describe-stacks \
  --profile "$PROFILE" --stack-name "$STACK" --region "$REGION" \
  --query "Stacks[0].Outputs[?OutputKey=='SiteBucketName'].OutputValue" \
  --output text)
aws s3 sync dist/site "s3://$BUCKET" --delete --profile "$PROFILE" --region "$REGION"

echo "4/4 Done"
URL=$(aws cloudformation describe-stacks \
  --profile "$PROFILE" --stack-name "$STACK" --region "$REGION" \
  --query "Stacks[0].Outputs[?OutputKey=='SiteUrl'].OutputValue" \
  --output text)
echo "Open: $URL"
