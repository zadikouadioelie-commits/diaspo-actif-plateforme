/* ═══════════════════════════════════════════════════════
   server/good-deal-geo.js — Good Deal : situer une ville (latitude, longitude) pour chercher « autour de Toulouse, rayon 50 km » (2026-11-29, demande explicite).
   - Géocodeur : l'API publique Open-Meteo (sans clé). On lui envoie UNIQUEMENT un nom de ville, jamais une donnée de compte.
   - Cache en base (good_deal_lieux) : une ville n'est demandée qu'une fois ; « introuvable » est retenu 7 jours pour ne pas harceler le service.
   - Garde-fou : au plus 90 appels par minute pour tout le serveur ; au-delà, on se contente du cache (la recherche reste possible, sans les villes inconnues).
   - La distance est calculée ici (formule de haversine) : SQLite n'a pas de trigonométrie et Postgres non plus sans extension ;
     on prend d'abord un cadre (min/max latitude/longitude) en SQL puis on affine en JavaScript sur les seules villes du cadre.
   ═══════════════════════════════════════════════════════ */

const GEO_URL = "https://geocoding-api.open-meteo.com/v1/search";
const SEPT_JOURS = 7 * 86400000;
const MAX_APPELS_MIN = 90;

const normaliser = s => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/œ/g, "oe").replace(/æ/g, "ae").replace(/[^a-z0-9]+/g, " ").trim();
const cleLieu = s => normaliser(s).slice(0, 60);

let fenetre = { debut: 0, n: 0 };
function appelPermis() {
  const t = Date.now();
  if (t - fenetre.debut > 60000) fenetre = { debut: t, n: 0 };
  return ++fenetre.n <= MAX_APPELS_MIN;
}

/* Recherche brute chez le géocodeur. Renvoie null si le service n'a pas pu répondre (on ne retient alors rien), sinon une liste (éventuellement vide). */
async function chercher(nom, nb) {
  if (!appelPermis()) return null;
  const ctl = new AbortController(); const minuteur = setTimeout(() => ctl.abort(), 4500);
  try {
    const r = await fetch(`${GEO_URL}?name=${encodeURIComponent(String(nom).slice(0, 80))}&count=${nb || 30}&language=fr&format=json`, { signal: ctl.signal, headers: { "user-agent": "diaspoactif-good-deal" } });
    if (!r.ok) return null;
    const d = await r.json();
    return (d.results || []).filter(x => Number.isFinite(x.latitude) && Number.isFinite(x.longitude))
      .map(x => ({ nom: x.name || "", pays: x.country || "", code: String(x.country_code || "").toUpperCase(), region: x.admin1 || "", lat: x.latitude, lon: x.longitude, pop: Number(x.population) || 0 }));
  } catch (_) { return null; } finally { clearTimeout(minuteur); }
}

/* « France », « france », « FR » : le pays d'un résultat correspond-il à celui de l'annonce ou du compte ? */
function memePays(res, pays, canonique) {
  const p = String(pays || "").trim(); if (!p) return true;
  if (/^[A-Za-z]{2}$/.test(p)) return res.code === p.toUpperCase();
  const c = canonique ? canonique(p) : p;
  return cleLieu(res.pays) === cleLieu(c);
}
/* Meilleur résultat : le nom exact d'abord, puis la ville la plus peuplée. */
function meilleur(liste, nom) {
  const k = cleLieu(nom);
  return liste.slice().sort((a, b) => ((cleLieu(b.nom) === k) - (cleLieu(a.nom) === k)) || (b.pop - a.pop))[0] || null;
}

function haversine(lat1, lon1, lat2, lon2) {
  const r = Math.PI / 180, dp = (lat2 - lat1) * r, dl = (lon2 - lon1) * r;
  const h = Math.sin(dp / 2) ** 2 + Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.sin(dl / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(h)));
}

