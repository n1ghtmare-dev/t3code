@echo off
chcp 65001 >nul
setlocal EnableExtensions EnableDelayedExpansion

rem ===== T3 Code (fork n1ghtmare-dev): установка / обновление =====
rem Downloads only what the desktop app needs: the latest commit without history, without
rem reference repos and the mobile and marketing apps, and only the desktop app's dependencies.
rem One command installs or updates it from GitHub, in PowerShell (i.ps1 in the repo root):
rem   irm github.com/n1ghtmare-dev/t3code/raw/HEAD/i.ps1|iex
set "REPO=https://github.com/n1ghtmare-dev/t3code.git"
set "BRANCH=feature/multi-window"
set "DIR=%USERPROFILE%\t3code"

echo.
echo === T3 Code (форк n1ghtmare-dev) ===
echo Папка установки: %DIR%
echo.

rem ---------- 1. Git ----------
call :findgit
where git >nul 2>nul
if errorlevel 1 (
  rem Без winget и без прав администратора: портативный MinGit с GitHub в папку пользователя.
  echo [1/5] Git не найден, скачиваю портативный Git ^(около 40 МБ^)...
  powershell -NoProfile -Command "$ErrorActionPreference='Stop'; $ProgressPreference='SilentlyContinue'; [Net.ServicePointManager]::SecurityProtocol='Tls12'; $r=Invoke-RestMethod 'https://api.github.com/repos/git-for-windows/git/releases/latest' -Headers @{'User-Agent'='t3code-fork-installer'}; $a=$r.assets | Where-Object { $_.name -match '^MinGit-[\d.]+-64-bit\.zip$' } | Select-Object -First 1; $zip=Join-Path $env:TEMP $a.name; Invoke-WebRequest $a.browser_download_url -OutFile $zip -UseBasicParsing; $dst=Join-Path $env:LOCALAPPDATA 't3code-mingit'; if (Test-Path $dst) { Remove-Item $dst -Recurse -Force }; Expand-Archive $zip $dst; Remove-Item $zip"
  call :findgit
  where git >nul 2>nul
  if errorlevel 1 (
    echo Не удалось установить Git. Поставьте его вручную: https://git-scm.com и запустите этот файл снова.
    goto :fail
  )
) else (
  echo [1/5] Git уже установлен.
)

rem ---------- 2. Vite+ (vp), он же ставит нужный Node ----------
call :findvp
where vp >nul 2>nul
if errorlevel 1 (
  echo [2/5] Устанавливаю Vite+ ^(vp^)...
  powershell -NoProfile -ExecutionPolicy Bypass -Command "$ProgressPreference='SilentlyContinue'; irm https://vite.plus/ps1 | iex"
  call :findvp
  where vp >nul 2>nul
  if errorlevel 1 (
    echo Не удалось найти vp после установки. Откройте новое окно и запустите этот файл снова.
    goto :fail
  )
) else (
  echo [2/5] Vite+ уже установлен.
)

rem ---------- 3. Код форка ----------
if exist "%DIR%\.git" (
  echo [3/5] Обновляю код...
  git -C "%DIR%" fetch -q origin %BRANCH% || goto :fail
  git -C "%DIR%" checkout -q %BRANCH% || goto :fail
  git -C "%DIR%" merge -q --ff-only FETCH_HEAD || goto :fail
  call :sparse "%DIR%" || goto :fail
) else (
  rem Only the latest commit (no 1 GB of history), and file contents only for the folders the
  rem app needs. Later updates fetch just the new commits.
  echo [3/5] Скачиваю код ^(около 50 МБ^)...
  git -c core.longpaths=true clone -q --depth 1 --filter=blob:none --single-branch --no-tags --no-checkout -b %BRANCH% "%REPO%" "%DIR%" || goto :fail
  git -C "%DIR%" config core.longpaths true
  call :sparse "%DIR%" || goto :fail
  git -C "%DIR%" checkout -q %BRANCH% || goto :fail
)

