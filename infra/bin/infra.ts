#!/usr/bin/env node
import { App, Aspects, Tags } from 'aws-cdk-lib';
import { AwsSolutionsChecks } from 'cdk-nag';
import { ApiStack } from '../lib/api-stack';
import { CicdStack } from '../lib/cicd-stack';
import { EdgeStack } from '../lib/edge-stack';
import { SiteStack } from '../lib/site-stack';
import { ACCOUNT, REGION } from '../lib/config';

const app = new App();
const env = { account: ACCOUNT, region: REGION };

new CicdStack(app, 'SiteCicd', { env, terminationProtection: true });
new SiteStack(app, 'SiteStorage', { env, terminationProtection: true });
new EdgeStack(app, 'SiteEdge', { env, terminationProtection: true });
new ApiStack(app, 'SiteApi', { env, terminationProtection: true });

Tags.of(app).add('project', 'john-richard-bryant.com');
// cdk-nag runs by default. It is switched off (-c nag=off) only for the one-time import of the
// resources in their original, unhardened state.
if (app.node.tryGetContext('nag') !== 'off') {
  Aspects.of(app).add(new AwsSolutionsChecks({ verbose: true }));
}
