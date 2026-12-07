// =====================================================
//  CHAT (Contáctanos)
//  - En horario (config.js > horario): chat en vivo contigo. El asistente
//    contesta lo fácil al instante y te avisa cuando hace falta una persona.
//  - Fuera de horario: responde el asistente. Si no sabe o es importante,
//    pide nombre y número y te llega a "Reportes y errores" en el admin.
//  Para cambiar respuestas, edita la lista RESPUESTAS de abajo.
// =====================================================
import { db, auth, configurado, esc, dinero } from "./firebase.js";
import { tienda } from "./config.js";
import { collection, getDocs, getDoc, doc, query, where, orderBy, addDoc, setDoc, onSnapshot, serverTimestamp }
  from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { signInAnonymously, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";

const T = tienda;
const zona = T.zonaEntrega;
const H = T.horario || { abre: 8, cierra: 17, dias: [0, 1, 2, 3, 4, 5, 6] };
const hora12 = (h) => `${h % 12 || 12}${h < 12 ? " am" : " pm"}`;
const textoHorario = `${hora12(H.abre)} a ${hora12(H.cierra)}`;
const pagos = [T.tokeQr && "📱 Toke (sin comisión)", T.paypalMe && "💳 PayPal", "🏦 Transferencia"].filter(Boolean);

export function enHorario() {
  const ahora = new Date(new Date().toLocaleString("en-US", { timeZone: "America/Santo_Domingo" }));
  return H.dias.includes(ahora.getDay()) && ahora.getHours() >= H.abre && ahora.getHours() < H.cierra;
}

// Respuestas del asistente. "avisar": te avisa en el admin. "pedirDatos": pide número (fuera de horario).
// En los textos: **negrita**, salto de línea con \n, y [Mi cuenta] se vuelve link.
const RESPUESTAS = [
  { id: "saludo", claves: ["hola", "buenas", "buenos dias", "buenas tardes", "buenas noches", "saludos", "klk", "hey", "que tal"],
    texto: () => `¡Hola! 👋 ¿En qué te ayudo?` },

  { id: "tiempo", claves: ["cuanto tarda", "cuando llega", "dias", "demora", "tiempo", "rapido", "cuanto dura", "llega"],
    texto: () => `Los pedidos tardan más o menos **${T.diasEntrega}** en llegar. 📦\nPuedes ver por dónde va el tuyo en [Mi cuenta].` },

  { id: "zona", claves: ["envio", "envian", "llevan", "delivery", "domicilio", "entregan", "buena vista", "constanza", "la vega", "santiago", "manabao", "afuera", "fuera", "donde entregan", "zona", "recoger", "buscar"],
    texto: () => `🏠 En **${zona}** te lo llevamos a tu casa.\n🚚 Si estás **fuera de ${zona}** (Buena Vista, La Vega, etc.) puedes **pasar a buscarlo** aquí o pagar un **envío aparte**. Te decimos el costo por este chat.` },

  { id: "pago", claves: ["pagar", "pago", "toke", "paypal", "transferencia", "tarjeta", "deposito", "metodo", "como pago", "formas de pago"],
    texto: () => `Puedes pagar con:\n${pagos.join("\n")}\n\nLo escoges en el carrito. ⚠️ Pedimos tu producto **después** de confirmar el pago.` },

  { id: "efectivo", claves: ["efectivo", "contra entrega", "cuando llegue", "al recibir", "pago al recibir"],
    texto: () => `Como traemos el producto **por encargo**, necesitamos el pago antes de pedirlo. 🙏 Puedes pagar con ${pagos.join(", ")}.` },

  { id: "yapague", claves: ["ya pague", "ya te pague", "ya hice el pago", "transferi", "comprobante", "ya deposite", "pague"],
    texto: () => `¡Gracias! 🙌 Vamos a verificar tu pago y te confirmamos por aquí y en [Mi cuenta].`, avisar: true },

  { id: "pedido", claves: ["mi pedido", "donde esta", "seguimiento", "rastreo", "estado", "ya llego", "rastrear", "tracking", "pedido"],
    texto: () => `Mira tus pedidos y su estado en [Mi cuenta]. 📦\nSi pediste sin cuenta, usa el link de seguimiento que te salió al pedir.` },

  { id: "cancelar", claves: ["cancelar", "cancelo", "ya no lo quiero", "anular", "arrepenti"],
    texto: () => `Puedes cancelar tu pedido en [Mi cuenta] mientras diga **"Recibido"**.\nSi ya lo pagaste o ya lo compramos, dime **"hablar con una persona"**.` },

  { id: "reembolso", claves: ["reembolso", "devuelven el dinero", "devolver el dinero", "devuelven mi dinero", "mi dinero", "me devuelven", "reintegro", "devolucion del dinero"],
    texto: () => `Te explico cómo funciona, con transparencia 🙏:\n` +
      `✅ **Si todavía no hemos comprado tu producto**, te devolvemos **todo tu dinero**.\n` +
      `📦 Trabajamos **por encargo**: compramos cada producto **especialmente para ti** con tu pago. Cuando ya está comprado, ese dinero ya se usó para traerlo, y por eso no se puede devolver.\n` +
      `💚 Si te llega **dañado, incompleto o diferente**, te ayudamos a resolverlo.\n\nPuedes ver en qué paso va tu pedido en [Mi cuenta].` },

  { id: "devolucion", claves: ["devolver", "devolucion", "garantia", "danado", "roto", "malo", "no funciona", "defecto", "reembolso", "cambio", "problema", "error", "falla", "queja", "reportar"],
    texto: () => `Lamento eso 😔. Cuéntame qué pasó y con cuál pedido, y lo resolvemos.`, avisar: true, pedirDatos: "problema" },

  { id: "encargo", claves: ["encargo", "pueden traer", "me traen", "otro producto", "no esta", "amazon", "temu", "shein", "aliexpress", "link", "consiguen", "tienen"],
    texto: () => `¿Buscas algo que no está en la tienda? 🔎 Pega aquí el **link** o dime qué producto es, y te decimos el precio.`, avisar: true, pedirDatos: "encargo" },

  { id: "seguro", claves: ["seguro", "confiable", "estafa", "real", "confio", "fraude", "es verdad", "legit"],
    texto: () => `Sí, es seguro ✅. Confirmamos cada pedido contigo, puedes ver el estado en [Mi cuenta], y en ${zona} te lo entregamos en persona.` },

  { id: "cuenta", claves: ["cuenta", "registrar", "registro", "contrasena", "clave", "iniciar sesion", "entrar", "login"],
    texto: () => `Crea tu cuenta o entra en [Mi cuenta]. Si olvidaste la contraseña, ahí mismo toca **"¿Olvidaste tu contraseña?"**.` },

  { id: "horario", claves: ["horario", "hora", "abren", "cierran", "atienden", "disponible"],
    texto: () => `Atendemos por este chat de **${textoHorario}**. 🕗 Fuera de ese horario te responde el asistente.` },

  { id: "precio", claves: ["precio", "cuanto cuesta", "cuanto vale", "barato", "descuento", "oferta", "rebaja"],
    texto: () => `Los precios están en cada producto. 🏷️ Ya incluyen traerlo hasta ${zona}. Si quieres el precio de algo que no está, pega el link aquí.` },

  { id: "humano", claves: ["persona", "humano", "hablar con alguien", "hablar con una persona", "quiero hablar", "whatsapp", "llamar", "numero", "telefono", "contacto", "dueno", "asesor", "atencion"],
    texto: () => enHorario() ? `¡Claro! Ya le avisé a una persona, te responde aquí mismo en un momento. 🙂` : `Ahora mismo estamos fuera de horario (${textoHorario}). 🕗`, avisar: true, pedirDatos: "contacto" },

  { id: "gracias", claves: ["gracias", "ok", "okey", "perfecto", "listo", "dale", "bendiciones", "chao", "adios"],
    texto: () => `¡A la orden! 😊 Si necesitas algo más, aquí estoy.` }
];

const BOTONES = [
  ["⏱️ ¿Cuánto tarda?", "cuanto tarda"],
  ["🚚 Envíos", "envio"],
  ["💳 Formas de pago", "pago"],
  ["📦 Mi pedido", "mi pedido"],
  ["⚠️ Tengo un problema", "problema"],
  ["🙋 Hablar con una persona", "persona"]
];

// ---------- Entender ----------
const limpiar = (s) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9ñ ]/g, " ").replace(/\s+/g, " ").trim();

