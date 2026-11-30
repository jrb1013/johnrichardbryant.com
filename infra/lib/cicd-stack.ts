import { Stack, StackProps, Duration, CfnOutput } from 'aws-cdk-lib';
import * as iam from 'aws-cdk-lib/aws-iam';
import { NagSuppressions } from 'cdk-nag';
import { Construct } from 'constructs';
import { ACCOUNT, CDK_QUALIFIER, DISTRIBUTION_ID, GITHUB_REPO, REGION, SITE_BUCKET } from './config';

const ISSUER = 'token.actions.githubusercontent.com';

/** Keyless CI/CD: GitHub OIDC provider plus a deploy role (main only) and a read-only role (pull requests). */
export class CicdStack extends Stack {
  constructor(scope: Construct, id: string, props?: StackProps) {
    super(scope, id, props);

    const provider = new iam.CfnOIDCProvider(this, 'GithubOidc', {
      url: `https://${ISSUER}`,
      clientIdList: ['sts.amazonaws.com'],
      // IAM validates GitHub's certificate chain itself; this is the well-known GitHub root thumbprint.
      thumbprintList: ['6938fd4d98bab03faadb97b34396831e3780aea1'],
    });
    const providerArn = provider.attrArn;

    const trust = (sub: string) =>
      new iam.FederatedPrincipal(
        providerArn,
        { StringEquals: { [`${ISSUER}:aud`]: 'sts.amazonaws.com', [`${ISSUER}:sub`]: sub } },
        'sts:AssumeRoleWithWebIdentity',
      );

    const bootstrapRole = (kind: string) =>
      `arn:aws:iam::${ACCOUNT}:role/cdk-${CDK_QUALIFIER}-${kind}-role-${ACCOUNT}-${REGION}`;

    // Deploy role: only the main branch can assume it.
    const deploy = new iam.Role(this, 'DeployRole', {
      roleName: 'jrb-site-github-deploy',
      description: 'GitHub Actions deploy role (main branch only)',
      assumedBy: trust(`repo:${GITHUB_REPO}:ref:refs/heads/main`),
      maxSessionDuration: Duration.hours(1),
    });
    deploy.addToPolicy(new iam.PolicyStatement({
      sid: 'ListSiteBucket',
      actions: ['s3:ListBucket', 's3:GetBucketLocation'],
      resources: [`arn:aws:s3:::${SITE_BUCKET}`],
    }));
    deploy.addToPolicy(new iam.PolicyStatement({
      sid: 'WriteSiteObjects',
      actions: ['s3:GetObject', 's3:PutObject', 's3:PutObjectAcl', 's3:DeleteObject'],
      resources: [`arn:aws:s3:::${SITE_BUCKET}/*`],
    }));
    deploy.addToPolicy(new iam.PolicyStatement({
      sid: 'InvalidateDistribution',
      actions: ['cloudfront:CreateInvalidation', 'cloudfront:GetInvalidation'],
      resources: [`arn:aws:cloudfront::${ACCOUNT}:distribution/${DISTRIBUTION_ID}`],
    }));
    deploy.addToPolicy(new iam.PolicyStatement({
      sid: 'AssumeCdkBootstrapRoles',
      actions: ['sts:AssumeRole'],
      resources: ['deploy', 'file-publishing', 'lookup'].map(bootstrapRole),
    }));

    // Pull-request role: read-only, lookup role only (cannot deploy).
    const plan = new iam.Role(this, 'PlanRole', {
      roleName: 'jrb-site-github-plan',
      description: 'GitHub Actions read-only role for cdk diff on pull requests',
      assumedBy: trust(`repo:${GITHUB_REPO}:pull_request`),
      maxSessionDuration: Duration.hours(1),
    });
    plan.addToPolicy(new iam.PolicyStatement({
      sid: 'AssumeCdkLookupRole',
      actions: ['sts:AssumeRole'],
      resources: [bootstrapRole('lookup')],
    }));

    NagSuppressions.addResourceSuppressions(deploy, [
      { id: 'AwsSolutions-IAM5', reason: 'Wildcard is limited to objects in the single site bucket, which the sync must write and delete.' },
    ], true);

    new CfnOutput(this, 'DeployRoleArn', { value: deploy.roleArn });
    new CfnOutput(this, 'PlanRoleArn', { value: plan.roleArn });
  }
}
