"""Match the MuJoCo model to the physical quadruped in
feudal3d/examples/quadruped/quadruped.f3d.json:

- leg mounts (+-0.087 fore-aft, +-0.090 lateral, +-45 deg yaw, four corners)
- thigh 110 mm horizontal + shin 220 mm near-vertical (~19 deg fwd tilt)
- chassis 140 x 150 mm, ~1.6 kg body, ~0.35 kg per leg
- stance height ~0.21 m (hip pivots at z=200 mm)
- hip joint range -76..+14 deg (real asymmetric servo travel)
- flat 54x42 mm foot pads
"""
import re
from pathlib import Path

p = Path(__file__).resolve().parent
f = p / 'train_stairs.py'
src = f.read_text(encoding='utf8')
n = 0

def sub(old, new, count=1):
    global src, n
    assert src.count(old) >= count, 'NOT FOUND: ' + old[:90]
    src = src.replace(old, new, count)
    n += 1

# --- real quad leg stations (sim frame: +x front, +y right-side) ---
sub("""EIGHT_LEGS = leg_layout(8)""",
    """# Physical quadruped (quadruped.f3d.json): mounts +-87 fore-aft / +-90
# lateral mm, 45 deg diagonal yaw, no arms.
REAL_QUAD = ((.087, -.090, -math.pi / 4, -1, 0., None, None),
             (.087, .090, math.pi / 4, 1, 0., None, None),
             (-.087, -.090, -3 * math.pi / 4, -1, 0., None, None),
             (-.087, .090, 3 * math.pi / 4, 1, 0., None, None))
EIGHT_LEGS = leg_layout(8)""")

# --- xml_model signature ---
sub("ankle_feet: bool = False, foot_shape: str = 'sphere', anti_tip: bool = False) -> str:",
    "ankle_feet: bool = False, foot_shape: str = 'sphere', anti_tip: bool = False,\n          real_quad: bool = False, body_z: float = BODY_Z) -> str:")

# --- real shin vector: ~19 deg forward of vertical (80/220 mm) ---
sub("""        leg_lower_horizontal = LOWER_HORIZONTAL * leg_lower / LOWER * horizontal_scale
        leg_lower_vertical = LOWER_VERTICAL * leg_lower / LOWER""",
    """        if real_quad:
            leg_lower_horizontal = .36 * leg_lower * horizontal_scale
            leg_lower_vertical = -.93 * leg_lower
        else:
            leg_lower_horizontal = LOWER_HORIZONTAL * leg_lower / LOWER * horizontal_scale
            leg_lower_vertical = LOWER_VERTICAL * leg_lower / LOWER""")

# --- leg geom masses scaled to the printed frame + 3 bus servos (~0.35 kg) ---
sub('''          <geom type="box" size=".024 .018 .023" mass=".07" rgba=".82 .36 .13 1"/>{arm_strut}''',
    '''          <geom type="box" size=".024 .018 .023" mass="{.04 if real_quad else .07}" rgba=".82 .36 .13 1"/>{arm_strut}''')
sub('''size=".022" mass=".18" rgba="{'.25 .31 .36 0' if arm_upper is not None else '.25 .31 .36 1'}"/>{arm_vis_upper}''',
    '''size=".022" mass="{.10 if real_quad else .18}" rgba="{'.25 .31 .36 0' if arm_upper is not None else '.25 .31 .36 1'}"/>{arm_vis_upper}''')
sub('''              <geom type="box" size=".024 .018 .023" mass=".07" rgba=".82 .36 .13 1"/>''',
    '''              <geom type="box" size=".024 .018 .023" mass="{.04 if real_quad else .07}" rgba=".82 .36 .13 1"/>''')
sub('''size=".018" mass=".23" rgba="{'.32 .38 .42 0' if arm_upper is not None else '.32 .38 .42 1'}"/>{arm_vis_lower}''',
    '''size=".018" mass="{.13 if real_quad else .23}" rgba="{'.32 .38 .42 0' if arm_upper is not None else '.32 .38 .42 1'}"/>{arm_vis_lower}''')

