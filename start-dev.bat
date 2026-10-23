@echo off
cd /d "%~dp0"
if not exist node_modules\vite (
  echo 正在安装依赖...
  call npm install
  if errorlevel 1 exit /b 1
)
echo Feudal3D  http://localhost:5183
call npm run dev
