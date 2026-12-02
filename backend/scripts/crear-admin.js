"use strict";
require("dotenv").config({ path: require("path").join(__dirname, "..", ".env"), quiet: true });
const readline = require("readline");
const fs = require("fs");
const path = require("path");
const { loadConfig } = require("../src/config");
const { openDb } = require("../src/db");
const { hashPassword } = require("../src/security");
const { z } = require("zod");
const correoValido = (e) => z.string().max(254).email().safeParse(e).success;
function ask(q, hidden) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    if (hidden) rl._writeToOutput = (s) => { if (s.includes(q)) process.stdout.write(s); };
    rl.on("close", () => resolve(""));
    rl.question(q, (a) => { resolve(a); rl.close(); if (hidden) process.stdout.write("\n"); });
  });
}
(async () => {
  const cfg = loadConfig(), db = await openDb(cfg);
  try {
    const email = (process.env.ADMIN_EMAIL || (await ask("Correo del administrador: "))).trim().toLowerCase();
    if (!correoValido(email)) throw new Error("Correo no válido. Escribe un correo correcto, por ejemplo nombre@dominio.com.");
    const existing = await db.prepare("SELECT id FROM users WHERE email = ?").get(email);
    if (existing) {
      await db.prepare("UPDATE users SET rol = 'admin' WHERE id = ?").run(existing.id);
      console.log(`Listo: ${email} ahora es administrador (su contraseña no cambió).`);
    } else {
      const nombre = (process.env.ADMIN_NOMBRE || (process.env.ADMIN_PASSWORD ? "Administrador" : await ask("Nombre: "))).trim() || "Administrador";
      const pw = process.env.ADMIN_PASSWORD || (await ask("Contraseña (mínimo 8 caracteres): ", true));
      if (pw.length < 8 || pw.length > 128) throw new Error("La contraseña debe tener entre 8 y 128 caracteres.");
      await db.prepare("INSERT INTO users (email, nombre, password_hash, rol) VALUES (?, ?, ?, 'admin')").run(email, nombre.slice(0, 80), await hashPassword(pw));
      console.log(`Listo: administrador ${email} creado.`);
    }
    const marker = path.join(__dirname, "..", "data", "admin-creado.flag");
    fs.mkdirSync(path.dirname(marker), { recursive: true }); fs.writeFileSync(marker, "ok\n");
  } finally { await db.close(); }
})().catch((e) => { console.error(e.message); process.exitCode = 1; });
