/**
 * 「AI 对话 Devin」后端：经 ACP（Agent Client Protocol）连本机 Devin CLI。
 *
 *   POST /api/feudal3d-devin-chat   {op:"send",text,image:{data,mimeType}} → 起一轮
 *                                   {op:"new"} → 新会话   {op:"cancel"} → 中断本轮
 *   GET  /api/feudal3d-devin-chat/state?since=N → 增量事件 {items[],seq,running,...}
 *
 * 实现：常驻子进程 `devin.exe acp`（stdio JSON-RPC）。initialize →
 * authenticate（methodId=devin-browser + _meta.api_key=凭据 windsurf_api_key）→
 * session/new(cwd=feudal3d 仓库)。session/prompt 支持 text/image 内容块，
 * 回复经 session/update 的 agent_message_chunk 流式增量返回。
 * 注意：ACP 模式不读本机 CLI 凭据文件，必须由 host 显式 authenticate。
 *
 * 覆盖项：FEUDAL3D_DEVIN_CLI 指定 devin.exe 路径；FEUDAL3D_DEVIN_API_KEY 指定凭据。
 */
import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..");
const DEFAULT_CLI = "D:\\Devin\\resources\\app\\extensions\\windsurf\\devin\\bin\\devin.exe";
const MAX_ITEMS = 800;

/* ---------- Devin CLI / 凭据 ---------- */

let cliPathCache = "";
function devinCliPath() {
  if (cliPathCache) return cliPathCache;
  const fromEnv = (process.env.FEUDAL3D_DEVIN_CLI || "").trim();
  if (fromEnv && existsSync(fromEnv)) {
    cliPathCache = fromEnv;
    return cliPathCache;
  }
  if (existsSync(DEFAULT_CLI)) {
    cliPathCache = DEFAULT_CLI;
    return cliPathCache;
  }
  // PATH 上找 devin.exe（注册过的正式安装）
  cliPathCache = fromEnv || "devin.exe";
  return cliPathCache;
}

function devinApiKey() {
  const fromEnv = (process.env.FEUDAL3D_DEVIN_API_KEY || "").trim();
  if (fromEnv) return fromEnv;
  const credPath = path.join(
    process.env.APPDATA || path.join(os.homedir(), "AppData", "Roaming"),
    "devin",
    "credentials.toml",
  );
  try {
    const toml = readFileSync(credPath, "utf8");
    const m = toml.match(/windsurf_api_key\s*=\s*"([^"]+)"/);
    return m ? m[1] : "";
  } catch {
    return "";
  }
}

/* ---------- 会话状态 / UI 事件流水 ---------- */

const S = {
  child: null,
  buf: "",
  nextId: 1,
  pending: new Map(), // id -> {resolve,reject}
  ready: false,       // initialize+authenticate 完成
  starting: null,     // Promise | null
  sessionId: "",
  running: false,
  seq: 0,
  items: [],          // {seq,...} 增量流水，前端按 since 拉取
};

function pushItem(item) {
  S.seq += 1;
  S.items.push({ seq: S.seq, ...item });
  if (S.items.length > MAX_ITEMS) S.items.splice(0, S.items.length - MAX_ITEMS);
}

function failPending(message) {
  for (const [, p] of S.pending) p.reject(new Error(message));
  S.pending.clear();
}

function agentDead(reason) {
  S.ready = false;
  S.sessionId = "";
  const wasRunning = S.running;
  S.running = false;
  failPending(`Devin 进程已退出：${reason}`);
  if (wasRunning) pushItem({ kind: "note", text: `Devin 进程已退出：${reason}` });
}

/* ---------- ACP 子进程 ---------- */

function acpSend(obj) {
  if (!S.child || S.child.killed) throw new Error("Devin 进程不在");
  S.child.stdin.write(JSON.stringify(obj) + "\n");
}

function acpCall(method, params) {
  return new Promise((resolve, reject) => {
    const id = S.nextId++;
    S.pending.set(id, { resolve, reject });
    try {
      acpSend({ jsonrpc: "2.0", id, method, params });
    } catch (err) {
      S.pending.delete(id);
      reject(err);
    }
  });
}

function onAcpLine(line) {
  if (!line.trim()) return;
  let msg;
  try {
    msg = JSON.parse(line);
  } catch {
    return; // 非 JSON 行（日志混进 stdout）忽略
  }
  if (msg.id !== undefined && (msg.result !== undefined || msg.error !== undefined)) {
    const p = S.pending.get(msg.id);
    if (p) {
      S.pending.delete(msg.id);
      if (msg.error) p.reject(new Error(msg.error.message || JSON.stringify(msg.error)));
      else p.resolve(msg.result);
    }
    return;
  }
  if (msg.method === "session/update") {
    onSessionUpdate(msg.params || {});
    return;
  }
  if (msg.method && msg.id !== undefined) {
    onAgentRequest(msg);
    return;
  }
  // 其余通知（_cognition.ai/* 等）不关心
}

