import { db, auth, configurado, esc, dinero, FOTO_VACIA, linkPaypal } from "./firebase.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { formularioHtml, leerFormulario, validar, nuevoId } from "./direcciones.js";
import { precargar, src } from "./fotos.js";
import { getDoc, doc, setDoc } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { tienda } from "./config.js";
import { collection, getDocs, query, where, addDoc, serverTimestamp }
  from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

const $ = (id) => document.getElementById(id);

// ---------- Textos de la tienda ----------
document.title = tienda.nombre;
$("nombreTienda").textContent = tienda.nombre;
$("lema").textContent = tienda.lema;
$("aviso").textContent = `🚚 Entrega a domicilio solo en ${tienda.zonaEntrega}. Fuera de ${tienda.zonaEntrega} puedes pasar a buscarlo o pagar envío. Llega en ${tienda.diasEntrega}.`;
$("txtDentro").textContent = `En ${tienda.zonaEntrega} (te lo llevo)`;
$("txtFuera").textContent = `Fuera de ${tienda.zonaEntrega}`;
$("txtRecoger").textContent = `Paso a buscarlo a ${tienda.zonaEntrega}`;

// ---------- Carrito (se guarda en el celular del cliente) ----------
let carrito = [];
try { carrito = JSON.parse(localStorage.getItem("carrito") || "[]"); } catch { carrito = []; }
const guardar = () => { try { localStorage.setItem("carrito", JSON.stringify(carrito)); } catch {} };

let productos = [];
let reglasEnvio = {};   // { Shein: {minimo, gratisDesde, envio}, ... } — se cambian en el admin

// ---------- Cuenta del cliente ----------
let usuario = null;
let misDirecciones = [], dirPredeterminada = "";
if (configurado) onAuthStateChanged(auth, async (u) => {
  if (u && u.isAnonymous) u = null;   // visitante del chat, no tiene cuenta
  usuario = u;
  $("btnCuenta").innerHTML = `👤 <span class="txt">${u ? "Mi perfil" : "Entrar"}</span>`;
  $("btnCuenta").href = u ? "mi-cuenta.html#perfil" : "mi-cuenta.html";
  $("btnPedidos").classList.toggle("oculto", !u);
  $("avisoCuenta").classList.toggle("oculto", !!u);
  misDirecciones = []; dirPredeterminada = "";
  pintarDirecciones();
  if (!u) return;
  // ¿Hay mensajes nuevos de la tienda en sus pedidos?
  try {
    const snap = await getDocs(query(collection(db, "pedidos"), where("uid", "==", u.uid)));
    const visto = (id) => { try { return Number(localStorage.getItem("visto_" + id) || 0); } catch { return 0; } };
    const nuevos = snap.docs.filter((d) => (d.data().mensajes || []).some((m) => m.de === "tienda" && m.fecha > visto(d.id))).length;
    if (nuevos) $("btnPedidos").innerHTML = `📩 <span class="txt">Mis pedidos</span> (${nuevos})`;
  } catch {}
  try {
    const d = await getDoc(doc(db, "clientes", u.uid));
    if (d.exists()) {
      const f = $("form");
      if (!f.cliente.value) f.cliente.value = d.data().nombre || "";
      if (!f.telefono.value) f.telefono.value = d.data().telefono || "";
      misDirecciones = d.data().direcciones || [];
      dirPredeterminada = d.data().dirPredeterminada || "";
      pintarDirecciones();
    }
  } catch {}
});

// ---------- Enviar a casillero / otra dirección ----------
function pintarDirecciones() {
  const hay = misDirecciones.length > 0;
  $("dirGuardadas").innerHTML = hay ? `
    <p class="label" style="margin-top:0">Enviar a:</p>
    <select id="dirElegida">
      ${misDirecciones.map((d) => `<option value="${esc(d.id)}" ${d.id === (dirPredeterminada || misDirecciones[0].id) ? "selected" : ""}>${d.id === dirPredeterminada ? "⭐ " : ""}${esc(d.alias || d.nombre)} — ${esc(d.ciudad)}, ${esc(d.estado)}</option>`).join("")}
      <option value="nueva">➕ Usar otra dirección</option>
    </select>` : "";
  $("dirNueva").innerHTML = formularioHtml("dn");
  mostrarNueva();
}
function mostrarNueva() {
  const nueva = !misDirecciones.length || $("dirElegida")?.value === "nueva";
  $("dirNueva").classList.toggle("oculto", !nueva);
  $("dirGuardarOp").classList.toggle("oculto", !(nueva && usuario));
}
$("dirGuardadas").addEventListener("change", mostrarNueva);

