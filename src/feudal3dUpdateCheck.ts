/**
 * App 启动自检：拉 Gitee 发行版里的 apks.json 版本清单，比本机 versionCode 判断有没有新版。
 * 只在 Capacitor App 内跑；任何失败静默返回 null（自检不该影响启动）。
 * 清单由主仓库 scripts/publish-apks-gitee.mjs 每次发版时更新。
 */
import { App } from "@capacitor/app";
import { Browser } from "@capacitor/browser";
import { isCapacitorNative } from "./chatProxyUrl";

export type Feudal3dUpdate = {
  versionName: string;
  versionCode: number;
  /** APK 直链 */
  url: string;
  sizeBytes: number;
};

const MANIFEST_URL = "https://gitee.com/feudal_1/code/releases/download/apks/apks.json";
const APP_KEY = "feudal3d";

export async function checkFeudal3dUpdate(timeoutMs = 8000): Promise<Feudal3dUpdate | null> {
  if (!isCapacitorNative()) return null;
  try {
    const info = await App.getInfo().catch(() => null);
    const ownCode = Number(info?.build) || 0;
    const res = await fetch(MANIFEST_URL, {
      cache: "no-store",
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) return null;
    const manifest = (await res.json()) as Record<
      string,
      { versionName?: string; versionCode?: number; sizeBytes?: number; url?: string }
    >;
    const remote = manifest?.[APP_KEY];
    const remoteCode = Number(remote?.versionCode) || 0;
    if (!remote || !remoteCode || !remote.url) return null;
    // 老版本 App 拿不到 build 号（ownCode=0）时只要有清单就当有更新可下
    if (ownCode > 0 && remoteCode <= ownCode) return null;
    return {
      versionName: String(remote.versionName || ""),
      versionCode: remoteCode,
      url: String(remote.url),
      sizeBytes: Number(remote.sizeBytes) || 0,
    };
  } catch {
    return null;
  }
}

/** 系统浏览器打开 APK 直链（应用内 webview 下载不可靠）；装完同签名直接覆盖升级 */
export async function openFeudal3dUpdateDownload(url: string): Promise<void> {
  try {
    await Browser.open({ url });
  } catch {
    window.open(url, "_blank");
  }
}
