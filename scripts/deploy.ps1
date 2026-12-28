$ErrorActionPreference = 'Stop'
Set-Location (Resolve-Path (Join-Path $PSScriptRoot '..'))
$profileName = if ($env:AWS_PROFILE) { $env:AWS_PROFILE } else { 'fogsaathi' }
$regionName = if ($env:AWS_REGION) { $env:AWS_REGION } else { 'ap-south-1' }
$stackName = if ($env:STACK_NAME) { $env:STACK_NAME } else { 'fogsaathi' }
if ($env:EXPECTED_AWS_ACCOUNT_ID -notmatch '^\d{12}$') { throw 'Set EXPECTED_AWS_ACCOUNT_ID to the target 12-digit AWS account ID.' }
$accountId = (aws sts get-caller-identity --profile $profileName --region $regionName --query Account --output text).Trim()
if ($LASTEXITCODE -ne 0 -or $accountId -ne $env:EXPECTED_AWS_ACCOUNT_ID) { throw "Profile $profileName resolves to $accountId, not the expected account." }
Write-Host "Building for AWS account $accountId in $regionName"
npm.cmd ci
if ($LASTEXITCODE -ne 0) { throw 'npm ci failed.' }
npm.cmd run build
if ($LASTEXITCODE -ne 0) { throw 'Build failed.' }
sam validate --template-file template.yaml --region $regionName --profile $profileName
if ($LASTEXITCODE -ne 0) { throw 'SAM template validation failed.' }
$parameters = @()
if ($env:GOOGLE_MAPS_API_KEY) { $parameters = @('--parameter-overrides', "GoogleMapsApiKey=$env:GOOGLE_MAPS_API_KEY") }
sam deploy --template-file template.yaml --stack-name $stackName --region $regionName --profile $profileName --resolve-s3 --capabilities CAPABILITY_IAM --confirm-changeset @parameters
if ($LASTEXITCODE -ne 0) { throw 'SAM deployment failed. Website upload was skipped.' }
$bucket = (aws cloudformation describe-stacks --profile $profileName --region $regionName --stack-name $stackName --query "Stacks[0].Outputs[?OutputKey=='SiteBucketName'].OutputValue" --output text).Trim()
if ($LASTEXITCODE -ne 0 -or -not $bucket) { throw 'Site bucket output is missing.' }
aws s3 sync dist/site "s3://$bucket" --delete --profile $profileName --region $regionName
if ($LASTEXITCODE -ne 0) { throw 'Website upload failed.' }
$url = (aws cloudformation describe-stacks --profile $profileName --region $regionName --stack-name $stackName --query "Stacks[0].Outputs[?OutputKey=='SiteUrl'].OutputValue" --output text).Trim()
Write-Host "Open $url"
