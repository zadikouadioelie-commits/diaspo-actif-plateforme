/* ===========================================================
   tests/maintenance-plateforme.test.js — couper la plateforme, et surtout savoir en sortir
   ===========================================================
   Un interrupteur en base (parametres_plateforme) met tout le site en maintenance sans
   redéploiement — condition posée par l'expérience : la double authentification de
   l'hébergeur peut interdire l'accès à son tableau de bord au mauvais moment, et un réglage
   qui vivrait dans une variable d'environnement serait alors inatteignable.

   Ce fichier vérifie les deux dangers symétriques, qui sont les seuls qui comptent vraiment :

     • S'ENFERMER DEHORS — la bascule et la connexion doivent rester joignables PENDANT la
       maintenance, sinon l'activer interdirait de la désactiver.
     • PERDRE DE L'ARGENT — le webhook Stripe confirme un paiement DÉJÀ prélevé, et
       /api/paypal/…/retour déclenche la capture. Les bloquer, c'est encaisser sans
       enregistrer la commande, ou laisser un acheteur approuver sans rien encaisser.

   Et deux garanties de forme : 503 (jamais 200, qui ferait désindexer le site) et du JSON
   pour un appel d'API, du HTML pour un navigateur.

   Lancer : node --test tests/maintenance-plateforme.test.js
   =========================================================== */
const test = require('node:test');
const assert = require('node:assert/strict');
const H = require('./_formation-harness');

let env, jarAdmin, rnd;

const sql = (req, ...args) => {
  const db = new H.DatabaseSync(env.dbPath);
  db.exec('PRAGMA busy_timeout=8000');
  try {
    return req.trim().toLowerCase().startsWith('select') ? db.prepare(req).all(...args) : db.prepare(req).run(...args);
  } finally { db.close(); }
};

/* Bascule écrite DIRECTEMENT en base : les scénarios doivent pouvoir partir d'un état connu
   sans dépendre de la route qu'ils testent par ailleurs. */
const poser = (actif) => {
  const v = actif ? 'true' : 'false';
  const existe = sql("SELECT cle FROM parametres_plateforme WHERE cle='plateforme_en_maintenance'");
  if (existe.length) sql("UPDATE parametres_plateforme SET valeur=? WHERE cle='plateforme_en_maintenance'", v);
  else sql("INSERT INTO parametres_plateforme (cle, valeur, type, description) VALUES ('plateforme_en_maintenance',?,'booleen','essai')", v);
};

const brut = (chemin, options = {}) => fetch(env.base + chemin, options);
const html = (chemin) => brut(chemin, { headers: { Accept: 'text/html' } });

test.before(async () => {
  env = await H.demarrer('maintenance-plateforme');
  rnd = Math.random().toString(36).slice(2, 9);
  jarAdmin = H.cookieJar();
  const c = H.compte(rnd, 'Admin', 'utilisateur');
  await env.call(jarAdmin, 'POST', '/api/auth/signup', c);
  sql("UPDATE users SET role='administrateur' WHERE email=?", c.email);
  poser(false);
});

test.after(() => { if (env) { try { poser(false); } catch (e) {} env.stop(); } });

/* ─────────── Au repos ─────────── */

test('par défaut la plateforme n\'est PAS en maintenance', async () => {
  poser(false);
  const etat = await (await brut('/api/maintenance')).json();
  assert.equal(etat.maintenance, false, 'couper tout le site est une décision, jamais un état de repli');

  const page = await html('/faq.html');
  assert.equal(page.status, 200);
});

/* ─────────── Maintenance active ─────────── */

test('un visiteur reçoit 503 et la page, pas 200', async () => {
  poser(true);
  const page = await html('/faq.html');
  assert.equal(page.status, 503, 'un 200 sur une page de maintenance ferait désindexer le site');
  assert.equal(page.headers.get('retry-after'), '3600');
  const corps = await page.text();
  assert.match(corps, /Maintenance en cours/);
  assert.match(corps, /billets et vos QR codes restent valables|QR codes restent valables/);
});

test('un appel d\'API reçoit du JSON, pas une page web', async () => {
  poser(true);
  const r = await brut('/api/evenements');
  assert.equal(r.status, 503);
  assert.match(String(r.headers.get('content-type')), /application\/json/);
  const data = await r.json();
  assert.equal(data.maintenance, true);
});

/* ─────────── Ne pas s'enfermer dehors ─────────── */

test('la bascule reste joignable PENDANT la maintenance', async () => {
  poser(true);
  const r = await env.call(jarAdmin, 'PUT', '/api/admin/maintenance', { actif: false });
  assert.equal(r.status, 200, 'sans cela, activer la maintenance interdirait de la désactiver');
  assert.equal(r.data.maintenance, false);

  const page = await html('/faq.html');
  assert.equal(page.status, 200, 'la plateforme doit être rouverte');
});

