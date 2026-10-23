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
