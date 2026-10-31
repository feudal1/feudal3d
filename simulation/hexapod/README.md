# Hexapod stair simulation

This MuJoCo prototype models the concept as a free 4.2 kg chassis, six legs,
three position-controlled joints per leg (18 actuators), contact feet, and a
configurable box staircase. The passive mid-shin splice plates in the CAD
assembly do not add joints.

The default 0.30 m value is stair tread depth. Stair rise is a separate value
and defaults to 0.12 m because the initial request did not specify it. Model
dimensions, servo torque, wiring, and collision geometry still need comparison
with the selected hardware and the printable CAD before physical use.

Run with Python 3.10+ and `mujoco` installed:

```powershell
python simulation/hexapod/train_stairs.py train --tread .30 --rise .12 --steps 3
python simulation/hexapod/train_stairs.py view --policy simulation/hexapod/trained_gait.json
```

Training uses a seeded cross-entropy search over six leg phases and five gait
parameters. It writes the best policy and five repeated trials to
`trained_gait.json`. The viewer opens a live MuJoCo window. Rise, tread, steps,
simulation duration, population, and generations can be changed on the command
line. This simulation is for gait exploration; it does not certify real stair
climbing, load capacity, servo torque, or SLAM performance.
