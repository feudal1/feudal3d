# Hexapod stair simulation

The MuJoCo model follows the Feudal3D hexapod layout: six CAD hip anchors and
heading angles, a 370 x 200 mm central chassis, 175 mm upper links, and 302 mm
lower links. The CAD's forward (-Y) direction is rotated to world +X to keep
the stair run visible. It uses three position-controlled joints per leg (18
actuators), contact feet, and a configurable box staircase. Link solids are
capsule approximations; the passive mid-shin splice plates do not add joints.

The default 0.30 m value is stair tread depth. Stair rise is a separate value
and defaults to 0.12 m because the initial request did not specify it. Model
dimensions, servo torque, wiring, and collision geometry still need comparison
with the selected hardware and the printable CAD before physical use.

Run with Python 3.10+, `mujoco`, `imageio-ffmpeg`, and Pillow installed:

```powershell
python simulation/hexapod/train_stairs.py train --tread .30 --rise .12 --steps 3
python simulation/hexapod/train_stairs.py view --policy simulation/hexapod/trained_gait.json
python simulation/hexapod/train_stairs.py record --policy simulation/hexapod/trained_gait.json --output stair-climb-demo.mp4
```

Training uses a seeded cross-entropy search over six leg phases and five gait
parameters. It writes the best policy and five repeated trials to
`trained_gait.json`. The viewer opens a live MuJoCo window. Rise, tread, steps,
simulation duration, population, and generations can be changed on the command
line. The `record` command writes an MP4 rollout. This simulation is for gait
exploration; it does not certify real stair climbing, load capacity, servo
torque, or SLAM performance.
