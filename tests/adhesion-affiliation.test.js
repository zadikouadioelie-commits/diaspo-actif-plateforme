/* ===========================================================
   tests/adhesion-affiliation.test.js — Membres « par affiliation » (2026-12-19)
   Une affiliation ACCEPTÉE reconnaît automatiquement le compte comme membre de l'association (fiche dans le registre des membres),
   sans paiement sur la plateforme. Deux catégories : « par paiement » et « par affiliation ». Dates de début/fin facultatives.
   Lancer : node --test tests/adhesion-affiliation.test.js
   =========================================================== */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const A = require('../server/adhesion-affiliation');

const RACINE = path.join(__dirname, '..');
const lire = (rel) => fs.readFileSync(path.join(RACINE, rel), 'utf8');

/* Base minimale, même forme que le gestionnaire de base du serveur : prepare(sql).get/all/run. */
function base() {
  const d = new DatabaseSync(':memory:');
  d.exec(`
    CREATE TABLE users (id INTEGER PRIMARY KEY, nom TEXT, prenom TEXT, email TEXT, telephone TEXT, photo_url TEXT);
    CREATE TABLE initiative_membres (id INTEGER PRIMARY KEY AUTOINCREMENT, initiative_id INTEGER, user_id INTEGER, fonction TEXT, statut TEXT,
      formule_id INTEGER, mode_adhesion TEXT, date_debut TEXT, date_fin TEXT, created_at TEXT DEFAULT (datetime('now')), updated_at TEXT,
      UNIQUE(initiative_id, user_id));
    CREATE TABLE adhesion_formules (id INTEGER PRIMARY KEY AUTOINCREMENT, initiative_id INTEGER, nom TEXT, description TEXT, couleur TEXT, icone TEXT,
      type_contribution TEXT, montant_type TEXT, montant_fixe REAL, devise TEXT, modes_paiement_json TEXT, actif INTEGER DEFAULT 1, ordre INTEGER DEFAULT 0, origine TEXT);
    CREATE TABLE adhesion_membres (id INTEGER PRIMARY KEY AUTOINCREMENT, formule_id INTEGER NOT NULL, initiative_id INTEGER NOT NULL, linked_user_id INTEGER,
      nom TEXT NOT NULL, prenom TEXT, email TEXT, telephone TEXT, photo_url TEXT, statut TEXT NOT NULL DEFAULT 'en_attente', date_adhesion TEXT, date_expiration TEXT,
      montant_paye REAL, mode_paiement TEXT, origine TEXT DEFAULT 'paiement', fonction TEXT, updated_at TEXT);
    CREATE TABLE adhesion_audit_log (id INTEGER PRIMARY KEY AUTOINCREMENT, initiative_id INTEGER, membre_id INTEGER, action TEXT, details TEXT);
    INSERT INTO users VALUES (1,'Diallo','Koffi','koffi@example.com','0600000001',NULL),(2,'Traoré','Sali','sali@example.com',NULL,NULL),(3,'Bah','Moussa','moussa@example.com',NULL,NULL);
  `);
  const db = { prepare: (sql) => { const st = d.prepare(sql); return { get: (...a) => st.get(...a), all: (...a) => st.all(...a), run: (...a) => st.run(...a) }; }, brut: d };
  const journalLignes = [];
  const m = A.creer({ db, journaliser: async (ini, mem, action, acteur, details) => { journalLignes.push({ ini, mem, action, details }); db.brut.prepare('INSERT INTO adhesion_audit_log (initiative_id,membre_id,action,details) VALUES (?,?,?,?)').run(ini, mem, action, details); } });
  const affilier = (ini, uid, statut = 'accepte', extra = {}) => d.prepare("INSERT INTO initiative_membres (initiative_id,user_id,fonction,statut,date_debut,date_fin,updated_at) VALUES (?,?,?,?,?,?,datetime('now'))")
    .run(ini, uid, extra.fonction || null, statut, extra.debut || null, extra.fin || null);
  return { d, db, m, affilier, journalLignes };
}

