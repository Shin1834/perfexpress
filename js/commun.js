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
export const PALIERS = [4, 9, 13, 18, 22]; // secours si la partie n'a pas transmis ses paliers (7 min 30, 1 téléphone)

/**
 * Paliers proposés (décision du 05/12) : leur NOMBRE dépend de la durée de la manche (un palier par 1 min 30,
 * soit 5 pour 7 min 30), leurs SEUILS du rythme estimé du téléphone le plus lent de l'équipe.
 * Un palier n'est franchi que lorsque TOUS les téléphones de l'équipe l'atteignent :
 * plus l'équipe compte de téléphones, plus elle attend le plus lent, d'où un rythme plus bas.
 * Rythmes (bonnes réponses par minute) : estimation Claude, à caler sur les essais. Le dernier palier
 * est placé à 85 % de la manche (marge pour les malus et les votes).
 */
export const MINUTES_PAR_PALIER = 1.5;
export function paliersAuto(moyenneTel, dureeMin = 7.5) {
  const n = Math.min(12, Math.max(1, Math.round(dureeMin / MINUTES_PAR_PALIER)));
  const rythme = moyenneTel < 2.5 ? 3.5 : moyenneTel < 4.5 ? 3 : 2.5;
  const total = rythme * dureeMin * 0.85;
  const v = [];
  for (let k = 1; k <= n; k++) v.push(Math.min(99, Math.max(k > 1 ? v[k - 2] + 1 : 2, Math.round((total * k) / n))));
  return v;
}

/**
 * Catalogue des cartes (validé le 03/12/2026).
 * type : bonus / malus (cartes individuelles, 1 carte toutes les 3 bonnes réponses) ; equipe (vote aux paliers).
 * duree en ms ; bloquant = le téléphone visé ne peut pas répondre pendant l'effet.
 * carte : texte montré au moment du choix ; subi : texte montré au téléphone qui reçoit l'effet.
 * Tirage : toutes les cartes ont la même chance au départ de la manche ; voir tirerEquilibre() dans ecran.js.
 */
