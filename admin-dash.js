/* ARTE VIVA · Panel · tablero de Inicio: costos, meta, pedidos por despachar, embudo, lo más vendido y precios bajos.
   Los costos y la meta viven en tablas privadas (supabase/etapa5-panel.sql). Si faltan, el resto del panel sigue igual. */
(function () {
  "use strict";
  var C = window.AVCalc, AV = window.AV, el = AV.el, api = AV.api, $ = function (i) { return document.getElementById(i); };
  var E = { costos: {}, ajustes: { meta: 0, margen: ALARMA }, combo: null, visitas: [], catalogo: [], faltaSql: false, cargado: false, errores: {} }, periodoTop = "mes";

  var MARGEN_MIN = 0, ALARMA = 10; // la alarma de precio bajo salta cuando el margen es menor al 10 % (se puede cambiar en «Cambiar margen mínimo»)
  function pct(n) { return String(n).replace(".", ","); }
  function mesHoy() { return AV.hoy().slice(0, 7); }
  function plural(n, uno, varios) { return n + " " + (n === 1 ? uno : varios); }
  function vacio(cont, txt, accion, fn) {
    var p = el("p", "vacio", txt); cont.appendChild(p);
    if (accion) { var d = el("div"); d.style.textAlign = "center"; var b = el("button", "btn o sm", accion); b.type = "button"; b.onclick = fn; d.appendChild(b); cont.appendChild(d); }
  }
  function aplanar(cat) {
    var l = [];
    ((cat && cat.categorias) || []).forEach(function (k) { (k.g || []).forEach(function (g) { (g.l || []).forEach(function (p) {
      var n = (g.k || "") + p.d;
      if (g.sz) (p.v || []).forEach(function (v) { l.push({ n: n + " – " + v.d, p: v.p }); }); else l.push({ n: n, p: p.p });
    }); }); });
    return l;
  }
  // Productos y tamaños de la tienda con su precio. Usa los datos completos del panel (incluye lo oculto) si ya cargaron.
  function listaTienda() {
    var T = AV.tienda && AV.tienda.datos();
    if (!T || !T.prods || !T.prods.length) return E.catalogo;
    var G = {}, l = []; T.grupos.forEach(function (g) { G[g.id] = g; });
    T.prods.forEach(function (p) { var g = G[p.grupo_id], n = (g && g.prefijo || "") + p.nombre;
      if (g && g.con_tamanos) T.vars.filter(function (v) { return v.producto_id === p.id; }).forEach(function (v) { l.push({ n: n + " – " + v.nombre, p: v.precio }); });
      else l.push({ n: n, p: p.precio }); });
    return l;
  }
  function revision(margen) { var T = AV.tienda && AV.tienda.datos(); return T && T.prods && T.prods.length ? C.revisarPrecios(T, E.costos, margen, E.combo) : null; }
  // Una tabla que no existe responde 404 (o 400 con la columna): quiere decir que falta correr el SQL.
  function faltaTabla(e) { return e && (e.status === 404 || e.status === 400); }

  async function cargar() {
    var desde = C.mesMas(mesHoy(), -1) + "-01", errores = {}, faltaSql = false;
    var guarda = function (clave, promesa) { return promesa.catch(function (e) { if (e.status === 401) throw e; if (faltaTabla(e) && (clave === "costos" || clave === "ajustes")) faltaSql = true; else errores[clave] = true; return null; }); };
    var r = await Promise.all([
      guarda("costos", api("/rest/v1/costos?select=clave,costo")),
      guarda("ajustes", api("/rest/v1/panel_ajustes?select=clave,valor")),
      guarda("visitas", api("/rest/v1/visitas?select=*&dia=gte." + desde)),
      guarda("catalogo", api("/rest/v1/rpc/catalogo_publico", { method: "POST", body: {} })),
      guarda("combo", api("/rest/v1/ajustes?clave=eq.combo&select=valor")),
      // datos completos de la tienda (con lo oculto y los id), para revisar y corregir precios
      AV.tienda ? AV.tienda.cargar().catch(function () {}) : null
    ]);
    if (r[4]) E.combo = r[4][0] ? r[4][0].valor : null;
    if (r[0]) { E.costos = {}; r[0].forEach(function (x) { E.costos[x.clave] = x.costo; }); }
    if (r[1]) {
      var aj = function (k) { return (r[1].filter(function (x) { return x.clave === k; })[0] || {}).valor; };
      E.ajustes = Object.assign({ meta: 0, margen: ALARMA }, aj("panel"));
      // versión 2: la alarma pasó a 10 %. Un margen guardado antes (20 o 30 %) se cambia una sola vez a 10 %.
      if (E.ajustes.margen_v !== 2) { E.ajustes = Object.assign({}, E.ajustes, { margen: ALARMA, margen_v: 2 }); api("/rest/v1/panel_ajustes", { method: "POST", prefer: "resolution=merge-duplicates,return=minimal", body: { clave: "panel", valor: E.ajustes } }).catch(function () {}); }
    }
    if (r[2]) E.visitas = r[2];
    if (r[3]) E.catalogo = aplanar(r[3]);
    E.faltaSql = faltaSql; E.errores = errores; E.cargado = true;
  }

  /* ---------- pintar ---------- */
  function pintar() {
    if (!E.cargado) { ["dsp", "meta", "emb", "catm", "top", "bajos"].forEach(function (i) { $(i).textContent = ""; $(i).appendChild(el("p", "vacio", "Cargando…")); }); return; }
    var D = AV.datos();
    pintarAviso(D); pintarAlarma(); pintarDespacho(D); pintarMeta(D); pintarEmbudo(D); pintarCatalogo(D); pintarTop(D); pintarBajos();
  }
  function gananciaMes(D) { return C.gananciaReal(D.pedidos, D.gastos, mesHoy(), AV.dash.costos() || E.costos, AV.conta.categoriasOk(), AV.conta.provision(mesHoy())); }
  // Alarma arriba en Inicio: productos, tamaños o combos con margen menor al mínimo.
  function pintarAlarma() {
    var A = $("dash-bajo"); A.textContent = ""; A.hidden = true;
    var R = revision(E.ajustes.margen); if (!R || !R.bajos.length) return;
    var n = R.bajos.length, t = el("div");
    t.appendChild(el("b", "", "⚠ " + plural(n, "precio con margen menor al ", "precios con margen menor al ") + E.ajustes.margen + " %"));
    t.appendChild(el("div", "", R.bajos.slice(0, 3).map(function (x) { return x.n + " (" + pct(x.margen) + " %)"; }).join(" · ") + (n > 3 ? " y " + (n - 3) + " más" : "")));
    var b = el("button", "btn sm", "Ver y ajustar"); b.type = "button"; b.onclick = abrirAjuste;
    A.appendChild(t); A.appendChild(b); A.hidden = false;
  }
  function pintarAviso(D) {
    var A = $("dash-av"); A.textContent = ""; A.hidden = true;
    if (E.faltaSql) { A.hidden = false; A.textContent = "Para ver la ganancia real, la meta y las fechas de entrega, falta correr supabase/etapa5-panel.sql en Supabase."; return; }
    var G = gananciaMes(D), partes = [];
    if (G.sinCosto.length) partes.push(plural(G.sinCosto.length, "producto vendido sin costo registrado", "productos vendidos sin costo registrado"));
    if (G.sinDetalle) partes.push(plural(G.sinDetalle, "venta sin detalle de productos", "ventas sin detalle de productos"));
    if (!partes.length) return;
    A.hidden = false; A.appendChild(el("span", "", partes.join(" y ") + ": la ganancia es aproximada. "));
    var b = el("button", "btn o sm", "Completar costos"); b.type = "button"; b.onclick = abrirCostos; A.appendChild(b);
  }

  function filaPedido(cont, p, marca, cls) {
    var l = el("div", "li"), iz = el("div"), de = el("div", "dash-acc"), items = (p.items || []).map(function (i) { return i.q + " x " + C.nombreBase(i.n); }).join(", ");
    var t = el("b", "", p.nombre || "Sin nombre"); iz.appendChild(t);
    iz.appendChild(el("div", "mu", [C.money(p.total), p.entrega, items].filter(Boolean).join(" · ")));
    if (marca) de.appendChild(el("span", "tag " + cls, marca));
    if (!E.faltaSql) { var f = el("button", "btn o sm", "Fecha"); f.type = "button"; f.setAttribute("aria-label", "Fecha de entrega de " + (p.nombre || "este pedido")); f.onclick = function () { fechaEntrega(p); }; de.appendChild(f); }
    var v = el("button", "btn o sm", "Ver"); v.type = "button"; v.setAttribute("aria-label", "Ver pedido de " + (p.nombre || "este cliente")); v.onclick = function () { AV.verPedido(p.id); }; de.appendChild(v);
    l.appendChild(iz); l.appendChild(de); cont.appendChild(l);
  }
  function pintarDespacho(D) {
    var L = $("dsp"), R = C.porDespachar(D.pedidos, AV.hoy()); L.textContent = "";
    var total = R.atrasados.length + R.hoy.length + R.manana.length + R.luego.length + R.sinFecha.length;
    if (!total) { vacio(L, "No hay pedidos por despachar.", "Agregar venta", function () { $("b-venta").click(); }); return; }
    R.atrasados.forEach(function (p) { filaPedido(L, p, "Atrasado", "t-ve"); });
    R.hoy.forEach(function (p) { filaPedido(L, p, "Hoy", "t-pe"); });
    R.manana.forEach(function (p) { filaPedido(L, p, "Mañana", "t-ma"); });
    R.luego.forEach(function (p) { filaPedido(L, p, String(p.fecha_entrega).slice(8, 10) + "/" + String(p.fecha_entrega).slice(5, 7), "t-ca"); });
    R.sinFecha.forEach(function (p) { filaPedido(L, p, "Sin fecha", "t-ca"); });
  }
  function fechaEntrega(p) {
    var D = $("d-entrega"); $("de-txt").textContent = (p.nombre || "Sin nombre") + " · " + C.money(p.total); $("de-fecha").value = p.fecha_entrega ? String(p.fecha_entrega).slice(0, 10) : AV.hoy(); $("de-msg").textContent = "";
    $("f-entrega").onsubmit = async function (e) {
      var v = e.submitter && e.submitter.value; if (v === "no") return; e.preventDefault();
      var f = v === "quitar" ? null : $("de-fecha").value;
      if (v !== "quitar" && !f) { $("de-msg").textContent = "Elige una fecha."; return; }
      try { await api("/rest/v1/pedidos?id=eq." + p.id, { method: "PATCH", body: { fecha_entrega: f }, prefer: "return=minimal" }); D.close(); AV.toast(f ? "Fecha guardada" : "Fecha quitada"); await AV.recargar(); }
      catch (er) { if (er.status !== 401) $("de-msg").textContent = faltaTabla(er) ? "Falta correr supabase/etapa5-panel.sql en Supabase." : AV.errorTxt(er); }
    };
    D.returnValue = ""; D.showModal();
  }

  function pintarMeta(D) {
    var M = $("meta"), R = C.resumenMes(D.pedidos, D.gastos, mesHoy(), AV.hoy()), P = C.metaProgreso(R.ventas, R.nVentas, E.ajustes.meta); M.textContent = "";
    if (E.faltaSql) { M.appendChild(el("p", "vacio", "Falta correr supabase/etapa5-panel.sql en Supabase.")); return; }
    if (!P) { vacio(M, "Ponte una meta de ventas para este mes.", "Poner meta", abrirMeta); M.appendChild(el("p", "s mu", "Proyección del mes: " + C.money(R.proyeccion))); return; }
    var num = el("b", "dash-num", C.money(R.ventas)); M.appendChild(num); M.appendChild(el("span", "mu", " de " + C.money(E.ajustes.meta) + " · " + P.pct + "%"));
    var bar = el("div", "dash-bar"), i = el("i"); i.style.width = P.pct + "%"; i.style.background = "var(--gr)"; bar.setAttribute("role", "progressbar"); bar.setAttribute("aria-valuenow", P.pct); bar.setAttribute("aria-valuemin", 0); bar.setAttribute("aria-valuemax", 100); bar.setAttribute("aria-label", "Avance de la meta"); bar.appendChild(i); M.appendChild(bar);
    M.appendChild(el("p", "", !P.falta ? "¡Llegaste a la meta de este mes!" : "Te faltan " + C.money(P.falta) + (P.pedidos ? ", unos " + plural(P.pedidos, "pedido", "pedidos") + " según tu ticket promedio de " + C.money(P.ticket) + "." : ".")));
    M.appendChild(el("p", "mu", "Proyección del mes: " + C.money(R.proyeccion)));
    var b = el("button", "btn o sm", "Cambiar meta"); b.type = "button"; b.onclick = abrirMeta; M.appendChild(b);
  }
  function abrirMeta() {
    var D = $("d-meta"); $("dm-meta").value = E.ajustes.meta || ""; $("dm-margen").value = E.ajustes.margen; $("dm-msg").textContent = "";
    D.returnValue = ""; D.showModal();
  }
  async function guardarMeta(e) {
    if (e.submitter && e.submitter.value === "no") return; e.preventDefault();
    var meta = Math.round(+$("dm-meta").value || 0), margen = Math.round(+$("dm-margen").value);
    if (meta < 0 || !(margen >= MARGEN_MIN && margen <= 99)) { $("dm-msg").textContent = "Revisa la meta y el margen (de 0 a 99 %)."; return; }
    try { await api("/rest/v1/panel_ajustes", { method: "POST", prefer: "resolution=merge-duplicates,return=minimal", body: { clave: "panel", valor: Object.assign({}, E.ajustes, { meta: meta, margen: margen, margen_v: 2 }) } }); E.ajustes = Object.assign({}, E.ajustes, { meta: meta, margen: margen, margen_v: 2 }); $("d-meta").close(); AV.toast("Meta guardada"); pintar(); }
    catch (er) { if (er.status !== 401) $("dm-msg").textContent = faltaTabla(er) ? "Falta correr supabase/etapa5-panel.sql en Supabase." : AV.errorTxt(er); }
  }

  function pintarEmbudo(D) {
    var L = $("emb"), R = C.embudo(E.visitas, D.pedidos, mesHoy()); L.textContent = "";
    if (E.errores.visitas) { L.appendChild(el("p", "vacio", "No se pudieron cargar las visitas.")); return; }
    if (!R.visitas && !R.pedidos) { vacio(L, "Todavía no hay visitas ni pedidos este mes. Comparte tu tienda.", "Ver mis enlaces", function () { AV.mostrar("tienda"); AV.visitas.abrir(); }); return; }
    var max = Math.max(R.visitas, R.tienda, R.pedidos, R.completados, 1);
    [["Visitas", R.visitas, null, "var(--li)"], ["Entraron a la tienda", R.tienda, null, "var(--bl)"], ["Pedidos", R.pedidos, R.montoPedidos, "var(--ye)"], ["Completados", R.completados, R.montoCompletados, "var(--gr)"]].forEach(function (x) {
      var f = el("div", "dash-emb"), t = el("div", "dash-fila"); t.appendChild(el("span", "", x[0])); t.appendChild(el("b", "", x[1] + (x[2] != null ? " · " + C.money(x[2]) : ""))); f.appendChild(t);
      var bar = el("div", "dash-bar"), i = el("i"); i.style.width = Math.round(x[1] / max * 100) + "%"; i.style.background = x[3]; bar.appendChild(i); f.appendChild(bar); L.appendChild(f);
    });
    if (R.pedidos) L.appendChild(el("p", "mu", "Completaste " + R.completados + " de " + plural(R.pedidos, "pedido", "pedidos") + " de la tienda" + (R.cancelados ? " y " + plural(R.cancelados, "se canceló", "se cancelaron") : "") + "."));
  }
  function pintarCatalogo(D) {
    var L = $("catm"), R = C.resumenVisitasMes(E.visitas, D.pedidos, mesHoy()); L.textContent = "";
    if (E.errores.visitas) { L.appendChild(el("p", "vacio", "No se pudieron cargar las visitas.")); return; }
    [["Visitas", R.visitas], ["Clics a WhatsApp", R.whatsapp], ["Ventas desde la tienda", R.ventas], ["% que compró", R.conversion == null ? "—" : R.conversion + "%"]].forEach(function (x) {
      var l = el("div", "dash-fila li"); l.appendChild(el("span", "", x[0])); l.appendChild(el("b", "", String(x[1]))); L.appendChild(l);
    });
    var b = el("button", "btn o sm", "Ver detalle"); b.type = "button"; b.style.marginTop = "8px"; b.onclick = function () { AV.mostrar("tienda"); AV.visitas.abrir(); }; L.appendChild(b);
  }

  function rangoTop() {
    var h = AV.hoy(), m = mesHoy();
    return periodoTop === "mes" ? [m + "-01", h] : periodoTop === "tres" ? [C.mesMas(m, -2) + "-01", h] : [h.slice(0, 4) + "-01-01", h];
  }
  function pintarTop(D) {
    var L = $("top"), r = rangoTop(), T = C.top(D.pedidos, r[0], r[1], AV.dash.costos() || E.costos, 5); L.textContent = "";
    if (!T.vendidos.length && !T.clientes.length) { vacio(L, "Aún no hay ventas en este período."); return; }
    var col = function (tit, lista, txt, sinTxt) {
      var c = el("div"); c.appendChild(el("h4", "dash-h", tit));
      if (!lista.length) c.appendChild(el("p", "mu", sinTxt));
      lista.forEach(function (x) { var l = el("div", "dash-fila li"); l.appendChild(el("span", "", x.n)); l.appendChild(el("b", "", txt(x))); c.appendChild(l); });
      L.appendChild(c);
    };
    col("Más vendidos", T.vendidos, function (x) { return x.unidades + " u."; }, "Sin datos.");
    col("Más ganancia", T.ganancia, function (x) { return C.money(x.ganancia); }, "Faltan los costos de lo vendido.");
    col("Mejores clientes", T.clientes, function (x) { return C.money(x.monto); }, "Las ventas no tienen nombre de cliente.");
  }

  function pintarBajos() {
    var L = $("bajos"); L.textContent = "";
    if (E.faltaSql) { L.appendChild(el("p", "vacio", "Falta correr supabase/etapa5-panel.sql en Supabase.")); return; }
    if (E.errores.catalogo) { L.appendChild(el("p", "vacio", "No se pudo cargar el catálogo.")); return; }
    var R = revision(E.ajustes.margen), B, sin;
    if (R) { B = R.bajos; sin = R.sinCosto.length; }
    else { B = C.preciosBajos(E.catalogo, E.costos, E.ajustes.margen); sin = E.catalogo.filter(function (x) { return x.p > 0 && E.costos[x.n] == null; }).length; }
    if (!B.length) L.appendChild(el("p", "vacio", (sin ? "Ningún producto con costo" : "Ningún producto") + " está por debajo de " + E.ajustes.margen + " % de margen."));
    B.slice(0, 8).forEach(function (x) {
      var l = el("div", "li"), iz = el("div"); iz.appendChild(el("b", "", x.n + (x.oculto ? " (oculto)" : ""))); iz.appendChild(el("div", "mu", "Precio " + C.money(x.p) + " · costo " + C.money(x.costo) + (x.sugerido ? " · sugerido " + C.money(x.sugerido) : "")));
      var de = el("div", "dash-acc"); de.appendChild(el("span", "tag t-ve", pct(x.margen) + " %"));
      l.appendChild(iz); l.appendChild(de); L.appendChild(l);
    });
    if (B.length > 8) L.appendChild(el("p", "mu", "Y " + (B.length - 8) + " más."));
    if (sin) L.appendChild(el("p", "mu", plural(sin, "producto sin costo", "productos sin costo") + ": no se pueden revisar hasta que les anotes el costo."));
    var d = el("div", "dash-acc"); d.style.marginTop = "8px"; d.style.justifyContent = "flex-start";
    if (B.length) { var aj = el("button", "btn sm", "Ajustar precios al " + E.ajustes.margen + " %"); aj.type = "button"; aj.onclick = abrirAjuste; d.appendChild(aj); }
    var c = el("button", "btn o sm", "Editar costos"); c.type = "button"; c.onclick = abrirCostos; d.appendChild(c);
    var k = el("button", "btn o sm", "Calcular un precio"); k.type = "button"; k.onclick = function () { AV.costeo.abrir(); }; d.appendChild(k);
    var m = el("button", "btn o sm", "Cambiar margen mínimo"); m.type = "button"; m.onclick = abrirMeta; d.appendChild(m); L.appendChild(d);
  }

  /* ---------- ajustar precios al margen mínimo ---------- */
  var AJ = { R: null, marca: {} };
  function abrirAjuste() {
    $("daj-margen").value = E.ajustes.margen; $("daj-msg").textContent = ""; AJ.marca = {};
    pintarAjuste(); var D = $("d-ajpre"); D.returnValue = ""; D.showModal();
  }
  function pintarAjuste() {
    var m = Math.round(+$("daj-margen").value), L = $("daj-lista"); L.textContent = "";
    if (!(m >= MARGEN_MIN && m < 100)) { L.appendChild(el("p", "vacio", "Escribe un margen de 0 a 99 %.")); $("daj-ok").disabled = true; return; }
    var R = revision(m); AJ.R = R; AJ.m = m;
    if (!R) { L.appendChild(el("p", "vacio", "Todavía se están cargando los productos. Cierra y vuelve a intentar en un momento.")); $("daj-ok").disabled = true; return; }
    $("daj-info").textContent = R.bajos.length ? plural(R.bajos.length, "precio queda", "precios quedan") + " por debajo del " + m + " %. Se sugiere el precio más bajo que llega al margen, redondeado a ₡50." : "Todos los productos con costo tienen al menos " + m + " % de margen.";
    R.bajos.forEach(function (x, i) {
      var k = x.tipo + x.id, f = el("label", "li daj-f"), ck = el("input"), iz = el("div");
      ck.type = "checkbox"; ck.checked = AJ.marca[k] !== false; ck.onchange = function () { AJ.marca[k] = ck.checked; cuenta(); };
      iz.appendChild(el("b", "", x.n + (x.oculto ? " (oculto)" : "")));
      iz.appendChild(el("div", "mu", (x.tipo === "combo" ? "Precio en combo " : x.tipo === "variante" ? "Tamaño " : "Precio ") + C.money(x.p) + " · costo " + C.money(x.costo) + " · margen " + pct(x.margen) + " %"));
      var de = el("div", "dash-acc"); de.appendChild(el("b", "", "→ " + C.money(x.sugerido)));
      f.appendChild(ck); f.appendChild(iz); f.appendChild(de); L.appendChild(f);
    });
    if (R.sinCosto.length) {
      var s = el("div", "aviso"); s.style.marginTop = "10px";
      s.appendChild(el("p", "", plural(R.sinCosto.length, "producto no tiene costo anotado", "productos no tienen costo anotado") + " y no se pueden revisar: " + R.sinCosto.slice(0, 6).join(", ") + (R.sinCosto.length > 6 ? " y " + (R.sinCosto.length - 6) + " más." : ".")));
      var b = el("button", "btn o sm", "Anotar costos"); b.type = "button"; b.onclick = function () { $("d-ajpre").close(); abrirCostos(); $("dco-solo").checked = true; pintarCostos(); };
      s.appendChild(b); L.appendChild(s);
    }
    cuenta();
  }
  function cuenta() { var n = AJ.R ? AJ.R.bajos.filter(function (x) { return AJ.marca[x.tipo + x.id] !== false; }).length : 0; $("daj-ok").disabled = !n; $("daj-ok").textContent = n ? "Subir " + plural(n, "precio", "precios") : "Nada que subir"; }
  async function aplicarAjuste() {
    var M = $("daj-msg"), B = $("daj-ok"), lst = AJ.R.bajos.filter(function (x) { return AJ.marca[x.tipo + x.id] !== false; }), hechos = 0;
    M.textContent = ""; B.disabled = true;
    try {
      for (var i = 0; i < lst.length; i++) {
        var x = lst[i], ruta = x.tipo === "variante" ? "variantes" : "productos", cuerpo = x.tipo === "combo" ? { precio_combo: x.sugerido } : { precio: x.sugerido };
        await api("/rest/v1/" + ruta + "?id=eq." + x.id, { method: "PATCH", body: cuerpo, prefer: "return=minimal" }); hechos++;
      }
      if (AJ.m !== E.ajustes.margen) { var v = Object.assign({}, E.ajustes, { margen: AJ.m, margen_v: 2 }); await api("/rest/v1/panel_ajustes", { method: "POST", prefer: "resolution=merge-duplicates,return=minimal", body: { clave: "panel", valor: v } }); E.ajustes = v; }
      $("d-ajpre").close(); AV.toast(plural(hechos, "precio subido", "precios subidos") + " al " + AJ.m + " % de margen");
      await cargar(); pintar();
    } catch (er) { if (er.status !== 401) M.textContent = (hechos ? "Se subieron " + hechos + " de " + lst.length + ". " : "") + AV.errorTxt(er); B.disabled = false; }
  }

  /* ---------- costos ---------- */
  function abrirCostos() {
    if (E.faltaSql) { AV.toast("Falta correr supabase/etapa5-panel.sql en Supabase."); return; }
    $("dco-buscar").value = ""; $("dco-solo").checked = false; pintarCostos(); var D = $("d-costos"); D.returnValue = ""; D.showModal();
  }
  function norm(t) { return String(t || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, ""); }
  /* Códigos por costo: los costos cercanos se juntan en un grupo con un código (C1, C2…), un peso aproximado
     y un costo general (el más alto del grupo). «Cercanos» = el más caro no pasa el % de diferencia (ajustes.juntar, 15 % por defecto)
     sobre el más barato del grupo. Se guardan en panel_ajustes.valor.codigos = { "<costo general>": { c: "C1", g: 120 } }. */
  var JUNTAR = 15;
  function codigos() { return (E.ajustes && E.ajustes.codigos) || {}; }
  function juntar() { var j = E.ajustes && E.ajustes.juntar; return j != null && j >= 0 ? +j : JUNTAR; }
  function agrupar(lista) {
    var vals = {}; lista.forEach(function (x) { var c = E.costos[x.n]; if (c != null) vals[c] = true; });
    var orden = Object.keys(vals).map(Number).sort(function (a, b) { return a - b; }), tol = juntar() / 100, grupos = [], g = null;
    orden.forEach(function (v) { if (g && v <= g.min * (1 + tol) + 0.5) { g.costos.push(v); g.max = v; } else { g = { min: v, max: v, costos: [v] }; grupos.push(g); } });
    return grupos;
  }
  // Da código a cada grupo. Si el grupo ya tenía código guardado (en su costo general o en alguno de sus costos), lo reusa con su peso.
  function asignarCodigos(lista) {
    var M = Object.assign({}, codigos()), nuevo = false, max = 0, grupos = agrupar(lista), deCosto = {};
    Object.keys(M).forEach(function (k) { var n = +String(M[k].c || "").replace(/\D/g, ""); if (n > max) max = n; });
    var usados = {};
    grupos.forEach(function (g) {
      var k = M[g.max];
      if (!k || usados[k.c]) { k = null; for (var i = g.costos.length - 1; i >= 0; i--) { var o = M[g.costos[i]]; if (o && !usados[o.c]) { k = { c: o.c, g: o.g }; break; } } }
      if (!k) { max++; k = { c: "C" + max, g: null }; }
      if (!M[g.max] || M[g.max].c !== k.c) { M[g.max] = k; nuevo = true; }
      usados[k.c] = true; g.cod = k; g.costos.forEach(function (c) { deCosto[c] = g; });
    });
    if (nuevo) { E.ajustes = Object.assign({}, E.ajustes, { codigos: M }); AV.dash.guardarAjustes({ codigos: M }).catch(function () {}); }
    return { grupos: grupos, de: deCosto };
  }
  var vistaCo = null;
  function vista() { if (vistaCo) return vistaCo; try { vistaCo = localStorage.getItem("av-costos-vista"); } catch (e) {} return vistaCo || "grupo"; }
  function pesoTxt(g) { return g > 0 ? "≈ " + (g >= 1000 ? pct(Math.round(g / 100) / 10) + " kg" : g + " g") : "sin peso"; }
  function filaCosto(x, A) {
    var f = el("div", "li"), iz = el("div"), inp = el("input"), mg = el("div", "mu"); iz.appendChild(el("b", "", x.n));
    var pinta = function () { var c = E.costos[x.n], g = c != null && A.de[c];
      mg.textContent = (g ? g.cod.c + " (₡" + g.max + ") · " + pesoTxt(g.cod.g) + " · " : "") + "Precio " + (x.p > 0 ? C.money(x.p) : "sin precio") + (c != null && x.p > 0 ? " · margen " + Math.round((x.p - c) / x.p * 100) + " %" : ""); };
    pinta(); iz.appendChild(mg);
    inp.type = "number"; inp.min = "0"; inp.step = "1"; inp.inputMode = "numeric"; inp.className = "dash-costo"; inp.placeholder = "₡"; inp.setAttribute("aria-label", "Costo de " + x.n); inp.value = E.costos[x.n] != null ? E.costos[x.n] : "";
    inp.onchange = async function () { await guardarCosto(x.n, inp); A = asignarCodigos(listaTienda()); pinta(); };
    var de = el("div", "dash-acc"), cal = el("button", "btn o sm", "Calcular"); cal.type = "button"; cal.setAttribute("aria-label", "Calcular precio de " + x.n); cal.onclick = function () { $("d-costos").close(); AV.costeo.abrir(x.n); };
    de.appendChild(inp); de.appendChild(cal); f.appendChild(iz); f.appendChild(de); return f;
  }
  function pintarCostos() {
    var L = $("dco-lista"), q = norm($("dco-buscar").value.trim()), solo = $("dco-solo").checked, v = vista(); L.textContent = "";
    [].forEach.call(document.querySelectorAll("#dco-vista button"), function (b) { b.setAttribute("aria-pressed", b.dataset.v === v ? "true" : "false"); });
    $("dco-juntar-f").hidden = v !== "grupo"; if (document.activeElement !== $("dco-juntar")) $("dco-juntar").value = juntar();
    var todos = listaTienda(), A = asignarCodigos(todos);
    var codigoDe = function (x) { var c = E.costos[x.n]; return c != null && A.de[c] ? norm(A.de[c].cod.c) : ""; };
    var lst = todos.filter(function (x) { return (!q || norm(x.n).indexOf(q) >= 0 || codigoDe(x) === q) && (!solo || E.costos[x.n] == null); });
    $("dco-info").textContent = plural(todos.filter(function (x) { return E.costos[x.n] == null; }).length, "producto sin costo", "productos sin costo") + " · " + plural(A.grupos.length, "código", "códigos");
    if (!lst.length) { L.appendChild(el("p", "vacio", "Ningún producto coincide.")); return; }
    if (v !== "grupo") { lst.forEach(function (x) { L.appendChild(filaCosto(x, A)); }); return; }
    // Vista por costo: un bloque por grupo, del más barato al más caro; los que no tienen costo al final.
    var sin = [], por = new Map();
    lst.forEach(function (x) { var c = E.costos[x.n]; if (c == null) sin.push(x); else { var g = A.de[c]; if (!por.has(g)) por.set(g, []); por.get(g).push(x); } });
    A.grupos.forEach(function (g) {
      var items = por.get(g); if (!items) return;
      items.sort(function (a, b) { return E.costos[b.n] - E.costos[a.n] || a.n.localeCompare(b.n, "es"); });
      var k = g.cod, caja = el("details", "co-grupo"), sum = el("summary"), cab = el("div", "co-cab");
      if (q) caja.open = true;
      cab.appendChild(el("span", "co-cod", k.c));
      var inf = el("div", "co-inf"); inf.appendChild(el("b", "", C.money(g.max)));
      inf.appendChild(el("span", "mu", plural(items.length, "producto", "productos") + (g.min < g.max ? " · costos de ₡" + g.min + " a ₡" + g.max : ""))); cab.appendChild(inf);
      var pw = el("label", "co-peso"), pi = el("input"); pw.appendChild(el("span", "mu", "Peso aprox."));
      pi.type = "number"; pi.min = "0"; pi.step = "1"; pi.inputMode = "numeric"; pi.placeholder = "g"; pi.setAttribute("aria-label", "Peso aproximado del código " + k.c + " en gramos"); pi.value = k.g > 0 ? k.g : "";
      pi.onclick = function (e) { e.stopPropagation(); }; pi.onkeydown = function (e) { if (e.key === " " || e.key === "Enter") e.stopPropagation(); if (e.key === "Enter") { e.preventDefault(); pi.blur(); } };
      pi.onchange = async function () { await guardarPeso(g.max, pi); };
      var pf = el("div", "co-pin"); pf.appendChild(pi); pf.appendChild(el("span", "mu", "g")); pw.appendChild(pf); cab.appendChild(pw);
      sum.appendChild(cab); caja.appendChild(sum);
      var ul = el("div", "co-items");
      items.forEach(function (x) { var c = E.costos[x.n], r = el("div", "co-item"); r.appendChild(el("span", "", x.n));
        r.appendChild(el("span", "mu", (c !== g.max ? "costo ₡" + c + " · " : "") + (x.p > 0 ? C.money(x.p) + " · " + Math.round((x.p - g.max) / x.p * 100) + " %" : "sin precio"))); ul.appendChild(r); });
      var dif = items.filter(function (x) { return E.costos[x.n] !== g.max; });
      if (dif.length) {
        var ap = el("button", "btn o sm", "Usar ₡" + g.max + " como costo " + (dif.length === 1 ? "del más barato" : "de los " + dif.length + " más baratos")); ap.type = "button"; ap.style.marginTop = "8px";
        ap.onclick = async function () { ap.disabled = true; try { for (var i = 0; i < dif.length; i++) await AV.dash.guardarCosto(dif[i].n, g.max); AV.toast("Costo de " + k.c + " igualado a ₡" + g.max); pintarCostos(); } catch (er) { ap.disabled = false; if (er.status !== 401) $("dco-msg").textContent = AV.errorTxt(er); } };
        ul.appendChild(ap);
      }
      caja.appendChild(ul); L.appendChild(caja);
    });
    if (sin.length) {
      var h = el("h3", "dash-h", "Sin costo (" + sin.length + ")"); h.style.marginTop = "14px"; L.appendChild(h);
      sin.forEach(function (x) { L.appendChild(filaCosto(x, A)); });
    }
  }
  async function guardarPeso(c, inp) {
    var txt = inp.value.trim(), g = Math.round(+txt), Ms = $("dco-msg"); Ms.textContent = "";
    if (txt && !(g >= 0)) { Ms.textContent = "Escribe un peso válido en gramos."; return; }
    var M = Object.assign({}, codigos()); M[c] = Object.assign({}, M[c], { g: txt ? g : null });
    try { await AV.dash.guardarAjustes({ codigos: M }); AV.toast("Peso de " + M[c].c + " guardado"); }
    catch (er) { if (er.status !== 401) Ms.textContent = AV.errorTxt(er); }
  }
  async function guardarJuntar() {
    var v = Math.round(+$("dco-juntar").value); if (!(v >= 0 && v <= 100)) { $("dco-msg").textContent = "Escribe un porcentaje entre 0 y 100."; return; }
    $("dco-msg").textContent = ""; E.ajustes = Object.assign({}, E.ajustes, { juntar: v }); pintarCostos();
    try { await AV.dash.guardarAjustes({ juntar: v }); } catch (er) { if (er.status !== 401) $("dco-msg").textContent = AV.errorTxt(er); }
  }
  async function guardarCosto(n, inp) {
    var txt = inp.value.trim(), v = Math.round(+txt), M = $("dco-msg"); M.textContent = "";
    if (txt && !(v >= 0)) { M.textContent = "Escribe un costo válido."; return; }
    try {
      if (!txt) { await api("/rest/v1/costos?clave=eq." + encodeURIComponent(n), { method: "DELETE", prefer: "return=minimal" }); delete E.costos[n]; }
      else { await api("/rest/v1/costos", { method: "POST", prefer: "resolution=merge-duplicates,return=minimal", body: { clave: n, costo: v, actualizado: new Date().toISOString() } }); E.costos[n] = v; }
      AV.toast("Costo guardado");
    } catch (er) { if (er.status !== 401) M.textContent = AV.errorTxt(er); }
  }

  /* ---------- arranque ---------- */
  $("f-meta").addEventListener("submit", guardarMeta);
  $("daj-margen").oninput = function () { AJ.marca = {}; pintarAjuste(); };
  $("daj-ok").onclick = aplicarAjuste;
  $("dco-buscar").oninput = pintarCostos; $("dco-solo").onchange = pintarCostos; $("dco-juntar").onchange = guardarJuntar;
  [].forEach.call(document.querySelectorAll("#dco-vista button"), function (b) { b.onclick = function () { vistaCo = b.dataset.v; try { localStorage.setItem("av-costos-vista", b.dataset.v); } catch (e) {} pintarCostos(); }; });
  $("d-costos").addEventListener("close", function () { AV.repintar(); });
  [].forEach.call(document.querySelectorAll("#top-rango button"), function (b) { b.onclick = function () { periodoTop = b.dataset.r; [].forEach.call(b.parentNode.children, function (x) { x.setAttribute("aria-pressed", x === b ? "true" : "false"); }); pintarTop(AV.datos()); }; });
  var abrirMas = function () { var D = $("d-mas"); D.returnValue = ""; D.showModal(); };
  $("b-mas").onclick = abrirMas; $("b-mas-pc").onclick = abrirMas;
  $("dmas-venta").onclick = function () { $("d-mas").close(); $("b-venta").click(); };
  $("dmas-gasto").onclick = function () { $("d-mas").close(); $("b-gasto").click(); };

  AV.dash = { cargar: cargar, pintar: pintar, costos: function () { if (E.faltaSql || !E.cargado) return null; var T = AV.tienda && AV.tienda.datos(); if (!T || !T.prods || !T.prods.length) return E.costos;
    var x = C.extrasCombo(T, E.costos), m = Object.assign({}, E.costos); if (x.figura != null) m["__extra:figura"] = x.figura; if (x.pieza != null) m["__extra:pieza"] = x.pieza; return m; }, fechaEntrega: fechaEntrega, faltaSql: function () { return E.faltaSql; }, 
    catalogo: function () { return E.catalogo; }, costosMapa: function () { return E.costos; }, fijos: function () { return AV.conta.fijos(); }, ajustes: function () { return E.ajustes; },
    guardarCosto: async function (n, v) { await api("/rest/v1/costos", { method: "POST", prefer: "resolution=merge-duplicates,return=minimal", body: { clave: n, costo: v, actualizado: new Date().toISOString() } }); E.costos[n] = v; },
    guardarAjustes: async function (c) { var v = Object.assign({}, E.ajustes, c); await api("/rest/v1/panel_ajustes", { method: "POST", prefer: "resolution=merge-duplicates,return=minimal", body: { clave: "panel", valor: v } }); E.ajustes = v; } };
})();
