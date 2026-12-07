import { db, auth, configurado, esc, dinero, linkPaypal } from "./firebase.js";
import { tienda } from "./config.js";
import { formularioHtml, leerFormulario, validar, nuevoId, textoDireccion } from "./direcciones.js";
import { collection, getDocs, getDoc, setDoc, doc, query, where, updateDoc, serverTimestamp }
  from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { signInWithEmailAndPassword, createUserWithEmailAndPassword, onAuthStateChanged, signOut, sendPasswordResetEmail }
  from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";

const $ = (id) => document.getElementById(id);
document.title = "Mi cuenta - " + tienda.nombre;
$("nombreTienda").textContent = tienda.nombre;

const ESTADOS = {
  nuevo: ["Recibido", "Lo vamos a confirmar contigo por aquí"],
  confirmado: ["Confirmado", "Ya recibimos tu pago"],
  comprado: ["En camino", "Ya lo compramos, viene de camino"],
  llego: ["Ya llegó", `Está en ${tienda.zonaEntrega}, listo para entregar`],
  entregado: ["Entregado", "¡Gracias por tu compra!"],
  cancelado: ["Cancelado", ""]
};

let modo = "entrar";
let pedidos = [];
let filtro = "todos";
let usuario = null;

if (!configurado) $("fuera").innerHTML = "<p>Falta configurar la tienda.</p>";

// ---------- Entrar / Crear cuenta ----------
document.querySelectorAll(".tab[data-modo]").forEach((b) => b.onclick = () => {
  modo = b.dataset.modo;
  document.querySelectorAll(".tab[data-modo]").forEach((x) => x.classList.toggle("activa", x === b));
  $("camposRegistro").classList.toggle("oculto", modo !== "registro");
  $("btnAcceso").textContent = modo === "registro" ? "Crear cuenta" : "Entrar";
  $("errAcceso").textContent = "";
});

const errorBonito = (e) => ({
  "auth/email-already-in-use": "Ese correo ya tiene cuenta. Toca 'Entrar'.",
  "auth/invalid-email": "Ese correo no es válido.",
  "auth/weak-password": "La contraseña debe tener mínimo 6 letras o números.",
  "auth/invalid-credential": "Correo o contraseña incorrectos.",
  "auth/wrong-password": "Correo o contraseña incorrectos.",
  "auth/user-not-found": "No hay cuenta con ese correo. Toca 'Crear cuenta'.",
  "auth/too-many-requests": "Muchos intentos. Espera un momento."
}[e.code] || "Algo salió mal. Intenta de nuevo.");

$("formAcceso").addEventListener("submit", async (e) => {
  e.preventDefault();
  $("errAcceso").textContent = "";
  const correo = $("correo").value.trim(), clave = $("clave").value;
  try {
    if (modo === "registro") {
      const nombre = $("rNombre").value.trim(), telefono = $("rTelefono").value.trim();
      if (!nombre) { $("errAcceso").textContent = "Escribe tu nombre."; return; }
      if (telefono.replace(/\D/g, "").length < 10) { $("errAcceso").textContent = "Escribe un número de teléfono válido."; return; }
      const r = await createUserWithEmailAndPassword(auth, correo, clave);
      await setDoc(doc(db, "clientes", r.user.uid), { nombre, telefono, correo });
    } else {
      await signInWithEmailAndPassword(auth, correo, clave);
    }
  } catch (err) { console.error(err); $("errAcceso").textContent = errorBonito(err); }
});

$("olvide").onclick = async () => {
  const correo = $("correo").value.trim();
  if (!correo) { $("errAcceso").textContent = "Escribe tu correo arriba y vuelve a tocar aquí."; return; }
  try { await sendPasswordResetEmail(auth, correo); $("errAcceso").textContent = "✅ Te enviamos un correo para cambiar la contraseña."; }
  catch (err) { $("errAcceso").textContent = errorBonito(err); }
};

$("salir").onclick = async () => { await signOut(auth); location.href = "./"; };

