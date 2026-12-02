"use strict";
const path = require("path");
const express = require("express");
const helmet = require("helmet");
const cors = require("cors");
const cookieParser = require("cookie-parser");
const rateLimit = require("express-rate-limit");
const S = require("./security");
const { authRouter } = require("./routes/auth");
const { tiendaRouter } = require("./routes/tienda");
const { adminRouter } = require("./routes/admin");
const { webhookHandler } = require("./routes/webhooks");
const { pagosRouter, webhookMercadoPago, webhookPayPal } = require("./routes/pagos");

/** Páginas y carpetas del sitio que se pueden descargar (nada de backend/, .env, bases de datos, etc.). */
const SITIO_PERMITIDO = /^\/(?:(?:css|js|img|img\/subidas)\/[\w.-]+|[\w-]+\.html)?$/;

function createApp({ db, config, stripe = null, googleClient = null, paypal = null, mercadopago = null }) {
  const app = express();
  app.disable("x-powered-by");
  if (config.trustProxy) app.set("trust proxy", config.trustProxy);

  app.use(helmet({
    contentSecurityPolicy: {
      useDefaults: false,
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", "data:"],
        connectSrc: ["'self'", ...config.origins],
        formAction: ["'self'"],
        baseUri: ["'self'"],
        frameAncestors: ["'none'"],
        objectSrc: ["'none'"],
      },
    },
    strictTransportSecurity: config.cookieSecure,
  }));

  // El webhook de Stripe necesita el cuerpo SIN procesar para verificar la firma, así que va antes de express.json().
  app.post("/api/webhooks/stripe", express.raw({ type: "application/json", limit: "1mb" }), webhookHandler({ db, config }));

  // Webhooks de Mercado Pago y PayPal: los llama el proveedor (sin cookies ni Origin); se autentican con su firma.
  app.post("/api/webhooks/mercadopago", express.json({ limit: "50kb" }), webhookMercadoPago({ db, mercadopago }));
  app.post("/api/webhooks/paypal", express.raw({ type: "application/json", limit: "200kb" }), webhookPayPal({ db, paypal }));

  app.use("/api", cors((req, cb) => cb(null, {
    origin: (origin, done) => done(null, !origin || S.origenPermitido(origin, req.get("host"), config)),
    credentials: true,
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE"],
    maxAge: 600,
  })));
  app.use("/api", rateLimit({ windowMs: 900000, limit: 600, standardHeaders: "draft-7", legacyHeaders: false, message: { mensaje: "Demasiadas solicitudes. Espera unos minutos." } }));
  app.use("/api", express.json({ limit: "20kb" }));
  app.use("/api", cookieParser());
  app.use("/api", S.originCheck(config));
  app.use("/api", S.loadUser(db));
  app.use("/api", (_req, res, next) => { res.set("Cache-Control", "no-store"); next(); });

  app.use("/api/auth", authRouter({ db, config, googleClient }));
  app.use("/api/admin", adminRouter({ db, config }));
  app.use("/api", pagosRouter({ db, stripe, paypal, mercadopago }));
  app.use("/api", tiendaRouter({ db, config, stripe, paypal, mercadopago }));
  app.use("/api", (_req, res) => res.status(404).json({ mensaje: "No encontrado." }));

  // Sitio estático (solo lo permitido)
  app.use((req, res, next) => (SITIO_PERMITIDO.test(req.path) ? next() : res.status(404).type("text").send("No encontrado")));
  app.use(express.static(config.frontendDir, { dotfiles: "deny", index: "index.html" }));

  // Errores: mensaje claro y sin detalles internos
  // eslint-disable-next-line no-unused-vars
  app.use((err, _req, res, _next) => {
    if (err && (err.type === "entity.parse.failed" || err.type === "entity.too.large")) return res.status(400).json({ mensaje: "Solicitud no válida." });
    console.error("Error:", err && err.message);
    res.status(500).json({ mensaje: "Ocurrió un error en el servidor. Inténtalo de nuevo." });
  });
  return app;
}

module.exports = { createApp };
