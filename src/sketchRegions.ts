/**
 * 草图封闭环被已有实体的截面线切开之后，拆成可点选的面内区域。
 * 点在区域内任意位置即可（不必是中心）。没被切开时整环仍是一块。
 */

export type Pt = { x: number; y: number };

export type SketchRegion = {
  /** 外轮廓，逆时针 */
  outer: Pt[];
  /** 完全落在这块里面、且没被切穿的孔 */
  holes: Pt[][];
};

const EPS = 1e-3;
const MIN_FACE = 0.2;

function snap(v: number): number {
  return Math.round(v / EPS) * EPS;
}

function snapPt(p: Pt): Pt {
  return { x: snap(p.x), y: snap(p.y) };
}

function sub(a: Pt, b: Pt): Pt {
  return { x: a.x - b.x, y: a.y - b.y };
}

function cross(a: Pt, b: Pt): number {
  return a.x * b.y - a.y * b.x;
}

function dot(a: Pt, b: Pt): number {
  return a.x * b.x + a.y * b.y;
}

function hypot(a: Pt): number {
  return Math.hypot(a.x, a.y);
}

function signedArea(loop: Pt[]): number {
  let s = 0;
  for (let i = 0; i < loop.length; i++) {
    const a = loop[i];
    const b = loop[(i + 1) % loop.length];
    s += a.x * b.y - b.x * a.y;
  }
  return s / 2;
}

function cleanLoop(loop: Pt[]): Pt[] {
  const out: Pt[] = [];
  for (const p of loop) {
    const q = snapPt(p);
    const prev = out[out.length - 1];
    if (prev && Math.hypot(prev.x - q.x, prev.y - q.y) <= EPS) continue;
    out.push(q);
  }
  if (out.length >= 2 && Math.hypot(out[0].x - out[out.length - 1].x, out[0].y - out[out.length - 1].y) <= EPS) out.pop();
  return out.length >= 3 ? out : [];
}

/** 点到线段的距离；投影落在线段外时算到端点 */
function distToSeg(p: Pt, a: Pt, b: Pt): number {
  const ab = sub(b, a);
  const len2 = dot(ab, ab);
  const t = len2 < 1e-18 ? 0 : Math.min(1, Math.max(0, dot(sub(p, a), ab) / len2));
  return Math.hypot(p.x - (a.x + ab.x * t), p.y - (a.y + ab.y * t));
}

function onLoop(p: Pt, loop: Pt[]): boolean {
  for (let i = 0; i < loop.length; i++) {
    if (distToSeg(p, loop[i], loop[(i + 1) % loop.length]) <= EPS * 2) return true;
  }
  return false;
}

/** 射线奇偶。boundary=in 时贴边算在内。 */
function pointInLoop(p: Pt, loop: Pt[], boundary: "in" | "out"): boolean {
  if (loop.length < 3) return false;
  if (onLoop(p, loop)) return boundary === "in";
  let yes = false;
  for (let i = 0, j = loop.length - 1; i < loop.length; j = i++) {
    const a = loop[i];
    const b = loop[j];
    if ((a.y > p.y) !== (b.y > p.y) && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) yes = !yes;
  }
  return yes;
}

function materialAt(p: Pt, loops: Pt[][]): boolean {
  let n = 0;
  for (const loop of loops) if (pointInLoop(p, loop, "in")) n++;
  return n % 2 === 1;
}

function interiorPoint(loop: Pt[]): Pt | null {
  const n = loop.length;
  for (let i = 0; i < n; i++) {
    const a = loop[i];
    const b = loop[(i + 1) % n];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.hypot(dx, dy);
    if (len < EPS) continue;
    const nx = -dy / len;
    const ny = dx / len;
    for (const d of [0.02, 0.15, 0.8, 2]) {
      const p = { x: (a.x + b.x) / 2 + nx * d, y: (a.y + b.y) / 2 + ny * d };
      if (pointInLoop(p, loop, "out")) return p;
    }
  }
  return null;
}

type RawSeg = { a: Pt; b: Pt; cutter: boolean };

function samePt(a: Pt, b: Pt): boolean {
  return Math.hypot(a.x - b.x, a.y - b.y) <= EPS;
}

