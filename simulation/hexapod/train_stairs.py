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
import platform
from datetime import datetime, timezone
from importlib.metadata import version

import mujoco
import numpy as np


ROOT = Path(__file__).resolve().parent
CAD_LEGS = ((-.130, -.118, -2.55, -1), (-.132, 0, math.pi, -1), (-.130, .118, 2.55, -1),
            (.130, -.118, -.59, 1), (.132, 0, 0, 1), (.130, .118, .59, 1))
# Rotate the CAD's forward (-Y) axis to world +X so the stair run stays easy to inspect.
LEGS = tuple((-y, x, yaw + math.pi / 2, side) for x, y, yaw, side in CAD_LEGS)
UPPER = 0.175
LOWER_HORIZONTAL, LOWER_VERTICAL = 0.147, -0.263
LOWER = math.hypot(LOWER_HORIZONTAL, LOWER_VERTICAL)
BODY_Z = 0.245
START_X = -0.45


def xml_model(tread: float, rise: float, steps: int) -> str:
    terrain = ['<geom name="ground" type="plane" size="20 5 .1" pos="0 0 -.02" rgba=".42 .45 .43 1"/>']
    for i in range(steps):
        x0 = i * tread
        z = (i + 1) * rise
        terrain.append(f'<geom name="step{i}" type="box" pos="{x0+tread/2:.4f} 0 {z/2:.4f}" size="{tread/2:.4f} 1.2 {z/2:.4f}" rgba=".62 .64 .61 1"/>')
    legs = []
    for i, (x, y, yaw_home, side) in enumerate(LEGS):
        legs.append(f'''
        <body name="leg{i}_yaw" pos="{x} {y} -.051" euler="0 0 {yaw_home:.5f}">
          <joint name="leg{i}_yaw_j" type="hinge" axis="0 0 1" range="-.9 .9" damping=".35"/>
          <geom type="box" size=".024 .018 .023" mass=".07" rgba=".82 .36 .13 1"/>
          <body name="leg{i}_upper" pos=".060 0 .056">
            <joint name="leg{i}_hip_j" type="hinge" axis="0 1 0" range="-.9 .9" damping=".55"/>
            <geom type="box" size=".024 .018 .023" mass=".07" rgba=".82 .36 .13 1"/>
            <geom type="capsule" fromto="0 0 0 {UPPER:.5f} 0 .04100" size=".022" mass=".18" rgba=".25 .31 .36 1"/>
            <body name="leg{i}_lower" pos="{UPPER:.5f} 0 .04100">
              <joint name="leg{i}_knee_j" type="hinge" axis="0 1 0" range="-.8 .8" damping=".5"/>
              <geom type="box" size=".024 .018 .023" mass=".07" rgba=".82 .36 .13 1"/>
              <geom type="capsule" fromto="0 0 0 {LOWER_HORIZONTAL:.5f} 0 {LOWER_VERTICAL:.5f}" size=".018" mass=".23" rgba=".32 .38 .42 1"/>
              <geom name="foot{i}" type="sphere" pos="{LOWER_HORIZONTAL:.5f} 0 {LOWER_VERTICAL:.5f}" size=".032" mass=".05" friction="1.1 .02 .002" rgba=".18 .22 .21 1"/>
            </body>
          </body>
        </body>''')
    actuators = []
    for i in range(6):
        for joint, effort in (("yaw", 6), ("hip", 15), ("knee", 15)):
            actuators.append(f'<position name="leg{i}_{joint}_servo" joint="leg{i}_{joint}_j" kp="30" kv="2.5" ctrlrange="-.9 .9" forcerange="{-effort} {effort}"/>')
    return f'''<mujoco model="hexapod_stairs">
      <compiler angle="radian" autolimits="true"/><option timestep=".003" gravity="0 0 -9.81" integrator="implicitfast"/><size njmax="3000" nconmax="1000"/>
      <default><joint armature=".02"/><geom condim="3" friction=".9 .02 .002" solref=".006 1" solimp=".95 .99 .001"/></default>
      <visual><global offwidth="1280" offheight="800"/><quality shadowsize="2048"/><map znear=".01" zfar="30"/></visual>
      <worldbody><light pos="0 -2 5" dir="0 .3 -1" diffuse=".8 .8 .8"/><camera name="overview" pos="-1.6 -2.6 1.5" xyaxes=".86 -.51 0 .21 .35 .91"/>
      {''.join(terrain)}
      <body name="torso" pos="-.25 0 {BODY_Z}"><camera name="tracking" pos="-1.1 -2.0 1.1" xyaxes=".86 -.51 0 .21 .35 .91"/><freejoint name="torso_free"/><geom name="chassis" type="box" size=".185 .10 .035" mass="4.2" rgba=".78 .81 .83 1"/><geom type="box" size=".045 .018 .025" pos=".04 0 .095" mass=".02" rgba=".19 .48 .62 1"/><geom type="box" size=".03 .03 .025" pos=".04 0 .13" mass=".01" rgba=".82 .36 .13 1"/>{''.join(legs)}</body>
      </worldbody><actuator>{''.join(actuators)}</actuator>
    </mujoco>'''


