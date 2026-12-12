"""Flat-ground creep-gait search for the Feudal3D quadruped (robot-quad.json).

Uses the velocity-commanded crawl controller in quad_direct.py. Does not read or
modify examples/quadruped/quadruped.f3d.json — only MuJoCo capsule kinematics.
"""
from __future__ import annotations

import argparse
import copy
import json
import math
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import imageio_ffmpeg
import mujoco
import numpy as np

from quad_direct import QuadSim, load_robot, CONTROLLER_REVISION

ROOT = Path(__file__).resolve().parent
BASELINE = np.array([1.1, .75, .045, .12, 1.0, .1995], dtype=float)
LOW = np.array([.8, .66, .025, .06, .85, .17], dtype=float)
HIGH = np.array([1.45, .84, .065, .22, 1.12, .212], dtype=float)
PARAM_NAMES = ('periodS', 'duty', 'liftM', 'speedMps', 'spread', 'heightM')


def gait_dict(params, low=LOW, high=HIGH):
    values = np.clip(np.asarray(params, dtype=float), low, high)
    return dict(zip(PARAM_NAMES, values))


def make_sim(params):
    robot = copy.deepcopy(load_robot())
    robot['gait'].update(gait_dict(params))
    return QuadSim(robot=robot)


def yaw_from_quat(q):
    w, x, y, z = q
    return math.atan2(2 * (w * z + x * y), 1 - 2 * (y * y + z * z))


def bearing_axes(bearing):
    """Body forward (-Y at yaw=0) in world XY."""
    forward = np.array([-math.sin(bearing), -math.cos(bearing)], dtype=float)
    right = np.array([math.cos(bearing), -math.sin(bearing)], dtype=float)
    return forward, right


def set_planar_yaw(sim, bearing):
    half = float(bearing) * .5
    sim.data.qpos[3:7] = [math.cos(half), 0., 0., math.sin(half)]
    sim.reference_yaw = float(bearing)
    mujoco.mj_forward(sim.model, sim.data)


def wrap_pi(angle):
    return (float(angle) + math.pi) % (2 * math.pi) - math.pi


def straight_walk_step(sim, speed, bearing=0., yaw_kp=2.2, max_yaw_rate=.14):
    """Lock crawl reference heading; small yaw rate kills spiral / sideslip."""
    sim.reference_yaw = float(bearing)
    yaw_fix = float(np.clip(-yaw_kp * wrap_pi(sim.body_yaw() - bearing), -max_yaw_rate, max_yaw_rate))
    sim.step(.05, walk=[float(speed), 0., yaw_fix])


