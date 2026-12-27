import { db, auth, configurado, esc, dinero, telWa, FOTO_VACIA, linkPaypal } from "./firebase.js";
import { tienda } from "./config.js";
import { textoDireccion } from "./direcciones.js";
import { precargar, src, achicar, subir, esPropia } from "./fotos.js";
import { collection, getDocs, getDoc, doc, query, orderBy, updateDoc, deleteDoc, writeBatch, serverTimestamp, setDoc, addDoc, onSnapshot, increment }
  from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { signInWithEmailAndPassword, onAuthStateChanged, signOut }
  from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";

const $ = (id) => document.getElementById(id);
$("nombreTienda").textContent = tienda.nombre;

const ESTADOS = {
  nuevo: "🟡 Nuevo",
  confirmado: "🔵 Confirmado (ya pagó)",
  comprado: "🟣 Ya lo compré",
  llego: "🩵 Ya llegó",
  entregado: "✅ Entregado",
  cancelado: "❌ Cancelado"
};

let productos = [];   // lo que ven los clientes
let privado = {};     // link original y costo (solo tú lo ves)
let pedidos = [];

// ---------- LOGIN ----------
if (!configurado) {
  $("login").innerHTML = `<p>Falta poner los datos de Firebase en <b>config.js</b>.</p>`;
} else {
  onAuthStateChanged(auth, (u) => {
    if (u && u.isAnonymous) u = null;
    $("login").classList.toggle("oculto", !!u);
    $("app").classList.toggle("oculto", !u);
    $("salir").classList.toggle("oculto", !u);
    if (u) cargarTodo();
  });
}

$("formLogin").addEventListener("submit", async (e) => {
  e.preventDefault();
  $("errLogin").textContent = "";
  try { await signInWithEmailAndPassword(auth, $("correo").value.trim(), $("clave").value); }
  catch { $("errLogin").textContent = "Correo o contraseña incorrectos."; }
});
$("salir").onclick = () => signOut(auth);

// ---------- PESTAÑAS ----------
document.querySelectorAll(".tab[data-tab]").forEach((b) => b.onclick = () => {
  document.querySelectorAll(".tab[data-tab]").forEach((x) => x.classList.toggle("activa", x === b));
  $("tab-pedidos").classList.toggle("oculto", b.dataset.tab !== "pedidos");
  $("tab-productos").classList.toggle("oculto", b.dataset.tab !== "productos");
  $("tab-reportes").classList.toggle("oculto", b.dataset.tab !== "reportes");
  $("tab-chats").classList.toggle("oculto", b.dataset.tab !== "chats");
  $("tab-resenas").classList.toggle("oculto", b.dataset.tab !== "resenas");
});

async function cargarTodo() {
  llenarDesdeMagico();
  try {
    await cargarProductos();
    await cargarPedidos();
    escucharChats();
    cargarResenasAdmin().catch((e) => { console.error(e); $("listaResenas").innerHTML = `<p class="chico">No se pudieron cargar. ¿Pegaste las reglas nuevas?</p>`; });
    cargarReportes().catch((e) => {
      console.error(e);
      $("reportes").innerHTML = `<p class="chico">No se pudieron cargar. ¿Pegaste las reglas nuevas en Firebase?</p>`;
    });
  } catch (e) {
    console.error(e);
    if (e.code === "permission-denied") {
      await signOut(auth);
      $("errLogin").textContent = "Esta cuenta no es de administrador.";
    }
  }
}

// =====================================================
//  PRODUCTOS
// =====================================================
async function cargarProductos() {
  const [a, b] = await Promise.all([
    getDocs(collection(db, "productos")),
    getDocs(collection(db, "productos_privado"))
  ]);
  productos = a.docs.map((d) => ({ id: d.id, ...d.data() }))
    .sort((x, y) => (y.creado?.seconds || 0) - (x.creado?.seconds || 0));
  privado = {};
  b.docs.forEach((d) => privado[d.id] = d.data());
  // los productos viejos no tenían la tienda visible: se la ponemos (para mínimos y envíos)
  const sinOrigen = productos.filter((p) => !p.origen && privado[p.id]?.origen);
  if (sinOrigen.length) {
    const lote = writeBatch(db);
    sinOrigen.forEach((p) => { p.origen = privado[p.id].origen; lote.update(doc(db, "productos", p.id), { origen: p.origen }); });
    lote.commit().catch(console.warn);
  }
  cargarReglas();
  pintarProductos();
}

function pintarProductos() {
  precargar(productos.map((p) => p.imagen)).then((n) => { if (n) pintarProductos(); });
  $("numProd").textContent = productos.length;
  $("productos").innerHTML = productos.length ? productos.map((p) => {
    const pr = privado[p.id] || {};
    const gan = (Number(p.precio) || 0) - (Number(pr.costo) || 0);
    return `
    <div class="prod-admin ${p.activo ? "" : "apagado"}">
      <img src="${esc(src(p.imagen))}" alt="" referrerpolicy="no-referrer" onerror="this.src='${FOTO_VACIA}'">
      <div class="n">
        ${esc(p.nombre)} ${p.tipo === "propio" ? `<span class="etq" style="background:#eef6ff">⚡ Propio · ${Number(p.stock) > 0 ? "quedan " + p.stock : "<b style='color:var(--rojo)'>agotado</b>"}</span>` : ""}<br>
        <span class="chico">Costo ${dinero(pr.costo)} · ${esc(pr.origen || "")} · 📷 ${(p.imagenes || [p.imagen].filter(Boolean)).length}${(p.opciones || []).length ? ` · 🎨 ${p.opciones.length}` : ""}</span>
        <span class="ganancia ${gan < 0 ? "mala" : ""}"> · Ganas ${dinero(gan)}</span>
      </div>
      <input type="number" min="0" value="${Number(p.precio) || 0}" data-precio="${esc(p.id)}" title="Precio de venta">
      ${pr.link ? `<a class="btn-sec" href="${esc(pr.link)}" target="_blank" rel="noopener">Link</a>` : ""}
      <button class="btn-sec" data-editar="${esc(p.id)}">✏️ Editar</button>
      <button class="btn-sec" data-toggle="${esc(p.id)}">${p.activo ? "Ocultar" : "Mostrar"}</button>
      <button class="btn-rojo" data-borrar="${esc(p.id)}">Borrar</button>
    </div>`;
  }).join("") : `<p class="chico">Todavía no tienes productos. Pega un link arriba.</p>`;
}

$("productos").addEventListener("change", async (e) => {
  const id = e.target.dataset.precio;
  if (!id) return;
  const precio = Math.max(0, Number(e.target.value) || 0);
  await updateDoc(doc(db, "productos", id), { precio });
  productos.find((p) => p.id === id).precio = precio;
  pintarProductos();
});

$("productos").addEventListener("click", async (e) => {
  const t = e.target.dataset;
  if (t.editar) {
    const p = productos.find((x) => x.id === t.editar), pr = privado[t.editar] || {};
    abrirFormulario({
      id: p.id, link: pr.link || "", nombre: p.nombre, precio: p.precio, costo: pr.costo,
      fotos: p.imagenes?.length ? p.imagenes : [p.imagen].filter(Boolean),
      opciones: p.opciones || [], descripcion: p.descripcion || "",
      propio: p.tipo === "propio", stock: p.stock
    });
    $("msgTraer").textContent = "";
    return;
  }
  if (t.toggle) {
    const p = productos.find((x) => x.id === t.toggle);
    p.activo = !p.activo;
    await updateDoc(doc(db, "productos", p.id), { activo: p.activo });
    pintarProductos();
  }
  if (t.borrar) {
    if (!confirm("¿Borrar este producto?")) return;
    const b = writeBatch(db);
    b.delete(doc(db, "productos", t.borrar));
    b.delete(doc(db, "productos_privado", t.borrar));
    await b.commit();
    productos = productos.filter((x) => x.id !== t.borrar);
    pintarProductos();
  }
});

