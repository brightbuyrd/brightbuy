import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getFirestore } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { getAuth } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { firebaseConfig, tienda } from "./config.js";

export const configurado = !String(firebaseConfig.apiKey).includes("PEGA");
export const app = configurado ? initializeApp(firebaseConfig) : null;
export const db = configurado ? getFirestore(app) : null;
export const auth = configurado ? getAuth(app) : null;

export const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

export const dinero = (n) => tienda.moneda + " " + Number(n || 0).toLocaleString("es-DO");

// Convierte un teléfono dominicano a formato WhatsApp (1 + 10 dígitos)
export const telWa = (t) => {
  let d = String(t || "").replace(/\D/g, "");
  if (d.length === 10) d = "1" + d;
  return d;
};

export const FOTO_VACIA =
  "data:image/svg+xml;utf8," +
  encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="300" height="300"><rect width="100%" height="100%" fill="#eef0f3"/><text x="50%" y="50%" fill="#9aa1ab" font-family="sans-serif" font-size="20" text-anchor="middle" dominant-baseline="middle">Sin foto</text></svg>');
