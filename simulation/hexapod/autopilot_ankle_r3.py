"""Autopilot ankle r3: wait for ankle6x4-r2 result -> resume with foot_forward pads."""
import subprocess
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent
RUNS = ROOT / "runs"
LOG = RUNS / "autopilot-ankle-r3.log"
R2_RESULT = RUNS / "spider-11step-ankle6x4-r2-20261109.json"


def log(msg):
    line = f"[{time.strftime('%H:%M:%S')}] {msg}"
    print(line, flush=True)
    with open(LOG, "a", encoding="utf-8") as f:
        f.write(line + "\n")


def main():
    log("autopilot ankle-r3 start; waiting for r2 result")
    deadline = time.time() + 4 * 3600
    while time.time() < deadline:
        if R2_RESULT.exists():
            break
        time.sleep(30)
    else:
        log("r2 timeout; aborting")
        return
    time.sleep(60)  # let r2 video rendering drain
    out = "runs/spider-11step-ankle6x4-r3-20261109.json"
    args = [sys.executable, "-u", "train_stair_morphology.py",
            "--ankle-feet", "--step-levels", "2",
            "--mass-scale", ".7", "--servo-kp", "60",
            "--leg-upper", ".30", "--leg-lower", ".55",
            "--contact-gait", "--no-level-gate",
            "--horizontal-scale", ".75", "--pitch-limit", "1.5",
            "--progress-weight", "6", "--seconds", "1200",
            "--generations", "8", "--population", "24",
            "--sigma-scale", "2.0", "--eval-seconds", "1200",
            "--trials", "2", "--video-seconds", "1200",
            "--workers", "8", "--foot-forward", "0.03",
            "--resume", "runs/spider-11step-ankle6x4-r2-20261109.json",
            "--seed", "909090",
            "--output", out]
    log("cmd: " + " ".join(args))
    with open(RUNS / "ankle-r3-train.log", "w", encoding="utf-8") as lf:
        subprocess.run(args, cwd=str(ROOT), stdout=lf,
                       stderr=subprocess.STDOUT, timeout=6 * 3600)
    log("ankle r3 finished")


if __name__ == "__main__":
    main()
