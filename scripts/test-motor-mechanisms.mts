// 「运行仿真」带动的机构在真实页面里的实测。模型是 mech_course_3d 九个机构的副本（scripts/test-motor-mechanisms/）：
// 苏格兰轭、牛头刨床急回、四槽 / 六槽槽轮、单万向节、双万向节、十字滑块联轴器、切比雪夫直线、珀西里尔直线，
// 外加课里原有的双曲柄、双摇杆（副本在 scripts/test-motor-hit/）、齿轮副、行星轮系——它们的电机走法在页面里都出过错，一并盯住。
// 每个模型：打开 → 菜单「运行仿真」→ 页面内逐帧记下各运动件的位姿，判：
//   1) 每个运动件都在动；
//   2) 位姿和机构学闭式解对得上——不是「在动」就行，动得必须对；
//   3) 运行期间没有碰撞提示、没有「到极限转不动」；
//   4) 页面没有报错。
// 顺带各存一张运行中的截图到 scripts/test-motor-mechanisms/out/。
// 用法：npx tsx scripts/test-motor-mechanisms.mts [模型id ...] —— 5183 没在跑会自动拉起 Vite，结束时只关掉自己拉起的那个。
import { chromium } from "playwright";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { spawn, execSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import * as THREE from "three";
import { worldMatrix } from "../src/feudal3dNative.ts";

const DIR = dirname(fileURLToPath(import.meta.url));
const FIX = join(DIR, "test-motor-mechanisms");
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

type Comp = { id: string; fixed?: boolean; hidden?: boolean; assembly?: boolean; suppressed?: boolean; transformSI: number[] };
type Motor = { componentId: string; speedDegPerSec?: number };
type Snap = { components: Comp[]; motors: Motor[] };
type Sample = { t: number; m: Record<string, number[]>; bar: boolean; stall: boolean };
type Mat = (id: string) => THREE.Matrix4;
type Model = {
  id: string;
  /** 模型副本所在的子目录；缺省 test-motor-mechanisms */
  from?: string;
  seconds: number;
  /** 主动件的累计转角从哪个角量起；缺省量平面机构绕 Z 的转角 */
  qOf?: (m: Mat) => number;
  /** 各运动件相对闭式解的误差（mm 或度），取整段运行里的最大值。travel = 主动件累计转过的角（带方向，度）；rest = 静止时的位姿 */
  check: (m: Mat, travel: number, rest: Mat) => Record<string, number>;
  /** 需要看整段轨迹的检查 */
  extra?: (samples: Sample[], toSnap: (e: number[]) => THREE.Matrix4) => Record<string, number>;
};

const wrap = (d: number) => ((d % 360) + 540) % 360 - 180;
const rad = (d: number) => (d * Math.PI) / 180;
const deg = (r: number) => (r * 180) / Math.PI;
const mat = (e: number[]) => new THREE.Matrix4().fromArray(e);
/** 绕 Z 的转角（平面机构） */
const ang = (m: THREE.Matrix4) => deg(Math.atan2(m.elements[1], m.elements[0]));
const pos = (m: THREE.Matrix4): [number, number] => [m.elements[12], m.elements[13]];
const col = (m: THREE.Matrix4, i: number) => new THREE.Vector3().setFromMatrixColumn(m, i).normalize();
const at = (m: THREE.Matrix4, x: number, y: number) => new THREE.Vector3(x, y, 0).applyMatrix4(m);
const dist = (p: THREE.Vector3, x: number, y: number, z: number) => p.distanceTo(new THREE.Vector3(x, y, z));
const vAngle = (a: THREE.Vector3, b: THREE.Vector3) => deg(Math.acos(Math.min(1, Math.abs(a.dot(b)))));   // 叉臂、十字轴两端对称，不分正负

/** 四杆的装配分支号：(C−B) × (D−C)，B、C 是连杆两端，D 是摇杆固定铰。运动全程不变 */
let branchRef: number | null = null;
/**
 * 平面四杆闭合：曲柄固定铰在原点、销在曲柄局部 (a,0)；连杆原点套在曲柄销上、(b,0) 套在摇杆端；
 * 摇杆固定铰在 (d,0)、端在局部 (c,0)。两个铰点逐对重合，输出件不许翻到镜像分支。
 */
const closure = (m: Mat, a: number, b: number, c: number, d: number): Record<string, number> => {
  const A = at(m("曲柄-1"), a, 0), B = at(m("连杆-1"), 0, 0), C = at(m("连杆-1"), b, 0);
  const R = at(m("摇杆-1"), 0, 0), T = at(m("摇杆-1"), c, 0);
  const br = (C.x - B.x) * (R.y - C.y) - (C.y - B.y) * (R.x - C.x);
  if (branchRef === null) branchRef = br;
  return {
    曲柄固定铰mm: at(m("曲柄-1"), 0, 0).length(),
    摇杆固定铰mm: dist(R, d, 0, 0),
    "曲柄销-连杆铰点mm": A.distanceTo(B),
    "连杆-摇杆铰点mm": C.distanceTo(T),
    装配分支翻转: branchRef * br > 0 ? 0 : 1,
  };
};

/** 绕 Z 整周转的零件相对静止时转过的角（折叠到 ±180°）和 k·电机转角比 */
const spinErr = (m: Mat, rest: Mat, id: string, travel: number, k: number) => Math.abs(wrap(ang(m(id)) - ang(rest(id)) - k * travel));

/** 万向节：从输入叉臂方向读输入角 θ，核输出叉臂。单节 tanφ = tanθ·cosβ；双节相位对正 φ = θ */
const cardan = (m: Mat, betaDeg: number, dbl: boolean): Record<string, number> => {
  const b = rad(betaDeg), a1 = col(m("输入轴-1"), 0);
  const theta = Math.atan2(a1.z, a1.y);
  const up = new THREE.Vector3(Math.cos(b), 0, Math.sin(b));
  const out: Record<string, number> = {};
  const spider = (id: string, armX: THREE.Vector3, armY: THREE.Vector3, o: THREE.Vector3) => {
    out[`${id}臂方向deg`] = Math.max(vAngle(col(m(id), 0), armX), vAngle(col(m(id), 1), armY));
    out[`${id}中心mm`] = dist(at(m(id), 0, 0), o.x, o.y, o.z);
  };
  const O1 = new THREE.Vector3(0, 0, 46);
  if (!dbl) {
    const a2 = col(m("输出轴-1"), 0), want = new THREE.Vector3().crossVectors(up, a1).normalize();
    const arm0 = new THREE.Vector3(-Math.sin(b), 0, Math.cos(b));
    const phi = Math.atan2(up.dot(new THREE.Vector3().crossVectors(arm0, a2)), arm0.dot(a2));
    out["输出叉臂方向deg"] = vAngle(a2, want);
    out["输出转角vs卡丹公式deg"] = Math.abs(wrap(deg(phi) - deg(Math.atan2(Math.cos(b) * Math.sin(theta), Math.cos(theta)))));
    spider("十字轴-1", a1, want, O1);
  } else {
    const aMid = new THREE.Vector3().crossVectors(up, a1).normalize();
    const a2 = col(m("输出轴-1"), 0), want = new THREE.Vector3().crossVectors(new THREE.Vector3(1, 0, 0), aMid).normalize();
    out["中间轴叉臂方向deg"] = vAngle(col(m("中间轴-1"), 0), aMid);
    out["输出叉臂方向deg"] = vAngle(a2, want);
    out["输出转角vs输入deg"] = Math.abs(wrap(deg(Math.atan2(-a2.z, -a2.y)) - deg(theta)));
    spider("十字轴-1", a1, aMid, O1);
    spider("十字轴2-1", aMid, want, O1.clone().addScaledVector(up, 110));
  }
  return out;
};

/** 切比雪夫：曲柄角 ±20° 里连杆上 (50,0) 点的轨迹离最佳拟合直线的最大偏差（理论约 1.0mm） */
const straightness = (samples: Sample[], toSnap: (e: number[]) => THREE.Matrix4): Record<string, number> => {
  const pts = samples
    .filter((s) => Math.abs(wrap(ang(toSnap(s.m["曲柄-1"])))) <= 20)
    .map((s) => at(toSnap(s.m["连杆-1"]), 50, 0));
  if (pts.length < 5) return { 直线段最大偏差mm: Infinity };
  const c = pts.reduce((acc, p) => acc.add(p), new THREE.Vector3()).multiplyScalar(1 / pts.length);
  let sxx = 0, sxy = 0, syy = 0;
  for (const p of pts) { const x = p.x - c.x, y = p.y - c.y; sxx += x * x; sxy += x * y; syy += y * y; }
  const tr = sxx + syy, det = sxx * syy - sxy * sxy, l = tr / 2 + Math.sqrt(Math.max(0, (tr * tr) / 4 - det));
  const dx = l - syy, dy = sxy, n = Math.hypot(dx, dy);
  return { 直线段最大偏差mm: Math.max(...pts.map((p) => Math.abs(((p.x - c.x) * dy - (p.y - c.y) * dx) / n))) };
};

/** 槽轮：拨盘绝对角 q（不折叠）。第 k 次啮合（q ≈ 360k）前后槽轮转角 = chi(q−360k) − k·360/z，|q−360k| > 90°−180/z 时停歇 */
const geneva = (z: number): Model["check"] => (m, travel, rest) => {
  const beta = Math.PI / z, r = 100 * Math.sin(beta), phi = Math.PI / 2 - beta, pitch = 360 / z;
  const q = ang(rest("拨盘-1")) + travel, k = Math.round(q / 360);
  const e = Math.max(-phi, Math.min(phi, rad(q - 360 * k)));
  let w = Math.atan2(r * Math.sin(e), r * Math.cos(e) - 100);
  if (w < 0) w += 2 * Math.PI;
  const wheel = pos(m("槽轮-1"));
  return { 槽轮转角deg: Math.abs(wrap(ang(m("槽轮-1")) - (deg(w) - k * pitch))), 槽轮轴位置mm: Math.hypot(wheel[0] - 100, wheel[1]) };
};

// 闭式解里的尺寸和 mech_course_3d 的 SPECS 一致（mm、度）
const MODELS: Model[] = [
  {
    id: "scotch_yoke", seconds: 10,
    check: (m) => {
      const q = rad(ang(m("曲柄-1"))), y = pos(m("轭-1"));
      return { "轭位置vs r·cosθmm": Math.hypot(y[0] - 40 * Math.cos(q), y[1]), "轭转角deg": Math.abs(wrap(ang(m("轭-1")))) };
    },
  },
  {
    id: "shaper", seconds: 12,
    check: (m) => {
      const q = rad(ang(m("曲柄-1"))), b: [number, number] = [32 * Math.cos(q), 32 * Math.sin(q)];
      const psi = Math.atan2(b[0], 80 + b[1]), E: [number, number] = [170 * Math.sin(psi), -80 + 170 * Math.cos(psi)];
      const px = E[0] + Math.sqrt(110 * 110 - (150 - E[1]) ** 2);
      const ram = pos(m("滑枕-1")), block = pos(m("滑块-1")), rod = pos(m("连杆-1"));
      return {
        "滑枕位置mm": Math.hypot(ram[0] - px, ram[1] - 150),
        "滑枕转角deg": Math.abs(wrap(ang(m("滑枕-1")))),
        "导杆摆角deg": Math.abs(wrap(ang(m("导杆-1")) - (90 - deg(psi)))),
        "滑块销位置mm": Math.hypot(block[0] - b[0], block[1] - b[1]),
        "连杆铰点位置mm": Math.hypot(rod[0] - E[0], rod[1] - E[1]),
      };
    },
  },
  { id: "geneva4", seconds: 26, check: geneva(4) },     // 超过一整圈：停歇段里电机转过的角已经离基准超过 360°
  { id: "geneva6", seconds: 26, check: geneva(6) },
  { id: "ujoint", seconds: 12, qOf: (m) => deg(Math.atan2(col(m("输入轴-1"), 0).z, col(m("输入轴-1"), 0).y)), check: (m) => cardan(m, 25, false) },
  { id: "double_ujoint", seconds: 12, qOf: (m) => deg(Math.atan2(col(m("输入轴-1"), 0).z, col(m("输入轴-1"), 0).y)), check: (m) => cardan(m, 22.5, true) },
  {
    id: "oldham", seconds: 10,
    check: (m) => {
      const q = ang(m("主动盘-1")), mid = pos(m("中间盘-1")), out = pos(m("从动盘-1"));
      return {
        "中间盘中心mm": Math.hypot(mid[0] - 8 * (1 + Math.cos(rad(2 * q))), mid[1] - 8 * Math.sin(rad(2 * q))),
        "中间盘转角deg": Math.abs(wrap(ang(m("中间盘-1")) - q)),
        "从动盘转角deg": Math.abs(wrap(ang(m("从动盘-1")) - q)),
        "从动盘轴位置mm": Math.hypot(out[0] - 16, out[1]),
      };
    },
  },
  { id: "chebyshev", seconds: 10, check: (m) => closure(m, 40, 100, 100, 80), extra: straightness },
  { id: "double_crank", from: "test-motor-hit", seconds: 12, check: (m) => closure(m, 90, 70, 70, 40) },
  { id: "double_rocker", from: "test-motor-hit", seconds: 10, check: (m) => closure(m, 70, 45, 70, 110) },
  {
    // 一对外啮合齿轮：B = −(2/3)·A
    id: "gear_pair", seconds: 10,
    check: (m, travel, rest) => ({ "齿轮B转角deg": spinErr(m, rest, "齿轮B-1", travel, -2 / 3), "齿轮B轴位置mm": at(m("齿轮B-1"), 0, 0).distanceTo(at(rest("齿轮B-1"), 0, 0)) }),
  },
  {
    // 行星架带三个行星轮，内齿圈固定：太阳轮 = 3.5×架，行星轮（绝对转角）= −7/3×架，轮心跟着架公转
    id: "planetary", seconds: 12,
    check: (m, travel, rest) => {
      const o = at(rest("行星架-1"), 0, 0), spin = rad(travel);
      const out: Record<string, number> = { "太阳轮转角deg": spinErr(m, rest, "太阳轮-1", travel, 3.5), "太阳轮轴位置mm": at(m("太阳轮-1"), 0, 0).distanceTo(o) };
      for (const id of ["行星轮1-1", "行星轮2-1", "行星轮3-1"]) {
        out[`${id}转角deg`] = spinErr(m, rest, id, travel, -7 / 3);
        out[`${id}公转位置mm`] = at(m(id), 0, 0).distanceTo(o.clone().add(at(rest(id), 0, 0).sub(o).applyAxisAngle(new THREE.Vector3(0, 0, 1), spin)));
      }
      return out;
    },
  },
  {
    id: "peaucellier", seconds: 8,
    check: (m) => {
      // D 是 C 关于「圆心 O、半径 √(a²−b²)」的反演点：OD·OC = a²−b²，轨迹是离 O ρ²/(2R) 的直线
      const C = at(m("杆AC-1"), 60, 0), D = at(m("杆AD-1"), 60, 0), rho = Math.sqrt(110 * 110 - 60 * 60);
      const oc = Math.hypot(C.x, C.y), od = Math.hypot(D.x, D.y);
      return {
        "D点离直线mm": Math.abs(D.x - (110 * 110 - 60 * 60) / (2 * 50)),
        "反演乘积误差mm": (Math.abs(oc * od - rho * rho)) / (2 * rho),
        "C点反演关系mm": Math.abs(oc - rho * rho / Math.max(od, 1e-9)),
        "P点位置mm": dist(at(m("杆CP-1"), 0, 0), 50, 0, 0),
      };
    },
  },
];

const browser = await chromium.launch({ headless: true, args: ["--use-angle=d3d11", "--enable-gpu", "--ignore-gpu-blocklist", "--enable-unsafe-swiftshader"] });
const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
const pageErrors: string[] = [];
page.on("pageerror", (e) => pageErrors.push(e.message));
await page.route("**/api/**", (route) => route.fulfill({ status: 503, contentType: "application/json", body: '{"success":false,"message":"offline"}' }));
await page.goto(PAGE, { waitUntil: "domcontentloaded", timeout: 120000 });
await page.waitForFunction(() => (document.querySelector("#root")?.childElementCount ?? 0) > 0, null, { timeout: 120000 });
await page.evaluate(() => window.dispatchEvent(new CustomEvent("feudal3d-view", { detail: "assembly" })));
await page.waitForFunction(() => !!(window as any).__feudal3dAssembly?.setTransforms, null, { timeout: 120000 });

async function clickMenuItem(name: string): Promise<boolean> {
  await page.locator('button[aria-haspopup="menu"][title*="项目"]').first().click();
  await page.waitForTimeout(450);
  const item = page.getByRole("menuitem", { name, exact: true });
  if (!(await item.count())) { await page.keyboard.press("Escape"); return false; }
  await item.first().click();
  return true;
}

/** 在页面里逐帧采样：各零件的世界矩阵 + 碰撞提示条 / 停住提示有没有出现 */
// （页面里的函数只能当匿名参数传：tsx 转译会给具名函数塞一个页面里不存在的 __name 辅助函数）
const record = (ids: string[], ms: number) => page.evaluate(async ({ ids, ms }) => {
  const nodes = new Map<string, any>();
  (window as any).__feudal3dR3f.view().root.traverse((o: any) => { if (ids.includes(o.name)) nodes.set(o.name, o); });
  const out: { t: number; m: Record<string, number[]>; bar: boolean; stall: boolean }[] = [];
  const t0 = performance.now();
  for (;;) {
    const m: Record<string, number[]> = {};
    for (const [id, n] of nodes) m[id] = n.matrixWorld.elements.slice();
    out.push({ t: performance.now() - t0, m, bar: !!document.querySelector("[data-testid='motor-hit']"), stall: document.body.innerText.includes("到极限转不动") });
    if (performance.now() - t0 >= ms) return out;
    await new Promise((r) => requestAnimationFrame(r));   // 一帧一个采样
  }
}, { ids, ms });

const TOL: Record<string, number> = { 直线段最大偏差mm: 1.2 };   // 其余默认 0.05（mm 或度）
let failed = 0;

const only = new Set(process.argv.slice(2));
for (const model of MODELS) {
  if (only.size && !only.has(model.id)) continue;
  const snap = JSON.parse(readFileSync(join(DIR, model.from ?? "test-motor-mechanisms", `${model.id}.f3d.json`), "utf8")) as Snap;
  branchRef = null;
  const movable = snap.components.filter((c) => !c.fixed && !c.hidden && !c.assembly && !c.suppressed);
  const ids = movable.map((c) => c.id);
  const prev = await page.evaluate(() => (window as any).__feudal3dR3f?.view?.()?.root?.uuid ?? null);
  await page.evaluate((s) => window.dispatchEvent(new CustomEvent("feudal3d-open-assembly", { detail: { snapshot: s, requestId: "m-" + Math.random() } })), snap);
  await page.waitForFunction(({ prev }) => { const v = (window as any).__feudal3dR3f?.view?.(); return !!v?.root && v.root.uuid !== prev && v.root.children.length > 0; }, { prev }, { timeout: 120000 });
  await page.waitForTimeout(800);

  // 页面坐标系 → 快照坐标系（mm）的换算：静止时逐件比对，应当是同一个变换
  const rest = await record(ids, 0);
  const err0 = pageErrors.length;
  const to = ids.map((id) => mat(rest[0].m[id]).multiply(worldMatrix(snap.components.find((c) => c.id === id)!.transformSI).invert()));
  const T = to[0];
  if (to.some((t) => Math.max(...t.elements.map((e, i) => Math.abs(e - T.elements[i]))) > 1e-6)) throw new Error(`${model.id}：页面坐标和快照坐标不是同一个变换，没法按闭式解核对`);
  const toSnap = (e: number[]) => T.clone().invert().multiply(mat(e));

  if (!(await clickMenuItem("运行仿真"))) throw new Error("没找到菜单项「运行仿真」");
  const samples = await record(ids, model.seconds * 1000);
  writeFileSync(join(OUT, `${model.id}.png`), await page.screenshot());
  await clickMenuItem("停止仿真");
  await page.waitForTimeout(300);

  const restM = Object.fromEntries(ids.map((id) => [id, toSnap(rest[0].m[id])]));
  const moved: Record<string, { rot: number; pos: number }> = {};
  const errs: Record<string, number> = {};
  let bar = false, stall = false, travel = 0, signed = 0;
  const qOf = model.qOf ?? ((mm: Mat) => ang(mm(snap.motors[0].componentId)));
  let prevQ: number | null = qOf((id) => restM[id]);   // 从静止位姿量起：采到的第一帧已经走了一点
  for (const s of samples) {
    bar ||= s.bar; stall ||= s.stall;
    const m: Mat = (id) => toSnap(s.m[id]);
    for (const id of ids) {
      const now = m(id), q = new THREE.Quaternion().setFromRotationMatrix(restM[id].clone().invert().multiply(now));
      const d = at(now, 0, 0).distanceTo(at(restM[id], 0, 0));
      const mv = moved[id] ?? (moved[id] = { rot: 0, pos: 0 });
      mv.rot = Math.max(mv.rot, deg(2 * Math.acos(Math.min(1, Math.abs(q.w)))));
      mv.pos = Math.max(mv.pos, d);
    }
    const q = qOf(m);
    if (prevQ !== null) { const step = wrap(q - prevQ); travel += Math.abs(step); signed += step; }
    prevQ = q;
    for (const [k, v] of Object.entries(model.check(m, signed, (id) => restM[id]))) errs[k] = Math.max(errs[k] ?? 0, v);
  }
  for (const [k, v] of Object.entries(model.extra?.(samples, toSnap) ?? {})) errs[k] = v;

  const speed = snap.motors[0].speedDegPerSec ?? 60;
  const okMove = ids.every((id) => moved[id].rot >= 1 || moved[id].pos >= 0.5);
  const bad = Object.entries(errs).filter(([k, v]) => v > (TOL[k] ?? 0.05));
  const okTravel = travel >= 0.5 * speed * model.seconds;
  const errsPage = pageErrors.slice(err0);
  const ok = okMove && !bad.length && !bar && !stall && okTravel && !errsPage.length;
  if (!ok) failed++;
  console.log(`\n${ok ? "✓" : "✗"} ${model.id}：${model.seconds} 秒 ${samples.length} 帧，主动件走过 ${travel.toFixed(0)}°（应 ≥ ${(0.5 * speed * model.seconds).toFixed(0)}°）${bar ? "，出现碰撞提示" : ""}${stall ? "，出现「到极限转不动」" : ""}${errsPage.length ? "，页面报错 " + errsPage.join(" / ") : ""}`);
  console.log(`  运动${okMove ? "" : "（有零件没动）"}：${ids.map((id) => `${id} 转 ${moved[id].rot.toFixed(1)}° 移 ${moved[id].pos.toFixed(1)}mm`).join("，")}`);
  console.log(`  对闭式解${bad.length ? "（超差 " + bad.map(([k]) => k).join("、") + "）" : ""}：${Object.entries(errs).map(([k, v]) => `${k} ${v.toFixed(3)}`).join("，")}`);
}
await browser.close();
stopPage();
console.log(failed ? `\n${failed} 个没过` : `\n全部通过`);
process.exit(failed ? 1 : 0);
