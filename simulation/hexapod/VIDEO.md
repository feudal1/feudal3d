# 视频渲染提速指南

目标：单条 rollout 视频 **5 分钟内**出片。慢的根源是逐帧渲染（旧默认
640×720×2 视角 @15fps，1200s ≈ 3.6 万次渲染 ≈ 40-60 分钟）。

## 可调参数（probe_chain.py / train_stair_morphology.py 共用）

| 参数 | 默认 | 作用 |
|---|---|---|
| `--video-fps` | 15 | 输出帧率。仿真步长 0.003s，fps 越低渲染帧越少 |
| `--video-width` / `--video-height` | 640 / 720 | **每个视角**的分辨率，像素数决定单帧渲染耗时 |
| `--video-views` | 2 | 1=仅 overview，2=overview+tracking 并排 |
| `--seconds` / `--video-seconds` | — | 录像时长；只验证前段可大幅缩短 |

## 推荐档位（实测）

- **快速验证（~4 分钟/1200s）**：`--video-fps 10 --video-width 640 --video-height 368 --video-views 2`
  → 输出 1280×368。60s 仿真+渲染实测 10.3s，1200s 外推 ~3.5min。
- **极限速度**：再加 `--video-views 1 --video-fps 5 --video-height 256` → ~1-2min。
- **高质量**：恢复默认或 `--video-fps 15 --video-width 640 --video-height 720`（~40min，仅验收用）。

注意：height 建议取 16 的倍数（368/352/256），否则 ffmpeg 会自动 resize 报 warning。

## 穿模检查配套

- `probe_chain.py --trace-out runs/x.jsonl` 记录逐帧末端位置；
- `python check_penetration.py runs/x.jsonl [t]` 输出末端球 vs 台阶板穿透深度。
- rollout info 现在自带 `max_penetration_m`；训练可用
  `--penetration-penalty <w>`（score -= w × 最大穿透深度）让 CEM 倾向不穿模落点。

## 编排器默认

`autopilot_master.py` 的 CHAIN_ENV 已设为快速档（fps10 / 640×368 / penalty 50），
每轮自动出的冠军+reach 双视频都是快速档。
