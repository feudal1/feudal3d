> 当前工况（2026-11-04）：每级高 **250 mm**，每块踏板深 **180 mm**，两块踏板前后合计 **360 mm**，水平无空隙；无立板、踏板下方镂空。以下 300 mm / 250 mm 踏面等旧记录为历史工况，不再代表当前要求。踏板厚度尚未测量，仿真暂取 20 mm；宽度沿用原模型假设。旧策略和验收结果不代表新工况通过。
>
> **训练进展（2026-11-04 晚，课程式搜索）**：从零直接在 250 mm 镂空楼梯上做 CEM（3 种子 ×40 代）全部卡在第一级（前进 0.28–0.34 m）；放宽机身俯仰钳位（`--pitch-limit 1.05`，坡度 25/18≈54° 需要的抬头角超出默认 0.72 rad≈41°）单独使用也无突破。有效路径是**课程式爬坡**：rise 0.15（爬到 0.85 m、6 足全上台阶）→ 0.20（0.68 m）→ 0.235（0.49 m）→ 0.245（0.49 m）→ 0.25，配合 `--low-reach-cap .50`（默认 0.40 会钳住机身高度）、`--landing .6` 顶部平台（镂空工况下没有平台时"六足全部站上顶"的判定窗口只有 10 cm，六足自然前后跨度 0.236 m，几乎不可能满足；历史上 300 mm 通过记录也依赖 landing 0.6）。最优策略 `results/250mm-open-180mm-policy-20261104.json`（种子 1320，50 s 回合训练）可稳定爬上 **2/3 级**：最大前进 0.705 m / 需 1.14 m，3+ 足支撑第 2 级，6 足上过台阶，机身抬到 0.656 m；60 s 独立评估终态 0.481 m，**未完整通过**（full_traverse_rate=0）。接触探针显示躯干与踏板全程无接触——平台期不是机身楔死，是"机身拖上第三级平台"这一个动作的力/步态极限。逐代续训增益已到 ~1 cm/轮的平台。后续可试：提高爬升段搜索的探索噪声重新在 0.25 采样、控制器允许前对足同步摆动、或接受 25/18 镂空为当前参数化爬行步态的能力边界。训练记录都在 `runs/curriculum-*` 与 `runs/250mm-*`（含失败分支），`pitch_limit_rad` 已随策略持久化（此前缺失会导致评估静默回退 0.72）。
>
> **改模型对照（2026-11-05，均从种子 1320 策略续训 48 代 × 50 s，含 μ1.5 橡胶足垫捆绑）**：髋/膝力矩 15→20→25 N·m、整机 `--mass-scale .9`、脚底摩擦 `--foot-friction 1.5`、伺服刚度 `--servo-kp 60/90`——**全部停在 0.65–0.70 m 平台，无一突破**（kp 增大反而略降）。结论：力学类参数（力矩上限、质量、伺服刚度、摩擦）都不是最后一级的瓶颈；接触探针已排除躯干楔死。瓶颈锁定在**几何/控制器**：54° 斜线上前-后足跨距逼近腿伸展极限（l1+l2≈0.481 m），且摆脚目标被钳到 `start+tread`（单摆 18 cm）、落点钳到踏板边缘内 3.9 cm。`foot_friction`/`servo_kp` 已随策略持久化；`evaluate`/`record` 修复了 `pitch_limit_rad`、`mass_scale` 指纹回读缺失（此前会静默回退默认值）。下一步改模型方向：**钩形足端**（勾住 2 cm 踏板前缘下拉，需同步放宽落点边缘钳位）或**腿节加长**（UPPER/LOWER 与 IK 内 l1/l2 字面量需同步改）——两者都改机器人本体。
>
> **钩形足端第一轮（2026-11-05）**：`--hook-feet` 给 6 足各加一个 toe 球 geom（足前下方 26/-40 mm、r12 mm），摆脚目标抬到 40 mm（站爪尖）、落点允许到板边 12 mm（爪悬出板边）、支撑判定按腿合并爪/球接触且爪挂板侧/板底不算登顶支撑。三路 48 代 × 50 s：s1320 续训 0.534 m、全新种子 0.427 m（全新路历史最好）、r20 爬坡盆地迁移 0.503 m——**均未超过无钩 0.705 m，未破墙**。球形 toe 勾不住 2 cm 板棱（接触法向滑动，"勾住下拉"没有成立），更接近"爪尖站立+略高站姿"。`hook_feet` 已随策略持久化。下一步若继续：toe 改成盒/胶囊卷钩（真正卡棱的几何）或带钩做完整课程 r15→r25（~1 h 计算）；或转向腿节加长。
>
> 新训练：`python simulation/hexapod/train_stairs.py train --method terrain --rise .25 --tread .18`。默认生成镂空踏板并保存到 `runs/250mm-open-180mm.json`；旧策略缺少 `open_risers` 字段时仍按历史实体台阶复现。`--solid-stairs` 仅供历史实验。

