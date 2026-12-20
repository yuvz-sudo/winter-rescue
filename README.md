# WinterRescue

Intelligent emergency response and relief coordination for extreme winter conditions. NGOs, shelters, field teams and coordinators share one live command center that takes in distress requests, has AI suggest their urgency for human review, tracks weather and vulnerable regions, matches and optimizes team assignments, notifies people, and writes situation reports.

Runs across **five Indian regions that see winter cold waves: Pune, Delhi, Lucknow, Jaipur and Chandigarh**. That is 27 real localities on a live OpenStreetMap map, each with live weather from Open-Meteo. Coordinators switch between an **All regions** national view and any single city. Every city has its own fictional teams, and teams are only ever matched within their own city.

> **Training simulation.** The incidents and relief teams are fictional (made-up names at real locations). Use synthetic data only. This app cannot contact emergency services. In a real emergency in India, call **112**.

## What it does

| Brief | How WinterRescue does it |
|---|---|
| Accepts requests through text, voice or images | Intake form with a title, zone, headcount and description, plus an up-to-60-second **voice note** (MediaRecorder with live browser captions) and an optional **photo**. Available to coordinators and from a separate **public reporter** view. |
| AI classification and urgency suggestion for human review | **Amazon Bedrock** (Converse API, multimodal) reads the text, transcript *and photo* and returns a need, a priority and a one-sentence rationale. Keyword rules are the fallback. The coordinator sees the source and rationale and confirms or overrides before anything is dispatched. |
| Monitors weather and identifies vulnerable regions | **Live weather for all 27 areas** from Open-Meteo (free, no key; only area coordinates are sent), refreshed every 10 minutes. Each area gets an explainable **0–100 vulnerability score**: the lowest temperature in the next 24 hours (what matters for people sleeping outside), fog, rain and wind, open requests, and distance to the nearest shelter with space. Levels are Severe, Elevated or Normal, and areas that rise a level raise alerts. Some winters are mild (Pune especially), so coordinators can run a clearly labelled **cold wave scenario** (−6 °C) for exercises. If the weather feed is unreachable, the app falls back to simulated drift. |
| Matches requests with nearby volunteers, shelters and resources | For each request, the teams that are free, have the right resource type and enough capacity, ranked by real distance in km (great-circle) on an interactive **OpenStreetMap** map (Leaflet). |
| Optimizes supply distribution and volunteer assignments | **Auto-plan** ranks pending requests by urgency, then zone vulnerability, then age, and pairs each with the nearest free team that can cover it, never double-booking. It flags requests nothing can cover, with the reason. The coordinator approves selected rows, which are applied atomically. **Capacity vs demand** on Resources shows supply gaps. |
| Notifications when requests are assigned or updated | Live in-app feed with an unread badge and toasts. Every event (submitted, assigned, resolved, transcribed, weather alert) goes to an **Amazon EventBridge** bus; rules deliver it to **Amazon SNS**, an audit log in CloudWatch Logs and a 30-day replayable archive. **Amazon SES** email turns on when configured. Field teams see an alert banner when their own area turns Elevated or Severe. |
| Live command center | Overview with KPIs, the review queue, the operations map, vulnerable regions and the briefing. Every screen updates instantly: an **API Gateway WebSocket API** on AWS, server-sent events locally. **Insights** charts requests per day, by resource and by area, median time to assign and resolve, and the demand forecast. |
| Automated situation reports | A full report (status, vulnerable regions, forecast, open requests, resources, weather, activity) plus a **briefing** written by Bedrock (or by rules as a fallback), archived to **S3** and downloadable. |
| Road travel times | **Amazon Location Service** route matrix, one call per city: drive time and road distance from every team base to every area in its city, refreshed weekly and whenever teams or areas are added. Matching, Auto-plan and field-team cards use drive time; straight-line km is the fallback. |
| Demand forecast | An **Amazon SageMaker** XGBoost model on a serverless endpoint predicts requests per area for the next 24 hours from the weather forecast. It reruns every 10 minutes and when a cold wave scenario starts or ends. *Trained on real historical weather for all five regions (winters 2019–2025) with simulated incident counts* (no real case history exists); see `infra/forecast/train.mjs`. |
| Sign-in and roles | With **Amazon Cognito** configured, coordinators and field teams sign in; the API verifies the ID token, takes the role from the user's group and binds field-team accounts to their team. The public needs no account. Locally without Cognito, a "View as" switch picks the role (demo only). Field teams can resolve only their own assignments. |
| Follow a request anywhere | Each public request gets a **tracking code** (e.g. `1050-ab12cd34`). Entering it on another device shows the live status. The public sees only requests whose code it holds. |
| Languages | Interface in **English, Hindi and Marathi** (incidents and server messages stay as written). |

## Run locally

Node.js 22.12+.

```sh
npm ci
npm run dev        # http://127.0.0.1:5173
```

No cloud account is needed. From the landing page, choose **Dashboard** for the coordinator and field team demo. Use **Request help** to submit a fictional request or **Track request** to check its status. Open two tabs to watch them update each other live.

