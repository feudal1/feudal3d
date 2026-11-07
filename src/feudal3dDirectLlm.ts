/**
 * Feudal3D App 内直连 LLM 配置与调用（OpenAI 兼容三件套，Capacitor APK 专用）。
 * 与 ts-assistant/src/kaoyanDirectConfig.ts + kaoyanDirectGenerate.ts 同一套模式：
 * 配置只存这台手机 localStorage，可多个、按顺序调用、一个失败自动退下一个；
 * APK 不烘任何默认值，人人手动配。覆盖升级本地数据保留。
 */

export type DirectLlmConfig = { baseUrl: string; apiKey: string; model: string };

const LS_KEY = "feudal3d-direct-llm-configs";

function normalizeOne(raw: unknown): DirectLlmConfig | null {
  const p = (raw ?? {}) as Partial<DirectLlmConfig>;
  return normalizeDirectConfig({
    baseUrl: String(p.baseUrl ?? ""),
    apiKey: String(p.apiKey ?? ""),
    model: String(p.model ?? ""),
  });
}

export function listDirectConfigs(): DirectLlmConfig[] {
  try {
    const raw = window.localStorage.getItem(LS_KEY);
    if (!raw) return [];
    const arr = JSON.parse(raw) as unknown;
    if (!Array.isArray(arr)) return [];
    return arr.map(normalizeOne).filter((c): c is DirectLlmConfig => c != null);
  } catch {
    return [];
  }
}

export function saveDirectConfigs(list: DirectLlmConfig[]): void {
  try {
    const clean = list.map(normalizeOne).filter((c): c is DirectLlmConfig => c != null);
    if (clean.length) window.localStorage.setItem(LS_KEY, JSON.stringify(clean));
    else window.localStorage.removeItem(LS_KEY);
  } catch {
    /* quota */
  }
}

export function resolveDirectConfigs(): DirectLlmConfig[] {
  return listDirectConfigs();
}

export function normalizeDirectConfig(cfg: DirectLlmConfig): DirectLlmConfig | null {
  const baseUrl = String(cfg.baseUrl ?? "")
    .trim()
    .replace(/\/+$/, "")
    .replace(/\/v1$/i, "")
    .replace(/\/+$/, "");
  const apiKey = String(cfg.apiKey ?? "").trim();
  const model = String(cfg.model ?? "").trim();
  if (!baseUrl || !apiKey || !model) return null;
  if (!/^https?:\/\//i.test(baseUrl)) return null;
  return { baseUrl, apiKey, model };
}

/* ---------- OpenAI 兼容调用（与 kaoyanDirectGenerate.ts 同实现：CapacitorHttp 优先，fetch+SSE 兜底） ---------- */

type CapHttpLike = {
  request: (opts: {
    url: string;
    method: string;
    headers?: Record<string, string>;
    data?: unknown;
    connectTimeout?: number;
    readTimeout?: number;
  }) => Promise<{ status: number; data: unknown }>;
};

function capacitorHttp(): CapHttpLike | null {
  const cap = (window as unknown as { Capacitor?: { Plugins?: { CapacitorHttp?: CapHttpLike } } }).Capacitor;
  const http = cap?.Plugins?.CapacitorHttp;
  return typeof http?.request === "function" ? http : null;
}

function contentFromSse(text: string): string {
  let content = "";
  for (const line of text.split("\n")) {
    const p = line.trim();
    if (!p.startsWith("data:")) continue;
    try {
      const ev = JSON.parse(p.slice(5).trim()) as {
        choices?: { delta?: { content?: string }; message?: { content?: string } }[];
        delta?: { text?: string };
        type?: string;
      };
      const oc = ev.choices?.[0]?.delta?.content ?? ev.choices?.[0]?.message?.content;
      if (typeof oc === "string") content += oc;
      if (ev.type === "content_block_delta" && ev.delta?.text) content += ev.delta.text;
    } catch {
      // 非 JSON 行跳过
    }
  }
  return content;
}

function contentFromJson(raw: unknown): string {
  if (typeof raw === "string") {
    const t = raw.trim();
    if (!t) return "";
    if (t.startsWith("{") || t.startsWith("[")) {
      try {
        return contentFromJson(JSON.parse(t));
      } catch {
        return raw;
      }
    }
    return raw;
  }
  const data = raw as {
    choices?: { message?: { content?: string }; text?: string }[];
    content?: { type?: string; text?: string }[];
    error?: { message?: string };
  };
  const oc = data?.choices?.[0]?.message?.content ?? data?.choices?.[0]?.text;
  if (typeof oc === "string") return oc;
  if (Array.isArray(data?.content)) {
    return data.content
      .map((b) => (b?.type === "text" || typeof b?.text === "string" ? b?.text ?? "" : ""))
      .join("");
  }
  return "";
}

function errorDetailFromBody(raw: unknown): string {
  let data: unknown = raw;
  if (typeof raw === "string") {
    try {
      data = JSON.parse(raw);
    } catch {
      return "";
    }
  }
  const msg = (data as { error?: { message?: unknown }; message?: unknown })?.error?.message
    ?? (data as { message?: unknown })?.message;
  return typeof msg === "string" && msg.trim() ? `：${msg.trim().slice(0, 120)}` : "";
}

async function chatOnceSingle(
  system: string,
  user: string,
  cfg: DirectLlmConfig,
  images: string[],
): Promise<string> {
  const url = `${cfg.baseUrl}/v1/chat/completions`;
  const headers = { Authorization: `Bearer ${cfg.apiKey}`, "Content-Type": "application/json" };
  const userContent = images.length
    ? [
        { type: "text", text: user },
        ...images.map((u) => ({ type: "image_url", image_url: { url: u } })),
      ]
    : user;
  const body = {
    model: cfg.model,
    messages: [
      { role: "system", content: system },
      { role: "user", content: userContent },
    ],
    temperature: 0.15,
    max_tokens: 5000,
  };
  const http = capacitorHttp();
  if (http) {
    const res = await http.request({
      url,
      method: "POST",
      headers,
      data: body,
      connectTimeout: 15000,
      readTimeout: 180000,
    });
    if (res.status < 200 || res.status >= 300) {
      throw new Error(`直连接口 ${cfg.model} ${res.status}${errorDetailFromBody(res.data)}`);
    }
    const rawText = typeof res.data === "string" ? res.data : JSON.stringify(res.data);
    const ctLike = rawText.trimStart();
    let content = ctLike.startsWith("data:") || rawText.includes("\ndata:")
      ? contentFromSse(rawText)
      : contentFromJson(res.data ?? rawText);
    if (!content.trim()) content = contentFromSse(rawText);
    if (!content.trim()) {
      const detail = errorDetailFromBody(res.data);
      throw new Error(detail ? `${cfg.model} 返回错误${detail}` : `${cfg.model} 返回为空`);
    }
    return content;
  }
  const res = await fetch(url, { method: "POST", headers, body: JSON.stringify(body) });
  if (!res.ok) {
    let detail = "";
    try {
      detail = errorDetailFromBody(await res.text());
    } catch {
      // 读 body 失败就只报状态码
    }
    throw new Error(`直连接口 ${cfg.model} ${res.status}${detail}`);
  }
  const ct = res.headers.get("content-type") || "";
  let content = "";
  if (ct.includes("event-stream") && res.body) {
    const reader = res.body.getReader();
    const dec = new TextDecoder();
    let buf = "";
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      const lines = buf.split("\n");
      buf = lines.pop() ?? "";
      content += contentFromSse(lines.join("\n"));
    }
  } else {
    content = contentFromJson(JSON.parse(await res.text()));
  }
  if (!content.trim()) throw new Error(`${cfg.model} 返回为空`);
  return content;
}

