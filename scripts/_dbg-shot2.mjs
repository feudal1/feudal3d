import { chromium } from "file:///E:/code/ts-assistant/node_modules/playwright/index.mjs";
const browser = await chromium.launch({ headless: true, executablePath: "C:/Users/Administrator/AppData/Local/ms-playwright/chromium_headless_shell-1254/chrome-headless-shell-win64/chrome-headless-shell.exe" });
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
await page.goto("http://localhost:5183/", { waitUntil: "domcontentloaded" });
await page.waitForTimeout(2500);
await page.evaluate(() => window.dispatchEvent(new CustomEvent("feudal3d-view", { detail: "assembly" })));
await page.setInputFiles('input[accept=".json,.f3d.json"]', "E:/code/feudal3d/examples/quadruped/quadruped.f3d.json");
await page.waitForSelector("canvas", { timeout: 60000 });
await page.waitForTimeout(10000);
await page.mouse.click(640, 400);
await page.keyboard.press("k");
await page.waitForTimeout(600);
await page.screenshot({ path: "scripts/_dbg-k.png" });
// 点中心再来一张
await page.mouse.down(); await page.mouse.up();
await page.waitForTimeout(1500);
await page.screenshot({ path: "scripts/_dbg-click.png" });
console.log(await page.evaluate(() => document.body.innerText.slice(0, 400)));
await browser.close();
