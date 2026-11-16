"""Master autopilot: keeps both tracks rolling unattended until step 11.

Chain track (8 legs + 2 hands): result -> best_reach probe -> freeze -> next CEM.
Ankle track (6 legs x 4 joints): resume best result each round, foot_forward pads.

Async state machine; survives restarts by rescanning runs/ for the latest
result JSONs and completed probe logs. CPU budget: chain 3 workers + ankle 8
workers + 1 probe = 12 cores.
"""
import json
import re
import subprocess
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent
RUNS = ROOT / "runs"
LOG = RUNS / "autopilot-master.log"
STATE = RUNS / "master-state.json"

BASE7 = {
    "spider-11step-sl2-r22-20261106.json",
    "spider-11step-warmx3-r39-20261107.json",
    "spider-11step-chain3-r41-20261107.json",
    "spider-11step-chain4b-r44-20261107.json",
    "spider-11step-chain5b-r46-20261107.json",
    "spider-11step-chain6f-r52-20261107.json",
    "spider-11step-chain7b-r54-20261107.json",
}

CHAIN_ENV = ["--step-levels", "2", "--tail-step-levels", "5",
             "--leg-count", "6",
             "--mass-scale", ".7", "--servo-kp", "60",
             "--leg-upper", ".30", "--leg-lower", ".55",
             "--arm-gait", "--contact-gait", "--no-level-gate",
             "--horizontal-scale", ".75", "--pitch-limit", "1.5",
             "--progress-weight", "6", "--seconds", "1200",
             "--generations", "8", "--population", "24",
             "--sigma-scale", "2.0", "--eval-seconds", "1200",
             "--trials", "2", "--video-seconds", "1200",
             "--video-fps", "10", "--video-width", "640",
             "--video-height", "368", "--penetration-penalty", "100",
             "--link-penetration-penalty", "300",
             "--stuck-penalty", "0.05", "--pace-penalty", "0.05",
             "--launch-penalty", "50", "--contort-penalty", "0.3",
             "--air-penalty", "1.5"]
ANKLE_ENV = ["--ankle-feet", "--step-levels", "2",
             "--mass-scale", ".7", "--servo-kp", "60",
             "--leg-upper", ".30", "--leg-lower", ".55",
             "--contact-gait", "--no-level-gate",
             "--horizontal-scale", ".75", "--pitch-limit", "1.5",
             "--progress-weight", "6", "--seconds", "1200",
             "--generations", "8", "--population", "24",
             "--sigma-scale", "2.0", "--eval-seconds", "1200",
             "--trials", "2", "--video-seconds", "1200",
             "--launch-penalty", "50", "--contort-penalty", "0.3",
             "--foot-forward", "0.03"]

# Round numbers are cumulative across restarts (cold restart resumed at r223),
# so the cap must be far above any plausible total or the chain silently
# stops ticking once round exceeds it.
MAX_CHAIN_CYCLE = 100000
MAX_ANKLE_ROUNDS = 200
TARGET_CLIMB = 2.78
# Human checkpoint: every CHECKPOINT_EVERY chain rounds, pause before
# launch_train until runs/chain-approve.json contains {"round": >=N}.
# Disabled (0): user asked for unattended runs with only the final
# completion notification. Set back to 3 to re-enable review pauses.
CHECKPOINT_EVERY = 0
APPROVE_FILE = RUNS / "chain-approve.json"
TICK = 30


NOWIN = getattr(subprocess, "CREATE_NO_WINDOW", 0)


def log(msg):
    line = f"[{time.strftime('%m-%d %H:%M:%S')}] {msg}"
    try:
        print(line, flush=True)
    except Exception:
        pass  # pythonw has no stdout
    with open(LOG, "a", encoding="utf-8") as f:
        f.write(line + "\n")


def external_train_procs():
    cmd = ("Get-CimInstance Win32_Process | "
           "Where-Object {$_.Name -match '^pythonw?\\.exe$' -and "
           "$_.CommandLine -match 'train_stair_morphology|probe_chain' "
           "-and $_.CommandLine -notmatch 'hex6x3'} | "
           "Measure-Object | Select-Object -ExpandProperty Count")
    try:
        out = subprocess.run(["powershell", "-NoProfile", "-Command", cmd],
                             capture_output=True, text=True, timeout=30,
                             creationflags=NOWIN)
        return int(out.stdout.strip() or 0)
    except Exception:
        return 0


def result_json(path):
    try:
        return json.loads(Path(path).read_text(encoding="utf-8"))
    except Exception:
        return None


def warm_pairs(result):
    pol = result.get("warm_policy") or []
    xs = result.get("warm_x_m") or []
    return [[Path(p).name, x] for p, x in zip(pol, xs)]


