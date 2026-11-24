// 真实鼠标点面 → 等“已选/曲面/点到零件”消息出现，量端到端毫秒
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

const box = await (await page.$("canvas")).boundingBox();
const cx = box.x, cy = box.y, w = box.width, h = box.height;

// 每点一次记录：down 后到“已选”文本出现的时间（MutationObserver 时间戳）
await page.evaluate(() => {
  window.__hit = 0;
  new MutationObserver(() => {
    if (window.__hit) return;
    const t = document.body.innerText;
    if (/已选|曲面量不了|点到零件|没有可测/.test(t)) window.__hit = performance.now();
  }).observe(document.body, { childList: true, subtree: true, characterData: true });
});

async function probe(fx, fy) {
  await page.evaluate(() => { window.__hit = 0; });
  const x = cx + w * fx, y = cy + h * fy;
  await page.mouse.move(x, y);
  const t0 = Date.now();
  await page.mouse.down();
  await page.mouse.up();
  const hit = await page.evaluate(async () => {
    const t = performance.now();
    while (performance.now() - t < 9000) { if (window.__hit) return Math.round(performance.now() - t); await new Promise(r => setTimeout(r, 30)); }
    return -1;
  });
  console.log(`(${fx},${fy}): selectMsg=${hit}ms total=${Date.now() - t0}ms`);
}

// 网格扫：先粗后细，覆盖不同零件
for (const [fx, fy] of [[.5, .5], [.42, .42], [.58, .58], [.5, .38], [.38, .55], [.62, .45], [.47, .62], [.53, .3]]) {
  await probe(fx, fy);
}
await browser.close();
