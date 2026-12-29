@echo off
cd /d "%~dp0"
py -3.12 boxer_mapper.py
if errorlevel 1 pause
