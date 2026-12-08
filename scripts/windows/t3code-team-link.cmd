@echo off
chcp 65001 >nul
setlocal EnableExtensions
rem ===== T3 Code (fork): ссылка на командный сервер =====
rem Runs on the team server (BSQL), in the account that runs its T3 Code. It issues an access key
rem and prints the link the fork installer asks for: https://<address>#t3token=<key>.
rem   t3code-team-link.cmd https://<server address>
rem Each run issues a new key. Revoke one in Settings -> Sharing ^& access, or with
rem   t3 auth session list   and   t3 auth session revoke <id>
if "%~1"=="" (
  echo Укажите адрес сервера, например:
  echo   %~nx0 https://bsql.example.com
  exit /b 1
)
set "ADDRESS=%~1"
if "%ADDRESS:~-1%"=="/" set "ADDRESS=%ADDRESS:~0,-1%"

set "T3=%USERPROFILE%\.t3\bin\t3.cmd"
if not exist "%T3%" set "T3=t3"
set "KEY="
for /f "delims=" %%K in ('call "%T3%" auth session issue --ttl 365d --label "T3 Code fork (team link)" --token-only') do set "KEY=%%K"
if not defined KEY (
  echo Не удалось выпустить ключ. Сообщения выше подскажут почему.
  exit /b 1
)
echo.
echo Ссылка для установщика форка ^(отправьте её команде лично, не в открытый чат^):
echo.
echo %ADDRESS%#t3token=%KEY%
echo.
