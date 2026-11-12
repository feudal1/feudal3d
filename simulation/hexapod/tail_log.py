import json
import re
import sys

path = sys.argv[1] if len(sys.argv) > 1 else "runs/hex6x3-r1-train.log"
raw = open(path, "rb").read()
enc = "utf-16" if raw[:2] in (b"\xff\xfe", b"\xfe\xff") else "utf-8"
txt = raw.decode(enc, errors="ignore")
for line in txt.splitlines():
    line = line.strip()
    if not line.startswith('{"generation"'):
        continue
    try:
        d = json.loads(line)
    except Exception:
        continue
    bi = d.get("best_info", {})
    print(
        "gen", d["generation"],
        "score", d["best_score"],
        "climb", bi.get("peak_climb_m"),
        "prog", bi.get("progress_m"),
        "fallen", bi.get("fallen"),
        "pen", bi.get("max_penetration_m"),
        "linkpen", bi.get("max_link_penetration_tail_m"),
        "stuck", bi.get("stuck_seconds"),
        "step", bi.get("max_supported_step"),
    )
