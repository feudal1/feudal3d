import os, json
os.environ["HEXAPOD_TRACE_EVERY"] = "30"
import numpy as np
import train_stairs
from train_stairs import StairEnv, STAGE_NAMES
from train_stair_morphology import apply_morphology, load_seed

result, cand = load_seed("runs/quadarm-r61.json")
gait = cand[:len(STAGE_NAMES)]
morph = cand[len(STAGE_NAMES):]

env = StairEnv(tread=.18, rise=.25, steps=11, seconds=1200,
               landing=.6, efforts=(6,20,20), travel=(1.1,1.0),
               low_reach_cap=.80, pitch_limit=1.5, open_risers=True,
               leg_count=6, quad_arms=True, tread_gap=.02,
               counterweight_mass=.5, horizontal_scale=.75,
               level_gate=False, contact_gait=True,
               mass_scale=.7, servo_kp=60., step_levels=2,
               tail_step_levels=5, progress_weight=6.,
               roll_penalty=2., pitch_penalty=2., air_penalty=3.,
               foothold_plan=True, arm_swing=True, anti_tip=True,
               upper_length=.30, lower_length=.55)

skid_ids = {i for i in range(env.model.ngeom)
            if 'skid' in env.model.geom(i).name}
terrain_ids = {env.model.geom('ground').id} | {env.model.geom(f'step{i}').id for i in range(11)}
skid_count = [0]
rows = []

def tr(r):
    hits = sum(1 for c in env.data.contact
               if (int(c.geom1) in skid_ids and int(c.geom2) in terrain_ids)
               or (int(c.geom2) in skid_ids and int(c.geom1) in terrain_ids))
    skid_count[0] += hits
    r['skid'] = hits
    rows.append(r)

apply_morphology(env, morph)
score, info = env.rollout(gait, terrain=True, trace=tr)
print('score', round(score, 4), {k: info.get(k) for k in
      ('peak_climb_m', 'sim_seconds', 'fallen', 'max_supported_step',
       'air_seconds', 'roll_rad', 'pitch_rad')})
print('skid-contact samples:', skid_count[0])
for r in rows[-16:]:
    print('t=%5.2f x=%+.3f z=%.3f roll=%+.2f pitch=%+.2f skid=%d air=%s' % (
        r['t'], r['x'], r['z'], r['roll'], r['pitch'], r['skid'], r['air_legs']))