async function cargar() {
  if (!configurado) {
    $("grid").innerHTML = `<p class="vacio">Falta poner los datos de Firebase en <b>config.js</b>.</p>`;
    return;
  }
  try {
    try { const a = await getDoc(doc(db, "ajustes", "envios")); reglasEnvio = a.exists() ? (a.data().tiendas || {}) : {}; } catch { reglasEnvio = {}; }
    const snap = await getDocs(query(collection(db, "productos"), where("activo", "==", true)));
    productos = snap.docs.map((d) => ({ id: d.id, ...d.data() }))
      .sort((a, b) => (b.creado?.seconds || 0) - (a.creado?.seconds || 0));
    pintar();
    // fotos propias (subidas por ti): se cargan y se vuelve a pintar
    if (await precargar([...productos.map((p) => p.imagen), ...carrito.map((i) => i.imagen)])) { pintar(); pintarCarrito(); }
  } catch (e) {
    console.error(e);
    $("grid").innerHTML = `<p class="vacio">No se pudieron cargar los productos.</p>`;
  }
  cargarResenas();
}

// ---------- Reseñas ----------
let resenas = [];
async function cargarResenas() {
  try {
    const snap = await getDocs(query(collection(db, "resenas"), where("visible", "==", true)));
    resenas = snap.docs.map((d) => d.data()).sort((a, b) => (b.fecha?.seconds || 0) - (a.fecha?.seconds || 0));
  } catch (e) { console.warn(e); resenas = []; }
  pintar();
  const ult = resenas.filter((r) => r.texto).slice(0, 6);
  $("seccionResenas").classList.toggle("oculto", !ult.length);
  $("resenasTienda").innerHTML = ult.map((r) => `
    <div class="caja">
      <div class="estrellas">${"★".repeat(r.estrellas)}${"☆".repeat(5 - r.estrellas)}</div>
      <p style="margin:6px 0">"${esc(r.texto)}"</p>
      <div class="chico"><b>${esc(r.nombre)}</b> · <span class="verificada">✔ Compra verificada</span><br>${esc(r.producto)}</div>
    </div>`).join("");
}
const resenasDe = (id) => resenas.filter((r) => r.productoId === id);
function estrellasHtml(id) {
  const rs = resenasDe(id);
  if (!rs.length) return "";
  const prom = rs.reduce((s, r) => s + r.estrellas, 0) / rs.length;
  const llenas = Math.round(prom);
  return `<div class="estrellas">${"★".repeat(llenas)}${"☆".repeat(5 - llenas)}<span class="n">${prom.toFixed(1)} (${rs.length})</span></div>`;
}
const fotosDe = (p) => (p.imagenes && p.imagenes.length ? p.imagenes : [p.imagen].filter(Boolean));

