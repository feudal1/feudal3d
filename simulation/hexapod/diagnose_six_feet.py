"""Trace where a saved six-feet-two-hands policy stalls on the 11-step stair."""
import json
import sys
from pathlib import Path

import numpy as np

from train_stairs import StairEnv

ROOT = Path(__file__).resolve().parent
POLICY = ROOT / sys.argv[1] if len(sys.argv) > 1 else ROOT / "runs" / "spider-11step-six-feet-two-hands-hs075-ungated-r5-20261105.json"
HS = float(sys.argv[2]) if len(sys.argv) > 2 else .75
GATE = bool(int(sys.argv[3])) if len(sys.argv) > 3 else False


def main():
    result = json.loads(POLICY.read_text(encoding="utf-8"))
    morph = result["morphology"]
    env = StairEnv(.18, .25, 11, 60., landing=.6, efforts=(6, 15, 15),
                   travel=(.9, .8), low_reach_cap=.65, pitch_limit=1.05,
                   open_risers=True, leg_count=8, tread_gap=.02,
                   counterweight_mass=result.get("counterweight_mass_kg_assumed", .5),
                   horizontal_scale=HS, level_gate=GATE,
                   upper_length=.22, lower_length=.42)
    gait = np.asarray(result["parameters"], dtype=float)
    try:
        env.set_morphology(upper_leg_z=morph["arm_mount_z_m"], upper_leg_x=morph["arm_mount_x_m"],
                           arm_upper_length=morph["arm_upper_length_m"],
                           arm_lower_length=morph["arm_lower_length_m"],
                           counterweight_x=morph["counterweight_x_m"],
                           hand_pose=(morph["hand_hip_rad"], morph["hand_knee_rad"]))
        import mujoco
        from terrain_gait import StagedTerrainGait
        env.model.jnt_range[:] = env.initial_joint_ranges
        env.model.actuator_ctrlrange[:] = env.initial_control_ranges
        env.contact_gait = env.configured_contact_gait
        env.travel = env.configured_travel
        env.low_reach_cap = env.configured_low_reach_cap
        mujoco.mj_resetData(env.model, env.data)
        env.data.qpos[env.base:env.base+3] = [-.45, 0, env.initial_body_z]
        env.data.qpos[env.base+3:env.base+7] = [1, 0, 0, 0]
        env.data.qpos[env.qpos] = 0
        env.data.ctrl[:] = 0
        if env.counterweight_actuator is not None:
            env.data.ctrl[env.counterweight_actuator] = env.counterweight_target
        mujoco.mj_forward(env.model, env.data)
        for _ in range(round(.5/env.model.opt.timestep)):
            mujoco.mj_step(env.model, env.data)
        gait_obj = StagedTerrainGait(env, gait, env.gait_legs)
        start_x = float(env.data.qpos[env.base])
        dt = env.model.opt.timestep
        next_print = 0.
        for k in range(env.nstep):
            t = k*dt
            if k % 5 == 0:
                commands = gait_obj.control(t)
                env.data.ctrl[:len(commands)] = commands
                for i in (6, 7):
                    env.data.ctrl[3*i:3*i+3] = [0., *env.hand_pose]
                if env.counterweight_actuator is not None:
                    env.data.ctrl[env.counterweight_actuator] = env.counterweight_target
            mujoco.mj_step(env.model, env.data)
            if t >= next_print:
                next_print += 5.
                supports = env.top_supports()
                feet = env.data.geom_xpos[env.foot_ids]
                hands = env.data.geom_xpos[env.hand_ids]
                print(f"t={t:5.1f} x={env.data.qpos[env.base]-start_x:+.3f} "
                      f"z={env.data.qpos[env.base+2]:.3f} sup={supports} "
                      f"feet_x={[round(float(v),2) for v in feet[:,0]]} "
                      f"feet_z={[round(float(v),2) for v in feet[:,2]]} "
                      f"hands={[tuple(round(float(c),2) for c in h) for h in hands]} "
                      f"slot={gait_obj.slot} placed={gait_obj.placed_levels.tolist()}",
                      flush=True)
    finally:
        env.close()


if __name__ == "__main__":
    main()
