// 「电机仿真运行中的碰撞提示」的页面实测（src/Feudal3dAssembly.tsx 的 scheduleMotorHitCheck）。
//   1) 摇杆路径上放了挡块的四杆：开电机后应弹出碰撞提示、退回并暂停；
//      「忽略这一对」后继续转、不再报这一对；「回弹」后整个仿真倒着退、提示条消失。
//   2) 干净的机构（曲柄摇杆、不等速双曲柄、双摇杆）：开电机转几秒，不应有任何碰撞提示，且确实在动。
// 模型夹具在 scripts/test-motor-hit/（mech_course_3d 课用模型的副本，带铰链和电机）。
// 用法：npx tsx scripts/test-motor-hit.mts   —— 5183 没在跑会自动拉起 Vite，结束时只关掉自己拉起的那个。
import { chromium } from "playwright";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { spawn, execSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import Module from "manifold-3d";
import { evaluateNativeBody } from "../src/feudal3dSolidKernel.ts";
import type { NativeBody } from "../src/feudal3dNative.ts";

const DIR = dirname(fileURLToPath(import.meta.url));
const FIX = join(DIR, "test-motor-hit");
const OUT = join(FIX, "out");
mkdirSync(OUT, { recursive: true });
const PAGE = "http://127.0.0.1:5183/";

// 页面没在跑就拉起 Vite（测试屏蔽 /api/**，不需要 8794 接口，起 dev:web 就够）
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

const kernel = await (Module as unknown as () => Promise<{ setup: () => void }>)();
kernel.setup();

// ---- 带挡块的四杆：挡块放在摇杆中段会经过的地方（D=(100,0)，摇杆角约 125° 处）。
// z 只盖摇杆所在的中层（约 12~24）：曲柄下层、连杆上层都碰不到它，接触区就是一整段连续区间，
// 「回弹」倒着退能稳定退出去——全层高的挡块会被摇杆和连杆从两个角度夹着撞，干净缝只有几度，
// 回弹点完几十毫秒就再撞，没法当断言用。
const base = JSON.parse(readFileSync(join(FIX, "fourbar.f3d.json"), "utf8"));
const block: NativeBody = {
  type: "extrusion", name: "挡块",
  origin: [0, 0, 12], x: [1, 0, 0], y: [0, 1, 0], axis: [0, 0, 1], depth: 12,
  loops: [[[-10, -10], [10, -10], [10, 10], [-10, 10]]],
  color: "#e25822",
} as NativeBody;
(block as { evaluated?: unknown }).evaluated = evaluateNativeBody(kernel, { ...block, evaluated: undefined });
const blocked = {
  ...base,
  components: [...base.components, { id: "挡块-1", parentId: "", name: "挡块-1", path: "feudal3d:挡块", configuration: "默认", assembly: false, suppressed: false, hidden: false, fixed: true, transformSI: [1, 0, 0, 0, 1, 0, 0, 0, 1, 0.0685, 0.045, 0, 1] }],
  parts: { ...base.parts, "feudal3d:挡块|默认": { nativeBodies: [block] } },
  motors: base.motors.map((m: object) => ({ ...m })),
};

const browser = await chromium.launch({ headless: true, args: ["--use-angle=d3d11", "--enable-gpu", "--ignore-gpu-blocklist", "--enable-unsafe-swiftshader"] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
page.on("pageerror", (e) => console.log("[pageerror]", e.message));
await page.route("**/api/**", (route) => route.fulfill({ status: 503, contentType: "application/json", body: '{"success":false,"message":"offline"}' }));
await page.goto(PAGE, { waitUntil: "domcontentloaded", timeout: 120000 });
await page.waitForFunction(() => (document.querySelector("#root")?.childElementCount ?? 0) > 0, null, { timeout: 120000 });
await page.evaluate(() => window.dispatchEvent(new CustomEvent("feudal3d-view", { detail: "assembly" })));
await page.waitForFunction(() => !!(window as any).__feudal3dAssembly?.setTransforms, null, { timeout: 120000 });

let failed = 0;
async function clickMenuItem(name: string): Promise<boolean> {
  // 装配页顶栏的「更多▾」；等界面把菜单画出来再找
  await page.locator('button[aria-haspopup="menu"][title*="项目"]').first().click();
  await page.waitForTimeout(450);
  const item = page.getByRole("menuitem", { name, exact: true });
  if (!(await item.count())) { await page.keyboard.press("Escape"); return false; }
  await item.first().click();
  return true;
}
const crankTurn = () => page.evaluate(() => {
  const v = (window as any).__feudal3dR3f.view();
  let node: any = null; v.root.traverse((o: any) => { if (o.name === "曲柄-1") node = o; });
  const e = node.matrixWorld.elements; return (Math.atan2(e[1], e[0]) * 180 / Math.PI + 360) % 360;
});

const wrap = (d: number) => ((d + 540) % 360) - 180;

async function openAndRun(label: string, snapshot: unknown, seconds: number) {
  const prev = await page.evaluate(() => (window as any).__feudal3dR3f?.view?.()?.root?.uuid ?? null);
  await page.evaluate((snap) => window.dispatchEvent(new CustomEvent("feudal3d-open-assembly", { detail: { snapshot: snap, requestId: "t-" + Math.random() } })), snapshot);
  await page.waitForFunction(({ prev }) => { const v = (window as any).__feudal3dR3f?.view?.(); return !!v?.root && v.root.uuid !== prev && v.root.children.length > 0; }, { prev }, { timeout: 120000 });
  await page.waitForTimeout(800);
  // 菜单里的「运行仿真」：全部电机开跑（不必进出电机模式）
  if (!(await clickMenuItem("运行仿真"))) throw new Error("没找到菜单项「运行仿真」");
  const status = await page.getByText(/电机仿真运行中|碰撞行程实测|铰链连杆/).allInnerTexts().catch(() => [] as string[]);
  const t0 = await crankTurn();
  await page.waitForTimeout(600);
  const t0b = await crankTurn();
  const dir = Math.sign(wrap(t0b - t0)) || 1; // 电机转一圈多以后 wrap 会吃掉真实方向，取开跑后短窗里的转向
  const hit = await page.waitForSelector("[data-testid='motor-hit']", { timeout: seconds * 1000 }).then((el) => el.innerText()).catch(() => null);
  const t1 = await crankTurn();
  console.log(`\n[${label}] 开跑提示：${status.join(" | ").slice(0, 160)}`);
  console.log(`[${label}] 曲柄角 ${t0.toFixed(1)}° → ${t1.toFixed(1)}°（方向 ${dir > 0 ? "+" : "-"}）`);
  await clickMenuItem("停止仿真");
  await page.waitForTimeout(300);
  return { hit, dir };
}

// 1) 干净的三个：不该有提示
for (const id of ["fourbar", "double_crank", "double_rocker"]) {
  const { hit } = await openAndRun(id, JSON.parse(readFileSync(join(FIX, `${id}.f3d.json`), "utf8")), 8);

  const ok = hit === null;
  if (!ok) failed++;
  console.log(`${ok ? "✓" : "✗"} ${id}：${hit ? "出现了碰撞提示「" + hit.replace(/\s+/g, " ").slice(0, 120) + "」" : "8 秒内没有碰撞提示"}`);
}

// 2) 带挡块的：应当弹提示
const { hit } = await openAndRun("blocked", blocked, 30);
if (!hit) { failed++; console.log("✗ blocked：30 秒内没有出现碰撞提示"); }
else {
  console.log("✓ blocked：弹出提示「" + hit.replace(/\s+/g, " ") + "」");
  const a = await crankTurn(); await page.waitForTimeout(1500); const b = await crankTurn();
  console.log(`  暂停中曲柄角 ${a.toFixed(1)}° / 1.5 秒后 ${b.toFixed(1)}°（应当不动）`);
  writeFileSync(join(OUT, "hit.png"), await page.screenshot());
  await page.getByRole("button", { name: "忽略这一对", exact: true }).click();
  await page.waitForTimeout(300);
  const again = await page.$("[data-testid='motor-hit']");
  const c = await crankTurn(); await page.waitForTimeout(2500); const d = await crankTurn();
  const ok = !again && Math.abs(d - c) > 1;
  if (!ok) failed++;
  console.log(`${ok ? "✓" : "✗"} 点「忽略这一对」后：提示条${again ? "还在" : "消失"}，曲柄角 ${c.toFixed(1)}° → ${d.toFixed(1)}°（应继续转）`);
  writeFileSync(join(OUT, "after_ignore.png"), await page.screenshot());
}
// 3) 「回弹」：电机方向取反、整个仿真倒着转。挡块只盖摇杆一层、接触区是一整段连续区间，
//    倒着退一次就该出去很远；留重试兜底——碰撞检查是稀疏松采，退回的净位姿偶尔贴着边界，
//    反着走几度又真撞上（正常再检），再点一次就行，用户实际操作也是这样。
//    判定：每轮提示条要消掉、曲柄要反着动（方向参照开跑短窗采样），累计退出 8° 算通过。
await clickMenuItem("停止仿真");
const { hit: hit2, dir: fwd } = await openAndRun("blocked-again", blocked, 30);
if (!hit2) { failed++; console.log("✗ 第二次没有弹提示"); }
else {
  let backed = 0, sawClear = false, tries = 0;
  for (; tries < 6 && backed < 8; tries++) {
    if (!(await page.$("[data-testid='motor-hit']"))) break;   // 已经退出来在跑了
    await page.getByRole("button", { name: "回弹", exact: true }).click();
    const samples: { a: number; bar: boolean }[] = await page.evaluate(async () => {
      const v = (window as any).__feudal3dR3f.view();
      let node: any = null; v.root.traverse((o: any) => { if (o.name === "曲柄-1") node = o; });
      const out: { a: number; bar: boolean }[] = [];
      const t0 = performance.now();
      while (performance.now() - t0 < 700) {
        const e = node.matrixWorld.elements;
        out.push({ a: (Math.atan2(e[1], e[0]) * 180 / Math.PI + 360) % 360, bar: !!document.querySelector("[data-testid='motor-hit']") });
        await new Promise((r) => setTimeout(r, 25));
      }
      return out;
    });
    const e0 = samples[0].a;
    let d = 0;
    for (const s of samples) { const dd = wrap(s.a - e0); if (Math.abs(dd) > Math.abs(d)) d = dd; if (!s.bar) sawClear = true; }
    if (Math.abs(d) > 2 && Math.sign(d) === -fwd) backed += Math.abs(d);
    console.log(`  回弹第 ${tries + 1} 次：本轮位移 ${d.toFixed(1)}°，累计退出 ${backed.toFixed(1)}°，提示条还在=${samples[samples.length - 1].bar}`);
  }
  const ok = sawClear && backed >= 8;
  if (!ok) failed++;
  console.log(`${ok ? "✓" : "✗"} 回弹：${tries} 次累计退出 ${backed.toFixed(1)}°（应 ≥8°），提示条${sawClear ? "消过" : "一直没消"}`);
}
await clickMenuItem("停止仿真");
await browser.close();
stopPage();
console.log(failed ? `\n${failed} 项没过` : "\n全部通过");
process.exit(failed ? 1 : 0);
