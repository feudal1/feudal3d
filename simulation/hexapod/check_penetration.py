"""Scan a trace jsonl for appendage-vs-stair-slab penetration depth."""
import json
import math
import sys

TREAD, GAP, RISE = 0.18, 0.02, 0.25
SPACING = TREAD + GAP
THICK = 0.02
STEPS = 11
LANDING = 0.6
RADII = [0.032] * 6 + [0.038] * 2  # feet then hands

# slabs: (xa, xb, yhalf, zb, zt)
SLABS = []
for i in range(STEPS):
    length = TREAD + (LANDING if i == STEPS - 1 else 0.)
    xa, xb = i * SPACING, i * SPACING + length
    zt = (i + 1) * RISE
    SLABS.append((xa, xb, 1.2, zt - THICK, zt))
GROUND_Z = 0.0


def penetration(px, py, pz, r):
    best = 0.0
    best_slab = -1
    # ground plane
    if pz < r:
        best = max(best, r - pz)
        best_slab = -2
    for si, (xa, xb, yh, zb, zt) in enumerate(SLABS):
        cx = min(max(px, xa), xb)
        cy = min(max(py, -yh), yh)
        cz = min(max(pz, zb), zt)
        d = math.dist((px, py, pz), (cx, cy, cz))
        pen = r - d
        if pen > best:
            best, best_slab = pen, si
    return best, best_slab


def main():
    path = sys.argv[1] if len(sys.argv) > 1 else "runs/r101reach-trace.jsonl"
    t_target = float(sys.argv[2]) if len(sys.argv) > 2 else 220.0
    rows = [json.loads(l) for l in open(path, encoding="utf-8")]
    print(f"{len(rows)} rows")
    worst = []
    for row in rows:
        feet = row["feet"]
        for i, (px, py, pz) in enumerate(feet):
            pen, slab = penetration(px, py, pz, RADII[i])
            if pen > 0.005:
                worst.append((pen, row["t"], i, slab, px, py, pz))
    worst.sort(reverse=True)
    print("=== top penetrations ===")
    for w in worst[:20]:
        print(f"pen={w[0]*1000:5.1f}mm t={w[1]:7.1f} app={w[2]} slab={w[3]} pos=({w[4]:.3f},{w[5]:.3f},{w[6]:.3f})")
    near = [w for w in worst if abs(w[1] - t_target) < 15]
    print(f"=== near t={t_target} ===")
    for w in sorted(near, reverse=True)[:15]:
        print(f"pen={w[0]*1000:5.1f}mm t={w[1]:7.1f} app={w[2]} slab={w[3]} pos=({w[4]:.3f},{w[5]:.3f},{w[6]:.3f})")


if __name__ == "__main__":
    main()
