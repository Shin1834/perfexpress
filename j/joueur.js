// PERFexpress — page du téléphone (un binôme ou un joueur seul).
import { fb, r } from "../js/firebase.js";
import {
  EQUIPES, PALIERS, CARTES, AVERTISSEMENT_MS, CHOIX_CARTE_MS,
  idAleatoire, signal, rangTexte, lire, ecrire, debloquerSon, son as sonBrut,
  traitsVitesse, flammeHTML, majFlamme, majCompte, COURANTE, melanger, podiumEl, spriteSVG, SPRITE_LOCO
} from "../js/commun.js";

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
let P = (params.get("p") || "").replace(/[^a-z0-9]/gi, "");
const FIXE = !P; // QR code fixe de la table : la partie en cours est lue dans la base
const E = params.has("e") ? Number(params.get("e")) : NaN;
const BLOCAGE_FAUX = 5000;    // mauvaise réponse : lire l'explication avant de continuer
const AFFICHAGE_JUSTE = 1200; // bonne réponse : passage automatique
const EFFET_REDUIT_MS = 4000; // effets réduits : un malus visuel devient une simple attente
const LTV_PAS = 1000, R30_PAS = 1500, R30_PAS_CARTES = 1000; // LTV : une proposition par seconde (la 4e à 4 s)
const maintenant = () => Date.now();

const ECRANS = ["e-lien", "e-inscription", "e-attente", "e-question", "e-plus", "e-fin"];
function montrer(id) { ECRANS.forEach((x) => $(x).classList.toggle("cache", x !== id)); }

let monId = null, statut = "accueil", score = 0, base = 0, equipe = null, meta = {}; // base : score au début de la manche (paliers par manche)
/** Paliers de la partie (choisis à l'accueil du grand écran), sinon valeurs par défaut. */
function paliers() { return Array.isArray(meta.paliers) ? meta.paliers : PALIERS; }
function majPalier() {
  const s = score - base;
  const prochain = paliers().find((p) => s < p);
  $("b-palier").textContent = prochain ? `Palier : ${s}/${prochain}` : "Paliers : tous franchis";
}
let affichee = null;      // question à l'écran { n, ... }
let attendRetour = false; // réponse envoyée, correction pas encore reçue
let retourVisible = false;
let enReserve = null;     // question suivante reçue pendant la correction
// Décision du 04/12 : plus d'option « effets réduits » ; tous les joueurs ont tous les effets.
// (Le réglage « réduire les animations » du téléphone atténue seulement certaines animations CSS, sans changer le jeu.)
const reduits = false;
let jetonProps = 0;       // annule les apparitions différées d'une question précédente
let ralentir = false;     // R30 en attente pour la prochaine question
let choix = null;         // choix de carte en cours { fin, fait }
let decalage = 0;         // écart entre l'horloge du téléphone et celle du serveur Firebase

/** Effets en cours. cle -> { code, debut, fin, de, bloquant, reduit, nuages } (horloge locale). */
const effets = new Map();
const historique = [];    // tous les effets reçus (pour suspendre le chrono des cartes)
let bonus = null;         // { code, fin }

function son(t) { if (!reduits) sonBrut(t); }
function vibrer(ms) { if (!reduits && navigator.vibrate) navigator.vibrate(ms); }
function nomEquipe(i) { const x = EQUIPES[i]; return x ? `${x.forme} Équipe ${x.nom}` : ""; }
function vitesse(couleur) { if (!reduits) traitsVitesse(couleur); }
$("flamme-ico").innerHTML = flammeHTML();

function message(titre, texte) {
  montrer("e-lien");
  $("e-lien").querySelector("h2").textContent = titre;
  $("e-lien").querySelector("p").textContent = texte;
}

if (!Number.isInteger(E) || E < 0 || E > 5) {
  montrer("e-lien");
} else if (!FIXE) {
  init();
} else {
  // Adresse fixe : rejoindre la partie en cours ; recharger la page quand l'animateur en ouvre une nouvelle.
  fb.onValue(r(COURANTE), (s) => {
    const p = String(s.val()?.p || "").replace(/[^a-z0-9]/gi, "");
    if (!P) {
      if (p) { P = p; init(); }
      else message("En attente de la partie", "Aucune partie n'est ouverte pour l'instant. Gardez cette page ouverte : elle se connectera toute seule dès que l'animateur aura préparé la partie.");
    } else if (p && p !== P) location.reload();
  });
}

async function init() {
  const snap = await fb.get(r(`parties/${P}/equipes/${E}`));
  if (!snap.exists()) {
    const x = EQUIPES[E];
    if (FIXE) message("Équipe absente de cette partie", `L'équipe ${x ? x.nom : ""} ne joue pas dans cette partie. Gardez cette page ouverte : elle se connectera toute seule à la prochaine partie.`);
    else message("Partie terminée", "Cette partie n'existe plus. Scannez le QR code de votre table.");
    return;
  }
  equipe = snap.val();
  const b = $("badge");
  b.textContent = `${equipe.forme} Équipe ${equipe.nom}`;
  b.style.background = equipe.couleur;
  document.body.style.setProperty("--eq", (EQUIPES[E] || equipe).couleur); // repère d'équipe : cadres des questions
  const memo = lire(`pfx-${P}-${E}`);
  if (memo) rejoindre(memo); else montrer("e-inscription");
}

function majReglages() {

  document.body.classList.toggle("reduits", reduits);
}

