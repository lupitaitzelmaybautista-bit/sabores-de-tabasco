"use strict";
const { test, describe, before, after } = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("crypto");
const { boot, client, cliente } = require("./helpers");
const { crearPayPal } = require("../src/proveedores/paypal");
const { crearMercadoPago, firmaValida } = require("../src/proveedores/mercadopago");

const SECRETO_MP = "secreto_mp_de_prueba";
const firmar = (dataId, requestId = "req-1", ts = "1700000000") =>
  `ts=${ts},v1=${crypto.createHmac("sha256", SECRETO_MP).update(`id:${dataId};request-id:${requestId};ts:${ts};`).digest("hex")}`;

function falsoPayPal() {
  const f = { llamadas: [], captura: null, firmaOk: true };
  f.crearOrden = async (a) => { f.llamadas.push(a); return { id: "PPORDER12345678", url: f.url || "https://www.sandbox.paypal.com/checkoutnow?token=PPORDER12345678" }; };
  f.capturar = async () => f.captura;
  f.verificarWebhook = async () => f.firmaOk;
  return f;
}
function falsoMP() {
  const f = { llamadas: [], pago: null, busqueda: [], n: 0 };
  f.tieneSecretoWebhook = true;
  f.firmaValida = (d) => firmaValida({ secreto: SECRETO_MP, ...d });
  f.crearPreferencia = async (a) => { f.llamadas.push(a); f.n += 1; return { id: `123-abc-pref-${f.n}`, url: f.url || "https://www.mercadopago.com.mx/checkout/v1/redirect?pref_id=123-abc-pref" }; };
  f.obtenerPago = async () => f.pago;
  f.buscarPagos = async () => f.busqueda;
  return f;
}
const orden = (t, id) => t.db.prepare("SELECT * FROM orders WHERE id = ?").get(id);
const stock = (t) => t.db.prepare("SELECT stock FROM products WHERE id='nance'").get().stock;

describe("métodos de pago disponibles", () => {
  test("solo aparecen los configurados", async () => {
    const t = await boot({ noStripe: true, paypal: falsoPayPal() });
    assert.deepEqual((await client(t.base).get("/api/metodos-pago")).json, { tarjeta: false, paypal: true, mercadopago: false });
    await t.close();
  });
  test("sin el método configurado: 503, no se crea pedido ni se cobra", async () => {
    const t = await boot();
    for (const metodo of ["paypal", "mercadopago"]) {
      const r = await client(t.base).post("/api/checkout", { items: [{ id: "nance", qty: 3 }], cliente, metodo });
      assert.equal(r.status, 503); assert.match(r.json.mensaje, /No se realizó ningún cobro/);
    }
    assert.equal(t.db.prepare("SELECT COUNT(*) n FROM orders").get().n, 0);
    assert.equal((await client(t.base).post("/api/checkout", { items: [{ id: "nance", qty: 3 }], cliente, metodo: "bitcoin" })).status, 400);
    await t.close();
  });
});

