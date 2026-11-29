"use strict";
/* ===========================================================
   server/good-deal.js — GOOD DEAL, petites annonces solidaires (2026-11-29, demande explicite)
   ===========================================================
   Principe : cinq types d'annonce (vente, don, échange de bons procédés, recherche, recherche de bénévoles), qui fonctionnent TOUS pareil. Ouvert à tous les comptes, lisible SANS compte. Rien ne se vend ni ne se paie sur la
   plateforme, aucune commission : on se contacte (messagerie pour un membre, petit formulaire pour un visiteur) et on s'arrange entre soi.
   Les catégories, pays et villes ne sont PAS des listes figées : chaque personne écrit librement, le système regroupe les variantes
   (« Textile », « textiles », « TEXTILE ») par une clé normalisée et propose les catégories déjà utilisées. L'administration peut fusionner
   ou renommer (table good_deal_categories). Une catégorie n'apparaît dans les filtres qu'à partir de 2 annonces quand il y a plus de
   30 annonces en ligne (avant : dès la première, sinon le filtre serait vide au lancement).
   Règles : 30 jours de vie (renouvelable), 10 annonces en ligne max par compte, 3 signalements de comptes différents = annonce masquée en attendant
   l'administration. Contact : la messagerie classique reste soumise à « Établir contact », SAUF vers l'auteur d'une annonce en ligne (publier est une
   ouverture volontaire au dialogue, même logique que la vitrine) — voir aAnnonceActive() et peutEcrireDirectement() dans index.js.
   Routes : GET /api/good-deal/annonces|filtres|suggestions|annonces/:id|annonces/:id/commentaires ; POST /api/good-deal/annonces (+ /:id/commentaires,
   /:id/signaler, /:id/contact [visiteur], /:id/conclure|renouveler|retirer) ; PUT /annonces/:id ; GET /mes-annonces|/messages ; /admin/*.
   =========================================================== */
const SEC = require("./security");

let C = null; /* { db, route, sendJSON, getCurrentUser } */

const TYPES = ["vends", "don", "echange", "recherche", "benevoles"];
/* Mots du type ajoutés au texte cherchable : « don », « bénévole », « échange »… retrouvent les annonces du type. */
const MOTS_TYPE = { vends: "vente vends", don: "don donne gratuit", echange: "echange troc bons procedes", recherche: "recherche cherche", benevoles: "benevole benevoles benevolat" };
const CONCLU = { vends: "vendu", don: "donné", echange: "échangé", recherche: "trouvé", benevoles: "pourvu" };
/* Don : toujours gratuit ; échange et bénévolat : pas de prix. Vente et recherche : prix libre (à discuter, gratuit ou montant). */
const SANS_PRIX = ["don", "echange", "benevoles"];
const JOURS = 30;
const MAX_ACTIVES = 10;
const MAX_PHOTOS = 5;
const PAR_PAGE = 24;
const SEUIL_MASQUAGE = 3;
const MOTIFS = ["arnaque", "interdit", "doublon", "inapproprie", "autre"];
const PAYS_COURANTS = ["France", "Côte d'Ivoire", "Sénégal", "Cameroun", "Mali", "Burkina Faso", "Guinée", "Bénin", "Togo", "Niger", "Tchad", "Gabon", "Congo",
  "République démocratique du Congo", "Madagascar", "Maroc", "Algérie", "Tunisie", "Nigeria", "Ghana", "Haïti", "Comores", "Mauritanie", "Centrafrique", "Burundi",
  "Rwanda", "Cap-Vert", "Belgique", "Suisse", "Luxembourg", "Allemagne", "Royaume-Uni", "Italie", "Espagne", "Portugal", "Pays-Bas", "Canada", "États-Unis", "Brésil",
  "Émirats arabes unis", "Mayotte", "La Réunion", "Guadeloupe", "Martinique", "Guyane"];

/* ── Normalisation ─────────────────────────────────────────── */
const texte = (v, max) => String(v === null || v === undefined ? "" : v).replace(/\s+/g, " ").trim().slice(0, max);
const bloc = (v, max) => String(v === null || v === undefined ? "" : v).replace(/\r/g, "").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim().slice(0, max);
function normaliser(s) {
  return String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/œ/g, "oe").replace(/æ/g, "ae")
    .replace(/[^a-z0-9]+/g, " ").trim();
}
/* Singulier « grossier » : sert uniquement à regrouper (chaussette/chaussettes), jamais à l'affichage. */
function singulier(m) {
  if (m.length > 3 && /aux$/.test(m)) return m.slice(0, -3) + "al";
  if (m.length > 3 && /[sx]$/.test(m) && !/(ss|us|is)$/.test(m)) return m.slice(0, -1);
  return m;
}
const ARTICLES = new Set(["le", "la", "les", "un", "une", "des", "du", "de", "d", "l"]);
function cleCategorie(s) {
  const mots = normaliser(s).split(" ").filter(Boolean);
  while (mots.length > 1 && ARTICLES.has(mots[0])) mots.shift();
  return mots.map(singulier).join(" ").slice(0, 40);
}
const cleLieu = s => normaliser(s).slice(0, 60);
const majuscule = s => { const t = String(s || "").trim(); return t ? t.charAt(0).toLocaleUpperCase("fr") + t.slice(1) : t; };
const maintenant = () => new Date().toISOString();
const dansJours = n => new Date(Date.now() + n * 86400000).toISOString();
const esc = s => String(s === null || s === undefined ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const urlPhotoOk = u => /^(https:\/\/|\/(?!\/))/.test(String(u || "")) && String(u).length <= 500;
const emailOk = e => /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]{2,}$/.test(e) && e.length <= 120;
const estAdmin = me => !!me && me.role === "administrateur";
const entier = (v, defaut, min, max) => { const n = parseInt(v, 10); return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : defaut; };
/* Pays courants : on remplace la saisie par le nom officiel (accents, majuscules) pour limiter les variantes. */
const PAYS_PAR_CLE = new Map(PAYS_COURANTS.map(p => [cleLieu(p), p]));
const paysCanonique = s => PAYS_PAR_CLE.get(cleLieu(s)) || s;
const HAV = require("./good-deal-geo").haversine;
const GEO = require("./good-deal-geo").creer(() => C.db, paysCanonique);
const SEP_VILLES = "|"; /* « villes » = Toulouse|Albi|… dans l'adresse de la recherche (aucune limite de nombre côté produit ; 300 par prudence technique) */
/* Zone demandée : une ou plusieurs villes (sans limite) et un rayon de 0 à 100 km autour de chacune. « ville » (une seule) reste accepté. */
function zoneDe(q) {
  const vus = new Set();
  const villes = String(q.villes || q.ville || "").split(SEP_VILLES).map(s => texte(s, 60)).filter(n => { const k = cleLieu(n); if (!k || vus.has(k)) return false; vus.add(k); return true; }).slice(0, 300);
  return { villes, rayon: entier(q.rayon, 0, 0, 100) };
}

