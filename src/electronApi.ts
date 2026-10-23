/** 独立运行时没有 Electron；嵌在工作助手里时沿用宿主注入的 electronAPI。 */

export type FeudalElectronApi = {
  getPathForFile: (file: File) => string;
  writeTextFile: (filePath: string, content: string, encoding?: string) => Promise<unknown>;
  readTextFile: (filePath: string) => Promise<string>;
  statFile: (filePath: string) => Promise<{ exists: boolean; mtimeMs: number; size: number }>;
  pathExists: (filePath: string) => Promise<boolean>;
  readdir: (dir: string, opts?: { extension?: string }) => Promise<{ success: boolean; names: string[] }>;
  openFile: (opts: {
    title?: string;
    defaultPath?: string;
    filters?: { name: string; extensions: string[] }[];
  }) => Promise<string | null | undefined>;
  saveFile: (opts: {
    title?: string;
    defaultPath?: string;
    filters?: { name: string; extensions: string[] }[];
  }) => Promise<string | null | undefined>;
  openPath: (filePath: string) => Promise<string>;
  openCadDxfCentered: (filePath: string) => Promise<string>;
  readAppCacheKey: (key: string) => Promise<string | null>;
  writeAppCacheKey: (key: string, value: string) => Promise<void>;
  removeAppCacheKey: (key: string) => Promise<void>;
  swCommandBridge: (body: Record<string, unknown>) => Promise<{ success?: boolean; message?: string; data?: unknown }>;
};

export function getElectronApi(): FeudalElectronApi | undefined {
  if (typeof window === "undefined") return undefined;
  return (window as Window & { electronAPI?: FeudalElectronApi }).electronAPI;
}

export function getFilePathFromDrag(file: File): string {
  const api = getElectronApi();
  if (api?.getPathForFile) return api.getPathForFile(file).trim();
  return (file as File & { path?: string }).path?.trim() ?? "";
}
