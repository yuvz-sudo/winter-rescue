// Create demo staff accounts in the Cognito user pool: one coordinator and one
// field team account per team (linked with custom:team). Emails use the reserved
// example.com domain, so nothing is ever sent. Passwords are random and written
// to .local/demo-accounts.txt (git-ignored). Safe to re-run: accounts already
// in that file keep their password; --reset gives everyone a new one.
//   node infra/users.mjs [--reset]
import fs from "node:fs";
import crypto from "node:crypto";
import {
  CognitoIdentityProviderClient,
  AdminCreateUserCommand,
  AdminSetUserPasswordCommand,
  AdminAddUserToGroupCommand,
  AdminUpdateUserAttributesCommand,
} from "@aws-sdk/client-cognito-identity-provider";
import { seed, cities } from "../src/model.js";

const outputs = JSON.parse(fs.readFileSync(new URL("../.local/stack-outputs.json", import.meta.url))).WinterRescue;
const pool = outputs.UserPoolId;
const cognito = new CognitoIdentityProviderClient({ region: process.env.AWS_REGION || "ap-southeast-2" });

// 16 characters with upper, lower, digit and symbol (pool policy: 12+).
const password = () => {
  const p = crypto.randomBytes(12).toString("base64url").replace(/[-_]/g, "x");
  return p.slice(0, 4).toUpperCase() + p.slice(4) + "7!";
};
const slug = (name) => name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");
const accounts = [
  { email: "coordinator@example.com", group: "coordinator", label: "Coordinator" },
  ...seed().teams.map((t) => ({ email: `${slug(t.name)}@example.com`, group: "responder", team: t.id, label: t.name, city: cities[t.city][0] })),
];
const file = new URL("../.local/demo-accounts.txt", import.meta.url);
const reset = process.argv.includes("--reset");
const known = new Map(
  !reset && fs.existsSync(file)
    ? [...fs.readFileSync(file, "utf8").matchAll(/(\S+@example\.com)\s+(\S+)/g)].map((m) => [m[1], m[2]])
    : [],
);

const lines = ["WinterRescue demo accounts (training simulation). Sign in at the site with these.", ""];
for (const a of accounts) {
  const attributes = [
    { Name: "email", Value: a.email },
    { Name: "email_verified", Value: "true" },
    ...(a.team != null ? [{ Name: "custom:team", Value: String(a.team) }] : []),
  ];
  try {
    await cognito.send(
      new AdminCreateUserCommand({ UserPoolId: pool, Username: a.email, MessageAction: "SUPPRESS", UserAttributes: attributes }),
    );
  } catch (e) {
    if (e.name !== "UsernameExistsException") throw e;
    await cognito.send(new AdminUpdateUserAttributesCommand({ UserPoolId: pool, Username: a.email, UserAttributes: attributes }));
  }
  const pw = known.get(a.email) || password();
  await cognito.send(new AdminSetUserPasswordCommand({ UserPoolId: pool, Username: a.email, Password: pw, Permanent: true }));
  await cognito.send(new AdminAddUserToGroupCommand({ UserPoolId: pool, Username: a.email, GroupName: a.group }));
  lines.push(`${(a.city ? a.city + " · " : "") + a.label}`.padEnd(42) + ` ${a.email.padEnd(44)} ${pw}`);
  console.log("Ready:", a.email);
}
fs.writeFileSync(file, lines.join("\n") + "\n", { mode: 0o600 });
console.log("Passwords written to .local/demo-accounts.txt");
