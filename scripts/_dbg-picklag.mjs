// 测：装配页测量模式下点面，pointerdown/pointerup 各自堵主线程多久
import { chromium } from "file:///E:/code/ts-assistant/node_modules/playwright/index.mjs";

const browser = await chromium.launch({ headless: true, executablePath: "C:/Users/Administrator/AppData/Local/ms-playwright/chromium_headless_shell-1254/chrome-headless-shell-win64/chrome-headless-shell.exe" });
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
await page.goto("http://localhost:5183/", { waitUntil: "domcontentloaded" });
await page.waitForTimeout(2500);
await page.evaluate(() => window.dispatchEvent(new CustomEvent("feudal3d-view", { detail: "assembly" })));
await page.waitForSelector('input[accept=".json,.f3d.json"]', { state: "attached", timeout: 15000 });
await page.setInputFiles('input[accept=".json,.f3d.json"]', "E:/code/feudal3d/examples/quadruped/quadruped.f3d.json");
await page.waitForSelector("canvas", { timeout: 60000 });
await page.waitForTimeout(10000);

const canvas = await page.$("canvas");
const box = await canvas.boundingBox();

// 找一个命中模型的点：从中心往四周扫，直到 raycast 命中
const hitPoint = await page.evaluate(([bx, by, bw, bh]) => {
  const c = document.querySelectorAll("canvas")[0];
  // 在画布上探测：用 three 的 raycast 太麻烦，直接试几个点看 cursor/pick 不好使；
  // 换个办法：直接中心打，四足机体基本占满画面
  return [bx + bw / 2, by + bh / 2];
}, [box.x, box.y, box.width, box.height]);
const [px, py] = hitPoint;

await page.keyboard.press("k");
await page.waitForTimeout(500);

// 注入长任务观测
await page.evaluate(() => {
  window.__long = [];
  new PerformanceObserver((list) => {
    for (const e of list.getEntries()) window.__long.push(Math.round(e.duration));
  }).observe({ entryTypes: ["longtask"] });
});

// 模拟真实按下→短暂停留→抬起（分两段测：down 的卡 与 up+高亮的卡）
async function timedClick() {
  return await page.evaluate(async ([x, y]) => {
    const c = document.querySelectorAll("canvas")[0];
    const out = {};
    const ev = (type, b) => c.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 1, pointerType: "mouse", button: 0, buttons: b, clientX: x, clientY: y }));
    let t0 = performance.now();
    ev("pointerdown", 1);
    out.downMs = Math.round(performance.now() - t0);
    await new Promise(r => setTimeout(r, 50));
    t0 = performance.now();
    ev("pointerup", 0);
    out.upMs = Math.round(performance.now() - t0);
    // 等重渲染/高亮落盘
    await new Promise(r => setTimeout(r, 300));
    return out;
  }, [px, py]);
}

for (let i = 0; i < 4; i++) {
  const r = await timedClick();
  const longs = await page.evaluate(() => { const l = window.__long.slice(); window.__long = []; return l; });
  console.log(`click${i}: down=${r.downMs}ms up=${r.upMs}ms longtasks=[${longs.join(",")}]`);
  // 换个位置，避免取消选中同一面
  await page.mouse.move(40 + i * 30, 40);
}
await browser.close();
