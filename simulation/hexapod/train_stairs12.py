"""MuJoCo stair-climbing gait search for the 12-DOF hexapod variant.

Derived from train_stairs.py: same six-leg layout, stairs, scoring and
parameterized build (efforts/travel/low-reach-cap/mass-scale/torque-weight),
but each leg loses its yaw joint. Legs are fixed-mounted at the CAD's yaw
home angle, leaving hip pitch + knee per leg (12 actuators). The hypothesis
under test: the 18-DOF light-mass stall attractor involves the yaw joints.

Terrain controller lives here (TerrainGait12) with a 10-parameter search
vector: foot spread and swing-outward disappear because every foot is
confined to its leg's vertical plane.
"""
from __future__ import annotations

import argparse
import json
import math
from pathlib import Path
import re
import time
import platform
from datetime import datetime, timezone
from importlib.metadata import version
from concurrent.futures import ProcessPoolExecutor

import mujoco
import numpy as np


ROOT = Path(__file__).resolve().parent
CAD_LEGS = ((-.130, -.118, -2.55, -1), (-.132, 0, math.pi, -1), (-.130, .118, 2.55, -1),
            (.130, -.118, -.59, 1), (.132, 0, 0, 1), (.130, .118, .59, 1))
# Rotate the CAD's forward (-Y) axis to world +X so the stair run stays easy to inspect.
_LEGS18 = tuple((-y, x, yaw + math.pi / 2, side) for x, y, yaw, side in CAD_LEGS)
# Fixed-mount variant: without a yaw joint, a pure-lateral leg plane has no
# fore-aft component and cannot propel along +x. The middle pair therefore
# mounts at +-71.6 deg instead of +-90, spider-style, like every other pair.
LEGS = (_LEGS18[0], (0.000, -0.132, -1.25, -1), _LEGS18[2],
        _LEGS18[3], (0.000, 0.132, 1.25, 1), _LEGS18[5])
UPPER = 0.175
LOWER_HORIZONTAL, LOWER_VERTICAL = 0.147, -0.263
LOWER = math.hypot(LOWER_HORIZONTAL, LOWER_VERTICAL)
BODY_Z = 0.245
START_X = -0.45


NAMES = ('speed_m_s', 'swing_seconds', 'body_height_m', 'clearance_m',
         'pitch_gain', 'body_lead_m', 'foreaft_bias_m', 'rise_anticipation',
         'hip_offset_rad', 'knee_offset_rad')
MEAN = np.array([.045, .65, .32, .055, 1., .045, .015, .7, .03, 0.])
SCALE = np.array([.02, .18, .04, .025, .25, .02, .035, .2, .08, .1])
LOW = np.array([.012, .25, .22, .025, .35, .012, -.08, 0., -.12, -.18])
HIGH = np.array([.10, 1.2, .38, .14, 1.4, .10, .10, 1., .20, .20])


def smooth(x):
    x = max(0., min(1., x))
    return x*x*(3.-2.*x)


L1, L2 = math.hypot(.175, .041), math.hypot(.147, -.263)
PHI1, PHI2 = math.atan2(.041, .175), math.atan2(-.263, .147)


def inverse_kinematics2(points, legs, hip_travel=.9, knee_travel=.8):
    """Feet in torso coordinates -> fixed-mount hip/knee angles.

    Each leg plane is fixed by its mount angle; off-plane target components
    are projected away (no yaw actuator to reach them with).
    """
    result = np.zeros(12)
    for i, (ax, ay, home, _) in enumerate(legs):
        px = points[i, 0] - (ax + .060*math.cos(home))
        py = points[i, 1] - (ay + .060*math.sin(home))
        r = px*math.cos(home) + py*math.sin(home)
        z = points[i, 2] - .005
        cosine = (r*r+z*z-L1*L1-L2*L2)/(2*L1*L2)
        elbow = -math.acos(max(-1., min(1., cosine)))
        alpha = math.atan2(z, r)-math.atan2(L2*math.sin(elbow), L1+L2*math.cos(elbow))
        result[2*i] = max(-hip_travel, min(hip_travel, PHI1-alpha))
        result[2*i+1] = max(-knee_travel, min(knee_travel, PHI2-PHI1-elbow))
    return result


