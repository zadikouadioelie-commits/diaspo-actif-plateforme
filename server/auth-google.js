/* ═══════════════════════════════════════════════════════════════════════════════════════
   server/auth-google.js — « Continuer avec Google » : vérification du jeton, sans dépendance

   CE QUE FAIT CE MODULE. Le navigateur obtient de Google un jeton d'identité (un JWT signé par
   Google, via Google Identity Services) et nous l'envoie. Ici on VÉRIFIE ce jeton, et on en tire
   une identité sûre : identifiant Google stable, e-mail, prénom, nom, photo.

   POURQUOI PAS LE FLUX OAUTH CLASSIQUE (code + échange de jeton, comme server/index.js le fait
   pour l'agenda Google) ? Parce qu'ici on ne veut RIEN faire au nom de la personne : ni lire son
   agenda, ni ses contacts. On veut seulement savoir qui elle est. Le jeton d'identité suffit, et
   il ne demande AUCUN secret côté serveur — seulement l'identifiant public du client. Un secret
   de moins à poser, à faire tourner et à perdre (voir CLAUDE.md §5.8).

   CE QUI EST VÉRIFIÉ — et pourquoi chaque point compte
   ───────────────────────────────────────────────────
     • la SIGNATURE, contre les clés publiques de Google (JWKS, mises en cache) : sans ça
       n'importe qui fabriquerait un jeton affirmant être n'importe quel e-mail ;
     • `aud` = NOTRE identifiant de client : un jeton valide émis pour une AUTRE application
       serait sinon accepté ici — c'est l'erreur classique de cette intégration ;
     • `iss` = Google, `exp`/`iat` dans la fenêtre : un jeton expiré ou rejoué est refusé ;
     • `email_verified` : Google lui-même doit avoir validé l'adresse, sinon on laisserait
       quelqu'un s'approprier le compte d'autrui par simple homonymie d'adresse.

   L'IDENTITÉ RETENUE EST `sub`, PAS L'E-MAIL. L'e-mail d'un compte Google peut changer ; `sub`
   est l'identifiant stable et définitif. C'est lui qu'on range dans users.google_sub.

   Activation : GOOGLE_AUTH_CLIENT_ID. Absente → googleActif = false, et les routes répondent
   proprement « indisponible » au lieu de planter.
   ═══════════════════════════════════════════════════════════════════════════════════════ */
"use strict";

const crypto = require("node:crypto");

const CLIENT_ID = process.env.GOOGLE_AUTH_CLIENT_ID || "";
const googleActif = !!CLIENT_ID;

const JWKS_URL = process.env.GOOGLE_JWKS_URL || "https://www.googleapis.com/oauth2/v3/certs";
const EMETTEURS = new Set(["accounts.google.com", "https://accounts.google.com"]);
/* Tolérance d'horloge : deux serveurs ne sont jamais à la seconde près, et un jeton tout juste
   émis serait refusé « émis dans le futur » sans cette marge. */
const MARGE_HORLOGE_S = 120;

if (!googleActif) {
  console.log("[auth-google] GOOGLE_AUTH_CLIENT_ID absente — « Continuer avec Google » désactivé.");
}

/* ── Clés publiques de Google ────────────────────────────────────────────────────────────
   Mises en cache : Google autorise ~1 requête par clé et par heure sans se plaindre, mais une
   connexion ne doit pas dépendre d'un aller-retour réseau supplémentaire. Le cache respecte le
   max-age annoncé par Google, avec un plancher de 5 minutes et un plafond d'une heure. */
let _cleCache = { clefs: null, expire: 0 };