rem ---------- 4. Зависимости: только для настольного приложения ----------
cd /d "%DIR%" || goto :fail
set "INSTALL_FLAGS=--prefer-offline"
set /a REPAIRS=0
:deps
set /a TRIES=0
:install
set /a TRIES+=1
echo [4/5] Устанавливаю зависимости, попытка !TRIES! из 3. Обычно 2-5 минут...
call vp i !INSTALL_FLAGS! --filter "@t3tools/monorepo" --filter "@t3tools/scripts" --filter "@t3tools/desktop..." --filter "t3..." --filter "@t3tools/web..."
if not errorlevel 1 goto :installed
rem A failed install is usually a damaged file in pnpm's store (for example an empty
rem package.json: ERR_PNPM_CMD_SHIM_PARSE_MANIFEST), and every retry copies it again.
rem Retry with a fresh store and clean node_modules instead.
if !TRIES! lss 3 (
  echo Установка не удалась, удаляю кэш пакетов и ставлю заново...
  call :dropstore
  call :cleandeps
  set "INSTALL_FLAGS=--force"
  goto :install
)
echo Установка зависимостей не удалась.
goto :fail
:installed

rem ---------- 5. Сборка: после неё программа запускается за секунды ----------
rem Без .env сборка из исходников выключает T3 Connect; в .env.example те же публичные ключи,
rem что и в официальной версии.
if not exist "%DIR%\.env" if exist "%DIR%\.env.example" copy /y "%DIR%\.env.example" "%DIR%\.env" >nul
echo [5/5] Собираю приложение, это 2-5 минут...
call vp run build:desktop
if not errorlevel 1 goto :built
rem A build that fails right after an install is almost always a damaged download, for example
rem ERR_INVALID_PACKAGE_CONFIG after an interrupted install. pnpm hard-links node_modules to its
rem store, so the damaged file is in both: reinstall clean first, then with a fresh store.
set /a REPAIRS+=1
if !REPAIRS! gtr 2 (
  echo Сборка не удалась. Пришлите текст ошибки выше.
  goto :fail
)
echo.
echo Сборка не удалась, переустанавливаю зависимости начисто ^(шаг !REPAIRS! из 2^)...
rem The damaged file is in the store too, so the first repair already starts from a fresh one.
call :dropstore
call :cleandeps
set "INSTALL_FLAGS=--force"
goto :deps
:built

rem ---------- Данные форка: отдельно от официального T3 Code ----------
rem Форк новее официальной версии и обновил бы её базу, поэтому у него своя папка данных.
rem При первой установке туда копируются недавние проекты и треды (без запущенных задач).
set "FORKHOME=%USERPROFILE%\.t3-fork"
if not exist "%FORKHOME%\userdata\statev2.sqlite" if exist "%USERPROFILE%\.t3\userdata\statev2.sqlite" (
  echo Копирую проекты и треды из официального T3 Code...
  call vp run migrate-dev-db --base-dir "%FORKHOME%" || echo Не удалось скопировать, форк начнёт с пустого списка.
)