$("monter").addEventListener("click", async () => {
  debloquerSon();
  $("monter").disabled = true;
  const id = idAleatoire(12);
  await fb.set(r(`parties/${P}/joueurs/${id}`), { equipe: E, pseudo: $("pseudo").value.trim().slice(0, 24), t: maintenant(), enLigne: true });
  ecrire(`pfx-${P}-${E}`, id);
  rejoindre(id);
});

$("reprendre").addEventListener("click", async () => {
  debloquerSon();
  const n = Number($("ancien-num").value);
  const snap = await fb.get(r(`parties/${P}/joueurs`));
  let trouve = null;
  snap.forEach((c) => { const v = c.val(); if (v.num === n && Number(v.equipe) === E) trouve = c.key; });
  if (!trouve) { $("msg-reprise").textContent = "Numéro introuvable dans cette équipe."; return; }
  ecrire(`pfx-${P}-${E}`, trouve);
  rejoindre(trouve);
});

function rejoindre(id) {
  monId = id;
  $("barre").classList.remove("cache");
  majReglages();
  montrer("e-attente");
  const moi = r(`parties/${P}/joueurs/${id}`);
  // Un clic n'importe où débloque le son (nécessaire après un rechargement de page).
  document.addEventListener("pointerdown", debloquerSon, { once: true });

  // Présence : en ligne tant que la page est ouverte et connectée.
  fb.onValue(r(".info/connected"), (s) => {
    const ok = s.val() === true;
    $("voile-connexion").classList.toggle("cache", ok);
    if (ok) {
      fb.onDisconnect(fb.child(moi, "enLigne")).set(false);
      fb.set(fb.child(moi, "enLigne"), true);
    }
  });

  fb.onValue(moi, (s) => {
    const v = s.val();
    if (!v) return;
    $("b-num").textContent = v.num || "–";
    $("numero-joueur").textContent = v.num || "…";
    score = v.score || 0;
    base = v.base || 0;
    $("b-score").textContent = score;
    majPalier();
  });

  fb.onValue(r(`parties/${P}/meta`), (s) => {
    meta = s.val() || {};
    majPalier();
    const ancien = statut;
    statut = meta.statut || "accueil";
    if ((statut === "intermanche" || statut === "fini") && statut !== ancien) arreterEffets();
    $("voile-pause").classList.toggle("cache", statut !== "pause");
    majIntermanche();
    majOrdre();
    if (statut === "fini") afficherFin();
  });

  fb.onValue(r(`parties/${P}/q/${id}`), (s) => {
    const q = s.val();
    if (!q || statut === "fini") return;
    if (affichee && q.n <= affichee.n) return;
    // Freinage pendant un choix de carte : appliqué juste après le choix (le choix n'est pas perdu).
    if (q.frein && choix) { enReserve = q; return; }
    if (q.frein) { attendRetour = false; retourVisible = false; enReserve = null; afficherQuestion(q); return; }
    if (attendRetour || retourVisible) { enReserve = q; return; }
    afficherQuestion(q);
  });

  fb.onValue(r(`parties/${P}/ret/${id}`), (s) => {
    const v = s.val();
    if (!v || !affichee || v.n !== affichee.n || !attendRetour) return;
    if (v.rejouer) { deuxiemeEssai(v.exclu); return; }
    afficherRetour(v);
  });

  fb.onValue(r(".info/serverTimeOffset"), (s) => { decalage = s.val() || 0; });
  ecouterEffets(id);
  setInterval(tic, 200);
}

// ---------------------------------------------------------------- Questions
function afficherQuestion(q, reaffiche = false) {
  affichee = q;
  if (!q.vueA) q.vueA = performance.now(); // temps de réponse mesuré sur le téléphone (journal des essais)
  enReserve = null;
  jetonProps++;
  document.body.classList.remove("serre", "serre2", "retour-serre", "retour-serre2"); // nouvelle question : mise en page normale, réajustée si besoin
  if (q.attente) { montrer("e-plus"); return; }
  montrer("e-question");
  $("e-retour").classList.add("cache");
  if (q.frein) {
    $("q-signal").replaceChildren();
    $("q-signal-msg").textContent = "";
    $("q-texte").textContent = "Freinage d'urgence… une autre question arrive.";
    $("q-props").replaceChildren();
    return;
  }
  const sig = signal(q.nbOk || 0, q.seuil || 1);
  const sp = $("q-signal");
  sp.replaceChildren(...[0, 1].map((k) => { const i = document.createElement("i"); if (sig.feux[k]) i.className = sig.feux[k]; return i; }));
  sp.title = sig.nom;
  $("q-signal-msg").textContent = sig.message || sig.nom;
  $("q-texte").textContent = q.texte;
  const zone = $("q-props");
  const boutons = q.props.map((txt, k) => {
    const b = document.createElement("button");
    b.textContent = txt;
    b.addEventListener("click", () => repondre(k, b));
    return b;
  });
  zone.replaceChildren(...boutons);
  /*
   * Nouvelle question : la question seule pendant 1 s (temps de lecture), puis les 4 propositions
   * arrivent l'une après l'autre (0,15 s d'écart). Pas d'introduction quand la même question est réaffichée.
   * LTV : une proposition par seconde en plus ; R30 : une toutes les 1,5 s ; cumulables.
   */
  const intro = reaffiche ? 0 : INTRO_Q;
  const ltv = actif("equipe:E6") ? LTV_PAS : 0;
  const pas = (ralentir ? R30_PAS : 0) + (reaffiche ? 0 : PAS_PROP);
  ralentir = false;
  if (intro || ltv || pas) {
    const jeton = jetonProps;
    boutons.forEach((b, k) => {
      b.classList.add("masque");
      setTimeout(() => { if (jeton === jetonProps) b.classList.remove("masque"); b.classList.add("entre"); }, intro + ltv * (k + 1) + k * pas);
    });
  }
}
const INTRO_Q = 1000, PAS_PROP = 150;

