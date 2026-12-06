// =====================================================
//  ASISTENTE AUTOMÁTICO (Contáctanos)
//  Responde preguntas comunes. Si no sabe, le pide nombre y número
//  al cliente y lo guarda en el admin (pestaña "Reportes y errores").
//  Para cambiar respuestas, edita la lista RESPUESTAS de abajo.
// =====================================================
import { db, auth, configurado, esc, dinero } from "./firebase.js";
import { tienda } from "./config.js";
import { collection, getDocs, getDoc, doc, query, where, addDoc, serverTimestamp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

const T = tienda;
const zona = T.zonaEntrega;
const pagos = [T.tokeQr && "📱 <b>Toke</b> (sin comisión)", T.paypalMe && "💳 <b>PayPal</b>", "🏦 <b>Transferencia</b>"].filter(Boolean);

// Cada respuesta: palabras que la activan + lo que contesta
const RESPUESTAS = [
  { id: "saludo", claves: ["hola", "buenas", "buenos dias", "buenas tardes", "buenas noches", "saludos", "klk", "hey", "que tal"],
    texto: () => `¡Hola! 👋 Soy el asistente de <b>${esc(T.nombre)}</b>. ¿En qué te ayudo?` },

  { id: "tiempo", claves: ["cuanto tarda", "cuando llega", "dias", "demora", "tiempo", "rapido", "cuanto dura", "llega"],
    texto: () => `Los pedidos tardan más o menos <b>${esc(T.diasEntrega)}</b> en llegar. 📦<br>Puedes ver por dónde va tu pedido en <a href="mi-cuenta.html">Mi cuenta</a>.` },

  { id: "zona", claves: ["envio", "envian", "llevan", "delivery", "domicilio", "entregan", "buena vista", "constanza", "la vega", "santiago", "manabao", "afuera", "fuera", "donde entregan", "zona", "recoger", "buscar"],
    texto: () => `🏠 En <b>${esc(zona)}</b> te lo llevamos a tu casa.<br>🚚 Si estás <b>fuera de ${esc(zona)}</b> (Buena Vista, La Vega, etc.) puedes <b>pasar a buscarlo</b> aquí o pagar un <b>envío aparte</b>. Te decimos el costo por WhatsApp.` },

  { id: "pago", claves: ["pagar", "pago", "toke", "paypal", "transferencia", "tarjeta", "deposito", "metodo", "como pago", "formas de pago"],
    texto: () => `Puedes pagar con:<br>${pagos.join("<br>")}<br><br>Lo escoges en el carrito antes de enviar el pedido. ⚠️ Compramos tu producto <b>después</b> de confirmar el pago.` },

  { id: "efectivo", claves: ["efectivo", "contra entrega", "cuando llegue", "al recibir", "pago al recibir"],
    texto: () => `Como traemos el producto <b>por encargo</b>, necesitamos el pago antes de pedirlo. 🙏 Puedes pagar con ${pagos.map((p) => p.replace(/<[^>]+>/g, "")).join(", ")}.` },

  { id: "pedido", claves: ["mi pedido", "donde esta", "seguimiento", "rastreo", "estado", "ya llego", "rastrear", "tracking", "pedido"],
    texto: () => auth?.currentUser
      ? `Mira todos tus pedidos y su estado aquí 👉 <a href="mi-cuenta.html">Mis pedidos</a> 📦`
      : `Si hiciste el pedido con tu cuenta, míralo en 👉 <a href="mi-cuenta.html">Mi cuenta</a>.<br>Si no, usa el link de seguimiento que te salió al pedir.` },

  { id: "cancelar", claves: ["cancelar", "cancelo", "ya no lo quiero", "anular", "arrepenti"],
    texto: () => `Puedes cancelar tu pedido tú mismo en 👉 <a href="mi-cuenta.html">Mi cuenta</a> mientras diga <b>"Recibido"</b>.<br>Si ya lo pagaste o ya lo compramos, dime "tengo un problema" y te contactamos.` },

  { id: "devolucion", claves: ["devolver", "devolucion", "garantia", "danado", "roto", "malo", "no funciona", "defecto", "reembolso", "cambio", "problema", "error", "falla", "queja", "reportar"],
    texto: () => `Lamento eso 😔. Déjame tus datos y te contactamos para resolverlo. 🤝`, pedirDatos: "problema" },

  { id: "encargo", claves: ["encargo", "pueden traer", "me traen", "otro producto", "no esta", "amazon", "temu", "shein", "aliexpress", "link", "consiguen", "tienen"],
    texto: () => `¿Buscas algo que no está en la tienda? 🔎 Déjame tus datos y te contactamos con el precio. Si tienes el link del producto, pégalo aquí en el chat antes.`, pedirDatos: "encargo" },

  { id: "seguro", claves: ["seguro", "confiable", "estafa", "real", "confio", "fraude", "es verdad", "legit"],
    texto: () => `Sí, es seguro ✅. Te escribimos por WhatsApp para confirmar cada pedido, puedes ver el estado en <a href="mi-cuenta.html">Mi cuenta</a>, y en ${esc(zona)} te lo entregamos en persona.` },

  { id: "cuenta", claves: ["cuenta", "registrar", "registro", "contrasena", "clave", "iniciar sesion", "entrar", "login"],
    texto: () => `Crea tu cuenta o entra en 👉 <a href="mi-cuenta.html">Mi cuenta</a>. Si olvidaste la contraseña, ahí mismo toca <b>"¿Olvidaste tu contraseña?"</b>.` },

  { id: "precio", claves: ["precio", "cuanto cuesta", "cuanto vale", "barato", "descuento", "oferta", "rebaja"],
    texto: () => `Los precios están en cada producto de la tienda. 🏷️ Ya incluyen traerlo hasta ${esc(zona)}. Si quieres el precio de algo que no está, pregúntame "pueden traer...".` },

  { id: "humano", claves: ["persona", "humano", "hablar con alguien", "whatsapp", "llamar", "numero", "telefono", "contacto", "dueno", "asesor"],
    texto: () => `¡Claro! Déjame tus datos y te contactamos lo antes posible. 📞`, pedirDatos: "contacto" },

  { id: "gracias", claves: ["gracias", "ok", "okey", "perfecto", "listo", "dale", "bendiciones", "chao", "adios"],
    texto: () => `¡A la orden! 😊 Si necesitas algo más, aquí estoy.` }
];

const BOTONES = [
  ["⏱️ ¿Cuánto tarda?", "cuanto tarda"],
  ["🚚 Envíos", "envio"],
  ["💳 Formas de pago", "pago"],
  ["📦 Mi pedido", "mi pedido"],
  ["⚠️ Reportar problema", "problema"],
  ["📞 Que me contacten", "persona"]
];

// ---------- Lógica ----------
const limpiar = (s) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9ñ ]/g, " ").replace(/\s+/g, " ").trim();

