"""Probe champion policy under relaxed pitch_limit (fall threshold)."""
import json
from pathlib import Path

import numpy as np

from train_stairs import StairEnv

ROOT = Path(__file__).resolve().parent
POLICY = ROOT / "runs" / "spider-11step-sl2-r22-20261106.json"


def main():
    result = json.loads(POLICY.read_text(encoding="utf-8"))
    params = result["parameters"]
    morph = result["morphology"]
    for pl, secs in [(1.05, 120.), (1.3, 120.), (1.5, 120.), (1.8, 120.), (1.5, 180.)]:
        env = StairEnv(.18, .25, 11, secs, landing=.6, efforts=(6, 20, 20),
                       travel=(1.1, 1.0), low_reach_cap=.80, pitch_limit=pl,
                       open_risers=True, leg_count=8, tread_gap=.02,
                       counterweight_mass=.5, horizontal_scale=.75,
                       level_gate=False, contact_gait=True, arm_gait=True,
                       mass_scale=.7, servo_kp=60., step_levels=2,
                       upper_length=.30, lower_length=.55)
        try:
            env.set_morphology(upper_leg_z=morph["arm_mount_z_m"],
                               upper_leg_x=morph["arm_mount_x_m"],
                               arm_upper_length=morph["arm_upper_length_m"],
                               arm_lower_length=morph["arm_lower_length_m"],
                               counterweight_x=morph["counterweight_x_m"],
                               hand_pose=(morph["hand_hip_rad"], morph["hand_knee_rad"]))
            score, info = env.rollout(np.asarray(params, dtype=float), terrain=True)
            print(json.dumps({"pitch_limit": pl, "seconds": secs, "score": round(score, 3),
                              "progress": info.get("progress_m"),
                              "step": info.get("max_supported_step"),
                              "pitch": info.get("pitch_rad"),
                              "hands": info.get("max_hand_contacts"),
                              "feet": info.get("max_foot_contacts"),
                              "fallen": info.get("fallen"),
                              "sim_s": info.get("sim_seconds")}), flush=True)
        finally:
            env.close()


if __name__ == "__main__":
    main()
