/* ===========================================================
   tests/connect-particuliers.test.js — Encaissement Stripe Connect ouvert aux particuliers (2026-12-03)
   ===========================================================
   Jusqu'ici business_type était figé à "company" : une personne sans structure juridique ne pouvait pas
   encaisser. Le propriétaire choisit désormais « particulier » ou « structure », et ce choix décide aussi
   du badge « 🏢 Organisation testée avec Stripe », qu'un particulier ne doit JAMAIS obtenir.
   Points vérifiés :
   1. création : « individual » est bien transmis à Stripe et écrit en base
   2. compatibilité : aucun corps (les trois surfaces front d'avant) ⇒ « company », comme avant
   3. validation : une valeur inventée retombe sur « company », jamais transmise telle quelle
   4. pas de falsification : sur un compte déjà ouvert, le type reçu est ignoré et aucun compte n'est recréé
   5. droits : 401 sans session, 403 pour un tiers, et aucun appel au prestataire dans ces deux cas
   6. webhook « company » : onboarding terminé ⇒ compte actif + badge organisation + notification
   7. webhook « individual » : onboarding terminé ⇒ compte actif MAIS aucun badge, aucune notification
   8. historique : business_type NULL (compte d'avant l'ouverture) est lu comme « company » ⇒ badge accordé
   9. webhook autoritatif : le type envoyé par Stripe resynchronise la base (et décide du badge)
   10. statut : GET connect/status renvoie le type, « company » pour une ligne historique
   11. relances : le cron épargne le particulier SANS structure, mais continue de relancer le particulier
       immatriculé (micro-entreprise) et les structures — deux critères distincts, à ne pas confondre
   12. une valeur connue n'est jamais remplacée par un événement qui ne porte pas le champ
   13. Stripe confirme une personne physique sur un compte déjà badgé ⇒ badge retiré et titulaire prévenu
   14. un type d'organisation nommé autrement par Stripe (non_profit…) est enregistré tel quel, badge gardé
   15. les 4 surfaces front rendent le choix, chacune dans sa zone, et seulement si le compte reste à créer
   Intégration : vrai serveur + copie isolée de la base de dev. Lancer : node --test tests/connect-particuliers.test.js
   =========================================================== */
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const os = require('node:os');
const fs = require('node:fs');
const H = require('./_formation-harness');

let env, rnd;
let compteurComptes = 0;
let proprio, initId;
const journalConnect = path.join(os.tmpdir(), `faux-connect-${process.pid}-${Date.now()}.log`);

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
  await H.creerApprenant(env, jar, rnd, nomUnique);
  const email = H.compte(rnd, nomUnique, 'utilisateur').email;
  const id = sql('select id from users where email=?', email)[0].id;
  return { jar, id, email };
}
/* Propriétaire + initiative à lui, prêts à ouvrir un compte Connect.
   `nom` sert à construire l'adresse e-mail du compte (H.compte) : un seul mot, sans espace. */
async function nouvelleBoutique(nom) {
  const u = await nouveauCompte(nom);
  const id = Number(inserer('initiatives', { nom: `Boutique ${nom} ${rnd}`, owner_user_id: u.id }).lastInsertRowid);
  return { ...u, initId: id };
}
const call = (jar, m, p, b) => env.call(jar, m, p, b);
/* Le serveur est un autre processus : ce qui a été envoyé à Stripe n'est lisible que dans ce journal. */
const appelsConnect = () => {
  try { return fs.readFileSync(journalConnect, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)); }
  catch (e) { return []; }
};
const creations = () => appelsConnect().filter((l) => l.appel === 'accounts.create');
/* Événement account.updated, non signé : le faux client Stripe fait un simple JSON.parse du corps. */
const webhookCompte = (objet) => call(null, 'POST', '/api/stripe/webhook', { id: `evt_${Math.random().toString(36).slice(2)}`, type: 'account.updated', data: { object: objet } });
const ligneConnect = (initiativeId) => sql('select * from stripe_connect_accounts where initiative_id=?', initiativeId)[0];
const initiative = (initiativeId) => sql('select organisation_verifiee, organisation_verifiee_le, organisation_expire_le from initiatives where id=?', initiativeId)[0];
const notifsOrganisation = (userId) => sql("select 1 from notifications where user_id=? and type='organisation_verifiee'", userId).length;

