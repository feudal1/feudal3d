"""Screen forward foot extensions against the current two-level stair policy."""
import json
import argparse
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import numpy as np

from train_stairs import StairEnv, result_efforts, result_travel, result_low_cap, result_pitch_limit


ROOT = Path(__file__).resolve().parent
POLICY = ROOT / "runs" / "spider-11step-two-level-sync-1611.json"
OUTPUT = ROOT / "runs" / "spider-11step-foot-forward-screen.json"


def evaluate(spec):
    policy_path, length, seconds, trial_count = spec
    policy = json.loads(Path(policy_path).read_text(encoding="utf-8"))
    env = StairEnv(
        policy["tread_m"], policy["rise_m"], policy["steps"], seconds,
        landing=policy["landing_m"], efforts=result_efforts(policy),
        travel=result_travel(policy), low_reach_cap=result_low_cap(policy),
        pitch_limit=result_pitch_limit(policy), open_risers=True,
        foot_friction=policy.get("foot_friction", 1.1),
        servo_kp=policy.get("servo_kp", 30.),
        upper_length=policy["upper_length_m"],
        lower_length=policy["lower_length_m"],
        contact_gait=policy.get("contact_gait", False),
        horizontal_scale=policy.get("horizontal_scale", 1.),
        step_levels=policy.get("step_levels", 1),
        simultaneous_levels=policy.get("simultaneous_levels", False),
        foot_forward=length,
    )
    try:
        trials = [env.rollout(np.asarray(policy["parameters"], dtype=float), terrain=True)[1]
                  for _ in range(trial_count)]
    finally:
        env.close()
    return {
        "foot_forward_m": length,
        "trials": trials,
        "mean_progress_m": round(float(np.mean([trial["progress_m"] for trial in trials])), 3),
        "max_supported_step": max(trial["max_supported_step"] for trial in trials),
        "max_feet_on_steps": max(trial["max_feet_on_steps"] for trial in trials),
        "max_force_peak_Nm": max(trial["force_peak_Nm"] for trial in trials),
        "all_not_fallen": all(not trial["fallen"] for trial in trials),
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--policy", default=str(POLICY))
    parser.add_argument("--output", default=str(OUTPUT))
    parser.add_argument("--lengths", nargs="+", type=float, default=(0., .04, .08, .12, .16))
    parser.add_argument("--seconds", type=float, default=60.)
    parser.add_argument("--trials", type=int, default=3)
    args = parser.parse_args()
    POLICY = Path(args.policy)
    OUTPUT = Path(args.output)
    with ProcessPoolExecutor(max_workers=5) as pool:
        rows = list(pool.map(evaluate, ((str(POLICY), length, args.seconds, args.trials)
                                        for length in args.lengths)))
    rows.sort(key=lambda row: (row["max_supported_step"], row["mean_progress_m"]), reverse=True)
    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    OUTPUT.write_text(json.dumps({"policy": POLICY.name, "seconds_per_trial": args.seconds,
                                  "trials_per_length": args.trials, "ranking": rows}, indent=2),
                      encoding="utf-8")
    print(json.dumps(rows, indent=2))
