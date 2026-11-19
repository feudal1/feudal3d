"""Add passive anti-tip side skid rails (zero extra servos).

- xml_model gains anti_tip flag; terrain geoms get conaffinity bit 2 so the
  skid geoms (contype/conaffinity 2) contact ONLY terrain, never the swinging
  arm/leg links.
- StairEnv gets anti_tip param, threaded to xml_model.
- train_stair_morphology gets --anti-tip flag -> env_kwargs.
- autopilot_quadarm ARGS gains --anti-tip.
"""
import re
from pathlib import Path

p = Path(__file__).resolve().parent
f = p / 'train_stairs.py'
src = f.read_text(encoding='utf8')
n = 0

def sub(old, new, count=1):
    global src, n
    assert src.count(old) >= count, old[:80]
    src = src.replace(old, new, count)
    n += 1

# 1) xml_model signature: anti_tip flag
sub("ankle_feet: bool = False, foot_shape: str = 'sphere') -> str:",
    "ankle_feet: bool = False, foot_shape: str = 'sphere', anti_tip: bool = False) -> str:")

# 2) terrain geoms: add conaffinity bit 2 when anti_tip so skid bits reach them
sub('terrain = [\'<geom name="ground" type="plane" size="20 5 .1" pos="0 0 -.02" rgba=".42 .45 .43 1"/>\']',
    'terr_aff = \' conaffinity="3"\' if anti_tip else \'\'\n'
    '    terrain = [f\'<geom name="ground" type="plane" size="20 5 .1" pos="0 0 -.02" rgba=".42 .45 .43 1"{terr_aff}/>\']')
sub("f'<geom name=\"step{i}\" type=\"box\" pos=\"{x0+length/2:.4f} 0 {z-thickness/2:.4f}\" size=\"{length/2:.4f} 1.2 {thickness/2:.4f}\" rgba=\".62 .64 .61 1\"/>'",
    "f'<geom name=\"step{i}\" type=\"box\" pos=\"{x0+length/2:.4f} 0 {z-thickness/2:.4f}\" size=\"{length/2:.4f} 1.2 {thickness/2:.4f}\" rgba=\".62 .64 .61 1\"{terr_aff}/>'")

# 3) skid geometry: two splayed posts + a longitudinal rail per side.
#    Rails sit ~7 cm above the foot plane upright -> arrest roll near 15-20 deg
#    and slide along tread edges; mass hangs low so it also lowers the CG.
sub("""    if pitch_servo:""",
    """    if anti_tip:
        hx = .16*horizontal_scale
        skid = ''.join(
            f'<geom name="skid_post{s_tag}f" type="capsule" fromto="{.11*horizontal_scale:.5f} {side*.10:.5f} -.03 {.14*horizontal_scale:.5f} {side*.24:.5f} -.36" size=".013" mass=".08" contype="2" conaffinity="2" friction=".4 .02 .002" rgba=".85 .55 .15 1"/>'
            f'<geom name="skid_post{s_tag}r" type="capsule" fromto="{-.11*horizontal_scale:.5f} {side*.10:.5f} -.03 {-.14*horizontal_scale:.5f} {side*.24:.5f} -.36" size=".013" mass=".08" contype="2" conaffinity="2" friction=".4 .02 .002" rgba=".85 .55 .15 1"/>'
            f'<geom name="skid_rail{s_tag}" type="capsule" fromto="{-hx:.5f} {side*.24:.5f} -.36 {hx:.5f} {side*.24:.5f} -.36" size=".016" mass=".14" contype="2" conaffinity="2" friction=".4 .02 .002" rgba=".85 .55 .15 1"/>'
            for side, s_tag in ((1., 'l'), (-1., 'r')))
        chassis_geoms += skid
    if pitch_servo:""")

# 4) StairEnv param + store + pass to xml_model
sub("        quad_arms: bool = False, foothold_plan: bool = False,\n        arm_swing: bool = False):",
    "        quad_arms: bool = False, foothold_plan: bool = False,\n        arm_swing: bool = False, anti_tip: bool = False):")
sub("ankle_feet=self.ankle_feet, foot_shape=self.foot_shape))",
    "ankle_feet=self.ankle_feet, foot_shape=self.foot_shape, anti_tip=self.anti_tip))")
sub("        self.foot_forward = float(foot_forward)",
    "        self.anti_tip = bool(anti_tip)\n        self.foot_forward = float(foot_forward)")

f.write_text(src, encoding='utf8')
print(f'train_stairs.py: {n} patches')

# --- train_stair_morphology.py ---
f2 = p / 'train_stair_morphology.py'
src = f2.read_text(encoding='utf8')
n = 0
sub("arm_swing=args.arm_swing)", "arm_swing=args.arm_swing,\n                      anti_tip=args.anti_tip)")
sub("parser.add_argument('--arm-swing', action='store_true', help='quad_arms: swing both arms together once per cycle",
    "parser.add_argument('--anti-tip', action='store_true', help='passive side skid rails arrest roll ~15-20 deg')\n    parser.add_argument('--arm-swing', action='store_true', help='quad_arms: swing both arms together once per cycle")
f2.write_text(src, encoding='utf8')
print(f'train_stair_morphology.py: {n} patches')

# --- autopilot_quadarm.py ---
f3 = p / 'autopilot_quadarm.py'
src = f3.read_text(encoding='utf8')
sub('"--leg-count", "6", "--quad-arms", "--foothold-plan", "--arm-swing",',
    '"--leg-count", "6", "--quad-arms", "--foothold-plan", "--arm-swing", "--anti-tip",')
f3.write_text(src, encoding='utf8')
print('autopilot_quadarm.py: patched')
