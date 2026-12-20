// State storage behind one interface: load() → state, save(next, prev).
// fileStore keeps everything in one JSON file (local dev and tests).
// dynamoStore splits state into items in one DynamoDB table and writes only
// what changed, in a transaction guarded by a version number, so concurrent
// Lambda invocations can't overwrite each other (the loser retries).
import fs from "node:fs";
import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import {
  DynamoDBDocumentClient,
  QueryCommand,
  TransactWriteCommand,
  PutCommand,
} from "@aws-sdk/lib-dynamodb";
import { seed, seedWeather, region, addRegions } from "../src/model.js";

export class Conflict extends Error {
  name = "Conflict";
}

// Bring older saved states up to date (missing fields, inline media field names).
function upgrade(state) {
  state.weather ??= seedWeather();
  state.seq ??= 0;
  state.events ??= [];
  for (const r of state.requests)
    if (r.media) {
      r[r.media.startsWith("data:image") ? "image" : "audio"] = r.media;
      delete r.media;
    }
  return state;
}

export function fileStore(file) {
  fs.mkdirSync(file.split("/").slice(0, -1).join("/") || ".", { recursive: true });
  let state = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file)) : seed();
  // Data from another region (e.g. the old North Valley demo) is kept aside, not mixed in.
  if (state.region !== region) {
    if (fs.existsSync(file))
      fs.renameSync(file, file.replace(/\.json$/, "") + ".before-" + region.toLowerCase() + "-" + Date.now() + ".json");
    state = seed();
  }
  upgrade(state);
  if (addRegions(state)) fs.writeFileSync(file, JSON.stringify(state));
  return {
    kind: "file",
    async load() {
      return state;
    },
    async save(next) {
      fs.writeFileSync(file + ".tmp", JSON.stringify(next));
      fs.renameSync(file + ".tmp", file);
      state = next;
    },
  };
}

const pad = (n, w) => String(n).padStart(w, "0");
const META = { pk: "STATE", sk: "META" };
const metaFields = (s) => {
  const { requests, teams, events, ...rest } = s;
  return rest;
};
const EVENT_DAYS = 14;

export function dynamoStore(table) {
  const db = DynamoDBDocumentClient.from(new DynamoDBClient({}), {
    marshallOptions: { removeUndefinedValues: true, convertClassInstanceToMap: true },
  });
  async function queryAll(params) {
    const items = [];
    let ExclusiveStartKey;
    do {
      const page = await db.send(new QueryCommand({ TableName: table, ExclusiveStartKey, ...params }));
      items.push(...page.Items);
      ExclusiveStartKey = page.LastEvaluatedKey;
    } while (ExclusiveStartKey && !params.Limit);
    return items;
  }
  async function load() {
    const [items, events] = await Promise.all([
      queryAll({ KeyConditionExpression: "pk = :p", ExpressionAttributeValues: { ":p": "STATE" }, ConsistentRead: true }),
      queryAll({
        KeyConditionExpression: "pk = :p",
        ExpressionAttributeValues: { ":p": "EVENTS" },
        ScanIndexForward: false,
        Limit: 100,
        ConsistentRead: true,
      }),
    ]);
    const meta = items.find((i) => i.sk === "META");
    if (!meta) {
      // First run: write the seed once (another instance may win; then just reload).
      const s = seed();
      try {
        await save(s, { ...metaFields(s), requests: [], teams: [], events: [], version: undefined }, true);
      } catch (e) {
        if (!(e instanceof Conflict)) throw e;
      }
      return load();
    }
    const state = upgrade({
      ...meta.data,
      version: meta.version,
      requests: items.filter((i) => i.sk.startsWith("REQ#")).map((i) => i.data).sort((a, b) => b.id - a.id),
      teams: items.filter((i) => i.sk.startsWith("TEAM#")).map((i) => i.data).sort((a, b) => a.id - b.id),
      events: events.map((i) => i.data),
    });
    // One-time upgrade to new regions, written like any other change.
    const next = structuredClone(state);
    if (addRegions(next)) {
      try {
        await save(next, state);
      } catch (e) {
        if (!(e instanceof Conflict)) throw e;
      }
      return load();
    }
    return state;
  }
  async function save(next, prev, first = false) {
    const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
    const { version, ...meta } = metaFields(next);
    const writes = [
      {
        Put: {
          TableName: table,
          Item: { ...META, data: meta, version: (prev.version || 0) + 1 },
          ConditionExpression: first ? "attribute_not_exists(pk)" : "version = :v",
          ExpressionAttributeValues: first ? undefined : { ":v": prev.version },
        },
      },
    ];
    const before = (list, id) => list.find((x) => x.id === id);
    for (const r of next.requests)
      if (!same(r, before(prev.requests, r.id)))
        writes.push({ Put: { TableName: table, Item: { pk: "STATE", sk: "REQ#" + pad(r.id, 9), data: r } } });
    for (const t of next.teams)
      if (!same(t, before(prev.teams, t.id)))
        writes.push({ Put: { TableName: table, Item: { pk: "STATE", sk: "TEAM#" + pad(t.id, 4), data: t } } });
    const ttl = Math.floor(Date.now() / 1000) + EVENT_DAYS * 86400;
    for (const e of next.events.filter((e) => e.seq > (prev.seq || 0)))
      writes.push({ Put: { TableName: table, Item: { pk: "EVENTS", sk: "EVT#" + pad(e.seq, 12), data: e, ttl } } });
    if (writes.length > 100) throw Error("Too many changes in one update");
    try {
      await db.send(new TransactWriteCommand({ TransactItems: writes }));
    } catch (e) {
      if (e.name === "TransactionCanceledException" && e.CancellationReasons?.[0]?.Code === "ConditionalCheckFailed")
        throw new Conflict("State changed concurrently");
      throw e;
    }
    next.version = (prev.version || 0) + 1;
  }
  return { kind: "dynamo", load, save };
}

// WebSocket connection ids (API Gateway) live in a second table with a TTL.
export function connectionStore(table) {
  const db = DynamoDBDocumentClient.from(new DynamoDBClient({}));
  return {
    add: (id) =>
      db.send(new PutCommand({ TableName: table, Item: { pk: "CONN", sk: id, ttl: Math.floor(Date.now() / 1000) + 7200 } })),
    remove: (id) =>
      db.send(new TransactWriteCommand({ TransactItems: [{ Delete: { TableName: table, Key: { pk: "CONN", sk: id } } }] })),
    list: async () =>
      (
        await db.send(
          new QueryCommand({ TableName: table, KeyConditionExpression: "pk = :p", ExpressionAttributeValues: { ":p": "CONN" } }),
        )
      ).Items.map((i) => i.sk),
  };
}
