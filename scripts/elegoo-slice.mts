// ElegooSlicer 命令行切片封装：
//   1) 把厂商预设的 inherits 链展开成扁平 JSON（CLI 不解析 inherits，直接用会拿错默认值）
//   2) 拷到无空格目录后调 elegoo-slicer.exe --slice
// 用法：
//   npx tsx scripts/elegoo-slice.mts <输入.stl> [输出目录]
// 环境变量可覆盖：
//   ELEGOO_SLICER  exe 路径（默认 D:\ElegooSlicer\elegoo-slicer.exe）
//   ELEGOO_MACHINE / ELEGOO_PROCESS / ELEGOO_FILAMENT  预设名（不带 .json）
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";

const SLICER = process.env.ELEGOO_SLICER || "D:\\ElegooSlicer\\elegoo-slicer.exe";
const PROFILES = join(SLICER, "..", "resources", "profiles");
const MACHINE = process.env.ELEGOO_MACHINE || "Elegoo Centauri Carbon 0.4 nozzle";
const PROCESS = process.env.ELEGOO_PROCESS || "0.20mm Standard @Elegoo CC 0.4 nozzle";
const FILAMENT = process.env.ELEGOO_FILAMENT || "Elegoo PLA @ECC";

// 「--」之后的参数原样透传给切片器（如 --sparse-infill-density 10 --layer-height 0.24）
const sep = process.argv.indexOf("--");
const extraArgs = sep >= 0 ? process.argv.slice(sep + 1) : [];
const input = process.argv[2];
if (!input || !existsSync(input)) {
  console.error("用法: npx tsx scripts/elegoo-slice.mts <输入.stl> [输出目录] [-- 透传给切片器的参数]");
  process.exit(1);
}
const outDir = resolve(process.argv[3] || join(tmpdir(), "elegoo-slice-out"));
mkdirSync(outDir, { recursive: true });

// —— 建索引：profiles 目录下所有 json → 按 name 字段索引（inherits 按 name 引用）——
const byName = new Map<string, string>();
function indexDir(dir: string) {
  if (!existsSync(dir)) return;
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) indexDir(p);
    else if (e.name.endsWith(".json")) {
      try {
        const j = JSON.parse(readFileSync(p, "utf8"));
        if (j.name && !byName.has(j.name)) byName.set(j.name, p);
      } catch { /* 跳过非预设 json */ }
    }
  }
}
indexDir(join(PROFILES, "Elegoo"));
console.log(`预设索引 ${byName.size} 个`);

// —— 展开 inherits（父键被子键覆盖；type/name/setting_id 等保留子级）——
function flatten(name: string): Record<string, unknown> {
  const path = byName.get(name);
  if (!path) throw new Error(`找不到预设: ${name}`);
  const j = JSON.parse(readFileSync(path, "utf8"));
  if (j.inherits) {
    const parent = flatten(j.inherits);
    delete j.inherits;
    return { ...parent, ...j };
  }
  return j;
}

const workDir = join(tmpdir(), "elegoo-slice-presets");
mkdirSync(workDir, { recursive: true });
const files: string[] = [];
for (const [kind, name] of [["machine", MACHINE], ["process", PROCESS]] as const) {
  const flat = flatten(name);
  // 打印必须有支撑且默认树支撑（用户要求，特别重要）：无条件烘进预设，EXTRA 仍可显式覆盖
  if (kind === "process") { flat.enable_support = "1"; flat.support_type = "tree(auto)"; }
  // ELEGOO_PROCESS_EXTRA='{"enable_support":"1"}' 追加覆盖（CLI 不认 --enable-support 这类 bool 键，只能烘进预设）
  if (kind === "process" && process.env.ELEGOO_PROCESS_EXTRA) {
    Object.assign(flat, JSON.parse(process.env.ELEGOO_PROCESS_EXTRA));
  }
  const p = join(workDir, `${kind}.json`);
  writeFileSync(p, JSON.stringify(flat, null, 2));
  files.push(p);
  console.log(`${kind}: ${name} ← ${files.length} 级继承已展开`);
}
{
  const flat = flatten(FILAMENT);
  const p = join(workDir, "filament.json");
  writeFileSync(p, JSON.stringify(flat, null, 2));
  console.log(`filament: ${FILAMENT}`);
}

// —— CLI 切片（注意：ElegooSlicer CLI 参数不能含空格；输出走 stdout 需重定向文件）——
// 已知坑：接近满床的大件开支撑后 --arrange 1 直接失败不出 gcode（支撑/树/阈值都无关），
// 先 arrange 1，没出 gcode 自动回退 arrange 0 保持 STL 原位置切（2026-11-23 实测）。
const runSlice = (arrange: string): void => {
  const args = [
    "--slice", "1",
    "--load-settings", `${workDir}\\machine.json;${workDir}\\process.json`,
    "--load-filaments", `${workDir}\\filament.json`,
    "--arrange", arrange,
    "--allow-newer-file",
    "--outputdir", outDir,
    resolve(input),
    ...extraArgs,
  ];
  console.log("> elegoo-slicer.exe", args.map(a => a.includes(" ") ? `"${a}"` : a).join(" "));
  const log = join(workDir, "slice.log");
  try {
    const out = execFileSync(SLICER, args, { timeout: 300000, maxBuffer: 64 << 20 });
    writeFileSync(log, out);
  } catch (e) {
    const err = e as { stdout?: Buffer; stderr?: Buffer; status?: number };
    if (err.stdout) writeFileSync(log, err.stdout);
    console.error(`切片进程退出码 ${err.status}`);
  }
  if (existsSync(log)) console.log(readFileSync(log, "utf8").split(/\r?\n/).slice(-40).join("\n"));
};
runSlice("1");
let gcode = readdirSync(outDir).filter(f => f.endsWith(".gcode"));
if (!gcode.length) {
  console.warn("arrange 1 未出 gcode，回退 arrange 0 保持 STL 原位置重切……");
  runSlice("0");
  gcode = readdirSync(outDir).filter(f => f.endsWith(".gcode"));
}
console.log(gcode.length ? `✔ 输出 ${gcode.map(f => join(outDir, f)).join(", ")}` : `✘ 未产出 gcode（目录 ${outDir}）`);
