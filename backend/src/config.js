"use strict";
const int = (v, d) => { const n = Number.parseInt(v, 10); return Number.isFinite(n) && n >= 0 ? n : d; };
const pct = (v, d) => { const n = Number.parseFloat(v); return Number.isFinite(n) && n >= 0 && n <= 100 ? n : d; };
const clean = (v) => (typeof v === "string" && v.trim() ? v.trim() : "");
function loadConfig(env = process.env) {
  const port = int(env.PORT, 3000), baseUrl = (clean(env.BASE_URL) || `http://localhost:${port}`).replace(/\/$/, "");
  const frontendOrigin = (clean(env.FRONTEND_ORIGIN) || baseUrl).replace(/\/$/, ""), trust = clean(env.TRUST_PROXY);
  return {
    port, baseUrl, frontendOrigin, origins: [...new Set([baseUrl, frontendOrigin])], cookieSecure: baseUrl.startsWith("https://"),
    trustProxy: trust === "" ? false : /^\d+$/.test(trust) ? Number(trust) : trust,
    frontendDir: require("path").join(__dirname, "..", ".."),
    mysql: {
      host: clean(env.DB_HOST) || clean(env.MYSQLHOST) || "127.0.0.1",
      port: int(env.DB_PORT || env.MYSQLPORT, 3306),
      user: clean(env.DB_USER) || clean(env.MYSQLUSER) || "root",
      password: env.DB_PASSWORD || env.MYSQLPASSWORD || "",
      database: clean(env.DB_NAME) || clean(env.MYSQLDATABASE) || "sabores_de_tabasco",
    },
    mysqlDumpPath: clean(env.MYSQLDUMP_PATH),
    inventario: { inicial: 500, pocos: int(env.STOCK_POCOS, 50) },
    sessionDays: 7,
    precios: { menudeoCents: int(env.PRECIO_MENUDEO_MXN, 30) * 100, mayoreoCents: int(env.PRECIO_MAYOREO_MXN, 15) * 100, mayoreoDesde: int(env.MAYOREO_DESDE, 20), envioMenudeoCents: int(env.ENVIO_MENUDEO_MXN, 100) * 100, ivaPorcentaje: pct(env.IVA_PORCENTAJE, 16) },
    stripeSecretKey: clean(env.STRIPE_SECRET_KEY), stripeWebhookSecret: clean(env.STRIPE_WEBHOOK_SECRET),
    paypal: { clientId: clean(env.PAYPAL_CLIENT_ID), clientSecret: clean(env.PAYPAL_CLIENT_SECRET), env: clean(env.PAYPAL_ENV) === "live" ? "live" : "sandbox", webhookId: clean(env.PAYPAL_WEBHOOK_ID) },
    mercadopago: { accessToken: clean(env.MERCADOPAGO_ACCESS_TOKEN), webhookSecret: clean(env.MERCADOPAGO_WEBHOOK_SECRET) },
    google: { clientId: clean(env.GOOGLE_CLIENT_ID), clientSecret: clean(env.GOOGLE_CLIENT_SECRET), redirectUri: clean(env.GOOGLE_REDIRECT_URI) || `${baseUrl}/api/auth/google/callback` },
  };
}
module.exports = { loadConfig };


