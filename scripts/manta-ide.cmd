@echo off
setlocal
cd /d "%~dp0.."
"%~dp0..\node_modules\.bin\electron.cmd" . %*