function entender(texto) {
  const t = " " + limpiar(texto) + " ";
  let mejor = null, puntos = 0;
  for (const r of RESPUESTAS) {
    let p = 0;
    for (const c of r.claves) {
      const hay = c.includes(" ") ? t.includes(" " + c) : c.length >= 4 ? t.includes(" " + c) : t.includes(" " + c + " ");
      if (hay) p += c.split(" ").length;
    }
    if (p > puntos) { puntos = p; mejor = r; }
  }
  return mejor;
}

let productos = null;
async function buscarProductos(texto) {
  if (!configurado) return [];
  if (!productos) {
    try {
      const snap = await getDocs(query(collection(db, "productos"), where("activo", "==", true)));
      productos = snap.docs.map((d) => d.data());
    } catch { productos = []; }
  }
  const palabras = limpiar(texto).split(" ").filter((w) => w.length >= 4);
  if (!palabras.length) return [];
  return productos.filter((p) => palabras.some((w) => limpiar(p.nombre || "").includes(w))).slice(0, 4);
}

// ---------- Interfaz ----------
const css = `
.chat-burbuja{position:fixed;right:18px;bottom:18px;z-index:50;background:var(--azul);color:var(--amarillo);border:0;border-radius:30px;padding:13px 18px;font-weight:700;box-shadow:0 6px 20px rgba(0,0,0,.2)}
.chat-burbuja .punto{display:inline-block;width:10px;height:10px;border-radius:50%;background:#ff3b30;margin-left:6px;vertical-align:middle}
.chat-caja{position:fixed;right:18px;bottom:80px;z-index:50;width:min(370px,calc(100vw - 24px));height:min(560px,calc(100vh - 110px));background:#fff;border-radius:16px;box-shadow:0 10px 40px rgba(0,0,0,.25);display:flex;flex-direction:column;overflow:hidden}
.chat-top{background:var(--amarillo);color:var(--azul);padding:12px 14px;display:flex;justify-content:space-between;align-items:center}
.chat-top b{display:block}.chat-top span{font-size:.78rem;opacity:.95}
.chat-top button{background:none;border:0;color:var(--azul);font-size:1.2rem}
.chat-msgs{flex:1;overflow-y:auto;padding:12px;background:#f5f6f8;display:flex;flex-direction:column;gap:8px}
.chat-m{max-width:85%;padding:9px 12px;border-radius:14px;font-size:.9rem;line-height:1.35;white-space:normal}
.chat-m small{display:block;font-size:.68rem;opacity:.6;margin-top:3px}
.chat-bot{background:#fff;border:1px solid var(--borde);align-self:flex-start;border-bottom-left-radius:4px}
.chat-tienda{background:#e8f0fe;border:1px solid #cfdcf7;align-self:flex-start;border-bottom-left-radius:4px}
.chat-cliente{background:var(--verde);color:#fff;align-self:flex-end;border-bottom-right-radius:4px}
.chat-bot a,.chat-tienda a{color:var(--azul);font-weight:700;text-decoration:underline}
.chat-opc{display:flex;flex-wrap:wrap;gap:6px;padding:8px 12px;border-top:1px solid var(--borde)}
.chat-opc button{background:#fff;border:1px solid var(--borde);border-radius:20px;padding:6px 10px;font-size:.8rem}
.chat-form{display:flex;gap:6px;padding:10px;border-top:1px solid var(--borde)}
.chat-form input{margin:0}.chat-form button{background:var(--verde);color:#fff;border:0;border-radius:10px;padding:0 14px}
.chat-datos input{margin:4px 0;padding:8px 10px;font-size:.88rem}
.chat-datos button{background:var(--verde);color:#fff;border:0;border-radius:10px;padding:8px 12px;width:100%;margin-top:4px}`;
document.head.insertAdjacentHTML("beforeend", `<style>${css}</style>`);
document.body.insertAdjacentHTML("beforeend", `
  <button class="chat-burbuja" id="chatAbrir">💬 Contáctanos<span class="punto oculto" id="chatPunto"></span></button>
  <div class="chat-caja oculto" id="chatCaja">
    <div class="chat-top"><div><b>${esc(T.nombre)}</b><span id="chatEstado"></span></div>
      <button id="chatCerrar" aria-label="Cerrar">✕</button></div>
    <div class="chat-msgs" id="chatMsgs"></div>
    <div class="chat-opc" id="chatOpc">${BOTONES.map(([t, q]) => `<button data-q="${esc(q)}">${t}</button>`).join("")}</div>
    <form class="chat-form" id="chatForm"><input id="chatTexto" maxlength="500" placeholder="Escribe tu mensaje..." autocomplete="off"><button>➤</button></form>
  </div>`);