class StairEnv:
    def __init__(self, tread: float, rise: float, steps: int, seconds: float, render: bool = False, record_path: str | None = None):
        self.model = mujoco.MjModel.from_xml_string(xml_model(tread, rise, steps))
        self.data = mujoco.MjData(self.model)
        self.seconds, self.render = seconds, render
        self.tread, self.rise, self.steps = tread, rise, steps
        # Three 300 mm risers reach 0.9 m: the legacy absolute 0.75 m
        # ceiling incorrectly treated a valid high position as a fall.
        self.height_ceiling = steps * rise + .75
        self.viewer = None
        self.record_path = record_path
        self.renderer = None
        self.tracking_renderer = None
        self.nstep = max(1, round(seconds / self.model.opt.timestep))
        self.qpos = [self.model.joint(f"leg{i}_{j}_j").qposadr[0] for i in range(6) for j in ("yaw", "hip", "knee")]
        self.qvel = [self.model.joint(f"leg{i}_{j}_j").dofadr[0] for i in range(6) for j in ("yaw", "hip", "knee")]
        self.base = self.model.joint("torso_free").qposadr[0]
        if render:
            from mujoco import viewer
            self.viewer = viewer.launch_passive(self.model, self.data)
        if record_path:
            self.renderer = mujoco.Renderer(self.model, height=720, width=640)
            self.tracking_renderer = mujoco.Renderer(self.model, height=720, width=640)

    def rollout(self, params: np.ndarray) -> tuple[float, dict]:
        if params.shape != (11,) or not np.isfinite(params).all():
            raise ValueError('Expected 11 finite gait parameters')
        mujoco.mj_resetData(self.model, self.data)
        self.data.qpos[self.base:self.base+3] = [START_X, 0, BODY_Z]
        self.data.qpos[self.base+3:self.base+7] = [1, 0, 0, 0]
        phases = params[:6]
        hip_amp, knee_amp, yaw_amp, freq, lift = params[6:]
        # Reflected initial joint angles match the symmetric CAD pose.
        self.data.qpos[self.qpos] = 0
        self.data.ctrl[:] = 0
        mujoco.mj_forward(self.model, self.data)
        settle_steps = round(.5 / self.model.opt.timestep)
        for _ in range(settle_steps):
            mujoco.mj_step(self.model, self.data)
        start_x = float(self.data.qpos[self.base])
        writer = None
        frame_period = max(1, round(1 / (30 * self.model.opt.timestep)))
        overlay_font = None
        if self.record_path:
            import imageio_ffmpeg
            from PIL import ImageFont
            font_path = Path("C:/Windows/Fonts/msyh.ttc")
            overlay_font = ImageFont.truetype(str(font_path), 20) if font_path.exists() else ImageFont.load_default()
            writer = imageio_ffmpeg.write_frames(self.record_path, (1280, 720), fps=30, codec="libx264", pix_fmt_in="rgb24", pix_fmt_out="yuv420p", output_params=["-crf", "18", "-movflags", "+faststart"])
            writer.send(None)
        fall_event = False
        for k in range(self.nstep):
            t = k * self.model.opt.timestep
            ramp = min(1.0, t / .8)
            for i, (_, _, _, side) in enumerate(LEGS):
                phase = 2 * math.pi * freq * t + phases[i]
                swing = math.sin(phase)
                stance = max(0, math.cos(phase))
                self.data.ctrl[3*i] = np.clip(ramp * yaw_amp * swing * side, -.9, .9)
                self.data.ctrl[3*i+1] = ramp * hip_amp * swing
                self.data.ctrl[3*i+2] = ramp * (knee_amp * max(0, swing) + lift * stance)
            mujoco.mj_step(self.model, self.data)
            if writer and (k % frame_period == 0 or k == self.nstep - 1):
                self.renderer.update_scene(self.data, camera="overview")
                frame = self.renderer.render()
                from PIL import Image, ImageDraw
                self.tracking_renderer.update_scene(self.data, camera="tracking")
                tracking = self.tracking_renderer.render()
                image = Image.new("RGB", (1280, 720), (14, 18, 21))
                image.paste(Image.fromarray(frame), (0, 0))
                image.paste(Image.fromarray(tracking), (640, 0))
                draw = ImageDraw.Draw(image)
                progress = float(self.data.qpos[self.base]) - start_x
                frame_rotation = np.empty(9)
                mujoco.mju_quat2Mat(frame_rotation, self.data.qpos[self.base+3:self.base+7])
                frame_pitch = abs(math.asin(float(np.clip(-frame_rotation[6], -1, 1))))
                frame_roll = abs(math.atan2(float(frame_rotation[7]), float(frame_rotation[8])))
                state = "fall risk" if self.data.qpos[self.base+2] < .1 or max(frame_pitch, frame_roll) > .9 else "moving"
                draw.text((24, 20), f"MuJoCo  |  tread {self.tread*1000:.0f} mm  |  rise {self.rise*1000:.0f} mm  |  {self.steps} steps", font=overlay_font, fill=(255, 255, 255), stroke_width=2, stroke_fill=(20, 25, 28))
                draw.text((24, 50), f"t={t:.1f}s   progress={progress:.2f}m   {state}", font=overlay_font, fill=(255, 255, 255), stroke_width=2, stroke_fill=(20, 25, 28))
                frame = np.asarray(image)
                writer.send(np.ascontiguousarray(frame).tobytes())
            if self.viewer:
                self.viewer.sync()
                time.sleep(self.model.opt.timestep)
            if not np.isfinite(self.data.qpos).all():
                fall_event = True
                break
            q = self.data.qpos[self.base+3:self.base+7]
            current_rotation = np.empty(9)
            mujoco.mju_quat2Mat(current_rotation, q)
            current_pitch = abs(math.asin(float(np.clip(-current_rotation[6], -1, 1))))
            current_roll = abs(math.atan2(float(current_rotation[7]), float(current_rotation[8])))
            current_z = float(self.data.qpos[self.base+2])
            if current_z < .1 or current_z > self.height_ceiling or max(current_pitch, current_roll) > .9:
                fall_event = True
                break
        x, z = float(self.data.qpos[self.base]), float(self.data.qpos[self.base+2])
        quat = self.data.qpos[self.base+3:self.base+7]
        rot = np.empty(9)
        mujoco.mju_quat2Mat(rot, quat)
        pitch = abs(math.asin(float(np.clip(-rot[6], -1, 1))))
        roll = abs(math.atan2(float(rot[7]), float(rot[8])))
        time_used = k * self.model.opt.timestep
        fallen = fall_event or z < .1 or z > self.height_ceiling or pitch > .9 or roll > .9
        climb_reward = sum(
            max(0.0, min(z - BODY_Z, step * self.rise * .7))
            for step in range(1, self.steps + 1)
            if x > (step - 1) * self.tread + .08
        )
        score = (x - start_x) + 6 * climb_reward + .2 * min(z, .5) - 1.5 * pitch - 1.5 * roll - max(0, .30-z) * 4 - (3 if fallen else 0)
        info = {"progress_m": round(x-start_x, 3), "base_height_m": round(z, 3), "pitch_rad": round(pitch, 3), "roll_rad": round(roll, 3), "sim_seconds": round(time_used, 2), "fallen": fallen}
        if writer:
            writer.close()
            self.renderer.close()
            self.tracking_renderer.close()
        return score, info

    def close(self):
        if self.viewer:
            self.viewer.close()