# 六足机器人台阶仿真与训练

## 2026-11-03：与 FeudalWorld 共用的移动控制

新增 `robot.json`（CAD 轴心、18 路配置及未校准标记）、`locomotion.py`（接触动力学、逆运动学、限速/限矩/延迟、慢爬训练/独立评估、JSONL 状态桥）、`deployment.py`（仅离线校准目标检查，无硬件写入）。游戏通过这些物理状态驱动详细 CAD，不再使用整体抬腿动画。`test_locomotion.py` 验证解析运动学与 MuJoCo 一致、无驱动不能平移、停步和转向以及校准拦截。

硬件仍为 HTD-45H×6、HTD-85H×12、幻尔控制板，用户确认尚未实测。现质量/惯量、3.5/6.5/6.5 N·m 力矩上限、速度/增益/延迟是仿真假设；不是实测连续能力。`calibrated=false`，输出不标为实机可用。

```powershell
.venv-hexapod/Scripts/python.exe simulation/hexapod/locomotion.py train --seconds 8 --generations 4 --population 10 --trials 8 --seed 17 --output simulation/hexapod/runs/my-flat-policy.json
.venv-hexapod/Scripts/python.exe simulation/hexapod/locomotion.py evaluate --policy simulation/hexapod/runs/my-flat-policy.json --seconds 20 --trials 12 --seed 731 --output simulation/hexapod/runs/my-flat-evaluation.json
.venv-hexapod/Scripts/python.exe -m unittest discover -s simulation/hexapod -p test_locomotion.py -v
```

`results/flat-locomotion-2026-11-03.json` 保存本轮平地训练，`flat-locomotion-independent-2026-11-03.json` 保存独立评估，原有爬梯实验不覆盖。算法是 CEM 参数搜索，非 PPO；平地成功不能证明 300mm 爬梯。模型/控制器指纹改变后必须重训。游戏只自动选取指纹一致、短评估通过率≥80%的此份平地策略作为仿真预览；此门槛不是实机标准。

部署前须实测连杆质量/重心、关节ID/零位/方向/限位、连续负载与温升、速度/延迟/回差/供电压降，再重训与单腿/整机验收。幻尔驱动协议、实机反馈和看门狗还没有实现。完整游戏接入说明在相邻 `ts-assistant/docs/hexapod-locomotion.md`。


完整CAD模型与生成源码见[六足机器人入口](../../examples/hexapod/README.md)。本目录提供MuJoCo模型、步态搜索、无窗口评估、预览和视频录制。

## 安装与复现

在仓库根目录使用Python 3.10+创建独立环境：

```powershell
python -m venv .venv-hexapod
.venv-hexapod/Scripts/python.exe -m pip install -r simulation/hexapod/requirements.txt
.venv-hexapod/Scripts/python.exe simulation/hexapod/train_stairs.py --help
```

Linux/macOS将`.venv-hexapod/Scripts/python.exe`替换为`.venv-hexapod/bin/python`。训练和评估无需窗口；预览及录像需要可用的图形/OpenGL环境。

用户要求每级垂直高度300毫米，但踏面尚未确认。下列`--tread .30`只是实验假设，不能当作需求确认。必须明确传入`--rise .30`，因为脚本保留了历史默认高度0.12米。

