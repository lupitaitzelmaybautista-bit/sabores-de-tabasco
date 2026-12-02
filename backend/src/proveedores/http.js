"use strict";
/** fetch con tiempo límite. Los errores NUNCA incluyen claves ni encabezados de autorización. */
async function pedir(url, opciones = {}, { ms = 15000 } = {}) {
  let res;
  try {
    res = await fetch(url, { ...opciones, signal: AbortSignal.timeout(ms) });
  } catch {
    const e = new Error("No se pudo conectar con el proveedor de pago."); e.red = true; throw e;
  }
  const texto = await res.text();
  let json = null; try { json = JSON.parse(texto); } catch { /* no era JSON */ }
  return { ok: res.ok, status: res.status, json };
}
/** "220.40" → 22040 (centavos enteros). Devuelve null si no es un monto válido. */
function aCentavos(v) {
  const n = typeof v === "number" ? v : Number(String(v));
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) : null;
}
const aPesos = (cents) => (cents / 100).toFixed(2);
module.exports = { pedir, aCentavos, aPesos };
