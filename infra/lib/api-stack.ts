import * as path from 'path';
import { CfnDeletionPolicy, Stack, StackProps, Duration } from 'aws-cdk-lib';
import * as dynamodb from 'aws-cdk-lib/aws-dynamodb';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import { Construct } from 'constructs';
import { ACCOUNT, FUNCTION_NAME, LAMBDA_ROLE_NAME, SITE_DOMAIN, TABLE_NAME } from './config';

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
      managedPolicyArns: [
        `arn:aws:iam::${ACCOUNT}:policy/service-role/AWSLambdaBasicExecutionRole-e23b0ac1-0dc1-4627-b6b4-339de44ba2bc`,
        `arn:aws:iam::${ACCOUNT}:policy/service-role/AWSLambdaBasicExecutionRole-05e07561-7d9e-4241-96c1-00b73772e0d2`,
        `arn:aws:iam::${ACCOUNT}:policy/service-role/AWSLambdaMicroserviceExecutionRole-4fc93d35-a2db-4f07-9d20-2ab4a3296bb7`,
      ],
    });
    role.overrideLogicalId('CounterRole');
    retain(role);

    const code = lambda.Code.fromAsset(path.join(__dirname, '..', '..', 'lambda', 'view-counter'));
    const fn = new lambda.CfnFunction(this, 'CounterFunction', {
      functionName: FUNCTION_NAME,
      runtime: 'python3.13',
      handler: 'lambda_function.lambda_handler',
      role: role.attrArn,
      architectures: ['x86_64'],
      memorySize: 128,
      timeout: Duration.seconds(3).toSeconds(),
      code: {
        s3Bucket: code.bind(this).s3Location!.bucketName,
        s3Key: code.bind(this).s3Location!.objectKey,
      },
    });
    fn.overrideLogicalId('CounterFunction');
    retain(fn);
    fn.addDependency(role);

    const url = new lambda.CfnUrl(this, 'CounterUrl', {
      targetFunctionArn: fn.attrArn,
      authType: 'NONE',
      cors: { allowOrigins: [`https://${SITE_DOMAIN}`], allowCredentials: false },
    });
    url.overrideLogicalId('CounterUrl');
    retain(url);

    const perm = new lambda.CfnPermission(this, 'CounterUrlPublic', {
      functionName: fn.ref,
      action: 'lambda:InvokeFunctionUrl',
      principal: '*',
      functionUrlAuthType: 'NONE',
    });
    perm.overrideLogicalId('CounterUrlPublic');
    retain(perm);
  }
}
