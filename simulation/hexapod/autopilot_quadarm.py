"""Quadruped+arms relay autopilot: keep resuming the latest quadarm result and
retraining until the policy climbs the full stair or stalls.

One invocation of train_stair_morphology.py = one relay round (8 CEM
generations). Each round resumes the previous round's champion so the
search keeps compounding. Logs to runs/autopilot-quadarm.log.
"""
import json
import os
import re
import subprocess
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent
RUNS = ROOT / "runs"
LOG = RUNS / "autopilot-quadarm.log"

ARGS = [
    "--step-levels", "2", "--tail-step-levels", "5",
    "--leg-count", "6", "--quad-arms", "--foothold-plan", "--arm-swing",
    "--touchdown-gate",
    "--mass-scale", ".7", "--servo-kp", "60",
    "--leg-upper", ".30", "--leg-lower", ".55",
    "--contact-gait", "--no-level-gate",
    "--horizontal-scale", ".75", "--pitch-limit", "1.5",
    "--progress-weight", "6", "--seconds", "1200",
    "--generations", "8", "--population", "24",
    "--sigma-scale", "2.0", "--eval-seconds", "1200",
    "--trials", "2", "--video-seconds", "1200",
    "--video-fps", "10", "--video-width", "640", "--video-height", "368",
    "--video-views", "4",
    "--penetration-penalty", "100", "--link-penetration-penalty", "300",
    "--stuck-penalty", "0.05", "--pace-penalty", "0.05",
    "--launch-penalty", "50", "--contort-penalty", "0.3",
    "--air-penalty", "3.0", "--roll-penalty", "2.0", "--pitch-penalty", "2.0",
    "--counterweight-mass", ".5",
    "--workers", "8",
]

TARGET_CLIMB = 2.78
MAX_ROUNDS = 200


def log(msg):
    line = f"[{time.strftime('%m-%d %H:%M:%S')}] {msg}"
    print(line, flush=True)
    with LOG.open("a", encoding="utf-8") as f:
        f.write(line + "\n")


def latest_result():
    cands = sorted(RUNS.glob("quadarm-r*.json"), key=lambda p: p.stat().st_mtime)
    cands = [p for p in cands if "-reach" not in p.name]
    return cands[-1] if cands else None


def reach_of(path):
    try:
        d = json.loads(path.read_text(encoding="utf-8"))
        br = d.get("best_reach") or {}
        return br.get("peak_climb_m") or 0.0, d.get("score") or 0.0
    except Exception:
        return 0.0, 0.0


def main():
    resume = latest_result()
    if resume is None:
        seed = sorted(RUNS.glob("quad4-r*.json"), key=lambda p: p.stat().st_mtime)
        seed = [p for p in seed if "-reach" not in p.name]
        if not seed:
            log("no quadarm or quad4 result found; nothing to resume")
            return
        resume = seed[-1]
        log(f"quadarm cold start: seeding from {resume.name}")
    rnd = 1
    m = re.search(r"quadarm-r(\d+)\.json$", resume.name)
    if m:
        rnd = int(m.group(1)) + 1
    while rnd <= MAX_ROUNDS:
        climb, score = reach_of(resume)
        log(f"quadarm r{rnd} launch: resume={resume.name} climb={climb} score={score}")
        if climb >= TARGET_CLIMB:
            log(f"CHAIN SUCCESS: climb={climb} >= {TARGET_CLIMB}")
            break
        out = RUNS / f"quadarm-r{rnd}.json"
        logf = RUNS / f"quadarm-r{rnd}-train.log"
        args = [sys.executable, "-u", "train_stair_morphology.py"] + ARGS + [
            "--seed", str(930000 + rnd),
            "--output", f"runs/quadarm-r{rnd}.json",
            "--resume", f"runs/{resume.name}",
        ]
        env = dict(os.environ, HEXAPOD_FOOT_PRESS="0.001")
        attempts = 0
        while not out.exists() and attempts < 3:
            attempts += 1
            with logf.open("w", encoding="utf-8") as lf:
                proc = subprocess.Popen(args, cwd=ROOT, stdout=lf,
                                        stderr=subprocess.STDOUT, env=env)
            proc.wait()
            if not out.exists() and attempts < 3:
                log(f"quadarm r{rnd} attempt {attempts} failed (exit={proc.returncode}); retrying")
                time.sleep(10)
        if not out.exists():
            log(f"quadarm r{rnd} produced no result after {attempts} attempts; stopping")
            break
        climb, score = reach_of(out)
        log(f"quadarm r{rnd} done: score={score} climb={climb}")
        resume = out
        rnd += 1
    log("autopilot-quadarm exit")


if __name__ == "__main__":
    main()
