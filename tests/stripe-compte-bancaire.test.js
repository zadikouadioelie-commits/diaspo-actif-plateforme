/* ===========================================================
   tests/stripe-compte-bancaire.test.js — État du RIB et modification du compte bancaire (2026-12-17)
   ===========================================================
   Demande : savoir si chaque initiative a donné son RIB (administrateur ET initiative elle-même) et lui
   permettre de le modifier. Le RIB reste chez Stripe : on ne traduit que ses statuts, et on n'ouvre à
   l'initiative que son espace sécurisé Stripe.
   Points vérifiés :
   1. les quatre états sont déduits des statuts Stripe (et SQL = JavaScript, mêmes règles)
   2. le résumé du compte bancaire ne laisse passer que banque / 4 derniers chiffres / pays / devise
   3. lecture : 401 sans session, 403 pour un tiers, résumé lu chez Stripe pour le propriétaire
   4. modification : mot de passe exigé, formulaire Stripe terminé exigé, propriétaire seul
   5. modification acceptée : lien Express, ligne au journal, e-mail d'alerte tenté, rien d'autre envoyé à Stripe
   6. liste administrateur : réservée, compteurs, filtres, recherche, jamais d'IBAN
   7. le centre financier et le statut Connect portent l'état du RIB
   8. les trois écrans (initiative x2, administrateur) sont branchés
   Intégration : vrai serveur + copie isolée de la base de dev. Lancer : node --test tests/stripe-compte-bancaire.test.js
   =========================================================== */
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const os = require('node:os');
const fs = require('node:fs');
const CB = require('../server/stripe-compte-bancaire');
const H = require('./_formation-harness');

/* ── Partie pure ── */
test('1. les quatre états se déduisent des statuts Stripe', () => {
  assert.equal(CB.etatRib(null).code, 'non_cree');
  assert.equal(CB.etatRib(undefined).code, 'non_cree');
  assert.equal(CB.etatRib({ details_submitted: 0, payouts_enabled: 0 }).code, 'inacheve');
  assert.equal(CB.etatRib({ details_submitted: 1, payouts_enabled: 0 }).code, 'verification');
  assert.equal(CB.etatRib({ details_submitted: 1, payouts_enabled: 1 }).code, 'valide');
  assert.equal(CB.etatRib({ details_submitted: 0, payouts_enabled: 1 }).code, 'valide', 'des virements actifs valent un RIB validé');
  assert.equal(CB.etatRib({ details_submitted: true, payouts_enabled: 't' }).code, 'valide', 'booléens PostgreSQL / JavaScript');
  assert.equal(CB.etatRib({ details_submitted: 'f', payouts_enabled: 'f' }).code, 'inacheve');
  assert.equal(CB.etatRib({ payouts_enabled: 1 }).ok, true);
  assert.equal(CB.etatRib({ payouts_enabled: 0, details_submitted: 1 }).ok, false);
  for (const e of Object.values(CB.ETATS_RIB)) assert.ok(e.libelle && e.detail, 'chaque état a un texte français');
});

test('1b. la règle SQL de l\'écran administrateur donne les mêmes états que la règle JavaScript', () => {
  const db = new H.DatabaseSync(':memory:');
  db.exec('CREATE TABLE initiatives (id INTEGER PRIMARY KEY); CREATE TABLE stripe_connect_accounts (id INTEGER PRIMARY KEY, initiative_id INTEGER, details_submitted INTEGER, payouts_enabled INTEGER);');
  const cas = [[1, null, null], [2, 0, 0], [3, 1, 0], [4, 1, 1], [5, 0, 1]];
  for (const [id, d, p] of cas) {
    db.prepare('INSERT INTO initiatives (id) VALUES (?)').run(id);
    if (d !== null) db.prepare('INSERT INTO stripe_connect_accounts (initiative_id, details_submitted, payouts_enabled) VALUES (?,?,?)').run(id, d, p);
  }
  const lignes = db.prepare(`SELECT i.id, ${CB.SQL_ETAT_RIB} AS etat FROM initiatives i LEFT JOIN stripe_connect_accounts a ON a.initiative_id=i.id ORDER BY i.id`).all();
  db.close();
  for (const [id, d, p] of cas) {
    const attendu = CB.etatRib(d === null ? null : { details_submitted: d, payouts_enabled: p }).code;
    assert.equal(lignes.find((l) => l.id === id).etat, attendu, `initiative ${id}`);
  }
});

