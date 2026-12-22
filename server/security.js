/* ===========================================================
   DIASPO'ACTIF — Module de sécurité, validation & résilience
   Sans dépendance externe (Node natif uniquement), à UNE exception
   volontaire : sanitize-html (section 7 ci-dessous) — la sanitisation
   anti-XSS d'un contenu HTML riche saisi par l'utilisateur est un
   domaine où une librairie éprouvée (des années de cas limites/
   contournements corrigés) l'emporte largement sur du code maison,
   contrairement au reste de ce fichier (détection de type de
   fichier, validation, rate-limiting...) qui reste par nature
   suffisamment simple pour rester en Node natif. Décision actée
   avec l'utilisateur (2026-09-25, demande explicite "éditeur de
   texte enrichi réutilisable").
   Regroupe : en-têtes HTTP de sécurité, rate-limiting,
   validation/nettoyage des entrées, détection de type de
   fichier, messages d'erreur sûrs, journalisation, sanitisation
   HTML riche.
   =========================================================== */
const crypto = require("node:crypto");
/* Épinglé EXACTEMENT à 2.17.1 (voir package.json, --save-exact) — panne de production réelle
   constatée le 2026-09-25 : sanitize-html >=2.17.2 dépend d'htmlparser2 >=10, devenu un paquet
   ESM pur ("type":"module", aucun point d'entrée CommonJS), que require() charge sans erreur en
   local (Node 24 y a un interop silencieux) mais fait planter TOUT le serveur au démarrage sur
   Vercel ("require() of ES Module ... not supported"). 2.17.1 est la dernière version dont la
   dépendance (htmlparser2 ^8.0.0) est encore purement CommonJS. Les 2-3 CVE modérées corrigées
   dans les versions plus récentes (bypass de schéma via les attributs action/formaction/data/
   poster/background, SVG/SMIL, mutation-XSS via allowedTags) ne s'appliquent pas ici : aucun de
   ces attributs ni des balises <svg>/<img>/<textarea>/<form> ne figure dans RICH_HTML_OPTIONS
   ci-dessous (testé explicitement contre ces 3 vecteurs avant ce choix) — ne PAS mettre à jour
   sans revérifier ce point ET tester un déploiement réel sur Vercel avant de fusionner. */
const sanitizeHtml = require("sanitize-html");