// ----- Traer datos desde el link -----
const origenDe = (url) => {
  const h = (() => { try { return new URL(url).hostname.toLowerCase(); } catch { return ""; } })();
  for (const n of ["amazon", "temu", "shein", "aliexpress", "walmart", "ebay"]) if (h.includes(n)) return n[0].toUpperCase() + n.slice(1);
  return h.replace(/^www\./, "") || "Otra";
};

const limpiarTitulo = (t) => String(t || "")
  .replace(/^Amazon\.com\s*:\s*/i, "")
  .replace(/\s*[:|\-–]\s*(Amazon\.com.*|Temu.*|SHEIN.*|AliExpress.*)$/i, "")
  .trim();

$("traer").onclick = async () => {
  const url = $("link").value.trim();
  if (!/^https?:\/\//i.test(url)) { $("msgTraer").textContent = "Pega un link que empiece con https://"; return; }
  $("msgTraer").textContent = "Buscando datos del producto...";
  $("traer").disabled = true;
  let nombre = "", imagen = "", desc = "";
  try {
    const r = await fetch("https://api.microlink.io/?url=" + encodeURIComponent(url));
    const j = await r.json();
    if (j.status === "success") {
      nombre = limpiarTitulo(j.data?.title);
      imagen = j.data?.image?.url || "";
      desc = j.data?.description || "";
    }
  } catch (err) { console.warn(err); }

  const malo = !nombre || nombre.length < 8 || /robot|captcha|sign in|amazon\.com$/i.test(nombre);
  if (malo) nombre = "";
  $("msgTraer").textContent = malo || !imagen
    ? "⚠️ La tienda no dejó sacar todos los datos. Escribe el nombre tú, y para la foto: abre el producto, mantén presionada la foto > 'Copiar dirección de imagen' y pégala en 'Agregar otra foto'. Mejor usa el botón mágico ⭐"
    : "✅ Listo. Revisa el nombre y pon tus precios.";

  abrirFormulario({ nombre: nombre.slice(0, 120), fotos: imagen ? [imagen] : [], descripcion: desc.slice(0, 500) });
  $("traer").disabled = false;
};

// ----- Botón mágico (marcador) -----
// Esta función corre DENTRO de la página del producto (Amazon, Temu, Shein...).
// Saca nombre, varias fotos, colores y precio, y abre tu admin con todo.
function extraerProducto(base) {
  const m = (n) => { const e = document.querySelector('meta[property="' + n + '"],meta[name="' + n + '"]'); return e ? e.content : ""; };
  const txt = (sel) => { const e = document.querySelector(sel); return e ? (e.innerText || e.textContent || "").trim() : ""; };
  const titulo = (txt("#productTitle") || m("og:title") || document.title || "").trim();
  const fotos = [];
  const vistas = [];
  // Saca el link de una imagen (también las que cargan tarde: data-src, srcset)
  const urlDe = (x) => {
    let u = x.currentSrc || x.getAttribute("data-src") || x.getAttribute("data-original") || x.getAttribute("data-lazy-src") || x.src || "";
    const ss = x.getAttribute("srcset") || x.getAttribute("data-srcset");
    if (ss) {
      const partes = ss.split(",").map((p) => p.trim().split(/\s+/)).filter((p) => p[0]);
      partes.sort((a, b) => parseFloat(b[1] || 0) - parseFloat(a[1] || 0));
      if (partes[0]) u = partes[0][0];
    }
    if (u.startsWith("//")) u = location.protocol + u;
    return u;
  };
  // Pasar miniaturas a tamaño grande (Temu, Shein, AliExpress)
  const grande = (u) => {
    if (/kwcdn\.com/.test(u)) u = u.split("?")[0];
    u = u.replace(/_thumbnail_\d+x\d*/i, "");
    u = u.replace(/(\.(jpe?g|png|webp))_\d+x\d+[^/]*$/i, "$1");
    return u;
  };
  // Fotos de reseñas, comentarios y recomendados: NO
  const esDeResena = (x) => !!x.closest('[id*="review" i], [class*="review" i], [id*="cm_cr" i], [class*="comment" i], [id*="comment" i], [class*="recommend" i], [id*="similar" i], [class*="similar" i], [data-hook*="review"]');
  const foto = (u) => {
    if (!u) return;
    u = grande(u);
    if (!/^https?:/.test(u) || /sprite|pixel|transparent|play-icon|\.gif|\.svg|logo|icon|avatar|banner/i.test(u)) return;
    const clave = u.split("?")[0].replace(/\._[^/]+_(?=\.\w+$)/, "");   // misma foto en otro tamaño = repetida
    if (!vistas.includes(clave) && fotos.length < 10) { vistas.push(clave); fotos.push(u); }
  };
  // Amazon: la lista completa de fotos viene escondida en la página ("colorImages")
  const li = document.querySelector("#landingImage, #imgBlkFront");
  if (li) {
    for (const sc of document.scripts) {
      const t = sc.textContent || "";
      if (!t.includes("colorImages")) continue;
      const parte = t.slice(t.indexOf("colorImages"), t.indexOf("colorImages") + 20000);
      const ini = parte.indexOf("'initial'") >= 0 ? parte.indexOf("'initial'") : parte.indexOf('"initial"');
      const trozo = parte.slice(ini, parte.indexOf("]", ini) + 1);
      (trozo.match(/"(hiRes|large)":"(https:[^"]+)"/g) || []).forEach((x) => {
        const u = x.split('":"')[1].slice(0, -1);
        if (!/"hiRes":"null/.test(x)) foto(u);
      });
      break;
    }
    try {
      const dyn = JSON.parse(li.getAttribute("data-a-dynamic-image") || "{}");
      const k = Object.keys(dyn).sort((a, b) => dyn[b][0] * dyn[b][1] - dyn[a][0] * dyn[a][1])[0];
      foto(li.getAttribute("data-old-hires") || k || li.src);
    } catch (e) { foto(li.src); }
    document.querySelectorAll("#altImages li img, #imageBlock_feature_div li img").forEach((x) => {
      if (x.closest(".videoThumbnail, .videoBlockIngress, [class*='video']") || esDeResena(x)) return;
      foto(x.src.replace(/\._[^/]+_\.(jpg|jpeg|png|webp)$/i, "._AC_SL1200_.$1"));
    });
  }
  // Otras tiendas: la foto del producto es la más grande ARRIBA de la página;
  // las demás fotos son las de su misma galería (no los banners ni recomendados)
  foto(m("og:image"));
  if (!li) {
    const arriba = [...document.images]
      .map((x) => ({ x, r: x.getBoundingClientRect() }))
      .filter((o) => o.r.width >= 200 && o.r.height >= 200 && o.r.top + window.scrollY < 1400 && o.r.left < window.innerWidth * 0.75 && !esDeResena(o.x));
    arriba.sort((a, b) => b.r.width * b.r.height - a.r.width * a.r.height);
    const principal = arriba[0] && arriba[0].x;
    if (principal) {
      foto(urlDe(principal));
      let c = principal.parentElement, galeria = null;
      for (let i = 0; i < 8 && c && c !== document.body; i++, c = c.parentElement) {
        const n = c.querySelectorAll("img").length;
        if (n > 40) break;               // ya es media página: parar
        if (n >= 3) galeria = c;         // contenedor con varias fotos = galería
        if (n >= 5) break;
      }
      if (galeria) galeria.querySelectorAll("img").forEach((x) => { if (!esDeResena(x)) foto(urlDe(x)); });
    }
  }
  // Colores / opciones
  const colores = [];
  const color = (c) => {
    c = (c || "").replace(/^(haz clic para seleccionar|click to select|selecciona|select)\s*/i, "").replace(/\s+/g, " ").trim();
    if (c && c.length <= 30 && !/^\d+$/.test(c) && !colores.includes(c) && colores.length < 15) colores.push(c);
  };
  document.querySelectorAll("#variation_color_name li img, [id^='inline-twister-row-color'] img, #tp-inline-twister-dim-values-container img").forEach((x) => color(x.alt));
  document.querySelectorAll("#variation_color_name li[title]").forEach((x) => color(x.title));
  if (!colores.length) document.querySelectorAll("[class*='color'] [aria-label], [class*='Color'] [aria-label], [class*='sku'] [aria-label]").forEach((x) => color(x.getAttribute("aria-label")));
  // Precio en dólares (si se puede)
  let usd = txt("#corePrice_feature_div .a-offscreen, #corePriceDisplay_desktop_feature_div .a-offscreen, .a-price .a-offscreen") || m("product:price:amount") || "";
  usd = (String(usd).replace(/,/g, "").match(/\d+(\.\d+)?/) || [""])[0];
  const q = (v) => encodeURIComponent(v);
  window.open(base + "?n=" + q(titulo.slice(0, 200)) + "&fotos=" + q(JSON.stringify(fotos)) + "&colores=" + q(JSON.stringify(colores)) + "&usd=" + q(usd) + "&link=" + q(location.href), "_blank");
}
{
  const base = new URL("admin.html", location.href).href;
  $("magico").href = "javascript:" + encodeURIComponent(`(${extraerProducto.toString()})(${JSON.stringify(base)})`);
  $("magico").addEventListener("click", (e) => {
    e.preventDefault();
    $("msgTraer").textContent = "👆 No lo toques aquí: arrástralo a tu barra de marcadores.";
  });
}

