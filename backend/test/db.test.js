"use strict";
const { test, describe } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { Database } = require("../src/sqlite");
const { openDb, CATALOGO } = require("../src/db");

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "sabores-"));

describe("base de datos", () => {
  test("se crea con todas las tablas, los 13 dulces y la versión de esquema", () => {
    const db = openDb(":memory:");
    const tablas = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").all().map((t) => t.name).sort();
    assert.deepEqual(tablas, ["inventory_movements", "order_items", "orders", "products", "sessions", "users", "webhook_events"]);
    assert.equal(db.prepare("SELECT COUNT(*) n FROM products").get().n, CATALOGO.length);
    assert.equal(db.pragma("user_version", { simple: true }), 3);
    assert.equal(db.pragma("foreign_keys", { simple: true }), 1);
  });

  test("abrirla varias veces no duplica ni borra datos", () => {
    const dir = tmp(), file = path.join(dir, "x.db");
    const a = openDb(file); a.prepare("UPDATE products SET stock = 7 WHERE id = 'nance'").run(); a.close();
    const b = openDb(file);
    assert.equal(b.prepare("SELECT stock FROM products WHERE id='nance'").get().stock, 7);
    assert.equal(b.prepare("SELECT COUNT(*) n FROM products").get().n, CATALOGO.length); b.close();
  });

  test("migra una base antigua (sin IVA) sin perder pedidos", () => {
    const dir = tmp(), file = path.join(dir, "vieja.db");
    const old = new Database(file);
    old.exec(`CREATE TABLE orders (id TEXT PRIMARY KEY, user_id INTEGER, email TEXT NOT NULL, nombre TEXT NOT NULL, apellidos TEXT NOT NULL, telefono TEXT NOT NULL,
      entrega TEXT NOT NULL, direccion TEXT NOT NULL, referencia TEXT NOT NULL DEFAULT '', cp TEXT NOT NULL, ciudad TEXT NOT NULL, estado TEXT NOT NULL, nota TEXT NOT NULL DEFAULT '',
      subtotal_cents INTEGER NOT NULL, envio_cents INTEGER NOT NULL, total_cents INTEGER NOT NULL, status TEXT NOT NULL DEFAULT 'pendiente', stripe_session_id TEXT UNIQUE,
      stripe_payment_intent TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now')), paid_at TEXT);
      INSERT INTO orders (id,email,nombre,apellidos,telefono,entrega,direccion,cp,ciudad,estado,subtotal_cents,envio_cents,total_cents,status)
      VALUES ('viejo','a@b.com','A','B','9141234567','domicilio','Calle 1 #2','86000','C','T',9000,10000,19000,'pagado');`);
    old.close();
    const db = openDb(file);
    const o = db.prepare("SELECT total_cents, iva_cents, status FROM orders WHERE id='viejo'").get();
    assert.deepEqual({ ...o }, { total_cents: 19000, iva_cents: 0, status: "pagado" });
    assert.equal(db.pragma("user_version", { simple: true }), 3);
  });

  test("las restricciones evitan datos inválidos", () => {
    const db = openDb(":memory:");
    assert.throws(() => db.prepare("UPDATE products SET stock = -1 WHERE id='nance'").run());
    assert.throws(() => db.prepare("INSERT INTO users (email, rol) VALUES ('a@b.com','dios')").run());
    db.prepare("INSERT INTO users (email, nombre) VALUES ('a@b.com','A')").run();
    assert.throws(() => db.prepare("INSERT INTO users (email, nombre) VALUES ('A@B.COM','Otro')").run());   // correo único sin importar mayúsculas
    assert.throws(() => db.prepare("INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ('t', 999, 1)").run());   // llaves foráneas activas
  });

  test("borrar un usuario conserva sus pedidos y borra sus sesiones", () => {
    const db = openDb(":memory:");
    const u = db.prepare("INSERT INTO users (email) VALUES ('c@d.com')").run().lastInsertRowid;
    db.prepare("INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ('h', ?, 9999999999999)").run(u);
    db.prepare(`INSERT INTO orders (id,user_id,email,nombre,apellidos,telefono,entrega,direccion,cp,ciudad,estado,subtotal_cents,envio_cents,iva_cents,total_cents)
                VALUES ('p1',?,'c@d.com','C','D','9141234567','domicilio','Calle 1 #2','86000','C','T',3000,10000,2080,15080)`).run(u);
    db.prepare("DELETE FROM users WHERE id = ?").run(u);
    assert.equal(db.prepare("SELECT COUNT(*) n FROM sessions").get().n, 0);
    assert.equal(db.prepare("SELECT user_id FROM orders WHERE id='p1'").get().user_id, null);
  });

  test("respaldo: la copia contiene los mismos datos", async () => {
    const dir = tmp(), db = openDb(path.join(dir, "o.db"));
    db.prepare("UPDATE products SET stock = 42 WHERE id='leche'").run();
    const copia = path.join(dir, "copia.db"); await db.backup(copia);
    assert.equal(new Database(copia, { readonly: true }).prepare("SELECT stock FROM products WHERE id='leche'").get().stock, 42);
  });
});
