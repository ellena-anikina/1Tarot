@echo off
chcp 65001 >nul
title Нежное Таро - телеграм-бот
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo Не найден Node.js. Установите его с https://nodejs.org - версия 20 или новее - и запустите этот файл снова.
  pause
  exit /b 1
)

if not exist "node_modules" (
  echo Первый запуск: устанавливаю зависимости, это займёт минуту-другую...
  call npm install
  if errorlevel 1 (
    echo Не получилось установить зависимости. Проверьте интернет и попробуйте ещё раз.
    pause
    exit /b 1
  )
)

rem Файл настроек: если его нет, создаём из образца.
if not exist "bot\.env" copy "bot\.env.example" "bot\.env" >nul

call :check_token
if not defined TOKEN (
  echo.
  echo ================================================================
  echo  Нужен токен бота из @BotFather.
  echo.
  echo  Сейчас откроется блокнот с файлом настроек:
  echo     %~dp0bot\.env
  echo.
  echo  1. В Telegram откройте @BotFather и отправьте /newbot.
  echo  2. Придумайте имя бота и юзернейм, заканчивающийся на bot.
  echo  3. BotFather пришлёт строку вида 7123456789:AAH...
  echo  4. В блокноте вставьте её в строку TELEGRAM_BOT_TOKEN= -
  echo     в одну строку, без пробелов и кавычек.
  echo  5. Сохраните файл: Ctrl+S, и закройте блокнот.
  echo.
  echo  После этого бот запустится сам.
  echo ================================================================
  echo.
  notepad "%~dp0bot\.env"
  call :check_token
)

if not defined TOKEN (
  echo.
  echo Токен не появился в файле bot\.env - бот не запущен.
  echo Впишите токен в строку TELEGRAM_BOT_TOKEN= и запустите этот файл снова.
  echo Подробная инструкция - в файле bot\README.md.
  echo.
  pause
  exit /b 1
)

echo.
echo Собираю и запускаю бота. Это окно должно остаться открытым - пока оно открыто, бот работает.
echo Остановить бота: Ctrl+C или закрыть окно.
echo.
call npm run bot
echo.
echo Бот остановлен.
pause
exit /b 0

rem Проверяет, есть ли в bot\.env заполненный TELEGRAM_BOT_TOKEN. Пустая переменная TOKEN - токена нет.
:check_token
set "TOKEN="
for /f "usebackq delims=" %%A in (`powershell -NoProfile -ExecutionPolicy Bypass -Command "$p='%~dp0bot\.env'; if (Test-Path -LiteralPath $p) { $t=Get-Content -LiteralPath $p -Raw -Encoding UTF8; if ($t -match '(?m)^[ \t]*TELEGRAM_BOT_TOKEN[ \t]*=[ \t]*\S') { 'yes' } }" 2^>nul`) do set "TOKEN=%%A"
exit /b 0
