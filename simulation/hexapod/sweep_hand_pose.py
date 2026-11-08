"""Sweep arm length / hand pose around a saved policy to find hand contact."""
import json
import sys
from pathlib import Path

import numpy as np

from train_stairs import StairEnv

ROOT = Path(__file__).resolve().parent
POLICY = ROOT / (sys.argv[1] if len(sys.argv) > 1 else "runs/spider-11step-six-feet-two-hands-hs075-ungated-contact-r6-20261105.json")
HS = float(sys.argv[2]) if len(sys.argv) > 2 else .75


def main():
    result = json.loads(POLICY.read_text(encoding="utf-8"))
    morph = result["morphology"]
    gait = np.asarray(result["parameters"], dtype=float)
    env = StairEnv(.18, .25, 11, 60., landing=.6, efforts=(6, 15, 15),
                   travel=(.9, .8), low_reach_cap=.65, pitch_limit=1.05,
                   open_risers=True, leg_count=8, tread_gap=.02,
                   counterweight_mass=result.get("counterweight_mass_kg_assumed", .5),
                   horizontal_scale=HS, level_gate=False, contact_gait=True,
                   upper_length=.22, lower_length=.42)
    base = [morph["arm_mount_z_m"], morph["arm_mount_x_m"],
            morph["arm_upper_length_m"], morph["arm_lower_length_m"],
            morph["counterweight_x_m"], morph["hand_hip_rad"], morph["hand_knee_rad"]]
    try:
        rows = []
        for arm_upper in (.14, .17, .22, .28):
            for arm_lower in (.28, .35, .42, .5):
                for hip in (-.9, -.6, -.3, 0.):
                    for knee in (-.4, 0., .4, .8):
                        cand = np.concatenate((gait, [base[0], base[1], arm_upper,
                                                      arm_lower, base[4], hip, knee]))
                        env.set_morphology(upper_leg_z=cand[-7], upper_leg_x=cand[-6],
                                           arm_upper_length=cand[-5], arm_lower_length=cand[-4],
                                           counterweight_x=cand[-3],
                                           hand_pose=(cand[-2], cand[-1]))
                        score, info = env.rollout(gait, terrain=True)
                        rows.append((info.get("max_hand_contacts", 0), score, arm_upper,
                                     arm_lower, hip, knee, info.get("max_supported_step"),
                                     info.get("progress_m"), info.get("pitch_rad")))
        rows.sort(key=lambda r: (r[0], r[1]), reverse=True)
        for r in rows[:20]:
            print(r, flush=True)
        print("baseline:", [r for r in rows if r[2:6] == base[2:6]][:1] or "n/a")
    finally:
        env.close()


if __name__ == "__main__":
    main()