**Demo script**
1. **Coordinator → New request**: "Elderly woman sleeping outside, shivering", Kothrud, 1 person. Record a voice note and attach a photo. Check the suggested urgency and its rationale.
2. Open it from the review queue. Override the urgency if needed, pick a team by distance, then choose **Confirm & assign**.
3. Choose **Auto-plan**, review the proposed dispatches and approve them.
4. Under **Vulnerable areas**, click **Simulate cold wave**. The risk scores and map glows rise and alerts arrive on the bell. Click **End cold wave** to return to live weather.
5. **Reports → Generate** writes a briefing. Download the full report.
6. Switch **View as → Public reporter** in another tab, submit a request and watch its status change as the coordinator acts on it.
7. Switch to **Field team**, pick the assigned team and choose **Mark resolved**.

State persists to `.local/state.json` (plaintext, git-ignored). Delete it to reseed. Data from an earlier region is moved aside to `.local/state.before-pune-*.json` rather than mixed in.

## On AWS

The same API core (`server/core.js`) runs in the local Node server and in AWS Lambda.

```mermaid
flowchart LR
  subgraph Browser
    UI[Amplify-hosted site]
  end
  UI -- sign in --> COG[Cognito]
  UI -- REST + ID token --> HTTP[API Gateway<br/>HTTP API] --> API[Lambda: api]
  UI <-- refresh --> WS[API Gateway<br/>WebSocket API] --> WSF[Lambda: ws] --> CT[(DynamoDB<br/>connections)]
  API --> DB[(DynamoDB<br/>requests · teams · events)]
  API -- triage + briefing --> BR[Bedrock]
  API -- media, reports --> S3[(S3)]
  API -- road times --> LOC[Location Service]
  API -- events --> EB[EventBridge bus]
  EB --> SNS[SNS] & LOGS[CloudWatch audit log] & ARC[Archive]
  EB -- scenario --> WF[Lambda: weather]
  SCH[EventBridge schedule<br/>every 10 min] --> WF
  WF -- Open-Meteo --> WF
  WF -- forecast --> SM[SageMaker<br/>serverless endpoint]
  API -- voice note --> Q[SQS] --> IN[Lambda: intake] --> SF[Step Functions]
  SF -- start/poll --> TR[Transcribe] --> S3
  SF --> TX[Lambda: transcript] -- re-triage --> BR
  API & WF & TX -- push --> WS
  CDK[[CDK infra/app.mjs]] -.provisions all.-> HTTP
```

### GitHub Actions

[CI/CD](.github/workflows/ci-cd.yml) runs the unit tests, Vite build, Chrome smoke test and CDK synthesis on Node 22 for pull requests targeting `main` and pushes to `main`. These checks run without AWS credentials or application secrets. Once they pass on `main`, the workflow deploys the `WinterRescue` stack and publishes the site to Amplify. You can also run it manually from **Actions → CI/CD → Run workflow**. Other branches only run the checks.