// ---------- Pestañas: Mis pedidos / Mi perfil ----------
function verSeccion(sec) {
  if (!["pedidos", "perfil"].includes(sec)) sec = "pedidos";
  document.querySelectorAll(".tab[data-sec]").forEach((b) => b.classList.toggle("activa", b.dataset.sec === sec));
  $("sec-pedidos").classList.toggle("oculto", sec !== "pedidos");
  $("sec-perfil").classList.toggle("oculto", sec !== "perfil");
  if (location.hash !== "#" + sec) history.replaceState(null, "", "#" + sec);
}
document.querySelectorAll(".tab[data-sec]").forEach((b) => b.onclick = () => verSeccion(b.dataset.sec));
window.addEventListener("hashchange", () => verSeccion(location.hash.slice(1)));
verSeccion(location.hash.slice(1));

$("cambiarClave").onclick = async () => {
  try {
    await sendPasswordResetEmail(auth, usuario.email);
    $("msgConfig").textContent = `✅ Te enviamos un correo a ${usuario.email} para cambiar tu contraseña.`;
  } catch (e) { $("msgConfig").textContent = errorBonito(e); }
};

// ---------- Sesión ----------
if (configurado) onAuthStateChanged(auth, async (u) => {
  if (u && u.isAnonymous) u = null;   // visitante del chat, no tiene cuenta
  usuario = u;
  $("fuera").classList.toggle("oculto", !!u);
  $("dentro").classList.toggle("oculto", !u);
  if (!u) return;
  let datos = {};
  try { const d = await getDoc(doc(db, "clientes", u.uid)); datos = d.exists() ? d.data() : {}; } catch {}
  $("hola").textContent = (datos.nombre || u.email).split(" ")[0];
  $("dNombre").value = datos.nombre || "";
  $("dTelefono").value = datos.telefono || "";
  $("dCorreo").value = u.email || "";
  direcciones = datos.direcciones || [];
  dirPred = datos.dirPredeterminada || "";
  pintarDir();
  cargarPedidos();
});

$("guardarDatos").onclick = async () => {
  if (!usuario) return;
  await setDoc(doc(db, "clientes", usuario.uid),
    { nombre: $("dNombre").value.trim(), telefono: $("dTelefono").value.trim(), correo: usuario.email }, { merge: true });
  $("msgDatos").textContent = "✅ Guardado";
  $("hola").textContent = ($("dNombre").value.trim() || usuario.email).split(" ")[0];
};

// ---------- Mis direcciones ----------
let direcciones = [], dirPred = "", editandoDir = null;

async function guardarDirecciones() {
  if (!direcciones.find((d) => d.id === dirPred)) dirPred = direcciones[0]?.id || "";
  await setDoc(doc(db, "clientes", usuario.uid), { direcciones, dirPredeterminada: dirPred }, { merge: true });
  pintarDir();
}

function pintarDir() {
  $("listaDir").innerHTML = direcciones.length ? direcciones.map((d) => `
    <div class="caja" style="margin:0 0 8px;${d.id === dirPred ? "border-color:var(--verde)" : ""}">
      <b>${d.id === dirPred ? "⭐ " : ""}${esc(d.alias || "Dirección")}</b>
      ${d.id === dirPred ? `<span class="chico"> · predeterminada</span>` : ""}
      <p class="chico" style="white-space:pre-line;margin:4px 0">${esc(textoDireccion(d))}</p>
      <div class="fila" style="justify-content:flex-start">
        ${d.id !== dirPred ? `<button class="btn-sec" style="flex:0 0 auto" data-pred="${esc(d.id)}">⭐ Usar siempre esta</button>` : ""}
        <button class="btn-sec" style="flex:0 0 auto" data-editdir="${esc(d.id)}">✏️ Editar</button>
        <button class="btn-rojo" style="flex:0 0 auto" data-borrardir="${esc(d.id)}">Borrar</button>
      </div>
    </div>`).join("") : `<p class="chico">No tienes direcciones guardadas. Agrega tu casillero para comprar más rápido. 📦</p>`;
}

