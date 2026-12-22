/* ===========================================================
   tests/ventes-transactions-enrichi.test.js — onglet « Ventes & Transactions » de l'administrateur (2026-12-20)
   Vérifie la structure : route enrichie (filtres, totaux par devise, récapitulatifs), export CSV protégé,
   reçu ouvert à l'administrateur, écran branché (cartes, filtres, colonnes, export) et handlers exposés sur window
   (le code de l'écran est dans une fonction : sans window.*, les boutons ne répondent pas).
   Lancer : node --test tests/ventes-transactions-enrichi.test.js
   =========================================================== */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const racine = path.join(__dirname, '..');
const lire = f => fs.readFileSync(path.join(racine, f), 'utf8').replace(/\r\n/g, '\n');

test('la route /api/admin/transactions : admin seulement, filtres, totaux par devise, récapitulatifs', () => {
  const src = lire('server/index.js');
  const a = src.indexOf('route("GET", "/api/admin/transactions", async');
  assert.ok(a > 0);
  const bloc = src.slice(a, src.indexOf('route("GET", "/api/admin/transactions/export"', a));
  assert.match(bloc, /user\.role !== "administrateur"/);
  for (const cle of ['par_devise', 'par_module', 'par_mois', 'modules', 'devises', 'lien_recu', 'vendeur_nom', 'commission', 'montant_net', 'moyen_paiement']) {
    assert.ok(bloc.includes(cle), 'clé absente : ' + cle);
  }
  assert.match(bloc, /GROUP BY wl\.devise/);
});

test('aucun alias « type » ou « mois » dans un GROUP BY / ORDER BY du registre (anciennes colonnes de la base de production)', () => {
  const src = lire('server/index.js');
  const a = src.indexOf('const TX_STATUTS =');
  const bloc = src.slice(a, src.indexOf('/* ===== RÉTENTION ===== */', a));
  assert.doesNotMatch(bloc, /(GROUP BY|ORDER BY)[^"]*\b(type|mois)\b/i);
  assert.doesNotMatch(bloc, /\bAS (type|mois)\b/i);
});

test('le filtre construit des conditions paramétrées (jamais de texte collé dans le SQL)', () => {
  const src = lire('server/index.js');
  const m = /function txFiltreLedger\(query[\s\S]*?\n\}\n/.exec(src);
  const st = /const TX_STATUTS = [^\n]*\n/.exec(src);
  assert.ok(m && st);
  const f = new Function(st[0] + m[0] + '; return txFiltreLedger;')();
  const r = f({ annee: '2026', mois: '12', module: "x'; DROP TABLE users;--", statut: 'valide', devise: 'eur', q: 'Jean' });
  assert.doesNotMatch(r.cond, /DROP|--|;/);
  assert.equal(r.p[0], '2026'); assert.equal(r.p[1], '12'); assert.equal(r.p[2], "x'; DROP TABLE users;--");
  assert.equal(r.p[3], 'valide'); assert.equal(r.p[4], 'EUR');
  assert.equal(r.p.length, 5 + 6);
  assert.equal(f({ statut: 'nimporte' }).cond, '');
  assert.doesNotMatch(f({ mois: '12' }, { sansMois: true }).cond, /%m/);
});

test('export CSV : administrateur seulement, BOM, séparateur « ; », cellules neutralisées', () => {
  const src = lire('server/index.js');
  const a = src.indexOf('route("GET", "/api/admin/transactions/export"');
  assert.ok(a > 0);
  const bloc = src.slice(a, src.indexOf('/* ===== RÉTENTION ===== */', a));
  assert.match(bloc, /user\.role !== "administrateur"/);
  assert.match(bloc, /\\uFEFF/);
  assert.match(bloc, /join\(';'\)/);
  assert.match(bloc, /LIMIT 20000/);
  assert.match(bloc, /"'" \+ s/);
});

test('le reçu du registre est ouvert à l\'administrateur, jamais à un tiers', () => {
  const src = lire('server/ledger.js');
  assert.match(src, /const estAdmin = user\.role === 'administrateur'/);
  assert.match(src, /!estAcheteur && !estVendeur && !estAdmin/);
});

test('l\'écran : cartes, filtres, colonnes, export, et handlers exposés sur window', () => {
  const html = lire('dashboard-administrateur.html');
  const a = html.indexOf('<section id="section-ventes"');
  const sec = html.slice(a, html.indexOf('<!-- BILLETTERIE ADMIN -->', a));
  for (const id of ['tx-cartes', 'tx-recherche', 'tx-filtre-annee', 'tx-filtre-mois', 'tx-filtre-module', 'tx-filtre-statut', 'tx-filtre-devise', 'tx-recap-module', 'tx-recap-mois', 'tx-table']) {
    assert.ok(sec.includes('id="' + id + '"'), 'id absent : ' + id);
  }
  for (const col of ['Vendeur', 'Commission', 'Net vendeur', 'Devise', 'Moyen', 'Reçu']) assert.ok(sec.includes('>' + col + '<'), 'colonne absente : ' + col);
  assert.match(sec, /Exporter en CSV/);
  assert.match(html, /Object\.assign\(window, \{ txFiltrer, txRecherche, txReset, txPage, txExport \}\)/);
  for (const h of ['txFiltrer()', 'txRecherche()', 'txReset()', 'txExport()', 'txPage(-1)', 'txPage(1)']) assert.ok(sec.includes(h), 'handler absent : ' + h);
});
