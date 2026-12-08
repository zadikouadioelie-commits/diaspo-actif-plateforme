/* ===========================================================
   tests/ledger-historique.test.js — reprise de l'historique des paiements dans wallet_ledger (2026-12-06)
   Base SQLite EN MÉMOIRE : aucune donnée réelle touchée.
   Lancer : node --test tests/ledger-historique.test.js
   =========================================================== */
const test = require('node:test');
const assert = require('node:assert/strict');
const { DatabaseSync } = require('node:sqlite');
const { rattraperHistorique, CLE_MARQUEUR } = require('../server/ledger-historique');

function baseDeTest() {
  const raw = new DatabaseSync(':memory:');
  raw.exec(`
    CREATE TABLE users (id INTEGER PRIMARY KEY, nom TEXT, prenom TEXT, email TEXT);
    CREATE TABLE parametres_plateforme (cle TEXT PRIMARY KEY, valeur TEXT, type TEXT, description TEXT);
    CREATE TABLE initiatives (id INTEGER PRIMARY KEY, nom TEXT, owner_user_id INTEGER);
    CREATE TABLE formations (id INTEGER PRIMARY KEY, titre TEXT, owner_user_id INTEGER);
    CREATE TABLE accred_definitions (id INTEGER PRIMARY KEY, label TEXT);
    CREATE TABLE transactions (id INTEGER PRIMARY KEY, user_id INTEGER, montant REAL, type TEXT, statut TEXT,
      description TEXT, notes TEXT, date_transaction TEXT);
    CREATE TABLE adhesion_membres (id INTEGER PRIMARY KEY, initiative_id INTEGER, linked_user_id INTEGER, nom TEXT, prenom TEXT, email TEXT);
    CREATE TABLE adhesion_formules (id INTEGER PRIMARY KEY, nom TEXT);
    CREATE TABLE adhesion_paiements (id INTEGER PRIMARY KEY, membre_id INTEGER, formule_id INTEGER, initiative_id INTEGER,
      montant REAL, devise TEXT, statut TEXT, numero_recu TEXT, date_paiement TEXT, created_at TEXT);
    CREATE TABLE formation_commandes (id INTEGER PRIMARY KEY, user_id INTEGER, formation_id INTEGER, montant REAL, devise TEXT,
      statut TEXT, created_at TEXT, paye_le TEXT, commission REAL, net_formateur REAL);
    CREATE TABLE accred_paiements (id INTEGER PRIMARY KEY, user_id INTEGER, accred_id INTEGER, montant REAL, devise TEXT,
      statut TEXT, created_at TEXT, updated_at TEXT);
    CREATE TABLE kofi_commandes (id INTEGER PRIMARY KEY, user_id INTEGER, montant REAL, statut TEXT, created_at TEXT, paye_le TEXT);
    CREATE TABLE wallet_ledger (
      id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER, module TEXT NOT NULL, source_id INTEGER, source_label TEXT,
      payeur_user_id INTEGER, payeur_nom TEXT, payeur_email TEXT, montant_brut REAL NOT NULL, commission REAL DEFAULT 0,
      frais_prestataire REAL DEFAULT 0, montant_net REAL NOT NULL, devise TEXT DEFAULT 'EUR',
      statut TEXT DEFAULT 'valide' CHECK(statut IN ('en_attente','valide','rembourse','annule','echoue')),
      numero_recu TEXT, created_at TEXT DEFAULT (datetime('now')));

    INSERT INTO users VALUES (1,'Kouadio','Elie','elie@test.fr'),(2,'Traore','Awa','awa@test.fr'),(3,'Asso','Boss','boss@test.fr');
    INSERT INTO initiatives VALUES (10,'Asso Test',3);
    INSERT INTO formations VALUES (20,'Formation Test',3);
    INSERT INTO accred_definitions VALUES (30,'Premium Pro');

    INSERT INTO transactions VALUES
      (1,1,50,'commande_boutique','reussi','Commande boutique 12',NULL,'2026-10-01 10:00:00'),
      (2,2,104,'billet_evenement','echoue','Billet gala',NULL,'2026-10-02 11:00:00'),
      (3,2,20,'inscription_evenement','en_attente','Panier non finalisé',NULL,'2026-10-03 12:00:00');
    INSERT INTO adhesion_membres VALUES (40,10,2,'Traore','Awa','awa@test.fr');
    INSERT INTO adhesion_formules VALUES (50,'Cotisation annuelle');
    INSERT INTO adhesion_paiements VALUES
      (1,40,50,10,25,'EUR','paye','REC-10-1','2026-10-05 09:00:00','2026-10-05 08:50:00'),
      (2,40,50,10,25,'EUR','en_attente',NULL,NULL,'2026-10-06 08:50:00');
    INSERT INTO formation_commandes VALUES
      (1,1,20,100,'EUR','payee','2026-10-07 10:00:00','2026-10-07 10:05:00',5,95),
      (2,1,20,100,'EUR','expiree','2026-10-08 10:00:00',NULL,NULL,NULL),
      (3,1,20,100,'EUR','en_attente','2026-10-09 10:00:00',NULL,NULL,NULL);
    INSERT INTO accred_paiements VALUES (1,1,30,9.99,'EUR','paye','2026-10-10 10:00:00','2026-10-10 10:02:00');
    INSERT INTO kofi_commandes VALUES (1,2,5,'payee','2026-10-11 10:00:00','2026-10-11 10:03:00');
  `);
  // Même interface que server/db.js : prepare().get/all/run
  return { raw, prepare: (sql) => raw.prepare(sql) };
}