function repondre(k, bouton) {
  if (attendRetour || retourVisible || !affichee || statut !== "en_cours" || bouton.classList.contains("masque")) return;
  attendRetour = true;
  bouton.classList.add("choisi");
  $("q-props").querySelectorAll("button").forEach((b) => { b.disabled = true; });
  fb.set(r(`parties/${P}/rep/${monId}`), { n: affichee.n, choix: k, t: maintenant(), d: Math.round(performance.now() - (affichee.vueA || performance.now())) });
}

/** Annonce anticipée : mauvaise réponse rattrapable, la proposition choisie est barrée et on rejoue tout de suite. */
function deuxiemeEssai(exclu) {
  attendRetour = false;
  son("faux");
  vibrer(120);
  annoncer("ANNONCE ANTICIPÉE : mauvaise voie, rejouez !");
  $("q-props").querySelectorAll("button").forEach((b, k) => {
    b.classList.remove("choisi");
    if (k === exclu) { b.classList.add("fausse", "barree"); b.disabled = true; }
    else b.disabled = false;
  });
}

function afficherRetour(v) {
  attendRetour = false;
  retourVisible = true;
  const boutons = $("q-props").querySelectorAll("button");
  boutons.forEach((b, k) => {
    b.classList.remove("masque");
    if (k === v.bonne) b.classList.add("bonne");
    else if (b.classList.contains("choisi")) b.classList.add("fausse");
  });
  const t = $("retour-titre");
  t.textContent = v.juste ? "✓ Bonne réponse" : "✗ Ce n'était pas ça";
  t.className = v.juste ? "juste" : "faux";
  $("retour-voie").textContent = v.voieLibre ? "🟢 Signal franchi : la question est acquise, votre train avance d'une gare !" : "";
  $("retour-explication").textContent = v.explication || "";
  $("e-retour").classList.remove("cache");
  $("choix-cartes").classList.add("cache");
  son(v.juste ? "juste" : "faux");
  if (!v.juste) vibrer(120);
  const c = $("continuer");
  if (!v.juste) setTimeout(() => c.scrollIntoView({ behavior: reduits ? "auto" : "smooth", block: "end" }), 50);
  if (v.juste) {
    c.classList.add("cache");
    if (v.carte) proposerCartes(v.carte);
    else setTimeout(continuer, AFFICHAGE_JUSTE);
    return;
  }
  c.classList.remove("cache");
  const fin = maintenant() + BLOCAGE_FAUX;
  c.disabled = true;
  const tac = () => {
    const reste = Math.ceil((fin - maintenant()) / 1000);
    if (reste > 0) { c.textContent = `Continuer (${reste})`; setTimeout(tac, 250); }
    else { c.textContent = "Continuer"; c.disabled = false; }
  };
  tac();
}

$("continuer").addEventListener("click", continuer);

function continuer() {
  if (!retourVisible) return;
  retourVisible = false;
  $("e-retour").classList.add("cache");
  if (enReserve) afficherQuestion(enReserve);
  else { $("q-texte").textContent = "Question suivante…"; $("q-props").replaceChildren(); }
}

// ---------------------------------------------------------------- Cartes individuelles
function boutonCarte(code, surClic) {
  const C = CARTES[code];
  const b = document.createElement("button");
  b.className = C.type === "equipe" ? C.cible : C.type;
  const deGroupe = C.type === "equipe";
  const malus = C.type === "malus" || C.cible === "tete" || C.cible === "moitie";
  const n = document.createElement("span"); n.className = "nom-carte"; n.textContent = (malus ? "MALUS" : "BONUS") + (deGroupe ? " D'ÉQUIPE · " : " · ") + C.nom.toUpperCase();
  const t = document.createElement("span"); t.className = "txt-carte"; t.textContent = C.carte;
  b.append(n, t);
  b.addEventListener("click", () => surClic(code, b));
  return b;
}

/** Un malus bloquant est en cours (l'avertissement qui le précède ne bloque plus : le joueur peut encore répondre). */
function bloque() { const t = maintenant(); return [...effets.values()].some((x) => x.bloquant && x.debut <= t && t < x.fin); }
/** Durée, entre a et b, pendant laquelle un malus bloquant couvrait l'écran (chrono des cartes suspendu d'autant). */
function tempsBloque(a, b) {
  let s = 0;
  for (const x of historique) {
    if (!x.bloquant) continue;
    s = Math.max(s, Math.min(b, x.fin) - Math.max(a, x.debut));
  }
  return Math.max(0, s);
}

