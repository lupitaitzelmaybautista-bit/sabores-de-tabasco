"use strict";
const { descontarInventario } = require("./db");

/**
 * ÚNICO lugar (junto con el webhook de Stripe) donde un pedido pasa a "pagado".
 * Solo se llama con datos que el servidor obtuvo DIRECTAMENTE del proveedor (nunca con datos del navegador).
 * Idempotente: confirmar dos veces el mismo pago no descuenta el inventario dos veces.
 */
async function confirmarPago(db, pedidoId, { metodo, centavos, moneda, pagoId }) {
  return db.transaction(async () => {
    const o = await db.prepare("SELECT * FROM orders WHERE id = ? AND metodo = ? FOR UPDATE").get(pedidoId, metodo);
    if (!o) return "no_encontrado";
    if (o.status === "pagado") return "ya_pagado";
    if (o.status !== "pendiente") return "estado_no_valido";
    if (centavos !== o.total_cents || String(moneda).toUpperCase() !== "MXN") {
      await db.prepare("UPDATE orders SET status = 'revisar' WHERE id = ?").run(o.id);   // monto distinto: revisión manual
      console.error("Pago: el monto no coincide con el pedido", o.id);
      return "monto_distinto";
    }
    await db.prepare("UPDATE orders SET status = 'pagado', paid_at = datetime('now'), pago_id = ? WHERE id = ?").run(String(pagoId), o.id);
    const items = await db.prepare("SELECT product_id, qty FROM order_items WHERE order_id = ?").all(o.id);
    await descontarInventario(db, items, `Venta (pedido ${o.id.slice(0, 8)})`);
    return "pagado";
  })();
}

module.exports = { confirmarPago };


