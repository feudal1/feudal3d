"""Probe env-flag variants on the champion policy (no retraining)."""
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
    combos = [
        ("base", {}),
        ("hook", {"hook_feet": True}),
        ("hook-ff02", {"hook_feet": True, "foot_forward": .02}),
        ("hook-ff04", {"hook_feet": True, "foot_forward": .04}),
        ("hook-fric16", {"hook_feet": True, "foot_friction": 1.6}),
        ("fric16", {"foot_friction": 1.6}),
        ("fric08", {"foot_friction": .8}),
        ("slope-home", {"slope_home": True}),
        ("hook+slope", {"hook_feet": True, "slope_home": True}),
        ("sl3", {"step_levels": 3}),
        ("cw1.0", {}),
    ]
    for name, extra in combos:
        kw = dict(tread=.18 if False else None)  # placeholder no
        env = StairEnv(.18, .25, 11, 60., landing=.6, efforts=(6, 20, 20),
                       travel=(1.1, 1.0), low_reach_cap=.80, pitch_limit=1.05,
                       open_risers=True, leg_count=8, tread_gap=.02,
                       counterweight_mass=1.0 if name == "cw1.0" else .5,
                       horizontal_scale=.75, level_gate=False,
                       contact_gait=True, arm_gait=True,
                       mass_scale=.7, servo_kp=60., step_levels=2,
                       upper_length=.30, lower_length=.55, **extra)
        try:
            env.set_morphology(upper_leg_z=morph["arm_mount_z_m"],
                               upper_leg_x=morph["arm_mount_x_m"],
                               arm_upper_length=morph["arm_upper_length_m"],
                               arm_lower_length=morph["arm_lower_length_m"],
                               counterweight_x=morph["counterweight_x_m"],
                               hand_pose=(morph["hand_hip_rad"], morph["hand_knee_rad"]))
            score, info = env.rollout(np.asarray(params, dtype=float), terrain=True)
            print(json.dumps({"combo": name, "score": round(score, 3),
                              "progress": info.get("progress_m"),
                              "step": info.get("max_supported_step"),
                              "pitch": round(info.get("pitch_rad", -9), 3),
                              "hands": info.get("max_hand_contacts"),
                              "fallen": info.get("fallen")}), flush=True)
        finally:
            env.close()


if __name__ == "__main__":
    main()