/**
 * 按配置列表顺序逐个尝试，一个失败自动退下一个；全挂才抛错。
 * 返回实际用成功的配置，供调用方记录 model。
 */
export async function chatOnceVision(
  system: string,
  user: string,
  images: string[],
): Promise<{ content: string; config: DirectLlmConfig }> {
  const configs = resolveDirectConfigs();
  if (!configs.length) throw new Error("未配置直连 API");
  const errs: string[] = [];
  for (const cfg of configs) {
    try {
      const content = await chatOnceSingle(system, user, cfg, images);
      return { content, config: cfg };
    } catch (e) {
      errs.push(e instanceof Error ? e.message : String(e));
    }
  }
  const detail = errs.length > 1 ? `（${errs.length} 个配置都试过）：${errs.join("；")}` : `：${errs[0] ?? "直连失败"}`;
  throw new Error(`直连 API 全部失败${detail}`);
}

/** 「API 设置」里测试连接：用传入（未保存）的配置发一条最小请求 */
export async function testDirectLlm(cfg: DirectLlmConfig): Promise<string> {
  const content = await chatOnceSingle("你是助手。", "只回复两个字：好的", cfg, []);
  return content.trim().slice(0, 60) || "（空回复）";
}

/** 宽松 JSON 提取（与 kaoyanDirectGenerate.ts parseLoose/extractJson 同实现）：markdown 围栏、LaTeX 反斜杠、单引号、裸 key 兜底 */
export function extractJsonLoose(text: string): Record<string, unknown> {
  let s = String(text || "").trim();
  const fence = s.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) s = fence[1].trim();
  const start = s.indexOf("{");
  const end = s.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("模型没有返回 JSON");
  return parseLooseJson(s.slice(start, end + 1));
}

function swapSingleQuotes(s: string): string {
  let out = "";
  let inStr = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (inStr) {
      out += c;
      if (c === "\\") {
        out += s[i + 1] ?? "";
        i++;
        continue;
      }
      if (c === '"') inStr = false;
      continue;
    }
    if (c === '"') {
      inStr = true;
      out += c;
      continue;
    }
    out += c === "'" ? '"' : c;
  }
  return out;
}

function quoteBareKeys(s: string): string {
  return s.replace(/([{,]\s*)([A-Za-z_][A-Za-z0-9_]*)\s*:/g, '$1"$2":');
}

function parseLooseJson(s: string): Record<string, unknown> {
  let repaired = "";
  let inStr = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (!inStr) {
      repaired += c;
      if (c === '"') inStr = true;
      continue;
    }
    if (c === "\\") {
      const nxt = s[i + 1] ?? "";
      if ('"\\/bfnrt'.includes(nxt)) {
        if ("bfnrt".includes(nxt) && /[a-z]/.test(s[i + 2] ?? "")) {
          repaired += "\\\\" + nxt;
          i++;
          continue;
        }
        repaired += c + nxt;
        i++;
        continue;
      }
      if (nxt === "u" && i + 5 < s.length && /^[0-9a-fA-F]{4}$/.test(s.slice(i + 2, i + 6))) {
        repaired += s.slice(i, i + 6);
        i += 5;
        continue;
      }
      repaired += "\\\\";
      continue;
    }
    if (c === '"') inStr = false;
    repaired += c;
  }
  const candidates = [s, repaired];
  const swapped = swapSingleQuotes(repaired);
  if (swapped !== repaired) candidates.push(swapped);
  const keyed = quoteBareKeys(swapped);
  if (keyed !== swapped) candidates.push(keyed);
  let lastErr: unknown = null;
  for (const c of candidates) {
    try {
      return JSON.parse(c) as Record<string, unknown>;
    } catch (e) {
      lastErr = e;
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error(String(lastErr));
}