class TerrainGait12:
    ORDER = (0, 3, 1, 4, 2, 5)

    def __init__(self, env, params, legs):
        self.env, self.p, self.legs = env, params, legs
        self.feet = env.data.geom_xpos[env.foot_ids].copy()
        self.home = self.feet[:, :2]-env.data.qpos[:2]
        self.reference_x = float(env.data.qpos[0])
        self.reference_z = float(env.data.qpos[2])
        self.pitch = 0.
        self.slot = -1
        self.start = self.feet[0].copy()
        self.target = self.start.copy()
        self.last_t = 0.
        self.placed_levels = np.zeros(6, dtype=int)
        self.active = None
        self.jacobian = np.zeros((3, env.model.nv))

    def height(self, x, y=0.):
        if x < 0 or abs(y) > 1.2:
            return -.02
        end = self.env.steps*self.env.tread + self.env.landing
        if x >= end:
            return -.02
        return min(self.env.steps, int(x/self.env.tread)+1)*self.env.rise

    def control(self, t):
        p = self.p
        dt = max(.003, t-self.last_t)
        self.last_t = t
        if t < 1.2:
            return self.pose_control(self.feet, dt)
        t -= 1.2
        # A short lead supplies stance motion without winding up against a riser.
        self.reference_x = min(self.reference_x+p[0]*dt, float(self.env.data.qpos[0])+p[5])
        slot = int(t/p[1])
        active = self.ORDER[slot % 6]
        self.active = active
        if slot != self.slot:
            if self.slot >= 0:
                old_active = self.ORDER[self.slot % 6]
                self.feet[old_active] = self.target.copy()
                self.placed_levels[old_active] = max(0, round((self.target[2]-.032)/self.env.rise))
            self.slot = slot
            self.start = self.feet[active].copy()
            target_x = self.reference_x+self.home[active, 0]+p[0]*p[1]*3+p[6]
            target_x = min(target_x, self.start[0]+.30)
            if target_x >= -.15:
                level = min(self.env.steps-1, max(0, int((target_x+.15)/self.env.tread)))
                edge = level*self.env.tread
                if target_x < edge+.065:
                    target_x = edge+.065
            # Do not request a leap over two vertical risers.
            old_level = max(0, round((self.start[2]-.032)/self.env.rise))
            if self.height(target_x) > (old_level+1)*self.env.rise+1e-6:
                target_x = (old_level+1)*self.env.tread-.065
            # Front feet wait for the middle pair; the middle pair waits for
            # the rear pair. This prevents front legs climbing out of reach
            # while the hind legs are still on the ground.
            followers = (1, 4) if active in (0, 3) else (2, 5) if active in (1, 4) else (0, 3)
            allowed_level = 1+int(np.min(self.placed_levels[list(followers)]))
            if self.height(target_x) > allowed_level*self.env.rise+1e-6:
                target_x = allowed_level*self.env.tread-.065
            self.target = np.array([target_x, self.home[active, 1],
                                    self.height(target_x, self.home[active, 1])+.032])
        u = (t/p[1]) % 1.
        foot = self.start.copy()
        xy_progress = smooth((u-.28)/.44)
        foot[:2] = self.start[:2]+xy_progress*(self.target[:2]-self.start[:2])
        peak = max(self.start[2], self.target[2])+p[3]
        if u < .3:
            foot[2] = self.start[2]+smooth(u/.3)*(peak-self.start[2])
        elif u > .72:
            foot[2] = peak+smooth((u-.72)/.28)*(self.target[2]-peak)
        else:
            foot[2] = peak
        self.feet[active] = foot
        # Anticipate the next support height, and pitch along the support plane.
        supports = self.feet.copy()
        supports[active, 2] = self.start[2]+p[7]*(self.target[2]-self.start[2])
        control = self.pose_control(supports, dt)
        # Save the fully placed foot when the next slot starts.
        if u > .97:
            self.feet[active] = self.target.copy()
        return control

    def pose_control(self, supports, dt):
        p = self.p
        heights = supports[:, 2]-.032
        x = supports[:, 0]-np.mean(supports[:, 0])
        slope = float(x @ (heights-np.mean(heights)) / max(1e-5, x @ x))
        desired_pitch = max(-.72, min(.15, -math.atan(slope)*p[4]))
        desired_z = float(np.mean(heights))+p[2]
        # Keep the low stance legs within their link reach until they
        # have followed onto the next tread. This changes only the IK target.
        desired_z = min(desired_z, float(np.min(heights))+getattr(self.env, 'low_reach_cap', .40))
        blend = 1-math.exp(-dt/.3)
        self.reference_z += blend*(desired_z-self.reference_z)
        self.pitch += blend*(desired_pitch-self.pitch)
        c, s = math.cos(self.pitch), math.sin(self.pitch)
        rotation = np.array([[c, 0, s], [0, 1, 0], [-s, 0, c]])
        relative = (self.feet-np.array([self.reference_x, 0., self.reference_z])) @ rotation
        control = inverse_kinematics2(relative, self.legs, *getattr(self.env, 'travel', (.9, .8)))
        control[0::2] = np.clip(control[0::2]+p[8], -.9, .9)
        control[1::2] = np.clip(control[1::2]+p[9], -.8, .8)
        # Compensate the load through the existing position servo's setpoint.
        # This supplies only joint effort, through the existing Nm limits.
        import mujoco
        d, m = self.env.data, self.env.model
        stance = [i for i in range(6) if i != self.active]
        force = np.array([0., 0., float(m.body_mass.sum())*9.81/len(stance)])
        for i in stance:
            self.jacobian[:] = 0.
            mujoco.mj_jac(m, d, self.jacobian, None,
                          d.geom_xpos[self.env.foot_ids[i]], int(m.geom_bodyid[self.env.foot_ids[i]]))
            indices = self.env.qvel[2*i:2*i+2]
            torque = -self.jacobian[:, indices].T @ force
            control[2*i:2*i+2] += torque/30.
        control = np.clip(control, -.9, .9)
        return control


