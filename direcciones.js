// =====================================================
//  DIRECCIONES (casilleros y casas) — se usa en Mi cuenta, carrito y admin
// =====================================================
import { esc } from "./firebase.js";

export const CAMPOS = [
  ["alias", "Nombre para reconocerla (ej: Mi casillero BM Cargo)", 60, false],
  ["nombre", "A nombre de (con tu código de casillero si tiene)", 80, true],
  ["linea1", "Dirección (calle y número)", 120, true],
  ["linea2", "Apto, suite o código de casillero (opcional)", 80, false],
  ["ciudad", "Ciudad", 60, true],
  ["estado", "Estado / Provincia", 60, true],
  ["zip", "Código postal (ZIP)", 15, true],
  ["pais", "País", 40, true],
  ["telefono", "Teléfono", 25, true]
];

// Formulario de dirección. "p" = prefijo para los ids (para tener varios en una página)
export function formularioHtml(p, d = {}) {
  return CAMPOS.map(([k, ph, max]) =>
    `<input id="${p}_${k}" maxlength="${max}" placeholder="${esc(ph)}" value="${esc(d[k] ?? (k === "pais" ? "Estados Unidos" : ""))}">`
  ).join("");
}

export function leerFormulario(p) {
  const d = {};
  for (const [k] of CAMPOS) d[k] = (document.getElementById(`${p}_${k}`)?.value || "").trim();
  return d;
}

export function validar(d) {
  const falta = CAMPOS.filter(([k, , , req]) => req && !d[k]).map(([, ph]) => ph.split(" (")[0]);
  return falta.length ? `Falta: ${falta.join(", ")}.` : "";
}

// Dirección en texto, lista para copiar y pegar en Shein, Amazon, Temu...
export function textoDireccion(d = {}) {
  return [d.nombre, d.linea1, d.linea2, `${d.ciudad}, ${d.estado} ${d.zip}`, d.pais, d.telefono ? `Tel: ${d.telefono}` : ""]
    .filter((x) => x && x.trim() && x.trim() !== ",").join("\n");
}

export const nuevoId = () => Math.random().toString(36).slice(2, 10);