test('reprend chaque circuit (succès + échecs), ignore les paniers en attente', async () => {
  const db = baseDeTest();
  const r = await rattraperHistorique(db);
  assert.equal(r.erreur, undefined);
  assert.deepEqual(r.importes, { transactions: 2, adhesion: 1, formation_commande: 2, accreditation: 1, kofi: 1 });
  const lignes = db.raw.prepare('SELECT * FROM wallet_ledger ORDER BY id').all();
  assert.equal(lignes.length, 7);
  assert.equal(lignes.filter(l => l.statut === 'echoue').length, 2);
});

test('identité de l\'acheteur, vendeur, libellé, commission et dates d\'origine conservés', async () => {
  const db = baseDeTest();
  await rattraperHistorique(db);
  const get = (module, sourceId) => db.raw.prepare('SELECT * FROM wallet_ledger WHERE module=? AND source_id IS ?').get(module, sourceId);
  const boutique = db.raw.prepare("SELECT * FROM wallet_ledger WHERE module='boutique'").get();
  assert.equal(boutique.payeur_nom, 'Elie Kouadio');
  assert.equal(boutique.payeur_email, 'elie@test.fr');
  assert.equal(boutique.source_label, 'Commande boutique 12');
  assert.equal(boutique.created_at, '2026-10-01 10:00:00');
  assert.equal(boutique.statut, 'valide');
  const billet = db.raw.prepare("SELECT * FROM wallet_ledger WHERE module='billetterie'").get();
  assert.equal(billet.statut, 'echoue');
  assert.equal(billet.montant_brut, 104);
  const adh = get('adhesion', 1);
  assert.equal(adh.user_id, 3);                                 // vendeur = propriétaire de l'initiative
  assert.equal(adh.payeur_nom, 'Awa Traore');
  assert.equal(adh.numero_recu, 'REC-10-1');                    // le reçu déjà émis est conservé
  assert.equal(adh.source_label, 'Cotisation annuelle — Asso Test');
  const form = get('formation_commande', 1);
  assert.equal(form.user_id, 3);
  assert.equal(form.commission, 5);
  assert.equal(form.montant_net, 95);
  assert.equal(form.created_at, '2026-10-07 10:05:00');
  assert.equal(get('formation_commande', 2).statut, 'echoue');
  const accred = get('accreditation', 1);
  assert.equal(accred.user_id, null);                           // revenu 100 % plateforme
  assert.equal(accred.source_label, 'Premium Pro');
  assert.equal(get('kofi', 1).payeur_email, 'awa@test.fr');
});

test('idempotent : un second passage (même forcé) n\'ajoute aucun doublon', async () => {
  const db = baseDeTest();
  await rattraperHistorique(db);
  const second = await rattraperHistorique(db);
  assert.equal(second.deja, true);
  const forcé = await rattraperHistorique(db, { force: true });
  assert.equal(forcé.total, 0);
  assert.equal(db.raw.prepare('SELECT COUNT(*) n FROM wallet_ledger').get().n, 7);
  assert.ok(db.raw.prepare('SELECT valeur FROM parametres_plateforme WHERE cle=?').get(CLE_MARQUEUR));
});

test('aucun doublon avec une ligne vivante déjà écrite par le registre (même module + source_id)', async () => {
  const db = baseDeTest();
  db.raw.exec(`INSERT INTO wallet_ledger (user_id,module,source_id,source_label,montant_brut,montant_net,statut,numero_recu,created_at)
               VALUES (3,'kofi',1,'Koffi',5,5,'valide','LEDG-1','2030-01-01 00:00:00')`);
  await rattraperHistorique(db);
  assert.equal(db.raw.prepare("SELECT COUNT(*) n FROM wallet_ledger WHERE module='kofi'").get().n, 1);
});

test('coupure : ce qui date d\'après la première ligne vivante n\'est pas repris', async () => {
  const db = baseDeTest();
  db.raw.exec(`INSERT INTO wallet_ledger (user_id,module,source_id,source_label,montant_brut,montant_net,statut,numero_recu,created_at)
               VALUES (3,'cagnotte',99,'Cagnotte',10,10,'valide','LEDG-1','2026-10-06 00:00:00')`);
  await rattraperHistorique(db);
  const modules = db.raw.prepare("SELECT module FROM wallet_ledger WHERE numero_recu LIKE 'HIST-%' OR module IN ('adhesion','formation_commande','accreditation','kofi')").all().map(x => x.module);
  assert.ok(modules.includes('boutique'));            // 10-01 < coupure
  assert.ok(!modules.includes('formation_commande')); // 10-07 >= coupure
  assert.ok(!modules.includes('kofi'));               // 10-11 >= coupure
});

test('ne plante jamais : une table absente renvoie une erreur journalisée sans exception', async () => {
  const raw = new DatabaseSync(':memory:');
  const r = await rattraperHistorique({ raw, prepare: (s) => raw.prepare(s) });
  assert.ok(r.erreur);
});
