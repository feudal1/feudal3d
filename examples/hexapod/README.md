> 当前工况（2026-11-04）：每级高 **250 mm**，每块踏板深 **180 mm**，两块踏板前后合计 **360 mm**，水平无空隙；无立板、踏板下方镂空。以下 300 mm / 250 mm 踏面等旧记录为历史工况，不再代表当前要求。踏板厚度尚未测量，仿真暂取 20 mm；宽度沿用原模型假设。旧策略和验收结果不代表新工况通过。
>
> 新训练：`python simulation/hexapod/train_stairs.py train --method terrain --rise .25 --tread .18`。默认生成镂空踏板并保存到 `runs/250mm-open-180mm.json`；旧策略缺少 `open_risers` 字段时仍按历史实体台阶复现。`--solid-stairs` 仅供历史实验。

# 六足机器人源码与模型

本目录保存可直接打开的六足机器人项目快照，训练相关代码在同一仓库的 `simulation/hexapod/`。不依赖原作者电脑的数据目录。

## 打开模型

启动 Feudal3D 后，在项目打开入口选择本目录的 [hexapod-300mm.f3d.json](hexapod-300mm.f3d.json)。快照包含107个装配节点、31个零件模板、18个舵机位置和11项标记停购的外购研究记录。生成后的几何已经保存在项目中，可直接打开。

放进 `examples/<名>/` 的 `.f3d.json` 会被服务端自动扫描，出现在应用「最近项目」列表里并带「源码」标识，无需手动找路径。

这是结构设计快照，不是通过爬梯验收的成品。目标是每级垂直高度300毫米、外购总支出≤1000元；踏面深度未确认。当前采购方案不合格，禁止按停购清单直接下单。打印件不列入外购报价。

## 从参数化源码重新生成

在仓库根目录安装 Node.js 依赖，另安装脚本运行器 `tsx`，然后指定输出位置：

```powershell
npm install
npm exec --package=tsx -- tsx scripts/build-hexapod.mts examples/hexapod/hexapod-300mm.f3d.json
```

重新生成会覆盖指定模型，首次覆盖前保存 `.before-detail.json.bak` 备份。日常编辑请另存自己的项目，不要反复生成覆盖编辑结果。脚本的无参数默认路径为原开发机目录，复现时必须像上例一样明确传入路径。

## 源码索引

| 内容 | 路径 |
|---|---|
| 参数化CAD生成与实体检查 | [build-hexapod.mts](../../scripts/build-hexapod.mts) |
| 结构和装配说明 | [hexapod-design.md](../../scripts/hexapod-design.md) |
| 可行性与选型报告 | [hexapod-feasibility-report.md](../../scripts/hexapod-feasibility-report.md) |
| 外购数据及停购状态 | [hexapod-procurement.json](../../scripts/hexapod-procurement.json) |
| 采购数据回写工具 | [apply-hexapod-procurement.mjs](../../scripts/apply-hexapod-procurement.mjs) |
| 训练、评估、预览、录像 | [train_stairs.py](../../simulation/hexapod/train_stairs.py) |
| 训练环境与操作步骤 | [训练README](../../simulation/hexapod/README.md) |
| 旧80毫米台阶失败实验 | [trained_gait.json](../../simulation/hexapod/trained_gait.json) |

训练器使用简化胶囊体模型和假设质量，不直接读取完整CAD项目。它采用交叉熵法搜索11个步态参数，没有神经网络、PPO或真实机器人固件。训练结果不能直接下发给实体舵机，也不能证明实物扭矩、SLAM或千元预算达标。

### 2026-11-03 舵机内置布局

髋、膝的12只HTD-85H舵机由外置改为双侧板之间安装，关节轴线不变。大腿内宽由46改为72mm，上胫节内宽由32改为92mm，以错开膝部侧板；下胫节仍保留原宽，通过阶梯夹板连接。髋桥、撑块、轴承盖和线束同步避让。128个唯一实体求值通过，当前静态装配无正体积干涉，打印件最大216mm。完整运动范围、实物安装孔位和传动连接仍待验证。