function abrirFormDir(d = {}) {
  editandoDir = d.id || null;
  $("camposDir").innerHTML = formularioHtml("md", d);
  $("errDir").textContent = "";
  $("formDir").classList.remove("oculto");
  $("md_alias").focus();
}
$("btnNuevaDir").onclick = () => abrirFormDir();
$("cancelarDir").onclick = () => $("formDir").classList.add("oculto");
$("guardarDir").onclick = async () => {
  const d = leerFormulario("md");
  const falta = validar(d);
  if (falta) { $("errDir").textContent = falta; return; }
  if (editandoDir) direcciones = direcciones.map((x) => x.id === editandoDir ? { ...d, id: editandoDir } : x);
  else { d.id = nuevoId(); direcciones.push(d); if (!dirPred) dirPred = d.id; }
  $("guardarDir").disabled = true;
  try { await guardarDirecciones(); $("formDir").classList.add("oculto"); }
  catch (e) { console.error(e); $("errDir").textContent = "No se pudo guardar. Intenta otra vez."; }
  $("guardarDir").disabled = false;
};
$("listaDir").addEventListener("click", async (e) => {
  const t = e.target.dataset;
  if (t.pred) { dirPred = t.pred; await guardarDirecciones(); }
  if (t.editdir) abrirFormDir(direcciones.find((d) => d.id === t.editdir));
  if (t.borrardir && confirm("¿Borrar esta dirección?")) { direcciones = direcciones.filter((d) => d.id !== t.borrardir); await guardarDirecciones(); }
});

// ---------- Pedidos ----------
async function cargarPedidos() {
  try {
    const snap = await getDocs(query(collection(db, "pedidos"), where("uid", "==", usuario.uid)));
    pedidos = snap.docs.map((d) => ({ id: d.id, ...d.data() }))
      .sort((a, b) => (b.fecha?.seconds || 0) - (a.fecha?.seconds || 0));
    try {
      const rs = await getDocs(query(collection(db, "resenas"), where("uid", "==", usuario.uid)));
      misResenas = {};
      rs.docs.forEach((d) => misResenas[d.id] = d.data());
    } catch (e) { console.warn(e); }
    pintar();
  } catch (e) {
    console.error(e);
    $("pedidos").innerHTML = `<p class="chico">No se pudieron cargar tus pedidos.</p>`;
  }
}

$("chips").addEventListener("click", (e) => {
  const f = e.target.dataset.f; if (!f) return;
  filtro = f;
  document.querySelectorAll(".chip").forEach((c) => c.classList.toggle("activa", c.dataset.f === f));
  pintar();
});

const formaPago = (nota = "") =>
  nota.startsWith("📱") ? "📱 Toke" : nota.startsWith("💳") ? "💳 PayPal" : nota.startsWith("🏦") ? "🏦 Transferencia" : "";

// ----- Reseñas (solo pedidos entregados) -----
let misResenas = {};
const elegidas = {};   // estrellas escogidas mientras escribe

function bloqueResenas(p) {
  if (p.estado !== "entregado") return "";
  return `<div class="hilo" style="background:#fffbea;max-height:none">
    <b style="font-size:.9rem">⭐ ¿Qué te pareció?</b>
    ${(p.items || []).map((it, idx) => {
      const id = `${p.id}_${idx}`, r = misResenas[id];
      if (r) return `<div class="chico">${esc(it.nombre)}: <span class="estrellas">${"★".repeat(r.estrellas)}${"☆".repeat(5 - r.estrellas)}</span> ✅ ¡Gracias por tu reseña!</div>`;
      const n = elegidas[id] || 0;
      return `<div style="border-top:1px solid var(--borde);padding-top:6px">
        <div class="chico">${esc(it.nombre)}</div>
        <div class="selector-estrellas">${[1, 2, 3, 4, 5].map((k) => `<button type="button" class="${k <= n ? "on" : ""}" data-star="${id}" data-n="${k}">★</button>`).join("")}</div>
        <textarea data-rtexto="${id}" maxlength="500" placeholder="Cuéntale a otros cómo te fue (opcional)" style="min-height:50px"></textarea>
        <button class="btn-sec" data-resenar="${id}" data-idx="${idx}" data-pid="${esc(p.id)}">Publicar reseña</button>
      </div>`;
    }).join("")}
  </div>`;
}

