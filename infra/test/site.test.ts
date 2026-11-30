import { App } from 'aws-cdk-lib';
import { Template } from 'aws-cdk-lib/assertions';
import { ApiStack } from '../lib/api-stack';
import { EdgeStack } from '../lib/edge-stack';
import { MonitoringStack } from '../lib/monitoring-stack';
import { SiteStack } from '../lib/site-stack';
import { ACCOUNT, REGION } from '../lib/config';

const env = { account: ACCOUNT, region: REGION };
const site = Template.fromStack(new SiteStack(new App(), 'Site', { env }));
const edge = Template.fromStack(new EdgeStack(new App(), 'Edge', { env }));
const api = Template.fromStack(new ApiStack(new App(), 'Api', { env }));
const mon = Template.fromStack(new MonitoringStack(new App(), 'Mon', { env, alertEmail: 'test@example.com' }));

const one = (t: Template, type: string) => Object.values(t.findResources(type))[0] as any;

describe('site bucket', () => {
  const bucket = site.findResources('AWS::S3::Bucket', { Properties: { BucketName: 'john-richard-bryant.com' } });
  const props = Object.values(bucket)[0].Properties;
  test('all four Block Public Access settings are on', () => {
    expect(props.PublicAccessBlockConfiguration).toEqual({
      BlockPublicAcls: true, BlockPublicPolicy: true, IgnorePublicAcls: true, RestrictPublicBuckets: true,
    });
  });
  test('static website hosting is off and ACLs are disabled', () => {
    expect(props.WebsiteConfiguration).toBeUndefined();
    expect(props.OwnershipControls.Rules[0].ObjectOwnership).toBe('BucketOwnerEnforced');
  });
  test('versioning is on', () => expect(props.VersioningConfiguration.Status).toBe('Enabled'));
  test('log bucket is private, encrypted and expires logs in 90 days', () => {
    const logs = Object.values(site.findResources('AWS::S3::Bucket', { Properties: { BucketName: `jrb-site-logs-${ACCOUNT}-${REGION}` } }))[0].Properties;
    expect(logs.PublicAccessBlockConfiguration.BlockPublicAcls).toBe(true);
    expect(logs.BucketEncryption).toBeDefined();
    expect(logs.LifecycleConfiguration.Rules[0].ExpirationInDays).toBe(90);
  });
});

