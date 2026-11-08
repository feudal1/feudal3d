/**
 * POST /api/feudal3d-ai-chat
 * 「AI 改模型」对话：多轮聊天 + 代理循环，模型可调用工具改当前 Feudal3D 文档。
 * 走 OpenRouter 免费模型链（:free 后缀，运行时实时拉列表逐个降级）；
 * FEUDAL3D_AI_MODEL 可钉死某个模型。
 *
 * 工具（OpenAI function calling；模型不会/网关不支持时靠文本围栏协议兜底）：
 * - get_document      返回当前模型文档 JSON
 * - set_document      全量替换模型文档（前端校验后 applyDocument 重放）
 * - web_search        DuckDuckGo 搜索，返回标题/链接/摘要
 * - web_fetch         抓取网页正文文本（截断）
 */
import os from "node:os";
import path from "node:path";
import { readFileSync } from "node:fs";

const PROVIDER_CFG_PATH = path.join(os.homedir(), ".zcode", "v2", "provider_config.json");
const PINNED_MODEL = (process.env.FEUDAL3D_AI_MODEL || "").trim();
const MAX_TOOL_ROUNDS = 8;
const CHAT_TIMEOUT_MS = 180000;

/** 免费模型偏好序：适合改 JSON 文档的工具型对话排前面；列表拉不到时也用它兜底 */
const FREE_MODEL_PREFERENCE = [
  "nvidia/nemotron-3-ultra-550b-a55b:free",
  "nvidia/nemotron-3.5-super-vl:free",
  "nvidia/nemotron-3.5-lightning:free",
  "google/gemma-4-31b-it:free",
  "google/gemma-4-26b-a4b-it:free",
  "dots-studio/dots-3-note-preview:free",
  "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free",
  "xingchen-agi/xing4.0-29b-a4b:free",
];
const FREE_CHAIN_LEN = 6;

/* ---------- OpenRouter 免费模型链：实时拉 :free 列表，10min 缓存 ---------- */

let freeModelsCache = { at: 0, list: [] };

