/* ===========================================================
   tests/partenariats-affilies.test.js — partenaires identifiés depuis les affiliations (2026-12-06)
   Un compte affilié peut être identifié comme partenaire, pour une durée choisie : il apparaît sur le profil public jusqu'à la fin du
   partenariat, et le responsable est alerté avant l'échéance avec les mêmes délais que les adhésions.
   Lancer : node --test tests/partenariats-affilies.test.js
   =========================================================== */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const P = require('../server/partenariats-affilies');

/* ── Règles pures : durée, situation ── */
test('P1 la durée se choisit en mois, en date précise ou sans limite — et rien d\'autre', () => {
  assert.deepEqual(P.normaliser({ partenaire: false }), { partenaire: 0, debut: null, fin: null });
  assert.deepEqual(P.normaliser({ partenaire: true, partenariat_debut: '2026-01-15', duree_mois: 12 }), { partenaire: 1, debut: '2026-01-15', fin: '2027-01-15' });
  assert.deepEqual(P.normaliser({ partenaire: true, partenariat_debut: '2026-01-15', partenariat_fin: '2026-06-30' }), { partenaire: 1, debut: '2026-01-15', fin: '2026-06-30' });
  assert.deepEqual(P.normaliser({ partenaire: true, partenariat_debut: '2026-01-15', indetermine: true }), { partenaire: 1, debut: '2026-01-15', fin: null });
  assert.match(P.normaliser({ partenaire: true }).erreur, /durée/i, 'cocher « partenaire » sans durée est refusé');
  assert.match(P.normaliser({ partenaire: true, partenariat_debut: '2026-05-01', partenariat_fin: '2026-04-01' }).erreur, /après son début/);
  assert.match(P.normaliser({ partenaire: true, partenariat_fin: '2026-02-30' }).erreur, /pas valide/);
  assert.match(P.normaliser({ partenaire: true, duree_mois: 500 }).erreur, /durée/i);
});

test('P2 un mois de plus ne déborde jamais sur le mois suivant (31 janvier + 1 mois = fin février)', () => {
  assert.equal(P.ajouterMois('2026-01-31', 1), '2026-02-28');
  assert.equal(P.ajouterMois('2028-01-31', 1), '2028-02-29');
  assert.equal(P.ajouterMois('2026-12-06', 12), '2027-12-06');
});

test('P3 situation : en attente, sans limite, actif, à renouveler (30 jours), expiré', () => {
  const j = '2026-12-06';
  const s = (o) => P.situation({ partenaire: 1, statut: 'accepte', ...o }, j);
  assert.equal(P.situation({ partenaire: 0, statut: 'accepte' }, j), null);
  assert.equal(s({ statut: 'en_attente', partenariat_fin: '2027-12-06' }), 'attente');
  assert.equal(s({ partenariat_fin: null }), 'sans_limite');
  assert.equal(s({ partenariat_fin: '2027-12-06' }), 'actif');
  assert.equal(s({ partenariat_fin: '2027-01-05' }), 'bientot');   // J-30 pile
  assert.equal(s({ partenariat_fin: '2026-12-06' }), 'bientot');   // le jour même : encore affiché
  assert.equal(s({ partenariat_fin: '2026-12-05' }), 'expire');
});

