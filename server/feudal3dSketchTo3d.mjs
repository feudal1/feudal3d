/**
 * POST /api/feudal3d-sketch-to-3d
 * 把手绘 PNG（data URL）发给视觉兼容的 OpenAI /v1/chat/completions，
 * 要求返回封闭轮廓 JSON；失败时让前端走笔画几何回退。
 */
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const TS_SERVER = path.resolve(__dirname, "../../ts-assistant/server");

async function importTs(name) {
  return import(pathToFileURL(path.join(TS_SERVER, name)).href);
}

function dataUrlToRaw(dataUrl) {
  const s = String(dataUrl || "");
  const idx = s.indexOf(",");
  if (idx < 0) return { mime: "image/png", base64: s, url: s.startsWith("data:") ? s : `data:image/png;base64,${s}` };
  const header = s.slice(0, idx);
  const mime = (header.match(/data:([^;]+)/) || [])[1] || "image/png";
  const base64 = s.slice(idx + 1);
  return { mime, base64, url: s.startsWith("data:") ? s : `data:${mime};base64,${base64}` };
}

const SYSTEM = `你是机械 CAD 助手。用户给你一张手绘零件俯视图（上视）。
请识别封闭外形，输出 JSON（不要 markdown 解释）：
{
  "profiles": [
    {
      "name": "零件名",
      "loops": [ [[x,y], [x,y], ...], ... ],
      "depth": 10,
      "op": "extrude"
    }
  ]
}
坐标系：原点在图像中心，X 向右，Y 向上，单位 mm。
loops[0] 为外轮廓（逆时针优先），其后为孔。
depth 为拉伸高度 mm（实心零件常见 5~30）。
只输出 JSON。`;

function buildUserPrompt({ widthPx, heightPx, spanMm, depthHintMm }) {
  return `画布约 ${widthPx}×${heightPx} 像素，映射到约 ${spanMm} mm（较长边）。
请按毫米给出封闭轮廓；若看不清尺寸，外轮廓包络大约落在 ±${(spanMm / 2).toFixed(0)} mm 内，深度可用 ${depthHintMm} mm。`;
}

function parseProfilesFromText(text, extractJson) {
  const obj = extractJson(text);
  const list = Array.isArray(obj?.profiles) ? obj.profiles : Array.isArray(obj) ? obj : [];
  const profiles = [];
  for (const item of list) {
    if (!item || typeof item !== "object") continue;
    const loopsIn = Array.isArray(item.loops) ? item.loops : Array.isArray(item.loop) ? [item.loop] : null;
    if (!loopsIn) continue;
    const loops = [];
    for (const loop of loopsIn) {
      if (!Array.isArray(loop) || loop.length < 3) continue;
      const pts = [];
      for (const p of loop) {
        if (Array.isArray(p) && p.length >= 2) {
          const x = Number(p[0]);
          const y = Number(p[1]);
          if (Number.isFinite(x) && Number.isFinite(y)) pts.push([x, y]);
        } else if (p && typeof p === "object") {
          const x = Number(p.x);
          const y = Number(p.y);
          if (Number.isFinite(x) && Number.isFinite(y)) pts.push([x, y]);
        }
      }
      if (pts.length >= 3) loops.push(pts);
    }
    if (!loops.length) continue;
    profiles.push({
      name: typeof item.name === "string" ? item.name : undefined,
      loops,
      depth: Math.max(0.5, Math.min(500, Number(item.depth) || 10)),
      op: item.op === "revolve" ? "revolve" : "extrude",
    });
  }
  return profiles;
}

/**
 * @returns {Promise<{ handled: boolean }>}
 */