async function clesGoogle(fetchImpl = fetch) {
  if (_cleCache.clefs && _cleCache.expire > Date.now()) return _cleCache.clefs;
  const r = await fetchImpl(JWKS_URL);
  if (!r.ok) throw refus(`Clés Google inaccessibles (${r.status}).`, "GOOGLE_INDISPONIBLE");
  const data = await r.json();
  if (!data || !Array.isArray(data.keys) || !data.keys.length) throw refus("Clés Google illisibles.", "GOOGLE_INDISPONIBLE");
  const maxAge = Number(/max-age=(\d+)/.exec(r.headers.get("cache-control") || "")?.[1]) || 0;
  const duree = Math.min(Math.max(maxAge, 300), 3600) * 1000;
  _cleCache = { clefs: data.keys, expire: Date.now() + duree };
  return data.keys;
}

/* Vide le cache — utilisé quand un `kid` inconnu arrive : Google fait tourner ses clés, et un
   jeton légitime signé par une clé toute neuve ne doit pas être refusé pour cette seule raison. */
function oublierCles() { _cleCache = { clefs: null, expire: 0 }; }

/* ── Vérification du jeton ───────────────────────────────────────────────────────────────── */

const partieJson = (p) => JSON.parse(Buffer.from(p, "base64url").toString("utf8"));

async function verifierJetonGoogle(idToken, { fetchImpl = fetch, maintenant = () => Date.now() } = {}) {
  if (!googleActif) throw refus("Connexion Google non configurée.", "GOOGLE_INACTIF");
  if (!idToken || typeof idToken !== "string") throw refus("Jeton Google absent.");

  const morceaux = idToken.split(".");
  if (morceaux.length !== 3) throw refus("Jeton Google mal formé.");
  const [entete64, charge64, signature64] = morceaux;

  let entete, charge;
  try { entete = partieJson(entete64); charge = partieJson(charge64); }
  catch { throw refus("Jeton Google illisible."); }

  if (entete.alg !== "RS256") throw refus("Signature Google de type inattendu.");

  /* Signature d'abord : tant qu'elle n'est pas vérifiée, le contenu du jeton n'est qu'une
     affirmation d'un inconnu. Aucune décision ne doit s'appuyer dessus avant. */
  let clefs = await clesGoogle(fetchImpl);
  let clef = clefs.find((k) => k.kid === entete.kid);
  if (!clef) {                       // rotation de clés chez Google : on relit une fois.
    oublierCles();
    clefs = await clesGoogle(fetchImpl);
    clef = clefs.find((k) => k.kid === entete.kid);
  }
  if (!clef) throw refus("Signature Google inconnue.");

  const valide = crypto.verify(
    "RSA-SHA256",
    Buffer.from(`${entete64}.${charge64}`),
    crypto.createPublicKey({ key: clef, format: "jwk" }),
    Buffer.from(signature64, "base64url")
  );
  if (!valide) throw refus("Signature Google invalide.");

  /* Le jeton est authentiquement de Google. Reste à vérifier qu'il nous est bien destiné. */
  if (!EMETTEURS.has(String(charge.iss))) throw refus("Émetteur du jeton inattendu.");
  if (String(charge.aud) !== CLIENT_ID) throw refus("Ce jeton Google a été émis pour une autre application.");

  const maintenantS = Math.floor(maintenant() / 1000);
  if (!charge.exp || Number(charge.exp) + MARGE_HORLOGE_S < maintenantS) throw refus("Jeton Google expiré. Réessayez.");
  if (charge.iat && Number(charge.iat) - MARGE_HORLOGE_S > maintenantS) throw refus("Jeton Google émis dans le futur.");

  if (!charge.sub) throw refus("Jeton Google sans identifiant.");
  if (!charge.email) throw refus("Ce compte Google ne partage pas d'adresse e-mail.");
  if (charge.email_verified !== true && charge.email_verified !== "true") {
    throw refus("L'adresse de ce compte Google n'est pas vérifiée par Google.");
  }

  return {
    sub: String(charge.sub),
    email: String(charge.email).trim().toLowerCase(),
    prenom: charge.given_name ? String(charge.given_name).trim() : null,
    nom: charge.family_name ? String(charge.family_name).trim() : null,
    nomComplet: charge.name ? String(charge.name).trim() : null,
    photo: charge.picture ? String(charge.picture) : null,
  };
}

