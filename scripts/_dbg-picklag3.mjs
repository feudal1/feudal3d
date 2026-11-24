// 零件编辑器：逐个方法计时，真实点面看哪步卡
import { chromium } from "file:///E:/code/ts-assistant/node_modules/playwright/index.mjs";

const browser = await chromium.launch({ headless: true, executablePath: "C:/Users/Administrator/AppData/Local/ms-playwright/chromium_headless_shell-1254/chrome-headless-shell-win64/chrome-headless-shell.exe" });
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
await page.goto("http://localhost:5183/", { waitUntil: "domcontentloaded" });
await page.waitForTimeout(2500);
// 模型页 = 默认页（装配没开时 engine 就在）
const has = await page.evaluate(() => !!window.__feudal3d);
console.log("engine:", has);
if (!has) { await browser.close(); process.exit(1); }

// 文档状态：空的话先做个盒子好有点的东西
const info = await page.evaluate(() => {
  const e = window.__feudal3d;
  return { mode: e.mode, solids: e.solids?.length, native: e.nativeSolids?.length, meshes: e.solids?.concat(e.nativeSolids ?? []).map(s => s.mesh?.geometry?.getAttribute("position")?.count / 3) };
});
console.log("doc:", JSON.stringify(info));

// 没有实体就插个盒子
if (!info.solids?.length && !info.native?.length) {
  await page.evaluate(() => { const e = window.__feudal3d; e.addBox?.() ?? e.insertBox?.(); });
  await page.waitForTimeout(1500);
}

// 包装计时
await page.evaluate(() => {
  const e = window.__feudal3d, times = {};
  const wrap = (name) => {
    const fn = e[name];
    if (typeof fn !== "function") return;
    e[name] = function (...a) {
      const t = performance.now(), r = fn.apply(this, a);
      times[name] = Math.max(times[name] ?? 0, performance.now() - t);
      return r;
    };
  };
  ["pickNearest", "pickAt", "applyFaceSelection", "repaint", "emit", "updateDims", "sketchPlaneOf",
   "refreshNativeBodyHighlight", "refreshFeatureHighlight", "isBackgroundClick", "noteSelectClick",
   "measureGeomOf", "pickMeasureAt", "faceNoOf", "nativeFeatureNameOf"].forEach(wrap);
  window.__times = times;
});

// 找引擎画布（有 data-engine 或最大那块）并点中心偏一点的位置
const box = await page.evaluate(() => {
  const cs = [...document.querySelectorAll("canvas")];
  const c = cs.find(x => x.dataset.engine) ?? cs[cs.length - 1];
  const r = c.getBoundingClientRect();
  return { x: r.x, y: r.y, w: r.width, h: r.height };
});
for (const [fx, fy] of [[.5, .45], [.52, .5], [.48, .55]]) {
  await page.evaluate(() => { for (const k in window.__times) delete window.__times[k]; });
  await page.mouse.move(box.x + box.w * fx, box.y + box.h * fy);
  await page.mouse.down(); await page.mouse.up();
  await page.waitForTimeout(1200); // 过双击判定期+渲染
  const t = await page.evaluate(() => Object.fromEntries(Object.entries(window.__times).map(([k, v]) => [k, Math.round(v)])));
  const msg = await page.evaluate(() => document.body.innerText.match(/已选择[^。\n]{0,40}|直径[^。\n]{0,20}|曲面/)?.[0] ?? "");
  console.log(`(${fx},${fy}):`, JSON.stringify(t), "|", msg);
}
await browser.close();
