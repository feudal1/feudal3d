# Feudal3D

独立仓库，路径与 `ts-assistant` 同级（`code/feudal3d`），是 code 主仓库的子模块。

- 启动：`start-dev.bat` 或 `npm run dev`。页面 5183，接口 8794。不要占用工作助手的 5173 / 8787。
- 源码在 `src/`。`ts-assistant/src` 里同名文件只是再导出，改功能改这里。
- 项目读写、截图、参考图接口在 `server/feudalApi.mjs`。工作助手的 chat-proxy 启动时加载这份文件。
- 安卓打包走 Capacitor：`android/` 原生工程入库，`npm run apk:debug / apk:release` 出包（需 JDK 21 + Android SDK，见 README「安卓 APK 打包」）；`src/chatProxyUrl.ts` 里 Capacitor 原生环境不取 webview 同源，接口走「接口电脑」。
- 装配出图约定仍见 `feudal3d-assembly-build-notes.md`，钣金改造见 `feudal3d-extrude-to-sheet-notes.md`。
- 草图中点临时选中的行为在 `src/feudal3dEngine.ts`（`refreshCenterHover` / `centerArm` / `centerHover`）。
