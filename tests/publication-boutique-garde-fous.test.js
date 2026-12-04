/* ===========================================================
   tests/publication-boutique-garde-fous.test.js — Mise en ligne d'une boutique : un seul garde-fou (2026-12-03)
   ===========================================================
   DEUX routes savent rendre une boutique publique : celle du propriétaire (PUT /api/initiatives/:id/vitrine)
   et la correction par accès délégué (PUT /api/admin/acces-demandes/:id/initiative). La seconde ne contrôlait
   RIEN : un administrateur pouvait publier une boutique sans moyen d'encaissement, dont chaque commande
   aurait ensuite été refusée. Les trois contrôles vivent désormais dans refusMiseEnLigneBoutique(), appelée
   par les deux routes.
   Points vérifiés :
   1. route propriétaire : sans compte de paiement actif, la publication est refusée (409)
   2. route propriétaire : avec un compte actif, elle passe
   3. compte « pending » malgré charges_enabled : refusé aussi — même test que verifierBeneficiaire
   4. pays non reconnu : aucun prestataire exigé (limite connue, documentée dans le code)
   5. accès délégué : refus 409, AUCUN champ écrit, et la tentative est tracée au journal
   6. accès délégué : masquer reste possible même pendant la maintenance
   7. accès délégué : tout réuni, la publication passe
   8. accès délégué : le Premium est vérifié sur le PROPRIÉTAIRE, pas sur l'administrateur appelant
   9. maintenance : 423 sur les deux routes
   10. boutique DÉJÀ publique : aucune des deux routes ne refuse (seul le passage au public est contrôlé)
   Intégration : vrai serveur + copie isolée de la base de dev. Lancer : node --test tests/publication-boutique-garde-fous.test.js
   =========================================================== */
const test = require('node:test');
const assert = require('node:assert/strict');
const H = require('./_formation-harness');

let env, rnd, admin;
let compteurComptes = 0;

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
/* Propriétaire + sa boutique. Le pays est écrit en ISO2 dans pays_immatriculation, la seule des trois
   colonnes lues par le garde-fou qui en contienne réellement un (voir la limite documentée en tête de
   refusMiseEnLigneBoutique) — sans quoi le contrôle du moyen d'encaissement ne s'appliquerait pas.
   premium:true insère une accréditation mais ne prouve RIEN par lui-même : un compte neuf est de toute
   façon Premium pendant ses 21 jours d'essai. Seul le cas 8 (compte vieilli, accréditations retirées)
   éprouve réellement la condition Premium. */
async function nouvelleBoutique(nom, { pays = 'FR', premium = true } = {}) {
  const u = await nouveauCompte(nom);
  const initId = Number(inserer('initiatives', { nom: `Boutique ${nom} ${rnd}`, owner_user_id: u.id, vitrine_active: 0, pays_immatriculation: pays }).lastInsertRowid);
  if (premium) {
    inserer('compte_accreditations', { user_id: u.id, type: 'initiative_abonne', statut: 'active' });
  } else {
    sql("update users set created_at=datetime('now','-2 year') where id=?", u.id);
    /* L'inscription accorde en plus une « découverte Premium » (user_accreditations) : la retirer
       aussi, sinon le compte reste Premium malgré la période d'essai dépassée. */
    sql('delete from user_accreditations where user_id=?', u.id);
    sql('delete from compte_accreditations where user_id=?', u.id);
  }
  return { ...u, initId };
}
/* Compte Stripe Connect du vendeur. `statut` est paramétrable : le garde-fou doit exiger 'active',
   exactement comme Payments.verifierBeneficiaire. */
function compteConnect(initId, suffixe, { statut = 'active', chargesEnabled = 1 } = {}) {
  inserer('stripe_connect_accounts', { initiative_id: initId, stripe_account_id: `acct_pub_${suffixe}_${rnd}`, statut, charges_enabled: chargesEnabled, payouts_enabled: 1, details_submitted: 1 });
}
/* Autorisation d'accès délégué acceptée et non expirée, de l'administrateur vers ce propriétaire. */
function demandeAcceptee(cibleId) {
  return Number(inserer('admin_acces_demandes', {
    admin_id: admin.id, admin_nom: 'Admin test', cible_id: cibleId, cible_nom: 'Cible test',
    motif: 'Correction de test', statut: 'acceptee', duree_heures: 2,
    expire_at: new Date(Date.now() + 3600 * 1000).toISOString(),
  }).lastInsertRowid);
}
const call = (jar, m, p, b) => env.call(jar, m, p, b);
const maintenance = (active) => sql("insert into parametres_plateforme (cle, valeur) values ('boutiques_en_maintenance', ?) on conflict(cle) do update set valeur=excluded.valeur", active ? 'true' : 'false');
const boutique = (initId) => sql('select vitrine_active, nom from initiatives where id=?', initId)[0];
const tracesRefus = (cibleId) => sql("select details from admin_impersonation_journal where cible_id=? and details like '%refus_mise_en_ligne%'", cibleId);