def launch(args, logname):
    lf = open(RUNS / logname, "w", encoding="utf-8")
    proc = subprocess.Popen(args, cwd=str(ROOT), stdout=lf,
                            stderr=subprocess.STDOUT,
                            creationflags=NOWIN)
    log(f"launched {logname} pid={proc.pid}")
    return proc, lf


def extract_reach(result, json_path):
    br = result.get("best_reach") or {}
    params = br.get("parameters")
    if not params:
        return None
    reach_path = Path(json_path).with_name(Path(json_path).stem + "-reach.json")
    if not reach_path.exists():
        reach_path.write_text(json.dumps({
            "parameters": params,
            "morphology": br.get("morphology", {}),
            "parameter_names": result.get("parameter_names", []),
            "step_levels": 3, "tail_step_levels": 5,
            "peak_climb_m": br.get("peak_climb_m"),
        }), encoding="utf-8")
    return reach_path.name


def probe_info(logname, tag):
    """Return the probe result dict for tag, or None if not done."""
    path = RUNS / logname
    if not path.exists():
        return None
    try:
        for line in path.read_bytes().decode("utf-8", "replace").splitlines():
            if f'"tag": "{tag}"' in line:
                return json.loads(line)
    except Exception:
        pass
    return None


def apply_probe_result(st, climb, prnd, contort=0., air=0., stuck=0.):
    # climb = gated_peak_x - START_X(-0.45), so peak_x = climb - 0.45.
    # Freeze only up to 0.08 m before the observed peak: the frozen segment
    # must replay cleanly through its whole range, not up to the fall point.
    last_x = max((x for _, x in st["warm"]), default=0.0)
    peak_x = climb - 0.45
    freeze_x = round(min(last_x + 0.10, peak_x - 0.08), 2)
    clean = air <= 10. and stuck <= 90.
    if (peak_x >= last_x + 0.10 and freeze_x > last_x + 0.02
            and contort <= 12. and clean):
        st["warm"].append([st["pending_reach"], freeze_x])
        log(f"froze {st['pending_reach']}@{freeze_x} "
            f"(chain now {len(st['warm'])} segments)")
    else:
        log(f"r{prnd} reach not freezable "
            f"(climb={climb:.3f}, peak_x={peak_x:.3f}, contort={contort:.1f}s, "
            f"air={air:.1f}s, stuck={stuck:.1f}s, "
            f"need peak_x>={last_x + 0.10:.2f} and freeze<peak_x-0.08, "
            f"contort<=12s, air<=10s, stuck<=90s)")
    st["pending_reach"] = None


def save_state(state):
    clean = {k: {kk: vv for kk, vv in v.items() if kk not in ("proc", "lf")}
             for k, v in state.items()}
    STATE.write_text(json.dumps(clean, indent=1), encoding="utf-8")


def latest_result(pattern):
    best, best_n = None, -1
    for p in RUNS.glob(pattern):
        if "-reach" in p.name:
            continue
        m = re.search(r"-r(\d+)-", p.name)
        if m and int(m.group(1)) > best_n:
            best, best_n = p, int(m.group(1))
    return best, best_n


