import { chromium } from "file:///E:/code/ts-assistant/node_modules/playwright/index.mjs";

const browser = await chromium.launch({ headless: true, executablePath: "C:/Users/Administrator/AppData/Local/ms-playwright/chromium_headless_shell-1254/chrome-headless-shell-win64/chrome-headless-shell.exe" });
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
await page.goto("http://localhost:5183/", { waitUntil: "domcontentloaded" });
await page.waitForFunction(() => window.__feudal3d?.cam, { timeout: 30000 });
await page.waitForTimeout(3000);

const info = await page.evaluate(() => {
  const eng = window.__feudal3d;
  return [...document.querySelectorAll("canvas")].map((c, i) => {
    let node = c.parentElement, chain = [];
    for (let d = 0; n = node, d < 8 && n; d++, node = n.parentElement) {
      const cs = getComputedStyle(n);
      chain.push(`${n.tagName}${n.id ? "#" + n.id : ""}.${(n.className?.toString() ?? "").slice(0, 50)} pos=${cs.position} zi=${cs.zIndex} pe=${cs.pointerEvents}`);
    }
    return { i, isDbg: c === eng.canvas, attrs: [...c.attributes].map(a => `${a.name}=${a.value.slice(0, 40)}`), chain };
  });
});
console.log(JSON.stringify(info, null, 2));
await browser.close();
