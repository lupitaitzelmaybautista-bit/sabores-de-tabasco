"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const path = require("node:path");
const fs = require("node:fs");
const os = require("node:os");
const { Database } = require("../src/sqlite");

const script = path.join(__dirname, "..", "scripts", "crear-admin.js");
const correr = (env) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sdt-adm-"));
  const dbPath = path.join(dir, "t.db");
  const r = spawnSync(process.execPath, [script], { env: { ...process.env, DATABASE_PATH: dbPath, ...env }, encoding: "utf8", timeout: 30000 });
  const db = fs.existsSync(dbPath) ? new Database(dbPath, { readonly: true }) : null;
  const users = db ? db.prepare("SELECT email, nombre, rol FROM users").all() : [];
  if (db) db.close();
  fs.rmSync(dir, { recursive: true, force: true });
  return { r, users };
};

test("crea el administrador con variables de entorno", () => {
  const { r, users } = correr({ ADMIN_EMAIL: "dueno@gmail.com", ADMIN_PASSWORD: "claveSegura123" });
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(users.map((u) => ({ ...u })), [{ email: "dueno@gmail.com", nombre: "Administrador", rol: "admin" }]);
});
test("rechaza correos con ñ/acentos y contraseñas cortas", () => {
  assert.equal(correr({ ADMIN_EMAIL: "dueña@gmail.com", ADMIN_PASSWORD: "claveSegura123" }).r.status, 1);
  const c = correr({ ADMIN_EMAIL: "a@b.com", ADMIN_PASSWORD: "corta" });
  assert.equal(c.r.status, 1); assert.equal(c.users.length, 0);
});
test("sin teclado ni datos no se queda colgado y no crea nada", () => {
  const { r, users } = correr({});
  assert.equal(r.status, 1); assert.equal(users.length, 0);
});
