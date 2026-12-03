// PERFexpress — grand écran : affichage ET arbitre unique de la partie.
// Toutes les règles s'exécutent ici. Les téléphones ne reçoivent que la question en cours,
// sans la bonne réponse, qui n'est révélée qu'après leur choix.
import { fb, r } from "../js/firebase.js";
import { EQUIPES, PALIERS, RACINE, idAleatoire, melanger, mmss, debloquerSon, son } from "../js/commun.js";

const $ = (id) => document.getElementById(id);
// Texte d'une réponse : espaces nettoyés, espace insécable avant « % ».
const txt = (s) => String(s ?? "").trim().replace(/\s+/g, " ").replace(/(\d) ?%/g, "$1 %");
const norm = (s) => String(s ?? "").trim().toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");

const S = {
  p: null, cle: null, statut: "config",
  banque: [], parId: {},
  nbEquipes: 6, dureeMs: 15 * 60000, charge: 13.5, seuilMax: 4,
  equipes: [], joueurs: {}, prochainNum: 101,
  stats: {}, finPrevue: 0, restantMs: 0, bandeauJusqua: 0
};

// ---------------------------------------------------------------- 1. Banque de questions
$("fichier").addEventListener("change", chargerFichier);
$("inclure-tri").addEventListener("change", () => { if (S.lignes) filtrerBanque(); });

async function chargerFichier(ev) {
  const f = ev.target.files[0];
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
    const q = {
      id: String(l.id).trim(), niveau: String(l.niveau).trim() || "M", document: String(l.document).trim(),
      question: String(l.question).trim(), bonne: txt(l.bonne_reponse),
      fausses: [l.fausse_1, l.fausse_2, l.fausse_3].map(txt),
      explication: String(l.explication).trim()
    };
    if (!q.id || !q.question || !q.bonne || q.fausses.some((x) => !x)) continue;
    if (!statutsOk.includes(norm(l.statut))) continue;
    if (S.docsConnus && !S.docsActifs.has(q.document)) continue;
    banque.push(q);
  }
  S.banque = banque;
  S.parId = Object.fromEntries(banque.map((q) => [q.id, q]));
  const parNiv = { F: 0, M: 0, D: 0 };
  banque.forEach((q) => { parNiv[q.niveau] = (parNiv[q.niveau] || 0) + 1; });
  $("resume-banque").textContent =
    `${S.lignes.length} lignes lues · ${banque.length} questions jouables` +
    ` (F ${parNiv.F || 0} · M ${parNiv.M || 0} · D ${parNiv.D || 0})` +
    (inclureTri ? "\nMode prototype : les questions « à trier » sont incluses." : "");
  $("creer").disabled = banque.length === 0;
  if (!banque.length) $("erreur").textContent = "Aucune question jouable : validez des questions dans le classeur ou cochez le mode prototype.";
}

/** Ordre commun des questions, réparti par niveau : tout préfixe garde la même part de F, M et D. */
function ordreStratifie() {
  const parNiv = {};
  for (const q of melanger(S.banque)) (parNiv[q.niveau] = parNiv[q.niveau] || []).push(q);
  const cles = [];
  for (const liste of Object.values(parNiv)) liste.forEach((q, i) => cles.push({ id: q.id, k: (i + Math.random()) / liste.length }));
  return cles.sort((a, b) => a.k - b.k).map((c) => c.id);
}

// ---------------------------------------------------------------- 2. Création et accueil
$("creer").addEventListener("click", creerPartie);

async function creerPartie() {
  debloquerSon();
  S.nbEquipes = Number($("nb-equipes").value);
  S.dureeMs = Math.max(1, Number($("duree").value)) * 60000;
  S.seuilMax = Math.max(1, Number($("seuil-max").value));
  S.p = idAleatoire(10);
  S.cle = idAleatoire(12);
  S.equipes = EQUIPES.slice(0, S.nbEquipes).map((e, i) => ({ i, ...e, actif: false, restantes: new Set(), ok: {}, gares: 0, seuil: 1, palier: 0 }));
  const equipes = {};
  S.equipes.forEach((e) => { equipes[e.i] = { nom: e.nom, couleur: e.couleur, forme: e.forme, gares: 0, points: 0 }; });
  try {
    await fb.set(r(`parties/${S.p}`), { meta: { statut: "accueil", cree: Date.now(), nbEquipes: S.nbEquipes }, equipes });
  } catch (e) {
    $("erreur").textContent = "Création refusée par la base : " + e.message;
    return;
  }
  S.statut = "accueil";
  ecouter();
  afficherAccueil();
}

