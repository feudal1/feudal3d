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

## CC2（Centauri Carbon 2）局域网远程打印（2026-11-14 实测全通）

用户机器其实是 **CC2**（固件 02.01.01.07，SN `F01T6Y68GFDGJCD`，LAN IP 当前实测 `192.168.1.13`（`.5`/`.15` 是旧记录/别的设备）），协议和 CC1 完全不同：**打印机自己跑 MQTT broker**，控制全走它。

**前置（屏幕操作，每次都要）**：设置 → 网络 → 开「仅局域网」（会断云端/App，打完可关回）；同页「访问码」开关旁显示密码。**每开关一次仅局域网访问码重新生成**，要重抄。屏幕另一处「设置→设备」里的 PINCODE 是给 App 配对的，**不是** MQTT 密码，别混。

**链路**：
1. 发现：UDP 52700 广播 `{"id":0,"method":7000}` → 回 `{result:{sn,ip,token_status,lan_status}}`（**不是** CC1 的 M99999:3000）
2. MQTT `mqtt://<ip>:1883`（WS 版 9001），username 恒 `elegoo`，password = 访问码
3. 注册（必须，每连接一次）：订 `elegoo/<sn>/<request_id>/register_response` + `elegoo/<sn>/<client_id>/api_response` + `elegoo/<sn>/api_status`；发 `elegoo/<sn>/api_register` `{"client_id","request_id"}` → 回 `{"error":"ok"}`。client_id 形如 `0cli`+hex（≤10 字符）；每 10s 发 `{"type":"PING"}` 到 `elegoo/<sn>/<client_id>/api_request` 保活
4. 命令：发 `elegoo/<sn>/<client_id>/api_request`，JSON-RPC 式 `{id,method,params}`，回 `api_response` 按 `id` 对
   - 1001 机器属性 / 1002 全量状态 / 1044 文件列表（`{"storage_media":"local"}`）
   - **1020 开印**：`{storage_media:"local", filename:"x.gcode", config:{printer_check:false,...}}` —— **`storage_media` 必带**，漏了报 1021 FILE_NOT_FOUND（文件明明在）；**`printer_check` 控制自动调平**：true 每次都调平约 200s（调平期间 STOP 等命令不回包），false 跳过直接用上次网格，用户要求常规关 false
   - 1021 暂停 / 1022 停止 / 1023 恢复
5. 传 gcode：`PUT http://<ip>:80/upload`，body 原始字节，头 `Content-Range: bytes 0-N-1/N` + `X-File-Name` + `X-File-MD5` + `X-Token:<访问码>` → 回 `{"error_code":0,"offset":N-1}`
6. 摄像头：`http://<ip>:8080` 任意路径 = MJPEG 流
7. 状态码：status 1=空闲 2=打印中；sub_status 1405=热床 2075=打印中 2077=打印完成 2504=已停止

**端口速查**：1883 MQTT｜9001 MQTT-WS｜80 上传/下载｜8080 摄像头｜52700 UDP 发现。云模式（`lan_status:0`）下 80/8080 可能关着，MQTT 开着但不收访问码（云配对 token 才行）——所以必须开仅局域网。

