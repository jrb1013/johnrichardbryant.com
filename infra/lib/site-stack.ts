import { CfnDeletionPolicy, Stack, StackProps } from 'aws-cdk-lib';
import * as s3 from 'aws-cdk-lib/aws-s3';
import { Construct } from 'constructs';
import * as iam from 'aws-cdk-lib/aws-iam';
import { NagSuppressions } from 'cdk-nag';
import { LOG_BUCKET, SITE_BUCKET } from './config';

/** The site bucket, modeled as it exists today and imported (never recreated). */
export class SiteStack extends Stack {
  constructor(scope: Construct, id: string, props?: StackProps) {
    super(scope, id, props);

    const bucket = new s3.CfnBucket(this, 'SiteBucket', {
      bucketName: SITE_BUCKET,
      bucketEncryption: {
        serverSideEncryptionConfiguration: [{
          bucketKeyEnabled: true,
          serverSideEncryptionByDefault: { sseAlgorithm: 'AES256' },
        }],
      },
      ownershipControls: { rules: [{ objectOwnership: 'BucketOwnerEnforced' }] },
      publicAccessBlockConfiguration: {
        blockPublicAcls: true, blockPublicPolicy: true, ignorePublicAcls: true, restrictPublicBuckets: true,
      },
      versioningConfiguration: { status: 'Enabled' },
    });
    bucket.overrideLogicalId('SiteBucket');
    NagSuppressions.addResourceSuppressions(bucket, [
      { id: 'AwsSolutions-S10', reason: "The HTTPS-only bucket policy (aws:SecureTransport) is defined in the SiteEdge stack next to the CloudFront access statement." },
    ]);
    bucket.loggingConfiguration = { destinationBucketName: LOG_BUCKET, logFilePrefix: 's3-access/' };
    bucket.cfnOptions.deletionPolicy = CfnDeletionPolicy.RETAIN;
    bucket.cfnOptions.updateReplacePolicy = CfnDeletionPolicy.RETAIN;

    // Private, encrypted bucket for CloudFront and S3 access logs. Logs expire after 90 days.
    // CloudFront standard logging delivers through an ACL, so ACLs stay on for this bucket only.
    const logs = new s3.CfnBucket(this, 'LogBucket', {
      bucketName: LOG_BUCKET,
      bucketEncryption: {
        serverSideEncryptionConfiguration: [{ bucketKeyEnabled: true, serverSideEncryptionByDefault: { sseAlgorithm: 'AES256' } }],
      },
      ownershipControls: { rules: [{ objectOwnership: 'BucketOwnerPreferred' }] },
      publicAccessBlockConfiguration: { blockPublicAcls: true, blockPublicPolicy: true, ignorePublicAcls: true, restrictPublicBuckets: true },
      lifecycleConfiguration: { rules: [{ id: 'expire-logs', status: 'Enabled', expirationInDays: 90 }] },
    });
    logs.overrideLogicalId('LogBucket');
    logs.cfnOptions.deletionPolicy = CfnDeletionPolicy.RETAIN;
    logs.cfnOptions.updateReplacePolicy = CfnDeletionPolicy.RETAIN;

    const logPolicy = new s3.CfnBucketPolicy(this, 'LogBucketPolicy', {
      bucket: LOG_BUCKET,
      policyDocument: new iam.PolicyDocument({
        statements: [
          new iam.PolicyStatement({
            sid: 'AllowS3ServerAccessLogs',
            principals: [new iam.ServicePrincipal('logging.s3.amazonaws.com')],
            actions: ['s3:PutObject'],
            resources: [`arn:aws:s3:::${LOG_BUCKET}/s3-access/*`],
            conditions: { StringEquals: { 'aws:SourceAccount': this.account } },
          }),
          new iam.PolicyStatement({
            sid: 'DenyInsecureTransport',
            effect: iam.Effect.DENY,
            principals: [new iam.AnyPrincipal()],
            actions: ['s3:*'],
            resources: [`arn:aws:s3:::${LOG_BUCKET}`, `arn:aws:s3:::${LOG_BUCKET}/*`],
            conditions: { Bool: { 'aws:SecureTransport': 'false' } },
          }),
        ],
      }),
    });
    logPolicy.addResourceDependency(logs);
    bucket.addResourceDependency(logPolicy);
    NagSuppressions.addResourceSuppressions(logs, [
      { id: 'AwsSolutions-S1', reason: 'This is the access log destination. Logging it into itself would loop.' },
    ]);
  }
}
