# Feudal3D

独立仓库，路径与 `ts-assistant` 同级（`code/feudal3d`），是 code 主仓库的子模块。

- 启动：`start-dev.bat` 或 `npm run dev`。页面 5183，接口 8794。不要占用工作助手的 5173 / 8787。
- **接口开机自启**：计划任务 `Feudal3D-api`（登录触发，`conhost --headless cmd /c run-api.cmd` 跑 `node server\index.mjs`，无窗口无 --watch）只起 8794 接口供「打印时间」等接口功能用；注册/重注册 `powershell -ExecutionPolicy Bypass -File register-boot-task.ps1 [-Test]`。页面 5183 不在开机链里，要用再 `npm run dev`。8794 被占（比如 dev 已在跑）时任务进程绑定失败退出，无害。
- 源码在 `src/`。`ts-assistant/src` 里同名文件只是再导出，改功能改这里。
- 项目读写、截图、参考图接口在 `server/feudalApi.mjs`。工作助手的 chat-proxy 启动时加载这份文件。
- 安卓打包走 Capacitor：`android/` 原生工程入库，`npm run apk:debug / apk:release` 出包（需 JDK 21 + Android SDK，见 README「安卓 APK 打包」）；`src/chatProxyUrl.ts` 里 Capacitor 原生环境不取 webview 同源，接口走「接口电脑」。发布 = `npm run apk:publish`（主仓库 `scripts/publish-apks-gitee.mjs`，和考研 APK 一起挂 `feudal_1/code` 的 `apks` 发行版，不再传 InfinityFree）。
- **APK 离线建模**：建模引擎全在 webview 本地跑；项目存取手机本地库 `src/feudal3dLocalStore.ts`（IndexedDB `feudal3d-local`）为真相源兜底——新建项目用 `browser-feudal3d/` 虚拟路径纯本地，电脑项目联网读写电脑最新、断网回退缓存（`dirtyLocal` 标记手机新改动未同步）。App 内接口请求统一走 `fetchChatApi`：烘的 LAN :8794 → Tailscale :8794（`VITE_CHAT_TAILNET_ORIGIN`，build-apk.mjs 探测 `tailscale ip -4`）→ Gist 隧道（`VITE_SERVER_GIST_ID`），谁通记住谁；项目读写另有 2.5–4s 短超时保证断网不卡 UI。
- **APK 关联 STEP/STP 打开方式**：manifest 的 VIEW intent-filter（MIME + .step/.stp 扩展名 + 无 MIME 兜底）→ `StepOpenPlugin`（android/app/.../java，content:// 拷 cache）→ `src/feudal3dStepIntent.ts` consume 成 File → `Feudal3dStepPreview` `initialFile` 自动解析；冷启动靠 load() 摘 intent，热启动靠 stepFileOpen 事件。
- **APK 启动自检更新**（`src/feudal3dUpdateCheck.ts`，仅 Capacitor）：拉 `https://gitee.com/feudal_1/code/releases/download/apks/apks.json` 清单比 `App.getInfo().build`（versionCode），有新版顶栏下出「下载」条，`Browser.open` 走系统浏览器下 APK 覆盖升级。清单由主仓库 `scripts/publish-apks-gitee.mjs` 每次发版更新；自检任何失败静默不打扰。
- 装配出图约定仍见 `feudal3d-assembly-build-notes.md`，钣金改造见 `feudal3d-extrude-to-sheet-notes.md`。
- **ElegooSlicer 命令行切片**：无 REST API，只能 CLI；inherits 不解析、参数禁空格、GUI 程序 stdout 丢失，三个坑的解法和封装脚本用法见 `ELEGOO-SLICER.md`。
- 草图中点临时选中的行为在 `src/feudal3dEngine.ts`（`refreshCenterHover` / `centerArm` / `centerHover`）。
- **电机仿真实时碰撞提示**（`src/Feudal3dAssembly.tsx` 的 `scheduleMotorHitCheck`）：运行中按真实位姿到后台 Worker 求交，撞上别的零件就退回最近一个确认没碰撞的位姿并暂停，弹红色提示条（回弹 = 电机方向取反倒着转 / 忽略这一对 / 复位）。铰链连杆机构不预扫行程（单转一个件会把别的杆当死物报假碰撞），交给运行中实时查。页面实测 `npx tsx scripts/test-motor-hit.mts`（夹具 `scripts/test-motor-hit/*.f3d.json`；5183 没在跑会自动拉起 Vite）。夹具挡块 z 向只盖摇杆一层：全层高的挡块会被摇杆+连杆夹出一条几度的「干净缝」，回弹几十毫秒内就再撞，没法稳定断言。
- **平面连杆原生求解器**在 `src/feudal3dHinge.ts`：支持四杆铰链链（`feudal3dHINGE`）和机架-曲柄-连杆-滑块（3 条铰链 + 1 条 `feudal3dSLIDER`）。四杆主闭环外可以挂被动铰接件（自由滚子、同轴副连杆等），主环解完后会按铰点把附加件带到位。电机/拖动按当前装配分支连续求解；开口平行四边形在共线点走解析连续解，真正无解或交叉分支时允许卡住，不要用外部动画硬拖。
- 「AI 改模型」：「更多」菜单项（手绘转 3D 下）→ 右侧 `src/Feudal3dAiChatPanel.tsx` 对话窗 → `server/feudal3dAiChat.mjs`（`/api/feudal3d-ai-chat`）跑代理循环，模型走 **OpenRouter 免费链**（运行时拉 :free 列表按偏好序取前 6 个逐个降级，10min 缓存，`FEUDAL3D_AI_MODEL` 可钉死）；工具 get_document / set_document（全量替换 Feudal3dDocument，前端 isFeudal3dDocument 校验后 applyDocument 重放）/ web_search / web_fetch；function calling 与 ```feudal3d-doc / ```feudal3d-tool 文本围栏双协议并行解析，空回复算失败换下一家。对话存面板模块级变量，关窗再开不清。
- 「AI 对话 Devin」：「更多」菜单项（零件页 AI 改模型上、装配页 手绘转 3D 下；共用 `sharedDevinChatOverflowItem`）→ 右侧 `src/Feudal3dDevinChatPanel.tsx` → `server/feudal3dDevinChat.mjs`（`/api/feudal3d-devin-chat` + `/state` 轮询）常驻 `devin.exe acp` 子进程走 **ACP**（initialize → authenticate{methodId:devin-browser, _meta.api_key=%APPDATA%/devin/credentials.toml 的 windsurf_api_key} → session/new(cwd=本仓库)）；**ACP 模式 CLI 不读本机凭据文件，必须 host 显式 authenticate**；`devin -p`/`auth status` 报未登录与 ACP 无关。send 立即返回、前端 1.1s 轮询增量流水（msg/tool/note/done/reset），权限请求自动选 allow 并留痕；「截图」= `capturePageScreenshot` jpeg 1400px 作 image 内容块随 prompt 发。覆盖项 `FEUDAL3D_DEVIN_CLI` / `FEUDAL3D_DEVIN_API_KEY`。
