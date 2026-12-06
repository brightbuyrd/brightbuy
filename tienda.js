import { db, auth, configurado, esc, dinero, FOTO_VACIA, linkPaypal } from "./firebase.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { getDoc, doc } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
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

// ---------- Cuenta del cliente ----------
let usuario = null;
if (configurado) onAuthStateChanged(auth, async (u) => {
  if (u && u.isAnonymous) u = null;   // visitante del chat, no tiene cuenta
  usuario = u;
  $("btnCuenta").textContent = u ? "👤 Mis pedidos" : "👤 Entrar";
  $("avisoCuenta").classList.toggle("oculto", !!u);
  if (!u) return;
  // ¿Hay mensajes nuevos de la tienda en sus pedidos?
  try {
    const snap = await getDocs(query(collection(db, "pedidos"), where("uid", "==", u.uid)));
    const visto = (id) => { try { return Number(localStorage.getItem("visto_" + id) || 0); } catch { return 0; } };
    const nuevos = snap.docs.filter((d) => (d.data().mensajes || []).some((m) => m.de === "tienda" && m.fecha > visto(d.id))).length;
    if (nuevos) $("btnCuenta").textContent = `📩 Mis pedidos (${nuevos})`;
  } catch {}
  try {
    const d = await getDoc(doc(db, "clientes", u.uid));
    if (d.exists()) {
      const f = $("form");
      if (!f.cliente.value) f.cliente.value = d.data().nombre || "";
      if (!f.telefono.value) f.telefono.value = d.data().telefono || "";
    }
  } catch {}
});

async function cargar() {
  if (!configurado) {
    $("grid").innerHTML = `<p class="vacio">Falta poner los datos de Firebase en <b>config.js</b>.</p>`;
    return;
  }
  try {
    const snap = await getDocs(query(collection(db, "productos"), where("activo", "==", true)));
    productos = snap.docs.map((d) => ({ id: d.id, ...d.data() }))
      .sort((a, b) => (b.creado?.seconds || 0) - (a.creado?.seconds || 0));
    pintar();
  } catch (e) {
    console.error(e);
    $("grid").innerHTML = `<p class="vacio">No se pudieron cargar los productos.</p>`;
  }
}

function pintar() {
  const t = $("buscar").value.trim().toLowerCase();
  const lista = productos.filter((p) => !t || (p.nombre || "").toLowerCase().includes(t));
  if (!lista.length) {
    $("grid").innerHTML = `<p class="vacio">${productos.length ? "No hay resultados." : "Pronto tendremos productos aquí."}</p>`;
    return;
  }
  $("grid").innerHTML = lista.map((p) => `
    <div class="card">
      <img src="${esc(p.imagen || FOTO_VACIA)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.src='${FOTO_VACIA}'">
      <div class="info">
        <h3>${esc(p.nombre)}</h3>
        <div class="precio">${dinero(p.precio)}</div>
        <button class="btn" data-add="${esc(p.id)}">Agregar 🛒</button>
      </div>
    </div>`).join("");
}

function agregar(id) {
  const p = productos.find((x) => x.id === id);
  if (!p) return;
  const ya = carrito.find((x) => x.id === id);
  if (ya) ya.cant++;
  else carrito.push({ id: p.id, nombre: p.nombre, precio: Number(p.precio) || 0, imagen: p.imagen || "", cant: 1 });
  guardar(); pintarCarrito();
  $("btnCarrito").animate([{ transform: "scale(1.2)" }, { transform: "scale(1)" }], 250);
}

function pintarCarrito() {
  $("cuenta").textContent = carrito.reduce((s, i) => s + i.cant, 0);
  $("total").textContent = dinero(carrito.reduce((s, i) => s + i.precio * i.cant, 0));
  $("lista").innerHTML = carrito.length ? carrito.map((i, n) => `
    <div class="item">
      <img src="${esc(i.imagen || FOTO_VACIA)}" alt="" referrerpolicy="no-referrer" onerror="this.src='${FOTO_VACIA}'">
      <div class="n">${esc(i.nombre)}<br><b>${dinero(i.precio)}</b></div>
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
  const total = carrito.reduce((s, i) => s + i.precio * i.cant, 0);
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
$("grid").addEventListener("click", (e) => { const id = e.target.dataset.add; if (id) agregar(id); });
$("btnCarrito").onclick = () => $("panel").classList.remove("oculto");
$("cerrar").onclick = () => $("panel").classList.add("oculto");
$("panel").addEventListener("click", (e) => { if (e.target.id === "panel") $("panel").classList.add("oculto"); });
$("lista").addEventListener("click", (e) => {
  const mas = e.target.dataset.mas, menos = e.target.dataset.menos;
  if (mas !== undefined) carrito[mas].cant++;
  if (menos !== undefined) { carrito[menos].cant--; if (carrito[menos].cant <= 0) carrito.splice(menos, 1); }
  guardar(); pintarCarrito();
});
document.querySelectorAll('input[name="zona"]').forEach((r) =>
  r.addEventListener("change", () => $("fuera").classList.toggle("oculto", $("form").zona.value !== "fuera")));
$("cerrarListo").onclick = () => $("listo").classList.add("oculto");
$("waListo").addEventListener("click", () => $("listo").classList.add("oculto"));

$("form").addEventListener("submit", async (e) => {
  e.preventDefault();
  $("error").textContent = "";
  const f = new FormData($("form"));
  const cliente = String(f.get("cliente") || "").trim();
  const telefono = String(f.get("telefono") || "").trim();
  const fuera = f.get("zona") === "fuera";
  const lugar = fuera ? String(f.get("lugar") || "").trim() : tienda.zonaEntrega;

  if (telefono.replace(/\D/g, "").length < 10) { $("error").textContent = "Escribe un número de teléfono válido."; return; }
  if (fuera && !lugar) { $("error").textContent = "Dinos en qué pueblo o sector estás."; return; }

  const pago = metodo();
  const notaCliente = String(f.get("nota") || "").trim();
  const pedido = {
    cliente, telefono,
    zona: fuera ? "fuera" : "dentro",
    lugar,
    entrega: fuera ? String(f.get("entrega")) : "domicilio",
    nota: (({ toke: "📱 Paga por Toke. ", paypal: "💳 Paga por PayPal. " }[pago] || "🏦 Paga por transferencia. ") + notaCliente).slice(0, 300),
    items: carrito.map((i) => ({ id: i.id, nombre: i.nombre, precio: i.precio, cant: i.cant })),
    total: carrito.reduce((s, i) => s + i.precio * i.cant, 0),
    estado: "nuevo",
    fecha: serverTimestamp()
  };
  if (usuario) pedido.uid = usuario.uid;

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
    carrito = []; guardar(); $("form").reset(); metodoInicial(); pintarCarrito(); $("fuera").classList.add("oculto");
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
