import { App } from 'aws-cdk-lib';
import { Template, Match } from 'aws-cdk-lib/assertions';
import { CicdStack } from '../lib/cicd-stack';
import { ACCOUNT, GITHUB_REPO, REGION } from '../lib/config';

const template = Template.fromStack(new CicdStack(new App(), 'T', { env: { account: ACCOUNT, region: REGION } }));
const ISS = 'token.actions.githubusercontent.com';

const roleTrust = (name: string) => {
  const roles = template.findResources('AWS::IAM::Role', { Properties: { RoleName: name } });
  return Object.values(roles)[0].Properties.AssumeRolePolicyDocument.Statement[0];
};

test('OIDC provider trusts only the STS audience', () => {
  template.hasResourceProperties('AWS::IAM::OIDCProvider', {
    Url: `https://${ISS}`,
    ClientIdList: ['sts.amazonaws.com'],
  });
});

test('deploy role is assumable only from the main branch of this repo', () => {
  const s = roleTrust('jrb-site-github-deploy');
  expect(s.Action).toBe('sts:AssumeRoleWithWebIdentity');
  expect(s.Condition.StringEquals[`${ISS}:aud`]).toBe('sts.amazonaws.com');
  expect(s.Condition.StringEquals[`${ISS}:sub`]).toBe(`repo:${GITHUB_REPO}:ref:refs/heads/main`);
});

test('plan role is assumable only from pull requests of this repo', () => {
  const s = roleTrust('jrb-site-github-plan');
  expect(s.Condition.StringEquals[`${ISS}:sub`]).toBe(`repo:${GITHUB_REPO}:pull_request`);
});

test('plan role can only assume the CDK lookup role', () => {
  const policies = template.findResources('AWS::IAM::Policy');
  const plan = Object.values(policies).find((p: any) => p.Properties.PolicyName.startsWith('PlanRole')) as any;
  const stmts = plan.Properties.PolicyDocument.Statement;
  expect(stmts).toHaveLength(1);
  expect(stmts[0].Resource).toMatch(/-lookup-role-/);
});

test('no role grants iam:* or wildcard actions', () => {
  const policies = template.findResources('AWS::IAM::Policy');
  const json = JSON.stringify(policies);
  expect(json).not.toMatch(/"iam:\*"/);
  expect(json).not.toMatch(/"Action":"\*"/);
});

test('no WAF web ACL exists in this stack', () => {
  template.resourceCountIs('AWS::WAFv2::WebACL', 0);
  expect(Match.absent()).toBeDefined();
});
