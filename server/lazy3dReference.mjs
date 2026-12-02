/**
 * 懒石项目 → Feudal3D。
 *
 * 懒石 eDrawings 查看器只给三角网格（真 STEP 要花金币下载），
 * 产物是 GLB：前端拉去打成 importedBody 新项目直接开装配；
 * 不超参考模型 64MB 上限的顺手也存一份参考模型。
 *
 * 流程：项目页抓 modeleview iframe 的 data-src（html.lazystones.com 单文件查看器，
 * 常是几十~上百 MB 的 gzip html）→ Playwright 无头加载、钩 Communicator.WebViewer、
 * 遍历叶子节点取网格 → 顶点烘净矩阵 + 逐三角面法线 → GLB → 交给 feudalApi 存参考模型。
 *
 * 接口（挂 handleFeudal3dApi，8794/8787 都有）：
 *   GET  /api/lazystones-list?cat=&search=&page=  → {items, page}
 *   POST /api/lazy3d-reference  {"id":"3813758"}  → {ok, job}
 *   GET  /api/lazy3d-reference?job=<id>          → {state, message, name?, bytes?}
 */
import { randomUUID } from "node:crypto";

const WWW = "https://www.lazystones.com";
const FETCH_HEADERS = {
  "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36",
  "accept-language": "zh-CN,zh;q=0.9",
};

const jobs = new Map(); // jobId -> {state,message,name,bytes,at,glb?}
let chain = Promise.resolve();

/** 同一时刻只开一个无头浏览器（查看器动辄上百 MB），任务串行排队。 */
export function startLazy3dReferenceJob(projectId, source = "lazystones") {
  const id = randomUUID();
  const job = { state: "running", message: "排队中…", at: Date.now(), source };
  jobs.set(id, job);
  chain = chain.then(() => (source === "jlc" ? runJlcJob(job, id, projectId) : runJob(job, id, projectId))).catch(() => {});
  for (const [k, j] of jobs) {
    if (Date.now() - j.at > 30 * 60_000) jobs.delete(k);
  }
  return id;
}

export function getLazy3dReferenceJob(id) {
  const job = jobs.get(id);
  if (!job) return null;
  const { glb: _glb, ...pub } = job; // glb 只在 file 路由下发，不随轮询回包
  return pub;
}

/** 超限模型没进参考模型库，GLB 留在任务里供前端拉去开新项目。 */
export function getLazy3dReferenceGlb(id) {
  const job = jobs.get(id);
  return job?.glb ?? null;
}

// ---------- 列表（移植 python-tools/lazy3d/serve.py 的 parse_list） ----------

export async function fetchLazyList({ cat = "", search = "", page = "1" } = {}) {
  const query = new URLSearchParams();
  if (cat) query.set("category_type", cat);
  if (search) query.set("search", search);
  if (page && page !== "1") query.set("page", page);
  const qs = query.toString();
  const url = `${WWW}/project${qs ? `?${qs}` : ""}`;
  const res = await fetch(url, { headers: FETCH_HEADERS, signal: AbortSignal.timeout(30_000) });
  if (!res.ok) throw new Error(`懒石列表 HTTP ${res.status}`);
  const html = await res.text();
  const items = [];
  const pat = /href="https:\/\/www\.lazystones\.com\/project\/(\d+)"[^>]*>\s*<img class="img" src="([^"]+)"[^>]*alt="([^"]*)"/gs;
  for (const m of html.matchAll(pat)) {
    const blk = html.slice(m.index + m[0].length, m.index + m[0].length + 3000);
    const gold = /gold_coin">\s*(\d+)/.exec(blk)?.[1];
    const soft = /con-t">\s*([^<]+)/.exec(blk)?.[1];
    const date = /date">\s*([^<]+)/.exec(blk)?.[1];
    const t2 = /title ellipsis1">\s*([^<]+)/.exec(blk)?.[1];
    items.push({
      id: m[1],
      title: (t2 ?? m[3]).trim(),
      thumb: m[2],
      gold: gold ? Number(gold) : 0,
      soft: (soft ?? "").trim(),
      date: (date ?? "").trim(),
    });
  }
  return { items, page: Number(page) || 1 };
}

// ---------- 嘉立创机电工坊 ----------

const JLC = "https://www.jlc-jdgf.com";
const JLC_CATEGORY_LABELS = {
  "2": "设备图纸",
  "3": "外壳图纸",
  "5": "CNC图纸",
  "6": "钣金图纸",
  "7": "型材DIY",
};

/** 嘉立创图纸列表。默认只取设备图纸（整机机构），前端也可切到其它一级分类。 */
export async function fetchJlcList({ cat = "2", search = "", page = "1" } = {}) {
  const pageNum = Math.max(1, Number(page) || 1);
  const res = await fetch(`${JLC}/api/cgi/fa-club/ns/draw/list/search`, {
    method: "POST",
    headers: { ...FETCH_HEADERS, "content-type": "application/json", referer: `${JLC}/machine` },
    body: JSON.stringify({
      pageNum,
      pageSize: 20,
      keyword: search,
      categoryType: cat,
      categoryBizKey: "",
      orderColumnFlag: 0,
    }),
    signal: AbortSignal.timeout(30_000),
  });
  const data = await res.json();
  if (!data?.success || !data.data) throw new Error(data?.message || `嘉立创列表 HTTP ${res.status}`);
  const items = (data.data.list ?? []).map((it) => ({
    id: String(it.resourceBizKey ?? ""),
    title: String(it.drawTitle ?? "未命名图纸"),
    thumb: String(it.drawImageUrl ?? ""),
    gold: 0,
    soft: JLC_CATEGORY_LABELS[String(it.categoryFirstLevelCode)] || "开源图纸",
    date: `下载${it.downloadCount ?? 0} · 阅读${it.readCount ?? 0}`,
  })).filter((it) => it.id);
  return { items, page: pageNum, total: data.data.total ?? 0 };
}

function decodeNextChunks(html) {
  const out = [];
  const re = /self\.__next_f\.push\(\[1,"((?:\\.|[^"\\])*)"\]\)/gs;
  for (const m of html.matchAll(re)) {
    try {
      out.push(JSON.parse(`"${m[1]}"`));
    } catch {}
  }
  return out.join("\n");
}

