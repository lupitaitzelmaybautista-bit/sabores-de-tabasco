"use strict";
// Respaldo SQL de MySQL/MariaDB usando mysqldump (incluido en XAMPP).
require("dotenv").config({ path: require("path").join(__dirname, "..", ".env"), quiet: true });
const fs = require("fs");
const path = require("path");
const { spawn } = require("child_process");
const { loadConfig } = require("../src/config");
const cfg = loadConfig(), m = cfg.mysql;
const dump = cfg.mysqlDumpPath || (fs.existsSync("C:\\xampp\\mysql\\bin\\mysqldump.exe") ? "C:\\xampp\\mysql\\bin\\mysqldump.exe" : "mysqldump");
const dir = path.join(__dirname, "..", "data", "respaldos");
fs.mkdirSync(dir, { recursive: true });
const d = new Date(), p = (n) => String(n).padStart(2, "0");
const file = path.join(dir, `sabores-${d.getFullYear()}-${p(d.getMonth()+1)}-${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}.sql`);
const out = fs.createWriteStream(file);
const proc = spawn(dump, [`--host=${m.host}`, `--port=${m.port}`, `--user=${m.user}`, "--single-transaction", "--routines", "--triggers", m.database], { env: { ...process.env, MYSQL_PWD: m.password }, windowsHide: true });
proc.stdout.pipe(out);
proc.stderr.on("data", (b) => process.stderr.write(b));
proc.on("error", (e) => { out.destroy(); console.error("No se encontró mysqldump. Configura MYSQLDUMP_PATH o exporta la base desde phpMyAdmin.", e.message); process.exitCode = 1; });
proc.on("close", (code) => { if (code === 0) console.log("Respaldo SQL creado:", file); else { out.close(); fs.rmSync(file, { force: true }); process.exitCode = code || 1; } });