// ----- Mensajes -----
const visto = (id) => { try { return Number(localStorage.getItem("visto_" + id) || 0); } catch { return 0; } };
const marcarVisto = (id) => { try { localStorage.setItem("visto_" + id, Date.now()); } catch {} };

function hilo(p) {
  const m = [...(p.mensajes || []), ...(charlas[p.id] || [])];
  if (!m.length) return "";
  return `<div class="hilo" data-hilo="${esc(p.id)}">${m.map((x) => `
    <div class="msg msg-${x.de === "cliente" ? "cliente" : "tienda"}">${formatoBot(x.texto)}
      <small>${x.de === "cliente" ? "Tú" : x.de === "bot" ? "🤖 Asistente del pedido" : esc(tienda.nombre)} · ${new Date(x.fecha).toLocaleString("es-DO", { dateStyle: "short", timeStyle: "short" })}</small></div>`).join("")}</div>`;
}

// ----- Asistente del pedido -----
// Contesta preguntas sobre ESE pedido. No te llegan a ti: si quieren hablar contigo, los manda a Contáctanos.
const charlas = {};   // conversación con el asistente (solo en este navegador)
const formatoBot = (t) => esc(t).replace(/\*\*(.+?)\*\*/g, "<b>$1</b>").replace(/\n/g, "<br>");
const limpiarTxt = (s) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");

function motivoCancelacion(p) {
  const deTienda = (p.mensajes || []).filter((m) => m.de === "tienda");
  const ultimo = deTienda[deTienda.length - 1];
  if (ultimo) return `Tu pedido fue cancelado por la tienda. Este fue el motivo:\n«${ultimo.texto}»`;
  return "Este pedido se canceló desde tu cuenta (lo cancelaste tú).";
}

function respuestaPedido(p, pregunta) {
  const t = " " + limpiarTxt(pregunta) + " ";
  const has = (...ws) => ws.some((w) => t.includes(w));
  const codigo = p.id.slice(0, 6).toUpperCase();
  const pago = formaPago(p.nota);
  if (has("persona", "humano", "hablar con", "dueno", "alguien", "asesor"))
    return { texto: "Para hablar con una persona, toca el botón de abajo 👇. Te atienden en **Contáctanos**.", contacto: true };
  if (p.estado === "cancelado" && has("cancel", "por que", "porque", "motivo", "razon", "paso"))
    return { texto: motivoCancelacion(p) + "\n\nSi tienes otra pregunta, puedes hablar con nosotros en Contáctanos.", contacto: true };
  if (has("dinero", "reembolso", "devuelv", "devolucion", "devolver", "reintegr"))
    return reembolso(p);
  if (has("cancel")) return { texto: p.estado === "nuevo"
      ? "Puedes cancelarlo tú mismo con el botón **Cancelar pedido** de abajo, porque todavía está en **Recibido**."
      : p.estado === "cancelado" ? motivoCancelacion(p)
      : p.estado === "confirmado" ? reembolso(p).texto
      : reembolso(p).texto, contacto: p.estado !== "nuevo" && p.estado !== "cancelado" };
  if (has("pag", "transfer", "toke", "paypal", "deposit"))
    return { texto: p.estado === "nuevo"
      ? `Este pedido es de **${dinero(p.total)}** y escogiste pagar con ${pago || "transferencia"}.` + (pago.includes("PayPal") ? " Toca **Pagar** abajo." : "") + "\nCuando paguemos verificado, el estado cambia a **Confirmado**."
      : p.estado === "cancelado" ? "Este pedido está cancelado, no tienes que pagarlo."
      : "✅ Ya recibimos tu pago de este pedido." };
  if (has("llega", "cuando", "donde", "estado", "tarda", "dias", "rastreo", "seguimiento", "va ")) {
    const est = {
      nuevo: "Lo recibimos y lo vamos a confirmar contigo. Cuando pagues, lo pedimos.",
      confirmado: `Ya pagaste ✅ y lo estamos pidiendo. Llega en unos **${tienda.diasEntrega}**.`,
      comprado: `Ya lo compramos y viene de camino 🚚. Llega en unos **${tienda.diasEntrega}** desde que se compró.`,
      llego: p.entrega === "domicilio" ? "¡Ya llegó! 🎉 Pronto coordinamos la entrega en tu casa." : "¡Ya llegó! 🎉 Ya puedes pasar a buscarlo.",
      entregado: "Este pedido ya fue entregado ✅. ¡Gracias por tu compra!",
      cancelado: motivoCancelacion(p)
    }[p.estado] || "";
    return { texto: est + (p.rastreo ? `\nNúmero de rastreo: **${p.rastreo}** (míralo en 📍 Seguimiento).` : "") };
  }
  if (has("direccion", "envio", "casillero", "entrega"))
    return { texto: p.direccion ? `Lo enviamos a **${p.direccion.alias || p.direccion.nombre}** (${p.direccion.ciudad}, ${p.direccion.estado}).`
      : p.entrega === "domicilio" ? `Te lo llevamos a tu casa en ${tienda.zonaEntrega}.` : `Lo pasas a buscar en ${tienda.zonaEntrega}.` };
  if (has("gracias", "ok", "listo", "perfecto", "dale"))
    return { texto: "¡A la orden! 😊" };
  return { texto: `No estoy seguro de eso 😅. Puedo decirte por qué se canceló, cuándo llega, cómo pagar o a dónde se envía.\nSi prefieres, habla con una persona en **Contáctanos** 👇`, contacto: true };
}