# --- real flat foot pad 54x42 mm (PLA, ribs) ---
sub('''            elif foot_shape == 'flat' and arm_upper is None:''',
    '''            elif real_quad and arm_upper is None:
                # Printed 54 x 42 mm sole plate with tread ribs.
                contact = (f'<geom name="{contact_name}" type="box" pos="{fx:.5f} {fy:.5f} {fz-.006:.5f}" '
                           f'size=".027 .021 .006" mass=".02" '
                           f'friction="{foot_friction:.3g} .02 .002" '
                           f'rgba="{rgba}"/>')
            elif foot_shape == 'flat' and arm_upper is None:''')

# --- hip joint range: real servo travel -76..+14 deg ---
sub('''            <joint name="leg{i}_hip_j" type="hinge" axis="0 1 0" range="{-travel[0]} {travel[0]}" damping=".55"/>''',
    '''            <joint name="leg{i}_hip_j" type="hinge" axis="0 1 0" range="{-1.326 if real_quad else -travel[0]} {.244 if real_quad else travel[0]}" damping=".55"/>''')

# --- actuator span: real hip servo covers the same asymmetric window ---
sub('''    joint_specs = [("yaw", efforts[0], .9), ("hip", efforts[1], travel[0]), ("knee", efforts[2], travel[1])]''',
    '''    if real_quad:
        joint_specs = [("yaw", efforts[0], .9), ("hip", efforts[1], (-1.326, .244)), ("knee", efforts[2], travel[1])]
    else:
        joint_specs = [("yaw", efforts[0], .9), ("hip", efforts[1], travel[0]), ("knee", efforts[2], travel[1])]''')
sub('''            actuators.append(f'<position name="leg{i}_{joint}_servo" joint="leg{i}_{joint}_j" kp="{servo_kp:.3g}" kv="2.5" ctrlrange="{-span} {span}" forcerange="{-effort} {effort}"/>')''',
    '''            span_txt = (f'{-span[1]} {span[0]}' if isinstance(span, tuple)
                        else f'{-span} {span}')
            actuators.append(f'<position name="leg{i}_{joint}_servo" joint="leg{i}_{joint}_j" kp="{servo_kp:.3g}" kv="2.5" ctrlrange="{span_txt}" forcerange="{-effort} {effort}"/>')''')

# --- real chassis 140x150 mm, ~1.6 kg incl. battery/mast/electronics ---
sub('''    chassis_geoms = (f'<geom name="chassis" type="box" size="{(.22 if len(legs_config) == 8 else .185)*horizontal_scale:.5f} .10 .035" mass="4.2" rgba=".78 .81 .83 1"/>\'''',
    '''    if real_quad:
        chassis_geoms = ('<geom name="chassis" type="box" size=".070 .075 .030" mass="1.6" rgba=".78 .81 .83 1"/>'
                         '<geom type="box" size=".040 .045 .050" pos="-.015 0 .080" mass=".10" rgba=".19 .48 .62 1"/>'
                         '<geom type="cylinder" size=".045 .025" pos="-.042 0 .150" mass=".05" rgba=".82 .36 .13 1"/>')
    else:
        chassis_geoms = (f'<geom name="chassis" type="box" size="{(.22 if len(legs_config) == 8 else .185)*horizontal_scale:.5f} .10 .035" mass="4.2" rgba=".78 .81 .83 1"/>\'''')
sub('''                     '<geom type="box" size=".03 .03 .025" pos=".04 0 .13" mass=".01" rgba=".82 .36 .13 1"/>')''',
    '''                         '<geom type="box" size=".03 .03 .025" pos=".04 0 .13" mass=".01" rgba=".82 .36 .13 1"/>')''')

# --- torso spawn height ---
sub('''<body name="torso" pos="-.25 0 {BODY_Z}">''',
    '''<body name="torso" pos="-.25 0 {body_z:.4f}">''')

