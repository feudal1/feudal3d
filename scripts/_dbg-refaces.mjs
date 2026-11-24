import { chromium } from "file:///E:/code/ts-assistant/node_modules/playwright/index.mjs";
import { readFileSync } from "node:fs";

const proj = JSON.parse(readFileSync("E:/code/feudal3d/examples/quadruped/quadruped.f3d.json", "utf8"));
const bodies = [];
for (const [key, part] of Object.entries(proj.parts ?? {})) {
  for (const b of part.nativeBodies ?? []) bodies.push({ key: key.split("/").pop(), body: b });
}
console.log("native bodies:", bodies.length);

const browser = await chromium.launch({ headless: true, executablePath: "C:/Users/Administrator/AppData/Local/ms-playwright/chromium_headless_shell-1254/chrome-headless-shell-win64/chrome-headless-shell.exe" });
const page = await browser.newPage({ viewport: { width: 800, height: 600 } });
await page.goto("http://localhost:5183/", { waitUntil: "domcontentloaded" });
await page.waitForTimeout(3000);

const rows = await page.evaluate(async (items) => {
  const rm = await import("/src/feudal3dReferenceMeasure.ts");
  const nat = await import("/src/feudal3dNative.ts");
  const out = [];
  for (const it of items) {
    try {
      const t0 = performance.now();
      const geo = nat.bodyGeometry(it.body);
      const t1 = performance.now();
      const t2 = performance.now();
      rm.refFacesOf(geo);
      const t3 = performance.now();
      const tris = geo.getAttribute("position").count / 3;
      out.push({ key: it.key, tris: Math.floor(tris), geoMs: Math.round(t1 - t0), refMs: Math.round(t3 - t2) });
    } catch (e) { out.push({ key: it.key, err: String(e).slice(0, 60) }); }
  }
  return out;
}, bodies);
rows.sort((a, b) => (b.refMs ?? 0) - (a.refMs ?? 0));
for (const r of rows.slice(0, 20)) console.log(JSON.stringify(r));
await browser.close();
