import json
import sys

path = sys.argv[1] if len(sys.argv) > 1 else "runs/r141reach-trace.jsonl"
rows = [json.loads(l) for l in open(path, encoding="utf-8")]

prev = None
for r in rows:
    if r["active"] != prev:
        print(f"t={r['t']:.1f} active {prev}->{r['active']} x={r['x']:.3f} z={r['z']:.3f}")
        prev = r["active"]

print("--- slow windows (x delta <0.02 over >=5s, z>0.5) ---")
i = 0
while i < len(rows) - 1:
    j = i
    while j < len(rows) and rows[j]["t"] - rows[i]["t"] < 5:
        j += 1
    if j < len(rows) and rows[j]["x"] - rows[i]["x"] < 0.01 and rows[i]["z"] > 0.5:
        k = j
        while k < len(rows) and rows[k]["x"] - rows[i]["x"] < 0.02:
            k += 1
        if rows[k - 1]["t"] - rows[i]["t"] >= 5:
            print(f"t={rows[i]['t']:.0f}-{rows[k-1]['t']:.0f} "
                  f"x={rows[i]['x']:.3f}->{rows[k-1]['x']:.3f} "
                  f"z={rows[i]['z']:.2f} active={rows[i]['active']}")
        i = k
    else:
        i = j