function pintar() {
  const t = $("buscar").value.trim().toLowerCase();
  const lista = productos.filter((p) => !t || (p.nombre || "").toLowerCase().includes(t));
  if (!lista.length) {
    $("grid").innerHTML = `<p class="vacio">${productos.length ? "No hay resultados." : "Pronto tendremos productos aquí."}</p>`;
    return;
  }
  $("grid").innerHTML = lista.map((p) => `
    <div class="card ${agotado(p) ? "apagado" : ""}">
      <img src="${esc(src(p.imagen))}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.src='${FOTO_VACIA}'" data-ver="${esc(p.id)}">
      <div class="info">
        ${p.tipo === "propio" ? `<span class="inmediata">⚡ Entrega inmediata</span>` : deTienda(p) ? `<span class="tienda-tag">De ${esc(deTienda(p).toUpperCase())}</span>` : ""}
        <h3 data-ver="${esc(p.id)}">${esc(p.nombre)}</h3>
        ${estrellasHtml(p.id)}
        ${(p.opciones || []).length ? `<span class="chico">🎨 ${p.opciones.length} colores</span>` : ""}
        ${p.tipo === "propio" && !agotado(p) && Number(p.stock) <= 5 ? `<span class="chico" style="color:var(--rojo)">¡Solo quedan ${Number(p.stock)}!</span>` : ""}
        <div class="precio">${dinero(p.precio)}</div>
        ${agotado(p) ? `<button class="btn-sec" disabled>Agotado</button>` : `
        <button class="btn" data-ya="${esc(p.id)}">Comprar ahora</button>
        <button class="btn-sec" data-add="${esc(p.id)}">Agregar al carrito 🛒</button>`}
      </div>
    </div>`).join("");
}
// De qué tienda viene (SHEIN, AMAZON...) y su regla de mínimo / envío
const deTienda = (p) => p.origen && !["Propio", "Otra"].includes(p.origen) ? p.origen : "";
function reglaTexto(t) {
  const r = reglasEnvio[t] || {}, partes = [];
  if (Number(r.minimo)) partes.push(`Pedido mínimo de ${t.toUpperCase()}: ${dinero(r.minimo)}`);
  if (Number(r.envio)) partes.push(Number(r.gratisDesde) ? `Envío ${dinero(r.envio)} · gratis desde ${dinero(r.gratisDesde)}` : `Envío: ${dinero(r.envio)}`);
  return partes.join(" · ");
}
const agotado = (p) => p.tipo === "propio" && !(Number(p.stock) > 0);

// ---------- Página del producto ----------
let fichaOpcion = "";
async function abrirFicha(id) {
  const p = productos.find((x) => x.id === id);
  if (!p) return;
  await precargar(fotosDe(p));
  const fotos = fotosDe(p);
  const rs = resenasDe(id);
  fichaOpcion = "";
  $("fichaCont").innerHTML = `
    <div class="ficha-fotos">
      <img class="grande" id="fichaGrande" src="${esc(src(fotos[0]))}" referrerpolicy="no-referrer" alt="" onerror="this.src='${FOTO_VACIA}'">
      ${fotos.length > 1 ? `<div class="ficha-miniaturas">${fotos.map((f, i) =>
        `<img src="${esc(src(f))}" data-foto="${i}" class="${i === 0 ? "activa" : ""}" referrerpolicy="no-referrer" alt="" onerror="this.remove()">`).join("")}</div>` : ""}
    </div>
    ${deTienda(p) ? `<span class="tienda-tag" style="margin-top:10px;display:inline-block">De ${esc(deTienda(p).toUpperCase())}</span>` : ""}
    <h2 style="margin:10px 0 4px;font-size:1.15rem">${esc(p.nombre)}</h2>
    ${estrellasHtml(id)}
    <div class="precio" style="font-size:1.4rem;margin:6px 0">${dinero(p.precio)}</div>
    ${p.descripcion ? `<p class="chico" style="font-size:.9rem;color:var(--texto)">${esc(p.descripcion)}</p>` : ""}
    ${(p.opciones || []).length ? `<p class="label">Escoge el color:</p>
      <div class="opciones" id="fichaOpciones">${p.opciones.map((o) => `<button type="button" data-op="${esc(o)}">${esc(o)}</button>`).join("")}</div>` : ""}
    ${deTienda(p) && reglaTexto(deTienda(p)) ? `<p class="chico" style="background:#fff6d9;border-radius:10px;padding:8px 10px">🛒 ${esc(reglaTexto(deTienda(p)))}<br>Puedes combinar varios productos de ${esc(deTienda(p).toUpperCase())} para llegar.</p>` : ""}
    <p id="fichaError" class="error"></p>
    ${agotado(p) ? `<button class="btn-sec" style="width:100%;padding:13px" disabled>Agotado por ahora</button>` : `
    <button class="btn" style="width:100%;padding:13px;margin-bottom:8px" data-ficha="ya">⚡ Comprar ahora</button>
    <button class="btn-sec" style="width:100%;padding:12px" data-ficha="add">🛒 Agregar al carrito</button>`}
    <p class="chico" style="text-align:center">${p.tipo === "propio"
      ? `⚡ <b>Lo tenemos aquí:</b> entrega inmediata en ${esc(tienda.zonaEntrega)}${Number(p.stock) > 0 ? ` · Quedan ${Number(p.stock)}` : ""}`
      : `🚚 Llega en ${esc(tienda.diasEntrega)} · Entrega en ${esc(tienda.zonaEntrega)}`}</p>
    <h3 style="margin:18px 0 4px">Reseñas ${rs.length ? `(${rs.length})` : ""}</h3>
    ${rs.length ? rs.map((r) => `
      <div class="resena">
        <div class="estrellas">${"★".repeat(r.estrellas)}${"☆".repeat(5 - r.estrellas)}</div>
        <span class="quien">${esc(r.nombre)}</span> <span class="verificada">✔ Compra verificada</span>
        ${r.texto ? `<p style="margin:4px 0">${esc(r.texto)}</p>` : ""}
      </div>`).join("") : `<p class="chico">Todavía no tiene reseñas. ¡Sé el primero en comprarlo!</p>`}`;
  $("ficha").dataset.id = id;
  $("ficha").classList.remove("oculto");
  $("ficha").querySelector(".panel-caja").scrollTop = 0;
}