// ----- Formulario de producto (nuevo o editar) -----
let fotos = [];
let editandoId = null;

function pintarGaleria() {
  $("galeria").innerHTML = fotos.length ? fotos.map((u, i) => `
    <div class="ft ${i === 0 ? "principal" : ""}">
      <img src="${esc(src(u))}" referrerpolicy="no-referrer" alt="" onerror="this.style.opacity=.3">
      <button type="button" class="p" data-principal="${i}" title="Foto principal">${i === 0 ? "⭐" : "☆"}</button>
      <button type="button" class="q" data-quitar="${i}" title="Quitar">✕</button>
    </div>`).join("") : `<span class="chico">Sin fotos todavía.</span>`;
}
$("galeria").addEventListener("click", (e) => {
  if (e.target.tagName === "IMG") { verFoto([...$("galeria").querySelectorAll("img")].indexOf(e.target)); return; }
  const p = e.target.dataset.principal, q = e.target.dataset.quitar;
  if (p !== undefined) { const [f] = fotos.splice(Number(p), 1); fotos.unshift(f); }
  if (q !== undefined) fotos.splice(Number(q), 1);
  pintarGaleria();
});
// ----- Ver foto en pantalla completa -----
document.body.insertAdjacentHTML("beforeend", `
  <div class="visor oculto" id="visor">
    <button class="cerrar" id="visorCerrar" title="Cerrar (Esc)">✕</button>
    <button class="flecha ant" id="visorAnt" title="Anterior (←)">‹</button>
    <img id="visorImg" alt="" referrerpolicy="no-referrer">
    <button class="flecha sig" id="visorSig" title="Siguiente (→)">›</button>
    <div class="abajo">
      <span id="visorNum"></span>
      <button id="visorPrincipal">⭐ Hacer principal</button>
      <button class="quitar" id="visorQuitar">✕ Quitar esta foto</button>
    </div>
  </div>`);
let visorI = 0;
function verFoto(i) {
  if (!fotos.length) { $("visor").classList.add("oculto"); return; }
  visorI = (i + fotos.length) % fotos.length;
  $("visorImg").src = src(fotos[visorI]);
  $("visorNum").textContent = `${visorI + 1} de ${fotos.length}`;
  $("visorPrincipal").classList.toggle("oculto", visorI === 0);
  $("visor").classList.remove("oculto");
}
const cerrarVisor = () => $("visor").classList.add("oculto");
$("visorCerrar").onclick = cerrarVisor;
$("visorAnt").onclick = () => verFoto(visorI - 1);
$("visorSig").onclick = () => verFoto(visorI + 1);
$("visor").addEventListener("click", (e) => { if (e.target.id === "visor") cerrarVisor(); });
$("visorPrincipal").onclick = () => { const [f] = fotos.splice(visorI, 1); fotos.unshift(f); pintarGaleria(); verFoto(0); };
$("visorQuitar").onclick = () => { fotos.splice(visorI, 1); pintarGaleria(); fotos.length ? verFoto(Math.min(visorI, fotos.length - 1)) : cerrarVisor(); };
document.addEventListener("keydown", (e) => {
  if ($("visor").classList.contains("oculto")) return;
  if (e.key === "Escape") cerrarVisor();
  if (e.key === "ArrowLeft") verFoto(visorI - 1);
  if (e.key === "ArrowRight") verFoto(visorI + 1);
  if (e.key === "Delete") $("visorQuitar").click();
});

