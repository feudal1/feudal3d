// 手摇双缸水枪在真实页面里的实测：打开模型 → 多角度截图 → 菜单「运行仿真」→ 页面内逐帧记曲柄/柱塞位姿，判：
//   1) 曲柄整圈连着转（走过的角度够）；
//   2) 柱塞位移 = r·cos(销的方向角)、不偏心、不转动——对苏格兰轭的闭式解；
//   3) 运行期间没有碰撞提示条、没有「到极限转不动」；
//   4) 页面没有报错。
// 顺带存几张截图（Temp/water-gun-crank/，不入库）。
// 用法：npx tsx scripts/test-water-gun-crank.mts —— 5183 没在跑会自动拉起 Vite，结束时只关掉自己拉起的那个。
import { chromium } from "playwright";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { spawn, execSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import * as THREE from "three";
import { worldMatrix } from "../src/feudal3dNative.ts";

const DIR = dirname(fileURLToPath(import.meta.url));
const MODEL = join(DIR, "..", "examples", "water-gun-crank", "water-gun-crank.f3d.json");
const OUT = join(DIR, "..", "Temp", "water-gun-crank");
mkdirSync(OUT, { recursive: true });
const PAGE = "http://127.0.0.1:5183/";
const R = 9; // 曲柄半径（mm）
const SECONDS = 8;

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

type Comp = { id: string; fixed?: boolean };
type Snap = { components: Comp[]; motors: { componentId: string; speedDegPerSec?: number }[] };
const snap = JSON.parse(readFileSync(MODEL, "utf8")) as Snap;
const ids = ["曲柄-1", "柱塞-1"];

const browser = await chromium.launch({ headless: true, args: ["--use-angle=d3d11", "--enable-gpu", "--ignore-gpu-blocklist", "--enable-unsafe-swiftshader"] });
const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
const pageErrors: string[] = [];
page.on("pageerror", (e) => pageErrors.push(e.message));
await page.route("**/api/**", (route) => route.fulfill({ status: 503, contentType: "application/json", body: '{"success":false,"message":"offline"}' }));
await page.goto(PAGE, { waitUntil: "domcontentloaded", timeout: 120000 });
await page.waitForFunction(() => (document.querySelector("#root")?.childElementCount ?? 0) > 0, null, { timeout: 120000 });
await page.evaluate(() => window.dispatchEvent(new CustomEvent("feudal3d-view", { detail: "assembly" })));
await page.waitForFunction(() => !!(window as any).__feudal3dAssembly?.setTransforms, null, { timeout: 120000 });

const prev = await page.evaluate(() => (window as any).__feudal3dR3f?.view?.()?.root?.uuid ?? null);
await page.evaluate((s) => window.dispatchEvent(new CustomEvent("feudal3d-open-assembly", { detail: { snapshot: s, requestId: "crank-" + Math.random() } })), snap);
await page.waitForFunction(({ prev }) => { const v = (window as any).__feudal3dR3f?.view?.(); return !!v?.root && v.root.uuid !== prev && v.root.children.length > 0; }, { prev }, { timeout: 120000 });
await page.waitForTimeout(1200);

/** 在页面里采一帧：各零件世界矩阵 */
const frame = () => page.evaluate(async ({ ids }) => {
  const nodes = new Map<string, any>();
  (window as any).__feudal3dR3f.view().root.traverse((o: any) => { if (ids.includes(o.name)) nodes.set(o.name, o); });
  const m: Record<string, number[]> = {};
  for (const [id, n] of nodes) m[id] = n.matrixWorld.elements.slice();
  return { m, bar: !!document.querySelector("[data-testid='motor-hit']"), stall: document.body.innerText.includes("到极限转不动") };
}, { ids });

const rest = await frame();
for (const id of ids) if (!rest.m[id]) throw new Error(`页面里没找到零件节点 ${id}`);
// 页面坐标 → 快照坐标（mm）
const T = new THREE.Matrix4().fromArray(rest.m[ids[0]]).multiply(worldMatrix(snap.components.find((c) => c.id === ids[0])!.transformSI).invert());
const toSnap = (e: number[]) => T.clone().invert().multiply(new THREE.Matrix4().fromArray(e));
const wrap = (d: number) => ((d % 360) + 540) % 360 - 180;
const radToDeg = (r: number) => (r * 180) / Math.PI;
const angOf = (m: THREE.Matrix4) => radToDeg(Math.atan2(m.elements[1], m.elements[0]));

let fitZoom = 1; // 页面「适应窗口」后的正交 zoom（整机 230 mm 刚好铺满画面）
/**
 * 把相机放到「从 dir 方向、dist 远处看 target」（都是页面坐标 mm：X 朝前、Z 朝上、摇轮在 -Y）再截图。
 * 页面默认正交投影，拉近相机不会放大，所以按「520 mm 看全机」的透视等效换算 zoom。
 */
async function shot(name: string, dir: number[], dist: number, target = [30, -4, 12]) {
  const pos = new THREE.Vector3(target[0], target[1], target[2]).addScaledVector(new THREE.Vector3(dir[0], dir[1], dir[2]).normalize(), 600);
  const p = pos.applyMatrix4(T), t = new THREE.Vector3(target[0], target[1], target[2]).applyMatrix4(T);
  const zoom = fitZoom * 520 / dist;
  await page.evaluate(({ p, t, zoom }) => {
    const v = (window as any).__feudal3dR3f.view();
    v.camera.position.set(p[0], p[1], p[2]);
    v.controls.target.set(t[0], t[1], t[2]);
    if (v.camera.isOrthographicCamera) { v.camera.zoom = zoom; v.camera.updateProjectionMatrix(); }
    v.controls.update();
  }, { p: p.toArray(), t: t.toArray(), zoom });
  await page.waitForTimeout(700);
  const file = join(OUT, `${name}.png`);
  writeFileSync(file, await page.screenshot());
  console.log(`截图 ${file}`);
}

await page.evaluate(() => (window as any).__feudal3dAssembly.fit());
await page.waitForTimeout(700);
fitZoom = await page.evaluate(() => (window as any).__feudal3dR3f.view().camera.zoom as number);
writeFileSync(join(OUT, "00-打开后默认视角.png"), await page.screenshot());
await shot("01-右前上·摇轮侧", [0.75, -0.55, 0.9], 520);
await shot("02-正右·看进曲轴箱", [0.1, -1, 0.12], 430);
await shot("03-左前上", [-0.8, 0.6, 0.9], 520);
await shot("04-俯视", [0.001, -0.001, 1], 520);
await shot("05-正前", [1, -0.3, 0.25], 520);

await shot("08-近景·前缸头与阀盖", [0.6, -0.8, 0.5], 150, [62, 0, 12]);
await shot("09-近景·曲轴箱", [0.35, -1, 0.35], 170, [0, -12, 5]);
// 隐藏泵体（含水舱）和枪管：看阀芯、柱塞、曲柄销的装配
await page.evaluate(() => (window as any).__feudal3dAssembly.setHidden(["泵体-1", "枪管-1", "喷嘴-1"]));
await shot("10-剖视·隐藏泵体和枪管", [0.6, -0.7, 0.6], 330, [0, -4, 10]);
await shot("11-剖视·正右", [0.1, -1, 0.1], 330, [0, -4, 10]);
await page.evaluate(() => (window as any).__feudal3dAssembly.setHidden(null));
await page.waitForTimeout(300);

async function clickMenuItem(name: string): Promise<boolean> {
  await page.locator('button[aria-haspopup="menu"][title*="项目"]').first().click();
  await page.waitForTimeout(450);
  const item = page.getByRole("menuitem", { name, exact: true });
  if (!(await item.count())) { await page.keyboard.press("Escape"); return false; }
  await item.first().click();
  return true;
}

if (!(await clickMenuItem("运行仿真"))) throw new Error("没找到菜单项「运行仿真」");
// 相机先摆到摇轮侧再采样，运行中的截图能看见曲柄销在轭槽里滑动
await shot("06-运行中·摇轮侧", [0.55, -0.6, 0.8], 430);
await shot("07-运行中·正右", [0.1, -1, 0.1], 400);
const err0 = pageErrors.length;
const t0 = Date.now();
const samples: { m: Record<string, number[]>; bar: boolean; stall: boolean }[] = [];
while (Date.now() - t0 < SECONDS * 1000) {
  samples.push(await frame());
  await page.waitForTimeout(16);
}
await clickMenuItem("停止仿真");
await page.waitForTimeout(400);

const moved: Record<string, { rot: number; pos: number }> = {};
const restM = Object.fromEntries(ids.map((id) => [id, toSnap(rest.m[id])])) as Record<string, THREE.Matrix4>;
// 机构住在机架（泵体）局部 XY 上：曲柄角、柱塞位移都换到机架坐标里量
const groundInv = worldMatrix(snap.components.find((c) => c.id === "泵体-1")!.transformSI).invert();
let maxDx = 0, maxDy = 0, maxTilt = 0, travel = 0, bar = false, stall = false;
let prevQ: number | null = null;
const reach = { min: Infinity, max: -Infinity };
for (const s of samples) {
  bar ||= s.bar; stall ||= s.stall;
  const crank = groundInv.clone().multiply(toSnap(s.m["曲柄-1"])), plunger = groundInv.clone().multiply(toSnap(s.m["柱塞-1"]));
  for (const id of ids) {
    const now = toSnap(s.m[id]), q = new THREE.Quaternion().setFromRotationMatrix(restM[id].clone().invert().multiply(now));
    const mv = moved[id] ?? (moved[id] = { rot: 0, pos: 0 });
    mv.rot = Math.max(mv.rot, radToDeg(2 * Math.acos(Math.min(1, Math.abs(q.w)))));
    mv.pos = Math.max(mv.pos, now.elements[12] - restM[id].elements[12]);
  }
  const q = angOf(crank);
  if (prevQ !== null) travel += Math.abs(wrap(q - prevQ));
  prevQ = q;
  const px = plunger.elements[12], py = plunger.elements[13];
  maxDx = Math.max(maxDx, Math.abs(px - R * Math.cos((q * Math.PI) / 180)));
  maxDy = Math.max(maxDy, Math.abs(py));
  const pe = plunger.elements; // three 的 elements 是列主序：m11=e[0]、m22=e[5]、m13=e[8]、m21=e[1]
  maxTilt = Math.max(maxTilt, Math.abs(pe[0] - 1), Math.abs(pe[5] - 1), Math.abs(pe[8]), Math.abs(pe[1]));
  reach.min = Math.min(reach.min, px); reach.max = Math.max(reach.max, px);
}
const speed = snap.motors[0].speedDegPerSec ?? 60;
const okTravel = travel >= 0.5 * speed * (SECONDS - 1);
const okMove = ids.every((id) => moved[id].rot >= 1 || moved[id].pos >= 0.5);
const okKin = maxDx < 0.05 && maxDy < 0.05 && maxTilt < 0.05;
const errs = pageErrors.slice(err0);
const ok = okTravel && okMove && okKin && !bar && !stall && !errs.length;
console.log(`\n${ok ? "✓" : "✗"} 手摇双缸水枪：${samples.length} 帧，曲柄走过 ${travel.toFixed(0)}°（应 ≥ ${(0.5 * speed * (SECONDS - 1)).toFixed(0)}°）${bar ? "，出现碰撞提示" : ""}${stall ? "，出现「到极限转不动」" : ""}${errs.length ? "，页面报错 " + errs.join(" / ") : ""}`);
console.log(`  运动${okMove ? "" : "（有零件没动）"}：` + ids.map((id) => `${id} 转 ${moved[id].rot.toFixed(1)}° 移 ${moved[id].pos.toFixed(2)}mm`).join("，"));
console.log(`  对闭式解${okKin ? "" : "（超差）"}：柱塞位移对 r·cosθ 最大偏差 ${maxDx.toFixed(4)} mm，横向偏心 ${maxDy.toFixed(4)} mm，柱塞姿态偏离单位阵 ${maxTilt.toFixed(4)}；柱塞 x 范围 ${reach.min.toFixed(2)}..${reach.max.toFixed(2)}（应 ±${R}）`);
await browser.close();
stopPage();
console.log(ok ? "\n页面实测通过" : "\n页面实测没过");
process.exit(ok ? 0 : 1);
