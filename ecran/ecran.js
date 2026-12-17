// PERFexpress — grand écran : affichage ET arbitre unique de la partie.
// Toutes les règles s'exécutent ici. Les téléphones ne reçoivent que la question en cours,
// sans la bonne réponse, qui n'est révélée qu'après leur choix.
import { fb, r } from "../js/firebase.js";
import {
  EQUIPES, PALIERS, paliersAuto, RACINE, COULEURS, SPRITE_LOCO, spriteSVG, podiumEl, CARTES, AVERTISSEMENT_MS, CARTE_TOUTES_LES, CHOIX_CARTE_MS, VOTE_MS,
  idAleatoire, melanger, mmss, rangTexte, debloquerSon, son, traitsVitesse, flammeHTML, majFlamme, majCompte, lire, ecrire, COURANTE
} from "../js/commun.js";

const $ = (id) => document.getElementById(id);
// Texte d'une réponse : espaces nettoyés, espace insécable avant « % ».
const txt = (s) => String(s ?? "").trim().replace(/\s+/g, " ").replace(/(\d) ?%/g, "$1 %");
const norm = (s) => String(s ?? "").trim().toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
const maintenant = () => Date.now();

/**
 * Niveau des NOUVELLES questions selon la moyenne de bonnes réponses par téléphone de l'équipe
 * (décision du 03/12/2026). Les questions déjà en jeu restent jusqu'à leur retrait.
 */
const PALIERS_NIVEAU = [
  { jusqua: 4, niveaux: ["F"] },
  { jusqua: 8, niveaux: ["F", "M"] },
  { jusqua: 12, niveaux: ["F", "M", "D"] },
  { jusqua: Infinity, niveaux: ["M", "D"] }
];
const MALUS_EQUIPE_MAX_PAR_MIN = 2;
const RESERVE_MIN = 7;        // questions en jeu au minimum dans une équipe (17/12)
const ECART_RETOUR = 4;       // autres questions à voir avant le retour d'une question ratée (17/12)
const PLACES_SIMPLES = 5;     // au-delà, une voiture pour deux joueurs sur le grand écran (17/12)

const S = {
  p: null, cle: null, statut: "config",
  banque: [], parId: {},
  nbEquipes: 6, dureeMs: 7.5 * 60000, nbManches: 2, manche: 1, seuilMax: 4, paliers: PALIERS.slice(), palManuel: false,
  equipes: [], joueurs: {}, prochainNum: 101,
  stats: {}, finPrevue: 0, restantMs: 0, bandeauJusqua: 0, fil: [], decalage: 0
};

// Tests en local uniquement : état consultable depuis la console.
if (location.hostname === "localhost") window.__S = S;
fb.onValue(r(".info/serverTimeOffset"), (s) => { S.decalage = s.val() || 0; });

// ---------------------------------------------------------------- 1. Banque de questions
$("fichier").addEventListener("change", (ev) => chargerFichier(ev.target.files[0]));
$("inclure-tri").addEventListener("change", () => { if (S.lignes) filtrerBanque(); });

// Mémo de l'emplacement du fichier (texte libre, gardé dans ce navigateur uniquement).
$("chemin-banque").value = localStorage.getItem("pfx-chemin-banque") || "";
$("chemin-banque").addEventListener("input", () => localStorage.setItem("pfx-chemin-banque", $("chemin-banque").value.trim()));

/*
 * Fichier mémorisé (Chrome et Edge) : le navigateur garde un « accès » au fichier choisi une fois
 * (IndexedDB de cet ordinateur ; rien n'est envoyé en ligne). Le classeur est relu à chaque chargement,
 * donc toujours dans sa dernière version. Les navigateurs ne donnent jamais le chemin complet : seul le nom.
 * Autres navigateurs : sélection classique à chaque fois.
 */
const ACCES_FICHIER = "showOpenFilePicker" in window;
function baseAcces() {
  return new Promise((ok, ko) => {
    const q = indexedDB.open("pfx", 1);
    q.onupgradeneeded = () => q.result.createObjectStore("fichiers");
    q.onsuccess = () => ok(q.result);
    q.onerror = () => ko(q.error);
  });
}
async function accesMemorise(valeur) {
  const db = await baseAcces();
  return new Promise((ok, ko) => {
    const t = db.transaction("fichiers", valeur === undefined ? "readonly" : "readwrite").objectStore("fichiers");
    const q = valeur === undefined ? t.get("banque") : t.put(valeur, "banque");
    q.onsuccess = () => ok(q.result);
    q.onerror = () => ko(q.error);
  });
}
async function lireAcces(h, demander) {
  let droit = await h.queryPermission({ mode: "read" });
  if (droit !== "granted" && demander) droit = await h.requestPermission({ mode: "read" });
  if (droit !== "granted") return false;
  await chargerFichier(await h.getFile());
  if (!$("erreur").textContent) $("etat-banque").textContent = `Chargé : « ${h.name} » (relu à l'instant).`;
  return true;
}
if (ACCES_FICHIER) {
  $("fichier").classList.add("cache");
  $("choisir-banque").classList.remove("cache");
  $("choisir-banque").addEventListener("click", async () => {
    let h;
    try {
      [h] = await showOpenFilePicker({ id: "pfx-banque", types: [{ description: "Classeur Excel", accept: { "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": [".xlsx"], "application/vnd.ms-excel": [".xls"] } }] });
    } catch { return; } // fenêtre fermée sans choix
    await accesMemorise(h).catch(() => {});
    montrerMemo(h);
    await lireAcces(h, true);
  });
  // Au chargement de la page : relecture automatique si le navigateur l'autorise encore, sinon un clic.
  (async () => {
    if (sessionStorage.getItem("pfx-relance")) return; // « Nouvelle partie » : banque déjà en mémoire
    const h = await accesMemorise().catch(() => null);
    if (!h) return;
    montrerMemo(h);
    try { await lireAcces(h, false); } catch { $("etat-banque").textContent = "Fichier introuvable (déplacé ou renommé ?) : choisissez-le de nouveau."; }
  })();
}
function montrerMemo(h) {
  $("banque-memo").classList.remove("cache");
  $("recharger-banque").textContent = `Charger « ${h.name} »`;
  $("etat-banque").textContent = "Fichier mémorisé : un clic pour le charger (le navigateur peut demander l'autorisation).";
  $("recharger-banque").onclick = async () => {
    try { if (!(await lireAcces(h, true))) $("etat-banque").textContent = "Accès refusé par le navigateur : cliquez de nouveau et autorisez la lecture."; }
    catch { $("etat-banque").textContent = "Fichier introuvable (déplacé ou renommé ?) : choisissez-le de nouveau."; }
  };
}

async function chargerFichier(f) {
  if (!f) return;
  $("erreur").textContent = "";
  try {
    const wb = XLSX.read(await f.arrayBuffer(), { type: "array" });
    if (!wb.Sheets["Questions"]) throw new Error("onglet « Questions » introuvable");
    // raw:false : le texte tel qu'Excel l'affiche (0,5 au format pourcentage → « 50% » et non « 0.5 »).
    S.lignes = XLSX.utils.sheet_to_json(wb.Sheets["Questions"], { defval: "", raw: false });
    const docs = wb.Sheets["Documents"] ? XLSX.utils.sheet_to_json(wb.Sheets["Documents"], { defval: "" }) : [];
    S.docsActifs = new Set(docs.filter((d) => norm(d.actif) === "oui").map((d) => String(d.code).trim()));
    S.docsConnus = docs.length > 0;
    filtrerBanque();
  } catch (e) {
    $("erreur").textContent = "Lecture impossible : " + e.message;
    $("creer").disabled = true;
  }
}

function filtrerBanque() {
  const inclureTri = $("inclure-tri").checked;
  const statutsOk = inclureTri ? ["validee", "a trier"] : ["validee"];
  const banque = [];
  for (const l of S.lignes) {
    const niv = String(l.niveau).trim().toUpperCase();
    const q = {
      id: String(l.id).trim(), niveau: ["F", "M", "D"].includes(niv) ? niv : "M", document: String(l.document).trim(),
      question: String(l.question).trim(), bonne: txt(l.bonne_reponse),
      fausses: [l.fausse_1, l.fausse_2, l.fausse_3].map(txt),
      explication: String(l.explication).trim(),
      prio: norm(l.prioritaire) === "oui" // colonne « prioritaire » de la banque (décision du 09/12 : servies en premier)
    };
    if (!q.id || !q.question || !q.bonne || q.fausses.some((x) => !x)) continue;
    if (!statutsOk.includes(norm(l.statut))) continue;
    if (S.docsConnus && !S.docsActifs.has(q.document)) continue;
    banque.push(q);
  }
  S.banque = banque;
  S.parId = Object.fromEntries(banque.map((q) => [q.id, q]));
  const parNiv = { F: 0, M: 0, D: 0 };
  banque.forEach((q) => { parNiv[q.niveau]++; });
  $("resume-banque").textContent =
    `${S.lignes.length} lignes lues · ${banque.length} questions jouables` +
    ` (F ${parNiv.F} · M ${parNiv.M} · D ${parNiv.D}), dont ${banque.filter((q) => q.prio).length} prioritaires` +
    (inclureTri ? "\nMode prototype : les questions « à trier » sont incluses." : "") +
    (parNiv.F < 15 ? `\nAttention : ${parNiv.F} questions faciles seulement (15 à 20 conseillées pour le début de partie).` : "");
  $("creer").disabled = banque.length === 0;
  if (!banque.length) $("erreur").textContent = "Aucune question jouable : validez des questions dans le classeur ou cochez le mode prototype.";
}

// ---------------------------------------------------------------- 2. Création et accueil
$("creer").addEventListener("click", creerPartie);

async function creerPartie() {
  debloquerSon();
  S.nbEquipes = Number($("nb-equipes").value);
  S.nbManches = Number($("nb-manches").value);
  S.dureeMs = Math.round(Math.max(1, Number($("duree").value)) * 60000);
  S.seuilMax = Math.max(1, Number($("seuil-max").value));
  S.p = idAleatoire(10);
  S.cle = cleAnimateur();
  S.equipes = EQUIPES.slice(0, S.nbEquipes).map((e, i) => ({
    i, ...e, actif: false, restantes: new Set(), acquises: new Set(), ok: {}, extra: {}, gares: 0, seuil: 1, palier: 0,
    tunnelFin: 0, tgvFin: 0, ltvFin: 0, itcFin: 0, malusRecus: [], vote: null, votesEnAttente: 0, efxN: 0, rang: 1, compte: {}, retrait: 0
  }));
  const equipes = {};
  S.equipes.forEach((e) => { equipes[e.i] = { nom: e.nom, couleur: e.couleur, forme: e.forme, gares: 0, points: 0 }; });
  try {
    await fb.set(r(`parties/${S.p}`), { meta: { statut: "accueil", cree: maintenant(), nbEquipes: S.nbEquipes, nbManches: S.nbManches, manche: 1 }, equipes });
  } catch (e) {
    $("erreur").textContent = "Création refusée par la base : " + e.message;
    return;
  }
  // Partie en cours : c'est elle que rejoignent les QR codes fixes des tables et la télécommande.
  await fb.set(r(COURANTE), { p: S.p, t: maintenant() });
  S.statut = "accueil";
  ecouter();
  afficherAccueil();
}

/**
 * Nouvelle partie (télécommande ou bouton) : mêmes questions et mêmes réglages.
 * La banque est gardée dans la mémoire de cet onglet (sessionStorage : cet ordinateur seulement),
 * la page est rechargée pour repartir d'un état propre, puis la partie précédente est effacée de la base.
 */