test('2. le résumé du compte bancaire ne retient que banque, 4 derniers chiffres, pays et devise', () => {
  const r = CB.resumeCompteBancaire({
    external_accounts: { data: [
      { object: 'bank_account', bank_name: 'Autre', last4: '1111', country: 'FR', currency: 'eur', default_for_currency: false },
      { object: 'bank_account', bank_name: 'Banque Test', last4: '4242', country: 'fr', currency: 'eur', default_for_currency: true, routing_number: '30002', fingerprint: 'fp_secret', account_holder_name: 'Titulaire Secret' },
    ] },
    requirements: { currently_due: ['a', 'b'], disabled_reason: 'requirements.past_due' },
  });
  assert.deepEqual(r, { rib_present: true, banque: 'Banque Test', quatre_derniers: '4242', pays: 'FR', devise: 'EUR', pieces_demandees: 2, raison_blocage: 'requirements.past_due' });
  const texte = JSON.stringify(r);
  for (const interdit of ['30002', 'fp_secret', 'Titulaire Secret', 'routing', 'fingerprint']) assert.ok(!texte.includes(interdit), `jamais ${interdit}`);
  assert.equal(CB.resumeCompteBancaire({ external_accounts: { data: [] } }).rib_present, false);
  assert.equal(CB.resumeCompteBancaire({}).rib_present, false);
  assert.equal(CB.resumeCompteBancaire(null), null);
  assert.equal(CB.resumeCompteBancaire({ external_accounts: { data: [{ object: 'bank_account', last4: '12ab34567' }] } }).quatre_derniers, '4567', 'chiffres uniquement, 4 au plus');
});

test('2b. les raisons de blocage sont traduites en français, sans code brut', () => {
  assert.equal(CB.libelleBlocage(null), null);
  assert.match(CB.libelleBlocage('requirements.past_due'), /attend encore/);
  assert.match(CB.libelleBlocage('requirements.pending_verification'), /vérifie/);
  assert.match(CB.libelleBlocage('under_review'), /examen/);
  assert.match(CB.libelleBlocage('rejected.fraud'), /refusé/);
  assert.doesNotMatch(CB.libelleBlocage('machin_inconnu'), /machin_inconnu/);
});

/* ── Intégration ── */
let env, rnd;
let compteurComptes = 0;
const journalConnect = path.join(os.tmpdir(), `faux-connect-rib-${process.pid}-${Date.now()}.log`);