test.before(async () => {
  rnd = Math.random().toString(36).slice(2, 9);
  /* La plateforme est dans une période gratuite universelle jusqu'au 2027-01-03
     (PREMIUM_FIN_GRATUITE_COMMUNE) : d'ici là hasAccreditation() rend TOUS les comptes Premium et la
     condition Premium de la mise en ligne est inerte. On repousse cette date dans le passé, par la
     variable d'environnement prévue à cet effet, pour pouvoir l'éprouver (cas 8).
     À poser AVANT H.demarrer : le serveur est un processus enfant qui hérite de l'environnement. */
  process.env.PREMIUM_FIN_GRATUITE_COMMUNE = '2020-01-01T00:00:00.000Z';
  env = await H.demarrer('publication-garde-fous');
  /* Les boutiques sont fermées PAR DÉFAUT dans ce projet (boutiquesEnMaintenance renvoie vrai tant
     qu'un administrateur n'a pas explicitement ouvert) : sans cette ligne, tous les cas seraient
     noyés dans un 423 et ne prouveraient rien. */
  maintenance(false);
  const jarAdmin = H.cookieJar();
  await H.creerFormateur(env, jarAdmin, rnd, 'AdminPub');
  const email = H.compte(rnd, 'AdminPub', 'utilisateur').email;
  admin = { jar: jarAdmin, id: sql('select id from users where email=?', email)[0].id };
});
test.after(() => { if (env) env.stop(); });

/* ── 1 à 4 : la route du propriétaire (comportement préservé, et aligné sur le module de paiement) ── */
test('1. sans compte de paiement actif, la publication est refusée', async () => {
  const b = await nouvelleBoutique('SansCompte');
  const r = await call(b.jar, 'PUT', `/api/initiatives/${b.initId}/vitrine`, { vitrine_active: true });
  assert.equal(r.status, 409, JSON.stringify(r.data));
  assert.equal(r.data.moyen_encaissement_requis, true);
  assert.equal(r.data.provider_recommande, 'stripe');
  assert.equal(boutique(b.initId).vitrine_active, 0, 'la boutique reste privée');
});

test('2. avec un compte de paiement actif, la publication passe', async () => {
  const b = await nouvelleBoutique('CompteActif');
  compteConnect(b.initId, 'actif');
  const r = await call(b.jar, 'PUT', `/api/initiatives/${b.initId}/vitrine`, { vitrine_active: true });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(boutique(b.initId).vitrine_active, 1);
});

test('3. compte « pending » malgré charges_enabled : refusé, comme le sera chaque commande', async () => {
  /* Payments.verifierBeneficiaire exige statut='active' ET charges_enabled. Le garde-fou ne lisait
     que charges_enabled : la boutique partait en ligne, puis toute commande échouait en
     BENEFICIAIRE_NON_PRET. Les deux tests doivent rester identiques. */
  const b = await nouvelleBoutique('ComptePending');
  compteConnect(b.initId, 'pending', { statut: 'pending' });
  const r = await call(b.jar, 'PUT', `/api/initiatives/${b.initId}/vitrine`, { vitrine_active: true });
  assert.equal(r.status, 409, JSON.stringify(r.data));
  assert.equal(boutique(b.initId).vitrine_active, 0);
});

test('4. pays non reconnu : aucun prestataire exigé (limite connue et documentée)', async () => {
  /* Le garde-fou ne reconnaît qu'un code ISO2. Un pays non reconnu (ici « International », mais c'est
     aussi le cas de « France » écrit en clair dans le champ texte libre) ne déclenche aucune
     exigence : le vendeur reste sur le portefeuille interne. C'est la limite documentée en tête de
     refusMiseEnLigneBoutique, laissée à un lot dédié — ce cas la FIGE, pour qu'on sache exactement
     ce qui change le jour où elle sera traitée. */
  const b = await nouvelleBoutique('PaysInconnu', { pays: 'International' });
  const r = await call(b.jar, 'PUT', `/api/initiatives/${b.initId}/vitrine`, { vitrine_active: true });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(boutique(b.initId).vitrine_active, 1);
});

/* ── 5 à 8 : la correction par accès délégué passe par le même garde-fou ── */
test('5. accès délégué : refus 409, aucun champ écrit, et la tentative est tracée', async () => {
  const b = await nouvelleBoutique('DelegueRefus');
  const nomAvant = boutique(b.initId).nom;
  const demandeId = demandeAcceptee(b.id);
  const r = await call(admin.jar, 'PUT', `/api/admin/acces-demandes/${demandeId}/initiative`, { vitrine_active: true, nom: 'Nom corrigé par admin' });
  assert.equal(r.status, 409, JSON.stringify(r.data));
  assert.equal(r.data.moyen_encaissement_requis, true, 'l\'administrateur apprend POURQUOI c\'est impossible');
  const apres = boutique(b.initId);
  assert.equal(apres.vitrine_active, 0, 'la boutique reste privée');
  assert.equal(apres.nom, nomAvant, 'rien n\'est appliqué partiellement : le refus annule tout l\'enregistrement');
  assert.equal(tracesRefus(b.id).length, 1, 'la tentative refusée laisse une trace au journal des accès délégués');
});

