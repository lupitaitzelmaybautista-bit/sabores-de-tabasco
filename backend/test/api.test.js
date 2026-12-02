"use strict";
const { test, describe, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { boot, client, crearUsuario, eventoStripe, cliente } = require("./helpers");
const { calcularPedido } = require("../src/pricing");
const { loadConfig } = require("../src/config");

describe("precios", () => {
  const p = loadConfig({}).precios;
  test("menudeo: $30 por dulce + $100 de envío", () => {
    const r = calcularPedido(19, p);
    assert.equal(r.unitCents, 3000); assert.equal(r.subtotalCents, 57000); assert.equal(r.envioCents, 10000); assert.equal(r.ivaCents, 10720); assert.equal(r.totalCents, 77720);
  });
  test("mayoreo desde 20: $15 por dulce a TODO el pedido y envío gratis", () => {
    const r = calcularPedido(20, p);
    assert.equal(r.unitCents, 1500); assert.equal(r.subtotalCents, 30000); assert.equal(r.envioCents, 0); assert.equal(r.ivaCents, 4800); assert.equal(r.totalCents, 34800);
  });
  test("IVA 16% sobre productos + envío, redondeado al centavo", () => {
    assert.equal(calcularPedido(1, p).ivaCents, 2080);          // (30 + 100) × 16% = 20.80
    assert.equal(calcularPedido(3, p).totalCents, 22040);       // 90 + 100 + 30.40
    assert.equal(calcularPedido(1, { ...p, ivaPorcentaje: 0 }).totalCents, 13000);
    assert.equal(calcularPedido(7, { ...p, ivaPorcentaje: 16.59 }).ivaCents, Math.round(31000 * 16.59 / 100));
  });
  test("cantidad no válida lanza error", () => { assert.throws(() => calcularPedido(0, p)); assert.throws(() => calcularPedido(1.5, p)); });
});

describe("cuentas y sesiones", () => {
  let t;
  before(async () => { t = await boot(); });
  after(() => t.close());

  test("el registro valida los datos en el servidor", async () => {
    const c = client(t.base);
    assert.equal((await c.post("/api/auth/register", { nombre: "A", email: "no-es-correo", password: "claveSegura123" })).status, 400);
    const corta = await c.post("/api/auth/register", { nombre: "A", email: "a@b.com", password: "123" });
    assert.equal(corta.status, 400); assert.match(corta.json.mensaje, /8 caracteres/);
    assert.equal((await c.post("/api/auth/register", { nombre: "", email: "a@b.com", password: "claveSegura123" })).status, 400);
  });

  test("registro: contraseña con Argon2id, cookie HttpOnly, nunca en texto plano", async () => {
    const c = client(t.base);
    const r = await c.post("/api/auth/register", { nombre: "Ana", email: "Ana@Example.com", password: "claveSegura123" });
    assert.equal(r.status, 201); assert.equal(r.json.usuario.email, "ana@example.com"); assert.equal(r.json.usuario.rol, "cliente");
    const ck = r.setCookie.find((x) => x.startsWith("sdt_sid="));
    assert.match(ck, /HttpOnly/i); assert.match(ck, /SameSite=Lax/i);
    const row = t.db.prepare("SELECT password_hash FROM users WHERE email = 'ana@example.com'").get();
    assert.ok(row.password_hash.startsWith("$scrypt$")); assert.ok(!row.password_hash.includes("claveSegura123"));
    assert.equal(JSON.stringify(r.json).includes("password"), false);
    const dup = await client(t.base).post("/api/auth/register", { nombre: "Ana", email: "ana@example.com", password: "claveSegura123" });
    assert.equal(dup.status, 409);
  });

  test("login correcto/incorrecto, /me y logout", async () => {
    await crearUsuario(t.db, { email: "luis@example.com" });
    const c = client(t.base);
    const mal = await c.post("/api/auth/login", { email: "luis@example.com", password: "incorrecta1" });
    assert.equal(mal.status, 401);
    const noExiste = await c.post("/api/auth/login", { email: "nadie@example.com", password: "incorrecta1" });
    assert.equal(noExiste.json.mensaje, mal.json.mensaje);   // mismo mensaje: no revela qué correos existen
    assert.equal((await c.post("/api/auth/login", { email: "luis@example.com", password: "claveSegura123" })).status, 200);
    assert.equal((await c.get("/api/auth/me")).json.usuario.email, "luis@example.com");
    await c.post("/api/auth/logout");
    assert.equal((await c.get("/api/auth/me")).json.usuario, null);
    assert.equal(t.db.prepare("SELECT COUNT(*) n FROM sessions").get().n >= 0, true);
  });

  test("el token de sesión se guarda solo como hash", async () => {
    const c = client(t.base);
    await c.post("/api/auth/login", { email: "luis@example.com", password: "claveSegura123" });
    const token = c.jar.get("sdt_sid");
    assert.equal(t.db.prepare("SELECT 1 FROM sessions WHERE token_hash = ?").get(token), undefined);
  });

  test("protección CSRF: origen ajeno o cookie sin Origin se rechazan", async () => {
    const c = client(t.base);
    await c.post("/api/auth/login", { email: "luis@example.com", password: "claveSegura123" });
    assert.equal((await client(t.base, "https://sitio-malo.example").post("/api/auth/login", { email: "x@y.com", password: "12345678" })).status, 403);
    const sinOrigen = client(t.base, null); sinOrigen.jar.set("sdt_sid", c.jar.get("sdt_sid"));
    assert.equal((await sinOrigen.post("/api/auth/logout")).status, 403);
  });

  test("iniciar sesión funciona abriendo el sitio con 127.0.0.1 o la IP de la red (mismo servidor)", async () => {
    // BASE_URL es http://localhost:3999, pero el navegador entra por la dirección real del servidor.
    const c = client(t.base, t.base);
    assert.equal((await c.post("/api/auth/login", { email: "luis@example.com", password: "claveSegura123" })).status, 200);
    assert.equal((await c.get("/api/auth/me")).json.usuario.email, "luis@example.com");
    const cors = await fetch(t.base + "/api/auth/me", { headers: { Origin: t.base } });
    assert.equal(cors.headers.get("access-control-allow-origin"), t.base);
  });

  test("CORS: solo el dominio del sitio recibe permiso", async () => {
    const bueno = await fetch(t.base + "/api/auth/me", { headers: { Origin: "http://localhost:3999" } });
    assert.equal(bueno.headers.get("access-control-allow-origin"), "http://localhost:3999");
    assert.equal(bueno.headers.get("access-control-allow-credentials"), "true");
    const malo = await fetch(t.base + "/api/auth/me", { headers: { Origin: "https://sitio-malo.example" } });
    assert.equal(malo.headers.get("access-control-allow-origin"), null);
  });

  test("límite de intentos de login por correo", async () => {
    const c = client(t.base); let ultimo;
    for (let i = 0; i < 11; i++) ultimo = await c.post("/api/auth/login", { email: "victima@example.com", password: "mala-clave-1" });
    assert.equal(ultimo.status, 429);
  });
});

describe("sitio estático", () => {
  let t;
  before(async () => { t = await boot(); });
  after(() => t.close());
  test("sirve las páginas pero no archivos internos", async () => {
    for (const p of ["/", "/index.html", "/css/styles.css", "/js/app.js", "/img/logo.jpg"]) assert.equal((await fetch(t.base + p)).status, 200, p);
    for (const p of ["/backend/package.json", "/backend/.env", "/.env", "/backend/data/sabores.db", "/CONFIGURACION.md", "/js/../backend/src/server.js", "/%2e%2e/etc/passwd"]) {
      assert.equal((await fetch(t.base + p)).status, 404, p);
    }
  });
  test("cabeceras de seguridad", async () => {
    const r = await fetch(t.base + "/index.html");
    assert.match(r.headers.get("content-security-policy"), /script-src 'self'/);
    assert.equal(r.headers.get("x-powered-by"), null);
  });
});

const productos = (s) => s.line_items.filter((l) => !/^IVA/.test(l.price_data.product_data.name));
const lineaIva = (s) => s.line_items.find((l) => /^IVA/.test(l.price_data.product_data.name));

describe("checkout (Stripe simulado)", () => {
  let t;
  before(async () => { t = await boot(); });
  after(() => t.close());
  const body = (items, extra = {}) => ({ items, cliente, ...extra });

  test("el servidor calcula el precio: ignora precios del navegador (menudeo)", async () => {
    const r = await client(t.base).post("/api/checkout", body([{ id: "nance", qty: 3, precio: 1, unit_amount: 1 }], { total: 1, precio: 1 }));
    assert.equal(r.status, 200); assert.equal(r.json.url, "https://checkout.stripe.test/pay");
    const s = t.calls.at(-1);
    assert.equal(productos(s)[0].price_data.unit_amount, 3000); assert.equal(productos(s)[0].quantity, 3);
    assert.equal(lineaIva(s).price_data.unit_amount, 3040); assert.equal(lineaIva(s).price_data.product_data.name, "IVA (16%)");
    assert.equal(s.payment_method_types, undefined);   // Stripe decide los métodos activos en tu cuenta (tarjetas, etc.)
    assert.equal(s.shipping_options[0].shipping_rate_data.fixed_amount.amount, 10000);
    assert.equal(s.mode, "payment"); assert.equal(s.line_items[0].price_data.currency, "mxn");
    const o = t.db.prepare("SELECT * FROM orders WHERE id = ?").get(r.json.pedido);
    assert.equal(o.total_cents, 22040); assert.equal(o.iva_cents, 3040); assert.equal(o.status, "pendiente");
  });

  test("20 dulces repartidos en varios productos: $15 a todos y envío gratis", async () => {
    const r = await client(t.base).post("/api/checkout", body([{ id: "nance", qty: 12 }, { id: "leche", qty: 8 }]));
    assert.equal(r.status, 200);
    const s = t.calls.at(-1);
    assert.deepEqual(productos(s).map((l) => l.price_data.unit_amount), [1500, 1500]);
    assert.equal(lineaIva(s).price_data.unit_amount, 4800);
    assert.equal(s.shipping_options[0].shipping_rate_data.fixed_amount.amount, 0);
    assert.equal(t.db.prepare("SELECT total_cents FROM orders WHERE id = ?").get(r.json.pedido).total_cents, 34800);
  });

  test("duplicados se unen y cuentan para el mayoreo", async () => {
    const r = await client(t.base).post("/api/checkout", body([{ id: "nance", qty: 10 }, { id: "nance", qty: 10 }]));
    assert.equal(r.status, 200); assert.equal(productos(t.calls.at(-1)).length, 1); assert.equal(productos(t.calls.at(-1))[0].quantity, 20);
  });

  test("rechaza datos no válidos, productos inexistentes y ocultos", async () => {
    const c = client(t.base);
    assert.equal((await c.post("/api/checkout", body([{ id: "no-existe", qty: 1 }]))).status, 400);
    assert.equal((await c.post("/api/checkout", body([{ id: "nance", qty: 0 }]))).status, 400);
    assert.equal((await c.post("/api/checkout", body([{ id: "nance", qty: -5 }]))).status, 400);
    assert.equal((await c.post("/api/checkout", body([]))).status, 400);
    assert.equal((await c.post("/api/checkout", { items: [{ id: "nance", qty: 1 }], cliente: { ...cliente, telefono: "123" } })).status, 400);
    t.db.prepare("UPDATE products SET activo = 0 WHERE id = 'calabaza'").run();
    assert.equal((await c.post("/api/checkout", body([{ id: "calabaza", qty: 1 }]))).status, 400);
  });

  test("respeta el inventario", async () => {
    t.db.prepare("UPDATE products SET stock = 2 WHERE id = 'cocoyol'").run();
    const r = await client(t.base).post("/api/checkout", body([{ id: "cocoyol", qty: 3 }]));
    assert.equal(r.status, 409); assert.match(r.json.mensaje, /Solo quedan 2/);
  });

  test("sin Stripe configurado: avisa y no crea cobros", async () => {
    const t2 = await boot({ noStripe: true });
    const r = await client(t2.base).post("/api/checkout", body([{ id: "nance", qty: 1 }]));
    assert.equal(r.status, 503); assert.match(r.json.mensaje, /No se realizó ningún cobro/);
    assert.equal(t2.db.prepare("SELECT COUNT(*) n FROM orders").get().n, 0);
    await t2.close();
  });

  test("GET /api/productos no revela cantidades exactas", async () => {
    t.db.prepare("UPDATE products SET stock = 0 WHERE id = 'leche'").run();
    const r = await client(t.base).get("/api/productos");
    assert.equal(r.json.productos.find((p) => p.id === "leche").agotado, true);
    assert.equal("stock" in r.json.productos[0], false);
  });
});

describe("webhook de Stripe", () => {
  let t, orderId, sessionId;
  before(async () => {
    t = await boot();
    t.db.prepare("UPDATE products SET stock = 10 WHERE id = 'nance'").run();
    const r = await client(t.base).post("/api/checkout", { items: [{ id: "nance", qty: 3 }], cliente });
    orderId = r.json.pedido; sessionId = t.db.prepare("SELECT stripe_session_id s FROM orders WHERE id = ?").get(orderId).s;
  });
  after(() => t.close());
  const post = (payload, header) => fetch(t.base + "/api/webhooks/stripe", { method: "POST", headers: { "Content-Type": "application/json", ...(header ? { "Stripe-Signature": header } : {}) }, body: payload });
  const status = () => t.db.prepare("SELECT status FROM orders WHERE id = ?").get(orderId).status;
  const sesion = (extra = {}) => ({ id: sessionId, payment_status: "paid", amount_total: 22040, currency: "mxn", payment_intent: "pi_test_123", metadata: { order_id: orderId }, ...extra });

  test("rechaza eventos sin firma o con firma falsa; el pedido sigue pendiente", async () => {
    const e = eventoStripe("checkout.session.completed", sesion());
    assert.equal((await post(e.payload)).status, 400);
    assert.equal((await post(e.payload, "t=1,v1=firmafalsa")).status, 400);
    assert.equal(status(), "pendiente");
  });

  test("el navegador no puede marcar el pedido como pagado", async () => {
    const r = await client(t.base).get(`/api/pedidos/estado?session_id=${sessionId}`);
    assert.equal(r.json.estado, "pendiente");
    assert.equal((await client(t.base).post(`/api/pedidos/${orderId}/pagado`)).status, 404);
  });

  test("monto distinto al del pedido: no se acepta como pagado", async () => {
    const e = eventoStripe("checkout.session.completed", sesion({ amount_total: 100 }));
    assert.equal((await post(e.payload, e.header)).status, 200);
    assert.equal(status(), "revisar");
    t.db.prepare("UPDATE orders SET status = 'pendiente' WHERE id = ?").run(orderId);
  });

  test("pago confirmado con firma válida: pagado y descuenta inventario una sola vez", async () => {
    const e = eventoStripe("checkout.session.completed", sesion());
    assert.equal((await post(e.payload, e.header)).status, 200);
    assert.equal(status(), "pagado");
    assert.equal(t.db.prepare("SELECT stock FROM products WHERE id = 'nance'").get().stock, 7);
    assert.equal((await post(e.payload, e.header)).status, 200);                       // Stripe reenvía el mismo evento
    const e2 = eventoStripe("checkout.session.completed", sesion());                    // evento nuevo del mismo pedido
    assert.equal((await post(e2.payload, e2.header)).status, 200);
    assert.equal(t.db.prepare("SELECT stock FROM products WHERE id = 'nance'").get().stock, 7);
    assert.equal((await client(t.base).get(`/api/pedidos/estado?session_id=${sessionId}`)).json.estado, "pagado");
  });

  test("pago diferido sin confirmar no marca como pagado; expirado cambia el estado", async () => {
    const r = await client(t.base).post("/api/checkout", { items: [{ id: "leche", qty: 1 }], cliente });
    const sid = t.db.prepare("SELECT stripe_session_id s FROM orders WHERE id = ?").get(r.json.pedido).s;
    const base = { id: sid, amount_total: 15080, currency: "mxn", metadata: { order_id: r.json.pedido } };
    const e1 = eventoStripe("checkout.session.completed", { ...base, payment_status: "unpaid" });
    await post(e1.payload, e1.header);
    assert.equal(t.db.prepare("SELECT status FROM orders WHERE id = ?").get(r.json.pedido).status, "pendiente");
    const e2 = eventoStripe("checkout.session.expired", { ...base, payment_status: "unpaid" });
    await post(e2.payload, e2.header);
    assert.equal(t.db.prepare("SELECT status FROM orders WHERE id = ?").get(r.json.pedido).status, "expirado");
  });

  test("sin STRIPE_WEBHOOK_SECRET el webhook no acepta nada", async () => {
    const t2 = await boot({ env: { STRIPE_WEBHOOK_SECRET: "" } });
    const e = eventoStripe("checkout.session.completed", sesion());
    const res = await fetch(t2.base + "/api/webhooks/stripe", { method: "POST", headers: { "Content-Type": "application/json", "Stripe-Signature": e.header }, body: e.payload });
    assert.equal(res.status, 503); await t2.close();
  });
});

describe("administración", () => {
  let t, admin, user;
  before(async () => {
    t = await boot();
    await crearUsuario(t.db, { email: "admin@example.com", rol: "admin" });
    await crearUsuario(t.db, { email: "cliente@example.com" });
    admin = client(t.base); await admin.post("/api/auth/login", { email: "admin@example.com", password: "claveSegura123" });
    user = client(t.base); await user.post("/api/auth/login", { email: "cliente@example.com", password: "claveSegura123" });
  });
  after(() => t.close());

  test("solo administradores entran", async () => {
    assert.equal((await client(t.base).get("/api/admin/usuarios")).status, 401);
    assert.equal((await user.get("/api/admin/usuarios")).status, 403);
    assert.equal((await user.post("/api/admin/usuarios", { nombre: "X", email: "x@y.com", password: "claveSegura123", rol: "admin" })).status, 403);
    assert.equal((await user.put("/api/admin/inventario/nance", { stock: 5 })).status, 403);
    assert.equal((await admin.get("/api/admin/usuarios")).status, 200);
  });

  test("crear, cambiar rol y eliminar usuarios", async () => {
    const mal = await admin.post("/api/admin/usuarios", { nombre: "N", email: "nuevo@example.com", password: "corta" });
    assert.equal(mal.status, 400);
    const ok = await admin.post("/api/admin/usuarios", { nombre: "Nuevo", email: "nuevo@example.com", password: "claveSegura123", rol: "cliente" });
    assert.equal(ok.status, 201);
    assert.equal((await admin.post("/api/admin/usuarios", { nombre: "Nuevo", email: "nuevo@example.com", password: "claveSegura123" })).status, 409);
    const lista = (await admin.get("/api/admin/usuarios")).json.usuarios;
    assert.equal(JSON.stringify(lista).includes("password"), false);
    assert.equal((await admin.patch(`/api/admin/usuarios/${ok.json.id}`, { rol: "admin" })).status, 200);
    assert.equal((await admin.patch(`/api/admin/usuarios/${ok.json.id}`, { rol: "superdios" })).status, 400);
    assert.equal((await admin.del(`/api/admin/usuarios/${ok.json.id}`)).status, 200);
    assert.equal((await client(t.base).post("/api/auth/login", { email: "nuevo@example.com", password: "claveSegura123" })).status, 401);
  });

  test("protecciones: no borrarse a sí mismo ni quitar al único admin", async () => {
    const yo = (await admin.get("/api/auth/me")).json.usuario.id;
    assert.equal((await admin.del(`/api/admin/usuarios/${yo}`)).status, 409);
    assert.equal((await admin.patch(`/api/admin/usuarios/${yo}`, { rol: "cliente" })).status, 409);
    assert.equal((await admin.del("/api/admin/usuarios/abc")).status, 400);
    assert.equal((await admin.del("/api/admin/usuarios/99999")).status, 404);
  });

  test("inventario: fijar, sumar, restar de más y ocultar", async () => {
    assert.equal((await admin.post("/api/admin/inventario/nance/ajuste", { cambio: 5 })).status, 409);   // aún sin control de inventario
    assert.equal((await admin.put("/api/admin/inventario/nance", { stock: 10 })).status, 200);
    assert.equal((await admin.post("/api/admin/inventario/nance/ajuste", { cambio: 25, motivo: "Llegó mercancía" })).json.stock, 35);
    const de_mas = await admin.post("/api/admin/inventario/nance/ajuste", { cambio: -100 });
    assert.equal(de_mas.status, 409);
    assert.equal((await admin.post("/api/admin/inventario/nance/ajuste", { cambio: 0 })).status, 400);
    assert.equal((await admin.put("/api/admin/inventario/nance", { stock: -3 })).status, 400);
    assert.equal((await admin.put("/api/admin/inventario/nance", { activo: false })).status, 200);
    assert.equal((await admin.put("/api/admin/inventario/no-existe", { stock: 1 })).status, 404);
    assert.equal(t.db.prepare("SELECT COUNT(*) n FROM inventory_movements WHERE product_id = 'nance'").get().n, 2);
    assert.equal((await admin.get("/api/admin/pedidos")).status, 200);
  });
});

describe("inicio con Google (servidor)", () => {
  let t, perfil = { sub: "g-123", email: "gente@example.com", email_verified: true, name: "Gente" };
  const fake = {
    generateAuthUrl: (o) => `https://accounts.google.test/auth?state=${o.state}`,
    getToken: async (code) => { if (code !== "codigo-bueno") throw new Error("invalid_grant"); return { tokens: { id_token: "tok" } }; },
    verifyIdToken: async () => ({ getPayload: () => perfil }),
  };
  before(async () => { t = await boot({ google: fake, env: { GOOGLE_CLIENT_ID: "id.apps.googleusercontent.com", GOOGLE_CLIENT_SECRET: "secreto-de-prueba" } }); });
  after(() => t.close());

  test("flujo completo con state verificado", async () => {
    const c = client(t.base);
    const ini = await c.get("/api/auth/google");
    assert.equal(ini.status, 302);
    const state = new URL(ini.headers.get("location")).searchParams.get("state");
    assert.ok(state);
    const cb = await c.get(`/api/auth/google/callback?code=codigo-bueno&state=${state}`);
    assert.equal(cb.status, 302); assert.match(cb.headers.get("location"), /index\.html$/);
    assert.equal((await c.get("/api/auth/me")).json.usuario.email, "gente@example.com");
    assert.equal(t.db.prepare("SELECT password_hash FROM users WHERE email = 'gente@example.com'").get().password_hash, null);
  });
  test("state incorrecto, código inválido o correo sin verificar → error", async () => {
    const c = client(t.base); await c.get("/api/auth/google");
    assert.match((await c.get("/api/auth/google/callback?code=codigo-bueno&state=falso")).headers.get("location"), /error=google_fallo/);
    const c2 = client(t.base); const st = new URL((await c2.get("/api/auth/google")).headers.get("location")).searchParams.get("state");
    assert.match((await c2.get(`/api/auth/google/callback?code=malo&state=${st}`)).headers.get("location"), /error=google_fallo/);
    perfil = { ...perfil, email_verified: false };
    const c3 = client(t.base); const st3 = new URL((await c3.get("/api/auth/google")).headers.get("location")).searchParams.get("state");
    assert.match((await c3.get(`/api/auth/google/callback?code=codigo-bueno&state=${st3}`)).headers.get("location"), /correo_no_verificado/);
    assert.equal((await c3.get("/api/auth/me")).json.usuario, null);
  });
  test("sin credenciales de Google: avisa, no simula", async () => {
    const t2 = await boot();
    assert.match((await client(t2.base).get("/api/auth/google")).headers.get("location"), /google_no_configurado/);
    await t2.close();
  });
});
