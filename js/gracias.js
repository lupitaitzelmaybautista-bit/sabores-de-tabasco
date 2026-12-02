(function () {
  "use strict";
  var t = document.getElementById("g-titulo"), x = document.getElementById("g-texto");
  if (!t) return;
  var qs = new URLSearchParams(location.search), sid = qs.get("session_id"), pid = qs.get("pedido");
  var api = window.sdtApi;
  if ((!sid && !pid) || !api || !window.sdtApiOn) { t.textContent = "Pedido no encontrado"; x.textContent = "No pudimos identificar tu pedido."; return; }
  var intentos = 0;
  function msg(titulo, texto) { t.textContent = titulo; x.textContent = texto; }
  function revisar() {
    api("/api/pedidos/estado?" + (pid ? "pedido=" + encodeURIComponent(pid) : "session_id=" + encodeURIComponent(sid))).then(function (d) {
      if (d.estado === "pagado") {
        try { localStorage.removeItem("sdt_cart_v1"); localStorage.removeItem("sdt_nota"); } catch (e) {}
        document.querySelectorAll("[data-cart-count]").forEach(function (b) { b.textContent = "0"; });
        msg("¡Pago confirmado!", "Gracias por tu compra. Recibimos tu pago de $" + Number(d.total).toFixed(2) + " y te contactaremos para coordinar la entrega.");
      } else if (d.estado === "fallido" || d.estado === "expirado") {
        msg("El pago no se completó", "No se realizó ningún cobro. Tu carrito sigue guardado: puedes intentarlo de nuevo.");
      } else if (d.estado === "revisar") {
        msg("Estamos revisando tu pedido", "Hay que verificar tu pago manualmente. Escríbenos por WhatsApp y te ayudamos.");
      } else if (++intentos < 10) {
        msg("Esperando la confirmación del pago…", "Tu pedido se marca como pagado solo cuando el banco lo confirma. Esto tarda unos segundos.");
        setTimeout(revisar, 2500);
      } else {
        msg("Aún no recibimos la confirmación", "Si ya pagaste, se reflejará en unos minutos; no hagas otro pago. Si tienes dudas, escríbenos por WhatsApp.");
      }
    }).catch(function (err) {
      if (err && err.status === 404) msg("Pedido no encontrado", "No encontramos ese pedido. Si acabas de pagar, espera un momento y recarga la página.");
      else msg("No pudimos consultar tu pedido", "Revisa tu conexión e inténtalo de nuevo.");
    });
  }
  revisar();
})();
