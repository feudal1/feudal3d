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

## 安卓 APK 打包（Capacitor）

手机/平板装 APK 后作为客户端连电脑：项目、每日练习等数据都存在电脑 `my_data`，App 里通过「接口电脑」切换器填电脑地址。

```bat
npm run apk:debug      :: 免签名调试包 android\app\build\outputs\apk\debug\app-debug.apk
npm run apk:release    :: 签名发布包 android\app\build\outputs\apk\release\app-release.apk
```

- 构建环境：JDK 21（含 javac，本机 `E:\tools\jdk-21`，脚本自动校验）+ Android SDK（本机 `%LOCALAPPDATA%\Android\Sdk`）；Gradle 依赖走阿里云镜像（android/build.gradle）。
- App 内接口地址：打包脚本自动探测本机局域网 IP 烘进包里（当前 `192.168.1.13:8794`）；手动指定用 `set VITE_CHAT_API_URL=http://<电脑IP>:8794 && npm run apk:debug`（会记住到 android/default-server.txt）。装上后也可在 App 内「接口电脑」切换器随时改 `http://<电脑IP>:8794`（手机与电脑同一局域网）。
- iOS：不在 Windows 上打包（需 macOS + Xcode，`npx cap sync ios` 后再装未做的 ios 平台）。
- 签名文件 `android/feudal3d.keystore` + `android/keystore.properties` 不入库，**备份好，丢了无法覆盖安装**。

## 六足机器人模型与训练

- [六足机器人源码入口](examples/hexapod/README.md)：可直接打开的完整模型、参数化生成脚本、外购选型与分析报告。
- [仿真与训练说明](simulation/hexapod/README.md)：Python依赖、步态参数搜索、评估、窗口预览和视频录制。
- 当前目标为每级300毫米高台阶、外购≤1000元，踏面深度尚未确认。模型与历史训练均未证明满足目标；保留旧失败结果供复核。
