"use strict";
const crypto = require("crypto");
const express = require("express");
const rateLimit = require("express-rate-limit");
const { z } = require("zod");
const { calcularPedido } = require("../pricing");
const { aplicarPagoMP, UUID } = require("./pagos");

const limiter = (limit, windowMs) =>
  rateLimit({ windowMs, limit, standardHeaders: "draft-7", legacyHeaders: false, message: { mensaje: "Demasiadas solicitudes. Inténtalo más tarde." } });

const text = (min, max, msg) => z.string().trim().min(min, msg).max(max);
const checkoutSchema = z.object({
  items: z.array(z.object({ id: z.string().max(60), qty: z.number().int().min(1).max(99) })).min(1, "Tu carrito está vacío.").max(30),
  cliente: z.object({
    correo: z.string().trim().toLowerCase().max(254).email("Escribe un correo electrónico válido."),
    nombre: text(1, 80, "Escribe tu nombre."),
    apellidos: text(1, 80, "Escribe tus apellidos."),
    telefono: z.string().transform((s) => s.replace(/\D/g, "")).refine((s) => s.length === 10, "El teléfono debe tener 10 dígitos."),
    entrega: z.enum(["domicilio", "paqueteria"], { message: "Elige entrega a domicilio o paquetería." }),
    direccion: text(5, 200, "Escribe la dirección de entrega."),
    referencia: z.string().trim().max(200).optional().default(""),
    cp: z.string().trim().regex(/^\d{5}$/, "El código postal debe tener 5 dígitos."),
    ciudad: text(1, 100, "Escribe la ciudad."),
    estado: text(1, 100, "Escribe el estado."),
  }),
  nota: z.string().trim().max(300).optional().default(""),
  metodo: z.enum(["tarjeta", "paypal", "mercadopago"], { message: "Elige un método de pago válido." }).optional().default("tarjeta"),
});

