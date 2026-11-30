#!/usr/bin/env node
import { App, Aspects, Tags } from 'aws-cdk-lib';
import { AwsSolutionsChecks } from 'cdk-nag';
import { CicdStack } from '../lib/cicd-stack';
import { ACCOUNT, REGION } from '../lib/config';

const app = new App();
const env = { account: ACCOUNT, region: REGION };

new CicdStack(app, 'SiteCicd', { env, terminationProtection: true });

Tags.of(app).add('project', 'john-richard-bryant.com');
Aspects.of(app).add(new AwsSolutionsChecks({ verbose: true }));