describe("PayPal", () => {
  let t, pp, id;
  before(async () => {
    pp = falsoPayPal(); t = await boot({ paypal: pp });
    t.db.prepare("UPDATE products SET stock = 10 WHERE id = 'nance'").run();
    const r = await client(t.base).post("/api/checkout", { items: [{ id: "nance", qty: 3, precio: 1 }], cliente, metodo: "paypal", total: 1 });
    assert.equal(r.status, 200); id = r.json.pedido;
    assert.match(r.json.url, /^https:\/\/www\.sandbox\.paypal\.com\//);
  });
  after(() => t.close());
  const retorno = (pedido, token) => fetch(`${t.base}/api/pagos/paypal/retorno?pedido=${pedido}&token=${token}`, { redirect: "manual" });
  const cap = (extra = {}) => ({ id: "PPORDER12345678", estado: "COMPLETED", customId: id, captura: { id: "CAP123", estado: "COMPLETED", centavos: 22040, moneda: "MXN", ...extra } });

  test("el servidor calcula el monto (ignora el del navegador) y guarda el pedido pendiente", () => {
    const a = pp.llamadas[0];
    assert.equal(a.unitCents, 3000); assert.equal(a.totalCents, 22040); assert.equal(a.envioCents, 10000); assert.equal(a.ivaCents, 3040);
    const o = orden(t, id);
    assert.equal(o.metodo, "paypal"); assert.equal(o.status, "pendiente"); assert.equal(o.pago_ref, "PPORDER12345678"); assert.equal(o.total_cents, 22040);
  });
  test("volver con un token que no corresponde no cobra ni marca pagado", async () => {
    pp.captura = cap();
    const r = await retorno(id, "OTROTOKEN9999"); assert.equal(r.status, 303);
    assert.equal(orden(t, id).status, "pendiente");
  });
  test("una captura por un monto distinto queda en revisión, sin descontar inventario", async () => {
    const t2 = await boot({ paypal: pp }); t2.db.prepare("UPDATE products SET stock = 10 WHERE id='nance'").run();
    const r = await client(t2.base).post("/api/checkout", { items: [{ id: "nance", qty: 3 }], cliente, metodo: "paypal" });
    pp.captura = { ...cap(), customId: r.json.pedido, captura: { id: "CAP9", estado: "COMPLETED", centavos: 100, moneda: "MXN" } };
    await fetch(`${t2.base}/api/pagos/paypal/retorno?pedido=${r.json.pedido}&token=PPORDER12345678`, { redirect: "manual" });
    assert.equal(orden(t2, r.json.pedido).status, "revisar"); assert.equal(stock(t2), 10);
    await t2.close();
  });
  test("captura PENDING no marca pagado", async () => {
    pp.captura = cap({ estado: "PENDING" });
    await retorno(id, "PPORDER12345678");
    assert.equal(orden(t, id).status, "pendiente");
  });
  test("captura COMPLETED con el monto correcto: pagado, descuenta inventario una sola vez", async () => {
    pp.captura = cap();
    const r = await retorno(id, "PPORDER12345678");
    assert.equal(r.status, 303); assert.equal(r.headers.get("location"), `/gracias.html?pedido=${id}`);
    assert.equal(orden(t, id).status, "pagado"); assert.equal(orden(t, id).pago_id, "CAP123"); assert.equal(stock(t), 7);
    await retorno(id, "PPORDER12345678");
    assert.equal(stock(t), 7);
  });
  test("el estado se consulta por el id del pedido", async () => {
    const r = await client(t.base).get(`/api/pedidos/estado?pedido=${id}`);
    assert.deepEqual(r.json, { estado: "pagado", total: 220.4 });
    assert.equal((await client(t.base).get("/api/pedidos/estado?pedido=00000000-0000-4000-8000-000000000000")).status, 404);
    assert.equal((await client(t.base).get("/api/pedidos/estado?pedido=hola")).status, 400);
  });
  test("webhook: sin firma válida se rechaza; con firma válida marca pagado una vez", async () => {
    const t3 = await boot({ paypal: pp }); t3.db.prepare("UPDATE products SET stock = 10 WHERE id='nance'").run();
    const r = await client(t3.base).post("/api/checkout", { items: [{ id: "nance", qty: 3 }], cliente, metodo: "paypal" });
    const ev = JSON.stringify({ id: "WH-1", event_type: "PAYMENT.CAPTURE.COMPLETED", resource: { id: "CAP77", status: "COMPLETED", custom_id: r.json.pedido, amount: { value: "220.40", currency_code: "MXN" } } });
    const post = () => fetch(t3.base + "/api/webhooks/paypal", { method: "POST", headers: { "Content-Type": "application/json" }, body: ev });
    pp.firmaOk = false; assert.equal((await post()).status, 400); assert.equal(orden(t3, r.json.pedido).status, "pendiente");
    pp.firmaOk = true; assert.equal((await post()).status, 200); assert.equal(orden(t3, r.json.pedido).status, "pagado");
    await post(); assert.equal(stock(t3), 7);
    await t3.close();
  });
  test("si PayPal responde con una dirección que no es de PayPal, no se manda al cliente ahí", async () => {
    pp.url = "https://pagos-falsos.example/paypal.com/";
    const r = await client(t.base).post("/api/checkout", { items: [{ id: "nance", qty: 3 }], cliente, metodo: "paypal" });
    pp.url = null;
    assert.equal(r.status, 502); assert.equal(r.json.url, undefined);
  });
});

describe("Mercado Pago", () => {
  let t, mp, id;
  before(async () => {
    mp = falsoMP(); t = await boot({ mercadopago: mp });
    t.db.prepare("UPDATE products SET stock = 10 WHERE id = 'nance'").run();
    const r = await client(t.base).post("/api/checkout", { items: [{ id: "nance", qty: 3, precio: 1 }], cliente, metodo: "mercadopago" });
    assert.equal(r.status, 200); id = r.json.pedido;
  });
  after(() => t.close());
  const aviso = (dataId, firma, query = "type=payment") => fetch(`${t.base}/api/webhooks/mercadopago?${query}&data.id=${dataId}`, { method: "POST", headers: { "Content-Type": "application/json", ...(firma ? { "x-signature": firma, "x-request-id": "req-1" } : {}) }, body: JSON.stringify({ type: "payment", data: { id: dataId } }) });
  const pago = (extra = {}) => ({ id: "9001", estado: "approved", referencia: id, centavos: 22040, moneda: "MXN", ...extra });

  test("el servidor calcula el monto y guarda la preferencia", () => {
    const a = mp.llamadas[0];
    assert.equal(a.unitCents, 3000); assert.equal(a.totalCents, 22040); assert.equal(a.envioCents, 10000); assert.equal(a.ivaCents, 3040);
    const o = orden(t, id); assert.equal(o.metodo, "mercadopago"); assert.match(o.pago_ref, /^123-abc-pref-/); assert.equal(o.status, "pendiente");
  });
  test("un aviso sin firma o con firma falsa se rechaza", async () => {
    mp.pago = pago();
    assert.equal((await aviso("9001", null)).status, 400);
    assert.equal((await aviso("9001", "ts=1700000000,v1=falsa")).status, 400);
    assert.equal((await aviso("9002", firmar("9001"))).status, 400);        // firma de otro pago
    assert.equal(orden(t, id).status, "pendiente");
  });
  test("pago no aprobado, o por otro monto: no se marca pagado normalmente", async () => {
    mp.pago = pago({ estado: "pending" }); assert.equal((await aviso("9001", firmar("9001"))).status, 200); assert.equal(orden(t, id).status, "pendiente");
    mp.pago = pago({ estado: "rejected" }); await aviso("9001", firmar("9001")); assert.equal(orden(t, id).status, "pendiente");
  });
  test("aviso de otro tipo se ignora", async () => {
    mp.pago = pago(); const r = await aviso("9001", firmar("9001"), "type=merchant_order");
    assert.equal(r.status, 200); assert.equal(orden(t, id).status, "pendiente");
  });
  test("pago aprobado y firma válida: pagado, inventario descontado una sola vez", async () => {
    mp.pago = pago();
    assert.equal((await aviso("9001", firmar("9001"))).status, 200);
    assert.equal(orden(t, id).status, "pagado"); assert.equal(orden(t, id).pago_id, "9001"); assert.equal(stock(t), 7);
    await aviso("9001", firmar("9001")); assert.equal(stock(t), 7);
  });
  test("monto distinto: queda en revisión", async () => {
    const t2 = await boot({ mercadopago: mp }); t2.db.prepare("UPDATE products SET stock = 10 WHERE id='nance'").run();
    const r = await client(t2.base).post("/api/checkout", { items: [{ id: "nance", qty: 3 }], cliente, metodo: "mercadopago" });
    mp.pago = pago({ referencia: r.json.pedido, centavos: 1000 });
    await fetch(`${t2.base}/api/webhooks/mercadopago?type=payment&data.id=9001`, { method: "POST", headers: { "Content-Type": "application/json", "x-signature": firmar("9001"), "x-request-id": "req-1" }, body: "{}" });
    assert.equal(orden(t2, r.json.pedido).status, "revisar"); assert.equal(stock(t2), 10);
    await t2.close();
  });
  test("si el aviso no llega, la consulta del estado le pregunta a Mercado Pago", async () => {
    const t2 = await boot({ mercadopago: mp });
    const r = await client(t2.base).post("/api/checkout", { items: [{ id: "nance", qty: 3 }], cliente, metodo: "mercadopago" });
    mp.busqueda = [pago({ id: "1", estado: "rejected", referencia: r.json.pedido }), pago({ id: "2", referencia: r.json.pedido })];
    const e = await client(t2.base).get(`/api/pedidos/estado?pedido=${r.json.pedido}`);
    assert.deepEqual(e.json, { estado: "pagado", total: 220.4 });
    mp.busqueda = [];
    await t2.close();
  });
  test("dirección de pago que no es de Mercado Pago: se rechaza", async () => {
    mp.url = "https://mercadopago.com.evil.example/x";
    const r = await client(t.base).post("/api/checkout", { items: [{ id: "nance", qty: 3 }], cliente, metodo: "mercadopago" });
    mp.url = null; assert.equal(r.status, 502);
  });
});

describe("clientes reales de PayPal y Mercado Pago (red simulada)", () => {
  const original = global.fetch;
  const peticiones = [];
  const responder = (fn) => { global.fetch = async (url, op) => { peticiones.push({ url: String(url), op }); const { status = 200, json } = fn(String(url), op); return new Response(JSON.stringify(json), { status }); }; };
  after(() => { global.fetch = original; });
  const datos = { pedidoId: "11111111-1111-4111-8111-111111111111", lineas: [{ product_id: "nance", nombre: "Dulce de nance", qty: 3 }, { product_id: "leche", nombre: "Dulce de leche", qty: 2 }], unitCents: 3000, envioCents: 10000, ivaCents: 4000, totalCents: 29000, ivaPorcentaje: 16, correo: "a@b.com", cliente };

  test("PayPal: el desglose suma exactamente el total y nunca manda datos de tarjeta", async () => {
    peticiones.length = 0;
    responder((url) => url.endsWith("/token") ? { json: { access_token: "tok", expires_in: 300 } } : { json: { id: "ORD1", links: [{ rel: "payer-action", href: "https://www.sandbox.paypal.com/x" }] } });
    const pp = crearPayPal({ clientId: "id", clientSecret: "sec", env: "sandbox" }, { baseUrl: "http://localhost:3999" });
    const r = await pp.crearOrden(datos);
    assert.deepEqual(r, { id: "ORD1", url: "https://www.sandbox.paypal.com/x" });
    const o = JSON.parse(peticiones.find((p) => p.url.endsWith("/v2/checkout/orders")).op.body);
    const u = o.purchase_units[0], b = u.amount.breakdown;
    assert.equal(u.amount.value, "290.00"); assert.equal(b.item_total.value, "150.00"); assert.equal(b.shipping.value, "100.00"); assert.equal(b.tax_total.value, "40.00");
    assert.equal(u.custom_id, datos.pedidoId); assert.equal(u.amount.currency_code, "MXN");
    assert.match(o.payment_source.paypal.experience_context.return_url, /\/api\/pagos\/paypal\/retorno\?pedido=1111/);
    assert.ok(!/card|cvv/i.test(JSON.stringify(o)));
    assert.ok(peticiones[0].url.startsWith("https://api-m.sandbox.paypal.com/"));
  });
  test("Mercado Pago: los artículos suman exactamente el total, con envío e IVA", async () => {
    peticiones.length = 0;
    responder(() => ({ json: { id: "PREF1", init_point: "https://www.mercadopago.com.mx/checkout/v1/redirect?pref_id=PREF1" } }));
    const mp = crearMercadoPago({ accessToken: "TEST-123" }, { baseUrl: "https://tienda.example" });
    await mp.crearPreferencia(datos);
    const b = JSON.parse(peticiones[0].op.body);
    const suma = b.items.reduce((s, i) => s + Math.round(i.unit_price * 100) * i.quantity, 0);
    assert.equal(suma, 29000); assert.ok(b.items.every((i) => i.currency_id === "MXN"));
    assert.equal(b.external_reference, datos.pedidoId); assert.equal(b.notification_url, "https://tienda.example/api/webhooks/mercadopago");
    assert.equal(peticiones[0].op.headers.Authorization, "Bearer TEST-123");
  });
  test("Mercado Pago en http (local): no manda notification_url ni auto_return", async () => {
    peticiones.length = 0;
    responder(() => ({ json: { id: "PREF2", init_point: "https://www.mercadopago.com.mx/x" } }));
    await crearMercadoPago({ accessToken: "TEST-123" }, { baseUrl: "http://localhost:3000" }).crearPreferencia(datos);
    const b = JSON.parse(peticiones[0].op.body); assert.equal(b.notification_url, undefined); assert.equal(b.auto_return, undefined);
  });
  test("firma de Mercado Pago: válida, alterada y sin datos", () => {
    const ok = { secreto: SECRETO_MP, firma: firmar("abc123"), requestId: "req-1", dataId: "ABC123" };
    assert.equal(firmaValida(ok), true);
    assert.equal(firmaValida({ ...ok, requestId: "otro" }), false);
    assert.equal(firmaValida({ ...ok, secreto: "mal" }), false);
    assert.equal(firmaValida({ ...ok, firma: "" }), false);
    assert.equal(firmaValida({ ...ok, dataId: "" }), false);
  });
  test("un error del proveedor no filtra claves", async () => {
    responder(() => ({ status: 401, json: { message: "invalid Bearer TEST-123" } }));
    const mp = crearMercadoPago({ accessToken: "TEST-123" }, { baseUrl: "https://t.example" });
    await assert.rejects(() => mp.crearPreferencia(datos), (e) => !/TEST-123/.test(e.message));
  });
});
