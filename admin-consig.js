/* ARTE VIVA · Panel: consignaciones (tiras exhibidoras en comercios).
   Cada acta guarda el comercio, lo entregado, lo vendido en cada visita y las fotos del papel.
   Nada se borra: un acta se cierra; la base guarda el historial de cada cambio. Necesita etapa21-consignaciones.sql. */
(function () {
  "use strict";
  var $ = function (i) { return document.getElementById(i); };
  var C = window.AVCalc, money = function (n) { return C.money(n); };
  var ACTAS = [], ITEMS = {}, FOTOS = {}, cargado = false, cargando = null, falta = false, ACT = null, ED = null;
  var MAX_LADO = 2000, MAX_BYTES = 4.5 * 1024 * 1024;

  function el(t, c, x) { return AV.el(t, c, x); }
  function fecha(d) { if (!d) return "—"; var p = String(d).slice(0, 10).split("-"); return p[2] + "/" + p[1] + "/" + p[0]; }
  function hoy() { return AV.hoy(); }
  function sumaDias(d, n) { var x = new Date(d + "T12:00:00"); x.setDate(x.getDate() + n); return x.toISOString().slice(0, 10); }
  function n0(v) { v = Math.round(+v); return isFinite(v) && v > 0 ? v : 0; }

  /* ---------- cálculos ---------- */
  function cuentas(items) {
    var r = { entregado: 0, vendidoU: 0, vendido: 0, comision: 0, cobrar: 0, exhib: 0, piezas: 0 };
    items.forEach(function (i) {
      var p = +i.precio || 0, q = +i.cantidad || 0, v = +i.vendido || 0, com = (+i.comision || 0) / 100;
      r.piezas += q; r.entregado += q * p; r.vendidoU += v; r.vendido += v * p; r.comision += v * p * com;
      r.exhib += Math.max(0, q - v - (+i.retirado || 0) - (+i.cambio || 0));
    });
    r.comision = Math.round(r.comision); r.cobrar = r.vendido - r.comision;
    return r;
  }

  /* ---------- datos ---------- */
  async function cargar(forzar) {
    if (cargando) return cargando;
    if (cargado && !forzar) return;
    cargando = (async function () {
      try {
        var r = await Promise.all([
          AV.api("/rest/v1/consignaciones?select=*&order=fecha_entrega.desc,id.desc"),
          AV.api("/rest/v1/consignacion_items?select=*&order=consignacion_id,orden,id"),
          AV.api("/rest/v1/consignacion_fotos?select=*&order=consignacion_id,creado")
        ]);
        ACTAS = r[0] || []; ITEMS = {}; FOTOS = {};
        (r[1] || []).forEach(function (i) { (ITEMS[i.consignacion_id] = ITEMS[i.consignacion_id] || []).push(i); });
        (r[2] || []).forEach(function (f) { (FOTOS[f.consignacion_id] = FOTOS[f.consignacion_id] || []).push(f); });
        falta = false; cargado = true;
      } catch (e) {
        if (e.status === 404 || /consignaci/.test(e.message || "")) falta = true;
        else if (e.status !== 401) $("cs-msg").textContent = AV.errorTxt(e).replace("guardar", "cargar");
      }
      cargando = null; pintar();
    })();
    return cargando;
  }

  /* ---------- lista ---------- */
  function pintar() {
    var L = $("cs-lista"); if (!L) return; L.textContent = "";
    $("cs-falta").hidden = !falta; $("cs-nueva").disabled = falta;
    if (falta) return;
    var activas = ACTAS.filter(function (a) { return a.estado !== "cerrada"; }), cerradas = ACTAS.filter(function (a) { return a.estado === "cerrada"; });
    var tot = cuentas([].concat.apply([], activas.map(function (a) { return ITEMS[a.id] || []; })));
    var R = $("cs-resumen"); R.textContent = "";
    [["Comercios activos", String(activas.length)], ["En exhibición", tot.exhib + (tot.exhib === 1 ? " pieza" : " piezas")], ["Vendido", money(tot.vendido)], ["Te toca cobrar", money(tot.cobrar)]].forEach(function (x) {
      var d = el("div", "cs-k"); d.appendChild(el("span", "mu", x[0])); d.appendChild(el("b", "", x[1])); R.appendChild(d);
    });
    if (!ACTAS.length) { L.appendChild(el("p", "mu", "Todavía no hay actas. Toca «+ Nueva acta» para registrar la primera.")); return; }
    activas.concat(cerradas).forEach(function (a) {
      var it = ITEMS[a.id] || [], k = cuentas(it), c = el("article", "c ped cs-card" + (a.estado === "cerrada" ? " cerrada" : ""));
      var top = el("div", "top");
      top.appendChild(el("b", "", "Acta " + a.numero + " · " + a.comercio));
      if (a.estado === "cerrada") top.appendChild(el("span", "chip", "Cerrada"));
      var tv = el("span", "tot", money(k.entregado)); top.appendChild(tv); c.appendChild(top);
      var dia = a.proxima_visita, tarde = a.estado !== "cerrada" && dia && dia <= hoy();
      c.appendChild(el("p", "mu", "Entregada " + fecha(a.fecha_entrega) + " · " + k.piezas + (k.piezas === 1 ? " pieza · " : " piezas · ") + (FOTOS[a.id] || []).length + " foto(s)"));
      var pv = el("p", tarde ? "cs-tarde" : "mu", a.estado !== "cerrada" ? "Próxima visita: " + fecha(dia) + (tarde ? (dia === hoy() ? " (hoy)" : " (atrasada)") : "") : "Acta cerrada");
      c.appendChild(pv);
      c.appendChild(el("p", "", "Vendido " + k.vendidoU + " · " + money(k.vendido) + " · te toca " + money(k.cobrar) + " · en exhibición " + k.exhib));
      var acc = el("div", "acc"), b = el("button", "btn sm", "Abrir acta"); b.type = "button"; b.onclick = function () { ver(a.id); }; acc.appendChild(b);
      c.appendChild(acc); L.appendChild(c);
    });
  }

  /* ---------- ver un acta (visita) ---------- */
  function ver(id) {
    var a = ACTAS.filter(function (x) { return x.id === id; })[0]; if (!a) return; ACT = a;
    $("av-tit").textContent = "Acta " + a.numero + " · " + a.comercio;
    var D = $("av-datos"); D.textContent = "";
    [["Encargado", a.encargado], ["Cédula", a.cedula], ["Teléfono", a.telefono], ["Dirección", a.direccion], ["Entregada", fecha(a.fecha_entrega)], ["Tiras", a.tiras], ["Notas", a.notas]].forEach(function (x) {
      if (x[1] == null || x[1] === "") return; var r = el("div"); r.appendChild(el("span", "mu", x[0] + ": ")); r.appendChild(document.createTextNode(String(x[1]))); D.appendChild(r);
    });
    $("av-prox").value = a.proxima_visita || ""; $("av-msg").textContent = "";
    var T = $("av-items"); T.textContent = "";
    (ITEMS[a.id] || []).forEach(function (i) {
      var f = el("div", "cs-vi"); f.dataset.id = i.id;
      var t = el("div", "cs-vn"); t.appendChild(el("b", "", i.nombre)); t.appendChild(el("span", "mu", (i.codigo ? i.codigo + " · " : "") + i.cantidad + " × " + money(i.precio) + " · comisión " + (+i.comision) + " %"));
      f.appendChild(t);
      [["vendido", "Vendido"], ["retirado", "Retirado"], ["cambio", "Por cambio"]].forEach(function (k) {
        var l = el("label", "cs-n"), s = el("span", "", k[1]), x = el("input"); x.type = "number"; x.min = "0"; x.max = String(i.cantidad); x.step = "1"; x.inputMode = "numeric";
        x.value = i[k[0]] || 0; x.dataset.k = k[0]; x.oninput = function () { resumenVisita(); };
        l.appendChild(s); l.appendChild(x); f.appendChild(l);
      });
      T.appendChild(f);
    });
    if (a.estado === "cerrada") [].forEach.call(T.querySelectorAll("input"), function (x) { x.disabled = true; });
    $("av-guardar").hidden = a.estado === "cerrada"; $("av-prox").disabled = a.estado === "cerrada";
    $("av-cerrar").textContent = a.estado !== "cerrada" ? "Cerrar acta" : "Reabrir acta";
    resumenVisita(); fotos(a.id); $("av-hist").textContent = ""; $("av-hist-b").hidden = false;
    var dl = $("d-acta-ver"); dl.returnValue = ""; if (!dl.open) dl.showModal();
  }
  function leeVisita() {
    return [].map.call($("av-items").children, function (f) {
      var o = { id: +f.dataset.id };
      [].forEach.call(f.querySelectorAll("input"), function (x) { o[x.dataset.k] = n0(x.value); });
      return o;
    });
  }
  function resumenVisita() {
    if (!ACT) return;
    var base = ITEMS[ACT.id] || [], v = leeVisita(), mal = "";
    var mezcla = base.map(function (i) { var x = v.filter(function (y) { return y.id === i.id; })[0] || {}; var o = {}; for (var k in i) o[k] = i[k]; ["vendido", "retirado", "cambio"].forEach(function (k) { if (x[k] != null) o[k] = x[k]; }); if (o.vendido + o.retirado + o.cambio > o.cantidad) mal = "«" + i.nombre + "» suma más de lo entregado (" + i.cantidad + ")."; return o; });
    var k = cuentas(mezcla);
    $("av-res").textContent = "Entregado " + money(k.entregado) + " · vendido " + money(k.vendido) + " · comisión del comercio " + money(k.comision) + " · te toca cobrar " + money(k.cobrar) + " · en exhibición " + k.exhib + (k.exhib === 1 ? " pieza" : " piezas");
    $("av-msg").textContent = mal; $("av-guardar").disabled = !!mal;
    return !mal;
  }
  $("av-guardar") && ($("av-guardar").onclick = async function () {
    if (!ACT || !resumenVisita()) return;
    var b = this, base = ITEMS[ACT.id] || [], cambios = leeVisita().filter(function (x) { var i = base.filter(function (y) { return y.id === x.id; })[0]; return i && (i.vendido !== x.vendido || i.retirado !== x.retirado || i.cambio !== x.cambio); });
    var prox = $("av-prox").value || null;
    if (!cambios.length && prox === (ACT.proxima_visita || null)) { AV.toast("No hay cambios que guardar"); return; }
    b.disabled = true;
    try {
      for (var j = 0; j < cambios.length; j++) { var x = cambios[j]; await AV.api("/rest/v1/consignacion_items?id=eq." + x.id, { method: "PATCH", prefer: "return=minimal", body: { vendido: x.vendido, retirado: x.retirado, cambio: x.cambio } }); }
      if (prox !== (ACT.proxima_visita || null)) await AV.api("/rest/v1/consignaciones?id=eq." + ACT.id, { method: "PATCH", prefer: "return=minimal", body: { proxima_visita: prox } });
      AV.toast("Visita guardada"); var id = ACT.id; await cargar(true); ver(id);
    } catch (e) { if (e.status !== 401) $("av-msg").textContent = AV.errorTxt(e); }
    b.disabled = false;
  });
  $("av-cerrar") && ($("av-cerrar").onclick = async function () {
    if (!ACT) return; var cerrar = ACT.estado !== "cerrada";
    if (cerrar && !(await AV.confirma("¿Cerrar el acta " + ACT.numero + "?", "Queda guardada con todo su historial. Ya no se anotan visitas, pero la puedes reabrir."))) return;
    try { await AV.api("/rest/v1/consignaciones?id=eq." + ACT.id, { method: "PATCH", prefer: "return=minimal", body: { estado: cerrar ? "cerrada" : "activa" } }); AV.toast(cerrar ? "Acta cerrada" : "Acta reabierta"); var id = ACT.id; await cargar(true); ver(id); }
    catch (e) { if (e.status !== 401) $("av-msg").textContent = AV.errorTxt(e); }
  });
  $("av-editar") && ($("av-editar").onclick = function () { if (ACT) { $("d-acta-ver").close(); editar(ACT); } });
  $("av-hist-b") && ($("av-hist-b").onclick = async function () {
    if (!ACT) return; var H = $("av-hist"); H.textContent = "Cargando…";
    try {
      var r = await AV.api("/rest/v1/consignacion_historial?consignacion_id=eq." + ACT.id + "&select=*&order=cuando.desc&limit=60");
      H.textContent = ""; this.hidden = true;
      (r || []).forEach(function (h) {
        var li = el("li"), d = h.despues || {}, a = h.antes || {}, t = new Date(h.cuando);
        var cuando = t.toLocaleDateString("es-CR") + " " + t.toLocaleTimeString("es-CR", { hour: "2-digit", minute: "2-digit" });
        var que = h.tabla === "consignacion_fotos" ? "Foto agregada" : h.accion === "alta" ? (h.tabla === "consignaciones" ? "Acta creada" : "Combo agregado: " + d.nombre)
          : Object.keys(d).filter(function (k) { return k !== "actualizado" && JSON.stringify(d[k]) !== JSON.stringify(a[k]); }).map(function (k) { return (d.nombre ? d.nombre + " · " : "") + k + ": " + (a[k] == null ? "—" : a[k]) + " → " + (d[k] == null ? "—" : d[k]); }).join("; ");
        li.textContent = cuando + " · " + (h.quien || "") + " · " + que; H.appendChild(li);
      });
      if (!r || !r.length) H.textContent = "Sin cambios registrados.";
    } catch (e) { H.textContent = AV.errorTxt(e).replace("guardar", "cargar"); }
  });

  /* ---------- fotos (bucket privado) ---------- */
  var URLS = {};
  async function verFoto(ruta) {
    if (URLS[ruta]) return URLS[ruta];
    var r = await fetch(AV.URL + "/storage/v1/object/authenticated/actas/" + ruta, { headers: { apikey: AV.KEY, Authorization: "Bearer " + await AV.token() } });
    if (!r.ok) throw Object.assign(new Error("foto"), { status: r.status });
    URLS[ruta] = URL.createObjectURL(await r.blob()); return URLS[ruta];
  }
  function fotos(id) {
    var G = $("av-fotos"); G.textContent = ""; var l = FOTOS[id] || [];
    if (!l.length) G.appendChild(el("p", "mu", "Sin fotos todavía. Agrega la foto del acta en papel."));
    l.forEach(function (f) {
      var a = el("a", "cs-foto"); a.href = "#"; a.title = "Ver en grande"; var cap = el("span", "", (f.tipo === "acta" ? "Acta" : f.tipo === "visita" ? "Visita" : "Foto") + " · " + new Date(f.creado).toLocaleDateString("es-CR"));
      var im = el("img"); im.alt = "Foto del acta"; a.appendChild(im); a.appendChild(cap); G.appendChild(a);
      verFoto(f.ruta).then(function (u) { im.src = u; a.onclick = function (e) { e.preventDefault(); var w = window.open(); if (w) { w.document.title = "Acta " + (ACT && ACT.numero); var i = w.document.createElement("img"); i.src = u; i.style.maxWidth = "100%"; w.document.body.style.margin = "0"; w.document.body.style.background = "#111"; w.document.body.appendChild(i); } else location.href = u; }; }, function () { cap.textContent = "No se pudo cargar la foto"; });
    });
  }
  function reducir(file) {
    return new Promise(function (res, rej) {
      var mal = function (m) { rej(Object.assign(new Error(m), { amigable: m })); };
      if (!file || !/^image\//.test(file.type)) return mal("Ese archivo no es una foto.");
      var im = new Image(), u = URL.createObjectURL(file);
      im.onload = function () {
        URL.revokeObjectURL(u);
        var s = Math.min(1, MAX_LADO / Math.max(im.width, im.height)), c = document.createElement("canvas");
        c.width = Math.max(1, Math.round(im.width * s)); c.height = Math.max(1, Math.round(im.height * s));
        var x = c.getContext("2d"); x.fillStyle = "#fff"; x.fillRect(0, 0, c.width, c.height); x.drawImage(im, 0, 0, c.width, c.height);
        c.toBlob(function (b) { if (!b) return mal("No se pudo preparar la foto."); if (b.size > MAX_BYTES) return mal("La foto es muy pesada. Prueba con otra."); res(b); }, "image/jpeg", 0.88);
      };
      im.onerror = function () { URL.revokeObjectURL(u); mal("No se pudo leer esa foto."); };
      im.src = u;
    });
  }
  function aleatorio() { var a = new Uint8Array(8); crypto.getRandomValues(a); return [].map.call(a, function (b) { return ("0" + b.toString(16)).slice(-2); }).join(""); }
  async function subirFoto(file, cid, tipo) {
    var blob = await reducir(file), f = hoy(), ruta = f.slice(0, 4) + "/" + f.slice(5, 7) + "/" + aleatorio() + ".jpg", r;
    try { r = await fetch(AV.URL + "/storage/v1/object/actas/" + ruta, { method: "POST", headers: { apikey: AV.KEY, Authorization: "Bearer " + await AV.token(), "Content-Type": "image/jpeg" }, body: blob }); }
    catch (e) { throw Object.assign(new Error("red"), { status: 0 }); }
    if (!r.ok) throw Object.assign(new Error("foto"), { status: r.status, foto: true });
    await AV.api("/rest/v1/consignacion_fotos", { method: "POST", prefer: "return=minimal", body: { consignacion_id: cid, ruta: ruta, tipo: tipo, creado_por: AV.correo() } });
  }
  $("av-foto") && ($("av-foto").onchange = async function () {
    if (!ACT || !this.files.length) return; var fs = [].slice.call(this.files), M = $("av-msg"), id = ACT.id, tipo = $("av-foto-tipo").value; this.value = ""; M.textContent = "Subiendo " + fs.length + " foto(s)…";
    try { for (var i = 0; i < fs.length; i++) await subirFoto(fs[i], id, tipo); M.textContent = ""; AV.toast("Foto guardada"); await cargar(true); ver(id); }
    catch (e) { M.textContent = e.amigable || (e.foto ? "No se pudo subir la foto. ¿Ya corriste etapa21-consignaciones.sql?" : AV.errorTxt(e)); }
  });

  /* ---------- nueva acta / editar datos ---------- */
  function siguienteNumero() { var m = 0; ACTAS.forEach(function (a) { var n = parseInt(a.numero, 10); if (n > m) m = n; }); return String(m + 1).padStart(2, "0"); }
  function filaItem(i) {
    var f = el("div", "cs-it"); if (i.id) f.dataset.id = i.id;
    var mk = function (cls, ph, val, tipo, lab) { var x = el("input", cls); x.placeholder = ph; x.value = val == null ? "" : val; x.setAttribute("aria-label", lab); x.oninput = totalEd;
      if (!tipo) { f.appendChild(x); return x; }
      x.type = "number"; x.min = "0"; x.inputMode = "decimal"; var l = el("label", "cs-l " + cls + "-l"); l.appendChild(el("span", "", ph)); l.appendChild(x); f.appendChild(l); return x; };
    mk("cs-cod", "Código", i.codigo, false, "Código").maxLength = 40;
    var n = mk("cs-nom", "Combo o paquete", i.nombre, false, "Nombre del combo"); n.maxLength = 160; n.setAttribute("list", "cs-prods");
    mk("cs-can", "Cantidad", i.cantidad != null ? i.cantidad : 1, true, "Cantidad");
    mk("cs-pre", "Precio ₡", i.precio, true, "Precio al público");
    mk("cs-com", "Comisión %", i.comision != null ? +i.comision : 20, true, "Comisión %");
    var x = el("button", "ico", "✕"); x.type = "button"; x.title = "Quitar"; x.setAttribute("aria-label", "Quitar fila");
    if (i.id) { x.disabled = true; x.title = "Lo ya guardado no se borra: pon la cantidad en 0"; } else x.onclick = function () { f.remove(); totalEd(); };
    f.appendChild(x); $("ae-items").appendChild(f); return f;
  }
  function leeItems() {
    return [].map.call($("ae-items").children, function (f, k) {
      var g = function (c) { return f.querySelector("." + c).value.trim(); };
      return { id: f.dataset.id ? +f.dataset.id : null, orden: k + 1, codigo: g("cs-cod") || null, nombre: g("cs-nom"), cantidad: n0(g("cs-can")), precio: n0(g("cs-pre")), comision: Math.min(100, Math.max(0, +g("cs-com") || 0)) };
    }).filter(function (i) { return i.id || i.nombre || i.precio; });
  }
  function totalEd() { var k = cuentas(leeItems()); $("ae-total").textContent = "Total entregado: " + money(k.entregado) + " · " + k.piezas + (k.piezas === 1 ? " pieza" : " piezas"); }
  function productosTienda() {
    var D = $("cs-prods"); if (!D || D.children.length) return;
    var T = window.AV && AV.tienda && AV.tienda.datos(); if (!T || !T.prods) { if (AV.tienda) AV.tienda.cargar().then(function () { productosTienda(); }, function () {}); return; }
    var G = {}; T.grupos.forEach(function (g) { G[g.id] = g; });
    T.prods.forEach(function (p) { var g = G[p.grupo_id]; var o = el("option"); o.value = (g && g.prefijo ? g.prefijo : "") + p.nombre; D.appendChild(o); });
  }
  function editar(a) {
    ED = a || null; $("ae-tit").textContent = a ? "Editar acta " + a.numero : "Nueva acta de consignación"; $("ae-msg").textContent = "";
    var v = function (i, x) { $(i).value = x == null ? "" : x; };
    v("ae-num", a ? a.numero : siguienteNumero()); v("ae-fecha", a ? a.fecha_entrega : hoy()); v("ae-prox", a ? a.proxima_visita : sumaDias(hoy(), 7)); v("ae-tiras", a ? a.tiras : 1);
    v("ae-com", a && a.comercio); v("ae-enc", a && a.encargado); v("ae-ced", a && a.cedula); v("ae-dir", a && a.direccion); v("ae-tel", a && a.telefono); v("ae-notas", a && a.notas);
    $("ae-items").textContent = ""; (a ? ITEMS[a.id] || [] : []).forEach(filaItem); if (!a) { filaItem({}); filaItem({}); }
    $("ae-foto-box").hidden = !!a; $("ae-foto").value = "";
    totalEd(); productosTienda();
    var D = $("d-acta-ed"); D.returnValue = ""; D.showModal();
  }
  $("ae-mas") && ($("ae-mas").onclick = function () { filaItem({}).querySelector(".cs-nom").focus(); });
  $("cs-nueva") && ($("cs-nueva").onclick = function () { editar(null); });
  $("f-acta-ed") && $("f-acta-ed").addEventListener("submit", async function (e) {
    if (!e.submitter || e.submitter.value !== "si") return; e.preventDefault();
    var M = $("ae-msg"), g = function (i) { return $(i).value.trim(); }, its = leeItems();
    var cab = { numero: g("ae-num"), fecha_entrega: g("ae-fecha") || hoy(), proxima_visita: g("ae-prox") || null, tiras: n0(g("ae-tiras")), comercio: g("ae-com"), encargado: g("ae-enc") || null, cedula: g("ae-ced") || null, direccion: g("ae-dir") || null, telefono: g("ae-tel") || null, notas: g("ae-notas") || null };
    if (!cab.numero) { M.textContent = "Escribe el número de acta."; return; }
    if (!cab.comercio) { M.textContent = "Escribe el nombre del comercio."; return; }
    if (ACTAS.some(function (a) { return a.numero === cab.numero && (!ED || a.id !== ED.id); })) { M.textContent = "Ya existe un acta con el número " + cab.numero + "."; return; }
    if (!its.length) { M.textContent = "Agrega al menos un combo entregado."; return; }
    if (its.some(function (i) { return !i.nombre; })) { M.textContent = "Cada fila necesita el nombre del combo."; return; }
    var viejos = ED ? ITEMS[ED.id] || [] : [];
    var malCant = its.filter(function (i) { var o = viejos.filter(function (x) { return x.id === i.id; })[0]; return o && i.cantidad < o.vendido + o.retirado + o.cambio; })[0];
    if (malCant) { M.textContent = "«" + malCant.nombre + "» no puede quedar con menos piezas de las ya vendidas, retiradas o cambiadas."; return; }
    var fotosSel = ED ? [] : [].slice.call($("ae-foto").files), b = $("ae-ok"); b.disabled = true; M.textContent = "Guardando…";
    try {
      var id;
      if (ED) { id = ED.id; await AV.api("/rest/v1/consignaciones?id=eq." + id, { method: "PATCH", prefer: "return=minimal", body: cab }); }
      else { cab.creado_por = AV.correo(); cab.estado = "activa"; var r = await AV.api("/rest/v1/consignaciones?select=id", { method: "POST", prefer: "return=representation", body: cab }); id = r[0].id; }
      for (var k = 0; k < its.length; k++) {
        var i = its[k], cuerpo = { orden: i.orden, codigo: i.codigo, nombre: i.nombre, cantidad: i.cantidad, precio: i.precio, comision: i.comision };
        if (i.id) { var o = viejos.filter(function (x) { return x.id === i.id; })[0]; if (o && ["codigo", "nombre"].every(function (c) { return (o[c] || null) === (cuerpo[c] || null); }) && ["orden", "cantidad", "precio", "comision"].every(function (c) { return +o[c] === +cuerpo[c]; })) continue;
          await AV.api("/rest/v1/consignacion_items?id=eq." + i.id, { method: "PATCH", prefer: "return=minimal", body: cuerpo }); }
        else { cuerpo.consignacion_id = id; await AV.api("/rest/v1/consignacion_items", { method: "POST", prefer: "return=minimal", body: cuerpo }); }
      }
      var fallo = 0; for (var j = 0; j < fotosSel.length; j++) { try { await subirFoto(fotosSel[j], id, "acta"); } catch (er) { fallo++; } }
      $("d-acta-ed").close(); AV.toast(ED ? "Acta actualizada" : "Acta guardada" + (fallo ? " (falló " + fallo + " foto; súbela desde el acta)" : ""));
      await cargar(true); ver(id);
    } catch (er) {
      if (er.status === 409) M.textContent = "Ya existe un acta con ese número.";
      else if (er.status !== 401) M.textContent = er.status === 404 ? "Falta correr etapa21-consignaciones.sql en Supabase." : AV.errorTxt(er);
    }
    b.disabled = false;
  });

  window.AV = window.AV || {};
  AV.consig = { cargar: cargar, pintar: pintar, alMostrar: function (forzar) { if (!$("s-consig").hidden) cargar(!!forzar); }, cuentas: cuentas };
})();
