import { CfnDeletionPolicy, Stack, StackProps } from 'aws-cdk-lib';
import * as cloudfront from 'aws-cdk-lib/aws-cloudfront';
import { Construct } from 'constructs';
import { CERT_ARN, SITE_BUCKET, SITE_DOMAIN } from './config';

const WEBSITE_ORIGIN = `${SITE_BUCKET}.s3-website-us-east-1.amazonaws.com`;

/** The CloudFront distribution, modeled as it exists today and imported. */
export class EdgeStack extends Stack {
  constructor(scope: Construct, id: string, props?: StackProps) {
    super(scope, id, props);

    const dist = new cloudfront.CfnDistribution(this, 'Distribution', {
      distributionConfig: {
        enabled: true,
        aliases: [SITE_DOMAIN],
        httpVersion: 'http2',
        ipv6Enabled: true,
        priceClass: 'PriceClass_All',
        origins: [{
          id: WEBSITE_ORIGIN,
          domainName: WEBSITE_ORIGIN,
          customOriginConfig: {
            httpPort: 80, httpsPort: 443,
            originProtocolPolicy: 'http-only',
            originSslProtocols: ['SSLv3', 'TLSv1', 'TLSv1.1', 'TLSv1.2'],
            originReadTimeout: 30, originKeepaliveTimeout: 5,
          },
        }],
        defaultCacheBehavior: {
          targetOriginId: WEBSITE_ORIGIN,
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
    dist.cfnOptions.deletionPolicy = CfnDeletionPolicy.RETAIN;
    dist.cfnOptions.updateReplacePolicy = CfnDeletionPolicy.RETAIN;
  }
}
