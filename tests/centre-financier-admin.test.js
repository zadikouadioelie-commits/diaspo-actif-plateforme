/* ===========================================================
   tests/centre-financier-admin.test.js — Centre Financier administrateur + Observatoire économique (2026-12-20)
   ===========================================================
   Demande : « il n'y a pas de module Centre Financier pour le compte administrateur » (pour récupérer les
   commissions) et « l'Observatoire économique affirme qu'il n'y a eu aucune transaction alors qu'il y en a eu ».
   Cause de l'observatoire : il lisait seulement `transactions` et `commandes_vitrine`, alors que tous les paiements
   sont enregistrés dans le registre universel `wallet_ledger`.
   Points vérifiés :
   1. observatoire : les paiements du registre sont comptés (brut, commissions, par module), ceux échoués/remboursés non
   2. observatoire : la période (aujourd'hui / ce mois / cette année) filtre vraiment
   3. Centre Financier : totaux, commission par module, remboursés/échecs, 12 mois, filtre année/mois
   4. aucune identité d'acheteur dans les réponses (données agrégées)
   5. routes réservées à l'administrateur (401 sans session, 403 pour un utilisateur)
   6. l'écran administrateur est branché (menu, section, fonction, route de retrait existante réutilisée)
   Intégration : vrai serveur + copie isolée de la base de dev. Lancer : node --test tests/centre-financier-admin.test.js
   =========================================================== */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const CF = require('../server/centre-financier-admin');
const FF = require('../server/formation-finances');
const H = require('./_formation-harness');

/* ── Partie pure ── */
test('1. libellés de modules : français, avec repli pour un module inconnu', () => {
  assert.equal(CF.libelleModule('billetterie').nom, 'Billetterie');
  assert.equal(CF.libelleModule('formation_inscription').nom, 'Formations');
  assert.equal(CF.libelleModule('truc_inconnu').nom, 'truc_inconnu');
  assert.ok(CF.libelleModule(null).nom);
});

test('1b. conditions de période : une seule règle par période, rien pour « depuis la création »', () => {
  assert.equal(CF.conditionPeriode('all'), '');
  assert.equal(CF.conditionPeriode('inconnue'), '');
  assert.match(CF.conditionPeriode('year'), /%Y/);
  assert.match(CF.conditionPeriode('month'), /%Y-%m/);
  assert.match(CF.conditionPeriode('day'), /date\('now'\)/);
});

/* ── Intégration ── */
let env, rnd, adminJar, userJar;
const sql = (q, ...p) => { const d = new H.DatabaseSync(env.dbPath); try { return d.prepare(q).run(...p); } finally { d.close(); } };
const lire = (q, ...p) => { const d = new H.DatabaseSync(env.dbPath); try { return d.prepare(q).all(...p); } finally { d.close(); } };

function ligne(module, brut, commission, statut, ageJours) {
  sql(`INSERT INTO wallet_ledger (module, source_label, payeur_nom, payeur_email, montant_brut, commission, montant_net, statut, numero_recu, created_at)
       VALUES (?, 'Achat test', 'Secret Acheteur', 'secret-acheteur@example.com', ?, ?, ?, ?, ?, datetime('now', ?))`,
    module, brut, commission, brut - commission, statut, 'T-' + rnd + '-' + Math.random().toString(36).slice(2, 8), `-${ageJours} days`);
}

test.before(async () => {
  rnd = Math.random().toString(36).slice(2, 9);
  env = await H.demarrer('centre-financier-admin');
  adminJar = H.cookieJar(); userJar = H.cookieJar();
  await H.creerFormateur(env, adminJar, rnd, 'AdminCF');          // devient administrateur dans la copie isolée
  await H.creerApprenant(env, userJar, rnd, 'UserCF');
  // On part d'un registre vide pour des chiffres exacts, puis on y met des paiements connus.
  sql('DELETE FROM wallet_ledger');
  ligne('billetterie', 100, 4, 'valide', 0);            // aujourd'hui
  ligne('billetterie', 50, 2, 'valide', 40);            // il y a 40 jours
  ligne('boutique', 30, 1.2, 'valide', 2);              // récent
  ligne('formation_inscription', 200, 20, 'valide', 400); // il y a plus d'un an
  ligne('boutique', 80, 3.2, 'rembourse', 1);           // remboursé : jamais compté comme encaissé
  ligne('cagnotte', 10, 0.4, 'echoue', 1);              // échoué : jamais compté
});
test.after(() => { if (env) env.stop(); });

