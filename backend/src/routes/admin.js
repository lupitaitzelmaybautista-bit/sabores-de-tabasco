"use strict";
const express = require("express");
const { z } = require("zod");
const S = require("../security");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const idParam = z.coerce.number().int().positive();
const nombreProd = z.string().trim().min(1, "Escribe el nombre del dulce.").max(80, "El nombre es muy largo (máximo 80 letras).");
const descProd = z.string().trim().max(500, "La descripción es muy larga (máximo 500 letras).");
const imagenProd = z.string().regex(/^img\/(?:subidas\/)?[\w.-]+\.(?:jpg|png|webp)$/i, "Foto no válida.");
const FOTOS = { "image/jpeg": ["jpg", (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff], "image/png": ["png", (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))],
  "image/webp": ["webp", (b) => b.subarray(0, 4).toString("latin1") === "RIFF" && b.subarray(8, 12).toString("latin1") === "WEBP"] };
const slug = (t) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 50) || "dulce";
const newUser = z.object({
  nombre: z.string().trim().min(1, "Escribe el nombre.").max(80),
  email: z.string().trim().toLowerCase().max(254).email("El correo electrónico no es válido."),
  password: z.string().min(8, "La contraseña debe tener al menos 8 caracteres.").max(128),
  rol: z.enum(["cliente", "admin"]).default("cliente"),
});

