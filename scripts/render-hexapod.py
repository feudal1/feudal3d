# 渲染 hexapod f3d.json 快照为 PNG（软渲染，无 GPU 依赖）
# 用法: python scripts/render-hexapod.py [f3d.json] [out.png] [azimuth_deg]
import json, math, sys
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

SRC = sys.argv[1] if len(sys.argv) > 1 else "examples/hexapod/hexapod-300mm.f3d.json"
OUT = sys.argv[2] if len(sys.argv) > 2 else "examples/hexapod/render-hexapod.png"
AZ = math.radians(float(sys.argv[3]) if len(sys.argv) > 3 else 55.0)  # 前右上方视角
SS = 2
W, H = 1600 * SS, 1200 * SS

proj = json.load(open(SRC, encoding="utf-8"))

tris, cols = [], []
for c in proj["components"]:
    if c.get("assembly") or c.get("hidden") or c.get("suppressed"):
        continue
    part = proj["parts"].get(f'{c["path"]}|{c["configuration"]}')
    if not part:
        continue
    ts = c["transformSI"]  # 13元: 行主序3x3旋转 + 平移(米) + 1, 世界系
    R = np.array(ts[:9], dtype=float).reshape(3, 3)
    t = np.array(ts[9:12], dtype=float) * 1000.0
    for b in part.get("nativeBodies") or []:
        ev = b.get("evaluated")
        if not ev:
            continue
        v = np.array(ev["positions"], dtype=float).reshape(-1, 3) @ R.T + t
        idx = np.array(ev["indices"], dtype=np.int64).reshape(-1, 3)
        tris.append(v[idx])
        cols += [b.get("color") or "#8a97a5"] * len(idx)

T = np.concatenate(tris)
N = len(T)
rgb = np.array([[int(c[i:i+2], 16) for i in (1, 3, 5)] for c in cols], dtype=float)

# 相机: 前方是 -y, 从 az 度方向前上方看
center = np.array([0.0, 0.0, 170.0])
dist, el = 1600.0, math.radians(24)
fwd = -np.array([math.sin(AZ) * math.cos(el), -math.cos(AZ) * math.cos(el), math.sin(el)])
cam = center - fwd * dist
right = np.cross(fwd, [0, 0, 1]); right /= np.linalg.norm(right)
up = np.cross(right, fwd)

P = T.reshape(-1, 3) - cam
z = P @ fwd
x = P @ right
y = P @ up
f = (H / 2) / math.tan(math.radians(32) / 2)
sx = W / 2 + f * x / z
sy = H / 2 - f * y / z
S = np.stack([sx, sy], axis=1).reshape(N, 3, 2)
depth = z.reshape(N, 3).mean(axis=1)

# 法线朝相机, 双光源着色
e1, e2 = T[:, 1] - T[:, 0], T[:, 2] - T[:, 0]
n = np.cross(e1, e2)
n = np.nan_to_num(n / np.linalg.norm(n, axis=1, keepdims=True))
toCam = cam - T.mean(axis=1)
flip = (n * toCam).sum(1) < 0
n[flip] = -n[flip]
L1 = np.array([0.4, -0.5, 0.75]); L1 /= np.linalg.norm(L1)
L2 = np.array([-0.6, 0.4, 0.25]); L2 /= np.linalg.norm(L2)
shade = 0.38 + 0.52 * np.maximum(0, n @ L1) + 0.18 * np.maximum(0, n @ L2)
shade = np.clip(shade, 0, 1.15)
rgb = np.clip(rgb * shade[:, None], 0, 255).astype(np.uint8)

img = Image.new("RGB", (W, H))
px = img.load()
for j in range(H):  # 竖向渐变背景
    t = j / H
    c = (int(226 - 40 * t), int(232 - 40 * t), int(238 - 36 * t))
    for i in range(W):
        px[i, j] = c
d = ImageDraw.Draw(img)

# 地面(前后 1400mm)
g = [(-1400, -1400), (1400, -1400), (1400, 1400), (-1400, 1400)]
gp = []
for gx, gy in g:
    p = np.array([gx, gy, 0.0]) - cam
    zz, xx, yy = p @ fwd, p @ right, p @ up
    gp.append((W / 2 + f * xx / zz, H / 2 - f * yy / zz))
d.polygon(gp, fill=(205, 211, 218))
# 接触阴影(机身 bbox 投影到 z=0)
mn, mx = T.reshape(-1, 3).min(0), T.reshape(-1, 3).max(0)
shadow = Image.new("RGBA", (W, H), (0, 0, 0, 0))
sd = ImageDraw.Draw(shadow)
cx, cy, rx, ry = (mn[0] + mx[0]) / 2, (mn[1] + mx[1]) / 2, (mx[0] - mn[0]) / 2 * 0.85, (mx[1] - mn[1]) / 2 * 0.85
corners = [(cx + rx * math.cos(a) * 0.75, cy + ry * math.sin(a), 0.0) for a in np.linspace(0, 2 * math.pi, 40)]
sp = []
for gx, gy, gz in corners:
    p = np.array([gx, gy, gz]) - cam
    zz, xx, yy = p @ fwd, p @ right, p @ up
    sp.append((W / 2 + f * xx / zz, H / 2 - f * yy / zz))
sd.polygon(sp, fill=(30, 38, 46, 90))
shadow = shadow.filter(ImageFilter.GaussianBlur(12 * SS))
img.paste(shadow, (0, 0), shadow)

order = np.argsort(-depth)
poly = ImageDraw.Draw(img)
for i in order:
    xy = S[i].ravel().tolist()
    col = tuple(int(v) for v in rgb[i])
    poly.polygon(xy, fill=col, outline=col)

img = img.resize((W // SS, H // SS), Image.LANCZOS)
img.save(OUT)
print(f"{OUT}  tris={N}  bounds={mn.round(0)}~{mx.round(0)}")
