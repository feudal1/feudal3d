"""MuJoCo stair-climbing gait search for the 18-servo hexapod concept.

Coordinates are metres. The 0.30 m default is stair tread depth; rise is a
separate parameter because the original requirement did not specify it.
"""
from __future__ import annotations

import argparse
import json
import math
from pathlib import Path
import time

import mujoco
import numpy as np


ROOT = Path(__file__).resolve().parent
LEGS = ((.13, -.11, -.7, -1), (0, -.13, -math.pi/2, -1), (-.13, -.11, -math.pi+.7, -1),
        (.13, .11, .7, 1), (0, .13, math.pi/2, 1), (-.13, .11, math.pi-.7, 1))
UPPER, LOWER = 0.16, 0.302
HIP_HOME, KNEE_HOME = 0.35, 0.55
BODY_Z = 0.36


def xml_model(tread: float, rise: float, steps: int) -> str:
    terrain = ['<geom name="ground" type="plane" size="20 5 .1" pos="0 0 -.02" rgba=".42 .45 .43 1"/>']
    for i in range(steps):
        x0 = i * tread
        z = (i + 1) * rise
        terrain.append(f'<geom name="step{i}" type="box" pos="{x0+tread/2:.4f} 0 {z/2:.4f}" size="{tread/2:.4f} 1.2 {z/2:.4f}" rgba=".62 .64 .61 1"/>')
    legs = []
    for i, (x, y, yaw_home, side) in enumerate(LEGS):
        hip0, knee0 = HIP_HOME, KNEE_HOME
        legs.append(f'''
        <body name="leg{i}_yaw" pos="{x} {y} 0">
          <joint name="leg{i}_yaw_j" type="hinge" axis="0 0 1" range="-3.14 3.14" ref="{yaw_home:.3f}" damping=".4"/>
          <geom type="cylinder" size=".035 .035" pos="0 0 0" mass=".12" rgba=".82 .36 .13 1"/>
          <body name="leg{i}_upper" pos="0 0 0">
            <joint name="leg{i}_hip_j" type="hinge" axis="0 1 0" range="-1.25 1.25" ref="{hip0:.3f}" damping=".7"/>
            <geom type="capsule" fromto="0 0 0 0 0 {-UPPER:.5f}" size=".022" mass=".22" rgba=".25 .31 .36 1"/>
            <body name="leg{i}_lower" pos="0 0 {-UPPER:.5f}">
              <joint name="leg{i}_knee_j" type="hinge" axis="0 1 0" range="-0.5 1.5" ref="{knee0:.3f}" damping=".65"/>
              <geom type="capsule" fromto="0 0 0 0 0 {-LOWER:.5f}" size=".018" mass=".27" rgba=".32 .38 .42 1"/>
              <geom name="foot{i}" type="sphere" pos="0 0 {-LOWER:.5f}" size=".038" mass=".08" friction="1.1 .02 .002" rgba=".18 .22 .21 1"/>
            </body>
          </body>
        </body>''')
    actuators = []
    for i in range(6):
        for joint, effort in (("yaw", 18), ("hip", 35), ("knee", 35)):
            actuators.append(f'<position name="leg{i}_{joint}_servo" joint="leg{i}_{joint}_j" kp="80" kv="5" ctrlrange="-3.14 3.14" forcerange="{-effort} {effort}"/>')
    return f'''<mujoco model="hexapod_stairs">
      <compiler angle="radian" autolimits="true"/><option timestep=".003" gravity="0 0 -9.81" integrator="implicitfast"/><size njmax="3000" nconmax="1000"/>
      <default><joint armature=".02"/><geom condim="3" friction=".9 .02 .002" solref=".006 1" solimp=".95 .99 .001"/></default>
      <visual><global offwidth="1280" offheight="800"/><quality shadowsize="2048"/><map znear=".01" zfar="30"/></visual>
      <worldbody><light pos="0 -2 5" dir="0 .3 -1" diffuse=".8 .8 .8"/><camera name="overview" pos="-1.6 -2.6 1.5" xyaxes=".86 -.51 0 .21 .35 .91"/>
      {''.join(terrain)}
      <body name="torso" pos="-.25 0 {BODY_Z}"><freejoint name="torso_free"/><geom name="chassis" type="box" size=".22 .16 .055" mass="4.2" rgba=".78 .81 .83 1"/><geom type="box" size=".035 .025 .018" pos=".19 0 .06" mass=".01" rgba=".19 .48 .62 1"/>{''.join(legs)}</body>
      </worldbody><actuator>{''.join(actuators)}</actuator>
    </mujoco>'''


