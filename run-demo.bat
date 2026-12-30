@echo off
setlocal
cd /d "%~dp0"
title Teevra

rem Gradle 8.14 runs on JDK 21 to 24. Prefer JAVA_HOME, then a JDK downloaded by IntelliJ.
if not defined JAVA_HOME goto search
if not exist "%JAVA_HOME%\bin\java.exe" goto search
"%JAVA_HOME%\bin\java.exe" -version 2>&1 | findstr /r /c:"version .2[1-4]" >nul && goto start
:search
set "JAVA_HOME="
for %%v in (21 22 23 24) do for /d %%j in ("%USERPROFILE%\.jdks\*-%%v*") do if exist "%%j\bin\java.exe" set "JAVA_HOME=%%j"
if defined JAVA_HOME goto start
echo Install JDK 21 from https://adoptium.net and run this file again.
pause
exit /b 1

:start
echo Starting Teevra. The first start downloads libraries and takes a few minutes.
echo It opens in your browser when it is ready. Close this window to stop it.
call gradlew.bat --console=plain bootTestRun
pause