rem ---------- Командный сервер: программа подключится к нему сама ----------
rem The link (https://<server>#t3token=<key>) comes from scripts\windows\t3code-team-link.cmd on
rem the team server. It stays on this computer, next to the fork's data, never in git.
if not exist "%FORKHOME%\team-server-link.txt" (
  echo.
  echo Вставьте ссылку на командный сервер ^(её даёт администратор BSQL^)
  echo и нажмите Enter. Без ссылки просто нажмите Enter.
  set "TEAMLINK="
  set /p TEAMLINK=Ссылка:
  if defined TEAMLINK (
    if not exist "%FORKHOME%" mkdir "%FORKHOME%"
    > "%FORKHOME%\team-server-link.txt" echo !TEAMLINK!
    echo Ссылка сохранена, программа подключится к серверу при запуске.
  )
)

rem ---------- Запуск: лаунчер из репозитория сам обновляет программу ----------
set "LAUNCHER=%DIR%\scripts\windows\t3code-fork.cmd"
rem run.bat остаётся для старых ярлыков и просто передаёт запуск лаунчеру.
> "%DIR%\run.bat" echo @call "%LAUNCHER%"
powershell -NoProfile -Command "$d=[Environment]::GetFolderPath('Desktop'); $s=(New-Object -ComObject WScript.Shell).CreateShortcut((Join-Path $d 'T3 Code (fork).lnk')); $s.TargetPath='%LAUNCHER%'; $s.WorkingDirectory='%DIR%'; $s.WindowStyle=1; $s.IconLocation='%DIR%\assets\fork\t3-fork.ico'; $s.Save()"
rem Старый лаунчер из прошлой версии установщика больше не нужен.
for /f "usebackq delims=" %%D in (`powershell -NoProfile -Command "[Environment]::GetFolderPath('Desktop')"`) do if exist "%%D\T3 Code (fork).bat" del "%%D\T3 Code (fork).bat"

echo.
echo ================================================
echo Готово!
echo Запуск: ярлык "T3 Code (fork)" на рабочем столе
echo         ^(или run-t3code-fork.bat^).
echo Обновления ставятся сами при каждом запуске через ярлык.
echo Перед запуском закройте официальный T3 Code, вместе они не работают.
echo ================================================
echo.
set /p RUN=Запустить T3 Code сейчас? [Y/N]:
if /i "!RUN!"=="Y" call "%LAUNCHER%"
pause
exit /b 0

:cleandeps
rem Removes every node_modules folder. The \\?\ prefix lets rmdir delete pnpm's long paths.
for %%M in ("%DIR%\node_modules" "%DIR%\scripts\node_modules" "%DIR%\oxlint-plugin-t3code\node_modules" "%DIR%\evals\node_modules") do if exist "%%~M" rmdir /s /q "\\?\%%~M"
for /d %%A in ("%DIR%\apps\*" "%DIR%\packages\*" "%DIR%\infra\*") do if exist "%%~A\node_modules" rmdir /s /q "\\?\%%~A\node_modules"
exit /b 0

:dropstore
rem The pnpm store is only a download cache: other projects keep their own hard links.
set "STORE="
for /f "delims=" %%S in ('vp exec pnpm store path 2^>nul') do set "STORE=%%S"
rem pnpm can print it with forward slashes, which the \?\ prefix below does not accept.
if defined STORE set "STORE=!STORE:/=\!"
if defined STORE if exist "!STORE!" (
  echo Удаляю кэш пакетов !STORE!, он будет скачан заново...
  rmdir /s /q "\\?\!STORE!"
)
exit /b 0

:sparse
rem Leaves out the reference repos and the mobile and marketing apps (about 330 MB). The
rem exclude patterns need delayed expansion off.
setlocal DisableDelayedExpansion
git -C "%~1" sparse-checkout set --no-cone "/*" "!/.repos/" "!/apps/mobile/" "!/apps/marketing/" 2>nul
endlocal & exit /b %errorlevel%

:findgit
rem Git может стоять, но не быть в PATH; MinGit кладём в свою папку.
for %%G in ("%ProgramFiles%\Git\cmd" "%LOCALAPPDATA%\Programs\Git\cmd" "%LOCALAPPDATA%\t3code-mingit\cmd") do (
  if exist "%%~G\git.exe" set "PATH=%%~G;!PATH!"
)
exit /b 0

:findvp
rem Vite+ кладёт vp в разные папки в зависимости от версии установщика.
for %%B in ("%LOCALAPPDATA%\vite-plus\bin" "%USERPROFILE%\.vite-plus\bin" "%APPDATA%\vite-plus\bin") do (
  if exist "%%~B\vp.exe" set "PATH=%%~B;!PATH!"
  if exist "%%~B\vp.cmd" set "PATH=%%~B;!PATH!"
)
where vp >nul 2>nul && exit /b 0
if exist "%LOCALAPPDATA%\vite-plus" for /r "%LOCALAPPDATA%\vite-plus" %%F in (vp.exe) do if exist "%%F" set "PATH=%%~dpF;!PATH!"
where vp >nul 2>nul && exit /b 0
if exist "%USERPROFILE%\.vite-plus" for /r "%USERPROFILE%\.vite-plus" %%F in (vp.exe) do if exist "%%F" set "PATH=%%~dpF;!PATH!"
exit /b 0

:fail
echo.
echo Ошибка. Сообщения выше подскажут, на каком шаге.
pause
exit /b 1
