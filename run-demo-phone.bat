@echo off
rem Like run-demo, but phones in the same Wi-Fi can open the demo, too.
set TEEVRA_PHONE=1
call "%~dp0run-demo.bat"
