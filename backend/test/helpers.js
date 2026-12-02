"use strict";
const Stripe = require("stripe");
const { loadConfig } = require("../src/config");
const { openDb } = require("../src/db");
const { createApp } = require("../src/app");
const { hashPassword } = require("../src/security");

const WHSEC = "whsec_prueba_local";

async function boot(extra = {}) {
  const env = { BASE_URL: "http://localhost:3999", STRIPE_WEBHOOK_SECRET: WHSEC, ...(extra.env || {}) };
  const config = loadConfig(env);
  const db = openDb(":memory:");
  const calls = [];
  let n = 0;
  const fakeStripe = extra.noStripe ? null : {
    checkout: { sessions: { create: async (params) => { calls.push(params); n += 1; return { id: `cs_test_fake${String(n).padStart(6, "0")}abcdef`, url: "https://checkout.stripe.test/pay" }; } } },
  };
  const app = createApp({ db, config, stripe: fakeStripe, googleClient: extra.google || null, paypal: extra.paypal || null, mercadopago: extra.mercadopago || null });
  const server = await new Promise((r) => { const s = app.listen(0, "127.0.0.1", () => r(s)); });
  const base = `http://127.0.0.1:${server.address().port}`;
  return { db, config, calls, base, close: () => new Promise((r) => server.close(r)) };
}

/** Cliente HTTP mínimo con "cookie jar" para probar sesiones. */
function client(base, origin = "http://localhost:3999") {
  const jar = new Map();
  async function req(method, path, body, headers = {}) {
    const h = { ...headers };
    if (origin !== null) h.Origin = origin;
    if (jar.size) h.Cookie = [...jar].map(([k, v]) => `${k}=${v}`).join("; ");
    if (body !== undefined) h["Content-Type"] = "application/json";
    const res = await fetch(base + path, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body), redirect: "manual" });
    const raw = res.headers.getSetCookie();
    for (const c of raw) { const [kv] = c.split(";"); const i = kv.indexOf("="); const v = kv.slice(i + 1); if (v === "") jar.delete(kv.slice(0, i)); else jar.set(kv.slice(0, i), v); }
    const text = await res.text();
    let json = null; try { json = JSON.parse(text); } catch { /* no es JSON */ }
    return { status: res.status, json, text, headers: res.headers, setCookie: raw };
  }
  return { jar, get: (p, h) => req("GET", p, undefined, h), post: (p, b, h) => req("POST", p, b ?? {}, h), put: (p, b) => req("PUT", p, b), patch: (p, b) => req("PATCH", p, b), del: (p) => req("DELETE", p), raw: req };
}

async function crearUsuario(db, { email, password = "claveSegura123", rol = "cliente", nombre = "Prueba" }) {
  const info = db.prepare("INSERT INTO users (email, nombre, password_hash, rol) VALUES (?,?,?,?)").run(email, nombre, await hashPassword(password), rol);
  return Number(info.lastInsertRowid);
}

function eventoStripe(tipo, objeto, id = `evt_${Math.random().toString(36).slice(2)}`) {
  const payload = JSON.stringify({ id, object: "event", type: tipo, data: { object: objeto } });
  const header = Stripe.webhooks.generateTestHeaderString({ payload, secret: WHSEC });
  return { payload, header, id };
}

const cliente = { correo: "ana@example.com", nombre: "Ana", apellidos: "Pérez", telefono: "9141234567", entrega: "domicilio", direccion: "Calle 1 #2", cp: "86000", ciudad: "Cunduacán", estado: "Tabasco" };

module.exports = { boot, client, crearUsuario, eventoStripe, cliente, WHSEC };