const $ = (id) => document.getElementById(id);

// Texto guardado → HTML seguro (con **negrita**, saltos y [Mi cuenta])
const formato = (t) => esc(t)
  .replace(/\*\*(.+?)\*\*/g, "<b>$1</b>")
  .replace(/\n/g, "<br>")
  .replace(/\[Mi cuenta\]/g, `<a href="mi-cuenta.html">Mi cuenta</a>`);

function pintarEstado() {
  $("chatEstado").textContent = aceptado
    ? "🙋 Hablando con una persona"
    : escalado
      ? "⏳ Esperando que una persona acepte tu solicitud"
      : enHorario()
        ? "🤖 Asistente · si no puedo ayudarte, te paso con una persona"
        : `🌙 Fuera de horario (${textoHorario}) · asistente automático`;
  // Mientras espera que lo acepten, no puede escribir
  const esperando = escalado && !aceptado;
  $("chatTexto").disabled = esperando;
  $("chatTexto").placeholder = esperando ? "⏳ Esperando que te acepten..." : aceptado ? "Escríbele a la persona..." : "Escribe tu mensaje...";
  $("chatOpc").classList.toggle("oculto", escalado);
}

// ---------- Conversación ----------
// 1) El asistente atiende. La conversación vive solo en el navegador del cliente.
// 2) Si NO puede resolver (en horario), manda una SOLICITUD a tu pestaña Chats.
// 3) El cliente solo te puede escribir cuando TÚ aceptas la solicitud.
let uid = null, chatRef = null, nombreCliente = "", registrado = false;
let escalado = false, aceptado = false, historial = [], mensajes = [], quitar = null, quitarDoc = null;