test('6. accès délégué : masquer reste possible même pendant la maintenance', async () => {
  const b = await nouvelleBoutique('DelegueMasque');
  sql('update initiatives set vitrine_active=1 where id=?', b.initId);
  const demandeId = demandeAcceptee(b.id);
  maintenance(true);
  try {
    const r = await call(admin.jar, 'PUT', `/api/admin/acces-demandes/${demandeId}/initiative`, { vitrine_active: false });
    assert.equal(r.status, 200, JSON.stringify(r.data));
    assert.equal(boutique(b.initId).vitrine_active, 0, 'le masquage a bien été appliqué');
  } finally { maintenance(false); }
});

test('7. accès délégué : tout réuni, la publication passe', async () => {
  const b = await nouvelleBoutique('DelegueOk');
  compteConnect(b.initId, 'delegue');
  const demandeId = demandeAcceptee(b.id);
  const r = await call(admin.jar, 'PUT', `/api/admin/acces-demandes/${demandeId}/initiative`, { vitrine_active: true });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(boutique(b.initId).vitrine_active, 1);
});

test('8. accès délégué : le Premium est vérifié sur le propriétaire, pas sur l\'administrateur appelant', async () => {
  const b = await nouvelleBoutique('DelegueSansPremium', { premium: false });
  compteConnect(b.initId, 'sanspremium');
  const demandeId = demandeAcceptee(b.id);
  const r = await call(admin.jar, 'PUT', `/api/admin/acces-demandes/${demandeId}/initiative`, { vitrine_active: true });
  assert.equal(r.status, 402, JSON.stringify(r.data));
  assert.equal(r.data.accred_type, 'initiative_abonne');
  assert.equal(boutique(b.initId).vitrine_active, 0);
});

/* ── 9 et 10 : maintenance, et boutique déjà publique ── */
test('9. maintenance : les deux routes refusent la mise en ligne (423)', async () => {
  const proprietaire = await nouvelleBoutique('MaintProprio');
  compteConnect(proprietaire.initId, 'maint1');
  const delegue = await nouvelleBoutique('MaintDelegue');
  compteConnect(delegue.initId, 'maint2');
  const demandeId = demandeAcceptee(delegue.id);
  maintenance(true);
  try {
    const r1 = await call(proprietaire.jar, 'PUT', `/api/initiatives/${proprietaire.initId}/vitrine`, { vitrine_active: true });
    assert.equal(r1.status, 423, JSON.stringify(r1.data));
    assert.equal(r1.data.maintenance, true);
    const r2 = await call(admin.jar, 'PUT', `/api/admin/acces-demandes/${demandeId}/initiative`, { vitrine_active: true });
    assert.equal(r2.status, 423, JSON.stringify(r2.data));
    assert.equal(r2.data.maintenance, true, 'la correction administrative ne contourne pas la maintenance');
    assert.equal(boutique(proprietaire.initId).vitrine_active, 0);
    assert.equal(boutique(delegue.initId).vitrine_active, 0);
  } finally { maintenance(false); }
});

test('10. boutique déjà publique : aucune des deux routes ne refuse', async () => {
  /* Situation réelle d'une boutique publiée avant l'existence du garde-fou : publique, sans aucun
     moyen d'encaissement. Modifier un autre champ ne doit pas se mettre à échouer — et côté accès
     délégué le formulaire renvoie TOUJOURS l'état de la case « boutique visible », donc vitrine_active
     vaut true à chaque enregistrement sur une boutique publique : sans la condition
     init.vitrine_active !== 1, un administrateur ne pourrait plus corriger un simple téléphone. */
  const b = await nouvelleBoutique('DejaPublique');
  sql('update initiatives set vitrine_active=1 where id=?', b.initId);

  const r1 = await call(b.jar, 'PUT', `/api/initiatives/${b.initId}/vitrine`, { vitrine_active: true, vitrine_horaires: 'Lundi au vendredi' });
  assert.equal(r1.status, 200, JSON.stringify(r1.data));

  const demandeId = demandeAcceptee(b.id);
  const r2 = await call(admin.jar, 'PUT', `/api/admin/acces-demandes/${demandeId}/initiative`, { vitrine_active: true, tel_responsable: '+33600000001' });
  assert.equal(r2.status, 200, JSON.stringify(r2.data));
  assert.equal(boutique(b.initId).vitrine_active, 1);
  assert.equal(sql('select tel_responsable from initiatives where id=?', b.initId)[0].tel_responsable, '+33600000001', 'la correction est bien appliquée');
});
