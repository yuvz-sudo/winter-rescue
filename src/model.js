export const zones = [
  ["Pine Ridge", 235, 130, -14, "Heavy snow"],
  ["Eastbank", 600, 214, -8, "Light snow"],
  ["Old Town", 360, 301, -10, "Snow"],
  ["Cedar Heights", 549, 87, -17, "Blizzard"],
  ["West End", 117, 253, -7, "Cloudy"],
  ["South Park", 465, 388, -9, "Snow"],
];
export const needs = ["Rescue", "Shelter", "Medical", "Supplies", "Transport"];
export const priorities = ["Critical", "High", "Medium", "Low"];
export const statuses = ["Pending", "Assigned", "Resolved"];
export function suggest(text) {
  const has = (r) => r.test(text.toLowerCase());
  const need = has(/injur|medic|unconscious|ambulance/)
    ? "Medical"
    : has(/trapped|stranded|rescue/)
      ? "Rescue"
      : has(/shelter|homeless|heat|housing/)
        ? "Shelter"
        : has(/transport|ride|pickup/)
          ? "Transport"
          : "Supplies";
  return {
    need,
    priority: has(/unconscious|trapped|breath|critical/)
      ? "Critical"
      : has(/urgent|elderly|child|injur|stranded|no heat/)
        ? "High"
        : "Medium",
    source: "Keyword suggestion",
  };
}
export function seed() {
  const teams = [
    ["Alpine Rescue", 184, 185, "Rescue", 12],
    ["North Shelter", 420, 128, "Shelter", 28],
    ["Valley Medics", 513, 238, "Medical", 6],
    ["Cedar Relief", 659, 322, "Supplies", 80],
    ["West Transit", 242, 356, "Transport", 10],
    ["Ridge Response", 380, 65, "Rescue", 8],
    ["East Shelter", 688, 153, "Shelter", 18],
    ["Community Pantry", 91, 161, "Supplies", 50],
    ["Mobile Care", 309, 226, "Medical", 5],
  ].map(([name, x, y, need, capacity], id) => ({
    id,
    name,
    x,
    y,
    need,
    capacity,
    busy: null,
  }));
  const requests = [
    [
      "Family trapped in snow",
      0,
      "Rescue",
      0,
      4,
      3,
      "Four people are stuck in a vehicle near the north trail entrance.",
    ],
    [
      "Urgent medical assistance",
      3,
      "Medical",
      0,
      1,
      8,
      "A resident reports an injury. The access road is blocked by snow.",
    ],
    [
      "Emergency shelter needed",
      1,
      "Shelter",
      1,
      6,
      14,
      "Two families need overnight accommodation after losing heat.",
    ],
    [
      "Blankets and warm clothing",
      2,
      "Supplies",
      1,
      12,
      22,
      "The community hall needs twelve winter kits for new arrivals.",
    ],
    [
      "Transport to shelter",
      4,
      "Transport",
      2,
      3,
      32,
      "Three residents are waiting for transport at the library.",
      4,
    ],
    [
      "Food and water delivery",
      5,
      "Supplies",
      2,
      8,
      48,
      "Eight food packs requested for residents of the south block.",
      3,
    ],
    [
      "Heating outage",
      2,
      "Shelter",
      1,
      3,
      70,
      "Three residents moved to temporary housing.",
      1,
      true,
    ],
    [
      "Stranded driver",
      1,
      "Rescue",
      1,
      1,
      95,
      "Driver assisted near the bridge.",
      0,
      true,
    ],
    [
      "First aid supplies",
      4,
      "Supplies",
      2,
      4,
      128,
      "Four kits delivered.",
      7,
      true,
    ],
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
      source: "Demo suggestion",
    };
  });
  return { teams, requests, events: [] };
}
export function matches(state, zone, need, quantity) {
  const [, x, y] = zones[zone];
  return state.teams
    .filter((t) => t.need === need && !t.busy && t.capacity >= quantity)
    .map((t) => ({ ...t, distance: Math.hypot(t.x - x, t.y - y) / 65 }))
    .sort((a, b) => a.distance - b.distance);
}
function check(ok, message = "Invalid request") {
  if (!ok) throw Error(message);
}
export function createRequest(state, input, analysis) {
  const { title, zone, quantity, description, media } = input;
  check(
    typeof title === "string" &&
      title.trim() &&
      title.length <= 80 &&
      typeof description === "string" &&
      description.length <= 1200,
  );
  check(
    Number.isInteger(zone) &&
      zones[zone] &&
      Number.isInteger(quantity) &&
      quantity > 0 &&
      quantity <= 500,
  );
  if (media)
    check(
      typeof media === "string" &&
        /^data:(image\/(png|jpeg|webp)|audio\/(mpeg|wav|webm|mp4|ogg|x-m4a));base64,[a-zA-Z0-9+/=]+$/.test(
          media,
        ),
      "Unsupported attachment",
    );
  const r = {
    id: state.requests[0].id + 1,
    title: title.trim(),
    zone,
    quantity,
    description,
    media,
    ...analysis,
    status: "Pending",
    created: Date.now(),
  };
  state.requests.unshift(r);
  log(state, r, "submitted for review");
}
function log(state, r, action) {
  state.events.unshift({ at: Date.now(), message: "#" + r.id + " " + action });
  state.events.length = Math.min(100, state.events.length);
}
export function change(state, { id, action, need, priority, team }) {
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
    Object.assign(r, { need, priority, team, status: "Assigned" });
    log(state, r, "assigned to " + match.name);
  } else if (action === "resolve") {
    check(r.status === "Assigned", "Only assigned requests can be resolved");
    const t = state.teams[r.team];
    if (["Supplies", "Shelter"].includes(t.need)) t.capacity -= r.quantity;
    t.busy = null;
    r.status = "Resolved";
    log(state, r, "resolved by " + t.name);
  } else throw Error("Unknown action");
}
