// Who is calling. With Cognito configured, the role comes only from a verified
// ID token (group membership) and field teams are bound to their team id;
// requests without a token are treated as the public. Without Cognito (local
// demo), the browser's role switch is trusted, which is not authentication.
import { CognitoJwtVerifier } from "aws-jwt-verify";
import { enabled } from "./aws.js";

const roles = ["coordinator", "responder", "public"];
const verifier = enabled.cognito
  ? CognitoJwtVerifier.create({
      userPoolId: process.env.COGNITO_USER_POOL_ID,
      clientId: process.env.COGNITO_CLIENT_ID,
      tokenUse: "id",
    })
  : null;

export async function identify(headers) {
  const h = (k) => headers[k] ?? headers[k.toLowerCase()];
  if (!verifier) {
    const role = roles.includes(h("x-role")) ? h("x-role") : "coordinator";
    const team = Number(h("x-team"));
    return { role, team: role === "responder" && Number.isInteger(team) ? team : null, demo: true };
  }
  const token = /^Bearer (.+)$/.exec(h("authorization") || "")?.[1];
  if (!token) return { role: "public", team: null };
  let claims;
  try {
    claims = await verifier.verify(token);
  } catch {
    throw Object.assign(Error("Your session has expired. Sign in again."), { status: 401 });
  }
  const groups = claims["cognito:groups"] || [];
  const role = roles.find((r) => groups.includes(r)) || "public";
  const team = Number(claims["custom:team"]);
  return { role, team: role === "responder" && Number.isInteger(team) ? team : null, email: claims.email };
}