**预设别用错**：切片时 machine/process/filament 都用 **CC2 档**（`Elegoo Centauri Carbon 2 0.4 nozzle`、`0.20mm Standard @Elegoo CC2 0.4 nozzle`、`Elegoo PLA @ECC2`），CC1 的也能切但起始 gcode 不同。工作脚本在 `%TEMP%\cc2\`（probe/start-print/ls/watch.cjs，依赖 `%TEMP%\cc2\node_modules\mqtt`，正式化再挪仓库）。

**连打纪律（用户明确要求）**：多件任务**打完一件必须停**，等用户把件取走、明确说继续再开下一个——绝不在打完的打印基础上直接续打（残件还在盘上会撞喷嘴/粘新件）。watcher 完工→陪玩播报→退出；下一件用户确认后 `start-job.cjs <file>` 再开 + 重挂 watcher。
- **未取件不可开打（2026-11-22 补）**：只要用户没说件已取走，**床面一律当作还有件**，不得开任何新打印——即使用户点名「打印 X」也不等于床已清空。拿不准就先问一句，或开摄像头（`:8080` MJPEG 抓一帧）确认床是空的再传 gcode。

**打印纪律（用户明确要求）**：
- **大件发送前必须确认**：大文件/大件的 gcode 发给打印机开打之前，先把件名、预计时长、用料报给用户，等明确同意再上传开印。
- **多件合盘**：能放一盘的件合并成一个打印文件（用户不想来回跑）；合盘用 `scripts/merge-stl-plate.mts` 拼 STL 后整盘切片。
- **必须有支撑（特别重要，2026-11-22 用户明确升级）**：切片**一律**带 `--enable-support 1`——不管自判有没有悬空都开，不赌桥接、不赌自撑。免支撑只算「少出料」，不算省。
- **默认树支撑（2026-11-24 用户明确升级）**：`support_type` 一律 `tree(auto)`——骨架/高立板件实测比普通支撑省 22% 料、少 30% 层（桅杆 normal 103.8g/715层 → tree 81.1g/500层）。`elegoo-slice.mts` 已烘进预设；某件特殊要换 normal 再临时说。
- **切片器 bug 已知坑（2026-11-23）**：接近满床的大件（244×238mm / 床 256×256）`--arrange 1` + `enable_support` 直接失败不出 gcode——根因是自动排版放不下支撑区（与支撑类型无关，normal/tree/organic/snug/grid/bed-only/阈值89 全试过都崩，关支撑或关排版即正常）。**`elegoo-slice.mts` 已内建回退：arrange 1 没出 gcode 自动改 `--arrange 0` 保持 STL 原位置重切**。配套：大件 STL 用 `_dbg-partstl.mts <名> <out> center` 导出（件心对床心 128,128），不然 arrange 0 会保持原坐标压在床角。

**打印朝向选型（踩坑实测，窝体案例）**：
- **开口/大腔体必须朝上**——腔体顶面若在上方成实面，内腔顶板是整个悬空桥跨；support_on_build_plate_only 的支撑柱在腔内只能落在模型面上，规则禁掉后**切片器静默不生成支撑**，耗材/时间估算反而变少——少的料不是省了，是没撑。窝体侧放切片报 254g/6h22（比正放 270g/7h04 还「省」），实际 24% 面积（503cm²）是无支撑桥跨，顶面必垮丝。
- 选型先看悬空比再切片：
px tsx scripts/stl-overhang.mts <stl...> 统计 >45°/>60° 朝下面积占比；结合 scripts/rot-all-stl.mts（24 朝向生成）/
otate-stl.mts（单旋转）先算悬空再切候选朝向，别直接信切片时长排序。
- **装配姿态 ≠ 打印姿态（2026-11-24 转接桥踩坑，用户明确升级）**：导出切片前**必须先看件在打印床上的姿态**，主动翻转/旋转让最大平面贴床——尤其「大平板+支撑腿/柱」结构，腿朝下 = 整面板悬空全靠支撑托（转接桥 81 层/22.7g），**翻转 180° 面板贴床 → 64 层/13.5g 省 40%**。`_dbg-partstl.mts <名> <out> center flip` 第 5 参数 flip 可导出翻转版。别拿装配 z 轴直接切片。
- 窝体实测：正放（开口朝上）悬空仅 2.9%（门洞拱+螺丝孔，可自撑），为正确朝向；倒放悬空 2.3% 但浅拱顶全要撑 → 550g/14h 最亏。

## CC2 摄像头开打前自检补充（2026-11-25 实测）

- 开打前由 Devin 自己查摄像头，不让用户肉眼确认床面：先按 MQTT 注册流程连接，再发 method **1042** `{"enable":true}`；正常返回 `result.error_code:0` 和 `http://<ip>:8080/?action=stream`。
- 随后从 `http://<ip>:8080/mjpeg`（或任意 8080 路径）抓 MJPEG 第一帧，确认打印床为空、喷嘴路径无异物后才发 1020。
- **02.01.01.07 已知坑**：8080 摄像头服务可能完全停止监听，但 80/1883/9001 仍正常；1042 返回成功也不代表 8080 真在听。实测 false→true 重发不能恢复。此固件 SSH 已关闭，官方 MQTT 没有远程重启方法；先让用户点醒屏幕排除息屏停流，仍不通只能断电 30–60 秒冷启动。
- 8080 不通时不要碰运气开打；这是硬性阻塞项。

## CC2 局域网 IP 冲突/假死排查（2026-12-01 实测）

- 当时 1883/80 一会儿通一会儿 `ECONNREFUSED`，不是单纯打印机故障：用户的 **vivo 手机双 WLAN 加速**同时拿到 wlan0 `192.168.1.6` 和 wlan1 `192.168.1.13`，把打印机 IP `.13` 撞了。手机 wlan1 随机 MAC `da:db:51:a6:b3:24`，还开放 adb `:5555`；所以扫到 5555/ADB/Android 时不是打印机，别走错路。
- 分辨真假：UDP 52700 发现响应的 IP 文本会被冲突迷惑，要看二层源 MAC。用 `pktmon filter add cc2disc -t UDP -p 52700` 抓包，打印机发现包源 MAC 实测为 **`84:fc:14:e3:3a:3a`**。
- 本机临时强制走真打印机（接口名按本机是 `WLAN`）：
  `netsh interface ipv4 delete neighbors "WLAN" 192.168.1.13`
  `netsh interface ipv4 add neighbors "WLAN" 192.168.1.13 84-fc-14-e3-3a-3a`
  加完静态邻居后 80/1883/9001 立即稳定可用。
- 根治：手机进 **设置 → WLAN → 网络助理 → 双WLAN加速** 关闭/断开扩展 WLAN，或在路由器里给打印机做 DHCP 固定分配并避开其它设备。只 power-cycle 打印机不解决这个冲突。
- 本次即便 ARP 已修正、1042 返回成功，8080 仍不听；摄像头服务和 IP 冲突是两件事，仍按上一节处理。
