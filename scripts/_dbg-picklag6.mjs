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
await page.waitForTimeout(400);

// rAF 帧间隔探针：同步阻塞会体现为一个大帧缺口
await page.evaluate(() => {
  window.__gaps = [];
  let last = performance.now();
  const loop = (t) => { window.__gaps.push(Math.round(t - last)); last = t; requestAnimationFrame(loop); };
  requestAnimationFrame(loop);
});

const box = await (await page.$("canvas")).boundingBox();
for (const [fx, fy] of [[.5, .5], [.55, .5], [.45, .52], [.5, .45]]) {
  await page.evaluate(() => { window.__gaps = []; });
  await page.mouse.move(box.x + box.width * fx, box.y + box.height * fy);
  await page.mouse.down(); await page.mouse.up();
  await page.waitForTimeout(2500);
  const gaps = await page.evaluate(() => window.__gaps.slice().sort((a, b) => b - a).slice(0, 5));
  const msg = await page.evaluate(() => document.body.innerText.match(/第[一二]项[^。\n]{0,40}|已选[^。\n]{0,40}/)?.[0] ?? "");
  console.log(`(${fx},${fy}) maxFrameGaps=[${gaps}] | ${msg}`);
}
await browser.close();
