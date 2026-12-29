@echo off
title BoxStick setup
cd /d "%~dp0"

call :check312
if errorlevel 1 (
  echo Python 3.12 not found - installing it next to your current Python...
  py install 3.12
  call :check312
  if errorlevel 1 (
    echo Trying winget instead...
    winget install -e --id Python.Python.3.12 --accept-package-agreements --accept-source-agreements
    call :check312
    if errorlevel 1 (
      echo.
      echo Python 3.12 still not available. Close this window, then run setup.bat again.
      pause
      exit /b
    )
  )
)

echo Using:
py -3.12 --version
echo.
echo Installing packages (pygame-ce, vgamepad, pyvjoy)...
py -3.12 -m pip install --upgrade pip
py -3.12 -m pip install --only-binary=pygame-ce "pygame-ce>=2.5" vgamepad "pyvjoy>=1.0.1"
if errorlevel 1 (
  echo.
  echo Package install FAILED - check the text above, then run setup.bat again.
  pause
  exit /b
)

echo.
sc query ViGEmBus >nul 2>nul
if errorlevel 1 (
  echo Installing the ViGEmBus driver (virtual Xbox controller^)...
  echo Click YES if Windows asks for permission.
  winget install -e --id ViGEm.ViGEmBus --accept-package-agreements --accept-source-agreements
  echo.
  echo If the driver was just installed, RESTART the PC before using BoxStick.
)

echo.
py -3.12 -c "import vgamepad as vg; p=vg.VX360Gamepad(); print('Virtual Xbox controller: OK')" 2>nul || echo Virtual Xbox controller: NOT ready yet - restart the PC, then run setup.bat again.
echo.
echo SETUP DONE. Double-click start.bat to run BoxStick.
pause
exit /b

:check312
py -3.12 -c "print('PY312OK')" 2>nul | findstr PY312OK >nul
exit /b %errorlevel%
