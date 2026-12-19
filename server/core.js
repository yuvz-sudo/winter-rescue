// The WinterRescue API, independent of where it runs. server.js (local Node)
// and lambda/*.js (AWS Lambda behind API Gateway) both call handle().
import crypto from "node:crypto";
import * as aws from "./aws.js";
import { identify } from "./auth.js";
import { fetchWeather } from "./weather.js";
import { Conflict } from "./store.js";
import {
  seed,
  change,
  createRequest,
  suggest,
  needs,
  priorities,
  zones,
  weatherTick,
  setWeather,
  weatherAt,
  situationReport,
  localBriefing,
  event,
  cities,
  cityOf,
  scope,
} from "../src/model.js";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const fail = (message, status = 400) => {
  throw Object.assign(Error(message), { status });
};

/**
 * @param store   fileStore or dynamoStore (server/store.js)
 * @param publish called after every saved change (SSE locally, WebSocket on AWS)
 * @param inline  true on Lambda: finish post-submit work before responding,
 *                because a Lambda is frozen once it returns
 */
export function createCore({ store, publish = async () => {}, inline = false }) {
  // Serialise commits within one process (the file store has no version check);
  // across Lambda instances the DynamoDB version condition does the same job.
  let queue = Promise.resolve();
  function commit(mutate) {
    const run = queue.then(() => attemptCommit(mutate));
    queue = run.catch(() => {});
    return run;
  }
  async function attemptCommit(mutate) {
    for (let attempt = 1; ; attempt++) {
      const prev = await store.load();
      const next = structuredClone(prev);
      const result = await mutate(next);
      try {
        await store.save(next, prev);
      } catch (e) {
        if (e instanceof Conflict && attempt < 8) {
          await sleep(20 + Math.random() * 60 * attempt);
          continue;
        }
        throw e;
      }
      const fresh = next.events.filter((e) => e.seq > (prev.seq || 0)).reverse();
      for (const e of fresh) aws.logEvent("info", e.message, { kind: e.kind, seq: e.seq, request: e.id });
      await Promise.all([
        publish().catch((e) => aws.logEvent("warn", "Live update failed", { error: e.name })),
        ...fresh.map((e) => aws.notify(e, e.zone != null ? zones[e.zone][0] + ", " + cities[cityOf(e.zone)][0] : undefined)),
      ]);
      return result;
    }
  }
  const background = (job, label) => {
    const p = job.catch((e) => aws.logEvent("warn", label + " failed", { error: e.message }));
    return inline ? p : undefined;
  };

  async function analyze(r) {
    const text = [r.title, r.description, r.transcript].join(" ").slice(0, 2500);
    const ai = await aws.classify(text, r.image, needs, priorities);
    if (ai) return ai;
    const local = suggest(text);
    if (r.image) local.rationale += ". Photo attached for coordinator review (image analysis needs Bedrock).";
    return local;
  }

  // After a request is saved: archive media in S3, then transcribe voice notes,
  // either through SQS → Step Functions (AWS) or in this process (local).
  async function afterIntake(id, image, audio) {
    if (!image && !audio) return;
    const [imageUri, audioUri] = await Promise.all([
      image && aws.storeMedia(id, image, "images"),
      audio && aws.storeMedia(id, audio, "recordings"),
    ]);
    const queued = audioUri && aws.enabled.transcribe && aws.enabled.queue && (await aws.enqueueTranscription(id, audioUri));
    await commit((s) => {
      const r = s.requests.find((r) => r.id === id);
      if (!r) return;
      if (imageUri || audioUri) r.s3 = { image: imageUri || undefined, audio: audioUri || undefined };
      if (audio && aws.enabled.transcribe) {
        if (!audioUri) r.transcriptStatus = "Recording could not be stored";
        else if (aws.enabled.queue && !queued) r.transcriptStatus = "Transcription unavailable";
      }
    });
    if (!audioUri || !aws.enabled.transcribe || aws.enabled.queue) return;
    await applyTranscript(id, await aws.transcribe(id, audioUri));
  }

  // Store a finished transcript and re-triage the request if nobody has reviewed it yet.
  async function applyTranscript(id, text) {
    const current = (await store.load()).requests.find((r) => r.id === id);
    if (!current) return;
    let analysis = null;
    if (text && current.status === "Pending") {
      const image = current.image || (current.s3?.image && (await aws.readDataUrl(current.s3.image)));
      analysis = await analyze({ ...current, image, transcript: text });
    }
    await commit((s) => {
      const r = s.requests.find((r) => r.id === id);
      if (!r) return;
      r.transcriptStatus = text ? undefined : "Transcription failed";
      if (!text) return;
      Object.assign(r, { transcript: text, transcriptSource: "Amazon Transcribe" });
      if (analysis && r.status === "Pending") Object.assign(r, analysis);
      event(s, {
        kind: "updated",
        id,
        zone: r.zone,
        message: `#${id} ${r.title} voice note transcribed · now ${r.priority} ${r.need}`,
      });
    });
  }

  // SageMaker demand forecast from the weather the app is using (scenario applied).
  async function updateForecast() {
    if (!aws.enabled.forecast) return;
    const s0 = await store.load();
    const now = new Date(Date.now() + 5.5 * 3600000); // IST calendar
    const rows = zones.map((_, i) => {
      const w = weatherAt(s0, i);
      return [
        i,
        w.low,
        w.windMax ?? w.wind,
        w.precip ?? 0,
        w.code === 45 || w.code === 48 ? 1 : 0,
        [0, 6].includes(now.getUTCDay()) ? 1 : 0,
        now.getUTCMonth() + 1,
      ];
    });
    const values = await aws.forecast(rows);
    if (!values) return;
    await commit((s) => {
      s.forecast = {
        at: Date.now(),
        source: "SageMaker model trained on simulated incident history",
        zones: values.map((v) => Math.round(v * 10) / 10),
        coldWave: !!s.scenario?.coldWave,
      };
    });
  }

  // Scheduled every 10 minutes: live weather (or simulated drift), road travel
  // times from Amazon Location (refreshed weekly), then the demand forecast.
  async function refreshWeather() {
    let live = null;
    try {
      live = await fetchWeather();
    } catch (e) {
      aws.logEvent("warn", "Live weather unavailable, using simulated drift", { error: e.message });
    }
    const s0 = await store.load();
    // Refresh weekly, or at once when teams or zones were added.
    const stale =
      !s0.travel || Date.now() - s0.travel.at > 7 * 86400000 || s0.travel.km.length !== s0.teams.length || s0.travel.km[0]?.length !== zones.length;
    const travel =
      aws.enabled.location && stale
        ? await aws.travelMatrix(s0.teams, zones)
        : null;
    await commit((s) => {
      if (live) setWeather(s, live);
      else weatherTick(s);
      if (travel) s.travel = travel;
    });
    await updateForecast();
  }

  const publicView = (r) => ({
    id: r.id,
    title: r.title,
    zone: r.zone,
    need: r.need,
    status: r.status,
    created: r.created,
    team: r.team,
  });
  const strip = ({ image, audio, token, ...r }) => ({
    ...r,
    attached: { image: !!(image || r.s3?.image), audio: !!(audio || r.s3?.audio) },
  });
  const services = () => ({ ...aws.enabled, auth: aws.enabled.cognito ? "cognito" : "demo" });
  // "1050-ab12cd34,1051-..." → [[1050, "ab12cd34"], ...]
  const tracked = (header = "") =>
    String(header)
      .split(",")
      .slice(0, 50)
      .map((c) => /^(\d{1,9})-([a-f0-9]{8})$/.exec(c.trim()))
      .filter(Boolean)
      .map((m) => [Number(m[1]), m[2]]);

  async function route(method, path, headers, body, who) {
    if (method === "GET" && path === "/api/state") {
      const state = await store.load();
      if (who.role === "public") {
        const codes = tracked(headers["x-track"]);
        return {
          requests: state.requests
            .filter((r) => codes.some(([id, t]) => r.id === id && r.token === t))
            .map(publicView),
          teams: state.teams.map(({ id, name, need, city }) => ({ id, name, need, city })),
          weather: state.weather,
          events: [],
          seq: state.seq,
          services: services(),
          me: who,
        };
      }
      const { version, ...rest } = state;
      return { ...rest, requests: state.requests.map(strip), services: services(), me: who };
    }
    if (method === "GET" && path.startsWith("/api/media/")) {
      if (who.role === "public") fail("Not permitted for this role", 403);
      const r = (await store.load()).requests.find((r) => r.id === Number(path.split("/").pop()));
      if (!r) return null;
      return {
        image: r.image || (await aws.signedUrl(r.s3?.image)),
        audio: r.audio || (await aws.signedUrl(r.s3?.audio)),
      };
    }
    if (method !== "POST" || !/^application\/json/.test(headers["content-type"] || "")) fail("Expected JSON");
    if (body.length > 4500000) fail("Attachments too large", 413);
    let input;
    try {
      input = JSON.parse(body || "{}");
    } catch {
      fail("Invalid JSON");
    }
    if (path === "/api/request") {
      // Validate first so bad input never costs an inference.
      createRequest(seed(), input, {});
      const analysis = await analyze(input);
      const token = crypto.randomBytes(4).toString("hex");
      const keepInline = store.kind === "file";
      const r = await commit((s) => {
        const r = createRequest(s, input, analysis);
        r.token = token;
        if (!keepInline) {
          delete r.image;
          delete r.audio;
        }
        if (input.audio && aws.enabled.transcribe) r.transcriptStatus = "Transcribing";
        return { id: r.id, priority: r.priority, need: r.need };
      });
      await background(afterIntake(r.id, input.image, input.audio), "Media processing");
      return { ...r, code: r.id + "-" + token };
    }
    if (path === "/api/change") {
      if (who.role === "public") fail("Not permitted for this role", 403);
      if (who.role === "responder") {
        if (input.action !== "resolve") fail("Field teams can only mark their requests resolved", 403);
        if (who.team != null) {
          const r = (await store.load()).requests.find((r) => r.id === input.id);
          if (r && r.team !== who.team) fail("This request is assigned to another team", 403);
        }
      }
      if (input.action === "scenario" && who.role !== "coordinator") fail("Not permitted for this role", 403);
      await commit((s) => change(s, input));
      // On AWS an EventBridge rule recomputes the forecast; locally do it here.
      if (input.action === "scenario" && !aws.enabled.eventbridge) await background(updateForecast(), "Forecast");
      return {};
    }
    if (path === "/api/briefing") {
      if (who.role !== "coordinator") fail("Not permitted for this role", 403);
      // Per region ({city: 0..n}) or across all regions (city absent/null).
      const city = input.city ?? null;
      if (city !== null && !(Number.isInteger(city) && cities[city])) fail("Unknown region");
      const state = scope(await store.load(), city ?? undefined);
      const report = situationReport(state);
      const ai = await aws.briefing(report);
      const at = Date.now();
      const text = ai || localBriefing(state);
      const key = city === null ? "all" : String(city);
      const s3 = await aws.store(
        "reports/situation-" + (city === null ? "all" : cities[city][0].toLowerCase()) + "-" + new Date(at).toISOString().replaceAll(":", "-") + ".txt",
        text + "\n\n" + report,
        "text/plain; charset=utf-8",
      );
      await commit((s) => {
        s.briefings = { ...s.briefings, [key]: { at, text, source: ai ? "Amazon Bedrock" : "Rule-based summary", s3, city } };
      });
      return {};
    }
    fail("Invalid operation", 404);
  }

  /** @returns {Promise<{status:number, json:any}>} */
  async function handle({ method, path, headers = {}, body = "" }) {
    const h = Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v]));
    try {
      const who = await identify(h);
      return { status: 200, json: await route(method, path, h, body, who) };
    } catch (e) {
      if (!e.status && e.name !== "Error") aws.logEvent("error", "Request failed", { path, error: e.name, detail: e.message });
      return { status: e.status || 400, json: { error: e.status || e.name === "Error" ? e.message : "Could not save changes" } };
    }
  }

  return { handle, commit, refreshWeather, updateForecast, applyTranscript, load: () => store.load() };
}
