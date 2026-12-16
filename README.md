# Feudal3D

自研三维建模（零件草图、拉伸、钣金、装配）。这是 `code` 仓库的独立子库，和 `ts-assistant` 同级，不依赖工作助手也能打开。

## 启动

```bat
start-dev.bat
```

或 `npm install` 之后 `npm run dev`。

- 页面：http://localhost:5183
- 项目接口：127.0.0.1:8794（Vite 把 `/api` 代理过来）
- 工程文件仍在 `C:\my_data` 或 `E:\my_data` 的 `feudal3d_projects`（环境变量 `SW_DATA_DIR` 可改数据根）

SolidWorks「生成到 SW」需要本机插件 HTTP `127.0.0.1:8789`。没有插件时建模、保存、打开项目不受影响。

工作助手里的 Feudal3D 页签仍可用：它引用本仓库源码，接口继续走 chat-proxy（8787）。

## 本地直达链接

工作助手的 Feudal3D 页常开，浏览器直接打开（同机）：

```
http://localhost:5173/feudal3d?project=<URL 编码后的 .f3d.json 绝对路径>
```

局域网里的其他设备把 `localhost` 换成这台电脑的局域网 IP（当前 WLAN 为 `192.168.1.230`，变了用 `ipconfig` 查）：

```
http://192.168.1.230:5173/feudal3d?project=<URL 编码后的 .f3d.json 绝对路径>
```

（`/?initialTab=feudal3d&view=assembly&project=...` 也兼容。）独立 Feudal3D 页（5183，需 `npm run dev`）用 `/?view=assembly&project=...`。打开后浏览器会把这个项目读进装配页，`project` 参数随后从地址栏清掉。

例（四足机器人加车轮模型）：

```
同机：http://localhost:5173/feudal3d?project=E%3A%5Ccode%5Cfeudal3d%5Cexamples%5Cquadruped%5Cquadruped-wheels.f3d.json
局域网：http://192.168.1.230:5173/feudal3d?project=E%3A%5Ccode%5Cfeudal3d%5Cexamples%5Cquadruped%5Cquadruped-wheels.f3d.json
```

## 安卓 APK 打包（Capacitor）

手机/平板装 APK 后作为客户端连电脑；**不连电脑也能用**：建模引擎在 App 内本地跑，项目存手机本地库（IndexedDB），联网时自动同步电脑。

- **离线（断网/不在局域网）**：打开 App、看项目列表、打开手机上已有的项目继续改、保存、新建项目、每日练习——全部可用。保存的项目带「手机」徽标。
- **联网（同一局域网）**：项目列表合并显示电脑 `my_data` 的项目；保存时先落手机再推电脑（没连上会提示「已保存到手机」，下次联网保存时自动推上去；手机上改过没同步的项目离线打开时以手机版本为准，不会被电脑旧版覆盖）。
- **手动选电脑/项目目录**：「更多 → 最近项目 → 电脑」里添加电脑名称或 IP + 这台电脑上的项目文件夹（如 `E:\my_data\feudal3d_projects`）。电脑名/IP 会自动补成 `http://<电脑>:8794`，也可直接填完整接口地址；点「连接」后只访问这台电脑，项目列表会额外扫描配置的文件夹，新建/粘贴项目也直接存进去。选「自动接口」恢复打包地址 / Tailscale / Gist 隧道自动回退。

```bat
npm run apk:debug      :: 免签名调试包 android\app\build\outputs\apk\debug\app-debug.apk
npm run apk:release    :: 签名发布包 android\app\build\outputs\apk\release\app-release.apk
```

- **线上下载**：release 包发到 Gitee 发行版 `https://gitee.com/feudal_1/code/releases/latest`（直链 `.../releases/download/apks/feudal3d.apk`）。打完包在主仓库根跑 `node scripts/publish-apks-gitee.mjs`（两个 APK 一起发；本仓库里 `npm run apk:publish` 只发 feudal3d），凭据读 `E:\code\gitee_token.txt`。InfinityFree FTP 那条已弃用。

- 构建环境：JDK 21（含 javac，本机 `E:\tools\jdk-21`，脚本自动校验）+ Android SDK（本机 `%LOCALAPPDATA%\Android\Sdk`）；Gradle 依赖走阿里云镜像（android/build.gradle）。
- App 内接口地址：打包脚本自动探测本机局域网 IP 烘进包里（当前 `192.168.1.13:8794`）；手动指定用 `set VITE_CHAT_API_URL=http://<电脑IP>:8794 && npm run apk:debug`（会记住到 android/default-server.txt）。装上后也可在 App 内「接口电脑」切换器随时改 `http://<电脑IP>:8794`（手机与电脑同一局域网）。
- 手机本地存储实现在 `src/feudal3dLocalStore.ts`（IndexedDB，最多 200 个项目），读写与同步语义见 `src/feudal3dProjectFile.ts`。
- iOS：不在 Windows 上打包（需 macOS + Xcode，`npx cap sync ios` 后再装未做的 ios 平台）。
- 签名文件 `android/feudal3d.keystore` + `android/keystore.properties` 不入库，**备份好，丢了无法覆盖安装**。

## 六足机器人模型与训练

- [六足机器人源码入口](examples/hexapod/README.md)：可直接打开的完整模型、参数化生成脚本、外购选型与分析报告。
- [仿真与训练说明](simulation/hexapod/README.md)：Python依赖、步态参数搜索、评估、窗口预览和视频录制。
- 当前目标为每级300毫米高台阶、外购≤1000元，踏面深度尚未确认。模型与历史训练均未证明满足目标；保留旧失败结果供复核。
