"""Direct joint-target MuJoCo bridge for the real quadruped (FeudalWorld stair gym).

stdin/stdout JSONL protocol, one request per line:
  {"op":"reset","session":"s","terrain":[{min,max}...],"start":[x,y,z]} -> state
  {"op":"step","session":"s","seconds":0.1,"targets":[12 rad]}          -> state
  {"op":"close","session":"s"}                                          -> closed

Unlike locomotion.py there is no gait controller: the browser sends raw
per-joint radian targets (leg order = robot-quad.json legs x jointOrder).
Targets are rate-limited, command-delayed and clipped to joint limits,
then driven by the same torque-limited PD law as the hexapod bridge.
"""
from __future__ import annotations
import json
import math
import sys
import time
from collections import deque
from pathlib import Path

import mujoco as mj
import numpy as np

from locomotion import xml_model, model_hash

ROOT = Path(__file__).resolve().parent
CONTROLLER_REVISION = 'quad-direct-v1'


def load_robot():
    return json.loads((ROOT / 'robot-quad.json').read_text(encoding='utf-8'))


class QuadSim:
    def __init__(self, robot=None, terrain=(), start=(0, 0, 0)):
        self.robot = robot or load_robot()
        self.model = mj.MjModel.from_xml_string(xml_model(self.robot, terrain))
        self.data = mj.MjData(self.model)
        self.dt = self.model.opt.timestep
        a = self.robot['actuators']
        n = self.leg_count = len(self.robot['legs'])
        self.joints = [self.model.joint(f"{leg['id']}_{name}").id
                       for leg in self.robot['legs'] for name in a['jointOrder']]
        self.qidx = self.model.jnt_qposadr[self.joints]
        self.vidx = self.model.jnt_dofadr[self.joints]
        self.foot_ids = np.array([self.model.geom(f'foot{i}').id for i in range(n)])
        self.torso = self.model.body('torso').id
        self.data.qpos[:3] = [start[0], start[1], start[2] + self.robot['body']['heightM']]
        self.data.qpos[3:7] = [1, 0, 0, 0]
        mj.mj_forward(self.model, self.data)
        self.limits = np.tile(np.array(a['limitsRad']), (n, 1))
        # Start in the CAD rest pose (all-zero joints are the assembled stance).
        self.targets = np.zeros(3 * n)
        self.desired = np.zeros(3 * n)
        self.filtered = np.zeros(3 * n)
        self.queue = deque()
        self.delay = a['delayS']
        self.time = 0.
        self.control_time = 0.
        self.fallen = False
        self.contact_forces = np.zeros(n)

    def contacts(self):
        forces = np.zeros(self.leg_count)
        for k in range(self.data.ncon):
            contact = self.data.contact[k]
            pair = (int(contact.geom1), int(contact.geom2))
            for i, foot in enumerate(self.foot_ids):
                if foot in pair:
                    other = pair[1] if pair[0] == foot else pair[0]
                    if self.model.geom_bodyid[other] != 0:
                        continue
                    f = np.zeros(6)
                    mj.mj_contactForce(self.model, self.data, k, f)
                    if abs(contact.frame[2]) > .7:
                        forces[i] += max(0., f[0])
        return forces

    def control(self):
        a = self.robot['actuators']
        period = 1 / a['controlHz']
        rate = np.tile(a['maxSpeedRadS'], self.leg_count) * period
        self.filtered += np.clip(self.targets - self.filtered, -rate, rate)
        self.queue.append((self.time + self.delay, self.filtered.copy()))
        while self.queue and self.queue[0][0] <= self.time + 1e-9:
            _, self.desired = self.queue.popleft()

    def step(self, seconds, targets=None):
        if targets is not None:
            t = np.asarray(targets, dtype=float)
            if t.shape != (3 * self.leg_count,) or not np.isfinite(t).all():
                raise ValueError(f'finite targets[{3 * self.leg_count}] required')
            self.targets = np.clip(t, self.limits[:, 0], self.limits[:, 1])
        steps = max(1, round(min(.25, max(.002, float(seconds))) / self.dt))
        a = self.robot['actuators']
        kp = np.tile(a['kp'], self.leg_count)
        kd = np.tile(a['kd'], self.leg_count)
        effort = np.tile(a['effortNm'], self.leg_count)
        speed_limit = np.tile(a['maxSpeedRadS'], self.leg_count)
        for _ in range(steps):
            if self.time >= self.control_time - 1e-8:
                self.control()
                self.control_time += 1 / a['controlHz']
            velocity = self.data.qvel[self.vidx]
            torque = kp * (self.desired - self.data.qpos[self.qidx]) - kd * velocity
            driving = torque * velocity > 0
            limits = effort * np.where(driving, np.maximum(0., 1 - np.abs(velocity) / speed_limit), 1.)
            self.data.ctrl[:] = np.clip(torque, -limits, limits)
            if self.fallen:
                self.data.ctrl[:] = np.clip(-kd * velocity, -effort * .3, effort * .3)
            mj.mj_step(self.model, self.data)
            self.time += self.dt
            matrix = self.data.xmat[self.torso].reshape(3, 3)
            if not np.isfinite(self.data.qpos).all() or matrix[2, 2] < math.cos(.7) or self.data.qpos[2] < .08:
                self.fallen = True
        self.contact_forces = self.contacts()
        return self.state()

    def state(self):
        return {'time': self.time, 'position': self.data.qpos[:3].tolist(),
                'quaternion': self.data.qpos[3:7].tolist(),
                'joints': self.data.qpos[self.qidx].tolist(),
                'targets': self.desired.tolist(),
                'feet': self.data.geom_xpos[self.foot_ids].tolist(),
                'contactForces': self.contact_forces.tolist(),
                'fallen': self.fallen,
                'modelHash': model_hash(self.robot), 'calibrated': False,
                'controllerRevision': CONTROLLER_REVISION}


def serve():
    robot = load_robot()
    sessions = {}
    for line in sys.stdin:
        try:
            request = json.loads(line)
            sid = str(request.get('session', 'default'))[:80]
            sessions = {key: value for key, value in sessions.items() if time.monotonic() - value[1] < 60}
            if request.get('op') == 'close':
                sessions.pop(sid, None)
                result = {'closed': True}
            elif request.get('op') == 'reset':
                if len(sessions) >= 8 and sid not in sessions:
                    raise ValueError('too many simulation sessions')
                sessions[sid] = (QuadSim(robot, terrain=request.get('terrain', []),
                                         start=request.get('start', [0, 0, 0])), time.monotonic())
                result = sessions[sid][0].state()
            else:
                if sid not in sessions:
                    raise ValueError('simulation session missing; reset required')
                sim, _ = sessions[sid]
                result = sim.step(request.get('seconds', .1), request.get('targets'))
                sessions[sid] = (sim, time.monotonic())
            print(json.dumps({'id': request.get('id'), 'state': result}), flush=True)
        except Exception as exc:
            print(json.dumps({'id': locals().get('request', {}).get('id'), 'error': str(exc)}), flush=True)


if __name__ == '__main__':
    serve()