function proposerCartes(offre) {
  son("carte");
  const zone = $("cartes");
  const c = { fin: maintenant() + CHOIX_CARTE_MS, fait: false };
  choix = c;
  const terminer = () => { if (c.fait) return; c.fait = true; choix = null; setTimeout(continuer, 600); };
  const jouer = (cc, b) => {
    b.classList.add("choisi");
    zone.querySelectorAll("button").forEach((x) => { x.disabled = x !== b; });
    fb.set(r(`parties/${P}/choix/${monId}`), { n: offre.n, code: cc });
    terminer(); // le joueur passe tout de suite à la question suivante
  };
  zone.replaceChildren(...offre.cartes.map((code) => boutonCarte(code, (cc, b) => {
    if (c.fait || b.classList.contains("masque") || bloque()) return;
    jouer(cc, b);
  })));
  $("choix-cartes").classList.remove("cache");
  $("choix-cartes").scrollIntoView({ behavior: reduits ? "auto" : "smooth", block: "end" });
  // Effets déjà en cours : ils s'appliquent aussi aux cartes.
  if (actif("equipe:E6")) ralentirCartes(LTV_PAS, LTV_PAS);
  if (actif("perso") && effets.get("perso").code === "R30") ralentirCartes(0, R30_PAS_CARTES);
  let avant = maintenant();
  const jauge = () => {
    if (c.fait) return;
    const t = maintenant();
    c.fin += tempsBloque(avant, t); // chrono suspendu pendant un malus bloquant (ou son avertissement)
    avant = t;
    const reste = c.fin - t;
    $("jauge-cartes").style.width = `${Math.max(0, Math.min(1, reste / CHOIX_CARTE_MS) * 100)}%`;
    if (reste <= 0) {
      // Aucun choix dans le temps : une carte est tirée au sort.
      const k = Math.floor(Math.random() * offre.cartes.length);
      const b = zone.querySelectorAll("button")[k];
      if (b) { b.classList.remove("masque"); jouer(offre.cartes[k], b); annoncer("Tirage au sort : " + CARTES[offre.cartes[k]].nom.toUpperCase()); }
      else terminer();
    }
    else requestAnimationFrame(jauge);
  };
  jauge();
}

/** LTV / Ralentissement 30 pendant un choix de carte : cartes masquées puis révélées, délai prolongé d'autant. */
function ralentirCartes(base, pas) {
  if (!choix) return;
  const jeton = choix;
  const bs = [...$("cartes").querySelectorAll("button")];
  bs.forEach((b, k) => {
    b.classList.add("masque");
    setTimeout(() => { if (choix === jeton) b.classList.remove("masque"); }, base + k * pas);
  });
  choix.fin += base + (bs.length - 1) * pas;
}

// ---------------------------------------------------------------- Effets reçus
function actif(cle) { const x = effets.get(cle); const t = maintenant(); return !!x && x.debut <= t && t < x.fin; }

function ajouterEffet(cle, code, dureeMs, de) {
  const C = CARTES[code];
  const t = maintenant();
  const visuel = ["M1", "M5", "ITCS"].includes(code);
  const reduit = reduits && visuel;
  const duree = reduit ? EFFET_REDUIT_MS : dureeMs;
  const avert = C.type === "malus" || C.cible === "tete" || C.cible === "moitie" ? AVERTISSEMENT_MS : 0;
  const x = { code, recu: t, debut: t + avert, fin: t + avert + duree, duree, de, reduit, bloquant: !!C.bloquant || reduit };
  effets.set(cle, x);
  historique.push(x);
  if (historique.length > 30) historique.shift();
  if (avert) { son("malus"); vibrer([60, 40, 60]); }
  if (code === "R30") setTimeout(() => {
    // Appliqué à la question affichée si elle n'a pas encore reçu de réponse, sinon à la suivante.
    ralentir = true;
    if (choix) ralentirCartes(0, R30_PAS_CARTES);
    else if (affichee && !affichee.attente && !affichee.frein && !attendRetour && !retourVisible) afficherQuestion(affichee, true);
  }, avert);
  if (code === "E6") setTimeout(() => {
    if (choix) ralentirCartes(LTV_PAS, LTV_PAS);
    else if (affichee && !affichee.attente && !attendRetour && !retourVisible) afficherQuestion(affichee, true);
  }, avert);
  if (code === "M1" && !reduit) x.nuages = true;
}

function annoncer(texte, baisse = false) {
  const a = $("annonce");
  a.textContent = texte;
  a.classList.toggle("baisse", baisse);
  a.classList.add("montre");
  clearTimeout(annoncer.m);
  annoncer.m = setTimeout(() => a.classList.remove("montre"), 3200);
}

