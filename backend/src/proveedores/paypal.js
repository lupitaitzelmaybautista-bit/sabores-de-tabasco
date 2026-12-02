"use strict";
const { pedir, aCentavos, aPesos } = require("./http");

const BASES = { sandbox: "https://api-m.sandbox.paypal.com", live: "https://api-m.paypal.com" };

/** Cliente mínimo de PayPal Orders v2 (sin SDK). El secreto vive solo en el servidor. */
function crearPayPal({ clientId, clientSecret, env = "sandbox", webhookId = "" }, { baseUrl, marca = "Sabores de Tabasco" }) {
  const base = BASES[env] || BASES.sandbox;
  let token = null, vence = 0;

  async function accessToken() {
    if (token && Date.now() < vence - 60000) return token;
    const r = await pedir(`${base}/v1/oauth2/token`, {
      method: "POST",
      headers: { Authorization: "Basic " + Buffer.from(`${clientId}:${clientSecret}`).toString("base64"), "Content-Type": "application/x-www-form-urlencoded" },
      body: "grant_type=client_credentials",
    });
    if (!r.ok || !r.json || !r.json.access_token) throw new Error("PayPal rechazó las credenciales.");
    token = r.json.access_token; vence = Date.now() + (Number(r.json.expires_in) || 300) * 1000;
    return token;
  }
  const auth = async (extra = {}) => ({ Authorization: `Bearer ${await accessToken()}`, "Content-Type": "application/json", ...extra });

  /** Normaliza una orden de PayPal a lo que necesitamos para confirmar un pago. */
  function resumen(o) {
    const pu = o && o.purchase_units && o.purchase_units[0];
    const cap = pu && pu.payments && pu.payments.captures && pu.payments.captures[0];
    return {
      id: o && o.id, estado: o && o.status,
      customId: (cap && cap.custom_id) || (pu && pu.custom_id) || null,
      captura: cap ? { id: cap.id, estado: cap.status, centavos: aCentavos(cap.amount && cap.amount.value), moneda: cap.amount && cap.amount.currency_code } : null,
    };
  }

  return {
    nombre: "paypal",
    async crearOrden({ pedidoId, lineas, unitCents, envioCents, ivaCents, totalCents, ivaPorcentaje, correo }) {
      const itemTotal = lineas.reduce((s, l) => s + l.qty * unitCents, 0);
      const r = await pedir(`${base}/v2/checkout/orders`, {
        method: "POST",
        headers: await auth({ "PayPal-Request-Id": `sdt-${pedidoId}` }),
        body: JSON.stringify({
          intent: "CAPTURE",
          purchase_units: [{
            reference_id: pedidoId, custom_id: pedidoId, description: `Pedido ${marca}`.slice(0, 127), soft_descriptor: "SABORES TABASCO",
            amount: {
              currency_code: "MXN", value: aPesos(totalCents),
              breakdown: {
                item_total: { currency_code: "MXN", value: aPesos(itemTotal) },
                shipping: { currency_code: "MXN", value: aPesos(envioCents) },
                tax_total: { currency_code: "MXN", value: aPesos(ivaCents) },
              },
            },
            items: lineas.map((l) => ({ name: l.nombre.slice(0, 127), quantity: String(l.qty), unit_amount: { currency_code: "MXN", value: aPesos(unitCents) }, category: "PHYSICAL_GOODS" })),
          }],
          payment_source: { paypal: {
            email_address: correo,
            experience_context: {
              brand_name: marca, locale: "es-MX", user_action: "PAY_NOW", shipping_preference: "NO_SHIPPING",
              return_url: `${baseUrl}/api/pagos/paypal/retorno?pedido=${pedidoId}`,
              cancel_url: `${baseUrl}/pago.html?cancelado=1`,
            },
          } },
        }),
      });
      if (!r.ok || !r.json || !r.json.id) throw new Error("PayPal no creó la orden.");
      const link = (r.json.links || []).find((l) => l.rel === "payer-action" || l.rel === "approve");
      return { id: r.json.id, url: link && link.href };
    },
    /** Cobra una orden ya aprobada por el cliente. Si ya estaba cobrada, solo la consulta. */
    async capturar(paypalOrderId) {
      const r = await pedir(`${base}/v2/checkout/orders/${encodeURIComponent(paypalOrderId)}/capture`, {
        method: "POST", headers: await auth({ "PayPal-Request-Id": `sdt-cap-${paypalOrderId}` }), body: "{}",
      });
      if (r.ok && r.json) return resumen(r.json);
      const yaCobrada = r.status === 422 && r.json && (r.json.details || []).some((d) => d.issue === "ORDER_ALREADY_CAPTURED");
      if (yaCobrada) return this.consultar(paypalOrderId);
      throw new Error("PayPal no pudo cobrar la orden.");
    },
    async consultar(paypalOrderId) {
      const r = await pedir(`${base}/v2/checkout/orders/${encodeURIComponent(paypalOrderId)}`, { headers: await auth() });
      if (!r.ok || !r.json) throw new Error("PayPal no devolvió la orden.");
      return resumen(r.json);
    },
    /** Verifica la firma de un webhook con la API de PayPal (necesita PAYPAL_WEBHOOK_ID). */
    async verificarWebhook(headers, evento) {
      if (!webhookId) return false;
      const h = (n) => headers[n] || "";
      if (!h("paypal-transmission-id") || !h("paypal-transmission-sig")) return false;
      const r = await pedir(`${base}/v1/notifications/verify-webhook-signature`, {
        method: "POST", headers: await auth(),
        body: JSON.stringify({
          auth_algo: h("paypal-auth-algo"), cert_url: h("paypal-cert-url"), transmission_id: h("paypal-transmission-id"),
          transmission_sig: h("paypal-transmission-sig"), transmission_time: h("paypal-transmission-time"), webhook_id: webhookId, webhook_event: evento,
        }),
      });
      return !!(r.ok && r.json && r.json.verification_status === "SUCCESS");
    },
  };
}
module.exports = { crearPayPal };
