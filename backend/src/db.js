"use strict";
const { Database } = require("./mysql");
const CATALOGO = [
  ["coco-negro", "Dulce de coco negro", "img/coco-negro.jpg", "Dulce tradicional de Tabasco de coco negro."], ["coco-blanco", "Dulce de coco blanco", "img/coco-blanco.jpg", "Dulce tradicional de Tabasco de coco blanco."],
  ["cocoyol", "Dulce de cocoyol", "img/cocoyol.jpg", "Dulce tradicional de Tabasco hecho con cocoyol, un fruto de la región."], ["melcocha", "Dulce de melcocha", "img/melcocha.jpg", "Dulce tradicional de Tabasco: melcocha."],
  ["limon-chichita", "Dulce de limón chichita", "img/limon-chichita.jpg", "Dulce tradicional de Tabasco de limón chichita."], ["leche", "Dulce de leche", "img/leche.jpg", "Dulce tradicional de Tabasco de leche."],
  ["limon-real-seco", "Dulce de limón real seco (azucarado)", "img/limon-real-seco.jpg", "Dulce tradicional de Tabasco de limón real, seco y azucarado."], ["limon-real-miel", "Dulce de limón real con miel", "img/limon-real-miel.jpg", "Dulce tradicional de Tabasco de limón real con miel."],
  ["surtidos", "Dulces surtidos", "img/surtidos.jpg", "Surtido de dulces tradicionales de Tabasco."], ["papaya-grande", "Dulce de papaya grande", "img/papaya-grande.jpg", "Dulce tradicional de Tabasco de papaya, en piezas grandes."],
  ["nance", "Dulce de nance", "img/nance.jpg", "Dulce tradicional de Tabasco hecho con nance, un fruto de la región."], ["papaya-oreja-de-mico", "Dulce de papaya oreja de mico", "img/papaya-oreja-de-mico.jpg", "Dulce tradicional de Tabasco de papaya, en forma de oreja de mico."], ["calabaza", "Dulce de calabaza", "img/calabaza.jpg", "Dulce tradicional de Tabasco de calabaza."],
];
async function openDb(config) {
  const db = new Database(config.mysql);
  await db.query("SELECT 1");
  const inicial = (config.inventario && config.inventario.inicial) || 500;
  await asegurarColumnas(db);
  // Dulces nuevos: se crean con 500. Los que ya existen conservan su nombre, existencias y demás ajustes.
  const ins = db.prepare("INSERT INTO products (id, nombre, imagen, stock, descripcion, orden) VALUES (?, ?, ?, ?, ?, ?) ON DUPLICATE KEY UPDATE descripcion = COALESCE(descripcion, VALUES(descripcion)), orden = IF(orden = 0, VALUES(orden), orden)");
  await db.transaction(async () => { let i = 0; for (const p of CATALOGO) await ins.run(p[0], p[1], p[2], inicial, p[3], ++i); })();
  await fijarExistenciaInicial(db, inicial);
  return db;
}
/* Una sola vez: los dulces que no llevaban control de inventario (stock vacío) pasan a tener 500.
   Se marca con un archivo para no volver a tocar el inventario en los siguientes arranques. */
/* Agrega a la tabla "products" las columnas descripcion y orden si todavía no existen (bases de datos creadas antes). */
async function asegurarColumnas(db) {
  const tiene = async (col) => (await db.prepare("SELECT COUNT(*) AS n FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'products' AND column_name = ?").get(col)).n > 0;
  if (!(await tiene("descripcion"))) await db.query("ALTER TABLE products ADD COLUMN descripcion TEXT NULL");
  if (!(await tiene("orden"))) await db.query("ALTER TABLE products ADD COLUMN orden INT NOT NULL DEFAULT 0");
}
async function fijarExistenciaInicial(db, inicial) {
  const fs = require("fs"), path = require("path");
  const marker = path.join(__dirname, "..", "data", "existencia-inicial.flag");
  if (fs.existsSync(marker)) return;
  const sin = await db.prepare("SELECT id FROM products WHERE stock IS NULL").all();
  const upd = db.prepare("UPDATE products SET stock = ? WHERE id = ? AND stock IS NULL");
  const mov = db.prepare("INSERT INTO inventory_movements (product_id, cambio, stock_resultante, motivo) VALUES (?, ?, ?, ?)");
  await db.transaction(async () => {
    for (const p of sin) { const r = await upd.run(inicial, p.id); if (r.changes) await mov.run(p.id, inicial, inicial, "Existencia inicial"); }
  })();
  try { fs.mkdirSync(path.dirname(marker), { recursive: true }); fs.writeFileSync(marker, new Date().toISOString()); } catch (e) { console.error("No se pudo guardar existencia-inicial.flag:", e.message); }
}
async function descontarInventario(db, items, motivo) {
  const get = db.prepare("SELECT stock FROM products WHERE id = ?"), set = db.prepare("UPDATE products SET stock = ? WHERE id = ?");
  const mov = db.prepare("INSERT INTO inventory_movements (product_id, cambio, stock_resultante, motivo) VALUES (?, ?, ?, ?)");
  for (const it of items) { const row = await get.get(it.product_id); if (!row || row.stock === null) continue;
    const nuevo = Math.max(0, row.stock - it.qty); await set.run(nuevo, it.product_id); await mov.run(it.product_id, nuevo - row.stock, nuevo, motivo); }
}
module.exports = { openDb, descontarInventario, CATALOGO };
