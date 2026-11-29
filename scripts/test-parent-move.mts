// 「选中父级整组移动」的页面实测（src/Feudal3dAssembly.tsx 的 assemblyMoveTarget / canMoveComponent）。
//   1) 顶层子装配（左前腿总成）：选中后移动，整组跟着走；
//   2) 嵌套子装配（左前腿总成 挂进 机身总成）：选中后移动，只动这条腿，
//      上级机身总成和里面的底盘等其他件不动。
// 用法：npx tsx scripts/test-parent-move.mts   —— 5183 没在跑会自动拉起 Vite，结束时只关掉自己拉起的那个。
import { chromium } from "playwright";
import { readFileSync } from "node:fs";
import { spawn, execSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const DIR = dirname(fileURLToPath(import.meta.url));
const PAGE = "http://127.0.0.1:5183/";

async function ensurePage(): Promise<() => void> {
  const up = () => fetch(PAGE, { signal: AbortSignal.timeout(2000) }).then((r) => r.ok).catch(() => false);
  if (await up()) return () => {};
  const child = spawn("npx", ["vite", "--host", "127.0.0.1"], { cwd: join(DIR, ".."), detached: true, stdio: "ignore", shell: true });
  for (let i = 0; i < 120 && !(await up()); i++) await new Promise((r) => setTimeout(r, 500));
  if (!(await up())) throw new Error("Vite 5183 起不来");
  console.log("（5183 没在跑，已临时拉起 Vite，测完关闭）");
  return () => { try { execSync(`taskkill /pid ${child.pid} /T /F`); } catch { /* 已退出 */ } };
}
const stopPage = await ensurePage();

const base = JSON.parse(readFileSync("E:/code/feudal3d/examples/quadruped/quadruped.f3d.json", "utf8"));
// 嵌套夹具：左前腿总成 挂进 机身总成
const nested = JSON.parse(JSON.stringify(base));
for (const c of nested.components) if (c.id === "左前腿总成") c.parentId = "机身总成";

const browser = await chromium.launch({ headless: true, args: ["--use-angle=d3d11", "--enable-gpu", "--ignore-gpu-blocklist", "--enable-unsafe-swiftshader"] });
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
page.on("pageerror", (e) => console.log("[pageerror]", e.message));
await page.route("**/api/**", (route) => route.fulfill({ status: 503, contentType: "application/json", body: '{"success":false}' }));
await page.goto(PAGE, { waitUntil: "domcontentloaded", timeout: 120000 });
await page.waitForFunction(() => (document.querySelector("#root")?.childElementCount ?? 0) > 0, null, { timeout: 120000 });
await page.evaluate(() => window.dispatchEvent(new CustomEvent("feudal3d-view", { detail: "assembly" })));
await page.waitForFunction(() => !!(window as any).__feudal3dAssembly?.setTransforms, null, { timeout: 120000 });

const pos = async (name: string): Promise<number[] | null> => await page.evaluate((n) => {
  const v = (window as any).__feudal3dR3f.view();
  let node: any = null; v.root.traverse((o: any) => { if (o.name === n) node = o; });
  if (!node) return null;
  node.updateWorldMatrix(true, false);
  const e = node.matrixWorld.elements;
  return [e[12], e[13], e[14]];
}, name);

let failed = 0;
async function openAndMove(label: string, snapshot: unknown) {
  const prev = await page.evaluate(() => (window as any).__feudal3dR3f?.view?.()?.root?.uuid ?? null);
  await page.evaluate((snap) => window.dispatchEvent(new CustomEvent("feudal3d-open-assembly", { detail: { snapshot: snap, requestId: "t-" + Math.random() } })), snapshot);
  await page.waitForFunction(({ prev }) => { const v = (window as any).__feudal3dR3f?.view?.(); return !!v?.root && v.root.uuid !== prev && v.root.children.length > 0; }, { prev }, { timeout: 120000 });
  await page.waitForTimeout(2500);
  // 开模型树、选中父级
  await page.locator('button[aria-haspopup="menu"][title*="项目"]').first().click();
  await page.waitForTimeout(450);
  const item = page.getByRole("menuitem", { name: "模型树", exact: true });
  if (await item.count()) await item.first().click(); else await page.keyboard.press("Escape");
  await page.waitForTimeout(600);
  await page.locator('[data-tree-id="左前腿总成"]').first().click();
  await page.waitForTimeout(800);
  const before = { leg: await pos("左前腿总成"), body: await pos("机身总成"), bridge: await pos("左前髋桥") };
  const input = page.locator('input[aria-label="相对原位姿偏移量"]');
  if (!(await input.count())) { failed++; console.log(`✗ ${label}：右侧面板没有「相对原位姿偏移量」输入框`); return; }
  await input.first().fill("50");
  await page.getByRole("button", { name: "应用", exact: true }).first().click();
  await page.waitForTimeout(1500);
  const after = { leg: await pos("左前腿总成"), body: await pos("机身总成"), bridge: await pos("左前髋桥") };
  const dx = (a: number[] | null, b: number[] | null) => a && b ? Math.round((a[0] - b[0]) * 1000) / 1000 : null;
  const legDx = dx(after.leg, before.leg), bodyDx = dx(after.body, before.body), bridgeDx = dx(after.bridge, before.bridge);
  const ok = legDx === 50 && bridgeDx === 50 && bodyDx === 0;
  if (!ok) failed++;
  console.log(`${ok ? "✓" : "✗"} ${label}：腿 dx=${legDx}（应 50）、髋桥 dx=${bridgeDx}（应 50）、机身 dx=${bodyDx}（应 0）`);
}

await openAndMove("顶层子装配整组移动", base);
await openAndMove("嵌套子装配只动自己", nested);

await browser.close();
stopPage();
console.log(failed ? `\n${failed} 项没过` : "\n全部通过");
process.exit(failed ? 1 : 0);
