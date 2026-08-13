/**
 * Capture Loom Studio README screenshots (requires loom-server + vite dev).
 * Usage: EDGE_PATH="...msedge.exe" node scripts/capture-screens.mjs
 */
import { chromium } from "playwright-core";
import path from "path";
import fs from "fs";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const edge = process.env.EDGE_PATH;
if (!edge || !fs.existsSync(edge)) {
  console.error("Set EDGE_PATH to msedge.exe");
  process.exit(1);
}

const outDir = path.join(__dirname, "..", "docs", "images");
fs.mkdirSync(outDir, { recursive: true });

const browser = await chromium.launch({
  executablePath: edge,
  headless: true,
  args: ["--disable-gpu", "--no-first-run"],
});
const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
page.setDefaultTimeout(25000);

async function shot(name) {
  const p = path.join(outDir, name);
  await page.screenshot({ path: p, fullPage: false });
  console.log("wrote", name, fs.statSync(p).size);
}

async function clickMode(label) {
  // Mode tabs: "1 Design", "2 Run", "3 Code", "4 Forge"
  const tab = page.locator(".mode-tabs button, button.tool").filter({ hasText: new RegExp(label, "i") });
  if ((await tab.count()) > 0) {
    await tab.first().click();
    return;
  }
  const map = { Design: "1", Run: "2", Code: "3", Forge: "4" };
  if (map[label]) await page.keyboard.press(`Digit${map[label]}`);
}

await page.goto("http://127.0.0.1:5173/", { waitUntil: "networkidle" });
await page.waitForTimeout(1800);

const loadPilot = page.getByRole("button", { name: /Load pilot/i });
if ((await loadPilot.count()) > 0) {
  await loadPilot.click();
  await page.waitForTimeout(1000);
}

// 1) Design hero
await clickMode("Design");
await page.waitForTimeout(500);
await shot("studio-design.png");

// 2) Inspector with a node selected
const parseLabel = page.locator("text=parse").filter({ hasText: /data\.json\.parse|parse/ }).first();
const nodeCard = page.locator(".node, [class*='node'], .graph-node").filter({ hasText: "parse" }).first();
if ((await nodeCard.count()) > 0) {
  await nodeCard.click();
} else if ((await page.locator("text=serde-json.parse-owned").count()) > 0) {
  await page.locator("text=serde-json.parse-owned").first().click();
}
await page.waitForTimeout(500);
await shot("studio-inspector.png");

// 3) Run
await clickMode("Run");
await page.waitForTimeout(400);
const runBtn = page.locator("button").filter({ hasText: /^Run$/ });
// Prefer toolbar Run (not mode tab)
const toolbarRun = page.locator(".toolbar button, header button, .top-bar button").filter({ hasText: /^Run$/ });
if ((await toolbarRun.count()) > 0) {
  await toolbarRun.last().click();
} else if ((await runBtn.count()) > 0) {
  await runBtn.last().click();
}
await page.waitForTimeout(1500);
await shot("studio-run.png");

// 4) Forge
await clickMode("Forge");
await page.waitForTimeout(700);
await shot("studio-forge.png");

// 5) About
await clickMode("Design");
await page.waitForTimeout(300);
const about = page.getByRole("button", { name: /About/i });
if ((await about.count()) > 0) {
  await about.click();
  await page.waitForTimeout(600);
  await shot("studio-about.png");
  await page.keyboard.press("Escape");
  await page.waitForTimeout(300);
}

// 6) Library capability detail (double-click card)
const libCap = page.locator("text=data.json.parse").first();
if ((await libCap.count()) > 0) {
  await libCap.dblclick();
  await page.waitForTimeout(700);
  await shot("studio-library.png");
}

await browser.close();
console.log("done");