def chain_tick(st):
    ph = st["phase"]
    rnd = st["round"]
    if ph == "probe":
        proc = st["proc"]
        if proc.poll() is None:
            if time.time() - st.get("probe_started", 0) > 3 * 3600:
                log(f"r{st.get('probe_rnd')}: probe timeout; killing")
                proc.kill()
            return None
        st["lf"].close()
        info = probe_info(st["probe_log"], f"r{st.get('probe_rnd')}reach")
        climb = (info or {}).get("peak_climb_m") or 0.0
        contort = (info or {}).get("contort_seconds") or 0.0
        air = (info or {}).get("air_seconds_at_peak")
        if air is None:
            air = (info or {}).get("air_seconds") or 0.0
        stuck = (info or {}).get("stuck_seconds_at_peak")
        if stuck is None:
            stuck = (info or {}).get("stuck_seconds") or 0.0
        log(f"r{st.get('probe_rnd')} reach probe climb={climb} "
            f"contort={contort:.1f}s air={air:.1f}s stuck={stuck:.1f}s")
        apply_probe_result(st, climb, st.get("probe_rnd"), contort, air, stuck)
        st["phase"] = "launch_train"
        return None
    if ph == "launch_train":
        if CHECKPOINT_EVERY > 0 and st["round"] % CHECKPOINT_EVERY == 0:
            try:
                ok = (json.loads(APPROVE_FILE.read_text(encoding="utf-8"))
                      .get("round") or 0) >= st["round"]
            except Exception:
                ok = False
            if not ok:
                if st.get("cp_logged") != st["round"]:
                    vids = sorted(RUNS.glob("*-reach.mp4"),
                                  key=lambda p: p.stat().st_mtime)
                    vid = vids[-1].name if vids else "(none)"
                    log(f"CHECKPOINT r{st['round']}: paused for human review; "
                        f"latest video runs/{vid}; approve by writing "
                        f"{{\"round\": {st['round']}}} to runs/chain-approve.json")
                    st["cp_logged"] = st["round"]
                return None
        out = f"spider-11step-chain{rnd - 61}-r{rnd}-20261109.json"
        args = [sys.executable, "-u", "train_stair_morphology.py"] + CHAIN_ENV + [
            "--workers", "8", "--output", f"runs/{out}",
            "--resume", f"runs/{st['last_result']}",
            "--seed", str(600000 + rnd)]
        if st["warm"]:
            for f, x in st["warm"]:
                args += ["--warm-policy", f"runs/{f}"]
            args += ["--warm-x"] + [str(x) for _, x in st["warm"]]
        proc, lf = launch(args, f"r{rnd}-train.log")
        st.update(proc=proc, lf=lf, out_json=out, phase="train",
                  train_started=time.time())
        return None
    if ph == "train":
        proc = st["proc"]
        if proc.poll() is None:
            if time.time() - st.get("train_started", 0) > 7 * 3600:
                log(f"r{rnd} train timeout; killing")
                proc.kill()
            return None
        st["lf"].close()
        result = result_json(RUNS / st["out_json"])
        if result is None:
            log(f"r{rnd}: no result json; retrying same round")
            st["phase"] = "launch_train"
            return None
        st["last_result"] = st["out_json"]
        st["warm"] = warm_pairs(result) or st["warm"]
        st["pending_reach"] = extract_reach(result, RUNS / st["out_json"])
        climb = (result.get("best_reach") or {}).get("peak_climb_m") or 0
        ev = (result.get("evaluation") or {}).get("success_rate") or 0
        log(f"chain r{rnd} done: score={result.get('score')} reach={climb}")
        if climb >= TARGET_CLIMB or ev > 0:
            (RUNS / "MASTER-DONE.txt").write_text(
                f"chain {st['out_json']} climb={climb} ev={ev}\n",
                encoding="utf-8")
            log("CHAIN SUCCESS; shutdown disabled, idling")
            return "done"
        st["phase"] = "launch_probe"
        st["round"] += 1
        return None
    if ph == "launch_probe":
        prnd = st["round"] - 1
        if not st["pending_reach"]:
            log(f"r{prnd}: no reach candidate; skipping probe")
            st["phase"] = "launch_train"
            return None
        args = [sys.executable, "-u", "probe_chain.py",
                "--policy", st["pending_reach"], "--seconds", "1200",
                "--step-levels", "2", "--tail-step-levels", "5",
                "--horizontal-scale", ".75", "--pitch-limit", "1.5",
                "--progress-weight", "6", "--mass-scale", ".7",
                "--servo-kp", "60", "--leg-upper", ".30",
                "--leg-lower", ".55", "--leg-count", "6",
                "--counterweight-mass", ".5",
                "--trace-out", f"runs/r{prnd}reach-trace.jsonl",
                "--tag", f"r{prnd}reach"]
        if st["warm"]:
            args += ["--warm-chain"] + [f"{f}:{x}" for f, x in st["warm"]]
        proc, lf = launch(args, f"r{prnd}reach-probe.log")
        st.update(proc=proc, lf=lf, probe_log=f"r{prnd}reach-probe.log",
                  probe_rnd=prnd, phase="probe",
                  probe_started=time.time())
        return None
    return None


def ankle_tick(st):
    ph = st["phase"]
    rnd = st["round"]
    if ph == "launch_train":
        out = f"spider-11step-ankle6x4-r{rnd}-20261109.json"
        args = [sys.executable, "-u", "train_stair_morphology.py"] + ANKLE_ENV + [
            "--workers", "8", "--resume", f"runs/{st['best_result']}",
            "--seed", str(800000 + rnd), "--output", f"runs/{out}"]
        proc, lf = launch(args, f"ankle-r{rnd}-train.log")
        st.update(proc=proc, lf=lf, out_json=out, phase="train",
                  train_started=time.time())
        return None
    if ph == "train":
        proc = st["proc"]
        if proc.poll() is None:
            if time.time() - st.get("train_started", 0) > 7 * 3600:
                log(f"ankle r{rnd} train timeout; killing")
                proc.kill()
            return None
        st["lf"].close()
        result = result_json(RUNS / st["out_json"])
        if result is None:
            log(f"ankle r{rnd}: no result json; retrying")
            st["phase"] = "launch_train"
            return None
        climb = (result.get("best_reach") or {}).get("peak_climb_m") or 0
        log(f"ankle r{rnd} done: score={result.get('score')} reach={climb}")
        st["round"] += 1
        st["phase"] = "launch_train"
        if climb > st.get("best_climb", -1):
            st["best_climb"] = climb
            st["best_result"] = st["out_json"]
        if climb >= TARGET_CLIMB:
            return "done"
        return None
    return None