/* ── Alertes : mêmes délais que les adhésions, une seule fois par niveau et par échéance ── */
function basePetite() {
  const d = new DatabaseSync(':memory:');
  d.exec(`
    CREATE TABLE users (id INTEGER PRIMARY KEY, nom TEXT, prenom TEXT, email TEXT, photo_url TEXT);
    CREATE TABLE initiatives (id INTEGER PRIMARY KEY, slug TEXT, nom TEXT, logo_url TEXT, owner_user_id INTEGER, adhesion_relances_jours TEXT);
    CREATE TABLE initiative_membres (id INTEGER PRIMARY KEY AUTOINCREMENT, initiative_id INTEGER, user_id INTEGER, fonction TEXT, statut TEXT, partenaire INTEGER DEFAULT 0,
      partenariat_debut TEXT, partenariat_fin TEXT, updated_at TEXT);
    CREATE TABLE initiative_partenaires (id INTEGER PRIMARY KEY AUTOINCREMENT, initiative_id INTEGER, type TEXT, linked_user_id INTEGER, nom TEXT, logo_url TEXT, type_partenaire TEXT,
      actif INTEGER, ordre INTEGER, source TEXT, date_debut TEXT, date_fin TEXT, updated_at TEXT);
    CREATE TABLE partenariat_relances (id INTEGER PRIMARY KEY AUTOINCREMENT, membre_id INTEGER, niveau TEXT, fin TEXT, canal TEXT, message TEXT);
    INSERT INTO users VALUES (1, 'Responsable', 'Awa', 'resp@example.com', NULL), (2, 'Partenaire', 'Moussa', 'p@example.com', NULL);
    INSERT INTO initiatives VALUES (10, 'asso', 'Association Test', NULL, 1, NULL);
  `);
  /* Même forme que le gestionnaire de base du serveur : prepare(sql).get/all/run, utilisables avec await. */
  return { prepare: (sql) => { const st = d.prepare(sql); return { get: (...a) => st.get(...a), all: (...a) => st.all(...a), run: (...a) => st.run(...a) }; }, brut: d };
}

test('P4 le partenaire entre dans « Nos partenaires » seulement quand l\'affiliation est acceptée, et en sort quand on le retire', async () => {
  const db = basePetite();
  const mod = P.creer({ db, creerNotif() {}, envoyerEmail: null, journalInit: null });
  db.brut.prepare("INSERT INTO initiative_membres (initiative_id,user_id,fonction,statut) VALUES (10,2,'Mécène','en_attente')").run();
  await mod.appliquer(10, 2, P.normaliser({ partenaire: true, partenariat_debut: '2026-12-06', duree_mois: 6 }));
  await mod.synchroniser(10, 2);
  assert.equal(db.brut.prepare('SELECT COUNT(*) AS n FROM initiative_partenaires').get().n, 0, 'invité, pas encore accepté : rien en public');
  db.brut.prepare("UPDATE initiative_membres SET statut='accepte'").run();
  await mod.synchroniser(10, 2);
  const l = db.brut.prepare('SELECT * FROM initiative_partenaires').get();
  assert.equal(l.nom, 'Moussa Partenaire', 'ligne créée, au nom du compte');
  assert.equal(l.source, 'affiliation');
  assert.equal(l.date_fin, '2027-06-06');
  assert.equal(l.type_partenaire, 'Mécène');
  /* Prolonger : même ligne, nouvelle fin (pas de doublon). */
  await mod.appliquer(10, 2, P.normaliser({ partenaire: true, partenariat_debut: '2026-12-06', indetermine: true }));
  await mod.synchroniser(10, 2);
  assert.equal(db.brut.prepare('SELECT COUNT(*) AS n FROM initiative_partenaires').get().n, 1);
  assert.equal(db.brut.prepare('SELECT date_fin FROM initiative_partenaires').get().date_fin, null);
  /* Retirer : la ligne créée par ce module disparaît. */
  await mod.appliquer(10, 2, P.normaliser({ partenaire: false }));
  await mod.synchroniser(10, 2);
  assert.equal(db.brut.prepare('SELECT COUNT(*) AS n FROM initiative_partenaires').get().n, 0);
});

