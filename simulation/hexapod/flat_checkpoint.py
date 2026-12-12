"""Train creep gait + burst navigator for random multi-checkpoint patrol."""
from __future__ import annotations

import argparse
import json
import math
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import numpy as np

from flat_walk import (
    BASELINE, HIGH, LOW, PARAM_NAMES, gait_dict, load_policy, make_sim, save_json,
)
from flat_reach import SegmentDriver
from quad_direct import CONTROLLER_REVISION

ROOT = Path(__file__).resolve().parent
NAV_NAMES = ('burstS', 'turnGate')
NAV_LOW = np.array([0.75, 0.07], dtype=float)
NAV_HIGH = np.array([1.45, 0.16], dtype=float)
NAV_BASE = np.array([1.15, 0.11], dtype=float)


def unpack_params(vec):
    vec = np.asarray(vec, dtype=float)
    gait_v = np.clip(vec[:6], LOW, HIGH)
    nav_v = np.clip(vec[6:8], NAV_LOW, NAV_HIGH)
    return gait_v, nav_v


def sample_goals(rng, count, radius, min_sep=.32):
    goals = []
    for _ in range(count * 12):
        if len(goals) >= count:
            break
        ang = rng.uniform(0, 2 * math.pi)
        rad = rng.uniform(.3, radius)
        g = (rad * math.cos(ang), rad * math.sin(ang))
        if all(math.hypot(g[0] - h[0], g[1] - h[1]) >= min_sep for h in goals):
            goals.append(g)
    while len(goals) < count:
        goals.append((float(rng.uniform(-.2, .2)), float(-rng.uniform(.35, min(radius, .9)))))
    return goals


def rollout(vec, goals, max_seconds, arrive_m, pos_gain, yaw_gain, settle=5):
    gait_v, nav_v = unpack_params(vec)
    sim = make_sim(gait_v)
    for _ in range(settle):
        sim.step(.1)
    driver = SegmentDriver(sim, arrive_m, pos_gain, yaw_gain,
                           turn_gate=float(nav_v[1]), burst_s=float(nav_v[0]))
    driver.allow_stall_advance = False
    successes = 0
    path_m = 0.
    finals = []
    fallen = False
    for gx, gy in goals:
        driver.reset()
        goal = (float(gx), float(gy))
        seg_start = sim.data.qpos[:2].copy()
        t0 = sim.time
        reached = False
        while sim.time - t0 < max_seconds and not sim.fallen:
            arrived, dist = driver.step(goal, .05)
            if arrived and dist <= arrive_m + 1e-6:
                reached = True
                successes += 1
                finals.append(float(dist))
                break
        path_m += float(np.linalg.norm(sim.data.qpos[:2] - seg_start))
        if not reached:
            finals.append(float(np.linalg.norm(np.array(goal) - sim.data.qpos[:2])))
        if sim.fallen:
            fallen = True
            break
    rate = successes / max(1, len(goals))
    score = successes * 4.0 - sum(max(0., d - arrive_m) for d in finals) * 2.2
    score += min(path_m, 5.) * .1
    if fallen:
        score -= 6.
    return float(score), {
        'successes': int(successes),
        'goals': len(goals),
        'successRate': round(rate, 3),
        'pathM': round(path_m, 3),
        'finalDistsM': [round(x, 3) for x in finals],
        'fallen': fallen,
    }


def _worker(spec):
    vec, goals, max_seconds, arrive_m, pos_gain, yaw_gain = spec
    return rollout(vec, goals, max_seconds, arrive_m, pos_gain, yaw_gain)


