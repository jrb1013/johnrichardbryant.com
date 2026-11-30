import * as path from 'path';
import { CfnDeletionPolicy, Stack, StackProps, Duration } from 'aws-cdk-lib';
import * as dynamodb from 'aws-cdk-lib/aws-dynamodb';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import { NagSuppressions } from 'cdk-nag';
import { Construct } from 'constructs';
import { ACCOUNT, FUNCTION_NAME, LAMBDA_ROLE_NAME, REGION, RESERVED_CONCURRENCY, TABLE_NAME } from './config';

/** View counter: table, execution role, function and function URL, modeled as they exist today. */
export class ApiStack extends Stack {
  constructor(scope: Construct, id: string, props?: StackProps) {
    super(scope, id, props);
    const retain = (r: { cfnOptions: { deletionPolicy?: CfnDeletionPolicy; updateReplacePolicy?: CfnDeletionPolicy } }) => {
      r.cfnOptions.deletionPolicy = CfnDeletionPolicy.RETAIN;
      r.cfnOptions.updateReplacePolicy = CfnDeletionPolicy.RETAIN;
    };

    const table = new dynamodb.CfnTable(this, 'CounterTable', {
      tableName: TABLE_NAME,
      keySchema: [{ attributeName: 'id', keyType: 'HASH' }],
      attributeDefinitions: [{ attributeName: 'id', attributeType: 'S' }],
      billingMode: 'PAY_PER_REQUEST',
      pointInTimeRecoverySpecification: { pointInTimeRecoveryEnabled: true },
    });
    table.overrideLogicalId('CounterTable');
    retain(table);

    const role = new iam.CfnRole(this, 'CounterRole', {
      roleName: LAMBDA_ROLE_NAME,
      path: '/service-role/',
      assumeRolePolicyDocument: {
        Version: '2012-10-17',
        Statement: [{ Effect: 'Allow', Principal: { Service: 'lambda.amazonaws.com' }, Action: 'sts:AssumeRole' }],
      },
      policies: [{
        policyName: 'view-counter-least-privilege',
        policyDocument: {
          Version: '2012-10-17',
          Statement: [
            {
              Sid: 'CounterTableReadWrite',
              Effect: 'Allow',
              Action: ['dynamodb:UpdateItem', 'dynamodb:GetItem'],
              Resource: `arn:aws:dynamodb:${REGION}:${ACCOUNT}:table/${TABLE_NAME}`,
            },
            {
              Sid: 'WriteOwnLogs',
              Effect: 'Allow',
              Action: ['logs:CreateLogGroup', 'logs:CreateLogStream', 'logs:PutLogEvents'],
              Resource: `arn:aws:logs:${REGION}:${ACCOUNT}:log-group:/aws/lambda/${FUNCTION_NAME}:*`,
            },
          ],
        },
      }],
    });
    role.overrideLogicalId('CounterRole');
    NagSuppressions.addResourceSuppressions(role, [
      { id: 'AwsSolutions-IAM5', appliesTo: [`Resource::arn:aws:logs:${REGION}:${ACCOUNT}:log-group:/aws/lambda/${FUNCTION_NAME}:*`], reason: 'The wildcard is only the log-stream suffix of the function\'s own log group.' },
    ]);
    retain(role);

    const code = lambda.Code.fromAsset(path.join(__dirname, '..', '..', 'lambda', 'view-counter'), {
      exclude: ['test_*', '__pycache__', '*.pyc'],
    });
    const fn = new lambda.CfnFunction(this, 'CounterFunction', {
      functionName: FUNCTION_NAME,
      runtime: 'python3.13',
      handler: 'lambda_function.lambda_handler',
      role: role.attrArn,
      architectures: ['x86_64'],
      memorySize: 128,
      timeout: Duration.seconds(5).toSeconds(),
      environment: { variables: { TABLE_NAME } },
      reservedConcurrentExecutions: RESERVED_CONCURRENCY,
      code: {
        s3Bucket: code.bind(this).s3Location!.bucketName,
        s3Key: code.bind(this).s3Location!.objectKey,
      },
    });
    fn.overrideLogicalId('CounterFunction');
    NagSuppressions.addResourceSuppressions(fn, [
      { id: 'AwsSolutions-L1', reason: "python3.13 is a currently supported Lambda runtime (supported into 2029). cdk-nag's runtime table lags the newest release. Revisit when moving to a newer runtime." },
    ]);
    retain(fn);
    fn.addResourceDependency(role);

    const url = new lambda.CfnUrl(this, 'CounterUrl', {
      targetFunctionArn: fn.attrArn,
      authType: 'AWS_IAM', // only CloudFront (through OAC) can call it; direct requests are rejected
    });
    url.overrideLogicalId('CounterUrl');
    retain(url);

  }
}