async function miNombre(u) {
  if (u.isAnonymous) return "";
  try { const d = await getDoc(doc(db, "clientes", u.uid)); return d.exists() ? (d.data().nombre || "") : ""; } catch { return ""; }
}

function suscribir() {
  if (quitar || !chatRef) return;
  quitar = onSnapshot(query(collection(chatRef, "mensajes"), orderBy("fecha")), (snap) => {
    mensajes = snap.docs.map((d) => d.data({ serverTimestamps: "estimate" }));
    pintarMensajes();
  }, () => {});
}
const nota = (texto) => { historial.push({ de: "bot", texto, fecha: new Date() }); pintarMensajes(); };

if (configurado) onAuthStateChanged(auth, async (u) => {
  if (quitar) { quitar(); quitar = null; }
  if (quitarDoc) { quitarDoc(); quitarDoc = null; }
  chatRef = null; mensajes = []; escalado = false; aceptado = false;
  if (!u) { pintarEstado(); return; }
  uid = u.uid; registrado = !u.isAnonymous;
  nombreCliente = await miNombre(u);
  chatRef = doc(db, "chats", uid);
  let primera = true;
  quitarDoc = onSnapshot(chatRef, (d) => {
    existeDoc = d.exists();
    const datos = existeDoc ? d.data() : {};
    const antesEsc = escalado, antesAcep = aceptado;
    escalado = !!datos.escalado;
    aceptado = escalado && !!datos.aceptado;
    if (aceptado) suscribir();
    if (!primera) {
      if (!antesAcep && aceptado) nota("✅ Una persona aceptó tu solicitud. Ya puedes escribirle aquí. 🙋");
      if (antesEsc && !escalado) {
        if (quitar) { quitar(); quitar = null; }
        mensajes = [];
        if (datos.aviso) { nota(datos.aviso); pedirDatos("contacto", "Solicitud de chat no atendida"); }
        else nota("✅ Conversación terminada. Si necesitas algo más, escríbeme aquí. 🙂");
      }
    }
    primera = false;
    const nuevo = !!datos.noLeidoCliente;
    $("chatPunto").classList.toggle("oculto", !nuevo || !$("chatCaja").classList.contains("oculto"));
    if (nuevo && !$("chatCaja").classList.contains("oculto")) marcarLeido();
    pintarEstado();
    pintarMensajes();
  }, () => {});
});

let existeDoc = false;
function marcarLeido() { if (chatRef && existeDoc) setDoc(chatRef, { noLeidoCliente: false }, { merge: true }).catch(() => {}); }