class StairEnv:
    def __init__(self, tread: float, rise: float, steps: int, seconds: float, render: bool = False):
        self.model = mujoco.MjModel.from_xml_string(xml_model(tread, rise, steps))
        self.data = mujoco.MjData(self.model)
        self.seconds, self.render = seconds, render
        self.viewer = None
        self.nstep = round(seconds / self.model.opt.timestep)
        self.qpos = [self.model.joint(f"leg{i}_{j}_j").qposadr[0] for i in range(6) for j in ("yaw", "hip", "knee")]
        self.qvel = [self.model.joint(f"leg{i}_{j}_j").dofadr[0] for i in range(6) for j in ("yaw", "hip", "knee")]
        self.base = self.model.joint("torso_free").qposadr[0]
        if render:
            from mujoco import viewer
            self.viewer = viewer.launch_passive(self.model, self.data)

    def rollout(self, params: np.ndarray) -> tuple[float, dict]:
        mujoco.mj_resetData(self.model, self.data)
        self.data.qpos[self.base:self.base+3] = [-.75, 0, BODY_Z]
        self.data.qpos[self.base+3:self.base+7] = [1, 0, 0, 0]
        phases = params[:6]
        hip_amp, knee_amp, yaw_amp, freq, lift = params[6:]
        # Reflected initial joint angles match the symmetric CAD pose.
        for i, (_, _, yaw_home, _) in enumerate(LEGS):
            self.data.qpos[self.qpos[3*i]] = yaw_home
            self.data.qpos[self.qpos[3*i+1]] = HIP_HOME
            self.data.qpos[self.qpos[3*i+2]] = KNEE_HOME
        mujoco.mj_forward(self.model, self.data)
        start_x = float(self.data.qpos[self.base])
        for k in range(self.nstep):
            t = k * self.model.opt.timestep
            for i, (_, _, yaw_home, side) in enumerate(LEGS):
                phase = 2 * math.pi * freq * t + phases[i]
                swing = math.sin(phase)
                stance = max(0, math.cos(phase))
                self.data.ctrl[3*i] = np.clip(yaw_home + yaw_amp * swing * side, -3.14, 3.14)
                self.data.ctrl[3*i+1] = HIP_HOME + hip_amp * swing
                self.data.ctrl[3*i+2] = KNEE_HOME + knee_amp * max(0, swing) + lift * stance
            mujoco.mj_step(self.model, self.data)
            if self.viewer:
                self.viewer.sync()
                time.sleep(self.model.opt.timestep)
            if self.data.qpos[self.base+2] < .13 or not np.isfinite(self.data.qpos).all():
                break
        x, z = float(self.data.qpos[self.base]), float(self.data.qpos[self.base+2])
        quat = self.data.qpos[self.base+3:self.base+7]
        rot = np.empty(9)
        mujoco.mju_quat2Mat(rot, quat)
        pitch = abs(math.asin(float(np.clip(-rot[6], -1, 1))))
        time_used = k * self.model.opt.timestep
        score = (x - start_x) + 0.35 * min(z, .5) - 1.2 * pitch - max(0, .2-z) * 4
        info = {"progress_m": round(x-start_x, 3), "base_height_m": round(z, 3), "pitch_rad": round(pitch, 3), "sim_seconds": round(time_used, 2), "fallen": z < .13}
        return score, info

    def close(self):
        if self.viewer:
            self.viewer.close()