def xml_model(tread: float, rise: float, steps: int, landing: float = 0., efforts: tuple = (15, 15), travel: tuple = (.9, .8), mass_scale: float = 1.) -> str:
    terrain = ['<geom name="ground" type="plane" size="20 5 .1" pos="0 0 -.02" rgba=".42 .45 .43 1"/>']
    for i in range(steps):
        x0 = i * tread
        z = (i + 1) * rise
        length = tread + (landing if i == steps-1 else 0.)
        terrain.append(f'<geom name="step{i}" type="box" pos="{x0+length/2:.4f} 0 {z/2:.4f}" size="{length/2:.4f} 1.2 {z/2:.4f}" rgba=".62 .64 .61 1"/>')
    legs = []
    for i, (x, y, yaw_home, side) in enumerate(LEGS):
        legs.append(f'''
        <body name="leg{i}_mount" pos="{x} {y} -.051" euler="0 0 {yaw_home:.5f}">
          <geom type="box" size=".024 .018 .023" mass=".07" rgba=".82 .36 .13 1"/>
          <body name="leg{i}_upper" pos=".060 0 .056">
            <joint name="leg{i}_hip_j" type="hinge" axis="0 1 0" range="{-travel[0]} {travel[0]}" damping=".55"/>
            <geom type="box" size=".024 .018 .023" mass=".07" rgba=".82 .36 .13 1"/>
            <geom type="capsule" fromto="0 0 0 {UPPER:.5f} 0 .04100" size=".022" mass=".18" rgba=".25 .31 .36 1"/>
            <body name="leg{i}_lower" pos="{UPPER:.5f} 0 .04100">
              <joint name="leg{i}_knee_j" type="hinge" axis="0 1 0" range="{-travel[1]} {travel[1]}" damping=".5"/>
              <geom type="box" size=".024 .018 .023" mass=".07" rgba=".32 .38 .42 1"/>
              <geom type="capsule" fromto="0 0 0 {LOWER_HORIZONTAL:.5f} 0 {LOWER_VERTICAL:.5f}" size=".018" mass=".23" rgba=".32 .38 .42 1"/>
              <geom name="foot{i}" type="sphere" pos="{LOWER_HORIZONTAL:.5f} 0 {LOWER_VERTICAL:.5f}" size=".032" mass=".05" friction="1.1 .02 .002" rgba=".18 .22 .21 1"/>
            </body>
          </body>
        </body>''')
    actuators = []
    for i in range(6):
        for joint, effort, span in zip(("hip", "knee"), efforts, travel):
            actuators.append(f'<position name="leg{i}_{joint}_servo" joint="leg{i}_{joint}_j" kp="30" kv="2.5" ctrlrange="{-span} {span}" forcerange="{-effort} {effort}"/>')
    xml = f'''<mujoco model="hexapod12_stairs">
      <compiler angle="radian" autolimits="true"/><option timestep=".003" gravity="0 0 -9.81" integrator="implicitfast"/><size njmax="3000" nconmax="1000"/>
      <default><joint armature=".02"/><geom condim="3" friction=".9 .02 .002" solref=".006 1" solimp=".95 .99 .001"/></default>
      <visual><global offwidth="1280" offheight="800"/><quality shadowsize="2048"/><map znear=".01" zfar="30"/></visual>
      <worldbody><light pos="0 -2 5" dir="0 .3 -1" diffuse=".8 .8 .8"/><camera name="overview" pos="-1.6 -2.6 1.5" xyaxes=".86 -.51 0 .21 .35 .91"/>
      {''.join(terrain)}
      <body name="torso" pos="-.25 0 {BODY_Z}"><camera name="tracking" pos="-1.1 -2.0 1.1" xyaxes=".86 -.51 0 .21 .35 .91"/><freejoint name="torso_free"/><geom name="chassis" type="box" size=".185 .10 .035" mass="4.2" rgba=".78 .81 .83 1"/><geom type="box" size=".045 .018 .025" pos=".04 0 .095" mass=".02" rgba=".19 .48 .62 1"/><geom type="box" size=".03 .03 .025" pos=".04 0 .13" mass=".01" rgba=".82 .36 .13 1"/>{''.join(legs)}</body>
      </worldbody><actuator>{''.join(actuators)}</actuator>
    </mujoco>'''
    if mass_scale != 1.:
        xml = re.sub(r'mass="([0-9.]+)"', lambda m: f'mass="{float(m.group(1))*mass_scale:.4g}"', xml)
        # A proportionally lighter build also carries smaller actuators, so the
        # transmission's viscous damping and reflected inertia scale with it.
        xml = re.sub(r'damping="([0-9.]+)"', lambda m: f'damping="{float(m.group(1))*mass_scale:.4g}"', xml)
        xml = re.sub(r'armature="([0-9.]+)"', lambda m: f'armature="{float(m.group(1))*mass_scale:.4g}"', xml)
    return xml


