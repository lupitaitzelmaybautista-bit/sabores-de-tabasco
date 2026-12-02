@echo off
title Sabores de Tabasco - servidor
cd /d "%~dp0backend"

where node >nul 2>nul
if errorlevel 1 (
  echo.
  echo Necesitas Node.js 22 o más nuevo LTS: https://nodejs.org  ^(version LTS^)
  echo Despues de instalarlo, vuelve a abrir este archivo.
  echo.
  pause
  exit /b 1
)

if not exist node_modules (
  echo Instalando lo necesario ^(solo la primera vez, puede tardar unos minutos^)...
  call npm install
  if errorlevel 1 (
    echo.
    echo No se pudo instalar. Revisa tu conexion a internet e intentalo de nuevo.
    pause
    exit /b 1
  )
)

if not exist .env copy .env.example .env >nul

if exist data\sabores.db if not exist data\sqlite-migrado.flag (
  echo Copiando tus datos anteriores a MySQL de XAMPP...
  call npm run migrar-sqlite
  if errorlevel 1 (
    echo.
    echo No se pudo copiar la base anterior. Revisa el mensaje y verifica que MySQL este iniciado y la base importada.
    pause
    exit /b 1
  )
)

if not exist data\admin-creado.flag (
  echo.
  echo Primera vez: crea la cuenta de administrador del sitio.
  call npm run crear-admin
)

echo.
echo Asegurate de que MySQL este iniciado en XAMPP y que la base sabores_de_tabasco este importada.
echo Abriendo el sitio en http://localhost:3000
echo NO cierres esta ventana mientras uses el sitio. Para apagarlo, cierrala.
echo.
start "" cmd /c "timeout /t 4 >nul & start http://localhost:3000"
call npm start
echo.
echo El servidor se detuvo. Si hubo un error, copialo y mandamelo.
pause





