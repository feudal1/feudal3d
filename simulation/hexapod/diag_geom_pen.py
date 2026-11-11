"""Replay a probe rollout and scan ALL geom pairs for stair penetration.

Reproduces probe_chain's env+warm chain, wraps env.top_supports (called every
10 sim steps) to run mujoco.mj_geomDistance between every robot geom and every
step geom inside a time window. Reports worst penetrations by geom name.
"""
import argparse
import json
import sys
from pathlib import Path

import mujoco
import numpy as np

from train_stairs import StairEnv, STAGE_NAMES
from train_stair_morphology import apply_morphology, load_seed, load_warm

ROOT = Path(__file__).resolve().parent
RUNS = ROOT / "runs"


def geom_name(model, gid):
    return mujoco.mj_id2name(model, mujoco.mjtObj.mjOBJ_GEOM, gid) or f"geom{gid}"


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--policy", required=True)
    ap.add_argument("--seconds", type=float, default=260.)
    ap.add_argument("--t0", type=float, default=140.)
    ap.add_argument("--t1", type=float, default=230.)
    ap.add_argument("--step-levels", type=int, default=2)
    ap.add_argument("--tail-step-levels", type=int, default=5)
    ap.add_argument("--horizontal-scale", type=float, default=.75)
    ap.add_argument("--pitch-limit", type=float, default=1.5)
    ap.add_argument("--progress-weight", type=float, default=6.)
    ap.add_argument("--mass-scale", type=float, default=.7)
    ap.add_argument("--servo-kp", type=float, default=60.)
    ap.add_argument("--leg-upper", type=float, default=.30)
    ap.add_argument("--leg-lower", type=float, default=.55)
    ap.add_argument("--counterweight-mass", type=float, default=.5)
    ap.add_argument("--result-json", default=None,
                    help="result json providing warm_policy+warm_x_m")
    args = ap.parse_args()

    _, mean = load_seed(RUNS / args.policy)
    warm = []
    morphs = []
    if args.result_json:
        res = json.loads((RUNS / args.result_json).read_text(encoding="utf-8"))
        for p, x in zip(res.get("warm_policy") or [], res.get("warm_x_m") or []):
            params, morph, step_levels = load_warm(RUNS / Path(p).name)
            warm.append((params, morph, float(x), step_levels))
            morphs.append(morph)
    morphs.append(mean[-7:])
    chain = [(s[0], s[2], s[3]) for s in warm]

    env = StairEnv(.18, .25, 11, args.seconds,
                   landing=.6, efforts=(6, 20, 20), travel=(1.1, 1.0),
                   low_reach_cap=.80, pitch_limit=args.pitch_limit,
                   open_risers=True, leg_count=8, ankle_feet=False,
                   tread_gap=.02, counterweight_mass=args.counterweight_mass,
                   horizontal_scale=args.horizontal_scale,
                   level_gate=False, contact_gait=True, arm_gait=True,
                   mass_scale=args.mass_scale, servo_kp=args.servo_kp,
                   step_levels=args.step_levels,
                   tail_step_levels=args.tail_step_levels,
                   upper_length=args.leg_upper, lower_length=args.leg_lower,
                   progress_weight=args.progress_weight)
    try:
        apply_morphology(env, morphs[0])

        def handoff(index):
            apply_morphology(env, morphs[index], refresh_const=False)

        model, data = env.model, env.data
        robot_geoms = [g for g in range(model.ngeom)
                       if not geom_name(model, g).startswith(("step", "ground"))]
        stair_geoms = [g for g in range(model.ngeom)
                       if geom_name(model, g).startswith("step")]
        fromto = np.zeros(6)
        events = []
        worst = {}

        orig = env.top_supports

        def scan():
            t = float(data.time)
            if not (args.t0 <= t <= args.t1):
                return
            for rg in robot_geoms:
                for sg in stair_geoms:
                    d = mujoco.mj_geomDistance(model, data, rg, sg, 1.0, fromto)
                    if d < 0.0:
                        rn = geom_name(model, rg)
                        sn = geom_name(model, sg)
                        pos = data.geom_xpos[rg]
                        events.append((t, -d, rn, sn,
                                       float(pos[0]), float(pos[1]), float(pos[2])))
                        key = rn
                        if key not in worst or -d > worst[key][0]:
                            worst[key] = (-d, t, sn)

        def wrapped():
            res = orig()
            scan()
            return res

        env.top_supports = wrapped
        score, info = env.rollout(mean[:len(STAGE_NAMES)], terrain=True,
                                  warm=chain, handoff=handoff)
        print(json.dumps({"score": round(score, 4),
                          "peak_climb": info.get("peak_climb_m"),
                          "fallen": info.get("fallen"),
                          "sim_seconds": info.get("sim_seconds")}))
        events.sort(key=lambda e: -e[1])
        print(f"=== {len(events)} penetration samples in [{args.t0},{args.t1}]s ===")
        for e in events[:25]:
            print(f"t={e[0]:7.1f} pen={e[1]*1000:6.1f}mm {e[2]} vs {e[3]} "
                  f"pos=({e[4]:.3f},{e[5]:.3f},{e[6]:.3f})")
        print("=== worst per geom ===")
        for k, v in sorted(worst.items(), key=lambda kv: -kv[1][0]):
            print(f"{k}: {v[0]*1000:.1f}mm @t={v[1]:.1f} vs {v[2]}")
    finally:
        env.close()


if __name__ == "__main__":
    main()