class StairEnv:
    def __init__(self, tread: float, rise: float, steps: int, seconds: float, render: bool = False, record_path: str | None = None, landing: float = 0., efforts: tuple = (15, 15), travel: tuple = (.9, .8), low_reach_cap: float = .40, torque_weight: float = 1., mass_scale: float = 1.):
        self.model = mujoco.MjModel.from_xml_string(xml_model(tread, rise, steps, landing, efforts, travel, mass_scale))
        self.data = mujoco.MjData(self.model)
        self.seconds, self.render = seconds, render
        self.record_path = record_path
        self.tread, self.rise, self.steps = tread, rise, steps
        self.landing = landing
        self.travel = tuple(travel)
        self.low_reach_cap = float(low_reach_cap)
        self.torque_weight = float(torque_weight)
        self.mass_scale = float(mass_scale)
        self.step_ids = {self.model.geom(f'step{i}').id: i+1 for i in range(steps)}
        # Three 300 mm risers reach 0.9 m: the legacy absolute 0.75 m
        # ceiling incorrectly treated a valid high position as a fall.
        self.height_ceiling = steps * rise + .75
        self.nstep = max(1, round(seconds / self.model.opt.timestep))
        self.qpos = [self.model.joint(f"leg{i}_{j}_j").qposadr[0] for i in range(6) for j in ("hip", "knee")]
        self.qvel = [self.model.joint(f"leg{i}_{j}_j").dofadr[0] for i in range(6) for j in ("hip", "knee")]
        self.foot_ids = np.array([self.model.geom(f"foot{i}").id for i in range(6)])
        self.base = self.model.joint("torso_free").qposadr[0]
        self.viewer = None
        if render:
            from mujoco import viewer
            self.viewer = viewer.launch_passive(self.model, self.data)
        if record_path:
            self.renderer = mujoco.Renderer(self.model, height=720, width=640)
            self.tracking_renderer = mujoco.Renderer(self.model, height=720, width=640)

    def rollout(self, params: np.ndarray) -> tuple[float, dict]:
        if params.shape != (len(NAMES),) or not np.isfinite(params).all():
            raise ValueError(f'Expected {len(NAMES)} finite gait parameters')
        mujoco.mj_resetData(self.model, self.data)
        self.data.qpos[self.base:self.base+3] = [START_X, 0, BODY_Z]
        self.data.qpos[self.base+3:self.base+7] = [1, 0, 0, 0]
        self.data.qpos[self.qpos] = 0
        self.data.ctrl[:] = 0
        mujoco.mj_forward(self.model, self.data)
        settle_steps = round(.5 / self.model.opt.timestep)
        for _ in range(settle_steps):
            mujoco.mj_step(self.model, self.data)
        start_x = float(self.data.qpos[self.base])
        gait = TerrainGait12(self, params, LEGS)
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
        max_supported_step = 0
        max_feet_on_steps = 0
        success_hold = 0.
        max_success_hold = 0.
        supported = {}
        max_lateral = 0.
        max_base_x = start_x
        force_sum = np.zeros(self.model.nu)
        force_peak = np.zeros(self.model.nu)
        force_steps = 0
        for k in range(self.nstep):
            t = k * self.model.opt.timestep
            if k % 5 == 0:
                self.data.ctrl[:] = gait.control(t)
            mujoco.mj_step(self.model, self.data)
            force = np.abs(self.data.actuator_force)
            force_sum += force
            force_peak = np.maximum(force_peak, force)
            force_steps += 1
            if k % 10 == 0:
                supported = self.top_supports()
                max_feet_on_steps = max(max_feet_on_steps, len(supported))
                levels = list(supported.values())
                for level in range(1, self.steps+1):
                    if sum(v >= level for v in levels) >= 3 and self.data.qpos[self.base] > (level-1)*self.tread+.04:
                        max_supported_step = max(max_supported_step, level)
                max_lateral = max(max_lateral, abs(float(self.data.qpos[self.base+1])))
                max_base_x = max(max_base_x, float(self.data.qpos[self.base]))
                feet_x = self.data.geom_xpos[self.foot_ids, 0]
                all_on_top = (np.min(feet_x) > (self.steps-1)*self.tread+.04
                              and np.max(feet_x) < self.steps*self.tread+self.landing-.04
                              and np.max(np.abs(self.data.geom_xpos[self.foot_ids, 1])) < 1.16
                              and np.min(self.data.geom_xpos[self.foot_ids, 2]) > self.steps*self.rise+.012
                              and len(levels) >= 3 and min(levels) == self.steps)
                if all_on_top and self.data.qpos[self.base] > (self.steps-1)*self.tread+.25:
                    success_hold += 10*self.model.opt.timestep
                    max_success_hold = max(max_success_hold, success_hold)
                else:
                    success_hold = 0.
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
                draw.text((24, 20), f"MuJoCo 12-DOF  |  tread {self.tread*1000:.0f} mm  |  rise {self.rise*1000:.0f} mm  |  {self.steps} steps", font=overlay_font, fill=(255, 255, 255), stroke_width=2, stroke_fill=(20, 25, 28))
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
            if abs(float(self.data.qpos[self.base+1])) > .60:
                fall_event = True
                break
            if max_success_hold >= 1.:
                break
        x, z = float(self.data.qpos[self.base]), float(self.data.qpos[self.base+2])
        quat = self.data.qpos[self.base+3:self.base+7]
        rot = np.empty(9)
        mujoco.mju_quat2Mat(rot, quat)
        pitch = abs(math.asin(float(np.clip(-rot[6], -1, 1))))
        roll = abs(math.atan2(float(rot[7]), float(rot[8])))
        time_used = (k+1) * self.model.opt.timestep
        fallen = fall_event or z < .1 or z > self.height_ceiling or pitch > .9 or roll > .9
        climb_reward = sum(max(0.0, min(z-BODY_Z, step*self.rise*.7))
                           for step in range(1, self.steps+1)
                           if x > (step-1)*self.tread+.08)
        force_mean = force_sum / max(1, force_steps)
        score = (max_base_x-start_x + 1.5*max_supported_step + .15*max_feet_on_steps
                 + .7*min(max(0., z-BODY_Z), self.steps*self.rise)
                 - .7*max_lateral - .6*pitch - .8*roll - (2 if fallen else 0)
                 + (10 if max_success_hold >= 1. and not fallen else 0)
                 - self.torque_weight*(.15*float(force_mean.max()) + .05*float(force_peak.max())))
        info = {"progress_m": round(x-start_x, 3), "base_height_m": round(z, 3), "pitch_rad": round(pitch, 3), "roll_rad": round(roll, 3), "max_supported_step": int(max_supported_step), "max_feet_on_steps": int(max_feet_on_steps), "success": bool(max_success_hold >= 1. and not fallen), "top_support_hold_s": round(max_success_hold, 3), "lateral_m": round(float(self.data.qpos[self.base+1]), 3), "sim_seconds": round(time_used, 2), "fallen": bool(fallen), "force_mean_Nm": round(float(force_mean.max()), 2), "force_peak_Nm": round(float(force_peak.max()), 2)}
        if writer:
            writer.close()
            self.renderer.close()
            self.tracking_renderer.close()
        return score, info

    def top_supports(self):
        """Actual loaded foot contacts on horizontal step tops, excluding risers."""
        supports = {}
        for index, contact in enumerate(self.data.contact):
            a, b = int(contact.geom1), int(contact.geom2)
            if a in self.step_ids and b in self.foot_ids:
                step, foot = a, b
            elif b in self.step_ids and a in self.foot_ids:
                step, foot = b, a
            else:
                continue
            level = self.step_ids[step]
            if abs(contact.frame[2]) < .9 or abs(contact.pos[2]-level*self.rise) > .015:
                continue
            force = np.zeros(6)
            mujoco.mj_contactForce(self.model, self.data, index, force)
            if force[0] > 1.:
                supports[foot] = level
        return supports

    def close(self):
        if self.viewer:
            self.viewer.close()