/** 两段相交（含端点落在对方身上、共线重叠的端点） */
function segSplitPoints(a: Pt, b: Pt, c: Pt, d: Pt): Pt[] {
  const r = sub(b, a);
  const s = sub(d, c);
  const denom = cross(r, s);
  const qp = sub(c, a);
  if (Math.abs(denom) <= 1e-9 * (hypot(r) + hypot(s) + 1)) {
    if (Math.abs(cross(qp, r)) > 1e-6 * (hypot(r) + 1)) return [];
    const hits: Pt[] = [];
    for (const p of [a, b, c, d]) {
      if (distToSeg(p, a, b) <= EPS && distToSeg(p, c, d) <= EPS) hits.push(snapPt(p));
    }
    return hits;
  }
  const t = cross(qp, s) / denom;
  const u = cross(qp, r) / denom;
  if (t < -1e-8 || t > 1 + 1e-8 || u < -1e-8 || u > 1 + 1e-8) return [];
  return [snapPt({ x: a.x + t * r.x, y: a.y + t * r.y })];
}

function loopEdges(loops: Pt[][], cutter: boolean): RawSeg[] {
  const segs: RawSeg[] = [];
  for (const loop of loops) {
    for (let i = 0; i < loop.length; i++) {
      const a = loop[i];
      const b = loop[(i + 1) % loop.length];
      if (!samePt(a, b)) segs.push({ a, b, cutter });
    }
  }
  return segs;
}

function strictlyMaterial(p: Pt, loops: Pt[][]): boolean {
  let n = 0;
  for (const loop of loops) if (pointInLoop(p, loop, "out")) n++;
  return n % 2 === 1;
}

/** 切线是否真的穿过材料。长边上只有一小段切过草图时，不能只看整段中点。 */
function cutterSplits(loops: Pt[][], cutters: Pt[][]): boolean {
  const edges = loopEdges(loops, false);
  for (const line of cutters) {
    for (let i = 1; i < line.length; i++) {
      const a = snapPt(line[i - 1]);
      const b = snapPt(line[i]);
      const dir = sub(b, a);
      const len = hypot(dir);
      if (len <= EPS) continue;
      dir.x /= len;
      dir.y /= len;
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      if (strictlyMaterial(mid, loops)) return true;
      for (const edge of edges) {
        for (const p of segSplitPoints(a, b, edge.a, edge.b)) {
          const along = dot(sub(p, a), dir);
          if (along <= EPS || along >= len - EPS) continue;
          for (const s of [0.4, -0.4]) {
            if (strictlyMaterial({ x: p.x + dir.x * s, y: p.y + dir.y * s }, loops)) return true;
          }
        }
      }
    }
  }
  return false;
}

/** 没被切开：按包含关系配外轮廓和孔（与拉伸里环的嵌套一致） */
function nestRegionsFixed(loops: Pt[][]): SketchRegion[] {
  const cleaned = loops.map(cleanLoop).filter((l) => l.length >= 3 && Math.abs(signedArea(l)) >= MIN_FACE);
  const info = cleaned.map((loop) => {
    const probe = interiorPoint(loop);
    let depth = 0;
    if (probe) for (const other of cleaned) if (other !== loop && pointInLoop(probe, other, "out")) depth++;
    return { loop, depth, probe };
  });
  const regions: SketchRegion[] = [];
  for (const outer of info) {
    if (outer.depth % 2) continue;
    const holes = info
      .filter((h) => h.depth === outer.depth + 1 && h.probe && pointInLoop(h.probe, outer.loop, "out"))
      .map((h) => (signedArea(h.loop) > 0 ? [...h.loop].reverse() : h.loop.slice()));
    const ccw = signedArea(outer.loop) < 0 ? [...outer.loop].reverse() : outer.loop.slice();
    regions.push({ outer: ccw, holes });
  }
  return regions;
}

type GraphEdge = { to: number; ang: number; cutter: boolean };