test('A1 les dates sont facultatives ; une date invalide ou une fin avant le début est refusée', () => {
  assert.deepEqual(A.normaliserDates('', ''), { debut: null, fin: null });
  assert.deepEqual(A.normaliserDates(undefined, null), { debut: null, fin: null });
  assert.deepEqual(A.normaliserDates('2026-03-12', ''), { debut: '2026-03-12', fin: null });
  assert.deepEqual(A.normaliserDates('', '2027-01-01'), { debut: null, fin: '2027-01-01' });
  assert.match(A.normaliserDates('12/03/2026', '').erreur, /début/);
  assert.match(A.normaliserDates('', '2026-02-30').erreur, /fin/);
  assert.match(A.normaliserDates('2026-05-01', '2026-04-01').erreur, /après la date de début/);
});

test('A2 affiliation acceptée → fiche « par affiliation » : à jour, 0 € payé, sans échéance, formule technique inactive', async () => {
  const { d, m, affilier } = base();
  affilier(10, 1, 'accepte', { fonction: "Membre d'honneur" });
  const r = await m.membreDepuisAffiliation(10, 1);
  assert.equal(r.cree, true);
  const fiche = d.prepare('SELECT * FROM adhesion_membres WHERE id=?').get(r.membreId);
  assert.equal(fiche.origine, 'affiliation');
  assert.equal(fiche.statut, 'a_jour');
  assert.equal(fiche.montant_paye, 0);
  assert.equal(fiche.mode_paiement, 'affiliation');
  assert.equal(fiche.date_expiration, null, 'sans date de fin = sans échéance');
  assert.equal(fiche.fonction, "Membre d'honneur");
  assert.equal(fiche.nom, 'Diallo'); assert.equal(fiche.email, 'koffi@example.com');
  const f = d.prepare('SELECT * FROM adhesion_formules WHERE id=?').get(fiche.formule_id);
  assert.equal(f.origine, 'affiliation'); assert.equal(f.actif, 0, 'jamais proposée sur la page publique « Adhérer »');
  assert.equal(f.montant_fixe, 0); assert.equal(f.nom, A.NOM_FORMULE);
  const aff = d.prepare('SELECT * FROM initiative_membres WHERE initiative_id=10 AND user_id=1').get();
  assert.equal(aff.mode_adhesion, 'gratuite'); assert.equal(aff.formule_id, f.id);
});

test('A3 une invitation en attente (ou refusée) ne fait personne membre', async () => {
  const { d, m, affilier } = base();
  affilier(10, 1, 'en_attente'); affilier(10, 2, 'refuse');
  assert.equal((await m.membreDepuisAffiliation(10, 1)).cree, false);
  assert.equal((await m.membreDepuisAffiliation(10, 2)).cree, false);
  assert.equal(d.prepare('SELECT COUNT(*) n FROM adhesion_membres').get().n, 0);
});

test('A4 jamais de doublon : un membre qui a déjà une fiche (par paiement) la garde telle quelle', async () => {
  const { d, m, affilier } = base();
  d.exec("INSERT INTO adhesion_formules (id,initiative_id,nom,actif) VALUES (5,10,'Cotisation annuelle',1)");
  d.exec("INSERT INTO adhesion_membres (formule_id,initiative_id,linked_user_id,nom,statut,montant_paye,mode_paiement) VALUES (5,10,1,'Diallo','a_jour',30,'carte')");
  affilier(10, 1);
  const r = await m.membreDepuisAffiliation(10, 1);
  assert.equal(r.cree, false); assert.equal(r.raison, 'fiche_existante');
  assert.equal(d.prepare('SELECT COUNT(*) n FROM adhesion_membres').get().n, 1);
  assert.equal(d.prepare('SELECT origine FROM adhesion_membres').get().origine, 'paiement');
  /* et un second appel pour un compte déjà reconnu par affiliation ne recrée rien */
  affilier(10, 2);
  await m.membreDepuisAffiliation(10, 2); await m.membreDepuisAffiliation(10, 2);
  assert.equal(d.prepare("SELECT COUNT(*) n FROM adhesion_membres WHERE linked_user_id=2").get().n, 1);
});