function extractJsonObjectAfter(text, key) {
  const keyAt = text.indexOf(`"${key}"`);
  if (keyAt < 0) return null;
  let start = text.indexOf(":", keyAt) + 1;
  while (/\s/.test(text[start] ?? "")) start++;
  if (text[start] !== "{") return null;
  let depth = 0;
  let inString = false;
  let escape = false;
  for (let i = start; i < text.length; i++) {
    const c = text[i];
    if (inString) {
      if (escape) escape = false;
      else if (c === "\\") escape = true;
      else if (c === '"') inString = false;
      continue;
    }
    if (c === '"') inString = true;
    else if (c === "{") depth++;
    else if (c === "}" && --depth === 0) return text.slice(start, i + 1);
  }
  return null;
}

async function fetchJlcDetail(resourceId) {
  const res = await fetch(`${JLC}/machine-detail/${encodeURIComponent(resourceId)}`, {
    headers: FETCH_HEADERS,
    signal: AbortSignal.timeout(30_000),
  });
  const html = await res.text();
  const decoded = decodeNextChunks(html);
  const raw = extractJsonObjectAfter(decoded, "drawingDetailInfo");
  if (!raw) throw new Error("详情页里没有解析到图纸数据");
  return JSON.parse(raw);
}

async function fetchJsonOrThrow(url, options = {}) {
  const res = await fetch(url, options);
  const data = await res.json();
  if (!data?.success) throw new Error(data?.message || `请求失败 HTTP ${res.status}`);
  return data.data;
}

async function fetchBufferOrThrow(url) {
  const res = await fetch(url, { signal: AbortSignal.timeout(120_000) });
  if (!res.ok) throw new Error(`下载模型数据失败 HTTP ${res.status}`);
  return Buffer.from(await res.arrayBuffer());
}

/**
 * 嘉立创只公开 3D 预览 token，真正文件 ID 列表藏在 viewerkit 的加密握手后面。
 * 这里不重实现那套加密，直接起一个最小 iframe 页面让官方查看器自己握手，
 * 截 listFileTempUrlById 的响应（InstanceTree.json + 一批 FMesh 的临时签名地址）。
 */