async function openRouterFreeModels() {
  if (Date.now() - freeModelsCache.at < 10 * 60 * 1000 && freeModelsCache.list.length) {
    return freeModelsCache.list;
  }
  try {
    const res = await fetch("https://openrouter.ai/api/v1/models", {
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    const ids = (Array.isArray(data?.data) ? data.data : [])
      .map((m) => String(m?.id || ""))
      .filter((id) => id.endsWith(":free"));
    if (ids.length) {
      const pref = FREE_MODEL_PREFERENCE.filter((m) => ids.includes(m));
      const rest = ids.filter((m) => !pref.includes(m));
      freeModelsCache = { at: Date.now(), list: [...pref, ...rest] };
      return freeModelsCache.list;
    }
  } catch {
    /* 拉不到用旧缓存/静态兜底 */
  }
  return freeModelsCache.list.length ? freeModelsCache.list : FREE_MODEL_PREFERENCE;
}

function openRouterKey() {
  try {
    const cfg = JSON.parse(readFileSync(PROVIDER_CFG_PATH, "utf8"));
    const rules = cfg?.config?.providerConfigRules?.providerRules ?? [];
    const op = rules.find(
      (r) => r?.config?.api?.type === "openai-chat-completions"
        && String(r?.config?.api?.baseUrl || "").includes("openrouter")
        && r?.config?.access?.apiKey,
    );
    return op ? String(op.config.access.apiKey) : "";
  } catch {
    return "";
  }
}

/** 候选 = OpenRouter 免费链逐个降级；FEUDAL3D_AI_MODEL 钉死时只剩一个 */
async function loadProviderCandidates() {
  const apiKey = openRouterKey();
  if (!apiKey) return [];
  const chatUrl = "https://openrouter.ai/api/v1/chat/completions";
  if (PINNED_MODEL) return [{ name: "op", chatUrl, apiKey, model: PINNED_MODEL }];
  const free = await openRouterFreeModels();
  return free.slice(0, FREE_CHAIN_LEN).map((model) => ({
    name: "op",
    chatUrl,
    apiKey,
    model,
  }));
}

/* ---------- 文档校验（与 src/feudal3dDocument.ts isFeudal3dDocument 对齐 + 结构抽查） ---------- */

const FEATURE_TYPES = new Set(["box", "extrude", "fillet", "cutExtrude"]);

function validDoc(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return false;
  if (raw.v !== 1) return false;
  if (raw.workspace !== "sheet" && raw.workspace !== "solid") return false;
  if (raw.sheet != null && (typeof raw.sheet !== "object" || !Array.isArray(raw.sheet.contour))) return false;
  if (raw.solid != null) {
    if (typeof raw.solid !== "object" || !Array.isArray(raw.solid.features)) return false;
    for (const f of raw.solid.features) {
      if (!f || typeof f !== "object" || !FEATURE_TYPES.has(f.type)) return false;
    }
  }
  return true;
}

/* ---------- 上网技能 ---------- */

function decodeEntities(s) {
  return String(s)
    .replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"').replace(/&#x27;|&#39;/g, "'").replace(/&#x2F;/g, "/")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&nbsp;/g, " ");
}

function stripHtml(html) {
  return decodeEntities(
    String(html)
      .replace(/<script[\s\S]*?<\/script>/gi, " ")
      .replace(/<style[\s\S]*?<\/style>/gi, " ")
      .replace(/<noscript[\s\S]*?<\/noscript>/gi, " ")
      .replace(/<!--[\s\S]*?-->/g, " ")
      .replace(/<[^>]+>/g, " "),
  ).replace(/\s+/g, " ").trim();
}

async function webSearch(query) {
  const url = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}`;
  const res = await fetch(url, {
    headers: { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) feudal3d-ai/1.0" },
    signal: AbortSignal.timeout(20000),
  });
  if (!res.ok) throw new Error(`搜索 HTTP ${res.status}`);
  const html = await res.text();
  const results = [];
  // html.duckduckgo.com: <a class="result__a" href="//duckduckgo.com/l/?uddg=<enc>">title</a> + <a class="result__snippet">snippet</a>
  const blocks = html.split(/<div[^>]*class="[^"]*result[^"]*results_links[^"]*"[^>]*>/i).slice(1);
  const parseBlock = (block) => {
    const am = block.match(/<a[^>]*class="[^"]*result__a[^"]*"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/i);
    if (!am) return null;
    let href = decodeEntities(am[1]);
    const ud = href.match(/[?&]uddg=([^&]+)/);
    if (ud) href = decodeURIComponent(ud[1]);
    const sm = block.match(/class="[^"]*result__snippet[^"]*"[^>]*>([\s\S]*?)<\/a>/i);
    return {
      title: stripHtml(am[2]).slice(0, 200),
      url: href.slice(0, 500),
      snippet: sm ? stripHtml(sm[1]).slice(0, 300) : "",
    };
  };
  for (const b of blocks) {
    const r = parseBlock(b);
    if (r) results.push(r);
    if (results.length >= 6) break;
  }
  if (!results.length) {
    // 宽松兜底：抓所有 result__a
    const re = /<a[^>]*class="[^"]*result__a[^"]*"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
    let m;
    while ((m = re.exec(html)) && results.length < 6) {
      let href = decodeEntities(m[1]);
      const ud = href.match(/[?&]uddg=([^&]+)/);
      if (ud) href = decodeURIComponent(ud[1]);
      results.push({ title: stripHtml(m[2]).slice(0, 200), url: href.slice(0, 500), snippet: "" });
    }
  }
  if (!results.length) throw new Error("搜索没有结果（可能被限流，换个关键词再试）");
  return results;
}

async function webFetch(rawUrl) {
  let u;
  try {
    u = new URL(String(rawUrl || "").trim());
  } catch {
    throw new Error("URL 无效");
  }
  if (u.protocol !== "http:" && u.protocol !== "https:") throw new Error("只支持 http(s) 链接");
  const res = await fetch(u.href, {
    headers: { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) feudal3d-ai/1.0" },
    signal: AbortSignal.timeout(25000),
    redirect: "follow",
  });
  if (!res.ok) throw new Error(`抓取 HTTP ${res.status}`);
  const ct = res.headers.get("content-type") || "";
  const raw = (await res.text()).slice(0, 400000);
  if (!ct.includes("html")) return raw.slice(0, 6000);
  const title = (raw.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1];
  const text = stripHtml(raw).slice(0, 6000);
  return `${title ? `标题：${decodeEntities(title).trim()}\n` : ""}${text}`;
}

/* ---------- 提示词 ---------- */

const DOC_SCHEMA = `## Feudal3D 文档结构（Feudal3dDocument，单位 mm，右手系 Y 向上）
{
  "v": 1, "workspace": "sheet" | "solid", "partName": "零件名",
  "thickness": 板厚mm, "kFactor": 0.1-1, "bendAngle": 默认折弯角, "flangeLength": 默认法兰长,
  "innerRadius": 折弯内R, "sheetFlat": 是否展开, "dir": 1|-1,
  "sheet": {                       // workspace=sheet：钣金件
    "contour": [[x,y]...],         // 基体法兰轮廓（草图面坐标）
    "holes": [[[x,y]...]],         // 孔环，可缺省
    "plane": {"origin":[3],"x":[3],"y":[3],"n":[3]},
    "dir": 1|-1, "thickness": mm, "kFactor": 0-1,
    "flanges": [{"id":n,"name":"边线法兰N","parentId":0或法兰id,"edgeIndex":轮廓边序号,"length":mm,"angleDeg":1-179,"radius":内R}]
  },
  "solid": {                     // workspace=solid：实体特征树，按序重放
    "extrudeCount": n,
    "features": [
      {"type":"box","id":n,"name":"长方体","size":[x,y,z],"prism":{"origin":[3],"xAxis":[3],"yAxis":[3],"zAxis":[3],"depth":mm},"contourBase":[[x,y]...],"fillets":[{"cornerIndex":n,"radius":mm}]},
      {"type":"extrude","id":n,"name":"拉伸N","depth":mm,"dir":1|-1,"prism":{同上},"contourBase":[[x,y]...],"contourInner":null|[[x,y]...],"sketchLoops":[[[x,y]...]]|null,"sketchOn":{宿主面}|null,"sketchPrim":null,"sketchPolygon":null,"fillets":[...]},
      {"type":"fillet","id":n,"name":"圆角N","hostId":宿主特征id,"cornerIndex":n,"radius":mm},
      {"type":"cutExtrude","id":n,"name":"切除N","hostId":宿主id,"depth":mm,"prism":{...},"sketchLoops":[[[x,y]...]],"sketchOn":{...}|null}
    ]
  }
}
- prism = 草图/特征局部坐标系：contourBase/sketchLoops 的 2D 点落在 prism 的 xAxis-yAxis 平面，depth 沿 zAxis。
- 特征 id 必须唯一；改尺寸只改数字字段，不要删 id/name 对应关系；新增特征用没用过的大 id。
- set_document 是全量替换：先 get_document 拿现状，改完整体提交。`;

function buildSystemPrompt() {
  return `你是 Feudal3D 建模器里的 AI 建模助手，和用户用中文对话。
用户可以连续对话让你反复修改当前 3D 模型；你也只是个助手——不确定改哪里就先问，别乱改。

${DOC_SCHEMA}

## 你可以用的技能
- get_document：随时重取当前模型文档。
- set_document：全量替换模型文档，用户界面立即重建成型。
- web_search / web_fetch：上网查资料（标准件尺寸、材料规格等）。
- 需要先查资料再改模型时先调用 web_search/web_fetch，拿到结果再 set_document。

## 动作输出（二选一，会 function calling 就用它）
1) 工具调用：直接发 tool_calls。
2) 文本围栏（不会 function calling 时用）：
   - 改模型：\`\`\`feudal3d-doc 围栏，内容是完整 Feudal3dDocument JSON（全量替换）。
   - 上网：\`\`\`feudal3d-tool 围栏，内容 {"tool":"web_search","query":"关键词"} 或 {"tool":"web_fetch","url":"https://..."}；系统执行后把结果发你，你再继续答。一次回复只调一个。

## 规则
- 改模型前先想清楚：改哪个特征、改哪些字段；只动相关的，其余原样保留。
- 文档里没有的几何（螺纹、齿形细节等）做不了就直说，别编结构。
- 回复要简短；完成修改后用一两句话说明改了什么。`;
}