def evaluate_sprint(params, seconds=10.):
    params = np.clip(np.asarray(params, dtype=float), LOW, HIGH)
    sim = make_sim(params)
    bearing = 0.
    set_planar_yaw(sim, bearing)
    gait = sim.gait
    speed = float(gait['speedMps'])
    forward, right = bearing_axes(bearing)
    for _ in range(5):
        straight_walk_step(sim, speed, bearing)
    start = sim.data.qpos[:3].copy()
    start_yaw = yaw_from_quat(sim.data.qpos[3:7])
    samples = 0
    support_sum = 0.
    min_support = 4
    flight_samples = 0
    peak_force = 0.
    path_len = 0.
    prev = start[:2].copy()
    max_lateral = 0.
    while sim.time < seconds and not sim.fallen:
        straight_walk_step(sim, speed, bearing)
        pos = sim.data.qpos[:2]
        path_len += float(np.linalg.norm(pos - prev))
        prev = pos.copy()
        lateral_now = abs(float((pos - start[:2]) @ right))
        max_lateral = max(max_lateral, lateral_now)
        contacts = np.asarray(sim.contact_forces, dtype=float)
        support = int(np.sum(contacts > 1.))
        support_sum += support / sim.leg_count
        min_support = min(min_support, support)
        flight_samples += int(support == 0)
        peak_force = max(peak_force, float(np.max(np.abs(sim.data.actuator_force))))
        samples += 1
    end = sim.data.qpos[:3].copy()
    yaw = wrap_pi(yaw_from_quat(sim.data.qpos[3:7]) - start_yaw)
    disp = end[:2] - start[:2]
    progress = float(disp @ forward)
    lateral = abs(float(disp @ right))
    duration = max(.01, min(float(seconds), sim.time))
    actual_speed = progress / duration
    support_fraction = support_sum / max(1, samples)
    flight_fraction = flight_samples / max(1, samples)
    spiral_excess = max(0., path_len - max(progress, .02))
    expected = speed * float(seconds)
    score = (progress * 2.2
             + actual_speed * 4.5
             - 5.5 * lateral
             - 4.0 * max_lateral
             - 7.0 * abs(yaw)
             - 3.0 * spiral_excess
             - 1.8 * flight_fraction
             - 2.0 * max(0., .65 - support_fraction)
             - (2. if sim.fallen else 0.))
    success = (not sim.fallen and progress > .42 * expected and lateral < .08
               and max_lateral < .12 and abs(yaw) < .12 and spiral_excess < .35
               and flight_fraction <= .01 and min_support >= 2)
    return float(score), {
        'mode': 'sprint-straight',
        'progressM': round(progress, 3),
        'expectedM': round(expected, 3),
        'actualSpeedMps': round(actual_speed, 3),
        'pathM': round(path_len, 3),
        'spiralExcessM': round(spiral_excess, 3),
        'lateralM': round(lateral, 3),
        'maxLateralM': round(max_lateral, 3),
        'yawRad': round(yaw, 3),
        'supportFraction': round(support_fraction, 3),
        'minSupport': int(min_support),
        'flightFraction': round(flight_fraction, 3),
        'peakActuatorForce': round(peak_force, 2),
        'durationS': round(duration, 2),
        'fallen': bool(sim.fallen),
        'success': bool(success),
    }


def evaluate_at_bearing(params, seconds, bearing=0.):
    params = np.clip(np.asarray(params, dtype=float), LOW, HIGH)
    sim = make_sim(params)
    set_planar_yaw(sim, bearing)
    gait = sim.gait
    speed = float(gait['speedMps'])
    forward, right = bearing_axes(bearing)
    for _ in range(5):
        sim.reference_yaw = bearing
        sim.step(.1, walk=[speed, 0., 0.])
    start = sim.data.qpos[:3].copy()
    start_yaw = yaw_from_quat(sim.data.qpos[3:7])
    samples = 0
    support_sum = 0.
    min_support = 4
    flight_samples = 0
    peak_force = 0.
    while sim.time < seconds and not sim.fallen:
        sim.reference_yaw = sim.body_yaw()
        sim.step(.05, walk=[speed, 0., 0.])
        contacts = np.asarray(sim.contact_forces, dtype=float)
        support = int(np.sum(contacts > 1.))
        support_sum += support / sim.leg_count
        min_support = min(min_support, support)
        flight_samples += int(support == 0)
        peak_force = max(peak_force, float(np.max(np.abs(sim.data.actuator_force))))
        samples += 1
    end = sim.data.qpos[:3].copy()
    yaw = yaw_from_quat(sim.data.qpos[3:7]) - start_yaw
    yaw = (yaw + math.pi) % (2 * math.pi) - math.pi
    disp = end[:2] - start[:2]
    progress = float(disp @ forward)
    lateral = abs(float(disp @ right))
    duration = max(.01, min(float(seconds), sim.time))
    support_fraction = support_sum / max(1, samples)
    flight_fraction = flight_samples / max(1, samples)
    expected = speed * float(seconds)
    score = (progress
             - 1.8 * lateral
             - .7 * abs(yaw)
             - 1.5 * flight_fraction
             - 2.0 * max(0., .68 - support_fraction)
             - (.8 if min_support == 0 else .3 if min_support == 1 else 0.)
             - (2. if sim.fallen else 0))
    success = (not sim.fallen and progress > .38 * expected and lateral < .12
               and abs(yaw) < .25 and flight_fraction <= .01 and min_support >= 2)
    return float(score), {
        'bearingRad': round(bearing, 4),
        'progressM': round(progress, 3),
        'expectedM': round(expected, 3),
        'actualSpeedMps': round(progress / duration, 3),
        'lateralM': round(lateral, 3),
        'yawRad': round(yaw, 3),
        'supportFraction': round(support_fraction, 3),
        'minSupport': int(min_support),
        'flightFraction': round(flight_fraction, 3),
        'peakActuatorForce': round(peak_force, 2),
        'durationS': round(duration, 2),
        'fallen': bool(sim.fallen),
        'success': bool(success),
    }


