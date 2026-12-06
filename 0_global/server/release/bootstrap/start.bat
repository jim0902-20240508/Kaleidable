@echo off
chcp 65001 >nul
cd /d "%~dp0"
set "PYTHON="
py -3 -c "" >nul 2>nul && set "PYTHON=py -3"
if not defined PYTHON python -c "" >nul 2>nul && set "PYTHON=python"
if not defined PYTHON goto install_python
%PYTHON% install.py --run kaleidable
if errorlevel 1 pause
exit /b

:install_python
echo 找不到 Python。
choice /c YN /m "要用 winget 安裝 Python 嗎"
if errorlevel 2 exit /b 1
winget install -e --id Python.Python.3.14
echo 安裝完成後請重新執行 start.bat。
pause
