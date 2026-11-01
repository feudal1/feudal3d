"""Measure actual servo torque/speed demand of a trained policy rollout.

Replicates the terrain rollout control loop and records per-actuator peak
force, saturation time and joint speed, to turn the assumed effort limits
into concrete servo sizing requirements. Read-only with respect to policies.
"""
import argparse
import json
from pathlib import Path

import numpy as np

from train_stairs import StairEnv, LEGS, START_X, result_efforts, result_travel, result_low_cap
from terrain_gait import TerrainGait


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--policy", required=True)
    parser.add_argument("--seconds", type=float, default=80.)
    parser.add_argument("--mass-scale", type=float, default=1., help='uniform mass scaling of the model for light-build studies')
    parser.add_argument("--output")
    args = parser.parse_args()

    result = json.loads(Path(args.policy).read_text(encoding="utf-8"))
    params = np.asarray(result["parameters"], dtype=float)
    env = StairEnv(result["tread_m"], result["rise_m"], result["steps"], args.seconds,
                   landing=result.get("landing_m", 0.), efforts=result_efforts(result),
                   travel=result_travel(result), low_reach_cap=result_low_cap(result),
                   mass_scale=args.mass_scale)
    efforts = result_efforts(result)
    names = [f"leg{i}_{joint}" for i in range(6) for joint in ("yaw", "hip", "knee")]
    peak = np.zeros(18)
    peak_t = np.zeros(18)
    peak_speed = np.zeros(18)
    qpos_min = np.full(18, np.inf)
    qpos_max = np.full(18, -np.inf)
    saturated = np.zeros(18)
    nstep = env.nstep
    timestep = env.model.opt.timestep

    import mujoco as mj

    mj.mj_resetData(env.model, env.data)
    env.data.qpos[env.base:env.base+3] = [START_X, 0, 0.245]
    env.data.qpos[env.base+3:env.base+7] = [1, 0, 0, 0]
    env.data.qpos[env.qpos] = 0
    env.data.ctrl[:] = 0
    gait = TerrainGait(env, params, LEGS)
    for _ in range(round(.5 / timestep)):
        mj.mj_step(env.model, env.data)
    start_x = float(env.data.qpos[env.base])
    for k in range(nstep):
        t = k * timestep
        if k % 5 == 0:
            env.data.ctrl[:] = gait.control(t)
        mj.mj_step(env.model, env.data)
        force = np.abs(env.data.actuator_force)
        improved = force > peak
        peak[improved] = force[improved]
        peak_t[improved] = t
        saturated += force >= np.array([efforts[i % 3] for i in range(18)]) * .98
        speed = np.abs(env.data.qvel[env.qvel])
        peak_speed = np.maximum(peak_speed, speed)
        qpos = env.data.qpos[env.qpos]
        qpos_min = np.minimum(qpos_min, qpos)
        qpos_max = np.maximum(qpos_max, qpos)
        if not np.isfinite(env.data.qpos).all():
            break
    env.close()

    def group(joint):
        idx = [names.index(f"leg{i}_{joint}") for i in range(6)]
        limit = efforts[("yaw", "hip", "knee").index(joint)]
        return {
            "limit_Nm": limit,
            "peak_Nm": [round(float(peak[i]), 2) for i in idx],
            "peak_at_s": [round(float(peak_t[i]), 1) for i in idx],
            "saturated_steps": [int(saturated[i]) for i in idx],
            "peak_speed_rad_s": [round(float(peak_speed[i]), 2) for i in idx],
            "peak_speed_rpm": [round(float(peak_speed[i]) * 9.5493, 1) for i in idx],
            "qpos_used_rad": [[round(float(qpos_min[i]), 2), round(float(qpos_max[i]), 2)] for i in idx],
        }

    report = {
        "policy": Path(args.policy).as_posix(),
        "seconds_horizon": args.seconds,
        "mass_scale": args.mass_scale,
        "mass_kg": round(float(env.model.body_mass.sum()), 3),
        "sim_wall_reached_s": round(k * timestep, 2),
        "efforts_Nm": {"yaw": efforts[0], "hip": efforts[1], "knee": efforts[2]},
        "yaw": group("yaw"), "hip": group("hip"), "knee": group("knee"),
        "note": "actuator_force equals joint torque for these gear-1 position actuators; saturation counts steps within 2% of the effort cap",
    }
    if args.output:
        out = Path(args.output)
        out.parent.mkdir(parents=True, exist_ok=True)
        out.write_text(json.dumps(report, indent=2), encoding="utf-8")
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    main()