_WORKER_ENV = None


def _init_search_worker(tread, rise, steps, seconds, landing=0., efforts=(15, 15), travel=(.9, .8), low_reach_cap=.40, torque_weight=1., mass_scale=1.):
    global _WORKER_ENV
    _WORKER_ENV = StairEnv(tread, rise, steps, seconds, landing=landing, efforts=efforts, travel=travel, low_reach_cap=low_reach_cap, torque_weight=torque_weight, mass_scale=mass_scale)


def _search_rollout(parameters):
    score, info = _WORKER_ENV.rollout(parameters)
    return score, parameters, info


def _save_json(path, result):
    path = Path(path)
    temporary = path.with_suffix(path.suffix + '.tmp')
    temporary.write_text(json.dumps(result, indent=2), encoding='utf-8')
    temporary.replace(path)


def train(args):
    efforts = (args.effort_hip, args.effort_knee)
    travel = (args.travel_hip, args.travel_knee)
    env = StairEnv(args.tread, args.rise, args.steps, args.seconds, landing=args.landing, efforts=efforts, travel=travel, low_reach_cap=args.low_reach_cap, torque_weight=args.torque_weight, mass_scale=args.mass_scale)
    rng = np.random.default_rng(args.seed)
    mean, scale = MEAN.copy(), SCALE.copy()
    best = (-1e9, None, None)
    history = []
    if args.resume:
        previous = json.loads(Path(args.resume).read_text(encoding='utf-8'))
        mean = np.asarray(previous['parameters'], dtype=float)
        if mean.shape != (len(NAMES),) or not np.isfinite(mean).all():
            raise ValueError('Resume policy parameter count does not match the 12-DOF controller')
        score, info = env.rollout(mean)
        best = (score, mean.copy(), info)
    pool = ProcessPoolExecutor(max_workers=args.workers, initializer=_init_search_worker,
                               initargs=(args.tread, args.rise, args.steps, args.seconds, args.landing, efforts, travel, args.low_reach_cap, args.torque_weight, args.mass_scale)) if args.workers > 1 else None
    started = time.monotonic()
    for generation in range(args.generations):
        candidates = mean + rng.normal(size=(args.population, len(mean))) * scale
        candidates = np.clip(candidates, LOW, HIGH)
        if best[1] is not None:
            candidates[0] = best[1]
        if pool:
            outcomes = list(pool.map(_search_rollout, candidates))
        else:
            outcomes = []
            for p in candidates:
                score, info = env.rollout(p)
                outcomes.append((score, p, info))
        outcomes.sort(key=lambda x: x[0], reverse=True)
        elite = outcomes[:max(2, args.population//5)]
        mean = np.mean([x[1] for x in elite], axis=0)
        scale = np.maximum(.6*scale+.4*np.std([x[1] for x in elite], axis=0), SCALE*.15)
        if outcomes[0][0] > best[0]: best = outcomes[0]
        history.append({'generation': generation + 1, 'best_score': float(best[0]),
                        **best[2], 'elapsed_seconds': round(time.monotonic() - started, 1)})
        _save_json(args.output, {'status': 'training', 'parameters': best[1].tolist(),
                   'score': float(best[0]), 'tread_m': args.tread, 'rise_m': args.rise,
                   'steps': args.steps, 'landing_m': args.landing,
                   'efforts_Nm': {'hip': efforts[0], 'knee': efforts[1]},
                   'joint_travel_rad': {'hip': travel[0], 'knee': travel[1]},
                   'low_reach_cap_m': args.low_reach_cap,
                   'torque_weight': args.torque_weight,
                   'mass_scale': args.mass_scale,
                   'dof': 12, 'controller': 'terrain12',
                   'start_x_m': START_X, 'history': history})
        print(f"generation {generation+1}/{args.generations}: best_score={best[0]:.3f} progress={best[2]['progress_m']:.3f}m fallen={best[2]['fallen']}", flush=True)
    if pool:
        pool.shutdown()
    score, params, _ = best
    final_rolls = [env.rollout(params)[1] for _ in range(5)]
    required_progress = -START_X + args.steps * args.tread + .15
    result = {"score": round(float(score), 4), "parameters": params.tolist(), "start_x_m": START_X, "tread_m": args.tread, "rise_m": args.rise, "steps": args.steps, "required_progress_m": round(required_progress, 3), "repeat_trials": final_rolls, "full_traverse_rate": sum(x["progress_m"] >= required_progress and not x["fallen"] for x in final_rolls)/len(final_rolls), "caveat": "Simulation only. Not a hardware stair-climbing or torque validation."}
    result['training'] = {
        'method': 'cross-entropy gait parameter search',
        'variant': '12-DOF fixed-mount legs, no yaw joints',
        'seed': args.seed, 'generations': args.generations,
        'population': args.population, 'seconds': args.seconds,
        'workers': args.workers, 'resume_policy': args.resume,
        'wall_seconds': round(time.monotonic() - started, 2),
        'created_at': datetime.now(timezone.utc).isoformat(),
        'python': platform.python_version(),
        'packages': {name: version(name) for name in ('mujoco', 'numpy')},
        'mass_kg_assumed': float(env.model.body_mass.sum()),
        'actuator_limits_Nm_assumed': {'hip': efforts[0], 'knee': efforts[1]},
        'joint_travel_rad_assumed': {'hip': travel[0], 'knee': travel[1]},
        'low_reach_cap_m': args.low_reach_cap,
        'torque_weight': args.torque_weight,
        'mass_scale': args.mass_scale,
        'tread_depth_user_confirmed': False,
        'metric_note': 'Success requires all six feet beyond the final riser and at top height, at least three loaded top contacts and one second of sustained support. Known simulated terrain, not SLAM or hardware acceptance.',
    }
    result['history'] = history
    result['controller'] = 'terrain12'
    result['landing_m'] = args.landing
    result['efforts_Nm'] = {'hip': efforts[0], 'knee': efforts[1]}
    result['joint_travel_rad'] = {'hip': travel[0], 'knee': travel[1]}
    result['low_reach_cap_m'] = args.low_reach_cap
    result['parameter_names'] = NAMES
    result['support_success_rate'] = sum(x['success'] for x in final_rolls)/len(final_rolls)
    result['dof'] = 12
    result['status'] = 'complete'
    _save_json(args.output, result)
    print(json.dumps({k: result[k] for k in ('score', 'full_traverse_rate', 'support_success_rate', 'dof')}, indent=2))
    env.close()


def result_efforts(result) -> tuple:
    stored = result.get('efforts_Nm')
    if stored:
        return (stored['hip'], stored['knee'])
    return (15, 15)


def result_travel(result) -> tuple:
    stored = result.get('joint_travel_rad')
    if stored:
        return (stored['hip'], stored['knee'])
    return (.9, .8)


def result_low_cap(result) -> float:
    return float(result.get('low_reach_cap_m', .40))


def view(args):
    result = json.loads(Path(args.policy).read_text(encoding="utf-8"))
    env = StairEnv(args.tread or result["tread_m"], args.rise or result["rise_m"], args.steps or result["steps"], args.seconds, True, landing=result.get('landing_m', 0.), efforts=result_efforts(result), travel=result_travel(result), low_reach_cap=result_low_cap(result), mass_scale=result.get('mass_scale', 1.))
    _, info = env.rollout(np.asarray(result["parameters"]))
    print(json.dumps(info, indent=2))
    env.close()


def record(args):
    result = json.loads(Path(args.policy).read_text(encoding="utf-8"))
    Path(args.output).parent.mkdir(parents=True, exist_ok=True)
    env = StairEnv(args.tread or result["tread_m"], args.rise or result["rise_m"], args.steps or result["steps"], args.seconds, record_path=args.output, landing=result.get('landing_m', 0.), efforts=result_efforts(result), travel=result_travel(result), low_reach_cap=result_low_cap(result), mass_scale=result.get('mass_scale', 1.))
    _, info = env.rollout(np.asarray(result["parameters"]))
    print(json.dumps({"video": str(Path(args.output).resolve()), **info}, indent=2))
    env.close()


def evaluate(args):
    result = json.loads(Path(args.policy).read_text(encoding='utf-8'))
    tread = args.tread if args.tread is not None else result['tread_m']
    rise = args.rise if args.rise is not None else result['rise_m']
    steps = args.steps if args.steps is not None else result['steps']
    env = StairEnv(tread, rise, steps, args.seconds, landing=result.get('landing_m', 0.), efforts=result_efforts(result), travel=result_travel(result), low_reach_cap=result_low_cap(result), mass_scale=result.get('mass_scale', 1.))
    try:
        trials = [env.rollout(np.asarray(result['parameters'], dtype=float))[1] for _ in range(args.trials)]
    finally:
        env.close()
    required_progress = -START_X + steps * tread + .15
    report = {
        'policy': Path(args.policy).as_posix(), 'rise_m': rise,
        'tread_m': tread, 'steps': steps, 'seconds': args.seconds,
        'controller': result.get('controller', 'terrain12'), 'landing_m': result.get('landing_m', 0.),
        'efforts_Nm': dict(zip(('hip', 'knee'), result_efforts(result))),
        'joint_travel_rad': dict(zip(('hip', 'knee'), result_travel(result))),
        'low_reach_cap_m': result_low_cap(result),
        'mass_scale': result.get('mass_scale', 1.),
        'mass_kg': round(float(env.model.body_mass.sum()), 3),
        'dof': 12,
        'support_success_rate': sum(t['success'] for t in trials)/len(trials),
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


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest="command", required=True)
    train_parser = sub.add_parser("train")
    train_parser.add_argument("--tread", type=float, default=.30, help="stair tread depth in metres")
    train_parser.add_argument("--rise", type=float, default=.30, help="stair height in metres; tune for intended staircase")
    train_parser.add_argument("--steps", type=int, default=3)
    train_parser.add_argument('--landing', type=float, default=0., help='extra top landing length in metres; an explicit terrain assumption')
    train_parser.add_argument("--seconds", type=float, default=40)
    train_parser.add_argument("--generations", type=int, default=8)
    train_parser.add_argument("--population", type=int, default=20)
    train_parser.add_argument("--seed", type=int, default=7)
    train_parser.add_argument('--workers', type=int, default=1, help='parallel CPU rollout processes')
    train_parser.add_argument('--resume', help='start search from an existing 12-DOF policy')
    train_parser.add_argument("--output", default=str(ROOT / "trained_gait12.json"))
    train_parser.add_argument('--effort-hip', type=float, default=15., help='hip servo effort limit in N.m')
    train_parser.add_argument('--effort-knee', type=float, default=15., help='knee servo effort limit in N.m')
    train_parser.add_argument('--travel-hip', type=float, default=.9, help='hip joint travel in radians')
    train_parser.add_argument('--travel-knee', type=float, default=.8, help='knee joint travel in radians')
    train_parser.add_argument('--low-reach-cap', type=float, default=.40, help='body height cap above the lowest stance foot in metres')
    train_parser.add_argument('--torque-weight', type=float, default=1., help='weight of the mean/peak joint force penalty in the score')
    train_parser.add_argument('--mass-scale', type=float, default=1., help='uniform mass/damping/armature scaling for light-build studies')
    train_parser.set_defaults(func=train)
    view_parser = sub.add_parser("view")
    view_parser.add_argument("--policy", default=str(ROOT / "trained_gait12.json"))
    view_parser.add_argument("--tread", type=float)
    view_parser.add_argument("--rise", type=float)
    view_parser.add_argument("--steps", type=int)
    view_parser.add_argument("--seconds", type=float, default=8)
    view_parser.set_defaults(func=view)
    record_parser = sub.add_parser("record", help="render a MuJoCo rollout to an MP4 video")
    record_parser.add_argument("--policy", default=str(ROOT / "trained_gait12.json"))
    record_parser.add_argument("--output", default=str(ROOT / "stair-climb-demo12.mp4"))
    record_parser.add_argument("--tread", type=float)
    record_parser.add_argument("--rise", type=float)
    record_parser.add_argument("--steps", type=int)
    record_parser.add_argument("--seconds", type=float, default=12)
    record_parser.set_defaults(func=record)
    evaluate_parser = sub.add_parser('evaluate', help='headless repeated policy evaluation; no training')
    evaluate_parser.add_argument('--policy', default=str(ROOT / 'trained_gait12.json'))
    evaluate_parser.add_argument('--tread', type=float)
    evaluate_parser.add_argument('--rise', type=float)
    evaluate_parser.add_argument('--steps', type=int)
    evaluate_parser.add_argument('--seconds', type=float, default=8)
    evaluate_parser.add_argument('--trials', type=int, default=5)
    evaluate_parser.add_argument('--output')
    evaluate_parser.set_defaults(func=evaluate)
    args = parser.parse_args()
    args.func(args)


if __name__ == "__main__":
    main()
