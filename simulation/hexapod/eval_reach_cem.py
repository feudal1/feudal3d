"""Replicate the CEM eval path on a reach policy: does score_candidate with
training env kwargs reproduce the recorded peak_climb, or does the clean probe
get a different (lower) value? Run: python eval_reach_cem.py <reach.json>"""
import json
import sys
from pathlib import Path

import numpy as np

from train_stairs import StairEnv
from train_stair_morphology import apply_morphology, load_seed, load_warm, score_candidate

ROOT = Path(__file__).resolve().parent
RUNS = ROOT / "runs"


def main():
    policy = sys.argv[1] if len(sys.argv) > 1 else "spider-11step-chain31-r92-20261109-reach.json"
    result_path = RUNS / policy
    parent = result_path.with_name(result_path.name.replace("-reach.json", ".json"))
    result = json.loads(parent.read_text(encoding="utf-8"))
    _, mean = load_seed(result_path)
    warm_files = result.get("warm_policy") or []
    warm_x = result.get("warm_x_m") or []
    warm = [(p, m, x, sl) for (p, m, sl), x in
            zip([load_warm(RUNS / Path(f).name) for f in warm_files], warm_x)]

    env_kwargs = dict(tread=.18, rise=.25, steps=11, seconds=1200,
                      landing=.6, efforts=(6, 20, 20), travel=(1.1, 1.0),
                      low_reach_cap=.80, pitch_limit=1.5, open_risers=True,
                      leg_count=8, tread_gap=.02, counterweight_mass=.5,
                      horizontal_scale=.75, level_gate=False,
                      contact_gait=True, arm_gait=True, mass_scale=.7,
                      servo_kp=60., step_levels=2, tail_step_levels=5,
                      progress_weight=6., video_fps=15.)
    env = StairEnv(**env_kwargs)
    try:
        score, info = score_candidate(env, mean, warm=warm)
        print(json.dumps({"tag": "cem-replica", "policy": policy,
                          "score": round(score, 4),
                          "peak_climb_m": info.get("peak_climb_m"),
                          "progress_m": info.get("progress_m"),
                          "fallen": info.get("fallen"),
                          "max_supported_step": info.get("max_supported_step")}))
    finally:
        env.close()


if __name__ == "__main__":
    main()
