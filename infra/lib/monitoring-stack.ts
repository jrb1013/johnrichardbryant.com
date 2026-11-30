import { Duration, Stack, StackProps } from 'aws-cdk-lib';
import * as budgets from 'aws-cdk-lib/aws-budgets';
import * as cloudwatch from 'aws-cdk-lib/aws-cloudwatch';
import * as actions from 'aws-cdk-lib/aws-cloudwatch-actions';
import * as sns from 'aws-cdk-lib/aws-sns';
import * as subs from 'aws-cdk-lib/aws-sns-subscriptions';
import { NagSuppressions } from 'cdk-nag';
import { Construct } from 'constructs';
import { DISTRIBUTION_ID, FUNCTION_NAME, MONTHLY_BUDGET_USD } from './config';

export interface MonitoringProps extends StackProps {
  /** Address for alarm and budget notifications. Passed in at deploy time, never committed. */
  alertEmail: string;
}

/** Alarms to an SNS email topic, plus a monthly cost budget. */
export class MonitoringStack extends Stack {
  constructor(scope: Construct, id: string, props: MonitoringProps) {
    super(scope, id, props);

    const topic = new sns.Topic(this, 'AlertTopic', { displayName: 'john-richard-bryant.com alerts' });
    topic.addSubscription(new subs.EmailSubscription(props.alertEmail));
    NagSuppressions.addResourceSuppressions(topic, [
      { id: 'AwsSolutions-SNS2', reason: 'Alerts hold only alarm names and metric values, no sensitive data. A customer-managed KMS key would add monthly cost, and the AWS-managed SNS key blocks CloudWatch from publishing.' },
      { id: 'AwsSolutions-SNS3', reason: 'The only publishers are CloudWatch alarms in this account, granted by the alarm actions. Publishing over HTTPS is the SDK default.' },
    ]);
    const notify = new actions.SnsAction(topic);

    const fn = (metricName: string, statistic: string, period: Duration) =>
      new cloudwatch.Metric({
        namespace: 'AWS/Lambda', metricName, statistic, period,
        dimensionsMap: { FunctionName: FUNCTION_NAME },
      });

    const errors = new cloudwatch.Alarm(this, 'CounterErrors', {
      alarmName: 'view-counter-errors',
      alarmDescription: 'The view counter Lambda returned an error.',
      metric: fn('Errors', 'Sum', Duration.minutes(5)),
      threshold: 1, evaluationPeriods: 1,
      comparisonOperator: cloudwatch.ComparisonOperator.GREATER_THAN_OR_EQUAL_TO_THRESHOLD,
      treatMissingData: cloudwatch.TreatMissingData.NOT_BREACHING,
    });
    errors.addAlarmAction(notify);

    const throttles = new cloudwatch.Alarm(this, 'CounterThrottles', {
      alarmName: 'view-counter-throttles',
      alarmDescription: 'The view counter Lambda was throttled for 5 minutes in a row. Someone may be hammering /api/views. See docs/runbook.md for the kill switch.',
      metric: fn('Throttles', 'Sum', Duration.minutes(1)),
      threshold: 0, evaluationPeriods: 5, datapointsToAlarm: 5,
      comparisonOperator: cloudwatch.ComparisonOperator.GREATER_THAN_THRESHOLD,
      treatMissingData: cloudwatch.TreatMissingData.NOT_BREACHING,
    });
    throttles.addAlarmAction(notify);

    const cf5xx = new cloudwatch.Alarm(this, 'CloudFront5xx', {
      alarmName: 'cloudfront-5xx-rate',
      alarmDescription: 'More than 1% of CloudFront responses are 5xx errors.',
      metric: new cloudwatch.Metric({
        namespace: 'AWS/CloudFront', metricName: '5xxErrorRate', statistic: 'Average',
        period: Duration.minutes(5),
        dimensionsMap: { DistributionId: DISTRIBUTION_ID, Region: 'Global' },
      }),
      threshold: 1, evaluationPeriods: 1,
      comparisonOperator: cloudwatch.ComparisonOperator.GREATER_THAN_THRESHOLD,
      treatMissingData: cloudwatch.TreatMissingData.NOT_BREACHING,
    });
    cf5xx.addAlarmAction(notify);

    const subscriber = [{ subscriptionType: 'EMAIL', address: props.alertEmail }];
    const notification = (type: 'ACTUAL' | 'FORECASTED', threshold: number) => ({
      notification: {
        notificationType: type,
        comparisonOperator: 'GREATER_THAN',
        threshold,
        thresholdType: 'PERCENTAGE',
      },
      subscribers: subscriber,
    });
    new budgets.CfnBudget(this, 'MonthlyBudget', {
      budget: {
        budgetName: 'john-richard-bryant-com-monthly',
        budgetType: 'COST',
        timeUnit: 'MONTHLY',
        budgetLimit: { amount: MONTHLY_BUDGET_USD, unit: 'USD' },
      },
      notificationsWithSubscribers: [
        notification('ACTUAL', 50),
        notification('ACTUAL', 80),
        notification('ACTUAL', 100),
        notification('FORECASTED', 100),
      ],
    });
  }
}
