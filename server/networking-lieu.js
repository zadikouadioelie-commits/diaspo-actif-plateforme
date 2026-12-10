/* ═════════════════════════════════════════════════
   server/networking-lieu.js — situer le LIEU d'un événement (latitude, longitude) pour le Networking (2026-12-10)

   Le champ « Adresse exacte / GPS » de l'événement est du texte libre. Ordre de préférence :
     1. coordonnées écrites telles quelles, ou lien Google Maps (dont la « position » envoyée depuis WhatsApp) → EXACT, aucun appel ;
     2. lien court Google Maps (maps.app.goo.gl…) → on suit la redirection côté serveur et on lit les coordonnées → EXACT ;
     3. adresse écrite → géocodeur public OpenStreetMap (Nominatim) → APPROCHÉ (le networking demandera à l'organisateur de confirmer) ;
     4. rien d'utilisable → null (l'organisateur place le point lui-même : bouton « Utiliser ma position actuelle »).
   Garde-fous : seuls les liens courts d'une liste blanche d'hôtes Google sont suivis (jamais une adresse choisie par un visiteur) ;
   le géocodeur ne reçoit QUE le texte de l'adresse de l'événement (publique), jamais une donnée de compte ; au plus 1 appel par seconde.
   `fetchImpl` est injectable pour les tests.
   ═════════════════════════════════════════════════ */
"use strict";

const { lireCoordonnees } = require("./networking-regles");

const HOTES_LIENS_COURTS = ["maps.app.goo.gl", "goo.gl", "g.co", "maps.google.com", "www.google.com", "google.com"];
const NOMINATIM = "https://nominatim.openstreetmap.org/search";
const DELAI_MS = 4500;

let dernierAppelGeocodeur = 0;

function hoteAutorise(url) {
  try {
    const u = new URL(url);
    if (u.protocol !== "https:") return false;
    const h = u.hostname.toLowerCase();
    return HOTES_LIENS_COURTS.includes(h) && (h !== "www.google.com" && h !== "google.com" || /^\/maps/.test(u.pathname));
  } catch (e) { return false; }
}

async function avecDelai(fetchImpl, url, options) {
  const ctl = new AbortController();
  const minuteur = setTimeout(() => ctl.abort(), DELAI_MS);
  try { return await fetchImpl(url, { ...options, signal: ctl.signal }); } finally { clearTimeout(minuteur); }
}

/* Retourne { lat, lon, source: 'coordonnees'|'lien_court'|'adresse', exact: boolean } ou null. Ne lève jamais d'erreur. */
async function situerLieu(texte, { fetchImpl = (typeof fetch === "function" ? fetch : null), maintenant = Date.now } = {}) {
  try {
    const t = String(texte == null ? "" : texte).trim().slice(0, 500);
    if (!t) return null;
    const direct = lireCoordonnees(t);
    if (direct) return { ...direct, source: "coordonnees", exact: true };
    if (!fetchImpl) return null;

    if (/^https?:\/\//i.test(t)) {
      if (!hoteAutorise(t)) return null; // lien quelconque : jamais suivi
      const r = await avecDelai(fetchImpl, t, { redirect: "follow", headers: { "user-agent": "diaspoactif-lieu" } });
      const final = (r && r.url) || "";
      if (final && hoteAutorise(final)) {
        const c = lireCoordonnees(final);
        if (c) return { ...c, source: "lien_court", exact: true };
      }
      return null; // lien sans coordonnées lisibles : on ne devine pas
    }

    // Adresse écrite : au moins 6 caractères et une lettre (évite de géocoder « 12 »).
    if (t.length < 6 || !/[A-Za-zÀ-ÿ]/.test(t)) return null;
    const attente = 1000 - (maintenant() - dernierAppelGeocodeur);
    if (attente > 0) await new Promise(res => setTimeout(res, attente));
    dernierAppelGeocodeur = maintenant();
    const r = await avecDelai(fetchImpl, `${NOMINATIM}?format=json&limit=1&addressdetails=0&q=${encodeURIComponent(t)}`, { headers: { "user-agent": "diaspoactif-lieu", "accept-language": "fr" } });
    if (!r || !r.ok) return null;
    const liste = await r.json();
    const p = Array.isArray(liste) ? liste[0] : null;
    const lat = p ? parseFloat(p.lat) : NaN, lon = p ? parseFloat(p.lon) : NaN;
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
    return { lat, lon, source: "adresse", exact: false };
  } catch (e) {
    return null;
  }
}

module.exports = { situerLieu, hoteAutorise, HOTES_LIENS_COURTS };