/* ── Règles de catégories (administration) ─────────────────── */
async function regles() {
  const l = await C.db.prepare("SELECT cle, libelle, fusion_vers FROM good_deal_categories").all();
  const m = new Map(); l.forEach(r => m.set(r.cle, r)); return m;
}
function resoudre(cle, regl) {
  let c = cle, n = 0;
  while (regl.has(c) && regl.get(c).fusion_vers && n++ < 6) c = regl.get(c).fusion_vers;
  return c;
}
/* rows : [{cle, lib, n}] → [{cle (cible), libelle, n}] triés par fréquence ; le libellé est celui de la règle, sinon l'orthographe la plus utilisée. */
function agreger(rows, regl) {
  const m = new Map();
  rows.forEach(r => {
    const cible = resoudre(r.cle, regl);
    let g = m.get(cible); if (!g) { g = { cle: cible, n: 0, libs: new Map() }; m.set(cible, g); }
    const n = Number(r.n) || 0; g.n += n; g.libs.set(r.lib, (g.libs.get(r.lib) || 0) + n);
  });
  return [...m.values()].map(g => {
    const rg = regl.get(g.cle); let lib = rg && rg.libelle;
    if (!lib) lib = [...g.libs.entries()].sort((a, b) => b[1] - a[1] || a[0].length - b[0].length)[0][0];
    return { cle: g.cle, libelle: majuscule(lib), n: g.n };
  }).sort((a, b) => b.n - a.n || a.libelle.localeCompare(b.libelle, "fr"));
}
function agregerLieux(rows) {
  const m = new Map();
  rows.forEach(r => {
    if (!r.cle) return;
    let g = m.get(r.cle); if (!g) { g = { cle: r.cle, n: 0, libs: new Map() }; m.set(r.cle, g); }
    const n = Number(r.n) || 0; g.n += n; g.libs.set(r.lib, (g.libs.get(r.lib) || 0) + n);
  });
  return [...m.values()].map(g => ({ cle: g.cle, libelle: [...g.libs.entries()].sort((a, b) => b[1] - a[1])[0][0], n: g.n }))
    .sort((a, b) => b.n - a.n || a.libelle.localeCompare(b.libelle, "fr"));
}
const ACTIVE = "statut='active' AND expire_le > ?";

async function categoriesActives(now) {
  const rows = await C.db.prepare(`SELECT categorie_cle AS cle, categorie AS lib, COUNT(*) AS n FROM good_deal_annonces WHERE ${ACTIVE} GROUP BY categorie_cle, categorie`).all(now);
  return agreger(rows, await regles());
}

/* ── Auteurs (nom public) ───────────────────────────────────── */
async function auteurs(ids) {
  const out = new Map(); const uniques = [...new Set(ids.map(Number).filter(Boolean))];
  if (!uniques.length) return out;
  const marques = uniques.map(() => "?").join(",");
  const us = await C.db.prepare(`SELECT id, nom, prenom, role, nom_institution, photo_url FROM users WHERE id IN (${marques})`).all(...uniques);
  const is = await C.db.prepare(`SELECT owner_user_id, nom FROM initiatives WHERE owner_user_id IN (${marques})`).all(...uniques);
  const nomInit = new Map(is.map(i => [Number(i.owner_user_id), i.nom]));
  us.forEach(u => {
    const id = Number(u.id); let nom, type;
    if (u.role === "initiative") { nom = nomInit.get(id) || [u.prenom, u.nom].filter(Boolean).join(" "); type = "Initiative"; }
    else if (u.role === "collectivite") { nom = u.nom_institution || u.nom; type = "Collectivité"; }
    else if (u.role === "administrateur") { nom = u.nom_institution || "Diaspo'Actif"; type = "Diaspo'Actif"; }
    else { nom = [u.prenom, u.nom ? String(u.nom).charAt(0).toLocaleUpperCase("fr") + "." : ""].filter(Boolean).join(" ") || "Membre"; type = "Particulier"; }
    out.set(id, { id, nom: nom || "Membre", type, role: u.role, photo_url: u.photo_url && urlPhotoOk(u.photo_url) ? u.photo_url : null });
  });
  return out;
}

function photosDe(a) { try { const p = JSON.parse(a.photos_json || "[]"); return Array.isArray(p) ? p.filter(urlPhotoOk).slice(0, MAX_PHOTOS) : []; } catch (_) { return []; } }
function etatDe(a, now) {
  if (a.statut === "active") return a.expire_le > now ? "en_ligne" : "expiree";
  return a.statut;
}
function carte(a, aut, libelles, now) {
  const ph = photosDe(a);
  return {
    id: Number(a.id), type: a.type, titre: a.titre, extrait: texte(a.description, 150),
    categorie: (libelles && libelles.get(a.categorie_cle)) || majuscule(a.categorie), prix: a.prix === null || a.prix === undefined ? null : Number(a.prix), devise: a.devise || "",
    pays: a.pays || "", ville: a.ville || "", photo: ph[0] || null, nb_photos: ph.length, publie_le: a.created_at, expire_le: a.expire_le, etat: etatDe(a, now),
    auteur: aut.get(Number(a.auteur_id)) || { id: Number(a.auteur_id), nom: "Membre", type: "Particulier", photo_url: null }
  };
}
/* clé de catégorie brute → libellé de sa catégorie (après fusions) */
async function mapLibelles(now) {
  const regl = await regles();
  const rows = await C.db.prepare(`SELECT categorie_cle AS cle, categorie AS lib, COUNT(*) AS n FROM good_deal_annonces WHERE statut<>'supprimee' GROUP BY categorie_cle, categorie`).all();
  const agr = agreger(rows, regl); const parCible = new Map(agr.map(g => [g.cle, g.libelle]));
  const m = new Map(); rows.forEach(r => { const c = resoudre(r.cle, regl); m.set(r.cle, parCible.get(c) || majuscule(r.lib)); });
  return m;
}