function onAgentRequest(msg) {
  const reply = (result) => {
    try {
      acpSend({ jsonrpc: "2.0", id: msg.id, result });
    } catch { /* 子进程已死 */ }
  };
  if (msg.method === "session/request_permission") {
    // 面板里没法逐条点批准：自动选 allow 项（allow_once 优先），并在流水里留痕
    const params = msg.params || {};
    const options = Array.isArray(params.options) ? params.options : [];
    const pick =
      options.find((o) => o.kind === "allow_once" || /allow_once/.test(String(o.optionId))) ||
      options.find((o) => /allow/i.test(`${o.kind || ""} ${o.optionId || ""} ${o.name || ""}`)) ||
      options[0];
    const title = params.toolCall?.title || "权限请求";
    if (pick) {
      pushItem({ kind: "tool", msgId: `perm-${S.seq}`, title: `已批准：${title}`, status: "completed" });
      reply({ outcome: { outcome: "selected", optionId: pick.optionId } });
    } else {
      pushItem({ kind: "tool", msgId: `perm-${S.seq}`, title: `已拒绝（无可批准项）：${title}`, status: "failed" });
      reply({ outcome: { outcome: "cancelled" } });
    }
    return;
  }
  // 未实现的主机请求（fs/terminal 未声明能力，理论上不会来）
  try {
    acpSend({ jsonrpc: "2.0", id: msg.id, error: { code: -32601, message: `method not implemented: ${msg.method}` } });
  } catch { /* ignore */ }
}

/* 本轮助手消息的累计文本：chunk 流进来整串更新，前端按 msgId 覆盖即可 */
const turn = { msgId: "", text: "", think: "", hasThink: false };

function bumpAssistantMsg() {
  if (!turn.msgId) turn.msgId = `a-${S.seq + 1}`;
  pushItem({
    kind: "msg",
    msgId: turn.msgId,
    role: "assistant",
    text: turn.text,
    think: turn.hasThink ? turn.think : "",
  });
}

function onSessionUpdate(params) {
  const u = params.update || {};
  switch (u.sessionUpdate) {
    case "agent_message_chunk": {
      const t = u.content?.text;
      if (typeof t === "string" && t) {
        turn.text += t;
        bumpAssistantMsg();
      }
      return;
    }
    case "agent_thought_chunk": {
      const t = u.content?.text;
      if (typeof t === "string" && t) {
        turn.hasThink = true;
        turn.think += t;
        bumpAssistantMsg();
      }
      return;
    }
    case "tool_call": {
      pushItem({
        kind: "tool",
        msgId: `tc-${u.toolCallId || S.seq}`,
        title: u.title || u.kind || "工具调用",
        status: u.status || "in_progress",
      });
      return;
    }
    case "tool_call_update": {
      pushItem({
        kind: "tool",
        msgId: `tc-${u.toolCallId || S.seq}`,
        title: u.title || "",
        status: u.status || "",
      });
      return;
    }
    default:
      return; // plan / usage_update / session_info_update / *_commands_update 等略
  }
}

async function ensureAgent() {
  if (S.ready && S.child && !S.child.killed) return;
  if (S.starting) return S.starting;
  S.starting = (async () => {
    const apiKey = devinApiKey();
    if (!apiKey) {
      throw new Error("找不到 Devin 凭据（%APPDATA%\\devin\\credentials.toml 缺 windsurf_api_key，也可用 FEUDAL3D_DEVIN_API_KEY 指定）");
    }
    const child = spawn(devinCliPath(), ["acp"], {
      stdio: ["pipe", "pipe", "pipe"],
      windowsHide: true,
    });
    S.child = child;
    S.buf = "";
    child.stdout.on("data", (d) => {
      S.buf += d.toString("utf8");
      let i;
      while ((i = S.buf.indexOf("\n")) >= 0) {
        const line = S.buf.slice(0, i);
        S.buf = S.buf.slice(i + 1);
        onAcpLine(line);
      }
    });
    let errTail = "";
    child.stderr.on("data", (d) => {
      errTail = (errTail + d.toString("utf8")).slice(-4000); // 只留尾巴，报错时带上
    });
    child.on("exit", (code) => agentDead(`exit=${code}`));
    child.on("error", (err) => agentDead(err.message));
    try {
      await acpCall("initialize", {
        protocolVersion: 1,
        clientCapabilities: {},
        clientInfo: { name: "feudal3d", version: "1.0.0" },
      });
      await acpCall("authenticate", {
        methodId: "devin-browser",
        _meta: { api_key: apiKey },
      });
      S.ready = true;
    } catch (err) {
      try { child.kill(); } catch { /* ignore */ }
      S.child = null;
      const tail = errTail.trim().split("\n").slice(-3).join(" / ");
      throw new Error(`${err instanceof Error ? err.message : String(err)}${tail ? `（${tail}）` : ""}`);
    }
  })().finally(() => {
    S.starting = null;
  });
  return S.starting;
}