$("agregarFoto").onclick = () => {
  const u = $("pImagen").value.trim();
  if (!/^https?:\/\//i.test(u)) { $("msgTraer").textContent = "Pega el link de una imagen (empieza con https://)."; return; }
  if (!fotos.includes(u)) fotos.push(u);
  $("pImagen").value = "";
  pintarGaleria();
};

let esProductoPropio = false;
function abrirFormulario(d = {}) {
  editandoId = d.id || null;
  esProductoPropio = !!d.propio;
  $("cajaStock").classList.toggle("oculto", !esProductoPropio);
  $("calcBox").classList.toggle("oculto", esProductoPropio);
  $("txtCosto").textContent = esProductoPropio ? "Te costó a ti (para saber tu ganancia)" : "Te cuesta (con envío y casillero)";
  $("pStock").value = d.stock ?? "";
  $("msgFotos").textContent = "";
  $("tituloForm").textContent = (editandoId ? "✏️ Editar producto" : "Nuevo producto") + (esProductoPropio ? " propio ⚡" : "");
  $("guardar").textContent = editandoId ? "Guardar cambios" : "Guardar producto";
  if (d.link !== undefined) $("link").value = d.link;
  $("pNombre").value = d.nombre || "";
  fotos = [...(d.fotos || [])];
  pintarGaleria();
  $("pOpciones").value = (d.opciones || []).join(", ");
  $("pDesc").value = d.descripcion || "";
  $("pCosto").value = d.costo ?? ""; $("pPrecio").value = d.precio ?? "";
  $("cUsd").value = d.usd || ""; $("cLibras").value = 1;
  $("cResultado").textContent = "Pon el precio en dólares y te calculo todo.";
  if (d.usd) calcular(); else calcGanancia();
  precargar(fotos).then(pintarGaleria);
  $("nuevo").classList.remove("oculto");
  $("nuevo").scrollIntoView({ behavior: "smooth", block: "start" });
}

$("nuevoPropio").onclick = () => { $("link").value = ""; $("msgTraer").textContent = ""; abrirFormulario({ propio: true }); };

$("subirFotos").addEventListener("change", async (e) => {
  const archivos = [...e.target.files].slice(0, 10 - fotos.length);
  $("msgFotos").textContent = archivos.length ? "⏳ Preparando fotos..." : "";
  for (const a of archivos) {
    try { fotos.push(await achicar(a)); pintarGaleria(); }
    catch (err) { console.error(err); $("msgFotos").textContent = `No se pudo leer "${a.name}".`; }
  }
  $("msgFotos").textContent = archivos.length ? `✅ ${archivos.length} foto(s) lista(s). Se suben al guardar.` : "";
  e.target.value = "";
});

// Si llegó desde el botón mágico, llenar el formulario solo
function llenarDesdeMagico() {
  const q = new URLSearchParams(location.search);
  if (!q.get("link")) return;
  const json = (k) => { try { return JSON.parse(q.get(k) || "[]"); } catch { return []; } };
  // compatibilidad con el botón viejo (?img=)
  const lista = q.get("img") ? [q.get("img")] : json("fotos");
  document.querySelector('.tab[data-tab="productos"]').click();
  abrirFormulario({
    link: q.get("link"),
    nombre: limpiarTitulo(q.get("n")).slice(0, 120),
    fotos: lista,
    opciones: json("colores"),
    usd: q.get("usd") || ""
  });
  $("msgTraer").textContent = `✅ Traje ${lista.length} foto(s)` + (json("colores").length ? ` y ${json("colores").length} color(es)` : "") +
    `. Quita las fotos que no sirvan, revisa el nombre y los precios.` + (q.get("img") ? " (Actualiza tu botón mágico para traer más fotos.)" : "");
  history.replaceState(null, "", location.pathname);
}

const calcGanancia = () => {
  const c = Number($("pCosto").value) || 0, p = Number($("pPrecio").value) || 0;
  if (!p) { $("pGanancia").textContent = "—"; return; }
  const g = p - c;
  $("pGanancia").textContent = `${dinero(g)}${c ? ` (${Math.round((g / c) * 100)}%)` : ""}`;
  $("pGanancia").classList.toggle("mala", g < 0);
};
// ----- Calculadora (dólar, libras, casillero) -----
const leer = (k, def) => { try { const v = localStorage.getItem(k); return v === null ? def : Number(v); } catch { return def; } };
const grabar = (k, v) => { try { localStorage.setItem(k, v); } catch {} };
$("cTasa").value = leer("calc_tasa", tienda.tasaDolar ?? 63);
$("cLibra").value = leer("calc_libra", tienda.casilleroLibra ?? 183);
$("cMargen").value = leer("calc_margen", tienda.gananciaPct ?? 50);

function calcular() {
  const usd = Number($("cUsd").value) || 0;
  const lb = Math.max(1, Math.ceil(Number($("cLibras").value) || 1));
  const tasa = Number($("cTasa").value) || 0;
  const porLibra = Number($("cLibra").value) || 0;
  const margen = Number($("cMargen").value) || 0;
  grabar("calc_tasa", tasa); grabar("calc_libra", porLibra); grabar("calc_margen", margen);
  if (!usd) { $("cResultado").textContent = "Pon el precio en dólares y te calculo todo."; return; }
  const producto = usd * tasa;
  const casillero = lb * porLibra;
  const costo = Math.round(producto + casillero);
  const venta = Math.ceil((costo * (1 + margen / 100)) / 50) * 50; // redondeado a 50
  $("pCosto").value = costo;
  $("pPrecio").value = venta;
  $("cResultado").innerHTML =
    `Producto ${dinero(producto)} + casillero ${dinero(casillero)} = <b>te cuesta ${dinero(costo)}</b> → ` +
    `<b>vende a ${dinero(venta)}</b> (puedes cambiarlo abajo)`;
  calcGanancia();
}
["cUsd", "cLibras", "cTasa", "cLibra", "cMargen"].forEach((id) => $(id).addEventListener("input", calcular));
calcular();

$("pCosto").addEventListener("input", calcGanancia);
$("pPrecio").addEventListener("input", calcGanancia);
$("cancelarNuevo").onclick = () => { $("nuevo").classList.add("oculto"); $("link").value = ""; $("msgTraer").textContent = ""; editandoId = null; };

$("guardar").onclick = async () => {
  const nombre = $("pNombre").value.trim();
  const precio = Number($("pPrecio").value) || 0;
  if (!nombre || !precio) { $("msgTraer").textContent = "⚠️ Falta el nombre o el precio de venta."; return; }
  if (!fotos.length && $("pImagen").value.trim()) $("agregarFoto").click();
  $("guardar").disabled = true;
  try {
    const ref = editandoId ? doc(db, "productos", editandoId) : doc(collection(db, "productos"));
    const link = $("link").value.trim();
    const opciones = $("pOpciones").value.split(",").map((x) => x.trim()).filter(Boolean).slice(0, 20);
    // subir las fotos nuevas que vienen de tu computadora/celular
    for (let i = 0; i < fotos.length; i++) {
      if (fotos[i].startsWith("data:")) { $("msgFotos").textContent = `⏳ Subiendo foto ${i + 1}...`; fotos[i] = await subir(fotos[i]); }
    }
    $("msgFotos").textContent = "";
    const datos = {
      nombre, precio,
      imagen: fotos[0] || "",
      imagenes: fotos.slice(0, 10),
      opciones,
      descripcion: $("pDesc").value.trim(),
      tipo: esProductoPropio ? "propio" : "encargo",
      origen: esProductoPropio ? "Propio" : origenDe(link),
      ...(esProductoPropio ? { stock: Math.max(0, Math.floor(Number($("pStock").value) || 0)) } : {})
    };
    const b = writeBatch(db);
    if (editandoId) b.update(ref, datos);
    else b.set(ref, { ...datos, activo: true, creado: serverTimestamp() });
    b.set(doc(db, "productos_privado", ref.id), {
      link: esProductoPropio ? "" : link, costo: Number($("pCosto").value) || 0, origen: esProductoPropio ? "Propio" : origenDe(link)
    });
    await b.commit();
    $("nuevo").classList.add("oculto"); $("link").value = "";
    $("msgTraer").textContent = editandoId ? "✅ Cambios guardados." : "✅ Producto guardado. Ya sale en tu tienda.";
    editandoId = null;
    await cargarProductos();
  } catch (err) {
    console.error(err);
    $("msgTraer").textContent = "❌ No se pudo guardar. Revisa las reglas de Firebase.";
  }
  $("guardar").disabled = false;
};

// =====================================================
//  PEDIDOS
// =====================================================
async function cargarPedidos() {
  const snap = await getDocs(query(collection(db, "pedidos"), orderBy("fecha", "desc")));
  pedidos = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  pintarPedidos();
}

function textoEntrega(p) {
  if (p.entrega === "casillero") return `📦 Enviar directo a su casillero / dirección (${p.lugar})`;
  if (p.entrega === "domicilio") return `🏠 Domicilio en ${tienda.zonaEntrega}`;
  if (p.entrega === "envio") return `🚚 Quiere envío a ${p.lugar}`;
  return `🙋 Pasa a buscarlo (está en ${p.lugar})`;
}

function mensajeWa(p) {
  const items = (p.items || []).map((i) => `- ${i.cant} x ${i.nombre}${i.opcion ? " — " + i.opcion : ""} (${dinero(i.precio * i.cant)})`).join("\n");
  let entrega;
  if (p.entrega === "casillero") entrega = `Lo enviamos directo a tu dirección: ${p.direccion?.alias || p.lugar}.`;
  else if (p.entrega === "domicilio") entrega = `Te lo llevo a tu casa aquí en ${tienda.zonaEntrega}.`;
  else if (p.entrega === "envio") entrega = `Como estás en ${p.lugar}, fuera de ${tienda.zonaEntrega}, el envío se paga aparte. Te digo cuánto sale.`;
  else entrega = `Como estás en ${p.lugar}, fuera de ${tienda.zonaEntrega}, tendrías que pasar a buscarlo aquí en ${tienda.zonaEntrega}.`;
  return `Hola ${p.cliente} 👋, te escribo de ${tienda.nombre} por tu pedido:\n${items}\nTotal: ${dinero(p.total)}\n\n${entrega}\nTarda más o menos ${tienda.diasEntrega} en llegar.\n\n¿Confirmas que lo quieres? Para pedirlo necesito el pago:` +
    (tienda.tokeQr ? `\n• Toke: ${dinero(p.total)} (sin comisión, te paso el código QR)` : "") +
    `\n• Transferencia: ${dinero(p.total)}` +
    (linkPaypal(p.total) ? `\n• PayPal o tarjeta: US$ ${linkPaypal(p.total).usd.toFixed(2)} aquí 👉 ${linkPaypal(p.total).url}` : "");
}

// ----- Seguimiento (lo que ve el cliente) -----
const linkSeguimiento = (id) => new URL("seguimiento.html?id=" + id, location.href).href;

const ESTADO_TXT = {
  nuevo: "recibido", confirmado: "confirmado", comprado: "comprado y en camino",
  llego: `ya llegó a ${tienda.zonaEntrega}`, entregado: "entregado", cancelado: "cancelado"
};

function mensajeSeguimiento(p) {
  let t = `Hola ${p.cliente} 👋, tu pedido de ${tienda.nombre} está: *${ESTADO_TXT[p.estado] || p.estado}*.\n\nMíralo aquí cuando quieras:\n${linkSeguimiento(p.id)}`;
  if (p.estado === "llego") t += p.entrega === "domicilio" ? `\n\n¿A qué hora te lo llevo?` : `\n\nYa puedes pasar a buscarlo.`;
  return t;
}

async function guardarSeguimiento(p) {
  await setDoc(doc(db, "seguimiento", p.id), {
    mensajes: p.mensajes || [],
    estado: p.estado,
    rastreo: p.rastreo || "",
    productos: (p.items || []).map((i) => `${i.cant} x ${i.nombre}${i.opcion ? " (" + i.opcion + ")" : ""}`).join(", ").slice(0, 300),
    actualizado: serverTimestamp()
  });
}

// ----- Mensajes dentro de la página -----
const PLANTILLAS = {
  "Sin stock (cancelar)": "Lo sentimos 😔, tu pedido fue cancelado porque el producto no está disponible en este momento. Cuando llegue, nos comunicaremos contigo.",
  "Falta el pago": "Hola 👋, todavía no hemos recibido tu pago. Cuando lo hagas, avísanos por aquí para pedir tu producto.",
  "Pago recibido": "¡Recibimos tu pago! ✅ Ya estamos pidiendo tu producto. Te avisamos cuando venga en camino.",
  "En camino": "Tu pedido ya viene en camino 🚚. Te avisamos cuando llegue.",
  "Ya llegó": `¡Tu pedido llegó! 🎉 Pronto coordinamos la entrega.`,
  "Pasar a buscar": `¡Tu pedido llegó! 🎉 Ya puedes pasar a buscarlo en ${tienda.zonaEntrega}.`,
  "Entregado": "¡Gracias por tu compra! 💚 Esperamos que lo disfrutes. Si puedes, déjanos una reseña ⭐ aquí en Mi cuenta.",
  "Precio cambió": "Hola 👋, el precio del producto cambió en la tienda. Te explicamos aquí antes de seguir con tu pedido."
};
const ESTADO_DE_PLANTILLA = {
  "Sin stock (cancelar)": "cancelado", "Pago recibido": "confirmado", "En camino": "comprado",
  "Ya llegó": "llego", "Pasar a buscar": "llego", "Entregado": "entregado"
};
const ultimoEsCliente = (p) => (p.mensajes || []).length && p.mensajes[p.mensajes.length - 1].de === "cliente";

function hiloHtml(p) {
  const m = p.mensajes || [];
  if (!m.length) return "";
  return `<div class="hilo">${m.map((x) => `
    <div class="msg msg-${x.de === "cliente" ? "cliente" : "tienda"}">${esc(x.texto)}
      <small>${x.de === "cliente" ? esc(p.cliente) : "Tú"} · ${new Date(x.fecha).toLocaleString("es-DO", { dateStyle: "short", timeStyle: "short" })}</small></div>`).join("")}</div>`;
}

// ----- Inventario de productos propios -----
// Baja la cantidad cuando el pedido se confirma (o pasa a un estado más avanzado),
// y la devuelve si después se cancela.
async function ajustarStock(p) {
  const propios = (p.items || []).filter((i) => productos.find((x) => x.id === i.id)?.tipo === "propio");
  if (!propios.length) return;
  const avanzado = ["confirmado", "comprado", "llego", "entregado"].includes(p.estado);
  let signo = 0;
  if (avanzado && !p.stockDescontado) signo = -1;
  if (p.estado === "cancelado" && p.stockDescontado) signo = 1;
  if (!signo) return;
  const b = writeBatch(db);
  propios.forEach((i) => b.update(doc(db, "productos", i.id), { stock: increment(signo * i.cant) }));
  b.update(doc(db, "pedidos", p.id), { stockDescontado: signo < 0 });
  await b.commit();
  p.stockDescontado = signo < 0;
  propios.forEach((i) => { const x = productos.find((y) => y.id === i.id); x.stock = (Number(x.stock) || 0) + signo * i.cant; });
  pintarProductos();
}

async function enviarMensaje(p, texto, nuevoEstado) {
  const mensajes = [...(p.mensajes || []), { de: "tienda", texto: texto.slice(0, 500), fecha: Date.now() }];
  const cambios = { mensajes };
  if (nuevoEstado) cambios.estado = nuevoEstado;
  await updateDoc(doc(db, "pedidos", p.id), cambios);
  Object.assign(p, cambios);
  await guardarSeguimiento(p);
  await ajustarStock(p).catch(console.error);
  pintarPedidos();
}

function pintarPedidos() {
  const cuenta = (e) => pedidos.filter((p) => p.estado === e).length;
  const ganado = pedidos.filter((p) => p.estado === "entregado")
    .reduce((s, p) => s + (p.items || []).reduce((a, i) => a + (i.precio - (Number(privado[i.id]?.costo) || 0)) * i.cant, 0), 0);
  $("resumen").innerHTML = `
    <div>Nuevos<b>${cuenta("nuevo")}</b></div>
    <div>Por comprar<b>${cuenta("confirmado")}</b></div>
    <div>En camino<b>${cuenta("comprado")}</b></div>
    <div>Por entregar<b>${cuenta("llego")}</b></div>
    <div>Ganancia entregada<b>${dinero(ganado)}</b></div>`;

  const f = $("filtro").value;
  const lista = pedidos.filter((p) =>
    f === "todos" ? true : f === "activos" ? !["entregado", "cancelado"].includes(p.estado) : p.estado === f);

  $("pedidos").innerHTML = lista.length ? lista.map((p) => {
    const fecha = p.fecha?.toDate ? p.fecha.toDate().toLocaleString("es-DO", { dateStyle: "medium", timeStyle: "short" }) : "";
    const costo = (p.items || []).reduce((a, i) => a + (Number(privado[i.id]?.costo) || 0) * i.cant, 0);
    return `
    <div class="caja pedido ${esc(p.estado)}">
      <div class="cab">
        <div><b>${esc(p.cliente)}</b> · ${esc(p.telefono)} ${ultimoEsCliente(p) ? `<span class="nuevo-msg">💬 Te respondió</span>` : ""}<br><span class="chico">${esc(fecha)}</span></div>
        <select data-estado="${esc(p.id)}" style="max-width:230px">
          ${Object.entries(ESTADOS).map(([k, v]) => `<option value="${k}" ${p.estado === k ? "selected" : ""}>${v}</option>`).join("")}
        </select>
      </div>
      <span class="etq">${esc(textoEntrega(p))}</span>
      ${p.direccion ? `<div class="hilo" style="max-height:none;background:#eef6ff">
        <b style="font-size:.85rem">📦 Dirección de envío ${p.direccion.alias ? "· " + esc(p.direccion.alias) : ""}</b>
        <span style="white-space:pre-line;font-size:.9rem">${esc(textoDireccion(p.direccion))}</span>
        <div><button class="btn-sec" data-copiardir="${esc(p.id)}">📋 Copiar dirección</button></div>
      </div>` : ""}
      <ul>
        ${(p.items || []).map((i) => {
          const pr = privado[i.id];
          return `<li>${i.cant} x ${esc(i.nombre)}${i.opcion ? ` (🎨 ${esc(i.opcion)})` : ""} — ${dinero(i.precio * i.cant)}
            ${pr?.link ? ` · <a href="${esc(pr.link)}" target="_blank" rel="noopener">Comprar en ${esc(pr.origen)}</a>` : pr?.origen === "Propio" ? ` · <span class="etq" style="background:#eef6ff">⚡ De tu inventario</span>` : ""}</li>`;
        }).join("")}
      </ul>
      ${p.nota ? `<p class="chico">📝 ${esc(p.nota)}</p>` : ""}
      ${(p.envios || []).map((e) => `<div class="chico">🚚 Envío ${esc(e.tienda)}: ${dinero(e.monto)}</div>`).join("")}
      <p><b>Total: ${dinero(p.total)}</b> <span class="chico">· te cuesta ${dinero(costo)} ·</span>
        <span class="ganancia">ganas ${dinero(p.total - costo)}</span></p>
      ${hiloHtml(p, "tienda")}
      <div class="fila">
        <select data-plantilla="${esc(p.id)}" style="max-width:220px">
          <option value="">✉️ Mensajes rápidos...</option>
          ${Object.keys(PLANTILLAS).map((k) => `<option value="${esc(k)}">${esc(k)}</option>`).join("")}
        </select>
      </div>
      <div class="fila">
        <textarea data-msg="${esc(p.id)}" maxlength="500" placeholder="Escribe un mensaje para ${esc(p.cliente)}..." style="min-height:56px"></textarea>
      </div>
      <div class="fila" style="justify-content:flex-start">
        <button class="btn" style="flex:0 0 auto" data-enviarmsg="${esc(p.id)}">📩 Enviar mensaje</button>
        ${p.estado !== "cancelado" ? `<button class="btn-rojo" style="flex:0 0 auto" data-cancelarp="${esc(p.id)}">❌ Cancelar pedido</button>` : ""}
      </div>
      <div class="fila">
        <input data-rastreo="${esc(p.id)}" value="${esc(p.rastreo || "")}" placeholder="Número de rastreo (opcional)">
        <button class="btn-sec" data-guardarrastreo="${esc(p.id)}">Guardar rastreo</button>
      </div>
      <div class="fila" style="justify-content:flex-start">
        <button class="btn-rojo" style="flex:0 0 auto" data-borrarp="${esc(p.id)}">Borrar</button>
      </div>
    </div>`;
  }).join("") : `<p class="chico">No hay pedidos aquí.</p>`;
}

$("filtro").onchange = pintarPedidos;
$("recargar").onclick = cargarTodo;

$("pedidos").addEventListener("change", async (e) => {
  const id = e.target.dataset.estado;
  if (!id) return;
  const p = pedidos.find((x) => x.id === id);
  p.estado = e.target.value;
  await updateDoc(doc(db, "pedidos", id), { estado: p.estado });
  await guardarSeguimiento(p);
  await ajustarStock(p).catch(console.error);
  pintarPedidos();
});

$("pedidos").addEventListener("change", (e) => {
  const id = e.target.dataset.plantilla;
  if (!id || !e.target.value) return;
  const caja = document.querySelector(`[data-msg="${CSS.escape(id)}"]`);
  caja.value = PLANTILLAS[e.target.value];
  caja.dataset.plantilla = e.target.value;
  e.target.value = "";
});

$("pedidos").addEventListener("click", async (e) => {
  const idM = e.target.dataset.enviarmsg, idC = e.target.dataset.cancelarp, idD = e.target.dataset.copiardir;
  if (idD) {
    const p = pedidos.find((x) => x.id === idD);
    try { await navigator.clipboard.writeText(textoDireccion(p.direccion)); e.target.textContent = "✅ ¡Copiada! Pégala en la tienda"; }
    catch { prompt("Copia la dirección:", textoDireccion(p.direccion).replace(/\n/g, ", ")); }
    setTimeout(() => { e.target.textContent = "📋 Copiar dirección"; }, 2500);
    return;
  }
  if (idM) {
    const p = pedidos.find((x) => x.id === idM);
    const caja = document.querySelector(`[data-msg="${CSS.escape(idM)}"]`);
    const texto = caja.value.trim();
    if (!texto) { caja.focus(); return; }
    const sugerido = ESTADO_DE_PLANTILLA[caja.dataset.plantilla];
    const cambiar = sugerido && sugerido !== p.estado && confirm(`¿También cambiar el estado a "${ESTADOS[sugerido]}"?`);
    e.target.disabled = true; e.target.textContent = "Enviando...";
    try { await enviarMensaje(p, texto, cambiar ? sugerido : null); }
    catch (err) { console.error(err); e.target.disabled = false; e.target.textContent = "📩 Enviar mensaje"; alert("No se pudo enviar."); }
    return;
  }
  if (idC) {
    const p = pedidos.find((x) => x.id === idC);
    const caja = document.querySelector(`[data-msg="${CSS.escape(idC)}"]`);
    const texto = caja.value.trim() || PLANTILLAS["Sin stock (cancelar)"];
    if (!confirm(`¿Cancelar el pedido de ${p.cliente}?\n\nSe le enviará este mensaje:\n"${texto}"`)) return;
    e.target.disabled = true;
    try { await enviarMensaje(p, texto, "cancelado"); }
    catch (err) { console.error(err); e.target.disabled = false; alert("No se pudo cancelar."); }
    return;
  }
});

$("pedidos").addEventListener("click", async (e) => {
  const idR = e.target.dataset.guardarrastreo;
  if (idR) {
    const p = pedidos.find((x) => x.id === idR);
    p.rastreo = document.querySelector(`[data-rastreo="${CSS.escape(idR)}"]`).value.trim().slice(0, 60);
    await updateDoc(doc(db, "pedidos", idR), { rastreo: p.rastreo });
    await guardarSeguimiento(p);
    e.target.textContent = "✅ Guardado";
    setTimeout(pintarPedidos, 900);
    return;
  }
  const id = e.target.dataset.borrarp;
  if (!id || !confirm("¿Borrar este pedido para siempre?")) return;
  await deleteDoc(doc(db, "pedidos", id));
  await deleteDoc(doc(db, "seguimiento", id));
  pedidos = pedidos.filter((p) => p.id !== id);
  pintarPedidos();
});

// =====================================================
//  REPORTES Y ERRORES (lo que dejan los clientes en el chat)
// =====================================================
let reportes = [];
const TIPOS = {
  pregunta: "❓ Pregunta que el asistente no supo",
  problema: "⚠️ Problema / reclamo",
  encargo: "🔎 Quiere un producto que no está",
  contacto: "📞 Quiere que lo contactes"
};

async function cargarReportes() {
  const snap = await getDocs(query(collection(db, "consultas"), orderBy("fecha", "desc")));
  reportes = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  pintarReportes();
}

function pintarReportes() {
  const pend = reportes.filter((r) => r.estado !== "resuelto").length;
  $("numReportes").textContent = pend ? `(${pend})` : "";
  const f = $("filtroRep").value;
  const lista = reportes.filter((r) => f === "todos" ? true : f === "resuelto" ? r.estado === "resuelto" : r.estado !== "resuelto");
  $("reportes").innerHTML = lista.length ? lista.map((r) => {
    const fecha = r.fecha?.toDate ? r.fecha.toDate().toLocaleString("es-DO", { dateStyle: "medium", timeStyle: "short" }) : "";
    const msg = `Hola ${r.nombre} 👋, te escribo de ${tienda.nombre}. Vi tu mensaje en nuestra página` + (r.pregunta ? `: "${r.pregunta}"` : "") + `. ¿En qué te puedo ayudar?`;
    return `
    <div class="caja pedido ${r.estado === "resuelto" ? "entregado" : r.tipo === "problema" ? "cancelado" : "nuevo"}">
      <div class="cab">
        <div><b>${esc(r.nombre)}</b> · ${esc(r.telefono)}<br><span class="chico">${esc(fecha)}</span></div>
        <span class="etq">${esc(TIPOS[r.tipo] || r.tipo)}</span>
      </div>
      ${r.pregunta ? `<p>💬 "${esc(r.pregunta)}"</p>` : ""}
      <div class="fila" style="justify-content:flex-start">
        <a class="wa" style="flex:0 0 auto" target="_blank" rel="noopener"
           href="https://wa.me/${telWa(r.telefono)}?text=${encodeURIComponent(msg)}">💬 WhatsApp (último recurso)</a>
        <a class="btn-sec" style="flex:0 0 auto;text-decoration:none" href="tel:${esc(telWa(r.telefono))}">📞 Llamar</a>
        <button class="btn-sec" style="flex:0 0 auto" data-resolver="${esc(r.id)}">${r.estado === "resuelto" ? "↩️ Pendiente" : "✅ Resuelto"}</button>
        <button class="btn-rojo" style="flex:0 0 auto" data-borrarrep="${esc(r.id)}">Borrar</button>
      </div>
    </div>`;
  }).join("") : `<p class="chico">No hay nada aquí. 🎉</p>`;
}

$("filtroRep").onchange = pintarReportes;
$("recargarRep").onclick = () => cargarReportes();

$("reportes").addEventListener("click", async (e) => {
  const idR = e.target.dataset.resolver, idB = e.target.dataset.borrarrep;
  if (idR) {
    const r = reportes.find((x) => x.id === idR);
    r.estado = r.estado === "resuelto" ? "pendiente" : "resuelto";
    await updateDoc(doc(db, "consultas", idR), { estado: r.estado });
    pintarReportes();
  }
  if (idB && confirm("¿Borrar este reporte?")) {
    await deleteDoc(doc(db, "consultas", idB));
    reportes = reportes.filter((x) => x.id !== idB);
    pintarReportes();
  }
});

// =====================================================
//  CHATS EN VIVO
// =====================================================
let chats = [], chatActivo = null, quitarMsgs = null;
const Hr = tienda.horario || { abre: 8, cierra: 17 };
const h12 = (h) => `${h % 12 || 12}${h < 12 ? " am" : " pm"}`;
$("horarioAdmin").textContent = `🤖 El asistente atiende primero. Aquí solo llegan SOLICITUDES de las conversaciones que NO pudo resolver (el cliente solo te escribe si aceptas), en tu horario: ${h12(Hr.abre)} a ${h12(Hr.cierra)}, lunes a viernes. Fuera de horario, el asistente pide el número y te llega a "Reportes".`;
$("verCerrados").onchange = () => pintarChats();

function escucharChats() {
  onSnapshot(query(collection(db, "chats"), orderBy("actualizado", "desc")), (snap) => {
    chats = snap.docs.map((d) => ({ id: d.id, ...d.data({ serverTimestamps: "estimate" }) }));
    const sinLeer = chats.filter((c) => c.escalado && c.noLeidoAdmin).length;
    $("numChats").textContent = sinLeer ? `(${sinLeer})` : "";
    document.title = (sinLeer ? `(${sinLeer}) ` : "") + "Administrador";
    pintarChats();
  }, (e) => { console.error(e); $("chatsLista").innerHTML = `<p class="chico">No se pudieron cargar. ¿Pegaste las reglas nuevas?</p>`; });
}

function pintarChats() {
  const lista = chats.filter((c) => c.escalado || $("verCerrados").checked || c.id === chatActivo);
  $("chatsLista").innerHTML = lista.length ? lista.map((c) => {
    const f = c.actualizado?.toDate ? c.actualizado.toDate().toLocaleString("es-DO", { dateStyle: "short", timeStyle: "short" }) : "";
    return `<button class="chat-item ${c.id === chatActivo ? "activo" : ""}" data-chat="${esc(c.id)}">
      <b>${esc(c.nombre || "Visitante")}</b> ${c.escalado && !c.aceptado ? `<span class="nuevo-msg">🙋 solicitud</span>` : c.noLeidoAdmin ? `<span class="nuevo-msg">nuevo</span>` : ""}
      ${c.registrado ? "" : `<span class="chico"> · sin cuenta</span>`}${c.escalado ? "" : `<span class="chico"> · terminada</span>`}
      <div class="ult">${esc(c.ultimo || "")}</div><div class="chico">${esc(f)}</div></button>`;
  }).join("") : `<p class="chico">No hay conversaciones esperando por ti. 🙂 El asistente está resolviendo todo.</p>`;
}

$("chatsLista").addEventListener("click", (e) => {
  const b = e.target.closest("[data-chat]");
  if (b) abrirChat(b.dataset.chat);
});

async function abrirChat(id) {
  chatActivo = id;
  pintarChats();
  if (quitarMsgs) quitarMsgs();
  const c = chats.find((x) => x.id === id) || {};
  let tel = "";
  if (c.registrado) { try { const d = await getDoc(doc(db, "clientes", id)); tel = d.exists() ? d.data().telefono || "" : ""; } catch {} }
  $("chatConv").innerHTML = `
    <div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;align-items:center">
      <div><b>${esc(c.nombre || "Visitante")}</b> ${tel ? `<span class="chico">· ${esc(tel)}</span>` : ""}</div>
      <div class="fila" style="flex:0 0 auto">
        ${c.escalado && c.aceptado ? `<button class="btn-sec" id="terminarChat">✅ Terminar conversación</button>` : ""}
        <button class="btn-rojo" id="borrarChat">Borrar chat</button>
      </div>
    </div>
    ${c.resumen ? `<details ${c.aceptado ? "" : "open"} style="margin-top:8px"><summary class="chico"><b>🤖 Lo que habló con el asistente</b></summary>
      <div class="hilo" style="max-height:200px;white-space:pre-line;font-size:.85rem">${esc(c.resumen)}</div></details>` : ""}
    ${c.escalado && !c.aceptado ? `
    <div class="caja" style="background:#fff6d9;border-color:var(--amarillo);margin:8px 0">
      <b>🙋 ${esc(c.nombre || "Visitante")} quiere hablar contigo.</b>
      <p class="chico" style="margin:4px 0 8px">Solo te podrá escribir si aceptas.</p>
      <div class="fila" style="justify-content:flex-start">
        <button class="btn" style="flex:0 0 auto" id="aceptarChat">✅ Aceptar</button>
        <button class="btn-rojo" style="flex:0 0 auto" id="rechazarChat">❌ Rechazar</button>
      </div>
    </div>` : ""}
    <div class="hilo ${c.aceptado ? "" : "oculto"}" id="hiloChat"></div>
    <form id="formChat" class="fila ${c.aceptado ? "" : "oculto"}" style="margin-top:8px">
      <input id="textoChat" maxlength="1000" placeholder="Escribe tu respuesta..." autocomplete="off">
      <button class="btn">Enviar</button>
    </form>`;
  updateDoc(doc(db, "chats", id), { noLeidoAdmin: false }).catch(() => {});
  quitarMsgs = onSnapshot(query(collection(db, "chats", id, "mensajes"), orderBy("fecha")), (snap) => {
    const hilo = $("hiloChat");
    if (!hilo) return;
    hilo.innerHTML = snap.docs.map((d) => {
      const m = d.data({ serverTimestamps: "estimate" });
      const hora = m.fecha?.toDate ? m.fecha.toDate().toLocaleString("es-DO", { dateStyle: "short", timeStyle: "short" }) : "";
      const clase = m.de === "cliente" ? "msg-cliente" : m.de === "tienda" ? "msg-tienda" : "msg-bot";
      const quien = m.de === "cliente" ? esc(c.nombre || "Cliente") : m.de === "tienda" ? "Tú" : "🤖 Asistente";
      return `<div class="msg ${clase}" style="${m.de === "cliente" ? "align-self:flex-start" : "align-self:flex-end"}">${esc(m.texto).replace(/\*\*(.+?)\*\*/g, "<b>$1</b>").replace(/\n/g, "<br>")}<small>${quien} · ${esc(hora)}</small></div>`;
    }).join("");
    hilo.scrollTop = hilo.scrollHeight;
    if (chatActivo === id) updateDoc(doc(db, "chats", id), { noLeidoAdmin: false }).catch(() => {});
  });
  $("formChat").addEventListener("submit", async (e) => {
    e.preventDefault();
    const texto = $("textoChat").value.trim();
    if (!texto) return;
    $("textoChat").value = "";
    try {
      await addDoc(collection(db, "chats", id, "mensajes"), { de: "tienda", texto, fecha: serverTimestamp() });
      await updateDoc(doc(db, "chats", id), { ultimo: "Tú: " + texto.slice(0, 110), actualizado: serverTimestamp(), noLeidoCliente: true, noLeidoAdmin: false });
    } catch (err) { console.error(err); alert("No se pudo enviar."); $("textoChat").value = texto; }
  });
  if ($("aceptarChat")) $("aceptarChat").onclick = async () => {
    $("aceptarChat").disabled = true;
    await updateDoc(doc(db, "chats", id), { aceptado: true, noLeidoAdmin: false, noLeidoCliente: true, actualizado: serverTimestamp() });
    await addDoc(collection(db, "chats", id, "mensajes"), { de: "tienda", texto: `¡Hola${c.nombre && c.nombre !== "Visitante" ? " " + c.nombre.split(" ")[0] : ""}! 👋 Soy de ${tienda.nombre}. ¿En qué te puedo ayudar?`, fecha: serverTimestamp() });
    c.aceptado = true;
    abrirChat(id);
  };
  if ($("rechazarChat")) $("rechazarChat").onclick = async () => {
    if (!confirm("¿Rechazar esta solicitud? Al cliente se le pedirá su número para contactarlo después.")) return;
    await updateDoc(doc(db, "chats", id), { escalado: false, aceptado: false, noLeidoAdmin: false, noLeidoCliente: true, actualizado: serverTimestamp(),
      aviso: "😔 Ahora mismo no podemos atenderte por el chat. Déjanos tu nombre y número y te contactamos pronto." });
    chatActivo = null;
    $("chatConv").innerHTML = `<p class="chico">❌ Solicitud rechazada. Si el cliente deja su número, te llega a "Reportes y errores".</p>`;
    pintarChats();
  };
  if ($("terminarChat")) $("terminarChat").onclick = async () => {
    await addDoc(collection(db, "chats", id, "mensajes"), { de: "tienda", texto: "¡Gracias por escribirnos! 💚 Si necesitas algo más, aquí estamos.", fecha: serverTimestamp() });
    await updateDoc(doc(db, "chats", id), { escalado: false, aceptado: false, aviso: "", noLeidoAdmin: false, noLeidoCliente: true, actualizado: serverTimestamp() });
    chatActivo = null;
    $("chatConv").innerHTML = `<p class="chico">✅ Conversación terminada. Si el cliente vuelve a necesitar ayuda, te llega otra vez aquí.</p>`;
    pintarChats();
  };
  $("borrarChat").onclick = async () => {
    if (!confirm("¿Borrar este chat completo?")) return;
    const msgs = await getDocs(collection(db, "chats", id, "mensajes"));
    const b = writeBatch(db);
    msgs.docs.forEach((d) => b.delete(d.ref));
    b.delete(doc(db, "chats", id));
    await b.commit();
    if (quitarMsgs) quitarMsgs();
    chatActivo = null;
    $("chatConv").innerHTML = `<p class="chico">Chat borrado.</p>`;
  };
}

// =====================================================
//  RESEÑAS
// =====================================================
let resenasAdm = [];
async function cargarResenasAdmin() {
  const snap = await getDocs(collection(db, "resenas"));
  resenasAdm = snap.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => (b.fecha?.seconds || 0) - (a.fecha?.seconds || 0));
  pintarResenasAdmin();
}
function pintarResenasAdmin() {
  const vis = resenasAdm.filter((r) => r.visible);
  const prom = vis.length ? (vis.reduce((s, r) => s + r.estrellas, 0) / vis.length).toFixed(1) : "—";
  $("resumenResenas").innerHTML = `<div>Reseñas<b>${resenasAdm.length}</b></div><div>Promedio<b>⭐ ${prom}</b></div><div>Ocultas<b>${resenasAdm.length - vis.length}</b></div>`;
  $("listaResenas").innerHTML = resenasAdm.length ? resenasAdm.map((r) => `
    <div class="caja ${r.visible ? "" : "apagado"}">
      <div class="cab" style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap">
        <div><b>${esc(r.nombre)}</b> · <span class="chico">${esc(r.producto)}</span><br>
          <span style="color:#f4b400">${"★".repeat(r.estrellas)}${"☆".repeat(5 - r.estrellas)}</span>
          <span class="chico">${r.fecha?.toDate ? esc(r.fecha.toDate().toLocaleDateString("es-DO", { dateStyle: "medium" })) : ""}</span></div>
        <div class="fila" style="flex:0 0 auto">
          <button class="btn-sec" data-vis="${esc(r.id)}">${r.visible ? "Ocultar" : "Mostrar"}</button>
          <button class="btn-rojo" data-borrarres="${esc(r.id)}">Borrar</button>
        </div>
      </div>
      ${r.texto ? `<p style="margin:6px 0 0">"${esc(r.texto)}"</p>` : ""}
    </div>`).join("") : `<p class="chico">Todavía no hay reseñas. Llegan cuando marcas un pedido como "Entregado" y el cliente califica.</p>`;
}
$("listaResenas").addEventListener("click", async (e) => {
  const v = e.target.dataset.vis, b = e.target.dataset.borrarres;
  if (v) {
    const r = resenasAdm.find((x) => x.id === v);
    r.visible = !r.visible;
    await updateDoc(doc(db, "resenas", v), { visible: r.visible });
    pintarResenasAdmin();
  }
  if (b && confirm("¿Borrar esta reseña?")) {
    await deleteDoc(doc(db, "resenas", b));
    resenasAdm = resenasAdm.filter((x) => x.id !== b);
    pintarResenasAdmin();
  }
});