function nouvellePartie() {
  if (!S.lignes) return;
  cumuler(); // les réponses de la partie précédente rejoignent le classement cumulé
  try {
    sessionStorage.setItem("pfx-relance", JSON.stringify({
      lignes: S.lignes, docsActifs: [...(S.docsActifs || [])], docsConnus: !!S.docsConnus, ancienne: S.p,
      reglages: { tri: $("inclure-tri").checked, equipes: $("nb-equipes").value, manches: $("nb-manches").value, duree: $("duree").value, seuil: $("seuil-max").value, paliers: S.palManuel ? lirePaliers() : null }
    }));
  } catch { alert("Impossible de garder la banque en mémoire : rechargez la page et le fichier Excel."); return; }
  location.reload();
}
$("nouvelle-accueil").addEventListener("click", () => { if (confirm("Vider la liste des téléphones et recommencer l'accueil (mêmes questions, mêmes réglages) ?")) nouvellePartie(); });
$("nouvelle").addEventListener("click", () => { if (confirm("Effacer cette partie et en préparer une nouvelle (mêmes questions, mêmes réglages) ?")) nouvellePartie(); });

// Au chargement : reprise après « Nouvelle partie ».
(async () => {
  const brut = sessionStorage.getItem("pfx-relance");
  if (!brut) return;
  sessionStorage.removeItem("pfx-relance");
  const x = JSON.parse(brut);
  S.lignes = x.lignes;
  S.docsActifs = new Set(x.docsActifs);
  S.docsConnus = x.docsConnus;
  $("inclure-tri").checked = x.reglages.tri;
  $("nb-equipes").value = x.reglages.equipes;
  $("nb-manches").value = x.reglages.manches;
  $("duree").value = x.reglages.duree;
  $("seuil-max").value = x.reglages.seuil;
  filtrerBanque();
  if (!S.banque.length) return;
  await creerPartie();
  if (x.reglages.paliers) { S.palManuel = true; ecrirePaliers(x.reglages.paliers); majPaliersAccueil(); }
  if (x.ancienne && x.ancienne !== S.p) fb.remove(r(`parties/${x.ancienne}`));
  // Le son du grand écran se réactive au premier clic (règle des navigateurs).
  document.addEventListener("pointerdown", debloquerSon, { once: true });
})();

/** Adresse FIXE d'une équipe (QR code imprimé sur la table) : le téléphone lit la partie en cours dans la base. */
function urlJoueur(i) { return `${RACINE}j/?e=${i}`; }
/** Clé de la télécommande, fixe pour cet ordinateur (le QR code de la télécommande ne change pas). */
function cleAnimateur() {
  let k = lire("pfx-cle-animateur");
  if (!k) { k = idAleatoire(12); ecrire("pfx-cle-animateur", k); }
  return k;
}

function afficherAccueil() {
  $("config").classList.add("cache");
  $("accueil").classList.remove("cache");
  const g = $("grille-equipes");
  g.replaceChildren();
  S.equipes.forEach((e) => {
    const c = document.createElement("div");
    c.className = "carte equipe-accueil";
    c.style.borderTopColor = e.couleur;
    c.innerHTML = `<div class="pastille-equipe"></div><div class="qr"></div><div class="url doux"></div>
      <div class="quai"></div><div><span class="nb-connectes">0</span> <span class="doux">téléphone(s)</span></div><ul></ul>`;
    const pe = c.querySelector(".pastille-equipe");
    pe.style.background = e.couleur; pe.textContent = `${e.forme} Équipe ${e.nom}`;
    c.querySelector(".url").textContent = urlJoueur(e.i);
    new QRCode(c.querySelector(".qr"), { text: urlJoueur(e.i), width: 180, height: 180, correctLevel: QRCode.CorrectLevel.M });
    c.dataset.equipe = e.i;
    g.append(c);
  });
  $("qr-telecommande").replaceChildren();
  new QRCode($("qr-telecommande"), { text: `${RACINE}telecommande/?k=${S.cle}`, width: 96, height: 96, correctLevel: QRCode.CorrectLevel.L });
  majAccueil();
}

function majAccueil() {
  if (S.statut !== "accueil") return;
  const doubles = voituresDoubles();
  let total = 0;
  S.equipes.forEach((e) => {
    const c = document.querySelector(`.equipe-accueil[data-equipe="${e.i}"]`);
    if (!c) return;
    const m = Object.values(S.joueurs).filter((j) => j.equipe === e.i && j.enLigne);
    total += m.length;
    c.querySelector(".nb-connectes").textContent = m.length;
    majQuai(c, e, m.slice().sort((a, b) => (a.num || 0) - (b.num || 0)), doubles);
    const ul = c.querySelector("ul");
    ul.replaceChildren(...m.map((j) => { const li = document.createElement("li"); li.textContent = `n° ${j.num || "…"} — ${j.pseudo || "Sans nom"}`; return li; }));
  });
  $("total-connectes").textContent = `${total} téléphone(s) connecté(s)`;
  $("demarrer").disabled = total === 0;
  majPaliersAccueil();
}

// Paliers d'équipe : valeur proposée selon les téléphones connectés, modifiable à la main.
// Nombre de paliers lié à la durée de la manche (décision du 05/12) : un champ par palier, créé à la demande.
const champsPaliers = () => [...$("pal-champs").querySelectorAll("input")];
/** Lit les paliers saisis ; les rend entiers, entre 1 et 99, strictement croissants. */
function lirePaliers() {
  const v = [];
  champsPaliers().forEach((c, k) => {
    const n = Math.round(Number(c.value)) || S.paliers[k] || (k ? v[k - 1] + 3 : 4);
    v.push(Math.max(k ? v[k - 1] + 1 : 1, Math.min(99, n)));
  });
  return v;
}
function ecrirePaliers(v) {
  const z = $("pal-champs");
  while (z.children.length > v.length) z.lastElementChild.remove();
  while (z.children.length < v.length) {
    const c = document.createElement("input");
    c.type = "number"; c.min = "1"; c.max = "99";
    c.addEventListener("input", () => { S.palManuel = true; majPaliersAccueil(); });
    c.addEventListener("change", () => ecrirePaliers(lirePaliers()));
    z.append(c, " ");
  }
  champsPaliers().forEach((c, k) => { c.value = v[k]; c.setAttribute("aria-label", `Palier ${k + 1}`); });
}
function majPaliersAccueil() {
  const actives = S.equipes.map((e) => membres(e).length).filter((n) => n > 0);
  const moyenne = actives.length ? actives.reduce((a, b) => a + b, 0) / actives.length : 0;
  const minutes = S.dureeMs / 60000;
  if (!S.palManuel) ecrirePaliers(paliersAuto(moyenne, minutes));
  const n = champsPaliers().length;
  const duree = `${n} palier${n > 1 ? "s" : ""} pour ${minutes.toLocaleString("fr-FR")} min`;
  $("pal-mode").textContent = S.palManuel
    ? `${duree} — valeurs modifiées à la main.`
    : actives.length
      ? `Automatique : ${duree}, ${moyenne.toLocaleString("fr-FR", { maximumFractionDigits: 1 })} téléphone(s) par équipe en moyenne.`
      : `Automatique : ${duree}, en attente des téléphones.`;
  $("pal-auto").classList.toggle("cache", !S.palManuel);
  $("pal-moins").disabled = n <= 1;
  $("pal-plus").disabled = n >= 12;
}
$("pal-plus").addEventListener("click", () => {
  const v = lirePaliers();
  const pas = v.length > 1 ? v[v.length - 1] - v[v.length - 2] : 4;
  v.push(Math.min(99, v[v.length - 1] + pas));
  S.palManuel = true; ecrirePaliers(v); majPaliersAccueil();
});
$("pal-moins").addEventListener("click", () => {
  const v = lirePaliers();
  if (v.length > 1) v.pop();
  S.palManuel = true; ecrirePaliers(v); majPaliersAccueil();
});
$("pal-auto").addEventListener("click", () => { S.palManuel = false; majPaliersAccueil(); });

// ---------------------------------------------------------------- 3. Écoutes Firebase
function ecouter() {
  fb.onValue(r(`parties/${S.p}/joueurs`), (snap) => {
    const vus = snap.val() || {};
    for (const [id, v] of Object.entries(vus)) {
      let J = S.joueurs[id];
      if (!J) {
        J = S.joueurs[id] = {
          id, score: 0, n: 0, courant: null, rates: new Set(),
          malus: 0, fxFin: 0, fxN: 0, protegeFin: 0, aiguillage: false, doubleVoie: false, annonce: false, correspondance: false, secoursFin: 0, versCarte: 0, fxCode: null, offre: null, offreN: 0, cf: false, compte: {}
        };
        if (!v.num) { v.num = S.prochainNum++; fb.set(r(`parties/${S.p}/joueurs/${id}/num`), v.num); }
        else S.prochainNum = Math.max(S.prochainNum, v.num + 1);
      }
      const etaitEnLigne = J.enLigne;
      J.equipe = Number(v.equipe); J.pseudo = v.pseudo || ""; J.num = v.num; J.enLigne = !!v.enLigne;
      // Arrivée ou retour pendant la course : lui donner une question s'il n'en a pas.
      if (S.statut === "en_cours" && J.enLigne && !etaitEnLigne && !J.courant && S.equipes[J.equipe]?.actif) distribuer(id);
    }
    majAccueil();
    if (S.statut === "en_cours") { S.equipes.forEach((E) => { if (E.actif) { verifierPalier(E); majAide(E); } }); }
  });
  fb.onChildAdded(r(`parties/${S.p}/rep`), (s) => surReponse(s.key, s.val()));
  fb.onChildChanged(r(`parties/${S.p}/rep`), (s) => surReponse(s.key, s.val()));
  fb.onChildAdded(r(`parties/${S.p}/choix`), (s) => surChoixCarte(s.key, s.val()));
  fb.onChildChanged(r(`parties/${S.p}/choix`), (s) => surChoixCarte(s.key, s.val()));
  fb.onChildAdded(r(`parties/${S.p}/votes`), (s) => surVotes(Number(s.key), s.val()));
  fb.onChildChanged(r(`parties/${S.p}/votes`), (s) => surVotes(Number(s.key), s.val()));
  fb.onChildAdded(r(`parties/${S.p}/cmd`), (s) => {
    const c = s.val() || {};
    fb.remove(s.ref);
    if (c.k !== S.cle) return;
    if (c.a === "demarrer") demarrer();
    else if (c.a === "pause") pause();
    else if (c.a === "reprendre") reprendre();
    else if (c.a === "suivante") mancheSuivante();
    else if (c.a === "terminer") terminer("Partie arrêtée par l'animateur");
    else if (c.a === "nouvelle") nouvellePartie();
  });
}

// ---------------------------------------------------------------- 4. Départ et manches
$("demarrer").addEventListener("click", demarrer);
$("suivante").addEventListener("click", mancheSuivante);

