// Build the frontend and publish it to Amplify Hosting (manual deployment, no Git
// connection needed). config.json tells the browser where the API, WebSocket and
// Cognito pool are.   node infra/deploy-web.mjs
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";
import {
  AmplifyClient,
  CreateDeploymentCommand,
  StartDeploymentCommand,
  GetJobCommand,
} from "@aws-sdk/client-amplify";

const root = fileURLToPath(new URL("..", import.meta.url));
const region = process.env.AWS_REGION || "ap-southeast-2";
const o = JSON.parse(fs.readFileSync(root + ".local/stack-outputs.json")).WinterRescue;

execFileSync("npx", ["vite", "build"], { cwd: root, stdio: "inherit" });
fs.writeFileSync(
  root + "dist/config.json",
  JSON.stringify({ region, apiUrl: o.ApiUrl, wsUrl: o.WebSocketUrl, userPoolId: o.UserPoolId, clientId: o.UserPoolClientId }, null, 2),
);
fs.rmSync(root + ".local/site.zip", { force: true });
execFileSync("zip", ["-q", "-r", root + ".local/site.zip", "."], { cwd: root + "dist" });

const amplify = new AmplifyClient({ region });
const { jobId, zipUploadUrl } = await amplify.send(new CreateDeploymentCommand({ appId: o.AmplifyAppId, branchName: "main" }));
const upload = await fetch(zipUploadUrl, { method: "PUT", body: fs.readFileSync(root + ".local/site.zip") });
if (!upload.ok) throw Error("Upload failed: " + upload.status);
await amplify.send(new StartDeploymentCommand({ appId: o.AmplifyAppId, branchName: "main", jobId }));
let status;
do {
  await sleep(4000);
  status = (await amplify.send(new GetJobCommand({ appId: o.AmplifyAppId, branchName: "main", jobId }))).job.summary.status;
  console.log("Amplify deployment:", status);
} while (["PENDING", "PROVISIONING", "RUNNING"].includes(status));
if (status !== "SUCCEED") throw Error("Deployment " + status);
console.log("Live at", o.SiteUrl);
