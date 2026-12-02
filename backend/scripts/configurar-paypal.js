"use strict";
// Guarda tus credenciales de PayPal en backend/.env y comprueba que PayPal las acepte.
// Uso:  npm run configurar-paypal
//  o:   PAYPAL_ENV=sandbox PAYPAL_CLIENT_ID=... PAYPAL_CLIENT_SECRET=... npm run configurar-paypal
const fs = require("fs");
const path = require("path");
const readline = require("readline");

const ENV_FILE = path.join(__dirname, "..", ".env");
const EJEMPLO = path.join(__dirname, "..", ".env.example");

function ask(q) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    rl.on("close", () => resolve(""));
    rl.question(q, (a) => { resolve(a); rl.close(); });
  });
}

/** Cambia (o agrega) KEY=valor en el texto de un .env sin tocar las demás líneas. */
function poner(texto, clave, valor) {
  const re = new RegExp(`^${clave}=.*$`, "m");
  return re.test(texto) ? texto.replace(re, () => `${clave}=${valor}`) : texto.replace(/\s*$/, "\n") + `${clave}=${valor}\n`;
}

(async () => {
  const modo = ((process.env.PAYPAL_ENV || (await ask("¿Modo? escribe 'sandbox' (pruebas, recomendado) o 'live' (cobros reales) [sandbox]: "))).trim() || "sandbox").toLowerCase();
  if (!["sandbox", "live"].includes(modo)) { console.error("El modo debe ser sandbox o live."); process.exit(1); }
  const id = (process.env.PAYPAL_CLIENT_ID || (await ask("Client ID de PayPal: "))).trim();
  const secret = (process.env.PAYPAL_CLIENT_SECRET || (await ask("Secret de PayPal: "))).trim();
  if (!id || !secret) { console.error("Faltan el Client ID o el Secret (developer.paypal.com → Apps & Credentials)."); process.exit(1); }

  const base = modo === "live" ? "https://api-m.paypal.com" : "https://api-m.sandbox.paypal.com";
  try {
    const r = await fetch(`${base}/v1/oauth2/token`, {
      method: "POST",
      headers: { Authorization: "Basic " + Buffer.from(`${id}:${secret}`).toString("base64"), "Content-Type": "application/x-www-form-urlencoded" },
      body: "grant_type=client_credentials",
    });
    if (!r.ok) { console.error(`PayPal rechazó las credenciales (${r.status}). Revisa que sean del modo "${modo}" (las de Sandbox y Live son distintas). No se guardó nada.`); process.exit(1); }
  } catch (e) {
    console.error("No pude comunicarme con PayPal (revisa tu internet):", e && e.message, "\nNo se guardó nada.");
    process.exit(1);
  }

  let texto = fs.existsSync(ENV_FILE) ? fs.readFileSync(ENV_FILE, "utf8") : fs.readFileSync(EJEMPLO, "utf8");
  texto = poner(poner(poner(texto, "PAYPAL_ENV", modo), "PAYPAL_CLIENT_ID", id), "PAYPAL_CLIENT_SECRET", secret);
  fs.writeFileSync(ENV_FILE, texto, { mode: 0o600 });
  console.log(`Listo: PayPal (${modo}) quedó configurado y PayPal aceptó las credenciales.`);
  console.log("Reinicia el servidor (ciérralo y vuelve a encenderlo) para que aparezca disponible en la página de pago.");
})();