$("fichaCont").addEventListener("click", (e) => {
  const t = e.target.dataset;
  if (t.foto !== undefined) {
    $("fichaGrande").src = e.target.src;
    document.querySelectorAll(".ficha-miniaturas img").forEach((x) => x.classList.toggle("activa", x === e.target));
  }
  if (t.op !== undefined) {
    fichaOpcion = t.op;
    document.querySelectorAll("#fichaOpciones button").forEach((x) => x.classList.toggle("activa", x === e.target));
    $("fichaError").textContent = "";
  }
  if (t.ficha) {
    const p = productos.find((x) => x.id === $("ficha").dataset.id);
    if ((p.opciones || []).length && !fichaOpcion) { $("fichaError").textContent = "👆 Escoge un color primero."; return; }
    $("ficha").classList.add("oculto");
    agregar(p.id, fichaOpcion, t.ficha === "ya");
  }
});
$("cerrarFicha").onclick = () => $("ficha").classList.add("oculto");
$("ficha").addEventListener("click", (e) => { if (e.target.id === "ficha") $("ficha").classList.add("oculto"); });

function agregar(id, opcion = "", comprarYa = false) {
  const p = productos.find((x) => x.id === id);
  if (!p) return;
  if ((p.opciones || []).length && !opcion) { abrirFicha(id); return; }   // tiene colores: que escoja primero
  if (agotado(p)) return;
  const ya = carrito.find((x) => x.id === id && (x.opcion || "") === opcion);
  const enCarrito = carrito.filter((x) => x.id === id).reduce((s, x) => s + x.cant, 0);
  if (p.tipo === "propio" && enCarrito >= Number(p.stock)) { alert(`Solo tenemos ${Number(p.stock)} disponible(s) de este producto.`); return; }
  if (ya) ya.cant++;
  else carrito.push({ id: p.id, nombre: p.nombre, precio: Number(p.precio) || 0, imagen: p.imagen || "", cant: 1, ...(opcion ? { opcion } : {}) });
  guardar(); pintarCarrito();
  $("btnCarrito").animate([{ transform: "scale(1.2)" }, { transform: "scale(1)" }], 250);
  if (comprarYa) {
    $("panel").classList.remove("oculto");
    setTimeout(() => $("form").scrollIntoView({ behavior: "smooth", block: "start" }), 150);
  }
}