def train(args):
    rng = np.random.default_rng(args.seed)
    mean = np.concatenate([np.clip(np.asarray(BASELINE), LOW, HIGH), NAV_BASE])
    if args.init:
        gait = np.clip(np.asarray(load_policy(args.init)[1], dtype=float), LOW, HIGH)
        mean[:6] = gait
    scale = np.array([.11, .028, .007, .014, .04, .006, .12, .018])
    best_score = -1e9
    best_vec = mean.copy()
    history = []
    for generation in range(args.generations + 1):
        t = min(1., generation / max(1, args.generations * .65))
        episode_radius = args.radius_min + (args.radius - args.radius_min) * t
        if generation == 0:
            candidates = np.clip(np.array([mean]), np.r_[LOW, NAV_LOW], np.r_[HIGH, NAV_HIGH])
        else:
            candidates = np.clip(mean + rng.normal(0, scale, (args.population, len(mean))),
                                 np.r_[LOW, NAV_LOW], np.r_[HIGH, NAV_HIGH])
            candidates[0] = best_vec
        jobs = []
        for cand in candidates:
            for _ in range(args.episodes):
                goals = sample_goals(rng, args.checkpoints, episode_radius)
                jobs.append((cand, goals, args.max_seconds, args.arrive, args.pos_gain, args.yaw_gain))
        if args.workers > 1:
            with ProcessPoolExecutor(max_workers=args.workers) as pool:
                raw_list = list(pool.map(_worker, jobs))
        else:
            raw_list = [_worker(job) for job in jobs]
        rows = []
        for i, cand in enumerate(candidates):
            chunk = raw_list[i * args.episodes:(i + 1) * args.episodes]
            score = float(np.mean([c[0] for c in chunk]))
            rates = [c[1]['successRate'] for c in chunk]
            info = {
                'successRate': round(float(np.mean(rates)), 3),
                'meanScore': round(score, 3),
            }
            rows.append((score, cand, info))
            if score > best_score:
                best_score, best_vec = score, np.array(cand, dtype=float)
        rows.sort(reverse=True, key=lambda r: r[0])
        elite = np.array([r[1] for r in rows[:max(2, args.population // 3)]], dtype=float)
        mean = elite.mean(axis=0)
        scale = np.maximum(elite.std(axis=0) * .65, scale * .3) if len(elite) > 1 else scale * .72
        top = rows[0]
        gait_v, nav_v = unpack_params(top[1])
        history.append({
            'generation': generation,
            'score': round(top[0], 3),
            'successRate': top[2]['successRate'],
            'gait': gait_dict(gait_v),
            'burstS': round(float(nav_v[0]), 4),
            'turnGate': round(float(nav_v[1]), 4),
        })
        print(json.dumps(history[-1], ensure_ascii=False), flush=True)
    gait_v, nav_v = unpack_params(best_vec)
    holdout = sample_goals(np.random.default_rng(args.seed + 404), args.checkpoints, args.radius)
    final_score, final_info = rollout(best_vec, holdout, args.max_seconds, args.arrive,
                                      args.pos_gain, args.yaw_gain)
    result = {
        'score': round(float(final_score), 4),
        'parameters': [round(float(x), 8) for x in gait_v],
        'gait': gait_dict(gait_v),
        'navigator': {
            'burstS': round(float(nav_v[0]), 6),
            'turnGate': round(float(nav_v[1]), 6),
            'posGain': args.pos_gain,
            'yawGain': args.yaw_gain,
            'arriveM': args.arrive,
        },
        'training': {
            'checkpoints': args.checkpoints,
            'radiusM': args.radius,
            'episodesPerCandidate': args.episodes,
            'generations': args.generations,
            'population': args.population,
            'seed': args.seed,
            'history': history,
        },
        'evaluation': final_info,
        'evalGoals': holdout,
        'robot': 'robot-quad.json',
        'controller': 'creep-checkpoint-nav-v2',
        'controllerRevision': CONTROLLER_REVISION,
        'status': 'complete',
    }
    save_json(args.output, result)
    print(json.dumps({'holdout': final_info, 'navigator': result['navigator']}, indent=2, ensure_ascii=False))


def evaluate_cli(args):
    payload = json.loads(Path(args.policy).read_text(encoding='utf-8'))
    gait = np.asarray(payload['parameters'], dtype=float)
    nav = payload.get('navigator', {})
    vec = np.concatenate([
        gait,
        [float(nav.get('burstS', 1.15)), float(nav.get('turnGate', .11))],
    ])
    rng = np.random.default_rng(args.seed)
    succ = hit = 0
    for t in range(args.trials):
        goals = sample_goals(rng, args.checkpoints, args.radius)
        _, info = rollout(vec, goals, args.max_seconds, float(nav.get('arriveM', args.arrive)),
                          float(nav.get('posGain', args.pos_gain)),
                          float(nav.get('yawGain', args.yaw_gain)))
        succ += info['successes']
        hit += info['goals']
        print(json.dumps({'trial': t, **info}, ensure_ascii=False), flush=True)
    rate = succ / max(1, hit)
    print(json.dumps({'checkpointSuccessRate': round(rate, 3)}, ensure_ascii=False))


def record_random(args):
    from flat_reach import record_waypoints as rec
    rng = np.random.default_rng(args.seed)
    goals = sample_goals(rng, args.checkpoints, args.radius)
    way_s = ';'.join(f'{x:.3f},{y:.3f}' for x, y in goals)
    rec_ns = argparse.Namespace(**{**vars(args), 'waypoints': way_s, 'title': args.title or '随机检查点巡逻'})
    print(json.dumps({'goals': goals}, ensure_ascii=False), flush=True)
    rec(rec_ns)


def main():
    p = argparse.ArgumentParser(description=__doc__)
    sub = p.add_subparsers(required=True)
    t = sub.add_parser('train')
    t.add_argument('--checkpoints', type=int, default=5)
    t.add_argument('--radius', type=float, default=1.0)
    t.add_argument('--radius-min', type=float, default=.55, dest='radius_min')
    t.add_argument('--max-seconds', type=float, default=30.)
    t.add_argument('--arrive', type=float, default=.24)
    t.add_argument('--pos-gain', type=float, default=1.0)
    t.add_argument('--yaw-gain', type=float, default=2.8)
    t.add_argument('--episodes', type=int, default=3)
    t.add_argument('--generations', type=int, default=18)
    t.add_argument('--population', type=int, default=10)
    t.add_argument('--workers', type=int, default=6)
    t.add_argument('--seed', type=int, default=2406)
    t.add_argument('--init', default=str(ROOT / 'results' / 'flat-quad-locomotion-20261206.json'))
    t.add_argument('--output', default=str(ROOT / 'runs' / 'flat-quad-checkpoint-policy.json'))
    t.set_defaults(func=train)
    e = sub.add_parser('evaluate')
    e.add_argument('--policy', required=True)
    e.add_argument('--trials', type=int, default=15)
    e.add_argument('--checkpoints', type=int, default=5)
    e.add_argument('--radius', type=float, default=1.0)
    e.add_argument('--max-seconds', type=float, default=30.)
    e.add_argument('--arrive', type=float, default=.24)
    e.add_argument('--pos-gain', type=float, default=1.0)
    e.add_argument('--yaw-gain', type=float, default=2.8)
    e.add_argument('--seed', type=int, default=7)
    e.set_defaults(func=evaluate_cli)
    r = sub.add_parser('record')
    r.add_argument('--policy', required=True)
    r.add_argument('--output', required=True)
    r.add_argument('--checkpoints', type=int, default=5)
    r.add_argument('--radius', type=float, default=.8)
    r.add_argument('--seed', type=int, default=1500)
    r.add_argument('--title', default='')
    r.add_argument('--segment-seconds', type=float, default=38.)
    r.add_argument('--arrive', type=float, default=.24, dest='arrive_m')
    r.add_argument('--pos-gain', type=float, default=1.0)
    r.add_argument('--yaw-gain', type=float, default=2.8)
    r.add_argument('--fps', type=int, default=30)
    r.add_argument('--width', type=int, default=1280)
    r.add_argument('--height', type=int, default=720)
    r.set_defaults(func=record_random)
    args = p.parse_args()
    args.func(args)


if __name__ == '__main__':
    main()