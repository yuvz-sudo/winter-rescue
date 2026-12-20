import { chromium } from "playwright";
import { spawn } from "node:child_process";
import fs from "node:fs";
import assert from "node:assert/strict";
const start = () =>
  spawn(process.execPath, ["server.js"], {
    env: {
      ...process.env,
      SMOKE_TEST: String(process.pid),
      BEDROCK_MODEL_ID: "",
    },
  });
let server = start();
server.stderr.pipe(process.stderr);
let browser;
try {
  await new Promise((resolve, reject) => {
    server.stdout.once("data", resolve);
    server.on("exit", () => reject(Error("Server stopped")));
  });
  browser = await chromium.launch({ channel: "chrome" });
  const first = await browser.newPage({
    viewport: { width: 1350, height: 900 },
  });
  const second = await browser.newPage({
    viewport: { width: 390, height: 844 },
  });
  for (const page of [first, second]) {
    page.setDefaultTimeout(5000);
    page.on("pageerror", (e) => console.error(e.message));
    await page.goto("http://127.0.0.1:5184");
    await page.locator(".hero").waitFor();
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.waitForSelector("body.paused");
    await page.click('[data-mode="sun"]');
    await page.waitForSelector('[data-mode="sun"][aria-pressed=true]');
    await page.click('[data-mode="moon"]');
    await page.waitForSelector('.hero[data-scene="moon"]');
    await page.screenshot({ path: ".local/night-" + page.viewportSize().width + ".png" });
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await page.waitForSelector("body:not(.paused)");
    await page.click(".motion");
    await page.waitForSelector("body.paused");
    await page.click('[data-mode="snow"]');
    await page.click(".motion");
    await page.evaluate(() => Promise.all(
      document.querySelector(".hero").getAnimations({ subtree: true }).map((a) => a.finished),
    ));
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page.screenshot({
      path: ".local/home-" + page.viewportSize().width + ".png",
      fullPage: true,
    });
    await page.click(".dashboard");
    await page.waitForSelector(".row");
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      true,
    );
    // All regions first (one marker per city with its open count), then Pune alone.
    assert.equal(await page.locator(".regionCard").count(), 6);
    assert.deepEqual(await page.locator(".cityPin b").allTextContents(), ["6", "3", "2", "2", "2"]);
    await page.click('.regionCard[data-city="0"]');
    await page.waitForFunction(() => document.querySelectorAll(".pin svg").length === 6);
    await page.screenshot({
      path: ".local/" + page.viewportSize().width + ".png",
      fullPage: true,
    });
  }
  await first.click("[data-action=new]");
  await first.fill("[name=title]", "Test stranded driver");
  await first.click("form .primary");
  await second.locator(".row").filter({ hasText: "Test stranded driver" }).click();
  await second.click("#assign");
  await first.click('[data-page="1"]');
  await first
    .locator(".row")
    .filter({ hasText: "Test stranded driver" })
    .filter({ hasText: "Assigned" })
    .click();
  await first.click("#resolve");
  await second.click('[data-page="4"]');
  await second.locator(".timeline li").filter({ hasText: "resolved by" }).waitFor();
  await second.locator(".rtable").first().waitFor();
  // Optimiser: approve the suggested plan for every pending request.
  await first.click('[data-page="0"]');
  await first.click("[data-action=plan]");
  const proposed = await first.locator(".check input").count();
  assert.ok(proposed >= 3);
  await first.click("dialog .primary");
  await first.waitForFunction(() => !document.querySelector("dialog").open);
  await first.locator(".empty").filter({ hasText: "No pending requests" }).waitFor();
  // Briefing (rule-based without Bedrock).
  await first.click("[data-action=briefing]");
  await first.locator(".briefing pre").filter({ hasText: "active requests" }).waitFor();
  // Public reporter submits and sees live status.
  await second.selectOption("#role", "public");
  await second.fill("[name=title]", "Public heating outage");
  await second.click("form .primary");
  await second.locator(".row").filter({ hasText: "Public heating outage" }).filter({ hasText: "Being reviewed" }).waitFor();
  const code = await second.locator(".tracked code").first().innerText();
  assert.equal(await second.locator("[data-action=new]").isVisible(), false);
  // Field team resolves its own assignment.
  const busy = await first.evaluate(async () =>
    (await (await fetch("/api/state")).json()).teams.find((t) => t.busy),
  );
  await second.selectOption("#role", "responder");
  await second.selectOption("#teamPick", String(busy.id));
  await second.click(`[data-resolve="${busy.busy}"]`);
  await second.locator(".empty").filter({ hasText: "No active assignments" }).waitFor();
  // A visitor can track a request from another browser without a staff role.
  await first.click(".brand");
  await first.click(".track");
  await first.fill("[name=code]", code);
  await first.click("#trackForm button");
  await first.locator(".tracked").filter({ hasText: "Public heating outage" }).waitFor();
  assert.equal(await first.locator(".tracked .row").count(), 1);
  await second.click(".brand");
  await second.click("summary >> nth=0");
  await second.locator("details[open] p").waitFor();
  await second.selectOption("#lang", "mr");
  await second.click(".request");
  await second.waitForSelector(".intake");
  assert.equal(await second.locator("html").getAttribute("lang"), "mr");
  assert.equal(await second.locator("#role").isVisible(), false);
  const denied = await second.evaluate(async () =>
    (await fetch("/api/change", { method: "POST", headers: { "Content-Type": "application/json", "X-Role": "public" }, body: JSON.stringify({ action: "resolve", id: 1 }) })).status,
  );
  assert.equal(denied, 403);
  // Exercise the hosted sign-in entry without contacting Cognito.
  await first.route("**/config.json", (route) =>
    route.fulfill({ json: { userPoolId: "demo" } }),
  );
  await first.route("**/api/state", (route) =>
    route.continue({ headers: { ...route.request().headers(), "x-role": "public" } }),
  );
  await first.click(".staff-link");
  await first.waitForSelector("dialog[open] #signIn");
  await first.click("dialog [data-action=close]");
  await first.waitForSelector(".intake");
  assert.equal(await first.locator("#role").isVisible(), false);
  const saved = JSON.parse(fs.readFileSync(".local/smoke-" + process.pid + ".json"));
  assert.equal(saved.requests.find((r) => r.title === "Test stranded driver").status, "Resolved");
  assert.equal(saved.requests[0].title, "Public heating outage");
  await browser.close();
  await new Promise((resolve) => {
    server.once("exit", resolve);
    server.kill();
  });
  server = start();
  await new Promise((resolve, reject) => {
    server.stdout.once("data", resolve);
    server.on("exit", () => reject(Error("Restart failed")));
  });
  const state = await (await fetch("http://127.0.0.1:5184/api/state")).json();
  assert.equal(state.requests[0].title, "Public heating outage");
  assert.ok(Object.values(state.briefings || {})[0]?.text);
  console.log("Browser flow and restart passed");
} finally {
  await browser?.close();
  server.kill();
  fs.rmSync(".local/smoke-" + process.pid + ".json", { force: true });
}
