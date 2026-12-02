"use strict";
const crypto = require("crypto");
const { pedir, aCentavos } = require("./http");

const API = "https://api.mercadopago.com";

/**
 * Verifica la firma "x-signature" de una notificación de Mercado Pago.
 * Plantilla firmada: "id:<data.id>;request-id:<x-request-id>;ts:<ts>;" con HMAC-SHA256 y tu clave secreta de webhooks.
 */
function firmaValida({ secreto, firma, requestId, dataId }) {
  if (!secreto || !firma || !requestId || !dataId) return false;
  const partes = Object.fromEntries(String(firma).split(",").map((p) => { const i = p.indexOf("="); return [p.slice(0, i).trim(), p.slice(i + 1).trim()]; }));
  if (!partes.ts || !partes.v1) return false;
  const id = /^[A-Za-z0-9]+$/.test(dataId) ? dataId.toLowerCase() : dataId;
  const esperado = crypto.createHmac("sha256", secreto).update(`id:${id};request-id:${requestId};ts:${partes.ts};`).digest("hex");
  const a = Buffer.from(esperado), b = Buffer.from(partes.v1);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/** Cliente mínimo de Mercado Pago Checkout Pro (sin SDK). El Access Token vive solo en el servidor. */
function crearMercadoPago({ accessToken, webhookSecret = "" }, { baseUrl }) {
  const cabeceras = (extra = {}) => ({ Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json", ...extra });
  const https = baseUrl.startsWith("https://");
  const normaliza = (p) => ({
    id: String(p.id), estado: p.status, referencia: p.external_reference || null,
    centavos: aCentavos(p.transaction_amount), moneda: p.currency_id,
  });

  return {
    nombre: "mercadopago",
    firmaValida: (datos) => firmaValida({ secreto: webhookSecret, ...datos }),
    tieneSecretoWebhook: !!webhookSecret,
    async crearPreferencia({ pedidoId, lineas, unitCents, envioCents, ivaCents, ivaPorcentaje, cliente }) {
      const peso = (c) => Number((c / 100).toFixed(2));
      const items = lineas.map((l) => ({ id: l.product_id, title: l.nombre.slice(0, 250), quantity: l.qty, unit_price: peso(unitCents), currency_id: "MXN" }));
      if (envioCents > 0) items.push({ id: "envio", title: "Envío", quantity: 1, unit_price: peso(envioCents), currency_id: "MXN" });
      if (ivaCents > 0) items.push({ id: "iva", title: `IVA (${ivaPorcentaje}%)`, quantity: 1, unit_price: peso(ivaCents), currency_id: "MXN" });
      const retorno = `${baseUrl}/gracias.html?pedido=${pedidoId}`;
      const body = {
        items, external_reference: pedidoId, statement_descriptor: "SABORES TABASCO",
        payer: { email: cliente.correo, name: cliente.nombre, surname: cliente.apellidos },
        back_urls: { success: retorno, pending: retorno, failure: `${baseUrl}/pago.html?cancelado=1` },
        // Mercado Pago solo acepta notificaciones y auto-retorno hacia direcciones públicas con https.
        ...(https ? { notification_url: `${baseUrl}/api/webhooks/mercadopago`, auto_return: "approved" } : {}),
      };
      const r = await pedir(`${API}/checkout/preferences`, { method: "POST", headers: cabeceras({ "X-Idempotency-Key": `sdt-${pedidoId}` }), body: JSON.stringify(body) });
      if (!r.ok || !r.json || !r.json.id) throw new Error("Mercado Pago no creó la preferencia.");
      // Con credenciales de prueba (TEST-…) Mercado Pago devuelve también sandbox_init_point; init_point funciona en ambos casos.
      return { id: String(r.json.id), url: r.json.init_point };
    },
    async obtenerPago(id) {
      const r = await pedir(`${API}/v1/payments/${encodeURIComponent(id)}`, { headers: cabeceras() });
      if (!r.ok || !r.json) throw new Error("Mercado Pago no devolvió el pago.");
      return normaliza(r.json);
    },
    /** Pagos asociados a un pedido (por external_reference). Sirve si el webhook no pudo llegar (p. ej. en tu computadora). */
    async buscarPagos(pedidoId) {
      const r = await pedir(`${API}/v1/payments/search?external_reference=${encodeURIComponent(pedidoId)}&sort=date_created&criteria=desc`, { headers: cabeceras() });
      if (!r.ok || !r.json || !Array.isArray(r.json.results)) throw new Error("Mercado Pago no devolvió pagos.");
      return r.json.results.map(normaliza);
    },
  };
}
module.exports = { crearMercadoPago, firmaValida };
