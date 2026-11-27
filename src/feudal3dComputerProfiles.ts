import { TARGET_MACHINE_STORAGE_KEY, normalizeServerOrigin } from "./chatProxyUrl";

export type Feudal3dComputerProfile = {
  id: string;
  name: string;
  origin: string;
  folder: string;
};

const PROFILES_KEY = "feudal3d-computer-profiles";
const MAX_PROFILES = 20;

export function computerOriginFromInput(rawInput: string): string {
  const raw = rawInput.trim().replace(/\/+$/, "");
  if (!raw) return "";
  const direct = normalizeServerOrigin(raw);
  if (direct) return direct;
  const host = raw.replace(/^https?:\/\//i, "").split("/")[0]?.trim() ?? "";
  if (!host || /[\s\\]/.test(host)) return "";
  return normalizeServerOrigin(host.includes(":") ? `http://${host}` : `http://${host}:8794`);
}

function normalizeProfile(raw: unknown): Feudal3dComputerProfile | null {
  if (!raw || typeof raw !== "object") return null;
  const row = raw as Partial<Feudal3dComputerProfile>;
  const name = String(row.name ?? "").trim().slice(0, 80);
  const folder = String(row.folder ?? "").trim().slice(0, 260);
  const origin = normalizeServerOrigin(String(row.origin ?? "")) || computerOriginFromInput(name);
  const id = String(row.id ?? "").trim() || `pc-${origin.replace(/[^a-z0-9]+/gi, "-").replace(/^-+|-+$/g, "").slice(0, 48)}`;
  if (!name || !origin) return null;
  return { id, name, origin, folder };
}

export function listComputerProfiles(): Feudal3dComputerProfile[] {
  try {
    const raw = window.localStorage.getItem(PROFILES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    const out: Feudal3dComputerProfile[] = [];
    for (const row of parsed) {
      const profile = normalizeProfile(row);
      if (profile && !out.some((p) => p.id === profile.id)) out.push(profile);
      if (out.length >= MAX_PROFILES) break;
    }
    return out;
  } catch {
    return [];
  }
}

export function saveComputerProfiles(profiles: Feudal3dComputerProfile[]): void {
  try {
    window.localStorage.setItem(PROFILES_KEY, JSON.stringify(profiles.slice(0, MAX_PROFILES)));
  } catch {
  }
}

export function makeComputerProfile(nameInput: string, folderInput: string): Feudal3dComputerProfile | null {
  const name = nameInput.trim().slice(0, 80);
  const folder = folderInput.trim().slice(0, 260);
  const origin = computerOriginFromInput(name);
  if (!name || !origin || !folder) return null;
  return {
    id: `pc-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
    name,
    origin,
    folder,
  };
}

export function getActiveComputerProfile(): Feudal3dComputerProfile | null {
  try {
    const raw = window.localStorage.getItem(TARGET_MACHINE_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<Feudal3dComputerProfile> | null;
    const origin = normalizeServerOrigin(typeof parsed?.origin === "string" ? parsed.origin : "");
    if (!parsed || typeof parsed.id !== "string" || !origin) return null;
    const saved = listComputerProfiles().find((p) => p.id === parsed.id || p.origin === origin);
    return {
      id: parsed.id,
      name: typeof parsed.name === "string" && parsed.name.trim() ? parsed.name.trim() : saved?.name || parsed.id,
      origin,
      folder: String(parsed.folder ?? saved?.folder ?? "").trim(),
    };
  } catch {
    return null;
  }
}

export function setActiveComputerProfile(profile: Feudal3dComputerProfile | null): void {
  try {
    if (!profile) {
      window.localStorage.removeItem(TARGET_MACHINE_STORAGE_KEY);
      return;
    }
    window.localStorage.setItem(TARGET_MACHINE_STORAGE_KEY, JSON.stringify({
      id: profile.id,
      name: profile.name,
      origin: profile.origin,
      folder: profile.folder,
    }));
  } catch {
  }
}

export function activeComputerProjectFolder(): string {
  return getActiveComputerProfile()?.folder.trim() ?? "";
}