async function resolveForfaceTempUrls(fileAccessId) {
  const token = await fetchJsonOrThrow(`${JLC}/api/cgi/fa-club/file/ns/3d-preview?fileAccessId=${encodeURIComponent(fileAccessId)}`, {
    headers: { ...FETCH_HEADERS, referer: `${JLC}/machine` },
    signal: AbortSignal.timeout(30_000),
  });
  if (!token) throw new Error("嘉立创没有返回 3D 预览 token");

  const { chromium } = await import("playwright");
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    let resolveList;
    let rejectList;
    const listPromise = new Promise((resolve, reject) => {
      resolveList = resolve;
      rejectList = reject;
    });
    page.on("response", (res) => {
      if (!res.url().includes("listFileTempUrlById")) return;
      res.text().then(resolveList, rejectList);
    });
    await page.setContent(`<!doctype html><html><body><iframe src="https://viewerkit.forface3d.com/embedded" onload="window.__viewerLoaded=true" style="width:1000px;height:700px"></iframe></body></html>`);
    await page.waitForFunction(() => window.__viewerLoaded === true, null, { timeout: 30_000 });
    await page.evaluate((tokenKey) => {
      document.querySelector("iframe")?.contentWindow?.postMessage({
        options: { download: true, showShare: false, hideWebsite: true },
        tokenKey,
      }, "https://viewerkit.forface3d.com");
    }, token);
    const timeout = new Promise((_, reject) => setTimeout(() => reject(new Error("等查看器文件列表超时")), 45_000));
    const raw = await Promise.race([listPromise, timeout]);
    const data = JSON.parse(raw);
    if (!data?.success || !Array.isArray(data.data)) throw new Error(data?.msg || "查看器没有返回文件列表");
    return data.data;
  } finally {
    await browser.close().catch(() => {});
  }
}

// ---------- 任务 ----------

async function runJob(job, jobId, projectId) {
  try {
    job.message = "抓项目页…";
    const { title, view3d } = await fetchDetail(projectId);
    if (!view3d) throw new Error("该项目没有 3D 预览（只有平面图）");

    job.message = "无头浏览器加载查看器并提取网格…（大模型要数分钟）";
    const bodies = await extractMeshes(view3d);
    if (!bodies.length) throw new Error("查看器里没有提取到网格");

    job.message = `打包 GLB（${bodies.length} 个零件）…`;
    const parts = bodies.map(buildPart);
    const glb = buildGlb(parts);
    const name = safeName(`lz_${projectId}_${title || "model"}.glb`);
    // GLB 留在任务里（30 分钟内有效），前端经 fileUrl 拉去打成新项目直接开装配
    job.glb = glb;
    job.fileUrl = `/api/lazy3d-reference/file?job=${jobId}`;
    job.state = "done";
    job.name = name;
    job.bytes = glb.length;
    job.message = "done";
  } catch (err) {
    job.state = "error";
    job.message = err instanceof Error ? err.message : String(err);
  }
}

function safeName(name) {
  return String(name).replace(/[\\/:*?"<>|]/g, "_").slice(0, 120);
}

async function fetchDetail(projectId) {
  const res = await fetch(`${WWW}/project/${projectId}`, {
    headers: FETCH_HEADERS,
    signal: AbortSignal.timeout(30_000),
  });
  const html = await res.text();
  const title = /<h1 class="title">([^<]+)/.exec(html)?.[1]?.trim() ?? "";
  const iframe = /<iframe[^>]*id="modeleview"[^>]*>/.exec(html)?.[0] ?? "";
  const view3d = /data-src="([^"]+)"/.exec(iframe)?.[1] ?? "";
  return { title, view3d };
}

// ---------- Playwright 提取（移植自 lz_export.mjs，顶点按 Float32→base64 回传省内存） ----------