async function ensureSession() {
  await ensureAgent();
  if (S.sessionId) return S.sessionId;
  const res = await acpCall("session/new", { cwd: REPO_ROOT, mcpServers: [] });
  S.sessionId = String(res?.sessionId || "");
  if (!S.sessionId) throw new Error("Devin 建会话失败（没有 sessionId）");
  return S.sessionId;
}

async function sendTurn(text, image) {
  const sessionId = await ensureSession();
  S.running = true;
  turn.msgId = "";
  turn.text = "";
  turn.think = "";
  turn.hasThink = false;
  pushItem({
    kind: "msg",
    msgId: `u-${S.seq + 1}`,
    role: "user",
    text,
    img: image ? `data:${image.mimeType || "image/jpeg"};base64,${image.data}` : "",
  });
  const prompt = [];
  if (image?.data) prompt.push({ type: "image", data: image.data, mimeType: image.mimeType || "image/jpeg" });
  prompt.push({ type: "text", text });
  try {
    const res = await acpCall("session/prompt", { sessionId, prompt });
    S.running = false;
    if (!turn.text) {
      // 一轮没有任何文字回复也补一条，免得用户以为没反应
      pushItem({ kind: "msg", msgId: `a-${S.seq + 1}`, role: "assistant", text: "（本轮没有文字回复）", think: "" });
    }
    pushItem({ kind: "done", stopReason: res?.stopReason || "" });
  } catch (err) {
    S.running = false;
    pushItem({ kind: "note", text: `失败：${err instanceof Error ? err.message : String(err)}` });
    pushItem({ kind: "done", stopReason: "error" });
  }
}

async function newSession() {
  if (S.running) throw new Error("这一轮还没跑完，先停掉再开新对话");
  await ensureAgent();
  const res = await acpCall("session/new", { cwd: REPO_ROOT, mcpServers: [] });
  S.sessionId = String(res?.sessionId || "");
  if (!S.sessionId) throw new Error("Devin 建会话失败");
  pushItem({ kind: "reset" });
  return S.sessionId;
}

function cancelTurn() {
  if (!S.sessionId) return;
  try {
    acpSend({ jsonrpc: "2.0", method: "session/cancel", params: { sessionId: S.sessionId } });
  } catch { /* ignore */ }
}

/* ---------- HTTP ---------- */

export async function handleFeudal3dDevinChat(req, res, { json, readJsonBody, url }) {
  try {
    if (req.method === "GET" && String(url.pathname).endsWith("/state")) {
      const since = Math.max(0, Number(url.searchParams.get("since")) || 0);
      const floor = S.items.length ? S.items[0].seq : 0;
      const items = S.items.filter((it) => it.seq > since);
      json(res, 200, {
        ok: true,
        seq: S.seq,
        floor,
        truncated: since > 0 && since < floor - 1,
        running: S.running,
        session: !!S.sessionId,
        items,
      });
      return true;
    }
    if (req.method === "POST") {
      const body = await readJsonBody(req);
      const op = String(body?.op || "send");
      if (op === "status") {
        json(res, 200, { ok: true, running: S.running, session: !!S.sessionId, ready: S.ready, seq: S.seq });
        return true;
      }
      if (op === "new") {
        const sessionId = await newSession();
        json(res, 200, { ok: true, sessionId, seq: S.seq });
        return true;
      }
      if (op === "cancel") {
        cancelTurn();
        json(res, 200, { ok: true });
        return true;
      }
      // send
      const text = String(body?.text || "").trim() || (body?.image?.data ? "看这张截图。" : "");
      if (!text && !body?.image?.data) {
        json(res, 400, { ok: false, error: "空消息" });
        return true;
      }
      if (S.running) {
        json(res, 409, { ok: false, error: "Devin 正在回答上一条，等它说完或先停掉" });
        return true;
      }
      const image = body?.image && typeof body.image.data === "string" && body.image.data
        ? { data: String(body.image.data), mimeType: String(body.image.mimeType || "image/jpeg") }
        : null;
      if (image && image.data.length > 20 * 1024 * 1024) {
        json(res, 413, { ok: false, error: "截图太大" });
        return true;
      }
      void sendTurn(text, image); // 轮询 /state 看增量与结果，这里立即返回
      json(res, 200, { ok: true, seq: S.seq });
      return true;
    }
    json(res, 405, { ok: false, error: "method not allowed" });
    return true;
  } catch (err) {
    json(res, 500, { ok: false, error: err instanceof Error ? err.message : String(err) });
    return true;
  }
}

process.on("exit", () => {
  try { S.child?.kill(); } catch { /* ignore */ }
});
