// 「同件共面分体合并棱线」的页面实测（buildPartGroup 的并集描边）：
//   1) 同件两个并排共面的拉伸体 → 并集后是一个盒子，接缝线不画（整组只剩 1 组棱线、12 条边）
//   2) 单体零件照常描边；半透明体不参与并集、保持不描边
// 用法：npx tsx scripts/test-union-edges.mts  —— 5183 没在跑会自动拉起 Vite
import { chromium } from "playwright";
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

const box = (name: string, ox: number, oy: number, oz: number, sx: number, sy: number, sz: number, extra: Record<string, unknown> = {}) => ({
  type: "extrusion", name,
  origin: [ox, oy, oz], x: [1, 0, 0], y: [0, 1, 0], axis: [0, 0, 1], depth: sz,
  loops: [[[0, 0], [sx, 0], [sx, sy], [0, sy]]],
  ...extra,
});

const snapshot = {
  format: "feudal3d-assembly-2", name: "coplanar-union-test", sourcePath: "feudal3d://local/union-test.f3d.json",
  configuration: "默认", capturedAt: new Date().toISOString(), warnings: [], purchased: [],
  components: [
    { id: "c1", parentId: "", name: "共面组合", path: "feudal3d:测试件", configuration: "默认", assembly: false, suppressed: false, hidden: false, fixed: true, transformSI: [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1] },
    { id: "c2", parentId: "", name: "单体", path: "feudal3d:单体件", configuration: "默认", assembly: false, suppressed: false, hidden: false, fixed: true, transformSI: [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 60, 1] },
  ],
  mates: [], motors: [],
  parts: {
    "feudal3d:测试件|默认": {
      // 两个 10mm 盒并排：x=10 面贴合、顶面 z=10 共面 → 并集是 20×10×10 单盒
      nativeBodies: [
        box("A", 0, 0, 0, 10, 10, 10),
        box("B", 10, 0, 0, 10, 10, 10),
        box("半透明罩", -5, -15, 0, 30, 5, 5, { opacity: 0.3 }),
      ],
    },
    "feudal3d:单体件|默认": { nativeBodies: [box("C", 0, 0, 0, 10, 10, 10)] },
  },
};

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
page.on("console", (m) => { if (m.type() === "error" || m.type() === "warning") console.log("[page]", m.type(), m.text().slice(0, 300)); });
page.on("pageerror", (e) => console.log("[pageerror]", String(e).slice(0, 400)));
try {
  await page.route("**/api/**", (route) => route.fulfill({ status: 503, contentType: "application/json", body: '{"success":false,"message":"offline test"}' }));
  await page.goto(PAGE, { waitUntil: "domcontentloaded", timeout: 120000 });
  await page.evaluate(() => window.dispatchEvent(new CustomEvent("feudal3d-view", { detail: "assembly" })));
  await page.waitForFunction(() => !!(window as any).__feudal3dAssembly?.setTransforms, null, { timeout: 120000 });
  await page.evaluate((snap) => {
    window.dispatchEvent(new CustomEvent("feudal3d-open-assembly", { detail: { snapshot: snap, requestId: "ue-" + Math.random() } }));
  }, snapshot as any);
  // 等零件组出现（重建 + 并集是异步的）
  try {
    await page.waitForFunction(() => {
      const v = (window as any).__feudal3dR3f?.view?.();
      if (!v?.scene) return false;
      let parts = 0;
      v.scene.traverse((o: any) => { if (o.userData?.isPartInstance) parts++; });
      return parts >= 2;
    }, null, { timeout: 30000 });
  } catch {
    console.log("场景等待超时，页面消息条：", await page.evaluate(() => (document.body.innerText.match(/Feudal3D 已绘制[^\n]*|装配绘制失败[^\n]*|失败[^\n]*/)?.[0] ?? "（无）")));
    throw new Error("scene timeout");
  }
  // 再等一拍保证并集棱线挂上
  await page.waitForTimeout(1500);

  const stats = await page.evaluate(() => {
    const v = (window as any).__feudal3dR3f.view();
    const out: Record<string, { meshes: number; lineGroups: number; lineSegs: number; segs?: number[][] }> = {};
    v.scene.traverse((o: any) => {
      if (!o.userData?.isPartInstance) return;
      let lines = 0, segs = 0, meshes = 0;
      const segList: number[][] = [];
      o.traverse((n: any) => {
        if (n.isMesh) meshes++;
        if (n.isLineSegments) {
          lines++;
          const p = n.geometry.getAttribute("position");
          segs += p.count / 2;
          for (let i = 0; i < p.count; i += 2) segList.push([+p.getX(i).toFixed(2), +p.getY(i).toFixed(2), +p.getZ(i).toFixed(2), +p.getX(i + 1).toFixed(2), +p.getY(i + 1).toFixed(2), +p.getZ(i + 1).toFixed(2)]);
        }
      });
      const comp = o.userData.componentId || "part";
      out[comp] = { meshes, lineGroups: lines, lineSegs: segs, segs: segList };
    });
    return out;
  });
  for (const [k, v] of Object.entries(stats)) {
    console.log(`${k}: meshes=${v.meshes} lineGroups=${v.lineGroups} lineSegs=${v.lineSegs}`);
    (v.segs ?? []).forEach((s) => console.log(`   ${s.join(" → ")}`));
  }

  const union = stats["c1"], single = stats["c2"];
  // 接缝面是 x=10：两端点都在 x=10 上的段才是跨面接缝线；外轮廓在 x=10 处断成共线两段是正常的
  const seamSegs = (union?.segs ?? []).filter((s) => Math.abs(s[0] - 10) < 1e-3 && Math.abs(s[3] - 10) < 1e-3).length;
  const checks: [string, boolean][] = [
    ["共面件存在", !!union],
    ["共面件 3 个网格", union?.meshes === 3],
    ["共面件只剩 1 组棱线（并集）", union?.lineGroups === 1],
    ["无 x=10 接缝线段", seamSegs === 0],
    ["单体件存在", !!single],
    ["单体件 1 组棱线 12 边", single?.lineGroups === 1 && single?.lineSegs === 12],
  ];
  let fail = 0;
  for (const [label, ok] of checks) { console.log(`${ok ? "PASS" : "FAIL"} ${label}`); if (!ok) fail++; }
  process.exitCode = fail ? 1 : 0;
} finally {
  await browser.close();
  stopPage();
}
