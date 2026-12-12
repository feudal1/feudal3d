// 手摇切丝器的动作渲染：脚本当运动源，逐帧驱动真实 Feudal3D 装配页
// （摇柄/把手绕丝杆轴线 X 转、推料器/螺母/丝瓜沿 +X 进给 8 mm/圈），截帧后拼成 mp4。
// 用法：npx tsx scripts/render-luffa-shredder.mts [输出.mp4] [--fps 30] [--revs 8.75]
import { mkdirSync, writeFileSync, rmSync, existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { spawn, execFileSync } from "node:child_process";
import { chromium } from "playwright";

const PAGE = "http://127.0.0.1:5183/";
const SNAP = "examples/luffa-shredder/丝瓜切丝器.f3d.json";
const argv = process.argv.slice(2);
const SLICE_MODE = argv.includes("--slice");
const out = argv.find((a) => a.endsWith(".mp4") || a.endsWith(".webm"))
  || (SLICE_MODE ? "examples/luffa-shredder/切片动作.mp4" : "examples/luffa-shredder/动作.mp4");
const fps = Number(argv[argv.indexOf("--fps") + 1]) || 30;
const STROKE = 70;                                                     // 推料行程 mm
const LEAD = 8;                                                        // T8×8 导程：一圈 8 mm
const revs = Number(argv[argv.indexOf("--revs") + 1]) || STROKE / LEAD;
const RPS = 1.2;                                                       // 摇柄转速（转/秒，只影响出片快慢）
const frameDir = join(dirname(out), "帧缓存");

const up = () => fetch(PAGE, { signal: AbortSignal.timeout(2000) }).then((r) => r.ok).catch(() => false);
if (!(await up())) {
  spawn("npx", ["vite", "--host", "127.0.0.1"], { cwd: process.cwd(), detached: true, stdio: "ignore", shell: true });
  for (let i = 0; i < 120 && !(await up()); i++) await new Promise((r) => setTimeout(r, 500));
}
if (!(await up())) throw new Error("Vite 5183 起不来");

const snap = JSON.parse(readFileSync(SNAP, "utf8"));
const browser = await chromium.launch({ headless: true, args: ["--use-angle=d3d11", "--enable-gpu", "--ignore-gpu-blocklist", "--enable-unsafe-swiftshader"] });
const page = await browser.newPage({ viewport: { width: 1500, height: 1000 }, deviceScaleFactor: 2 });
const errors: string[] = [];
page.on("pageerror", (e) => errors.push(e.message));
await page.route("**/api/**", (route) => route.fulfill({ status: 503, contentType: "application/json", body: '{"success":false}' }));
await page.goto(PAGE, { waitUntil: "domcontentloaded", timeout: 120000 });
await page.waitForFunction(() => (document.querySelector("#root")?.childElementCount ?? 0) > 0, null, { timeout: 120000 });
await page.evaluate(() => window.dispatchEvent(new CustomEvent("feudal3d-view", { detail: "assembly" })));
await page.waitForFunction(() => !!(window as any).__feudal3dAssembly?.setTransforms, null, { timeout: 120000 });
await page.evaluate((s) => window.dispatchEvent(new CustomEvent("feudal3d-open-assembly", { detail: { snapshot: s, requestId: "anim-" + Date.now() } })), snap);
await page.waitForFunction(() => (window as any).__feudal3dR3f?.view?.()?.root?.children?.length > 0, null, { timeout: 120000 });
await page.waitForTimeout(1200);
await page.evaluate(() => (window as any).__feudal3dAssembly.setStudio?.(false));
await page.evaluate(() => {
  const v = (window as any).__feudal3dR3f.view();
  const t = [62, 0, 26];
  v.camera.position.set(300, -360, 300);
  v.controls.target.set(t[0], t[1], t[2]);
  v.camera.lookAt(t[0], t[1], t[2]);
  v.controls.update();
});
await page.waitForTimeout(500);

const clip = { x: 230, y: 140, width: 1080, height: 720 };
rmSync(frameDir, { recursive: true, force: true });
mkdirSync(frameDir, { recursive: true });

const SLICE = SLICE_MODE;
if (SLICE) {
  // 切片模式：换上切片头，显示刀片，藏掉压刀盖和梳刀；镜头拉近到刀口
  await page.evaluate(() => {
    const root = (window as any).__feudal3dR3f.view().root;
    const want: Record<string, boolean> = {
      // 刀架当成剖切（不然整块紫色把刀口挡住），只留刀座 + 刀片 + 丝瓜
      "切片刀架-1": false, "切片刀座-1": true, "切片刀片-1": true, "压刀盖-1": false, "刀片-1": false,
    };
    for (const name of Object.keys(want)) {
      let node: any = null;
      root.traverse((o: any) => { if (!node && o.name === name) node = o; });
      if (!node) continue;
      node.visible = want[name];
      if (node.visible && (name === "切片刀座-1" || name === "切片刀片-1")) {
        node.position.set(0, 0, 0);
        node.quaternion.set(0, 0, 0, 1);
      }
    }
    root.updateMatrixWorld(true);
    const v = (window as any).__feudal3dR3f.view();
    v.camera.position.set(185, -215, 175);
    v.controls.target.set(108, 0, 22);
    v.camera.lookAt(108, 0, 22);
    v.controls.update();
  });
  await page.waitForTimeout(400);
} else {
  // 切丝模式：切片头是备用件，画面里藏掉
  await page.evaluate(() => {
    const root = (window as any).__feudal3dR3f.view().root;
    for (const name of ["切片刀架-1", "切片刀座-1", "切片刀片-1"]) {
      let node: any = null;
      root.traverse((o: any) => { if (!node && o.name === name) node = o; });
      if (node) node.visible = false;
    }
    root.updateMatrixWorld(true);
  });
}

const total = SLICE ? Math.round(fps * 7.2) : Math.round((fps * revs) / RPS);
const ROD_Z = 0.052;

// ===== 动力源标注：HTML 覆盖层（截图一起带上）=====
await page.evaluate(({ slice }) => {
  const style = document.createElement("style");
  style.textContent = [
    ".ds-badge{position:fixed;transform:translate(-50%,-50%);padding:5px 12px;border-radius:16px;font:700 19px/1.25 'Microsoft YaHei',system-ui;color:#fff;background:#d92b2b;box-shadow:0 3px 10px #0006;white-space:nowrap;pointer-events:none;z-index:99999}",
    ".ds-badge.blue{background:#1f6fd0}",
    ".ds-ring{position:fixed;width:74px;height:74px;margin:-37px 0 0 -37px;border:4px solid #d92b2b;border-radius:50%;box-shadow:0 0 0 2px #ffffffaa;pointer-events:none;z-index:99998}",
    ".ds-legend{position:fixed;padding:8px 14px;border-radius:10px;font:600 17px/1.45 'Microsoft YaHei',system-ui;color:#123;background:#ffffffe8;box-shadow:0 2px 8px #0003;pointer-events:none;z-index:99997}",
  ].join("");
  document.head.appendChild(style);
  const v = (window as any).__feudal3dR3f.view();
  const c = v.camera.position.clone().set(146, 0, 52).project(v.camera);   // 摇柄轮毂中心
  const sx = (c.x * 0.5 + 0.5) * innerWidth, sy = (-c.y * 0.5 + 0.5) * innerHeight;
  const ring = document.createElement("div");
  ring.className = "ds-ring";
  ring.style.left = sx + "px"; ring.style.top = sy + "px";
  document.body.appendChild(ring);
  const b1 = document.createElement("div");
  b1.className = "ds-badge";
  b1.style.left = (sx - 130) + "px"; b1.style.top = (sy - 74) + "px";
  b1.textContent = "① 动力源：手摇摇柄";
  document.body.appendChild(b1);
  const legend = document.createElement("div");
  legend.className = "ds-legend";
  legend.style.left = "252px"; legend.style.top = "168px";
  legend.innerHTML = slice
    ? "唯一动力源 ① 手摇摇柄<br>→ 丝杆 8 mm/圈（进给）+ 齿轮副 1:1 → 中间轴曲柄销 → 刀座横扫 40 mm（切片）"
    : "动力源 ① 手摇摇柄 → 丝杆 8 mm/圈 → 推料器<br>梳刀 10 片固定不动，只负责剖丝";
  document.body.appendChild(legend);
  if (slice) {
  }
}, { slice: SLICE });

for (let i = 0; i < total; i++) {
  if (SLICE) {
    // 切片：刀座横扫 40 mm 拉过去再回位，每切一片丝瓜进给 2.8 mm（摇柄跟着转 0.35 圈）
    await page.evaluate(({ i, fps }) => {
      const root = (window as any).__feudal3dR3f.view().root;
      const cycle = 1.2;                                   // 一片 1.2 s
      const t = i / fps;
      const k = Math.floor(t / cycle);
      const ph = (t - k * cycle) / cycle;
      const theta = ph * 360;                              // 摇柄一圈 = 横扫一个来回
      const carY = -20 * Math.sin(ph * 2 * Math.PI);       // 中间轴曲柄销带着刀座横扫 ±20
      const feed = 2 + (k + ph) * 8;                       // 匀速进给（每圈 8 mm，导程定的）
      const half = (theta * Math.PI) / 360;
      const q = [Math.sin(half), 0, 0, Math.cos(half)];
      const a = (theta * Math.PI) / 180;
      const r = 52;
      const ops: [string, number[], number[] | null][] = [
        ["切片刀座-1", [0, carY, 0], null],
        ["摇柄-1", [0, r * Math.sin(a), r * (1 - Math.cos(a))], q],
        ["摇柄把手-1", [0, r * Math.sin(a), r * (1 - Math.cos(a))], q],
        ["传动轴-1", [0, 82 * Math.sin(-a), 82 * (1 - Math.cos(-a))], [Math.sin(-half), 0, 0, Math.cos(-half)]],
        ["推料器-1", [8 + feed, 0, 0], null],
        ["螺母-1", [8 + feed, 0, 0], null],
        ["丝瓜试样-1", [feed, 0, 0], null],
      ];
      for (const [name, p, qq] of ops) {
        let node: any = null;
        root.traverse((o: any) => { if (!node && o.name === name) node = o; });
        if (!node) continue;
        node.position.set(p[0], p[1], p[2]);
        if (qq) node.quaternion.set(qq[0], qq[1], qq[2], qq[3]);
      }
      root.updateMatrixWorld(true);
      (window as any).__feudal3dR3f?.renderOnce?.();
    }, { i, fps });
  } else {
    const theta = (i / fps) * RPS * 360;             // 摇柄转角（度）
    const feed = (theta / 360) * LEAD;               // 推料器前进（mm）
    await page.evaluate(({ theta, feed }) => {
    const root = (window as any).__feudal3dR3f.view().root;
    const half = (theta * Math.PI) / 360;                // 半角
    const q = [Math.sin(half), 0, 0, Math.cos(half)];    // 绕 X 轴的四元数
    const r = 52;                                        // 丝杆轴线高度（场景单位 mm）
    const a = (theta * Math.PI) / 180;
    const rotPos = [0, r * Math.sin(a), r * (1 - Math.cos(a))];   // c - R·c，绕 (0,0,52) 转
    const ops: [string, number[], number[] | null][] = [
      ["摇柄-1", rotPos, q],
      ["摇柄把手-1", rotPos, q],
      ["推料器-1", [8 + feed, 0, 0], null],
      ["螺母-1", [8 + feed, 0, 0], null],
      ["丝瓜试样-1", [feed, 0, 0], null],
    ];
    for (const [name, p, qq] of ops) {
      let node: any = null;
      root.traverse((o: any) => { if (!node && o.name === name) node = o; });
      if (!node) continue;
      node.position.set(p[0], p[1], p[2]);
      if (qq) node.quaternion.set(qq[0], qq[1], qq[2], qq[3]);
    }
    root.updateMatrixWorld(true);
    (window as any).__feudal3dR3f?.renderOnce?.();
  }, { theta, feed });
  }
  await page.waitForTimeout(24);
  writeFileSync(join(frameDir, `f${String(i).padStart(4, "0")}.png`), await page.screenshot({ clip }));
  if (i % 40 === 0) console.log(`帧 ${i}/${total}`);
}
await browser.close();

function findFfmpeg(): string | null {
  try {
    const p = execFileSync("python", ["-c", "import imageio_ffmpeg;print(imageio_ffmpeg.get_ffmpeg_exe())"], { encoding: "utf8" }).trim();
    if (p && existsSync(p)) return p;
  } catch { /* 没有 imageio-ffmpeg */ }
  try { execFileSync("ffmpeg", ["-version"], { stdio: "ignore" }); return "ffmpeg"; } catch { return null; }
}
const ffmpeg = findFfmpeg();
if (!ffmpeg) {
  console.log(`没找到 ffmpeg，${total} 帧留在 ${frameDir}，可自己合成 ${out}`);
} else {
  const args = ["-y", "-framerate", String(fps), "-i", join(frameDir, "f%04d.png")];
  if (out.endsWith(".webm")) args.push("-vf", "scale=1080:-2", "-c:v", "libvpx-vp9", "-b:v", "2M", out);
  else args.push("-vf", "scale=1080:-2", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "20", "-movflags", "+faststart", out);
  execFileSync(ffmpeg, args, { stdio: "inherit" });
  rmSync(frameDir, { recursive: true, force: true });
  console.log(`已输出 ${out}（${total} 帧${SLICE ? ` / 6 片、每片 8 mm（导程）、切刀横扫 40 mm` : ` / ${revs.toFixed(2)} 圈 / 推 ${(revs * LEAD).toFixed(0)} mm`}）`);
}
if (errors.length) console.log("页面报错", JSON.stringify(errors.slice(0, 5)));