async function extractMeshes(viewerUrl) {
  const { chromium } = await import("playwright");
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.addInitScript(() => {
      window.__viewers = [];
      const hook = () => {
        if (!window.Communicator || window.__hooked) return;
        const orig = window.Communicator.WebViewer;
        if (!orig) return;
        window.__hooked = true;
        window.Communicator.WebViewer = function (...args) {
          const inst = new orig(...args);
          window.__viewers.push(inst);
          return inst;
        };
        window.Communicator.WebViewer.prototype = orig.prototype;
        Object.assign(window.Communicator.WebViewer, orig);
      };
      const iv = setInterval(hook, 50);
      setTimeout(() => clearInterval(iv), 120000);
    });
    await page.goto(viewerUrl, { waitUntil: "load", timeout: 300_000 });
    await page.waitForFunction(() => window.__viewers && window.__viewers.length > 0, null, { timeout: 60_000 });
    await page.waitForFunction(
      () => {
        try {
          return window.__viewers[0]?.model?.getAbsoluteRootNode() != null;
        } catch {
          return false;
        }
      },
      null,
      { timeout: 60_000 },
    ).catch(() => {});
    await page.waitForTimeout(5000);

    const data = await page.evaluate(async () => {
      const v = window.__viewers[0];
      const m = v.model;
      try { await v.waitForIdle(); } catch {}
      const root = m.getAbsoluteRootNode();
      const ids = [];
      const ancOf = new Map(); // nodeId -> 祖先 id 链（含 root），用于还原装配层级
      const walk = (id, anc) => {
        ids.push(id);
        ancOf.set(id, anc);
        let kids = [];
        try { kids = m.getNodeChildren(id) || []; } catch {}
        for (const c of kids) walk(c, anc.concat([id]));
      };
      walk(root, []);
      const b64 = (f32) => {
        const u8 = new Uint8Array(f32.buffer, f32.byteOffset, f32.byteLength);
        let s = "";
        for (let i = 0; i < u8.length; i += 0x8000) {
          s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
        }
        return btoa(s);
      };
      const bodies = [];
      for (const id of ids) {
        let kids = [];
        try { kids = m.getNodeChildren(id) || []; } catch {}
        if (kids.length > 0) continue; // 只取叶子体节点，祖先会重复聚合
        let md = null;
        try { md = await m.getNodeMeshData(id); } catch {}
        if (!md || !md.faces || !md.faces.elementCount) continue;
        const nameOf = (nid) => {
          try { return m.getNodeName(nid) || `节点${nid}`; } catch { return `节点${nid}`; }
        };
        let name = nameOf(id);
        let nm = null;
        try {
          const x = await m.getNodeNetMatrix(id);
          if (x && x.m) nm = Array.from(x.m);
        } catch {}
        // 节点颜色（懒石上零件有各自的着色）：0-255 RGB
        let color = null;
        try {
          const c = await m.getNodeColor(id);
          if (c) color = [c.r, c.g, c.b];
        } catch {}
        if (!color) {
          try {
            const c = await m.getNodeEffectiveFaceColor(id);
            if (c) color = [c.r, c.g, c.b];
          } catch {}
        }
        const anc = ancOf.get(id) || [];
        const flat = [];
        for (let e = 0; e < md.faces.elementCount; e++) {
          const el = md.faces.element(e);
          const it = el.iterate();
          while (true) {
            const vtx = it.next();
            if (!vtx) break;
            flat.push(vtx.position[0], vtx.position[1], vtx.position[2]);
          }
        }
        bodies.push({ name, nm, color, pathIds: anc, path: anc.map(nameOf), pos: b64(Float32Array.from(flat)) });
      }
      return { bodies };
    });
    return data.bodies.map((b) => {
      const u8 = Buffer.from(b.pos, "base64");
      // Buffer 底层可能是大 pool 的一段，slice 出独立对齐的 ArrayBuffer 才能直接给 Float32Array
      const pos = new Float32Array(u8.buffer.slice(u8.byteOffset, u8.byteOffset + u8.byteLength));
      return { name: b.name, nm: b.nm, color: b.color ?? null, pathIds: b.pathIds ?? [], path: b.path ?? [], pos };
    });
  } finally {
    await browser.close().catch(() => {});
  }
}

// ---------- 嘉立创 FMesh → GLB ----------

async function runJlcJob(job, jobId, resourceId) {
  try {
    job.message = "抓嘉立创详情页…";
    const detail = await fetchJlcDetail(resourceId);
    const model = detail?.model3DFile;
    if (!model?.fileSystemAccessId) throw new Error("这个图纸没有 3D 模型文件");

    job.message = "让嘉立创查看器解析 3D 预览文件列表…";
    const files = await resolveForfaceTempUrls(String(model.fileSystemAccessId));
    const treeFile = files.find((x) => String(x.fileTempUrl).includes("InstanceTree.json"));
    const meshFiles = files.filter((x) => /\.fmesh\?/i.test(String(x.fileTempUrl)));
    if (!treeFile || !meshFiles.length) throw new Error("查看器文件列表里没有轻量网格");

    job.message = `下载轻量网格（${meshFiles.length} 个分片）…`;
    const [treeBuf, meshBufs] = await Promise.all([
      fetchBufferOrThrow(treeFile.fileTempUrl),
      Promise.all(meshFiles.map((x) => fetchBufferOrThrow(x.fileTempUrl))),
    ]);
    const tree = JSON.parse(treeBuf.toString("utf8"));

    job.message = "合并三角网格并打包 GLB…";
    const meshParts = new Map();
    for (const buf of meshBufs) {
      for (const [meshId, part] of mergeFmesh(parseFmesh(buf))) meshParts.set(meshId, part);
    }
    const glb = buildJlcGlb(tree, meshParts);
    const name = safeName(`jlc_${resourceId}_${detail.drawTitle || model.fileName || "model"}.glb`);
    job.glb = glb;
    job.fileUrl = `/api/lazy3d-reference/file?job=${jobId}`;
    job.state = "done";
    job.name = name;
    job.bytes = glb.length;
    job.message = "done";
  } catch (err) {
    job.state = "error";
    job.message = err instanceof Error ? err.message : String(err);
  }
}

