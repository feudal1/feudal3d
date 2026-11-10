"""Launch N identical probe_chain runs on a reach policy to test determinism."""
import json
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent
RUNS = ROOT / "runs"

BASE7 = {
    "spider-11step-sl2-r22-20261106.json",
    "spider-11step-warmx3-r39-20261107.json",
    "spider-11step-chain3-r41-20261107.json",
    "spider-11step-chain4b-r44-20261107.json",
    "spider-11step-chain5b-r46-20261107.json",
    "spider-11step-chain6f-r52-20261107.json",
    "spider-11step-chain7b-r54-20261107.json",
}

policy = sys.argv[1] if len(sys.argv) > 1 else "spider-11step-chain31-r92-20261109-reach.json"
parent = policy.replace("-reach.json", ".json")
result = json.loads((RUNS / parent).read_text(encoding="utf-8"))
warm_extra = [f"{Path(f).name}:{x}" for f, x in
              zip(result["warm_policy"], result["warm_x_m"])
              if Path(f).name not in BASE7]

prefix = sys.argv[2] if len(sys.argv) > 2 else "det"
for tag in (prefix + "A", prefix + "B"):
    args = [sys.executable, "-u", "probe_chain.py",
            "--policy", policy, "--seconds", "1200",
            "--step-levels", "2", "--tail-step-levels", "5",
            "--horizontal-scale", ".75", "--pitch-limit", "1.5",
            "--progress-weight", "6", "--mass-scale", ".7",
            "--servo-kp", "60", "--leg-upper", ".30", "--leg-lower", ".55",
            "--counterweight-mass", ".5", "--tag", tag,
            "--warm-extra"] + warm_extra
    log = open(RUNS / f"{tag}.log", "w", encoding="utf-8")
    p = subprocess.Popen(args, cwd=str(ROOT), stdout=log,
                         stderr=subprocess.STDOUT)
    print(tag, "pid", p.pid)