test('P5 une ligne saisie à la main n\'est jamais supprimée : elle est reprise, puis seulement délimitée', async () => {
  const db = basePetite();
  const mod = P.creer({ db, creerNotif() {}, envoyerEmail: null, journalInit: null });
  db.brut.prepare("INSERT INTO initiative_membres (initiative_id,user_id,statut) VALUES (10,2,'accepte')").run();
  db.brut.prepare("INSERT INTO initiative_partenaires (initiative_id,type,linked_user_id,nom,actif,ordre,source) VALUES (10,'compte',2,'Moussa Partenaire',1,1,NULL)").run();
  await mod.appliquer(10, 2, P.normaliser({ partenaire: true, partenariat_debut: '2026-12-06', duree_mois: 3 }));
  await mod.synchroniser(10, 2);
  assert.equal(db.brut.prepare('SELECT COUNT(*) AS n FROM initiative_partenaires').get().n, 1, 'pas de doublon');
  assert.equal(db.brut.prepare('SELECT date_fin FROM initiative_partenaires').get().date_fin, '2027-03-06');
  await mod.appliquer(10, 2, P.normaliser({ partenaire: false }));
  await mod.synchroniser(10, 2);
  const l = db.brut.prepare('SELECT * FROM initiative_partenaires').get();
  assert.ok(l, 'la ligne manuelle reste');
  assert.equal(l.date_fin, null);
});