function parseFmesh(buf) {
  if (buf.length < 20 || buf.toString("utf8", 0, 4) !== "FMES") throw new Error("不是 FMES 网格文件");
  const jsonLen = buf.readUInt32LE(12);
  const json = JSON.parse(buf.toString("utf8", 20, 20 + jsonLen));
  let binHead = (20 + jsonLen + 3) & ~3;
  if (buf.toString("utf8", binHead + 4, binHead + 8) !== "BIN\0") {
    const scan = buf.indexOf("BIN\0", 20 + jsonLen, "utf8");
    if (scan < 4) throw new Error("FMES 里没有 BIN 块");
    binHead = scan - 4;
  }
  const binLen = buf.readUInt32LE(binHead);
  return { json, bin: buf.subarray(binHead + 8, binHead + 8 + binLen) };
}

const COMPONENT_BYTES = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 };
const TYPE_COUNT = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };

function accessorBytes(parsed, accessorIndex) {
  const acc = parsed.json.accessors?.[accessorIndex];
  if (!acc) throw new Error(`FMES accessor ${accessorIndex} 不存在`);
  const bv = parsed.json.bufferViews?.[acc.bufferView];
  if (!bv) throw new Error(`FMES bufferView ${acc.bufferView} 不存在`);
  const compBytes = COMPONENT_BYTES[acc.componentType];
  const lanes = TYPE_COUNT[acc.type];
  if (!compBytes || !lanes) throw new Error(`暂不支持 accessor 类型 ${acc.componentType}/${acc.type}`);
  const elemBytes = compBytes * lanes;
  const stride = bv.byteStride || elemBytes;
  const start = (bv.byteOffset ?? 0) + (acc.byteOffset ?? 0);
  const out = new Uint8Array(acc.count * elemBytes);
  for (let i = 0; i < acc.count; i++) {
    const s = start + i * stride;
    parsed.bin.copy(out, i * elemBytes, s, s + elemBytes);
  }
  return { bytes: out, componentType: acc.componentType, count: acc.count, type: acc.type };
}

function accessorFloat32(parsed, accessorIndex) {
  const acc = accessorBytes(parsed, accessorIndex);
  if (acc.componentType !== 5126) throw new Error("POSITION/NORMAL 不是 float32");
  return new Float32Array(acc.bytes.buffer, 0, acc.count * 3);
}

function accessorUInt(parsed, accessorIndex) {
  const acc = accessorBytes(parsed, accessorIndex);
  if (acc.componentType === 5121) return new Uint8Array(acc.bytes.buffer, 0, acc.count);
  if (acc.componentType === 5123) return new Uint16Array(acc.bytes.buffer, 0, acc.count);
  if (acc.componentType === 5125) return new Uint32Array(acc.bytes.buffer, 0, acc.count);
  throw new Error(`暂不支持索引类型 ${acc.componentType}`);
}

function computeSmoothNormals(pos, idx) {
  const nrm = new Float32Array(pos.length);
  for (let i = 0; i + 2 < idx.length; i += 3) {
    const ia = idx[i] * 3, ib = idx[i + 1] * 3, ic = idx[i + 2] * 3;
    const ax = pos[ia], ay = pos[ia + 1], az = pos[ia + 2];
    const ux = pos[ib] - ax, uy = pos[ib + 1] - ay, uz = pos[ib + 2] - az;
    const vx = pos[ic] - ax, vy = pos[ic + 1] - ay, vz = pos[ic + 2] - az;
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz) || 1;
    nx /= len; ny /= len; nz /= len;
    for (const vi of [idx[i], idx[i + 1], idx[i + 2]]) {
      nrm[vi * 3] += nx; nrm[vi * 3 + 1] += ny; nrm[vi * 3 + 2] += nz;
    }
  }
  for (let i = 0; i < nrm.length; i += 3) {
    const len = Math.hypot(nrm[i], nrm[i + 1], nrm[i + 2]) || 1;
    nrm[i] /= len; nrm[i + 1] /= len; nrm[i + 2] /= len;
  }
  return nrm;
}