// Política: el dinero se devuelve completo si TODAVÍA NO compramos el producto.
// Si ya lo compramos, ese dinero se usó para traer SU producto. Se explica con claridad y cariño.
function reembolso(p) {
  const yaComprado = ["comprado", "llego", "entregado"].includes(p.estado);
  if (p.estado === "cancelado") return { texto:
    "Sí 💚. Este pedido se canceló **antes de que compráramos tu producto**, así que si ya habías pagado, te devolvemos **todo tu dinero**, sin descuentos.\n" +
    "Toca el botón de abajo para coordinar la devolución con una persona 👇", contacto: true };
  if (p.estado === "nuevo") return { texto:
    "Todavía no hemos comprado tu producto, así que si cambias de idea no pierdes nada: puedes **cancelar el pedido** con el botón de abajo.\n" +
    "Si ya habías pagado, te devolvemos **todo tu dinero** 💚." };
  if (p.estado === "confirmado") return { texto:
    "Ya recibimos tu pago ✅. Si quieres cancelar, hazlo **lo antes posible**: mientras no hayamos comprado tu producto, te devolvemos **todo tu dinero**.\n" +
    "Toca el botón de abajo y te atiende una persona 👇", contacto: true };
  if (yaComprado) return { texto:
    "Te explico con transparencia 🙏: trabajamos **por encargo**, o sea, compramos cada producto **especialmente para ti** con el dinero de tu pago. " +
    "Como tu producto **ya fue comprado**, ese dinero ya se usó para traerlo, y por eso no podemos devolverlo.\n\n" +
    "Pero no te dejamos solo 💚: si tu producto llega **dañado, incompleto o diferente** a lo que pediste, escríbenos con fotos y te ayudamos a resolverlo con la tienda.", contacto: true };
  return { texto: "Habla con nosotros en **Contáctanos** y lo vemos juntos 👇", contacto: true };
}

function sugerencias(p) {
  const s = [];
  if (p.estado === "cancelado") s.push("¿Por qué se canceló?", "¿Me devuelven el dinero?");
  else if (p.estado === "nuevo") s.push("¿Cómo pago?", "¿Cuándo llega?", "¿Puedo cancelar?");
  else if (p.estado === "confirmado") s.push("¿Cuándo llega?", "¿Me devuelven el dinero si cancelo?");
  else if (p.estado !== "entregado") s.push("¿Dónde está mi pedido?", "¿Cuándo llega?");
  s.push("Hablar con una persona");
  return s;
}