function ecouterEffets(id) {
  // Malus individuels. Le premier instantané (effet ancien) est ignoré.
  let fxVu = null;
  fb.onValue(r(`parties/${P}/fx/${id}`), (s) => {
    const v = s.val();
    if (fxVu === null) { fxVu = v ? v.n : 0; return; }
    if (!v) return;
    if (v.fini) {
      // Fin anticipée du malus en cours (arrêt absolu levé, ou Secours d'un coéquipier) : tic() fait le ménage.
      const p = effets.get("perso");
      if (p) { p.debut = Math.min(p.debut, maintenant()); p.fin = Math.min(p.fin, maintenant()); }
      if (v.par) { annoncer(`SECOURS : dépanné par ${v.par} !`); son("bonus"); vitesse("#2fbf71"); }
      return;
    }
    if (v.n <= fxVu) return;
    fxVu = v.n;
    if (v.esquive) { annoncer(`TUNNEL : ${CARTES[v.code].nom.toUpperCase()} ÉVITÉ !`); son("bonus"); return; }
    ajouterEffet("perso", v.code, v.duree || CARTES[v.code].duree, v.de);
  });

  // Bonus personnel en cours (Sillon prioritaire, Tunnel court, Double voie, Annonce anticipée, Correspondance, Secours).
  fb.onValue(r(`parties/${P}/bonus/${id}`), (s) => {
    const v = s.val();
    if (!v) { bonus = null; return; }
    if (v.fait) { // Secours utilisé
      if (bonus?.t !== v.t) { annoncer(`SECOURS : vous avez dépanné ${v.fait} !`); son("bonus"); }
      bonus = { code: v.code, t: v.t, fin: 0, duree: 0 };
      return;
    }
    if (!bonus || bonus.t !== v.t) { bonus = { code: v.code, t: v.t, fin: v.duree ? maintenant() + v.duree : Infinity, duree: v.duree }; son("bonus"); vitesse("#2fbf71"); }
  });

  // Équipe : effets d'équipe, vote, place, entraide.
  let efxVu = null, voteVu = null, rangAffiche = null;
  fb.onValue(r(`parties/${P}/equipes/${E}`), (s) => {
    const v = s.val() || {};
    equipe = v;
    // Effet d'équipe
    const efx = v.efx;
    if (efxVu === null) efxVu = efx ? efx.n : 0;
    else if (efx && efx.n > efxVu) {
      efxVu = efx.n;
      splashEquipe(efx);
      if (efx.esquive) { annoncer(`TUNNEL LONG : ${CARTES[efx.code].nom.toUpperCase()} ÉVITÉ !`); son("bonus"); }
      else {
        ajouterEffet("equipe:" + efx.code, efx.code, efx.duree, efx.de);
        if (CARTES[efx.code].cible === "soi") vitesse(efx.code === "E2" ? "#ffffff" : "#2fbf71");
      }
    }
    // Flamme d'équipe : avancée de l'équipe vers le palier en cours
    majFlamme($("flamme-ico"), v.flamme);
    // Avec un seul téléphone, le compteur « Palier » de la barre suffit (la flamme se remplit à chaque bonne réponse).
    $("flamme-txt").textContent = (v.palier || 0) >= paliers().length ? "tous paliers" : (v.flammeT || 0) > 1 ? `${v.flammeN || 0}/${v.flammeT} tél.` : "";
    // Vote de palier
    if (v.vote && v.vote.n !== voteVu) { voteVu = v.vote.n; ouvrirVote(v.vote); }
    if (!v.vote) $("voile-vote").classList.add("cache");
    // Entraide et arrêt absolu d'un coéquipier
    majAide(v.aide, v.cf);
    // Place de l'équipe : annoncée dès que le grand écran publie le nouveau classement (décision du 04/12, sans délai).
    const place = v.ordre || v.rang;
    if (place && statut !== "accueil") {
      if (rangAffiche === null || statut !== "en_cours") rangAffiche = place;
      else if (place !== rangAffiche) {
        const monte = place < rangAffiche;
        rangAffiche = place;
        annoncer(place === 1 ? "▲ VOTRE ÉQUIPE PREND LA TÊTE !" : monte ? `▲ VOTRE ÉQUIPE PASSE ${rangTexte(place).toUpperCase()} !` : `▼ VOTRE ÉQUIPE RECULE : ${rangTexte(place).toUpperCase()} PLACE`, !monte);
        son(monte ? "monte" : "descend");
      }
    }
  });
}

/**
 * Classement en locomotives : la dernière à gauche, la première à droite (vers le drapeau).
 * meta.ordre = indices des équipes, de la 1re à la dernière (égalité : la plus ancienne devant).
 */
let ordreVu = "";
function majOrdre() {
  const el = $("b-rang");
  const ordre = Array.isArray(meta.ordre) ? meta.ordre : [];
  const montrer = ordre.length > 1 && statut !== "accueil";
  const cle = montrer ? ordre.join(",") : "";
  if (cle === ordreVu) return;
  ordreVu = cle;
  el.innerHTML = "";
  if (!montrer) return;
  const n = ordre.length;
  [...ordre].reverse().forEach((i, k) => {
    const c = EQUIPES[i];
    if (!c) return;
    const place = n - k;
    const b = document.createElement("span");
    b.className = "loco-rang" + (i === E ? " moi" : "");
    b.style.color = c.couleur;
    b.title = `${place === 1 ? "1re" : place + "e"} : équipe ${c.nom}`;
    b.innerHTML = `${spriteSVG(SPRITE_LOCO)}<span class="lr-forme">${c.forme}</span>`;
    el.append(b);
  });
  const fin = document.createElement("span");
  fin.className = "lr-fin";
  fin.textContent = "🏁";
  el.append(fin);
}

function majAide(aide, cf) {
  const el = $("aide");
  if (cf && cf.id !== monId) {
    el.innerHTML = "<b>ARRÊT ABSOLU</b>";
    el.append(`${cf.nom} est arrêté : votre prochaine bonne réponse le libère !`);
  } else if (aide && aide.id === monId) {
    el.innerHTML = "<b>VOTRE ÉQUIPE VOUS ATTEND</b>";
    el.append(`Encore ${aide.manque} bonne(s) réponse(s) pour franchir le palier ${aide.palier}. Lisez bien, vos coéquipiers peuvent vous aider !`);
  } else if (aide) {
    el.innerHTML = `<b>AIDEZ ${aide.nom.toUpperCase().replace(/[<>&]/g, "")}</b>`;
    el.append(`Il lui manque ${aide.manque} bonne(s) réponse(s) pour le palier ${aide.palier}. Progressez ensemble !`);
  } else { el.classList.add("cache"); return; }
  el.classList.remove("cache");
}

/**
 * Effet d'équipe reçu : bandeau spécial à bandes de signalisation (couleur de l'équipe qui a joué la carte),
 * pour le distinguer d'un effet individuel. Tous les téléphones de l'équipe le voient en même temps.
 */
