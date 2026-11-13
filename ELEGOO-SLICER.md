# ElegooSlicer 命令行调用（本机实测）

ElegooSlicer = OrcaSlicer 分支（AGPLv3），**没有 REST/网络 API**，自动化只能走 CLI。
本机装在 `D:\ElegooSlicer\elegoo-slicer.exe`，用户打印机是 **Centauri Carbon**（256×256×256，默认 Cool Plate 热床：PLA 床温 35°C 属正常，不是 bug）。

## 最省事：用封装脚本

```bash
npx tsx scripts/elegoo-slice.mts <输入.stl> [输出目录] [-- 透传参数]
# 例：省料档（层高0.24 + 填充10%）
npx tsx scripts/elegoo-slice.mts part.stl out -- --sparse-infill-density 10 --layer-height 0.24
```

脚本自动处理下面全部坑位。换预设用环境变量：

```bash
$env:ELEGOO_MACHINE="Elegoo Centauri Carbon 0.4 nozzle"
$env:ELEGOO_PROCESS="0.20mm Standard @Elegoo CC 0.4 nozzle"
$env:ELEGOO_FILAMENT="Elegoo PLA @ECC"
```

输出 `out\plate_1.gcode`，尾部注释里有：
`; filament used [g]`、`; total filament used [g]`、`; estimated printing time (normal mode)`、`; filament_type`、`; curr_bed_type`。

## 直接调 CLI 的三个坑（脚本已踩平）

1. **CLI 不解析 `inherits` 链**（官方 issue #86，v1.5.x 仍在）。厂商预设全是 override-only，直接喂给 CLI 会静默拿编译默认值——材料类型、床温全错但退出码 0、G-code 头部还写着你要的预设名。必须先把继承链展开成扁平 JSON（脚本扫 `resources/profiles` 全库按 `name` 索引再合并）。
2. **参数不能含空格**。CLI 按空格切参数，`Elegoo Centauri Carbon 0.4 nozzle.json` 这种文件名直接挂。预设/STL/输出目录都要拷到无空格路径（脚本用 `%TEMP%\elegoo-slice-presets`）。
3. **GUI 子系统程序，stdout 抓不到**。PowerShell `2>&1`/`>` 重定向出来是空文件。用 `execFileSync`/subprocess 捕 stdout 或让它写日志文件；判成败看 `--outputdir` 里有没有 `plate_*.gcode`。

## CLI 核心参数（Orca 系通用）

```
elegoo-slicer.exe <输入.stl/.3mf> \
  --slice 1 \                          # 切片（0=所有盘）
  --load-settings "machine.json;process.json" \   # 分号分隔
  --load-filaments "filament.json" \
  --arrange 1 \                        # 自动排版
  --allow-newer-file \
  --outputdir <无空格目录>
# 设置覆盖：键名下划线→连字符，如 --layer-height 0.24 --sparse-infill-density 10
```

预设文件位置：`D:\ElegooSlicer\resources\profiles\Elegoo\{machine,process,filament}\<机型家族>\*.json`。
CC 家族目录是 `ECC`；机型根档 `Elegoo Centauri Carbon.json`、喷嘴档 `... 0.4 nozzle.json`（`inherits: fdm_elegoo_3dp_001_common`）。

## 还想更进一步

- 切片完直接上机：Centauri Carbon 社区文档化的 SDCP 协议——`/uploadFile/upload` HTTP 传 gcode + WebSocket `Cmd:128` 开印（GitHub 有现成 skill `elegoo-centauri-carbon-printing` 可参考）。要接的话需要打印机 IP。
- 薄壁壳体省料真相：墙厚设计值几乎不影响用量，切片按轮廓圈数算。实测 170×160×165 窝体：0.2mm/15% → 314g/7h17m；0.24mm/10% → 307g/5h56m。**时间杠杆是层高，不是壁厚**。