### 训练和评估

```powershell
.venv-hexapod/Scripts/python.exe simulation/hexapod/train_stairs.py train --rise .30 --tread .30 --steps 3 --seconds 5 --generations 2 --population 8 --seed 7 --output simulation/hexapod/runs/300mm-smoke.json
.venv-hexapod/Scripts/python.exe simulation/hexapod/train_stairs.py evaluate --policy simulation/hexapod/runs/300mm-smoke.json --seconds 8 --trials 5 --output simulation/hexapod/runs/300mm-evaluation.json
```

该配置只检查流程。进一步搜索可增加代数、候选数及单次时长，例如20代、40候选、12秒，但不承诺训练成功。始终指定`--output`，不指定会覆盖默认`trained_gait.json`历史结果。

复核旧实验，或将旧策略放到300毫米工况评估：

```powershell
.venv-hexapod/Scripts/python.exe simulation/hexapod/train_stairs.py evaluate --policy simulation/hexapod/trained_gait.json --seconds 8 --trials 5
.venv-hexapod/Scripts/python.exe simulation/hexapod/train_stairs.py evaluate --policy simulation/hexapod/trained_gait.json --rise .30 --tread .30 --steps 3 --seconds 8 --trials 5 --output simulation/hexapod/runs/old-policy-at-300mm.json
```

`evaluate`只读取策略，不训练、不修改策略。输出记录实际评估工况；覆盖台阶参数后不能把该工况说成原策略的训练条件。

### 预览和录像

```powershell
.venv-hexapod/Scripts/python.exe simulation/hexapod/train_stairs.py view --policy simulation/hexapod/runs/300mm-smoke.json --seconds 8
.venv-hexapod/Scripts/python.exe simulation/hexapod/train_stairs.py record --policy simulation/hexapod/runs/300mm-smoke.json --seconds 8 --output simulation/hexapod/runs/300mm-demo.mp4
```

录制包含固定与跟随两个视角、台阶尺寸和前进距离。虚拟环境、Python缓存、`runs/`及默认录像已Git忽略。

### 结果与局限

| 文件 | 用途 |
|---|---|
| `requirements.txt` | 支持的依赖范围 |
| `requirements-tested.txt` | 本轮实测环境版本，可用于同版本复现 |
| `trained_gait.json` | 原样保留的80毫米台阶失败实验 |
| `results/300mm-search-smoke.json` | 300毫米高、假设300毫米踏面的短搜索 |
| `results/300mm-evaluation.json` | 对新策略进行较长时间评估 |
| `results/README.md` | 参数、结论及结果解释 |

算法是交叉熵法搜索11个步态参数，没有神经网络、PPO或额外权重文件。新训练JSON记录种子、搜索参数、软件版本、质量和执行器假设。`full_traverse_rate`只按水平距离与跌落标志统计，尚未验证所有脚掌越过台阶及有效支撑。重复运行是确定性的，不是独立扰动成功率试验。

本轮将固定0.75米高度上限改为`steps × rise + 0.75米`：三阶300毫米楼梯总高0.9米，旧上限会错误终止高位运动。新上限仍仅为全局异常检查，不是完善的局部防跌判据。旧结果不回写，新测试不冒充已实现爬梯。

仿真质量约8.25千克、偏航6牛·米、髋/膝15牛·米为假设，不是实物参数；尚无电机热、电池压降、传动回差、完整打印件碰撞或SLAM模型。策略不能直接下发实体机器人。

## 历史实验与模型说明

Updated requirement (2026-10-31): the user confirmed **0.30 m vertical rise per
step**, with purchased parts and shipping capped at CNY 1,000. Tread depth has
not been confirmed. The existing policy is an older 0.08 m rise / 0.30 m tread
experiment with full_traverse_rate = 0.0. Neither that policy nor the legacy
0.12 m training default demonstrates the requested 0.30 m climb. Do not present
the low-cost flat-ground proposal as meeting this requirement. See
`../../scripts/hexapod-stairs-300mm-budget.md`. Defaults and saved policy are
retained as historical experiments, not silently relabelled as successful tests.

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
