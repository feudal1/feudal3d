# 纯打印机械水枪·拉栓版（零外购件、零弹簧）

本目录保存可直接打开的纯 3D 打印水枪项目快照：机构与 `scripts/build-water-pistol.mts`（买/剪两用版）相同——缸径 Ø20、行程 30 mm、单发约 9 ml、喷口 Ø2.2 收敛锥——但**全部零件都是打印件，且没有任何弹簧**：不买螺丝、橡皮筋、钢珠，也不用剪内胎/气球。

打一发后手动复位：捏住活塞尾部的双侧 T 型拉栓向后拉到底，活塞退回，活塞销顺带把扳机顶回待发位，再扣扳机打下一发。

## 打开模型

启动 Feudal3D 后，在项目打开入口选择本目录的 [water-pistol-print.f3d.json](water-pistol-print.f3d.json)。快照含 29 个装配节点（卡销按实例共享零件模板），生成后的几何已保存在项目中，可直接打开。

放进 `examples/<名>/` 的 `.f3d.json` 会被服务端自动扫描，出现在应用「最近项目」列表里并带「源码」标识。

## 外购件替代方案

| 两用版的外购/手剪件 | 本版的打印件 |
|---|---|
| 橡皮筋 ×2（活塞回位） | 取消：尾部 T 型拉栓手动后拉复位，销钉顶回扳机 |
| 内胎/气球剪的胶垫、胶碗、平垫 | TPU 95A 打印：活塞胶碗、出水/进水胶垫、阀盖/水箱/塞三处静密封垫（形状不变） |
| M3×10 自攻螺丝 ×9 | 枞树倒扣卡销 ×6（一次压入）+ 阀盖 U 型卡簧 ×2（可拆，伺候阀腔用） |
| M3 压片螺丝 | 打印密封压片 + 活塞头倒扣卡柱压配 |
| —（新增） | 缸尾导套：内凸脊卡进枪管外圆环槽，导杆 + 限程 + 防活塞脱出 |

活塞销由 x=-52 后移到 x=-70，扳机叉臂相应加长，指力与两用版相当。

## 从参数化源码重新生成

```powershell
npm install
npm exec --package=tsx -- tsx scripts/build-water-pistol-print.mts examples/water-pistol-print/water-pistol-print.f3d.json
```

重新生成会覆盖指定模型，日常编辑请另存自己的项目。干涉抽查：

```powershell
npm exec --package=tsx -- tsx scripts/check-water-pistol-print.mts
```

`纯打印水枪-打印/` 下是每零件一份的推荐摆放 STL + `打印说明.txt`（材料：结构件 PETG，卡簧必须 PETG，6 件密封件 TPU 95A）；`mesh/` 是装配态 OBJ。

## 源码索引

| 内容 | 路径 |
|---|---|
| 参数化CAD生成与实体检查 | [build-water-pistol-print.mts](../../scripts/build-water-pistol-print.mts) |
| 装配干涉抽查 | [check-water-pistol-print.mts](../../scripts/check-water-pistol-print.mts) |
| 两用版（买/剪密封件） | [build-water-pistol.mts](../../scripts/build-water-pistol.mts) |
