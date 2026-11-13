# 纯打印机械水枪·拉栓版（零外购件、零弹簧、全 PLA）

本目录保存可直接打开的纯 3D 打印水枪项目快照：机构与 `scripts/build-water-pistol.mts`（买/剪两用版）相同——缸径 Ø20、行程 30 mm、单发约 9 ml、喷口 Ø2.2 收敛锥——但**全部零件都是 PLA 打印件，没有弹簧、没有任何软质/外购件**：不买螺丝、橡皮筋、钢珠，不用剪内胎/气球，也不用 TPU。

打一发后手动复位：捏住活塞尾部的双侧 T 型拉栓向后拉到底，活塞退回，活塞销顺带把扳机顶回待发位，再扣扳机打下一发。

## 打开模型

启动 Feudal3D 后，在项目打开入口选择本目录的 [water-pistol-print.f3d.json](water-pistol-print.f3d.json)。快照含 24 个装配节点（卡销/阀球按实例共享零件模板），生成后的几何已保存在项目中，可直接打开。

放进 `examples/<名>/` 的 `.f3d.json` 会被服务端自动扫描，出现在应用「最近项目」列表里并带「源码」标识。

## 看机构动作（装配仿真）

快照里已写好 4 条「平面铰链」配合和 1 个扳机电机，打开就能动：

- **电机模式**：顶部切到电机，选「扳机」点 ▶ 运行仿真——扳机绕枢轴销扣下、活塞连销往前推（约 -62° 推满 30 mm 行程）。四杆近似不挡超程，活塞推过满行程后自己停仿真即可；停止后零件复位。
- **移动模式**：直接拖扳机，活塞/活塞销跟着四杆走，可来回推拉看击发/复位。
- 电机面板的转角滑块（-90°~90°）可手动来回拖当慢放。

说明：真机构是「销在扳机叉槽里滑动」的曲柄滑块，Feudal3D 的铰链求解器只认纯铰链四杆，所以用「活塞绕下方 4 m 远点摆动」近似移动副——行程内活塞轨迹和直线滑动差 < 0.15 mm，演示足够准。这四条配合只影响仿真，不改几何、不影响打印。

## 外购件/软质件替代方案

| 两用版的外购/手剪件 | 本版的全 PLA 刚性方案 |
|---|---|
| 橡皮筋 ×2（活塞回位） | 取消：尾部 T 型拉栓手动后拉复位，销钉顶回扳机 |
| 活塞胶碗 + 压片 | 取消：活塞头直接做三道 Ø19.6 迷宫密封环（缸孔留 0.2 隙，玩具量级够用） |
| 出水/进水胶垫（单向阀膜片） | Ø6 打印阀球 ×2 落锥面阀座，回流/重力自动落座密封 |
| 阀盖密封垫 + U 型卡簧 | 阀盖底锥塞楔入泵体锥口，2 根长卡销压紧（可拆伺候阀腔） |
| 水箱密封垫 | 进水嘴改锥管，楔进水箱盖直孔密封 |
| 塞密封垫 | 加水口改锥孔、加水塞改锥杆，瓶塞原理楔紧 |
| M3×10 自攻螺丝 ×9 | 枞树倒扣卡销 ×8（短×2 长×6，一次压入）+ 阀球挡销 ×1（泵体侧面横插限位进水球） |
| —（新增） | 缸尾导套：内凸脊卡进枪管外圆环槽，导杆 + 限程 + 防活塞脱出 |

说明：刚性迷宫环密封不如胶碗，会有一点泄漏回吸；锥面座 + 打印球的重力单向阀是玩具级密封，斜射/倒拿时可能回流慢半拍。要极限性能还是得上胶件，这版的目标是「一台机器一卷 PLA 打出来就能玩」。

## 从参数化源码重新生成

```powershell
npm install
npm exec --package=tsx -- tsx scripts/build-water-pistol-print.mts examples/water-pistol-print/water-pistol-print.f3d.json
```

重新生成会覆盖指定模型，日常编辑请另存自己的项目。干涉抽查：

```powershell
npm exec --package=tsx -- tsx scripts/check-water-pistol-print.mts
```

`纯打印水枪-打印/` 下是每零件一份的推荐摆放 STL + `打印说明.txt`（全部 PLA；锥面/球座出模后轻磨毛刺密封更好）；`mesh/` 是装配态 OBJ。

## 源码索引

| 内容 | 路径 |
|---|---|
| 参数化CAD生成与实体检查 | [build-water-pistol-print.mts](../../scripts/build-water-pistol-print.mts) |
| 装配干涉抽查 | [check-water-pistol-print.mts](../../scripts/check-water-pistol-print.mts) |
| 四杆/电机运动学验证 | [test-pistol-hinge.mts](../../scripts/test-pistol-hinge.mts)、[test-pistol-motor.mts](../../scripts/test-pistol-motor.mts)、[test-pistol-hinge-param.mts](../../scripts/test-pistol-hinge-param.mts)（铰点参数扫描） |
| 两用版（买/剪密封件） | [build-water-pistol.mts](../../scripts/build-water-pistol.mts) |