function demarrer() {
  if (S.statut !== "accueil") return;
  S.paliers = lirePaliers(); // valeurs de l'accueil (auto ou saisies), figées pour la partie
  ecrirePaliers(S.paliers);
  // Un ordre par niveau, commun à toutes les équipes : questions prioritaires d'abord (09/12), puis les autres, chacune dans un ordre aléatoire.
  S.ordres = { F: [], M: [], D: [] };
  for (const q of [...melanger(S.banque.filter((x) => x.prio)), ...melanger(S.banque.filter((x) => !x.prio))]) S.ordres[q.niveau].push(q.id);
  let actives = 0;
  for (const e of S.equipes) {
    const n = Object.values(S.joueurs).filter((j) => j.equipe === e.i && j.enLigne).length;
    if (n === 0) { e.actif = false; continue; }
    actives++;
    e.actif = true;
    e.nbTel = n;
    e.seuil = Math.min(S.seuilMax, n);
    membres(e).sort((a, b) => b.num - a.num).forEach((J, k) => { J.wagon = k; }); // même place qu'à l'accueil
    // Pool « glissant » : quelques questions en jeu à la fois ; chaque question acquise est remplacée.
    e.fenetre = Math.min(S.banque.length, Math.max(RESERVE_MIN, Math.round(n * 1.5)));
    e.curseurs = { F: 0, M: 0, D: 0 };
    alimenter(e);
  }
  if (actives === 0) { alert("Aucun téléphone connecté : impossible de démarrer."); return; }
  S.statut = "en_cours";
  S.manche = 1;
  S.finPrevue = maintenant() + S.dureeMs;
  ecrireMeta();
  ecrireEquipes();
  son("depart");
  $("accueil").classList.add("cache");
  $("course").classList.remove("cache");
  construirePistes();
  evenement(`Départ de la manche 1 sur ${S.nbManches} !`);
  for (const id of Object.keys(S.joueurs)) {
    const J = S.joueurs[id];
    if (J.enLigne && S.equipes[J.equipe]?.actif) distribuer(id);
  }
}

function finDeManche() {
  if (S.manche >= S.nbManches) { terminer("Coup de sifflet final : temps écoulé"); return; }
  S.statut = "intermanche";
  S.restantMs = 0;
  arreterEffets();
  const cl = classement();
  const ratees = plusRatees(3);
  ecrireMeta({ classement: cl, ratees });
  son("palier");
  $("chrono").textContent = `FIN MANCHE ${S.manche}`;
  $("course").classList.add("cache");
  $("intermanche").classList.remove("cache");
  $("titre-intermanche").textContent = `Fin de la manche ${S.manche} sur ${S.nbManches}`;
  // Podium de la manche (décision du 05/12 : à la fin de chaque manche, pas seulement la dernière).
  $("im-podium-titre").textContent = `Classement de la manche ${S.manche}`;
  $("im-podium-pix").replaceChildren(podiumEl(cl));
  remplirRatees($("im-ratees"), ratees);
}

function mancheSuivante() {
  if (S.statut !== "intermanche") return;
  S.manche++;
  S.statut = "en_cours";
  S.finPrevue = maintenant() + S.dureeMs;
  /*
   * Chaque manche est un match indépendant (décision du 04/12) : bonnes réponses, points, gares, paliers et flamme
   * repartent de zéro ; seul le classement de chaque manche compte. Les questions déjà acquises par une équipe
   * ne lui reviennent pas (E.acquises).
   */
  for (const [id, J] of Object.entries(S.joueurs)) {
    J.score = 0; J.base = 0; J.versCarte = 0; J.compte = {};
    fb.update(r(`parties/${S.p}/joueurs/${id}`), { score: 0, base: 0 });
  }
  for (const E of S.equipes) {
    E.palier = 0; E.votesEnAttente = 0; E.gares = 0; E.retrait = 0; E.compte = {}; E.ptsVus = 0; E.depuis = 0;
    // Reprises (décisions du 03/12, revue le 09/12) : les questions où l'équipe s'est trompée pendant la manche,
    // même acquises ensuite, reviennent pour vérifier la compréhension ; les moins bien réussies d'abord
    // (taux de réussite de la partie, toutes équipes). Au plus la moitié de la réserve : le reste est fait
    // de questions nouvelles pour l'équipe (variété), prioritaires d'abord.
    const taux = (q) => { const s = S.stats[q] || { ok: 0, ko: 0 }; return s.ok / ((s.ok + s.ko) || 1); };
    const reprises = Object.keys(E.koManche || {}).filter((q) => S.parId[q])
      .sort((a, b) => taux(a) - taux(b) || E.koManche[b] - E.koManche[a])
      .slice(0, Math.ceil((E.fenetre || 0) / 2));
    reprises.forEach((q) => E.acquises.delete(q));
    E.reprises = new Set(reprises);
    E.koManche = {};
    E.restantes = new Set(reprises); E.ok = {}; E.extra = {};
    // Le tirage repart du début de la liste (prioritaires d'abord) : les questions déjà acquises sont sautées, celles
    // distribuées mais jamais acquises (fin de manche avant d'y répondre) ne sont pas perdues.
    E.curseurs = { F: 0, M: 0, D: 0 };
    reprises.forEach((q) => { E.ok[q] = new Set(); E.extra[q] = 0; });
    if (E.actif) { alimenter(E); majAide(E); }
  }
  ecrireEquipes();
  ecrireMeta({ classement: null, ratees: null });
  $("intermanche").classList.add("cache");
  $("course").classList.remove("cache");
  majPistes();
  son("depart");
  evenement(`Départ de la manche ${S.manche} sur ${S.nbManches} !`);
  // Nouvelle question pour tout le monde (aucune question de la manche précédente ne reste affichée).
  for (const [id, J] of Object.entries(S.joueurs)) if (J.enLigne && S.equipes[J.equipe]?.actif) distribuer(id);
}

/**
 * Fin de manche : tous les bonus, malus, effets d'équipe, votes et cartes en cours sont arrêtés
 * (rien n'est reporté sur la manche suivante, les téléphones retrouvent un affichage complet).
 */
function arreterEffets() {
  for (const J of Object.values(S.joueurs)) {
    if (J.cf) leverArret(J);
    Object.assign(J, { aiguillage: false, doubleVoie: false, annonce: false, correspondance: false, secoursFin: 0, protegeFin: 0,
      fxFin: 0, fxCode: null, offre: null, courant: null, ancien: null });
  }
  for (const E of S.equipes) {
    Object.assign(E, { tunnelFin: 0, tgvFin: 0, ltvFin: 0, itcFin: 0, malusRecus: [], vote: null, votesEnAttente: 0, declencheur: null, aideCle: undefined });
  }
  const maj = { bonus: null, fx: null, choix: null, votes: null };
  for (const E of S.equipes) { maj[`equipes/${E.i}/efx`] = null; maj[`equipes/${E.i}/vote`] = null; maj[`equipes/${E.i}/cf`] = null; maj[`equipes/${E.i}/aide`] = null; }
  fb.update(r(`parties/${S.p}`), maj);
  majPistes();
}

/** Minuterie d'un effet : sans suite si la manche a changé ou si la partie est finie entre-temps. */
function plusTard(ms, f) {
  const m = S.manche;
  setTimeout(() => { if (S.manche === m && S.statut !== "intermanche" && S.statut !== "fini") f(); }, ms);
}

function ecrireMeta(extra = {}) {
  fb.update(r(`parties/${S.p}/meta`), {
    statut: S.statut, finPrevue: S.finPrevue, finServeur: S.finPrevue + S.decalage, restantMs: S.restantMs, dureeMs: S.dureeMs,
    manche: S.manche, nbManches: S.nbManches, nbActives: S.equipes.filter((e) => e.actif).length, paliers: S.paliers, ...extra
  });
}

/** Niveaux autorisés pour les nouvelles questions d'une équipe. */
function niveauxPermis(E) {
  const total = Object.values(S.joueurs).filter((j) => j.equipe === E.i).reduce((a, j) => a + j.score, 0);
  const moyenne = total / (E.nbTel || 1);
  return PALIERS_NIVEAU.find((p) => moyenne < p.jusqua).niveaux;
}

/**
 * Prend la prochaine question d'un niveau qui n'est pas déjà en jeu dans l'équipe.
 * Une question acquise par l'équipe (assez de bonnes réponses) ne lui revient jamais, sauf si `recycler`
 * (toute la banque est épuisée). Une question ratée reste en jeu jusqu'à son acquisition.
 */
function prochaineDuNiveau(E, niv, recycler = false) {
  const liste = S.ordres[niv];
  for (let k = 0; k < liste.length; k++) {
    const id = liste[E.curseurs[niv] % liste.length];
    E.curseurs[niv]++;
    if (!E.restantes.has(id) && (recycler || !E.acquises.has(id))) return id;
  }
  return null;
}

/** Complète le pool en jeu d'une équipe : niveaux autorisés d'abord, puis les autres. */
function alimenter(E) {
  while (E.restantes.size < E.fenetre) {
    const permis = melanger(niveauxPermis(E));
    let id = null;
    for (const niv of permis) { id = prochaineDuNiveau(E, niv); if (id) break; }
    // Niveau autorisé vide ou épuisé : on prend dans les autres niveaux.
    if (!id) for (const niv of ["F", "M", "D"]) { id = prochaineDuNiveau(E, niv); if (id) break; }
    // Toute la banque acquise par l'équipe (cas extrême) : les questions acquises reviennent plutôt que rien.
    if (!id) for (const niv of ["F", "M", "D"]) { id = prochaineDuNiveau(E, niv, true); if (id) break; }
    if (!id) break;
    E.restantes.add(id);
    E.ok[id] = new Set();
    E.extra[id] = 0;
  }
}

// ---------------------------------------------------------------- 5. Points, classement, position
/** Points = questions acquises × seuil ÷ téléphones (une petite table n'est ni avantagée ni pénalisée), moins les retraits de Travaux sur la voie. */
function points(E) { return E.actif && E.nbTel ? Math.max(0, (E.gares * E.seuil) / E.nbTel - (E.retrait || 0)) : 0; }

function classement() {
  return rangs().map((e) => ({ e: e.i, nom: e.nom, forme: e.forme, couleur: e.couleur, gares: e.gares, points: Math.round(points(e) * 10) / 10 }));
}

/**
 * Équipes actives triées par points. À égalité, l'équipe qui a atteint ce total la première est devant
 * (décision du 04/12) ; `e.depuis` = moment où son total a changé pour la dernière fois.
 * e.ordre = place (1 à n, sans ex æquo) : affichage ET règles de cartes (décision du 04/12) ; e.rang = rang avec ex æquo (gardé pour info).
 */
function rangs() {
  const t0 = maintenant();
  for (const e of S.equipes) {
    const p = Math.round(points(e) * 10);
    if (p !== e.ptsVus) { e.ptsVus = p; e.depuis = t0; }
  }
  const t = S.equipes.filter((e) => e.actif).sort((a, b) => points(b) - points(a) || (a.depuis || 0) - (b.depuis || 0) || a.i - b.i);
  t.forEach((e, k) => { e.rang = k > 0 && points(e) === points(t[k - 1]) ? t[k - 1].rang : k + 1; e.ordre = k + 1; });
  return t;
}
/** Adversaires de la moitié haute du classement (au moins le meilleur adversaire). */
function adversairesDeTete(E) {
  const t = rangs();
  const moitie = Math.ceil(t.length / 2);
  const haut = t.slice(0, moitie).filter((x) => x !== E);
  return haut.length ? haut : t.filter((x) => x !== E).slice(0, 1);
}
function estMoitieBasse(E) {
  const t = rangs();
  return t.length > 1 && t.indexOf(E) >= Math.ceil(t.length / 2);
}

function resteMs() {
  if (S.statut === "pause") return S.restantMs;
  if (S.statut === "intermanche" || S.statut === "fini") return 0;
  return Math.max(0, S.finPrevue - maintenant());
}

/** Position du train (0 à 1) : chaque manche est une course ; l'équipe en tête arrive au terminus à la fin de la manche. */
function position(E) {
  const tete = Math.max(0, ...S.equipes.map(points));
  if (!tete) return 0;
  const ecoule = S.statut === "fini" ? 1 : Math.min(1, (S.dureeMs - resteMs()) / S.dureeMs);
  return ecoule * (points(E) / tete);
}