export const CARTES = {
  B1: { nom: "Sillon prioritaire", type: "bonus", carte: "Votre prochaine question n'aura que 3 propositions.", subi: "Votre prochaine question n'aura que 3 propositions." },
  B2: { nom: "Tunnel court", type: "bonus", duree: 30000, carte: "Votre téléphone est protégé des malus pendant 30 s.", subi: "Votre wagon est à l'abri des malus." },
  B3: { nom: "Double voie", type: "bonus", carte: "Votre prochaine bonne réponse fait acquérir la question à l'équipe, sans attendre les autres téléphones.", subi: "Votre prochaine bonne réponse fait acquérir la question à l'équipe." },
  B4: { nom: "Annonce anticipée", type: "bonus", carte: "Votre prochaine erreur n'est pas définitive : vous rejouez aussitôt la question.", subi: "Votre prochaine erreur pourra être rattrapée." },
  B5: { nom: "Correspondance", type: "bonus", carte: "Votre prochaine carte arrive après 2 bonnes réponses au lieu de 3.", subi: "Prochaine carte après 2 bonnes réponses." },
  B6: { nom: "Secours", type: "bonus", duree: 30000, carte: "Dépanne un coéquipier qui subit un malus (ou le premier touché dans les 30 s).", subi: "Prêt à dépanner le premier coéquipier touché." },
  M1: { nom: "Brouillard", type: "malus", duree: 5000, carte: "Des nuages masquent l'écran d'un adversaire (5 s).", subi: "Des nuages masquent votre écran." },
  M4: { nom: "Freinage d'urgence", sigle: "FU", type: "malus", duree: 4000, bloquant: true, carte: "La question d'un adversaire disparaît (4 s de freinage).", subi: "Votre question est perdue. Une autre arrive." },
  M5: { nom: "Marche à vue", sigle: "MV", type: "malus", duree: 8000, carte: "Un adversaire roule dans le noir pendant 8 s.", subi: "Un phare balaie la voie : touchez la bonne réponse quand vous la voyez." },
  R30: { nom: "Ralentissement 30", type: "malus", duree: 6000, carte: "Les propositions d'un adversaire arrivent une à une.", subi: "Les propositions arrivent une à une." },
  ITCS: { nom: "Contre-sens", sigle: "ITCS", type: "malus", duree: 6000, carte: "Les propositions d'un adversaire s'affichent en miroir (6 s).", subi: "Les propositions roulent à contre-sens." },
  CF: { nom: "Arrêt absolu", type: "malus", duree: 10000, bloquant: true, carte: "Un adversaire est arrêté jusqu'à ce qu'un coéquipier réponde juste (10 s max.).", subi: "Une bonne réponse d'un coéquipier vous libère." },
  E1: { nom: "Tunnel long", type: "equipe", cible: "soi", duree: 30000, carte: "Tout le train est à l'abri des malus pendant 30 s.", subi: "Tout le train est à l'abri des malus." },
  E2: { nom: "TGV", type: "equipe", cible: "soi", duree: 30000, carte: "Pendant 30 s, chaque bonne réponse compte double.", subi: "Chaque bonne réponse compte double !" },
  E5: { nom: "Travaux sur la voie", type: "equipe", cible: "tete", duree: 4000, carte: "L'équipe la mieux classée perd 2 points.", subi: "Votre équipe perd 2 points." },
  E6: { nom: "Limitation temporaire de vitesse", sigle: "LTV", type: "equipe", cible: "moitie", duree: 30000, carte: "30 s : chez les équipes de tête, les propositions arrivent une par seconde.", subi: "Les propositions arrivent une par seconde." },
  E7: { nom: "Interruption temporaire des circulations", sigle: "ITC", type: "equipe", cible: "tete", duree: 8000, bloquant: true, carte: "L'équipe la mieux classée est arrêtée 8 s.", subi: "Toute votre équipe est à l'arrêt pendant 8 s : impossible de répondre. Le jeu reprend tout seul." }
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

/**
 * Jauge d'équipe (avancée vers le palier, qui donne une carte d'équipe) : petite locomotive en pixel art
 * (dessin original) qui se remplit de l'arrière vers l'avant. Les noms « flamme » restent dans le code
 * (ancienne icône, remplacée le 04/12 pour rester dans le thème ferroviaire).
 */
const TRAIN_JAUGE = [
  "xxxxxxx.....xx.....",
  "x..x..x.....xx.....",
  "x..x..xxxxxxxxxxxx.",
  "xxxxxxxxxxxxxxxxxxx",
  "xxxxxxxxxxxxxxxxxxx",
  "xxxxxxxxxxxxxxxxxxx",
  ".xxx...xxx...xxx..x",
  "x...x.x...x.x...x..",
  ".xxx...xxx...xxx..."
];
const TRAIN_RECTS = TRAIN_JAUGE.flatMap((l, y) => [...l].map((c, x) => (c === "x" ? `<rect x="${x}" y="${y}" width="1" height="1"/>` : ""))).join("");
export function flammeHTML() {
  const svg = (classe) => `<svg viewBox="0 0 19 9" class="${classe}" shape-rendering="crispEdges">${TRAIN_RECTS}</svg>`;
  return svg("fl-fond") + svg("fl-feu");
}
export function majFlamme(el, part) {
  const f = Math.max(0, Math.min(1, part || 0));
  const avant = Number(el.dataset.part || 0);
  el.querySelector(".fl-feu").style.clipPath = `inset(0 ${((1 - f) * 100).toFixed(1)}% 0 0)`;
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

// ---------------------------------------------------------------- Sprites en pixel art (dessins originaux) et podium
/** Un caractère = un pixel : k contour, c couleur de l'équipe, s ombre, w fenêtre, g gris, r roues, p passager, h peau. */
export const COULEURS = { k: "#1a1d24", c: "currentColor", w: "#fff3b8", g: "#d5dbe5", r: "#6b7280", p: "#3b2f27", h: "#f2c98a" };
export const SPRITE_LOCO = [
  "kkkkkkkkkk.....kkk....",
  "kcccccccck.....kgk....",
  "kcwwwwwcck.....kgk....",
  "kcwwwwwcckkkkkkkkkkkk.",
  "kcwwwwwccccccccccccckw",
  "kccccccccccccccccccck.",
  "kccccccccccccccccccck.",
  "kssssssssssssssssssssk",
  ".kkkkkkkkkkkkkkkkkkk..",
  "..rrr....rrr....rrr...",
  "..rgr....rgr....rgr...",
  "...r......r......r...."
];
export function spriteSVG(lignes, extra = "", haut = 0) {
  const l = lignes[0].length, h = lignes.length;
  let r = "";
  lignes.forEach((ligne, y) => {
    for (let x = 0; x < l;) {
      const ch = ligne[x];
      let n = 1;
      while (x + n < l && ligne[x + n] === ch) n++;
      if (ch === "s") r += `<rect x="${x}" y="${y}" width="${n}" height="1" fill="currentColor"/><rect x="${x}" y="${y}" width="${n}" height="1" fill="#000" fill-opacity=".35"/>`;
      else if (COULEURS[ch]) r += `<rect x="${x}" y="${y}" width="${n}" height="1" fill="${COULEURS[ch]}"/>`;
      x += n;
    }
  });
  return `<svg viewBox="0 ${-haut} ${l} ${h + haut}" style="width:calc(${l} * var(--px));height:calc(${h + haut} * var(--px))" shape-rendering="crispEdges">${r}${extra}</svg>`;
}

/**
 * Podium de fin : les 3 premières équipes sur des marches (2e, 1re, 3e), chacune avec sa locomotive
 * à sa couleur, puis les suivantes en liste. cl = [{ e, nom, forme, couleur, points }] trié par points.
 * Ex æquo : même rang. monEquipe (facultatif) : équipe à souligner (téléphone).
 */
export function podiumEl(cl, monEquipe = null) {
  const rang = (k) => cl.findIndex((c) => c.points === cl[k].points) + 1;
  const pts = (c) => `${Number(c.points).toLocaleString("fr-FR", { maximumFractionDigits: 1 })} pts`;
  const box = document.createElement("div");
  box.className = "podium-pix";
  const marches = document.createElement("div");
  marches.className = "marches";
  [1, 0, 2].forEach((k, ordre) => {
    const c = cl[k];
    if (!c) return;
    const m = document.createElement("div");
    m.className = `marche m${k + 1}` + (c.e === monEquipe ? " moi" : "");
    m.style.animationDelay = `${[0.5, 1, 0][ordre]}s`; // 3e, puis 2e, puis 1re
    const loco = document.createElement("div");
    loco.className = "loco-podium";
    loco.style.color = c.couleur;
    loco.innerHTML = spriteSVG(SPRITE_LOCO);
    const nom = document.createElement("div");
    nom.className = "nom-podium";
    nom.style.color = c.couleur;
    nom.textContent = `${c.forme} ${c.nom}`;
    const p = document.createElement("div");
    p.className = "pts-podium";
    p.textContent = pts(c);
    const bloc = document.createElement("div");
    bloc.className = "bloc";
    bloc.style.borderTopColor = c.couleur;
    bloc.textContent = String(rang(k));
    m.append(loco, nom, p, bloc);
    marches.append(m);
  });
  box.append(marches);
  if (cl.length > 3) {
    const ol = document.createElement("ol");
    ol.className = "suite-podium";
    cl.slice(3).forEach((c, j) => {
      const li = document.createElement("li");
      if (c.e === monEquipe) li.className = "moi";
      const r = document.createElement("b"); r.textContent = `${rang(j + 3)}e`;
      const l = document.createElement("span"); l.className = "loco-mini"; l.style.color = c.couleur; l.innerHTML = spriteSVG(SPRITE_LOCO);
      const n = document.createElement("span"); n.style.color = c.couleur; n.textContent = `${c.forme} ${c.nom}`;
      const q = document.createElement("span"); q.className = "pts-podium"; q.textContent = pts(c);
      li.append(r, l, n, q);
      ol.append(li);
    });
    box.append(ol);
  }
  return box;
}
