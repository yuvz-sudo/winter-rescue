// Shared Lambda setup: DynamoDB state, WebSocket fan-out for live updates.
import * as aws from "../server/aws.js";
import { createCore } from "../server/core.js";
import { dynamoStore, connectionStore } from "../server/store.js";

export const connections = connectionStore(process.env.CONNECTIONS_TABLE);
export const core = createCore({
  store: dynamoStore(process.env.STATE_TABLE),
  inline: true,
  publish: async () => aws.broadcast(process.env.WS_ENDPOINT, await connections.list(), connections.remove),
});
export { aws };
