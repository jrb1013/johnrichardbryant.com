# johnrichardbryant.com

Source for [john-richard-bryant.com](https://john-richard-bryant.com), a personal site hosted on AWS.
It is a personal site. The views on it are my own and not those of Amazon, AWS, the U.S. Navy or the Department of Defense.

## How the site works

- **Content** lives in `content/*.yaml`. Templates in `templates/` render it, so copy is never hardcoded in HTML.
- **Build**: `npm run build` renders the site into `dist/`. It fails on any `{{TODO` placeholder, a missing image or badge, a skill that isn't plain text, or a security row whose evidence file doesn't exist.
- **Guardrails**: `npm run guardrails` scans the content and the built site for terms that must not appear publicly. Generic patterns are in `guardrails/patterns.txt`. Specific terms come from the `GUARDRAIL_TERMS` secret or a git-ignored `guardrails/local-terms.txt`, never from the repo.
- **Front end**: CSS in `src/css/`, JavaScript in `src/js/`. There are no inline scripts or styles, so the Content Security Policy can stay strict. CSS and JS get content-hashed file names.
- **Badges** in `assets/img/badges/` were fetched once with `npm run badges`. The build never calls Credly.

### Preview locally

```
npm ci
npm run build
cd dist && python3 -m http.server 8080 --bind 127.0.0.1
```

Open http://127.0.0.1:8080. The view counter shows a dash locally, because its API only exists on the real domain.

## Architecture

```
Visitor -> Route 53 -> CloudFront -> S3 bucket (private, reached through origin access control)
                          |
                          +-- /api/* -> Lambda function URL (IAM auth, origin access control) -> DynamoDB
```

The diagrams sit next to the projects they explain: serving a visitor and deploying a change next to the website project, and the counter next to the view counter project. They use the AWS Architecture Icons. Edit the sources in `docs/diagrams/*.drawio` with draw.io, then export each one as SVG with the theme set to light:

```
drawio -x -f svg --crop -b 4 --svg-theme light -o assets/img/<name>.svg docs/diagrams/<name>.drawio
```

There is no VPC in this design. None of the services shown run inside one, and the Lambda function isn't attached to one. The FileCloud diagram is a supplied image. All AWS resources are defined in `infra/` with the AWS CDK (TypeScript):

| Stack | Holds |
|---|---|
| `SiteCicd` | GitHub OIDC provider, a deploy role (main branch only) and a read-only pull request role |
| `SiteStorage` | The site bucket (private, versioned, ACLs off) and the access log bucket (private, encrypted, 90-day expiry) |
| `SiteEdge` | CloudFront distribution, origin access controls, security headers policy, custom 404, the bucket policy |
| `SiteApi` | View counter DynamoDB table, Lambda function, function URL and least-privilege role |
| `SiteMonitoring` | CloudWatch alarms, SNS email topic and a monthly cost budget |

Existing resources were imported into CDK, not recreated.

## Deploying

Pushing to `main` runs `.github/workflows/deploy.yml`:

1. Build the site and run the guardrail scan.
2. Assume the AWS deploy role with GitHub OIDC. No AWS keys are stored in GitHub.
3. Upload hashed CSS and JS first (cached for a year), other files next (a day), and HTML last (always revalidated).
4. Invalidate the changed HTML paths in CloudFront.
5. Smoke test the live site.

Infrastructure changes are deployed from a workstation:

```
cd infra
npm ci
npx cdk diff
ALERT_EMAIL=<address> npx cdk deploy <stack>
```

The alert address is passed at deploy time so it isn't stored in this public repository.

### Tests

```
cd infra && npm test                       # CDK assertions for every stack
cd lambda/view-counter && python3 -m unittest   # view counter handler
```

`cdk synth` runs cdk-nag (AwsSolutions rules). Suppressions in the code each carry a written reason.

## Security controls in place

- Private S3 bucket: all four Block Public Access settings on, ACLs disabled, no website hosting, HTTPS-only policy, versioning on.
- CloudFront is the only reader of the bucket, through origin access control.
- Six security headers on every response, including a strict Content Security Policy.
- Keyless deploys through GitHub OIDC. The deploy role can reach only the site bucket and one CloudFront invalidation.
- The view counter API is same-origin at `/api/views`. Its function URL requires IAM, so direct calls get 403. The function role is limited to one table and its own logs.
- Alarms for Lambda errors, Lambda throttling and CloudFront 5xx errors, a monthly budget, and access logs with 90-day expiry.
- Third-party GitHub Actions are pinned to full commit hashes.

The site's security section maps these to MITRE ATT&CK. The mapping was checked against ATT&CK v20.1 (November 2026).
WAF is intentionally not used (owner decision), and the infrastructure tests assert that no web ACL is attached.

## Operations

See [docs/runbook.md](docs/runbook.md): alarm meanings, the view counter kill switch, rollback, and health checks.

## Known limits

- **Reserved concurrency** on the counter Lambda is not set. The account's Lambda concurrency limit is 10, and Lambda needs 10 left unreserved. Ask AWS Support to raise it, then set `RESERVED_CONCURRENCY` to 5 in `infra/lib/config.ts`.
- **Not yet in place**: pull request quality gates (HTML validation, link checks, secret scanning, Lighthouse), Dependabot, and required status checks on `main`.