function splashEquipe(efx) {
  const C = CARTES[efx.code];
  if (!C) return;
  const a = document.createElement("div");
  a.className = "splash-equipe";
  a.style.setProperty("--fx", EQUIPES[efx.de?.e]?.couleur || "#ffffff");
  const t1 = document.createElement("p"); t1.className = "se-titre"; t1.textContent = "★ EFFET D'ÉQUIPE ★";
  const t2 = document.createElement("p"); t2.className = "se-nom"; t2.textContent = (C.sigle || C.nom).toUpperCase();
  const t3 = document.createElement("p"); t3.className = "se-detail";
  t3.textContent = efx.esquive ? "Évité grâce au tunnel long !" : C.cible === "soi" ? "Pour tout votre train" : `Joué par ${efx.de?.nom || "une équipe"}`;
  a.append(t1, t2, t3);
  document.body.append(a);
  vibrer([60, 40, 60, 40, 60]);
  setTimeout(() => a.remove(), 2300);
}

function ouvrirVote(vote) {
  son("palier");
  vitesse("#ffd23f");
  vibrer([80, 60, 80]);
  $("vote-palier").textContent = vote.palier || "";
  $("vote-msg").textContent = "Égalité : la voix de celui qui a rempli la jauge l'emporte.";
  const zone = $("vote-cartes");
  let vote_fait = false;
  zone.replaceChildren(...vote.cartes.map((code) => boutonCarte(code, (c, b) => {
    if (vote_fait) return;
    vote_fait = true;
    b.classList.add("choisi");
    zone.querySelectorAll("button").forEach((x) => { x.disabled = x !== b; });
    fb.set(r(`parties/${P}/votes/${E}/${monId}`), { n: vote.n, code: c });
    $("vote-msg").textContent = "Vote enregistré : retour au jeu !";
    // Le joueur reprend aussitôt ; le résultat tombe quand toute l'équipe a voté (ou à la fin de la jauge).
    setTimeout(() => $("voile-vote").classList.add("cache"), 600);
  })));
  $("voile-vote").classList.remove("cache");
  const fin = maintenant() + (vote.duree || 8000);
  const jauge = () => {
    const reste = fin - maintenant();
    $("jauge-vote").style.width = `${Math.max(0, (reste / (vote.duree || 8000)) * 100)}%`;
    if (reste > 0) requestAnimationFrame(jauge);
    else setTimeout(() => $("voile-vote").classList.add("cache"), 800);
  };
  jauge();
}

// ---------------------------------------------------------------- Affichage des effets (toutes les 200 ms)
function origine(de) {
  if (!de) return "";
  return de.e === E ? "" : `envoyé par ${nomEquipe(de.e)}${de.nom && !de.nom.startsWith("Équipe") ? " (" + de.nom + ")" : ""}`;
}

function remplirBandeau(el, classe, titre, detail, part) {
  el.className = `bandeau-fx ${classe}`;
  el.innerHTML = '<div class="nom-fx"></div><div class="detail"></div><div class="jauge"><div></div></div>';
  el.querySelector(".nom-fx").textContent = titre;
  el.querySelector(".detail").textContent = detail;
  const j = el.querySelector(".jauge");
  if (part === null) j.remove(); else j.firstChild.style.width = `${Math.max(0, part * 100)}%`;
}

/**
 * Réponse décisive : tous les coéquipiers ont atteint le palier et il ne manque à ce téléphone
 * qu'une bonne réponse. La question en cours peut remplir la flamme : traits de vitesse verticaux.
 */
function reponseDecisive() {
  if (statut !== "en_cours" || !affichee || affichee.attente || affichee.frein || attendRetour || retourVisible) return false;
  if ($("e-question").classList.contains("cache") || !equipe) return false;
  const k = equipe.palier || 0, p = paliers()[k];
  if (p === undefined || !(equipe.flammeT >= 1)) return false;
  return score - base === p - 1 && (equipe.flammeN || 0) === equipe.flammeT - 1;
}
function majDecisive() {
  const on = reponseDecisive();
  document.body.classList.toggle("decisif", on);
  const z = $("traits-v");
  if (on && !z.childElementCount) {
    // Traits le long des deux bords, pour ne pas gêner la lecture.
    for (let k = 0; k < 16; k++) {
      const i = document.createElement("i");
      const gauche = k % 2 === 0;
      i.style.left = `${gauche ? Math.random() * 9 : 91 + Math.random() * 8}vw`;
      i.style.height = `${12 + Math.random() * 16}vh`;
      i.style.animationDelay = `${(-Math.random() * 0.8).toFixed(2)}s`;
      i.style.animationDuration = `${(0.45 + Math.random() * 0.35).toFixed(2)}s`;
      z.append(i);
    }
  } else if (!on && z.childElementCount) z.replaceChildren();
}

