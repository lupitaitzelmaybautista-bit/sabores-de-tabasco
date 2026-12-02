"use strict";
require("dotenv").config({ path: require("path").join(__dirname, "..", ".env"), quiet: true });
const fs = require("fs");
const path = require("path");
const { Database } = require("../src/sqlite");
const { openDb } = require("../src/db");
const { loadConfig } = require("../src/config");
const root = path.join(__dirname, "..");
const sourceFile = path.join(root, "data", "sabores.db");
const marker = path.join(root, "data", "sqlite-migrado.flag");
const tables = {
  users: ["id", "email", "nombre", "password_hash", "google_sub", "rol", "created_at"],
  sessions: ["token_hash", "user_id", "expires_at", "created_at"],
  products: ["id", "nombre", "imagen", "stock", "activo"],
  orders: ["id", "user_id", "email", "nombre", "apellidos", "telefono", "entrega", "direccion", "referencia", "cp", "ciudad", "estado", "nota", "subtotal_cents", "envio_cents", "iva_cents", "total_cents", "status", "stripe_session_id", "stripe_payment_intent", "metodo", "pago_ref", "pago_id", "created_at", "paid_at"],
  order_items: ["order_id", "product_id", "nombre", "qty", "unit_cents"],
  inventory_movements: ["id", "product_id", "cambio", "stock_resultante", "motivo", "user_id", "created_at"],
  webhook_events: ["id", "type", "received_at"],
};
(async () => {
  if (!fs.existsSync(sourceFile) || fs.existsSync(marker)) return;
  const old = new Database(sourceFile), db = await openDb(loadConfig());
  try {
    await db.transaction(async () => {
      for (const [table, columns] of Object.entries(tables)) {
        const rows = old.prepare(`SELECT ${columns.join(", ")} FROM ${table}`).all();
        if (!rows.length) continue;
        const placeholders = columns.map(() => "?").join(", ");
        const sql = `INSERT IGNORE INTO ${table} (${columns.join(", ")}) VALUES (${placeholders})`;
        const insert = db.prepare(sql);
        for (const row of rows) await insert.run(...columns.map((column) => row[column]));
        if (table === "products") {
          const update = db.prepare("UPDATE products SET nombre = ?, imagen = ?, stock = ?, activo = ? WHERE id = ?");
          for (const row of rows) await update.run(row.nombre, row.imagen, row.stock, row.activo, row.id);
        }
        console.log(`Migrados ${rows.length} registros de ${table}.`);
      }
    })();
    fs.writeFileSync(marker, "ok\n");
    console.log("La base SQLite anterior se copió a MySQL de XAMPP; el archivo original se conservó.");
  } finally { old.close(); await db.close(); }
})().catch((e) => { console.error("No se pudo copiar la base anterior:", e.message); process.exitCode = 1; });
