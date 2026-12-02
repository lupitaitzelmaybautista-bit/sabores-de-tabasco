#!/usr/bin/env bash
# Enciende el sitio en Mac/Linux. Uso: ./iniciar-sitio.sh
cd "$(dirname "$0")/backend" || exit 1
command -v node >/dev/null || { echo "Instala Node.js primero: https://nodejs.org"; exit 1; }
[ -d node_modules ] || npm install || exit 1
[ -f .env ] || cp .env.example .env
[ -f data/sabores.db ] || npm run crear-admin
echo "Abre http://localhost:3000 (no cierres esta ventana)"
exec npm start