/** FMesh 里 mode=3 是棱线，mode=4 才是三角面；同一 mesh 的很多三角 primitive 合成为一个。 */
function mergeFmesh(parsed) {
  const out = new Map();
  for (const mesh of parsed.json.meshes ?? []) {
    const prims = (mesh.primitives ?? []).filter((p) => p.mode === 4 && p.attributes?.POSITION != null && p.indices != null);
    if (!prims.length) continue;
    const sources = prims.map((p) => ({
      pos: accessorFloat32(parsed, p.attributes.POSITION),
      nrm: p.attributes.NORMAL != null ? accessorFloat32(parsed, p.attributes.NORMAL) : null,
      idx: accessorUInt(parsed, p.indices),
    }));
    const vertCount = sources.reduce((n, s) => n + s.pos.length / 3, 0);
    const indexCount = sources.reduce((n, s) => n + s.idx.length, 0);
    const pos = new Float32Array(vertCount * 3);
    const idx = new Uint32Array(indexCount);
    let posAt = 0;
    let idxAt = 0;
    let hasNormals = true;
    for (const s of sources) {
      const base = posAt / 3;
      pos.set(s.pos, posAt);
      if (!s.nrm) hasNormals = false;
      for (let i = 0; i < s.idx.length; i++) idx[idxAt + i] = base + s.idx[i];
      posAt += s.pos.length;
      idxAt += s.idx.length;
    }
    const nrm = new Float32Array(pos.length);
    if (hasNormals) {
      let at = 0;
      for (const s of sources) {
        nrm.set(s.nrm, at);
        at += s.nrm.length;
      }
    } else {
      nrm.set(computeSmoothNormals(pos, idx));
    }
    const min = [Infinity, Infinity, Infinity];
    const max = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < pos.length; i += 3) {
      for (let a = 0; a < 3; a++) {
        const v = pos[i + a];
        if (v < min[a]) min[a] = v;
        if (v > max[a]) max[a] = v;
      }
    }
    out.set(Number(mesh.MId), { pos, nrm, idx, verts: vertCount, min, max });
  }
  return out;
}

/** InstanceTree 的节点本来就是 glTF 风格 TRS/children，直接保留装配层级；mesh 库则跨 FMesh 分片按 MId 合并。 */
function buildJlcGlb(tree, meshParts) {
  const srcNodes = Array.isArray(tree?.nodes) ? tree.nodes : [];
  if (!srcNodes.length) throw new Error("InstanceTree 里没有节点");
  const meshIds = [...new Set(srcNodes.filter((n) => n.mesh != null).map((n) => Number(n.mesh)))].filter((id) => meshParts.has(id));
  if (!meshIds.length) throw new Error("InstanceTree 引用的 mesh 都没下载到");
  meshIds.sort((a, b) => a - b);
  const meshIndex = new Map(meshIds.map((id, i) => [id, i]));
  const meshName = new Map();
  for (const n of srcNodes) {
    const id = Number(n.mesh);
    if (n.mesh != null && !meshName.has(id)) meshName.set(id, String(n.name || `零件${id}`));
  }

  const json = {
    asset: { version: "2.0", generator: "jlc3dReference" },
    scene: 0,
    scenes: [{ nodes: [] }],
    nodes: [],
    meshes: [],
    accessors: [],
    bufferViews: [],
    materials: [{ name: "steel", doubleSided: true, pbrMetallicRoughness: { baseColorFactor: [0.77, 0.81, 0.85, 1], metallicFactor: 0.12, roughnessFactor: 0.58 } }],
    buffers: [],
  };
  const bins = [];
  let byteOffset = 0;
  const push = (arr) => {
    const buf = Buffer.from(arr.buffer, arr.byteOffset, arr.byteLength);
    json.bufferViews.push({ buffer: 0, byteOffset, byteLength: buf.length });
    bins.push(buf);
    byteOffset += buf.length;
    return json.bufferViews.length - 1;
  };

  for (const id of meshIds) {
    const part = meshParts.get(id);
    const posAcc = json.accessors.length;
    json.accessors.push({ bufferView: push(part.pos), componentType: 5126, count: part.verts, type: "VEC3", min: part.min, max: part.max });
    const nrmAcc = json.accessors.length;
    json.accessors.push({ bufferView: push(part.nrm), componentType: 5126, count: part.verts, type: "VEC3" });
    const idxAcc = json.accessors.length;
    json.accessors.push({ bufferView: push(part.idx), componentType: 5125, count: part.idx.length, type: "SCALAR" });
    json.meshes.push({
      name: meshName.get(id) || `零件${id}`,
      primitives: [{ attributes: { POSITION: posAcc, NORMAL: nrmAcc }, indices: idxAcc, material: 0 }],
    });
  }

  const childSet = new Set();
  for (const n of srcNodes) for (const c of n.children ?? []) childSet.add(Number(c));
  json.nodes = srcNodes.map((n, i) => {
    const out = { name: String(n.name || `节点${i}`) };
    const children = (n.children ?? []).map(Number).filter((c) => c >= 0 && c < srcNodes.length);
    if (children.length) out.children = children;
    const id = Number(n.mesh);
    if (n.mesh != null && meshIndex.has(id)) out.mesh = meshIndex.get(id);
    if (Array.isArray(n.translation)) out.translation = n.translation;
    if (Array.isArray(n.rotation)) out.rotation = n.rotation;
    if (Array.isArray(n.scale)) out.scale = n.scale;
    return out;
  });
  let roots = srcNodes.map((_, i) => i).filter((i) => !childSet.has(i));
  if (!roots.length) roots = [0];
  json.scenes[0].nodes = roots;
  const binBuf = Buffer.concat(bins);
  json.buffers.push({ byteLength: binBuf.length });
  return glbBuffer(json, binBuf);
}