test('A5 les dates choisies à l\'envoi de l\'affiliation sont reprises dans la fiche ; une seule formule technique par association', async () => {
  const { d, m, affilier } = base();
  affilier(10, 1, 'accepte', { debut: '2026-03-12', fin: '2027-03-11' }); affilier(10, 2); affilier(11, 3);
  const r = await m.membreDepuisAffiliation(10, 1);
  const f1 = d.prepare('SELECT date_adhesion, date_expiration FROM adhesion_membres WHERE id=?').get(r.membreId);
  assert.equal(f1.date_adhesion, '2026-03-12'); assert.equal(f1.date_expiration, '2027-03-11');
  await m.membreDepuisAffiliation(10, 2); await m.membreDepuisAffiliation(11, 3);
  assert.equal(d.prepare("SELECT COUNT(*) n FROM adhesion_formules WHERE initiative_id=10 AND origine='affiliation'").get().n, 1);
  assert.equal(d.prepare("SELECT COUNT(*) n FROM adhesion_formules WHERE initiative_id=11 AND origine='affiliation'").get().n, 1);
  const bad = await m.memoriserDates(10, 2, '2026-05-01', '2026-04-01');
  assert.ok(bad.erreur, 'dates incohérentes refusées avant tout enregistrement');
  const ok = await m.memoriserDates(10, 2, '', '');
  assert.deepEqual([ok.debut, ok.fin], [null, null], 'dates vides acceptées');
});

test('A6 affiliation retirée → fiche suspendue (jamais supprimée) ; de nouveau acceptée → réactivée ; suspension manuelle respectée', async () => {
  const { d, m, affilier } = base();
  affilier(10, 1); const r = await m.membreDepuisAffiliation(10, 1);
  const retrait = await m.retirerMembreAffiliation(10, 1);
  assert.equal(retrait.suspendu, true);
  assert.equal(d.prepare('SELECT statut FROM adhesion_membres WHERE id=?').get(r.membreId).statut, 'suspendu');
  assert.equal(d.prepare('SELECT COUNT(*) n FROM adhesion_membres').get().n, 1, 'historique conservé');
  const re = await m.membreDepuisAffiliation(10, 1);
  assert.equal(re.reactive, true);
  assert.equal(d.prepare('SELECT statut FROM adhesion_membres WHERE id=?').get(r.membreId).statut, 'a_jour');
  /* réactivation avec de nouvelles dates choisies à la nouvelle affiliation : elles remplacent les anciennes */
  await m.retirerMembreAffiliation(10, 1);
  d.exec("UPDATE initiative_membres SET date_debut='2027-01-01', date_fin='2027-12-31' WHERE initiative_id=10 AND user_id=1");
  await m.membreDepuisAffiliation(10, 1);
  const rea = d.prepare('SELECT statut, date_adhesion, date_expiration FROM adhesion_membres WHERE id=?').get(r.membreId);
  assert.deepEqual([rea.statut, rea.date_adhesion, rea.date_expiration], ['a_jour', '2027-01-01', '2027-12-31']);
  /* suspension décidée à la main par l'association : une nouvelle acceptation ne l'annule pas */
  d.exec("UPDATE adhesion_membres SET statut='suspendu'"); d.exec("INSERT INTO adhesion_audit_log (initiative_id,membre_id,action) VALUES (10,1,'suspension')");
  await m.membreDepuisAffiliation(10, 1);
  assert.equal(d.prepare('SELECT statut FROM adhesion_membres').get().statut, 'suspendu');
  /* une fiche par paiement n'est jamais touchée par un retrait d'affiliation */
  d.exec("INSERT INTO adhesion_membres (formule_id,initiative_id,linked_user_id,nom,statut,montant_paye) VALUES (1,10,2,'Traoré','a_jour',30)");
  assert.equal((await m.retirerMembreAffiliation(10, 2)).suspendu, false);
  assert.equal(d.prepare('SELECT statut FROM adhesion_membres WHERE linked_user_id=2').get().statut, 'a_jour');
});