/* ---------- 文本围栏协议解析（网关不支持 tools 时） ---------- */

function parseTextActions(content) {
  const out = { reply: content, doc: null, toolCall: null };
  if (!content) return out;
  const docFence = content.match(/```feudal3d-doc\s*([\s\S]*?)```/i);
  if (docFence) {
    try {
      const parsed = JSON.parse(docFence[1].trim());
      if (validDoc(parsed)) out.doc = parsed;
    } catch { /* 忽略坏 JSON */ }
    out.reply = content.replace(docFence[0], "").trim();
  }
  const toolFence = content.match(/```feudal3d-tool\s*([\s\S]*?)```/i);
  if (toolFence) {
    try {
      const t = JSON.parse(toolFence[1].trim());
      if (t && typeof t.tool === "string") {
        out.toolCall = { name: t.tool, args: (t.args && typeof t.args === "object" ? t.args : t) };
        out.reply = out.reply.replace(toolFence[0], "").trim();
      }
    } catch { /* 忽略 */ }
  }
  return out;
}

/* ---------- 工具执行 ---------- */

async function runTool(name, args, ctx) {
  const a = args && typeof args === "object" ? args : {};
  if (name === "get_document") {
    return { ok: true, document: ctx.currentDoc ?? null };
  }
  if (name === "set_document") {
    if (!validDoc(a.document)) throw new Error("document 不符合 Feudal3dDocument 结构");
    ctx.currentDoc = a.document;
    ctx.pendingDoc = a.document;
    return { ok: true, applied: true };
  }
  if (name === "web_search") {
    const q = String(a.query || a.q || "").trim();
    if (!q) throw new Error("query 为空");
    return { results: await webSearch(q) };
  }
  if (name === "web_fetch") {
    return { text: await webFetch(a.url) };
  }
  throw new Error(`未知工具 ${name}`);
}