// ---------- 网格 → GLB（顶点烘净矩阵、逐三角面法线） ----------

/**
 * 顶点烘净矩阵 + 焊接：查看器吐的是无索引三角汤（每面 3 个重复顶点），
 * 按包围盒 17bit 量化去重（double 精确范围内），面法线累加为平滑顶点法线，
 * 体积约缩到原来的 1/3。
 */
function buildPart(body) {
  const src = body.pos;
  const mtx = body.nm;
  const n = src.length;
  const world = new Float32Array(n);
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < n; i += 3) {
    let x = src[i], y = src[i + 1], z = src[i + 2];
    if (mtx) {
      const nx = mtx[0] * x + mtx[4] * y + mtx[8] * z + mtx[12];
      const ny = mtx[1] * x + mtx[5] * y + mtx[9] * z + mtx[13];
      const nz = mtx[2] * x + mtx[6] * y + mtx[10] * z + mtx[14];
      x = nx; y = ny; z = nz;
    }
    world[i] = x; world[i + 1] = y; world[i + 2] = z;
    if (x < min[0]) min[0] = x; if (x > max[0]) max[0] = x;
    if (y < min[1]) min[1] = y; if (y > max[1]) max[1] = y;
    if (z < min[2]) min[2] = z; if (z > max[2]) max[2] = z;
  }
  const span = [max[0] - min[0] || 1, max[1] - min[1] || 1, max[2] - min[2] || 1];
  const Q = 131071; // 17bit/轴，3×17bit 打包进 double 不丢精度
  const keyOf = (x, y, z) =>
    (Math.round(((x - min[0]) / span[0]) * Q) * (Q + 1) + Math.round(((y - min[1]) / span[1]) * Q)) * (Q + 1) +
    Math.round(((z - min[2]) / span[2]) * Q);
  const dedup = new Map();
  const idx = new Uint32Array(n / 3);
  const posArr = [];
  const nrmArr = [];
  for (let i = 0; i < n; i += 9) {
    const ax = world[i], ay = world[i + 1], az = world[i + 2];
    const bx = world[i + 3], by = world[i + 4], bz = world[i + 5];
    const cx = world[i + 6], cy = world[i + 7], cz = world[i + 8];
    const ux = bx - ax, uy = by - ay, uz = bz - az;
    const vx = cx - ax, vy = cy - ay, vz = cz - az;
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz) || 1;
    nx /= l; ny /= l; nz /= l;
    for (let v = 0; v < 3; v++) {
      const o = i + v * 3;
      const k = keyOf(world[o], world[o + 1], world[o + 2]);
      let vi = dedup.get(k);
      if (vi === undefined) {
        vi = posArr.length / 3;
        dedup.set(k, vi);
        posArr.push(world[o], world[o + 1], world[o + 2]);
        nrmArr.push(0, 0, 0);
      }
      nrmArr[vi * 3] += nx; nrmArr[vi * 3 + 1] += ny; nrmArr[vi * 3 + 2] += nz;
      idx[(i / 9) * 3 + v] = vi;
    }
  }
  const verts = posArr.length / 3;
  const pos = Float32Array.from(posArr);
  const nrm = Float32Array.from(nrmArr);
  for (let i = 0; i < verts * 3; i += 3) {
    const l = Math.hypot(nrm[i], nrm[i + 1], nrm[i + 2]) || 1;
    nrm[i] /= l; nrm[i + 1] /= l; nrm[i + 2] /= l;
  }
  return { name: body.name, pos, nrm, idx, verts, min, max, color: body.color, pathIds: body.pathIds, path: body.path };
}

