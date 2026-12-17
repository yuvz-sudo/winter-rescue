export const region = "Pune";
// Real Pune localities: [name, lat, lng]. Incidents and teams are fictional.
export const zones = [
  ["Shivajinagar", 18.5308, 73.8475],
  ["Kothrud", 18.5074, 73.8077],
  ["Hadapsar", 18.5089, 73.926],
  ["Yerawada", 18.5523, 73.8865],
  ["Pimpri-Chinchwad", 18.6298, 73.7997],
  ["Katraj", 18.4575, 73.8677],
  ["Hinjewadi", 18.5913, 73.7389],
];
export const levels = ["Severe", "Elevated", "Normal"];
export const COLD_WAVE_DROP = 6;
const round1 = (n) => Math.round(n * 10) / 10;
export function km([lat1, lng1], [lat2, lng2]) {
  const r = Math.PI / 180,
    a =
      Math.sin(((lat2 - lat1) * r) / 2) ** 2 +
      Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.sin(((lng2 - lng1) * r) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(a));
}
// WMO weather codes (as used by Open-Meteo) → label and outdoor exposure 0–1.
export function condition(code) {
  if (code >= 95) return ["Thunderstorm", 0.9];
  if (code >= 80) return ["Rain showers", 0.6];
  if (code >= 61) return ["Rain", 0.6];
  if (code >= 51) return ["Drizzle", 0.4];
  if (code >= 45) return ["Fog", 0.55];
  if (code >= 3) return ["Overcast", 0.15];
  if (code >= 1) return ["Partly cloudy", 0.1];
  return ["Clear", 0.05];
}
export function describeWeather({ temp, low, wind, code, humidity = 60 }, source = "Simulated") {
  const [label, exposure] = condition(code);
  return {
    temp: Math.round(temp),
    low: Math.round(low),
    wind: Math.round(wind),
    code,
    humidity: Math.round(humidity),
    condition: label,
    exposure,
    source,
    at: Date.now(),
  };
}
// Typical December evening in Pune; used until the live feed answers or when offline.
export const seedWeather = () =>
  [
    [19, 11, 6, 0],
    [18, 10, 7, 1],
    [20, 12, 9, 2],
    [19, 11, 6, 45],
    [17, 9, 8, 0],
    [18, 10, 5, 0],
    [17, 9, 7, 45],
  ].map(([temp, low, wind, code]) => describeWeather({ temp, low, wind, code }));
