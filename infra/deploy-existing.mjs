import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync } from "node:fs";
import { deploymentSettings, targetAccount, verifyTarget } from "./target.mjs";

const env = process.env;
const account = targetAccount(env);
function cloudformation(action, stack) {
  return JSON.parse(
    execFileSync(
      "aws",
      [
        "cloudformation",
        action,
        "--stack-name",
        stack,
        "--region",
        env.AWS_REGION,
        "--output",
        "json",
        "--no-cli-pager",
      ],
      { encoding: "utf8" },
    ),
  );
}

// A clean runner has no .local files. Never use cached outputs to select the target.
const [stack] = cloudformation("describe-stacks", "WinterRescue").Stacks;
const prefix = `arn:aws:cloudformation:${env.AWS_REGION}:${account}:stack/WinterRescue/`;
if (!stack?.StackId.startsWith(prefix))
  throw Error("Unexpected AWS account or stack");
if (
  !["CREATE_COMPLETE", "UPDATE_COMPLETE", "UPDATE_ROLLBACK_COMPLETE"].includes(
    stack.StackStatus,
  )
) {
  throw Error("WinterRescue is not ready for deployment: " + stack.StackStatus);
}
const live = Object.fromEntries(
  stack.Outputs.map(({ OutputKey, OutputValue }) => [OutputKey, OutputValue]),
);
verifyTarget(live, env);
const { TemplateBody } = cloudformation("get-template", stack.StackId);
const settings = deploymentSettings(
  typeof TemplateBody === "string" ? JSON.parse(TemplateBody) : TemplateBody,
  env,
);

if (process.argv.includes("--check")) {
  console.log(
    "Verified the existing WinterRescue stack and configuration. No changes made.",
  );
  process.exit(0);
}
mkdirSync(".local", { recursive: true });
console.log("Verified the existing WinterRescue stack. Updating with CDK.");
execFileSync(
  "npm",
  ["run", "deploy:infra", "--", "--ci", "--require-approval", "never"],
  {
    env: { ...env, ...settings },
    stdio: "inherit",
  },
);
const { WinterRescue } = JSON.parse(
  readFileSync(".local/stack-outputs.json", "utf8"),
);
verifyTarget(WinterRescue, env, live.AmplifyAppId);
execFileSync("npm", ["run", "deploy:web"], { stdio: "inherit" });
