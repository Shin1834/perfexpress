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

/** Paliers d'équipe : bonnes réponses par téléphone (valeurs par défaut, modifiables à l'accueil). */
export const PALIERS = [5, 8, 10];

/**
 * Paliers proposés selon la moyenne de téléphones par équipe active (estimation, à caler sur les essais).
 * Un palier n'est franchi que lorsque TOUS les téléphones de l'équipe l'atteignent :
 * plus l'équipe compte de téléphones, plus elle attend le plus lent, d'où des paliers plus bas.
 */
export function paliersAuto(moyenneTel) {
  if (moyenneTel < 2.5) return [5, 8, 10];
  if (moyenneTel < 4.5) return [4, 7, 9];
  return [4, 6, 8];
}

/**
 * Catalogue des cartes (validé le 03/12/2026).
 * type : bonus / malus (cartes individuelles, 1 carte toutes les 3 bonnes réponses) ; equipe (vote aux paliers).
 * duree en ms ; bloquant = le téléphone visé ne peut pas répondre pendant l'effet.
 * carte : texte montré au moment du choix ; subi : texte montré au téléphone qui reçoit l'effet.
 */
export const CARTES = {
  B1: { nom: "Aiguillage", type: "bonus", poids: 3, carte: "Votre prochaine question n'aura que 3 propositions." },
  B2: { nom: "Tunnel court", type: "bonus", poids: 3, duree: 30000, carte: "Votre téléphone est protégé des malus pendant 30 s.", subi: "Votre wagon est à l'abri des malus." },
  B3: { nom: "Double voie", type: "bonus", poids: 1, carte: "Votre prochaine bonne réponse retire directement la question (+1 gare).", subi: "Votre prochaine bonne réponse retire la question." },
  M1: { nom: "Brouillard", type: "malus", duree: 5000, carte: "Des nuages masquent l'écran d'un adversaire (5 s).", subi: "Des nuages masquent votre écran." },
  M4: { nom: "Freinage d'urgence", sigle: "FU", type: "malus", duree: 4000, bloquant: true, carte: "La question d'un adversaire disparaît (4 s de freinage).", subi: "Votre question est perdue. Une autre arrive." },
  M5: { nom: "Marche à vue", sigle: "MV", type: "malus", duree: 8000, carte: "Un adversaire roule dans le noir pendant 8 s.", subi: "Un phare balaie la voie : touchez la bonne réponse quand vous la voyez." },
  R30: { nom: "Ralentissement 30", type: "malus", duree: 6000, carte: "Les propositions d'un adversaire arrivent une à une.", subi: "Les propositions arrivent une à une." },
  ITCS: { nom: "Contre-sens", sigle: "ITCS", type: "malus", duree: 6000, carte: "Les propositions d'un adversaire s'affichent en miroir (6 s).", subi: "Les propositions roulent à contre-sens." },
  CF: { nom: "Arrêt absolu", type: "malus", duree: 10000, bloquant: true, carte: "Un adversaire est arrêté jusqu'à ce qu'un coéquipier réponde juste (10 s max.).", subi: "Une bonne réponse d'un coéquipier vous libère." },
  E1: { nom: "Tunnel long", type: "equipe", cible: "soi", duree: 30000, carte: "Tout le train est à l'abri des malus pendant 30 s.", subi: "Tout le train est à l'abri des malus." },
  E2: { nom: "TGV", type: "equipe", cible: "soi", duree: 30000, carte: "Pendant 30 s, chaque bonne réponse compte double.", subi: "Chaque bonne réponse compte double !" },
  E5: { nom: "Travaux sur la voie", type: "equipe", cible: "tete", duree: 4000, carte: "L'équipe la mieux classée perd 2 gares.", subi: "Votre équipe perd 2 gares." },
  E6: { nom: "Limitation temporaire de vitesse", sigle: "LTV", type: "equipe", cible: "moitie", duree: 30000, carte: "30 s : les équipes de tête voient les propositions 4 s après la question.", subi: "Les propositions arrivent 4 s après la question." },
  E7: { nom: "Interruption temporaire des circulations", sigle: "ITC", type: "equipe", cible: "tete", duree: 8000, bloquant: true, carte: "L'équipe la mieux classée est arrêtée 8 s.", subi: "Circulations interrompues." }
};
export const AVERTISSEMENT_MS = 1500;
export const CARTE_TOUTES_LES = 3;   // une carte individuelle toutes les 3 bonnes réponses
export const CHOIX_CARTE_MS = 5000;
export const VOTE_MS = 8000;