// ---------- Mínimos de compra y envío por tienda ----------
// Agrupa el carrito por tienda (Amazon, Shein...) y aplica las reglas que pusiste en el admin.
function cuentas() {
  const grupos = {};
  for (const i of carrito) {
    const t = productos.find((p) => p.id === i.id)?.origen || "Otra";
    (grupos[t] = grupos[t] || { tienda: t, subtotal: 0 }).subtotal += i.precio * i.cant;
  }
  const subtotal = carrito.reduce((s, i) => s + i.precio * i.cant, 0);
  const envios = [], avisos = [], faltas = [];
  for (const g of Object.values(grupos)) {
    const r = reglasEnvio[g.tienda] || {};
    const minimo = Number(r.minimo) || 0, gratis = Number(r.gratisDesde) || 0, envio = Number(r.envio) || 0;
    if (minimo && g.subtotal < minimo)
      faltas.push(`🛒 ${g.tienda.toUpperCase()}: llevas ${dinero(g.subtotal)} y el mínimo es ${dinero(minimo)}. Te faltan ${dinero(minimo - g.subtotal)}.`);
    else if (minimo) avisos.push(`✅ ${g.tienda.toUpperCase()}: mínimo de ${dinero(minimo)} cumplido`);
    if (envio && (!gratis || g.subtotal < gratis)) {
      envios.push({ tienda: g.tienda, monto: envio });
      avisos.push(`🚚 Envío de ${g.tienda.toUpperCase()}: ${dinero(envio)}` + (gratis ? ` (gratis si llegas a ${dinero(gratis)}, te faltan ${dinero(gratis - g.subtotal)})` : ""));
    } else if (gratis && envio) avisos.push(`🎉 Envío de ${g.tienda.toUpperCase()} gratis`);
  }
  const total = subtotal + envios.reduce((s, e) => s + e.monto, 0);
  return { subtotal, envios, total, avisos, faltas };
}

function pintarCarrito() {
  $("cuenta").textContent = carrito.reduce((s, i) => s + i.cant, 0);
  const c = cuentas();
  $("total").textContent = dinero(c.total);
  $("reglasCarrito").innerHTML = [
    ...(c.envios.length ? [`Productos: <b>${dinero(c.subtotal)}</b>`] : []),
    ...c.avisos.map(esc), ...c.faltas.map((f) => `<span style="color:var(--rojo);font-weight:700">${esc(f)}</span>`)
  ].map((x) => `<div>${x}</div>`).join("");
  $("lista").innerHTML = carrito.length ? carrito.map((i, n) => `
    <div class="item">
      <img src="${esc(src(i.imagen))}" alt="" referrerpolicy="no-referrer" onerror="this.src='${FOTO_VACIA}'">
      <div class="n">${esc(i.nombre)}${i.opcion ? `<br><span class="chico">🎨 ${esc(i.opcion)}</span>` : ""}${deTienda(productos.find((p) => p.id === i.id) || {}) ? `<br><span class="tienda-tag">De ${esc(deTienda(productos.find((p) => p.id === i.id)).toUpperCase())}</span>` : ""}<br><b>${dinero(i.precio)}</b></div>
      <div class="cant">
        <button data-menos="${n}">−</button><span>${i.cant}</span><button data-mas="${n}">+</button>
      </div>
    </div>`).join("") : `<p class="chico">Tu carrito está vacío.</p>`;
  $("form").classList.toggle("oculto", !carrito.length);
  textoBoton();
}

// ---------- Forma de pago ----------
const metodo = () => {
  const v = $("form").metodo?.value;
  if (v === "toke" && tienda.tokeQr) return "toke";
  if (v === "paypal" && linkPaypal(1)) return "paypal";
  return "transferencia";
};
// Esconder las opciones que no estén configuradas y marcar la primera disponible
function metodoInicial() {
  $("opToke").classList.toggle("oculto", !tienda.tokeQr);
  $("opPaypal").classList.toggle("oculto", !linkPaypal(1));
  const primero = tienda.tokeQr ? "toke" : linkPaypal(1) ? "paypal" : "transferencia";
  const r = document.querySelector(`input[name="metodo"][value="${primero}"]`);
  if (r) r.checked = true;
}
if (tienda.tokeQr) $("imgToke").src = tienda.tokeQr;
if (tienda.tokeLink) { $("abrirToke").href = tienda.tokeLink; $("abrirToke").classList.remove("oculto"); }
function textoBoton() {
  const total = cuentas().total;
  const pp = linkPaypal(total);
  $("metodos").classList.toggle("oculto", !pp && !tienda.tokeQr);
  if (pp) $("usdCarrito").textContent = "US$ " + pp.usd.toFixed(2);
  document.querySelectorAll(".rdTotal").forEach((b) => b.textContent = dinero(total));
  if (metodo() === "toke") {
    $("enviar").textContent = `Pedir y pagar con Toke`;
    $("notaEnviar").textContent = `Después de pedir te sale el código QR para pagar ${dinero(total)}.`;
  } else if (metodo() === "paypal") {
    $("enviar").textContent = `Pedir y pagar US$ ${pp.usd.toFixed(2)}`;
    $("notaEnviar").textContent = `Se abre PayPal para pagar con tu cuenta o con tarjeta. Incluye ${tienda.comisionPaypal ?? 6}% de comisión de PayPal.`;
  } else {
    $("enviar").textContent = "Enviar pedido";
    $("notaEnviar").textContent = "Te confirmamos y te pasamos los datos para la transferencia por aquí.";
  }
}
document.querySelectorAll('input[name="metodo"]').forEach((r) => r.addEventListener("change", textoBoton));

