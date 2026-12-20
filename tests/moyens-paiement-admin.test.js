/* ===========================================================
   tests/moyens-paiement-admin.test.js — Comptes de réception par moyen de paiement + relances (2026-12-20)
   ===========================================================
   Demande : voir, en trois onglets séparés (Stripe, PayPal, Paiement mobile), où en est chaque initiative, savoir si le
   moyen de paiement est réellement ouvert, et pouvoir relancer une initiative ou tout le monde.
   Points vérifiés :
   1. les états de chaque moyen sont calculés séparément (Stripe / PayPal / mobile)
   2. un moyen « pas encore ouvert » (PayPal sans programme Partenaire, mobile sans opérateur) bloque la relance
   3. relance individuelle : e-mail + notification + trace au journal ; refusée si rien à terminer
   4. relance de masse : seulement ceux qui ont commencé sans terminer ; jamais deux fois en moins de 24 h
   5. la relance d'un moyen ne bloque pas celle d'un autre moyen
   6. aucune donnée sensible dans les réponses (ni e-mail, ni compte, ni IBAN)
   7. routes réservées à l'administrateur ; écran à trois onglets branché
   Partie « base » : base SQLite en mémoire. Partie « serveur » : vrai serveur + copie isolée de la base de dev.
   Lancer : node --test tests/moyens-paiement-admin.test.js
   =========================================================== */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const MP = require('../server/moyens-paiement-admin');

/* Petite enveloppe : db.prepare(...).all/get/run comme dans le serveur (ici synchrone, `await` suffit). */
function creerBase() {
  const d = new DatabaseSync(':memory:');
  d.exec(`
    CREATE TABLE users (id INTEGER PRIMARY KEY, nom TEXT, prenom TEXT, email TEXT);
    CREATE TABLE initiatives (id INTEGER PRIMARY KEY, nom TEXT, owner_user_id INTEGER);
    CREATE TABLE stripe_connect_accounts (id INTEGER PRIMARY KEY AUTOINCREMENT, initiative_id INTEGER UNIQUE, stripe_account_id TEXT,
      business_type TEXT, statut TEXT, charges_enabled INTEGER DEFAULT 0, payouts_enabled INTEGER DEFAULT 0, details_submitted INTEGER DEFAULT 0, updated_at TEXT);
    CREATE TABLE paypal_connect_accounts (id INTEGER PRIMARY KEY AUTOINCREMENT, initiative_id INTEGER UNIQUE, merchant_id_paypal TEXT,
      payments_receivable INTEGER DEFAULT 0, statut TEXT DEFAULT 'pending', updated_at TEXT);
    CREATE TABLE mobile_money_comptes (id INTEGER PRIMARY KEY AUTOINCREMENT, initiative_id INTEGER UNIQUE, operateur TEXT, statut TEXT DEFAULT 'pending', updated_at TEXT);
    CREATE TABLE connect_rib_journal (id INTEGER PRIMARY KEY AUTOINCREMENT, initiative_id INTEGER, user_id INTEGER, action TEXT, ip TEXT, created_at TEXT DEFAULT (datetime('now')));
    CREATE TABLE notifications (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER, type TEXT, titre TEXT, contenu TEXT, data_json TEXT);
  `);
  return { raw: d, prepare: (q) => d.prepare(q) };
}

