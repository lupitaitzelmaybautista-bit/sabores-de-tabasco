"use strict";
const Stripe = require("stripe");
const { descontarInventario } = require("../db");
function webhookHandler({ db, config }) {
  async function aplicar(event) {
    const s = event.data.object, orderId = s && s.metadata && s.metadata.order_id;
    if (!orderId) return;
    const o = await db.prepare("SELECT * FROM orders WHERE id = ? AND stripe_session_id = ? FOR UPDATE").get(orderId, s.id);
    if (!o) { console.warn("Webhook: pedido no encontrado", event.type); return; }
    if (event.type === "checkout.session.completed" || event.type === "checkout.session.async_payment_succeeded") {
      if (s.payment_status !== "paid" || o.status === "pagado") return;
      if (s.amount_total !== o.total_cents || String(s.currency).toLowerCase() !== "mxn") {
        await db.prepare("UPDATE orders SET status = 'revisar' WHERE id = ?").run(o.id);
        console.error("Webhook: el monto no coincide con el pedido", o.id); return;
      }
      await db.prepare("UPDATE orders SET status = 'pagado', paid_at = datetime('now'), stripe_payment_intent = ? WHERE id = ?")
        .run(typeof s.payment_intent === "string" ? s.payment_intent : null, o.id);
      const items = await db.prepare("SELECT product_id, qty FROM order_items WHERE order_id = ?").all(o.id);
      await descontarInventario(db, items, `Venta (pedido ${o.id.slice(0, 8)})`);
    } else if (event.type === "checkout.session.async_payment_failed") {
      await db.prepare("UPDATE orders SET status = 'fallido' WHERE id = ? AND status = 'pendiente'").run(o.id);
    } else if (event.type === "checkout.session.expired") {
      await db.prepare("UPDATE orders SET status = 'expirado' WHERE id = ? AND status = 'pendiente'").run(o.id);
    }
  }
  return async (req, res) => {
    if (!config.stripeWebhookSecret) return res.status(503).json({ mensaje: "Webhook no configurado." });
    let event;
    try { event = Stripe.webhooks.constructEvent(req.body, req.get("stripe-signature") || "", config.stripeWebhookSecret); }
    catch { return res.status(400).send("Firma no válida"); }
    try {
      await db.transaction(async () => {
        const seen = await db.prepare("INSERT IGNORE INTO webhook_events (id, type) VALUES (?, ?)").run(event.id, event.type);
        if (seen.changes === 0) return;
        await aplicar(event);
      })();
      res.json({ recibido: true });
    } catch (e) { console.error("Webhook: error al procesar", e && e.message); res.status(500).json({ mensaje: "Error al procesar el evento." }); }
  };
}
module.exports = { webhookHandler };