function pintar() {
  const lista = pedidos.filter((p) =>
    filtro === "todos" ? true :
    filtro === "proceso" ? !["entregado", "cancelado"].includes(p.estado) :
    p.estado === filtro);

  if (!lista.length) {
    $("pedidos").innerHTML = `<p class="chico">${pedidos.length ? "No hay pedidos aquí." : "Todavía no tienes pedidos. <a href='./'>Ve a la tienda</a> 🛍️"}</p>`;
    return;
  }
  $("pedidos").innerHTML = lista.map((p) => {
    const [titulo, sub] = ESTADOS[p.estado] || [p.estado, ""];
    const tieneNuevo = (p.mensajes || []).some((m) => m.de === "tienda" && m.fecha > visto(p.id));
    const fecha = p.fecha?.toDate ? p.fecha.toDate().toLocaleDateString("es-DO", { dateStyle: "medium" }) : "";
    const codigo = p.id.slice(0, 6).toUpperCase();
    const pp = p.estado === "nuevo" && formaPago(p.nota).includes("PayPal") ? linkPaypal(p.total) : null;
    return `
    <div class="caja">
      <div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap">
        <div><b>Pedido ${esc(codigo)}</b> ${tieneNuevo ? `<span class="nuevo-msg">📩 Mensaje nuevo</span>` : ""}<br><span class="chico">${esc(fecha)}</span></div>
        <div style="text-align:right"><span class="estado e-${esc(p.estado)}">${esc(titulo)}</span><br><span class="chico">${esc(sub)}</span></div>
      </div>
      <ul style="margin:10px 0;padding-left:18px;font-size:.9rem">
        ${(p.items || []).map((i) => `<li>${i.cant} x ${esc(i.nombre)}${i.opcion ? ` (🎨 ${esc(i.opcion)})` : ""} — ${dinero(i.precio * i.cant)}</li>`).join("")}
      </ul>
      ${p.direccion ? `<p class="chico" style="margin:4px 0">📦 Se envía a: <b>${esc(p.direccion.alias || p.direccion.nombre)}</b> (${esc(p.direccion.ciudad)}, ${esc(p.direccion.estado)})</p>` : ""}
      <p style="margin:4px 0"><b>Total: ${dinero(p.total)}</b> <span class="chico">${esc(formaPago(p.nota))}</span></p>
      ${p.rastreo ? `<p class="chico">Rastreo: <b>${esc(p.rastreo)}</b></p>` : ""}
      ${bloqueResenas(p)}
      ${hilo(p)}
      <div class="chips" style="margin:8px 0 4px">${sugerencias(p).map((q) => `<button class="chip" data-preg="${esc(p.id)}" data-q="${esc(q)}">${esc(q)}</button>`).join("")}</div>
      ${(charlas[p.id] || []).some((m) => m.contacto) ? `<button class="btn" style="margin:4px 0" data-contacto="${esc(p.id)}">💬 Hablar con una persona en Contáctanos</button>` : ""}
      <div class="fila" style="margin-top:4px">
        <input data-resp="${esc(p.id)}" maxlength="300" placeholder="🤖 Pregúntale al asistente sobre este pedido...">
        <button class="btn-sec" data-responder="${esc(p.id)}">Preguntar</button>
      </div>
      <div class="fila" style="justify-content:flex-start;margin-top:8px">
        <a class="btn-sec" style="flex:0 0 auto;text-decoration:none" href="seguimiento.html?id=${encodeURIComponent(p.id)}">📍 Seguimiento</a>
        ${pp ? `<a class="btn-sec" style="flex:0 0 auto;text-decoration:none" target="_blank" rel="noopener" href="${esc(pp.url)}">💳 Pagar US$ ${pp.usd.toFixed(2)}</a>` : ""}
        ${p.estado === "nuevo" ? `<button class="btn-rojo" style="flex:0 0 auto" data-cancelar="${esc(p.id)}">Cancelar pedido</button>` : ""}
      </div>
    </div>`;
  }).join("");
  setTimeout(() => lista.forEach((p) => marcarVisto(p.id)), 4000);
}