const NOMBRE_METODO = { tarjeta: "El pago con tarjeta", paypal: "El pago con PayPal", mercadopago: "El pago con Mercado Pago" };
/** Solo se acepta que el cliente sea enviado a las páginas oficiales de cada proveedor. */
const DESTINO_VALIDO = { tarjeta: /^https:\/\/([\w-]+\.)*stripe\.(com|test)\//, paypal: /^https:\/\/([\w-]+\.)*paypal\.com\//, mercadopago: /^https:\/\/([\w-]+\.)*mercadopago\.(com\.mx|com)\// };

function tiendaRouter({ db, config, stripe, paypal = null, mercadopago = null }) {
  const proveedor = { tarjeta: stripe, paypal, mercadopago };
  const ultimaRevision = new Map();
  const POCOS = (config.inventario && config.inventario.pocos) || 50;
  const r = express.Router();

  /* Qué dulces están disponibles (sin revelar cantidades exactas). */
  r.get("/productos", async (_req, res) => {
    const rows = await db.prepare("SELECT id, nombre, imagen, descripcion, orden, stock, activo FROM products ORDER BY orden, nombre").all();
    res.json({ productos: rows.map((p) => ({ id: p.id, nombre: p.nombre, imagen: p.imagen, descripcion: p.descripcion || "", orden: p.orden, activo: !!p.activo, agotado: p.stock !== null && p.stock <= 0, pocos: p.stock !== null && p.stock > 0 && p.stock <= POCOS })) });
  });

  r.post("/checkout", limiter(20, 3600000), async (req, res, next) => {
    try {
      const p = checkoutSchema.safeParse(req.body);
      if (!p.success) return res.status(400).json({ mensaje: p.error.issues[0].message });
      const metodo = p.data.metodo;
      if (!proveedor[metodo]) return res.status(503).json({ mensaje: `${NOMBRE_METODO[metodo]} todavía no está disponible en el servidor. No se realizó ningún cobro. Elige otro método o envía tu pedido por WhatsApp.` });

      // Unir duplicados y buscar cada producto en la base de datos del servidor (el navegador NO manda precios).
      const qtyById = new Map();
      for (const it of p.data.items) qtyById.set(it.id, (qtyById.get(it.id) || 0) + it.qty);
      const lines = [];
      for (const [id, qty] of qtyById) {
        const prod = await db.prepare("SELECT id, nombre, stock, activo FROM products WHERE id = ?").get(id);
        if (!prod || !prod.activo) return res.status(400).json({ mensaje: "Uno de los dulces ya no está disponible. Revisa tu carrito." });
        if (prod.stock !== null && qty > prod.stock) {
          return res.status(409).json({ mensaje: prod.stock === 0 ? `"${prod.nombre}" está agotado.` : `Solo quedan ${prod.stock} de "${prod.nombre}".` });
        }
        lines.push({ product_id: prod.id, nombre: prod.nombre, qty });
      }
      const total = lines.reduce((s, l) => s + l.qty, 0);
      if (total > 500) return res.status(400).json({ mensaje: "Para pedidos tan grandes, escríbenos por WhatsApp." });
      const precio = calcularPedido(total, config.precios);
      const c = p.data.cliente;
      const id = crypto.randomUUID();

      await db.transaction(async () => {
        await db.prepare(`INSERT INTO orders (id, user_id, email, nombre, apellidos, telefono, entrega, direccion, referencia, cp, ciudad, estado, nota,
                    subtotal_cents, envio_cents, iva_cents, total_cents, status, metodo) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?, 'pendiente', ?)`)
          .run(id, req.user ? req.user.id : null, c.correo, c.nombre, c.apellidos, c.telefono, c.entrega, c.direccion, c.referencia, c.cp, c.ciudad, c.estado,
               p.data.nota, precio.subtotalCents, precio.envioCents, precio.ivaCents, precio.totalCents, metodo);
        const ins = db.prepare("INSERT INTO order_items (order_id, product_id, nombre, qty, unit_cents) VALUES (?,?,?,?,?)");
        for (const l of lines) await ins.run(id, l.product_id, l.nombre, l.qty, precio.unitCents);
      })();

      const fallo = async (detalle) => {
        await db.prepare("UPDATE orders SET status = 'error' WHERE id = ?").run(id);
        console.error(`${metodo}: no se pudo iniciar el pago:`, detalle);
        return res.status(502).json({ mensaje: "No pudimos iniciar el pago. No se realizó ningún cobro. Inténtalo de nuevo o usa WhatsApp." });
      };
      const datosPago = { pedidoId: id, lineas: lines, unitCents: precio.unitCents, envioCents: precio.envioCents, ivaCents: precio.ivaCents, totalCents: precio.totalCents, ivaPorcentaje: config.precios.ivaPorcentaje };

      if (metodo === "paypal" || metodo === "mercadopago") {
        let orden;
        try {
          orden = metodo === "paypal"
            ? await paypal.crearOrden({ ...datosPago, correo: c.correo })
            : await mercadopago.crearPreferencia({ ...datosPago, cliente: c });
        } catch (e) { return fallo(e && e.message); }
        if (!orden || !orden.id || typeof orden.url !== "string" || !DESTINO_VALIDO[metodo].test(orden.url)) return fallo("respuesta inesperada");
        try { await db.prepare("UPDATE orders SET pago_ref = ? WHERE id = ?").run(orden.id, id); } catch { return fallo("referencia repetida"); }
        return res.json({ url: orden.url, pedido: id });
      }

      let session;
      try {
        session = await stripe.checkout.sessions.create({
          mode: "payment",
          // Sin "payment_method_types": Stripe muestra automáticamente los métodos activados en tu cuenta
          // (Panel de Stripe → Configuración → Métodos de pago). Cualquier tarjeta de crédito/débito aplica.
          locale: "es",
          customer_email: c.correo,
          client_reference_id: id,
          metadata: { order_id: id },
          payment_intent_data: { metadata: { order_id: id } },
          line_items: [
            ...lines.map((l) => ({
              quantity: l.qty,
              price_data: { currency: "mxn", unit_amount: precio.unitCents, product_data: { name: l.nombre } },
            })),
            ...(precio.ivaCents > 0 ? [{
              quantity: 1,
              price_data: { currency: "mxn", unit_amount: precio.ivaCents, product_data: { name: `IVA (${config.precios.ivaPorcentaje}%)` } },
            }] : []),
          ],
          shipping_options: [{
            shipping_rate_data: {
              type: "fixed_amount",
              fixed_amount: { amount: precio.envioCents, currency: "mxn" },
              display_name: precio.envioCents ? (c.entrega === "paqueteria" ? "Envío por paquetería" : "Entrega a domicilio") : "Envío gratis (mayoreo)",
            },
          }],
          success_url: `${config.baseUrl}/gracias.html?session_id={CHECKOUT_SESSION_ID}`,
          cancel_url: `${config.baseUrl}/pago.html?cancelado=1`,
        });
      } catch (e) {
        return fallo(e && e.type ? e.type : "error");
      }
      if (!session || typeof session.url !== "string" || !session.url.startsWith("https://")) return fallo("respuesta inesperada");
      await db.prepare("UPDATE orders SET stripe_session_id = ? WHERE id = ?").run(session.id, id);
      res.json({ url: session.url, pedido: id });
    } catch (e) { next(e); }
  });

  /**
   * Estado de un pedido, por el id de sesión de Stripe o por el id del pedido (ambos difíciles de adivinar).
   * Solo informa. Para Mercado Pago, si el aviso (webhook) no ha llegado, el servidor le pregunta directo a Mercado Pago.
   */
  r.get("/pedidos/estado", limiter(120, 900000), async (req, res) => {
    const sid = String(req.query.session_id || ""), pid = String(req.query.pedido || "");
    let o;
    if (UUID.test(pid)) o = await db.prepare("SELECT id, status, total_cents, metodo FROM orders WHERE id = ?").get(pid);
    else if (/^cs_[A-Za-z0-9_]{10,200}$/.test(sid)) o = await db.prepare("SELECT id, status, total_cents, metodo FROM orders WHERE stripe_session_id = ?").get(sid);
    else return res.status(400).json({ mensaje: "Pedido no válido." });
    if (!o) return res.status(404).json({ mensaje: "No encontramos ese pedido." });
    if (o.status === "pendiente" && o.metodo === "mercadopago" && mercadopago && Date.now() - (ultimaRevision.get(o.id) || 0) > 3000) {
      ultimaRevision.set(o.id, Date.now());
      if (ultimaRevision.size > 500) ultimaRevision.clear();
      try {
        for (const pago of await mercadopago.buscarPagos(o.id)) await aplicarPagoMP(db, pago);
        o = await db.prepare("SELECT id, status, total_cents, metodo FROM orders WHERE id = ?").get(o.id);
      } catch (e) { console.error("Mercado Pago: no se pudo consultar:", e && e.message); }
    }
    res.json({ estado: o.status, total: o.total_cents / 100 });
  });

  return r;
}

module.exports = { tiendaRouter };