OMNI_BEARINGS = (0., math.pi / 2, math.pi, -math.pi / 2)


def evaluate(params, seconds=8., omnidirectional=False, sprint=False):
    if sprint:
        return evaluate_sprint(params, seconds)
    if not omnidirectional:
        return evaluate_at_bearing(params, seconds, 0.)
    scores, infos = [], []
    for bearing in OMNI_BEARINGS:
        score, info = evaluate_at_bearing(params, seconds, bearing)
        scores.append(score)
        infos.append(info)
    mean_info = {
        'progressM': round(float(np.mean([i['progressM'] for i in infos])), 3),
        'lateralM': round(float(np.mean([i['lateralM'] for i in infos])), 3),
        'success': bool(all(i['success'] for i in infos)),
        'fallen': bool(any(i['fallen'] for i in infos)),
        'bearings': infos,
    }
    return float(np.mean(scores)), mean_info


def _evaluate_worker(args):
    params, seconds, omnidirectional, sprint = args
    score, info = evaluate(params, seconds, omnidirectional, sprint)
    return score, list(np.asarray(params, dtype=float)), info


def save_json(path, payload):
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(payload, indent=2, ensure_ascii=False), encoding='utf-8')


def train(args):
    rng = np.random.default_rng(args.seed)
    mean = np.clip(np.asarray(BASELINE, dtype=float), LOW, HIGH)
    if args.init:
        mean = np.clip(np.asarray(load_policy(args.init)[1], dtype=float), LOW, HIGH)
    scale = np.array([.14, .035, .009, .018, .05, .008])
    history = []
    omni = args.omni
    sprint = not omni and args.sprint
    best_score, best_info = evaluate(mean, args.seconds, omni, sprint)
    best_params = mean.copy()
    history.append({'generation': 0, 'parameters': mean.tolist(), 'score': best_score, **best_info})
    print(f'baseline: score={best_score:.3f} {best_info}', flush=True)
    for generation in range(1, args.generations + 1):
        candidates = np.clip(mean + rng.normal(0, scale, (args.population, len(mean))), LOW, HIGH)
        candidates[0] = best_params
        jobs = [(candidate, args.seconds, omni, sprint) for candidate in candidates]
        if args.workers > 1:
            with ProcessPoolExecutor(max_workers=args.workers) as pool:
                rows = list(pool.map(_evaluate_worker, jobs))
        else:
            rows = [_evaluate_worker(job) for job in jobs]
        rows.sort(reverse=True, key=lambda row: row[0])
        elite = np.array([row[1] for row in rows[:max(2, args.population // 4)]], dtype=float)
        mean = elite.mean(axis=0)
        scale = np.maximum(elite.std(axis=0) * .75, scale * .35) if len(elite) > 1 else scale * .8
        score, params, info = rows[0]
        if score > best_score:
            best_score, best_params, best_info = score, np.array(params), info
        history.append({'generation': generation, 'parameters': params, 'score': score, **info})
        prog = info.get('progressM', info.get('actualSpeedMps'))
        print(f'generation {generation}/{args.generations}: score={score:.3f} progress={prog}', flush=True)
    final_score, final_info = evaluate(best_params, args.seconds, omni, sprint)
    result = {
        'score': round(float(final_score), 4),
        'parameters': [round(float(x), 8) for x in best_params],
        'gait': gait_dict(best_params),
        'seconds': float(args.seconds),
        'omnidirectional': omni,
        'sprintStraight': sprint,
        'robot': 'robot-quad.json',
        'controller': 'creep-ik',
        'controllerRevision': CONTROLLER_REVISION,
        'evaluation': final_info,
        'history': history,
        'caveat': 'MuJoCo screening on simplified dynamics; hardware uncalibrated.',
        'status': 'complete',
    }
    save_json(args.output, result)
    print(json.dumps(result, indent=2, ensure_ascii=False))


def load_policy(path):
    payload = json.loads(Path(path).read_text(encoding='utf-8'))
    params = payload.get('parameters')
    if params is None and 'gait' in payload:
        g = payload['gait']
        params = [g[n] for n in PARAM_NAMES]
    return payload, np.asarray(params, dtype=float)


def camera_for(pos, azimuth, elevation, distance):
    cam = mujoco.MjvCamera()
    cam.type = mujoco.mjtCamera.mjCAMERA_FREE
    cam.lookat[:] = [float(pos[0]), float(pos[1]), max(.08, float(pos[2]) - .03)]
    cam.azimuth = azimuth
    cam.elevation = elevation
    cam.distance = distance
    return cam


def record(args):
    _, params = load_policy(args.policy)
    sim = make_sim(params)
    speed = float(sim.gait['speedMps'])
    writer = imageio_ffmpeg.write_frames(
        args.output, (args.width, args.height), fps=args.fps,
        codec='libx264', pix_fmt_in='rgb24', pix_fmt_out='yuv420p',
        output_params=['-crf', '18', '-movflags', '+faststart'])
    writer.send(None)
    renderer = mujoco.Renderer(sim.model, width=args.width, height=args.height)
    dt_frame = 1. / args.fps
    frames = int(round(args.seconds * args.fps))
    try:
        for _ in range(frames):
            straight_walk_step(sim, speed, 0.)
            pos = sim.data.qpos[:3]
            if args.camera == 'fixed':
                cam = camera_for([0., -.42, .12], azimuth=58, elevation=-20, distance=1.55)
            else:
                cam = camera_for(pos, azimuth=42, elevation=-24, distance=1.15)
            renderer.update_scene(sim.data, camera=cam)
            writer.send(np.ascontiguousarray(renderer.render()).tobytes())
            if sim.fallen:
                break
    finally:
        writer.close()
        renderer.close()
    print(json.dumps({'video': str(Path(args.output)), 'fallen': sim.fallen}, indent=2))


def evaluate_command(args):
    _, params = load_policy(args.policy)
    omni = args.omni
    sprint = not omni and args.sprint
    score, info = evaluate(params, args.seconds, omni, sprint)
    print(json.dumps({'score': round(score, 4), 'evaluation': info}, indent=2, ensure_ascii=False))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(required=True)
    p = sub.add_parser('train')
    p.add_argument('--seconds', type=float, default=8.)
    p.add_argument('--generations', type=int, default=4)
    p.add_argument('--population', type=int, default=12)
    p.add_argument('--workers', type=int, default=6)
    p.add_argument('--seed', type=int, default=2027)
    p.add_argument('--init')
    p.add_argument('--output', default=str(ROOT / 'runs' / 'flat-quad.json'))
    p.add_argument('--omni', action='store_true', help='train at 4 headings (not sprint)')
    p.add_argument('--no-sprint', dest='sprint', action='store_false', default=True,
                   help='legacy straight eval without heading lock/yaw fix')
    p.set_defaults(func=train)
    p = sub.add_parser('record')
    p.add_argument('--policy', required=True)
    p.add_argument('--output', required=True)
    p.add_argument('--seconds', type=float, default=8.)
    p.add_argument('--fps', type=int, default=30)
    p.add_argument('--width', type=int, default=640)
    p.add_argument('--height', type=int, default=352)
    p.add_argument('--camera', choices=('fixed', 'tracking'), default='fixed')
    p.set_defaults(func=record)
    p = sub.add_parser('evaluate')
    p.add_argument('--policy', required=True)
    p.add_argument('--seconds', type=float, default=8.)
    p.add_argument('--omni', action='store_true')
    p.add_argument('--no-sprint', dest='sprint', action='store_false', default=True)
    p.set_defaults(func=evaluate_command)
    args = parser.parse_args()
    args.func(args)


if __name__ == '__main__':
    main()