def train(args):
    env = StairEnv(args.tread, args.rise, args.steps, args.seconds)
    rng = np.random.default_rng(args.seed)
    mean = np.array([0, math.pi, 0, math.pi, math.pi, 0, .45, .5, .35, .7, .22], dtype=float)
    # Compact search over 11 gait values: 6 leg phases, three amplitudes, frequency, stance lift.
    scale = np.array([.45]*6 + [.3, .3, .22, .25, .18])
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
    start_x = START_X
    required_progress = -start_x + args.steps * args.tread + .15
    result = {"score": round(float(score), 4), "parameters": params.tolist(), "start_x_m": START_X, "tread_m": args.tread, "rise_m": args.rise, "steps": args.steps, "required_progress_m": round(required_progress, 3), "repeat_trials": final_rolls, "full_traverse_rate": sum(x["progress_m"] >= required_progress and not x["fallen"] for x in final_rolls)/len(final_rolls), "caveat": "Simulation only. Not a hardware stair-climbing or torque validation."}
    result['training'] = {
        'method': 'cross-entropy gait parameter search',
        'seed': args.seed, 'generations': args.generations,
        'population': args.population, 'seconds': args.seconds,
        'created_at': datetime.now(timezone.utc).isoformat(),
        'python': platform.python_version(),
        'packages': {name: version(name) for name in ('mujoco', 'numpy')},
        'mass_kg_assumed': float(env.model.body_mass.sum()),
        'actuator_limits_Nm_assumed': {'yaw': 6, 'hip': 15, 'knee': 15},
        'tread_depth_user_confirmed': False,
        'metric_note': 'Repeated deterministic rollouts; horizontal progress and fall checks only, not full-foot support or hardware acceptance.',
    }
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