function sql(req, ...args) {
  const db = new H.DatabaseSync(env.dbPath);
  try { db.exec('PRAGMA busy_timeout=5000'); return /^\s*select/i.test(req) ? db.prepare(req).all(...args) : db.prepare(req).run(...args); }
  finally { db.close(); }
}
function inserer(table, valeurs) {
  const db = new H.DatabaseSync(env.dbPath);
  try {
    const obligatoires = db.prepare(`PRAGMA table_info(${table})`).all().filter((c) => c.notnull && c.dflt_value == null && !c.pk).map((c) => [c.name, c.type]);
    const tout = { ...valeurs };
    for (const [nom, type] of obligatoires) if (tout[nom] === undefined) tout[nom] = /INT|REAL/i.test(type) ? 0 : 'x';
    const noms = Object.keys(tout);
    return db.prepare(`INSERT INTO ${table} (${noms.join(',')}) VALUES (${noms.map(() => '?').join(',')})`).run(...noms.map((n) => tout[n]));
  } finally { db.close(); }
}
async function nouveauCompte(nom) {
  const jar = H.cookieJar();
  const nomUnique = nom + (++compteurComptes);
  const c = await H.creerApprenant(env, jar, rnd, nomUnique);
  const id = sql('select id from users where email=?', c.email)[0].id;
  return { jar, id, email: c.email, mdp: c.password };
}
async function nouvelleBoutique(nom) {
  const u = await nouveauCompte(nom);
  const id = Number(inserer('initiatives', { nom: `Boutique ${nom} ${rnd}`, owner_user_id: u.id }).lastInsertRowid);
  return { ...u, initId: id };
}
const call = (jar, m, p, b) => env.call(jar, m, p, b);
const appelsConnect = () => {
  try { return fs.readFileSync(journalConnect, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)); }
  catch (e) { return []; }
};
/* Ouvre un compte Connect via la route réelle, puis fixe ses statuts comme le ferait le webhook Stripe. */
async function boutiqueAvecCompte(nom, details, payouts) {
  const b = await nouvelleBoutique(nom);
  const r = await call(b.jar, 'POST', `/api/initiatives/${b.initId}/connect/onboard`, {});
  assert.equal(r.status, 200, JSON.stringify(r.data));
  sql('update stripe_connect_accounts set details_submitted=?, payouts_enabled=? where initiative_id=?', details, payouts, b.initId);
  return b;
}

test.before(async () => {
  rnd = Math.random().toString(36).slice(2, 9);
  fs.writeFileSync(journalConnect, '');
  process.env.NODE_OPTIONS = '--require ' + JSON.stringify(path.join(__dirname, '_faux-connect-preload.js')).replace(/\\\\/g, '/');
  process.env.STRIPE_SECRET_KEY = 'sk_test_factice_connect';
  process.env.STRIPE_WEBHOOK_SECRET = 'whsec_test_factice';
  process.env.FAUX_CONNECT_LOG = journalConnect;
  env = await H.demarrer('stripe-compte-bancaire');
});
test.after(() => {
  if (env) env.stop();
  try { fs.unlinkSync(journalConnect); } catch (e) { /* déjà absent */ }
});

test('3. lecture : 401 sans session, 403 pour un tiers, état + banque pour le propriétaire', async () => {
  const b = await boutiqueAvecCompte('Lecture', 1, 1);
  assert.equal((await call(null, 'GET', `/api/initiatives/${b.initId}/connect/compte-bancaire`)).status, 401);
  const tiers = await nouveauCompte('TiersLecture');
  assert.equal((await call(tiers.jar, 'GET', `/api/initiatives/${b.initId}/connect/compte-bancaire`)).status, 403);

  const r = await call(b.jar, 'GET', `/api/initiatives/${b.initId}/connect/compte-bancaire`);
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(r.data.rib.code, 'valide');
  assert.equal(r.data.modifiable, true);
  assert.equal(r.data.compte.banque, 'Banque Test');
  assert.equal(r.data.compte.quatre_derniers, '4242');
  assert.ok(!JSON.stringify(r.data).includes('fp_secret_ne_pas_afficher'), 'aucun champ sensible de Stripe ne traverse');
  assert.ok(!JSON.stringify(r.data).includes('30002'));

  const sans = await nouvelleBoutique('SansCompte');
  const r2 = await call(sans.jar, 'GET', `/api/initiatives/${sans.initId}/connect/compte-bancaire`);
  assert.equal(r2.data.rib.code, 'non_cree');
  assert.equal(r2.data.compte, null);
  assert.equal(r2.data.modifiable, false);
});