def train(args):
    env = StairEnv(args.tread, args.rise, args.steps, args.seconds)
    rng = np.random.default_rng(args.seed)
    mean = np.array([0, math.pi, 0, math.pi, math.pi, 0, .16, .24, .12, .8, .08], dtype=float)
    # Compact search over 11 gait values: 6 leg phases, three amplitudes, frequency, stance lift.
    scale = np.array([.7]*6 + [.25, .25, .2, .3, .15])
    best = (-1e9, None, None)
    for generation in range(args.generations):
        candidates = mean + rng.normal(size=(args.population, len(mean))) * scale
        candidates[:, :6] = np.mod(candidates[:, :6], 2*math.pi)
        candidates[:, 6:9] = np.clip(candidates[:, 6:9], .03, .8)
        candidates[:, 9] = np.clip(candidates[:, 9], .35, 1.8)
        candidates[:, 10] = np.clip(candidates[:, 10], 0, .45)
        outcomes = []
        for p in candidates:
            score, info = env.rollout(p)
            outcomes.append((score, p, info))
        outcomes.sort(key=lambda x: x[0], reverse=True)
        elite = outcomes[:max(2, args.population//5)]
        mean = np.mean([x[1] for x in elite], axis=0)
        mean[:6] = np.angle(np.mean(np.exp(1j*np.array([x[1][:6] for x in elite])), axis=0)) % (2*math.pi)
        scale *= .88
        if outcomes[0][0] > best[0]: best = outcomes[0]
        print(f"generation {generation+1}/{args.generations}: best_score={best[0]:.3f} progress={best[2]['progress_m']:.3f}m fallen={best[2]['fallen']}", flush=True)
    score, params, _ = best
    final_rolls = [env.rollout(params)[1] for _ in range(5)]
    start_x = -.75
    required_progress = -start_x + args.steps * args.tread + .15
    result = {"score": round(float(score), 4), "parameters": params.tolist(), "tread_m": args.tread, "rise_m": args.rise, "steps": args.steps, "required_progress_m": round(required_progress, 3), "repeat_trials": final_rolls, "full_traverse_rate": sum(x["progress_m"] >= required_progress and not x["fallen"] for x in final_rolls)/len(final_rolls), "caveat": "Simulation only. Not a hardware stair-climbing or torque validation."}
    out = Path(args.output)
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(result, indent=2), encoding="utf-8")
    print(json.dumps(result, indent=2))
    env.close()


def view(args):
    result = json.loads(Path(args.policy).read_text(encoding="utf-8"))
    env = StairEnv(args.tread or result["tread_m"], args.rise or result["rise_m"], args.steps or result["steps"], args.seconds, True)
    _, info = env.rollout(np.asarray(result["parameters"]))
    print(json.dumps(info, indent=2))
    env.close()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest="command", required=True)
    train_parser = sub.add_parser("train")
    train_parser.add_argument("--tread", type=float, default=.30, help="stair tread depth in metres")
    train_parser.add_argument("--rise", type=float, default=.12, help="stair height in metres; tune for intended staircase")
    train_parser.add_argument("--steps", type=int, default=3)
    train_parser.add_argument("--seconds", type=float, default=5)
    train_parser.add_argument("--generations", type=int, default=8)
    train_parser.add_argument("--population", type=int, default=20)
    train_parser.add_argument("--seed", type=int, default=7)
    train_parser.add_argument("--output", default=str(ROOT / "trained_gait.json"))
    train_parser.set_defaults(func=train)
    view_parser = sub.add_parser("view")
    view_parser.add_argument("--policy", default=str(ROOT / "trained_gait.json"))
    view_parser.add_argument("--tread", type=float)
    view_parser.add_argument("--rise", type=float)
    view_parser.add_argument("--steps", type=int)
    view_parser.add_argument("--seconds", type=float, default=8)
    view_parser.set_defaults(func=view)
    args = parser.parse_args()
    args.func(args)


if __name__ == "__main__":
    main()
