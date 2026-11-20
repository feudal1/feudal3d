import json
import numpy as np
from train_stairs import StairEnv
from train_stair_morphology import STAGE_NAMES

KW = dict(tread=.18, rise=.25, steps=11, seconds=12., landing=.6,
          efforts=(6, 20, 20), travel=(1.1, 1.0), low_reach_cap=.80,
          pitch_limit=1.5, open_risers=True, leg_count=6, quad_arms=True,
          tread_gap=.02, counterweight_mass=.5, horizontal_scale=.75,
          contact_gait=True, level_gate=False, mass_scale=.7, servo_kp=60.,
          step_levels=2, slope_home=False, foot_friction=1.1,
          upper_length=.30, lower_length=.55, progress_weight=6,
          tail_step_levels=5, foothold_plan=True, arm_swing=True,
          air_penalty=3., roll_penalty=2., pitch_penalty=2.,
          penetration_penalty=100, link_penetration_penalty=300,
          stuck_penalty=.05, pace_penalty=.05, launch_penalty=50,
          contort_penalty=.3, video_fps=10, video_width=640,
          video_height=368, video_views=4)

champ = json.load(open('runs/quadarm-r150.json'))
params = np.asarray(champ['parameters'], dtype=float)
m = champ['morphology']

for tag, kw in (('baseline', {}),
                ('cage', dict(anti_tip=True)),
                ('gate', dict(touchdown_gate=True)),
                ('both', dict(anti_tip=True, touchdown_gate=True))):
    env = StairEnv(**dict(KW, record_path=f'runs/gate_{tag}.mp4', **kw))
    env.set_morphology(upper_leg_z=m['arm_mount_z_m'], upper_leg_x=m['arm_mount_x_m'],
                       arm_upper_length=m['arm_upper_length_m'],
                       arm_lower_length=m['arm_lower_length_m'],
                       counterweight_x=m['counterweight_x_m'],
                       hand_pose=(m['hand_hip_rad'], m['hand_knee_rad']))
    score, info = env.rollout(params[:len(STAGE_NAMES)], terrain=True)
    print('%-8s score=%.3f climb=%.3f step=%s hands=%s fallen=%s sim=%.1fs air=%.1f' % (
        tag, score, info.get('peak_climb_m', 0), info.get('max_supported_step'),
        info.get('max_hand_contacts'), info.get('fallen'),
        info.get('sim_seconds', 0), info.get('air_seconds', 0)))
