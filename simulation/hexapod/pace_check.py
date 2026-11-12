import json
import sys

# Offline check: replay pace metric on an existing trace (z = body height).
path = sys.argv[1] if len(sys.argv) > 1 else "runs/r141reach-trace.jsonl"
rise = 0.25
rows = [json.loads(l) for l in open(path, encoding="utf-8")]
zs = [r["z"] for r in rows]
ts = [r["t"] for r in rows]
z0 = zs[0]
peak = z0
crossings = []
next_z = z0 + rise
for z, t in zip(zs, ts):
    if z > peak:
        peak = z
    while peak >= next_z:
        crossings.append(t)
        next_z += rise

print("crossings:", len(crossings))
if len(crossings) >= 3:
    step_times = [crossings[0]] + [b - a for a, b in zip(crossings, crossings[1:])]
    med = sorted(step_times)[len(step_times) // 2]
    excess = sum(max(0.0, s - 2 * med) for s in step_times)
    print("step_times:", [round(s, 1) for s in step_times])
    print("median:", round(med, 1), "pace_excess:", round(excess, 1))