// ---------- Eventos ----------
$("buscar").addEventListener("input", pintar);
$("grid").addEventListener("click", (e) => {
  const t = e.target.dataset;
  if (t.ver) abrirFicha(t.ver);
  if (t.add) agregar(t.add);
  if (t.ya) agregar(t.ya, "", true);
});
$("btnCarrito").onclick = () => $("panel").classList.remove("oculto");
$("cerrar").onclick = () => $("panel").classList.add("oculto");
$("panel").addEventListener("click", (e) => { if (e.target.id === "panel") $("panel").classList.add("oculto"); });
$("lista").addEventListener("click", (e) => {
  const mas = e.target.dataset.mas, menos = e.target.dataset.menos;
  if (mas !== undefined) {
    const it = carrito[mas], p = productos.find((x) => x.id === it.id);
    const total = carrito.filter((x) => x.id === it.id).reduce((s, x) => s + x.cant, 0);
    if (p && p.tipo === "propio" && total >= Number(p.stock)) alert(`Solo tenemos ${Number(p.stock)} disponible(s) de este producto.`);
    else it.cant++;
  }
  if (menos !== undefined) { carrito[menos].cant--; if (carrito[menos].cant <= 0) carrito.splice(menos, 1); }
  guardar(); pintarCarrito();
});
document.querySelectorAll('input[name="zona"]').forEach((r) =>
  r.addEventListener("change", () => {
    $("fuera").classList.toggle("oculto", $("form").zona.value !== "fuera");
    $("cajaDir").classList.toggle("oculto", $("form").zona.value !== "casillero");
  }));
$("cerrarListo").onclick = () => $("listo").classList.add("oculto");
$("waListo").addEventListener("click", () => $("listo").classList.add("oculto"));

