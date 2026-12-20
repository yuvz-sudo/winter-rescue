// WinterRescue on AWS. Synthesize: npm run synth   Deploy (your account, incurs cost): npm run deploy
// Context (-c key=value):
//   bedrockModel      Bedrock model or inference profile id (default: Claude Haiku 4.5, AU profile)
//   forecastEndpoint  SageMaker endpoint name once trained (npm run forecast:train)
//   alertEmail        subscribe an email address to the SNS topic
//   senderEmail       create an SES identity for email notifications
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  App,
  Stack,
  CfnOutput,
  Duration,
  RemovalPolicy,
  aws_s3 as s3,
  aws_sns as sns,
  aws_sns_subscriptions as subs,
  aws_cognito as cognito,
  aws_iam as iam,
  aws_logs as logs,
  aws_cloudwatch as cw,
  aws_cloudwatch_actions as cwActions,
  aws_ses as ses,
  aws_dynamodb as dynamodb,
  aws_lambda as lambda,
  aws_lambda_nodejs as nodejs,
  aws_lambda_event_sources as sources,
  aws_events as events,
  aws_events_targets as targets,
  aws_sqs as sqs,
  aws_stepfunctions as sfn,
  aws_stepfunctions_tasks as tasks,
  aws_apigatewayv2 as apigw,
  aws_apigatewayv2_integrations as integrations,
  aws_amplify as amplify,
} from "aws-cdk-lib";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