export async function handleFeudal3dSketchTo3d(req, res, json) {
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
          const raw = Buffer.concat(chunks).toString("utf8");
          resolve(raw ? JSON.parse(raw) : {});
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

  const imageDataUrl = String(body.imageDataUrl || "").trim();
  if (!imageDataUrl) {
    json(res, 400, { ok: false, error: "缺少 imageDataUrl" });
    return true;
  }
  const widthPx = Math.max(1, Number(body.widthPx) || 400);
  const heightPx = Math.max(1, Number(body.heightPx) || 400);
  const spanMm = Math.max(10, Number(body.spanMm) || 100);
  const depthHintMm = Math.max(0.5, Number(body.depthHintMm) || 10);
  const { url: imageUrl, base64 } = dataUrlToRaw(imageDataUrl);
  const user = buildUserPrompt({ widthPx, heightPx, spanMm, depthHintMm });

  const errors = [];

  // 1) 模型设置里钉的 Ollama（可为 VL）；文本模型会失败，继续回退
  try {
    const { resolveSelection, getOllamaBase, ollamaChatUrl } = await importTs("modelSettings.mjs");
    const { extractJson } = await importTs("kaoyanQuiz.mjs");
    for (const section of ["hina", "quiz"]) {
      const sel = await resolveSelection(section);
      if (sel?.provider !== "ollama" || !sel.model) continue;
      try {
        const chatUrl = ollamaChatUrl(await getOllamaBase());
        const resChat = await fetch(chatUrl, {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: "Bearer ollama" },
          signal: AbortSignal.timeout(180000),
          body: JSON.stringify({
            model: sel.model,
            messages: [
              { role: "system", content: SYSTEM },
              {
                role: "user",
                content: [
                  { type: "text", text: user },
                  { type: "image_url", image_url: { url: imageUrl } },
                ],
              },
            ],
            temperature: 0.2,
            max_tokens: 4000,
            stream: false,
          }),
        });
        const raw = await resChat.text();
        if (!resChat.ok) throw new Error(`Ollama HTTP ${resChat.status}: ${raw.slice(0, 200)}`);
        const data = JSON.parse(raw);
        const content = String(data?.choices?.[0]?.message?.content ?? "").trim();
        if (!content) throw new Error("Ollama 空回复（当前模型可能不支持看图）");
        const profiles = parseProfilesFromText(content, extractJson);
        if (!profiles.length) throw new Error("Ollama 返回无法解析为轮廓");
        json(res, 200, {
          ok: true,
          profiles,
          model: `ollama:${sel.model}`,
          message: `已用本地 Ollama（${sel.model}）识别 ${profiles.length} 个轮廓`,
        });
        return true;
      } catch (e) {
        errors.push(`ollama/${section}: ${e?.message || e}`);
      }
    }
  } catch (e) {
    errors.push(`modelSettings: ${e?.message || e}`);
  }

  // 2) 出题视觉链 / chatWithFallback（带图）
  try {
    const { chatWithFallback, extractJson } = await importTs("kaoyanQuiz.mjs");
    const { resolveSelection } = await importTs("modelSettings.mjs");
    const modelSel = (await resolveSelection("quiz")) || (await resolveSelection("hina"));
    const { content, model } = await chatWithFallback({
      system: SYSTEM,
      user,
      images: [imageUrl],
      modelSel,
      extraBody: { temperature: 0.2, max_tokens: 4000 },
    });
    const profiles = parseProfilesFromText(content, extractJson);
    if (!profiles.length) throw new Error("视觉链返回无法解析为轮廓");
    json(res, 200, {
      ok: true,
      profiles,
      model: String(model || ""),
      message: `已用视觉模型识别 ${profiles.length} 个轮廓`,
    });
    return true;
  } catch (e) {
    errors.push(`chatWithFallback: ${e?.message || e}`);
  }

  // 3) 智谱 GLM 看图
  try {
    const { glmLookAtImage } = await importTs("glmVision.mjs");
    const { extractJson } = await importTs("kaoyanQuiz.mjs");
    const { text, model } = await glmLookAtImage({
      imageBase64: base64,
      prompt: `${SYSTEM}\n\n${user}`,
      timeoutMs: 180000,
    });
    const profiles = parseProfilesFromText(text, extractJson);
    if (!profiles.length) throw new Error("GLM 返回无法解析为轮廓");
    json(res, 200, {
      ok: true,
      profiles,
      model: String(model || "glm"),
      message: `已用 GLM 识别 ${profiles.length} 个轮廓`,
    });
    return true;
  } catch (e) {
    errors.push(`glm: ${e?.message || e}`);
  }

  json(res, 502, {
    ok: false,
    error: `没有可用的视觉模型：${errors.slice(0, 3).join(" | ")}`,
    message: "请在「模型设置」配置可看图的本地 VL 模型，或配置智谱 GLM Key。前端将尝试按笔画几何拉伸。",
  });
  return true;
}