function urlJoueur(i) { return `${RACINE}j/?p=${S.p}&e=${i}`; }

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
      <div><span class="nb-connectes">0</span> <span class="doux">téléphone(s)</span></div><ul></ul>`;
    const pe = c.querySelector(".pastille-equipe");
    pe.style.background = e.couleur; pe.textContent = `${e.forme} Équipe ${e.nom}`;
    c.querySelector(".url").textContent = urlJoueur(e.i);
    new QRCode(c.querySelector(".qr"), { text: urlJoueur(e.i), width: 180, height: 180, correctLevel: QRCode.CorrectLevel.M });
    c.dataset.equipe = e.i;
    g.append(c);
  });
  $("qr-telecommande").replaceChildren();
  new QRCode($("qr-telecommande"), { text: `${RACINE}telecommande/?p=${S.p}&k=${S.cle}`, width: 96, height: 96, correctLevel: QRCode.CorrectLevel.L });
  majAccueil();
}

function majAccueil() {
  if (S.statut !== "accueil") return;
  let total = 0;
  S.equipes.forEach((e) => {
    const c = document.querySelector(`.equipe-accueil[data-equipe="${e.i}"]`);
    if (!c) return;
    const membres = Object.values(S.joueurs).filter((j) => j.equipe === e.i && j.enLigne);
    total += membres.length;
    c.querySelector(".nb-connectes").textContent = membres.length;
    const ul = c.querySelector("ul");
    ul.replaceChildren(...membres.map((j) => { const li = document.createElement("li"); li.textContent = `n° ${j.num || "…"} — ${j.pseudo || "Sans nom"}`; return li; }));
  });
  $("total-connectes").textContent = `${total} téléphone(s) connecté(s)`;
}

// ---------------------------------------------------------------- 3. Écoutes Firebase
function ecouter() {
  fb.onValue(r(`parties/${S.p}/joueurs`), (snap) => {
    const vus = snap.val() || {};
    for (const [id, v] of Object.entries(vus)) {
      let J = S.joueurs[id];
      if (!J) {
        J = S.joueurs[id] = { id, score: 0, n: 0, courant: null, rates: new Set(), dernier: null };
        if (!v.num) { v.num = S.prochainNum++; fb.set(r(`parties/${S.p}/joueurs/${id}/num`), v.num); }
        else S.prochainNum = Math.max(S.prochainNum, v.num + 1);
      }
      const etaitEnLigne = J.enLigne;
      J.equipe = Number(v.equipe); J.pseudo = v.pseudo || ""; J.num = v.num; J.enLigne = !!v.enLigne;
      // Arrivée ou retour pendant la course : lui donner une question s'il n'en a pas.
      if (S.statut === "en_cours" && J.enLigne && !etaitEnLigne && !J.courant && S.equipes[J.equipe]?.actif) distribuer(id);
    }
    majAccueil();
  });
  fb.onChildAdded(r(`parties/${S.p}/rep`), (s) => surReponse(s.key, s.val()));
  fb.onChildChanged(r(`parties/${S.p}/rep`), (s) => surReponse(s.key, s.val()));
  fb.onChildAdded(r(`parties/${S.p}/cmd`), (s) => {
    const c = s.val() || {};
    fb.remove(s.ref);
    if (c.k !== S.cle) return;
    if (c.a === "demarrer") demarrer();
    else if (c.a === "pause") pause();
    else if (c.a === "reprendre") reprendre();
    else if (c.a === "terminer") terminer("Partie arrêtée par l'animateur");
  });
}

// ---------------------------------------------------------------- 4. Départ
$("demarrer").addEventListener("click", demarrer);

function demarrer() {
  if (S.statut !== "accueil") return;
  // Ordre commun à toutes les équipes : mêmes questions, même répartition de niveaux.
  S.ordre = ordreStratifie();
  let actives = 0;
  for (const e of S.equipes) {
    const membres = Object.values(S.joueurs).filter((j) => j.equipe === e.i && j.enLigne);
    const n = membres.length;
    if (n === 0) { e.actif = false; continue; }
    actives++;
    e.actif = true;
    e.nbTel = n;
    e.seuil = Math.min(S.seuilMax, n);
    // Pool « glissant » : quelques questions en jeu à la fois ; chaque question acquise est remplacée
    // par la suivante. La banque ne s'épuise jamais : arrivée au bout, elle recommence.
    e.fenetre = Math.min(S.ordre.length, Math.max(3, Math.round(n * 1.5)));
    e.curseur = 0;
    e.restantes = new Set();
    e.ok = {};
    alimenter(e);
  }
  if (actives === 0) { alert("Aucun téléphone connecté : impossible de démarrer."); return; }
  S.statut = "en_cours";
  S.debut = Date.now();
  S.finPrevue = Date.now() + S.dureeMs;
  ecrireMeta();
  ecrireEquipes();
  son("depart");
  $("accueil").classList.add("cache");
  $("course").classList.remove("cache");
  construirePistes();
  for (const id of Object.keys(S.joueurs)) {
    const J = S.joueurs[id];
    if (J.enLigne && S.equipes[J.equipe]?.actif) distribuer(id);
  }
}

function ecrireMeta(extra = {}) {
  fb.update(r(`parties/${S.p}/meta`), { statut: S.statut, finPrevue: S.finPrevue, restantMs: S.restantMs, dureeMs: S.dureeMs, ...extra });
}

/** Complète le pool en jeu d'une équipe avec les questions suivantes de l'ordre commun. */
function alimenter(E) {
  let essais = 0;
  while (E.restantes.size < E.fenetre && essais < S.ordre.length) {
    if (E.curseur >= S.ordre.length) E.curseur = 0;
    const id = S.ordre[E.curseur++];
    essais++;
    if (E.restantes.has(id)) continue;
    E.restantes.add(id);
    E.ok[id] = new Set();
  }
}

/**
 * Points d'une équipe = questions acquises × seuil ÷ nombre de téléphones,
 * soit le nombre moyen de bonnes réponses « utiles » par téléphone.
 * Une table de 3 téléphones n'est ainsi ni avantagée ni pénalisée face à une table de 6.
 */
function points(E) { return E.actif && E.nbTel ? (E.gares * E.seuil) / E.nbTel : 0; }

/**
 * Position du train (0 à 1) : l'équipe en tête avance avec le temps écoulé et arrive au terminus
 * au coup de sifflet final ; les autres sont placées en proportion de leurs points.
 */
function position(E) {
  const tete = Math.max(0, ...S.equipes.map(points));
  if (!tete) return 0;
  const ecoule = S.statut === "fini" ? 1 : Math.min(1, (S.dureeMs - resteMs()) / S.dureeMs);
  return ecoule * (points(E) / tete);
}
function resteMs() { return S.statut === "pause" ? S.restantMs : Math.max(0, S.finPrevue - Date.now()); }

function ecrireEquipes() {
  const maj = {};
  for (const e of S.equipes) {
    maj[`${e.i}/gares`] = e.gares; maj[`${e.i}/points`] = Math.round(points(e) * 10) / 10; maj[`${e.i}/actif`] = e.actif;
    maj[`${e.i}/seuil`] = e.seuil; maj[`${e.i}/palier`] = e.palier; maj[`${e.i}/flamme`] = flamme(e);
  }
  fb.update(r(`parties/${S.p}/equipes`), maj);
}

// ---------------------------------------------------------------- 5. Questions et réponses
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
  // Les questions ratées reviennent plus souvent ; on évite de reposer la même question deux fois de suite.
  const poids = dispo.map((q) => (q === J.dernier && dispo.length > 1 ? 0 : J.rates.has(q) ? 3 : 1));
  let x = Math.random() * poids.reduce((a, b) => a + b, 0);
  let qid = dispo[dispo.length - 1];
  for (let k = 0; k < dispo.length; k++) { x -= poids[k]; if (x < 0) { qid = dispo[k]; break; } }
  const Q = S.parId[qid];
  const props = melanger([Q.bonne, ...Q.fausses]);
  J.courant = { n: J.n, qid, bonne: props.indexOf(Q.bonne) };
  J.dernier = qid;
  fb.set(r(`parties/${S.p}/q/${id}`), { n: J.n, texte: Q.question, props, nbOk: E.ok[qid].size, seuil: E.seuil });
}

function surReponse(id, v) {
  const J = S.joueurs[id];
  if (!J || !v || !J.courant || v.n !== J.courant.n || S.statut === "fini") return;
  const { qid, bonne } = J.courant;
  J.courant = null;
  const E = S.equipes[J.equipe];
  const Q = S.parId[qid];
  const juste = Number(v.choix) === bonne;
  const st = (S.stats[qid] = S.stats[qid] || { ok: 0, ko: 0 });
  let voieLibre = false;
  if (juste) {
    st.ok++;
    J.score++;
    J.rates.delete(qid);
    if (E.restantes.has(qid)) {
      E.ok[qid].add(id);
      if (E.ok[qid].size >= E.seuil) { E.restantes.delete(qid); E.gares++; voieLibre = true; alimenter(E); }
    }
  } else {
    st.ko++;
    J.rates.add(qid);
  }
  fb.set(r(`parties/${S.p}/ret/${id}`), { n: v.n, juste, bonne, explication: Q.explication || "", voieLibre });
  fb.set(r(`parties/${S.p}/joueurs/${id}/score`), J.score);
  verifierPalier(E);
  ecrireEquipes();
  majPistes();
  distribuer(id);
  // Si une question vient d'être retirée, les coéquipiers en attente peuvent avoir de nouveau du travail.
  if (voieLibre) relancerAttentes(E);
}

function relancerAttentes(E) {
  for (const [id, J] of Object.entries(S.joueurs)) if (J.equipe === E.i && J.enLigne && !J.courant) distribuer(id);
}

// ---------------------------------------------------------------- 6. Paliers (flamme)
function membres(E) { return Object.values(S.joueurs).filter((j) => j.equipe === E.i && (j.enLigne || j.score > 0)); }

function flamme(E) {
  if (!E.actif || E.palier >= PALIERS.length) return E.palier >= PALIERS.length ? 1 : 0;
  const m = membres(E);
  if (!m.length) return 0;
  return m.filter((j) => j.score >= PALIERS[E.palier]).length / m.length;
}

function verifierPalier(E) {
  while (E.palier < PALIERS.length && flamme(E) >= 1) {
    E.palier++;
    son("palier");
    S.bandeau = `🔥 Équipe ${E.nom} franchit le palier ${E.palier} !`;
    S.bandeauJusqua = Date.now() + 5000;
  }
}

// ---------------------------------------------------------------- 7. Affichage de la course
function construirePistes() {
  const c = $("pistes");
  c.replaceChildren();
  for (const e of S.equipes) {
    if (!e.actif) continue;
    const d = document.createElement("div");
    d.className = "piste";
    d.dataset.equipe = e.i;
    d.innerHTML = `<div><div class="nom"></div><div class="petit doux info"></div><div class="flamme"><div></div></div></div>
      <div class="voie"><div class="rail"></div><span class="terminus">🏁</span><span class="train">🚂</span></div>
      <div class="score"></div>`;
    const nom = d.querySelector(".nom");
    nom.textContent = `${e.forme} ${e.nom}`; nom.style.color = e.couleur;
    d.querySelector(".info").textContent = `${e.nbTel} tél. · ${e.seuil} bonne(s) rép. pour acquérir une question`;
    const voie = d.querySelector(".voie");
    for (let k = 1; k <= 9; k++) {
      const g = document.createElement("span");
      g.className = "gare";
      g.style.left = `calc(16px + (100% - 56px) * ${k / 10})`;
      voie.append(g);
    }
    c.append(d);
  }
  $("aide-course").textContent = "Une question est acquise quand assez de téléphones différents de l'équipe y ont bien répondu. Points = questions acquises × bonnes réponses requises ÷ téléphones de l'équipe. L'équipe en tête arrive au terminus au coup de sifflet final.";
  majPistes();
}

function majPistes() {
  for (const e of S.equipes) {
    const d = document.querySelector(`.piste[data-equipe="${e.i}"]`);
    if (!d) continue;
    const pos = position(e);
    d.querySelector(".train").style.left = `calc(16px + (100% - 56px) * ${pos})`;
    d.querySelectorAll(".gare").forEach((g, k) => g.classList.toggle("passee", (k + 1) / 10 <= pos));
    d.querySelector(".score").textContent = `${points(e).toFixed(1)} pts`;
    d.querySelector(".score").title = `${e.gares} question(s) acquise(s)`;
    d.querySelector(".flamme > div").style.width = `${Math.round(flamme(e) * 100)}%`;
    d.querySelector(".flamme").title = e.palier >= PALIERS.length ? "Tous les paliers franchis" : `Palier ${e.palier + 1} : ${PALIERS[e.palier]} bonnes réponses par téléphone`;
  }
}

// ---------------------------------------------------------------- 8. Chrono, pause, fin
setInterval(() => {
  if (S.statut === "en_cours") {
    const reste = S.finPrevue - Date.now();
    $("chrono").textContent = mmss(reste);
    $("chrono").classList.toggle("urgent", reste < 120000);
    if (reste <= 0) { terminer("Coup de sifflet final : temps écoulé"); return; }
    majPistes();
    const actives = S.equipes.filter((e) => e.actif);
    const tete = actives.reduce((a, e) => (points(e) > points(a) ? e : a), actives[0]);
    $("bandeau").textContent = Date.now() < S.bandeauJusqua ? S.bandeau
      : reste < 120000 ? "Dernier train !" : tete && points(tete) > 0 ? `En tête : ${tete.forme} ${tete.nom}` : "";
  } else if (S.statut === "pause") {
    $("chrono").textContent = "PAUSE " + mmss(S.restantMs);
  }
}, 250);

function pause() {
  if (S.statut !== "en_cours") return;
  S.restantMs = S.finPrevue - Date.now();
  S.statut = "pause";
  ecrireMeta();
}

function reprendre() {
  if (S.statut !== "pause") return;
  S.finPrevue = Date.now() + S.restantMs;
  S.statut = "en_cours";
  ecrireMeta();
}

function terminer(raison) {
  if (S.statut === "fini" || S.statut === "config" || S.statut === "accueil") return;
  S.statut = "fini";
  majPistes();
  const classement = S.equipes.filter((e) => e.actif)
    .map((e) => ({ e: e.i, nom: e.nom, forme: e.forme, couleur: e.couleur, gares: e.gares, points: Math.round(points(e) * 10) / 10 }))
    .sort((a, b) => b.points - a.points);
  const debrief = Object.entries(S.stats).filter(([, s]) => s.ko > 0).sort((a, b) => b[1].ko - a[1].ko).slice(0, 5)
    .map(([qid, s]) => ({ texte: S.parId[qid].question, bonne: S.parId[qid].bonne, explication: S.parId[qid].explication, ko: s.ko, ok: s.ok }));
  ecrireMeta({ raison, classement, debrief });
  son("palier");
  $("chrono").textContent = "FIN";
  $("bandeau").textContent = raison;
  afficherFin(raison, classement, debrief);
}

function afficherFin(raison, classement, debrief) {
  $("course").classList.add("cache");
  $("fin").classList.remove("cache");
  const ol = $("podium").querySelector("ol");
  ol.replaceChildren(...classement.map((c) => {
    const li = document.createElement("li");
    li.textContent = `${c.forme} ${c.nom} — ${c.points.toFixed(1)} pts (${c.gares} question(s) acquise(s))`;
    li.style.color = c.couleur;
    return li;
  }));
  const h = document.createElement("p"); h.className = "doux"; h.textContent = raison;
  $("podium").querySelector("h2").after(h);
  const od = $("debrief").querySelector("ol");
  if (!debrief.length) { od.innerHTML = "<li>Aucune erreur pendant la partie.</li>"; return; }
  od.replaceChildren(...debrief.map((d) => {
    const li = document.createElement("li");
    const q = document.createElement("div"); q.textContent = d.texte;
    const b = document.createElement("div"); b.className = "bonne"; b.textContent = "→ " + d.bonne;
    const x = document.createElement("div"); x.className = "doux petit"; x.textContent = `${d.explication} (${d.ko} erreur(s), ${d.ok} bonne(s) réponse(s))`;
    li.append(q, b, x);
    return li;
  }));
}

$("effacer").addEventListener("click", async () => {
  if (!S.p) return;
  await fb.remove(r(`parties/${S.p}`));
  $("info-effacer").textContent = "Données de la partie effacées de la base. Rechargez la page pour une nouvelle partie.";
  $("effacer").disabled = true;
});