const TOOLS = [
  {
    type: "function",
    function: {
      name: "get_document",
      description: "返回当前 Feudal3D 模型文档 JSON（Feudal3dDocument）",
      parameters: { type: "object", properties: {}, additionalProperties: false },
    },
  },
  {
    type: "function",
    function: {
      name: "set_document",
      description: "全量替换当前模型文档；先 get_document 拿现状改，整体提交。应用后用户界面立即重建模型",
      parameters: {
        type: "object",
        properties: { document: { type: "object", description: "完整 Feudal3dDocument JSON" } },
        required: ["document"],
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "web_search",
      description: "上网搜索（DuckDuckGo），返回标题/链接/摘要列表",
      parameters: {
        type: "object",
        properties: { query: { type: "string", description: "搜索关键词" } },
        required: ["query"],
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "web_fetch",
      description: "抓取网页并返回正文文本（截断约 6000 字）",
      parameters: {
        type: "object",
        properties: { url: { type: "string", description: "http(s) 链接" } },
        required: ["url"],
        additionalProperties: false,
      },
    },
  },
];

/* ---------- 上游调用 ---------- */

async function callChat(provider, messages, useTools) {
  const body = {
    model: provider.model,
    messages,
    temperature: 0.3,
    max_tokens: 8000,
    stream: false,
    ...(useTools ? { tools: TOOLS, tool_choice: "auto" } : {}),
  };
  const res = await fetch(provider.chatUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${provider.apiKey}` },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(CHAT_TIMEOUT_MS),
  });
  const raw = await res.text();
  if (!res.ok) {
    const err = new Error(`HTTP ${res.status}: ${raw.slice(0, 300)}`);
    err.status = res.status;
    err.body = raw;
    throw err;
  }
  let data;
  try {
    data = JSON.parse(raw);
  } catch {
    throw new Error(`上游返回非 JSON: ${raw.slice(0, 200)}`);
  }
  const msg = data?.choices?.[0]?.message;
  if (!msg) throw new Error("上游返回没有 choices[0].message");
  return msg;
}

function toolsUnsupported(err) {
  if (err?.status !== 400 && err?.status !== 422) return false;
  return /tool|function/i.test(String(err.body || ""));
}

function summarizeArgs(args) {
  try {
    const s = JSON.stringify(args);
    return s.length > 120 ? `${s.slice(0, 117)}...` : s;
  } catch {
    return "";
  }
}

async function agentRound(clientMessages, document) {
  const providers = await loadProviderCandidates();
  if (!providers.length) {
    throw new Error("读不到 OpenRouter key（~/.zcode/v2/provider_config.json 里 openrouter 供应商没配 apiKey）");
  }
  const ctx = { currentDoc: document ?? null, pendingDoc: null };
  const toolLog = [];
  const errors = [];

  for (const provider of providers) {
    const working = [
      { role: "system", content: buildSystemPrompt() },
      {
        role: "system",
        content: `当前模型文档（发送时的快照；用 get_document 可随时重取最新）：\n${JSON.stringify(ctx.currentDoc ?? null)}`,
      },
      ...clientMessages,
    ];
    let useTools = true;
    try {
      for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
        let msg;
        try {
          msg = await callChat(provider, working, useTools);
        } catch (e) {
          if (useTools && toolsUnsupported(e)) {
            useTools = false; // 这个模型不吃 tools 参数，后面纯文本围栏
            msg = await callChat(provider, working, false);
          } else {
            throw e;
          }
        }
        const toolCalls = Array.isArray(msg.tool_calls) ? msg.tool_calls : [];
        if (toolCalls.length) {
          working.push({ role: "assistant", content: msg.content || "", tool_calls: toolCalls });
          for (const tc of toolCalls) {
            const name = tc?.function?.name || "";
            let args = {};
            try {
              args = JSON.parse(tc?.function?.arguments || "{}");
            } catch { /* 空参数 */ }
            toolLog.push({ name, args: summarizeArgs(args) });
            let result;
            try {
              result = await runTool(name, args, ctx);
            } catch (e) {
              result = { ok: false, error: e instanceof Error ? e.message : String(e) };
            }
            working.push({
              role: "tool",
              tool_call_id: tc.id || `call_${round}`,
              content: JSON.stringify(result).slice(0, 12000),
            });
          }
          continue;
        }
        // 无 tool_calls：解析文本围栏动作；空回复算失败换下一家
        const content = String(msg.content || "");
        const parsed = parseTextActions(content);
        if (parsed.doc) {
          ctx.currentDoc = parsed.doc;
          ctx.pendingDoc = parsed.doc;
          toolLog.push({ name: "set_document", args: "（文本围栏）" });
        }
        if (parsed.toolCall) {
          toolLog.push({ name: parsed.toolCall.name, args: summarizeArgs(parsed.toolCall.args) });
          let result;
          try {
            result = await runTool(parsed.toolCall.name, parsed.toolCall.args, ctx);
          } catch (e) {
            result = { ok: false, error: e instanceof Error ? e.message : String(e) };
          }
          working.push({ role: "assistant", content });
          working.push({ role: "user", content: `工具 ${parsed.toolCall.name} 结果：\n${JSON.stringify(result).slice(0, 12000)}` });
          continue;
        }
        if (!content.trim() && !parsed.doc) throw new Error("空回复");
        return {
          reply: parsed.reply || (parsed.doc ? "已应用修改。" : "（无回复内容）"),
          document: ctx.pendingDoc,
          model: `${provider.name}:${provider.model}`,
          toolLog,
        };
      }
      return {
        reply: "工具调用轮次到上限了，先说结论：" + (ctx.pendingDoc ? "已应用修改。" : "没能完成全部操作。"),
        document: ctx.pendingDoc,
        model: `${provider.name}:${provider.model}`,
        toolLog,
      };
    } catch (e) {
      errors.push(`${provider.model}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  throw new Error(`免费模型都失败：${errors.join("；")}`);
}

/* ---------- HTTP 入口 ---------- */

export async function handleFeudal3dAiChat(req, res, json) {
  if (req.method !== "POST") {
    json(res, 405, { ok: false, error: "只用 POST" });
    return true;
  }
  let body;
  try {
    body = await new Promise((resolve, reject) => {
      const chunks = [];
      req.on("data", (c) => chunks.push(c));
      req.on("end", () => {
        try {
          resolve(JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}"));
        } catch (e) {
          reject(e);
        }
      });
      req.on("error", reject);
    });
  } catch {
    json(res, 400, { ok: false, error: "请求体不是 JSON" });
    return true;
  }

  const rawMessages = Array.isArray(body.messages) ? body.messages : [];
  const clientMessages = rawMessages
    .filter((m) => m && (m.role === "user" || m.role === "assistant") && typeof m.content === "string")
    .slice(-40)
    .map((m) => ({ role: m.role, content: m.content.slice(0, 20000) }));
  if (!clientMessages.length || clientMessages[clientMessages.length - 1].role !== "user") {
    json(res, 400, { ok: false, error: "messages 要以一条 user 消息结尾" });
    return true;
  }
  const document = validDoc(body.document) ? body.document : null;

  try {
    const result = await agentRound(clientMessages, document);
    json(res, 200, { ok: true, ...result });
  } catch (e) {
    json(res, 502, { ok: false, error: e instanceof Error ? e.message : String(e) });
  }
  return true;
}