test('2. observatoire : les paiements du registre sont comptés, pas les échoués ni les remboursés', async () => {
  const r = await env.call(adminJar, 'GET', '/api/admin/observatoire-eco?periode=all');
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(r.data.global.totalTx, 4, 'quatre paiements validés');
  assert.equal(r.data.global.totalVal, 380);
  assert.equal(r.data.global.commissions, 27.2);
  assert.equal(r.data.global.valMoy, 95);
  const noms = r.data.categories.map((c) => c.module);
  assert.deepEqual(noms.sort(), ['billetterie', 'boutique', 'formation_inscription']);
  const bil = r.data.categories.find((c) => c.module === 'billetterie');
  assert.equal(bil.ventes, 2); assert.equal(bil.ca, 150); assert.equal(bil.nom, 'Billetterie');
  assert.ok(r.data.categories[0].ca >= r.data.categories[1].ca, 'triées par chiffre d\'affaires');
});

test('3. observatoire : la période filtre vraiment', async () => {
  const get = async (p) => (await env.call(adminJar, 'GET', '/api/admin/observatoire-eco?periode=' + p)).data.global;
  assert.equal((await get('day')).totalTx, 1, 'aujourd\'hui : un paiement');
  const mois = await get('month'); assert.ok(mois.totalTx >= 1 && mois.totalTx <= 3);
  const an = await get('year'); assert.ok(an.totalTx >= mois.totalTx && an.totalTx <= 4);
  const tout = await get('all'); assert.ok(tout.totalTx >= an.totalTx);
  const g = (await env.call(adminJar, 'GET', '/api/admin/observatoire-eco?periode=all')).data.global;
  assert.equal(g.txJour, 1); assert.equal(g.txMois, 2, '30 derniers jours : aujourd\'hui + il y a 2 jours'); assert.equal(g.txAn, 3);
  assert.equal((await get('n-importe-quoi')).periode, 'all', 'une période inconnue retombe sur « depuis la création »');
});

test('4. Centre Financier : totaux, commission par module, remboursés, échecs, 12 mois', async () => {
  const r = await env.call(adminJar, 'GET', '/api/admin/centre-financier');
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.deepEqual(r.data.totaux, { nb: 4, brut: 380, commission: 27.2, net: 352.8 });
  assert.equal(r.data.rembourses.nb, 1); assert.equal(r.data.rembourses.brut, 80);
  assert.equal(r.data.echecs, 1);
  const f = r.data.par_module.find((m) => m.module === 'formation_inscription');
  assert.equal(f.commission, 20); assert.equal(f.nom, 'Formations');
  assert.equal(r.data.par_module[0].module, 'formation_inscription', 'la plus grosse commission d\'abord');
  assert.ok(r.data.par_mois.length >= 1 && r.data.par_mois.every((m) => /^\d{4}-\d{2}$/.test(m.mois)));
  const sommeMois = r.data.par_mois.reduce((s, m) => s + m.commission, 0);
  assert.ok(Math.abs(sommeMois - 7.2) < 1e-9, 'les 12 mois ne comptent pas le paiement vieux de plus d\'un an (4 + 2 + 1,2 = 7,2)');
});

test('5. Centre Financier : filtre année / mois', async () => {
  const an = new Date().getFullYear();
  const r = await env.call(adminJar, 'GET', `/api/admin/centre-financier?annee=${an - 5}`);
  assert.equal(r.status, 200);
  assert.equal(r.data.totaux.nb, 0, 'aucune ligne cinq ans avant');
  assert.deepEqual(r.data.par_module, []);
  const bon = await env.call(adminJar, 'GET', `/api/admin/centre-financier?annee=${an}`);
  assert.ok(bon.data.totaux.nb >= 1);
  const inj = await env.call(adminJar, 'GET', "/api/admin/centre-financier?annee=2026'%20OR%201=1--&mois=x");
  assert.equal(inj.status, 200, 'une valeur piégée est ignorée, sans erreur');
});

test('6. aucune identité d\'acheteur dans les réponses (agrégats uniquement)', async () => {
  for (const u of ['/api/admin/observatoire-eco', '/api/admin/centre-financier']) {
    const t = JSON.stringify((await env.call(adminJar, 'GET', u)).data);
    for (const interdit of ['Secret Acheteur', 'secret-acheteur', 'payeur_email', 'payeur_nom', 'numero_recu']) assert.ok(!t.includes(interdit), `${u} ne contient pas « ${interdit} »`);
  }
});