/** « 1re », « 2e »… */
export function rangTexte(r) { return r === 1 ? "1re" : `${r}e`; }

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
  if (reste <= 1) return { nom: "Avertissement", feux: ["jaune"], message: "Votre bonne réponse permet de franchir le prochain signal !" };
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
  const notes = {
    juste: [660, 880], faux: [220, 165], palier: [523, 659, 784, 1047], depart: [392, 523],
    malus: [180, 140, 110], tic: [880], carte: [784, 988], bonus: [523, 784], monte: [523, 659, 784], descend: [392, 330]
  }[type] || [440];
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

/** Traits de vitesse façon arcade, dans la page (par défaut) ou dans un conteneur positionné. */
export function traitsVitesse(couleur = "#ffffff", conteneur = null) {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const z = document.createElement("div");
  z.className = "vitesse";
  if (conteneur) z.style.position = "absolute";
  for (let k = 0; k < 18; k++) {
    const i = document.createElement("i");
    i.style.top = `${Math.random() * 100}%`;
    i.style.width = `${20 + Math.random() * 45}vw`;
    i.style.animationDelay = `${(Math.random() * 0.5).toFixed(2)}s`;
    i.style.animationDuration = `${(0.35 + Math.random() * 0.35).toFixed(2)}s`;
    i.style.background = `linear-gradient(90deg, ${couleur}, transparent)`;
    z.append(i);
  }
  (conteneur || document.body).append(z);
  setTimeout(() => z.remove(), 1500);
}

/** Flamme d'équipe (dessin original) ; remplir avec majFlamme(). */
const FLAMME = "M12 1C14 6 18 8 18 13C19 11 20 10 21 8C23 13 23 17 22 21A10 8.5 0 0 1 2 21C1 17 2 13 4 10C5 12 6 13 7 14C7 9 10 5 12 1Z";
export function flammeHTML() {
  return `<svg viewBox="0 0 24 30" class="fl-fond"><path d="${FLAMME}"/></svg><svg viewBox="0 0 24 30" class="fl-feu"><path d="${FLAMME}"/></svg>`;
}
export function majFlamme(el, part) {
  const f = Math.max(0, Math.min(1, part || 0));
  const avant = Number(el.dataset.part || 0);
  el.querySelector(".fl-feu").style.clipPath = `inset(${((1 - f) * 100).toFixed(1)}% 0 0 0)`;
  el.classList.toggle("pleine", f >= 1);
  if (f > avant) { el.classList.remove("attise"); void el.offsetWidth; el.classList.add("attise"); }
  el.dataset.part = String(f);
}

/** Affiche le compte à rebours des 15 dernières secondes (reste en ms ; rien si hors plage). */
export const COMPTE_MS = 15000;
export function majCompte(el, reste) {
  const n = Math.ceil(reste / 1000);
  if (!(reste > 0 && reste <= COMPTE_MS)) { el.classList.add("cache"); el.dataset.n = ""; return false; }
  el.classList.remove("cache");
  el.classList.toggle("fin", n <= 5);
  if (el.dataset.n === String(n)) return false;
  el.dataset.n = String(n);
  const s = document.createElement("span");
  s.textContent = n;
  el.replaceChildren(s);
  return true; // nouvelle seconde
}

/** Pointeur vers la partie en cours (QR codes fixes). Les essais locaux ont le leur, pour ne jamais gêner une vraie partie. */
export const COURANTE = location.hostname === "localhost" ? "parties/courante-essai" : "parties/courante";