// Guarda un mensaje: en el navegador, o en la base de datos si ya hablas con una persona
async function decir(de, texto) {
  if (!aceptado) { historial.push({ de, texto, fecha: new Date() }); pintarMensajes(); return; }
  await addDoc(collection(chatRef, "mensajes"), { de, texto: texto.slice(0, 1000), fecha: serverTimestamp() });
  await setDoc(chatRef, { nombre: nombreCliente || "Visitante", registrado, actualizado: serverTimestamp(), ultimo: texto.slice(0, 120),
    ...(de === "cliente" ? { noLeidoAdmin: true } : {}) }, { merge: true });
}

// Mandar SOLICITUD para hablar con una persona (tú la aceptas o rechazas en el admin)
async function escalar() {
  if (escalado || !configurado) return;
  if (!auth.currentUser) await signInAnonymously(auth);
  for (let i = 0; i < 100 && !chatRef; i++) await esperar(50);
  if (!chatRef) throw new Error("sin conexión");
  // resumen de lo que habló con el asistente, para que tengas el contexto
  const resumen = historial.filter((m) => m.de !== "bot" || historial.indexOf(m) > historial.length - 6)
    .slice(-12).map((m) => (m.de === "cliente" ? "Cliente: " : "Asistente: ") + m.texto.replace(/\*\*/g, "")).join("\n").slice(-1500);
  await setDoc(chatRef, { nombre: nombreCliente || "Visitante", registrado, escalado: true, noLeidoAdmin: true, noLeidoCliente: false,
    actualizado: serverTimestamp(), resumen, aviso: "",
    ultimo: (historial.filter((m) => m.de === "cliente").pop() || { texto: "" }).texto.slice(0, 120) }, { merge: true });
  escalado = true;
  pintarEstado();
  pintarMensajes();
}

const bienvenida = () => `¡Hola${nombreCliente ? " " + nombreCliente.split(" ")[0] : ""}! 👋 Soy el asistente de **${T.nombre}**.\n` +
  (enHorario() ? `Pregúntame lo que quieras. Si no puedo resolverlo, te paso con una persona. 🙂` : `Ahora estamos fuera de horario (${textoHorario}), pero yo te ayudo. 🤖`);

function pintarMensajes() {
  const caja = $("chatMsgs");
  const formularios = [...caja.querySelectorAll(".chat-datos")].map((f) => f.closest(".chat-m"));
  const lista = [...historial, ...(aceptado ? mensajes : [])];
  caja.innerHTML = `<div class="chat-m chat-bot">${formato(bienvenida())}</div>` + lista.map((m) => {
    const f = m.fecha?.toDate ? m.fecha.toDate() : m.fecha instanceof Date ? m.fecha : null;
    const hora = f ? f.toLocaleTimeString("es-DO", { hour: "numeric", minute: "2-digit" }) : "";
    const quien = m.de === "tienda" ? `<small>🙋 ${esc(T.nombre)} · ${hora}</small>` : m.de === "bot" ? `<small>🤖 Asistente · ${hora}</small>` : `<small>${hora}</small>`;
    return `<div class="chat-m chat-${m.de === "cliente" ? "cliente" : m.de === "tienda" ? "tienda" : "bot"}">${formato(m.texto)}${quien}</div>`;
  }).join("") + (escalado && !aceptado ? `<div class="chat-m chat-bot">⏳ <b>Solicitud enviada.</b> Cuando una persona la acepte, te aviso aquí y le podrás escribir.</div>` : "");
  formularios.forEach((f) => caja.appendChild(f));   // mantener formularios abiertos
  caja.scrollTop = caja.scrollHeight;
}

// ---------- Responder ----------
const esperar = (ms) => new Promise((ok) => setTimeout(ok, ms));