function tic() {
  const t = maintenant();
  majDecisive();
  for (const [cle, x] of effets) if (t >= x.fin) { effets.delete(cle); if (x.code === "M1") $("nuages").replaceChildren(); }

  // Voile bloquant : avertissement, puis effet bloquant (FU, MV, Arrêt absolu, ITC, effets réduits).
  const voile = $("voile-effet");
  const avert = [...effets.values()].find((x) => t < x.debut);
  const bloq = [...effets.values()].find((x) => x.bloquant && x.debut <= t);
  // Fin de l'avertissement : une copie du bandeau repart vers la gauche pendant que l'effet frappe.
  if (!avert && voile.classList.contains("avert")) {
    const c = voile.cloneNode(true);
    c.removeAttribute("id");
    c.querySelectorAll("[id]").forEach((e) => e.removeAttribute("id"));
    c.classList.add("sortie");
    document.body.append(c);
    setTimeout(() => c.remove(), 450);
  }
  voile.className = "voile";
  if (avert) {
    voile.classList.add("avert");
    // Titre seul (trop court pour lire davantage) : le détail s'affiche quand l'effet frappe.
    const C = CARTES[avert.code];
    $("ve-titre").textContent = `⚠ ${(C.sigle || C.nom).toUpperCase()} EN APPROCHE`;
    $("ve-texte").textContent = "";
    $("ve-de").textContent = "";
    $("ve-jauge").style.width = `${Math.max(0, (avert.debut - t) / AVERTISSEMENT_MS) * 100}%`; // compte à rebours avant impact
  } else if (bloq) {
    const C = CARTES[bloq.code];
    $("ve-titre").textContent = (C.sigle ? C.sigle + " · " : "") + C.nom.toUpperCase();
    $("ve-texte").textContent = bloq.reduit ? "Effets réduits : simple attente." : C.subi;
    $("ve-de").textContent = origine(bloq.de);
    $("ve-jauge").style.width = `${((bloq.fin - t) / bloq.duree) * 100}%`;
  } else voile.classList.add("cache");

  // Bandeau du malus individuel en cours (non bloquant ou non) et effets visuels.
  const perso = effets.get("perso");
  if (perso && perso.debut <= t) {
    const C = CARTES[perso.code];
    remplirBandeau($("fx-perso"), "malus", `VOUS SUBISSEZ : ${C.nom.toUpperCase()}`, [C.subi, origine(perso.de)].filter(Boolean).join(" — "), (perso.fin - t) / perso.duree);
    if (perso.nuages) nuages(perso, t);
  } else $("fx-perso").classList.add("cache");
  // Contre-sens : question, propositions, cartes et vote en miroir.
  document.body.classList.toggle("miroir", !!perso && perso.code === "ITCS" && !perso.reduit && perso.debut <= t);
  // Compte à rebours des 15 dernières secondes de la manche (horloge du serveur Firebase).
  majCompte($("compte"), statut === "en_cours" && meta.finServeur ? meta.finServeur - (t + decalage) : 0);

  // Bandeau des effets d'équipe (le plus récent).
  const eq = [...effets.entries()].filter(([c, x]) => c.startsWith("equipe:") && x.debut <= t).map(([, x]) => x).pop();
  if (eq) {
    const C = CARTES[eq.code];
    const ami = C.cible === "soi";
    remplirBandeau($("fx-equipe"), ami ? "bonus" : "malus", `${ami ? "ÉQUIPE" : "VOTRE ÉQUIPE SUBIT"} : ${(C.sigle || C.nom).toUpperCase()}`, [C.subi, origine(eq.de)].filter(Boolean).join(" — "), (eq.fin - t) / eq.duree);
  } else $("fx-equipe").classList.add("cache");

  // Bonus personnel
  if (bonus && t < bonus.fin) {
    const C = CARTES[bonus.code];
    remplirBandeau($("fx-bonus"), "bonus", `BONUS : ${C.nom.toUpperCase()}`, C.subi || C.carte, bonus.duree ? (bonus.fin - t) / bonus.duree : null);
  } else $("fx-bonus").classList.add("cache");

  ajusterEcran();
}

/**
 * Jamais de défilement pendant une question : quand un bandeau d'effet est affiché, la barre d'infos
 * (n°, score, palier, flamme) et le message du signal sont masqués ; si l'écran déborde encore,
 * textes et marges sont resserrés (deux crans), jusqu'à la question suivante.
 */
function ajusterEcran() {
  const fx = ["fx-equipe", "fx-perso", "fx-bonus", "aide"].some((id) => !$(id).classList.contains("cache"));
  document.body.classList.toggle("fx-actif", fx);
  // Les bandeaux sont superposés au haut de l'écran (ils ne décalent rien) : s'ils descendent jusqu'aux
  // la question, on n'en garde que le titre et la jauge.
  const props = $("q-props");
  if (fx && !$("e-question").classList.contains("cache") && props.firstElementChild) {
    document.body.classList.remove("fx-compact");
    if ($("zone-fx").getBoundingClientRect().bottom > $("q-texte").getBoundingClientRect().top - 2) document.body.classList.add("fx-compact");
  } else document.body.classList.remove("fx-compact");
  if ($("e-question").classList.contains("cache")) return;
  const deborde = document.documentElement.scrollHeight > window.innerHeight + 2;
  if (!deborde) return;
  const cl = document.body.classList;
  if ($("e-retour").classList.contains("cache")) {
    if (!cl.contains("serre")) cl.add("serre"); else cl.add("serre2");
    return;
  }
  // Correction et choix de carte : on rogne d'abord le haut (barre, signal, mauvaises propositions),
  // puis on resserre les textes ; la bonne réponse, l'explication et les cartes restent visibles.
  if (!cl.contains("retour-serre")) cl.add("retour-serre"); else cl.add("retour-serre2");
}

/**
 * Brouillard : 7 nuages épais répartis du haut en bas de l'écran, qui arrivent l'un après l'autre
 * (premier tiers de l'effet) puis repartent l'un après l'autre (dernier tiers), dans un autre ordre.
 * Le voile laiteux s'épaissit avec le nombre de nuages présents.
 */