test('7. routes réservées à l\'administrateur', async () => {
  for (const u of ['/api/admin/observatoire-eco', '/api/admin/centre-financier']) {
    assert.equal((await env.call(null, 'GET', u)).status, 403, u + ' sans session');
    assert.equal((await env.call(userJar, 'GET', u)).status, 403, u + ' utilisateur');
  }
});

test('8. l\'écran administrateur est branché', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'dashboard-administrateur.html'), 'utf8');
  assert.match(html, /data-section="centre-financier"[^>]*>🏦 Centre Financier/);
  assert.match(html, /id="section-centre-financier"/);
  assert.match(html, /'centre-financier':\s*\(\)\s*=>\s*loadCentreFinancierAdmin\(\)/);
  assert.match(html, /async function loadCentreFinancierAdmin\(/);
  assert.match(html, /api\('GET', '\/admin\/centre-financier\?'/);
  assert.match(html, /api\('POST', '\/admin\/wallet\/withdraw'/, 'le retrait réutilise la route existante, avec confirmation');
  assert.match(html, /confirm\('Confirmer le retrait/);
  // gros chiffres de commission bien visibles (demande du 2026-12-20)
  assert.match(html, /id="cfa-gros"/);
  assert.match(html, /Commission totale perçue/);
  assert.match(html, /Retirable maintenant/);
  assert.match(html, /id="oeg-commissions"/, 'l\'observatoire affiche aussi la commission totale');
  assert.match(html, /getElementById\('oeg-commissions'\)\.textContent/);
  const idx = fs.readFileSync(path.join(__dirname, '..', 'server', 'index.js'), 'utf8');
  assert.ok(!/FROM transactions WHERE statut IN \$\{stReussi\}/.test(idx), 'l\'observatoire ne lit plus l\'ancienne table transactions');
  assert.match(idx, /"\/api\/admin\/observatoire-eco"[\s\S]{0,900}centre-financier-admin/);
});

/* ── Commission à 0 € malgré des paiements (2026-12-20) ──
   Cause : les paiements de formation entraient au registre sans commission (inscription) ou pas du tout
   en direct (commande lot A), et les revenus 100 % plateforme (abonnements Premium, Koffi) n'ont pas de
   « commission » à afficher. Corrections : commission réelle écrite, revenus directs + gain total affichés,
   rattrapage des anciennes lignes (sans toucher aux soldes ni aux retraits). */
function ligneVendeur(module, userId, brut, commission, sourceId) {
  sql(`INSERT INTO wallet_ledger (user_id, module, source_id, source_label, montant_brut, commission, montant_net, statut, numero_recu)
       VALUES (?, ?, ?, 'Vente test', ?, ?, ?, 'valide', ?)`,
    userId, module, sourceId || null, brut, commission, brut - commission, 'V-' + rnd + '-' + Math.random().toString(36).slice(2, 8));
}

test('9. revenus directs (sans vendeur) et gain total sont affichés à part de la commission', async () => {
  sql('DELETE FROM wallet_ledger');
  const vendeur = lire('SELECT id FROM users ORDER BY id LIMIT 1')[0].id;
  ligneVendeur('boutique', vendeur, 10, 0.4);                    // vente d'une initiative : commission 0,40
  sql(`INSERT INTO wallet_ledger (module, source_label, montant_brut, commission, montant_net, statut, numero_recu)
       VALUES ('accreditation', 'Abonnement Premium', 20, 0, 20, 'valide', ?)`, 'A-' + rnd);   // revenu direct : aucun vendeur
  const cf = await env.call(adminJar, 'GET', '/api/admin/centre-financier');
  assert.equal(cf.data.totaux.commission, 0.4);
  assert.deepEqual(cf.data.directs, { nb: 1, montant: 20 });
  assert.equal(cf.data.gain_total, 20.4, 'gain total = commission + revenus directs');
  const acc = cf.data.par_module.find((m) => m.module === 'accreditation');
  assert.equal(acc.direct, 20, 'le module est signalé comme revenu direct');
  const ob = await env.call(adminJar, 'GET', '/api/admin/observatoire-eco?periode=all');
  assert.equal(ob.data.global.revenusDirects, 20);
  assert.equal(ob.data.global.gainTotal, 20.4);
});

test('10. rattrapage : aperçu sans écriture, application, puis idempotent — soldes et retraits intacts', async () => {
  sql('DELETE FROM wallet_ledger');
  const vendeur = lire('SELECT id FROM users ORDER BY id LIMIT 1')[0].id;
  ligneVendeur('formation_inscription', vendeur, 100, 0, 11);    // commission oubliée (cas Move to Learn)
  ligneVendeur('formation_commande', vendeur, 50, 0, 12);       // commande lot A, jamais commissionnée
  ligneVendeur('boutique', vendeur, 10, 0.4, 13);               // déjà correcte : ne doit pas bouger
  sql(`INSERT INTO wallet_ledger (module, source_label, montant_brut, commission, montant_net, statut, numero_recu)
       VALUES ('accreditation', 'Abonnement Premium', 20, 0, 20, 'valide', ?)`, 'B-' + rnd);   // revenu direct : jamais « commissionné »
  const soldesAvant = JSON.stringify(lire('SELECT id, wallet_balance FROM users ORDER BY id'));
  const retraitsAvant = lire('SELECT COUNT(*) AS n FROM commission_retraits')[0].n;

  const ap = await env.call(adminJar, 'POST', '/api/admin/centre-financier/rattraper', { appliquer: false });
  assert.equal(ap.status, 200, JSON.stringify(ap.data));
  const c100 = FF.partager(100, FF.COMMISSION_DEFAUT).commission, c50 = FF.partager(50, FF.COMMISSION_DEFAUT).commission;
  assert.deepEqual(ap.data, { appliquer: false, lignes: 2, commission_ajoutee: c100 + c50 }, 'taux par défaut des formations sur 100 et 50');
  assert.equal(lire(`SELECT SUM(commission) AS c FROM wallet_ledger`)[0].c, 0.4, 'l\'aperçu n\'écrit rien');

  const ok = await env.call(adminJar, 'POST', '/api/admin/centre-financier/rattraper', { appliquer: true });
  assert.deepEqual(ok.data, { appliquer: true, lignes: 2, commission_ajoutee: c100 + c50 });
  const fi = lire(`SELECT commission, montant_net FROM wallet_ledger WHERE module='formation_inscription'`)[0];
  assert.deepEqual([fi.commission, fi.montant_net], [c100, 100 - c100]);
  assert.equal(lire(`SELECT commission FROM wallet_ledger WHERE module='boutique'`)[0].commission, 0.4);
  assert.equal(lire(`SELECT commission FROM wallet_ledger WHERE module='accreditation'`)[0].commission, 0);

  const encore = await env.call(adminJar, 'POST', '/api/admin/centre-financier/rattraper', { appliquer: true });
  assert.equal(encore.data.lignes, 0, 'relançable sans doublon');
  assert.equal(JSON.stringify(lire('SELECT id, wallet_balance FROM users ORDER BY id')), soldesAvant, 'aucun solde modifié');
  assert.equal(lire('SELECT COUNT(*) AS n FROM commission_retraits')[0].n, retraitsAvant, 'aucun retrait modifié');
  const cf = await env.call(adminJar, 'GET', '/api/admin/centre-financier');
  assert.equal(cf.data.totaux.commission, Math.round((0.4 + c100 + c50) * 100) / 100, 'la commission totale n\'est plus à 0 pour les formations');
});

test('11. rattrapage réservé à l\'administrateur', async () => {
  assert.equal((await env.call(null, 'POST', '/api/admin/centre-financier/rattraper', {})).status, 403);
  assert.equal((await env.call(userJar, 'POST', '/api/admin/centre-financier/rattraper', {})).status, 403);
});

test('12. les paiements de formation écrivent la vraie commission au registre (code et écran)', () => {
  const idx = fs.readFileSync(path.join(__dirname, '..', 'server', 'index.js'), 'utf8');
  assert.match(idx, /return vente;\s*\}/, 'crediterVenteFormation renvoie la répartition réelle');
  assert.match(idx, /const venteInscForm = await crediterVenteFormation\(f, montant\)/);
  assert.match(idx, /commission: venteInscForm \? venteInscForm\.commission : 0/);
  assert.match(idx, /module: 'formation_commande', sourceId: conf\.commande\.id/, 'la commande lot A entre au registre en direct');
  assert.match(idx, /commission: venteCmdForm \? venteCmdForm\.commission : 0/);
  const html = fs.readFileSync(path.join(__dirname, '..', 'dashboard-administrateur.html'), 'utf8');
  assert.match(html, /Revenus directs/);
  assert.match(html, /Gain total de Diaspo/);
  assert.match(html, /id="oeg-directs"/);
  assert.match(html, /async function cfaRattraper\(/);
  assert.match(html, /confirm\(ap\.lignes/, 'le rattrapage demande une confirmation avec le montant');
});
