"""Capture the final contact and target state of a saved stair gait policy."""
import json
from pathlib import Path

import numpy as np

from terrain_gait import TerrainGait
from train_stairs import StairEnv, result_efforts, result_low_cap, result_pitch_limit, result_travel


ROOT = Path(__file__).resolve().parent
POLICY = ROOT / "runs" / "spider-11step-three-level-foot40-1613.json"
OUTPUT = ROOT / "runs" / "spider-11step-three-level-foot40-diagnostic.json"
captured = {}
original_init = TerrainGait.__init__
original_control = TerrainGait.control


def capture_init(self, *args, **kwargs):
    original_init(self, *args, **kwargs)
    captured["gait"] = self


def capture_control(self, t):
    previous_slot = self.slot
    controls = original_control(self, t)
    if self.slot != previous_slot and self.slot >= 0:
        captured.setdefault("swings", []).append({
            "slot": self.slot,
            "leg": self.ORDER[self.slot % 6],
            "start_m": self.start.tolist(),
            "target_m": self.target.tolist(),
            "target_step": int(round(max(0., self.target[2] - .032) / self.env.rise)),
            "placed_levels": self.placed_levels.tolist(),
            "body_m": self.env.data.qpos[self.env.base:self.env.base+3].tolist(),
        })
    return controls


def main():
    policy = json.loads(POLICY.read_text(encoding="utf-8"))
    TerrainGait.__init__ = capture_init
    TerrainGait.control = capture_control
    env = StairEnv(
        policy["tread_m"], policy["rise_m"], policy["steps"], 120,
        landing=policy.get("landing_m", 0.), efforts=result_efforts(policy),
        travel=result_travel(policy), low_reach_cap=result_low_cap(policy),
        pitch_limit=result_pitch_limit(policy), open_risers=policy.get("open_risers", True),
        foot_friction=policy.get("foot_friction", 1.1), servo_kp=policy.get("servo_kp", 30.),
        upper_length=policy.get("upper_length_m", .175), lower_length=policy.get("lower_length_m"),
        contact_gait=policy.get("contact_gait", False), horizontal_scale=policy.get("horizontal_scale", 1.),
        step_levels=policy.get("step_levels", 1),
        simultaneous_levels=policy.get("simultaneous_levels", False),
        foot_forward=policy.get("foot_forward_m", 0.),
    )
    try:
        score, info = env.rollout(np.asarray(policy["parameters"], dtype=float), terrain=True)
        gait = captured["gait"]
        feet = env.data.geom_xpos[env.foot_ids].copy()
        report = {
            "score": score,
            "rollout": info,
            "final_body_m": env.data.qpos[env.base:env.base+3].tolist(),
            "final_feet_m": feet.tolist(),
            "final_support_levels": env.top_supports(),
            "gait_slot": gait.slot,
            "gait_active_leg": gait.active,
            "gait_start_m": gait.start.tolist(),
            "gait_target_m": gait.target.tolist(),
            "gait_placed_levels": gait.placed_levels.tolist(),
            "last_20_swings": captured.get("swings", [])[-20:],
        }
    finally:
        env.close()
        TerrainGait.__init__ = original_init
        TerrainGait.control = original_control
    OUTPUT.write_text(json.dumps(report, indent=2), encoding="utf-8")
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    main()
