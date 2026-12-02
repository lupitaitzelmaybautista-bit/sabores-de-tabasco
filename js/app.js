(function () {
  "use strict";
  var C = window.SITE_CONFIG || {}, KEY = "sdt_cart_v1", NOTE = "sdt_nota", MAX = 99;
  var IVA = C.IVA_PORCENTAJE == null ? 16 : C.IVA_PORCENTAJE, ENVIO = C.ENVIO_MENUDEO == null ? 100 : C.ENVIO_MENUDEO, MEN = C.PRECIO_MENUDEO || 30, MAY = C.PRECIO_MAYOREO || 15, DESDE = C.MAYOREO_DESDE || 20;
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var money = function (n) { return "$" + n.toFixed(2); };
  var mem = null;

  function load() {
    var a = mem;
    if (!a) { try { a = JSON.parse(localStorage.getItem(KEY)); } catch (e) { a = null; } }
    if (!Array.isArray(a)) return [];
    return a.filter(function (i) {
      return i && typeof i.id === "string" && Number.isInteger(i.qty) && i.qty > 0 && /^img\/[\w.-]+$/.test(i.img);
    }).map(function (i) { return { id: i.id, name: String(i.name), img: i.img, qty: Math.min(i.qty, MAX) }; });
  }
  function save(c) {
    mem = c;
    try { localStorage.setItem(KEY, JSON.stringify(c)); } catch (e) {}
    refresh();
  }
  function totals(c) {
    var q = c.reduce(function (s, i) { return s + i.qty; }, 0);
    var unit = q >= DESDE ? MAY : MEN;
    var envio = q && q < DESDE ? ENVIO : 0;
    var ivaC = Math.round((q * unit + envio) * IVA);   /* centavos: IVA sobre productos + envío, igual que el servidor */
    return { qty: q, unit: unit, total: q * unit, envio: envio, iva: ivaC / 100, grand: (Math.round((q * unit + envio) * 100) + ivaC) / 100, falta: Math.max(0, DESDE - q), mayoreo: q >= DESDE };
  }
  function mayoMsg(t) {
    if (!t.qty) return "";
    return t.mayoreo
      ? "Precio de mayoreo aplicado: " + money(MAY) + " por dulce. Envío gratis."
      : "Precio aplicado: " + money(MEN) + " por dulce (menudeo). Te faltan " + t.falta + " para mayoreo y envío gratis.";
  }
  function el(tag, cls, txt) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (txt != null) e.textContent = txt;
    return e;
  }
  function toast(msg) {
    var t = $("#toast");
    if (!t) { t = el("div"); t.id = "toast"; t.setAttribute("role", "status"); document.body.appendChild(t); }
    t.textContent = msg; t.className = "show";
    clearTimeout(toast.h); toast.h = setTimeout(function () { t.className = ""; }, 1800);
  }


  function added(name, n) {
    var p = $("#added");
    if (!p) {
      p = el("div"); p.id = "added"; p.setAttribute("role", "status");
      p.innerHTML = '<p class="a-t">Recién agregado a tu carrito</p><p class="a-n"></p><div class="a-b"><a class="a-ver" href="carrito.html">Ver carrito</a><button type="button" class="a-seg">Seguir comprando</button></div>';
      document.body.appendChild(p);
      $(".a-seg", p).addEventListener("click", function () { p.className = ""; });
    }
    $(".a-n", p).textContent = n + " × " + name; p.className = "show";
    clearTimeout(added.h); added.h = setTimeout(function () { p.className = ""; }, 7000);
  }

  /* ---------- Contador del encabezado y páginas ---------- */
  function refresh() {
    var c = load(), t = totals(c);
    document.querySelectorAll("[data-cart-count]").forEach(function (b) { b.textContent = t.qty; });
    if ($("#cart-list")) renderCart(c, t);
    if ($("#pago-items")) renderPago(c, t);
  }

  /* ---------- Agregar desde el catálogo ---------- */
  document.addEventListener("click", function (e) {
    var b = e.target.closest("[data-add]");
    if (!b) return;
    var card = b.closest(".card"), id = card.dataset.id, c = load();
    if (STOCK[id] && STOCK[id].agotado) { toast("Este dulce está agotado"); return; }
    var it = c.filter(function (i) { return i.id === id; })[0];
    if (it) { if (it.qty >= MAX) { toast("Máximo " + MAX + " por producto"); return; } it.qty++; }
    else c.push({ id: id, name: $("h3", card).textContent.trim(), img: $("img", card).getAttribute("src"), qty: 1 });
    save(c);
    added($("h3", card).textContent.trim(), 1);
  });

  /* ---------- Página del carrito ---------- */
  function renderCart(c, t) {
    $("#cart-empty").hidden = c.length > 0;
    $("#cart-full").hidden = c.length === 0;
    var ul = $("#cart-list"); ul.textContent = "";
    c.forEach(function (i) {
      var li = el("li", "crow"); li.dataset.id = i.id;
      var im = el("img"); im.src = i.img; im.alt = i.name;
      var info = el("div", "cinfo"); info.appendChild(el("b", "", i.name)); info.appendChild(el("small", "", money(t.unit) + " por dulce"));
      var q = el("div", "q");
      var m = el("button", "", "−"); m.type = "button"; m.dataset.act = "dec"; m.setAttribute("aria-label", "Disminuir cantidad de " + i.name); m.disabled = i.qty <= 1;
      var n = el("span", "", String(i.qty)); n.setAttribute("aria-label", "Cantidad");
      var p = el("button", "", "+"); p.type = "button"; p.dataset.act = "inc"; p.setAttribute("aria-label", "Aumentar cantidad de " + i.name); p.disabled = i.qty >= MAX;
      q.append(m, n, p);
      var del = el("button", "lnk", "Eliminar"); del.type = "button"; del.dataset.act = "del"; del.setAttribute("aria-label", "Eliminar " + i.name);
      var ctl = el("div", "cctl"); ctl.append(q, del);
      li.append(im, info, ctl, el("b", "cline", money(i.qty * t.unit)));
      ul.appendChild(li);
    });
    $("#sum-qty").textContent = t.qty;
    $("#sum-unit").textContent = money(t.unit);
    $("#sum-sub").textContent = money(t.total);
    $("#sum-envio").textContent = t.envio ? money(t.envio) : "Gratis";
    $("#sum-iva").textContent = money(t.iva);
    $("#sum-total").textContent = money(t.grand);
    $("#mayo-msg").textContent = mayoMsg(t);
    $("#mayo-bar").style.width = Math.min(100, t.qty / DESDE * 100) + "%";
  }
  var list = $("#cart-list");
  if (list) {
    list.addEventListener("click", function (e) {
      var b = e.target.closest("button[data-act]"); if (!b) return;
      var id = b.closest("li").dataset.id, c = load();
      var it = c.filter(function (i) { return i.id === id; })[0]; if (!it) return;
      if (b.dataset.act === "inc") it.qty = Math.min(MAX, it.qty + 1);
      if (b.dataset.act === "dec") it.qty = Math.max(1, it.qty - 1);
      if (b.dataset.act === "del") c = c.filter(function (i) { return i.id !== id; });
      save(c);
    });
    var nota = $("#nota");
    try { nota.value = localStorage.getItem(NOTE) || ""; } catch (e) {}
    nota.addEventListener("input", function () { try { localStorage.setItem(NOTE, nota.value.slice(0, 300)); } catch (e) {} });
  }

  /* ---------- Página de pago ---------- */
  function renderPago(c, t) {
    var box = $("#pago-items"); box.textContent = "";
    c.forEach(function (i) {
      var d = el("div", "pi"), th = el("span", "th"), im = el("img"); im.src = i.img; im.alt = "";
      th.append(im, el("i", "", String(i.qty)));
      d.append(th, el("span", "", i.name), el("b", "", money(i.qty * t.unit)));
      box.appendChild(d);
    });
    if (!c.length) box.appendChild(el("p", "mut", "Tu carrito está vacío."));
    $("#pago-sub").textContent = money(t.total);
    $("#pago-envio").textContent = !t.qty ? "—" : t.envio ? money(t.envio) : "Gratis";
    $("#pago-iva").textContent = t.qty ? money(t.iva) : "—";
    $("#pago-tot").textContent = money(t.grand);
    $("#pago-mayo").textContent = mayoMsg(t);
    $("#pago-vacio").hidden = c.length > 0;
  }
  var form = $("#pago-form");
  if (form) {
    var msg = $("#pago-msg");
    var say = function (t, ok) { msg.textContent = t; msg.className = "pmsg " + (ok ? "ok" : "err"); msg.hidden = !t; if (t) msg.scrollIntoView({ block: "nearest" }); };
    var val = function (n) { return form.elements[n].value.trim(); };
    var envio = function () { return true; }; /* domicilio y paquetería requieren dirección */
    form.querySelectorAll('input[name="ent"]').forEach(function (r) {
      r.addEventListener("change", function () {
        form.querySelectorAll(".seg label").forEach(function (l) { l.classList.toggle("on", l.querySelector("input").checked); });
        form.querySelector("#bloque-envio").hidden = !envio();
      });
    });
    function check() {
      var bad = [], f = form.elements;
      Array.prototype.forEach.call(f, function (x) { x.removeAttribute && x.removeAttribute("aria-invalid"); });
      var need = function (n, ok, t) { if (!ok) bad.push([n, t]); };
      need("correo", /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(val("correo")), "Escribe un correo electrónico válido.");
      need("nombre", val("nombre").length > 0, "Escribe tu nombre.");
      need("apellidos", val("apellidos").length > 0, "Escribe tus apellidos.");
      if (envio()) {
        need("direccion", val("direccion").length > 4, "Escribe la dirección de entrega.");
        need("cp", /^\d{5}$/.test(val("cp")), "El código postal debe tener 5 dígitos.");
        need("ciudad", val("ciudad").length > 0, "Escribe la ciudad.");
        need("estado", val("estado").length > 0, "Escribe el estado.");
      }
      need("telefono", val("telefono").replace(/\D/g, "").length === 10, "El teléfono debe tener 10 dígitos.");
      bad.forEach(function (b) { f[b[0]].setAttribute("aria-invalid", "true"); });
      if (bad.length) { say(bad[0][1] + (bad.length > 1 ? " (Faltan " + (bad.length - 1) + " campo(s) más.)" : ""), false); f[bad[0][0]].focus(); return false; }
      return true;
    }
    function customer() {
      return { correo: val("correo"), nombre: val("nombre"), apellidos: val("apellidos"), telefono: val("telefono"),
        entrega: form.elements.ent.value, direccion: val("direccion"), referencia: val("referencia"), cp: val("cp"), ciudad: val("ciudad"), estado: val("estado") };
    }
    /* Métodos de pago: la página solo deja elegir los que el servidor tiene configurados. */
    var INFO = {
      paypal: ["Pagar con PayPal", "Te llevamos a PayPal para pagar con tu saldo o con las tarjetas de tu cuenta. Tu pedido se marca como pagado solo cuando PayPal lo confirma al servidor."]
    };
    var metodo = function () { var r = form.querySelector('input[name="metodo"]:checked'); return r && INFO[r.value] ? r.value : "paypal"; };
    function pintaMetodo() {
      var m = metodo();
      $("#btn-pagar").textContent = INFO[m][0]; $("#pay-info").textContent = INFO[m][1];
    }
    form.querySelectorAll('input[name="metodo"]').forEach(function (r) { r.addEventListener("change", pintaMetodo); });
    /* setTimeout: API_ON y api() se definen más abajo en este mismo archivo. */
    setTimeout(function () { if (!API_ON) return;
      api("/api/metodos-pago").then(function (d) {
        form.querySelectorAll('input[name="metodo"]').forEach(function (r) {
          if (d[r.value] === false) {
            r.disabled = true; r.checked = false; r.parentNode.style.opacity = ".55";
            var em = r.parentNode.querySelector("em"); if (em) em.textContent = r.value === "paypal" ? "Falta conectar la cuenta de PayPal en el servidor" : "No disponible por ahora";
          }
        });
        if (!form.querySelector('input[name="metodo"]:checked')) {
          var libre = form.querySelector('input[name="metodo"]:not(:disabled)'); if (libre) libre.checked = true;
        }
        pintaMetodo();
      }).catch(function () {});
    }, 0);
    pintaMetodo();
    $("#btn-pagar").addEventListener("click", function () {
      var c = load();
      if (!c.length) { say("Tu carrito está vacío. Agrega dulces antes de pagar.", false); return; }
      if (!check()) return;
      if (!API_ON) { say("El pago en línea necesita el servidor del sitio. Abre el sitio desde la dirección del servidor (ver README) o envía tu pedido por WhatsApp. No se hizo ningún cobro.", false); return; }
      var b = this; b.disabled = true; say("Conectando con la página de pago segura…", true);
      var nota = ""; try { nota = localStorage.getItem(NOTE) || ""; } catch (e) {}
      /* Solo se envían ids, cantidades y el método elegido; el servidor calcula los precios. Nunca datos de tarjeta. */
      api("/api/checkout", { method: "POST", body: { items: c.map(function (i) { return { id: i.id, qty: i.qty }; }), cliente: customer(), nota: nota, metodo: metodo() } })
        .then(function (d) { if (!d || typeof d.url !== "string" || d.url.indexOf("https://") !== 0) throw new Error(); window.location.href = d.url; })
        .catch(function (err) { b.disabled = false; say(err && err.status ? err.message : "No pudimos iniciar el pago. No se hizo ningún cobro. Intenta de nuevo o envía tu pedido por WhatsApp.", false); });
    });
    if (/[?&]cancelado=1/.test(location.search)) say("Cancelaste el pago. No se hizo ningún cobro y tu carrito sigue guardado.", false);
    $("#btn-wa").addEventListener("click", function (e) {
      var c = load(), t = totals(c);
      if (!c.length) { e.preventDefault(); say("Tu carrito está vacío. Agrega dulces antes de enviar el pedido.", false); return; }
      var L = ["¡Hola! 👋 Quiero hacer un pedido en Sabores de Tabasco 🍬", "", "🛒 Mi pedido:"];
      c.forEach(function (i) { L.push("• " + i.name + " x " + i.qty + " = " + money(i.qty * t.unit)); });
      L.push("");
      L.push("🚚 Entrega: " + (form.elements.ent.value === "paqueteria" ? "paquetería" : "a domicilio"));
      L.push("Subtotal: " + money(t.total) + " (" + (t.mayoreo ? "mayoreo" : "menudeo") + ", " + money(t.unit) + " por dulce)");
      L.push("Envío: " + (t.envio ? money(t.envio) : "gratis"));
      L.push("IVA (" + IVA + "%): " + money(t.iva));
      L.push("💰 Total: " + money(t.grand));
      var nota = ""; try { nota = localStorage.getItem(NOTE) || ""; } catch (x) {}
      if (nota) { L.push(""); L.push("📝 Nota: " + nota); }
      var datos = [];
      var n = [val("nombre"), val("apellidos")].join(" ").trim(); if (n) datos.push("👤 Nombre: " + n);
      if (val("telefono")) datos.push("📞 Teléfono: " + val("telefono"));
      var dir = [val("direccion"), val("referencia"), val("cp") && "C.P. " + val("cp"), val("ciudad"), val("estado")].filter(Boolean).join(", ");
      if (dir) datos.push("📍 Dirección: " + dir);
      if (datos.length) { L.push(""); Array.prototype.push.apply(L, datos); }
      L.push(""); L.push("¡Gracias! Quedo al pendiente de su respuesta 😊");
      this.href = "https://wa.me/" + C.WHATSAPP + "?text=" + encodeURIComponent(L.join("\n"));
    });
  }



  /* ---------- Servidor: sesión en el menú, flechas y existencias ---------- */
  var API = C.API_URL ? C.API_URL.replace(/\/$/, "") : "";
  var API_ON = !!API || location.protocol !== "file:";
  function api(path, o) {
    o = o || {}; var init = { method: o.method || "GET", credentials: "include", headers: {} };
    if (o.body !== undefined) { init.headers["Content-Type"] = "application/json"; init.body = JSON.stringify(o.body); }
    return fetch(API + path, init).then(function (r) {
      return r.json().catch(function () { return null; }).then(function (d) {
        if (!r.ok) { var e = new Error(d && d.mensaje ? d.mensaje : "Este sitio no está conectado al servidor de Sabores de Tabasco. Ábrelo desde http://localhost:3000 con el servidor encendido (en la carpeta backend: npm start)."); e.status = r.status; throw e; }
        return d || {};
      });
    });
  }
  window.sdtApi = api; window.sdtApiOn = API_ON; window.sdtApiBase = API;

  document.addEventListener("click", function (e) {
    var n = e.target.closest("[data-nav]"); if (!n) return;
    e.preventDefault(); if (n.dataset.nav === "back") history.back(); else history.forward();
  });

  if (API_ON) {
    api("/api/auth/me").then(function (d) {
      var link = $('a.btn-nav[href="login.html"]'); if (!link || !d.usuario) return;
      link.textContent = "Cerrar sesión"; link.href = "#"; link.title = "Sesión de " + d.usuario.nombre;
      link.addEventListener("click", function (e) {
        e.preventDefault();
        var go = function () { location.href = "index.html"; };
        api("/api/auth/logout", { method: "POST", body: {} }).then(go, go);
      });
      if (d.usuario.rol === "admin") { var a = el("a", "btn-nav", "Administrar"); a.href = "admin.html"; link.parentNode.insertBefore(a, link); }
    }).catch(function () {});

    if ($(".grid.tienda") || $("#prod")) {
      api("/api/productos").then(function (d) {
        (d.productos || []).forEach(function (p) { STOCK[p.id] = p; });
        aplicarStock();
      }).catch(function () { var n = $("#prod-404"), pr = $("#prod"); if (n && pr && pr.hidden) n.hidden = false; });
    }
  }
  var STOCK = {};
  /* Etiqueta tipo píldora sobre la foto: "Quedan pocos" o "Agotado". */
  function etiquetaStock(caja, s) {
    if (!caja) return;
    var t = $(".etq-stock", caja), txt = s.agotado ? "Agotado" : s.pocos ? "¡Quedan pocos!" : "";
    if (!txt) { if (t) t.remove(); return; }
    if (!t) { t = el("span", "etq-stock"); t.setAttribute("role", "status"); caja.appendChild(t); }
    t.textContent = txt; t.classList.toggle("etq-agotado", !!s.agotado);
  }
  var CARD_TPL = null;
  function llenarCard(c, p) {
    c.dataset.id = p.id;
    var href = "producto.html?id=" + encodeURIComponent(p.id);
    if (p.nombre) {
      var h = $("h3 a", c); if (h) { h.textContent = p.nombre; h.href = href; }
      var im = $("img", c); if (im) { im.alt = p.nombre; if (p.imagen) im.setAttribute("src", p.imagen); }
    }
    var pl = $(".plink", c); if (pl) pl.href = href;
  }
  function aplicarStock() {
    var grid = $(".grid.tienda");
    if (grid) {
      if (!CARD_TPL) { var f = $(".card[data-id]", grid); if (f) CARD_TPL = f.cloneNode(true); }
      var lista = Object.keys(STOCK).map(function (k) { return STOCK[k]; }).sort(function (a, b) { return (a.orden || 0) - (b.orden || 0); });
      var hay = {}; grid.querySelectorAll(".card[data-id]").forEach(function (c) { hay[c.dataset.id] = c; });
      if (lista.length) Object.keys(hay).forEach(function (id) { if (!STOCK[id]) { hay[id].remove(); delete hay[id]; } });
      lista.forEach(function (p) {
        var c = hay[p.id];
        if (!p.activo) { if (c) c.remove(); return; }
        if (!c) {
          if (!CARD_TPL || !p.nombre) return;
          c = CARD_TPL.cloneNode(true);
          var viejo = c.querySelector(".etq-stock"); if (viejo) viejo.remove();
          var cb = $("[data-add]", c); if (cb) { cb.disabled = false; cb.classList.remove("agotado"); }
        }
        llenarCard(c, p); grid.appendChild(c);
      });
    }
    document.querySelectorAll(".card[data-id]").forEach(function (c) {
      var s = STOCK[c.dataset.id], b = $("[data-add]", c); if (!s || !b) return;
      b.disabled = !!s.agotado; b.textContent = s.agotado ? "Agotado" : "Agregar al carrito"; b.classList.toggle("agotado", !!s.agotado);
      etiquetaStock($(".iw", c), s);
    });
    document.dispatchEvent(new Event("catalogo:cambio"));
  }

  /* ---------- Favoritos y buscador (solo en la página de dulces) ---------- */
  var grid = $(".grid.tienda"), sf = $(".search"), si = sf && $("input", sf);
  if (grid) {
    var FK = "sdt_fav_v1", favOnly = false;
    var getFav = function () { try { var a = JSON.parse(localStorage.getItem(FK)); return Array.isArray(a) ? a.filter(function (x) { return typeof x === "string"; }) : []; } catch (e) { return []; } };
    var setFav = function (a) { try { localStorage.setItem(FK, JSON.stringify(a)); } catch (e) {} };
    var norm = function (t) { return t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim(); };
    var bar = el("div", "favbar"), verFav = el("button", "", ""); verFav.type = "button"; verFav.id = "fav-ver"; verFav.setAttribute("aria-pressed", "false");
    bar.appendChild(verFav);
    var info = el("p", "pend"); info.id = "resultado-busqueda"; info.setAttribute("role", "status"); info.hidden = true;
    grid.parentNode.insertBefore(info, grid); grid.parentNode.insertBefore(bar, info);
    var pintarCorazones = function () {
      var fav = getFav();
      grid.querySelectorAll(".card").forEach(function (c) {
        var on = fav.indexOf(c.dataset.id) > -1, b = $("[data-fav]", c), nombre = $("h3", c).textContent.trim();
        b.textContent = on ? "♥" : "♡"; b.setAttribute("aria-pressed", String(on)); b.classList.toggle("on", on);
        b.setAttribute("aria-label", (on ? "Quitar de favoritos: " : "Guardar en favoritos: ") + nombre);
      });
      verFav.textContent = "♥ Mis favoritos (" + fav.length + ")";
    };
    var filtrar = function () {
      var words = si ? norm(si.value).split(/\s+/).filter(Boolean) : [], fav = getFav(), n = 0;
      grid.querySelectorAll(".card").forEach(function (c) {
        var name = norm($("h3", c).textContent);
        var ok = words.every(function (w) { return name.indexOf(w) > -1; }) && (!favOnly || fav.indexOf(c.dataset.id) > -1);
        c.hidden = !ok; if (ok) n++;
      });
      var cn = $("#conteo"); if (cn) cn.textContent = "(" + n + (n === 1 ? " dulce)" : " dulces)");
      verFav.setAttribute("aria-pressed", String(favOnly)); verFav.classList.toggle("on", favOnly);
      info.hidden = !(words.length || favOnly); info.textContent = "";
      if (info.hidden) return;
      var q = si ? si.value.trim() : "";
      info.textContent = n ? n + (n === 1 ? " dulce" : " dulces") + (favOnly ? " en tus favoritos" : " encontrados") + (q ? " para «" + q + "». " : ". ")
        : favOnly && !words.length ? "Aún no has guardado favoritos. Toca el corazón de un dulce para guardarlo. " : "No encontramos dulces" + (favOnly ? " en tus favoritos" : "") + " para «" + q + "». ";
      var a = el("a", "", "Ver todos"); a.href = "index.html#catalogo";
      a.addEventListener("click", function (e) { e.preventDefault(); if (si) si.value = ""; favOnly = false; filtrar(); });
      info.appendChild(a);
    };
    grid.addEventListener("click", function (e) {
      var b = e.target.closest("[data-fav]"); if (!b) return;
      var id = b.closest(".card").dataset.id, fav = getFav(), i = fav.indexOf(id);
      if (i > -1) fav.splice(i, 1); else fav.push(id);
      setFav(fav); pintarCorazones(); filtrar();
      toast(i > -1 ? "Quitado de favoritos" : "Guardado en favoritos");
    });
    verFav.addEventListener("click", function () { favOnly = !favOnly; filtrar(); });
    pintarCorazones(); filtrar();
    document.addEventListener("catalogo:cambio", function () { pintarCorazones(); filtrar(); });
    if (si) {
      si.addEventListener("input", filtrar);
      sf.addEventListener("submit", function (e) { e.preventDefault(); filtrar(); var h = $("#catalogo"); if (h) h.scrollIntoView(); });
      var q0 = new URLSearchParams(location.search).get("q");
      if (q0) { si.value = q0; filtrar(); var h0 = $("#catalogo"); if (h0) h0.scrollIntoView(); }
    }
  }


  /* ---------- Página de producto ---------- */
  var prod = $("#prod");
  if (prod) {
    var pid = new URLSearchParams(location.search).get("id"), P = null;
    var estatico = window.PRODUCTOS && Object.prototype.hasOwnProperty.call(window.PRODUCTOS, pid) ? window.PRODUCTOS[pid] : null;
    var pintarProd = function (X) {
      P = X; prod.hidden = false; $("#prod-404").hidden = true; document.title = X.nombre + " – Sabores de Tabasco";
      $("#prod-img").src = X.img; $("#prod-img").alt = X.nombre; $("#prod-nombre").textContent = X.nombre;
      $("#prod-desc").textContent = X.desc || "";
    };
    {
      $("#prod-precio").textContent = money(MEN);
      $("#prod-mayo").textContent = money(MAY); $("#prod-envio").textContent = money(ENVIO); $("#prod-iva").textContent = IVA + "%";
      if (estatico) pintarProd(estatico); else if (!API_ON) $("#prod-404").hidden = false;
      var pm = $("#prod-msg"), qin = $("#prod-qty");
      document.addEventListener("catalogo:cambio", function () {
        var s = STOCK[pid];
        if (!s) { if (!P) $("#prod-404").hidden = false; return; }
        if (!s.activo) { prod.hidden = true; $("#prod-404").hidden = false; return; }
        if (s.nombre) pintarProd({ nombre: s.nombre, img: s.imagen || (estatico && estatico.img) || "img/logo.jpg", desc: s.descripcion });
        $("#prod-add").disabled = !!s.agotado; $("#prod-add").textContent = s.agotado ? "AGOTADO" : "AGREGAR AL CARRITO";
        etiquetaStock($(".prod-img"), s);
      });
      $("#prod-add").addEventListener("click", function () {
        if (!P || (STOCK[pid] && STOCK[pid].agotado)) return;
        var n = Number(qin.value);
        if (!Number.isInteger(n) || n < 1 || n > MAX) { pm.textContent = "Escribe una cantidad entre 1 y " + MAX + "."; pm.className = "pmsg err"; pm.hidden = false; qin.setAttribute("aria-invalid", "true"); qin.focus(); return; }
        pm.hidden = true; qin.removeAttribute("aria-invalid");
        var c = load(), it = c.filter(function (i) { return i.id === pid; })[0];
        if (it) it.qty = Math.min(MAX, it.qty + n); else c.push({ id: pid, name: P.nombre, img: P.img, qty: n });
        save(c); added(P.nombre, n);
      });
      $("#prod-share").addEventListener("click", function () {
        var url = location.href.split("#")[0];
        if (navigator.share) { navigator.share({ title: P.nombre + " – Sabores de Tabasco", url: url }).catch(function () {}); return; }
        if (navigator.clipboard && location.protocol !== "file:") navigator.clipboard.writeText(url).then(function () { toast("Enlace copiado"); }, function () { toast("No se pudo copiar el enlace"); });
        else toast("Para compartir, copia la dirección de la barra del navegador");
      });
    }
  }

  window.addEventListener("storage", refresh);
  refresh();
})();