// Weather as the app should use it: live readings with any demo scenario applied.
export function weatherAt(state, zone) {
  const w = state.weather[zone];
  if (!state.scenario?.coldWave) return w;
  return {
    ...w,
    temp: w.temp - COLD_WAVE_DROP,
    low: w.low - COLD_WAVE_DROP,
    condition: w.condition + " · cold wave scenario",
  };
}
// Replace weather (live feed or simulated drift) and raise alerts on level rises.
export function setWeather(state, next) {
  const before = vulnerability(state);
  state.weather = next;
  alertRises(state, before);
}
function alertRises(state, before) {
  for (const v of vulnerability(state)) {
    const old = before.find((b) => b.zone === v.zone);
    if (levels.indexOf(v.level) < levels.indexOf(old.level))
      event(state, {
        kind: "alert",
        zone: v.zone,
        message: v.name + " vulnerability rose to " + v.level + " (" + (v.reasons[0] || "conditions worsened") + ")",
      });
  }
}
// Offline fallback: small random drift around the current readings.
export function weatherTick(state, rand = Math.random) {
  setWeather(
    state,
    state.weather.map((w) => {
      const d = (rand() - 0.5) * 1.2;
      return describeWeather(
        {
          temp: Math.max(4, Math.min(34, w.temp + d)),
          low: Math.max(2, Math.min(24, w.low + d)),
          wind: Math.max(0, Math.min(45, w.wind + (rand() - 0.5) * 4)),
          code: rand() < 0.1 ? [0, 1, 3, 45, 51][Math.floor(rand() * 5)] : w.code,
          humidity: w.humidity,
        },
        "Simulated",
      );
    }),
  );
}
export function setScenario(state, coldWave) {
  const before = vulnerability(state);
  state.scenario = { coldWave: !!coldWave, at: Date.now() };
  event(state, {
    kind: "alert",
    scenario: !!coldWave,
    message: coldWave
      ? `Cold wave scenario started: temperatures ${COLD_WAVE_DROP}°C below the live feed`
      : "Cold wave scenario ended: back to live weather",
  });
  alertRises(state, before);
}
// Explainable 0–100 risk per zone: tonight's cold, exposure (fog/rain/wind),
// open demand and distance to the nearest shelter with space.
export function vulnerability(state) {
  return zones
    .map(([name], zone) => {
      const w = weatherAt(state, zone),
        open = state.requests.filter((r) => r.zone === zone && r.status !== "Resolved"),
        shelter = matches(state, zone, "Shelter", 1)[0],
        cold = Math.min(40, Math.max(0, (16 - w.low) * 4)),
        exposure = Math.min(20, w.exposure * 16 + Math.max(0, w.wind - 15) * 0.4),
        demand = Math.min(25, open.reduce((s, r) => s + [8, 5, 3, 1][priorities.indexOf(r.priority)], 0)),
        gap = !shelter ? 15 : shelter.distance > 8 ? 12 : shelter.distance > 4 ? 6 : 0,
        score = Math.round(cold + exposure + demand + gap),
        reasons = [];
      if (cold >= 16) reasons.push("low of " + w.low + "°C in the next 24 h");
      if (exposure >= 8) reasons.push(w.condition.split(" · ")[0].toLowerCase() + (w.wind > 15 ? ", " + w.wind + " km/h wind" : ""));
      if (demand >= 8) reasons.push(open.length + (open.length === 1 ? " open request" : " open requests"));
      if (gap)
        reasons.push(shelter ? "nearest shelter with space " + shelter.distance.toFixed(1) + " km" : "no shelter space available");
      return {
        zone,
        name,
        score,
        level: score >= 60 ? "Severe" : score >= 40 ? "Elevated" : "Normal",
        reasons,
        weather: w,
        open: open.length,
      };
    })
    .sort((a, b) => b.score - a.score);
}
// Greedy optimiser: most urgent first, then most vulnerable zone, then oldest;
// each pending request gets the nearest free team that can cover it on its own.
export function plan(state) {
  const risk = Object.fromEntries(vulnerability(state).map((v) => [v.zone, v.score]));
  const used = new Set(),
    proposals = [],
    unmatched = [];
  const pending = state.requests
    .filter((r) => r.status === "Pending")
    .sort(
      (a, b) =>
        priorities.indexOf(a.priority) - priorities.indexOf(b.priority) ||
        risk[b.zone] - risk[a.zone] ||
        a.created - b.created,
    );
  for (const r of pending) {
    const team = matches(state, r.zone, r.need, r.quantity).find((t) => !used.has(t.id));
    if (team) {
      used.add(team.id);
      proposals.push({ id: r.id, team: team.id, distance: round1(team.distance), minutes: team.minutes });
    } else
      unmatched.push({
        id: r.id,
        reason: state.teams.some((t) => t.need === r.need && t.capacity >= r.quantity)
          ? "All " + r.need.toLowerCase() + " teams that can cover it are busy"
          : "No " + r.need.toLowerCase() + " team has capacity for " + r.quantity,
      });
  }
  return { proposals, unmatched };
}
export const needs = ["Rescue", "Shelter", "Medical", "Supplies", "Transport"];
export const priorities = ["Critical", "High", "Medium", "Low"];
export const statuses = ["Pending", "Assigned", "Resolved"];
export function suggest(text) {
  const lower = text.toLowerCase(),
    hits = new Set();
  const has = (r) => {
    const m = lower.match(r);
    if (m) hits.add(m[0]);
    return !!m;
  };
  const need = has(/injur|medic|unconscious|ambulance|hypotherm|shiver|breath/)
    ? "Medical"
    : has(/trapped|stranded|rescue|accident|collapsed|fallen/)
      ? "Rescue"
      : has(/shelter|homeless|footpath|sleeping outside|heat|housing/)
        ? "Shelter"
        : has(/transport|ride|pickup|vehicle/)
          ? "Transport"
          : "Supplies";
  return {
    need,
    priority: has(/unconscious|trapped|not breathing|breath|critical|hypotherm|collapsed/)
      ? "Critical"
      : has(/urgent|elderly|child|infant|baby|injur|stranded|no heat|sleeping outside|cold/)
        ? "High"
        : "Medium",
    source: "Keyword suggestion",
    rationale: hits.size ? "Matched keywords: " + [...hits].join(", ") : "No urgent keywords found",
  };
}
export function seed() {
  // Fictional teams at real Pune locations: [name, lat, lng, need, capacity]
  const teams = [
    ["Kothrud Rescue Unit", 18.5041, 73.8155, "Rescue", 12],
    ["Shivajinagar Night Shelter", 18.5295, 73.8522, "Shelter", 28],
    ["Central Medical Team", 18.5286, 73.874, "Medical", 6],
    ["Hadapsar Relief Depot", 18.5018, 73.9342, "Supplies", 80],
    ["Swargate Transport Unit", 18.5018, 73.8636, "Transport", 10],
    ["Pimpri Rescue Unit", 18.6186, 73.8037, "Rescue", 8],
    ["Yerawada Shelter", 18.5551, 73.8926, "Shelter", 18],
    ["Katraj Community Pantry", 18.4529, 73.8606, "Supplies", 50],
    ["Aundh Mobile Care Van", 18.559, 73.8078, "Medical", 5],
  ].map(([name, lat, lng, need, capacity], id) => ({ id, name, lat, lng, need, capacity, busy: null }));
  const requests = [
    ["Elderly man shivering on footpath", 0, "Medical", 0, 1, 3, "Found near the bus stop, confused and very cold. Possible hypothermia."],
    ["Bike accident in dense fog", 6, "Rescue", 0, 2, 8, "Two riders down on the IT park road, visibility very low."],
    ["Families sleeping outside", 3, "Shelter", 1, 6, 14, "Two families with young children sleeping in the open near the bridge."],
    ["Blankets for construction camp", 4, "Supplies", 1, 12, 22, "Labour camp of migrant workers needs twelve blanket kits tonight."],
    ["Transport to night shelter", 5, "Transport", 2, 3, 32, "Three people waiting at the bus depot need a ride to a shelter.", 4],
    ["Food packets for slum cluster", 2, "Supplies", 2, 8, 48, "Eight food packets requested for residents near the canal.", 3],
    ["Shelter for street children", 0, "Shelter", 1, 3, 70, "Three children moved to the night shelter.", 1, true],
    ["Fog collision on highway", 1, "Rescue", 1, 1, 95, "Driver assisted near the bypass.", 0, true],
    ["First aid kits for shelter", 5, "Supplies", 2, 4, 128, "Four kits delivered.", 7, true],
  ].map(([title, zone, need, p, quantity, age, description, team, done], i) => {
    if (team != null && !done) teams[team].busy = 1049 - i;
    return {
      id: 1049 - i,
      title,
      zone,
      need,
      priority: priorities[p],
      quantity,
      description,
      team,
      status: done ? "Resolved" : team != null ? "Assigned" : "Pending",
      created: Date.now() - age * 60000,
      assignedAt: team != null ? Date.now() - (age - 6) * 60000 : undefined,
      resolvedAt: done ? Date.now() - (age - 6 - Math.round(age / 3)) * 60000 : undefined,
      source: "Demo suggestion",
    };
  });
  return { region, teams, requests, events: [], seq: 0, weather: seedWeather(), scenario: { coldWave: false } };
}
// Road distance and drive time from Amazon Location when known, else straight-line km.
export function travel(state, team, zone) {
  const road = state.travel?.km?.[team.id]?.[zone];
  if (road != null) return { distance: road, minutes: state.travel.min[team.id][zone], road: true };
  const [, lat, lng] = zones[zone];
  return { distance: km([lat, lng], [team.lat, team.lng]), minutes: null, road: false };
}
// Nearest first: by drive time when road data exists, otherwise by distance.
export function matches(state, zone, need, quantity) {
  return state.teams
    .filter((t) => t.need === need && !t.busy && t.capacity >= quantity)
    .map((t) => ({ ...t, ...travel(state, t, zone) }))
    .sort((a, b) => (a.minutes ?? a.distance) - (b.minutes ?? b.distance) || a.distance - b.distance);
}
// The zone a team's base sits in (nearest zone centre), for area alerts.
export function homeZone(team) {
  return zones
    .map(([, lat, lng], i) => [km([lat, lng], [team.lat, team.lng]), i])
    .sort((a, b) => a[0] - b[0])[0][1];
}
function check(ok, message = "Invalid request") {
  if (!ok) throw Error(message);
}
export function createRequest(state, input, analysis) {
  const { title, zone, quantity, description = "", image, audio, transcript = "" } = input;
  check(
    typeof title === "string" &&
      title.trim() &&
      title.length <= 80 &&
      typeof description === "string" &&
      description.length <= 1200 &&
      typeof transcript === "string" &&
      transcript.length <= 2000,
  );
  check(
    Number.isInteger(zone) &&
      zones[zone] &&
      Number.isInteger(quantity) &&
      quantity > 0 &&
      quantity <= 500,
  );
  if (image)
    check(
      typeof image === "string" &&
        /^data:image\/(png|jpeg|webp);base64,[a-zA-Z0-9+/=]+$/.test(image),
      "Unsupported image",
    );
  if (audio)
    check(
      typeof audio === "string" &&
        /^data:audio\/(mpeg|wav|webm|mp4|ogg|x-m4a)(;codecs=[a-z0-9.]+)?;base64,[a-zA-Z0-9+/=]+$/.test(
          audio,
        ),
      "Unsupported recording",
    );
  const r = {
    id: state.requests[0].id + 1,
    title: title.trim(),
    zone,
    quantity,
    description,
    image,
    audio,
    transcript: transcript.trim(),
    transcriptSource: transcript.trim() ? "Browser speech recognition" : undefined,
    ...analysis,
    status: "Pending",
    created: Date.now(),
  };
  state.requests.unshift(r);
  log(state, r, "submitted", "submitted for review · " + r.priority + " " + r.need);
  return r;
}
export function event(state, e) {
  state.seq = (state.seq || 0) + 1;
  state.events.unshift({ at: Date.now(), seq: state.seq, ...e });
  state.events.length = Math.min(100, state.events.length);
}
function log(state, r, kind, action) {
  event(state, { kind, id: r.id, zone: r.zone, message: "#" + r.id + " " + r.title + " " + action });
}
export function change(state, { id, action, need, priority, team, items, coldWave }) {
  if (action === "scenario") return setScenario(state, coldWave);
  if (action === "plan") {
    check(Array.isArray(items) && items.length && items.length <= 50);
    for (const item of items) {
      const r = state.requests.find((r) => r.id === item.id);
      check(r, "Request missing");
      change(state, { ...item, action: "assign", need: r.need, priority: r.priority });
    }
    return;
  }
  const r = state.requests.find((r) => r.id === id);
  check(r, "Request missing");
  if (action === "assign") {
    check(r.status === "Pending", "Already reviewed. Refresh the request.");
    check(needs.includes(need) && priorities.includes(priority));
    const match = matches(state, r.zone, need, r.quantity).find(
      (t) => t.id === team,
    );
    check(match, "Team unavailable or capacity exceeded");
    state.teams[team].busy = id;
    Object.assign(r, { need, priority, team, status: "Assigned", assignedAt: Date.now() });
    log(state, r, "assigned", "assigned to " + match.name);
  } else if (action === "resolve") {
    check(r.status === "Assigned", "Only assigned requests can be resolved");
    const t = state.teams[r.team];
    if (["Supplies", "Shelter"].includes(t.need)) t.capacity -= r.quantity;
    t.busy = null;
    r.status = "Resolved";
    r.resolvedAt = Date.now();
    log(state, r, "resolved", "resolved by " + t.name);
  } else throw Error("Unknown action");
}
const clock = (t) =>
  new Date(t).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Kolkata" });
