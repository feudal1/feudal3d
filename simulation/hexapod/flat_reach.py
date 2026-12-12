"""Navigate the trained quadruped creep gait to arbitrary flat-ground XY goals.

Holonomic world velocity is mapped into quad_direct walk=[vLat, vFwd, yawRate].
Does not modify the CAD model — only uses gait parameters from flat_walk.py.
"""
from __future__ import annotations

import argparse
import copy
import json
import math
from pathlib import Path

import imageio_ffmpeg
import mujoco
import numpy as np

from demo_video import DemoComposer, DemoHud, MapLayout, ensure_offscreen
from flat_walk import make_sim, load_policy, save_json, camera_for
from quad_direct import rz, CONTROLLER_REVISION

ROOT = Path(__file__).resolve().parent


def wrap_pi(a):
    return (a + math.pi) % (2 * math.pi) - math.pi


def world_to_walk(yaw, vx, vy, max_speed, yaw_rate):
    """Invert quad_direct: world_v = R(yaw) @ [w[1], -w[0]]."""
    R = rz(yaw)[:2, :2]
    local = np.linalg.solve(R, np.array([vx, vy], dtype=float))
    w1, neg_w0 = local[0], local[1]
    speed = math.hypot(vx, vy)
    if speed > max_speed > 0:
        scale = max_speed / speed
        w1 *= scale
        neg_w0 *= scale
    return [float(-neg_w0), float(w1), float(yaw_rate)]


def sync_reference(sim):
    sim.reference_yaw = sim.body_yaw()


def step_toward_goal(sim, goal_xy, dt, arrive_m, pos_gain, yaw_gain):
    goal = np.asarray(goal_xy, dtype=float)
    pos = sim.data.qpos[:2]
    err = goal - pos
    dist = float(np.linalg.norm(err))
    if dist <= arrive_m:
        return True, dist
    max_speed = float(sim.gait['speedMps'])
    max_yaw = float(sim.gait.get('yawRps', .6))
    direction = err / max(dist, 1e-9)
    bearing = math.atan2(-direction[0], -direction[1])
    ye = wrap_pi(bearing - sim.body_yaw())
    if abs(ye) > .08:
        yr = float(np.clip(yaw_gain * ye, -max_yaw, max_yaw))
        sim.step(dt, walk=[0., 0., yr])
        return False, dist
    spd = min(max_speed, max(.04, pos_gain * dist))
    sync_reference(sim)
    sim.step(dt, walk=[spd, 0., 0.])
    return False, dist


class SegmentDriver:
    """Turn to bearing, then burst forward without per-frame re-steer (avoids goal orbit)."""

    def __init__(self, sim, arrive_m, pos_gain, yaw_gain, turn_gate=.11, burst_s=1.05):
        self.sim = sim
        self.arrive_m = float(arrive_m)
        self.pos_gain = float(pos_gain)
        self.yaw_gain = float(yaw_gain)
        self.turn_gate = float(turn_gate)
        self.burst_s = float(burst_s)
        self.crawl_left = 0
        self.best_dist = math.inf
        self.stall_time = 0.

    def reset(self):
        self.crawl_left = 0
        self.best_dist = math.inf
        self.stall_time = 0.

    def step(self, goal_xy, dt):
        goal = np.asarray(goal_xy, dtype=float)
        pos = self.sim.data.qpos[:2]
        dist = float(np.linalg.norm(goal - pos))
        if dist <= self.arrive_m:
            self.crawl_left = 0
            return True, dist
        if dist < self.best_dist - .025:
            self.best_dist = dist
            self.stall_time = 0.
        else:
            self.stall_time += dt
        if getattr(self, 'allow_stall_advance', False) and dist < .5 and self.stall_time > 5.:
            return True, dist

        max_speed = float(self.sim.gait['speedMps'])
        max_yaw = float(self.sim.gait.get('yawRps', .6))
        direction = (goal - pos) / max(dist, 1e-9)
        bearing = math.atan2(-direction[0], -direction[1])
        ye = wrap_pi(bearing - self.sim.body_yaw())

        if self.crawl_left > 0:
            sync_reference(self.sim)
            spd = min(max_speed, max(.05, self.pos_gain * dist))
            self.sim.step(dt, walk=[spd, 0., 0.])
            self.crawl_left -= 1
            return False, dist

        if abs(ye) > self.turn_gate:
            yr = float(np.clip(self.yaw_gain * ye, -max_yaw, max_yaw))
            self.sim.step(dt, walk=[0., 0., yr])
            return False, dist

        burst = max(6, int(self.burst_s / dt))
        if dist > .9:
            burst = max(burst, int(1.35 / dt))
        self.crawl_left = burst - 1
        sync_reference(self.sim)
        spd = min(max_speed, max(.05, self.pos_gain * dist))
        self.sim.step(dt, walk=[spd, 0., 0.])
        return False, dist


