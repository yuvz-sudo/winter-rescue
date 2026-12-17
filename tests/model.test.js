import test from "node:test";
import assert from "node:assert/strict";
import { seed, change, matches, createRequest, suggest } from "../src/model.js";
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
        media: "data:text/html;base64,AAA=",
      },
      {},
    ),
  );
});