/* Quatre initiatives aux états variés : A (rien), B (Stripe commencé), C (Stripe + PayPal commencés), D (tout terminé). */
function peupler(db) {
  const r = db.raw;
  for (const [id, nom] of [[1, 'Asso Alpha'], [2, 'Asso Beta'], [3, 'Asso Gamma'], [4, 'Asso Delta']]) {
    r.prepare('INSERT INTO users (id, nom, prenom, email) VALUES (?,?,?,?)').run(id, 'Titulaire ' + nom, 'Prénom' + id, `titulaire${id}@example.com`);
    r.prepare('INSERT INTO initiatives (id, nom, owner_user_id) VALUES (?,?,?)').run(id, nom, id);
  }
  // Stripe : B commencé (rien soumis), C soumis (en vérification), D validé
  r.prepare("INSERT INTO stripe_connect_accounts (initiative_id, stripe_account_id, statut, details_submitted, payouts_enabled) VALUES (2,'acct_b','pending',0,0)").run();
  r.prepare("INSERT INTO stripe_connect_accounts (initiative_id, stripe_account_id, statut, details_submitted, payouts_enabled) VALUES (3,'acct_c','pending',1,0)").run();
  r.prepare("INSERT INTO stripe_connect_accounts (initiative_id, stripe_account_id, statut, details_submitted, payouts_enabled) VALUES (4,'acct_d','active',1,1)").run();
  // PayPal : C commencé (pas encore recevable), D actif
  r.prepare("INSERT INTO paypal_connect_accounts (initiative_id, merchant_id_paypal, payments_receivable, statut) VALUES (3,'M_C',0,'pending')").run();
  r.prepare("INSERT INTO paypal_connect_accounts (initiative_id, merchant_id_paypal, payments_receivable, statut) VALUES (4,'M_D',1,'active')").run();
  // Paiement mobile : D actif
  r.prepare("INSERT INTO mobile_money_comptes (initiative_id, operateur, statut) VALUES (4,'op','active')").run();
}
const OUVERT = () => ({ ouvert: true, message: null });
const FERME = () => ({ ouvert: false, message: 'pas encore ouvert' });
const mailsEnvoyes = [];
const envoyerMail = async (m) => { mailsEnvoyes.push(m); return { ok: true }; };
const ctx = (extra) => Object.assign({ adminId: 99, lien: 'https://exemple.test/centre-financier.html', ip: '1.2.3.4', envoyerMail }, extra);

test('1. les états sont calculés séparément pour Stripe, PayPal et le paiement mobile', async () => {
  const db = creerBase(); peupler(db);
  const stripe = await MP.listeComptes(db, 'stripe', { ouverture: OUVERT });
  assert.deepEqual(stripe.compteurs, { non_cree: 1, inacheve: 1, verification: 1, valide: 1 });
  const paypal = await MP.listeComptes(db, 'paypal', { ouverture: OUVERT });
  assert.deepEqual(paypal.compteurs, { non_cree: 2, inacheve: 1, verification: 0, valide: 1 });
  const mobile = await MP.listeComptes(db, 'mobile', { ouverture: OUVERT });
  assert.deepEqual(mobile.compteurs, { non_cree: 3, inacheve: 0, verification: 0, valide: 1 });
  assert.equal(stripe.nb_relancables_en_masse, 1, 'seul « commencé sans terminer » est relancé en masse');
  const ligneC = paypal.initiatives.find((i) => i.initiative_nom === 'Asso Gamma');
  assert.equal(ligneC.etat, 'inacheve'); assert.equal(ligneC.relancable, true);
  const ligneD = paypal.initiatives.find((i) => i.initiative_nom === 'Asso Delta');
  assert.equal(ligneD.etat, 'valide'); assert.equal(ligneD.relancable, false);
});

test('2. un moyen inconnu retombe sur Stripe ; le filtre d\'état et la recherche fonctionnent', async () => {
  const db = creerBase(); peupler(db);
  assert.equal((await MP.listeComptes(db, 'n-importe-quoi', { ouverture: OUVERT })).moyen, 'stripe');
  const filtre = await MP.listeComptes(db, 'stripe', { etat: 'inacheve', ouverture: OUVERT });
  assert.equal(filtre.initiatives.length, 1); assert.equal(filtre.initiatives[0].initiative_nom, 'Asso Beta');
  const q = await MP.listeComptes(db, 'stripe', { q: 'delta', ouverture: OUVERT });
  assert.equal(q.initiatives.length, 1);
});

test('3. aucune donnée sensible dans la liste (ni e-mail, ni identifiant de compte)', async () => {
  const db = creerBase(); peupler(db);
  for (const m of ['stripe', 'paypal', 'mobile']) {
    const txt = JSON.stringify(await MP.listeComptes(db, m, { ouverture: OUVERT }));
    assert.ok(!/acct_|M_C|M_D|@example\.com|iban|IBAN/.test(txt), m + ' : rien de sensible');
  }
});

test('4. moyen pas encore ouvert : la relance est refusée et personne n\'est contacté', async () => {
  const db = creerBase(); peupler(db); mailsEnvoyes.length = 0;
  const r = await MP.relancer(db, ctx({ moyen: 'paypal', tous: true, ouverture: FERME }));
  assert.equal(r.status, 409); assert.match(r.body.error, /pas encore ouvert/);
  assert.equal(mailsEnvoyes.length, 0);
  assert.equal(db.raw.prepare('SELECT COUNT(*) n FROM connect_rib_journal').get().n, 0);
  assert.equal(MP.statutOuverture('mobile').ouvert, false, 'le paiement mobile n\'est pas encore branché');
});

