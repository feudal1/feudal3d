"""Live MuJoCo viewer for the realquad autopilot champion.

Usage:  python _live_view.py [round.json]
With no argument it follows the newest runs/quadreal-*.json and replays
the champion on the current autopilot terrain, reloading whenever a
newer result appears. Close the viewer window to exit.
"""
import os, sys, time, glob, re, json
os.environ.setdefault("HEXAPOD_FOOT_PRESS", "0.001")
import numpy as np, mujoco
from pathlib import Path
from train_stairs import StairEnv, STAGE_NAMES
from train_stair_morphology import apply_morphology, load_seed

ROOT = Path(__file__).resolve().parent
RISE = 0.10  # current autopilot curriculum


def latest():
    best, bn = None, -1
    for f in glob.glob(str(ROOT / "runs" / "quadreal-r*.json")):
        m = re.search(r"r(\d+)\.json$", f)
        if m and int(m.group(1)) > bn:
            best, bn = f, int(m.group(1))
    return best


def make_env(result, seconds):
    return StairEnv(tread=.18, rise=RISE, steps=11, seconds=seconds, render=True,
        landing=.6, efforts=(4.4, 8.3, 8.3), travel=(1.1, 1.0), pitch_limit=1.5,
        open_risers=True, leg_count=4, real_quad=True, tread_gap=.02,
        counterweight_mass=.5, horizontal_scale=1.0, level_gate=False,
        contact_gait=True, mass_scale=1.0, servo_kp=60., step_levels=1,
        tail_step_levels=1, progress_weight=6., hook_feet=True,
        foothold_plan=True, touchdown_gate=True,
        upper_length=.110, lower_length=.220, start_x=-.45)


def main():
    seen = None
    while True:
        path = sys.argv[1] if len(sys.argv) > 1 else latest()
        if not path:
            time.sleep(5); continue
        if path != seen or len(sys.argv) > 1:
            seen = path
            result, cand = load_seed(path, real_quad=True)
            print(f"viewing {Path(path).name} score={result.get('score')}", flush=True)
        env = make_env(result, seconds=60.)
        apply_morphology(env, cand[len(STAGE_NAMES):])
        try:
            env.rollout(cand[:len(STAGE_NAMES)], terrain=True)
        except Exception as e:
            print("rollout error:", e, flush=True)
        env.close()
        if len(sys.argv) > 1:
            break
        time.sleep(2)


if __name__ == "__main__":
    main()