function ecrireEquipes() {
  // Ordre d'arrivée (1er à dernier) pour les locomotives affichées sur les téléphones.
  const ordre = rangs().map((e) => e.i);
  const cle = ordre.join(",");
  if (cle !== S.ordreVu) { S.ordreVu = cle; fb.set(r(`parties/${S.p}/meta/ordre`), ordre); }
  const maj = {};
  for (const e of S.equipes) {
    const p = `${e.i}/`;
    maj[p + "gares"] = e.gares; maj[p + "points"] = Math.round(points(e) * 10) / 10; maj[p + "actif"] = e.actif;
    maj[p + "seuil"] = e.seuil; maj[p + "palier"] = e.palier; maj[p + "flamme"] = flamme(e); maj[p + "flammeN"] = flammeN(e); maj[p + "flammeT"] = membres(e).length; maj[p + "rang"] = e.actif ? e.rang : null; maj[p + "ordre"] = e.actif ? e.ordre : null;
  }
  fb.update(r(`parties/${S.p}/equipes`), maj);
}

// ---------------------------------------------------------------- 6. Questions et réponses
/** Choisit et envoie la prochaine question d'un téléphone. */
function distribuer(id) {
  const J = S.joueurs[id];
  const E = S.equipes[J.equipe];
  if (!E || !E.actif || S.statut === "fini") return;
  J.n += 1;
  // Une question déjà réussie par ce téléphone ne lui revient pas : les bonnes réponses viennent de téléphones différents.
  const dispo = [...E.restantes].filter((q) => !E.ok[q].has(id));
  if (!dispo.length) {
    J.courant = null;
    fb.set(r(`parties/${S.p}/q/${id}`), { n: J.n, attente: true });
    return;
  }
  // Une question déjà vue par ce téléphone ne revient qu'après ECART_RETOUR autres questions ; si aucune ne convient
  // (petite banque), on prend la plus ancienne. Ensuite, les questions ratées sont tirées plus souvent.
  J.tirage = (J.tirage || 0) + 1;
  J.vues = J.vues || {};
  const ecart = (q) => (J.vues[q] ? J.tirage - J.vues[q] - 1 : Infinity);
  let choix = dispo.filter((q) => ecart(q) >= ECART_RETOUR);
  if (!choix.length) choix = [dispo.reduce((a, b) => (ecart(b) > ecart(a) ? b : a))];
  const poids = choix.map((q) => (J.rates.has(q) ? 3 : 1));
  let x = Math.random() * poids.reduce((a, b) => a + b, 0);
  let qid = choix[choix.length - 1];
  for (let k = 0; k < choix.length; k++) { x -= poids[k]; if (x < 0) { qid = choix[k]; break; } }
  J.vues[qid] = J.tirage;
  J.ancien = null;
  envoyerQuestion(J, qid);
}

/** Écrit la question du téléphone ; Sillon prioritaire en attente : une mauvaise proposition en moins. */
function envoyerQuestion(J, qid) {
  const E = S.equipes[J.equipe];
  const Q = S.parId[qid];
  let fausses = Q.fausses;
  const reduite = J.aiguillage;
  if (reduite) { fausses = melanger(fausses).slice(0, 2); J.aiguillage = false; finBonus(J.id); }
  const props = melanger([Q.bonne, ...fausses]);
  J.courant = { n: J.n, qid, bonne: props.indexOf(Q.bonne), reduite, envoi: maintenant() };
  fb.set(r(`parties/${S.p}/q/${J.id}`), { n: J.n, texte: Q.question, props, nbOk: nbOk(E, qid), seuil: E.seuil });
}

/**
 * Sillon prioritaire choisi : la question suivante est déjà partie vers le téléphone (envoyée avant le choix de la carte).
 * Elle est renvoyée tout de suite avec 3 propositions. Si une réponse arrive quand même sur l'ancienne version
 * (cas rare), elle est acceptée et le bonus reste pour la question d'après.
 */
function reduireCourante(J) {
  const c = J.courant;
  if (!c || c.reduite || c.rejeu) return;
  J.ancien = { n: c.n, bonne: c.bonne };
  J.n += 1;
  envoyerQuestion(J, c.qid);
}

function nbOk(E, qid) { return (E.ok[qid]?.size || 0) + (E.extra[qid] || 0); }

function surReponse(id, v) {
  const J = S.joueurs[id];
  if (!J || !v || !J.courant || S.statut !== "en_cours") return;
  let { qid, bonne, envoi } = J.courant;
  if (J.ancien && v.n === J.ancien.n) {
    // Réponse donnée sur la version à 4 propositions juste avant l'arrivée de la version réduite.
    bonne = J.ancien.bonne;
    J.aiguillage = true;
    fb.set(r(`parties/${S.p}/bonus/${id}`), { code: "B1", duree: 0, t: maintenant() });
  } else if (v.n !== J.courant.n) return;
  J.ancien = null;
  J.courant = null;
  const E = S.equipes[J.equipe];
  const Q = S.parId[qid];
  const juste = Number(v.choix) === bonne;
  journaliser(J, E, Q, juste, v, envoi);
  const st = (S.stats[qid] = S.stats[qid] || { ok: 0, ko: 0 });
  let voieLibre = false, carte = null;
  if (juste) {
    st.ok++;
    J.score++;
    J.rates.delete(qid);
    if (E.restantes.has(qid)) {
      E.ok[qid].add(id);
      if (E.tgvFin > maintenant()) E.extra[qid]++;          // TGV : la bonne réponse compte double
      if (J.doubleVoie) { E.extra[qid] = E.seuil; J.doubleVoie = false; finBonus(id); } // Double voie
      if (nbOk(E, qid) >= E.seuil) { E.restantes.delete(qid); E.acquises.add(qid); E.gares++; voieLibre = true; alimenter(E); }
    }
    liberer(E, id); // Arrêt absolu d'un coéquipier levé par cette bonne réponse
    // Une carte toutes les 3 bonnes réponses ; 2 seulement avec Correspondance (sans nouvelle Correspondance dans l'offre).
    J.versCarte++;
    if (J.versCarte >= (J.correspondance ? 2 : CARTE_TOUTES_LES)) {
      const exclu = J.correspondance ? ["B5"] : [];
      if (J.correspondance) { J.correspondance = false; finBonus(id); }
      J.versCarte = 0;
      carte = offrirCarte(J, exclu);
    }
  } else {
    st.ko++; // l'erreur compte toujours dans le classement des questions difficiles, même rattrapée
    E.koManche = E.koManche || {}; E.koManche[qid] = (E.koManche[qid] || 0) + 1; // reprise à la manche suivante
    J.rates.add(qid);
    // Annonce anticipée : la même question est rejouée aussitôt, sans la proposition choisie.
    if (J.annonce && S.statut === "en_cours") {
      J.annonce = false;
      finBonus(id);
      J.courant = { n: v.n, qid, bonne, rejeu: true };
      fb.set(r(`parties/${S.p}/ret/${id}`), { n: v.n, juste: false, rejouer: true, exclu: Number(v.choix), t: maintenant() });
      evenement(`${etiquette(J)} : ANNONCE ANTICIPÉE, deuxième essai`);
      return;
    }
  }
  fb.set(r(`parties/${S.p}/ret/${id}`), { n: v.n, juste, bonne, explication: Q.explication || "", voieLibre, carte });
  fb.set(r(`parties/${S.p}/joueurs/${id}/score`), J.score);
  verifierPalier(E, id);
  majAide(E);
  ecrireEquipes();
  majPistes();
  distribuer(id);
  if (voieLibre) relancerAttentes(E);
}

function relancerAttentes(E) {
  for (const [id, J] of Object.entries(S.joueurs)) if (J.equipe === E.i && J.enLigne && !J.courant) distribuer(id);
}

// ---------------------------------------------------------------- 7. Cartes individuelles
function tirer(codes, poids) {
  let x = Math.random() * poids.reduce((a, b) => a + b, 0);
  for (let k = 0; k < codes.length; k++) { x -= poids[k]; if (x < 0) return codes[k]; }
  return codes[codes.length - 1];
}
const BONUS = Object.keys(CARTES).filter((c) => CARTES[c].type === "bonus");
const MALUS = Object.keys(CARTES).filter((c) => CARTES[c].type === "malus");

/**
 * Tirage équilibré (décision du 04/12) : toutes les cartes ont la même chance au départ de la manche.
 * `compte` = nombre de fois où chaque carte a été jouée (par ce téléphone, ou par cette équipe pour les cartes d'équipe).
 * Une carte jouée 2 fois de plus que la moins jouée n'est plus proposée tant que celle-ci n'a pas rattrapé ;
 * parmi les cartes proposables, la moins jouée a deux fois plus de chances.
 * Le minimum se calcule sur toutes les cartes autorisées, avant de retirer celles déjà dans l'offre (`exclu`).
 */
function tirerEquilibre(compte, codes, exclu = []) {
  if (!codes.length) return null;
  const n = (c) => compte[c] || 0;
  const min = Math.min(...codes.map(n));
  const l = codes.filter((c) => n(c) <= min + 1 && !exclu.includes(c));
  return l.length ? tirer(l, l.map((c) => (n(c) === min ? 2 : 1))) : null;
}

/** 3 cartes : 1 bonus, 1 malus, 1 au hasard (toutes différentes ; moins de 3 si l'équilibre l'impose). */
function offrirCarte(J, exclus = []) {
  // Secours n'a de sens qu'avec au moins un coéquipier.
  const seul = membres(S.equipes[J.equipe]).length < 2;
  const permis = BONUS.filter((c) => !exclus.includes(c) && !(c === "B6" && seul));
  // Arrêt absolu seulement s'il existe une équipe adverse d'au moins 2 téléphones (sinon personne ne peut libérer).
  const malusPermis = MALUS.filter((c) => c !== "CF" || ciblesArret(S.equipes[J.equipe]).length > 0);
  const tirerBonus = (exclu) => tirerEquilibre(J.compte, permis, exclu);
  const tirerMalus = (exclu) => tirerEquilibre(J.compte, malusPermis, exclu);
  let cartes = [tirerBonus([])];
  cartes.push(tirerMalus(cartes));
  cartes.push(Math.random() < 0.5 ? tirerBonus(cartes) || tirerMalus(cartes) : tirerMalus(cartes) || tirerBonus(cartes));
  cartes = cartes.filter(Boolean);
  J.offreN++;
  J.offre = { n: J.offreN, cartes: melanger(cartes) }; // pas de limite de temps (13/12) ; offre annulée en fin de manche
  return { n: J.offre.n, cartes: J.offre.cartes };
}

function surChoixCarte(id, v) {
  const J = S.joueurs[id];
  if (!J || !v || !J.offre || v.n !== J.offre.n || !J.offre.cartes.includes(v.code)) return;
  if (S.statut === "fini") { J.offre = null; return; }
  J.offre = null;
  J.compte[v.code] = (J.compte[v.code] || 0) + 1; // tirage équilibré (y compris carte tirée au sort faute de choix)
  const C = CARTES[v.code];
  if (C.type === "bonus") jouerBonus(id, v.code);
  else jouerMalus(J, v.code);
}

function jouerBonus(id, code) {
  const J = S.joueurs[id];
  // Un seul bonus en attente : le nouveau remplace l'ancien.
  J.aiguillage = code === "B1";
  J.doubleVoie = code === "B3";
  J.annonce = code === "B4";
  J.correspondance = code === "B5";
  J.secoursFin = 0;
  if (code === "B2") J.protegeFin = maintenant() + CARTES.B2.duree;
  fb.set(r(`parties/${S.p}/bonus/${id}`), { code, duree: CARTES[code].duree || 0, t: maintenant() });
  evenement(`${etiquette(J)} active ${CARTES[code].nom.toUpperCase()}`);
  if (code === "B1") reduireCourante(J);
  if (code === "B6") {
    // Secours : dépanne tout de suite le coéquipier le plus gêné ; sinon reste prêt 30 s.
    const t = maintenant();
    const genes = membres(S.equipes[J.equipe]).filter((V) => V !== J && (V.cf || V.fxFin > t)).sort((a, b) => b.fxFin - a.fxFin);
    if (genes.length) depanner(genes[0], J);
    else J.secoursFin = t + CARTES.B6.duree;
  }
}
function finBonus(id) { fb.remove(r(`parties/${S.p}/bonus/${id}`)); }