function creer(getDb, canonique) {
  const encours = new Map();
  const cache = new Map(); /* suggestions de saisie : « tou|france » → liste, 1 h */

  async function enregistrer(cle, pc, vc, g) {
    const db = getDb(); const maj = new Date().toISOString();
    await db.prepare(`INSERT INTO good_deal_lieux (cle, pays_cle, ville_cle, lat, lon, trouve, maj) VALUES (?,?,?,?,?,?,?)
      ON CONFLICT(cle) DO UPDATE SET lat=excluded.lat, lon=excluded.lon, trouve=excluded.trouve, maj=excluded.maj`)
      .run(cle, pc, vc, g ? g.lat : null, g ? g.lon : null, g ? 1 : 0, maj);
  }

  /* Situe une ville (dans un pays si on le connaît). Renvoie {lat, lon} ou null. Ne lève jamais d'erreur. */
  async function geocoder(ville, pays) {
    try {
      const vc = cleLieu(ville), pc = cleLieu(pays || ""); if (!vc) return null;
      const cle = pc + "|" + vc; const db = getDb();
      const l = await db.prepare("SELECT lat, lon, trouve, maj FROM good_deal_lieux WHERE cle=?").get(cle);
      if (l) {
        if (Number(l.trouve) === 1) return { lat: Number(l.lat), lon: Number(l.lon) };
        if (Date.now() - Date.parse(l.maj) < SEPT_JOURS) return null;
      }
      if (encours.has(cle)) return encours.get(cle);
      const p = (async () => {
        const res = await chercher(ville, 30);
        if (res === null) return null; /* service indisponible : on réessaiera */
        const bons = res.filter(x => memePays(x, pays, canonique));
        const g = meilleur(bons, ville);
        await enregistrer(cle, pc, vc, g);
        return g ? { lat: g.lat, lon: g.lon } : null;
      })().catch(() => null).finally(() => encours.delete(cle));
      encours.set(cle, p);
      return p;
    } catch (_) { return null; }
  }

  /* Situe (par lots) les villes des annonces en ligne qui n'ont pas encore de coordonnées. */
  async function completer(maintenant, active) {
    try {
      const db = getDb();
      const manquantes = await db.prepare(`SELECT a.pays_cle AS pc, a.ville_cle AS vc, MIN(a.pays) AS pays, MIN(a.ville) AS ville FROM good_deal_annonces a
        WHERE ${active} AND a.ville_cle<>'' AND NOT EXISTS (SELECT 1 FROM good_deal_lieux l WHERE l.cle = a.pays_cle || '|' || a.ville_cle)
        GROUP BY a.pays_cle, a.ville_cle LIMIT 24`).all(maintenant);
      for (let i = 0; i < manquantes.length; i += 6) await Promise.all(manquantes.slice(i, i + 6).map(m => geocoder(m.ville, m.pays)));
    } catch (_) { /* la recherche par rayon reste possible avec ce qui est déjà connu */ }
  }

  /* Clés « pays|ville » des villes connues situées à moins de `km` du point. */
  async function proches(centre, km) {
    const db = getDb();
    const dLat = km / 111.2, dLon = km / (111.2 * Math.max(0.05, Math.cos(centre.lat * Math.PI / 180)));
    const rows = await db.prepare("SELECT cle, lat, lon FROM good_deal_lieux WHERE trouve=1 AND lat BETWEEN ? AND ? AND lon BETWEEN ? AND ?")
      .all(centre.lat - dLat, centre.lat + dLat, centre.lon - dLon, centre.lon + dLon);
    return rows.filter(r => haversine(centre.lat, centre.lon, Number(r.lat), Number(r.lon)) <= km + 0.001).map(r => r.cle);
  }

  /* Coordonnées connues d'une liste de clés « pays|ville » (pour afficher « à 23 km »). */
  async function coordonnees(cles) {
    const db = getDb(); const m = new Map(); const u = [...new Set(cles)].filter(Boolean);
    for (let i = 0; i < u.length; i += 200) {
      const part = u.slice(i, i + 200);
      const rows = await db.prepare(`SELECT cle, lat, lon FROM good_deal_lieux WHERE trouve=1 AND cle IN (${part.map(() => "?").join(",")})`).all(...part);
      rows.forEach(r => m.set(r.cle, { lat: Number(r.lat), lon: Number(r.lon) }));
    }
    return m;
  }

  /* Villes du monde pour la saisie (« tou » → Toulouse, Toulon…), dans le pays choisi s'il y en a un. Mémorisé 1 h. */
  async function suggerer(frappe, pays) {
    const k = cleLieu(frappe) + "|" + cleLieu(pays || ""); if (cleLieu(frappe).length < 3) return [];
    const c = cache.get(k); if (c && Date.now() - c.t < 3600000) return c.v;
    const res = await chercher(frappe, 20);
    if (res === null) return [];
    const vus = new Set(); const sortie = [];
    res.filter(x => memePays(x, pays, canonique)).sort((a, b) => b.pop - a.pop).forEach(x => {
      const id = cleLieu(x.nom) + "|" + cleLieu(x.pays); if (vus.has(id)) return; vus.add(id);
      sortie.push({ nom: x.nom, pays: x.pays, detail: [x.region, x.pays].filter(Boolean).join(", "), lat: x.lat, lon: x.lon });
    });
    if (cache.size > 500) cache.clear();
    cache.set(k, { t: Date.now(), v: sortie });
    return sortie;
  }

  return { geocoder, completer, proches, coordonnees, suggerer };
}

module.exports = { creer, haversine, memePays, meilleur, cleLieu };
