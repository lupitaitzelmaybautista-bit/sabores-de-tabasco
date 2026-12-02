"use strict";
require("dotenv").config({ path: require("path").join(__dirname, "..", ".env"), quiet: true });
const { OAuth2Client } = require("google-auth-library");
const { loadConfig } = require("./config");
const { openDb } = require("./db");
const { createApp } = require("./app");
const { crearPayPal } = require("./proveedores/paypal");
async function start() {
  const config = loadConfig();
  const db = await openDb(config);
  const stripe = null;
  const g = config.google;
  const googleClient = g.clientId && g.clientSecret ? new OAuth2Client(g.clientId, g.clientSecret, g.redirectUri) : null;
  const pp = config.paypal, mp = config.mercadopago;
  const paypal = pp.clientId && pp.clientSecret ? crearPayPal(pp, { baseUrl: config.baseUrl }) : null;
  const mercadopago = null;
  setInterval(() => db.prepare("DELETE FROM sessions WHERE expires_at < ?").run(Date.now()).catch((e) => console.error("Limpieza de sesiones:", e.message)), 3600000).unref();
  createApp({ db, config, stripe, googleClient, paypal, mercadopago }).listen(config.port, () => {
    console.log(`Sabores de Tabasco → ${config.baseUrl}`);
    console.log(`  Base de datos: MySQL (${config.mysql.database} en ${config.mysql.host}:${config.mysql.port})`);
    console.log(`  PayPal: ${paypal ? (pp.env === "live" ? "MODO REAL" : "modo de prueba (sandbox)") : "NO configurado"}${paypal && !pp.webhookId ? " · sin PAYPAL_WEBHOOK_ID (el pago se confirma al volver el cliente)" : ""}`);
    console.log(`  Inicio con Google: ${googleClient ? "configurado" : "NO configurado"}`);
  });
}
start().catch((e) => {
  if (e.code === "ECONNREFUSED") console.error("Inicia MySQL desde el panel de XAMPP y vuelve a abrir el sitio.");
  else if (e.code === "ER_BAD_DB_ERROR" || e.code === "ER_NO_SUCH_TABLE") console.error("Primero importa base_de_datos/sabores_de_tabasco.sql desde phpMyAdmin.");
  else console.error("No se pudo conectar con MySQL de XAMPP:", e.message);
  process.exitCode = 1;
});

