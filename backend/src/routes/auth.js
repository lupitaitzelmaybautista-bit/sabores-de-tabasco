"use strict";
const crypto = require("crypto");
const express = require("express");
const rateLimit = require("express-rate-limit");
const { z } = require("zod");
const S = require("../security");

const limiter = (limit, windowMs, key) =>
  rateLimit({
    windowMs, limit, standardHeaders: "draft-7", legacyHeaders: false,
    ...(key ? { keyGenerator: key, validate: { keyGeneratorIpFallback: false } } : {}),
    message: { mensaje: "Demasiados intentos. Espera unos minutos e inténtalo de nuevo." },
  });

const email = z.string().trim().toLowerCase().max(254).email("El correo electrónico no es válido.");
const password = z.string().min(8, "La contraseña debe tener al menos 8 caracteres.").max(128, "La contraseña es demasiado larga.");
const registerSchema = z.object({ nombre: z.string().trim().min(1, "Escribe tu nombre.").max(80), email, password });
const loginSchema = z.object({ email, password: z.string().min(1).max(128) });

const firstError = (r) => r.error.issues[0].message;

function authRouter({ db, config, googleClient }) {
  const r = express.Router();
  const byEmail = db.prepare("SELECT * FROM users WHERE email = ?");

  const startSession = async (res, userId) => {
    const { token } = await S.createSession(db, config, userId);
    S.setSessionCookie(res, config, token);
  };

  r.post("/register", limiter(5, 3600000), async (req, res, next) => {
    try {
      const p = registerSchema.safeParse(req.body);
      if (!p.success) return res.status(400).json({ mensaje: firstError(p) });
      const { nombre, email: mail, password: pw } = p.data;
      if (await byEmail.get(mail)) return res.status(409).json({ mensaje: "Ese correo ya tiene una cuenta. Prueba iniciar sesión." });
      const info = await db.prepare("INSERT INTO users (email, nombre, password_hash) VALUES (?, ?, ?)").run(mail, nombre, await S.hashPassword(pw));
      await startSession(res, info.lastInsertRowid);
      res.status(201).json({ usuario: { id: Number(info.lastInsertRowid), nombre, email: mail, rol: "cliente" } });
    } catch (e) { next(e); }
  });

  const porCorreo = limiter(10, 900000, (req) => `login:${String(req.body?.email || "").toLowerCase().slice(0, 254)}`);
  r.post("/login", limiter(20, 900000), porCorreo, async (req, res, next) => {
    try {
      const p = loginSchema.safeParse(req.body);
      if (!p.success) return res.status(400).json({ mensaje: firstError(p) });
      const u = await byEmail.get(p.data.email);
      const ok = await S.verifyPassword(u && u.password_hash, p.data.password);
      if (!u || !ok) return res.status(401).json({ mensaje: "Correo o contraseña incorrectos." });
      await startSession(res, u.id);
      res.json({ usuario: S.publicUser(u) });
    } catch (e) { next(e); }
  });

  r.post("/logout", async (req, res) => {
    const t = req.cookies && req.cookies[S.COOKIE];
    if (typeof t === "string") await db.prepare("DELETE FROM sessions WHERE token_hash = ?").run(S.sha256(t));
    S.clearSessionCookie(res, config);
    res.json({ ok: true });
  });

  r.get("/me", (req, res) => res.json({ usuario: req.user ? S.publicUser(req.user) : null, google: !!(config.google.clientId && config.google.clientSecret) }));

  /* ---------- Google (el secreto vive solo aquí, en el servidor) ---------- */
  const gOk = !!(googleClient && config.google.clientId && config.google.clientSecret);
  const back = (q) => `${config.frontendOrigin}/login.html?error=${q}`;
  const gCookie = { httpOnly: true, secure: config.cookieSecure, sameSite: "lax", maxAge: 600000, path: "/api/auth/google" };

  r.get("/google", limiter(30, 900000), (req, res) => {
    if (!gOk) return res.redirect(back("google_no_configurado"));
    const state = crypto.randomBytes(24).toString("base64url");
    res.cookie("sdt_gstate", state, gCookie);
    res.redirect(googleClient.generateAuthUrl({ scope: ["openid", "email", "profile"], state, prompt: "select_account" }));
  });

  r.get("/google/callback", limiter(30, 900000), async (req, res) => {
    try {
      if (!gOk) return res.redirect(back("google_no_configurado"));
      const { code, state, error } = req.query;
      const saved = req.cookies && req.cookies.sdt_gstate;
      res.clearCookie("sdt_gstate", { path: "/api/auth/google" });
      if (error || typeof code !== "string" || typeof state !== "string" || !saved ||
          state.length !== saved.length || !crypto.timingSafeEqual(Buffer.from(state), Buffer.from(saved))) {
        return res.redirect(back("google_fallo"));
      }
      const { tokens } = await googleClient.getToken(code);
      const ticket = await googleClient.verifyIdToken({ idToken: tokens.id_token, audience: config.google.clientId });
      const g = ticket.getPayload();
      if (!g || !g.email || g.email_verified !== true || !g.sub) return res.redirect(back("google_correo_no_verificado"));
      const mail = g.email.toLowerCase();
      let u = (await db.prepare("SELECT * FROM users WHERE google_sub = ?").get(g.sub)) || await byEmail.get(mail);
      if (u) {
        if (!u.google_sub) await db.prepare("UPDATE users SET google_sub = ? WHERE id = ?").run(g.sub, u.id);
      } else {
        const info = await db.prepare("INSERT INTO users (email, nombre, google_sub) VALUES (?, ?, ?)").run(mail, String(g.name || "").slice(0, 80), g.sub);
        u = { id: info.lastInsertRowid };
      }
      await startSession(res, u.id);
      res.redirect(`${config.frontendOrigin}/index.html`);
    } catch {
      res.redirect(back("google_fallo"));
    }
  });

  return r;
}

module.exports = { authRouter };

