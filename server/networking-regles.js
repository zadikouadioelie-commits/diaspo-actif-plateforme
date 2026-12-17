/* ═════════════════════════════════════════════════
   server/networking-regles.js — règles PURES du « Networking sur les événements » (2026-12-01)
   Cahier des charges : docs/networking-evenement-cahier-des-charges.md (aucune base de données, aucun réseau ici : tout est testable).

   Contenu :
     • lecture des coordonnées d'un lieu (champ libre « Adresse exacte / GPS » : coordonnées, lien Google Maps ou adresse) ;
     • distance entre deux points (formule de haversine) et présence dans le rayon (200 m par défaut) ;
     • heure LOCALE du lieu (fuseau déduit du pays, Europe/Paris à défaut) ;
     • ouverture du bouton : chaque jour dès 8 h locale jusqu'à la fin de la dernière date, arrêt manuel possible ;
     • visibilité par tranches de 2 h calées sur l'horloge (8-10, 10-12 … 22-24), rappel à x h 45, appui dans les 30 dernières
       minutes → la tranche suivante est ouverte aussi ;
     • comparaison tolérante du nom d'un billet et du nom d'un compte (majuscules, accents, ordre, tirets) ;
     • « Je recherche » / « Je propose » : codes structurés, 3 choix au plus par liste, phrase libre de 120 caractères.
   ═════════════════════════════════════════════════ */
"use strict";

const RAYON_DEFAUT_M = 200;
const RAYON_MIN_M = 50;
const RAYON_MAX_M = 1000;
const HEURE_OUVERTURE = 8;          // le bouton apparaît chaque jour dès 8 h, heure locale du lieu
const TRANCHE_HEURES = 2;           // visibilité par tranches de 2 h
const FENETRE_RENOUVELLEMENT_MIN = 30; // un appui dans les 30 dernières minutes ouvre aussi la tranche suivante
const RAPPEL_AVANT_FIN_MIN = 15;    // rappel à x h 45
const PHRASE_LIBRE_MAX = 120;
const CHOIX_MAX = 3;

/* Codes stockés en base (jamais du texte libre) : de quoi ajouter des filtres plus tard sans migration. */
const RECHERCHE = {
  networking: "Networking", partenaire: "Partenaire", investisseur: "Investisseur", collaborateur: "Collaborateur",
  benevole: "Bénévole", expert: "Expert", fournisseur: "Fournisseur", associe: "Associé", clientele: "Clientèle",
  nouveau_marche: "Nouveau marché", mentor: "Mentor", recrutement: "Recrutement",
};
const PROPOSE = {
  networking: "Networking", partenariat: "Partenariat", investissement: "Investissement", collaboration: "Collaboration",
  benevolat: "Bénévolat", expertise: "Expertise", fourniture: "Fourniture de produits ou services",
  acces_marche: "Accès à un marché", mentorat: "Mentorat",
};

/* ───────── Coordonnées ───────── */

function coordValide(lat, lon) {
  return Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180 && !(lat === 0 && lon === 0);
}

/* Lit des coordonnées dans le champ libre du lieu. Retourne { lat, lon } ou null (adresse seule : il faudra la géocoder).
   Formats reconnus : « 5.3600, -4.0083 », « 5,36 ; -4,0083 », « 5.36 N 4.0083 W », liens Google Maps (@lat,lon · ?q=lat,lon · ll= · !3d…!4d…). */
function lireCoordonnees(texte) {
  if (texte == null) return null;
  let t = String(texte).trim();
  if (!t) return null;
  try { if (/%[0-9a-f]{2}/i.test(t)) t = decodeURIComponent(t); } catch (e) { /* texte laissé tel quel */ }
  let m;
  if ((m = t.match(/!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/))) return pt(+m[1], +m[2]);
  if ((m = t.match(/@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/))) return pt(+m[1], +m[2]);
  if ((m = t.match(/[?&](?:q|ll|query|destination|center)=(-?\d+(?:\.\d+)?)[,+ ]\s*(-?\d+(?:\.\d+)?)/i))) return pt(+m[1], +m[2]);
  // Degrés décimaux avec hémisphères : 5.36 N 4.0083 W
  if ((m = t.match(/^(\d+(?:[.,]\d+)?)\s*°?\s*([NS])[\s,;]+(\d+(?:[.,]\d+)?)\s*°?\s*([EWO])$/i))) {
    const lat = parseFloat(m[1].replace(",", ".")) * (/s/i.test(m[2]) ? -1 : 1);
    const lon = parseFloat(m[3].replace(",", ".")) * (/[wo]/i.test(m[4]) ? -1 : 1);
    return pt(lat, lon);
  }
  // Deux nombres seuls (ni lettres ni lien) : « 5.36, -4.0083 » · « 5,36 ; -4,0083 »
  if (/^[\s\d.,;+\-°]+$/.test(t)) {
    if ((m = t.match(/^(-?\d+(?:\.\d+)?)\s*[,;\s]\s*(-?\d+(?:\.\d+)?)$/))) return pt(+m[1], +m[2]);
    if ((m = t.match(/^(-?\d+(?:,\d+)?)\s*;\s*(-?\d+(?:,\d+)?)$/))) return pt(+m[1].replace(",", "."), +m[2].replace(",", "."));
  }
  return null;
}
function pt(lat, lon) { return coordValide(lat, lon) ? { lat, lon } : null; }

