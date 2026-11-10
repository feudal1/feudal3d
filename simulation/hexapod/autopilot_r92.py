"""Autopilot r92: wait for r91reach probe -> freeze into warm chain -> launch r92 CEM (shares CPU with ankle track)."""
import json
import subprocess
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent
RUNS = ROOT / "runs"
LOG = RUNS / "autopilot-r92.log"
PROBE_LOG = RUNS / "r91reach-probe.log"
PROBE_TAG = '"tag": "r91reach"'

WARM = [
    ("spider-11step-sl2-r22-20261106.json", 0.3),
    ("spider-11step-warmx3-r39-20261107.json", 0.5),
    ("spider-11step-chain3-r41-20261107.json", 0.72),
    ("spider-11step-chain4b-r44-20261107.json", 0.75),
    ("spider-11step-chain5b-r46-20261107.json", 0.85),
    ("spider-11step-chain6f-r52-20261107.json", 0.88),
    ("spider-11step-chain7b-r54-20261107.json", 0.93),
    ("spider-11step-chain17-r73-reach.json", 1.0),
    ("spider-11step-chain24-r85-reach.json", 1.10),
    ("spider-11step-chain25-r86-reach.json", 1.20),
    ("spider-11step-chain26-r87-reach.json", 1.30),
    ("spider-11step-chain27-r88-reach.json", 1.35),
    ("spider-11step-chain28-r89-reach.json", 1.4),
    ("spider-11step-chain29-r90-reach.json", 1.45),
]
R91_REACH = "spider-11step-chain30-r91-reach.json"
R91_RESULT = "spider-11step-chain30-r91-20261109.json"
FREEZE_X = 1.50


def log(msg):
    line = f"[{time.strftime('%H:%M:%S')}] {msg}"
    print(line, flush=True)
    with open(LOG, "a", encoding="utf-8") as f:
        f.write(line + "\n")


def probe_done():
    if not PROBE_LOG.exists():
        return None
    raw = PROBE_LOG.read_bytes()
    for enc in ("utf-8-sig", "utf-16"):
        try:
            text = raw.decode(enc)
            break
        except (UnicodeDecodeError, UnicodeError):
            continue
    else:
        text = raw.decode("utf-8", errors="replace")
    for line in text.splitlines():
        if PROBE_TAG in line:
            try:
                return json.loads(line)
            except json.JSONDecodeError:
                pass
    return None


def base_args(output, extra_warm=None):
    warms = list(WARM) + ([(extra_warm[0], extra_warm[1])] if extra_warm else [])
    args = [sys.executable, "-u", "train_stair_morphology.py",
            "--step-levels", "2", "--tail-step-levels", "5",
            "--mass-scale", ".7", "--servo-kp", "60",
            "--leg-upper", ".30", "--leg-lower", ".55",
            "--arm-gait", "--contact-gait", "--no-level-gate",
            "--horizontal-scale", ".75", "--pitch-limit", "1.5",
            "--progress-weight", "6", "--seconds", "1200",
            "--generations", "8", "--population", "24",
            "--sigma-scale", "2.0", "--eval-seconds", "1200",
            "--trials", "2", "--video-seconds", "1200",
            "--workers", "3",
            "--output", output]
    for fname, _ in warms:
        args += ["--warm-policy", f"runs/{fname}"]
    args += ["--warm-x"] + [str(x) for _, x in warms]
    return args


def main():
    log("autopilot r92 start; waiting for r91reach probe")
    deadline = time.time() + 90 * 60
    result = None
    while time.time() < deadline:
        result = probe_done()
        if result:
            break
        time.sleep(30)
    if not result:
        log("probe timeout after 90min; aborting")
        return

    prog = float(result.get("progress_m") or 0)
    climb = float(result.get("peak_climb_m") or result.get("peak_progress_m") or 0)
    fallen = bool(result.get("fallen"))
    log(f"probe result: progress={prog} peak_climb={climb} fallen={fallen}")

    out = "runs/spider-11step-chain31-r92-20261109.json"
    tail = ["--resume", f"runs/{R91_RESULT}"]

    # freeze only if the probe demonstrates gated climb past FREEZE_X
    # (x ~= progress + START_X offset ~ -0.45; require climb >= 1.98 ~ x1.53)
    if climb >= 1.98:
        args = base_args(out, extra_warm=(R91_REACH, FREEZE_X)) + tail
        args += ["--seed", "474747"]
        log(f"chain extended: r91reach@{FREEZE_X} + new tsl5 tail; launching r92 (3 workers, shares CPU with ankle track)")
    else:
        args = base_args(out) + tail
        args += ["--seed", "474748"]
        log("probe not convincing; fallback rerun of r91 config as r92")

    log("cmd: " + " ".join(args))
    with open(RUNS / "r92-train.log", "w", encoding="utf-8") as lf:
        subprocess.run(args, cwd=str(ROOT), stdout=lf,
                       stderr=subprocess.STDOUT, timeout=6 * 3600)
    log("r92 finished")


if __name__ == "__main__":
    main()