function nuages(x, t) {
  const zone = $("nuages");
  const n = 7;
  if (!zone.childElementCount) {
    zone.append(document.createElement("b"));
    const nom = document.createElement("p");
    nom.className = "nom-brouillard";
    nom.textContent = "BROUILLARD";
    zone.append(nom);
    const entrees = melanger([...Array(n).keys()]), sorties = melanger([...Array(n).keys()]);
    for (let k = 0; k < n; k++) {
      const i = document.createElement("i");
      const gauche = k % 2 === 0;
      i.style.left = `${(gauche ? -25 : 15) + Math.random() * 25}vw`;
      i.style.top = `${-8 + (k * 100) / n + Math.random() * 6}vh`;
      i.style.animationDelay = `${-Math.random() * 4}s`;
      i.style.setProperty("--de", gauche ? "-70vw" : "70vw"); // entre et sort par son côté
      i.dataset.entree = String(0.04 + (entrees[k] / n) * 0.28);
      i.dataset.sortie = String(0.66 + (sorties[k] / n) * 0.3);
      zone.append(i);
    }
  }
  const ecoule = 1 - (x.fin - t) / x.duree;
  let presents = 0;
  zone.querySelectorAll("i").forEach((i) => {
    const vu = ecoule >= Number(i.dataset.entree) && ecoule < Number(i.dataset.sortie);
    i.classList.toggle("vu", vu);
    if (vu) presents++;
  });
  zone.style.opacity = "1";
  zone.querySelector("b").style.opacity = String(presents / n);
  zone.querySelector(".nom-brouillard").style.opacity = presents >= 3 ? "1" : "0";
}

/**
 * Marche à vue : écran noir, un phare balaie tout seul la zone de jeu.
 * Le noir laisse passer les touchers : un simple appui sur une proposition visible y répond.
 */
function phare() {
  const x = effets.get("perso");
  const t = maintenant();
  const on = !!x && x.code === "M5" && !x.reduit && x.debut <= t && t < x.fin;
  const n = $("nuit");
  n.classList.toggle("cache", !on);
  if (on) {
    const s = (t - x.debut) / 1000;
    // Balayage de haut en bas puis de bas en haut (3 s par passage), du haut de la question
    // jusqu'à la dernière proposition : chaque passage éclaire la question puis les réponses.
    const rq = $("e-question").getBoundingClientRect();
    const haut = Math.max(20, rq.height ? rq.top : 20);
    const bas = Math.min(innerHeight - 70, rq.height ? rq.bottom : innerHeight);
    const phase = (s % 6) / 3;
    const k = phase < 1 ? phase : 2 - phase;
    n.style.setProperty("--x", `${(innerWidth * (0.5 + 0.06 * Math.sin(s * 2.3))).toFixed(0)}px`);
    n.style.setProperty("--y", `${(haut + (bas - haut) * k).toFixed(0)}px`);
  }
  requestAnimationFrame(phare);
}
requestAnimationFrame(phare);

// ---------------------------------------------------------------- Manches et fin
/**
 * Fin de manche (ou de partie) : bonus, malus, effets d'équipe, carte ou vote en cours sont interrompus,
 * pour un écran complet. La question de la manche suivante arrive au départ.
 */
function arreterEffets() {
  effets.clear();
  bonus = null;
  ralentir = false;
  jetonProps++;
  if (choix) { choix.fait = true; choix = null; }
  attendRetour = false;
  retourVisible = false;
  enReserve = null;
  $("nuages").replaceChildren();
  $("nuit").classList.add("cache");
  document.querySelectorAll(".splash-equipe, .voile.sortie").forEach((x) => x.remove());
  document.body.classList.remove("miroir", "serre", "serre2", "retour-serre", "retour-serre2", "fx-actif");
  ["voile-effet", "voile-vote", "fx-perso", "fx-equipe", "fx-bonus", "aide", "e-retour", "choix-cartes"].forEach((id) => $(id).classList.add("cache"));
  $("q-texte").textContent = "Fin de la manche.";
  $("q-props").replaceChildren();
  $("q-signal").replaceChildren();
  $("q-signal-msg").textContent = "";
  $("annonce").classList.remove("montre");
}

function majIntermanche() {
  const im = statut === "intermanche";
  $("voile-intermanche").classList.toggle("cache", !im);
  if (!im) return;
  $("im-titre").textContent = `FIN DE LA MANCHE ${meta.manche || 1}`;
  const cl = meta.classement || [];
  const k = cl.findIndex((c) => c.e === E);
  $("im-rang").textContent = k >= 0 ? `Votre équipe est ${rangTexte(k + 1)} sur ${cl.length} avec ${cl[k].points.toFixed(1)} points.` : "";
  const cleIm = `${meta.manche}:${cl.map((c) => c.e + "/" + c.points).join(",")}`;
  if (majIntermanche.vu !== cleIm) { majIntermanche.vu = cleIm; $("im-podium").replaceChildren(cl.length ? podiumEl(cl, E) : ""); } // pas de réanimation à chaque mise à jour
}

function afficherFin() {
  montrer("e-fin");
  $("voile-intermanche").classList.add("cache");
  $("voile-effet").classList.add("cache");
  $("voile-vote").classList.add("cache");
  $("fin-raison").textContent = meta.raison || "";
  $("fin-score").textContent = score;
  // Manches indépendantes : le classement final est celui de la dernière manche jouée.
  const parManche = (meta.nbManches || 1) > 1;
  $("fin-manche").textContent = parManche ? ` dans la manche ${meta.manche}` : "";
  const cl = meta.classement || [];
  const rang = cl.findIndex((c) => c.e === E);
  $("fin-rang").textContent = rang >= 0 ? `${parManche ? `Manche ${meta.manche} : votre` : "Votre"} équipe termine ${rangTexte(rang + 1)} sur ${cl.length} avec ${cl[rang].points.toFixed(1)} points.` : "";
  $("fin-podium").replaceChildren(cl.length ? podiumEl(cl, E) : "");
}
