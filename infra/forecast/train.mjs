// Train and deploy the WinterRescue demand forecast on Amazon SageMaker.
//
//   node infra/forecast/train.mjs        (needs the stack deployed; ~10 min; well under $1)
//
// Features: real daily weather for each Pune zone, winters 2019–2025, from the
// Open-Meteo historical archive. Labels: SIMULATED request counts drawn from a
// documented formula below, because no real incident history exists. Replace
// simulateDemand() with real case counts before relying on the forecast.
//
// Model: SageMaker built-in XGBoost (Poisson objective), served from a
// serverless endpoint (no cost while idle).
import { setTimeout as sleep } from "node:timers/promises";
import fs from "node:fs";
import {
  SageMakerClient,
  CreateTrainingJobCommand,
  DescribeTrainingJobCommand,
  CreateModelCommand,
  CreateEndpointConfigCommand,
  CreateEndpointCommand,
  UpdateEndpointCommand,
  DescribeEndpointCommand,
} from "@aws-sdk/client-sagemaker";
import { S3Client, PutObjectCommand } from "@aws-sdk/client-s3";
import { zones } from "../../src/model.js";

const region = process.env.AWS_REGION || "ap-southeast-2";
const outputs = JSON.parse(fs.readFileSync(new URL("../../.local/stack-outputs.json", import.meta.url))).WinterRescue;
const bucket = outputs.S3Bucket;
const role = outputs.SageMakerRoleArn;
const endpointName = "winterrescue-forecast";
const instance = process.env.TRAINING_INSTANCE || "ml.g5.xlarge"; // this account's only training quota
// SageMaker built-in XGBoost 1.7 image (ap-southeast-2 registry account).
const image = `783357654285.dkr.ecr.${region}.amazonaws.com/sagemaker-xgboost:1.7-1`;
const sm = new SageMakerClient({ region });
const s3 = new S3Client({ region });

// --- 1. Real historical weather (Nov–Feb winters) ---
// Fetched in batches of zones (one call per batch) to stay within API limits.
console.log(`Fetching historical weather for ${zones.length} zones from Open-Meteo…`);
const sites = [];
for (let i = 0; i < zones.length; i += 7) {
  const batch = zones.slice(i, i + 7);
  const url = new URL("https://archive-api.open-meteo.com/v1/archive");
  url.searchParams.set("latitude", batch.map((z) => z[1]).join(","));
  url.searchParams.set("longitude", batch.map((z) => z[2]).join(","));
  url.searchParams.set("start_date", "2019-11-01");
  url.searchParams.set("end_date", "2025-02-28");
  url.searchParams.set("daily", "temperature_2m_min,wind_speed_10m_max,precipitation_sum,weather_code");
  url.searchParams.set("timezone", "Asia/Kolkata");
  for (let attempt = 1; ; attempt++) {
    const res = await fetch(url);
    if (res.ok) {
      const data = await res.json();
      sites.push(...(Array.isArray(data) ? data : [data]));
      break;
    }
    if (attempt >= 4) throw Error("Open-Meteo archive " + res.status + " " + (await res.text()));
    await new Promise((r) => setTimeout(r, 15000 * attempt));
  }
}

// --- 2. Simulated demand (documented assumption, not observed data) ---
// Relative base demand per zone (informal settlements and transit hubs higher).
// Order follows src/model.js zones: Pune, Delhi, Lucknow, Jaipur, Chandigarh.
const base = [
  1.2, 0.6, 1.1, 1.3, 1.0, 0.8, 0.7,
  0.9, 1.4, 1.0, 0.9, 0.7, 1.0,
  0.8, 1.3, 0.7, 0.6, 1.1,
  1.0, 1.2, 0.7, 0.8, 0.6,
  1.0, 1.1, 0.9, 1.0,
];
if (base.length !== zones.length) throw Error("Set a base demand for every zone");
let seed = 42;
const rand = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
const poisson = (lambda) => {
  let k = 0,
    p = 1;
  const l = Math.exp(-lambda);
  do {
    k++;
    p *= rand();
  } while (p > l);
  return k - 1;
};
function simulateDemand(zone, tmin, wind, precip, fog, weekend) {
  const lambda =
    base[zone] *
    Math.exp(0.22 * Math.max(0, 15 - tmin)) *
    (1 + 0.04 * precip) *
    (1 + 0.012 * Math.max(0, wind - 10)) *
    (fog ? 1.4 : 1) *
    (weekend ? 0.9 : 1);
  return poisson(lambda);
}