/* ── Lecture et validation d'une annonce ────────────────────── */
function lireAnnonce(b) {
  const type = TYPES.includes(b.type) ? b.type : null;
  if (!type) return { err: "Choisissez le type de votre annonce : vente, don, échange de bons procédés, recherche ou bénévoles." };
  const titre = texte(b.titre, 100); if (titre.length < 3) return { err: "Donnez un titre à votre annonce (3 caractères au moins)." };
  const description = bloc(b.description, 2000); if (description.length < 10) return { err: "Décrivez votre annonce en quelques mots (10 caractères au moins)." };
  const categorie = texte(b.categorie, 40); const cle = cleCategorie(categorie);
  if (categorie.length < 2 || !cle) return { err: "Indiquez une catégorie (écrivez-la librement, par exemple « textile »)." };
  let prix = null; const mode = String(b.prix_mode || "discuter");
  if (mode === "gratuit") prix = 0;
  else if (mode === "montant") {
    prix = Number(String(b.prix).replace(",", "."));
    if (!Number.isFinite(prix) || prix < 0 || prix > 1e9) return { err: "Le montant du prix n'est pas valide." };
    prix = Math.round(prix * 100) / 100;
  }
  if (type === "don") prix = 0; else if (SANS_PRIX.includes(type)) prix = null;
  let devise = String(b.devise || "EUR").toUpperCase().replace(/[^A-Z]/g, "").slice(0, 6) || "EUR";
  const pays = paysCanonique(texte(b.pays, 60)); const ville = texte(b.ville, 60);
  if (!cleLieu(pays)) return { err: "Indiquez le pays." };
  if (!cleLieu(ville)) return { err: "Indiquez la ville." };
  const photos = (Array.isArray(b.photos) ? b.photos : []).filter(urlPhotoOk).slice(0, MAX_PHOTOS);
  return {
    v: {
      type, titre, description, categorie, categorie_cle: cle, prix, devise: prix === null || SANS_PRIX.includes(type) ? "" : devise, pays, pays_cle: cleLieu(pays), ville, ville_cle: cleLieu(ville), photos,
      recherche: normaliser([titre, description, categorie, ville, pays, MOTS_TYPE[type]].join(" ")).slice(0, 3000)
    }
  };
}

async function notifier(userId, type, titre, contenu, data) {
  try { await C.db.prepare("INSERT INTO notifications (user_id, type, titre, contenu, data_json) VALUES (?,?,?,?,?)").run(userId, type, titre, contenu, JSON.stringify(data || {})); }
  catch (e) { console.error("[good-deal/notification]", e.message); }
}
async function notifierAdmins(type, titre, contenu, data) {
  try { const l = await C.db.prepare("SELECT id FROM users WHERE role='administrateur'").all(); for (const a of l) await notifier(a.id, type, titre, contenu, data); }
  catch (e) { console.error("[good-deal/admins]", e.message); }
}

/* Une annonce est visible de tous tant qu'elle est en ligne ; son auteur et l'administration la voient quel que soit son état. */
async function annonceVisible(id, me, now) {
  const a = await C.db.prepare("SELECT * FROM good_deal_annonces WHERE id=?").get(Number(id));
  if (!a || a.statut === "supprimee") return null;
  const en = a.statut === "active" && a.expire_le > now;
  const proprio = !!me && Number(me.id) === Number(a.auteur_id);
  if (!en && !proprio && !estAdmin(me)) return null;
  return a;
}
const peutGerer = (me, a) => !!me && (Number(me.id) === Number(a.auteur_id) || estAdmin(me));
async function aAnnonceActive(userId) {
  const r = await C.db.prepare(`SELECT COUNT(*) AS n FROM good_deal_annonces WHERE auteur_id=? AND ${ACTIVE}`).get(Number(userId), maintenant());
  return Number((r || {}).n) > 0;
}

