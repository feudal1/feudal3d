// 零件编辑器：select vs measure 模式下拖拽旋转（直接调引擎）
import { chromium } from "file:///E:/code/ts-assistant/node_modules/playwright/index.mjs";

const browser = await chromium.launch({ headless: true, executablePath: "C:/Users/Administrator/AppData/Local/ms-playwright/chromium_headless_shell-1254/chrome-headless-shell-win64/chrome-headless-shell.exe" });
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
await page.goto("http://localhost:5183/", { waitUntil: "domcontentloaded" });
await page.waitForFunction(() => window.__feudal3d?.cam, { timeout: 30000 });
await page.waitForTimeout(3000);

const cam = () => page.evaluate(() => ({ yaw: +window.__feudal3d.cam.yaw.toFixed(4), pitch: +window.__feudal3d.cam.pitch.toFixed(4), mode: window.__feudal3d.mode }));

async function dragOnEngine() {
  await page.evaluate(() => {
    const eng = window.__feudal3d;
    const c = eng.canvas;
    const r = c.getBoundingClientRect();
    const x0 = r.left + r.width / 2, y0 = r.top + r.height / 2;
    const ev = (type, x, y) => c.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 1, pointerType: "mouse", button: 0, buttons: type === "pointerup" ? 0 : 1, clientX: x, clientY: y }));
    ev("pointerdown", x0, y0);
    for (let i = 1; i <= 10; i++) ev("pointermove", x0 + i * 18, y0 + i * 6);
    ev("pointerup", x0 + 180, y0 + 60);
  });
  await page.waitForTimeout(300);
}

console.log("start:", JSON.stringify(await cam()));
await dragOnEngine();
console.log("select drag:", JSON.stringify(await cam()));

await page.evaluate(() => window.__feudal3d.enterMeasure());
await page.waitForTimeout(300);
console.log("after enterMeasure:", JSON.stringify(await cam()));

await dragOnEngine();
console.log("measure drag:", JSON.stringify(await cam()));

await browser.close();
