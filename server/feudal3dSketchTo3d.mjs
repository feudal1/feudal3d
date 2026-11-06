/**
 * POST /api/feudal3d-sketch-to-3d
 * 工程手绘 → 视觉模型 → CAD 轮廓 JSON。
 * 红笔/尺寸标注不是外形；轴测钣金要拆成多块板。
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

function normalizePartKind(raw) {
  const s = String(raw || "").trim().toLowerCase();
  if (s === "machined" || s === "机加" || s === "机加件" || s === "machine" || s === "milling") return "machined";
  return "sheet"; // 钣金件
}

function buildSystemPrompt(partKind) {
  const kind = normalizePartKind(partKind);
  const kindLabel = kind === "machined" ? "机加件" : "钣金件";
  const kindRules =
    kind === "machined"
      ? `## 用户已指定：机加件
- 按**机加工零件**理解：方料/圆棒等块状毛坯，拉伸凸台、挖槽、通孔/沉孔、凸台。
- 尺寸描述的是外形与特征大小；**不要**默认成等厚钣金折弯。
- 除非图上明确写了板厚/T=，否则「深度」备选表示该实体的拉伸高度或主体厚度。
- 俯视封闭外形 → 一块轮廓按深度拉伸；有多个封闭区可输出多个 extrude。
- 不要为了「像钣金」而拆成互相垂直的薄板。`
      : `## 用户已指定：钣金件
- 按**钣金**理解：等厚板料、折弯/翻边；L/U/槽形等用**多块互相垂直的板**（不同 plane）表达。
- 手写 T=/厚度 为板厚（各板 depth）；没有写厚度时才用面板「深度」备选。
- 例：高 60、底 50、宽 40、T=4 的 L 钣金 → 底板 plane:"top" + 立板 plane:"front"，depth 都为 4。
- **不要**当成厚实机加块，也不要把轴测线框+尺寸箭头整页挤成一块带怪孔的平板。`;

  return `你是机械 CAD 助手。用户给你一张**工程手绘草图**，并明确这是「${kindLabel}」。不是 logo，也不是要整页涂鸦原样挤出。

## 绝对不要当外形的东西
- 手写标题（如「1 钣金件」「机加件」）、零件名
- 尺寸数字（60、50、40…）、尺寸界线、箭头、延伸线
- 厚度/板厚备注：T=4mm、t=2、厚度 3 等
- 红色笔迹（约定：红=尺寸/注释；黑/深色=零件外形）。即使全是同色，也要用视觉把文字/箭头与零件轮廓分开。

${kindRules}

## 坐标系（世界 mm，右手，Y 向上）
- plane "top"（上视）：草图 UV→世界 (u, 0, -v)，法向 +Y，depth 沿 +Y
- plane "front"（前视）：草图 UV→世界 (u, v, 0)，法向 +Z，depth 沿 +Z
- plane "right"（右视）：草图 UV→世界 (0, v, -u)，法向 +X，depth 沿 +X
- origin 为该板/特征草图原点的世界坐标 [x,y,z]；缺省 [0,0,0]
- loops 坐标是**真实尺寸 mm**（用图上标注），不是像素。loops[0] 外轮廓，其后为孔。

## 只输出 JSON（不要 markdown）
{
  "profiles": [
    {
      "name": "特征名",
      "plane": "top",
      "origin": [0, 0, 0],
      "loops": [[[0,0],[50,0],[50,40],[0,40]]],
      "depth": 4,
      "op": "extrude"
    }
  ],
  "notes": "简述读到的尺寸与零件类型（${kindLabel}）"
}`;
}

function buildUserPrompt({ widthPx, heightPx, spanMm, depthHintMm, geomStrokeCount, dimStrokeCount, geomColor, dimColor, partKind }) {
  const kind = normalizePartKind(partKind);
  const kindLabel = kind === "machined" ? "机加件" : "钣金件";
  const kindHint =
    kind === "machined"
      ? "按机加件：块料/拉伸/挖槽/孔，不要拆成钣金折弯薄板。"
      : "按钣金件：等厚板+折弯；L/U 形拆成多块垂直板，厚度用 T= 或深度备选。";
  return `画布约 ${widthPx}×${heightPx} px。
用户选择的零件类型：**${kindLabel}**（partKind=${kind}）。
外形笔颜色 ${geomColor || "#1e293b"}（约 ${geomStrokeCount ?? "?"} 笔），尺寸/注释笔 ${dimColor || "#dc2626"}（约 ${dimStrokeCount ?? "?"} 笔）。
面板深度备选 ${depthHintMm} mm（钣金：仅当图上没有 T=/厚度时用作板厚；机加：用作主体拉伸高度）。
${kindHint}
尺寸数字与红笔不是外形。`;
}

function parsePlane(raw) {
  const s = String(raw || "").toLowerCase();
  if (s === "top" || s === "上视" || s === "xz") return "top";
  if (s === "front" || s === "前视") return "front";
  if (s === "right" || s === "右视") return "right";
  return "top";
}

function parseOrigin(raw) {
  if (!Array.isArray(raw) || raw.length < 3) return undefined;
  const x = Number(raw[0]);
  const y = Number(raw[1]);
  const z = Number(raw[2]);
  if (![x, y, z].every(Number.isFinite)) return undefined;
  return [x, y, z];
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
      depth: Math.max(0.5, Math.min(500, Number(item.depth) || Number(item.thickness) || 10)),
      op: item.op === "revolve" ? "revolve" : "extrude",
      plane: parsePlane(item.plane),
      origin: parseOrigin(item.origin),
    });
  }
  return profiles;
}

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
  const partKind = normalizePartKind(body.partKind || body.partKindLabel);
  const { url: imageUrl, base64 } = dataUrlToRaw(imageDataUrl);
  const SYSTEM = buildSystemPrompt(partKind);
  const user = buildUserPrompt({
    widthPx,
    heightPx,
    spanMm,
    depthHintMm,
    geomStrokeCount: body.geomStrokeCount,
    dimStrokeCount: body.dimStrokeCount,
    geomColor: body.geomColor,
    dimColor: body.dimColor,
    partKind,
  });

  const errors = [];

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
            temperature: 0.15,
            max_tokens: 5000,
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
          message: `已用本地 Ollama（${sel.model}）识别 ${profiles.length} 个板/实体`,
        });
        return true;
      } catch (e) {
        errors.push(`ollama/${section}: ${e?.message || e}`);
      }
    }
  } catch (e) {
    errors.push(`modelSettings: ${e?.message || e}`);
  }

  try {
    const { chatWithFallback, extractJson } = await importTs("kaoyanQuiz.mjs");
    const { resolveSelection } = await importTs("modelSettings.mjs");
    const modelSel = (await resolveSelection("quiz")) || (await resolveSelection("hina"));
    const { content, model } = await chatWithFallback({
      system: SYSTEM,
      user,
      images: [imageUrl],
      modelSel,
      extraBody: { temperature: 0.15, max_tokens: 5000 },
    });
    const profiles = parseProfilesFromText(content, extractJson);
    if (!profiles.length) throw new Error("视觉链返回无法解析为轮廓");
    json(res, 200, {
      ok: true,
      profiles,
      model: String(model || ""),
      message: `已用视觉模型识别 ${profiles.length} 个板/实体`,
    });
    return true;
  } catch (e) {
    errors.push(`chatWithFallback: ${e?.message || e}`);
  }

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
      message: `已用 GLM 识别 ${profiles.length} 个板/实体`,
    });
    return true;
  } catch (e) {
    errors.push(`glm: ${e?.message || e}`);
  }

  json(res, 502, {
    ok: false,
    error: `没有可用的视觉模型：${errors.slice(0, 3).join(" | ")}`,
    message: "请配置可看图的 VL 模型。前端只会用黑色「外形」封闭线做几何回退，不会把尺寸箭头挤成实体。",
  });
  return true;
}