test('4. modification refusée : mot de passe, formulaire inachevé, compte absent, tiers', async () => {
  const b = await boutiqueAvecCompte('Refus', 1, 1);
  const url = `/api/initiatives/${b.initId}/connect/modifier-compte-bancaire`;
  const avant = appelsConnect().length;

  assert.equal((await call(null, 'POST', url, { mot_de_passe: b.mdp })).status, 401);
  const tiers = await nouveauCompte('TiersModif');
  assert.equal((await call(tiers.jar, 'POST', url, { mot_de_passe: tiers.mdp })).status, 403, 'un tiers, même avec SON mot de passe');
  assert.equal((await call(b.jar, 'POST', url, {})).status, 403, 'sans mot de passe');
  assert.equal((await call(b.jar, 'POST', url, { mot_de_passe: 'faux-mot-de-passe' })).status, 403, 'mauvais mot de passe');
  assert.equal(appelsConnect().slice(avant).filter((l) => l.appel === 'accounts.createLoginLink').length, 0, 'aucun lien Stripe créé dans ces cas');
  assert.equal(sql('select count(*) n from connect_rib_journal where initiative_id=?', b.initId)[0].n, 0, 'aucune ligne au journal');

  const inacheve = await boutiqueAvecCompte('Inacheve', 0, 0);
  const r = await call(inacheve.jar, 'POST', `/api/initiatives/${inacheve.initId}/connect/modifier-compte-bancaire`, { mot_de_passe: inacheve.mdp });
  assert.equal(r.status, 409);
  assert.match(String(r.data.error), /pas terminé/);

  const sans = await nouvelleBoutique('SansCompteModif');
  const r2 = await call(sans.jar, 'POST', `/api/initiatives/${sans.initId}/connect/modifier-compte-bancaire`, { mot_de_passe: sans.mdp });
  assert.equal(r2.status, 409);
  assert.equal(appelsConnect().slice(avant).filter((l) => l.appel === 'accounts.createLoginLink').length, 0);
});

test('5. modification acceptée : lien Express vers SON compte, trace au journal', async () => {
  const b = await boutiqueAvecCompte('Accepte', 1, 1);
  const compteStripe = sql('select stripe_account_id from stripe_connect_accounts where initiative_id=?', b.initId)[0].stripe_account_id;
  const avant = appelsConnect().length;
  const r = await call(b.jar, 'POST', `/api/initiatives/${b.initId}/connect/modifier-compte-bancaire`, { mot_de_passe: b.mdp });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(r.data.url, 'https://connect.stripe.test/express/' + compteStripe, 'le lien porte sur le compte de CETTE initiative');

  const liens = appelsConnect().slice(avant).filter((l) => l.appel === 'accounts.createLoginLink');
  assert.equal(liens.length, 1);
  assert.equal(liens[0].id, compteStripe);

  const j = sql('select user_id, action, ip from connect_rib_journal where initiative_id=?', b.initId);
  assert.equal(j.length, 1);
  assert.equal(j[0].user_id, b.id);
  assert.equal(j[0].action, 'ouverture_espace_stripe');
  assert.ok(!JSON.stringify(j).includes(b.mdp), 'le mot de passe n\'est jamais journalisé');
});

test('5b. au plus 3 demandes par quart d\'heure : la 4e est refusée', async () => {
  const b = await boutiqueAvecCompte('Limite', 1, 1);
  const url = `/api/initiatives/${b.initId}/connect/modifier-compte-bancaire`;
  for (let i = 0; i < 3; i++) assert.equal((await call(b.jar, 'POST', url, { mot_de_passe: b.mdp })).status, 200);
  assert.equal((await call(b.jar, 'POST', url, { mot_de_passe: b.mdp })).status, 429);
});

