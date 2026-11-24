// 复现：装配页测量模式(K)下左键拖拽是否还能旋转视角——先验证 K 真的进了测量
import { chromium } from "file:///E:/code/ts-assistant/node_modules/playwright/index.mjs";
import { PNG } from "file:///E:/code/ts-assistant/node_modules/pngjs/lib/png.js";

function diffPct(a, b) {
  const A = PNG.sync.read(a), B = PNG.sync.read(b);
  if (A.width !== B.width || A.height !== B.height) return 1;
  let diff = 0;
  for (let i = 0; i < A.data.length; i += 4) {
    if (Math.abs(A.data[i] - B.data[i]) > 12 || Math.abs(A.data[i + 1] - B.data[i + 1]) > 12 || Math.abs(A.data[i + 2] - B.data[i + 2]) > 12) diff++;
  }
  return diff / (A.width * A.height);
}

const browser = await chromium.launch({ headless: true, executablePath: "C:/Users/Administrator/AppData/Local/ms-playwright/chromium_headless_shell-1254/chrome-headless-shell-win64/chrome-headless-shell.exe" });
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
await page.goto("http://localhost:5183/", { waitUntil: "domcontentloaded" });
await page.waitForTimeout(2500);

await page.evaluate(() => window.dispatchEvent(new CustomEvent("feudal3d-view", { detail: "assembly" })));
await page.waitForSelector('input[accept=".json,.f3d.json"]', { state: "attached", timeout: 15000 });
await page.setInputFiles('input[accept=".json,.f3d.json"]', "E:/code/feudal3d/examples/quadruped/quadruped.f3d.json");
await page.waitForSelector("canvas", { timeout: 60000 });
await page.waitForTimeout(8000);

const canvas = await page.$("canvas");
const box = await canvas.boundingBox();
const cx = box.x + box.width / 2, cy = box.y + box.height / 2;
const shot = () => page.screenshot({ type: "png", clip: box });
const measureOn = async () => await page.evaluate(() => document.body.innerText.includes("点面测量"));

async function drag() {
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  for (let i = 1; i <= 10; i++) { await page.mouse.move(cx + i * 18, cy + i * 6); await page.waitForTimeout(30); }
  await page.mouse.up();
  await page.waitForTimeout(400);
}

console.log("measure before K:", await measureOn());
await page.keyboard.press("k");
await page.waitForTimeout(800);
console.log("measure after K:", await measureOn());

const m0 = await shot();
await drag();
const m1 = await shot();
console.log("measure drag diff:", (diffPct(m0, m1) * 100).toFixed(2) + "%");

// 再测一次在模型面上按下拖
await page.keyboard.press("k"); // 出测量
await page.waitForTimeout(500);
console.log("measure after 2nd K:", await measureOn());
const s0 = await shot();
await drag();
const s1 = await shot();
console.log("normal drag diff:", (diffPct(s0, s1) * 100).toFixed(2) + "%");

await browser.close();