/** Secours : fin immédiate du malus subi par V (y compris l'arrêt absolu), grâce au coéquipier S. */
function depanner(V, Sauveteur) {
  if (V.cf) leverArret(V);
  V.fxFin = 0;
  fb.set(r(`parties/${S.p}/fx/${V.id}`), { n: V.fxN, code: V.fxCode || "M1", fini: true, par: Sauveteur.pseudo || `n° ${Sauveteur.num}` });
  // Le sauveteur est prévenu (et son bandeau « Secours prêt » disparaît).
  fb.set(r(`parties/${S.p}/bonus/${Sauveteur.id}`), { code: "B6", fait: V.pseudo || `n° ${V.num}`, t: maintenant() });
  evenement(`${etiquette(Sauveteur)} dépanne ${etiquette(V)} : SECOURS !`);
  const w = wagonDe(V);
  animer(w, "evite");
  etiquetteFx(V.equipe, w, "SECOURS !", true, false);
}
/** Un coéquipier de V a un Secours prêt : il intervient dès l'impact du malus. */
function secoursPret(V) {
  const t = maintenant();
  const Sv = membres(S.equipes[V.equipe]).find((x) => x !== V && x.secoursFin > t);
  if (!Sv) return;
  Sv.secoursFin = 0;
  plusTard(AVERTISSEMENT_MS + 400, () => depanner(V, Sv));
}

/**
 * Malus individuel : équipe visée tirée automatiquement dans la moitié haute du classement ;
 * dans cette équipe, téléphone en ligne sans effet en cours et le moins visé jusqu'ici.
 */
/** Équipes que l'Arrêt absolu peut viser : au moins 2 téléphones (un coéquipier peut libérer), moitié haute d'abord. */
function ciblesArret(E) {
  const ok = (x) => x !== E && membres(x).length >= 2;
  const haut = adversairesDeTete(E).filter(ok);
  return haut.length ? haut : rangs().filter(ok);
}

function jouerMalus(J, code) {
  const E = S.equipes[J.equipe];
  const t = maintenant();
  for (const C of melanger(code === "CF" ? ciblesArret(E) : adversairesDeTete(E))) {
    const cibles = Object.values(S.joueurs).filter((x) => x.equipe === C.i && x.enLigne && x.fxFin < t);
    if (!cibles.length) continue;
    const min = Math.min(...cibles.map((x) => x.malus));
    const V = melanger(cibles.filter((x) => x.malus === min))[0];
    V.malus++;
    const de = { e: E.i, nom: J.pseudo || `n° ${J.num}` };
    V.fxN++;
    if (V.protegeFin > t || C.tunnelFin > t) {
      fb.set(r(`parties/${S.p}/fx/${V.id}`), { n: V.fxN, code, de, esquive: true });
      evenement(`${etiquette(J)} envoie ${CARTES[code].nom.toUpperCase()} à ${etiquette(V)}… évité grâce au tunnel !`);
      chocWagon(V, code, true);
      return;
    }
    const duree = code === "CF" ? CARTES.CF.duree : CARTES[code].duree;
    V.fxFin = t + AVERTISSEMENT_MS + duree;
    V.fxCode = code;
    fb.set(r(`parties/${S.p}/fx/${V.id}`), { n: V.fxN, code, de, duree });
    secoursPret(V);
    son("malus");
    evenement(`${etiquette(J)} envoie ${CARTES[code].nom.toUpperCase()} à ${etiquette(V)}`);
    chocWagon(V, code, false);
    if (code === "M4") freinage(V);
    if (code === "CF") arretAbsolu(V);
    return;
  }
  evenement(`${etiquette(J)} : ${CARTES[code].nom} sans cible disponible`);
}

/** FU : la question en cours est perdue (pas comptée fausse) ; une autre arrive après le freinage. */
function freinage(V) {
  plusTard(AVERTISSEMENT_MS, () => {
    V.courant = null;
    V.n++;
    fb.set(r(`parties/${S.p}/q/${V.id}`), { n: V.n, frein: true });
    plusTard(CARTES.M4.duree, () => { if (!V.courant) distribuer(V.id); });
  });
}

/** Arrêt absolu : levé par la prochaine bonne réponse d'un coéquipier, ou après 10 s. */
function arretAbsolu(V) {
  V.cf = true;
  const E = S.equipes[V.equipe];
  fb.set(r(`parties/${S.p}/equipes/${E.i}/cf`), { id: V.id, nom: V.pseudo || `n° ${V.num}` });
  V.cfMinuterie = setTimeout(() => leverArret(V), AVERTISSEMENT_MS + CARTES.CF.duree);
}
function liberer(E, idQuiRepond) {
  for (const V of Object.values(S.joueurs)) {
    if (V.cf && V.equipe === E.i && V.id !== idQuiRepond) {
      leverArret(V);
      fb.set(r(`parties/${S.p}/fx/${V.id}`), { n: V.fxN, code: "CF", fini: true });
      evenement(`${etiquette(V)} libéré par un coéquipier`);
    }
  }
}
function leverArret(V) {
  if (!V.cf) return;
  V.cf = false;
  V.fxFin = 0;
  clearTimeout(V.cfMinuterie);
  if (!Object.values(S.joueurs).some((x) => x.cf && x.equipe === V.equipe)) fb.remove(r(`parties/${S.p}/equipes/${V.equipe}/cf`));
}

// ---------------------------------------------------------------- 8. Paliers, votes et cartes d'équipe
/** Bonnes réponses du téléphone depuis le début de la manche : les paliers repartent de zéro à chaque manche. */
function scoreManche(j) { return j.score - (j.base || 0); }
function membres(E) { return Object.values(S.joueurs).filter((j) => j.equipe === E.i && j.enLigne); }

/**
 * Remplissage de la flamme (0 à 1) : moyenne de l'avancée de chaque téléphone vers le palier en cours,
 * chacun plafonné à 100 %. Elle se remplit à chaque bonne réponse (même avec un seul téléphone)
 * et n'atteint 1 que lorsque TOUS les téléphones ont atteint le palier.
 */
function flamme(E) {
  if (!E.actif) return 0;
  if (E.palier >= S.paliers.length) return 1;
  const m = membres(E);
  if (!m.length) return 0;
  const avant = E.palier ? S.paliers[E.palier - 1] : 0, cible = S.paliers[E.palier];
  const part = (j) => Math.max(0, Math.min(1, (scoreManche(j) - avant) / (cible - avant)));
  return m.reduce((s, j) => s + part(j), 0) / m.length;
}
function flammeN(E) {
  if (!E.actif || E.palier >= S.paliers.length) return membres(E).length;
  return membres(E).filter((j) => scoreManche(j) >= S.paliers[E.palier]).length;
}
/** Traits de vitesse sur la voie d'une équipe (palier, TGV, tunnel). */
function vitessePiste(E, couleur) {
  const v = document.querySelector(`.piste[data-equipe="${E.i}"] .voie`);
  if (v) traitsVitesse(couleur, v);
}

function verifierPalier(E, idDeclencheur) {
  while (E.palier < S.paliers.length && flamme(E) >= 1) {
    E.palier++;
    son("palier");
    vitessePiste(E, "#ffd23f");
    S.bandeau = `🚂 Équipe ${E.nom} franchit le palier ${E.palier} : carte d'équipe !`;
    S.bandeauJusqua = maintenant() + 5000;
    evenement(`🚂 ${E.forme} ${E.nom} franchit le palier ${E.palier} : vote d'une carte d'équipe`);
    E.votesEnAttente++;
    E.declencheur = idDeclencheur || null;
  }
  if (!E.vote && E.votesEnAttente > 0) lancerVote(E);
}

/** Message d'entraide : un seul téléphone manque pour franchir le palier. */
function majAide(E) {
  let aide = null;
  const m = membres(E);
  if (E.actif && E.palier < S.paliers.length && m.length >= 2) {
    const manquants = m.filter((j) => scoreManche(j) < S.paliers[E.palier]);
    if (manquants.length === 1) {
      const j = manquants[0];
      aide = { id: j.id, nom: j.pseudo || `n° ${j.num}`, manque: S.paliers[E.palier] - scoreManche(j), palier: E.palier + 1 };
    }
  }
  const cle = JSON.stringify(aide);
  if (cle !== E.aideCle) { E.aideCle = cle; fb.set(r(`parties/${S.p}/equipes/${E.i}/aide`), aide); }
}

function lancerVote(E) {
  E.votesEnAttente--;
  // Travaux sur la voie et ITC jamais proposés à l'équipe en tête (décisions du 04/12 : ces cartes semblent la viser elle-même).
  // Il lui reste Tunnel long et TGV : son vote n'a que 2 cartes.
  rangs();
  const sansLtv = ["E1", "E2", "E5", "E7"].filter((c) => !((c === "E5" || c === "E7") && E.ordre === 1));
  // Rattrapage : pour une équipe de la moitié basse, l'une des 3 cartes est toujours la LTV.
  // Les autres suivent le tirage équilibré de l'équipe (une carte déjà votée revient moins, puis plus du tout).
  const cartes = estMoitieBasse(E) ? ["E6"] : [];
  while (cartes.length < 3) { const c = tirerEquilibre(E.compte, sansLtv, cartes); if (!c) break; cartes.push(c); }
  E.efxN++;
  E.vote = { n: E.efxN, cartes: melanger(cartes), votes: {} };
  E.vote.attenteVue = nomsEnAttente(E).join("|");
  // Plus de minuteur (décision du 13/12) : le vote attend toute l'équipe ; les coéquipiers voient qui n'a pas encore voté.
  fb.set(r(`parties/${S.p}/equipes/${E.i}/vote`), { n: E.vote.n, cartes: E.vote.cartes, palier: E.palier, attente: nomsEnAttente(E) });
  fb.remove(r(`parties/${S.p}/votes/${E.i}`));
}

function surVotes(i, v) {
  const E = S.equipes[i];
  if (!E || !E.vote || !v) return;
  for (const [id, x] of Object.entries(v)) if (x && x.n === E.vote.n && E.vote.cartes.includes(x.code)) E.vote.votes[id] = x.code;
  // Toute l'équipe a voté : résultat immédiat.
  verifierVote(E);
}

// Un téléphone qui se déconnecte pendant un vote ne le bloque pas : vérification régulière.
setInterval(() => { if (S.statut === "en_cours" || S.statut === "pause") S.equipes.forEach(verifierVote); }, 2000);

/** Coéquipiers connectés qui n'ont pas encore voté (pseudo, sinon numéro de joueur). */
function nomsEnAttente(E) {
  return membres(E).filter((J) => !E.vote?.votes[J.id]).map((J) => J.pseudo || `n° ${J.num}`);
}
/** Clôt le vote quand tous les téléphones connectés ont voté, sinon met à jour la liste d'attente. */
function verifierVote(E) {
  if (!E.vote) return;
  const m = membres(E);
  if (m.every((J) => E.vote.votes[J.id])) { cloreVote(E); return; } // équipe entièrement déconnectée : tirage au sort
  const attente = nomsEnAttente(E);
  const cle = attente.join("|");
  if (cle !== E.vote.attenteVue) { E.vote.attenteVue = cle; fb.set(r(`parties/${S.p}/equipes/${E.i}/vote/attente`), attente); }
}

