// =====================================================
//  FOTOS PROPIAS (las que subes desde tu computadora o celular)
//  Se achican y se guardan en Firebase (gratis). En los productos
//  quedan como "fs:<id>" y aquí se convierten en imagen.
// =====================================================
import { db, FOTO_VACIA } from "./firebase.js";
import { doc, getDoc, addDoc, collection, serverTimestamp }
  from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

const cache = {};
export const esPropia = (u) => typeof u === "string" && u.startsWith("fs:");

// Descarga (una sola vez) las fotos propias que se van a mostrar
export async function precargar(lista = []) {
  const faltan = [...new Set(lista.filter((u) => esPropia(u) && !(u in cache)))];
  await Promise.all(faltan.map(async (u) => {
    try { const d = await getDoc(doc(db, "fotos", u.slice(3))); cache[u] = d.exists() ? d.data().data : ""; }
    catch { cache[u] = ""; }
  }));
  return faltan.length;   // cuántas fotos nuevas se descargaron
}

// Link que va en <img src="...">
export const src = (u) => esPropia(u) ? (cache[u] || FOTO_VACIA) : (u || FOTO_VACIA);

// Achicar una foto del celular/computadora (máx. 900 px, JPG) → "data:image/jpeg;base64,..."
export function achicar(archivo, max = 900, calidad = 0.72) {
  return new Promise((ok, mal) => {
    const lector = new FileReader();
    lector.onerror = mal;
    lector.onload = () => {
      const img = new Image();
      img.onerror = mal;
      img.onload = () => {
        const escala = Math.min(1, max / Math.max(img.width, img.height));
        const c = document.createElement("canvas");
        c.width = Math.round(img.width * escala); c.height = Math.round(img.height * escala);
        const g = c.getContext("2d");
        g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height);
        g.drawImage(img, 0, 0, c.width, c.height);
        let q = calidad, data = c.toDataURL("image/jpeg", q);
        while (data.length > 700000 && q > 0.35) { q -= 0.1; data = c.toDataURL("image/jpeg", q); }
        ok(data);
      };
      img.src = lector.result;
    };
    lector.readAsDataURL(archivo);
  });
}

// Guardar una foto achicada en Firebase → devuelve "fs:<id>"
export async function subir(dataUrl) {
  const ref = await addDoc(collection(db, "fotos"), { data: dataUrl, creado: serverTimestamp() });
  cache["fs:" + ref.id] = dataUrl;
  return "fs:" + ref.id;
}
