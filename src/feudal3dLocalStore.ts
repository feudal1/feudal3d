/**
 * Feudal3D 手机本地项目库（IndexedDB）。
 * App（Capacitor）断网或不在局域网时，项目的保存/打开/列表全靠这份本地库：
 * - 手机上新建的项目用 browser-feudal3d/ 虚拟路径（与桌面浏览器副本同前缀），本身就在手机里
 * - 从电脑打开过的项目按原路径缓存一份；联网时优先读写电脑最新，断网回退这份
 * - dirtyLocal 标记「手机上有没同步到电脑的新版本」：这种项目离线重开时以手机为准，
 *   联网保存成功后标记清除，避免读到电脑旧版把手机改动覆盖掉
 * 桌面浏览器不写这里（走原 localStorage / 接口），数据在 App 卸载前一直保留。
 */

const DB_NAME = "feudal3d-local";
const DB_VERSION = 1;
const STORE = "projects";
export const LOCAL_PROJECT_MAX = 200;

export type LocalProjectRow = {
  path: string;
  text: string;
  openedAt: number;
  updatedAt: number;
  /** 1 = 手机上有没同步到电脑的改动 */
  dirtyLocal?: number;
};

function pathKey(p: string): string {
  return p.trim().replace(/\//g, "\\").replace(/\\+/g, "\\").toLowerCase();
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: "path" });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("IndexedDB 打开失败"));
  });
}

async function withStore<T>(mode: IDBTransactionMode, fn: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openDb();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const req = fn(tx.objectStore(STORE));
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error ?? new Error("IndexedDB 操作失败"));
    });
  } finally {
    db.close();
  }
}

/**
 * 写入/刷新一条本地项目。openedAt 缺省沿用旧记录（保持「最近打开」时间语义）；
 * dirty 缺省沿用旧标记，true 置脏（本地改动没同步到电脑），false 清脏（已同步或本地新建项目）。
 * 超出 LOCAL_PROJECT_MAX 时按 updatedAt 淘汰最旧的。
 */
export async function putLocalProject(
  filePath: string,
  text: string,
  opts?: { openedAt?: number; dirty?: boolean },
): Promise<void> {
  const norm = filePath.trim().replace(/\//g, "\\").replace(/\\+/g, "\\");
  if (!norm || !text) return;
  try {
    const db = await openDb();
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE, "readwrite");
        const store = tx.objectStore(STORE);
        const getReq = store.get(pathKey(norm));
        getReq.onsuccess = () => {
          const prev = getReq.result as LocalProjectRow | undefined;
          const openedAt = opts?.openedAt ?? prev?.openedAt ?? Date.now();
          const dirty = opts?.dirty === true ? 1 : opts?.dirty === false ? 0 : prev?.dirtyLocal ?? 0;
          store.put({ path: norm, text, openedAt, updatedAt: Date.now(), dirtyLocal: dirty || undefined });
          const allReq = store.getAll();
          allReq.onsuccess = () => {
            const rows = (allReq.result as LocalProjectRow[]).sort((a, b) => a.updatedAt - b.updatedAt);
            for (const row of rows.slice(0, Math.max(0, rows.length - LOCAL_PROJECT_MAX))) {
              store.delete(pathKey(row.path));
            }
          };
        };
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error ?? new Error("IndexedDB 写入失败"));
      });
    } finally {
      db.close();
    }
  } catch {
    /* 本地库存不了就静默放弃，调用方走各自兜底 */
  }
}

/** 读整行（含 dirtyLocal 标记）；没有返回 null */
export async function getLocalProject(filePath: string): Promise<LocalProjectRow | null> {
  try {
    const row = await withStore<LocalProjectRow | undefined>("readonly", (store) => store.get(pathKey(filePath)));
    return row ?? null;
  } catch {
    return null;
  }
}

export async function getLocalProjectText(filePath: string): Promise<string | null> {
  return (await getLocalProject(filePath))?.text ?? null;
}

export async function listLocalProjects(): Promise<LocalProjectRow[]> {
  try {
    const rows = await withStore<LocalProjectRow[]>("readonly", (store) => store.getAll());
    return Array.isArray(rows) ? rows : [];
  } catch {
    return [];
  }
}

/** 手机本地新建项目的虚拟路径前缀（桌面浏览器副本同一前缀，服务端没有这种路径） */
export function isLocalOnlyProjectPath(filePath: string): boolean {
  return /^browser-feudal3d[\\/]/i.test(filePath.trim());
}
