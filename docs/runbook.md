# Runbook

Operational steps for john-richard-bryant.com. Run AWS commands with a profile for the site's account.

## Alarms and what they mean

| Alarm | Fires when | First check |
|---|---|---|
| `view-counter-errors` | The counter Lambda returned an error in 5 minutes | CloudWatch Logs, log group `/aws/lambda/viewCounter` |
| `view-counter-throttles` | The Lambda was throttled for 5 minutes in a row | Someone may be calling `/api/views` in a loop. Use the kill switch below if cost or load is a concern |
| `cloudfront-5xx-rate` | More than 1% of responses were 5xx for 5 minutes | Check the S3 bucket policy, the origin access control and the Lambda |

Alarm and budget emails go to the address given at deploy time. The SNS email subscription must be confirmed once.

## Kill switch for the view counter

Stops the API immediately. The site keeps working and the counter shows "—".

```
aws lambda put-function-concurrency --function-name viewCounter \
  --reserved-concurrent-executions 0 --region us-east-1
```

Restore:

```
aws lambda delete-function-concurrency --function-name viewCounter --region us-east-1
```

(Once AWS raises the account's Lambda concurrency limit, set `RESERVED_CONCURRENCY` to 5 in `infra/lib/config.ts` and deploy. Restoring then means setting it back to 5.)

## Roll back a bad deploy

The site bucket has versioning on.

1. Fastest: revert the commit on `main` and push. The deploy workflow rebuilds and uploads the previous content.
2. If the workflow is unavailable, restore an object version:
   `aws s3api list-object-versions --bucket <site bucket> --prefix index.html`, then
   `aws s3api copy-object --bucket <site bucket> --key index.html --copy-source "<site bucket>/index.html?versionId=<id>"`.
3. Clear CloudFront: `aws cloudfront create-invalidation --distribution-id <id> --paths "/*"`.

## Deploy infrastructure changes

Infrastructure is in `infra/` (AWS CDK, TypeScript).

```
cd infra
npm ci
npx cdk diff            # review first
ALERT_EMAIL=<address> npx cdk deploy <stack>
```

Stacks: `SiteCicd` (GitHub OIDC roles), `SiteStorage` (buckets), `SiteEdge` (CloudFront, headers, OAC, bucket policy), `SiteApi` (counter table, function, URL), `SiteMonitoring` (alarms, budget).
All stacks have termination protection and retain their data resources.

## Check that the site is healthy

- `curl -I https://john-richard-bryant.com/` returns 200 with six security headers.
- A direct S3 object URL returns 403.
- A direct call to the function URL returns 403.
- `https://john-richard-bryant.com/api/views` returns JSON.
- `https://john-richard-bryant.com/does-not-exist` returns the custom 404.