test.before(async () => {
  rnd = Math.random().toString(36).slice(2, 9);
  fs.writeFileSync(journalConnect, '');
  /* Tout process.env doit être posé AVANT H.demarrer : le serveur est un processus enfant qui hérite
     d'un instantané de l'environnement. Le préchargement greffe accounts/accountLinks sur le faux Stripe. */
  process.env.NODE_OPTIONS = '--require ' + JSON.stringify(path.join(__dirname, '_faux-connect-preload.js')).replace(/\\\\/g, '/');
  process.env.STRIPE_SECRET_KEY = 'sk_test_factice_connect';
  process.env.STRIPE_WEBHOOK_SECRET = 'whsec_test_factice';
  process.env.FAUX_CONNECT_LOG = journalConnect;
  process.env.CRON_SECRET = 'cron_test_factice';
  env = await H.demarrer('connect-particuliers');
  proprio = await nouvelleBoutique('Particulier');
  initId = proprio.initId;
});
test.after(() => {
  if (env) env.stop();
  try { fs.unlinkSync(journalConnect); } catch (e) { /* déjà absent */ }
});

/* ── 1. création : le choix « particulier » arrive bien chez Stripe ── */
test('1. « individual » est transmis à Stripe et écrit en base', async () => {
  const avant = appelsConnect().length;
  const r = await call(proprio.jar, 'POST', `/api/initiatives/${initId}/connect/onboard`, { business_type: 'individual' });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.match(String(r.data.url), /^https:\/\//, 'une URL d\'onboarding hébergé est renvoyée');

  const nouveaux = appelsConnect().slice(avant);
  const creation = nouveaux.find((l) => l.appel === 'accounts.create');
  assert.ok(creation, 'le compte est créé chez Stripe');
  assert.equal(creation.params.business_type, 'individual');
  assert.equal(creation.params.type, 'express');
  assert.equal(creation.params.metadata.diaspoactif_initiative_id, String(initId));
  assert.ok(nouveaux.find((l) => l.appel === 'accountLinks.create' && l.params.account === creation.id), 'le lien d\'onboarding porte sur ce compte');

  const ligne = ligneConnect(initId);
  assert.equal(ligne.business_type, 'individual');
  assert.equal(ligne.stripe_account_id, creation.id);
  assert.equal(ligne.statut, 'pending');
});

/* ── 2 et 3. compatibilité et validation du champ reçu ── */
test('2. sans corps, le compte reste « company » comme avant l\'ouverture', async () => {
  const b = await nouvelleBoutique('SansCorps');
  const avant = appelsConnect().length;
  const r = await call(b.jar, 'POST', `/api/initiatives/${b.initId}/connect/onboard`, {});
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(appelsConnect().slice(avant).find((l) => l.appel === 'accounts.create').params.business_type, 'company');
  assert.equal(ligneConnect(b.initId).business_type, 'company');
});

test('3. une valeur inventée retombe sur « company », jamais transmise telle quelle', async () => {
  const b = await nouvelleBoutique('ValeurInvalide');
  const avant = appelsConnect().length;
  const r = await call(b.jar, 'POST', `/api/initiatives/${b.initId}/connect/onboard`, { business_type: 'non_profit_bidon' });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(appelsConnect().slice(avant).find((l) => l.appel === 'accounts.create').params.business_type, 'company');
  assert.equal(ligneConnect(b.initId).business_type, 'company');
});

/* ── 4. un compte déjà ouvert n'est ni recréé ni réécrit ── */
test('4. compte déjà ouvert : le type reçu est ignoré, aucun compte recréé', async () => {
  const avant = creations().length;
  const comptePrecedent = ligneConnect(initId).stripe_account_id;
  const r = await call(proprio.jar, 'POST', `/api/initiatives/${initId}/connect/onboard`, { business_type: 'company' });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(creations().length, avant, 'aucun second compte créé chez Stripe');
  const ligne = ligneConnect(initId);
  assert.equal(ligne.stripe_account_id, comptePrecedent, 'le même compte est réutilisé');
  assert.equal(ligne.business_type, 'individual', 'la base n\'affirme pas un type que Stripe n\'a pas reçu');
});

/* ── 5. droits ── */
test('5. 401 sans session, 403 pour un tiers, et aucun appel au prestataire', async () => {
  const tiers = await nouveauCompte('Tiers');
  const avant = appelsConnect().length;
  assert.equal((await call(null, 'POST', `/api/initiatives/${initId}/connect/onboard`, { business_type: 'individual' })).status, 401);
  assert.equal((await call(tiers.jar, 'POST', `/api/initiatives/${initId}/connect/onboard`, { business_type: 'individual' })).status, 403);
  assert.equal(appelsConnect().slice(avant).length, 0, 'rien n\'est envoyé à Stripe');
});

/* ── 6 et 7. le badge d'organisation dépend du type de compte ── */
test('6. webhook « company » : compte actif, badge organisation et notification', async () => {
  const b = await nouvelleBoutique('Structure');
  await call(b.jar, 'POST', `/api/initiatives/${b.initId}/connect/onboard`, { business_type: 'company' });
  const compte = ligneConnect(b.initId).stripe_account_id;

  const r = await webhookCompte({ id: compte, business_type: 'company', details_submitted: true, charges_enabled: true, payouts_enabled: true });
  assert.equal(r.status, 200);

  const ligne = ligneConnect(b.initId);
  assert.equal(ligne.statut, 'active');
  assert.equal(ligne.charges_enabled, 1);
  assert.equal(ligne.payouts_enabled, 1);
  const init = initiative(b.initId);
  assert.equal(init.organisation_verifiee, 1, 'une structure vérifiée obtient le badge');
  assert.ok(init.organisation_verifiee_le, 'la date d\'obtention est écrite');
  assert.ok(init.organisation_expire_le, 'la date d\'expiration est écrite');
  assert.equal(notifsOrganisation(b.id), 1, 'le propriétaire est prévenu');
});

test('7. webhook « individual » : compte actif, mais aucun badge ni notification', async () => {
  const compte = ligneConnect(initId).stripe_account_id;
  const r = await webhookCompte({ id: compte, business_type: 'individual', details_submitted: true, charges_enabled: true, payouts_enabled: true });
  assert.equal(r.status, 200);

  const ligne = ligneConnect(initId);
  assert.equal(ligne.statut, 'active', 'le particulier encaisse normalement');
  assert.equal(ligne.charges_enabled, 1);
  assert.equal(ligne.payouts_enabled, 1);
  const init = initiative(initId);
  assert.ok(!init.organisation_verifiee, 'un particulier ne devient pas une « organisation vérifiée »');
  assert.equal(init.organisation_verifiee_le, null);
  assert.equal(notifsOrganisation(proprio.id), 0, 'aucune notification de badge');
});

/* ── 8. compte antérieur à l'ouverture : business_type NULL vaut « company » ── */
test('8. business_type NULL (compte d\'avant l\'ouverture) est lu comme « company »', async () => {
  const b = await nouvelleBoutique('Historique');
  const compte = `acct_historique_${rnd}`;
  inserer('stripe_connect_accounts', { initiative_id: b.initId, stripe_account_id: compte, statut: 'pending' });
  assert.equal(ligneConnect(b.initId).business_type, null, 'la ligne historique n\'a pas de type');

  /* Événement sans business_type, comme pour un compte ancien : la base ne doit pas être écrasée. */
  await webhookCompte({ id: compte, details_submitted: true, charges_enabled: true, payouts_enabled: true });
  assert.equal(ligneConnect(b.initId).business_type, null, 'aucun type inventé en base');
  assert.equal(initiative(b.initId).organisation_verifiee, 1, 'le badge reste accordé aux comptes historiques');
});

/* ── 9. Stripe est la source autoritative du type ── */
test('9. le type envoyé par Stripe resynchronise la base et décide du badge', async () => {
  const b = await nouvelleBoutique('Resync');
  const compte = `acct_resync_${rnd}`;
  inserer('stripe_connect_accounts', { initiative_id: b.initId, stripe_account_id: compte, statut: 'pending' });

  /* La personne s'est déclarée particulier dans le parcours hébergé de Stripe. */
  await webhookCompte({ id: compte, business_type: 'individual', details_submitted: true, charges_enabled: true, payouts_enabled: true });
  assert.equal(ligneConnect(b.initId).business_type, 'individual', 'la base suit Stripe');
  assert.ok(!initiative(b.initId).organisation_verifiee, 'et le badge n\'est pas accordé');
});

/* ── 10. le statut exposé au front ── */
test('10. GET connect/status renvoie le type, « company » pour une ligne historique', async () => {
  const particulier = await call(proprio.jar, 'GET', `/api/initiatives/${initId}/connect/status`);
  assert.equal(particulier.status, 200, JSON.stringify(particulier.data));
  assert.equal(particulier.data.business_type, 'individual');
  assert.equal(particulier.data.charges_enabled, true);

  const b = await nouvelleBoutique('StatutHistorique');
  inserer('stripe_connect_accounts', { initiative_id: b.initId, stripe_account_id: `acct_statut_${rnd}`, statut: 'pending' });
  const historique = await call(b.jar, 'GET', `/api/initiatives/${b.initId}/connect/status`);
  assert.equal(historique.data.business_type, 'company', 'NULL est présenté comme « company », le front n\'a pas à connaître cette règle');

  const sansCompte = await nouvelleBoutique('SansCompte');
  const vide = await call(sansCompte.jar, 'GET', `/api/initiatives/${sansCompte.initId}/connect/status`);
  assert.equal(vide.data.connecte, false);
  assert.equal(vide.data.business_type, null);
});

/* ── 11. le cron des immatriculations : exclusion ciblée, pas générale ── */
test('11. cron immatriculations : le particulier sans structure est épargné, le particulier immatriculé et la structure sont relancés', async () => {
  const sansNumero = await nouvelleBoutique('CronParticulier');
  inserer('stripe_connect_accounts', { initiative_id: sansNumero.initId, stripe_account_id: `acct_cron_indiv_${rnd}`, statut: 'active', business_type: 'individual' });

  /* Une micro-entreprise est un « particulier » chez Stripe ET possède un numéro : la relance qui lui
     dit de justifier ce numéro doit continuer à lui parvenir. Type RCCM = registre sans consultation
     en ligne, donc aucun appel réseau pendant le test (verifierImmatriculationAuto sort en « manuel »). */
  const avecNumero = await nouvelleBoutique('CronMicro');
  inserer('stripe_connect_accounts', { initiative_id: avecNumero.initId, stripe_account_id: `acct_cron_micro_${rnd}`, statut: 'active', business_type: 'individual' });
  sql("update initiatives set numero_immatriculation='CI-ABJ-2024-B-1234', type_immatriculation='RCCM' where id=?", avecNumero.initId);

  const structure = await nouvelleBoutique('CronStructure');
  inserer('stripe_connect_accounts', { initiative_id: structure.initId, stripe_account_id: `acct_cron_societe_${rnd}`, statut: 'active', business_type: 'company' });

  /* Le lot de relance est tiré par ORDER BY RANDOM() LIMIT 40 sur TOUTE la base, et le harnais part
     d'une copie de server/diaspoactif.db qui n'est pas versionnée (donc différente d'une machine à
     l'autre). On rend inéligible toute autre initiative : sans cela, le verdict dépendrait du nombre
     d'initiatives éligibles présentes localement. */
  const eligibles = [sansNumero.initId, avecNumero.initId, structure.initId];
  sql(`update initiatives set immat_verifiee_ligne=1 where id not in (${eligibles.join(',')})`);

  const r = await env.cron('/api/cron/immatriculations');
  assert.equal(r.status, 200, JSON.stringify(r.data));

  const rappels = (userId) => sql("select 1 from notifications where user_id=? and type='immat_rappel'", userId).length;
  assert.equal(rappels(sansNumero.id), 0, 'on ne réclame pas un RNA/SIRET à un particulier qui n\'a aucune structure');
  assert.equal(rappels(avecNumero.id), 1, 'un particulier immatriculé garde le message qui lui dit de justifier son numéro');
  assert.equal(rappels(structure.id), 1, 'la relance continue pour une structure');
});

/* ── 12. la valeur connue n'est jamais remplacée par un événement muet ── */
test('12. un événement sans business_type ne remplace pas le type déjà connu', async () => {
  const b = await nouvelleBoutique('SansEcrasement');
  await call(b.jar, 'POST', `/api/initiatives/${b.initId}/connect/onboard`, { business_type: 'company' });
  const compte = ligneConnect(b.initId).stripe_account_id;

  await webhookCompte({ id: compte, details_submitted: true, charges_enabled: true, payouts_enabled: true });
  assert.equal(ligneConnect(b.initId).business_type, 'company', 'le type transmis à Stripe à la création est conservé');
  assert.equal(initiative(b.initId).organisation_verifiee, 1, 'et le badge est accordé normalement');
});

/* ── 13. retrait du badge quand Stripe confirme une personne physique ── */
test('13. Stripe confirme un particulier : le badge déjà obtenu est retiré et le titulaire prévenu', async () => {
  const b = await nouvelleBoutique('BadgeRetire');
  await call(b.jar, 'POST', `/api/initiatives/${b.initId}/connect/onboard`, { business_type: 'company' });
  const compte = ligneConnect(b.initId).stripe_account_id;
  await webhookCompte({ id: compte, business_type: 'company', details_submitted: true, charges_enabled: true, payouts_enabled: true });
  assert.equal(initiative(b.initId).organisation_verifiee, 1, 'le badge est d\'abord accordé');

  await webhookCompte({ id: compte, business_type: 'individual', details_submitted: true, charges_enabled: true, payouts_enabled: true });
  const init = initiative(b.initId);
  assert.ok(!init.organisation_verifiee, 'le badge est retiré');
  assert.equal(init.organisation_verifiee_le, null, 'la date d\'obtention est effacée');
  assert.equal(init.organisation_expire_le, null, 'la date d\'expiration est effacée');
  assert.equal(ligneConnect(b.initId).business_type, 'individual');
  assert.equal(sql("select 1 from notifications where user_id=? and type='organisation_badge_retire'", b.id).length, 1, 'le retrait est annoncé, pas silencieux');
});

/* ── 14. Stripe connaît d'autres types d'organisation que « company » ── */
test('14. un type d\'organisation nommé autrement par Stripe est enregistré tel quel et garde le badge', async () => {
  const b = await nouvelleBoutique('AutreType');
  await call(b.jar, 'POST', `/api/initiatives/${b.initId}/connect/onboard`, { business_type: 'company' });
  const compte = ligneConnect(b.initId).stripe_account_id;

  await webhookCompte({ id: compte, business_type: 'non_profit', details_submitted: true, charges_enabled: true, payouts_enabled: true });
  assert.equal(ligneConnect(b.initId).business_type, 'non_profit', 'la base dit ce que Stripe dit, sans liste blanche');
  assert.equal(initiative(b.initId).organisation_verifiee, 1, 'une association reste une organisation : badge accordé');
});

/* ── 15. les surfaces front (convention du dépôt : on asserte sur les sources) ── */
test('15. les 4 surfaces front proposent le choix, chacune dans sa propre zone', () => {
  const lire = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
  const contient = (src, extrait, message) => assert.ok(src.includes(extrait), message + ' — introuvable : ' + extrait);

  const dash = lire('dashboard-initiative.html');
  contient(dash, 'function connectChoixTypeHtml(zoneId){', 'un seul helper rend le choix');
  contient(dash, 'value="individual"', 'option particulier');
  contient(dash, 'value="company" checked', 'structure par défaut');
  contient(dash, "connectChoixTypeHtml('connect-type-module')", 'module paiement : choix présenté');
  contient(dash, "connectChoixTypeHtml('connect-type-assistant')", 'assistant boutique : choix présenté');
  /* Le nom du groupe de boutons radio est DÉRIVÉ de la zone : les deux surfaces peuvent coexister
     dans le DOM, un nom partagé ferait lire le choix de la section masquée. */
  contient(dash, 'name="${zoneId}-choix"', 'nom de groupe propre à chaque zone');
  contient(dash, '#${zoneChoix} input[type="radio"]:checked', 'lecture limitée à la zone demandée');
  contient(dash, 'business_type: coche.value', 'le choix est transmis au serveur');

  const cf = lire('centre-financier.html');
  contient(cf, 'function cfChoixTypeHtml(zoneId) {', 'centre financier : helper de choix');
  contient(cf, "!d.connect.connecte ? cfChoixTypeHtml('cf-connect-type') : ''", 'choix affiché seulement si le compte reste à créer');
  contient(cf, 'async function cfConnectOnboard(initiativeId, zoneChoix) {', 'la zone est passée explicitement');
  contient(cf, 'business_type: coche.value', 'le choix est transmis au serveur');

  const tel = lire('assets/m-mod-centrefinancier.js');
  contient(tel, '<fieldset id="cf-type"', 'téléphone : bloc de choix');
  contient(tel, "c.connecte ? '' :", 'téléphone : affiché seulement si le compte reste à créer');
  contient(tel, '#cf-type input[type="radio"]:checked', 'téléphone : lecture dans sa zone');
  contient(tel, 'business_type: coche.value', 'téléphone : le choix est transmis au serveur');
});