def evaluate(args):
    result = json.loads(Path(args.policy).read_text(encoding='utf-8'))
    tread = args.tread if args.tread is not None else result['tread_m']
    rise = args.rise if args.rise is not None else result['rise_m']
    steps = args.steps if args.steps is not None else result['steps']
    env = StairEnv(tread, rise, steps, args.seconds)
    try:
        trials = [env.rollout(np.asarray(result['parameters'], dtype=float))[1] for _ in range(args.trials)]
    finally:
        env.close()
    required_progress = -START_X + steps * tread + .15
    report = {
        'policy': Path(args.policy).as_posix(), 'rise_m': rise,
        'tread_m': tread, 'steps': steps, 'seconds': args.seconds,
        'required_progress_m': round(required_progress, 3),
        'repeat_trials': trials,
        'full_traverse_rate': sum(t['progress_m'] >= required_progress and not t['fallen'] for t in trials) / len(trials),
        'caveat': 'Deterministic simulation screening only. Horizontal progress does not certify full-foot support, robustness, hardware torque or stair-climbing acceptance.',
    }
    if args.output:
        output = Path(args.output)
        output.parent.mkdir(parents=True, exist_ok=True)
        output.write_text(json.dumps(report, indent=2), encoding='utf-8')
    print(json.dumps(report, indent=2))


def record(args):
    result = json.loads(Path(args.policy).read_text(encoding="utf-8"))
    env = StairEnv(args.tread or result["tread_m"], args.rise or result["rise_m"], args.steps or result["steps"], args.seconds, record_path=args.output)
    _, info = env.rollout(np.asarray(result["parameters"]))
    print(json.dumps({"video": str(Path(args.output).resolve()), **info}, indent=2))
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
    record_parser = sub.add_parser("record", help="render a MuJoCo rollout to an MP4 video")
    record_parser.add_argument("--policy", default=str(ROOT / "trained_gait.json"))
    record_parser.add_argument("--output", default=str(ROOT / "stair-climb-demo.mp4"))
    record_parser.add_argument("--tread", type=float)
    record_parser.add_argument("--rise", type=float)
    record_parser.add_argument("--steps", type=int)
    record_parser.add_argument("--seconds", type=float, default=12)
    record_parser.set_defaults(func=record)
    evaluate_parser = sub.add_parser('evaluate', help='headless repeated policy evaluation; no training')
    evaluate_parser.add_argument('--policy', default=str(ROOT / 'trained_gait.json'))
    evaluate_parser.add_argument('--tread', type=float)
    evaluate_parser.add_argument('--rise', type=float)
    evaluate_parser.add_argument('--steps', type=int)
    evaluate_parser.add_argument('--seconds', type=float, default=8)
    evaluate_parser.add_argument('--trials', type=int, default=5)
    evaluate_parser.add_argument('--output')
    evaluate_parser.set_defaults(func=evaluate)
    args = parser.parse_args()
    for field in ('tread', 'rise', 'seconds'):
        value = getattr(args, field, None)
        if value is not None and (not math.isfinite(value) or value <= 0):
            parser.error(f'--{field} must be finite and positive')
    for field in ('steps', 'generations', 'population', 'trials'):
        value = getattr(args, field, None)
        minimum = 2 if field == 'population' else 1
        if value is not None and value < minimum:
            parser.error(f'--{field} must be at least {minimum}')
    args.func(args)


if __name__ == "__main__":
    main()