test('P6 alertes d\'échéance : J-30, J-7, jour J, lendemain — une seule fois chacune, et un nouveau cycle après prolongation', async () => {
  const db = basePetite();
  const notifs = [];
  const mod = P.creer({ db, creerNotif: (...a) => notifs.push(a), envoyerEmail: null, journalInit: null });
  db.brut.prepare("INSERT INTO initiative_membres (initiative_id,user_id,statut,partenaire,partenariat_debut,partenariat_fin) VALUES (10,2,'accepte',1,'2026-01-01','2026-12-31')").run();
  assert.equal(await mod.relances('2026-11-30'), 0, 'pas un jour d\'alerte (J-31)');
  assert.equal(await mod.relances('2026-12-01'), 1, 'J-30');
  assert.equal(await mod.relances('2026-12-01'), 0, 'déjà prévenu ce jour-là : pas de doublon');
  assert.equal(await mod.relances('2026-12-24'), 1, 'J-7');
  assert.equal(await mod.relances('2026-12-31'), 1, 'jour J');
  assert.equal(await mod.relances('2027-01-01'), 1, 'lendemain');
  assert.equal(notifs.length, 4);
  assert.equal(notifs[0][0], 1, 'le responsable est prévenu, pas le partenaire');
  assert.equal(notifs[0][1], 'partenariat_relance');
  assert.match(notifs[0][3], /dans 30 jours \(le 31\/12\/2026\)/);
  assert.match(notifs[3][3], /n'apparaît plus sur votre profil public/);
  /* Prolongation : nouvelle date de fin = nouveau cycle d'alertes. */
  db.brut.prepare("UPDATE initiative_membres SET partenariat_fin='2027-12-31'").run();
  assert.equal(await mod.relances('2027-12-01'), 1, 'J-30 du nouveau cycle');
});

test('P7 les délais choisis par l\'association pour ses adhésions s\'appliquent aussi aux partenariats', async () => {
  const db = basePetite();
  const mod = P.creer({ db, creerNotif() {}, envoyerEmail: null, journalInit: null });
  db.brut.prepare("UPDATE initiatives SET adhesion_relances_jours='[15]'").run();
  db.brut.prepare("INSERT INTO initiative_membres (initiative_id,user_id,statut,partenaire,partenariat_fin) VALUES (10,2,'accepte',1,'2026-12-31')").run();
  assert.equal(await mod.relances('2026-12-01'), 0, 'J-30 n\'est plus un délai choisi');
  assert.equal(await mod.relances('2026-12-16'), 1, 'J-15 l\'est');
});

test('P8 sans date de fin, ou invité non accepté : aucune alerte', async () => {
  const db = basePetite();
  const mod = P.creer({ db, creerNotif() {}, envoyerEmail: null, journalInit: null });
  db.brut.prepare("INSERT INTO initiative_membres (initiative_id,user_id,statut,partenaire,partenariat_fin) VALUES (10,2,'accepte',1,NULL)").run();
  assert.equal(await mod.relances('2026-12-31'), 0);
  db.brut.prepare("UPDATE initiative_membres SET statut='en_attente', partenariat_fin='2026-12-31'").run();
  assert.equal(await mod.relances('2026-12-31'), 0);
});

/* ── Branchement dans le serveur et les écrans ── */
const lire = (...p) => fs.readFileSync(path.join(__dirname, '..', ...p), 'utf8');
const idx = lire('server', 'index.js'), db = lire('server', 'db.js'), pg = lire('server', 'pg-init.js');
const dash = lire('dashboard-initiative.html'), gda = lire('gestion-adherents.html'), profil = lire('initiative-app.html');

test('P9 les colonnes existent en SQLite ET en Postgres', () => {
  ['partenaire', 'partenariat_debut', 'partenariat_fin'].forEach((c) => {
    assert.ok(db.includes(`'${c}'`) || db.includes(`"${c}"`) || new RegExp(`initiative_membres[^\\n]*${c}`).test(db), 'SQLite : ' + c);
    assert.ok(new RegExp(`initiative_membres[^\\n]*${c}`).test(pg), 'Postgres : ' + c);
  });
  assert.match(db, /CREATE TABLE IF NOT EXISTS partenariat_relances/);
});

test('P10 la liste des membres est fermée au public, le cron envoie aussi les alertes de partenariat, le profil public filtre sur la date de fin', () => {
  const liste = idx.slice(idx.indexOf('route("GET", "/api/initiatives/:id/membres"'), idx.indexOf('route("POST", "/api/initiatives/:id/demande-affiliation"'));
  assert.match(liste, /Connexion requise/);
  assert.match(liste, /Réservé au responsable/);
  assert.match(idx, /partenariatsRelances = await Partenariats\.relances\(\)/);
  assert.match(idx, /partenariats_relances: partenariatsRelances/);
  assert.match(idx, /date_fin IS NULL OR date_fin = '' OR date_fin >= date\('now'\)/);
});

test('P11 l\'invitation propose la case partenaire + durée ; la gestion des membres a son onglet et sa bande ; le profil public a sa bande récap', () => {
  assert.match(dash, /aff-part-check/);
  assert.match(dash, /aff-part-select/);
  assert.match(gda, /data-onglet="partenaires"/);
  assert.match(gda, /id="gda-bande-part"/);
  assert.match(gda, /function ouvrirPartenariat/);
  assert.match(profil, /init-partenaires-bande/);
  assert.match(profil, /Partenaire de/);
});

/* ── Version téléphone (2026-12-10) ── */
const mCot = lire('assets/m-mod-cotisations.js'), mProfil = lire('assets/m-mod-profil.js'), mHtml = lire('m.html');

test('P12 version téléphone : écran « Partenaires » dans Cotisations et adhésions (même route que le site), profil public avec bande récap et « Partenaire de… »', () => {
  // Gestion : route, liste des membres, écriture du partenariat, alertes visibles sur le tableau de bord
  assert.match(mCot, /#\/cotisations\/partenaires/);
  assert.match(mCot, /b === 'partenaires'\) return partenaires\(t\)/);
  assert.match(mCot, /\/membres`/);
  assert.match(mCot, /\/membres\/\$\{userId\}\/partenariat/);
  assert.match(mCot, /function feuillePartenariat/);
  assert.match(mCot, /indetermine = true/, 'la durée « sans limite » est envoyée comme sur le site');
  assert.match(mCot, /resumePartenaires/, 'le tableau de bord affiche le nombre de partenaires et les alertes');
  // Profil public : mêmes données que le site
  assert.match(mProfil, /sous\('\/partenaire-de'\)/);
  assert.match(mProfil, /function partenairesHtml/);
  assert.match(mProfil, /pf-pbande/);
  assert.match(mProfil, /Partenaire de/);
  assert.match(mProfil, /Depuis /);
  // Les fichiers modifiés sont rechargés (numéro de version) et les règles de durée sont celles du serveur
  assert.match(mHtml, /m-mod-cotisations\.js\?v=20261210a/);
  assert.match(mHtml, /m-mod-profil\.js\?v=20261210a/);
  assert.equal(P.ajouterMois('2026-01-31', 1), '2026-02-28');
  assert.match(mCot, /function ajouterMoisIso/);
});