export function situationReport(state, now = Date.now()) {
  const { requests: r, teams } = state;
  return [
    region + " · simulated incidents · " + new Date(now).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" }) + " IST",
    "Weather: " + (state.weather[0]?.source || "n/a") + (state.scenario?.coldWave ? " with cold wave scenario (−" + COLD_WAVE_DROP + "°C)" : ""),
    ...statuses.map((s) => s + " requests — " + r.filter((a) => a.status === s).length),
    "Available teams — " + teams.filter((t) => !t.busy && t.capacity).length,
    "",
    "VULNERABLE REGIONS",
    ...vulnerability(state).map(
      (v) => v.name + " · " + v.level + " " + v.score + "/100 · " + (v.reasons.join("; ") || "no major factors"),
    ),
    ...(state.forecast
      ? [
          "",
          "DEMAND FORECAST (next 24 h, " + state.forecast.source + ")",
          ...state.forecast.zones.map((n, i) => zones[i][0] + " · ~" + n.toFixed(1) + " requests"),
        ]
      : []),
    "",
    "OPEN REQUESTS",
    ...r
      .filter((a) => a.status !== "Resolved")
      .map(
        (a) =>
          `#${a.id} · ${a.priority} · ${a.need} · ${zones[a.zone][0]} · ${a.title} · ${teams[a.team]?.name || "Needs review"}`,
      ),
    "",
    "RESOURCES",
    ...teams.map(
      (t) =>
        t.name + " · " + t.need + " · capacity " + t.capacity + " · " + (t.busy ? "on #" + t.busy : t.capacity ? "available" : "depleted"),
    ),
    "",
    "WEATHER",
    ...zones.map(([name], i) => {
      const w = weatherAt(state, i);
      return name + " · now " + w.temp + "°C · next 24 h low " + w.low + "°C · " + w.condition + " · wind " + w.wind + " km/h";
    }),
    "",
    "ACTIVITY",
    ...state.events.slice(0, 25).map((e) => clock(e.at) + " · " + e.message),
  ].join("\n");
}
// Rule-based briefing used when Bedrock is not configured.
export function localBriefing(state) {
  const open = state.requests.filter((r) => r.status !== "Resolved"),
    pending = open.filter((r) => r.status === "Pending"),
    critical = open.filter((r) => r.priority === "Critical"),
    risk = vulnerability(state).filter((v) => v.level !== "Normal"),
    { proposals, unmatched } = plan(state),
    free = state.teams.filter((t) => !t.busy && t.capacity);
  const actions = [];
  if (proposals.length)
    actions.push(`Review the suggested plan: ${proposals.length} pending request${proposals.length > 1 ? "s" : ""} can be covered now.`);
  if (unmatched.length)
    actions.push(`Find cover for ${unmatched.map((u) => "#" + u.id).join(", ")}: ${unmatched[0].reason.toLowerCase()}.`);
  if (risk[0])
    actions.push(`Pre-position shelter and supply capacity near ${risk[0].name}.`);
  if (!actions.length) actions.push("Hold current posture and keep monitoring weather.");
  return [
    `${open.length} active requests (${critical.length} critical, ${pending.length} awaiting review). ${free.length} of ${state.teams.length} teams are free.`,
    risk.length
      ? "Most vulnerable: " + risk.map((v) => `${v.name} (${v.level.toLowerCase()}, ${v.reasons.slice(0, 2).join(", ") || "elevated demand"})`).join("; ") + "."
      : "No region is above normal vulnerability.",
    "Recommended next actions:",
    ...actions.map((a, i) => i + 1 + ". " + a),
  ].join("\n");
}
