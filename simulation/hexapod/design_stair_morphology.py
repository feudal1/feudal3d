"""Kinematic and static-support screening for spider morphologies on stairs."""
from __future__ import annotations

import itertools
import json
import math
from pathlib import Path

import mujoco
import numpy as np

from train_stairs import StairEnv
from terrain_gait import inverse_kinematics

ROOT = Path(__file__).resolve().parent


def stair_height(x, tread, rise, steps, landing):
    if x < 0 or x >= steps * tread + landing:
        return 0.
    return min(steps, int(x / tread) + 1) * rise


def convex_hull(points):
    pts = sorted(set(map(tuple, np.asarray(points)[:, :2].tolist())))
    if len(pts) < 3:
        return np.asarray(pts)

    def cross(o, a, b):
        return (a[0]-o[0])*(b[1]-o[1]) - (a[1]-o[1])*(b[0]-o[0])

    lower, upper = [], []
    for p in pts:
        while len(lower) >= 2 and cross(lower[-2], lower[-1], p) <= 1e-9:
            lower.pop()
        lower.append(p)
    for p in reversed(pts):
        while len(upper) >= 2 and cross(upper[-2], upper[-1], p) <= 1e-9:
            upper.pop()
        upper.append(p)
    return np.asarray(lower[:-1] + upper[:-1])


def support_margin(points, com=(0., 0.)):
    hull = convex_hull(points)
    if len(hull) < 3:
        return -1.
    margins = []
    for a, b in zip(hull, np.roll(hull, -1, axis=0)):
        edge = b-a
        signed = edge[0]*(com[1]-a[1]) - edge[1]*(com[0]-a[0])
        margins.append(signed / max(1e-9, np.linalg.norm(edge)))
    return float(min(margins))


def ik_reachable(target, body, pitch, leg, horizontal_scale, upper, lower, travel):
    c, s = math.cos(pitch), math.sin(pitch)
    rotation = np.array([[c, 0., s], [0., 1., 0.], [-s, 0., c]])
    point = (np.asarray(target)-np.asarray(body)) @ rotation
    ax, ay, home_yaw, _ = leg
    dx, dy = point[0]-ax, point[1]-ay
    yaw = (math.atan2(dy, dx)-home_yaw+math.pi) % (2*math.pi)-math.pi
    r, z = math.hypot(dx, dy)-.060*horizontal_scale, point[2]-.005
    l1, l2 = math.hypot(upper*horizontal_scale, .041), lower
    cosine = (r*r+z*z-l1*l1-l2*l2)/(2*l1*l2)
    if not -1. <= cosine <= 1.:
        return False
    elbow = -math.acos(cosine)
    alpha = math.atan2(z, r)-math.atan2(l2*math.sin(elbow), l1+l2*math.cos(elbow))
    phi1, phi2 = math.atan2(.041, upper*horizontal_scale), math.atan2(-.263, .147)
    hip, knee = phi1-alpha, phi2-phi1-elbow
    return abs(yaw) <= .9 and abs(hip) <= travel[0] and abs(knee) <= travel[1]


def score_morphology(horizontal_scale, upper, lower, tread=.18, rise=.25,
                     steps=11, landing=.6, travel=(1.6, 2.4), samples=90):
    env = StairEnv(tread, rise, steps, 1., landing=landing, travel=travel,
                   low_reach_cap=.55, pitch_limit=1.15, open_risers=True,
                   contact_gait=True, upper_length=upper, lower_length=lower,
                   horizontal_scale=horizontal_scale)
    try:
        env.data.qpos[env.base:env.base+3] = [-.45, 0., env.initial_body_z]
        env.data.qpos[env.base+3:env.base+7] = [1., 0., 0., 0.]
        env.data.qpos[env.qpos] = 0.
        mujoco.mj_forward(env.model, env.data)
        home = env.data.geom_xpos[env.foot_ids].copy()
        home[:, :2] -= env.data.qpos[:2]
        margins, reachable_legs = [], []
        x_start = .5*tread
        x_end = steps*tread-.5*tread
        for body_x in np.linspace(x_start, x_end, min(samples, steps)):
            level = min(steps, int(body_x/tread)+1)
            body = np.array([body_x, 0., level*rise+.30])
            pitch = math.atan2(rise, tread)
            leg_targets = []
            for i, (hx, hy, _, _) in enumerate(env.legs):
                candidates = []
                nominal_x = body_x + home[i, 0]
                for offset in (-.18, -.09, 0., .09, .18):
                    x = nominal_x + offset
                    if x < 0:
                        x = min(x, -.032)
                    elif x < steps*tread:
                        tread_index = int(x/tread)
                        x = min(max(x, tread_index*tread+.032), (tread_index+1)*tread-.032)
                    else:
                        x = min(max(x, steps*tread+.032), steps*tread+landing-.032)
                    z = stair_height(x, tread, rise, steps, landing)+.012
                    point = np.array([x, home[i, 1], z])
                    if ik_reachable(point, body, pitch, env.legs[i], horizontal_scale,
                                    upper, lower, travel):
                        candidates.append(point)
                leg_targets.append(candidates)
            reachable_legs.append(sum(bool(points) for points in leg_targets))
            best_margin = -1.
            for trio in itertools.combinations(range(6), 3):
                if not all(leg_targets[i] for i in trio):
                    continue
                for feet in itertools.product(*(leg_targets[i] for i in trio)):
                    best_margin = max(best_margin, support_margin(feet, (body_x, 0.)))
            margins.append(best_margin)
        margins = np.asarray(margins)
        reachable_legs = np.asarray(reachable_legs)
        good = margins >= .015
        return {'horizontal_scale': horizontal_scale, 'upper_length_m': upper,
                'lower_length_m': lower, 'samples': len(margins),
                'mean_reachable_legs': round(float(reachable_legs.mean()), 2),
                'poses_with_3plus_reachable_legs_rate': round(float(np.mean(reachable_legs >= 3)), 3),
                'poses_with_6_reachable_legs_rate': round(float(np.mean(reachable_legs == 6)), 3),
                'poses_with_stable_support_rate': round(float(np.mean(good)), 3),
                'worst_foot_error_m': None,
                'median_support_margin_m': round(float(np.median(margins)), 3),
                'minimum_support_margin_m': round(float(margins.min()), 3),
                'score': round(float(np.mean(good)*4 + np.mean(reachable_legs == 6)*2
                                         + np.mean(reachable_legs >= 3)), 3)}
    finally:
        env.close()


def main():
    rows = [score_morphology(*spec) for spec in itertools.product(
        (.55, .65, .75, .85, 1.0), (.175, .22, .26), (.30, .36, .42, .48))]
    rows.sort(key=lambda row: row['score'], reverse=True)
    out = ROOT/'runs/spider-11step-morphology-screen.json'
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps({'terrain': {'steps': 11, 'rise_m': .25,
        'tread_m': .18, 'landing_m': .6}, 'ranking': rows}, indent=2), encoding='utf-8')
    print(json.dumps(rows[:12], indent=2))


if __name__ == '__main__':
    main()
