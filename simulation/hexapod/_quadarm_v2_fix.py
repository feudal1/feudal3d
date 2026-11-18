# -*- coding: utf-8 -*-
"""Quad-arm v2 fixes: gait sees only the 4 legs; arms spawn in hand_pose;
4-view video support."""
import io

# ---------- train_stairs.py ----------
p = 'train_stairs.py'
src = open(p, encoding='utf-8').read()

# 1) gait legs / gait feet see only the four walking limbs for quad_arms
old = 'self.gait_legs = self.legs if self.arm_gait else self.legs[:6]'
new = 'self.gait_legs = self.legs[:4] if self.quad_arms else (self.legs if self.arm_gait else self.legs[:6])'
assert src.count(old) == 2, src.count(old)
src = src.replace(old, new)

old = 'self.gait_feet_ids = self.all_contact_ids if self.arm_gait else self.foot_ids'
new = ('self.gait_feet_ids = (self.foot_ids[:4] if self.quad_arms\n'
       '                               else self.all_contact_ids if self.arm_gait else self.foot_ids)')
assert src.count(old) == 1
src = src.replace(old, new)

# 2) spawn arms already in the fixed outrigger pose (all-zero joints bury
#    the hands under the floor during the settle phase)
old = '''        self.data.qpos[self.qpos] = 0
        self.data.ctrl[:] = 0
        if self.counterweight_actuator is not None:'''
new = '''        self.data.qpos[self.qpos] = 0
        self.data.ctrl[:] = 0
        if self.quad_arms:
            # Arms spawn in their fixed outrigger pose; the all-zero joint
            # pose would bury the hands under the floor during settle.
            for i in self.arm_indices:
                self.data.qpos[self.qpos[3*i:3*i+3]] = [0., *self.hand_pose]
                self.data.ctrl[3*i:3*i+3] = [0., *self.hand_pose]
        if self.counterweight_actuator is not None:'''
assert src.count(old) == 1
src = src.replace(old, new)

# 3) support potential denominator: only credit limbs count
old = 'foot_potential = sum(foot_levels)/(len(self.foot_ids)*self.steps)'
new = 'foot_potential = sum(foot_levels)/(len(self.leg_credit_ids)*self.steps)'
assert src.count(old) == 1
src = src.replace(old, new)

# 4) ---- 4-view video ----
# 4a) extra cameras in worldbody
old = '<camera name="overview" pos="-1.6 -2.6 1.5" xyaxes=".86 -.51 0 .21 .35 .91"/>'
new = (old + '<camera name="side" pos="0.6 -3.4 0.9" xyaxes="1 0 0 0 0 1"/>'
       '<camera name="front" pos="4.2 0 1.0" xyaxes="0 1 0 0 -.25 .97"/>')
assert src.count(old) == 1
src = src.replace(old, new)

# 4b) clamp views to the four available cameras
old = 'self.video_views = int(video_views)'
assert src.count(old) == 1
src = src.replace(old, 'self.video_views = min(int(video_views), 4)')

# 4c) renderer attributes
old = '        self.renderer = None\n        self.tracking_renderer = None'
new = ('        self.renderer = None\n        self.tracking_renderer = None\n'
       '        self.side_renderer = None\n        self.front_renderer = None')
assert src.count(old) == 1
src = src.replace(old, new)

# 4d) renderer creation
old = ('            self.tracking_renderer = (mujoco.Renderer(self.model, height=self.video_height, width=self.video_width)\n'
       '                                      if self.video_views > 1 else None)')
new = (old + '\n'
       '            self.side_renderer = (mujoco.Renderer(self.model, height=self.video_height, width=self.video_width)\n'
       '                                  if self.video_views > 2 else None)\n'
       '            self.front_renderer = (mujoco.Renderer(self.model, height=self.video_height, width=self.video_width)\n'
       '                                   if self.video_views > 3 else None)')
assert src.count(old) == 1
src = src.replace(old, new)

# 4e) multi-view frame composition
old = '''                self.renderer.update_scene(self.data, camera="overview")
                frame = self.renderer.render()
                from PIL import Image, ImageDraw
                image = Image.new("RGB", (self.video_width * self.video_views, self.video_height), (14, 18, 21))
                image.paste(Image.fromarray(frame), (0, 0))
                if self.tracking_renderer is not None:
                    self.tracking_renderer.update_scene(self.data, camera="tracking")
                    image.paste(Image.fromarray(self.tracking_renderer.render()), (self.video_width, 0))'''
new = '''                from PIL import Image, ImageDraw
                views = [(self.renderer, "overview")]
                if self.tracking_renderer is not None:
                    views.append((self.tracking_renderer, "tracking"))
                if self.side_renderer is not None:
                    views.append((self.side_renderer, "side"))
                if self.front_renderer is not None:
                    views.append((self.front_renderer, "front"))
                image = Image.new("RGB", (self.video_width * len(views), self.video_height), (14, 18, 21))
                for vi, (rend, cam) in enumerate(views):
                    rend.update_scene(self.data, camera=cam)
                    image.paste(Image.fromarray(rend.render()), (self.video_width * vi, 0))'''
assert src.count(old) == 1
src = src.replace(old, new)

# 4f) close renderers
old = '''            self.renderer.close()
            if self.tracking_renderer is not None:
                self.tracking_renderer.close()'''
new = '''            self.renderer.close()
            for rend in (self.tracking_renderer, self.side_renderer, self.front_renderer):
                if rend is not None:
                    rend.close()'''
assert src.count(old) == 1
src = src.replace(old, new)

open(p, 'w', encoding='utf-8', newline='').write(src)
print('train_stairs.py patched')

# ---------- terrain_gait.py ----------
p = 'terrain_gait.py'
src = open(p, encoding='utf-8').read()

# quad_arms gait now sees 4 limbs: use the quadruped follower rule
old = '''            if self.env.leg_count == 4:
                followers = (2, 3) if active in (0, 1) else (0, 1)
            elif getattr(self.env, 'quad_arms', False):
                followers = ((2, 3, 4, 5) if active in (0, 1)
                             else (0, 1, 4, 5) if active in (2, 3)
                             else (0, 1, 2, 3))
            else:'''
new = '''            if self.env.leg_count == 4 or getattr(self.env, 'quad_arms', False):
                followers = (2, 3) if active in (0, 1) else (0, 1)
            else:'''
assert src.count(old) == 1
src = src.replace(old, new)

# summit home rear-scale indices: 4-row home for quad_arms
old = 'self.home[[2, 3] if env.leg_count == 4 else [2, 5], 0] *= env.rear_home_scale'
new = ('self.home[[2, 3] if env.leg_count == 4 or getattr(env, \'quad_arms\', False)'
       ' else [2, 5], 0] *= env.rear_home_scale')
assert src.count(old) == 1
src = src.replace(old, new)

open(p, 'w', encoding='utf-8', newline='').write(src)
print('terrain_gait.py patched')

# ---------- autopilot_quadarm.py: 4-view videos ----------
p = 'autopilot_quadarm.py'
src = open(p, encoding='utf-8').read()
old = '"--video-fps", "10", "--video-width", "640", "--video-height", "368",'
new = '"--video-fps", "10", "--video-width", "640", "--video-height", "368",\n    "--video-views", "4",'
assert src.count(old) == 1
src = src.replace(old, new)
open(p, 'w', encoding='utf-8', newline='').write(src)
print('autopilot_quadarm.py patched')
print('ALL DONE')
