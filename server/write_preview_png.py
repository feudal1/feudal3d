#!/usr/bin/env python3
"""Write a Feudal3D AI preview PNG from dims or from a .f3d.json document (incl. operations)."""
from __future__ import annotations

import json
import math
import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont


def load_fonts():
    candidates = [
        "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
        "C:/Windows/Fonts/segoeui.ttf",
        "C:/Windows/Fonts/msyh.ttc",
        "C:/Windows/Fonts/arial.ttf",
    ]
    for path in candidates:
        try:
            return (
                ImageFont.truetype(path, 14),
                ImageFont.truetype(path, 12),
                ImageFont.truetype(path, 11),
            )
        except Exception:
            continue
    d = ImageFont.load_default()
    return d, d, d


def bounds_from_loops(loops):
    xs, ys = [], []
    for loop in loops or []:
        for pt in loop:
            if not isinstance(pt, (list, tuple)) or len(pt) < 2:
                continue
            xs.append(float(pt[0]))
            ys.append(float(pt[1]))
    if not xs:
        return 0.0, 0.0, 40.0, 30.0
    return min(xs), min(ys), max(xs), max(ys)


def infer_from_doc(doc: dict):
    name = str(doc.get("name") or "part")
    parts = doc.get("parts") or {}
    body = None
    for part in parts.values():
        bodies = (part or {}).get("nativeBodies") or []
        if bodies:
            body = bodies[0]
            break
    if not body:
        return {
            "name": name,
            "shape": "box",
            "width": 40.0,
            "depth": 30.0,
            "height": 20.0,
            "ops": [],
            "xmin": 0.0,
            "ymin": -15.0,
        }
    btype = str(body.get("type") or "extrusion")
    height = float(body.get("depth") or 20)
    ops = body.get("operations") or []
    if btype == "extrusion":
        xmin, ymin, xmax, ymax = bounds_from_loops(body.get("loops"))
        width = max(1.0, xmax - xmin)
        depth = max(1.0, ymax - ymin)
        # cylinder heuristic: nearly circular loop
        loops = body.get("loops") or []
        shape = "box"
        if loops and len(loops[0]) >= 24:
            cx = (xmin + xmax) / 2
            cy = (ymin + ymax) / 2
            rs = [math.hypot(float(p[0]) - cx, float(p[1]) - cy) for p in loops[0] if len(p) >= 2]
            if rs and (max(rs) - min(rs)) < max(rs) * 0.08:
                shape = "cylinder"
                width = max(rs) * 2
                depth = width
                xmin, ymin = cx - width / 2, cy - depth / 2
        return {
            "name": name,
            "shape": shape,
            "width": width,
            "depth": depth,
            "height": height,
            "ops": ops,
            "xmin": xmin,
            "ymin": ymin,
        }
    return {
        "name": name,
        "shape": "box",
        "width": 40.0,
        "depth": 30.0,
        "height": height,
        "ops": ops,
        "xmin": 0.0,
        "ymin": -15.0,
    }