function register(ctx) {
  C = ctx;
  const { db, route, sendJSON, getCurrentUser } = ctx;
  const connecte = async (req, res) => { const me = await getCurrentUser(req); if (!me) sendJSON(res, 401, { error: "Connexion requise." }); return me || null; };
  const adminSeul = async (req, res) => { const me = await getCurrentUser(req); if (!estAdmin(me)) { sendJSON(res, me ? 403 : 401, { error: "Réservé à l'administration." }); return null; } return me; };

  /* ── Liste + recherche ── */
  route("GET", "/api/good-deal/annonces", async (req, res, params, body, query) => {
    const q = query || {}; const now = maintenant();
    const w = [ACTIVE]; const p = [now];
    if (TYPES.includes(q.type)) { w.push("type=?"); p.push(q.type); }
    if (q.categorie) {
      const regl = await regles(); const cle = String(q.categorie).slice(0, 40);
      const toutes = await db.prepare("SELECT DISTINCT categorie_cle AS cle FROM good_deal_annonces").all();
      const src = toutes.map(r => r.cle).filter(c => resoudre(c, regl) === cle); if (!src.length) src.push(cle);
      w.push(`categorie_cle IN (${src.map(() => "?").join(",")})`); p.push(...src);
    }
    /* Lieu : pays ; une ou plusieurs villes (nom exact d'une ville publiée, sinon un morceau du nom : « lyo » retrouve Lyon) ; avec un rayon, toutes les villes
       situées à moins de N km d'une des villes choisies (Toulouse + 50 km = Toulouse et ses environs). Un rayon franchit les frontières : le pays n'est alors plus imposé. */
    const zone = zoneDe(q); const centres = []; const etat = [];
    if (q.pays && !(zone.villes.length && zone.rayon > 0)) { w.push("pays_cle=?"); p.push(cleLieu(q.pays)); }
    if (zone.villes.length) {
      const cles = zone.villes.map(cleLieu);
      const existantes = new Set((await db.prepare(`SELECT DISTINCT ville_cle FROM good_deal_annonces WHERE ville_cle IN (${cles.map(() => "?").join(",")})`).all(...cles)).map(r => r.ville_cle));
      const ou = []; const lp = [];
      cles.forEach(kv => { if (existantes.has(kv)) { ou.push("ville_cle=?"); lp.push(kv); } else { ou.push("ville_cle LIKE ?"); lp.push("%" + kv + "%"); } });
      if (zone.rayon > 0) {
        await GEO.completer(now, ACTIVE);
        const lieux = new Set();
        for (const nom of zone.villes) {
          const c = await GEO.geocoder(nom, q.pays || "");
          etat.push({ nom, ok: !!c });
          if (!c) continue;
          centres.push(c);
          (await GEO.proches(c, zone.rayon)).forEach(k => lieux.add(k));
        }
        const l = [...lieux].slice(0, 2000);
        if (l.length) { ou.push(`(pays_cle || '|' || ville_cle) IN (${l.map(() => "?").join(",")})`); lp.push(...l); }
      }
      w.push("(" + ou.join(" OR ") + ")"); p.push(...lp);
    }
    if (q.photo === "1") w.push("photos_json<>'[]'");
    const mots = normaliser(q.q || "").split(" ").filter(Boolean).slice(0, 6);
    mots.forEach(m => { w.push("recherche LIKE ?"); p.push("%" + singulier(m) + "%"); });
    const ordre = { anciennes: "created_at ASC, id ASC", prix_asc: "CASE WHEN prix IS NULL THEN 1 ELSE 0 END, prix ASC, id DESC", prix_desc: "CASE WHEN prix IS NULL THEN 1 ELSE 0 END, prix DESC, id DESC" }[q.tri] || "created_at DESC, id DESC";
    const page = entier(q.page, 1, 1, 500);
    const total = Number(((await db.prepare(`SELECT COUNT(*) AS n FROM good_deal_annonces WHERE ${w.join(" AND ")}`).get(...p)) || {}).n) || 0;
    const lignes = await db.prepare(`SELECT * FROM good_deal_annonces WHERE ${w.join(" AND ")} ORDER BY ${ordre} LIMIT ? OFFSET ?`).all(...p, PAR_PAGE, (page - 1) * PAR_PAGE);
    const [aut, lib] = await Promise.all([auteurs(lignes.map(a => a.auteur_id)), mapLibelles(now)]);
    const cartes = lignes.map(a => carte(a, aut, lib, now));
    if (centres.length) {
      /* distance jusqu'à la ville choisie la plus proche : « à 23 km » sur la carte */
      const coord = await GEO.coordonnees(lignes.map(a => (a.pays_cle || "") + "|" + (a.ville_cle || "")));
      cartes.forEach((c, i) => {
        const pt = coord.get((lignes[i].pays_cle || "") + "|" + (lignes[i].ville_cle || ""));
        if (pt) c.distance_km = Math.round(Math.min(...centres.map(z => HAV(z.lat, z.lon, pt.lat, pt.lon))));
      });
    }
    sendJSON(res, 200, { annonces: cartes, total, page, par_page: PAR_PAGE, a_suite: page * PAR_PAGE < total, zone: { villes: etat, rayon: zone.rayon } });
  });

  /* ── Filtres automatiques : construits d'après ce qui est publié ── */
  route("GET", "/api/good-deal/filtres", async (req, res, params, body, query) => {
    const q = query || {}; const now = maintenant();
    const total = Number(((await db.prepare(`SELECT COUNT(*) AS n FROM good_deal_annonces WHERE ${ACTIVE}`).get(now)) || {}).n) || 0;
    const seuil = total < 30 ? 1 : 2;
    const cats = (await categoriesActives(now)).filter(c => c.n >= seuil);
    const pays = agregerLieux(await db.prepare(`SELECT pays_cle AS cle, pays AS lib, COUNT(*) AS n FROM good_deal_annonces WHERE ${ACTIVE} GROUP BY pays_cle, pays`).all(now));
    const wv = [ACTIVE, "ville_cle<>''"]; const pv = [now];
    if (q.pays) { wv.push("pays_cle=?"); pv.push(cleLieu(q.pays)); }
    const villes = agregerLieux(await db.prepare(`SELECT ville_cle AS cle, ville AS lib, COUNT(*) AS n FROM good_deal_annonces WHERE ${wv.join(" AND ")} GROUP BY ville_cle, ville`).all(...pv));
    const tp = await db.prepare(`SELECT type, COUNT(*) AS n FROM good_deal_annonces WHERE ${ACTIVE} GROUP BY type`).all(now);
    const types = { vends: 0, don: 0, echange: 0, recherche: 0, benevoles: 0 }; tp.forEach(r => { if (r.type in types) types[r.type] = Number(r.n) || 0; });
    sendJSON(res, 200, { total, types, categories: cats, pays, villes });
  });

  /* ── Suggestions pendant la frappe (catégorie, pays, ville) ── */
  route("GET", "/api/good-deal/suggestions", async (req, res, params, body, query) => {
    const q = query || {}; const now = maintenant(); const champ = q.champ;
    const frappe = champ === "categorie" ? cleCategorie(q.q || "") : cleLieu(q.q || "");
    const mots = (s) => normaliser(s);
    let liste = [];
    if (champ === "categorie") liste = await categoriesActives(now);
    else if (champ === "pays") {
      liste = agregerLieux(await db.prepare(`SELECT pays_cle AS cle, pays AS lib, COUNT(*) AS n FROM good_deal_annonces WHERE ${ACTIVE} GROUP BY pays_cle, pays`).all(now));
      const deja = new Set(liste.map(l => l.cle)); PAYS_COURANTS.forEach(p => { if (!deja.has(cleLieu(p))) liste.push({ cle: cleLieu(p), libelle: p, n: 0 }); });
    } else if (champ === "ville") {
      const wv = [ACTIVE, "ville_cle<>''"]; const pv = [now];
      if (q.pays) { wv.push("pays_cle=?"); pv.push(cleLieu(q.pays)); }
      liste = agregerLieux(await db.prepare(`SELECT ville_cle AS cle, ville AS lib, COUNT(*) AS n FROM good_deal_annonces WHERE ${wv.join(" AND ")} GROUP BY ville_cle, ville`).all(...pv));
    } else return sendJSON(res, 400, { error: "Champ inconnu." });
    const sel = frappe ? liste.filter(l => l.cle.includes(frappe) || mots(l.libelle).includes(frappe)) : liste;
    sel.sort((a, b) => (b.cle.startsWith(frappe) ? 1 : 0) - (a.cle.startsWith(frappe) ? 1 : 0) || b.n - a.n);
    const sortie = sel.slice(0, 8).map(l => ({ libelle: l.libelle, n: l.n }));
    if (champ === "ville" && frappe.length >= 3) {
      /* villes du monde (Toulouse même sans annonce là-bas) : on peut chercher « autour » d'une ville où personne n'a encore publié */
      const deja = new Set(sortie.map(s => cleLieu(s.libelle)));
      (await GEO.suggerer(q.q || "", q.pays || "")).forEach(v => { if (sortie.length < 10 && !deja.has(cleLieu(v.nom))) { deja.add(cleLieu(v.nom)); sortie.push({ libelle: v.nom, n: 0, detail: v.detail }); } });
    }
    sendJSON(res, 200, { suggestions: sortie });
  });

  /* ── Détail ── */
  route("GET", "/api/good-deal/annonces/:id", async (req, res, params) => {
    const me = await getCurrentUser(req); const now = maintenant();
    const a = await annonceVisible(params.id, me, now);
    if (!a) return sendJSON(res, 404, { error: "Cette annonce n'est plus en ligne." });
    const proprio = !!me && Number(me.id) === Number(a.auteur_id);
    if (!proprio) { try { await db.prepare("UPDATE good_deal_annonces SET nb_vues=COALESCE(nb_vues,0)+1 WHERE id=?").run(a.id); } catch (_) { /* compteur sans importance */ } }
    const [aut, lib] = await Promise.all([auteurs([a.auteur_id]), mapLibelles(now)]);
    const c = carte(a, aut, lib, now);
    const nbc = Number(((await db.prepare("SELECT COUNT(*) AS n FROM good_deal_commentaires WHERE annonce_id=? AND statut='visible'").get(a.id)) || {}).n) || 0;
    let dejaSignale = false;
    if (me) dejaSignale = !!(await db.prepare("SELECT id FROM good_deal_signalements WHERE annonce_id=? AND signaleur_id=?").get(a.id, Number(me.id)));
    sendJSON(res, 200, {
      annonce: { ...c, description: a.description, photos: photosDe(a), nb_commentaires: nbc, nb_vues: Number(a.nb_vues) || 0, prix_mode: a.prix === null ? "discuter" : (Number(a.prix) === 0 ? "gratuit" : "montant"), categorie_libre: a.categorie },
      moi: { connecte: !!me, proprietaire: proprio, admin: estAdmin(me), deja_signale: dejaSignale, user_id: me ? Number(me.id) : null }
    });
  });

  /* ── Créer ── */
  route("POST", "/api/good-deal/annonces", async (req, res, params, body) => {
    const me = await connecte(req, res); if (!me) return;
    const l = lireAnnonce(body || {}); if (l.err) return sendJSON(res, 400, { error: l.err });
    const lim = SEC.rateLimit(`gd:creer:${me.id}`, 6, 3600000);
    if (!lim.allowed) return sendJSON(res, 429, { error: `Trop d'annonces en peu de temps. Réessayez dans ${Math.ceil(lim.retryAfter / 60)} min.` });
    const now = maintenant();
    if (!estAdmin(me)) {
      const nb = Number(((await db.prepare(`SELECT COUNT(*) AS n FROM good_deal_annonces WHERE auteur_id=? AND ${ACTIVE}`).get(Number(me.id), now)) || {}).n) || 0;
      if (nb >= MAX_ACTIVES) return sendJSON(res, 400, { error: `Vous avez déjà ${MAX_ACTIVES} annonces en ligne. Marquez-en une comme conclue ou retirez-en une avant d'en publier une autre.` });
    }
    const v = l.v;
    const r = await db.prepare(`INSERT INTO good_deal_annonces (auteur_id,type,titre,description,categorie,categorie_cle,prix,devise,pays,pays_cle,ville,ville_cle,photos_json,recherche,statut,expire_le,nb_vues,created_at,updated_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,'active',?,0,?,?)`).run(Number(me.id), v.type, v.titre, v.description, v.categorie, v.categorie_cle, v.prix, v.devise, v.pays, v.pays_cle, v.ville, v.ville_cle,
      JSON.stringify(v.photos), v.recherche, dansJours(JOURS), now, now);
    GEO.geocoder(v.ville, v.pays);
    sendJSON(res, 201, { ok: true, id: Number(r.lastInsertRowid), message: `Annonce publiée pour ${JOURS} jours.` });
  });

  /* ── Modifier (auteur ou administration) ── */
  route("PUT", "/api/good-deal/annonces/:id", async (req, res, params, body) => {
    const me = await connecte(req, res); if (!me) return;
    const a = await db.prepare("SELECT * FROM good_deal_annonces WHERE id=?").get(Number(params.id));
    if (!a || a.statut === "supprimee" || !peutGerer(me, a)) return sendJSON(res, 404, { error: "Annonce introuvable." });
    const l = lireAnnonce(body || {}); if (l.err) return sendJSON(res, 400, { error: l.err });
    const v = l.v;
    await db.prepare(`UPDATE good_deal_annonces SET type=?,titre=?,description=?,categorie=?,categorie_cle=?,prix=?,devise=?,pays=?,pays_cle=?,ville=?,ville_cle=?,photos_json=?,recherche=?,updated_at=? WHERE id=?`)
      .run(v.type, v.titre, v.description, v.categorie, v.categorie_cle, v.prix, v.devise, v.pays, v.pays_cle, v.ville, v.ville_cle, JSON.stringify(v.photos), v.recherche, maintenant(), a.id);
    GEO.geocoder(v.ville, v.pays);
    sendJSON(res, 200, { ok: true, message: "Annonce modifiée." });
  });

  /* ── Conclure / renouveler / retirer ── */
  route("POST", "/api/good-deal/annonces/:id/conclure", async (req, res, params) => {
    const me = await connecte(req, res); if (!me) return;
    const a = await db.prepare("SELECT * FROM good_deal_annonces WHERE id=?").get(Number(params.id));
    if (!a || !peutGerer(me, a) || a.statut === "supprimee") return sendJSON(res, 404, { error: "Annonce introuvable." });
    await db.prepare("UPDATE good_deal_annonces SET statut='conclue', updated_at=? WHERE id=?").run(maintenant(), a.id);
    sendJSON(res, 200, { ok: true, message: "Annonce marquée comme « " + (CONCLU[a.type] || "terminée") + " »." });
  });
  route("POST", "/api/good-deal/annonces/:id/renouveler", async (req, res, params) => {
    const me = await connecte(req, res); if (!me) return;
    const a = await db.prepare("SELECT * FROM good_deal_annonces WHERE id=?").get(Number(params.id));
    if (!a || !peutGerer(me, a) || a.statut === "supprimee" || a.statut === "retiree") return sendJSON(res, 404, { error: "Annonce introuvable." });
    if (a.statut === "masquee") return sendJSON(res, 400, { error: "Cette annonce est en cours de vérification par l'administration." });
    const now = maintenant();
    if (a.statut !== "active" || a.expire_le <= now) {
      const nb = Number(((await db.prepare(`SELECT COUNT(*) AS n FROM good_deal_annonces WHERE auteur_id=? AND ${ACTIVE}`).get(Number(a.auteur_id), now)) || {}).n) || 0;
      if (nb >= MAX_ACTIVES && !estAdmin(me)) return sendJSON(res, 400, { error: `Vous avez déjà ${MAX_ACTIVES} annonces en ligne.` });
    }
    await db.prepare("UPDATE good_deal_annonces SET statut='active', expire_le=?, updated_at=? WHERE id=?").run(dansJours(JOURS), now, a.id);
    sendJSON(res, 200, { ok: true, message: `Annonce en ligne pour ${JOURS} jours de plus.` });
  });
  route("POST", "/api/good-deal/annonces/:id/retirer", async (req, res, params) => {
    const me = await connecte(req, res); if (!me) return;
    const a = await db.prepare("SELECT * FROM good_deal_annonces WHERE id=?").get(Number(params.id));
    if (!a || !peutGerer(me, a) || a.statut === "supprimee") return sendJSON(res, 404, { error: "Annonce introuvable." });
    await db.prepare("UPDATE good_deal_annonces SET statut='retiree', updated_at=? WHERE id=?").run(maintenant(), a.id);
    sendJSON(res, 200, { ok: true, message: "Annonce retirée." });
  });

  /* ── Mes annonces ── */
  route("GET", "/api/good-deal/mes-annonces", async (req, res) => {
    const me = await connecte(req, res); if (!me) return;
    const now = maintenant();
    const l = await db.prepare(`SELECT a.*,
        (SELECT COUNT(*) FROM good_deal_commentaires c WHERE c.annonce_id=a.id AND c.statut='visible') AS nb_commentaires,
        (SELECT COUNT(*) FROM good_deal_messages m WHERE m.annonce_id=a.id) AS nb_messages
      FROM good_deal_annonces a WHERE a.auteur_id=? AND a.statut NOT IN ('retiree','supprimee') ORDER BY a.created_at DESC, a.id DESC`).all(Number(me.id));
    const [aut, lib] = await Promise.all([auteurs([me.id]), mapLibelles(now)]);
    const nonLus = Number(((await db.prepare("SELECT COUNT(*) AS n FROM good_deal_messages WHERE destinataire_id=? AND statut='nouveau'").get(Number(me.id))) || {}).n) || 0;
    sendJSON(res, 200, {
      annonces: l.map(a => ({ ...carte(a, aut, lib, now), nb_commentaires: Number(a.nb_commentaires) || 0, nb_messages: Number(a.nb_messages) || 0,
        jours_restants: a.statut === "active" ? Math.max(0, Math.ceil((new Date(a.expire_le) - Date.now()) / 86400000)) : null })),
      messages_non_lus: nonLus, max_actives: MAX_ACTIVES
    });
  });

  /* ── Messages reçus des visiteurs ── */
  route("GET", "/api/good-deal/messages", async (req, res) => {
    const me = await connecte(req, res); if (!me) return;
    const l = await db.prepare(`SELECT m.*, a.titre AS annonce_titre FROM good_deal_messages m LEFT JOIN good_deal_annonces a ON a.id=m.annonce_id
      WHERE m.destinataire_id=? ORDER BY m.created_at DESC, m.id DESC LIMIT 200`).all(Number(me.id));
    sendJSON(res, 200, { messages: l.map(m => ({ id: Number(m.id), annonce_id: Number(m.annonce_id), annonce_titre: m.annonce_titre || "", prenom: m.prenom, nom: m.nom, email: m.email, message: m.message, statut: m.statut, recu_le: m.created_at })) });
  });
  route("POST", "/api/good-deal/messages/:id/lu", async (req, res, params) => {
    const me = await connecte(req, res); if (!me) return;
    await db.prepare("UPDATE good_deal_messages SET statut='lu' WHERE id=? AND destinataire_id=?").run(Number(params.id), Number(me.id));
    sendJSON(res, 200, { ok: true });
  });
  route("DELETE", "/api/good-deal/messages/:id", async (req, res, params) => {
    const me = await connecte(req, res); if (!me) return;
    await db.prepare("DELETE FROM good_deal_messages WHERE id=? AND destinataire_id=?").run(Number(params.id), Number(me.id));
    sendJSON(res, 200, { ok: true });
  });

  /* ── Formulaire de contact d'un VISITEUR (sans compte) : le message arrive chez l'auteur (notification + e-mail + « Messages reçus ») ── */
  route("POST", "/api/good-deal/annonces/:id/contact", async (req, res, params, body) => {
    const b = body || {};
    if (b.site_perso) { SEC.logSecurity("good_deal_honeypot", { ip: SEC.clientIp(req) }); return sendJSON(res, 400, { error: "Requête invalide." }); }
    const rendu = Number(b._form_ts) || 0;
    if (rendu && Date.now() - rendu < 2500) return sendJSON(res, 400, { error: "Veuillez réessayer dans quelques secondes." });
    const ip = SEC.clientIp(req);
    const limIp = SEC.rateLimit(`gd:contact:ip:${ip}`, 6, 3600000);
    if (!limIp.allowed) return sendJSON(res, 429, { error: `Trop de messages depuis cette connexion. Réessayez dans ${Math.ceil(limIp.retryAfter / 60)} min.` });
    const me = await getCurrentUser(req); const now = maintenant();
    const a = await annonceVisible(params.id, null, now);
    if (!a) return sendJSON(res, 404, { error: "Cette annonce n'est plus en ligne." });
    if (me && Number(me.id) === Number(a.auteur_id)) return sendJSON(res, 400, { error: "C'est votre propre annonce." });
    const prenom = texte(b.prenom, 60), nom = texte(b.nom, 60), email = texte(b.email, 120).toLowerCase(), message = bloc(b.message, 1000);
    if (prenom.length < 2) return sendJSON(res, 400, { error: "Indiquez votre prénom." });
    if (nom.length < 1) return sendJSON(res, 400, { error: "Indiquez votre nom." });
    if (!emailOk(email)) return sendJSON(res, 400, { error: "Cette adresse e-mail ne semble pas valide." });
    if (message.length < 10) return sendJSON(res, 400, { error: "Écrivez un petit message (10 caractères au moins)." });
    const limMail = SEC.rateLimit(`gd:contact:${a.id}:${email}`, 2, 3600000);
    if (!limMail.allowed) return sendJSON(res, 429, { error: "Vous avez déjà écrit à cette personne. Patientez un peu avant de relancer." });
    const r = await db.prepare("INSERT INTO good_deal_messages (annonce_id,destinataire_id,prenom,nom,email,message,statut,created_at) VALUES (?,?,?,?,?,?,'nouveau',?)")
      .run(a.id, Number(a.auteur_id), prenom, nom, email, message, now);
    await notifier(a.auteur_id, "good_deal_message", `Un message pour votre annonce « ${a.titre} »`, `${prenom} ${nom} : ${texte(message, 120)}`, { annonce_id: Number(a.id), message_id: Number(r.lastInsertRowid), lien: "good-deal.html#mes-messages" });
    try {
      const dest = await db.prepare("SELECT email FROM users WHERE id=?").get(Number(a.auteur_id));
      if (dest && dest.email) {
        const base = process.env.PUBLIC_BASE_URL || "https://diaspoactif.com";
        await require("./mailer").sendEmail({
          to: dest.email, subject: `Good Deal — un message pour votre annonce « ${a.titre} »`, replyTo: email, fromName: `${prenom} ${nom}`,
          html: `<div style="font-family:Arial,sans-serif;max-width:560px;margin:auto;color:#0f172a"><h2 style="margin:0 0 8px">Quelqu'un s'intéresse à votre annonce</h2>
            <p style="margin:0 0 12px;color:#475569">« ${esc(a.titre)} »</p>
            <div style="background:#f1f5f9;border-radius:10px;padding:14px;white-space:pre-wrap">${esc(message)}</div>
            <p style="margin:14px 0 4px"><b>${esc(prenom)} ${esc(nom)}</b> — <a href="mailto:${esc(email)}">${esc(email)}</a></p>
            <p style="color:#64748b;font-size:13px">Vous pouvez répondre directement à ce courriel, ou retrouver ce message dans Good Deal &gt; Mes annonces &gt; Messages reçus.<br>
            <a href="${base}/good-deal.html#mes-annonces">Ouvrir Good Deal</a></p></div>`
        });
      }
    } catch (e) { console.error("[good-deal/email]", e.message); }
    sendJSON(res, 201, { ok: true, message: "Votre message a été transmis. La personne vous répondra directement par e-mail." });
  });

  /* ── Commentaires ── */
  route("GET", "/api/good-deal/annonces/:id/commentaires", async (req, res, params) => {
    const me = await getCurrentUser(req); const now = maintenant();
    const a = await annonceVisible(params.id, me, now);
    if (!a) return sendJSON(res, 404, { error: "Cette annonce n'est plus en ligne." });
    const l = await db.prepare("SELECT * FROM good_deal_commentaires WHERE annonce_id=? AND statut='visible' ORDER BY created_at ASC, id ASC LIMIT 100").all(a.id);
    const aut = await auteurs(l.map(c => c.auteur_id));
    sendJSON(res, 200, {
      commentaires: l.map(c => ({
        id: Number(c.id), contenu: c.contenu, cree_le: c.created_at, auteur: aut.get(Number(c.auteur_id)) || { id: Number(c.auteur_id), nom: "Membre", type: "Particulier", photo_url: null },
        peut_supprimer: !!me && (Number(me.id) === Number(c.auteur_id) || Number(me.id) === Number(a.auteur_id) || estAdmin(me)), est_auteur_annonce: Number(c.auteur_id) === Number(a.auteur_id)
      }))
    });
  });
  route("POST", "/api/good-deal/annonces/:id/commentaires", async (req, res, params, body) => {
    const me = await connecte(req, res); if (!me) return;
    const now = maintenant(); const a = await annonceVisible(params.id, me, now);
    if (!a || a.statut !== "active") return sendJSON(res, 404, { error: "Cette annonce n'est plus en ligne." });
    const contenu = bloc((body || {}).contenu, 600);
    if (contenu.length < 2) return sendJSON(res, 400, { error: "Écrivez votre commentaire." });
    const lim = SEC.rateLimit(`gd:comm:${me.id}`, 10, 600000);
    if (!lim.allowed) return sendJSON(res, 429, { error: "Trop de commentaires en peu de temps. Patientez un instant." });
    const r = await db.prepare("INSERT INTO good_deal_commentaires (annonce_id,auteur_id,contenu,statut,created_at) VALUES (?,?,?,'visible',?)").run(a.id, Number(me.id), contenu, now);
    if (Number(me.id) !== Number(a.auteur_id)) {
      const nom = ((await auteurs([me.id])).get(Number(me.id)) || {}).nom || "Un membre";
      await notifier(a.auteur_id, "good_deal_commentaire", `Nouveau commentaire sur « ${a.titre} »`, `${nom} : ${texte(contenu, 120)}`, { annonce_id: Number(a.id), lien: "good-deal.html?annonce=" + Number(a.id) });
    }
    sendJSON(res, 201, { ok: true, id: Number(r.lastInsertRowid) });
  });
  route("DELETE", "/api/good-deal/commentaires/:id", async (req, res, params) => {
    const me = await connecte(req, res); if (!me) return;
    const c = await db.prepare("SELECT * FROM good_deal_commentaires WHERE id=?").get(Number(params.id));
    if (!c) return sendJSON(res, 404, { error: "Commentaire introuvable." });
    const a = await db.prepare("SELECT auteur_id FROM good_deal_annonces WHERE id=?").get(Number(c.annonce_id));
    if (!(Number(me.id) === Number(c.auteur_id) || (a && Number(me.id) === Number(a.auteur_id)) || estAdmin(me))) return sendJSON(res, 403, { error: "Action non autorisée." });
    await db.prepare("UPDATE good_deal_commentaires SET statut='masque' WHERE id=?").run(c.id);
    sendJSON(res, 200, { ok: true });
  });

  /* ── Signalement : 3 comptes différents = annonce masquée en attendant l'administration ── */
  route("POST", "/api/good-deal/annonces/:id/signaler", async (req, res, params, body) => {
    const me = await connecte(req, res); if (!me) return;
    const now = maintenant(); const a = await annonceVisible(params.id, me, now);
    if (!a) return sendJSON(res, 404, { error: "Cette annonce n'est plus en ligne." });
    if (Number(me.id) === Number(a.auteur_id)) return sendJSON(res, 400, { error: "C'est votre propre annonce." });
    const motif = MOTIFS.includes((body || {}).motif) ? body.motif : "autre"; const detail = texte((body || {}).detail, 300);
    if (await db.prepare("SELECT id FROM good_deal_signalements WHERE annonce_id=? AND signaleur_id=?").get(a.id, Number(me.id))) return sendJSON(res, 200, { ok: true, message: "Vous avez déjà signalé cette annonce, merci." });
    await db.prepare("INSERT INTO good_deal_signalements (annonce_id,signaleur_id,motif,detail,statut,created_at) VALUES (?,?,?,?,'ouvert',?)").run(a.id, Number(me.id), motif, detail, now);
    const n = Number(((await db.prepare("SELECT COUNT(*) AS n FROM good_deal_signalements WHERE annonce_id=? AND statut='ouvert'").get(a.id)) || {}).n) || 0;
    if (n >= SEUIL_MASQUAGE && a.statut === "active") {
      await db.prepare("UPDATE good_deal_annonces SET statut='masquee', updated_at=? WHERE id=?").run(now, a.id);
      await notifier(a.auteur_id, "good_deal_verification", `Votre annonce « ${a.titre} » est en cours de vérification`, "Plusieurs membres l'ont signalée : elle est masquée le temps que l'administration l'examine.", { annonce_id: Number(a.id), lien: "good-deal.html#mes-annonces" });
      await notifierAdmins("good_deal_moderation", "Good Deal : une annonce a été masquée", `« ${a.titre} » a reçu ${n} signalements.`, { annonce_id: Number(a.id), lien: "good-deal.html#moderation" });
    }
    sendJSON(res, 201, { ok: true, message: "Merci, votre signalement a été transmis à l'administration." });
  });

  /* ── Suggestions de catégories (utilisées aussi dans le formulaire) : déjà couvertes par /suggestions ── */

  /* ── Administration ── */
  route("GET", "/api/good-deal/admin/moderation", async (req, res) => {
    const me = await adminSeul(req, res); if (!me) return;
    const now = maintenant();
    const ids = new Set();
    (await db.prepare("SELECT DISTINCT annonce_id AS id FROM good_deal_signalements WHERE statut='ouvert'").all()).forEach(r => ids.add(Number(r.id)));
    (await db.prepare("SELECT id FROM good_deal_annonces WHERE statut='masquee'").all()).forEach(r => ids.add(Number(r.id)));
    const items = [];
    for (const id of ids) {
      const a = await db.prepare("SELECT * FROM good_deal_annonces WHERE id=?").get(id); if (!a || a.statut === "supprimee") continue;
      const sg = await db.prepare("SELECT motif, detail, created_at FROM good_deal_signalements WHERE annonce_id=? AND statut='ouvert' ORDER BY created_at DESC").all(id);
      items.push({ a, sg });
    }
    const [aut, lib] = await Promise.all([auteurs(items.map(i => i.a.auteur_id)), mapLibelles(now)]);
    const stats = {
      en_ligne: Number(((await db.prepare(`SELECT COUNT(*) AS n FROM good_deal_annonces WHERE ${ACTIVE}`).get(now)) || {}).n) || 0,
      total: Number(((await db.prepare("SELECT COUNT(*) AS n FROM good_deal_annonces").get()) || {}).n) || 0,
      messages: Number(((await db.prepare("SELECT COUNT(*) AS n FROM good_deal_messages").get()) || {}).n) || 0
    };
    sendJSON(res, 200, {
      stats, a_traiter: items.sort((x, y) => y.sg.length - x.sg.length).map(i => ({
        ...carte(i.a, aut, lib, now), description: i.a.description, statut: i.a.statut, signalements: i.sg.map(s => ({ motif: s.motif, detail: s.detail, date: s.created_at }))
      }))
    });
  });
  route("POST", "/api/good-deal/admin/annonces/:id/decision", async (req, res, params, body) => {
    const me = await adminSeul(req, res); if (!me) return;
    const a = await db.prepare("SELECT * FROM good_deal_annonces WHERE id=?").get(Number(params.id));
    if (!a) return sendJSON(res, 404, { error: "Annonce introuvable." });
    const action = String((body || {}).action || ""); const now = maintenant();
    if (!["masquer", "retablir", "supprimer", "classer"].includes(action)) return sendJSON(res, 400, { error: "Action inconnue." });
    if (action === "masquer") {
      await db.prepare("UPDATE good_deal_annonces SET statut='masquee', updated_at=? WHERE id=?").run(now, a.id);
      await notifier(a.auteur_id, "good_deal_retiree", `Votre annonce « ${a.titre} » a été masquée`, "Elle ne respecte pas les règles du Good Deal. Vous pouvez écrire à l'administration pour en discuter.", { annonce_id: Number(a.id), lien: "good-deal.html#mes-annonces" });
    } else if (action === "supprimer") {
      await db.prepare("UPDATE good_deal_annonces SET statut='supprimee', updated_at=? WHERE id=?").run(now, a.id);
      await notifier(a.auteur_id, "good_deal_retiree", `Votre annonce « ${a.titre} » a été supprimée`, "Elle ne respecte pas les règles du Good Deal.", { annonce_id: Number(a.id), lien: "good-deal.html#mes-annonces" });
    } else if (action === "retablir") {
      await db.prepare("UPDATE good_deal_annonces SET statut='active', updated_at=? WHERE id=?").run(now, a.id);
    }
    await db.prepare("UPDATE good_deal_signalements SET statut='traite' WHERE annonce_id=?").run(a.id);
    sendJSON(res, 200, { ok: true });
  });
  route("GET", "/api/good-deal/admin/categories", async (req, res) => {
    const me = await adminSeul(req, res); if (!me) return;
    const regl = await regles();
    const rows = await db.prepare("SELECT categorie_cle AS cle, categorie AS lib, COUNT(*) AS n FROM good_deal_annonces WHERE statut<>'supprimee' GROUP BY categorie_cle, categorie").all();
    const brut = new Map();
    rows.forEach(r => { let g = brut.get(r.cle); if (!g) { g = { cle: r.cle, n: 0, libs: new Map() }; brut.set(r.cle, g); } g.n += Number(r.n) || 0; g.libs.set(r.lib, (g.libs.get(r.lib) || 0) + Number(r.n)); });
    const cibles = new Map(agreger(rows, regl).map(g => [g.cle, g.libelle]));
    const liste = [...brut.values()].map(g => {
      const rg = regl.get(g.cle); const cible = resoudre(g.cle, regl);
      return { cle: g.cle, libelle: (rg && rg.libelle) || majuscule([...g.libs.entries()].sort((x, y) => y[1] - x[1])[0][0]), n: g.n, fusionnee_vers: cible !== g.cle ? (cibles.get(cible) || cible) : null };
    }).sort((x, y) => y.n - x.n || x.libelle.localeCompare(y.libelle, "fr"));
    sendJSON(res, 200, { categories: liste });
  });
  route("POST", "/api/good-deal/admin/categories", async (req, res, params, body) => {
    const me = await adminSeul(req, res); if (!me) return;
    const b = body || {}; const action = String(b.action || ""); const regl = await regles();
    const maj = async (cle, libelle, fusion) => {
      if (regl.has(cle)) await db.prepare("UPDATE good_deal_categories SET libelle=?, fusion_vers=? WHERE cle=?").run(libelle, fusion, cle);
      else await db.prepare("INSERT INTO good_deal_categories (cle, libelle, fusion_vers) VALUES (?,?,?)").run(cle, libelle, fusion);
    };
    if (action === "renommer") {
      const cle = texte(b.cle, 40), lib = texte(b.libelle, 40); if (!cle || lib.length < 2) return sendJSON(res, 400, { error: "Indiquez le nouveau nom." });
      await maj(cle, majuscule(lib), (regl.get(cle) || {}).fusion_vers || null);
    } else if (action === "fusionner") {
      const source = texte(b.source_cle, 40), libCible = texte(b.cible_libelle, 40), cible = cleCategorie(libCible);
      if (!source || !cible || libCible.length < 2) return sendJSON(res, 400, { error: "Indiquez la catégorie cible." });
      if (cible === source) return sendJSON(res, 400, { error: "La catégorie cible est identique à la source." });
      if (resoudre(cible, regl) === source) return sendJSON(res, 400, { error: "Cette fusion créerait une boucle." });
      await maj(source, (regl.get(source) || {}).libelle || null, cible);
      if (!(regl.get(cible) || {}).libelle) await maj(cible, majuscule(libCible), (regl.get(cible) || {}).fusion_vers || null);
    } else if (action === "defusionner") {
      const cle = texte(b.cle, 40); if (regl.has(cle)) await db.prepare("UPDATE good_deal_categories SET fusion_vers=NULL WHERE cle=?").run(cle);
    } else return sendJSON(res, 400, { error: "Action inconnue." });
    sendJSON(res, 200, { ok: true });
  });
}

module.exports = { register, aAnnonceActive, normaliser, cleCategorie, cleLieu, singulier, lireAnnonce, paysCanonique, agreger, resoudre };
