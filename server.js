// Local server: Vite for the frontend, the shared API core, and server-sent
// events for live updates. On AWS the same core runs in Lambda (lambda/).
import http from "node:http";
import { createServer } from "vite";
import * as aws from "./server/aws.js";
import { createCore } from "./server/core.js";
import { fileStore, dynamoStore } from "./server/store.js";

const file = process.env.SMOKE_TEST
  ? ".local/smoke-" + Number(process.env.SMOKE_TEST) + ".json"
  : ".local/state.json";
const store = process.env.STATE_TABLE ? dynamoStore(process.env.STATE_TABLE) : fileStore(file);

const clients = new Set();
const core = createCore({
  store,
  publish: async () => {
    for (const c of clients) c.write("data: refresh\n\n");
  },
});

// Browser configuration: Cognito sign-in appears when the pool is configured.
const config = () => ({
  region: process.env.AWS_REGION,
  userPoolId: aws.enabled.cognito ? process.env.COGNITO_USER_POOL_ID : undefined,
  clientId: aws.enabled.cognito ? process.env.COGNITO_CLIENT_ID : undefined,
});

const vite = await createServer({
  server: {
    middlewareMode: true,
    hmr: false,
    ws: false,
    fs: {
      deny: [".local/**", ".dhoop-backup/**", "**/.env*", "**/.git/**", "**/*.pem", "**/*.key", "infra/**", "lambda/**", "server/**"],
    },
  },
});

const server = http.createServer(async (req, res) => {
  if (req.url === "/config.json") {
    res.setHeader("Content-Type", "application/json");
    return res.end(JSON.stringify(config()));
  }
  if (!req.url.startsWith("/api/")) return vite.middlewares(req, res);
  if (req.url === "/api/events") {
    res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-store" });
    res.write("data: refresh\n\n");
    clients.add(res);
    res.on("close", () => clients.delete(res));
    return;
  }
  let body = "";
  if (req.method === "POST") {
    req.setEncoding("utf8");
    for await (const chunk of req) {
      body += chunk;
      if (body.length > 4500000) break;
    }
  }
  const out = await core.handle({ method: req.method, path: req.url.split("?")[0], headers: req.headers, body });
  res.writeHead(out.status, { "Content-Type": "application/json", "Cache-Control": "no-store" });
  res.end(JSON.stringify(out.json));
});

// Live weather every 10 minutes (Lambda uses an EventBridge schedule instead).
// WEATHER_TICK_MS=0 (used by tests) turns it off.
const tick = Number(process.env.WEATHER_TICK_MS ?? (process.env.SMOKE_TEST ? 0 : 600000));
const refresh = () => core.refreshWeather().catch((e) => aws.logEvent("warn", "Weather refresh failed", { error: e.message }));
if (tick) {
  refresh();
  setInterval(refresh, tick).unref();
}

server.listen(process.env.SMOKE_TEST ? 5184 : 5173, "127.0.0.1", () => {
  console.log("WinterRescue http://127.0.0.1:" + server.address().port);
  aws.logEvent("info", "AWS adapters", aws.enabled);
});
