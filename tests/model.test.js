import test from "node:test";
import assert from "node:assert/strict";
import {
  seed,
  change,
  matches,
  createRequest,
  suggest,
  vulnerability,
  plan,
  weatherTick,
  localBriefing,
  situationReport,
  km,
  condition,
  setScenario,
  weatherAt,
  zones,
  scope,
  cities,
  cityOf,
  cityZones,
  teamCity,
  addRegions,
} from "../src/model.js";
// Most rules are checked on the Pune region, the original data set.
const pune = () => scope(seed(), 0);
test("human review overrides keyword suggestion, prevents double booking and double resolution", () => {
  const s = seed(),
    input = { title: "Trapped", description: "", quantity: 2, zone: 0 };
  createRequest(s, input, suggest(input.title));
  const r = s.requests[0];
  assert.equal(r.status, "Pending");
  assert.equal(r.priority, "Critical");
  const action = {
    action: "assign",
    id: r.id,
    team: 1,
    need: "Shelter",
    priority: "High",
  };
  change(s, action);
  assert.equal(r.priority, "High");
  assert.throws(() => change(s, { ...action, id: 1047 }));
  assert.throws(() => change(s, action));
  change(s, { id: r.id, action: "resolve" });
  assert.equal(s.teams[1].capacity, 26);
  assert.throws(() => change(s, { id: r.id, action: "resolve" }));
  assert.deepEqual(JSON.parse(JSON.stringify(s)).events, s.events);
});
test("nearest available compatible team first, no overbooking", () => {
  const s = seed();
  assert.deepEqual(
    matches(s, 0, "Rescue", 4).map((t) => t.id),
    [0, 5],
  );
  assert.deepEqual(matches(s, 0, "Rescue", 13), []);
  assert.throws(() =>
    change(s, {
      id: 1049,
      action: "assign",
      team: 2,
      need: "Rescue",
      priority: "High",
    }),
  );
});
test("reject invalid incident and invalid media", () => {
  const s = seed();
  for (const quantity of [-1, 0, 501, NaN])
    assert.throws(() =>
      createRequest(s, { title: "a", quantity, zone: 0, description: "" }, {}),
    );
  assert.throws(() =>
    createRequest(
      s,
      {
        title: "a",
        quantity: 1,
        zone: 0,
        description: "",
        image: "data:text/html;base64,AAA=",
      },
      {},
    ),
  );
  assert.throws(() =>
    createRequest(
      s,
      { title: "a", quantity: 1, zone: 0, description: "", audio: "data:image/png;base64,AAA=" },
      {},
    ),
  );
  const r = createRequest(
    s,
    {
      title: "Voice note",
      quantity: 1,
      zone: 0,
      description: "",
      transcript: "someone is trapped",
      audio: "data:audio/webm;codecs=opus;base64,AAA=",
      image: "data:image/png;base64,AAA=",
    },
    suggest("someone is trapped"),
  );
  assert.equal(r.transcriptSource, "Browser speech recognition");
  assert.match(r.rationale, /trapped/);
});
test("vulnerability ranks cold, stormy, under-served zones first and explains why", () => {
  const s = pune();
  const risk = vulnerability(s);
  assert.equal(risk[0].name, "Hinjewadi");
  assert.equal(risk[0].level, "Elevated");
  assert.ok(risk[0].reasons.some((r) => r.includes("low of 9°C")));
  assert.ok(risk.every((v, i) => !i || risk[i - 1].score >= v.score));
  // Filling every shelter widens the gap for zones far from shelter.
  const before = risk.find((v) => v.name === "Kothrud").score;
  for (const t of s.teams) if (t.need === "Shelter") t.capacity = 0;
  assert.ok(vulnerability(s).find((v) => v.name === "Kothrud").score > before);
});
test("weather drift raises alerts when a zone crosses into a higher level", () => {
  const s = seed();
  let n = 0;
  weatherTick(s, () => (n++ % 2 ? 1 : 0));
  for (let i = 0; i < 30; i++) weatherTick(s, () => 0); // steadily colder
  assert.ok(s.weather.every((w) => w.temp >= 4 && w.low >= 2 && w.low <= 24 && w.source === "Simulated"));
  assert.ok(s.events.some((e) => e.kind === "alert"));
  assert.deepEqual(
    s.events.map((e) => e.seq),
    [...s.events.map((e) => e.seq)].sort((a, b) => b - a),
  );
});
test("plan covers urgent requests first, never double-books, applies atomically", () => {
  const s = pune();
  const { proposals, unmatched } = plan(s);
  assert.equal(proposals[0].id, 1048); // Critical in the Severe zone first
  assert.equal(new Set(proposals.map((p) => p.team)).size, proposals.length);
  assert.equal(proposals.length + unmatched.length, 4);
  const next = structuredClone(s);
  change(next, { action: "plan", items: proposals.map(({ id, team }) => ({ id, team })) });
  assert.equal(next.requests.filter((r) => r.status === "Pending").length, 0);
  assert.equal(plan(next).proposals.length, 0);
  // A conflicting item fails the whole batch on a clone, leaving state untouched.
  assert.throws(() =>
    change(structuredClone(s), { action: "plan", items: [proposals[0], { ...proposals[1], team: proposals[0].team }] }),
  );
  // Oversized request is reported, not silently dropped.
  createRequest(s, { title: "Big", quantity: 400, zone: 0, description: "", }, { need: "Shelter", priority: "High" });
  assert.match(plan(s).unmatched.find((u) => u.id === s.requests[0].id).reason, /capacity for 400/);
});
test("reports and briefing summarise vulnerability and next actions", () => {
  const s = pune();
  assert.match(situationReport(s), /VULNERABLE REGIONS\nHinjewadi · Elevated/);
  assert.match(situationReport(s), /^Pune · /);
  const b = localBriefing(s);
  assert.match(b, /6 active requests \(2 critical, 4 awaiting review\)/);
  assert.match(b, /1\. Review the suggested plan: 4 pending requests/);
});
test("real-world distances and weather codes for Pune", () => {
  // Shivajinagar to Hadapsar is roughly 9 km as the crow flies.
  const d = km([zones[0][1], zones[0][2]], [zones[2][1], zones[2][2]]);
  assert.ok(d > 8 && d < 10, "got " + d);
  assert.deepEqual(condition(45), ["Fog", 0.55]);
  assert.equal(condition(0)[0], "Clear");
  assert.equal(condition(63)[0], "Rain");
  const s = seed();
  assert.ok(matches(s, 0, "Shelter", 1)[0].distance < 1); // night shelter is in Shivajinagar
});
test("cold wave scenario lowers temperatures, raises risk and alerts, and ends cleanly", () => {
  const s = seed();
  const before = vulnerability(s);
  setScenario(s, true);
  assert.equal(weatherAt(s, 0).low, s.weather[0].low - 6);
  assert.equal(vulnerability(s)[0].level, "Severe");
  assert.ok(vulnerability(s).every((v) => v.score >= before.find((b) => b.zone === v.zone).score));
  assert.ok(s.events.some((e) => /rose to Severe/.test(e.message)));
  change(s, { action: "scenario", coldWave: false });
  assert.deepEqual(vulnerability(s).map((v) => v.score), before.map((v) => v.score));
});