/* ---------------------------------------------------------------
   1. EN-TÊTES HTTP DE SÉCURITÉ
   Appliqués à CHAQUE réponse via le handler central.
   CSP adaptée : le site a 1378 handlers inline → 'unsafe-inline'
   obligatoire pour scripts/styles. On restreint le reste.
--------------------------------------------------------------- */
const CSP = [
  "default-src 'self'",
  /* accounts.google.com/gsi/* (2026-12-22) : « Continuer avec Google ». Les quatre directives
     exigées par Google Identity Services sont autorisées au CHEMIN près (/gsi/client, /gsi/style,
     /gsi/) et non à l'origine entière — le bouton est rendu dans une iframe servie par Google, et
     sans ces lignes « default-src 'self' » le bloque en silence, sans la moindre erreur visible.
     Voir server/auth-google.js et assets/auth-google.js. */
  "script-src 'self' 'unsafe-inline' 'unsafe-eval' https://cdn.jsdelivr.net https://cdnjs.cloudflare.com https://accounts.google.com/gsi/client",
  "style-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net https://cdnjs.cloudflare.com https://fonts.googleapis.com https://accounts.google.com/gsi/style",
  "img-src 'self' data: blob: https:",
  "font-src 'self' data: https://cdnjs.cloudflare.com https://fonts.gstatic.com",
  /* jsdelivr : uniquement pour charger les contours réels des continents (world-atlas,
     carte animée du hero — 2026-08-19). Le script d3-geo/topojson lui-même était déjà
     autorisé via script-src ci-dessus ; connect-src devait l'être aussi pour le fetch()
     des données topojson elles-mêmes. */
  /* video.bunnycdn.com (2026-10-13) : envoi direct des vidéos des Reels vers Bunny Stream (protocole TUS, voir server/reels-upload.js). */
  /* *.b-cdn.net (2026-10-13) : le lecteur HLS des Reels (hls.js) charge la liste de lecture et les segments de la bibliothèque Bunny Stream
     (vz-xxxxxxxx-xxx.b-cdn.net) par requête réseau, pas seulement par balise <video>. */
  "connect-src 'self' https://diaspoactif-media.b-cdn.net https://*.b-cdn.net https://cdn.jsdelivr.net https://video.bunnycdn.com https://accounts.google.com/gsi/",
  "media-src 'self' data: blob: https:",
  /* worker-src blob: (2026-10-08) : la lecture de texte dans le navigateur (tesseract.js, éditeur de prototype de carte de
     membre — assets/carte-proto.js) exécute son moteur dans un Worker créé depuis un blob ; sans cette directive,
     « default-src 'self' » le bloque. Les scripts du moteur et ses données de langue viennent de cdn.jsdelivr.net, déjà
     autorisé (script-src / connect-src). */
  "worker-src 'self' blob:",
  /* frame-src : lecteur YouTube intégré dans la modale des vidéos tutoriels (2026-09-18) —
     sans cette directive, "default-src 'self'" bloque silencieusement tout <iframe> vers un
     domaine externe, y compris youtube.com. */
  /* + player.vimeo.com (2026-10-17) : vidéos jointes aux rubriques d'un business plan (liens YouTube / Vimeo intégrés). */
  /* + *.b-cdn.net (2026-10-30) : lecteur PDF intégré des leçons de formation et du Studio (documents hébergés sur le CDN Bunny). */
  /* + accounts.google.com/gsi/ (2026-12-22) : le bouton « Continuer avec Google » est une iframe. */
  "frame-src 'self' https://www.youtube.com https://player.vimeo.com https://*.b-cdn.net https://accounts.google.com/gsi/",
  "frame-ancestors 'self'",
  "base-uri 'self'",
  "form-action 'self'",
  "object-src 'none'",
].join("; ");

