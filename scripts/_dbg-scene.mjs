import { chromium } from "file:///E:/code/ts-assistant/node_modules/playwright/index.mjs";
const browser = await chromium.launch({ headless: true, executablePath: "C:/Users/Administrator/AppData/Local/ms-playwright/chromium_headless_shell-1254/chrome-headless-shell-win64/chrome-headless-shell.exe" });
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
await page.goto("http://localhost:5183/", { waitUntil: "domcontentloaded" });
await page.waitForTimeout(2500);
await page.evaluate(() => window.dispatchEvent(new CustomEvent("feudal3d-view", { detail: "assembly" })));
await page.setInputFiles('input[accept=".json,.f3d.json"]', "E:/code/feudal3d/examples/quadruped/quadruped.f3d.json");
await page.waitForSelector("canvas", { timeout: 60000 });
await page.waitForTimeout(10000);
const out = await page.evaluate(() => {
  const cs = [...document.querySelectorAll("canvas")];
  const info = cs.map(c => ({ keys: Object.getOwnPropertyNames(c).filter(k => /r3f|three|store|scene/i.test(k)) }));
  // 尝试所有 canvas 上可疑属性
  for (const c of cs) {
    for (const k of Object.getOwnPropertyNames(c)) {
      const v = c[k];
      const store = v?.store ?? v?.getState ? v : v?.root?.store;
      const st = store?.getState?.() ?? store;
      const scene = st?.scene;
      if (scene?.traverse) {
        const rows = [];
        scene.traverse(o => {
          if (!o.isMesh) return;
          const p = o.geometry?.getAttribute?.("position");
          if (p) rows.push({ comp: String(o.userData.componentId || "?").split("/").pop().slice(0, 24), tris: Math.floor(p.count / 3) });
        });
        rows.sort((a, b) => b.tris - a.tris);
        return { via: k, meshes: rows.length, total: rows.reduce((s, r) => s + r.tris, 0), top: rows.slice(0, 12) };
      }
    }
  }
  return { info };
});
console.log(JSON.stringify(out, null, 1).slice(0, 3000));
await browser.close();
