# Feudal3D

独立仓库，路径与 `ts-assistant` 同级（`code/feudal3d`），是 code 主仓库的子模块。

- 启动：`start-dev.bat` 或 `npm run dev`。页面 5183，接口 8794。不要占用工作助手的 5173 / 8787。
- 源码在 `src/`。`ts-assistant/src` 里同名文件只是再导出，改功能改这里。
- 项目读写、截图、参考图接口在 `server/feudalApi.mjs`。工作助手的 chat-proxy 启动时加载这份文件。
- 装配出图约定仍见 `feudal3d-assembly-build-notes.md`，钣金改造见 `feudal3d-extrude-to-sheet-notes.md`。
- 草图中点临时选中的行为在 `src/feudal3dEngine.ts`（`refreshCenterHover` / `centerArm` / `centerHover`）。

## 录像不要放 E 盘

六足仿真 mp4 走 `simulation/hexapod/video_sink.py` 的 `place_video()`，写到 `H:\video\feudal3d-summit\`（没有 H 盘就用 `G:\video`）。同一目录 mp4 合计超过 8 GB，按时间删最旧的。策略 JSON 留在 `runs\`。不要再把成批 mp4 写进仓库。