def main():
    log("master autopilot start (async chain+ankle)")
    # Wait for any in-flight training/probing (from autopilots or a previous
    # master incarnation) to finish so result artifacts are on disk.
    while external_train_procs() > 0:
        time.sleep(60)

    cp, cn = latest_result("spider-11step-chain*-r*.json")
    ap, an = latest_result("spider-11step-ankle6x4-r*.json")
    if cp is None or ap is None:
        log("baseline results missing; exiting")
        return
    cres = result_json(cp)
    ares = result_json(ap)
    chain = {
        "round": cn + 1, "last_result": cp.name,
        "warm": warm_pairs(cres),
        "pending_reach": extract_reach(cres, cp),
        "phase": "launch_probe", "proc": None, "lf": None,
    }
    # Manual warm-chain injections (verified reaches that bypassed the
    # probe->freeze pipeline): runs/warm-inject.json = [[file, x], ...]
    inject_file = RUNS / "warm-inject.json"
    if inject_file.exists():
        have = {f for f, _ in chain["warm"]}
        for f, x in json.loads(inject_file.read_text(encoding="utf-8")):
            if f not in have:
                chain["warm"].append([f, x])
                log(f"warm-inject {f}@{x}")
    # Segment surgery: runs/warm-replace.json = [[file, x], ...] swaps the
    # warm segment covering threshold x for a retrained policy (same x keeps
    # chain order; used to repair stalled/penetrating mid-chain segments).
    replace_file = RUNS / "warm-replace.json"
    if replace_file.exists():
        for f, x in json.loads(replace_file.read_text(encoding="utf-8")):
            for i, (wf, wx) in enumerate(chain["warm"]):
                if abs(wx - x) < 0.02:
                    chain["warm"][i] = [f, x]
                    log(f"warm-replace @{x}: {wf} -> {f}")
                    break
            else:
                log(f"warm-replace @{x}: no warm segment at that x; skipped")
    # If the probe for this reach already ran (previous master incarnation),
    # apply its decision instead of re-probing.
    if chain["pending_reach"]:
        info = probe_info(f"r{cn}reach-probe.log", f"r{cn}reach")
        if info is not None:
            apply_probe_result(chain, info.get("peak_climb_m") or 0.0, cn,
                               info.get("contort_seconds") or 0.0,
                               info.get("air_seconds_at_peak")
                               if info.get("air_seconds_at_peak") is not None
                               else info.get("air_seconds") or 0.0,
                               info.get("stuck_seconds_at_peak")
                               if info.get("stuck_seconds_at_peak") is not None
                               else info.get("stuck_seconds") or 0.0)
            chain["phase"] = "launch_train"
            log(f"recovered r{cn} probe result climb={info.get('peak_climb_m')}")
    ankle_climb = (ares.get("best_reach") or {}).get("peak_climb_m") or 0
    best_ankle, best_climb = ap, ankle_climb
    for p in RUNS.glob("spider-11step-ankle6x4-r*.json"):
        if "-reach" in p.name:
            continue
        r = result_json(p)
        c = ((r or {}).get("best_reach") or {}).get("peak_climb_m") or 0
        if c > best_climb:
            best_ankle, best_climb = p, c
    ankle = {
        # Ankle track paused: it loses every CPU cycle to the chain line and
        # saturated the box (user couldn't launch games). Set round beyond
        # the cap so ankle_tick never fires; revert to an + 1 to resume.
        "round": MAX_ANKLE_ROUNDS + 1, "last_result": ap.name,
        "best_result": best_ankle.name, "best_climb": best_climb,
        "phase": "launch_train", "proc": None, "lf": None,
    }
    state = {"chain": chain, "ankle": ankle}
    save_state(state)
    log(f"init: chain r{cn + 1} warm={len(chain['warm'])} "
        f"pending={chain['pending_reach']} phase={chain['phase']}; "
        f"ankle r{an + 1} (best={ankle_climb})")

    chain_done = ankle_done = False
    while not (chain_done and ankle_done):
        if not chain_done and chain["round"] <= 90 + MAX_CHAIN_CYCLE:
            try:
                if chain_tick(chain) == "done":
                    chain_done = True
            except Exception as e:
                log(f"chain tick error: {e}")
                time.sleep(60)
        if not ankle_done and ankle["round"] <= MAX_ANKLE_ROUNDS:
            try:
                if ankle_tick(ankle) == "done":
                    ankle_done = True
            except Exception as e:
                log(f"ankle tick error: {e}")
                time.sleep(60)
        save_state(state)
        time.sleep(TICK)
    log("master autopilot exit")


if __name__ == "__main__":
    main()
