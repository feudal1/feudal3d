"""Shrink embedded textures inside a .f3d.json project.

The assembly format stores each importedBody's texture as a base64 data URL,
duplicated per body that shares it. MMD/PMX imports carry 2048x2048 PNGs that
bloat the project past what a browser tab can open. This script re-encodes
every embedded image: downscale to --max-size (default 1024) and save as JPEG
(--quality, default 85) — the assembly renderer ignores alpha, so JPEG is
visually lossless here. Identical source images map to one re-encoded output.

Usage: python scripts/f3d-tex-shrink.py <in.f3d.json> [--out out.f3d.json]
       [--max-size 1024] [--quality 85] [--keep-alpha]
"""
import base64
import io
import json
import sys
from PIL import Image

Image.MAX_IMAGE_PIXELS = None  # trusted local files


def shrink_data_url(url: str, max_size: int, quality: int, keep_alpha: bool) -> str:
    head, _, payload = url.partition(",")
    if not head.startswith("data:image/") or not payload:
        return url
    raw = base64.b64decode(payload)
    img = Image.open(io.BytesIO(raw))
    img.load()
    if max(img.size) > max_size:
        ratio = max_size / max(img.size)
        img = img.resize((max(1, round(img.width * ratio)), max(1, round(img.height * ratio))), Image.LANCZOS)
    has_alpha = img.mode in ("RGBA", "LA", "PA") and img.getextrema()[-1][0] < 255
    if keep_alpha and has_alpha:
        buf = io.BytesIO()
        img.save(buf, "PNG", optimize=True)
        return f"data:image/png;base64,{base64.b64encode(buf.getvalue()).decode()}"
    buf = io.BytesIO()
    img.convert("RGB").save(buf, "JPEG", quality=quality)
    return f"data:image/jpeg;base64,{base64.b64encode(buf.getvalue()).decode()}"


def walk_bodies(doc: dict):
    for part in doc.get("parts", {}).values():
        yield from part.get("nativeBodies", [])


def main() -> int:
    args = sys.argv[1:]
    if not args:
        print(__doc__)
        return 2
    src = args[0]
    out = src
    max_size, quality, keep_alpha = 1024, 85, False
    i = 1
    while i < len(args):
        if args[i] == "--out":
            out = args[i + 1]; i += 2
        elif args[i] == "--max-size":
            max_size = int(args[i + 1]); i += 2
        elif args[i] == "--quality":
            quality = int(args[i + 1]); i += 2
        elif args[i] == "--keep-alpha":
            keep_alpha = True; i += 1
        else:
            print(f"未知参数 {args[i]}"); return 2

    with open(src, "r", encoding="utf-8") as f:
        doc = json.load(f)
    cache: dict[str, str] = {}
    bodies = 0
    for body in walk_bodies(doc):
        tex = body.get("texture")
        if isinstance(tex, str) and tex.startswith("data:image/"):
            bodies += 1
            if tex not in cache:
                cache[tex] = shrink_data_url(tex, max_size, quality, keep_alpha)
            body["texture"] = cache[tex]
    with open(out, "w", encoding="utf-8") as f:
        json.dump(doc, f, ensure_ascii=False, separators=(",", ":"))
    import os
    print(f"{bodies} 个贴图体，{len(cache)} 张去重图；{os.path.getsize(src)/1e6:.1f}MB -> {os.path.getsize(out)/1e6:.1f}MB")
    return 0


if __name__ == "__main__":
    sys.exit(main())
