// 打开项目耗时实测：用真实页面 + 真实 .f3d.json，走 ?project= 本地深链。
// 页面里每段耗时会写进 Feudal3D 日志，这里直接把 window.__feudal3dOpenPerf() 的记录打出来。
// 用法：npx tsx scripts/bench-open-perf.mts [项目文件] [CPU 节流倍数=4] [视口宽=1024] [视口高=768] [零件 key]
//   不给 BENCH_CDP 时在本机 Chromium 里跑，CPU 节流 4 ≈ 中端平板（模拟，不是真机）；1 = 本机原速。
//   BENCH_CDP=http://127.0.0.1:9222 时连真机浏览器（安卓 Edge：adb forward tcp:9222 localabstract:chrome_devtools_remote），
//   在真机上新开一页测、不节流，测完关这页并把原来的页切回前台。
//   给第 5 个参数时走 ?view=part 深链，测打开该零件（不给测打开整个项目）。
//   BENCH_PAGE=http://192.168.1.230:5173/feudal3d + BENCH_REAL_API=1 走工作助手真接口。
import { chromium, type Browser, type BrowserContext, type Page } from "playwright";
import { spawn, execSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const DIR = dirname(fileURLToPath(import.meta.url));
const projectPath = resolve(process.argv[2] ?? join(DIR, "..", "examples/quadruped/quadruped-wheels.f3d.json"));
const cpuRate = Number(process.argv[3] ?? "4");
const width = Number(process.argv[4] ?? "1024");
const height = Number(process.argv[5] ?? "768");
const partKey = process.argv[6] ?? "";
const expectKind = partKey ? "part" : "project";
const PAGE = process.env.BENCH_PAGE || "http://127.0.0.1:5183/";
// 默认把接口 mock 掉只量页面；BENCH_PAGE 指向工作助手 5173 并设 BENCH_REAL_API=1 时走真接口
const CDP = process.env.BENCH_CDP || "";
const REAL_API = process.env.BENCH_REAL_API === "1" || !!CDP;
const projectText = readFileSync(projectPath, "utf8");

async function ensurePage(): Promise<() => void> {
  if (!/127\.0\.0\.1:5183|localhost:5183/.test(PAGE)) return () => {};
  const up = () => fetch(PAGE, { signal: AbortSignal.timeout(2000) }).then((r) => r.ok).catch(() => false);
  if (await up()) return () => {};
  const child = spawn("npx", ["vite", "--host", "127.0.0.1"], { cwd: join(DIR, ".."), detached: true, stdio: "ignore", shell: true });
  for (let i = 0; i < 120 && !(await up()); i++) await new Promise((r) => setTimeout(r, 500));
  if (!(await up())) throw new Error("Vite 5183 起不来");
  console.log("（5183 没在跑，已临时拉起 Vite，测完关闭）");
  return () => { try { execSync(`taskkill /pid ${child.pid} /T /F`); } catch { /* 已退出 */ } };
}

const stopPage = CDP ? () => {} : await ensurePage();
let browser: Browser;
let context: BrowserContext;
const beforePages: Page[] = [];
if (CDP) {
  browser = await chromium.connectOverCDP(CDP);
  context = browser.contexts()[0];
  if (!context) throw new Error("连上 CDP 但没有浏览器 context");
  beforePages.push(...context.pages());
  console.log(`已连真机浏览器：${context.pages().map((p) => p.url()).slice(0, 3).join(" | ")}`);
} else {
  browser = await chromium.launch();
  context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  beforePages.push(...context.pages());
}
const page = await context.newPage();
if (CDP) await page.bringToFront().catch(() => undefined);
else {
  const cdp = await page.context().newCDPSession(page);
  if (cpuRate > 1) await cdp.send("Emulation.setCPUThrottlingRate", { rate: cpuRate });
}
page.on("pageerror", (e) => console.log("[pageerror]", String(e).slice(0, 300)));
page.on("console", (m) => { if (m.text().includes("打开耗时") || m.text().includes("[Feudal3D]") || m.type() === "error") console.log(`[console ${m.type()}]`, m.text().slice(0, 300)); });
try {
  if (!REAL_API) {
    await page.route("**/api/**", (route) => route.fulfill({ status: 503, contentType: "application/json", body: '{"success":false,"message":"offline test"}' }));
    await page.route("**/api/chat-artifact**", (route) => route.fulfill({
      status: 200,
      contentType: "application/json",
      body: projectText,
    }));
  }
  const started = Date.now();
  const url = partKey
    ? `${PAGE}?view=part&project=${encodeURIComponent(projectPath)}&part=${encodeURIComponent(partKey)}`
    : `${PAGE}?project=${encodeURIComponent(projectPath)}`;
  await page.goto(url, { waitUntil: "domcontentloaded", timeout: 120000 });
  // 上一次打开记录存在 localStorage：先记下它的 finishedAt，等这次新记录出来，别拿到旧记录
  const previousFinishedAt = await page.evaluate(() => {
    try {
      const raw = window.localStorage.getItem("feudal3d_open_perf_v1");
      const rows = raw ? JSON.parse(raw) : [];
      return Array.isArray(rows) && rows[0] ? Number((rows[0] as { finishedAt?: number }).finishedAt ?? 0) : 0;
    } catch {
      return 0;
    }
  });
  await page.waitForFunction(({ kind, previous }: { kind: string; previous: number }) => {
    const h = (window as any).__feudal3dOpenPerf?.();
    return !!h?.last && h.last.kind === kind && Number(h.last.finishedAt) !== previous;
  }, { kind: expectKind, previous: previousFinishedAt }, { timeout: 120000 }).catch(async (err) => {
    const diag = await page.evaluate(() => ({
      href: location.href,
      hooks: typeof (window as any).__feudal3dOpenPerf,
      history: (window as any).__feudal3dOpenPerf?.()?.history?.length,
      asm: typeof (window as any).__feudal3dAssembly,
      text: document.body.innerText.slice(0, 800),
    })).catch((e) => ({ evalError: String(e) }));
    console.log("[诊断]", JSON.stringify(diag, null, 2));
    throw err;
  });
  const rec = await page.evaluate(() => (window as any).__feudal3dOpenPerf().last);
  console.log(`\n=== ${projectPath} · ${CDP ? "真机" : `模拟 CPU ×${cpuRate} ${width}x${height}`}（墙钟 ${((Date.now() - started) / 1000).toFixed(2)} s 到首帧记录）===`);
  console.log(rec.summary);
  if (partKey) {
    console.log("\n（零件打开测试不等待装配干涉检查）");
  } else {
  // 干涉检查是打开后的后台工作，单独等它（有 30s 上限，超时不判失败）
  const interferenceStarted = Date.now();
  try {
    await page.waitForFunction(() => {
      const r = (window as any).__feudal3dAssembly?.getInterferenceReport?.();
      return r && r.status !== "checking";
    }, null, { timeout: 60000 });
    const report = await page.evaluate(() => (window as any).__feudal3dAssembly?.getInterferenceReport?.());
    console.log(`\n干涉检查：${report.status} · ${((Date.now() - interferenceStarted) / 1000).toFixed(2)} s（首帧后仍在跑）`);
    if (report.status === "complete") console.log(`  未声明干涉 ${report.confirmed?.length ?? 0} 对，已声明 ${report.allowed?.length ?? 0} 个，无法检查 ${report.uncheckable?.length ?? 0} 项`);
  } catch {
    console.log("\n干涉检查：60 s 内未完成");
  }
  }
} finally {
  await page.close().catch(() => undefined);
  if (CDP) {
    const previous = beforePages[0];
    if (previous) await previous.bringToFront().catch(() => undefined);
    await browser.close().catch(() => undefined); // connectOverCDP 只断开，不关真机浏览器
  } else {
    await browser.close();
  }
  stopPage();
}
