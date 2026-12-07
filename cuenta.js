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
  const m = p.mensajes || [];
  if (!m.length) return "";
  return `<div class="hilo">${m.map((x) => `
    <div class="msg msg-${x.de === "cliente" ? "cliente" : "tienda"}">${esc(x.texto)}
      <small>${x.de === "cliente" ? "Tú" : esc(tienda.nombre)} · ${new Date(x.fecha).toLocaleString("es-DO", { dateStyle: "short", timeStyle: "short" })}</small></div>`).join("")}</div>`;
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
      ${p.estado !== "entregado" || (p.mensajes || []).length ? `
      <div class="fila" style="margin-top:6px">
        <input data-resp="${esc(p.id)}" maxlength="300" placeholder="Escríbenos aquí...">
        <button class="btn-sec" data-responder="${esc(p.id)}">Enviar</button>
      </div>` : ""}
      <div class="fila" style="justify-content:flex-start;margin-top:8px">
        <a class="btn-sec" style="flex:0 0 auto;text-decoration:none" href="seguimiento.html?id=${encodeURIComponent(p.id)}">📍 Seguimiento</a>
        ${pp ? `<a class="btn-sec" style="flex:0 0 auto;text-decoration:none" target="_blank" rel="noopener" href="${esc(pp.url)}">💳 Pagar US$ ${pp.usd.toFixed(2)}</a>` : ""}
        <button class="btn-sec" style="flex:0 0 auto" data-abrir-chat>💬 Ayuda</button>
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

$("pedidos").addEventListener("click", async (e) => {
  const idR = e.target.dataset.responder;
  if (!idR) return;
  const p = pedidos.find((x) => x.id === idR);
  const caja = document.querySelector(`[data-resp="${CSS.escape(idR)}"]`);
  const texto = caja.value.trim();
  if (!texto) { caja.focus(); return; }
  e.target.disabled = true;
  try {
    const mensajes = [...(p.mensajes || []), { de: "cliente", texto: texto.slice(0, 300), fecha: Date.now() }];
    await updateDoc(doc(db, "pedidos", p.id), { mensajes });
    p.mensajes = mensajes;
    pintar();
  } catch (err) {
    console.error(err);
    e.target.disabled = false;
    alert("No se pudo enviar. Intenta otra vez.");
  }
});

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