// =====================================================
//  MÍNIMOS DE COMPRA Y ENVÍO POR TIENDA
// =====================================================
const TIENDAS = ["Amazon", "Shein", "Temu", "Aliexpress", "Walmart", "Ebay"];
async function cargarReglas() {
  let r = {};
  try { const d = await getDoc(doc(db, "ajustes", "envios")); r = d.exists() ? (d.data().tiendas || {}) : {}; } catch (e) { console.warn(e); }
  const nombres = [...new Set([...TIENDAS, ...Object.keys(r), ...productos.map((p) => p.origen).filter((o) => o && o !== "Propio")])];
  const celda = (t, k) => `<td style="padding:4px"><input type="number" min="0" step="1" data-t="${esc(t)}" data-k="${k}" value="${r[t]?.[k] || ""}" placeholder="—" style="margin:0;min-width:110px"></td>`;
  document.querySelector("#tablaReglas tbody").innerHTML = nombres.map((t) =>
    `<tr><td style="padding:4px;font-weight:700">${esc(t)}</td>${celda(t, "minimo")}${celda(t, "gratisDesde")}${celda(t, "envio")}</tr>`).join("");
}
$("guardarReglas").onclick = async () => {
  const tiendas = {};
  document.querySelectorAll("#tablaReglas input").forEach((i) => {
    const v = Math.max(0, Math.round(Number(i.value) || 0));
    if (v) (tiendas[i.dataset.t] = tiendas[i.dataset.t] || {})[i.dataset.k] = v;
  });
  try {
    await setDoc(doc(db, "ajustes", "envios"), { tiendas });
    $("msgReglas").textContent = "✅ Guardado. Ya se aplica en la tienda.";
  } catch (e) { console.error(e); $("msgReglas").textContent = "❌ No se pudo guardar. ¿Pegaste las reglas nuevas en Firebase?"; }
};