$("form").addEventListener("submit", async (e) => {
  e.preventDefault();
  $("error").textContent = "";
  const f = new FormData($("form"));
  const cliente = String(f.get("cliente") || "").trim();
  const telefono = String(f.get("telefono") || "").trim();
  const fuera = f.get("zona") === "fuera";
  const casillero = f.get("zona") === "casillero";
  let lugar = fuera ? String(f.get("lugar") || "").trim() : tienda.zonaEntrega;

  if (cuentas().faltas.length) { $("error").textContent = cuentas().faltas[0]; return; }
  if (telefono.replace(/\D/g, "").length < 10) { $("error").textContent = "Escribe un número de teléfono válido."; return; }
  if (fuera && !lugar) { $("error").textContent = "Dinos en qué pueblo o sector estás."; return; }

  // Dirección de casillero / internacional
  let direccion = null;
  if (casillero) {
    const elegida = $("dirElegida")?.value;
    if (misDirecciones.length && elegida !== "nueva") {
      direccion = { ...misDirecciones.find((d) => d.id === elegida) };
    } else {
      direccion = leerFormulario("dn");
      const falta = validar(direccion);
      if (falta) { $("error").textContent = "📦 " + falta; return; }
      if (usuario && $("dirGuardar").checked) {
        direccion.id = nuevoId();
        misDirecciones = [...misDirecciones, direccion];
        if (!dirPredeterminada) dirPredeterminada = direccion.id;
        setDoc(doc(db, "clientes", usuario.uid), { direcciones: misDirecciones, dirPredeterminada }, { merge: true }).catch(console.warn);
      }
    }
    delete direccion.id;
    lugar = `${direccion.ciudad}, ${direccion.estado}`.slice(0, 80);
  }

  const pago = metodo();
  const notaCliente = String(f.get("nota") || "").trim();
  const pedido = {
    cliente, telefono,
    zona: casillero ? "casillero" : fuera ? "fuera" : "dentro",
    lugar,
    entrega: casillero ? "casillero" : fuera ? String(f.get("entrega")) : "domicilio",
    nota: (({ toke: "📱 Paga por Toke. ", paypal: "💳 Paga por PayPal. " }[pago] || "🏦 Paga por transferencia. ") + notaCliente).slice(0, 300),
    items: carrito.map((i) => ({ id: i.id, nombre: i.nombre, precio: i.precio, cant: i.cant, ...(i.opcion ? { opcion: i.opcion } : {}) })),
    total: cuentas().total,
    ...(cuentas().envios.length ? { envios: cuentas().envios } : {}),
    estado: "nuevo",
    fecha: serverTimestamp()
  };
  if (usuario) pedido.uid = usuario.uid;
  if (direccion) pedido.direccion = direccion;

  // Abrimos la pestaña de PayPal ya (si se abre después, el navegador la bloquea)
  const ventana = pago === "paypal" ? window.open("", "_blank") : null;

  $("enviar").disabled = true; $("enviar").textContent = "Enviando...";
  try {
    const ref = await addDoc(collection(db, "pedidos"), pedido);
    const segui = new URL("seguimiento.html?id=" + ref.id, location.href).href;
    $("linkSegui").href = usuario ? "mi-cuenta.html" : segui;
    $("linkSegui").textContent = usuario ? "📦 Ver mis pedidos" : "📍 Ver mi pedido";
    $("notaSegui").textContent = usuario ? "Tu pedido ya está guardado en tu cuenta." : "Guarda ese link para ver por dónde va tu pedido.";
    const pp = pago === "paypal" ? linkPaypal(pedido.total) : null;
    if (pp && ventana) ventana.location.href = pp.url;
    $("pagoPaypal").classList.toggle("oculto", !pp);
    if (pp) {
      $("btnPaypal").href = pp.url;
      $("montoPaypal").textContent = "US$ " + pp.usd.toFixed(2);
      $("notaPaypal").textContent =
        `Incluye ${tienda.comisionPaypal ?? 6}% de comisión de PayPal. Si prefieres pagar por transferencia en pesos (${dinero(pedido.total)}), te lo decimos por el chat.`;
    }
    $("pagoToke").classList.toggle("oculto", pago !== "toke");
    if (pago === "toke") { $("montoToke").textContent = dinero(pedido.total); $("montoToke2").textContent = dinero(pedido.total); }
    carrito = []; guardar(); $("form").reset(); metodoInicial(); pintarCarrito(); $("fuera").classList.add("oculto"); $("cajaDir").classList.add("oculto"); pintarDirecciones();
    $("panel").classList.add("oculto");
    $("waListo").textContent = pago === "toke" ? "💬 Avisar que ya pagué" : "💬 Abrir el chat";
    $("listo").classList.remove("oculto");
  } catch (err) {
    console.error(err);
    if (ventana) ventana.close();
    $("error").textContent = "No se pudo enviar. Intenta de nuevo.";
  }
  $("enviar").disabled = false; textoBoton();
});

metodoInicial();
pintarCarrito();
cargar();

// ---------- Instalar como app (Android / Chrome) ----------
let avisoInstalar = null;
window.addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault();
  avisoInstalar = e;
  $("btnInstalar").classList.remove("oculto");
});
$("btnInstalar").onclick = async () => {
  if (!avisoInstalar) return;
  avisoInstalar.prompt();
  await avisoInstalar.userChoice.catch(() => {});
  avisoInstalar = null;
  $("btnInstalar").classList.add("oculto");
};
window.addEventListener("appinstalled", () => $("btnInstalar").classList.add("oculto"));