test('la connexion reste joignable : un administrateur doit pouvoir revenir', async () => {
  poser(true);
  const r = await brut('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'inconnu@example.invalid', password: 'x' }),
  });
  assert.notEqual(r.status, 503, '/api/auth/ doit traverser la maintenance');
});

test('l\'état de la maintenance reste consultable', async () => {
  poser(true);
  const r = await brut('/api/maintenance');
  assert.equal(r.status, 200);
  assert.equal((await r.json()).maintenance, true);
});

/* ─────────── Ne pas perdre d'argent ni de sauvegarde ─────────── */

test('les tâches planifiées traversent la maintenance', async () => {
  poser(true);
  const r = await brut('/api/cron/messages-securises');
  /* 401 et non 503 : la requête atteint bien le contrôle de CRON_SECRET, donc la tâche
     n'est pas coupée par la maintenance. La sauvegarde nocturne ne doit surtout pas
     s'arrêter le jour où l'on touche à l'infrastructure. */
  assert.equal(r.status, 401, 'la tâche doit atteindre son propre contrôle, pas la page de maintenance');
});

test('l\'argent déjà engagé peut arriver à son terme', async () => {
  poser(true);
  /* Ce qu'il faut vérifier n'est PAS le code HTTP — ces routes peuvent légitimement répondre
     503, 400 ou autre selon leur propre logique — mais que le GARDE ne les a pas interceptées.
     On regarde donc le corps : la réponse de maintenance porte « maintenance: true ». */
  for (const chemin of ['/api/stripe/webhook', '/api/paypal/commandes/1/retour']) {
    /* redirect:'manual' — la route PayPal REDIRIGE l'acheteur vers une page du site une fois la
       capture faite. Sans cette option, fetch suivrait la redirection et on observerait la page
       de destination (elle, en maintenance) au lieu de la réponse de la route elle-même.
       Conséquence réelle à connaître : pendant une maintenance, l'acheteur EST bien encaissé —
       c'est l'essentiel — puis atterrit sur la page de maintenance. */
    const r = await brut(chemin, { method: chemin.includes('webhook') ? 'POST' : 'GET', redirect: 'manual' });
    const corps = await r.text();
    assert.doesNotMatch(corps, /"maintenance":\s*true|Maintenance en cours/,
      `${chemin} a été intercepté par la maintenance : un paiement déjà prélevé ne pourrait pas être enregistré`);
  }
});

test('l\'état des sauvegardes reste visible pour un moniteur externe', async () => {
  poser(true);
  /* 503 est ici la réponse NORMALE de cette route quand aucune sauvegarde récente n'a tourné
     (c'est son rôle de moniteur). Ce qui compte est qu'elle réponde elle-même, pas la page. */
  const r = await brut('/api/backup-status');
  const corps = await r.text();
  assert.doesNotMatch(corps, /"maintenance":\s*true|Maintenance en cours/, 'la route doit répondre elle-même');
  assert.match(corps, /derniere_tentative|dernier_succes|en_retard/, 'et rendre bien son état de sauvegarde');
});

/* ─────────── Les administrateurs travaillent derrière la page ─────────── */

test('un administrateur traverse la maintenance, un visiteur non', async () => {
  poser(true);
  const admin = await env.call(jarAdmin, 'GET', '/api/auth/me');
  assert.equal(admin.status, 200);

  const avecSession = await fetch(env.base + '/faq.html', (() => {
    const headers = { Accept: 'text/html' }; jarAdmin.apply(headers); return { headers };
  })());
  assert.equal(avecSession.status, 200, 'un administrateur doit pouvoir travailler pendant la maintenance');

  const visiteur = await html('/faq.html');
  assert.equal(visiteur.status, 503);
});

/* ─────────── Les droits ─────────── */

test('seul un administrateur peut basculer la maintenance', async () => {
  poser(false);
  const anonyme = await brut('/api/admin/maintenance', {
    method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ actif: true }),
  });
  assert.equal(anonyme.status, 403);

  const jarSimple = H.cookieJar();
  await env.call(jarSimple, 'POST', '/api/auth/signup', H.compte(rnd + 'b', 'Simple', 'utilisateur'));
  const simple = await env.call(jarSimple, 'PUT', '/api/admin/maintenance', { actif: true });
  assert.equal(simple.status, 403);

  assert.equal((await (await brut('/api/maintenance')).json()).maintenance, false, 'rien ne doit avoir basculé');
});

test('un corps invalide est refusé', async () => {
  const r = await env.call(jarAdmin, 'PUT', '/api/admin/maintenance', { actif: 'oui' });
  assert.equal(r.status, 400);
});