Before the first deployment, bootstrap the target AWS account and region for CDK and configure a [GitHub OIDC deployment role](https://docs.github.com/en/actions/how-tos/secure-your-work/security-harden-deployments/oidc-in-aws). Restrict the role's trust to this repository's `refs/heads/main` subject and audience `sts.amazonaws.com`. Use the exact subject format for the repository, including owner and repository IDs if immutable subjects are enabled. Allow the role to assume the CDK bootstrap roles and to call `amplify:CreateDeployment`, `amplify:StartDeployment` and `amplify:GetJob` for the site.

Configure **Settings → Secrets and variables → Actions → Repository secrets** as follows.

| Secret | Purpose |
|---|---|
| `AWS_ROLE_ARN` | ARN of the deployment role. This is the only deployment secret outside `.env.example`. |
| `AWS_REGION` | Region for CDK and Amplify. |
| `BEDROCK_MODEL_ID`, `TRANSCRIBE_LANGUAGE`, `LOCATION_ROUTES` | Lambda configuration. Empty values use the CDK defaults. |
| `WR_SENDER_EMAIL`, `WR_FORECAST_ENDPOINT` | Optional SES sender and existing SageMaker endpoint. |

CDK creates the S3 bucket, SNS topic and Cognito resources. The deployment uses stack references and outputs for `S3_BUCKET`, `SNS_TOPIC_ARN`, `COGNITO_USER_POOL_ID` and `COGNITO_CLIENT_ID`. Those four settings in `.env.example` are for local use. Only the region, API and WebSocket URLs, and public Cognito IDs go into the site's `config.json`.

### Manual deployment

Deployments use your AWS account and may incur charges. Demo account creation and forecast training are manual steps.

```sh
cd infra && npm ci && cd ..
npm run deploy:infra        # CDK stack, writes .local/stack-outputs.json
npm run accounts            # demo staff accounts → .local/demo-accounts.txt
npm run forecast:train      # optional: SageMaker training job + serverless endpoint (~10 min)
npm run deploy:infra -- -c forecastEndpoint=winterrescue-forecast
npm run deploy:web          # build and publish the site to Amplify
```

The stack: S3 (private, encrypted, 30-day media expiry), two DynamoDB tables (on-demand, point-in-time recovery), Cognito pool with groups and a team attribute, HTTP and WebSocket APIs with throttling, five Lambda functions (Node 22, arm64, JSON logs into `/winterrescue/app`), an EventBridge bus with archive and rules, the 10-minute schedule, an SQS queue with dead-letter queue, the Step Functions transcription workflow, Amplify Hosting, SNS, an optional SES identity, a CloudWatch metric filter and alarm, a SageMaker execution role, and a least-privilege IAM policy for running the server locally.

**Run locally against AWS.** Each adapter in `server/aws.js` switches on with environment variables (put them in `.env`); unset or failing adapters fall back to local behaviour with a structured warning.

| Variable | Turns on |
|---|---|
| `AWS_REGION` | Region for every client (credentials from the standard SDK chain) |
| `BEDROCK_MODEL_ID` | Bedrock triage (text + photo) and briefings |
| `S3_BUCKET` | Media and report archive; also **Transcribe** (`TRANSCRIBE=off` disables) |
| `TRANSCRIBE_LANGUAGE` | Defaults to `en-US`; `en-IN` or `hi-IN` for India |
| `STATE_TABLE` | DynamoDB instead of `.local/state.json` (shares data with the deployed site) |
| `EVENT_BUS_NAME` | Publish events to EventBridge (otherwise straight to SNS) |
| `SNS_TOPIC_ARN` | Direct SNS publishing when EventBridge is off |
| `SES_FROM`, `SES_TO` | Email notifications (identities must be verified) |
| `INTAKE_QUEUE_URL` | Send voice notes through SQS → Step Functions instead of transcribing in process |
| `LOCATION_ROUTES=on` | Amazon Location road travel times |
| `FORECAST_ENDPOINT` | SageMaker demand forecast |
| `COGNITO_USER_POOL_ID`, `COGNITO_CLIENT_ID` | Real sign-in; the role switch disappears |
| `WEATHER_TICK_MS` | Weather refresh interval, default 600000; 0 turns it off |

### The 18 services from the brief

| Service | Use |
|---|---|
| Amplify | Hosts the site (manual deployments from `npm run deploy:web`) |
| Cognito | Staff sign-in; groups → roles; `custom:team` binds field teams |
| API Gateway | HTTP API (REST) and WebSocket API (live updates), both throttled |
| Lambda | `api`, `ws`, `weather`, `intake`, `transcript` |
| DynamoDB | State as items with version-checked transactions; connection ids with TTL |
| S3 | Photos, recordings, transcripts, reports, forecast data and model |
| Bedrock | Multimodal triage with rationale; situation briefings |
| Transcribe | Voice notes, run by the Step Functions workflow |
| EventBridge | App event bus (→ SNS, audit log, archive, forecast trigger) and the 10-minute schedule |
| SQS | Intake queue for voice notes, with a dead-letter queue |
| Step Functions | Transcription workflow: start → poll → apply transcript and re-triage, or record the failure |
| Location Service | Road distance and drive time matrix (teams × areas) |
| SNS | Notification topic fed by EventBridge; alarm target |
| SES | Email notifications; built but off unless `SES_FROM`/`SES_TO` (or `-c senderEmail`) are set |
| SageMaker AI | XGBoost demand forecast: training job and serverless endpoint |
| CloudWatch | JSON logs from every Lambda and the local server, warning metric and alarm, event audit log |
| IAM | Per-function least-privilege roles, SageMaker role, policy for local use |
| CDK | `infra/app.mjs` defines all of it |

## Verification

- `npm test`: tracking-code privacy, field teams limited to their own assignments, no lost updates under concurrent requests, retry on version conflicts, road-time matching, plus matching, validation (including image and audio types), manual overrides, double-booking and double-resolution guards, vulnerability ranking, weather alerts, the optimizer's ordering and atomic approval, unmatched reasons, and report and briefing content.
- `npm run smoke`: uses installed Google Chrome on port 5184 with a temporary store. Covers desktop and 390 px layouts with no horizontal scroll, cross-tab intake → assign → resolve, Auto-plan approval, briefing generation, public reporter intake and status, field-team resolution, role enforcement, and persistence across a restart. Screenshots go to `.local/`.
- `npm run build`: frontend bundle. `npm run infra:synth`: CloudFormation template.

## Boundaries

Built for exercises, not live incidents. The incidents, teams and the forecast's training labels are simulated. Before a real trial: a privacy review of voice and photo handling (media expires after 30 days), WAF in front of the APIs, staff password rotation and MFA, and forecast training on real case history. Live browser captions use the browser's own speech service, which may send audio to its vendor.

Original code is MIT licensed. UI uses Lucide icons, DM Sans and Leaflet. Map data © OpenStreetMap contributors. Weather data by Open-Meteo.com (CC BY 4.0). ChatGPT, Codex and Claude assisted with planning, implementation and testing.
