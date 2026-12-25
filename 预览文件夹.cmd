@echo off
node "%~dp0server.js" %*
if errorlevel 1 pause
