(function () {
  "use strict";
  var C = window.SITE_CONFIG || {}, $ = function (s) { return document.querySelector(s); };
  var form = $("#auth-form"), msg = $("#auth-msg"), mode = "login";
  if (!form) return;
  var API = C.API_URL ? C.API_URL.replace(/\/$/, "") : "", ON = !!API || location.protocol !== "file:";
  var say = function (t, ok) { msg.textContent = t; msg.className = "pmsg " + (ok ? "ok" : "err"); msg.hidden = !t; };
  var v = function (n) { return form.elements[n].value; };
  var offline = "Para iniciar sesión hay que abrir el sitio desde el servidor (ver README). No se envió ni se guardó ningún dato.";

  function setMode(m) {
    mode = m; say("");
    document.querySelectorAll("[data-mode]").forEach(function (b) { b.setAttribute("aria-selected", String(b.dataset.mode === m)); });
    document.querySelectorAll(".solo-reg").forEach(function (x) { x.hidden = m !== "register"; });
    $("#auth-title").textContent = m === "login" ? "Iniciar sesión" : "Crear cuenta";
    $("#auth-submit").textContent = m === "login" ? "Iniciar sesión" : "Crear cuenta";
    form.elements.password.autocomplete = m === "login" ? "current-password" : "new-password";
  }
  document.querySelectorAll("[data-mode]").forEach(function (b) { b.addEventListener("click", function () { setMode(b.dataset.mode); }); });

  function post(path, body) {
    return fetch(API + path, { method: "POST", credentials: "include", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })
      .then(function (r) { return r.json().catch(function () { return null; }).then(function (d) { if (!r.ok) { var e = new Error(d && d.mensaje ? d.mensaje : "Este sitio no está conectado al servidor de Sabores de Tabasco (la respuesta no vino de él). Ábrelo desde http://localhost:3000 con el servidor encendido: en la carpeta backend ejecuta npm start."); e.status = r.status; throw e; } return d; }); });
  }

  form.addEventListener("submit", function (e) {
    e.preventDefault();
    var f = form.elements, bad = null;
    Array.prototype.forEach.call(f, function (x) { x.removeAttribute && x.removeAttribute("aria-invalid"); });
    var need = function (n, ok, t) { if (!ok && !bad) bad = [n, t]; };
    need("nombre", mode === "login" || v("nombre").trim().length > 0, "Escribe tu nombre.");
    need("email", v("email").trim().length > 0, "Escribe tu correo electrónico.");
    need("email", /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v("email").trim()), "El correo electrónico no es válido.");
    need("password", v("password").length > 0, "Escribe tu contraseña.");
    need("password", mode === "login" || v("password").length >= 8, "La contraseña debe tener al menos 8 caracteres.");
    need("password2", mode === "login" || v("password2") === v("password"), "Las contraseñas no coinciden.");
    if (bad) { f[bad[0]].setAttribute("aria-invalid", "true"); say(bad[1], false); f[bad[0]].focus(); return; }
    if (!ON) { say(offline, false); return; }
    var btn = $("#auth-submit"); btn.disabled = true; say("Un momento…", true);
    post(mode === "login" ? "/api/auth/login" : "/api/auth/register", { nombre: v("nombre").trim(), email: v("email").trim(), password: v("password") })
      .then(function () { say(mode === "login" ? "Sesión iniciada." : "Cuenta creada.", true); location.href = "index.html"; })
      .catch(function (err) { say(err.status ? err.message : "No se pudo conectar con el servidor. Revisa tu conexión.", false); })
      .then(function () { btn.disabled = false; });
  });

  /* Google: el servidor lleva todo el proceso y guarda el secreto; aquí solo se navega a su dirección. */
  $("#btn-google").addEventListener("click", function () {
    if (!ON) { say(offline, false); return; }
    location.href = API + "/api/auth/google";
  });

  var errores = {
    google_no_configurado: "El inicio con Google todavía no está configurado en el servidor.",
    google_fallo: "No se pudo completar el inicio con Google. Inténtalo de nuevo.",
    google_correo_no_verificado: "Tu cuenta de Google no tiene el correo verificado, así que no podemos usarla."
  };
  var q = new URLSearchParams(location.search).get("error");
  setMode("login");
  if (q && errores[q]) say(errores[q], false);

  /* Diagnóstico al abrir la página: la causa más común de "no puedo iniciar sesión" es abrir el sitio sin el servidor
     (doble clic en el .html, o desde XAMPP/Apache). Se avisa de inmediato y con instrucciones claras. */
  var AVISO = "El servidor del sitio no está encendido o abriste el sitio desde otra dirección (doble clic en el archivo o desde XAMPP). " +
    "Enciende el servidor (Windows: INICIAR-SITIO.bat · Mac/Linux: ./iniciar-sitio.sh) y abre http://localhost:3000/login.html";
  if (!ON) { say(AVISO, false); return; }
  fetch(API + "/api/auth/me", { credentials: "include" })
    .then(function (r) { return r.json().then(function (d) { return d && "usuario" in d; }, function () { return false; }); })
    .then(function (ok) { if (!ok && !(q && errores[q])) say(AVISO, false); })
    .catch(function () { if (!(q && errores[q])) say(AVISO, false); });
})();