function entender(texto) {
  const t = " " + limpiar(texto) + " ";
  let mejor = null, puntos = 0;
  for (const r of RESPUESTAS) {
    let p = 0;
    for (const c of r.claves) {
      const hay = c.includes(" ") ? t.includes(" " + c)          // frase
        : c.length >= 4 ? t.includes(" " + c)                      // palabra (también plurales: envio → envios)
        : t.includes(" " + c + " ");                               // palabra corta exacta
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
.chat-burbuja{position:fixed;right:18px;bottom:18px;z-index:50;background:var(--verde);color:#fff;border:0;border-radius:30px;padding:13px 18px;font-weight:700;box-shadow:0 6px 20px rgba(0,0,0,.2)}
.chat-caja{position:fixed;right:18px;bottom:80px;z-index:50;width:min(370px,calc(100vw - 24px));height:min(540px,calc(100vh - 110px));background:#fff;border-radius:16px;box-shadow:0 10px 40px rgba(0,0,0,.25);display:flex;flex-direction:column;overflow:hidden}
.chat-top{background:var(--verde);color:#fff;padding:12px 14px;display:flex;justify-content:space-between;align-items:center}
.chat-top b{display:block}.chat-top span{font-size:.78rem;opacity:.9}
.chat-top button{background:none;border:0;color:#fff;font-size:1.2rem}
.chat-msgs{flex:1;overflow-y:auto;padding:12px;background:#f5f6f8;display:flex;flex-direction:column;gap:8px}
.chat-m{max-width:85%;padding:9px 12px;border-radius:14px;font-size:.9rem;line-height:1.35}
.chat-bot{background:#fff;border:1px solid var(--borde);align-self:flex-start;border-bottom-left-radius:4px}
.chat-yo{background:var(--verde);color:#fff;align-self:flex-end;border-bottom-right-radius:4px}
.chat-bot a{color:#0b7a44;font-weight:600}
.chat-opc{display:flex;flex-wrap:wrap;gap:6px;padding:8px 12px;border-top:1px solid var(--borde)}
.chat-opc button{background:#fff;border:1px solid var(--borde);border-radius:20px;padding:6px 10px;font-size:.8rem}
.chat-form{display:flex;gap:6px;padding:10px;border-top:1px solid var(--borde)}
.chat-form input{margin:0}.chat-form button{background:var(--verde);color:#fff;border:0;border-radius:10px;padding:0 14px}
.chat-prod{display:flex;gap:8px;align-items:center;margin-top:6px}
.chat-prod img{width:40px;height:40px;object-fit:contain;border:1px solid var(--borde);border-radius:6px;background:#fff}
.chat-datos input{margin:4px 0;padding:8px 10px;font-size:.88rem}
.chat-datos button{background:var(--verde);color:#fff;border:0;border-radius:10px;padding:8px 12px;width:100%;margin-top:4px}`;
document.head.insertAdjacentHTML("beforeend", `<style>${css}</style>`);
document.body.insertAdjacentHTML("beforeend", `
  <button class="chat-burbuja" id="chatAbrir">💬 Contáctanos</button>
  <div class="chat-caja oculto" id="chatCaja">
    <div class="chat-top"><div><b>${esc(T.nombre)}</b><span>Asistente automático · responde al instante</span></div>
      <button id="chatCerrar" aria-label="Cerrar">✕</button></div>
    <div class="chat-msgs" id="chatMsgs"></div>
    <div class="chat-opc" id="chatOpc">${BOTONES.map(([t, q]) => `<button data-q="${esc(q)}">${t}</button>`).join("")}</div>
    <form class="chat-form" id="chatForm"><input id="chatTexto" maxlength="200" placeholder="Escribe tu pregunta..." autocomplete="off"><button>➤</button></form>
  </div>`);

const $ = (id) => document.getElementById(id);
let empezado = false;

function decir(html, quien = "bot") {
  $("chatMsgs").insertAdjacentHTML("beforeend", `<div class="chat-m chat-${quien}">${html}</div>`);
  $("chatMsgs").scrollTop = $("chatMsgs").scrollHeight;
}

async function responder(pregunta, consulta = pregunta) {
  decir(esc(pregunta), "yo");
  conversacion.push(pregunta);
  const r = entender(consulta);
  await new Promise((ok) => setTimeout(ok, 350));
  // Si pregunta por algo que podría estar en la tienda, buscar primero
  if (!r || ["encargo", "precio"].includes(r.id)) {
    const encontrados = await buscarProductos(consulta);
    if (encontrados.length) { mostrarProductos(encontrados); return; }
  }
  if (r) {
    decir(r.texto());
    if (r.pedirDatos) pedirDatos(r.pedirDatos);
    return;
  }
  decir(`Esa no me la sé todavía 😅. Déjame tu <b>nombre</b> y tu <b>número</b> y te contactamos con la respuesta. 📞`);
  pedirDatos("pregunta", pregunta);
}

// ---------- Pedir nombre y número y guardarlo en el admin ----------
const conversacion = [];   // lo que el cliente ha escrito (para que tú veas el contexto)
let nForm = 0;

async function misDatos() {
  try {
    const u = auth?.currentUser;
    if (!u) return {};
    const d = await getDoc(doc(db, "clientes", u.uid));
    return d.exists() ? d.data() : {};
  } catch { return {}; }
}

async function pedirDatos(tipo, pregunta = "") {
  const id = "cd" + (++nForm);
  const yo = await misDatos();
  decir(`<form class="chat-datos" id="${id}">
      <input name="nombre" maxlength="70" placeholder="Tu nombre" value="${esc(yo.nombre || "")}" required>
      <input name="telefono" maxlength="20" inputmode="tel" placeholder="Tu número (ej: 809-555-1234)" value="${esc(yo.telefono || "")}" required>
      <button>Enviar</button>
    </form>`);
  $(id).addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = e.target;
    const nombre = f.nombre.value.trim(), telefono = f.telefono.value.trim();
    if (!nombre || telefono.replace(/\D/g, "").length < 10) { decir("Escribe tu nombre y un número válido 🙏"); return; }
    f.querySelector("button").disabled = true;
    try {
      await addDoc(collection(db, "consultas"), {
        tipo, nombre, telefono,
        pregunta: (pregunta || conversacion.slice(-3).join(" · ")).slice(0, 500),
        pagina: location.pathname.split("/").pop() || "tienda",
        estado: "pendiente",
        fecha: serverTimestamp()
      });
      f.outerHTML = `<span>✅ Listo, <b>${esc(nombre.split(" ")[0])}</b>. Te vamos a contactar al <b>${esc(telefono)}</b> pronto.</span>`;
    } catch (err) {
      console.error(err);
      f.querySelector("button").disabled = false;
      decir("No se pudo enviar 😕. Intenta otra vez en un momento.");
    }
  });
}

function mostrarProductos(lista) {
  decir(`Encontré esto en la tienda 👇` + lista.map((p) => `
    <div class="chat-prod"><img src="${esc(p.imagen || "")}" referrerpolicy="no-referrer" alt=""><div>${esc(p.nombre)}<br><b>${dinero(p.precio)}</b></div></div>`).join("") +
    `<br><span style="font-size:.8rem">Búscalo arriba en la tienda para agregarlo al carrito 🛒</span>`);
}

$("chatAbrir").onclick = () => {
  $("chatCaja").classList.toggle("oculto");
  if (!empezado) { empezado = true; decir(`¡Hola! 👋 Soy el asistente de <b>${esc(T.nombre)}</b>.<br>Pregúntame lo que quieras o toca una opción 👇`); }
  setTimeout(() => $("chatTexto").focus(), 50);
};
$("chatCerrar").onclick = () => $("chatCaja").classList.add("oculto");
$("chatOpc").addEventListener("click", (e) => { const q = e.target.dataset.q; if (q) responder(e.target.textContent.replace(/^\S+\s/, ""), q); });
$("chatForm").addEventListener("submit", (e) => {
  e.preventDefault();
  const t = $("chatTexto").value.trim();
  if (!t) return;
  $("chatTexto").value = "";
  responder(t);
});