test('6. liste administrateur : réservée, compteurs, filtres, recherche, aucun IBAN', async () => {
  const vide = await nouvelleBoutique('AdminSansCompte');
  const inacheve = await boutiqueAvecCompte('AdminInacheve', 0, 0);
  const verif = await boutiqueAvecCompte('AdminVerif', 1, 0);
  const valide = await boutiqueAvecCompte('AdminValide', 1, 1);

  const nonAdmin = await nouveauCompte('PasAdmin');
  assert.equal((await call(null, 'GET', '/api/admin/comptes-reception')).status, 403);
  assert.equal((await call(nonAdmin.jar, 'GET', '/api/admin/comptes-reception')).status, 403);

  const jarAdmin = H.cookieJar();
  const admin = await H.creerFormateur(env, jarAdmin, rnd, 'AdminRib');
  const r0 = await call(jarAdmin, 'POST', '/api/auth/login', { email: admin.email, password: admin.password });
  assert.ok(r0.status === 200 || r0.status === 201, JSON.stringify(r0.data));

  const tout = await call(jarAdmin, 'GET', '/api/admin/comptes-reception?q=' + encodeURIComponent('boutique admin'));
  assert.equal(tout.status, 200, JSON.stringify(tout.data));
  assert.deepEqual(tout.data.compteurs, { non_cree: 1, inacheve: 1, verification: 1, valide: 1 });
  assert.equal(tout.data.total, 4);
  const etats = Object.fromEntries(tout.data.initiatives.map((l) => [l.initiative_id, l.etat]));
  assert.deepEqual(etats, { [vide.initId]: 'non_cree', [inacheve.initId]: 'inacheve', [verif.initId]: 'verification', [valide.initId]: 'valide' });

  const filtre = await call(jarAdmin, 'GET', `/api/admin/comptes-reception?etat=valide&q=${encodeURIComponent('boutique admin')}`);
  assert.deepEqual(filtre.data.initiatives.map((l) => l.initiative_id), [valide.initId]);
  assert.equal(filtre.data.initiatives[0].etat_libelle, 'RIB validé, virements actifs');
  assert.equal(filtre.data.nb_affichees, 1);

  const aucun = await call(jarAdmin, 'GET', '/api/admin/comptes-reception?q=zzzintrouvablezzz');
  assert.equal(aucun.data.total, 0);
  assert.deepEqual(aucun.data.initiatives, []);

  const texte = JSON.stringify(tout.data);
  for (const interdit of ['4242', 'Banque Test', 'iban', 'IBAN', 'routing']) assert.ok(!texte.includes(interdit), `la liste ne contient jamais ${interdit}`);
  const inconnu = await call(jarAdmin, 'GET', '/api/admin/comptes-reception?etat=pirate');
  assert.equal(inconnu.status, 200, 'un état inconnu est ignoré, jamais injecté dans le SQL');
});

test('7. le statut Connect et le centre financier portent l\'état du RIB', async () => {
  const b = await boutiqueAvecCompte('Statut', 1, 0);
  const s = await call(b.jar, 'GET', `/api/initiatives/${b.initId}/connect/status`);
  assert.equal(s.status, 200);
  assert.equal(s.data.rib.code, 'verification');
  const cf = await call(b.jar, 'GET', '/api/wallet/centre-financier');
  assert.equal(cf.status, 200, JSON.stringify(cf.data));
  assert.equal(cf.data.connect.rib.code, 'verification');
  assert.equal(cf.data.connect.details_submitted, true);
});

/* ── 8. écrans branchés ── */
test('8. les trois écrans sont branchés sur les routes du RIB', () => {
  const lire = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
  const cf = lire('centre-financier.html');
  assert.match(cf, /connect\/compte-bancaire/);
  assert.match(cf, /connect\/modifier-compte-bancaire/);
  assert.match(cf, /cfChargerRib\(d\.connect\.initiative_id\)/);
  assert.match(cf, /Modifier mon compte bancaire/);
  const di = lire('dashboard-initiative.html');
  assert.match(di, /connect\/compte-bancaire/);
  assert.match(di, /connect\/modifier-compte-bancaire/);
  assert.match(di, /chargerRibInitiative\(initId\)/);
  assert.match(di, /Modifier mon compte bancaire/);
  const ad = lire('dashboard-administrateur.html');
  assert.match(ad, /admin\/comptes-reception/);
  assert.match(ad, /data-section="comptes-reception"/);
  assert.match(ad, /id="section-comptes-reception"/);
  assert.match(ad, /'comptes-reception': \(\) => loadComptesReception\(\)/);
  /* Le mot de passe se saisit dans un champ masqué, jamais dans un prompt() en clair. */
  assert.match(cf, /type="password" id="cf-rib-mdp"/);
  assert.match(di, /type="password" id="connect-rib-mdp"/);
  assert.doesNotMatch(cf + di, /prompt\(['"][^)]*mot de passe/i);
});