def navigate(sim, goal_xy, max_seconds, arrive_m, pos_gain, yaw_gain, trace=False):
    """Turn in place, sync crawl reference frame, then body-forward steps toward goal."""
    goal = np.asarray(goal_xy, dtype=float)
    start = sim.data.qpos[:2].copy()
    t0 = sim.time
    samples = []
    while sim.time - t0 < max_seconds and not sim.fallen:
        pos = sim.data.qpos[:2]
        arrived, dist = step_toward_goal(sim, goal, .05, arrive_m, pos_gain, yaw_gain)
        if arrived:
            sim.step(.05, walk=[0., 0., 0.])
            break
        if trace:
            samples.append({'t': sim.time, 'pos': pos.tolist(), 'dist': dist})
    end = sim.data.qpos[:2].copy()
    final_dist = float(np.linalg.norm(goal - end))
    success = not sim.fallen and final_dist <= arrive_m
    out = {
        'start': start.tolist(),
        'goal': goal.tolist(),
        'end': end.tolist(),
        'finalDistM': round(final_dist, 3),
        'pathM': round(float(np.linalg.norm(end - start)), 3),
        'durationS': round(sim.time - t0, 2),
        'fallen': bool(sim.fallen),
        'success': bool(success),
    }
    if trace:
        out['trace'] = samples
    return out


def load_nav_from_policy(policy_path):
    path = Path(policy_path)
    payload = json.loads(path.read_text(encoding='utf-8'))
    _, params = load_policy(policy_path)
    nav = payload.get('navigator', {})
    return params, nav


def load_sim_from_policy(policy_path):
    params, _ = load_nav_from_policy(policy_path)
    return make_sim(params)


def evaluate_policy(policy_path, trials, max_seconds, radius, arrive_m, pos_gain, yaw_gain, seed, trace=False):
    rng = np.random.default_rng(seed)
    rows = []
    for i in range(trials):
        sim = load_sim_from_policy(policy_path)
        for _ in range(5):
            sim.step(.1)
        angle = rng.uniform(0, 2 * math.pi)
        dist = rng.uniform(.35, radius)
        goal = (dist * math.cos(angle), dist * math.sin(angle))
        row = navigate(sim, goal, max_seconds, arrive_m, pos_gain, yaw_gain, trace=trace)
        row['trial'] = i
        row['goalSample'] = list(goal)
        rows.append(row)
        print(json.dumps({'trial': i, 'success': row['success'], 'dist': row['finalDistM']}), flush=True)
    rate = sum(r['success'] for r in rows) / max(1, len(rows))
    return {
        'policy': str(Path(policy_path)),
        'controllerRevision': CONTROLLER_REVISION,
        'trials': rows,
        'successRate': round(rate, 3),
        'arriveM': arrive_m,
        'radiusM': radius,
        'navigator': {'posGain': pos_gain, 'yawGain': yaw_gain, 'syncReference': True},
    }


def map_bounds(waypoints):
    pts = [(0., 0.)] + list(waypoints)
    xs = [p[0] for p in pts]
    ys = [p[1] for p in pts]
    cx = (min(xs) + max(xs)) * .5
    cy = (min(ys) + max(ys)) * .5
    radius = max(max(xs) - min(xs), max(ys) - min(ys)) * .55 + .65
    return cx, cy, max(1.35, float(radius))


def push_frame(writer, composer, main_renderer, map_renderer, sim, hud, dist, speed):
    pos = sim.data.qpos[:3]
    hud.note_trail((float(pos[0]), float(pos[1])))
    main_renderer.update_scene(sim.data, camera=camera_for(pos, azimuth=48, elevation=-22, distance=1.45))
    map_renderer.update_scene(sim.data, camera=composer.map_camera())
    extras = {
        'line2': hud.subtitle,
        'right': f'距目标 {dist:.2f} m   v≈{speed:.2f} m/s',
    }
    frame = composer.compose(
        main_renderer.render(), map_renderer.render(), hud,
        (float(pos[0]), float(pos[1])), sim.body_yaw(), extras)
    writer.send(frame.tobytes())