describe('edge', () => {
  test('bucket policy lets only CloudFront read, scoped to the distribution ARN, and denies plain HTTP', () => {
    const stmts = one(edge, 'AWS::S3::BucketPolicy').Properties.PolicyDocument.Statement;
    const allow = stmts.find((s: any) => s.Effect === 'Allow');
    expect(allow.Principal).toEqual({ Service: 'cloudfront.amazonaws.com' });
    expect(allow.Action).toBe('s3:GetObject');
    expect(JSON.stringify(allow.Condition)).toContain('AWS:SourceArn');
    expect(stmts.some((s: any) => s.Effect === 'Deny' && s.Condition.Bool['aws:SecureTransport'] === 'false')).toBe(true);
  });
  test('no WAF web ACL is associated with the distribution (owner decision)', () => {
    const cfg = one(edge, 'AWS::CloudFront::Distribution').Properties.DistributionConfig;
    expect(cfg.WebACLId).toBeUndefined();
    edge.resourceCountIs('AWS::WAFv2::WebACL', 0);
  });
  test('viewers are redirected to HTTPS with TLS 1.2 or newer, and a custom 404 exists', () => {
    const cfg = one(edge, 'AWS::CloudFront::Distribution').Properties.DistributionConfig;
    expect(cfg.DefaultCacheBehavior.ViewerProtocolPolicy).toBe('redirect-to-https');
    expect(cfg.ViewerCertificate.MinimumProtocolVersion).toBe('TLSv1.2_2021');
    expect(cfg.CustomErrorResponses.map((e: any) => e.ResponsePagePath)).toEqual(['/404.html', '/404.html']);
  });
  test('the response headers policy sets all six headers with a strict CSP', () => {
    const c = one(edge, 'AWS::CloudFront::ResponseHeadersPolicy').Properties.ResponseHeadersPolicyConfig;
    const h = c.SecurityHeadersConfig;
    expect(h.StrictTransportSecurity.AccessControlMaxAgeSec).toBeGreaterThanOrEqual(31536000);
    expect(h.StrictTransportSecurity.IncludeSubdomains).toBe(true);
    expect(h.ContentTypeOptions.Override).toBe(true);
    expect(h.FrameOptions.FrameOption).toBe('DENY');
    expect(h.ReferrerPolicy.ReferrerPolicy).toBe('strict-origin-when-cross-origin');
    expect(c.CustomHeadersConfig.Items[0].Header).toBe('Permissions-Policy');
    const csp = h.ContentSecurityPolicy.ContentSecurityPolicy;
    expect(csp).toContain("connect-src 'self';");
    expect(csp).not.toContain("'unsafe-inline'");
    expect(csp).toContain("frame-ancestors 'none'");
  });
  test('every behavior carries the headers policy and /api/* is not cached', () => {
    const cfg = one(edge, 'AWS::CloudFront::Distribution').Properties.DistributionConfig;
    const all = [cfg.DefaultCacheBehavior, ...cfg.CacheBehaviors];
    all.forEach((b: any) => expect(b.ResponseHeadersPolicyId).toBeDefined());
    expect(cfg.CacheBehaviors[0].PathPattern).toBe('/api/*');
    expect(cfg.CacheBehaviors[0].CachePolicyId).toBe('4135ea2d-6df8-44a3-9df3-4b5a84be39ad');
  });
  test('only the distribution may invoke the function URL', () => {
    edge.allResourcesProperties('AWS::Lambda::Permission', {
      Principal: 'cloudfront.amazonaws.com',
      SourceArn: Object.values(edge.findResources('AWS::Lambda::Permission'))[0].Properties.SourceArn,
    });
  });
});

describe('api', () => {
  test('function URL requires IAM auth and has no CORS', () => {
    const url = one(api, 'AWS::Lambda::Url').Properties;
    expect(url.AuthType).toBe('AWS_IAM');
    expect(url.Cors).toBeUndefined();
  });
  test('no public invoke permission remains', () => {
    api.resourceCountIs('AWS::Lambda::Permission', 0);
  });
  test('execution role: no managed policies, only GetItem/UpdateItem on the table plus its own logs', () => {
    const role = one(api, 'AWS::IAM::Role').Properties;
    expect(role.ManagedPolicyArns).toBeUndefined();
    const stmts = role.Policies[0].PolicyDocument.Statement;
    const ddb = stmts.find((s: any) => s.Sid === 'CounterTableReadWrite');
    expect(ddb.Action.sort()).toEqual(['dynamodb:GetItem', 'dynamodb:UpdateItem']);
    expect(JSON.stringify(stmts)).not.toContain('"*"');
  });
  test('the table has point-in-time recovery', () => {
    expect(one(api, 'AWS::DynamoDB::Table').Properties.PointInTimeRecoverySpecification.PointInTimeRecoveryEnabled).toBe(true);
  });
});

describe('monitoring', () => {
  test('alarms exist for Lambda errors, Lambda throttles and CloudFront 5xx above 1%', () => {
    mon.resourceCountIs('AWS::CloudWatch::Alarm', 3);
    mon.hasResourceProperties('AWS::CloudWatch::Alarm', { MetricName: 'Throttles', DatapointsToAlarm: 5, EvaluationPeriods: 5 });
    mon.hasResourceProperties('AWS::CloudWatch::Alarm', { MetricName: 'Errors' });
    mon.hasResourceProperties('AWS::CloudWatch::Alarm', { MetricName: '5xxErrorRate', Threshold: 1 });
  });
  test('budget alerts at 50, 80 and 100 percent actual and 100 percent forecast', () => {
    const n = one(mon, 'AWS::Budgets::Budget').Properties.NotificationsWithSubscribers.map((x: any) => `${x.Notification.NotificationType}:${x.Notification.Threshold}`);
    expect(n.sort()).toEqual(['ACTUAL:100', 'ACTUAL:50', 'ACTUAL:80', 'FORECASTED:100']);
  });
});