function cloreVote(E) {
  const V = E.vote;
  if (!V) return;
  E.vote = null;
  fb.remove(r(`parties/${S.p}/equipes/${E.i}/vote`));
  const compte = {};
  Object.values(V.votes).forEach((c) => { compte[c] = (compte[c] || 0) + 1; });
  const max = Math.max(0, ...Object.values(compte));
  let gagnantes = Object.keys(compte).filter((c) => compte[c] === max);
  let code;
  if (!gagnantes.length) code = V.cartes[Math.floor(Math.random() * V.cartes.length)];      // aucun vote : tirage
  else if (gagnantes.length === 1) code = gagnantes[0];
  else code = gagnantes.includes(V.votes[E.declencheur]) ? V.votes[E.declencheur] : melanger(gagnantes)[0]; // égalité
  E.compte[code] = (E.compte[code] || 0) + 1;
  if (S.statut === "en_cours" || S.statut === "pause") jouerCarteEquipe(E, code);
  if (E.votesEnAttente > 0) plusTard(1500, () => lancerVote(E));
}

function envoyerEffetEquipe(C, code, de, extra = {}) {
  C.efxN++;
  fb.set(r(`parties/${S.p}/equipes/${C.i}/efx`), { n: C.efxN, code, duree: CARTES[code].duree, de, ...extra });
}

/** Équipe la mieux classée hors la sienne, qui n'a pas déjà reçu 2 malus d'équipe dans la minute. */
function cibleEquipe(E) {
  const t = maintenant();
  return rangs().filter((x) => x !== E).find((x) => x.malusRecus.filter((m) => t - m < 60000).length < MALUS_EQUIPE_MAX_PAR_MIN);
}

/**
 * Effet d'équipe : annonce plein écran (bandes de signalisation à la couleur de l'équipe qui joue la carte)
 * et voies concernées encadrées puis balayées. Les effets individuels restent de simples étiquettes sur un wagon.
 */
function annonceEquipe(E, code, cibles) {
  const C = CARTES[code];
  document.getElementById("annonce-equipe")?.remove();
  const a = document.createElement("div");
  a.id = "annonce-equipe";
  a.style.setProperty("--fx", E.couleur);
  const t1 = document.createElement("p"); t1.className = "ae-titre"; t1.textContent = "★ EFFET D'ÉQUIPE ★";
  const t2 = document.createElement("p"); t2.className = "ae-nom"; t2.textContent = (C.sigle ? `${C.sigle} · ` : "") + C.nom.toUpperCase();
  const t3 = document.createElement("p"); t3.className = "ae-detail";
  t3.textContent = C.cible === "soi" ? `${E.forme} Équipe ${E.nom} : ${C.subi || C.carte}`
    : `${E.forme} ${E.nom} ➜ ${cibles.map((x) => `${x.forme} ${x.nom}`).join(", ")}`;
  a.append(t1, t2, t3);
  document.body.append(a);
  setTimeout(() => a.remove(), 2700);
  for (const X of C.cible === "soi" ? [E] : cibles) {
    const voie = piste(X.i)?.querySelector(".voie");
    if (!voie) continue;
    voie.style.setProperty("--fx", E.couleur);
    animer(voie, "fx-equipe");
    const b = document.createElement("i"); b.className = "balai-fx";
    voie.append(b);
    setTimeout(() => b.remove(), 1500);
  }
}

function jouerCarteEquipe(E, code) {
  const t = maintenant();
  const de = { e: E.i, nom: `Équipe ${E.nom}` };
  const nom = CARTES[code].nom.toUpperCase();
  son("carte");
  if (code === "E1" || code === "E2") { vitessePiste(E, code === "E2" ? "#ffffff" : "#2fbf71"); annonceEquipe(E, code, []); }
  if (code === "E1") { E.tunnelFin = t + CARTES.E1.duree; envoyerEffetEquipe(E, code, de); evenement(`${E.forme} ${E.nom} entre dans un TUNNEL LONG (30 s)`); return; }
  if (code === "E2") { E.tgvFin = t + CARTES.E2.duree; envoyerEffetEquipe(E, code, de); evenement(`${E.forme} ${E.nom} passe en TGV (30 s)`); return; }
  const cibles = code === "E6"
    ? adversairesDeTete(E).filter((x) => x.malusRecus.filter((m) => t - m < 60000).length < MALUS_EQUIPE_MAX_PAR_MIN)
    : [cibleEquipe(E)].filter(Boolean);
  if (!cibles.length) { evenement(`${E.forme} ${E.nom} : ${nom} sans effet (adversaires déjà visés 2 fois dans la minute)`); return; }
  annonceEquipe(E, code, cibles);
  for (const C of cibles) {
    C.malusRecus.push(t);
    if (C.tunnelFin > t) { envoyerEffetEquipe(C, code, de, { esquive: true }); chocTrain(C, code, true); evenement(`${E.forme} ${E.nom} lance ${nom} sur ${C.forme} ${C.nom}… évité grâce au tunnel !`); continue; }
    if (code === "E5") C.retrait += Math.min(2, points(C)); // Travaux sur la voie : exactement 2 points de moins (jamais sous 0)
    if (code === "E6") C.ltvFin = t + AVERTISSEMENT_MS + CARTES.E6.duree;
    if (code === "E7") C.itcFin = t + AVERTISSEMENT_MS + CARTES.E7.duree;
    envoyerEffetEquipe(C, code, de);
    son("malus");
    evenement(`${E.forme} ${E.nom} lance ${nom} sur ${C.forme} ${C.nom}`);
    chocTrain(C, code, false);
  }
  ecrireEquipes();
  majPistes();
}

if (location.hostname === "localhost") window.__test = { jouerMalus, jouerBonus, jouerCarteEquipe, lancerVote, offrirCarte };

// ---------------------------------------------------------------- 9. Affichage de la course
function etiquette(J) {
  const E = S.equipes[J.equipe];
  return `${E.forme} ${J.pseudo || "n° " + J.num}`;
}

function evenement(texte) {
  S.fil.unshift(texte);
  S.fil = S.fil.slice(0, 5);
  const ul = $("fil");
  if (!ul) return;
  ul.replaceChildren(...S.fil.map((t) => { const li = document.createElement("li"); li.textContent = t; return li; }));
}

function construirePistes() {
  const c = $("pistes");
  const doubles = S.equipes.some((e) => e.actif && e.nbTel > PLACES_SIMPLES);
  const plusLong = Math.max(1, ...S.equipes.filter((e) => e.actif).map((e) => (doubles ? Math.ceil(e.nbTel / 2) : e.nbTel)));
  S.longueurTrain = plusLong * 19 + 22; // voitures (18 + 1 d'écart) et locomotive (22)
  c.replaceChildren();
  for (const e of S.equipes) {
    if (!e.actif) continue;
    const d = document.createElement("div");
    d.className = "piste";
    d.dataset.equipe = e.i;
    d.innerHTML = `<div><div class="nom"></div><div class="petit doux info"></div><div class="ligne-flamme"><span class="flamme-ico">${flammeHTML()}</span><div class="flamme pal-voie"><div class="pal-rempli"></div>${
        // Un signal par palier, avec le nombre de bonnes réponses par téléphone à atteindre.
        S.paliers.map((p, k) => `<span class="pal-sig" style="left:calc(${(k + 1) / S.paliers.length} * (100% - 14px))"><i></i><b>${p}</b></span>`).join("")}</div></div></div>
      <div class="voie"><div class="rail"></div><span class="terminus">🏁</span><span class="train"></span></div>
      <div><div class="score"></div><div class="etats"></div></div>`;
    const nom = d.querySelector(".nom");
    nom.textContent = `${e.forme} ${e.nom}`; nom.style.color = e.couleur;
    d.querySelector(".info").textContent = e.seuil > 1 ? `${e.nbTel} téléphones · une question rapporte des points quand ${e.seuil} d'entre eux y ont bien répondu` : `${e.nbTel} téléphone${e.nbTel > 1 ? "s" : ""} · chaque bonne réponse rapporte des points`;
    d.querySelector(".train").append(convoiEl(e.couleur, e.nbTel, doubles));
    const voie = d.querySelector(".voie");
    for (let k = 1; k <= 9; k++) {
      const g = document.createElement("span");
      g.className = "gare";
      g.style.left = abscisse(k / 10);
      voie.append(g);
    }
    c.append(d);
  }
  $("aide-course").textContent = "Une question rapporte des points à l'équipe quand assez de ses téléphones y ont bien répondu : plus l'équipe répond juste, plus elle marque vite. Chaque manche est un match : points remis à zéro au départ, l'équipe en tête arrive au terminus à la fin de la manche. Sous chaque équipe, les signaux sont les paliers (bonnes réponses par téléphone) : quand tous les téléphones de l'équipe l'ont atteint, le signal passe au vert et l'équipe vote une carte d'équipe.";
  majPistes();
}

/**
 * Position du nez de la locomotive sur la voie pour une avancée de 0 à 1 (17/12) : même départ et même arrivée pour toutes
 * les équipes, quelle que soit la longueur du train. Le départ laisse la place du plus long train (S.longueurTrain, en pixels de sprite).
 */
function abscisse(pos) {
  const l = `${S.longueurTrain || 0} * var(--px, 3px)`;
  return `calc(16px + ${l} + (100% - 56px - ${l}) * ${pos})`;
}

function majPistes() {
  const t = maintenant();
  for (const e of S.equipes) {
    const d = document.querySelector(`.piste[data-equipe="${e.i}"]`);
    if (!d) continue;
    const pos = position(e);
    const tr = d.querySelector(".train");
    tr.style.left = abscisse(pos);
    tr.style.transform = "translateX(-100%)";
    majConvoi(e, d, t);
    d.querySelectorAll(".gare").forEach((g, k) => g.classList.toggle("passee", (k + 1) / 10 <= pos));
    d.querySelector(".score").textContent = `${points(e).toFixed(1)} pts`;
    d.querySelector(".score").title = `${e.gares} question(s) réussie(s) par l'équipe`;
    // Voie des paliers : remplie jusqu'à la progression de l'équipe ; signaux vert (franchi), jaune (prochain), gris.
    const nPal = S.paliers.length;
    d.querySelector(".pal-rempli").style.width = `${(Math.min(1, (e.palier + (e.palier < nPal ? flamme(e) : 0)) / nPal) * 100).toFixed(1)}%`;
    d.querySelectorAll(".pal-sig").forEach((s, k) => { s.classList.toggle("franchi", k < e.palier); s.classList.toggle("prochain", k === e.palier); });
    majFlamme(d.querySelector(".flamme-ico"), flamme(e));
    d.querySelector(".flamme").title = e.palier >= S.paliers.length ? "Tous les paliers franchis" : `Palier ${e.palier + 1} : ${S.paliers[e.palier]} bonnes réponses par téléphone`;
    const etats = [];
    if (e.tunnelFin > t) etats.push("🚇");
    if (e.tgvFin > t) etats.push("⚡");
    if (e.ltvFin > t) etats.push("🐢");
    if (e.itcFin > t) etats.push("⛔");
    if (e.vote) etats.push("🗳️");
    d.querySelector(".etats").textContent = etats.join(" ");
  }
}

// ---------------------------------------------------------------- 9 bis. Trains : wagons, coucou, malus encaissés
/*
 * Sprites en pixel art (dessins originaux), un caractère = un pixel :
 * k contour, c couleur de l'équipe, s ombre, w fenêtre éclairée, g gris, p passager.
 */
