"""Probe the warm-chain + tail-expert combo under env-flag variants (no CEM)."""
import argparse
import json
from pathlib import Path

import numpy as np

from train_stairs import StairEnv, STAGE_NAMES
from train_stair_morphology import apply_morphology, load_seed, load_warm

ROOT = Path(__file__).resolve().parent
RUNS = ROOT / "runs"

WARM_FILES = [
    "spider-11step-sl2-r22-20261106.json",
    "spider-11step-warmx3-r39-20261107.json",
    "spider-11step-chain3-r41-20261107.json",
    "spider-11step-chain4b-r44-20261107.json",
    "spider-11step-chain5b-r46-20261107.json",
    "spider-11step-chain6f-r52-20261107.json",
    "spider-11step-chain7b-r54-20261107.json",
]
WARM_X = [0.3, 0.5, 0.72, 0.75, 0.85, 0.88, 0.93]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--policy", required=True)
    ap.add_argument("--seconds", type=float, default=600.)
    ap.add_argument("--step-levels", type=int, default=2)
    ap.add_argument("--tail-step-levels", type=int, default=0)
    ap.add_argument("--horizontal-scale", type=float, default=.75)
    ap.add_argument("--pitch-limit", type=float, default=1.5)
    ap.add_argument("--progress-weight", type=float, default=4.)
    ap.add_argument("--mass-scale", type=float, default=.7)
    ap.add_argument("--servo-kp", type=float, default=60.)
    ap.add_argument("--leg-upper", type=float, default=.30)
    ap.add_argument("--leg-lower", type=float, default=.55)
    ap.add_argument("--foot-friction", type=float, default=None)
    ap.add_argument("--counterweight-mass", type=float, default=.5)
    ap.add_argument("--hand-paddle", action="store_true")
    ap.add_argument("--foot-forward", type=float, default=0.)
    ap.add_argument("--foot-shape", default="sphere", choices=["sphere", "flat", "point"])
    ap.add_argument("--tread", type=float, default=.18)
    ap.add_argument("--rise", type=float, default=.25)
    ap.add_argument("--trace-out", default=None)
    ap.add_argument("--record-out", default=None, help="write mp4 of the rollout")
    ap.add_argument("--video-fps", type=float, default=15.)
    ap.add_argument("--video-width", type=int, default=640)
    ap.add_argument("--video-height", type=int, default=720)
    ap.add_argument("--video-views", type=int, default=2, help="1 = overview only, 2 = overview+tracking")
    ap.add_argument("--tag", default="probe")
    ap.add_argument("--warm-extra", nargs="*", default=[],
                    help="extra warm segments as file.json:x_threshold")
    ap.add_argument("--warm-chain", nargs="*", default=None,
                    help="full warm chain as file.json:x_threshold specs; "
                         "replaces the built-in base7 + warm-extra")
    ap.add_argument("--ankle-feet", action="store_true",
                    help="six legs with four joints each (no hands, no warm chain)")
    ap.add_argument("--leg-count", type=int, choices=(6, 8), default=8,
                    help="leg count for non-ankle builds; 6 = six 3-joint legs, no hands")
    args = ap.parse_args()

    _, mean = load_seed(RUNS / args.policy)
    if args.warm_chain is not None:
        warm = []
        for spec in args.warm_chain:
            fname, x = spec.rsplit(":", 1)
            params, morph, step_levels = load_warm(RUNS / fname)
            warm.append((params, morph, float(x), step_levels))
    else:
        warm = [] if args.ankle_feet or args.leg_count == 6 else [
            (params, morph, x, step_levels)
            for (params, morph, step_levels), x in
            zip([load_warm(RUNS / f) for f in WARM_FILES], WARM_X)]
        for spec in args.warm_extra:
            fname, x = spec.rsplit(":", 1)
            params, morph, step_levels = load_warm(RUNS / fname)
            warm.append((params, morph, float(x), step_levels))
    segments = warm
    morphs = [s[1] for s in segments] + [mean[-7:]]
    chain = [(s[0], s[2], s[3]) for s in segments]

    env = StairEnv(args.tread, args.rise, 11, args.seconds,
                   record_path=args.record_out, landing=.6,
                   efforts=(6, 20, 20), travel=(1.1, 1.0), low_reach_cap=.80,
                   pitch_limit=args.pitch_limit, open_risers=True,
                   leg_count=6 if args.ankle_feet else args.leg_count,
                   ankle_feet=args.ankle_feet,
                   tread_gap=.02, counterweight_mass=args.counterweight_mass,
                   **({"foot_friction": args.foot_friction} if args.foot_friction is not None else {}),
                   horizontal_scale=args.horizontal_scale,
                   level_gate=False, contact_gait=True,
                   arm_gait=not args.ankle_feet and args.leg_count == 8,
                   mass_scale=args.mass_scale, servo_kp=args.servo_kp,
                   step_levels=args.step_levels,
                   tail_step_levels=args.tail_step_levels,
                   hand_paddle=args.hand_paddle,
                   foot_forward=args.foot_forward,
                   foot_shape=args.foot_shape,
                   upper_length=args.leg_upper, lower_length=args.leg_lower,
                   progress_weight=args.progress_weight,
                   video_fps=args.video_fps,
                   video_width=args.video_width, video_height=args.video_height,
                   video_views=args.video_views)
    try:
        apply_morphology(env, morphs[0])

        def handoff(index):
            apply_morphology(env, morphs[index], refresh_const=False)

        trace_fn = None
        trace_file = None
        if args.trace_out:
            trace_file = open(args.trace_out, "w", encoding="utf-8")
            trace_fn = lambda row: trace_file.write(json.dumps(row) + "\n")
        score, info = env.rollout(mean[:len(STAGE_NAMES)], terrain=True,
                                  warm=chain, handoff=handoff, trace=trace_fn)
        if trace_file:
            trace_file.close()
        print(json.dumps({"tag": args.tag, "policy": args.policy,
                          "seconds": args.seconds,
                          "step_levels": args.step_levels,
                          "score": round(score, 4), **info}, default=str))
    finally:
        env.close()


if __name__ == "__main__":
    main()
