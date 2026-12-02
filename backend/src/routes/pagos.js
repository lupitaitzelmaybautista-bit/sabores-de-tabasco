"use strict";
const express = require("express");
const rateLimit = require("express-rate-limit");
const { confirmarPago } = require("../pagos");

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const limiter = (limit, windowMs) => rateLimit({ windowMs, limit, standardHeaders: "draft-7", legacyHeaders: false, message: { mensaje: "Demasiadas solicitudes. Inténtalo más tarde." } });

/** Aplica un pago de Mercado Pago ya obtenido directamente de su API. Solo "approved" marca pagado. */
async function aplicarPagoMP(db, pago) {
  if (!pago || pago.estado !== "approved" || !pago.referencia) return null;
  return confirmarPago(db, pago.referencia, { metodo: "mercadopago", centavos: pago.centavos, moneda: pago.moneda, pagoId: pago.id });
}

/** Webhook de Mercado Pago: firma verificada, y luego se consulta el pago a Mercado Pago (no se cree en lo que trae la notificación). */
function webhookMercadoPago({ db, mercadopago }) {
  return async (req, res) => {
    if (!mercadopago || !mercadopago.tieneSecretoWebhook) return res.status(503).json({ mensaje: "Webhook no configurado." });
    const body = req.body && typeof req.body === "object" ? req.body : {};
    const dataId = String(req.query["data.id"] || (body.data && body.data.id) || "");
    const ok = mercadopago.firmaValida({ firma: req.get("x-signature"), requestId: req.get("x-request-id"), dataId });
    if (!ok) return res.status(400).send("Firma no válida");
    if ((req.query.type || body.type) !== "payment") return res.json({ recibido: true });   // otros avisos no nos interesan
    try {
      await aplicarPagoMP(db, await mercadopago.obtenerPago(dataId));
      res.json({ recibido: true });
    } catch (e) {
      console.error("Webhook Mercado Pago:", e && e.message);
      res.status(500).json({ mensaje: "Error al procesar el aviso." });   // Mercado Pago lo reintentará
    }
  };
}

/** Webhook de PayPal: firma verificada con la API de PayPal; solo PAYMENT.CAPTURE.COMPLETED marca pagado. */
function webhookPayPal({ db, paypal }) {
  return async (req, res) => {
    if (!paypal) return res.status(503).json({ mensaje: "Webhook no configurado." });
    let evento;
    try { evento = JSON.parse(req.body.toString("utf8")); } catch { return res.status(400).send("Solicitud no válida"); }
    try {
      if (!(await paypal.verificarWebhook(req.headers, evento))) return res.status(400).send("Firma no válida");
      const nuevo = (await db.prepare("INSERT OR IGNORE INTO webhook_events (id, type) VALUES (?, ?)").run(`pp:${String(evento.id).slice(0, 80)}`, String(evento.event_type).slice(0, 80))).changes;
      if (!nuevo) return res.json({ recibido: true });
      const r = evento.resource || {};
      if (evento.event_type === "PAYMENT.CAPTURE.COMPLETED" && r.status === "COMPLETED" && typeof r.custom_id === "string" && r.amount) {
        await confirmarPago(db, r.custom_id, { metodo: "paypal", centavos: Math.round(Number(r.amount.value) * 100), moneda: r.amount.currency_code, pagoId: r.id });
      } else if (evento.event_type === "PAYMENT.CAPTURE.DENIED" && typeof r.custom_id === "string") {
        await db.prepare("UPDATE orders SET status = 'fallido' WHERE id = ? AND metodo = 'paypal' AND status = 'pendiente'").run(r.custom_id);
      }
      res.json({ recibido: true });
    } catch (e) {
      console.error("Webhook PayPal:", e && e.message);
      res.status(500).json({ mensaje: "Error al procesar el aviso." });
    }
  };
}

function pagosRouter({ db, stripe, paypal, mercadopago }) {
  const r = express.Router();

  /** Qué métodos de pago están realmente configurados en el servidor (la página deshabilita los demás). */
  r.get("/metodos-pago", (_req, res) => res.json({ tarjeta: !!stripe, paypal: !!paypal, mercadopago: !!mercadopago }));

  /**
   * PayPal manda al cliente aquí después de aprobar el pago. El servidor cobra (captura) la orden con SU clave,
   * confirma monto y moneda con la respuesta de PayPal, y recién entonces marca el pedido como pagado.
   */
  r.get("/pagos/paypal/retorno", limiter(30, 900000), async (req, res) => {
    const pedido = String(req.query.pedido || ""), token = String(req.query.token || "");
    const destino = UUID.test(pedido) ? `/gracias.html?pedido=${pedido}` : "/gracias.html";
    if (!paypal || !UUID.test(pedido) || !/^[\w-]{5,64}$/.test(token)) return res.redirect(303, destino);
    const o = await db.prepare("SELECT id, status FROM orders WHERE id = ? AND metodo = 'paypal' AND pago_ref = ?").get(pedido, token);
    if (o && o.status === "pendiente") {
      try {
        const c = await paypal.capturar(token);
        if (c.captura && c.captura.estado === "COMPLETED" && c.customId === o.id) {
          await confirmarPago(db, o.id, { metodo: "paypal", centavos: c.captura.centavos, moneda: c.captura.moneda, pagoId: c.captura.id });
        }
      } catch (e) { console.error("PayPal: no se pudo cobrar:", e && e.message); }
    }
    res.redirect(303, destino);
  });
  return r;
}

module.exports = { pagosRouter, webhookMercadoPago, webhookPayPal, aplicarPagoMP, UUID };