def draw_preview(out: str, info: dict):
    name = info["name"]
    shape = info["shape"]
    width = float(info["width"])
    depth = float(info["depth"])
    height = float(info["height"])
    ops = info.get("ops") or []
    xmin = float(info.get("xmin", 0.0))
    ymin = float(info.get("ymin", -depth / 2))

    W, H = 360, 260
    img = Image.new("RGB", (W, H), (15, 20, 25))
    d = ImageDraw.Draw(img)
    font, font_sm, font_xs = load_fonts()
    op_note = f" · {len(ops)} ops" if ops else ""
    label = f"{name} · {shape} {width:g}×{depth:g}×{height:g} mm{op_note}"
    d.text((18, 14), label[:90], fill=(231, 236, 241), font=font)

    max_w, max_h = 300, 170
    scale = min(max_w / max(width, 1), max_h / max(depth, 1), 6)

    def to_px(x_mm, y_mm):
        # map model XY (xmin.., ymin..) into centered box
        lx = (x_mm - xmin) * scale
        ly = (y_mm - ymin) * scale
        # flip Y for image coords
        px = (W - width * scale) / 2 + lx
        py = 40 + (max_h - depth * scale) / 2 + (depth * scale - ly)
        return px, py

    if shape == "cylinder":
        rx = max(10, (width / 2) * scale)
        ry = max(6, (depth / 4) * scale)
        cx, cy = 180, 130
        d.ellipse([cx - rx, cy - ry, cx + rx, cy + ry], fill=(91, 141, 239), outline=(205, 222, 238), width=2)
        bh = max(12, height * scale * 0.35)
        d.rectangle(
            [cx - rx, cy - height * scale * 0.15, cx + rx, cy - height * scale * 0.15 + bh],
            fill=(61, 110, 165),
        )
        # ops as concentric cutouts in top view
        for op in ops:
            otype = str(op.get("type") or "")
            if "Cylinder" not in otype and "cylinder" not in otype.lower():
                continue
            origin = op.get("origin") or [0, 0, 0]
            dia = float(op.get("diameter") or 0)
            if dia <= 0:
                continue
            ox, oy = float(origin[0]), float(origin[1])
            # relative to cylinder center at 0,0 typically
            px = cx + ox * scale
            py = cy - oy * scale * 0.5
            r = max(2, (dia / 2) * scale)
            fill = (15, 20, 25) if otype.startswith("cut") else (126, 182, 255)
            d.ellipse([px - r, py - r * 0.55, px + r, py + r * 0.55], fill=fill, outline=(231, 236, 241), width=1)
    else:
        w = max(8, width * scale)
        h = max(8, depth * scale)
        x0 = (W - w) / 2
        y0 = 40 + (max_h - h) / 2
        d.rounded_rectangle([x0, y0, x0 + w, y0 + h], radius=4, fill=(61, 110, 165), outline=(205, 222, 238), width=2)
        d.text((180, y0 + h + 6), f"{width:g} × {depth:g}", fill=(154, 167, 181), font=font_sm, anchor="ma")
        d.text((180, y0 - 16), f"H={height:g}", fill=(154, 167, 181), font=font_sm, anchor="ma")
        for op in ops:
            otype = str(op.get("type") or "")
            origin = op.get("origin") or [0, 0, 0]
            ox, oy = float(origin[0]), float(origin[1])
            px, py = to_px(ox, oy)
            if "Cylinder" in otype or "cylinder" in otype.lower():
                dia = float(op.get("diameter") or 0)
                r = max(2, (dia / 2) * scale)
                fill = (15, 20, 25) if otype.startswith("cut") else (126, 182, 255)
                d.ellipse([px - r, py - r, px + r, py + r], fill=fill, outline=(231, 236, 241), width=1)
            elif "Box" in otype:
                bw = float(op.get("width") or 0) * scale
                bh = float(op.get("height") or 0) * scale
                fill = (15, 20, 25) if otype.startswith("cut") else (126, 182, 255)
                d.rectangle([px - bw / 2, py - bh / 2, px + bw / 2, py + bh / 2], fill=fill, outline=(231, 236, 241), width=1)
            elif "Sketch" in otype:
                profile = op.get("profile") or {}
                loops = profile.get("loops") or []
                for loop in loops:
                    pts = []
                    for pt in loop:
                        if isinstance(pt, (list, tuple)) and len(pt) >= 2:
                            pts.append(to_px(float(pt[0]), float(pt[1])))
                    if len(pts) >= 3:
                        fill = (15, 20, 25) if otype.startswith("cut") else (126, 182, 255)
                        d.polygon(pts, fill=fill, outline=(231, 236, 241))

    footer = "Feudal3D AI preview-3view · orthographic/schematic from document"
    if ops:
        footer += f" · {len(ops)} feature(s)"
    d.text((18, 236), footer[:90], fill=(126, 182, 255), font=font_xs)
    Path(out).parent.mkdir(parents=True, exist_ok=True)
    img.save(out, format="PNG")
    return 0


def main(argv):
    if len(argv) >= 3 and argv[1] in ("--from-json", "-j"):
        out = argv[2] if len(argv) == 3 else argv[3] if len(argv) >= 4 and argv[2] == "--out" else None
        # forms: --from-json doc.json out.png   OR  out.png --from-json doc.json
        if len(argv) >= 4 and argv[1] in ("--from-json", "-j"):
            doc_path, out = argv[2], argv[3]
        elif len(argv) >= 4 and argv[2] in ("--from-json", "-j"):
            out, doc_path = argv[1], argv[3]
        else:
            print("usage: write_preview_png.py --from-json doc.json out.png", file=sys.stderr)
            return 2
        doc = json.loads(Path(doc_path).read_text(encoding="utf-8"))
        return draw_preview(out, infer_from_doc(doc))

    if len(argv) < 7:
        print(
            "usage: write_preview_png.py out.png name shape width depth height\n"
            "   or: write_preview_png.py --from-json doc.json out.png",
            file=sys.stderr,
        )
        return 2
    out, name, shape, width, depth, height = argv[1:7]
    return draw_preview(
        out,
        {
            "name": name,
            "shape": shape,
            "width": float(width),
            "depth": float(depth),
            "height": float(height),
            "ops": [],
            "xmin": 0.0 if shape != "cylinder" else -float(width) / 2,
            "ymin": -float(depth) / 2,
        },
    )


if __name__ == "__main__":
    raise SystemExit(main(sys.argv))
