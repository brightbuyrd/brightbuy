// =====================================================
//  CONFIGURACIÓN DE TU TIENDA  (solo edita este archivo)
// =====================================================

// 1) Pega aquí los datos de tu proyecto de Firebase
//    (Firebase > Configuración del proyecto > Tus apps > Web)
export const firebaseConfig = {
  apiKey: "AIzaSyCp6ZHGPurQpEOJLMs40pxDA6ydnv5Ri94",
  authDomain: "mitienda-6400b.firebaseapp.com",
  projectId: "mitienda-6400b",
  storageBucket: "mitienda-6400b.firebasestorage.app",
  messagingSenderId: "355225709511",
  appId: "1:355225709511:web:3f9f9fec3cee9df278c7e2"
};

// 2) Datos de tu tienda
export const tienda = {
  nombre: "BrightBuy",
  lema: "Productos de Amazon, Temu y Shein, entregados en Jarabacoa",
  whatsapp: "18493941221",     // tu número: 1 + número, sin espacios ni guiones
  moneda: "RD$",
  zonaEntrega: "Jarabacoa",    // donde tú entregas a domicilio
  diasEntrega: "10 a 15 días",  // lo que tarda en llegar más o menos

  // Horario de atención del chat (hora de RD). Fuera de horario responde el asistente.
  // dias: 0 = domingo, 1 = lunes ... 6 = sábado
  horario: { abre: 8, cierra: 17, dias: [1, 2, 3, 4, 5] },

  // Toke: nombre del archivo de tu código QR (súbelo a GitHub junto con los demás)
  // Déjalo vacío "" para no mostrar Toke
  tokeQr: "toke-qr.png",
  // Link que va dentro de tu QR (abre la app Toke directo en el celular)
  tokeLink: "https://toke.do/toke/deeplinking?_smtype=3&_dl=cobroQR&_p=00020101021126540010toke.do.qr0136019fa93b-32fe-7243-9f1b-c173ff2e5f27520400005802DO5917FRANCYS+FERNANDEZ6013SANTO+DOMINGO6304F639",

  // PayPal: tu nombre de PayPal.me (lo que va después de paypal.me/)
  // Déjalo vacío "" para no mostrar el botón de PayPal
  paypalMe: "FrancysF545",
  comisionPaypal: 6,     // % que se le suma al cliente que paga con PayPal

  // Calculadora (se pueden cambiar también desde el admin)
  tasaDolar: 63,         // RD$ por cada dólar
  casilleroLibra: 183,   // lo que cobra BM Cargo por libra, todo incluido
  gananciaPct: 50        // cuánto le subes al costo (%)
};
