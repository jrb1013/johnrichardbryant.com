import { CfnDeletionPolicy, Stack, StackProps } from 'aws-cdk-lib';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import * as s3 from 'aws-cdk-lib/aws-s3';
import { NagSuppressions } from 'cdk-nag';
import * as cloudfront from 'aws-cdk-lib/aws-cloudfront';
import { Construct } from 'constructs';
import { ACCOUNT, CERT_ARN, COUNTER_URL_HOST, FUNCTION_NAME, LOG_BUCKET, SITE_BUCKET, SITE_DOMAIN } from './config';

const API_ORIGIN = 'view-counter-function-url';
const CACHING_DISABLED = '4135ea2d-6df8-44a3-9df3-4b5a84be39ad'; // Managed-CachingDisabled
const ALL_VIEWER_EXCEPT_HOST = 'b689b0a8-53d0-40ab-baf2-68738e2966ac'; // Managed-AllViewerExceptHostHeader
const S3_ORIGIN = `${SITE_BUCKET}.s3.us-east-1.amazonaws.com`;

/** The CloudFront distribution, modeled as it exists today and imported. */
export class EdgeStack extends Stack {
  constructor(scope: Construct, id: string, props?: StackProps) {
    super(scope, id, props);

    const oac = new cloudfront.CfnOriginAccessControl(this, 'SiteOac', {
      originAccessControlConfig: {
        name: 'john-richard-bryant.com-s3-oac',
        description: 'CloudFront access to the site bucket',
        originAccessControlOriginType: 's3',
        signingBehavior: 'always',
        signingProtocol: 'sigv4',
      },
    });
    oac.overrideLogicalId('SiteOac');

    // Security headers on every response. The counter API is same-origin (/api/views), so
    // connect-src only needs 'self'.
    const csp = [
      "default-src 'self'", "script-src 'self'", "style-src 'self'", "img-src 'self' data:",
      "connect-src 'self'", "font-src 'self'", "frame-ancestors 'none'",
      "base-uri 'self'", "form-action 'self'", "object-src 'none'", 'upgrade-insecure-requests',
    ].join('; ');
    const headers = new cloudfront.CfnResponseHeadersPolicy(this, 'SiteHeaders', {
      responseHeadersPolicyConfig: {
        name: 'john-richard-bryant-com-security-headers',
        comment: 'HSTS, CSP, nosniff, frame deny, referrer and permissions policy',
        securityHeadersConfig: {
          strictTransportSecurity: { accessControlMaxAgeSec: 63072000, includeSubdomains: true, preload: true, override: true },
          contentSecurityPolicy: { contentSecurityPolicy: csp, override: true },
          contentTypeOptions: { override: true },
          frameOptions: { frameOption: 'DENY', override: true },
          referrerPolicy: { referrerPolicy: 'strict-origin-when-cross-origin', override: true },
        },
        customHeadersConfig: {
          items: [{ header: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(), interest-cohort=()', override: true }],
        },
      },
    });
    headers.overrideLogicalId('SiteHeaders');

    const apiOac = new cloudfront.CfnOriginAccessControl(this, 'ApiOac', {
      originAccessControlConfig: {
        name: 'john-richard-bryant.com-lambda-oac',
        description: 'CloudFront access to the view counter function URL',
        originAccessControlOriginType: 'lambda',
        signingBehavior: 'always',
        signingProtocol: 'sigv4',
      },
    });
    apiOac.overrideLogicalId('ApiOac');

    const dist = new cloudfront.CfnDistribution(this, 'Distribution', {
      distributionConfig: {
        enabled: true,
        aliases: [SITE_DOMAIN],
        httpVersion: 'http2',
        logging: { bucket: `${LOG_BUCKET}.s3.amazonaws.com`, prefix: 'cloudfront/', includeCookies: false },
        ipv6Enabled: true,
        priceClass: 'PriceClass_All',
        defaultRootObject: 'index.html',
        origins: [{
          id: S3_ORIGIN,
          domainName: S3_ORIGIN,
          originAccessControlId: oac.attrId,
          s3OriginConfig: { originAccessIdentity: '' },
        }, {
          id: API_ORIGIN,
          domainName: COUNTER_URL_HOST,
          originAccessControlId: apiOac.attrId,
          customOriginConfig: {
            httpPort: 80, httpsPort: 443,
            originProtocolPolicy: 'https-only',
            originSslProtocols: ['TLSv1.2'],
            originReadTimeout: 10,
          },
        }],
        cacheBehaviors: [{
          pathPattern: '/api/*',
          targetOriginId: API_ORIGIN,
          viewerProtocolPolicy: 'https-only',
          allowedMethods: ['GET', 'HEAD', 'OPTIONS', 'PUT', 'PATCH', 'POST', 'DELETE'],
          cachedMethods: ['GET', 'HEAD'],
          compress: true,
          cachePolicyId: CACHING_DISABLED,
          originRequestPolicyId: ALL_VIEWER_EXCEPT_HOST,
          responseHeadersPolicyId: headers.attrId,
        }],
        customErrorResponses: [
          { errorCode: 403, responseCode: 404, responsePagePath: '/404.html', errorCachingMinTtl: 60 },
          { errorCode: 404, responseCode: 404, responsePagePath: '/404.html', errorCachingMinTtl: 60 },
        ],
        defaultCacheBehavior: {
          targetOriginId: S3_ORIGIN,
          responseHeadersPolicyId: headers.attrId,
          viewerProtocolPolicy: 'redirect-to-https',
          allowedMethods: ['GET', 'HEAD'],
          cachedMethods: ['GET', 'HEAD'],
          compress: true,
          cachePolicyId: '658327ea-f89d-4fab-a63d-7e88639e58f6', // Managed-CachingOptimized
        },
        viewerCertificate: {
          acmCertificateArn: CERT_ARN,
          sslSupportMethod: 'sni-only',
          minimumProtocolVersion: 'TLSv1.2_2021',
        },
        restrictions: { geoRestriction: { restrictionType: 'none' } },
      },
    });
    dist.overrideLogicalId('Distribution');
    NagSuppressions.addResourceSuppressions(dist, [
      { id: 'AwsSolutions-CFR1', reason: 'A personal site meant to be readable worldwide, so no geo restriction.' },
      { id: 'AwsSolutions-CFR2', reason: 'Owner decision: no AWS WAF. Protection comes from a static origin, OAC, Shield Standard, strict response headers and API cost controls (see docs/runbook.md).' },
    ]);



    const distributionArn = `arn:aws:cloudfront::${ACCOUNT}:distribution/${dist.ref}`;

    // Only this distribution may invoke the function URL through OAC.
    for (const [id, action] of [['ApiInvokeUrl', 'lambda:InvokeFunctionUrl'], ['ApiInvokeFunction', 'lambda:InvokeFunction']]) {
      new lambda.CfnPermission(this, id, {
        functionName: FUNCTION_NAME,
        action,
        principal: 'cloudfront.amazonaws.com',
        sourceArn: distributionArn,
      }).overrideLogicalId(id);
    }
    const policy = new s3.CfnBucketPolicy(this, 'SiteBucketPolicy', {
      bucket: SITE_BUCKET,
      policyDocument: new iam.PolicyDocument({
        statements: [
          new iam.PolicyStatement({
            sid: 'AllowCloudFrontRead',
            effect: iam.Effect.ALLOW,
            principals: [new iam.ServicePrincipal('cloudfront.amazonaws.com')],
            actions: ['s3:GetObject'],
            resources: [`arn:aws:s3:::${SITE_BUCKET}/*`],
            conditions: { StringEquals: { 'AWS:SourceArn': distributionArn } },
          }),
          new iam.PolicyStatement({
            sid: 'DenyInsecureTransport',
            effect: iam.Effect.DENY,
            principals: [new iam.AnyPrincipal()],
            actions: ['s3:*'],
            resources: [`arn:aws:s3:::${SITE_BUCKET}`, `arn:aws:s3:::${SITE_BUCKET}/*`],
            conditions: { Bool: { 'aws:SecureTransport': 'false' } },
          }),
        ],
      }),
    });
    policy.overrideLogicalId('SiteBucketPolicy');
    policy.cfnOptions.deletionPolicy = CfnDeletionPolicy.RETAIN;
    policy.cfnOptions.updateReplacePolicy = CfnDeletionPolicy.RETAIN;
    dist.cfnOptions.deletionPolicy = CfnDeletionPolicy.RETAIN;
    dist.cfnOptions.updateReplacePolicy = CfnDeletionPolicy.RETAIN;
  }
}