test("every region is self-sufficient and teams never cross cities", () => {
  const s = seed();
  assert.equal(cities.length, 5);
  for (const [c] of cities.entries()) {
    const zs = cityZones(c);
    assert.ok(zs.length >= 4);
    for (const need of ["Rescue", "Shelter", "Medical", "Supplies", "Transport"])
      assert.ok(s.teams.some((t) => teamCity(t) === c && t.need === need), cities[c][0] + " lacks " + need);
    for (const z of zs) for (const m of matches(s, z, "Shelter", 1)) assert.equal(teamCity(m), c);
  }
  for (const r of s.requests) if (r.team != null) assert.equal(teamCity(s.teams[r.team]), cityOf(r.zone));
  assert.equal(new Set(s.requests.map((r) => r.id)).size, s.requests.length);
});
test("a saved Pune-only state gains the new regions once, keeping its data", () => {
  const s = seed();
  const old = {
    ...s,
    teams: s.teams.slice(0, 9).map(({ city, ...t }) => t),
    requests: s.requests.filter((r) => r.zone < 7),
    weather: s.weather.slice(0, 7),
  };
  old.requests[0].title = "Kept as it was";
  assert.equal(addRegions(old), true);
  assert.equal(old.teams.length, s.teams.length);
  assert.equal(old.weather.length, zones.length);
  assert.equal(old.requests.length, s.requests.length);
  assert.equal(old.requests[0].title, "Kept as it was");
  assert.ok(old.requests.every((r, i, a) => !i || a[i - 1].id > r.id));
  assert.equal(addRegions(old), false);
});
test("scope narrows requests, teams and events to one region", () => {
  const s = seed();
  s.events = [{ zone: 8, message: "Delhi" }, { zone: 0, message: "Pune" }, { message: "global" }];
  const d = scope(s, 1);
  assert.ok(d.requests.length && d.requests.every((r) => cityOf(r.zone) === 1));
  assert.ok(d.teams.every((t) => teamCity(t) === 1));
  assert.deepEqual(d.events.map((e) => e.message), ["Delhi", "global"]);
  assert.equal(vulnerability(d).length, cityZones(1).length);
  assert.match(situationReport(d), /^Delhi · /);
  assert.equal(vulnerability(scope(s, null)).length, zones.length);
});
