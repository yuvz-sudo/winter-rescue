import assert from "node:assert/strict";
import test from "node:test";
import {
  deploymentSettings,
  targetAccount,
  verifyTarget,
} from "../infra/target.mjs";

const env = {
  AWS_REGION: "ap-southeast-2",
  SNS_TOPIC_ARN: "arn:aws:sns:ap-southeast-2:123456789012:notifications",
  S3_BUCKET: "media",
  COGNITO_USER_POOL_ID: "ap-southeast-2_demo",
  COGNITO_CLIENT_ID: "client",
};
const outputs = {
  SnsTopicArn: env.SNS_TOPIC_ARN,
  S3Bucket: env.S3_BUCKET,
  UserPoolId: env.COGNITO_USER_POOL_ID,
  UserPoolClientId: env.COGNITO_CLIENT_ID,
  AmplifyAppId: "app",
  SiteUrl: "https://site.example.org",
  ApiUrl: "https://api.example.org",
  WebSocketUrl: "wss://ws.example.org",
};

test("deployment is bound to the topic account and region", () => {
  assert.equal(targetAccount(env), "123456789012");
  assert.throws(
    () => targetAccount({ ...env, AWS_REGION: "us-east-1" }),
    /AWS_REGION/,
  );
  assert.throws(
    () => targetAccount({ ...env, SNS_TOPIC_ARN: "" }),
    /SNS_TOPIC_ARN/,
  );
});

test("reject missing resources, mismatched stacks and a changed Amplify destination", () => {
  verifyTarget(outputs, env, "app");
  for (const key of Object.keys(outputs)) {
    assert.throws(() => verifyTarget({ ...outputs, [key]: undefined }, env));
  }
  assert.throws(
    () => verifyTarget(outputs, { ...env, COGNITO_CLIENT_ID: "other" }),
    /COGNITO_CLIENT_ID/,
  );
  assert.throws(() => verifyTarget(outputs, env, "other"), /Amplify/);
});

test("empty Actions secrets preserve the deployed API configuration", () => {
  const Variables = {
    FORECAST_ENDPOINT: "winterrescue-forecast",
    SES_FROM: "sender@example.org",
    SES_TO: "recipient@example.org",
    TRANSCRIBE_LANGUAGE: "en-IN",
  };
  const template = {
    Resources: {
      ApiFn123: {
        Type: "AWS::Lambda::Function",
        Properties: { Environment: { Variables } },
      },
    },
  };
  const result = deploymentSettings(template, {
    WR_FORECAST_ENDPOINT: "",
    TRANSCRIBE_LANGUAGE: "hi-IN",
  });
  assert.equal(result.WR_FORECAST_ENDPOINT, Variables.FORECAST_ENDPOINT);
  assert.equal(result.WR_SENDER_EMAIL, Variables.SES_FROM);
  assert.equal(result.WR_EMAIL_TO, Variables.SES_TO);
  assert.equal(result.TRANSCRIBE_LANGUAGE, "hi-IN");
  assert.throws(
    () => deploymentSettings({ Resources: {} }, {}),
    /API configuration/,
  );
});
