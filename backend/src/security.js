"use strict";
const crypto = require("crypto");
const { promisify } = require("util");
const scrypt = promisify(crypto.scrypt);

// Contraseñas con scrypt (viene dentro de Node.js: no necesita compilar nada). Formato: $scrypt$N$r$p$sal$hash
const N = 16384, R = 8, P = 1, LEN = 64;
const COOKIE = "sdt_sid";
const sha256 = (s) => crypto.createHash("sha256").update(s).digest("hex");

async function hashPassword(pw) {
  const sal = crypto.randomBytes(16);
  const h = await scrypt(pw.normalize("NFKC"), sal, LEN, { N, r: R, p: P, maxmem: 64 * 1024 * 1024 });
  return `$scrypt$${N}$${R}$${P}$${sal.toString("base64url")}$${h.toString("base64url")}`;
}

// Hash falso para gastar el mismo tiempo cuando el correo no existe (evita adivinar qué correos están registrados).
let dummy;
async function verifyPassword(hash, pw) {
  if (!dummy) dummy = await hashPassword("contraseña-falsa-para-igualar-tiempos");
  try {
    const [, tipo, n, r, p, sal, esperado] = (hash || dummy).split("$");
    if (tipo !== "scrypt") return false;
    const esp = Buffer.from(esperado, "base64url");
    const h = await scrypt(String(pw).normalize("NFKC"), Buffer.from(sal, "base64url"), esp.length, { N: +n, r: +r, p: +p, maxmem: 64 * 1024 * 1024 });
    return crypto.timingSafeEqual(h, esp) && !!hash;
  } catch {
    return false;
  }
}

async function createSession(db, config, userId) {
  const token = crypto.randomBytes(32).toString("base64url");
  const expires = Date.now() + config.sessionDays * 86400000;
  await db.prepare("INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)").run(sha256(token), userId, expires);
  return { token, expires };
}
function setSessionCookie(res, config, token) {
  res.cookie(COOKIE, token, { httpOnly: true, secure: config.cookieSecure, sameSite: "lax", maxAge: config.sessionDays * 86400000, path: "/" });
}
const clearSessionCookie = (res, config) => res.clearCookie(COOKIE, { httpOnly: true, secure: config.cookieSecure, sameSite: "lax", path: "/" });

/** Middleware: pone req.user (o null) a partir de la cookie de sesión. */
function loadUser(db) {
  const q = db.prepare(`SELECT u.id, u.email, u.nombre, u.rol FROM sessions s JOIN users u ON u.id = s.user_id
                        WHERE s.token_hash = ? AND s.expires_at > ?`);
  return async (req, _res, next) => {
    req.user = null;
    const t = req.cookies && req.cookies[COOKIE];
    if (typeof t === "string" && t.length < 100) req.user = (await q.get(sha256(t), Date.now())) || null;
    next();
  };
}
const requireAuth = (req, res, next) => (req.user ? next() : res.status(401).json({ mensaje: "Inicia sesión para continuar." }));
const requireAdmin = (req, res, next) => {
  if (!req.user) return res.status(401).json({ mensaje: "Inicia sesión para continuar." });
  if (req.user.rol !== "admin") return res.status(403).json({ mensaje: "Esta sección es solo para administradores." });
  next();
};

/**
 * ¿El Origin de la petición es el propio sitio? Se acepta el de BASE_URL/FRONTEND_ORIGIN y también el que coincide con el
 * Host al que llegó la petición (así "localhost", "127.0.0.1" o la IP de tu red local funcionan igual). Un sitio ajeno
 * nunca coincide: el navegador pone su propio dominio en Origin y no puede falsificar el Host.
 */
function origenPermitido(origin, host, config) {
  if (!origin) return false;
  if (config.origins.includes(origin)) return true;
  try { return !!host && new URL(origin).host.toLowerCase() === String(host).toLowerCase(); } catch { return false; }
}

/** Defensa CSRF para peticiones que cambian datos: el Origin debe ser el del sitio. */
function originCheck(config) {
  return (req, res, next) => {
    if (["GET", "HEAD", "OPTIONS"].includes(req.method)) return next();
    const origin = req.get("origin");
    if (origin ? !origenPermitido(origin, req.get("host"), config) : req.cookies && req.cookies[COOKIE]) {
      return res.status(403).json({ mensaje: "Origen no permitido. Abre el sitio con la misma dirección que escribiste al encender el servidor (por ejemplo http://localhost:3000) y vuelve a intentarlo." });
    }
    next();
  };
}

const publicUser = (u) => ({ id: u.id, nombre: u.nombre, email: u.email, rol: u.rol });

module.exports = { COOKIE, hashPassword, verifyPassword, sha256, createSession, setSessionCookie, clearSessionCookie, loadUser, requireAuth, requireAdmin, originCheck, origenPermitido, publicUser };