function glbBuffer(jsonObj, binBuf) {
  let json = Buffer.from(JSON.stringify(jsonObj), "utf8");
  const jpad = (4 - (json.length % 4)) % 4;
  if (jpad) json = Buffer.concat([json, Buffer.alloc(jpad, 0x20)]);
  const bpad = (4 - (binBuf.length % 4)) % 4;
  const bin = bpad ? Buffer.concat([binBuf, Buffer.alloc(bpad)]) : binBuf;
  const total = 12 + 8 + json.length + 8 + bin.length;
  const head = Buffer.alloc(12);
  head.write("glTF", 0); head.writeUInt32LE(2, 4); head.writeUInt32LE(total, 8);
  const jh = Buffer.alloc(8); jh.writeUInt32LE(json.length, 0); jh.write("JSON", 4);
  const bh = Buffer.alloc(8); bh.writeUInt32LE(bin.length, 0); bh.write("BIN\0", 4);
  return Buffer.concat([head, jh, json, bh, bin]);
}

function buildGlb(parts) {
  const json = {
    asset: { version: "2.0", generator: "lazy3dReference" },
    scene: 0, scenes: [{ nodes: [] }],
    nodes: [], meshes: [], accessors: [], bufferViews: [],
    materials: [{ name: "steel", doubleSided: true, pbrMetallicRoughness: { baseColorFactor: [0.77, 0.81, 0.85, 1], metallicFactor: 0.12, roughnessFactor: 0.58 } }],
    buffers: [],
  };
  const bins = [];
  let byteOffset = 0;
  // 每个懒石节点颜色一个 material；没颜色的用默认钢色
  const matIndex = new Map();
  const matOf = (c) => {
    if (!c || c.length < 3) return 0;
    const k = c.join(",");
    let i = matIndex.get(k);
    if (i === undefined) {
      i = json.materials.length;
      json.materials.push({
        name: `c${k}`, doubleSided: true,
        pbrMetallicRoughness: { baseColorFactor: [c[0] / 255, c[1] / 255, c[2] / 255, 1], metallicFactor: 0.12, roughnessFactor: 0.58 },
      });
      matIndex.set(k, i);
    }
    return i;
  };
  // 装配层级：祖先 id 链唯一键（名字可能撞车），分组 node 复用
  const groupIndex = new Map();
  const rootChildren = [];
  parts.forEach((part, meshIdx) => {
    const posBytes = part.pos.length * 4, nrmBytes = part.nrm.length * 4, idxBytes = part.idx.length * 4;
    const push = (buf) => {
      json.bufferViews.push({ buffer: 0, byteOffset, byteLength: buf.length });
      bins.push(buf);
      byteOffset += buf.length;
      return json.bufferViews.length - 1;
    };
    const posAcc = json.accessors.length;
    json.accessors.push({ bufferView: push(Buffer.from(part.pos.buffer, part.pos.byteOffset, posBytes)), componentType: 5126, count: part.verts, type: "VEC3", min: part.min, max: part.max });
    const nrmAcc = json.accessors.length;
    json.accessors.push({ bufferView: push(Buffer.from(part.nrm.buffer, part.nrm.byteOffset, nrmBytes)), componentType: 5126, count: part.verts, type: "VEC3" });
    const idxAcc = json.accessors.length;
    json.accessors.push({ bufferView: push(Buffer.from(part.idx.buffer, part.idx.byteOffset, idxBytes)), componentType: 5125, count: part.idx.length, type: "SCALAR" });
    json.meshes.push({ name: part.name, primitives: [{ attributes: { POSITION: posAcc, NORMAL: nrmAcc }, indices: idxAcc, material: matOf(part.color) }] });
    // 层级：pathIds 链上的每个祖先建/复用一个分组 node
    let siblings = rootChildren;
    const pathIds = Array.isArray(part.pathIds) ? part.pathIds : [];
    const path = Array.isArray(part.path) ? part.path : [];
    let prefix = "";
    for (let d = 0; d < pathIds.length; d++) {
      prefix = prefix ? `${prefix}/${pathIds[d]}` : String(pathIds[d]);
      let gi = groupIndex.get(prefix);
      if (gi === undefined) {
        gi = json.nodes.length;
        json.nodes.push({ name: path[d] || `组${pathIds[d]}`, children: [] });
        groupIndex.set(prefix, gi);
        siblings.push(gi);
      }
      siblings = json.nodes[gi].children;
    }
    siblings.push(json.nodes.length);
    json.nodes.push({ mesh: meshIdx, name: part.name });
  });
  json.scenes[0].nodes = rootChildren;
  const binBuf = Buffer.concat(bins);
  json.buffers.push({ byteLength: binBuf.length });
  return glbBuffer(json, binBuf);
}