class WinterRescueStack extends Stack {
  constructor(scope, id, props) {
    super(scope, id, props);
    // Explicit CDK context (-c) takes precedence over deployment environment variables.
    const fromEnv = {
      bedrockModel: "BEDROCK_MODEL_ID",
      senderEmail: "WR_SENDER_EMAIL",
      emailTo: "WR_EMAIL_TO",
      forecastEndpoint: "WR_FORECAST_ENDPOINT",
      alertEmail: "WR_ALERT_EMAIL",
    };
    const ctx = (k) => this.node.tryGetContext(k) ?? (process.env[fromEnv[k]] || undefined);
    const alertEmail = ctx("alertEmail");
    const senderEmail = ctx("senderEmail");
    const alertEmailTo = ctx("emailTo");
    const bedrockModel = ctx("bedrockModel") || "au.anthropic.claude-haiku-4-5-20251001-v1:0";
    const forecastEndpoint = ctx("forecastEndpoint");

    // ---------- Storage ----------
    // S3: request photos, voice recordings, Transcribe output, reports, forecast data.
    const bucket = new s3.Bucket(this, "Media", {
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      encryption: s3.BucketEncryption.S3_MANAGED,
      enforceSSL: true,
      removalPolicy: RemovalPolicy.RETAIN,
      lifecycleRules: [
        { prefix: "recordings/", expiration: Duration.days(30) },
        { prefix: "transcripts/", expiration: Duration.days(30) },
        { prefix: "images/", expiration: Duration.days(30) },
      ],
    });
    // DynamoDB: requests, teams, settings (pk STATE) and the event log (pk EVENTS, TTL 14 days).
    const stateTable = new dynamodb.Table(this, "State", {
      partitionKey: { name: "pk", type: dynamodb.AttributeType.STRING },
      sortKey: { name: "sk", type: dynamodb.AttributeType.STRING },
      billingMode: dynamodb.BillingMode.PAY_PER_REQUEST,
      timeToLiveAttribute: "ttl",
      pointInTimeRecoverySpecification: { pointInTimeRecoveryEnabled: true },
      removalPolicy: RemovalPolicy.RETAIN,
    });
    const connectionsTable = new dynamodb.Table(this, "Connections", {
      partitionKey: { name: "pk", type: dynamodb.AttributeType.STRING },
      sortKey: { name: "sk", type: dynamodb.AttributeType.STRING },
      billingMode: dynamodb.BillingMode.PAY_PER_REQUEST,
      timeToLiveAttribute: "ttl",
      removalPolicy: RemovalPolicy.DESTROY,
    });

    // ---------- Notifications ----------
    const topic = new sns.Topic(this, "Notifications", { displayName: "WinterRescue simulation", enforceSSL: true });
    if (alertEmail) topic.addSubscription(new subs.EmailSubscription(alertEmail));
    if (senderEmail) new ses.EmailIdentity(this, "Sender", { identity: ses.Identity.email(senderEmail) });

    // ---------- Sign-in ----------
    // Cognito: staff accounts; group = role, custom:team links a field team account to its team.
    const pool = new cognito.UserPool(this, "Users", {
      selfSignUpEnabled: false,
      signInAliases: { email: true },
      passwordPolicy: { minLength: 12 },
      accountRecovery: cognito.AccountRecovery.EMAIL_ONLY,
      customAttributes: { team: new cognito.NumberAttribute({ min: 0, max: 999, mutable: true }) },
      removalPolicy: RemovalPolicy.RETAIN,
    });
    for (const [name, description] of [
      ["coordinator", "Reviews, assigns and resolves requests; generates reports"],
      ["responder", "Field team: sees and resolves its own assignments"],
      ["public", "Submits requests and tracks their status"],
    ])
      new cognito.CfnUserPoolGroup(this, "Group-" + name, { userPoolId: pool.userPoolId, groupName: name, description });
    const client = pool.addClient("Web", {
      authFlows: { userSrp: true, userPassword: true },
      preventUserExistenceErrors: true,
      idTokenValidity: Duration.hours(1),
      refreshTokenValidity: Duration.days(7),
    });

    // ---------- Logs and alarm ----------
    const logGroup = new logs.LogGroup(this, "AppLogs", {
      logGroupName: "/winterrescue/app",
      retention: logs.RetentionDays.ONE_MONTH,
      removalPolicy: RemovalPolicy.DESTROY,
    });
    const warnings = new logs.MetricFilter(this, "AdapterWarnings", {
      logGroup,
      // Local server writes level "warn"; Lambda JSON logging writes "WARN".
      filterPattern: logs.FilterPattern.any(
        logs.FilterPattern.stringValue("$.level", "=", "warn"),
        logs.FilterPattern.stringValue("$.level", "=", "WARN"),
        logs.FilterPattern.stringValue("$.level", "=", "ERROR"),
      ),
      metricNamespace: "WinterRescue",
      metricName: "AdapterWarnings",
      metricValue: "1",
    }).metric({ statistic: "Sum", period: Duration.minutes(5) });
    new cw.Alarm(this, "AdapterWarningsAlarm", {
      metric: warnings,
      threshold: 5,
      evaluationPeriods: 1,
      treatMissingData: cw.TreatMissingData.NOT_BREACHING,
      alarmDescription: "Bedrock, Transcribe, S3, DynamoDB or notification calls are failing",
    }).addAlarmAction(new cwActions.SnsAction(topic));

    // ---------- Events ----------
    // EventBridge: every app event (submitted, assigned, resolved, updated, alert).
    const bus = new events.EventBus(this, "Bus", { eventBusName: "winterrescue" });
    bus.archive("Archive", {
      archiveName: "winterrescue-events",
      eventPattern: { source: ["winterrescue"] },
      retention: Duration.days(30),
    });
    new events.Rule(this, "ToSns", {
      eventBus: bus,
      description: "Every event to the notification topic",
      eventPattern: { source: ["winterrescue"] },
      targets: [
        new targets.SnsTopic(topic, {
          message: events.RuleTargetInput.fromText(
            `WinterRescue (simulation) ${events.EventField.fromPath("$.detail-type")}: ${events.EventField.fromPath("$.detail.message")}`,
          ),
        }),
      ],
    });
    const auditLog = new logs.LogGroup(this, "EventLog", {
      logGroupName: "/aws/events/winterrescue",
      retention: logs.RetentionDays.THREE_MONTHS,
      removalPolicy: RemovalPolicy.DESTROY,
    });
    new events.Rule(this, "ToAuditLog", {
      eventBus: bus,
      description: "Audit trail of every event",
      eventPattern: { source: ["winterrescue"] },
      targets: [new targets.CloudWatchLogGroup(auditLog)],
    });

    // ---------- Queue ----------
    const dlq = new sqs.Queue(this, "IntakeDLQ", { retentionPeriod: Duration.days(14), enforceSSL: true });
    const queue = new sqs.Queue(this, "Intake", {
      visibilityTimeout: Duration.seconds(60),
      deadLetterQueue: { queue: dlq, maxReceiveCount: 3 },
      enforceSSL: true,
    });

    // ---------- WebSocket API (live updates) ----------
    const fn = (name, file, extra = {}) =>
      new nodejs.NodejsFunction(this, name, {
        entry: path.join(root, "lambda", file),
        projectRoot: root,
        depsLockFilePath: path.join(root, "package-lock.json"),
        runtime: lambda.Runtime.NODEJS_22_X,
        architecture: lambda.Architecture.ARM_64,
        memorySize: 512,
        timeout: Duration.seconds(30),
        logGroup,
        loggingFormat: lambda.LoggingFormat.JSON,
        bundling: {
          format: nodejs.OutputFormat.ESM,
          target: "node22",
          minify: true,
          sourceMap: false,
          externalModules: [],
          banner: "import{createRequire}from'module';const require=createRequire(import.meta.url);",
        },
        ...extra,
      });
    const wsFn = fn("WsFn", "ws.js", { environment: { CONNECTIONS_TABLE: connectionsTable.tableName } });
    connectionsTable.grantReadWriteData(wsFn);
    const wsIntegration = () => new integrations.WebSocketLambdaIntegration("Ws", wsFn);
    const wsApi = new apigw.WebSocketApi(this, "Live", {
      connectRouteOptions: { integration: wsIntegration() },
      disconnectRouteOptions: { integration: wsIntegration() },
      defaultRouteOptions: { integration: wsIntegration() },
    });
    const wsStage = new apigw.WebSocketStage(this, "LiveStage", {
      webSocketApi: wsApi,
      stageName: "live",
      autoDeploy: true,
      throttle: { rateLimit: 50, burstLimit: 100 },
    });

    // ---------- Hosting ----------
    const site = new amplify.CfnApp(this, "Site", { name: "WinterRescue", platform: "WEB" });
    new amplify.CfnBranch(this, "SiteMain", { appId: site.attrAppId, branchName: "main", stage: "PRODUCTION" });
    const siteUrl = `https://main.${site.attrDefaultDomain}`;

    // ---------- App Lambdas ----------
    const env = {
      STATE_TABLE: stateTable.tableName,
      CONNECTIONS_TABLE: connectionsTable.tableName,
      WS_ENDPOINT: wsStage.callbackUrl,
      S3_BUCKET: bucket.bucketName,
      EVENT_BUS_NAME: bus.eventBusName,
      INTAKE_QUEUE_URL: queue.queueUrl,
      BEDROCK_MODEL_ID: bedrockModel,
      TRANSCRIBE_LANGUAGE: process.env.TRANSCRIBE_LANGUAGE || "en-IN",
      LOCATION_ROUTES: process.env.LOCATION_ROUTES || "on",
      COGNITO_USER_POOL_ID: pool.userPoolId,
      COGNITO_CLIENT_ID: client.userPoolClientId,
      ...(forecastEndpoint ? { FORECAST_ENDPOINT: forecastEndpoint } : {}),
      // SES sandbox: sender and recipient are the same verified address.
      ...(senderEmail ? { SES_FROM: senderEmail, SES_TO: alertEmailTo || senderEmail } : {}),
    };
    const appStatements = [
      new iam.PolicyStatement({
        actions: ["bedrock:InvokeModel"],
        resources: [
          `arn:${this.partition}:bedrock:*::foundation-model/*`,
          `arn:${this.partition}:bedrock:*:${this.account}:inference-profile/*`,
        ],
      }),
      new iam.PolicyStatement({
        actions: ["geo-routes:CalculateRouteMatrix"],
        resources: [`arn:${this.partition}:geo-routes:${this.region}::provider/default`],
      }),
      new iam.PolicyStatement({
        actions: ["ses:SendEmail"],
        resources: [`arn:${this.partition}:ses:${this.region}:${this.account}:identity/*`],
      }),
      new iam.PolicyStatement({
        actions: ["sagemaker:InvokeEndpoint"],
        resources: [`arn:${this.partition}:sagemaker:${this.region}:${this.account}:endpoint/winterrescue-*`],
      }),
    ];
    const appFn = (name, file, extra) => {
      const f = fn(name, file, { environment: env, ...extra });
      stateTable.grantReadWriteData(f);
      connectionsTable.grantReadWriteData(f);
      bucket.grantReadWrite(f);
      bus.grantPutEventsTo(f);
      queue.grantSendMessages(f);
      wsStage.grantManagementApiAccess(f);
      appStatements.forEach((s) => f.addToRolePolicy(s));
      return f;
    };
    const apiFn = appFn("ApiFn", "api.js", { memorySize: 1024, timeout: Duration.seconds(29) });
    const weatherFn = appFn("WeatherFn", "weather.js", { timeout: Duration.minutes(2) });
    const transcriptFn = appFn("TranscriptFn", "transcript.js", { timeout: Duration.seconds(60) });

    // Weather every 10 minutes; cold wave scenario changes recompute the forecast.
    new events.Rule(this, "WeatherSchedule", {
      schedule: events.Schedule.rate(Duration.minutes(10)),
      targets: [new targets.LambdaFunction(weatherFn)],
    });
    new events.Rule(this, "ScenarioForecast", {
      eventBus: bus,
      description: "Recompute the demand forecast when a cold wave scenario starts or ends",
      eventPattern: { source: ["winterrescue"], detailType: ["alert"], detail: { scenario: [{ exists: true }] } },
      targets: [new targets.LambdaFunction(weatherFn)],
    });

    // ---------- Transcription workflow: SQS → Lambda → Step Functions ----------
    const startJob = new tasks.CallAwsService(this, "StartTranscription", {
      service: "transcribe",
      action: "startTranscriptionJob",
      iamResources: ["*"],
      iamAction: "transcribe:StartTranscriptionJob",
      parameters: {
        TranscriptionJobName: sfn.JsonPath.stringAt("$.job"),
        LanguageCode: sfn.JsonPath.stringAt("$.language"),
        MediaFormat: sfn.JsonPath.stringAt("$.format"),
        Media: { MediaFileUri: sfn.JsonPath.stringAt("$.media") },
        OutputBucketName: sfn.JsonPath.stringAt("$.bucket"),
        OutputKey: sfn.JsonPath.stringAt("$.outputKey"),
      },
      resultPath: sfn.JsonPath.DISCARD,
    });
    const wait = new sfn.Wait(this, "WaitForTranscript", { time: sfn.WaitTime.duration(Duration.seconds(5)) });
    const getJob = new tasks.CallAwsService(this, "CheckTranscription", {
      service: "transcribe",
      action: "getTranscriptionJob",
      iamResources: ["*"],
      iamAction: "transcribe:GetTranscriptionJob",
      parameters: { TranscriptionJobName: sfn.JsonPath.stringAt("$.job") },
      resultSelector: { status: sfn.JsonPath.stringAt("$.TranscriptionJob.TranscriptionJobStatus") },
      resultPath: "$.result",
    });
    const applyTranscript = new tasks.LambdaInvoke(this, "ApplyTranscript", {
      lambdaFunction: transcriptFn,
      payload: sfn.TaskInput.fromObject({ id: sfn.JsonPath.numberAt("$.id"), outputKey: sfn.JsonPath.stringAt("$.outputKey") }),
      retryOnServiceExceptions: true,
    });
    const markFailed = new tasks.LambdaInvoke(this, "MarkFailed", {
      lambdaFunction: transcriptFn,
      payload: sfn.TaskInput.fromObject({ id: sfn.JsonPath.numberAt("$.id"), failed: true }),
    });
    startJob.addCatch(markFailed, { resultPath: "$.error" });
    applyTranscript.addCatch(markFailed, { resultPath: "$.error" });
    const workflow = new sfn.StateMachine(this, "Transcription", {
      stateMachineName: "winterrescue-transcription",
      timeout: Duration.minutes(15),
      definitionBody: sfn.DefinitionBody.fromChainable(
        startJob.next(wait).next(getJob).next(
          new sfn.Choice(this, "Done?")
            .when(sfn.Condition.stringEquals("$.result.status", "COMPLETED"), applyTranscript)
            .when(sfn.Condition.stringEquals("$.result.status", "FAILED"), markFailed)
            .otherwise(wait),
        ),
      ),
      logs: { destination: logGroup, level: sfn.LogLevel.ERROR },
    });
    bucket.grantReadWrite(workflow); // Transcribe reads the recording and writes output as the caller
    const intakeFn = fn("IntakeFn", "intake.js", { environment: { STATE_MACHINE_ARN: workflow.stateMachineArn } });
    workflow.grantStartExecution(intakeFn);
    intakeFn.addEventSource(new sources.SqsEventSource(queue, { batchSize: 5, reportBatchItemFailures: true }));

    // ---------- HTTP API ----------
    const httpApi = new apigw.HttpApi(this, "Api", {
      corsPreflight: {
        allowOrigins: [siteUrl, "http://127.0.0.1:5173"],
        allowMethods: [apigw.CorsHttpMethod.GET, apigw.CorsHttpMethod.POST],
        allowHeaders: ["Content-Type", "Authorization", "X-Track"],
        maxAge: Duration.hours(1),
      },
    });
    httpApi.addRoutes({
      path: "/api/{proxy+}",
      methods: [apigw.HttpMethod.GET, apigw.HttpMethod.POST],
      integration: new integrations.HttpLambdaIntegration("ApiIntegration", apiFn),
    });
    httpApi.defaultStage.node.defaultChild.addPropertyOverride("DefaultRouteSettings", {
      ThrottlingBurstLimit: 50,
      ThrottlingRateLimit: 25,
    });

    // ---------- SageMaker (demand forecast) ----------
    // Role used by the training job and the serverless endpoint (infra/forecast/train.mjs).
    const sagemakerRole = new iam.Role(this, "SageMakerRole", {
      assumedBy: new iam.ServicePrincipal("sagemaker.amazonaws.com"),
      inlinePolicies: {
        run: new iam.PolicyDocument({
          statements: [
            new iam.PolicyStatement({
              actions: ["ecr:GetAuthorizationToken", "ecr:BatchGetImage", "ecr:GetDownloadUrlForLayer", "ecr:BatchCheckLayerAvailability"],
              resources: ["*"],
            }),
            new iam.PolicyStatement({
              actions: ["logs:CreateLogGroup", "logs:CreateLogStream", "logs:PutLogEvents", "logs:DescribeLogStreams"],
              resources: [`arn:${this.partition}:logs:${this.region}:${this.account}:log-group:/aws/sagemaker/*`],
            }),
            new iam.PolicyStatement({ actions: ["cloudwatch:PutMetricData"], resources: ["*"] }),
            new iam.PolicyStatement({ actions: ["s3:GetObject", "s3:PutObject"], resources: [bucket.arnForObjects("forecast/*")] }),
            new iam.PolicyStatement({ actions: ["s3:ListBucket"], resources: [bucket.bucketArn] }),
          ],
        }),
      },
    });

    // ---------- Local server policy (attach to whoever runs server.js) ----------
    const policy = new iam.ManagedPolicy(this, "AppPolicy", {
      description: "WinterRescue server: Bedrock, Transcribe, S3, SNS, SES, DynamoDB, EventBridge, SQS, Location, SageMaker, Logs",
      statements: [
        ...appStatements,
        new iam.PolicyStatement({ actions: ["transcribe:StartTranscriptionJob", "transcribe:GetTranscriptionJob"], resources: ["*"] }),
        new iam.PolicyStatement({ actions: ["s3:PutObject", "s3:GetObject"], resources: [bucket.arnForObjects("*")] }),
        new iam.PolicyStatement({ actions: ["sns:Publish"], resources: [topic.topicArn] }),
        new iam.PolicyStatement({ actions: ["events:PutEvents"], resources: [bus.eventBusArn] }),
        new iam.PolicyStatement({ actions: ["sqs:SendMessage"], resources: [queue.queueArn] }),
        new iam.PolicyStatement({
          actions: ["dynamodb:Query", "dynamodb:PutItem", "dynamodb:DeleteItem", "dynamodb:ConditionCheckItem"],
          resources: [stateTable.tableArn, connectionsTable.tableArn],
        }),
        new iam.PolicyStatement({
          actions: ["ses:SendEmail"],
          resources: [`arn:${this.partition}:ses:${this.region}:${this.account}:identity/*`],
        }),
        new iam.PolicyStatement({ actions: ["logs:CreateLogStream", "logs:PutLogEvents"], resources: [logGroup.logGroupArn + ":*"] }),
      ],
    });

    const out = (name, value, description) => new CfnOutput(this, name, { value, description });
    out("S3Bucket", bucket.bucketName, "S3_BUCKET");
    out("SnsTopicArn", topic.topicArn, "SNS_TOPIC_ARN");
    out("UserPoolId", pool.userPoolId, "COGNITO_USER_POOL_ID");
    out("UserPoolClientId", client.userPoolClientId, "COGNITO_CLIENT_ID");
    out("AppPolicyArn", policy.managedPolicyArn);
    out("LogGroup", logGroup.logGroupName);
    out("StateTable", stateTable.tableName, "STATE_TABLE");
    out("EventBusName", bus.eventBusName, "EVENT_BUS_NAME");
    out("IntakeQueueUrl", queue.queueUrl, "INTAKE_QUEUE_URL");
    out("ApiUrl", httpApi.apiEndpoint);
    out("WebSocketUrl", wsStage.url);
    out("AmplifyAppId", site.attrAppId);
    out("SiteUrl", siteUrl);
    out("SageMakerRoleArn", sagemakerRole.roleArn);
    out("StateMachineArn", workflow.stateMachineArn);
  }
}

const app = new App({ outdir: "cdk.out" });
new WinterRescueStack(app, "WinterRescue", {
  env: { account: process.env.CDK_DEFAULT_ACCOUNT, region: process.env.CDK_DEFAULT_REGION },
  description: "WinterRescue relief coordination: API, data, events, workflows, hosting and AI services",
});
app.synth();
