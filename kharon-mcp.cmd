@echo off
rem kharon-mcp.cmd -- Kharon MCP server (stdio) launcher
rem usage: kharon-mcp.cmd --url http://127.0.0.1:8334
setlocal
set HERE=%~dp0
if "%ELAB_PYTHON%"=="" (set PY=python) else (set PY=%ELAB_PYTHON%)
set PYTHONPATH=%HERE%services;%PYTHONPATH%
if "%IDE_ROOT%"=="" if not "%ELAB_ROOT%"=="" set IDE_ROOT=%ELAB_ROOT%
if "%IDE_ROOT%"=="" set IDE_ROOT=%HERE:~0,-1%
if "%ELAB_ROOT%"=="" set ELAB_ROOT=%IDE_ROOT%
if "%ZEPHYR_ROOT%"=="" if exist "%IDE_ROOT%\..\zephyr-workspace\.west\config" set ZEPHYR_ROOT=%IDE_ROOT%\..\zephyr-workspace
if "%ZEPHYR_ROOT%"=="" set ZEPHYR_ROOT=%IDE_ROOT%\west
if "%ELAB_HOST%"=="" set ELAB_HOST=kharon
"%PY%" -m kharon_mcp.server %*
exit /b %ERRORLEVEL%
