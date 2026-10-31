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

## 六足机器人模型与训练

- [六足机器人源码入口](examples/hexapod/README.md)：可直接打开的完整模型、参数化生成脚本、外购选型与分析报告。
- [仿真与训练说明](simulation/hexapod/README.md)：Python依赖、步态参数搜索、评估、窗口预览和视频录制。
- 当前目标为每级300毫米高台阶、外购≤1000元，踏面深度尚未确认。模型与历史训练均未证明满足目标；保留旧失败结果供复核。
