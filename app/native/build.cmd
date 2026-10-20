@echo off
rem Compila native\bin\audio-app.exe com o MSVC (Visual Studio / Build Tools com C++).
setlocal
set "VSWHERE=%ProgramFiles(x86)%\Microsoft Visual Studio\Installer\vswhere.exe"
set "VS="
for /f "usebackq delims=" %%i in (`call "%VSWHERE%" -latest -products * -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath`) do set "VS=%%i"
if not defined VS (
  echo Visual Studio com C++ nao encontrado.
  exit /b 1
)
call "%VS%\VC\Auxiliary\Build\vcvars64.bat" >nul || exit /b 1
cd /d "%~dp0"
if not exist bin mkdir bin
cl /nologo /O2 /EHsc /W3 /MT /std:c++17 /DUNICODE /D_UNICODE audio-app.cpp /Fo:bin\ /Fe:bin\audio-app.exe || exit /b 1
del bin\*.obj 2>nul
echo Pronto: native\bin\audio-app.exe