test('A7 depuis la fiche : programmer la fin, « sans échéance », début modifiable ; seulement pour un membre par affiliation', async () => {
  const { d, m, affilier } = base();
  affilier(10, 1); const r = await m.membreDepuisAffiliation(10, 1);
  const prog = await m.reglerDates(r.membreId, { fin: '2027-06-30' });
  assert.equal(prog.ok, true);
  let f = d.prepare('SELECT date_expiration, date_adhesion FROM adhesion_membres WHERE id=?').get(r.membreId);
  assert.equal(f.date_expiration, '2027-06-30');
  assert.equal(d.prepare('SELECT date_fin FROM initiative_membres WHERE user_id=1').get().date_fin, '2027-06-30', 'l\'affiliation suit la fiche');
  assert.ok((await m.reglerDates(r.membreId, { fin: '2020-01-01' })).erreur, 'fin avant le début refusée');
  const sans = await m.reglerDates(r.membreId, { sansEcheance: true });
  assert.equal(sans.fin, null);
  assert.equal(d.prepare('SELECT date_expiration FROM adhesion_membres WHERE id=?').get(r.membreId).date_expiration, null);
  assert.equal(d.prepare('SELECT date_fin FROM initiative_membres WHERE user_id=1').get().date_fin, null);
  d.exec("INSERT INTO adhesion_membres (formule_id,initiative_id,linked_user_id,nom,statut,montant_paye) VALUES (1,10,2,'Traoré','a_jour',30)");
  const id2 = d.prepare('SELECT id FROM adhesion_membres WHERE linked_user_id=2').get().id;
  assert.match((await m.reglerDates(id2, { fin: '2027-01-01' })).erreur, /membre par affiliation/, 'un membre par paiement garde ses règles de paiement');
});

test('A8 rattrapage : comptage à blanc par défaut (rien d\'écrit), puis création, puis rien de plus', async () => {
  const { d, m, affilier } = base();
  affilier(10, 1); affilier(10, 2); affilier(11, 3); affilier(11, 1, 'en_attente');
  d.exec("INSERT INTO adhesion_formules (id,initiative_id,nom,actif) VALUES (5,10,'Cotisation',1)");
  d.exec("INSERT INTO adhesion_membres (formule_id,initiative_id,linked_user_id,nom,statut) VALUES (5,10,2,'Traoré','a_jour')");
  const blanc = await m.rattrapage();
  assert.equal(blanc.dryRun, true); assert.equal(blanc.aTraiter, 2, 'les comptes déjà membres et les invitations en attente sont exclus');
  assert.deepEqual(blanc.parInitiative, { 10: 1, 11: 1 });
  assert.equal(d.prepare('SELECT COUNT(*) n FROM adhesion_membres').get().n, 1, 'à blanc : rien n\'est écrit');
  const reel = await m.rattrapage({ dryRun: false });
  assert.equal(reel.cree, 2); assert.deepEqual(reel.erreurs, []);
  assert.equal(d.prepare("SELECT COUNT(*) n FROM adhesion_membres WHERE origine='affiliation'").get().n, 2);
  assert.equal((await m.rattrapage({ dryRun: false })).cree, 0, 'idempotent');
  const un = await m.rattrapage({ initiativeId: 11 });
  assert.equal(un.aTraiter, 0);
});

test('A9 catégorie affichée : par affiliation ou par paiement (valeur absente = par paiement)', () => {
  assert.equal(A.categorie({ origine: 'affiliation' }), 'affiliation');
  assert.equal(A.categorie({ origine: 'paiement' }), 'paiement');
  assert.equal(A.categorie({}), 'paiement');
});

