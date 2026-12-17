import test from "node:test";
import assert from "node:assert/strict";
import { createCore } from "../server/core.js";
import { Conflict } from "../server/store.js";
import { seed, matches, homeZone, travel } from "../src/model.js";

// In-memory store with the same contract as fileStore/dynamoStore.
function memoryStore(conflicts = 0) {
  let state = seed();
  let saves = 0;
  return {
    kind: "file",
    get saves() {
      return saves;
    },
    load: async () => state,
    async save(next) {
      if (conflicts-- > 0) throw new Conflict("simulated");
      saves++;
      state = next;
    },
  };
}
const json = { "content-type": "application/json" };
const call = (core, path, body, headers = {}) =>
  core.handle({ method: body ? "POST" : "GET", path, headers: { ...json, ...headers }, body: body && JSON.stringify(body) });

test("public sees only requests whose tracking code it holds", async () => {
  const core = createCore({ store: memoryStore() });
  const mine = await call(core, "/api/request", { title: "Need blankets", zone: 1, quantity: 2 }, { "x-role": "public" });
  assert.equal(mine.status, 200);
  assert.match(mine.json.code, /^\d+-[a-f0-9]{8}$/);
  const none = await call(core, "/api/state", null, { "x-role": "public" });
  assert.equal(none.json.requests.length, 0);
  const wrong = await call(core, "/api/state", null, { "x-role": "public", "x-track": mine.json.id + "-00000000" });
  assert.equal(wrong.json.requests.length, 0);
  const seen = await call(core, "/api/state", null, { "x-role": "public", "x-track": mine.json.code });
  assert.deepEqual(seen.json.requests.map((r) => r.id), [mine.json.id]);
  assert.equal(seen.json.requests[0].token, undefined);
  const staff = await call(core, "/api/state", null, { "x-role": "coordinator" });
  assert.ok(staff.json.requests.every((r) => r.token === undefined));
});

test("field teams can resolve only their own assignments", async () => {
  const core = createCore({ store: memoryStore() });
  // Seed: #1045 is assigned to team 4, #1044 to team 3.
  const other = await call(core, "/api/change", { action: "resolve", id: 1044 }, { "x-role": "responder", "x-team": "4" });
  assert.equal(other.status, 403);
  const own = await call(core, "/api/change", { action: "resolve", id: 1045 }, { "x-role": "responder", "x-team": "4" });
  assert.equal(own.status, 200);
  const assign = await call(core, "/api/change", { action: "assign", id: 1049 }, { "x-role": "responder", "x-team": "2" });
  assert.equal(assign.status, 403);
  const pub = await call(core, "/api/change", { action: "resolve", id: 1044 }, { "x-role": "public" });
  assert.equal(pub.status, 403);
});

test("concurrent changes are serialised, none lost", async () => {
  const store = memoryStore();
  const core = createCore({ store });
  await Promise.all(
    [1, 2, 3, 4, 5].map((n) => call(core, "/api/request", { title: "Parallel " + n, zone: 0, quantity: 1 }, { "x-role": "public" })),
  );
  const s = await store.load();
  const ids = s.requests.filter((r) => r.title.startsWith("Parallel")).map((r) => r.id);
  assert.equal(ids.length, 5);
  assert.equal(new Set(ids).size, 5);
});

test("version conflicts (as from DynamoDB) are retried", async () => {
  const store = memoryStore(2);
  const core = createCore({ store });
  const out = await call(core, "/api/request", { title: "Retry me", zone: 2, quantity: 1 }, { "x-role": "public" });
  assert.equal(out.status, 200);
  assert.equal((await store.load()).requests[0].title, "Retry me");
});

test("bad input is rejected with a message, unknown routes 404", async () => {
  const core = createCore({ store: memoryStore() });
  const bad = await call(core, "/api/request", { title: "", zone: 0, quantity: 1 });
  assert.equal(bad.status, 400);
  assert.equal(bad.json.error, "Invalid request");
  assert.equal((await call(core, "/api/nope", {})).status, 404);
});

test("road travel times order matches when known", () => {
  const s = seed();
  // Make the farther rescue team (Pimpri, id 5) the faster drive to Kothrud (zone 1).
  s.travel = {
    km: s.teams.map(() => Array(7).fill(10)),
    min: s.teams.map(() => Array(7).fill(30)),
  };
  s.travel.min[5][1] = 12;
  const m = matches(s, 1, "Rescue", 1);
  assert.equal(m[0].id, 5);
  assert.equal(m[0].minutes, 12);
  assert.equal(travel(seed(), s.teams[0], 1).road, false);
  assert.equal(homeZone(s.teams[0]), 1); // Kothrud Rescue Unit sits in Kothrud
});