$("pedidos").addEventListener("click", async (e) => {
  const t = e.target.dataset;
  if (t.star) {
    elegidas[t.star] = Number(t.n);
    document.querySelectorAll(`[data-star="${CSS.escape(t.star)}"]`).forEach((b) => b.classList.toggle("on", Number(b.dataset.n) <= elegidas[t.star]));
    return;
  }
  if (t.resenar) {
    const estrellas = elegidas[t.resenar] || 0;
    if (!estrellas) { alert("Toca las estrellas para calificar ⭐"); return; }
    const p = pedidos.find((x) => x.id === t.pid), idx = Number(t.idx), it = p.items[idx];
    const texto = (document.querySelector(`[data-rtexto="${CSS.escape(t.resenar)}"]`).value || "").trim().slice(0, 500);
    const nombre = ($("dNombre").value.trim() || p.cliente || "Cliente").split(" ").slice(0, 2).join(" ").slice(0, 40);
    e.target.disabled = true;
    const datos = { uid: usuario.uid, pedidoId: p.id, idx, productoId: it.id, producto: String(it.nombre).slice(0, 120),
      nombre, estrellas, texto, visible: true, fecha: serverTimestamp() };
    try {
      await setDoc(doc(db, "resenas", t.resenar), datos);
      misResenas[t.resenar] = datos;
      pintar();
    } catch (err) {
      console.error(err);
      e.target.disabled = false;
      alert("No se pudo publicar. Intenta otra vez.");
    }
    return;
  }
});

function preguntarPedido(id, texto) {
  const p = pedidos.find((x) => x.id === id);
  if (!p || !texto) return;
  const c = charlas[id] = charlas[id] || [];
  c.push({ de: "cliente", texto, fecha: Date.now() });
  const r = respuestaPedido(p, texto);
  c.push({ de: "bot", texto: r.texto, fecha: Date.now(), contacto: !!r.contacto });
  pintar();
  const h = document.querySelector(`[data-hilo="${CSS.escape(id)}"]`);
  if (h) h.scrollTop = h.scrollHeight;
}

$("pedidos").addEventListener("click", (e) => {
  const t = e.target.dataset;
  if (t.responder) {
    const caja = document.querySelector(`[data-resp="${CSS.escape(t.responder)}"]`);
    if (!caja.value.trim()) { caja.focus(); return; }
    preguntarPedido(t.responder, caja.value.trim().slice(0, 300));
  }
  if (t.preg) {
    if (t.q === "Hablar con una persona") { hablarConPersona(t.preg); return; }
    preguntarPedido(t.preg, t.q);
  }
  if (t.contacto) hablarConPersona(t.contacto);
});

// Abre "Contáctanos" con el pedido ya mencionado: ahí el asistente manda la solicitud para hablar contigo
function hablarConPersona(id) {
  const codigo = id.slice(0, 6).toUpperCase();
  if (window.chatPreguntar) window.chatPreguntar(`Quiero hablar con una persona sobre mi pedido ${codigo}`);
}

$("pedidos").addEventListener("keydown", (e) => {
  if (e.key === "Enter" && e.target.dataset.resp) document.querySelector(`[data-responder="${CSS.escape(e.target.dataset.resp)}"]`).click();
});

$("pedidos").addEventListener("click", async (e) => {
  const id = e.target.dataset.cancelar;
  if (!id || !confirm("¿Seguro que quieres cancelar este pedido?")) return;
  e.target.disabled = true;
  try {
    const p = pedidos.find((x) => x.id === id);
    await updateDoc(doc(db, "pedidos", id), { estado: "cancelado" });
    p.estado = "cancelado";
    try {
      await setDoc(doc(db, "seguimiento", id), {
        estado: "cancelado", rastreo: "",
        productos: (p.items || []).map((i) => `${i.cant} x ${i.nombre}${i.opcion ? " (" + i.opcion + ")" : ""}`).join(", ").slice(0, 300),
        actualizado: serverTimestamp()
      }, { merge: true });
    } catch (err) { console.warn(err); }
    pintar();
  } catch (err) {
    console.error(err);
    e.target.disabled = false;
    alert("No se pudo cancelar. Escríbenos por el chat de ayuda.");
  }
});