f.write_text(src, encoding='utf8')
print('xml/geom patches:', n)

# --- StairEnv: real_quad flag, real leg config, body_z ---
src = f.read_text(encoding='utf8')
n = 0
sub("        arm_swing: bool = False, anti_tip: bool = False,\n        touchdown_gate: bool = False):",
    "        arm_swing: bool = False, anti_tip: bool = False,\n        touchdown_gate: bool = False, real_quad: bool = False):")
sub("        self.leg_config = leg_layout(leg_count, upper_leg_z, upper_leg_x, arm_upper_length, arm_lower_length,\n                                     quad_arms=self.quad_arms)",
    "        self.real_quad = bool(real_quad)\n        if self.real_quad:\n            leg_count = self.leg_count = 4\n            self.joints_per_leg = 3\n        self.leg_config = (REAL_QUAD if self.real_quad else\n                           leg_layout(leg_count, upper_leg_z, upper_leg_x,\n                                      arm_upper_length, arm_lower_length,\n                                      quad_arms=self.quad_arms))")
sub("anti_tip=self.anti_tip))",
    "anti_tip=self.anti_tip, real_quad=self.real_quad,\n                               body_z=(.21 if self.real_quad else BODY_Z)))")
sub("        self.initial_body_z = BODY_Z - (lower_length-LOWER)*LOWER_VERTICAL/LOWER",
    "        self.initial_body_z = (.21 if self.real_quad else BODY_Z) - (lower_length-LOWER)*LOWER_VERTICAL/LOWER")
f.write_text(src, encoding='utf8')
print('env patches:', n)

# --- morphology trainer flag + env kwargs + real efforts ---
f2 = p / 'train_stair_morphology.py'
src = f2.read_text(encoding='utf8')
n = 0
def sub2(old, new, count=1):
    global src, n
    assert src.count(old) >= count, 'NOT FOUND: ' + old[:90]
    src = src.replace(old, new, count)
    n += 1
sub2("efforts=(6, 20, 20), travel=(1.1, 1.0),",
     "efforts=(4.4, 8.3, 8.3) if args.real_quad else (6, 20, 20), travel=(1.1, 1.0),")
sub2("leg_count=6 if args.ankle_feet else args.leg_count,",
     "leg_count=(4 if args.real_quad else (6 if args.ankle_feet else args.leg_count)),")
sub2("quad_arms=args.quad_arms and not args.ankle_feet and args.leg_count == 6,",
     "quad_arms=args.quad_arms and not args.ankle_feet and args.leg_count == 6 and not args.real_quad,\n                      real_quad=args.real_quad,")
sub2("    parser.add_argument('--touchdown-gate', action='store_true', help='swing slot cannot end until its foot establishes contact')",
     "    parser.add_argument('--touchdown-gate', action='store_true', help='swing slot cannot end until its foot establishes contact')\n    parser.add_argument('--real-quad', action='store_true', help='match the physical quadruped.f3d.json geometry (4 legs, 110/220 mm limbs, 140x150 chassis)')")
# seed the real robot's low stance: body_height ~0.20
sub2("        mean[2] = max(mean[2], float(os.environ.get('HEXAPOD_QUAD_BH_MEAN', '.42')))",
     "        mean[2] = (float(os.environ.get('HEXAPOD_QUAD_BH_MEAN', '.21')) if args.real_quad\n                   else max(mean[2], float(os.environ.get('HEXAPOD_QUAD_BH_MEAN', '.42'))))")
sub2("        high[2] = max(high[2], float(os.environ.get('HEXAPOD_QUAD_BH_HIGH', '.60')))",
     "        high[2] = (float(os.environ.get('HEXAPOD_QUAD_BH_HIGH', '.30')) if args.real_quad\n                   else max(high[2], float(os.environ.get('HEXAPOD_QUAD_BH_HIGH', '.60'))))")
f2.write_text(src, encoding='utf8')
print('trainer patches:', n)