test('5. relance individuelle : e-mail + notification + trace ; refusée si rien à terminer', async () => {
  const db = creerBase(); peupler(db); mailsEnvoyes.length = 0;
  const r = await MP.relancer(db, ctx({ moyen: 'stripe', initiativeId: 2, ouverture: OUVERT }));
  assert.equal(r.status, 200); assert.equal(r.body.envoyees, 1);
  assert.equal(mailsEnvoyes.length, 1); assert.equal(mailsEnvoyes[0].email, 'titulaire2@example.com');
  assert.match(mailsEnvoyes[0].contenu, /Asso Beta/);
  const notif = db.raw.prepare("SELECT * FROM notifications WHERE user_id=2").get();
  assert.equal(notif.type, 'rib_relance'); assert.match(notif.titre, /Terminez/);
  const trace = db.raw.prepare("SELECT * FROM connect_rib_journal WHERE initiative_id=2").get();
  assert.equal(trace.action, 'relance'); assert.equal(trace.user_id, 99);
  // Asso Delta : Stripe déjà validé → rien à terminer
  const rien = await MP.relancer(db, ctx({ moyen: 'stripe', initiativeId: 4, ouverture: OUVERT }));
  assert.equal(rien.status, 400);
  // initiative inconnue / absente
  assert.equal((await MP.relancer(db, ctx({ moyen: 'stripe', initiativeId: 999, ouverture: OUVERT }))).status, 404);
  assert.equal((await MP.relancer(db, ctx({ moyen: 'stripe', ouverture: OUVERT }))).status, 400);
});

test('6. « jamais commencé » est relançable à l\'unité, avec un texte différent', async () => {
  const db = creerBase(); peupler(db); mailsEnvoyes.length = 0;
  const r = await MP.relancer(db, ctx({ moyen: 'stripe', initiativeId: 1, ouverture: OUVERT }));
  assert.equal(r.body.envoyees, 1);
  assert.match(mailsEnvoyes[0].titre, /Connectez/);
});

test('7. relance de masse : seulement les « commencé sans terminer », et pas deux fois en 24 h', async () => {
  const db = creerBase(); peupler(db); mailsEnvoyes.length = 0;
  const r1 = await MP.relancer(db, ctx({ moyen: 'stripe', tous: true, ouverture: OUVERT }));
  assert.equal(r1.body.demandees, 1, 'seule Asso Beta a commencé Stripe sans terminer');
  assert.equal(r1.body.envoyees, 1);
  const r2 = await MP.relancer(db, ctx({ moyen: 'stripe', tous: true, ouverture: OUVERT }));
  assert.equal(r2.body.envoyees, 0); assert.equal(r2.body.ignorees.length, 1);
  assert.match(r2.body.ignorees[0].raison, /moins de 24 h/);
  // 25 h plus tard, la relance repart
  db.raw.prepare("UPDATE connect_rib_journal SET created_at=datetime('now','-25 hours')").run();
  const r3 = await MP.relancer(db, ctx({ moyen: 'stripe', tous: true, ouverture: OUVERT }));
  assert.equal(r3.body.envoyees, 1);
});

test('8. relancer un moyen ne bloque pas un autre moyen', async () => {
  const db = creerBase(); peupler(db); mailsEnvoyes.length = 0;
  await MP.relancer(db, ctx({ moyen: 'stripe', initiativeId: 3, ouverture: OUVERT }));   // Gamma est « en vérification » : refus
  const a = await MP.relancer(db, ctx({ moyen: 'paypal', initiativeId: 3, ouverture: OUVERT }));
  assert.equal(a.body.envoyees, 1, 'Gamma a commencé PayPal sans terminer');
  assert.match(mailsEnvoyes[mailsEnvoyes.length - 1].titre, /PayPal/);
  const b = await MP.relancer(db, ctx({ moyen: 'stripe', initiativeId: 2, ouverture: OUVERT }));
  assert.equal(b.body.envoyees, 1);
  const c = await MP.relancer(db, ctx({ moyen: 'paypal', initiativeId: 3, ouverture: OUVERT }));
  assert.equal(c.body.envoyees, 0, 'même moyen, même initiative, moins de 24 h');
  const liste = await MP.listeComptes(db, 'paypal', { ouverture: OUVERT });
  const g = liste.initiatives.find((i) => i.initiative_nom === 'Asso Gamma');
  assert.equal(g.nb_relances, 1); assert.ok(g.derniere_relance);
});