function arrange(loops: Pt[][], cutterLines: Pt[][]): { verts: Pt[]; out: GraphEdge[][]; cutterMids: Pt[] } | null {
  const raw = [...loopEdges(loops, false)];
  for (const line of cutterLines) {
    const pts = line.map(snapPt);
    for (let i = 1; i < pts.length; i++) if (!samePt(pts[i - 1], pts[i])) raw.push({ a: pts[i - 1], b: pts[i], cutter: true });
  }
  if (raw.length > 2500) return null;
  const splits: Pt[][] = raw.map((s) => [snapPt(s.a), snapPt(s.b)]);
  for (let i = 0; i < raw.length; i++) {
    for (let j = i + 1; j < raw.length; j++) {
      if (!boxesTouch(raw[i], raw[j])) continue;
      for (const p of segSplitPoints(raw[i].a, raw[i].b, raw[j].a, raw[j].b)) {
        splits[i].push(p);
        splits[j].push(p);
      }
    }
  }
  const verts: Pt[] = [];
  const index = new Map<string, number>();
  const idOf = (p: Pt): number => {
    const q = snapPt(p);
    const k = `${Math.round(q.x / EPS)}:${Math.round(q.y / EPS)}`;
    const hit = index.get(k);
    if (hit !== undefined) return hit;
    const id = verts.length;
    verts.push(q);
    index.set(k, id);
    return id;
  };
  const undirected = new Map<string, boolean>();
  const cutterMids: Pt[] = [];
  for (let s = 0; s < raw.length; s++) {
    const origin = raw[s].a;
    const axis = sub(raw[s].b, origin);
    const pts = splits[s]
      .map(snapPt)
      .sort((p, q) => dot(sub(p, origin), axis) - dot(sub(q, origin), axis));
    let prev = -1;
    for (const p of pts) {
      const id = idOf(p);
      if (prev >= 0 && prev !== id) {
        const k = prev < id ? `${prev}:${id}` : `${id}:${prev}`;
        if (!undirected.has(k)) undirected.set(k, raw[s].cutter);
        else if (raw[s].cutter) undirected.set(k, true);
      }
      prev = id;
    }
  }
  const out: GraphEdge[][] = verts.map(() => []);
  for (const [k, cutter] of undirected) {
    const [ia, ib] = k.split(":").map(Number);
    const a = verts[ia];
    const b = verts[ib];
    if (cutter) cutterMids.push({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
    out[ia].push({ to: ib, ang: Math.atan2(b.y - a.y, b.x - a.x), cutter });
    out[ib].push({ to: ia, ang: Math.atan2(a.y - b.y, a.x - b.x), cutter });
  }
  for (const edges of out) edges.sort((a, b) => a.ang - b.ang);
  return { verts, out, cutterMids };
}

function boxesTouch(a: RawSeg, b: RawSeg): boolean {
  const ax0 = Math.min(a.a.x, a.b.x) - EPS;
  const ax1 = Math.max(a.a.x, a.b.x) + EPS;
  const ay0 = Math.min(a.a.y, a.b.y) - EPS;
  const ay1 = Math.max(a.a.y, a.b.y) + EPS;
  const bx0 = Math.min(b.a.x, b.b.x);
  const bx1 = Math.max(b.a.x, b.b.x);
  const by0 = Math.min(b.a.y, b.b.y);
  const by1 = Math.max(b.a.y, b.b.y);
  return ax0 <= bx1 && ax1 >= bx0 && ay0 <= by1 && ay1 >= by0;
}

function walkFaces(graph: { verts: Pt[]; out: GraphEdge[][] }): Pt[][] {
  const used = new Set<string>();
  const faces: Pt[][] = [];
  const { verts, out } = graph;
  for (let v = 0; v < out.length; v++) {
    for (const edge of out[v]) {
      const startKey = `${v}->${edge.to}`;
      if (used.has(startKey)) continue;
      const cycle: number[] = [];
      let from = v;
      let to = edge.to;
      let guard = 0;
      while (guard++ < verts.length * 4) {
        const key = `${from}->${to}`;
        if (used.has(key)) break;
        used.add(key);
        cycle.push(from);
        const outs = out[to];
        const back = outs.findIndex((e) => e.to === from);
        if (back < 0 || !outs.length) break;
        const next = outs[(back - 1 + outs.length) % outs.length].to;
        from = to;
        to = next;
        if (from === v && to === edge.to) break;
      }
      if (cycle.length < 3) continue;
      if (cycle[0] === v && from === v) {
        const poly = cycle.map((i) => verts[i]);
        if (signedArea(poly) >= MIN_FACE) faces.push(poly);
      }
    }
  }
  return faces;
}

/**
 * 圆这类切线常常整圈落在草图里面，和外围轮廓并不相连。
 * 这时圆内是一块，圆外是外围轮廓挖掉这个圆的另一块，两边都要能点。
 */
function regionsFromFaces(faces: Pt[][], sketchLoops: Pt[][]): SketchRegion[] {
  const probes = faces.map((face) => interiorPoint(face));
  const parent = faces.map(() => -1);
  for (let i = 0; i < faces.length; i++) {
    const probe = probes[i];
    if (!probe) continue;
    let best = -1;
    let bestArea = Infinity;
    for (let j = 0; j < faces.length; j++) {
      if (i === j) continue;
      if (!pointInLoop(probe, faces[j], "out")) continue;
      const area = Math.abs(signedArea(faces[j]));
      if (area < bestArea) {
        bestArea = area;
        best = j;
      }
    }
    parent[i] = best;
  }
  const children: number[][] = faces.map(() => []);
  for (let i = 0; i < faces.length; i++) if (parent[i] >= 0) children[parent[i]].push(i);
  const regions: SketchRegion[] = [];
  for (let i = 0; i < faces.length; i++) {
    const probe = probes[i];
    if (!probe || !materialAt(probe, sketchLoops)) continue;
    const holes = children[i].map((k) => {
      const loop = faces[k];
      return signedArea(loop) > 0 ? [...loop].reverse() : loop.slice();
    });
    regions.push({ outer: faces[i], holes });
  }
  return regions;
}

/**
 * 草图环被切线切开后的区域。cutters 是折线（实体与草图面的交线、共面棱边）。
 * 切线没有穿过草图材料时，返回原来的外轮廓（孔挂在对应的块上）。
 */
export function sketchRegions(loops: Pt[][], cutters: Pt[][] = []): SketchRegion[] {
  const cleaned = loops.map(cleanLoop).filter((l) => l.length >= 3);
  if (!cleaned.length) return [];
  if (!cutterSplits(cleaned, cutters)) return nestRegionsFixed(cleaned);
  const graph = arrange(cleaned, cutters);
  if (!graph) return nestRegionsFixed(cleaned);
  const regions = regionsFromFaces(walkFaces(graph), cleaned);
  return regions.length ? regions : nestRegionsFixed(cleaned);
}

/** 点落在哪一块（含边界，不含孔洞内部）。重叠时取面积最小的一块。 */
export function regionAtPoint(regions: SketchRegion[], x: number, y: number): number | null {
  const p = { x, y };
  let best = -1;
  let bestArea = Infinity;
  for (let i = 0; i < regions.length; i++) {
    const region = regions[i];
    if (!pointInLoop(p, region.outer, "in")) continue;
    if (region.holes.some((h) => pointInLoop(p, h, "out"))) continue;
    const area = Math.abs(signedArea(region.outer));
    if (area < bestArea) {
      bestArea = area;
      best = i;
    }
  }
  return best >= 0 ? best : null;
}

/**
 * 把环的起点转到离其他环最远的顶点。
 * 拉伸把环的第一个点用来判断谁套着谁，共边顶点贴在邻块边界上会误判成孔。
 */
export function leadAwayFrom(loop: Pt[], others: Pt[][]): Pt[] {
  if (loop.length < 3) return loop.slice();
  let best = 0;
  let bestD = -1;
  for (let i = 0; i < loop.length; i++) {
    let d = Infinity;
    for (const other of others) {
      for (let k = 0; k < other.length; k++) d = Math.min(d, distToSeg(loop[i], other[k], other[(k + 1) % other.length]));
    }
    if (!others.length) d = 1;
    if (d > bestD) {
      bestD = d;
      best = i;
    }
  }
  return loop.slice(best).concat(loop.slice(0, best));
}

/**
 * 端面外轮廓是不是整圆（圆环只看外圆）。
 * 至少 10 个外缘点、半径几乎相等、并且绕满一圈。矩形四角和六角不够。
 */
export function circularOutline(pts: Pt[]): boolean {
  if (pts.length < 10) return false;
  let cx = 0;
  let cy = 0;
  for (const p of pts) {
    cx += p.x;
    cy += p.y;
  }
  cx /= pts.length;
  cy /= pts.length;
  let maxR = 0;
  for (const p of pts) maxR = Math.max(maxR, Math.hypot(p.x - cx, p.y - cy));
  if (maxR < 0.5) return false;
  const rim = pts.filter((p) => Math.hypot(p.x - cx, p.y - cy) > maxR * 0.97);
  if (rim.length < 10) return false;
  let mean = 0;
  for (const p of rim) mean += Math.hypot(p.x - cx, p.y - cy);
  mean /= rim.length;
  let acc = 0;
  for (const p of rim) {
    const dr = Math.hypot(p.x - cx, p.y - cy) - mean;
    acc += dr * dr;
  }
  if (Math.sqrt(acc / rim.length) / mean > 0.02) return false;
  const angs = rim.map((p) => Math.atan2(p.y - cy, p.x - cx)).sort((a, b) => a - b);
  let gap = 0;
  for (let i = 0; i < angs.length; i++) {
    const d = i === angs.length - 1 ? angs[0] + Math.PI * 2 - angs[i] : angs[i + 1] - angs[i];
    if (d > gap) gap = d;
  }
  return gap < (35 * Math.PI) / 180;
}