const SPRITE_WAGON = [
  ".kkkkkkkkkkkkkkkk.",
  "kcccccccccccccccck",
  "kcwwwwccccccwwwwck",
  "kcwwwwccccccwwwwck",
  "kcwwwwccccccwwwwck",
  "kcwwwwccccccwwwwck",
  "kcccccccccccccccck",
  "kssssssssssssssssk",
  ".kkkkkkkkkkkkkkkk.",
  "..rrr........rrr..",
  "..rgr........rgr..",
  "...r..........r..."
];
// Passager dans la fenêtre de gauche, et son bras en deux positions (coucou), au-dessus du toit.
const SPRITE_PASSAGER = { tete: [[3, 2], [4, 2], [3, 3], [4, 3]], corps: [[2, 4], [3, 4], [4, 4], [5, 4], [2, 5], [3, 5], [4, 5], [5, 5]],
  brasA: [[6, 4], [6, 3], [7, 2], [7, 1], [7, 0], [8, -1]], mainA: [[8, -2], [9, -2], [8, -3]],
  brasB: [[6, 4], [6, 3], [6, 2], [6, 1], [6, 0], [6, -1]], mainB: [[5, -2], [6, -2], [6, -3]] };

function pixels(liste, couleur) { return liste.map(([x, y]) => `<rect x="${x}" y="${y}" width="1" height="1" fill="${couleur}"/>`).join(""); }
/**
 * Voiture d'un joueur. Au-delà de PLACES_SIMPLES joueurs dans une équipe (17/12), une voiture compte deux places :
 * moitie = "g" ou "d" ne dessine que cette moitié (une fenêtre), et les effets d'un joueur ne touchent qu'elle.
 */
function dessinWagon(passager, moitie) {
  const lignes = moitie ? SPRITE_WAGON.map((l) => (moitie === "g" ? l.slice(0, 9) : l.slice(9))) : SPRITE_WAGON;
  if (!passager) return spriteSVG(lignes);
  const p = pixels(SPRITE_PASSAGER.corps, COULEURS.p) + pixels(SPRITE_PASSAGER.tete, COULEURS.h)
    + `<g class="bras-a">${pixels(SPRITE_PASSAGER.brasA, COULEURS.p)}${pixels(SPRITE_PASSAGER.mainA, COULEURS.h)}</g>`
    + `<g class="bras-b">${pixels(SPRITE_PASSAGER.brasB, COULEURS.p)}${pixels(SPRITE_PASSAGER.mainB, COULEURS.h)}</g>`;
  return spriteSVG(lignes, moitie === "d" ? `<g transform="translate(1 0)">${p}</g>` : p, 4);
}
function wagonEl(passager = false, moitie = "") {
  const w = document.createElement("span");
  w.className = "wagon" + (moitie ? ` demi-${moitie}` : "");
  w.innerHTML = dessinWagon(passager, moitie);
  return w;
}
/** Nombre impair de joueurs : moitié sans joueur en queue de train (ce n'est pas une « .wagon » : aucun effet ne la vise). */
function placeVideEl() {
  const v = document.createElement("span");
  v.className = "place-vide demi-g";
  v.innerHTML = dessinWagon(false, "g");
  return v;
}
/** Même règle pour toutes les équipes : sinon 6 joueurs feraient un train plus court que 5. */
function voituresDoubles() {
  const n = {};
  for (const J of Object.values(S.joueurs)) if (J.enLigne) n[J.equipe] = (n[J.equipe] || 0) + 1;
  return Math.max(0, ...Object.values(n)) > PLACES_SIMPLES;
}
/** Moitié occupée par la k-ième place en partant de la queue, sur n (les paires se comptent depuis la locomotive). */
const moitieDe = (k, n) => ((n - 1 - k) % 2 === 0 ? "d" : "g");
/** Train : n places (une par téléphone) puis la locomotive, en tête à droite. */
function convoiEl(couleur, n, doubles = false) {
  const c = document.createElement("div");
  c.className = "convoi";
  c.style.color = couleur;
  if (doubles && n % 2) c.append(placeVideEl());
  for (let k = 0; k < n; k++) c.append(wagonEl(false, doubles ? moitieDe(k, n) : ""));
  const l = document.createElement("span");
  l.className = "loco";
  l.innerHTML = spriteSVG(SPRITE_LOCO);
  c.append(l);
  return c;
}

/** Accueil : une place par téléphone connecté ; le passager fait coucou à son arrivée. m trié par numéro. */
function majQuai(c, e, m, doubles) {
  const quai = c.querySelector(".quai");
  let conv = quai.querySelector(".convoi");
  if (!conv) { conv = convoiEl(e.couleur, 0); quai.append(conv); }
  const avant = new Map([...conv.querySelectorAll(".wagon")].map((w) => [w.dataset.id, w]));
  const ordre = m.slice().reverse(); // premier arrivé juste derrière la locomotive
  const n = ordre.length;
  const places = ordre.map((J, k) => {
    const moitie = doubles ? moitieDe(k, n) : "";
    let w = avant.get(J.id);
    if (!w) {
      w = wagonEl(true, moitie);
      w.dataset.id = J.id;
      w.classList.add("arrivee", "coucou");
      // La bulle du pseudo reste jusqu'au départ : chacun vérifie que son pseudo apparaît bien.
      const b = document.createElement("span");
      b.className = "bulle";
      w.append(b);
      setTimeout(() => w.classList.remove("coucou", "arrivee"), 4000);
      son("juste");
    } else if ((w.dataset.moitie || "") !== moitie) {
      w.querySelector("svg").outerHTML = dessinWagon(true, moitie);
      w.classList.remove("demi-g", "demi-d");
      if (moitie) w.classList.add(`demi-${moitie}`);
    }
    w.dataset.moitie = moitie;
    const b = w.querySelector(".bulle");
    b.textContent = b.title = J.pseudo || "n° " + (J.num || "…");
    return w;
  });
  if (doubles && n % 2) places.unshift(placeVideEl());
  const loco = conv.querySelector(".loco");
  // On ne touche au DOM que si la composition change (sinon les animations d'arrivée repartiraient).
  const cle = ordre.map((J) => J.id).join() + doubles;
  if (conv.dataset.cle !== cle) { conv.dataset.cle = cle; conv.replaceChildren(...places, loco); }
  // Taille d'un pixel : le plus gros possible tant que le train tient dans la carte (pixels entiers, rendu net).
  const voitures = doubles ? Math.ceil(n / 2) : n;
  const px = Math.max(1, Math.min(5, Math.floor(((quai.clientWidth || 260) - 10) / (voitures * 19 + 22))));
  quai.style.setProperty("--px", `${px}px`);
  // Pseudos en diagonale : police réglée sur l'écart entre deux places pour que deux bulles ne se touchent pas.
  const ecart = px * (doubles ? 9 : 19);
  quai.style.setProperty("--bulle", `${Math.max(9, Math.min(17, Math.floor((ecart * 0.79 - 4) / 1.1)))}px`);
}

function piste(i) { return document.querySelector(`.piste[data-equipe="${i}"]`); }
function wagonDe(V) {
  const ws = piste(V.equipe)?.querySelectorAll(".wagon");
  return ws && ws.length ? ws[(V.wagon ?? V.num ?? 0) % ws.length] : null;
}
function animer(el, classe) {
  if (!el) return;
  el.classList.remove(classe);
  void el.offsetWidth;
  el.classList.add(classe);
  setTimeout(() => el.classList.remove(classe), 1300);
}
function etiquetteFx(i, el, texte, vert, equipe) {
  const voie = piste(i)?.querySelector(".voie");
  if (!voie || !el) return;
  const a = voie.getBoundingClientRect(), b = el.getBoundingClientRect();
  const s = document.createElement("span");
  s.className = "etiquette-fx" + (vert ? " vert" : "") + (equipe ? " equipe" : "");
  s.textContent = texte;
  s.style.left = `${b.left + b.width / 2 - a.left}px`;
  voie.append(s);
  setTimeout(() => s.remove(), 1900);
}
/** Malus individuel : seul le wagon du téléphone visé encaisse (au moment où il frappe, après l'avertissement). */
function chocWagon(V, code, esquive) {
  setTimeout(() => {
    const w = wagonDe(V);
    animer(w, esquive ? "evite" : "choc");
    etiquetteFx(V.equipe, w, esquive ? "TUNNEL : ÉVITÉ" : CARTES[code].nom.toUpperCase(), esquive, false);
  }, esquive ? 0 : AVERTISSEMENT_MS);
}
/** Malus d'équipe : tout le train encaisse. */
function chocTrain(C, code, esquive) {
  setTimeout(() => {
    const conv = piste(C.i)?.querySelector(".convoi");
    animer(conv, esquive ? "evite" : "choc-train");
    etiquetteFx(C.i, conv, (esquive ? "TUNNEL LONG : ÉVITÉ " : "") + (CARTES[code].sigle || CARTES[code].nom).toUpperCase(), esquive, true);
  }, esquive ? 0 : AVERTISSEMENT_MS);
}
/** États durables : tunnel long (tout le train), tunnel court et arrêt absolu (un wagon), TGV. */
function majConvoi(e, d, t) {
  const conv = d.querySelector(".convoi");
  if (!conv) return;
  conv.classList.toggle("tunnel-long", e.tunnelFin > t);
  conv.classList.toggle("tgv", e.tgvFin > t);
  const ws = conv.querySelectorAll(".wagon");
  const court = new Set(), arret = new Set();
  for (const J of Object.values(S.joueurs)) {
    if (J.equipe !== e.i || !ws.length) continue;
    const k = (J.wagon ?? J.num ?? 0) % ws.length;
    if (J.protegeFin > t) court.add(k);
    if (J.cf) arret.add(k);
  }
  ws.forEach((w, k) => { w.classList.toggle("tunnel-court", court.has(k)); w.classList.toggle("arret", arret.has(k)); });
}

// ---------------------------------------------------------------- 10. Chrono, pause, fin
/** Boutons de l'animateur sur le grand écran (17/12) : le jeu se pilote sans télécommande ; les deux peuvent servir ensemble. */
function majCommandes() {
  const s = S.statut, voir = (id, v) => $(id).classList.toggle("cache", !v);
  voir("total-connectes", s === "accueil");
  voir("demarrer", s === "accueil");
  voir("suivante", s === "intermanche");
  voir("g-pause", s === "en_cours" || s === "pause");
  voir("g-terminer", ["en_cours", "pause", "intermanche"].includes(s));
  const t = s === "pause" ? "⏵ Reprendre" : "⏸ Pause";
  if ($("g-pause").textContent !== t) $("g-pause").textContent = t;
}
$("g-pause").addEventListener("click", () => { if (S.statut === "pause") reprendre(); else pause(); majCommandes(); });
$("g-terminer").addEventListener("click", () => { if (confirm("Terminer la partie maintenant ?")) terminer("Partie arrêtée par l'animateur"); majCommandes(); });
setInterval(() => {
  majCommandes();
  // Compte à rebours en transparence sur les 15 dernières secondes de chaque manche.
  if (majCompte($("compte"), S.statut === "en_cours" ? S.finPrevue - maintenant() : 0) && Number($("compte").dataset.n) <= 5) son("tic");
  if (S.statut === "en_cours") {
    const reste = S.finPrevue - maintenant();
    const derniere = S.manche >= S.nbManches;
    $("chrono").textContent = (S.nbManches > 1 ? `M${S.manche} ` : "") + mmss(reste);
    $("chrono").classList.toggle("urgent", derniere && reste < 120000);
    if (reste <= 0) { finDeManche(); return; }
    majPistes();
    const tete = rangs()[0];
    $("bandeau").textContent = maintenant() < S.bandeauJusqua ? S.bandeau
      : derniere && reste < 120000 ? "Dernier train !" : tete && points(tete) > 0 ? `En tête : ${tete.forme} ${tete.nom}` : "";
  } else if (S.statut === "pause") {
    $("chrono").textContent = "PAUSE " + mmss(S.restantMs);
  }
}, 250);

function pause() {
  if (S.statut !== "en_cours") return;
  S.restantMs = S.finPrevue - maintenant();
  S.statut = "pause";
  ecrireMeta();
}

