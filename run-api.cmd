@echo off
rem Feudal3D 接口服务（8794）。开机任务 Feudal3D-api 与手动启动共用；不带 --watch。
cd /d "%~dp0"
node server\index.mjs
