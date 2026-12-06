import { db, configurado, esc, dinero, FOTO_VACIA, linkPaypal } from "./firebase.js";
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
}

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

$("form").addEventListener("submit", async (e) => {
  e.preventDefault();
  $("error").textContent = "";
  const f = new FormData($("form"));
  const cliente = String(f.get("cliente") || "").trim();
  const telefono = String(f.get("telefono") || "").trim();
  const fuera = f.get("zona") === "fuera";
  const lugar = fuera ? String(f.get("lugar") || "").trim() : tienda.zonaEntrega;

  if (telefono.replace(/\D/g, "").length < 10) { $("error").textContent = "Escribe un número de WhatsApp válido."; return; }
  if (fuera && !lugar) { $("error").textContent = "Dinos en qué pueblo o sector estás."; return; }

  const pedido = {
    cliente, telefono,
    zona: fuera ? "fuera" : "dentro",
    lugar,
    entrega: fuera ? String(f.get("entrega")) : "domicilio",
    nota: String(f.get("nota") || "").trim(),
    items: carrito.map((i) => ({ id: i.id, nombre: i.nombre, precio: i.precio, cant: i.cant })),
    total: carrito.reduce((s, i) => s + i.precio * i.cant, 0),
    estado: "nuevo",
    fecha: serverTimestamp()
  };

  $("enviar").disabled = true; $("enviar").textContent = "Enviando...";
  try {
    const ref = await addDoc(collection(db, "pedidos"), pedido);
    const segui = new URL("seguimiento.html?id=" + ref.id, location.href).href;
    $("linkSegui").href = segui;
    const pp = linkPaypal(pedido.total);
    $("pagoPaypal").classList.toggle("oculto", !pp);
    if (pp) {
      $("btnPaypal").href = pp.url;
      $("montoPaypal").textContent = "US$ " + pp.usd.toFixed(2);
      $("notaPaypal").textContent =
        `Incluye ${tienda.comisionPaypal ?? 6}% de comisión de PayPal. Si prefieres pagar por transferencia en pesos (${dinero(pedido.total)}), te lo decimos por WhatsApp.`;
    }
    carrito = []; guardar(); pintarCarrito(); $("form").reset(); $("fuera").classList.add("oculto");
    $("panel").classList.add("oculto");
    $("waListo").href = `https://wa.me/${tienda.whatsapp}?text=` +
      encodeURIComponent(`Hola, acabo de hacer un pedido en ${tienda.nombre} a nombre de ${cliente}.\nSeguimiento: ${segui}`);
    $("listo").classList.remove("oculto");
  } catch (err) {
    console.error(err);
    $("error").textContent = "No se pudo enviar. Intenta de nuevo.";
  }
  $("enviar").disabled = false; $("enviar").textContent = "Enviar pedido";
});

pintarCarrito();
cargar();
