(function () {
  "use strict";
  var $ = function (s) { return document.querySelector(s); };
  var estado = $("#adm-estado"), panel = $("#adm-panel"), msg = $("#adm-msg"), yo = null;
  var api = window.sdtApi;
  var say = function (t, ok) { msg.textContent = t; msg.className = "pmsg " + (ok ? "ok" : "err"); msg.hidden = !t; if (t) msg.scrollIntoView({ block: "nearest" }); };
  var el = function (tag, cls, txt) { var e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; };
  var stop = function (t) { estado.textContent = t; estado.className = "pmsg err"; };
  var fail = function (err) { say(err && err.status ? err.message : "No se pudo conectar con el servidor. Revisa tu conexión e inténtalo de nuevo.", false); };
  var money = function (n) { return "$" + Number(n).toFixed(2); };

  if (!api || !window.sdtApiOn) { stop("El panel de administración necesita el servidor del sitio. Ábrelo desde la dirección del servidor (ver README)."); return; }

  $("#adm-salir").addEventListener("click", function (e) {
    e.preventDefault();
    var go = function () { location.href = "index.html"; };
    api("/api/auth/logout", { method: "POST", body: {} }).then(go, go);
  });

  api("/api/auth/me").then(function (d) {
    if (!d.usuario) {
      estado.textContent = ""; var a = el("a", "", "Inicia sesión"); a.href = "login.html";
      estado.append(a, " con una cuenta de administrador para entrar."); estado.className = "pmsg err"; return;
    }
    if (d.usuario.rol !== "admin") { stop("Esta sección es solo para administradores."); return; }
    yo = d.usuario; estado.hidden = true; panel.hidden = false; init();
  }).catch(function () { stop("No se pudo conectar con el servidor. Revisa tu conexión e inténtalo de nuevo."); });

  function init() {
    document.querySelectorAll("[data-tab]").forEach(function (b) {
      b.addEventListener("click", function () {
        say("");
        document.querySelectorAll("[data-tab]").forEach(function (x) { x.setAttribute("aria-selected", String(x === b)); });
        ["inventario", "usuarios", "pedidos"].forEach(function (n) { $("#tab-" + n).hidden = b.dataset.tab !== n; });
        if (b.dataset.tab === "usuarios") cargarUsuarios();
        if (b.dataset.tab === "pedidos") cargarPedidos();
        if (b.dataset.tab === "inventario") cargarInventario();
      });
    });
    cargarInventario();
    $("#form-user").addEventListener("submit", nuevoUsuario);
    $("#form-dulce").addEventListener("submit", nuevoDulce);
  }

  /* ---------------- Fotos y dulces nuevos ---------------- */
  function subirFoto(file) {
    if (["image/jpeg", "image/png", "image/webp"].indexOf(file.type) < 0) return Promise.reject(Object.assign(new Error("La foto debe ser JPG, PNG o WEBP."), { status: 400 }));
    if (file.size > 4 * 1024 * 1024) return Promise.reject(Object.assign(new Error("La foto pesa más de 4 MB. Elige una más ligera."), { status: 400 }));
    return fetch((window.sdtApiBase || "") + "/api/admin/imagen", { method: "POST", credentials: "include", headers: { "Content-Type": file.type }, body: file })
      .then(function (r) { return r.json().catch(function () { return null; }).then(function (d) {
        if (!r.ok) { var e = new Error(d && d.mensaje ? d.mensaje : "No se pudo subir la foto."); e.status = r.status; throw e; }
        return d.imagen;
      }); });
  }
  function nuevoDulce(e) {
    e.preventDefault();
    var nombre = $("#n-nombre").value.trim(), raw = $("#n-stock").value.trim(), f = $("#n-foto").files[0];
    if (!nombre) { say("Escribe el nombre del dulce.", false); $("#n-nombre").focus(); return; }
    var stock = raw === "" ? 500 : Number(raw);
    if (!Number.isInteger(stock) || stock < 0) { say("Las existencias deben ser un número entero de 0 o más.", false); $("#n-stock").focus(); return; }
    var b = $("#n-guardar"); b.disabled = true;
    (f ? subirFoto(f) : Promise.resolve(undefined))
      .then(function (ruta) { var body = { nombre: nombre, descripcion: $("#n-desc").value.trim(), stock: stock }; if (ruta) body.imagen = ruta; return api("/api/admin/productos", { method: "POST", body: body }); })
      .then(function () { say("Dulce agregado: " + nombre + ". Ya aparece en la tienda.", true); $("#form-dulce").reset(); cargarInventario(); })
      .catch(fail).then(function () { b.disabled = false; });
  }

  /* ---------------- Inventario ---------------- */
  function cargarInventario() {
    api("/api/admin/inventario").then(function (d) {
      var tb = $("#tabla-prod tbody"); tb.textContent = "";
      var UMBRAL = d.pocos || 50;
      d.productos.forEach(function (p) {
        var tr = el("tr"), td1 = el("td", "adm-prod"), im = el("img"); im.src = p.imagen; im.alt = ""; im.width = 56; im.height = 56;
        var nom = el("input", "adm-nom"); nom.type = "text"; nom.maxLength = 80; nom.value = p.nombre; nom.setAttribute("aria-label", "Nombre del dulce");
        var des = el("input", "adm-desc"); des.type = "text"; des.maxLength = 500; des.value = p.descripcion || ""; des.placeholder = "Descripción (se ve en la página del dulce)"; des.setAttribute("aria-label", "Descripción de " + p.nombre);
        var foto = el("input"); foto.type = "file"; foto.accept = "image/jpeg,image/png,image/webp"; foto.hidden = true;
        var fotob = el("button", "adm-btn adm-mini", "Cambiar foto"); fotob.type = "button";
        fotob.addEventListener("click", function () { foto.click(); });
        foto.addEventListener("change", function () {
          if (!foto.files[0]) return;
          subirFoto(foto.files[0]).then(function (ruta) { return api("/api/admin/inventario/" + encodeURIComponent(p.id), { method: "PUT", body: { imagen: ruta } }); })
            .then(function () { say("Foto actualizada: " + p.nombre + ".", true); cargarInventario(); }).catch(fail);
        });
        var cajaNom = el("div", "adm-cajanom"); cajaNom.append(nom, des);
        var etq = null;
        if (p.stock !== null && p.stock <= 0) etq = el("span", "adm-pocos adm-agot", "Agotado");
        else if (p.stock !== null && p.stock <= UMBRAL) etq = el("span", "adm-pocos", "Quedan pocos");
        var fila = el("div", "adm-fila"); fila.append(fotob, foto); if (etq) fila.append(etq); cajaNom.append(fila);
        td1.append(im, cajaNom);
        var st = el("input"); st.type = "number"; st.min = "0"; st.step = "1"; st.inputMode = "numeric"; st.value = p.stock === null ? "" : p.stock;
        st.setAttribute("aria-label", "Existencias de " + p.nombre);
        var aj = el("input"); aj.type = "number"; aj.step = "1"; aj.inputMode = "numeric"; aj.placeholder = "+50 o -3"; aj.setAttribute("aria-label", "Sumar o restar existencias de " + p.nombre);
        var ajb = el("button", "adm-btn", "Aplicar"); ajb.type = "button";
        var tdAj = el("td"); tdAj.append(aj, ajb);
        var vis = el("input"); vis.type = "checkbox"; vis.checked = p.activo; vis.setAttribute("aria-label", "Visible: " + p.nombre);
        var g = el("button", "adm-btn", "Guardar"); g.type = "button";
        g.addEventListener("click", function () {
          var nuevoNombre = nom.value.trim();
          if (!nuevoNombre) { say("Escribe el nombre del dulce.", false); nom.focus(); return; }
          var raw = st.value.trim(), stock = raw === "" ? null : Number(raw);
          if (stock !== null && (!Number.isInteger(stock) || stock < 0)) { say("Las existencias deben ser un número entero de 0 o más.", false); st.focus(); return; }
          api("/api/admin/inventario/" + encodeURIComponent(p.id), { method: "PUT", body: { stock: stock, activo: vis.checked, nombre: nuevoNombre, descripcion: des.value.trim() } })
            .then(function () { say("Guardado: " + p.nombre + ".", true); cargarInventario(); }).catch(fail);
        });
        ajb.addEventListener("click", function () {
          var n = Number(aj.value.trim());
          if (!Number.isInteger(n) || n === 0) { say("Escribe un número entero distinto de 0 (ej. 50 para sumar, -3 para restar).", false); aj.focus(); return; }
          api("/api/admin/inventario/" + encodeURIComponent(p.id) + "/ajuste", { method: "POST", body: { cambio: n, motivo: "Ajuste desde el panel" } })
            .then(function (r) { say(p.nombre + ": ahora hay " + r.stock + ".", true); cargarInventario(); }).catch(fail);
        });
        var bor = el("button", "adm-btn adm-peligro", "Borrar"); bor.type = "button";
        bor.addEventListener("click", function () {
          if (!window.confirm("¿Borrar \"" + p.nombre + "\" del catálogo? Esto no se puede deshacer.")) return;
          api("/api/admin/productos/" + encodeURIComponent(p.id), { method: "DELETE" })
            .then(function () { say("Borrado: " + p.nombre + ".", true); cargarInventario(); }).catch(fail);
        });
        var tdS = el("td"); tdS.appendChild(st); var tdV = el("td"); tdV.appendChild(vis); var tdG = el("td", "adm-acc"); tdG.append(g, bor);
        tr.append(td1, tdS, tdAj, tdV, tdG); tb.appendChild(tr);
      });
    }).catch(fail);
  }

  /* ---------------- Usuarios ---------------- */
  function cargarUsuarios() {
    api("/api/admin/usuarios").then(function (d) {
      var tb = $("#tabla-user tbody"); tb.textContent = "";
      d.usuarios.forEach(function (u) {
        var tr = el("tr"), tdN = el("td", "", u.nombre || "—"), tdE = el("td", "", u.email + (u.google ? " (Google)" : ""));
        var sel = el("select"); [["cliente", "Cliente"], ["admin", "Administrador"]].forEach(function (o) { var op = el("option", "", o[1]); op.value = o[0]; sel.appendChild(op); });
        sel.value = u.rol; sel.setAttribute("aria-label", "Rol de " + u.email);
        sel.addEventListener("change", function () {
          api("/api/admin/usuarios/" + u.id, { method: "PATCH", body: { rol: sel.value } })
            .then(function () { say("Rol actualizado: " + u.email + ".", true); if (u.id === yo.id) location.reload(); })
            .catch(function (err) { fail(err); cargarUsuarios(); });
        });
        var del = el("button", "adm-btn adm-peligro", "Eliminar"); del.type = "button"; del.disabled = u.id === yo.id;
        del.title = u.id === yo.id ? "No puedes eliminar tu propia cuenta" : "";
        del.addEventListener("click", function () {
          if (!window.confirm("¿Eliminar a " + u.email + "? Esta acción no se puede deshacer.")) return;
          api("/api/admin/usuarios/" + u.id, { method: "DELETE" }).then(function () { say("Usuario eliminado.", true); cargarUsuarios(); }).catch(fail);
        });
        var tdR = el("td"); tdR.appendChild(sel); var tdD = el("td"); tdD.appendChild(del);
        tr.append(tdN, tdE, tdR, tdD); tb.appendChild(tr);
      });
    }).catch(fail);
  }
  function nuevoUsuario(e) {
    e.preventDefault();
    var nombre = $("#u-nombre").value.trim(), email = $("#u-email").value.trim(), pass = $("#u-pass").value;
    if (!nombre) { say("Escribe el nombre.", false); $("#u-nombre").focus(); return; }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) { say("El correo electrónico no es válido.", false); $("#u-email").focus(); return; }
    if (pass.length < 8) { say("La contraseña debe tener al menos 8 caracteres.", false); $("#u-pass").focus(); return; }
    api("/api/admin/usuarios", { method: "POST", body: { nombre: nombre, email: email, password: pass, rol: $("#u-rol").value } })
      .then(function () { say("Usuario creado: " + email + ".", true); $("#form-user").reset(); cargarUsuarios(); }).catch(fail);
  }

  /* ---------------- Pedidos ---------------- */
  var ESTADOS = { pendiente: "Pendiente de pago", pagado: "Pagado", fallido: "Pago fallido", expirado: "Expirado", revisar: "Revisar monto", error: "Error" };
  var METODOS = { tarjeta: "Tarjeta", paypal: "PayPal", mercadopago: "Mercado Pago" };
  function cargarPedidos() {
    api("/api/admin/pedidos").then(function (d) {
      var tb = $("#tabla-ped tbody"); tb.textContent = "";
      if (!d.pedidos.length) { var tr0 = el("tr"), td0 = el("td", "", "Todavía no hay pedidos."); td0.colSpan = 6; tr0.appendChild(td0); tb.appendChild(tr0); return; }
      d.pedidos.forEach(function (o) {
        var tr = el("tr");
        tr.append(el("td", "", o.created_at), el("td", "", o.nombre + " " + o.apellidos + " · " + o.ciudad + ", " + o.estado + " · " + (o.entrega === "paqueteria" ? "paquetería" : "domicilio")),
          el("td", "", o.email + " · " + o.telefono), el("td", "", String(o.dulces || 0)), el("td", "", money(o.total)), el("td", "", (ESTADOS[o.status] || o.status) + " · " + (METODOS[o.metodo] || o.metodo)));
        tb.appendChild(tr);
      });
    }).catch(fail);
  }
})();