def record_waypoints(args):
    params, nav = load_nav_from_policy(args.policy)
    sim = make_sim(params)
    for _ in range(5):
        sim.step(.1)
    waypoints = [tuple(float(x) for x in part.split(',')) for part in args.waypoints.split(';')]
    cx, cy, radius = map_bounds(waypoints)
    composer = DemoComposer(args.width, args.height, MapLayout(center=(cx, cy), radius_m=radius))
    ensure_offscreen(sim.model, composer._main_w, composer.map_layout.size_px)
    main_renderer = mujoco.Renderer(sim.model, width=composer._main_w, height=composer._main_h)
    map_renderer = mujoco.Renderer(sim.model, width=composer.map_layout.size_px, height=composer.map_layout.size_px)
    hud = DemoHud(
        title=args.title or '四足机器人 · 平地航点巡逻',
        waypoints=waypoints,
    )
    writer = imageio_ffmpeg.write_frames(
        args.output, (composer.out_w, composer.out_h), fps=args.fps,
        codec='libx264', pix_fmt_in='rgb24', pix_fmt_out='yuv420p',
        output_params=['-crf', '17', '-movflags', '+faststart'])
    writer.send(None)
    dt_frame = 1. / args.fps
    speed_cmd = float(sim.gait['speedMps'])
    burst = float(nav.get('burstS', 1.1))
    turn = float(nav.get('turnGate', .11))
    arrive = float(nav.get('arriveM', args.arrive_m))
    pos_gain = float(nav.get('posGain', args.pos_gain))
    yaw_gain = float(nav.get('yawGain', args.yaw_gain))
    driver = SegmentDriver(sim, arrive, pos_gain, yaw_gain, turn_gate=turn, burst_s=burst)
    driver.allow_stall_advance = getattr(args, 'stall_advance', False)
    try:
        for _ in range(args.fps // 2):
            push_frame(writer, composer, main_renderer, map_renderer, sim, hud, 0., 0.)
        for idx, (gx, gy) in enumerate(waypoints):
            hud.active_idx = idx
            driver.reset()
            segment_start = sim.time
            while sim.time - segment_start < args.segment_seconds and not sim.fallen:
                arrived, dist = driver.step((gx, gy), dt_frame)
                hud.subtitle = f'航点 {idx + 1}/{len(waypoints)}  ({gx:.2f}, {gy:.2f}) m'
                push_frame(writer, composer, main_renderer, map_renderer, sim, hud, dist, speed_cmd)
                if arrived:
                    hud.active_idx = idx + 1
                    for _ in range(int(args.fps * 0.45)):
                        push_frame(writer, composer, main_renderer, map_renderer, sim, hud, dist, 0.)
                    break
        for _ in range(args.fps):
            hud.subtitle = '任务结束 · 待机'
            push_frame(writer, composer, main_renderer, map_renderer, sim, hud, 0., 0.)
    finally:
        writer.close()
        main_renderer.close()
        map_renderer.close()
    print(json.dumps({'video': args.output, 'fallen': sim.fallen, 'position': sim.data.qpos[:3].tolist(),
                      'size': [composer.out_w, composer.out_h]}, indent=2))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(required=True)
    p = sub.add_parser('evaluate')
    p.add_argument('--policy', required=True)
    p.add_argument('--trials', type=int, default=16)
    p.add_argument('--seconds', type=float, default=90.)
    p.add_argument('--radius', type=float, default=2.0, help='random goal radius in metres')
    p.add_argument('--arrive', type=float, default=.18, dest='arrive_m')
    p.add_argument('--pos-gain', type=float, default=1.0)
    p.add_argument('--yaw-gain', type=float, default=2.8)
    p.add_argument('--seed', type=int, default=907)
    p.add_argument('--trace', action='store_true')
    p.add_argument('--output')
    def run_evaluate(a):
        out = Path(a.output) if a.output else ROOT / 'runs' / 'flat-reach-eval.json'
        payload = evaluate_policy(a.policy, a.trials, a.seconds, a.radius,
                                  a.arrive_m, a.pos_gain, a.yaw_gain, a.seed, trace=a.trace)
        save_json(out, payload)
        print(json.dumps({k: payload[k] for k in ('successRate', 'arriveM', 'radiusM', 'navigator')}, indent=2))
    p.set_defaults(func=run_evaluate)
    p = sub.add_parser('record')
    p.add_argument('--policy', required=True)
    p.add_argument('--output', required=True)
    p.add_argument('--waypoints',
                   default='0,-1.0;0,-1.5;0,-2.0;0,-1.2;0,0',
                   help='semicolon-separated x,y goals')
    p.add_argument('--segment-seconds', type=float, default=50.)
    p.add_argument('--arrive', type=float, default=.22, dest='arrive_m')
    p.add_argument('--pos-gain', type=float, default=1.0)
    p.add_argument('--yaw-gain', type=float, default=2.8)
    p.add_argument('--title', default='')
    p.add_argument('--fps', type=int, default=30)
    p.add_argument('--width', type=int, default=1280)
    p.add_argument('--height', type=int, default=720)
    p.set_defaults(func=record_waypoints)
    args = parser.parse_args()
    args.func(args)


if __name__ == '__main__':
    main()