function applySecurityHeaders(res) {
  try {
    res.setHeader("Content-Security-Policy", CSP);
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Frame-Options", "SAMEORIGIN");
    res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    res.setHeader("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
    res.setHeader("Permissions-Policy", "geolocation=(self), microphone=(self), camera=(self), payment=()");
    res.setHeader("X-XSS-Protection", "0"); // obsolète, désactivé au profit de CSP
    if (res.removeHeader) res.removeHeader("X-Powered-By");
  } catch (_) { /* headers déjà envoyés — on ignore */ }
}

/* ---------------------------------------------------------------
   2. RATE-LIMITING (fenêtre glissante en mémoire)
   Note : sur Vercel serverless la mémoire n'est pas partagée
   entre invocations → protection best-effort. Le login utilise
   EN PLUS un suivi persistant en base (voir index.js).
--------------------------------------------------------------- */
const _buckets = new Map();

function rateLimit(key, maxRequests, windowMs) {
  const now = Date.now();
  let hits = _buckets.get(key);
  if (!hits) { hits = []; _buckets.set(key, hits); }
  while (hits.length && hits[0] <= now - windowMs) hits.shift();
  if (hits.length >= maxRequests) {
    const retryAfter = Math.ceil((hits[0] + windowMs - now) / 1000);
    return { allowed: false, retryAfter };
  }
  hits.push(now);
  return { allowed: true, remaining: maxRequests - hits.length };
}

const _cleanup = setInterval(() => {
  const now = Date.now();
  for (const [key, hits] of _buckets) {
    while (hits.length && hits[0] <= now - 3600000) hits.shift();
    if (!hits.length) _buckets.delete(key);
  }
}, 600000);
if (_cleanup.unref) _cleanup.unref();

function clientIp(req) {
  const xff = req.headers["x-forwarded-for"];
  if (xff) return String(xff).split(",")[0].trim();
  return (req.socket && req.socket.remoteAddress) || "unknown";
}

/* ---------------------------------------------------------------
   3. VALIDATION & NETTOYAGE DES ENTRÉES
--------------------------------------------------------------- */
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const URL_RE   = /^https?:\/\/[^\s/$.?#].[^\s]*$/i;
const PHONE_RE = /^[+]?[0-9\s().-]{6,20}$/;

function isValidEmail(s)  { return typeof s === "string" && s.length <= 254 && EMAIL_RE.test(s); }
function isValidUrl(s)    { return typeof s === "string" && s.length <= 2048 && URL_RE.test(s); }
function isValidPhone(s)  { return typeof s === "string" && PHONE_RE.test(s); }
function normalizeEmail(s){ return typeof s === "string" ? s.trim().toLowerCase() : ""; }

/* Retire les caractères de contrôle, limite la longueur, trim. */
function sanitizeString(s, maxLen = 5000) {
  if (typeof s !== "string") return "";
  // eslint-disable-next-line no-control-regex
  return s.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, "").slice(0, maxLen).trim();
}

/* Échappement HTML (défense en profondeur contre XSS côté rendu). */
function escapeHtml(s) {
  return String(s == null ? "" : s)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

/* ---------------------------------------------------------------
   4. DÉTECTION DE TYPE DE FICHIER PAR SIGNATURE (magic bytes)
   Empêche de faire passer un exécutable/HTML pour une image.
--------------------------------------------------------------- */
function sniffImageType(buffer) {
  if (!buffer || buffer.length < 12) return null;
  const b = buffer;
  if (b[0] === 0xFF && b[1] === 0xD8 && b[2] === 0xFF) return "image/jpeg";
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4E && b[3] === 0x47) return "image/png";
  if (b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46) return "image/gif";
  if (b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 &&
      b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return "image/webp";
  const head = b.slice(0, 1024).toString("utf8").toLowerCase();
  if (head.includes("<svg")) return "image/svg+xml";
  return null;
}

/* Un SVG peut contenir du JS → refusé par défaut pour avatars/bannières. */
const SAFE_RASTER = new Set(["image/jpeg", "image/png", "image/gif", "image/webp"]);
function isSafeRasterImage(buffer) {
  const t = sniffImageType(buffer);
  return t && SAFE_RASTER.has(t) ? t : null;
}

/* Détecte les formats intrinsèquement dangereux à héberger/servir (HTML actif, exécutables),
   pour les endpoints qui acceptent volontairement "tout type de fichier" (ex. pièces jointes
   libres) mais ne doivent pas devenir un vecteur XSS stocké ou de distribution de malware. */
function isDangerousFile(buffer) {
  if (!buffer || !buffer.length) return false;
  const head = buffer.slice(0, 512).toString("utf8").toLowerCase();
  if (/<!doctype\s+html|<html[\s>]|<script[\s>]/.test(head)) return true; // HTML/JS actif
  if (buffer[0] === 0x4D && buffer[1] === 0x5A) return true; // MZ — exécutable Windows (PE)
  if (buffer[0] === 0x7F && buffer[1] === 0x45 && buffer[2] === 0x4C && buffer[3] === 0x46) return true; // ELF — exécutable Linux
  if (buffer[0] === 0x23 && buffer[1] === 0x21) return true; // #! — script shebang
  return false;
}

/* Vérifie que le fichier est bien une vidéo MP4/WebM par ses magic bytes (pas juste l'extension). */
function isSafeVideo(buffer) {
  if (!buffer || buffer.length < 12) return null;
  const b = buffer;
  if (b[4] === 0x66 && b[5] === 0x74 && b[6] === 0x79 && b[7] === 0x70) return "video/mp4"; // ftyp
  if (b[0] === 0x1A && b[1] === 0x45 && b[2] === 0xDF && b[3] === 0xA3) return "video/webm";
  return null;
}

/* ---------------------------------------------------------------
   5. MESSAGES D'ERREUR SÛRS
   Renvoie un message générique au client, journalise le détail.
--------------------------------------------------------------- */
function safeError(e, context = "") {
  const id = crypto.randomBytes(4).toString("hex");
  const detail = e && e.message ? e.message : String(e);
  console.error(`[erreur ${id}]${context ? " " + context : ""}: ${detail}`);
  return { error: "Une erreur interne est survenue. Réessayez.", ref: id };
}

/* ---------------------------------------------------------------
   6. JOURNALISATION D'ÉVÉNEMENTS DE SÉCURITÉ
--------------------------------------------------------------- */
function logSecurity(event, data = {}) {
  const line = { t: new Date().toISOString(), event, ...data };
  console.log("[security]", JSON.stringify(line));
}

/* ---------------------------------------------------------------
   7. SANITISATION HTML RICHE (assets/rich-editor.js, 2026-09-25)
   Point de passage OBLIGATOIRE avant toute écriture en base d'un
   champ édité par le composant d'édition riche — jamais fait
   confiance au HTML envoyé par le client, même pour un compte admin
   (voir faq.reponse, corrigé le même jour : affiché SANS échappement
   depuis le début, donc un vecteur XSS stocké tant que la sauvegarde
   elle-même n'est pas nettoyée ici). Liste blanche stricte, calée
   sur la barre d'outils demandée — rien de plus (pas d'images, pas
   d'iframes, pas de tableaux) : ce que l'éditeur ne sait pas
   produire, le nettoyeur ne doit pas l'accepter non plus.
--------------------------------------------------------------- */
const COULEUR_OK = /^(?:#[0-9a-f]{3}|#[0-9a-f]{6}|rgb\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}\s*\))$/i;
const RICH_HTML_OPTIONS = {
  /* 2026-10-18 (traitement de texte complet : lettre de motivation + CV) : span (couleur, surlignage, police, taille),
     s/strike (barré), sub/sup (indice/exposant). Aucune autre balise n'est ajoutée. */
  allowedTags: ["p", "br", "strong", "b", "em", "i", "u", "s", "strike", "sub", "sup", "span", "ul", "ol", "li", "h2", "h3", "h4", "blockquote", "a"],
  allowedAttributes: {
    a: ["href", "target", "rel"],
    // `style` doit être explicitement listé ici pour que allowedStyles (ci-dessous) ait quoi
    // que ce soit à filtrer — sans ça, sanitize-html retire l'attribut style en entier avant
    // même de regarder son contenu (vérifié en testant : "text-align:center" disparaissait
    // silencieusement malgré allowedStyles seul). Tous les blocs pouvant recevoir un alignement
    // (execCommand justifyLeft/Center/Right agit sur le bloc englobant le curseur, quel qu'il
    // soit parmi ceux-ci).
    p: ["style"], h2: ["style"], h3: ["style"], h4: ["style"], blockquote: ["style"], li: ["style"], span: ["style"],
    /* 2026-10-28 (bug trouvé en testant la couleur de l'écriture) : quand la sélection coïncide exactement avec un passage en gras/italique/souligné, le navigateur pose la couleur
       SUR cette balise (<strong style="color:…">) au lieu d'ajouter un <span> — la couleur disparaissait alors à l'enregistrement. Mêmes valeurs autorisées (allowedStyles) que pour <span>. */
    strong: ["style"], b: ["style"], em: ["style"], i: ["style"], u: ["style"], s: ["style"], strike: ["style"], sub: ["style"], sup: ["style"],
  },
  // http(s)/mailto uniquement — bloque javascript:/data: et autres schémas actifs.
  allowedSchemes: ["http", "https", "mailto"],
  // Alignement (execCommand justifyLeft/Center/Right) : seule propriété de style tolérée,
  // et seulement ces 3 valeurs — jamais de style arbitraire (fuite de mise en page/exfiltration
  // via des sélecteurs CSS exotiques).
  allowedStyles: { "*": {
    "text-align": [/^left$/, /^center$/, /^right$/, /^justify$/],
    /* Couleurs : #rgb, #rrggbb ou rgb(r, g, b) uniquement (c'est ce que produit le navigateur) — jamais url(), var(), expression(). */
    "color": [COULEUR_OK],
    "background-color": [COULEUR_OK],
    /* Police : liste fermée de familles courantes (le navigateur écrit la famille choisie, éventuellement entre guillemets). */
    "font-family": [/^["']?(Arial|Helvetica|Georgia|Times New Roman|Verdana|Tahoma|Trebuchet MS|Courier New|Garamond|Calibri|Cambria|Comic Sans MS|Palatino Linotype|Segoe UI|sans-serif|serif|monospace)["']?(\s*,\s*["']?(Arial|Helvetica|Georgia|Times New Roman|Verdana|Tahoma|Trebuchet MS|Courier New|Garamond|Calibri|Cambria|Comic Sans MS|Palatino Linotype|Segoe UI|sans-serif|serif|monospace)["']?)*$/i],
    /* Taille : de 6 à 96, en pt ou px, une décimale au plus. */
    "font-size": [/^(?:[6-9]|[1-8]\d|9[0-6])(?:\.\d)?(?:pt|px)$/],
    "line-height": [/^(?:[1-3](?:\.\d{1,2})?|\d{2,3}%)$/],
  } },
  // Un lien fabriqué par l'éditeur n'a jamais target/rel — ajoutés systématiquement ici plutôt
  // que de faire confiance à ce que le client aurait pu envoyer (rel manquant = vulnérable au
  // tabnabbing ; voir la CSP déjà en place pour le reste du site, même logique de défense
  // "jamais confiance dans ce qui vient du client").
  transformTags: {
    a: sanitizeHtml.simpleTransform("a", { target: "_blank", rel: "noopener noreferrer" }),
    // Filet de sécurité (2026-09-25, bug réel constaté en testant) — assets/rich-editor.js force
    // désormais <p> pour chaque Entrée (defaultParagraphSeparator), mais un <div> peut encore
    // survenir par un autre chemin (copier-coller depuis Word/un autre site, navigateur non
    // Blink...) ; sans ce filet, un <div> n'étant pas dans allowedTags disparaissait avec son
    // contenu FUSIONNÉ au paragraphe suivant (aucun <p> résiduel pour les séparer) — exactement
    // le risque que la demande interdisait explicitement ("ne jamais transformer plusieurs
    // paragraphes en un seul bloc"). transformTags s'applique AVANT le filtre allowedTags
    // (vérifié en testant), donc un <div> renommé en <p> ici est ensuite normalement accepté.
    div: "p",
  },
  disallowedTagsMode: "discard",
};
function sanitizeRichHtml(html) {
  if (typeof html !== "string" || !html.trim()) return "";
  return sanitizeHtml(html, RICH_HTML_OPTIONS).trim();
}

/* Titre d'une publication (2026-10-05) : mise en forme en ligne uniquement (gras, italique,
   souligné) — jamais de bloc, de lien ni de style libre. Les retours à la ligne / paragraphes de
   l'éditeur sont ramenés à une espace : un titre tient sur un seul bloc. */
function sanitizeInlineHtml(html) {
  if (typeof html !== "string" || !html.trim()) return "";
  const aplati = html.replace(/<\/p>\s*<p[^>]*>/gi, " ").replace(/<br\s*\/?>/gi, " ");
  return sanitizeHtml(aplati, { allowedTags: ["strong", "b", "em", "i", "u"], allowedAttributes: {}, disallowedTagsMode: "discard" }).replace(/\s+/g, " ").trim();
}

module.exports = {
  sanitizeInlineHtml,
  applySecurityHeaders,
  rateLimit,
  clientIp,
  isValidEmail, isValidUrl, isValidPhone, normalizeEmail,
  sanitizeString, escapeHtml,
  sniffImageType, isSafeRasterImage, isSafeVideo, isDangerousFile,
  safeError, logSecurity,
  sanitizeRichHtml,
};
