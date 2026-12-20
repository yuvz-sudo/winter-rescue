// Data-set id (stored with the state); the app now covers several cities.
export const region = "Pune";
// Operating regions: cities that see winter cold waves. [name, lat, lng]
export const cities = [
  ["Pune", 18.54, 73.85],
  ["Delhi", 28.64, 77.17],
  ["Lucknow", 26.86, 80.95],
  ["Jaipur", 26.89, 75.79],
  ["Chandigarh", 30.72, 76.79],
];
// Real localities: [name, lat, lng, city]. Incidents and teams are fictional.
// New zones are only ever appended, so stored zone numbers stay valid.
export const zones = [
  ["Shivajinagar", 18.5308, 73.8475, 0],
  ["Kothrud", 18.5074, 73.8077, 0],
  ["Hadapsar", 18.5089, 73.926, 0],
  ["Yerawada", 18.5523, 73.8865, 0],
  ["Pimpri-Chinchwad", 18.6298, 73.7997, 0],
  ["Katraj", 18.4575, 73.8677, 0],
  ["Hinjewadi", 18.5913, 73.7389, 0],
  ["Connaught Place", 28.6315, 77.2167, 1],
  ["Chandni Chowk", 28.6506, 77.2303, 1],
  ["Karol Bagh", 28.6519, 77.1909, 1],
  ["Lajpat Nagar", 28.5677, 77.2433, 1],
  ["Dwarka", 28.5921, 77.046, 1],
  ["Rohini", 28.7383, 77.0822, 1],
  ["Hazratganj", 26.85, 80.947, 2],
  ["Charbagh", 26.8318, 80.92, 2],
  ["Aliganj", 26.893, 80.942, 2],
  ["Gomti Nagar", 26.856, 81.005, 2],
  ["Aminabad", 26.846, 80.933, 2],
  ["Johari Bazaar", 26.9196, 75.8267, 3],
  ["Sindhi Camp", 26.922, 75.798, 3],
  ["Malviya Nagar", 26.853, 75.812, 3],
  ["Mansarovar", 26.87, 75.76, 3],
  ["Vaishali Nagar", 26.911, 75.743, 3],
  ["Sector 17", 30.741, 76.782, 4],
  ["Sector 43", 30.719, 76.752, 4],
  ["Manimajra", 30.717, 76.834, 4],
  ["Industrial Area", 30.7, 76.8, 4],
];
export const cityOf = (zone) => zones[zone]?.[3] ?? 0;
export const teamCity = (team) => team.city ?? 0;
// Zone numbers in a city (or every zone when city is null).
export const cityZones = (city) => zones.map((_, i) => i).filter((i) => city == null || cityOf(i) === city);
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
// Typical December evenings; used until the live feed answers or when offline.
export const seedWeather = () =>
  [
    [19, 11, 6, 0],
    [18, 10, 7, 1],
    [20, 12, 9, 2],
    [19, 11, 6, 45],
    [17, 9, 8, 0],
    [18, 10, 5, 0],
    [17, 9, 7, 45],
    ...[[13, 7, 6, 45], [12, 6, 5, 45], [13, 7, 7, 1], [14, 8, 6, 3], [12, 6, 9, 45], [11, 5, 8, 45]],
    ...[[14, 8, 5, 45], [13, 7, 4, 45], [13, 7, 5, 3], [14, 8, 6, 1], [14, 8, 4, 45]],
    ...[[16, 9, 8, 0], [15, 8, 9, 0], [15, 8, 7, 1], [14, 7, 10, 0], [14, 7, 9, 0]],
    ...[[12, 6, 6, 1], [12, 5, 7, 3], [11, 5, 5, 45], [12, 6, 6, 3]],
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
export function vulnerability(state, city = state.city) {
  return cityZones(city)
    .map((zone) => {
      const name = zones[zone][0];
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
    ...regionTeams,
  ].map(([name, lat, lng, need, capacity, city = 0], id) => ({ id, name, lat, lng, need, capacity, city, busy: null }));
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
  ]
    .map((row, i) => [1049 - i, ...row])
    .concat(regionRequests)
    .map(([id, title, zone, need, p, quantity, age, description, team, done]) => {
    if (team != null && !done) teams[team].busy = id;
    return {
      id,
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
// Fictional teams for the other regions: [name, lat, lng, need, capacity, city]
const regionTeams = [
  ["Connaught Place Rescue Unit", 28.628, 77.22, "Rescue", 10, 1],
  ["Chandni Chowk Night Shelter", 28.656, 77.23, "Shelter", 40, 1],
  ["Karol Bagh Medical Team", 28.648, 77.19, "Medical", 6, 1],
  ["Lajpat Nagar Relief Depot", 28.57, 77.24, "Supplies", 90, 1],
  ["Dwarka Transport Unit", 28.59, 77.05, "Transport", 12, 1],
  ["Rohini Winter Shelter", 28.735, 77.085, "Shelter", 25, 1],
  ["Charbagh Night Shelter", 26.833, 80.918, "Shelter", 30, 2],
  ["Hazratganj Rescue Unit", 26.851, 80.945, "Rescue", 8, 2],
  ["Aliganj Medical Van", 26.89, 80.94, "Medical", 5, 2],
  ["Aminabad Relief Depot", 26.847, 80.931, "Supplies", 60, 2],
  ["Gomti Nagar Transport Unit", 26.858, 81.0, "Transport", 8, 2],
  ["Sindhi Camp Night Shelter", 26.923, 75.799, "Shelter", 24, 3],
  ["Johari Bazaar Medical Team", 26.92, 75.825, "Medical", 5, 3],
  ["Malviya Nagar Rescue Unit", 26.855, 75.81, "Rescue", 8, 3],
  ["Mansarovar Relief Depot", 26.871, 75.762, "Supplies", 50, 3],
  ["Vaishali Transport Unit", 26.91, 75.745, "Transport", 8, 3],
  ["Sector 17 Night Shelter", 30.74, 76.78, "Shelter", 20, 4],
  ["Sector 43 Transport Unit", 30.72, 76.75, "Transport", 8, 4],
  ["Manimajra Medical Team", 30.716, 76.835, "Medical", 5, 4],
  ["Industrial Area Relief Depot", 30.701, 76.802, "Supplies", 40, 4],
  ["Chandigarh Rescue Unit", 30.733, 76.77, "Rescue", 8, 4],
];
// [id, title, zone, need, priority, quantity, minutes ago, description, team, resolved]
const regionRequests = [
  [1012, "Homeless men near railway station", 8, "Shelter", 1, 5, 20, "Five men sleeping in the open near the station in dense fog."],
  [1011, "Hypothermia suspected at bus stop", 9, "Medical", 0, 1, 6, "Man shivering and confused at the bus stop, barely responding."],
  [1010, "Blankets for flyover camp", 10, "Supplies", 2, 15, 40, "Fifteen blanket kits for families living under the flyover.", 12],
  [1009, "Fog pile-up on ring road", 11, "Rescue", 1, 3, 90, "Three vehicles collided in near-zero visibility.", 9, true],
  [1008, "Rickshaw pullers without blankets", 14, "Supplies", 1, 10, 25, "Ten rickshaw pullers sleeping on their rickshaws near the station."],
  [1007, "Elderly woman alone without heating", 15, "Medical", 1, 1, 50, "Neighbours say she has not left her room in two days.", 17],
  [1006, "Shelter full near Hazratganj", 13, "Shelter", 2, 4, 120, "Four people moved to the Charbagh shelter.", 15, true],
  [1005, "Family sleeping near bus stand", 19, "Shelter", 1, 4, 15, "A family with two small children sleeping near the bus stand."],
  [1004, "Ride to night shelter", 21, "Transport", 2, 2, 70, "Two people need a ride to the shelter after dark.", 24],
  [1003, "Labourers need warm clothing", 26, "Supplies", 2, 20, 30, "Twenty labourers at a site camp without warm clothing."],
  [1002, "Person collapsed in the cold", 23, "Medical", 0, 1, 4, "Passer-by reports a person collapsed on the plaza."],
  [1001, "Transport to Sector 17 shelter", 24, "Transport", 3, 2, 150, "Two people taken to the night shelter.", 26, true],
];
// Bring a saved state up to the current set of regions: new zones get weather,
// new teams and their seeded requests are added once. Returns true if changed.
export function addRegions(state) {
  let changed = false;
  const fresh = seed();
  for (const t of state.teams) if (t.city == null) (t.city = teamCity(t)), (changed = true);
  if (state.weather.length < zones.length) {
    state.weather = [...state.weather, ...seedWeather().slice(state.weather.length)];
    changed = true;
  }
  const newTeams = fresh.teams.filter((t) => !state.teams.some((x) => x.id === t.id));
  if (newTeams.length) {
    state.teams.push(...newTeams);
    const ids = new Set(state.requests.map((r) => r.id));
    state.requests.push(...fresh.requests.filter((r) => r.zone >= 7 && !ids.has(r.id)));
    state.requests.sort((a, b) => b.id - a.id);
    changed = true;
  }
  return changed;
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
    .filter((t) => t.need === need && !t.busy && t.capacity >= quantity && teamCity(t) === cityOf(zone))
    .map((t) => ({ ...t, ...travel(state, t, zone) }))
    .sort((a, b) => (a.minutes ?? a.distance) - (b.minutes ?? b.distance) || a.distance - b.distance);
}
// The zone a team's base sits in (nearest zone centre), for area alerts.
export function homeZone(team) {
  return cityZones(teamCity(team))
    .map((i) => [km([zones[i][1], zones[i][2]], [team.lat, team.lng]), i])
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
  const name = (id) => teams.find((t) => t.id === id)?.name;
  const area = (i) => zones[i][0] + (state.city == null ? " (" + cities[cityOf(i)][0] + ")" : "");
  return [
    (state.city == null ? "All regions (" + cities.map((c) => c[0]).join(", ") + ")" : cities[state.city][0]) + " · simulated incidents · " + new Date(now).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" }) + " IST",
    "Weather: " + (state.weather[0]?.source || "n/a") + (state.scenario?.coldWave ? " with cold wave scenario (−" + COLD_WAVE_DROP + "°C)" : ""),
    ...statuses.map((s) => s + " requests — " + r.filter((a) => a.status === s).length),
    "Available teams — " + teams.filter((t) => !t.busy && t.capacity).length,
    "",
    "VULNERABLE REGIONS",
    ...vulnerability(state).map(
      (v) => area(v.zone) + " · " + v.level + " " + v.score + "/100 · " + (v.reasons.join("; ") || "no major factors"),
    ),
    ...(state.forecast
      ? [
          "",
          "DEMAND FORECAST (next 24 h, " + state.forecast.source + ")",
          ...cityZones(state.city)
            .filter((i) => state.forecast.zones[i] != null)
            .map((i) => area(i) + " · ~" + state.forecast.zones[i].toFixed(1) + " requests"),
        ]
      : []),
    "",
    "OPEN REQUESTS",
    ...r
      .filter((a) => a.status !== "Resolved")
      .map(
        (a) =>
          `#${a.id} · ${a.priority} · ${a.need} · ${area(a.zone)} · ${a.title} · ${name(a.team) || "Needs review"}`,
      ),
    "",
    "RESOURCES",
    ...teams.map(
      (t) =>
        t.name + " · " + t.need + " · capacity " + t.capacity + " · " + (t.busy ? "on #" + t.busy : t.capacity ? "available" : "depleted"),
    ),
    "",
    "WEATHER",
    ...cityZones(state.city).map((i) => {
      const w = weatherAt(state, i);
      return area(i) + " · now " + w.temp + "°C · next 24 h low " + w.low + "°C · " + w.condition + " · wind " + w.wind + " km/h";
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
// One region's slice of the state (city null = all regions). Weather stays
// indexed by zone; team lookups must go by id, not array position.
export function scope(state, city) {
  if (city == null) return { ...state, city: undefined };
  const inCity = (zone) => zone != null && cityOf(zone) === city;
  return {
    ...state,
    city,
    requests: state.requests.filter((r) => inCity(r.zone)),
    teams: state.teams.filter((t) => teamCity(t) === city),
    events: state.events.filter((e) => e.zone == null || inCity(e.zone)),
  };
}
