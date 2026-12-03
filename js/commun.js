// Éléments partagés par le grand écran, les joueurs et la télécommande.

/** Équipes : couleur + nom + forme (jamais la couleur seule, pour le daltonisme). */
export const EQUIPES = [
  { nom: "Rouge", couleur: "#e5484d", forme: "▲" },
  { nom: "Bleue", couleur: "#3e8ef7", forme: "●" },
  { nom: "Verte", couleur: "#2fbf71", forme: "■" },
  { nom: "Jaune", couleur: "#f5c518", forme: "◆" },
  { nom: "Violette", couleur: "#a970ff", forme: "★" },
  { nom: "Orange", couleur: "#ff8a3d", forme: "✚" }
];

/** Paliers d'équipe : bonnes réponses par téléphone. */
export const PALIERS = [5, 8, 10];

/** Racine du site (…/perfexpress/), quelle que soit la page. */
export const RACINE = new URL("..", import.meta.url).href;

/** Identifiant aléatoire sans caractères ambigus. */
export function idAleatoire(n = 10) {
  const c = "abcdefghijkmnpqrstuvwxyz23456789";
  let s = "";
  for (const x of crypto.getRandomValues(new Uint8Array(n))) s += c[x % c.length];
  return s;
}

/** Mélange (Fisher-Yates), renvoie une copie. */
export function melanger(t) {
  const a = t.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/**
 * Aspect du signal affiché avec la question, selon le nombre de bonnes réponses
 * encore nécessaires pour retirer la question (le seuil varie de 1 à 4).
 */
export function signal(nbOk, seuil) {
  const reste = seuil - nbOk;
  if (reste <= 1) return { nom: "Avertissement", feux: ["jaune"], message: "Ta bonne réponse donne la voie libre !" };
  if (reste === 2) return { nom: "Sémaphore", feux: ["rouge"], message: "" };
  if (reste === 3) return { nom: "Carré", feux: ["rouge", "rouge"], message: "" };
  return { nom: "Signal éteint", feux: [], message: "" };
}

/** Affiche une durée en mm:ss. */
export function mmss(ms) {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return String(Math.floor(s / 60)).padStart(2, "0") + ":" + String(s % 60).padStart(2, "0");
}

/** Lecture/écriture locales tolérantes (navigation privée, stockage bloqué). */
export function lire(cle) { try { return localStorage.getItem(cle); } catch { return null; } }
export function ecrire(cle, v) { try { localStorage.setItem(cle, v); } catch { /* sans effet */ } }

/** Petits sons générés par le navigateur (aucun fichier, aucun droit d'auteur). */
let ctxAudio = null;
export function debloquerSon() {
  try { ctxAudio = ctxAudio || new (window.AudioContext || window.webkitAudioContext)(); ctxAudio.resume(); } catch { ctxAudio = null; }
}
export function son(type) {
  if (!ctxAudio) return;
  const notes = { juste: [660, 880], faux: [220, 165], palier: [523, 659, 784, 1047], depart: [392, 523] }[type] || [440];
  const t0 = ctxAudio.currentTime;
  notes.forEach((f, i) => {
    const o = ctxAudio.createOscillator(), g = ctxAudio.createGain();
    o.type = "square"; o.frequency.value = f;
    g.gain.setValueAtTime(0.06, t0 + i * 0.1);
    g.gain.exponentialRampToValueAtTime(0.001, t0 + i * 0.1 + 0.09);
    o.connect(g).connect(ctxAudio.destination);
    o.start(t0 + i * 0.1); o.stop(t0 + i * 0.1 + 0.1);
  });
}
