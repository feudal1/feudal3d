/**
 * 懒石项目 → Feudal3D 参考模型。
 *
 * 懒石 eDrawings 查看器只给三角网格（真 STEP 要花金币下载），
 * 所以产物是 GLB 参考模型（右上「参考窗口」可旋转/测量），不是可编辑零件。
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

const jobs = new Map(); // jobId -> {state,message,name,bytes,at}
let chain = Promise.resolve();
let saveRefModel = null; // feudalApi 注入的 saveFeudal3dReferenceModel

export function bindLazy3dReferenceSaver(fn) {
  saveRefModel = fn;
}

/** 同一时刻只开一个无头浏览器（查看器动辄上百 MB），任务串行排队。 */
export function startLazy3dReferenceJob(projectId) {
  if (!saveRefModel) throw new Error("参考模型存储未挂载");
  const id = randomUUID();
  const job = { state: "running", message: "排队中…", at: Date.now() };
  jobs.set(id, job);
  chain = chain.then(() => runJob(job, projectId)).catch(() => {});
  for (const [k, j] of jobs) {
    if (Date.now() - j.at > 30 * 60_000) jobs.delete(k);
  }
  return id;
}

export function getLazy3dReferenceJob(id) {
  return jobs.get(id) ?? null;
}

// ---------- 列表（移植 python-tools/lazy3d/serve.py 的 parse_list） ----------

export async function fetchLazyList({ cat = "", search = "", page = "1" } = {}) {
  let url = `${WWW}/project?x=1`;
  if (cat) url += `&category_type=${encodeURIComponent(cat)}`;
  if (search) url += `&search=${encodeURIComponent(search)}`;
  if (page && page !== "1") url += `&page=${encodeURIComponent(page)}`;
  const res = await fetch(url, { headers: FETCH_HEADERS, signal: AbortSignal.timeout(30_000) });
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

// ---------- 任务 ----------

async function runJob(job, projectId) {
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
    if (glb.length > 64 * 1024 * 1024) {
      throw new Error(`GLB ${(glb.length / 1048576).toFixed(0)}MB 超过参考模型 64MB 上限`);
    }

    job.message = "写入参考模型…";
    const name = safeName(`lz_${projectId}_${title || "model"}.glb`);
    await saveRefModel(name, glb);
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
      const walk = (id) => {
        ids.push(id);
        let kids = [];
        try { kids = m.getNodeChildren(id) || []; } catch {}
        for (const c of kids) walk(c);
      };
      walk(root);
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
        let name = String(id);
        try { name = m.getNodeName(id) || String(id); } catch {}
        let nm = null;
        try {
          const x = await m.getNodeNetMatrix(id);
          if (x && x.m) nm = Array.from(x.m);
        } catch {}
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
        bodies.push({ name, nm, pos: b64(Float32Array.from(flat)) });
      }
      return { bodies };
    });
    return data.bodies.map((b) => {
      const u8 = Buffer.from(b.pos, "base64");
      // Buffer 底层可能是大 pool 的一段，slice 出独立对齐的 ArrayBuffer 才能直接给 Float32Array
      const pos = new Float32Array(u8.buffer.slice(u8.byteOffset, u8.byteOffset + u8.byteLength));
      return { name: b.name, nm: b.nm, pos };
    });
  } finally {
    await browser.close().catch(() => {});
  }
}

// ---------- 网格 → GLB（顶点烘净矩阵、逐三角面法线） ----------

function buildPart(body) {
  const src = body.pos;
  const mtx = body.nm;
  const n = src.length;
  const pos = new Float32Array(n);
  const nrm = new Float32Array(n);
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  let ax = 0, ay = 0, az = 0, bx = 0, by = 0, bz = 0, phase = 0;
  for (let i = 0; i < n; i += 3) {
    let x = src[i], y = src[i + 1], z = src[i + 2];
    if (mtx) {
      const nx = mtx[0] * x + mtx[4] * y + mtx[8] * z + mtx[12];
      const ny = mtx[1] * x + mtx[5] * y + mtx[9] * z + mtx[13];
      const nz = mtx[2] * x + mtx[6] * y + mtx[10] * z + mtx[14];
      x = nx; y = ny; z = nz;
    }
    pos[i] = x; pos[i + 1] = y; pos[i + 2] = z;
    if (x < min[0]) min[0] = x; if (x > max[0]) max[0] = x;
    if (y < min[1]) min[1] = y; if (y > max[1]) max[1] = y;
    if (z < min[2]) min[2] = z; if (z > max[2]) max[2] = z;
    if (phase === 0) { ax = x; ay = y; az = z; }
    else if (phase === 1) { bx = x; by = y; bz = z; }
    else {
      const ux = bx - ax, uy = by - ay, uz = bz - az;
      const vx = x - ax, vy = y - ay, vz = z - az;
      let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      const l = Math.hypot(nx, ny, nz) || 1;
      nx /= l; ny /= l; nz /= l;
      nrm[i - 6] = nx; nrm[i - 5] = ny; nrm[i - 4] = nz;
      nrm[i - 3] = nx; nrm[i - 2] = ny; nrm[i - 1] = nz;
      nrm[i] = nx; nrm[i + 1] = ny; nrm[i + 2] = nz;
      phase = -1;
    }
    phase++;
  }
  return { name: body.name, pos, nrm, verts: n / 3, min, max };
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
  parts.forEach((part, idx) => {
    const posBytes = part.pos.length * 4, nrmBytes = part.nrm.length * 4;
    bins.push(Buffer.from(part.pos.buffer, part.pos.byteOffset, posBytes));
    bins.push(Buffer.from(part.nrm.buffer, part.nrm.byteOffset, nrmBytes));
    const posAcc = json.accessors.length, nrmAcc = posAcc + 1;
    json.bufferViews.push({ buffer: 0, byteOffset, byteLength: posBytes });
    json.accessors.push({ bufferView: json.bufferViews.length - 1, componentType: 5126, count: part.verts, type: "VEC3", min: part.min, max: part.max });
    byteOffset += posBytes;
    json.bufferViews.push({ buffer: 0, byteOffset, byteLength: nrmBytes });
    json.accessors.push({ bufferView: json.bufferViews.length - 1, componentType: 5126, count: part.verts, type: "VEC3" });
    byteOffset += nrmBytes;
    json.meshes.push({ name: part.name, primitives: [{ attributes: { POSITION: posAcc, NORMAL: nrmAcc }, material: 0 }] });
    json.nodes.push({ mesh: idx, name: part.name });
    json.scenes[0].nodes.push(idx);
  });
  const binBuf = Buffer.concat(bins);
  json.buffers.push({ byteLength: binBuf.length });
  return glbBuffer(json, binBuf);
}
