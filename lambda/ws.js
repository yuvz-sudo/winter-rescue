// API Gateway WebSocket API: remember open connections. Messages from the
// browser are keep-alive pings; updates flow server → browser only.
import { connections } from "./runtime.js";

export async function handler(event) {
  const { routeKey, connectionId } = event.requestContext;
  if (routeKey === "$connect") await connections.add(connectionId);
  if (routeKey === "$disconnect") await connections.remove(connectionId);
  return { statusCode: 200, body: "" };
}
