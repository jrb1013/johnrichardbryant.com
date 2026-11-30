import { CfnDeletionPolicy, Stack, StackProps } from 'aws-cdk-lib';
import * as s3 from 'aws-cdk-lib/aws-s3';
import { Construct } from 'constructs';
import { SITE_BUCKET } from './config';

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
      ownershipControls: { rules: [{ objectOwnership: 'BucketOwnerPreferred' }] },
      publicAccessBlockConfiguration: {
        blockPublicAcls: false, blockPublicPolicy: false, ignorePublicAcls: false, restrictPublicBuckets: false,
      },
      versioningConfiguration: { status: 'Enabled' },
      websiteConfiguration: { indexDocument: 'index.html' },
    });
    bucket.overrideLogicalId('SiteBucket');
    bucket.cfnOptions.deletionPolicy = CfnDeletionPolicy.RETAIN;
    bucket.cfnOptions.updateReplacePolicy = CfnDeletionPolicy.RETAIN;
  }
}
