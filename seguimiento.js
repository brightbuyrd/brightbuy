import { db, configurado, esc } from "./firebase.js";
import { tienda } from "./config.js";
import { doc, getDoc } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

const $ = (id) => document.getElementById(id);
document.title = "Seguimiento - " + tienda.nombre;
$("nombreTienda").textContent = tienda.nombre;

const id = new URLSearchParams(location.search).get("id") || "";

const PASOS = [
  ["nuevo", "Pedido recibido"],
  ["confirmado", "Pago confirmado"],
  ["comprado", "Comprado, viene en camino"],
  ["llego", `Llegó a ${tienda.zonaEntrega}`],
  ["entregado", "Entregado"]
];

function pintar(s) {
  if (s.estado === "cancelado") {
    $("caja").innerHTML = `<h2>❌ Pedido cancelado</h2><p class="chico">Si crees que es un error, escríbenos.</p>`;
    return;
  }
  const n = Math.max(0, PASOS.findIndex(([k]) => k === s.estado));
  const fecha = s.actualizado?.toDate ? s.actualizado.toDate().toLocaleString("es-DO", { dateStyle: "medium", timeStyle: "short" }) : "";
  $("caja").innerHTML = `
    <h2>Pedido ${esc(id.slice(0, 6).toUpperCase())}</h2>
    ${s.productos ? `<p class="chico">${esc(s.productos)}</p>` : ""}
    <ol class="pasos">
      ${PASOS.map(([, t], i) => `<li class="${i <= n ? "hecho" : ""} ${i === n ? "actual" : ""}">
        <span class="bola">${i <= n ? "✓" : i + 1}</span><span>${t}</span></li>`).join("")}
    </ol>
    ${s.rastreo ? `<p>Número de rastreo: <b>${esc(s.rastreo)}</b><br>
      <a class="btn" style="display:inline-block;margin-top:8px;text-decoration:none" target="_blank" rel="noopener"
         href="https://t.17track.net/es#nums=${encodeURIComponent(s.rastreo)}">📍 Ver dónde va el paquete</a></p>` : ""}
    ${(s.mensajes || []).length ? `<h3 style="margin:14px 0 6px">📩 Mensajes</h3><div class="hilo">${s.mensajes.map((x) => `
      <div class="msg msg-${x.de === "cliente" ? "cliente" : "tienda"}">${esc(x.texto)}
        <small>${x.de === "cliente" ? "Tú" : esc(tienda.nombre)} · ${new Date(x.fecha).toLocaleString("es-DO", { dateStyle: "short", timeStyle: "short" })}</small></div>`).join("")}</div>
      <p class="chico">Para responder, entra a <a href="mi-cuenta.html">Mi cuenta</a>.</p>` : ""}
    ${fecha ? `<p class="chico">Actualizado: ${esc(fecha)}</p>` : ""}`;
}

async function cargar() {
  if (!configurado) { $("caja").innerHTML = `<p>Falta configurar la tienda.</p>`; return; }
  if (!id) { $("caja").innerHTML = `<p>Este link no tiene código de pedido.</p>`; return; }
  try {
    const d = await getDoc(doc(db, "seguimiento", id));
    pintar(d.exists() ? d.data() : { estado: "nuevo" });
  } catch (e) {
    console.error(e);
    $("caja").innerHTML = `<p>No se pudo cargar. Intenta más tarde.</p>`;
  }
}
cargar();