function reprendre() {
  if (S.statut !== "pause") return;
  S.finPrevue = maintenant() + S.restantMs;
  S.statut = "en_cours";
  ecrireMeta();
}

function plusRatees(n) {
  return Object.entries(S.stats).filter(([, s]) => s.ko > 0).sort((a, b) => b[1].ko - a[1].ko).slice(0, n)
    .map(([qid, s]) => ({ texte: S.parId[qid].question, bonne: S.parId[qid].bonne, explication: S.parId[qid].explication, ko: s.ko, ok: s.ok }));
}

function remplirRatees(ol, liste) {
  if (!liste.length) { ol.innerHTML = "<li>Aucune erreur pour l'instant.</li>"; return; }
  ol.replaceChildren(...liste.map((d) => {
    const li = document.createElement("li");
    const q = document.createElement("div"); q.textContent = d.texte;
    const b = document.createElement("div"); b.className = "bonne"; b.textContent = "→ " + d.bonne;
    const bilan = document.createElement("div"); bilan.className = "bilan-q";
    bilan.append(compteur(d.ko, false, `${d.ko} erreur(s)`), compteur(d.ok, true, `${d.ok} bonne(s) réponse(s)`));
    const x = document.createElement("div"); x.className = "doux petit"; x.textContent = d.explication || "";
    li.append(q, b, bilan, x);
    return li;
  }));
}

/** Pictogrammes en pixel art (coche verte, croix rouge) suivis d'un nombre : bilan lisible d'un coup d'œil. */
const PICTO_OK = ["......g", ".....gg", "g...gg.", "gg.gg..", ".ggg...", "..g...."];
const PICTO_KO = ["r....r", "rr..rr", ".rrrr.", ".rrrr.", "rr..rr", "r....r"];
function compteur(n, juste, titre) {
  const s = document.createElement("span");
  s.className = "compteur " + (juste ? "ok" : "ko");
  s.title = titre;
  const motif = juste ? PICTO_OK : PICTO_KO;
  const couleur = juste ? "#2fbf71" : "#ff5a5f";
  let rects = "";
  motif.forEach((l, y) => [...l].forEach((c, x) => { if (c !== ".") rects += `<rect x="${x}" y="${y}" width="1" height="1" fill="${couleur}"/>`; }));
  s.innerHTML = `<svg viewBox="0 0 ${motif[0].length} ${motif.length}" shape-rendering="crispEdges">${rects}</svg>`;
  const b = document.createElement("b"); b.textContent = String(n);
  s.append(b);
  return s;
}

function terminer(raison) {
  if (!["en_cours", "pause", "intermanche"].includes(S.statut)) return;
  const enCourse = S.statut !== "intermanche";
  S.statut = "fini";
  if (enCourse) arreterEffets();
  majPistes();
  const cl = classement();
  const debrief = plusRatees(5);
  ecrireMeta({ raison, classement: cl, debrief, ratees: null });
  son("palier");
  $("chrono").textContent = "FIN";
  $("bandeau").textContent = raison;
  $("course").classList.add("cache");
  $("intermanche").classList.add("cache");
  $("fin").classList.remove("cache");
  $("podium-pix").replaceChildren(podiumEl(cl));
  // Manches indépendantes (décision du 04/12) : le podium est uniquement celui de la manche qui vient de se jouer.
  $("podium").querySelector("h2").textContent = S.nbManches > 1 ? `Classement de la manche ${S.manche}` : "Classement final";
  const h = document.createElement("p"); h.className = "doux raison"; h.textContent = raison;
  $("podium").querySelector("h2").after(h);
  remplirRatees($("debrief").querySelector("ol"), debrief);
  cumuler();
}

// ---------------------------------------------------------------- 10 bis. Résultats par question (partie et cumul)
/**
 * Cumul des réponses par question sur toutes les parties jouées sur cet ordinateur.
 * Gardé dans le navigateur du grand écran (localStorage) : jamais envoyé à la base ni publié.
 * Une partie n'est ajoutée qu'une fois (fin de partie, nouvelle partie ou fermeture de la page).
 */
const CLE_CUMUL = "pfx-cumul";
const jour = () => new Date().toISOString().slice(0, 10);
function lireCumul() {
  try { const c = JSON.parse(lire(CLE_CUMUL)); if (c && c.jeux) return c; } catch { /* cumul illisible : on repart de zéro */ }
  return { jeux: {}, q: {} };
}
/** Enregistre (ou met à jour) les réponses de la partie en cours : une partie n'est jamais comptée deux fois. */
function cumuler() {
  if (!S.p || !Object.keys(S.stats).length) return;
  const c = lireCumul();
  c.jeux[S.p] = { date: jour(), stats: S.stats };
  for (const id of Object.keys(S.stats)) {
    const Q = S.parId[id];
    if (Q) c.q[id] = { niveau: Q.niveau, question: Q.question, bonne: Q.bonne, document: Q.document };
  }
  ecrire(CLE_CUMUL, JSON.stringify(c));
  majCumul();
}
addEventListener("pagehide", cumuler); // partie abandonnée : ses réponses sont gardées quand même

/** Totaux par question sur toutes les parties enregistrées. */
function totaux(c) {
  const t = {};
  for (const j of Object.values(c.jeux)) {
    for (const [id, s] of Object.entries(j.stats)) {
      const x = (t[id] = t[id] || { ok: 0, ko: 0, parties: 0, ...(c.q[id] || {}) });
      x.ok += s.ok; x.ko += s.ko; x.parties++;
    }
  }
  return t;
}

function majCumul() {
  const c = lireCumul();
  const t = totaux(c);
  const nb = Object.keys(c.jeux).length;
  const n = Object.values(t).reduce((a, x) => a + x.ok + x.ko, 0);
  const txt = nb
    ? `Résultats cumulés sur cet ordinateur : ${nb} partie(s), ${Object.keys(t).length} question(s) posées, ${n} réponses.`
    : "Aucun résultat cumulé pour l'instant.";
  document.querySelectorAll(".info-cumul").forEach((el) => { el.textContent = txt; });
}
majCumul();

/** Lignes classées de la question la moins bien réussie à la mieux réussie (à taux égal : la plus ratée d'abord). */
function lignesClassement(stats) {
  const l = Object.entries(stats).map(([id, s]) => {
    const Q = S.parId[id] || s;
    const total = s.ok + s.ko;
    return { id, niveau: Q.niveau || "", document: Q.document || "", question: Q.question || "", bonne: Q.bonne || "", parties: s.parties || 1, ok: s.ok, ko: s.ko, taux: total ? s.ok / total : 0 };
  }).sort((a, b) => a.taux - b.taux || b.ko - a.ko);
  return [["rang", "id", "niveau", "document", "question", "bonne_reponse", "parties", "reponses", "bonnes", "erreurs", "taux_reussite"],
    ...l.map((x, k) => [k + 1, x.id, x.niveau, x.document, x.question, x.bonne, x.parties, x.ok + x.ko, x.ok, x.ko, Math.round(x.taux * 100) + " %"])];
}
function telechargerCSV(lignes, nom) {
  const csv = "﻿" + lignes.map((l) => l.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(";")).join("\r\n");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  a.download = nom;
  a.click();
}

$("exporter").addEventListener("click", () => telechargerCSV(lignesClassement(S.stats), `PERFexpress resultats partie ${jour()}.csv`));
document.querySelectorAll(".exporter-cumul").forEach((b) => b.addEventListener("click", () => {
  cumuler(); // la partie en cours ou terminée est comptée avant l'export
  const t = totaux(lireCumul());
  if (!Object.keys(t).length) { alert("Aucun résultat cumulé pour l'instant."); return; }
  telechargerCSV(lignesClassement(t), `PERFexpress classement cumule des questions ${jour()}.csv`);
}));
$("raz-cumul").addEventListener("click", () => {
  if (!confirm("Effacer les résultats cumulés et le journal des réponses de toutes les parties ? Pensez à les exporter avant.")) return;
  ecrire(CLE_CUMUL, JSON.stringify({ jeux: {}, q: {} }));
  S.journal = []; ecrire(CLE_JOURNAL, "[]");
  majCumul();
});

/**
 * Journal des réponses (décision du 09/12) : une ligne par réponse, pour caler durée de manche, paliers et
 * nombre de questions d'après les essais. Gardé sur cet ordinateur (localStorage, jamais en ligne), cumulé
 * d'une partie à l'autre, exporté en CSV. Aucun texte de question, aucun pseudo : identifiant et n° de joueur seulement.
 * Deux temps : « téléphone » = de l'affichage de la question au toucher (sans le réseau) ; « grand écran » = de
 * l'envoi de la question à la réception de la réponse (réseau et effets compris).
 */
const CLE_JOURNAL = "pfx-journal";
const JOURNAL_MAX = 30000;
S.journal = (() => { try { const j = JSON.parse(lire(CLE_JOURNAL)); return Array.isArray(j) ? j : []; } catch { return []; } })();
S.journalNouveau = 0;
function journaliser(J, E, Q, juste, v, envoi) {
  const t = maintenant();
  const effets = [];
  if (J.fxFin > t && J.fxCode) effets.push(J.fxCode);
  if (J.cf) effets.push("CF");
  if (E.ltvFin > t) effets.push("E6");
  if (E.itcFin > t) effets.push("E7");
  if (E.tgvFin > t) effets.push("E2");
  if (E.tunnelFin > t) effets.push("E1");
  S.journal.push([new Date(t).toISOString(), S.p, S.manche, Math.round((S.dureeMs - resteMs()) / 1000), E.nom, E.nbTel, J.num,
    Q.id, Q.niveau, Q.prio ? "oui" : "non", E.reprises?.has(Q.id) ? "oui" : "non", juste ? "oui" : "non",
    Number.isFinite(v.d) ? v.d : "", envoi ? t - envoi : "", effets.join(" ")]);
  if (S.journal.length > JOURNAL_MAX) S.journal.splice(0, S.journal.length - JOURNAL_MAX);
  if (++S.journalNouveau >= 20) sauverJournal();
}
function sauverJournal() {
  S.journalNouveau = 0;
  try { ecrire(CLE_JOURNAL, JSON.stringify(S.journal)); } catch { /* stockage plein : le journal reste en mémoire jusqu'à l'export */ }
}
addEventListener("pagehide", sauverJournal);
document.querySelectorAll(".exporter-journal").forEach((b) => b.addEventListener("click", () => {
  sauverJournal();
  if (!S.journal.length) { alert("Aucune réponse enregistrée pour l'instant."); return; }
  telechargerCSV([["date_heure", "partie", "manche", "seconde_de_manche", "equipe", "telephones_equipe", "joueur", "question", "niveau",
    "prioritaire", "reprise", "juste", "temps_telephone_ms", "temps_grand_ecran_ms", "effets_en_cours"], ...S.journal],
  `PERFexpress journal des reponses ${jour()}.csv`);
}));

$("effacer").addEventListener("click", async () => {
  if (!S.p) return;
  await fb.remove(r(`parties/${S.p}`));
  $("info-effacer").textContent = "Données de la partie effacées de la base. Rechargez la page pour une nouvelle partie.";
  $("effacer").disabled = true;
});

// ---------------------------------------------------------------- 11. Affichage des QR codes des équipes
// Cochée pour les essais ; décochée le jour J (QR codes imprimés sur les tables). Choix mémorisé sur cet ordinateur.
{
  const c = $("voir-qr");
  const appliquer = () => { $("accueil").classList.toggle("sans-qr", !c.checked); ecrire("pfx-voir-qr", c.checked ? "1" : "0"); };
  c.checked = lire("pfx-voir-qr") !== "0";
  c.addEventListener("change", appliquer);
  appliquer();
}