test('9. e-mail impossible mais notification possible : la relance compte quand même', async () => {
  const db = creerBase(); peupler(db);
  db.raw.prepare('UPDATE users SET email=NULL WHERE id=2').run();
  const r = await MP.relancer(db, ctx({ moyen: 'stripe', initiativeId: 2, ouverture: OUVERT }));
  assert.equal(r.body.envoyees, 1); assert.equal(r.body.details[0].email, false); assert.equal(r.body.details[0].notification, true);
});

/* ── Intégration : routes et écran ── */
const H = require('./_formation-harness');
let env, rnd, adminJar, userJar;

test('10. routes : réservées à l\'administrateur, états sans donnée sensible, relance bloquée si non ouvert', async () => {
  rnd = Math.random().toString(36).slice(2, 9);
  env = await H.demarrer('moyens-paiement-admin');
  try {
    adminJar = H.cookieJar(); userJar = H.cookieJar();
    await H.creerFormateur(env, adminJar, rnd, 'AdminMP');
    await H.creerApprenant(env, userJar, rnd, 'UserMP');
    assert.equal((await env.call(userJar, 'GET', '/api/admin/comptes-reception?moyen=paypal')).status, 403);
    assert.equal((await env.call(userJar, 'POST', '/api/admin/comptes-reception/relancer', { moyen: 'paypal', tous: true })).status, 403);
    for (const m of ['stripe', 'paypal', 'mobile']) {
      const r = await env.call(adminJar, 'GET', '/api/admin/comptes-reception?moyen=' + m);
      assert.equal(r.status, 200, m + ' ' + JSON.stringify(r.data));
      assert.equal(r.data.moyen, m);
      assert.ok(Array.isArray(r.data.initiatives) && r.data.compteurs && typeof r.data.ouvert === 'boolean');
      assert.ok(!/acct_|iban/i.test(JSON.stringify(r.data)), m + ' : aucun identifiant de compte');
    }
    // PayPal Partenaire n'est pas configuré dans l'environnement de test, le mobile n'est pas branché : relance refusée
    const pp = await env.call(adminJar, 'POST', '/api/admin/comptes-reception/relancer', { moyen: 'paypal', tous: true });
    assert.equal(pp.status, 409, JSON.stringify(pp.data));
    const mo = await env.call(adminJar, 'POST', '/api/admin/comptes-reception/relancer', { moyen: 'mobile', tous: true });
    assert.equal(mo.status, 409);
    assert.equal((await env.call(adminJar, 'GET', '/api/admin/comptes-reception?moyen=mobile')).data.ouvert, false);
  } finally { env.stop(); }
});

test('11. écran administrateur : trois onglets, bandeau d\'ouverture, relance individuelle et de masse', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'dashboard-administrateur.html'), 'utf8');
  for (const motif of ['id="cr-onglets"', 'id="cr-statut-moyen"', 'id="cr-relancer-tous"', 'Stripe (RIB)', 'PayPal', 'Paiement mobile',
    'function crChoisirMoyen', 'async function crRelancer', "/admin/comptes-reception/relancer", 'moyen: CR_MOYEN', "n\\'est pas encore ouvert"]) {
    assert.ok(html.includes(motif), 'écran : ' + motif);
  }
  assert.ok(/Relancer tous ceux qui n'ont pas terminé/.test(html));
  assert.ok(/confirm\('Envoyer un rappel/.test(html), 'confirmation avant l\'envoi');
});

test('12. la table du paiement mobile est au schéma, sans donnée personnelle', () => {
  const db = fs.readFileSync(path.join(__dirname, '..', 'server', 'db.js'), 'utf8');
  const bloc = db.slice(db.indexOf('CREATE TABLE IF NOT EXISTS mobile_money_comptes'), db.indexOf('CREATE TABLE IF NOT EXISTS mobile_money_comptes') + 600);
  assert.ok(/initiative_id INTEGER NOT NULL UNIQUE/.test(bloc) && /operateur/.test(bloc) && /statut/.test(bloc));
  assert.ok(!/telephone|numero|phone/i.test(bloc.split(');')[0].replace(/--[^\n]*/g, '')), 'aucun numéro de téléphone stocké');
});
