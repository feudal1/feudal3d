"""Replay the champion policy under candidate env flag combos to identify
which configuration reproduces its recorded score."""
import json
import sys
from pathlib import Path

import numpy as np

from train_stairs import StairEnv

ROOT = Path(__file__).resolve().parent
POLICY = ROOT / "runs" / "spider-11step-sl2-r22-20261106.json"


def rollout(env, params):
    return env.rollout(np.asarray(params, dtype=float), terrain=True)


def main():
    result = json.loads(POLICY.read_text(encoding="utf-8"))
    params = result["parameters"]
    morph = result["morphology"]
    combos = [
        # name, step_levels, mass_scale, servo_kp, leg_upper, leg_lower, foot_forward
        ("sl2-m1-kp30-legs.30/.55", 2, 1.0, 30., .30, .55, 0.),
        ("sl2-m.7-kp60", 2, .7, 60., .30, .55, 0.),
        ("sl2-m1-kp30-ff.04", 2, 1.0, 30., .30, .55, .04),
        ("sl2-m.7-kp60-ff.04", 2, .7, 60., .30, .55, .04),
        ("sl3-m1-kp30", 3, 1.0, 30., .30, .55, 0.),
        ("sl3-m.7-kp60", 3, .7, 60., .30, .55, 0.),
        ("sl2-m1-kp30-legs.22/.42", 2, 1.0, 30., .22, .42, 0.),
        ("sl2-m.7-kp60-legs.33/.60", 2, .7, 60., .33, .60, 0.),
    ]
    for name, sl, ms, kp, lu, ll, ff in combos:
        env = StairEnv(.18, .25, 11, 60., landing=.6, efforts=(6, 20, 20),
                       travel=(1.1, 1.0), low_reach_cap=.80, pitch_limit=1.05,
                       open_risers=True, leg_count=8, tread_gap=.02,
                       counterweight_mass=.5, horizontal_scale=.75,
                       level_gate=False, contact_gait=True, arm_gait=True,
                       mass_scale=ms, servo_kp=kp, step_levels=sl,
                       foot_forward=ff, upper_length=lu, lower_length=ll)
        try:
            env.set_morphology(upper_leg_z=morph["arm_mount_z_m"],
                               upper_leg_x=morph["arm_mount_x_m"],
                               arm_upper_length=morph["arm_upper_length_m"],
                               arm_lower_length=morph["arm_lower_length_m"],
                               counterweight_x=morph["counterweight_x_m"],
                               hand_pose=(morph["hand_hip_rad"], morph["hand_knee_rad"]))
            score, info = rollout(env, params)
            print(json.dumps({"combo": name, "score": round(score, 3),
                              "progress": info.get("progress_m"),
                              "step": info.get("max_supported_step"),
                              "pitch": round(info.get("pitch_rad", -9), 3),
                              "fallen": info.get("fallen")}), flush=True)
        finally:
            env.close()


if __name__ == "__main__":
    main()