// Feature order must match server/core.js updateForecast():
// zone, low °C, max wind km/h, precipitation mm, fog 0/1, weekend 0/1, month
const rows = [];
sites.forEach((site, zone) => {
  const d = site.daily;
  d.time.forEach((day, i) => {
    const month = Number(day.slice(5, 7));
    if (![11, 12, 1, 2].includes(month)) return;
    const tmin = d.temperature_2m_min[i],
      wind = d.wind_speed_10m_max[i],
      precip = d.precipitation_sum[i] ?? 0,
      code = d.weather_code[i];
    if (tmin == null || wind == null) return;
    const fog = code === 45 || code === 48 ? 1 : 0;
    const weekend = [0, 6].includes(new Date(day + "T12:00:00Z").getUTCDay()) ? 1 : 0;
    const label = simulateDemand(zone, tmin, wind, precip, fog, weekend);
    rows.push([label, zone, tmin, wind, precip, fog, weekend, month]);
  });
});
for (let i = rows.length - 1; i > 0; i--) {
  const j = Math.floor(rand() * (i + 1));
  [rows[i], rows[j]] = [rows[j], rows[i]];
}
const cut = Math.floor(rows.length * 0.85);
const csv = (list) => list.map((r) => r.join(",")).join("\n") + "\n";
const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
const prefix = `forecast/${stamp}`;
await s3.send(new PutObjectCommand({ Bucket: bucket, Key: `${prefix}/train/train.csv`, Body: csv(rows.slice(0, cut)), ContentType: "text/csv" }));
await s3.send(new PutObjectCommand({ Bucket: bucket, Key: `${prefix}/validation/validation.csv`, Body: csv(rows.slice(cut)), ContentType: "text/csv" }));
console.log(`Uploaded ${rows.length} rows (${sites.length} zones) to s3://${bucket}/${prefix}/`);

// --- 3. Training job ---
const jobName = `winterrescue-forecast-${stamp}`.slice(0, 63);
const channel = (name) => ({
  ChannelName: name,
  ContentType: "text/csv",
  DataSource: { S3DataSource: { S3DataType: "S3Prefix", S3Uri: `s3://${bucket}/${prefix}/${name}/`, S3DataDistributionType: "FullyReplicated" } },
});
await sm.send(
  new CreateTrainingJobCommand({
    TrainingJobName: jobName,
    RoleArn: role,
    AlgorithmSpecification: { TrainingImage: image, TrainingInputMode: "File" },
    HyperParameters: {
      objective: "count:poisson",
      num_round: "200",
      max_depth: "4",
      eta: "0.1",
      subsample: "0.9",
      eval_metric: "poisson-nloglik",
      early_stopping_rounds: "20",
    },
    InputDataConfig: [channel("train"), channel("validation")],
    OutputDataConfig: { S3OutputPath: `s3://${bucket}/forecast/models/` },
    ResourceConfig: { InstanceType: instance, InstanceCount: 1, VolumeSizeInGB: 5 },
    StoppingCondition: { MaxRuntimeInSeconds: 900 },
    Tags: [{ Key: "app", Value: "winterrescue" }],
  }),
);
console.log("Training job started:", jobName, "on", instance);
let job;
do {
  await sleep(20000);
  job = await sm.send(new DescribeTrainingJobCommand({ TrainingJobName: jobName }));
  console.log(" ", job.TrainingJobStatus, job.SecondaryStatus);
} while (["InProgress", "Stopping"].includes(job.TrainingJobStatus));
if (job.TrainingJobStatus !== "Completed") throw Error("Training failed: " + job.FailureReason);
const metrics = (job.FinalMetricDataList || []).map((m) => `${m.MetricName}=${m.Value.toFixed(4)}`).join(" ");
console.log("Trained.", metrics, "· billable seconds:", job.BillableTimeInSeconds);

// --- 4. Serverless endpoint ---
const modelName = `winterrescue-forecast-${stamp}`.slice(0, 63);
await sm.send(
  new CreateModelCommand({
    ModelName: modelName,
    ExecutionRoleArn: role,
    PrimaryContainer: { Image: image, ModelDataUrl: job.ModelArtifacts.S3ModelArtifacts },
  }),
);
const configName = modelName;
await sm.send(
  new CreateEndpointConfigCommand({
    EndpointConfigName: configName,
    ProductionVariants: [
      { VariantName: "main", ModelName: modelName, ServerlessConfig: { MemorySizeInMB: 2048, MaxConcurrency: 2 } },
    ],
  }),
);
const exists = await sm.send(new DescribeEndpointCommand({ EndpointName: endpointName })).catch(() => null);
await sm.send(
  exists
    ? new UpdateEndpointCommand({ EndpointName: endpointName, EndpointConfigName: configName })
    : new CreateEndpointCommand({ EndpointName: endpointName, EndpointConfigName: configName }),
);
console.log((exists ? "Updating" : "Creating") + " serverless endpoint", endpointName);
let ep;
do {
  await sleep(20000);
  ep = await sm.send(new DescribeEndpointCommand({ EndpointName: endpointName }));
  console.log(" ", ep.EndpointStatus);
} while (["Creating", "Updating", "SystemUpdating"].includes(ep.EndpointStatus));
if (ep.EndpointStatus !== "InService") throw Error("Endpoint failed: " + ep.FailureReason);
console.log("Endpoint in service:", endpointName);