function adminRouter({ db, config }) {
  const r = express.Router();
  r.use(S.requireAdmin);
  const admins = async () => (await db.prepare("SELECT COUNT(*) n FROM users WHERE rol = 'admin'").get()).n;
  const bad = (res, m, code = 400) => res.status(code).json({ mensaje: m });

  /* ---------- Usuarios ---------- */
  r.get("/usuarios", async (_req, res) => {
    res.json({ usuarios: await db.prepare("SELECT id, nombre, email, rol, created_at, (google_sub IS NOT NULL) AS google FROM users ORDER BY id").all() });
  });

  r.post("/usuarios", async (req, res, next) => {
    try {
      const p = newUser.safeParse(req.body);
      if (!p.success) return bad(res, p.error.issues[0].message);
      if (await db.prepare("SELECT 1 FROM users WHERE email = ?").get(p.data.email)) return bad(res, "Ese correo ya tiene una cuenta.", 409);
      const info = await db.prepare("INSERT INTO users (email, nombre, password_hash, rol) VALUES (?,?,?,?)")
        .run(p.data.email, p.data.nombre, await S.hashPassword(p.data.password), p.data.rol);
      res.status(201).json({ id: Number(info.lastInsertRowid) });
    } catch (e) { next(e); }
  });

  r.patch("/usuarios/:id", async (req, res) => {
    const id = idParam.safeParse(req.params.id), rol = z.enum(["cliente", "admin"]).safeParse(req.body && req.body.rol);
    if (!id.success || !rol.success) return bad(res, "Datos no válidos.");
    const u = await db.prepare("SELECT id, rol FROM users WHERE id = ?").get(id.data);
    if (!u) return bad(res, "Usuario no encontrado.", 404);
    if (u.rol === "admin" && rol.data !== "admin" && await admins() <= 1) return bad(res, "Debe quedar al menos un administrador.", 409);
    await db.prepare("UPDATE users SET rol = ? WHERE id = ?").run(rol.data, u.id);
    if (u.id === req.user.id && rol.data !== "admin") await db.prepare("DELETE FROM sessions WHERE user_id = ?").run(u.id);
    res.json({ ok: true });
  });

  r.delete("/usuarios/:id", async (req, res) => {
    const id = idParam.safeParse(req.params.id);
    if (!id.success) return bad(res, "Datos no válidos.");
    if (id.data === req.user.id) return bad(res, "No puedes eliminar tu propia cuenta.", 409);
    const u = await db.prepare("SELECT id, rol FROM users WHERE id = ?").get(id.data);
    if (!u) return bad(res, "Usuario no encontrado.", 404);
    if (u.rol === "admin" && await admins() <= 1) return bad(res, "No se puede eliminar al único administrador.", 409);
    await db.prepare("DELETE FROM users WHERE id = ?").run(u.id);   // sus sesiones se borran en cascada; sus pedidos se conservan
    res.json({ ok: true });
  });

  /* ---------- Inventario ---------- */
  r.get("/inventario", async (_req, res) => {
    res.json({ pocos: (config.inventario && config.inventario.pocos) || 50, productos: (await db.prepare("SELECT id, nombre, imagen, descripcion, stock, activo FROM products ORDER BY orden, nombre").all()).map((p) => ({ ...p, activo: !!p.activo })) });
  });

  // Fijar existencia (número) o quitar el control de inventario (null) y/o ocultar/mostrar el dulce.
  r.put("/inventario/:id", async (req, res) => {
    const p = z.object({ stock: z.number().int().min(0).max(1000000).nullable().optional(), activo: z.boolean().optional(), nombre: nombreProd.optional(), descripcion: descProd.optional(), imagen: imagenProd.optional() }).safeParse(req.body);
    if (!p.success) return bad(res, "Datos no válidos.");
    const prod = await db.prepare("SELECT id, stock FROM products WHERE id = ?").get(String(req.params.id).slice(0, 60));
    if (!prod) return bad(res, "Dulce no encontrado.", 404);
    await db.transaction(async () => {
      if (p.data.stock !== undefined) {
        await db.prepare("UPDATE products SET stock = ? WHERE id = ?").run(p.data.stock, prod.id);
        if (p.data.stock !== null) {
          await db.prepare("INSERT INTO inventory_movements (product_id, cambio, stock_resultante, motivo, user_id) VALUES (?,?,?,?,?)")
            .run(prod.id, p.data.stock - (prod.stock || 0), p.data.stock, "Existencia fijada por el administrador", req.user.id);
        }
      }
      if (p.data.activo !== undefined) await db.prepare("UPDATE products SET activo = ? WHERE id = ?").run(p.data.activo ? 1 : 0, prod.id);
      if (p.data.nombre !== undefined) await db.prepare("UPDATE products SET nombre = ? WHERE id = ?").run(p.data.nombre, prod.id);
      if (p.data.descripcion !== undefined) await db.prepare("UPDATE products SET descripcion = ? WHERE id = ?").run(p.data.descripcion, prod.id);
      if (p.data.imagen !== undefined) await db.prepare("UPDATE products SET imagen = ? WHERE id = ?").run(p.data.imagen, prod.id);
    })();
    res.json({ ok: true });
  });

  // Sumar o restar existencias (ej. +50 al llegar mercancía).
  r.post("/inventario/:id/ajuste", async (req, res) => {
    const p = z.object({ cambio: z.number().int().min(-1000000).max(1000000).refine((n) => n !== 0, "El cambio no puede ser 0."), motivo: z.string().trim().max(200).optional().default("") }).safeParse(req.body);
    if (!p.success) return bad(res, p.error.issues[0].message);
    const prod = await db.prepare("SELECT id, stock FROM products WHERE id = ?").get(String(req.params.id).slice(0, 60));
    if (!prod) return bad(res, "Dulce no encontrado.", 404);
    if (prod.stock === null) return bad(res, "Este dulce no lleva inventario. Primero fija su existencia.", 409);
    const nuevo = prod.stock + p.data.cambio;
    if (nuevo < 0) return bad(res, `No puedes restar tanto: solo hay ${prod.stock}.`, 409);
    await db.transaction(async () => {
      await db.prepare("UPDATE products SET stock = ? WHERE id = ?").run(nuevo, prod.id);
      await db.prepare("INSERT INTO inventory_movements (product_id, cambio, stock_resultante, motivo, user_id) VALUES (?,?,?,?,?)")
        .run(prod.id, p.data.cambio, nuevo, p.data.motivo || "Ajuste del administrador", req.user.id);
    })();
    res.json({ stock: nuevo });
  });

  // Subir la foto de un dulce (se manda el archivo tal cual; se revisa que de verdad sea una imagen).
  r.post("/imagen", express.raw({ type: Object.keys(FOTOS), limit: "4mb" }), async (req, res, next) => {
    try {
      const tipo = (req.get("content-type") || "").split(";")[0].trim().toLowerCase(), f = FOTOS[tipo];
      if (!f || !Buffer.isBuffer(req.body) || !req.body.length) return bad(res, "Elige una foto JPG, PNG o WEBP de máximo 4 MB.", 415);
      if (!f[1](req.body)) return bad(res, "El archivo no parece ser una imagen válida.", 415);
      const dir = path.join(config.frontendDir, "img", "subidas");
      await fs.promises.mkdir(dir, { recursive: true });
      const nombre = `${Date.now().toString(36)}-${crypto.randomBytes(5).toString("hex")}.${f[0]}`;
      await fs.promises.writeFile(path.join(dir, nombre), req.body);
      res.status(201).json({ imagen: `img/subidas/${nombre}` });
    } catch (e) { next(e); }
  });

  // Agregar un dulce nuevo al catálogo.
  r.post("/productos", async (req, res, next) => {
    try {
      const p = z.object({ nombre: nombreProd, descripcion: descProd.optional().default(""), imagen: imagenProd.optional().default("img/logo.jpg"),
        stock: z.number().int().min(0).max(1000000).nullable().optional().default((config.inventario && config.inventario.inicial) || 500) }).safeParse(req.body);
      if (!p.success) return bad(res, p.error.issues[0].message);
      if (await db.prepare("SELECT 1 FROM products WHERE LOWER(nombre) = LOWER(?)").get(p.data.nombre)) return bad(res, "Ya existe un dulce con ese nombre.", 409);
      let id = slug(p.data.nombre), n = 2;
      while (await db.prepare("SELECT 1 FROM products WHERE id = ?").get(id)) id = `${slug(p.data.nombre).slice(0, 46)}-${n++}`;
      const orden = ((await db.prepare("SELECT MAX(orden) AS m FROM products").get()).m || 0) + 1;
      await db.transaction(async () => {
        await db.prepare("INSERT INTO products (id, nombre, imagen, descripcion, stock, orden) VALUES (?,?,?,?,?,?)").run(id, p.data.nombre, p.data.imagen, p.data.descripcion, p.data.stock, orden);
        if (p.data.stock) await db.prepare("INSERT INTO inventory_movements (product_id, cambio, stock_resultante, motivo, user_id) VALUES (?,?,?,?,?)").run(id, p.data.stock, p.data.stock, "Dulce nuevo", req.user.id);
      })();
      res.status(201).json({ id });
    } catch (e) { next(e); }
  });

  // Borrar un dulce. Si ya tiene pedidos no se puede borrar (para no perder el historial): conviene ocultarlo.
  r.delete("/productos/:id", async (req, res) => {
    const prod = await db.prepare("SELECT id FROM products WHERE id = ?").get(String(req.params.id).slice(0, 60));
    if (!prod) return bad(res, "Dulce no encontrado.", 404);
    if (await db.prepare("SELECT 1 FROM order_items WHERE product_id = ? LIMIT 1").get(prod.id)) return bad(res, "Este dulce ya tiene pedidos, así que no se puede borrar. Quita la palomita de \"Visible\" para ocultarlo de la tienda.", 409);
    await db.transaction(async () => {
      await db.prepare("DELETE FROM inventory_movements WHERE product_id = ?").run(prod.id);
      await db.prepare("DELETE FROM products WHERE id = ?").run(prod.id);
    })();
    res.json({ ok: true });
  });

  /* ---------- Pedidos (solo lectura) ---------- */
  r.get("/pedidos", async (_req, res) => {
    const rows = await db.prepare(`SELECT id, created_at, status, nombre, apellidos, email, telefono, entrega, ciudad, estado, total_cents, metodo,
                             (SELECT SUM(qty) FROM order_items WHERE order_id = orders.id) AS dulces FROM orders ORDER BY created_at DESC LIMIT 100`).all();
    res.json({ pedidos: rows.map((o) => ({ ...o, total: o.total_cents / 100 })) });
  });

  return r;
}

module.exports = { adminRouter };


