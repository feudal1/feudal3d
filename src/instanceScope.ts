/** 多开隔离：每个窗口一个稳定实例 id。写进地址栏 ?win=，刷新还是这个窗口；新窗口用新 id。 */

const INSTANCE_ID_KEY = "app-instance-id";
const FRESH_KEY = "feudal3d-window-fresh";
const WIN_QUERY = "win";

function isInstanceId(value: string): boolean {
  return /^[A-Za-z0-9_-]{8,80}$/.test(value);
}

export function getInstanceId(): string {
  try {
    const url = new URL(window.location.href);
    const fromUrl = (url.searchParams.get(WIN_QUERY) ?? "").trim();
    if (isInstanceId(fromUrl)) {
      sessionStorage.setItem(INSTANCE_ID_KEY, fromUrl);
      return fromUrl;
    }
    const existing = sessionStorage.getItem(INSTANCE_ID_KEY);
    if (existing && isInstanceId(existing)) {
      url.searchParams.set(WIN_QUERY, existing);
      history.replaceState(history.state, "", url);
      return existing;
    }
    const id = crypto.randomUUID();
    sessionStorage.setItem(INSTANCE_ID_KEY, id);
    url.searchParams.set(WIN_QUERY, id);
    history.replaceState(history.state, "", url);
    return id;
  } catch {
    return "no-session-storage";
  }
}

/** 「新窗口」打开的页：不要继承当前唯一窗口的项目。刷新后仍然算新窗口，直到它自己打开项目。 */
export function consumeFreshWindowFlag(): boolean {
  try {
    const url = new URL(window.location.href);
    if (url.searchParams.get("fresh") === "1") {
      url.searchParams.delete("fresh");
      history.replaceState(history.state, "", url);
      sessionStorage.setItem(FRESH_KEY, "1");
      return true;
    }
    return sessionStorage.getItem(FRESH_KEY) === "1";
  } catch {
    return false;
  }
}

/** 新窗口地址。用在真实链接上，避免 window.open 被浏览器拦住。
 *  统一落建模页（view=model）+ 独立模型文档（doc=窗口 id）：不继承当前窗口的
 *  view/doc/project 等参数，各窗口各画各的、页面形态一致、互不覆盖。 */
export function anotherFeudal3dWindowUrl(): string {
  const url = new URL(window.location.href);
  url.search = "";
  url.hash = "";
  const id = crypto.randomUUID();
  url.searchParams.set(WIN_QUERY, id);
  url.searchParams.set("fresh", "1");
  url.searchParams.set("doc", id);
  url.searchParams.set("view", "model");
  return url.toString();
}

/** 装配零件「新窗口编辑」地址：建模页直接进零件编辑，写回共享项目文件。
 *  doc 给独立草稿档，零件改动画不到别的窗口的模型文档。 */
export function feudal3dPartWindowUrl(projectPath: string, partKey: string): string {
  const url = new URL(window.location.href);
  url.search = "";
  url.hash = "";
  const id = crypto.randomUUID();
  url.searchParams.set(WIN_QUERY, id);
  url.searchParams.set("fresh", "1");
  url.searchParams.set("doc", id);
  url.searchParams.set("view", "part");
  url.searchParams.set("project", projectPath);
  url.searchParams.set("part", partKey);
  return url.toString();
}

/** 再开一个 Feudal3D。弹出被拦时返回 false。 */
export function openAnotherFeudal3dWindow(): boolean {
  const opened = window.open(anotherFeudal3dWindowUrl(), "_blank");
  return !!opened;
}

/** 窗口态存储键：同一窗口复用原键，多开互不可见 */
export function scopedKey(base: string): string {
  return `${base}::${getInstanceId()}`;
}

/** 只读本窗口的键，不回退到别的窗口写过的全局键 */
export function readOwnLocal(base: string): string | null {
  try {
    const scoped = localStorage.getItem(scopedKey(base));
    if (scoped != null && scoped !== "") return scoped;
    return null;
  } catch {
    return null;
  }
}

/** 读窗口态：本实例键优先，没有则回退旧的全局键 */
export function readScopedLocal(base: string): string | null {
  try {
    return readOwnLocal(base) ?? localStorage.getItem(base);
  } catch {
    return null;
  }
}

/** 旧的全局键。只在没有任何别的窗口时，给唯一的窗口续上一次的项目。 */
export function readLegacyLocal(base: string): string | null {
  try {
    return localStorage.getItem(base);
  } catch {
    return null;
  }
}

/** 写窗口态：本实例键 + 旧键镜像（重启后兜底仍是最近一次写入） */
export function writeScopedLocal(base: string, value: string): void {
  localStorage.setItem(scopedKey(base), value);
  localStorage.setItem(base, value);
}

export function removeScopedLocal(base: string): void {
  localStorage.removeItem(scopedKey(base));
  localStorage.removeItem(base);
}