/* ── Jeton de pré-inscription ─────────────────────────────────────────────────────────────
   Google nous dit QUI est la personne, mais un compte Diaspo'Actif exige davantage : pays
   d'origine, pays de résidence, domaine, présentation, et l'acceptation des documents légaux
   (server/index.js, POST /api/auth/signup). On ne crée donc AUCUN compte à ce stade — sinon un
   abandon en cours de route laisserait un compte fantôme, sans CGU acceptées.

   À la place, l'identité vérifiée est scellée dans ce jeton court (15 min), rendu au navigateur,
   et renvoyé avec le formulaire de finalisation. Il ne donne accès à rien : il atteste seulement
   « Google a confirmé cette identité il y a moins d'un quart d'heure ».

   Scellé avec AUTH_SECRET mais préfixé d'un usage distinct : un jeton de pré-inscription ne doit
   JAMAIS pouvoir passer pour un jeton de session, ni l'inverse. */
const USAGE = "pre-inscription-google.v1";
const TTL_PRE_INSCRIPTION_S = 15 * 60;

function secret() {
  const s = process.env.AUTH_SECRET;
  if (!s) throw refus("Service d'authentification indisponible.", "AUTH_SECRET_ABSENT");
  return s;
}

function sceau(charge64) {
  return crypto.createHmac("sha256", secret()).update(`${USAGE}.${charge64}`).digest("base64url");
}

function signerPreInscription(identite, { maintenant = () => Date.now() } = {}) {
  const charge = {
    sub: identite.sub,
    email: identite.email,
    prenom: identite.prenom || null,
    nom: identite.nom || null,
    exp: Math.floor(maintenant() / 1000) + TTL_PRE_INSCRIPTION_S,
  };
  const charge64 = Buffer.from(JSON.stringify(charge), "utf8").toString("base64url");
  return `${charge64}.${sceau(charge64)}`;
}

function verifierPreInscription(jeton, { maintenant = () => Date.now() } = {}) {
  if (!jeton || typeof jeton !== "string") throw refus("Inscription expirée. Recommencez avec Google.", "PRE_INSCRIPTION_INVALIDE");
  const [charge64, signature] = jeton.split(".");
  if (!charge64 || !signature) throw refus("Inscription expirée. Recommencez avec Google.", "PRE_INSCRIPTION_INVALIDE");

  /* Comparaison à temps constant : une comparaison ordinaire fuite la signature attendue, octet
     par octet, à qui mesure le temps de réponse. */
  const attendu = Buffer.from(sceau(charge64));
  const recu = Buffer.from(signature);
  if (attendu.length !== recu.length || !crypto.timingSafeEqual(attendu, recu)) {
    throw refus("Inscription expirée. Recommencez avec Google.", "PRE_INSCRIPTION_INVALIDE");
  }

  let charge;
  try { charge = partieJson(charge64); } catch { throw refus("Inscription illisible. Recommencez.", "PRE_INSCRIPTION_INVALIDE"); }
  if (!charge.exp || Number(charge.exp) < Math.floor(maintenant() / 1000)) {
    throw refus("Inscription expirée. Recommencez avec Google.", "PRE_INSCRIPTION_EXPIREE");
  }
  if (!charge.sub || !charge.email) throw refus("Inscription incomplète. Recommencez.", "PRE_INSCRIPTION_INVALIDE");
  return { sub: String(charge.sub), email: String(charge.email), prenom: charge.prenom || null, nom: charge.nom || null };
}

/* ── Utilitaires ──────────────────────────────────────────────────────────────────────────── */

function refus(message, code = "GOOGLE_REFUS") {
  const e = new Error(message);
  e.code = code;
  return e;
}

module.exports = {
  googleActif,
  CLIENT_ID,
  verifierJetonGoogle,
  signerPreInscription,
  verifierPreInscription,
  TTL_PRE_INSCRIPTION_S,
  oublierCles,
};
