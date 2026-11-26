"""Live monitor stream for the realquad autopilot.

Continuously replays the newest runs/quadreal-*.json champion on the
current autopilot terrain, rendering the 4-camera tile offscreen and
writing runs/live.jpg (~10 fps) plus runs/live.json status. The
chat-proxy serves those files so the web monitor page stays live.
"""
import os, sys, time, glob, re, json
os.environ.setdefault("HEXAPOD_FOOT_PRESS", "0.001")
import numpy as np, mujoco
from pathlib import Path
from PIL import Image
from train_stairs import StairEnv, STAGE_NAMES
from train_stair_morphology import apply_morphology, load_seed

ROOT = Path(__file__).resolve().parent
RUNS = ROOT / "runs"
RISE = float(os.environ.get("QUAD_LIVE_RISE", "0.10"))
FPS = 10.
VW, VH = 480, 360


def latest_result():
    best, bn = None, -1
    for f in glob.glob(str(RUNS / "quadreal-r*.json")):
        m = re.search(r"r(\d+)\.json$", f)
        if m and int(m.group(1)) > bn:
            best, bn = f, int(m.group(1))
    return best


def write_frame(env, info):
    views = ((env.renderer, "overview"), (env.tracking_renderer, "tracking"),
             (env.side_renderer, "side"), (env.front_renderer, "front"))
    image = Image.new("RGB", (VW * 2, VH * 2), (14, 18, 21))
    for vi, (rend, cam) in enumerate(views):
        rend.update_scene(env.data, camera=cam)
        image.paste(Image.fromarray(rend.render()), (VW * (vi % 2), VH * (vi // 2)))
    image.save(RUNS / "live.jpg", quality=72)
    q = env.data.qpos
    (RUNS / "live.json").write_text(json.dumps({
        "t": round(float(env.data.time), 2),
        "x": round(float(q[env.base]), 3),
        "z": round(float(q[env.base + 2]), 3),
        "policy": info.get("policy"), "score": info.get("score"),
        "at": time.time(),
    }))


def run_once(path):
    result, cand = load_seed(path, real_quad=True)
    env = StairEnv(tread=.18, rise=RISE, steps=11, seconds=120., landing=.6,
        efforts=(4.4, 8.3, 8.3), travel=(1.1, 1.0), pitch_limit=1.5,
        open_risers=True, leg_count=4, real_quad=True, tread_gap=.02,
        counterweight_mass=.5, horizontal_scale=1.0, level_gate=False,
        contact_gait=True, mass_scale=1.0, servo_kp=60., step_levels=1,
        tail_step_levels=1, progress_weight=6., hook_feet=True,
        foothold_plan=True, touchdown_gate=True,
        upper_length=.110, lower_length=.220, start_x=-.45,
        video_width=VW, video_height=VH, video_views=4, video_fps=FPS)
    apply_morphology(env, cand[len(STAGE_NAMES):])
    # Offscreen renderers only (no window, no writer): create them directly.
    env.renderer = mujoco.Renderer(env.model, height=VH, width=VW)
    env.tracking_renderer = mujoco.Renderer(env.model, height=VH, width=VW)
    env.side_renderer = mujoco.Renderer(env.model, height=VH, width=VW)
    env.front_renderer = mujoco.Renderer(env.model, height=VH, width=VW)
    info = {"policy": Path(path).name, "score": result.get("score")}
    from terrain_gait import StagedTerrainGait
    env.model.jnt_range[:] = env.initial_joint_ranges
    env.model.actuator_ctrlrange[:] = env.initial_control_ranges
    env.contact_gait = env.configured_contact_gait
    mujoco.mj_resetData(env.model, env.data)
    env.data.qpos[env.base:env.base + 3] = [env.start_x, 0, env.initial_body_z]
    env.data.qpos[env.base + 3:env.base + 7] = [1, 0, 0, 0]
    env.data.qpos[env.qpos] = 0
    env.data.ctrl[:] = 0
    mujoco.mj_forward(env.model, env.data)
    for _ in range(round(.5 / env.model.opt.timestep)):
        mujoco.mj_step(env.model, env.data)
    gait = StagedTerrainGait(env, cand[:len(STAGE_NAMES)], env.gait_legs)
    env.step_levels = env.tail_step_levels
    step = 0
    frame_every = max(1, round(1. / FPS / env.model.opt.timestep))
    fallen = False
    try:
        while env.data.time < 120. and not fallen:
            if step % 5 == 0:
                env.data.ctrl[:12] = gait.control(env.data.time)
            mujoco.mj_step(env.model, env.data)
            if step % frame_every == 0:
                write_frame(env, info)
            q = env.data.qpos
            rot = np.empty(9)
            mujoco.mju_quat2Mat(rot, q[env.base + 3:env.base + 7])
            pitch = abs(np.arcsin(np.clip(-rot[6], -1, 1)))
            roll = abs(np.arctan2(rot[7], rot[8]))
            fallen = (q[env.base + 2] < .1 or pitch > max(.9, env.pitch_limit + .15)
                      or roll > .9)
            step += 1
    finally:
        env.close()


def main():
    while True:
        path = latest_result()
        if not path:
            time.sleep(5)
            continue
        try:
            run_once(path)
        except Exception as e:
            print("stream error:", e, flush=True)
            time.sleep(3)
        time.sleep(1)


if __name__ == "__main__":
    main()
