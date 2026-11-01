# 300毫米台阶流程验证记录

运行日期：2026-10-31。环境：Windows x64、Python 3.10.11、MuJoCo 3.17.0、NumPy 2.2.6；完整版本见[requirements-tested.txt](../requirements-tested.txt)。

这是源码整理时进行的小规模真实运行，用于验证训练、策略保存和无窗口评估可用，**不是成功爬梯结果**。台阶高300毫米，踏面300毫米仅为实验假设，未获用户确认。假设整机质量8.25千克，偏航限矩6牛·米、髋/膝15牛·米，未与实物校准。

## 运行命令

在仓库根目录执行：

```powershell
.venv-hexapod/Scripts/python.exe simulation/hexapod/train_stairs.py train --rise .30 --tread .30 --steps 3 --seconds 5 --generations 2 --population 8 --seed 7 --output simulation/hexapod/results/300mm-search-smoke.json
.venv-hexapod/Scripts/python.exe simulation/hexapod/train_stairs.py evaluate --policy simulation/hexapod/results/300mm-search-smoke.json --seconds 8 --trials 5 --output simulation/hexapod/results/300mm-evaluation.json
```

| 结果 | 工况及配置 | 实际表现 |
|---|---|---|
| [短搜索策略](300mm-search-smoke.json) | 3级，2代×8候选，每次5秒，seed=7 | 最佳分数-0.0105；5次复核均前进0.132米，完整通过率0 |
| [较长评估](300mm-evaluation.json) | 同一策略，每次8秒，5次 | 均前进0.137米，机身高度0.288米，未触发跌落标志；完整通过率0 |

当前水平距离筛选阈值为1.5米，以上结果显著未达到。没有触发跌落标志只表示简化异常检查未报警，不代表稳定性验收通过。五次结果相同是确定性环境所致，不是五个独立随机工况。即使未来此字段为1，也仍需验证脚掌接触、全机通过、扰动以及真实硬件能力。

另以0.3秒录制验证了MP4写入流程，视频仅保存在Git忽略的`runs/record-smoke.mp4`；该短片不属于爬梯演示或验收。实时窗口预览未做交互验收。历史`../trained_gait.json`保留原80毫米失败实验，不覆盖。

此轮同时修正固定0.75米机身高度上限，并添加参数有效性检查、运行元数据和`evaluate`命令。完整模型仍为简化几何/假设驱动，不含电机热、电池压降、SLAM或完整打印件碰撞。

## 2026-11-01：300 毫米爬梯仿真验收

策略 `runs/cla-r30-cap45-seed223.json`（runs/ 已 git 忽略，评估正本见 [300mm-acceptance-eval.json](300mm-acceptance-eval.json)）。

- 工况：rise 0.30 m、tread 0.30 m（**踏面仍为假设，未获用户确认**）、3 级、顶部平台 0.6 m；`--seconds 80` 视界下 70.0 s 完赛。
- 验收：5/5 `success=True`（六脚越过末级立板、顶部 1.02 s 持续支撑），`full_traverse_rate=1.0`、`support_success_rate=1.0`。
- 仿真假设：质量 8.25 kg、力矩 yaw 6 / hip 15 / knee 15 N·m、关节行程 hip 0.9 / knee 0.8 rad——**均为未与实物校准的原假设，本轮未放宽**。
- 控制器唯一改动：`pose_control` 低足可达帽由固定 0.40 m 参数化为 `--low-reach-cap`（本策略 0.45 m）。参数随策略 JSON 存档，评估/录像自动跟随；旧策略按默认值回退，历史结果不受影响。

### 当日阶梯与诊断摘要

| 台阶高 | 结论 | 备注 |
|---|---|---|
| 0.22 / 0.24 / 0.26 m | 通过 | 分别以 reanchor / seed37 / seed55 策略；0.26 需 48 s 视界（36.2 s 完赛） |
| 0.27 / 0.28 m | 0.28 通过 | 帽修正前 7 个标准种子全部卡第一级；修正后 seed163 策略 56 s 视界 54.9 s 完赛 |
| 0.30 m | **通过** | 见上；64 s 视界差 6 s 到顶，80 s 视界全过 |

排除法记录：hip/knee 扭矩提至 22.5 N·m 无改善；hip 行程放宽至 1.2 rad 无改善——瓶颈是低足可达帽 × 摆动峰值 × 腿包络三者挤压，帽修正后原有力矩与行程假设即够用。

### 局限（继承并重申）

确定性仿真筛选，非独立扰动试验；成功判据未验证全部脚掌接触面积与连续越障；不含电机热、电池压降、SLAM；**踏面深度未确认前不得视为用户工况的最终验收**；真机需先完成单腿负载与关节行程/扭矩实测。