/* Distance en mètres (haversine). */
function distanceMetres(a, b) {
  if (!a || !b || !coordValide(a.lat, a.lon) || !coordValide(b.lat, b.lon)) return null;
  const R = 6371008.8, rad = x => x * Math.PI / 180;
  const dLat = rad(b.lat - a.lat), dLon = rad(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

function rayonEffectif(rayon) {
  const n = Math.round(Number(rayon));
  if (!Number.isFinite(n) || n <= 0) return RAYON_DEFAUT_M;
  return Math.min(RAYON_MAX_M, Math.max(RAYON_MIN_M, n));
}

/* La précision du GPS s'ajoute-t-elle à la tolérance ? Non : une mesure trop imprécise (> 100 m) est REFUSÉE, jamais acceptée « au bénéfice du doute ». */
function verifierPosition(lieu, position, rayon) {
  const r = rayonEffectif(rayon);
  if (!lieu || !coordValide(lieu.lat, lieu.lon)) return { ok: false, motif: "lieu_sans_coordonnees" };
  if (!position || !coordValide(Number(position.lat), Number(position.lon))) return { ok: false, motif: "position_absente" };
  const precision = Number(position.precision);
  if (Number.isFinite(precision) && precision > 100) return { ok: false, motif: "position_imprecise", precision: Math.round(precision) };
  const d = distanceMetres(lieu, { lat: Number(position.lat), lon: Number(position.lon) });
  if (d == null) return { ok: false, motif: "position_absente" };
  return d <= r ? { ok: true, distance: Math.round(d), rayon: r } : { ok: false, motif: "trop_loin", distance: Math.round(d), rayon: r };
}

/* ───────── Heure locale du lieu ───────── */

const FUSEAUX_PAYS = {
  "france": "Europe/Paris", "belgique": "Europe/Brussels", "suisse": "Europe/Zurich", "luxembourg": "Europe/Luxembourg",
  "allemagne": "Europe/Berlin", "italie": "Europe/Rome", "espagne": "Europe/Madrid", "portugal": "Europe/Lisbon",
  "royaume-uni": "Europe/London", "royaume uni": "Europe/London", "irlande": "Europe/Dublin", "pays-bas": "Europe/Amsterdam",
  "cote d'ivoire": "Africa/Abidjan", "côte d'ivoire": "Africa/Abidjan", "senegal": "Africa/Dakar", "sénégal": "Africa/Dakar",
  "mali": "Africa/Bamako", "burkina faso": "Africa/Ouagadougou", "guinee": "Africa/Conakry", "guinée": "Africa/Conakry",
  "togo": "Africa/Lome", "ghana": "Africa/Accra", "benin": "Africa/Porto-Novo", "bénin": "Africa/Porto-Novo",
  "niger": "Africa/Niamey", "mauritanie": "Africa/Nouakchott", "nigeria": "Africa/Lagos", "cameroun": "Africa/Douala",
  "gabon": "Africa/Libreville", "congo": "Africa/Brazzaville", "rd congo": "Africa/Kinshasa", "tchad": "Africa/Ndjamena",
  "maroc": "Africa/Casablanca", "algerie": "Africa/Algiers", "algérie": "Africa/Algiers", "tunisie": "Africa/Tunis",
  "madagascar": "Indian/Antananarivo", "ile maurice": "Indian/Mauritius", "île maurice": "Indian/Mauritius",
  "canada": "America/Toronto", "etats-unis": "America/New_York", "états-unis": "America/New_York", "usa": "America/New_York",
  "haiti": "America/Port-au-Prince", "haïti": "America/Port-au-Prince", "bresil": "America/Sao_Paulo", "brésil": "America/Sao_Paulo",
  "chine": "Asia/Shanghai", "emirats arabes unis": "Asia/Dubai", "émirats arabes unis": "Asia/Dubai",
};
const FUSEAU_DEFAUT = "Europe/Paris";

function fuseauPourPays(pays) {
  const k = String(pays || "").trim().toLowerCase();
  return FUSEAUX_PAYS[k] || FUSEAU_DEFAUT;
}

function fuseauValide(tz) {
  if (typeof tz !== "string" || !tz.trim()) return false; // Intl accepte un fuseau absent (= celui du serveur) : on ne veut jamais de celui-là
  try { new Intl.DateTimeFormat("fr-FR", { timeZone: tz }); return true; } catch (e) { return false; }
}

/* Composantes de l'heure locale d'un instant (Date ou ms) dans un fuseau. */
function composantesLocales(instant, tz) {
  const f = new Intl.DateTimeFormat("en-GB", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" });
  const o = {};
  for (const p of f.formatToParts(new Date(instant))) if (p.type !== "literal") o[p.type] = parseInt(p.value, 10);
  return { annee: o.year, mois: o.month, jour: o.day, heure: o.hour % 24, minute: o.minute, seconde: o.second };
}

/* Instant UTC (ms) correspondant à une heure locale (AAAA, MM, JJ, hh, mm) dans un fuseau ; tolère les changements d'heure. */
function instantLocal(annee, mois, jour, heure, minute, tz) {
  const voulu = Date.UTC(annee, mois - 1, jour, heure, minute, 0);
  let t = voulu;
  for (let i = 0; i < 3; i++) {
    const c = composantesLocales(t, tz);
    const obtenu = Date.UTC(c.annee, c.mois - 1, c.jour, c.heure, c.minute, c.seconde);
    const ecart = voulu - obtenu;
    if (ecart === 0) break;
    t += ecart;
  }
  return t;
}

function analyserDate(s) {
  const m = String(s || "").match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? { annee: +m[1], mois: +m[2], jour: +m[3] } : null;
}

/* ───────── Ouverture du bouton ───────── */

/* État du bouton « Networking » d'un événement physique.
   evt : { date_evt, date_fin?, mode_participation?, networking_arrete? (0/1), fuseau?, pays? }
   Retourne { etat, ... } avec etat ∈ 'non_physique' | 'pas_encore' | 'ferme_matin' | 'ouvert' | 'arrete' | 'termine' | 'sans_date'. */
function etatNetworking(evt, maintenant) {
  if (!evt) return { etat: "sans_date" };
  const mode = String(evt.mode_participation || "presentiel").toLowerCase();
  if (mode === "en_ligne" || mode === "enligne" || mode === "visio" || mode === "distanciel") return { etat: "non_physique" };
  const debut = analyserDate(evt.date_evt);
  if (!debut) return { etat: "sans_date" };
  const fin = analyserDate(evt.date_fin) || debut;
  const tz = fuseauValide(evt.fuseau) ? evt.fuseau : fuseauPourPays(evt.pays);
  const now = maintenant instanceof Date ? maintenant.getTime() : (maintenant == null ? Date.now() : +maintenant);
  const premiereOuverture = instantLocal(debut.annee, debut.mois, debut.jour, HEURE_OUVERTURE, 0, tz);
  // Fin de la dernière date = minuit local qui suit ce jour.
  const finDernierJour = instantLocal(fin.annee, fin.mois, fin.jour + 1, 0, 0, tz);
  const base = { fuseau: tz, ouvre_a: premiereOuverture, fin_a: finDernierJour };
  if (now >= finDernierJour) return { etat: "termine", ...base };
  if (Number(evt.networking_arrete) === 1) return { etat: "arrete", ...base };
  if (now < premiereOuverture) {
    const c = composantesLocales(now, tz), d0 = Date.UTC(c.annee, c.mois - 1, c.jour), d1 = Date.UTC(debut.annee, debut.mois - 1, debut.jour);
    return { etat: d0 < d1 ? "pas_encore" : "ferme_matin", ...base };
  }
  const c = composantesLocales(now, tz);
  if (c.heure < HEURE_OUVERTURE) return { etat: "ferme_matin", ...base };
  return { etat: "ouvert", ...base };
}

/* ───────── Tranches de 2 h ───────── */

/* Tranche en cours à l'heure locale du lieu : { debut, fin } en ms UTC, ou null avant 8 h. */
function trancheDe(instant, tz) {
  const c = composantesLocales(instant, tz);
  if (c.heure < HEURE_OUVERTURE) return null;
  const h0 = Math.floor(c.heure / TRANCHE_HEURES) * TRANCHE_HEURES;
  return {
    debut: instantLocal(c.annee, c.mois, c.jour, h0, 0, tz),
    fin: instantLocal(c.annee, c.mois, c.jour, h0 + TRANCHE_HEURES, 0, tz), // 24 h = minuit local (le constructeur UTC reporte au jour suivant)
  };
}

/* Jusqu'à quand une personne qui rafraîchit à `instant` est-elle visible ?
   Appui dans les 30 dernières minutes de la tranche → fin de la tranche SUIVANTE, sans dépasser minuit local (le lendemain,
   il faut rouvrir à partir de 8 h). Retourne { jusqua, rappel_a, tranche, prolongee } ou null si le bouton est fermé. */
function visibiliteApresAppui(instant, tz) {
  const tr = trancheDe(instant, tz);
  if (!tr) return null;
  const minutesRestantes = (tr.fin - instant) / 60000;
  let jusqua = tr.fin, prolongee = false;
  if (minutesRestantes <= FENETRE_RENOUVELLEMENT_MIN) {
    const c = composantesLocales(instant, tz);
    const minuit = instantLocal(c.annee, c.mois, c.jour + 1, 0, 0, tz);
    if (tr.fin < minuit) { jusqua = Math.min(tr.fin + TRANCHE_HEURES * 3600000, minuit); prolongee = true; }
  }
  return { jusqua, rappel_a: jusqua - RAPPEL_AVANT_FIN_MIN * 60000, tranche: tr, prolongee };
}

/* ───────── Comparaison nom du billet / nom du compte ───────── */

function normaliserNom(s) {
  return String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[-'’_.,]/g, " ").replace(/\s+/g, " ").trim();
}
/* Même personne si les mêmes mots (accents, majuscules, ordre prénom/nom et tirets ignorés). En cas de doute : false (on bascule alors vers la demande d'intégration, jamais un refus sec). */
function memeNom(a, b) {
  const mots = x => normaliserNom(x).split(" ").filter(Boolean).sort().join(" ");
  const A = mots(a), B = mots(b);
  return !!A && A === B;
}

/* ───────── « Je recherche » / « Je propose » ───────── */

/* Retourne { ok:true, valeur:{ recherche:[codes], propose:[codes], libre } } ou { ok:false, erreur }. */
function validerPreferences(entree) {
  const e = entree || {};
  const lire = (liste, dico, nom) => {
    if (liste == null) return { ok: true, v: [] };
    if (!Array.isArray(liste)) return { ok: false, erreur: `« ${nom} » : une liste de choix est attendue.` };
    const vus = [];
    for (const c of liste) {
      const code = String(c || "").trim();
      if (!Object.prototype.hasOwnProperty.call(dico, code)) return { ok: false, erreur: `« ${nom} » : choix inconnu.` };
      if (!vus.includes(code)) vus.push(code);
    }
    if (vus.length > CHOIX_MAX) return { ok: false, erreur: `« ${nom} » : ${CHOIX_MAX} choix au plus.` };
    return { ok: true, v: vus };
  };
  const r = lire(e.recherche, RECHERCHE, "Je recherche");
  if (!r.ok) return r;
  const p = lire(e.propose, PROPOSE, "Je propose");
  if (!p.ok) return p;
  const libre = String(e.libre == null ? "" : e.libre).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "").replace(/\s+/g, " ").trim();
  if (libre.length > PHRASE_LIBRE_MAX) return { ok: false, erreur: `La phrase libre est limitée à ${PHRASE_LIBRE_MAX} caractères.` };
  return { ok: true, valeur: { recherche: r.v, propose: p.v, libre } };
}

module.exports = {
  RAYON_DEFAUT_M, RAYON_MIN_M, RAYON_MAX_M, HEURE_OUVERTURE, TRANCHE_HEURES, FENETRE_RENOUVELLEMENT_MIN, RAPPEL_AVANT_FIN_MIN,
  PHRASE_LIBRE_MAX, CHOIX_MAX, RECHERCHE, PROPOSE,
  lireCoordonnees, distanceMetres, rayonEffectif, verifierPosition,
  fuseauPourPays, fuseauValide, composantesLocales, instantLocal,
  etatNetworking, trancheDe, visibiliteApresAppui,
  normaliserNom, memeNom, validerPreferences,
};
