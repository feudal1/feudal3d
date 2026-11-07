/**
 * Feudal3D APK 一键打包：vite build → cap sync → gradlew assembleDebug/Release。
 *
 * 接口默认地址（VITE_CHAT_API_URL，烘进 web 包供 App 内兜底）按优先级取：
 * 1. 环境变量 VITE_CHAT_API_URL（手动指定后写回 android/default-server.txt 记住）
 * 2. android/default-server.txt 上次记录
 * 3. 自动探测本机局域网 IPv4，拼 http://<ip>:8794
 *
 * 用法：node scripts/build-apk.mjs debug|release（npm run apk:debug / apk:release）
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const mode = process.argv[2] === "release" ? "release" : "debug";
const SERVER_FILE = path.join(repoRoot, "android", "default-server.txt");
const API_PORT = 8794;

function detectLanOrigin() {
  const nets = os.networkInterfaces();
  for (const list of Object.values(nets)) {
    for (const net of list ?? []) {
      if (net.family !== "IPv4" || net.internal) continue;
      if (/^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/.test(net.address)) {
        return `http://${net.address}:${API_PORT}`;
      }
    }
  }
  return "";
}

/** Tailscale 直连源：本机 tailnet IP（稳定不漂移），手机装 Tailscale 登录同账号时可用 */
function detectTailnetOrigin() {
  try {
    const res = spawnSync("tailscale", ["ip", "-4"], { encoding: "utf8", shell: process.platform === "win32" });
    const ip = (res.stdout || "").trim().split(/\s+/)[0] || "";
    if (/^100\./.test(ip)) {
      console.log(`[apk:${mode}] Tailscale 直连：http://${ip}:${API_PORT}`);
      return `http://${ip}:${API_PORT}`;
    }
  } catch {
    /* 没有 tailscale CLI 或不在 tailnet */
  }
  return "";
}

function resolveServerUrl() {
  const fromEnv = process.env.VITE_CHAT_API_URL?.trim();
  if (fromEnv) {
    fs.writeFileSync(SERVER_FILE, `${fromEnv}\n`, "utf8");
    return fromEnv;
  }
  try {
    const remembered = fs.readFileSync(SERVER_FILE, "utf8").trim();
    if (remembered) return remembered;
  } catch {
    /* 首次打包没有记录 */
  }
  return detectLanOrigin();
}

function run(cmd, args, extraEnv = {}, cwd = repoRoot) {
  const res = spawnSync(cmd, args, {
    cwd,
    stdio: "inherit",
    shell: process.platform === "win32",
    env: { ...process.env, ...extraEnv },
  });
  if (res.status !== 0) {
    throw new Error(`${cmd} ${args.join(" ")} 失败（exit ${res.status}）`);
  }
}

const serverUrl = resolveServerUrl();
const tailnetOrigin = detectTailnetOrigin();
console.log(`[apk:${mode}] 接口默认地址：${serverUrl || "（未探测到，App 内用「接口电脑」切换器填）"}`);

run("npx", ["vite", "build"], {
  VITE_CHAT_API_URL: serverUrl,
  // Tailscale 直连源（fetchChatApi 第二候选）：手机 tailnet 内直连这台电脑，不依赖局域网
  ...(tailnetOrigin ? { VITE_CHAT_TAILNET_ORIGIN: tailnetOrigin } : {}),
  // 兜底源发现：LAN IP 漂移时自动改走 Gist 里的当前隧道地址（与考研 APK 同一套机制）
  VITE_SERVER_GIST_ID: "23062ac03eb13fccda5fdf845ec27258",
});
run("npx", ["cap", "sync", "android"]);

// gradlew 需要含 javac 的完整 JDK（机器上的 JAVA_HOME 可能指向纯 JRE）：
// 环境变量校验通过就用，否则落到本机默认安装 E:\tools\jdk-21；gradle 工程目录是 android/
function resolveJavaHome() {
  for (const dir of [process.env.JAVA_HOME?.trim(), "E:\\tools\\jdk-21"]) {
    if (dir && fs.existsSync(path.join(dir, "bin", "javac.exe"))) return dir;
  }
  throw new Error("没找到含 javac.exe 的 JDK：把 JAVA_HOME 指向 JDK 21，或安装到 E:\\tools\\jdk-21");
}
const javaHome = resolveJavaHome();
console.log(`[apk:${mode}] JDK：${javaHome}`);
const gradleTask = mode === "release" ? "assembleRelease" : "assembleDebug";
run("gradlew.bat", [gradleTask, "--console=plain"], { JAVA_HOME: javaHome }, path.join(repoRoot, "android"));

const apkPath = path.join(repoRoot, "android", "app", "build", "outputs", "apk", mode, `app-${mode}.apk`);
console.log(`\n[apk:${mode}] 完成：${apkPath}`);
if (!fs.existsSync(apkPath)) throw new Error(`APK 未生成：${apkPath}`);
