/* ===========================================================
   server/musique-publication.js — musique MP3 d'une publication (2026-12-01, demande explicite)
   ===========================================================
   « Sur les publications, je mets une musique d'une durée maximale de 30 secondes en MP3. Tu la coupes toi-même. »

   Le navigateur coupe déjà le MP3 avant l'envoi (l'hébergeur refuse tout envoi > 4,5 Mo). Ici le serveur RECOUPE et RÉÉCRIT le
   fichier avec le même code (assets/mp3-couper.js) : on ne range jamais l'octet reçu, seulement des trames MP3 valides de
   30 secondes au plus. Un fichier qui n'est pas un MP3 est refusé, et rien d'autre qu'un son ne peut passer par cette route.
   Rangement : Bunny CDN (dossier « musiques ») ; sans clé Bunny (poste de développement) : dossier local server/uploads.
   =========================================================== */
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const Mp3 = require('../assets/mp3-couper.js');

const DUREE_MAX = Mp3.DUREE_MAX;                 /* 30 s */
const ENTREE_MAX = 10 * 1024 * 1024;             /* le navigateur envoie déjà une version coupée (~0,5 Mo) : au-delà, c'est un contournement */

function nomFichier(userId) {
  return `musique-${Number(userId) || 0}-${Date.now()}-${crypto.randomBytes(4).toString('hex')}.mp3`;
}

async function ranger(octets, nom) {
  if (process.env.BUNNY_API_KEY) return require('./upload').uploadToBunny(octets, nom, 'musiques');
  const dossier = path.join(__dirname, 'uploads');
  fs.mkdirSync(dossier, { recursive: true });
  fs.writeFileSync(path.join(dossier, nom), octets);
  return `/uploads/${nom}`;
}

/* Reçoit les octets d'un fichier MP3, renvoie { url, duree, coupe, duree_origine }.
   Une erreur destinée à la personne porte `publique = true` (message lisible) ; les autres sont des pannes. */
async function recevoir(buffer, userId, deps) {
  const stocker = (deps && deps.ranger) || ranger;
  if (!buffer || !buffer.length) { const e = new Error('Aucun fichier reçu.'); e.publique = true; throw e; }
  if (buffer.length > ENTREE_MAX) { const e = new Error('Ce fichier est trop lourd pour être envoyé. Choisissez un MP3 plus léger : il sera de toute façon coupé à 30 secondes.'); e.publique = true; e.status = 413; throw e; }
  let r;
  try { r = Mp3.couper(new Uint8Array(buffer), DUREE_MAX); }
  catch (err) { const e = new Error(err.message); e.publique = true; throw e; }
  const url = await stocker(Buffer.from(r.octets), nomFichier(userId));
  return { url, duree: r.duree, coupe: r.coupe, duree_origine: r.dureeOrigine };
}

module.exports = { recevoir, DUREE_MAX, ENTREE_MAX };