test('A10 les fichiers de la fonctionnalité sont rangés dans le module « Paiements, adhésions, cotisations »', () => {
  const { moduleDe } = require('../scripts/modules-config');
  for (const f of ['server/adhesion-affiliation.js', 'tests/adhesion-affiliation.test.js']) {
    const m = moduleDe(f);
    assert.ok(m && m.id === '09-paiements-adhesions-cagnottes', f + ' doit être rangé dans le module 09 (rangé dans : ' + (m && m.id) + ')');
  }
});

/* ---------- Câblage (sources) : serveur, migrations, écrans ---------- */
test('A11 serveur : acceptation → fiche, refus/retrait → suspension, dates réglables, relances exclues, rattrapage à blanc réservé à l\'administrateur', () => {
  const idx = lire('server/index.js');
  assert.match(idx, /require\("\.\/adhesion-affiliation"\)/);
  assert.match(idx, /AdhesionAffiliation\.membreDepuisAffiliation\(Number\(params\.id\), Number\(params\.userId\)/, 'acceptation → fiche');
  assert.ok((idx.match(/AdhesionAffiliation\.retirerMembreAffiliation\(/g) || []).length >= 2, 'refus ET retrait (DELETE) suspendent la fiche');
  assert.match(idx, /AdhesionAffiliation\.reglerDates\(Number\(m\.id\)/, 'PUT /adhesion-membres/:id règle les dates');
  assert.match(idx, /COALESCE\(m\.origine,'paiement'\) <> 'affiliation'/, 'pas de relance « renouvelez » aux membres par affiliation');
  const bloc = idx.slice(idx.indexOf('/api/admin/adhesion-affiliation/rattrapage'));
  assert.match(bloc.slice(0, 700), /exigerAdmin/);
  assert.match(bloc.slice(0, 700), /body\.dry_run === false/, 'écriture seulement si dry_run:false explicite');
  /* les deux routes d'invitation lisent les dates facultatives */
  assert.ok((idx.match(/normaliserDates\(body\.adhesion_debut, body\.adhesion_fin\)/g) || []).length >= 3, 'invitation, annuaire, acceptation d\'une demande');
});

test('A12 migrations : colonne « origine » sur les fiches et les formules (SQLite et PostgreSQL)', () => {
  assert.match(lire('server/db.js'), /\["adhesion_membres", "origine TEXT DEFAULT 'paiement'"\]/);
  assert.match(lire('server/db.js'), /\["adhesion_formules", "origine TEXT"\]/);
  assert.match(lire('server/pg-init.js'), /\['adhesion_membres', 'origine', "TEXT DEFAULT 'paiement'"\]/);
  assert.match(lire('server/pg-init.js'), /\['adhesion_formules', 'origine', 'TEXT'\]/);
});

test('A13 écran « Gestion des adhérents » : deux catégories visibles, filtre, fiche avec dates et « Sans échéance »', () => {
  const h = lire('gestion-adherents.html');
  assert.match(h, /Membres par paiement/); assert.match(h, /Membres par affiliation/);
  assert.match(h, /ST\.cat !== 'tous' && m\.categorie !== ST\.cat/, 'filtre par catégorie');
  assert.match(h, /f\.origine === 'affiliation' \? 'affiliation' : 'paiement'/);
  assert.match(h, /id="aff-sans"/); assert.match(h, /data-fiche-act="aff-dates"/);
  assert.match(h, /sans_echeance: sans/, 'enregistrement via PUT /adhesion-membres/:id');
  assert.match(h, /\['categorie', 'Catégorie', true\]/);
});

test('A14 envoi d\'une affiliation : début et fin d\'adhésion facultatifs, rien d\'obligatoire', () => {
  const h = lire('dashboard-initiative.html');
  assert.match(h, /id="aff-invite-debut"/); assert.match(h, /id="aff-invite-fin"/);
  assert.match(h, /adhesion_debut: adhesionDebut \|\| null, adhesion_fin: adhesionFin \|\| null/);
  assert.doesNotMatch(h, /id="aff-invite-debut"[^>]*required/);
});
