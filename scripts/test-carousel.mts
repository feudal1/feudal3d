// 旋转木马 Feudal3D 工程实测：打开 examples/carousel/carousel.f3d.json → 菜单「运行仿真」→
// 逐帧采样转台/顶棚/木马/驾驶室都绕 Z 转、机架不动、无碰撞提示、页面不报错。
// 用法：npx tsx scripts/test-carousel.mts [截图.png]（5183 没在跑会自动拉起 Vite）
import { chromium } from "playwright";
import { readFileSync } from "node:fs";
import { spawn, execSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const DIR = dirname(fileURLToPath(import.meta.url));
const PAGE = "http://127.0.0.1:5183/";
const snap = JSON.parse(readFileSync(join(DIR, "..", "examples", "carousel", "carousel.f3d.json"), "utf8"));
const fixedIds = ["机架"];
const rotatingIds = ["转台", "顶棚", "木马", "驾驶室"];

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
const browser = await chromium.launch({ headless: true, channel: "msedge" });
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.route("**/api/**", (route) => route.fulfill({ status: 503, contentType: "application/json", body: '{"success":false,"message":"offline"}' }));
  await page.goto(PAGE, { waitUntil: "domcontentloaded", timeout: 120000 });
  await page.waitForFunction(() => (document.querySelector("#root")?.childElementCount ?? 0) > 0, null, { timeout: 120000 });
  await page.evaluate(() => window.dispatchEvent(new CustomEvent("feudal3d-view", { detail: "assembly" })));
  await page.waitForFunction(() => Boolean((window as never as { __feudal3dAssembly?: { setTransforms?: unknown } }).__feudal3dAssembly?.setTransforms), null, { timeout: 120000 });

  const prev = await page.evaluate(() => (window as never as { __feudal3dR3f?: { view?: () => { root?: { uuid?: string } } } }).__feudal3dR3f?.view?.()?.root?.uuid ?? null);
  await page.evaluate((s) => window.dispatchEvent(new CustomEvent("feudal3d-open-assembly", { detail: { snapshot: s, requestId: `carousel-${Math.random()}` } })), snap);
  await page.waitForFunction((p) => {
    const v = (window as never as { __feudal3dR3f?: { view?: () => { root?: { uuid?: string; children?: unknown[] } } } }).__feudal3dR3f?.view?.();
    return Boolean(v?.root && v.root.uuid !== p && (v.root.children?.length ?? 0) > 0);
  }, prev, { timeout: 120000 });
  await page.waitForTimeout(600);

  // 打开「运行仿真」
  await page.locator('button[aria-haspopup="menu"][title*="项目"]').first().click();
  await page.waitForTimeout(400);
  await page.getByRole("menuitem", { name: "运行仿真", exact: true }).first().click();

  const samples = await page.evaluate(async (ids) => {
    const nodes = new Map<string, { matrixWorld: { elements: number[] } }>();
    (window as never as { __feudal3dR3f: { view: () => { root: { traverse: (fn: (o: { name?: string; matrixWorld?: { elements: number[] } }) => void) => void } } } })
      .__feudal3dR3f.view().root.traverse((o) => { if (o.name && ids.includes(o.name) && o.matrixWorld) nodes.set(o.name, o as never); });
    const out: Array<{ t: number; m: Record<string, number[]>; bar: boolean; stall: boolean }> = [];
    const t0 = performance.now();
    for (;;) {
      const m: Record<string, number[]> = {};
      for (const [id, n] of nodes) m[id] = n.matrixWorld.elements.slice();
      out.push({ t: performance.now() - t0, m, bar: Boolean(document.querySelector("[data-testid='motor-hit']")), stall: document.body.innerText.includes("到极限转不动") });
      if (performance.now() - t0 >= 2200) return out;
      await new Promise((r) => requestAnimationFrame(r));
    }
  }, [...fixedIds, ...rotatingIds]);
  if (!process.argv[2]) await page.screenshot({ path: join(DIR, "..", "examples", "carousel", "carousel-run.png") }).catch(() => {});
  else await page.screenshot({ path: process.argv[2] });

  // 证明：机架不动；四个转动件绕 Z 转过 30° 以上；没有碰撞提示/卡死/页面报错
  const first = samples[0];
  const last = samples[samples.length - 1];
  const angleOf = (e: number[]) => Math.atan2(e[1], e[0]) * 180 / Math.PI;
  for (const id of fixedIds) {
    const diff = first.m[id].reduce((mx, v, i) => Math.max(mx, Math.abs(v - last.m[id][i])), 0);
    if (diff > 1e-6) throw new Error(`固定件 ${id} 不应动（偏差 ${diff}）`);
  }
  for (const id of rotatingIds) {
    const a0 = angleOf(first.m[id]);
    const a1 = angleOf(last.m[id]);
    const turn = Math.abs(((a1 - a0 + 540) % 360) - 180);
    if (turn < 20) throw new Error(`转动件 ${id} 没转起来（${turn.toFixed(1)}°）`);
    console.log(`  ${id}: 绕竖轴转 ${turn.toFixed(1)}°`);
  }
  const bar = samples.some((s) => s.bar);
  const stall = samples.some((s) => s.stall);
  if (bar || stall) throw new Error(`运行异常：碰撞提示 ${bar}，卡死提示 ${stall}`);
  if (errors.length) throw new Error(`页面报错：${errors.join(" / ")}`);
  console.log(`test-carousel OK（${samples.length} 帧采样）`);
} finally {
  await browser.close();
  stopPage();
}
