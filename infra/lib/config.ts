// Identifiers for the existing site resources. No secrets.
export const ACCOUNT = '016268009599';
export const REGION = 'us-east-1';
export const GITHUB_REPO = 'jrb1013/johnrichardbryant.com';
export const SITE_BUCKET = 'john-richard-bryant.com';
export const DISTRIBUTION_ID = 'EVP1UHL627SYP';
export const CDK_QUALIFIER = 'hnb659fds';
export const TABLE_NAME = 'john-richard-bryant.com_stats';
export const FUNCTION_NAME = 'viewCounter';
export const LAMBDA_ROLE_NAME = 'JRB.comDynamoTable';
export const CERT_ARN = `arn:aws:acm:us-east-1:${ACCOUNT}:certificate/3b3736d3-bc00-42d9-975c-ed603d1911db`;
export const SITE_DOMAIN = 'john-richard-bryant.com';
export const COUNTER_URL_ORIGIN = 'https://x2ruqjghmu5obv7qfxxijpigvu0eobkw.lambda-url.us-east-1.on.aws';
// Reserved concurrency for the view counter. The account's Lambda concurrency limit is 10 and Lambda
// needs 10 left unreserved, so this stays unset until AWS raises the limit. Then set it to 5.
export const RESERVED_CONCURRENCY: number | undefined = undefined;
export const COUNTER_URL_HOST = 'x2ruqjghmu5obv7qfxxijpigvu0eobkw.lambda-url.us-east-1.on.aws';
