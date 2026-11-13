/**
 * Public AI-facing helpers for Feudal3D (llms.txt companion).
 * Mounted from feudalApi.mjs under /api/feudal3d-ai*.
 */
import { existsSync, promises as fs } from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const LLMS_CANDIDATES = [
  path.resolve(__dirname, "../../ts-assistant/public/llms.txt"),
  path.resolve(__dirname, "../../ts-assistant/dist-web/llms.txt"),
  path.resolve(__dirname, "../public/llms.txt"),
];

function projectsDir(viewDir) {
  return path.join(viewDir, "feudal3d_projects");
}

function safeStem(name) {
  const stem = String(name || "ai-part")
    .replace(/[\\/:*?"<>|]/g, "_")
    .replace(/\.f3d\.json$/i, "")
    .trim()
    .slice(0, 80);
  return stem || "ai-part";
}

function clampMm(n, fallback, min = 0.5, max = 2000) {
  const v = Number(n);
  if (!Number.isFinite(v)) return fallback;
  return Math.min(max, Math.max(min, v));
}

function rectLoop(cx, cy, w, h) {
  const x0 = cx - w / 2;
  const x1 = cx + w / 2;
  const y0 = cy - h / 2;
  const y1 = cy + h / 2;
  return [
    [x0, y0],
    [x1, y0],
    [x1, y1],
    [x0, y1],
  ];
}

function circleLoop(cx, cy, r, segments = 48) {
  const pts = [];
  for (let i = 0; i < segments; i++) {
    const a = (i / segments) * Math.PI * 2;
    pts.push([+(cx + Math.cos(a) * r).toFixed(4), +(cy + Math.sin(a) * r).toFixed(4)]);
  }
  return pts;
}

function buildBoxDocument({ name, width, depth, height, shape }) {
  const configuration = "默认";
  const partKey = `feudal3d:${name}`;
  let body;
  if (shape === "cylinder") {
    const diameter = width;
    const r = diameter / 2;
    body = {
      type: "extrusion",
      name,
      color: "#5b8def",
      origin: [0, 0, 0],
      x: [1, 0, 0],
      y: [0, 1, 0],
      axis: [0, 0, 1],
      depth: height,
      loops: [circleLoop(0, 0, r)],
      operations: [],
    };
  } else {
    // box / plate: plate is a flat box (height = thickness)
    body = {
      type: "extrusion",
      name,
      color: shape === "plate" ? "#8fb3d9" : "#3d6ea5",
      origin: [0, 0, 0],
      x: [1, 0, 0],
      y: [0, 1, 0],
      axis: [0, 0, 1],
      depth: height,
      loops: [rectLoop(width / 2, 0, width, depth)],
      operations: [],
    };
  }
  const components = [
    {
      id: `${name}-1`,
      parentId: "",
      name,
      path: partKey,
      configuration,
      assembly: false,
      suppressed: false,
      hidden: false,
      fixed: true,
      transformSI: [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1],
    },
  ];
  return {
    format: "feudal3d-assembly-2",
    name,
    sourcePath: "feudal3d://ai-create",
    configuration,
    capturedAt: new Date().toISOString(),
    components,
    mates: [],
    warnings: ["Created by /api/feudal3d-ai/create for external AI access"],
    parts: {
      [`${partKey}|${configuration}`]: { nativeBodies: [body] },
    },
  };
}

function resolvePythonBin() {
  if (process.env.FEUDAL_PYTHON) return process.env.FEUDAL_PYTHON;
  const candidates =
    process.platform === "win32"
      ? [
          "C:\\Users\\Administrator\\AppData\\Local\\Programs\\Python\\Python310\\python.exe",
          "C:\\Users\\Administrator\\AppData\\Local\\Programs\\Python\\Python312\\python.exe",
          "E:\\code\\py311\\python.exe",
          "py",
          "python",
        ]
      : ["python3", "python"];
  for (const bin of candidates) {
    const probe = spawnSync(bin, ["-c", "print(1)"], { encoding: "utf8" });
    if (probe.status === 0) return bin;
  }
  return process.platform === "win32" ? "py" : "python3";
}

function writePreviewPng(outPath, { name, shape, width, depth, height }) {
  const script = path.join(__dirname, "write_preview_png.py");
  const bin = resolvePythonBin();
  const args =
    bin === "py"
      ? ["-3", script, outPath, String(name), String(shape), String(width), String(depth), String(height)]
      : [script, outPath, String(name), String(shape), String(width), String(depth), String(height)];
  const r = spawnSync(bin, args, { encoding: "utf8" });
  if (r.status !== 0) {
    throw new Error((r.stderr || r.stdout || "preview png failed").trim());
  }
}

function writePreviewPngFromDocument(outPath, docPath) {
  const script = path.join(__dirname, "write_preview_png.py");
  const bin = resolvePythonBin();
  const args =
    bin === "py"
      ? ["-3", script, "--from-json", docPath, outPath]
      : [script, "--from-json", docPath, outPath];
  const r = spawnSync(bin, args, { encoding: "utf8" });
  if (r.status !== 0) {
    throw new Error((r.stderr || r.stdout || "preview png from document failed").trim());
  }
}

function sniffImageMime(buf) {
  if (!buf || buf.length < 3) return "image/png";
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "image/jpeg";
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return "image/png";
  if (buf[0] === 0x52 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x46) return "image/webp";
  return "image/png";
}

async function queueUiRefreshFromProject(ctx, filePath, document) {
  const {
    persistAssemblyOpen,
    withOpenDocLock,
    readOpenDoc,
    pruneOpenDoc,
    writeOpenDoc,
  } = ctx;
  if (typeof persistAssemblyOpen !== "function" || typeof withOpenDocLock !== "function") {
    return null;
  }
  const built = await persistAssemblyOpen(document, filePath, "");
  const requestId = randomUUID();
  await withOpenDocLock(async () => {
    const doc = pruneOpenDoc(await readOpenDoc());
    doc.pending = {
      requestId,
      path: built.path,
      activePartId: built.activePartId || "",
      at: Date.now(),
    };
    await writeOpenDoc(doc);
  });
  return requestId;
}

async function uniqueProjectPath(dir, stem) {
  let filePath = path.join(dir, `${stem}.f3d.json`);
  for (let n = 2; n < 50; n++) {
    try {
      await fs.access(filePath);
      filePath = path.join(dir, `${stem}-${n}.f3d.json`);
    } catch {
      break;
    }
  }
  return filePath;
}

function publicIdFromPath(filePath) {
  return path.basename(filePath).replace(/\.f3d\.json$/i, "");
}

async function resolveProjectFile(viewDir, id) {
  const stem = safeStem(id);
  if (!stem || stem.includes("..")) return null;
  const dir = projectsDir(viewDir);
  const direct = path.join(dir, `${stem}.f3d.json`);
  try {
    const st = await fs.stat(direct);
    if (st.isFile()) return direct;
  } catch {
    /* continue */
  }
  // allow prefix match for -2 suffixes only if exact stem file missing
  try {
    const names = await fs.readdir(dir);
    const hit = names.find((n) => n.toLowerCase() === `${stem}.f3d.json`.toLowerCase());
    if (hit) return path.join(dir, hit);
  } catch {
    return null;
  }
  return null;
}

async function readLlmsText() {
  for (const p of LLMS_CANDIDATES) {
    try {
      return await fs.readFile(p, "utf8");
    } catch {
      /* try next */
    }
  }
  return "# Feudal3D AI\nSee /api/feudal3d-ai for endpoints.\n";
}

/**
 * @returns {Promise<boolean>} true if handled
 */
export async function handleFeudalAiPublic(req, res, ctx) {
  const {
    json,
    readJsonBody,
    viewDir,
    rememberRecent,
    persistAssemblyOpen,
    withOpenDocLock,
    readOpenDoc,
    pruneOpenDoc,
    writeOpenDoc,
    captureLiveView,
    allowOrigin = "*",
  } = ctx;

  const url = new URL(req.url || "", "http://127.0.0.1");
  const pathname = url.pathname.replace(/\/+$/, "") || "/";

  const sendText = (status, body, type = "text/plain; charset=utf-8") => {
    res.writeHead(status, {
      "Content-Type": type,
      "Access-Control-Allow-Origin": allowOrigin,
      "Cache-Control": "no-store",
    });
    res.end(body);
  };

  const sendBuf = (status, buf, type) => {
    res.writeHead(status, {
      "Content-Type": type,
      "Access-Control-Allow-Origin": allowOrigin,
      "Cache-Control": "no-store",
    });
    res.end(buf);
  };

  if (pathname === "/api/feudal3d-ai/llms.txt" && req.method === "GET") {
    sendText(200, await readLlmsText(), "text/plain; charset=utf-8");
    return true;
  }

  if (pathname === "/api/feudal3d-ai" && req.method === "GET") {
    json(res, 200, {
      ok: true,
      name: "Feudal3D public AI API",
      docs: ["/llms.txt", "/ai/skill.md", "/ai/", "/api/feudal3d-ai/llms.txt"],
      ui: "/?initialTab=feudal3d",
      endpoints: {
        projects: { method: "GET", path: "/api/feudal3d-ai/projects" },
        create: { method: "POST", path: "/api/feudal3d-ai/create" },
        document: { method: "GET", path: "/api/feudal3d-ai/document?id=" },
        preview: { method: "GET", path: "/api/feudal3d-ai/preview?id=", note: "live WebGL/camera 3D PNG (needs Feudal3D UI open)" },
        previewPng: { method: "GET", path: "/api/feudal3d-ai/preview.png?id=", note: "alias of preview" },
        preview3view: { method: "GET", path: "/api/feudal3d-ai/preview-3view?id=", note: "orthographic/schematic PNG from document (no UI)" },
        thumb: { method: "GET", path: "/api/feudal3d-ai/thumb?id=" },
        sketchTo3d: { method: "POST", path: "/api/feudal3d-sketch-to-3d" },
        assemblyOpen: { method: "POST", path: "/api/feudal3d-assembly-open" },
        documentPut: { method: "PUT", path: "/api/feudal3d-document?doc=", note: "?doc=<窗口文档key> 写指定窗口的模型文档，空 = 共享「最近模型」档" },
        viewPng: { method: "GET", path: "/api/feudal3d-view.png", note: "?win=<窗口id> 只截指定窗口；命令可 POST {command, commandWin}" },
        listAll: { method: "GET", path: "/api/feudal3d-projects" },
      },
      note: "preview = live 3D capture; preview-3view = static orthographic. UI: /?initialTab=feudal3d",
    });
    return true;
  }

  if (pathname === "/api/feudal3d-ai/projects" && req.method === "GET") {
    const dir = projectsDir(viewDir);
    let names = [];
    try {
      names = await fs.readdir(dir);
    } catch {
      names = [];
    }
    const projects = [];
    for (const name of names) {
      if (!/\.f3d\.json$/i.test(name)) continue;
      const filePath = path.join(dir, name);
      try {
        const st = await fs.stat(filePath);
        if (!st.isFile()) continue;
        const id = publicIdFromPath(filePath);
        const thumbPath = filePath.replace(/\.f3d\.json$/i, ".thumb.png");
        const preview3dPng = filePath.replace(/\.f3d\.json$/i, ".preview-3d.png");
        const previewPng = filePath.replace(/\.f3d\.json$/i, ".preview.png");
        const preview3viewPng = filePath.replace(/\.f3d\.json$/i, ".preview-3view.png");
        const hasPreview =
          existsSync(preview3dPng) || existsSync(previewPng) || existsSync(preview3viewPng) || existsSync(thumbPath);
        projects.push({
          id,
          name: id,
          mtimeMs: st.mtimeMs,
          size: st.size,
          documentUrl: `/api/feudal3d-ai/document?id=${encodeURIComponent(id)}`,
          previewUrl: hasPreview ? `/api/feudal3d-ai/preview?id=${encodeURIComponent(id)}` : null,
          preview3viewUrl: existsSync(preview3viewPng) || existsSync(previewPng)
            ? `/api/feudal3d-ai/preview-3view?id=${encodeURIComponent(id)}`
            : null,
          thumbUrl: existsSync(thumbPath) ? `/api/feudal3d-ai/thumb?id=${encodeURIComponent(id)}` : null,
          uiUrl: `/?initialTab=feudal3d`,
        });
      } catch {
        /* skip */
      }
    }
    projects.sort((a, b) => b.mtimeMs - a.mtimeMs);
    json(res, 200, { ok: true, count: projects.length, projects });
    return true;
  }

  if (pathname === "/api/feudal3d-ai/document" && req.method === "GET") {
    const filePath = await resolveProjectFile(viewDir, url.searchParams.get("id"));
    if (!filePath) {
      json(res, 404, { ok: false, error: "project not found" });
      return true;
    }
    const raw = await fs.readFile(filePath, "utf8");
    res.writeHead(200, {
      "Content-Type": "application/json; charset=utf-8",
      "Access-Control-Allow-Origin": allowOrigin,
      "Cache-Control": "no-store",
    });
    res.end(raw);
    return true;
  }

  const isPreviewPngAlias = pathname === "/api/feudal3d-ai/preview.png";
  if ((pathname === "/api/feudal3d-ai/preview" || isPreviewPngAlias) && req.method === "GET") {
    const filePath = await resolveProjectFile(viewDir, url.searchParams.get("id"));
    if (!filePath) {
      json(res, 404, { ok: false, error: "project not found" });
      return true;
    }
    const preview3dPath = filePath.replace(/\.f3d\.json$/i, ".preview-3d.png");
    const legacyPreviewPath = filePath.replace(/\.f3d\.json$/i, ".preview.png");
    const noRefresh = url.searchParams.get("noRefresh") === "1" || url.searchParams.get("cached") === "1";
    const settleMs = Math.min(8000, Math.max(0, Number(url.searchParams.get("settleMs") || 2800) || 2800));

    const sendPreviewImage = (buf, mime = "image/png", headers = {}) => {
      const type = String(mime || "image/png").toLowerCase().startsWith("image/")
        ? String(mime || "image/png")
        : "image/png";
      res.writeHead(200, {
        "Content-Type": type,
        "Access-Control-Allow-Origin": allowOrigin,
        "Cache-Control": "no-store",
        "X-Feudal3d-Preview-Kind": "3d",
        ...headers,
      });
      res.end(buf);
    };

    if (noRefresh) {
      for (const candidate of [preview3dPath, legacyPreviewPath]) {
        try {
          const buf = await fs.readFile(candidate);
          sendPreviewImage(buf, sniffImageMime(buf), { "X-Feudal3d-Preview-Refreshed": "0", "X-Feudal3d-Fresh": "0" });
          return true;
        } catch {
          /* try next */
        }
      }
      json(res, 404, {
        ok: false,
        error: "no cached 3D preview yet; open /?initialTab=feudal3d and GET preview without cached=1",
      });
      return true;
    }

    let document = null;
    try {
      document = JSON.parse(await fs.readFile(filePath, "utf8"));
    } catch (err) {
      json(res, 500, { ok: false, error: err instanceof Error ? err.message : String(err) });
      return true;
    }

    let requestId = null;
    try {
      requestId = await queueUiRefreshFromProject(
        { persistAssemblyOpen, withOpenDocLock, readOpenDoc, pruneOpenDoc, writeOpenDoc },
        filePath,
        document,
      );
    } catch (err) {
      console.warn("[feudal3d-ai] preview UI refresh failed:", err instanceof Error ? err.message : err);
    }

    if (typeof captureLiveView !== "function") {
      json(res, 500, { ok: false, error: "live 3D capture not wired" });
      return true;
    }

    const capture = await captureLiveView({ settleMs, timeoutMs: 22_000 });
    if (!capture?.buf) {
      json(res, 504, {
        ok: false,
        error: "3D preview capture timed out",
        message:
          "已排队刷新工程，但 22 秒内未收到 WebGL/相机截图。请保持 /?initialTab=feudal3d 打开并聚焦，或改用 GET /api/feudal3d-ai/preview-3view?id= 取三视图/示意图。",
        requestId,
        preview3viewUrl: `/api/feudal3d-ai/preview-3view?id=${encodeURIComponent(url.searchParams.get("id") || "")}`,
        viewPng: "/api/feudal3d-view.png",
      });
      return true;
    }

    try {
      await fs.writeFile(preview3dPath, capture.buf);
      await fs.writeFile(legacyPreviewPath, capture.buf);
    } catch (err) {
      console.warn("[feudal3d-ai] save 3d preview failed:", err instanceof Error ? err.message : err);
    }

    sendPreviewImage(capture.buf, capture.mime || "image/png", {
      ...(requestId ? { "X-Feudal3d-Open-Request-Id": requestId } : {}),
      "X-Feudal3d-Preview-Refreshed": "1",
      "X-Feudal3d-Fresh": capture.fresh ? "1" : "0",
      "X-Feudal3d-Captured-At": String(capture.at || 0),
    });
    return true;
  }

  if (pathname === "/api/feudal3d-ai/preview-3view" && req.method === "GET") {
    const filePath = await resolveProjectFile(viewDir, url.searchParams.get("id"));
    if (!filePath) {
      json(res, 404, { ok: false, error: "project not found" });
      return true;
    }
    const outPath = filePath.replace(/\.f3d\.json$/i, ".preview-3view.png");
    const legacyPreviewPath = filePath.replace(/\.f3d\.json$/i, ".preview.png");
    const noRefresh = url.searchParams.get("noRefresh") === "1" || url.searchParams.get("cached") === "1";
    if (!noRefresh) {
      try {
        writePreviewPngFromDocument(outPath, filePath);
      } catch (err) {
        console.warn("[feudal3d-ai] preview-3view regenerate failed:", err instanceof Error ? err.message : err);
      }
    }
    for (const candidate of [outPath, legacyPreviewPath]) {
      try {
        const buf = await fs.readFile(candidate);
        res.writeHead(200, {
          "Content-Type": "image/png",
          "Access-Control-Allow-Origin": allowOrigin,
          "Cache-Control": "no-store",
          "X-Feudal3d-Preview-Kind": "3view",
          "X-Feudal3d-Preview-Refreshed": noRefresh ? "0" : "1",
        });
        res.end(buf);
        return true;
      } catch {
        /* try next */
      }
    }
    json(res, 404, { ok: false, error: "no 3-view preview png yet" });
    return true;
  }

  if (pathname === "/api/feudal3d-ai/thumb" && req.method === "GET") {
    const filePath = await resolveProjectFile(viewDir, url.searchParams.get("id"));
    if (!filePath) {
      json(res, 404, { ok: false, error: "project not found" });
      return true;
    }
    const thumbPath = filePath.replace(/\.f3d\.json$/i, ".thumb.png");
    try {
      const buf = await fs.readFile(thumbPath);
      sendBuf(200, buf, "image/png");
      return true;
    } catch {
      json(res, 404, { ok: false, error: "no thumb" });
      return true;
    }
  }

  if (pathname === "/api/feudal3d-ai/create" && req.method === "POST") {
    try {
      const body = await readJsonBody(req);
      const shapeRaw = String(body?.shape || body?.type || "box").toLowerCase();
      const shape = shapeRaw === "cylinder" || shapeRaw === "plate" ? shapeRaw : "box";
      const name = safeStem(body?.name || `ai-${shape}`);
      const width = clampMm(body?.width ?? body?.diameter ?? (shape === "cylinder" ? 30 : 40), shape === "cylinder" ? 30 : 40);
      const depth = clampMm(body?.depth ?? body?.length ?? (shape === "cylinder" ? width : 30), shape === "cylinder" ? width : 30);
      const height = clampMm(body?.height ?? body?.thickness ?? (shape === "plate" ? 2 : 20), shape === "plate" ? 2 : 20);
      const openInUi = body?.openInUi !== false;

      const document = buildBoxDocument({ name, width, depth, height, shape });
      const dir = projectsDir(viewDir);
      await fs.mkdir(dir, { recursive: true });
      const filePath = await uniqueProjectPath(dir, name);
      await fs.writeFile(filePath, JSON.stringify(document), "utf8");
      const png3viewPath = filePath.replace(/\.f3d\.json$/i, ".preview-3view.png");
      writePreviewPng(png3viewPath, { name: publicIdFromPath(filePath), shape, width, depth, height });
      if (typeof rememberRecent === "function") await rememberRecent([filePath]);

      let requestId = null;
      if (openInUi && typeof persistAssemblyOpen === "function") {
        const built = await persistAssemblyOpen(document, filePath, "");
        requestId = randomUUID();
        if (typeof withOpenDocLock === "function") {
          await withOpenDocLock(async () => {
            const doc = pruneOpenDoc(await readOpenDoc());
            doc.pending = { requestId, path: built.path, activePartId: built.activePartId || "", at: Date.now() };
            await writeOpenDoc(doc);
          });
        }
      }

      const id = publicIdFromPath(filePath);
      json(res, 200, {
        ok: true,
        id,
        name: document.name,
        shape,
        sizeMm: { width, depth, height },
        path: filePath,
        requestId,
        uiUrl: "/?initialTab=feudal3d",
        documentUrl: `/api/feudal3d-ai/document?id=${encodeURIComponent(id)}`,
        previewUrl: `/api/feudal3d-ai/preview?id=${encodeURIComponent(id)}`,
        preview3viewUrl: `/api/feudal3d-ai/preview-3view?id=${encodeURIComponent(id)}`,
        howToSee:
          "previewUrl = live WebGL/camera 3D PNG (keep /?initialTab=feudal3d open). preview3viewUrl = static orthographic/schematic PNG (no UI).",
      });
    } catch (err) {
      json(res, 500, { ok: false, error: err instanceof Error ? err.message : String(err) });
    }
    return true;
  }

  return false;
}