async function responder(pregunta, consulta = pregunta) {
  if (escalado && !aceptado) return;            // esperando que lo acepten
  try { await decir("cliente", pregunta); }
  catch (e) { console.error(e); local(`No se pudo enviar 😕. Revisa tu internet.`); return; }
  if (aceptado) return;                         // ya habla con una persona: el asistente no interrumpe

  const r = entender(consulta);
  await esperar(400);

  if (!r || ["encargo", "precio"].includes(r.id)) {
    const encontrados = await buscarProductos(consulta);
    if (encontrados.length) {
      await decir("bot", `Encontré esto en la tienda 👇\n` + encontrados.map((p) => `• ${p.nombre} — **${dinero(p.precio)}**`).join("\n") + `\nBúscalo arriba para agregarlo al carrito 🛒`);
      return;
    }
  }
  const necesitaPersona = !r || r.avisar;
  if (r && !(r.id === "humano" && enHorario())) await decir("bot", r.texto());

  if (!necesitaPersona) return;                 // el asistente lo resolvió ✅
  if (enHorario()) {
    if (!r) await decir("bot", `Esa no me la sé 😅.`);
    await decir("bot", `Le envié una **solicitud** a una persona para que te atienda 🙋. Cuando la acepte, podrás escribirle aquí mismo.`);
    try { await escalar(); } catch (e) { console.error(e); local("No se pudo conectar 😕. Intenta otra vez."); }
  } else if (!r || r.pedirDatos) {
    if (!r) await decir("bot", `Esa no me la sé todavía 😅. Ahora estamos fuera de horario (${textoHorario}).\nDéjame tu **nombre** y tu **número** y te contactamos.`);
    pedirDatos(r ? r.pedirDatos : "pregunta", pregunta);
  }
}

// Otras páginas pueden abrir el chat con una pregunta ya escrita
window.chatPreguntar = (texto) => { abrir(); responder(texto); };

// Mensaje solo en pantalla (no se guarda)
function local(html) {
  $("chatMsgs").insertAdjacentHTML("beforeend", `<div class="chat-m chat-bot">${html}</div>`);
  $("chatMsgs").scrollTop = $("chatMsgs").scrollHeight;
}

// ---------- Pedir nombre y número (va a "Reportes y errores") ----------
let nForm = 0;
async function pedirDatos(tipo, pregunta = "") {
  const id = "cd" + (++nForm);
  let tel = "";
  if (registrado) { try { const d = await getDoc(doc(db, "clientes", uid)); tel = d.exists() ? d.data().telefono || "" : ""; } catch {} }
  local(`<form class="chat-datos" id="${id}">
      <input name="nombre" maxlength="70" placeholder="Tu nombre" value="${esc(nombreCliente)}" required>
      <input name="telefono" maxlength="20" inputmode="tel" placeholder="Tu número (ej: 809-555-1234)" value="${esc(tel)}" required>
      <button>Enviar</button>
    </form>`);
  $(id).addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = e.target;
    const nombre = f.nombre.value.trim(), telefono = f.telefono.value.trim();
    if (!nombre || telefono.replace(/\D/g, "").length < 10) { local("Escribe tu nombre y un número válido 🙏"); return; }
    f.querySelector("button").disabled = true;
    try {
      await addDoc(collection(db, "consultas"), {
        tipo, nombre, telefono,
        pregunta: String(pregunta).slice(0, 500),
        pagina: location.pathname.split("/").pop() || "tienda",
        estado: "pendiente",
        fecha: serverTimestamp()
      });
      if (!nombreCliente) { nombreCliente = nombre; if (chatRef) setDoc(chatRef, { nombre }, { merge: true }).catch(() => {}); }
      f.closest(".chat-m").innerHTML = `✅ Listo, <b>${esc(nombre.split(" ")[0])}</b>. Te contactamos al <b>${esc(telefono)}</b> pronto.`;
    } catch (err) {
      console.error(err);
      f.querySelector("button").disabled = false;
      local("No se pudo enviar 😕. Intenta otra vez en un momento.");
    }
  });
}

// ---------- Eventos ----------
function abrir() {
  $("chatCaja").classList.remove("oculto");
  $("chatPunto").classList.add("oculto");
  pintarEstado();
  pintarMensajes();
  marcarLeido();
  setTimeout(() => $("chatTexto").focus(), 50);
}
window.abrirChat = abrir;   // otras páginas pueden abrir el chat con este botón
$("chatAbrir").onclick = () => $("chatCaja").classList.contains("oculto") ? abrir() : $("chatCaja").classList.add("oculto");
$("chatCerrar").onclick = () => $("chatCaja").classList.add("oculto");
$("chatOpc").addEventListener("click", (e) => { const q = e.target.dataset.q; if (q) responder(e.target.textContent.replace(/^\S+\s/, ""), q); });
$("chatForm").addEventListener("submit", (e) => {
  e.preventDefault();
  const t = $("chatTexto").value.trim();
  if (!t) return;
  $("chatTexto").value = "";
  responder(t);
});
document.addEventListener("click", (e) => { if (e.target.closest("[data-abrir-chat]")) { e.preventDefault(); abrir(); } });
setInterval(pintarEstado, 60000);
