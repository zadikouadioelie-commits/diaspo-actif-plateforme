/* ═══════════════════════════════════════════════════════════════════════════════════════
   server/maintenance.js — mettre la plateforme entière en maintenance, et en sortir

   Un seul interrupteur dans parametres_plateforme, basculable par un administrateur SANS
   redéploiement. Ce point est essentiel et il vient de l'expérience : la double
   authentification de l'hébergeur peut interdire l'accès au tableau de bord au mauvais
   moment, et un réglage qui vivrait dans une variable d'environnement serait alors
   inatteignable. Ici, un appel d'API suffit — et il reste joignable pendant la maintenance
   (voir CHEMINS_OUVERTS).

   Même convention que boutiques_en_maintenance : « true » / « false » en TEXTE dans
   parametres_plateforme, lisible et modifiable aussi depuis la section ⚙️ Paramètres du
   tableau de bord administrateur.

   DIFFÉRENCE VOULUE avec la maintenance des boutiques : celle-ci est FERMÉE par défaut
   (le temps de la refonte, personne ne doit acheter) ; celle-là est OUVERTE par défaut.
   Couper la plateforme entière est une décision, jamais un état de repli : tant que
   personne n'a écrit « true », le site sert normalement.

   Réponse servie : 503 avec un en-tête Retry-After, jamais 200. Un 200 sur une page de
   maintenance ferait désindexer le site par les moteurs de recherche, qui prendraient cette
   page pour le contenu réel.
   ═══════════════════════════════════════════════════════════════════════════════════════ */
"use strict";

const fs = require('node:fs');
const path = require('node:path');

const CLE = 'plateforme_en_maintenance';
const PAGE = path.join(__dirname, '..', 'maintenance.html');

/* ── Ce qui reste joignable, et POURQUOI ──────────────────────────────────────────────────
   Se tromper ici a deux conséquences opposées et toutes deux graves : s'enfermer dehors, ou
   perdre de l'argent. Chaque exception ci-dessous répond à l'une des deux. */
function cheminOuvert(pathname) {
  /* L'interrupteur lui-même. Sans cette exception, activer la maintenance interdirait de la
     désactiver : la plateforme resterait fermée jusqu'à un redéploiement. */
  if (pathname === '/api/maintenance' || pathname === '/api/admin/maintenance') return true;

  /* La connexion. Un administrateur doit pouvoir s'authentifier PENDANT la maintenance pour
     en sortir ; sa session peut très bien avoir expiré entre-temps. */
  if (pathname.startsWith('/api/auth/')) return true;

  /* Les 33 tâches planifiées. La sauvegarde nocturne ne doit surtout pas s'arrêter le jour
     où l'on touche à l'infrastructure — c'est précisément là qu'elle sert. */
  if (pathname.startsWith('/api/cron/')) return true;

  /* L'ARGENT DÉJÀ ENGAGÉ doit pouvoir arriver à son terme. Deux chemins, deux raisons :
       • le webhook Stripe confirme un paiement DÉJÀ prélevé — le refuser, c'est encaisser
         sans enregistrer la commande ;
       • /api/paypal/…/retour est l'URL sur laquelle PayPal renvoie l'acheteur, et c'est
         elle qui déclenche la capture (voir captureOrder dans server/index.js). La bloquer,
         c'est un acheteur qui approuve son paiement sans que rien ne soit encaissé — ou
         pire, un encaissement sans commande.
     Les achats NOUVEAUX, eux, restent bloqués : c'est l'objet de la maintenance. */
  if (pathname.startsWith('/api/stripe/webhook')) return true;
  if (pathname.startsWith('/api/paypal/') && pathname.endsWith('/retour')) return true;

  /* Surveillance externe : un moniteur doit continuer à voir l'état des sauvegardes. */
  if (pathname === '/api/backup-status') return true;

  /* La page elle-même et ses ressources, sinon elle s'affiche nue. */
  if (pathname === '/maintenance.html' || pathname.startsWith('/assets/')) return true;
  if (pathname === '/robots.txt' || pathname === '/sitemap.xml' || pathname === '/favicon.ico') return true;

  return false;
}

/* OUVERTE par défaut : seule la valeur exacte « true » ferme la plateforme. Toute erreur de
   lecture laisse passer — une base momentanément indisponible ne doit pas se traduire par un
   site éteint que plus personne ne saurait rallumer. */
async function enMaintenance(db) {
  try {
    const row = await db.prepare("SELECT valeur FROM parametres_plateforme WHERE cle=?").get(CLE);
    return !!row && row.valeur === 'true';
  } catch (e) { return false; }
}

async function definir(db, actif, adminId) {
  const valeur = actif ? 'true' : 'false';
  const existe = await db.prepare("SELECT cle FROM parametres_plateforme WHERE cle=?").get(CLE);
  if (existe) {
    await db.prepare("UPDATE parametres_plateforme SET valeur=?, updated_at=datetime('now'), updated_by=? WHERE cle=?")
      .run(valeur, adminId || null, CLE);
  } else {
    await db.prepare("INSERT INTO parametres_plateforme (cle, valeur, type, description, updated_by) VALUES (?,?,?,?,?)")
      .run(CLE, valeur, 'booleen', "Met toute la plateforme en maintenance (503) sauf connexion, tâches planifiées et paiements en cours.", adminId || null);
  }
}

/* Sert la page de maintenance. Le navigateur reçoit du HTML, un appel d'API reçoit du JSON :
   une application qui attend du JSON ne doit pas se voir répondre une page web. */
function servir(req, res) {
  res.setHeader('Retry-After', '3600');
  res.setHeader('Cache-Control', 'no-store');

  const veutHtml = String(req.headers.accept || '').includes('text/html');
  if (!veutHtml) {
    res.writeHead(503, { 'Content-Type': 'application/json; charset=utf-8' });
    return res.end(JSON.stringify({
      error: 'Plateforme en maintenance.',
      detail: "Transfert vers le nouveau serveur en cours. Vos billets et QR codes restent valables.",
      maintenance: true,
    }));
  }

  try {
    const html = fs.readFileSync(PAGE);
    res.writeHead(503, { 'Content-Type': 'text/html; charset=utf-8', 'Content-Length': html.length });
    return res.end(html);
  } catch (e) {
    /* La page manque : on répond quand même 503, en texte. Mieux vaut un message pauvre
       qu'une erreur 500 qui laisserait croire à une panne. */
    res.writeHead(503, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end("Diaspo'Actif est en maintenance. Réessayez dans un moment.");
  }
}

function register({ route, db, sendJSON, getCurrentUser }) {
  /* État public : le site et l'application téléphone peuvent l'interroger sans être connectés. */
  route('GET', '/api/maintenance', async (req, res) => {
    sendJSON(res, 200, { maintenance: await enMaintenance(db) });
  });

  /* Bascule, réservée aux administrateurs. Reste joignable PENDANT la maintenance. */
  route('PUT', '/api/admin/maintenance', async (req, res, _p, body) => {
    const user = await getCurrentUser(req);
    if (!user || user.role !== 'administrateur') return sendJSON(res, 403, { error: 'Admin requis' });
    if (typeof body?.actif !== 'boolean') return sendJSON(res, 400, { error: "Champ « actif » (true/false) requis." });
    await definir(db, body.actif, user.id);
    sendJSON(res, 200, { ok: true, maintenance: body.actif });
  });
}

module.exports = { register, enMaintenance, definir, cheminOuvert, servir, CLE };
