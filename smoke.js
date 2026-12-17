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
    await page.waitForSelector(".row");
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      true,
    );
    assert.equal(await page.locator(".marker svg").count(), 6);
    await page.screenshot({
      path: ".local/" + page.viewportSize().width + ".png",
      fullPage: true,
    });
  }
  await first.click("[data-action=new]");
  await first.fill("[name=title]", "Test stranded driver");
  await first.click("form button");
  await second.getByText("Test stranded driver").click();
  await second.click("#assign");
  await first.click('[data-page="1"]');
  await first
    .locator(".row")
    .filter({ hasText: "Test stranded driver" })
    .filter({ hasText: "Assigned" })
    .click();
  await first.click("#resolve");
  await second.click('[data-page="3"]');
  await second.locator("pre").filter({ hasText: "resolved by" }).waitFor();
  assert.equal(
    JSON.parse(fs.readFileSync(".local/smoke-" + process.pid + ".json"))
      .requests[0].status,
    "Resolved",
  );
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
  assert.equal(state.requests[0].status, "Resolved");
  console.log("Browser flow and restart passed");
} finally {
  await browser?.close();
  server.kill();
  fs.rmSync(".local/smoke-" + process.pid + ".json", { force: true });
}
