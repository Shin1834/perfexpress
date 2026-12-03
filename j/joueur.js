// PERFexpress — page du téléphone (un binôme ou un joueur seul).
import { fb, r } from "../js/firebase.js";
import { PALIERS, idAleatoire, signal, lire, ecrire, debloquerSon, son } from "../js/commun.js";

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const P = (params.get("p") || "").replace(/[^a-z0-9]/gi, "");
const E = Number(params.get("e"));
const BLOCAGE_FAUX = 5000;   // mauvaise réponse : lire l'explication avant de continuer
const AFFICHAGE_JUSTE = 1200; // bonne réponse : passage automatique

const ECRANS = ["e-lien", "e-inscription", "e-attente", "e-question", "e-plus", "e-fin"];
function montrer(id) { ECRANS.forEach((x) => $(x).classList.toggle("cache", x !== id)); }

let monId = null, statut = "accueil", score = 0, equipe = null, meta = {};
let affichee = null;      // question à l'écran { n, ... }
let attendRetour = false; // réponse envoyée, correction pas encore reçue
let retourVisible = false;
let enReserve = null;     // question suivante reçue pendant la correction

if (!P || !Number.isInteger(E) || E < 0 || E > 5) {
  montrer("e-lien");
} else {
  init();
}

async function init() {
  const snap = await fb.get(r(`parties/${P}/equipes/${E}`));
  if (!snap.exists()) {
    montrer("e-lien");
    $("e-lien").querySelector("p").textContent = "Cette partie n'existe plus. Scannez le QR code affiché pour la partie en cours.";
    return;
  }
  equipe = snap.val();
  const b = $("badge");
  b.textContent = `${equipe.forme} Équipe ${equipe.nom}`;
  b.style.background = equipe.couleur;
  const memo = lire(`pfx-${P}-${E}`);
  if (memo) rejoindre(memo); else montrer("e-inscription");
}

$("monter").addEventListener("click", async () => {
  debloquerSon();
  $("monter").disabled = true;
  const id = idAleatoire(12);
  await fb.set(r(`parties/${P}/joueurs/${id}`), { equipe: E, pseudo: $("pseudo").value.trim().slice(0, 24), t: Date.now(), enLigne: true });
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
  montrer("e-attente");
  const moi = r(`parties/${P}/joueurs/${id}`);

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
    $("b-score").textContent = score;
    const prochain = PALIERS.find((p) => score < p);
    $("b-palier").textContent = prochain ? `Palier : ${score}/${prochain}` : "Paliers : tous franchis";
  });

  fb.onValue(r(`parties/${P}/meta`), (s) => {
    meta = s.val() || {};
    statut = meta.statut || "accueil";
    $("voile-pause").classList.toggle("cache", statut !== "pause");
    if (statut === "fini") afficherFin();
  });

  fb.onValue(r(`parties/${P}/q/${id}`), (s) => {
    const q = s.val();
    if (!q || statut === "fini") return;
    if (affichee && q.n <= affichee.n) return;
    if (attendRetour || retourVisible) { enReserve = q; return; }
    afficherQuestion(q);
  });

  fb.onValue(r(`parties/${P}/ret/${id}`), (s) => {
    const v = s.val();
    if (!v || !affichee || v.n !== affichee.n || !attendRetour) return;
    afficherRetour(v);
  });
}

function afficherQuestion(q) {
  affichee = q;
  enReserve = null;
  if (q.attente) { montrer("e-plus"); return; }
  montrer("e-question");
  $("e-retour").classList.add("cache");
  const sig = signal(q.nbOk || 0, q.seuil || 1);
  const sp = $("q-signal");
  sp.replaceChildren(...[0, 1].map((k) => { const i = document.createElement("i"); if (sig.feux[k]) i.className = sig.feux[k]; return i; }));
  sp.title = sig.nom;
  $("q-signal-msg").textContent = sig.message || sig.nom;
  $("q-texte").textContent = q.texte;
  const zone = $("q-props");
  zone.replaceChildren(...q.props.map((txt, k) => {
    const b = document.createElement("button");
    b.textContent = txt;
    b.addEventListener("click", () => repondre(k, b));
    return b;
  }));
}

function repondre(k, bouton) {
  if (attendRetour || retourVisible || !affichee || statut !== "en_cours") return;
  attendRetour = true;
  bouton.classList.add("choisi");
  $("q-props").querySelectorAll("button").forEach((b) => { b.disabled = true; });
  fb.set(r(`parties/${P}/rep/${monId}`), { n: affichee.n, choix: k, t: Date.now() });
}

function afficherRetour(v) {
  attendRetour = false;
  retourVisible = true;
  const boutons = $("q-props").querySelectorAll("button");
  boutons.forEach((b, k) => {
    if (k === v.bonne) b.classList.add("bonne");
    else if (b.classList.contains("choisi")) b.classList.add("fausse");
  });
  const t = $("retour-titre");
  t.textContent = v.juste ? "✓ Bonne réponse" : "✗ Ce n'était pas ça";
  t.className = v.juste ? "juste" : "faux";
  $("retour-voie").textContent = v.voieLibre ? "🟢 Voie libre : la question est acquise, votre train avance d'une gare !" : "";
  $("retour-explication").textContent = v.explication || "";
  $("e-retour").classList.remove("cache");
  son(v.juste ? "juste" : "faux");
  if (!v.juste && navigator.vibrate) navigator.vibrate(120);
  const c = $("continuer");
  if (v.juste) {
    // Bonne réponse : pas de bouton, la question suivante arrive seule après un court affichage.
    c.classList.add("cache");
    setTimeout(continuer, AFFICHAGE_JUSTE);
    return;
  }
  c.classList.remove("cache");
  const fin = Date.now() + BLOCAGE_FAUX;
  c.disabled = true;
  const tic = () => {
    const reste = Math.ceil((fin - Date.now()) / 1000);
    if (reste > 0) { c.textContent = `Continuer (${reste})`; setTimeout(tic, 250); }
    else { c.textContent = "Continuer"; c.disabled = false; }
  };
  tic();
}

$("continuer").addEventListener("click", continuer);

function continuer() {
  if (!retourVisible) return;
  retourVisible = false;
  $("e-retour").classList.add("cache");
  if (enReserve) afficherQuestion(enReserve);
  else { $("q-texte").textContent = "Question suivante…"; $("q-props").replaceChildren(); }
}

function afficherFin() {
  montrer("e-fin");
  $("fin-raison").textContent = meta.raison || "";
  $("fin-score").textContent = score;
  const cl = meta.classement || [];
  const rang = cl.findIndex((c) => c.e === E);
  $("fin-rang").textContent = rang >= 0 ? `Votre équipe termine ${rang === 0 ? "1re" : (rang + 1) + "e"} sur ${cl.length} avec ${cl[rang].points.toFixed(1)} points.` : "";
}
