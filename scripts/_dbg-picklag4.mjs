// 零件编辑器真大腿：灌 nativeBodies → 逐方法计时 → 真实点面
import { chromium } from "file:///E:/code/ts-assistant/node_modules/playwright/index.mjs";
import { readFileSync } from "node:fs";

const proj = JSON.parse(readFileSync("E:/code/feudal3d/examples/quadruped/quadruped.f3d.json", "utf8"));
const key = Object.keys(proj.parts ?? {}).find(k => k.includes("大腿双侧连杆") && !k.includes("左"));
console.log("part key:", key);
const bodies = proj.parts?.[key]?.nativeBodies;
console.log("bodies:", bodies?.length, "ops:", bodies?.map(b => b.operations?.length));

const browser = await chromium.launch({ headless: true, executablePath: "C:/Users/Administrator/AppData/Local/ms-playwright/chromium_headless_shell-1254/chrome-headless-shell-win64/chrome-headless-shell.exe" });
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
await page.goto("http://localhost:5183/", { waitUntil: "domcontentloaded" });
await page.waitForTimeout(2500);
await page.evaluate(() => window.dispatchEvent(new CustomEvent("feudal3d-view", { detail: "model" })));
await page.waitForTimeout(1500);
const has = await page.evaluate(() => !!window.__feudal3d);
console.log("engine:", has);

// 灌实体
const loadMs = await page.evaluate(async (bodiesJson) => {
  const e = window.__feudal3d;
  const t = performance.now();
  e.showNativeBodies(bodiesJson, () => {}, true);
  return Math.round(performance.now() - t);
}, bodies);
console.log("showNativeBodies:", loadMs, "ms");
await page.waitForTimeout(2000);
const stat = await page.evaluate(() => {
  const e = window.__feudal3d;
  return { solids: e.nativeSolids?.length, tris: e.nativeSolids?.map(s => s.mesh.geometry.getAttribute("position").count / 3) };
});
console.log("stat:", JSON.stringify(stat));

// 计时包装（含 raycast 级）
await page.evaluate(() => {
  const e = window.__feudal3d, times = {};
  const wrap = (o, name) => {
    const fn = o[name];
    if (typeof fn !== "function") return;
    o[name] = function (...a) { const t = performance.now(), r = fn.apply(this, a); times[name] = Math.max(times[name] ?? 0, performance.now() - t); return r; };
  };
  ["pickNearest", "pickAt", "applyFaceSelection", "repaint", "emit", "updateDims", "sketchPlaneOf",
   "refreshNativeBodyHighlight", "isBackgroundClick", "measureGeomOf", "pickMeasureAt", "faceNoOf",
   "updateSketchObjects", "updatePendingSketchObjects", "refreshCenterHover"].forEach(n => wrap(e, n));
  const R = e.raycaster.constructor.prototype;
  ["intersectObjects", "intersectObject"].forEach(n => wrap(R, n));
  window.__times = times;
});

const box = await page.evaluate(() => {
  const c = [...document.querySelectorAll("canvas")].find(x => x.dataset.engine) ?? [...document.querySelectorAll("canvas")].pop();
  const r = c.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height };
});
console.log("canvas:", JSON.stringify(box));
for (const [fx, fy] of [[.5, .5], [.55, .45], [.45, .55]]) {
  await page.evaluate(() => { for (const k in window.__times) delete window.__times[k]; });
  await page.mouse.move(box.x + box.w * fx, box.y + box.h * fy);
  const t0 = Date.now();
  await page.mouse.down(); await page.mouse.up();
  await page.waitForTimeout(1500);
  const t = await page.evaluate(() => Object.fromEntries(Object.entries(window.__times).map(([k, v]) => [k, Math.round(v)]).sort((a, b) => b[1] - a[1]).slice(0, 8)));
  const msg = await page.evaluate(() => document.body.innerText.match(/已选择[^。\n]{0,40}|直径[^。\n]{0,20}|曲面/)?.[0] ?? "");
  console.log(`(${fx},${fy}) wall=${Date.now() - t0}ms:`, JSON.stringify(t), "|", msg);
}
await browser.close();
