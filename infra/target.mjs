// The SNS ARN identifies the intended account independently of the runner's credentials.
const resources = {
  S3_BUCKET: "S3Bucket",
  SNS_TOPIC_ARN: "SnsTopicArn",
  COGNITO_USER_POOL_ID: "UserPoolId",
  COGNITO_CLIENT_ID: "UserPoolClientId",
};

export function targetAccount(env) {
  for (const name of ["AWS_REGION", ...Object.keys(resources)]) {
    if (!env[name]?.trim()) throw Error("Missing deployment setting: " + name);
  }
  const topic = /^arn:aws:sns:([a-z0-9-]+):(\d{12}):[^:]+$/.exec(
    env.SNS_TOPIC_ARN,
  );
  if (!topic || topic[1] !== env.AWS_REGION)
    throw Error("Check SNS_TOPIC_ARN and AWS_REGION");
  return topic[2];
}

export function verifyTarget(outputs, env, originalApp) {
  for (const [name, key] of Object.entries(resources)) {
    if (outputs?.[key] !== env[name])
      throw Error(name + " does not match the WinterRescue stack");
  }
  for (const key of ["AmplifyAppId", "ApiUrl", "WebSocketUrl", "SiteUrl"]) {
    if (!outputs?.[key]) throw Error("Missing WinterRescue output: " + key);
  }
  if (originalApp && outputs.AmplifyAppId !== originalApp)
    throw Error("Amplify app changed during deployment");
}

// CDK omits optional resources when their settings are empty. Keep existing
// values on normal releases, including any custom SES recipient or SNS alert.
export function deploymentSettings(template, env) {
  const resources = Object.entries(template.Resources);
  const find = (prefix, type) =>
    resources.find(
      ([key, resource]) => key.startsWith(prefix) && resource.Type === type,
    )?.[1].Properties;
  const vars = find("ApiFn", "AWS::Lambda::Function")?.Environment?.Variables;
  if (!vars) throw Error("Cannot identify WinterRescue API configuration");
  const settings = {
    BEDROCK_MODEL_ID: env.BEDROCK_MODEL_ID || vars.BEDROCK_MODEL_ID,
    TRANSCRIBE_LANGUAGE: env.TRANSCRIBE_LANGUAGE || vars.TRANSCRIBE_LANGUAGE,
    LOCATION_ROUTES: env.LOCATION_ROUTES || vars.LOCATION_ROUTES,
    WR_FORECAST_ENDPOINT: env.WR_FORECAST_ENDPOINT || vars.FORECAST_ENDPOINT,
    WR_SENDER_EMAIL: env.WR_SENDER_EMAIL || vars.SES_FROM,
    WR_EMAIL_TO:
      env.WR_EMAIL_TO ||
      (vars.SES_TO !== vars.SES_FROM ? vars.SES_TO : undefined),
    WR_ALERT_EMAIL:
      env.WR_ALERT_EMAIL ||
      find("Notifications", "AWS::SNS::Subscription")?.Endpoint,
  };
  for (const [key, value] of Object.entries(settings)) {
    if (value != null && typeof value !== "string")
      throw Error("Cannot resolve " + key + " from the stack");
  }
  return settings;
}
