// Chargement de Firebase depuis www.gstatic.com et accès à la base temps réel.
import { firebaseConfig, FIREBASE_SDK } from "./config.js";

const base = `https://www.gstatic.com/firebasejs/${FIREBASE_SDK}/`;
const app = await import(base + "firebase-app.js");
export const fb = await import(base + "firebase-database.js");
export const db = fb.getDatabase(app.initializeApp(firebaseConfig));

/** Référence vers un chemin de la base. */
export const r = (chemin) => fb.ref(db, chemin);
