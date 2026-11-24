// 测：装配页测量模式真实鼠标点面，记录按下→面板消息更新的耗时
import { chromium } from "file:///E:/code/ts-assistant/node_modules/playwright/index.mjs";

const browser = await chromium.launch({ headless: true, executablePath: "C:/Users/Administrator/AppData/Local/ms-playwright/chromium_headless_shell-1254/chrome-headless-shell-win64/chrome-headless-shell.exe" });
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
await page.goto("http://localhost:5183/", { waitUntil: "domcontentloaded" });
await page.waitForTimeout(2500);
await page.evaluate(() => window.dispatchEvent(new CustomEvent("feudal3d-view", { detail: "assembly" })));
await page.setInputFiles('input[accept=".json,.f3d.json"]', "E:/code/feudal3d/examples/quadruped/quadruped.f3d.json");
await page.waitForSelector("canvas", { timeout: 60000 });
await page.waitForTimeout(10000);

await page.mouse.click(640, 400); // 先聚焦画布
await page.keyboard.press("k");
await page.waitForTimeout(400);
const panel = await page.evaluate(() => document.body.innerText.includes("点面测量") || document.body.innerText.includes("测量"));
console.log("measure panel up:", panel);

// 挂观察器：body 文本变化即记时间
await page.evaluate(() => {
  window.__lastChange = 0; window.__lastText = document.body.innerText;
  new MutationObserver(() => { const t = document.body.innerText; if (t !== window.__lastText) { window.__lastText = t; window.__lastChange = performance.now(); } })
    .observe(document.body, { childList: true, subtree: true, characterData: true });
});

const box = await (await page.$("canvas")).boundingBox();
for (const [fx, fy] of [[.5, .5], [.4, .45], [.6, .5], [.45, .55], [.55, .4]]) {
  const x = box.x + box.width * fx, y = box.y + box.height * fy;
  const t0 = Date.now();
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.up();
  // 等 DOM 变化（选面成功会改消息/面板）
  const r = await page.evaluate(async (start) => {
    const t = performance.now();
    while (performance.now() - t < 8000) {
      if (window.__lastChange > 0) return Math.round(performance.now() - t);
      await new Promise(r => setTimeout(r, 50));
    }
    return -1;
  });
  const msg = await page.evaluate(() => (document.body.innerText.match(/已选[^。\n]{0,40}|请点[^。\n]{0,30}|这类曲面[^。\n]{0,20}|距离[^。\n]{0,30}/) || [""])[0]);
  console.log(`(${fx},${fy}): firstDomChange=${r}ms total=${Date.now() - t0}ms | ${msg}`);
  await page.evaluate(() => { window.__lastChange = 0; });
}
await browser.close();
