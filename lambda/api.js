// API Gateway HTTP API → the shared core (same routes as the local server).
import { core } from "./runtime.js";

export async function handler(event) {
  const body = event.body ? (event.isBase64Encoded ? Buffer.from(event.body, "base64").toString("utf8") : event.body) : "";
  const out = await core.handle({
    method: event.requestContext.http.method,
    path: event.rawPath,
    headers: event.headers || {},
    body,
  });
  return {
    statusCode: out.status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
    body: JSON.stringify(out.json),
  };
}
