/* ===========================================================
   tests/carte-des-modules.test.js — « tout ce qui est créé est rangé dans le dossier du travail correspondant » (2026-12-06)
   Demande du propriétaire : plus de fonctions dispersées ; un informaticien doit pouvoir tout retrouver par module.
   1. Chaque fichier du dépôt (suivi ou nouveau) appartient à un module de scripts/modules-config.js.
   2. Un module a un identifiant numéroté, un nom et une description ; aucun doublon.
   3. La carte docs/CARTE-DES-MODULES.md est à jour (régénérer : node scripts/carte-des-modules.js).
   4. L'export par module range les fichiers, refuse d'écrire dans le dépôt, et ne touche qu'aux dossiers de module.
   Lancer : node --test tests/carte-des-modules.test.js
   =========================================================== */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const C = require('../scripts/carte-des-modules');
const { MODULES, moduleDe } = require('../scripts/modules-config');

const racine = path.join(__dirname, '..');

test('chaque fichier du dépôt est rangé dans un module', () => {
  const { nonRanges } = C.classer(C.fichiers());
  assert.deepEqual(nonRanges, [], 'Fichiers non rangés — ajouter une règle dans scripts/modules-config.js :\n  ' + nonRanges.join('\n  '));
});

test('les modules sont bien décrits, numérotés, sans doublon', () => {
  const ids = MODULES.map((m) => m.id);
  assert.equal(new Set(ids).size, ids.length, 'identifiants en double');
  for (const m of MODULES) {
    assert.match(m.id, /^\d{2}-[a-z0-9-]+$/, m.id);
    assert.ok(m.nom && m.desc && m.desc.length > 20, 'nom/description manquants : ' + m.id);
    assert.ok(Array.isArray(m.regles) && m.regles.length, 'aucune règle : ' + m.id);
  }
});

test('quelques fichiers emblématiques sont dans le bon module', () => {
  const att = {
    'server/kofi-comptes-rendus.js': '14-koffi-assistant',
    'assets/koffi-comptes-rendus.js': '14-koffi-assistant',
    'comptes-rendus.html': '07-comptes-rendus',
    'server/formation-studio.js': '11-formations',
    'assets/bp-swot.js': '12-business-plan',
    'assets/boutique-commerce.js': '08-boutiques-vitrines-commerce',
    'server/payments/stripe-provider.js': '09-paiements-adhesions-cagnottes',
    'assets/m-mod-cagnottes.js': '19-version-telephone',
    'server/good-deal.js': '16-good-deal-associe-collaborations',
    'server/index.js': '01-socle-technique',
    'sondages.html': '15-sondages-votes',
    'assets/media/film-flash-poster.jpg': '21-medias-films-tutoriels',
    'cgu.html': '22-legal-conformite',
    'dashboard-initiative.html': '20-administration',
  };
  for (const [f, id] of Object.entries(att)) assert.equal((moduleDe(f) || {}).id, id, f);
  assert.equal(moduleDe('node_modules/x/index.js'), null, 'node_modules ignoré');
  assert.equal(moduleDe('fichier-inconnu-xyz.bin'), undefined, 'un fichier inconnu reste « non rangé »');
});

test('la carte docs/CARTE-DES-MODULES.md existe et présente chaque module', () => {
  const actuel = fs.readFileSync(path.join(racine, 'docs', 'CARTE-DES-MODULES.md'), 'utf8');
  for (const m of MODULES) assert.ok(actuel.includes('## ' + m.id + ' — ' + m.nom), 'module absent de la carte : ' + m.id + ' (régénérer : node scripts/carte-des-modules.js)');
});

test('export par module : copie dans <module>/<rubrique>/…, jamais dans le dépôt', () => {
  assert.throws(() => C.exporter(C.fichiers(), path.join(racine, 'export-interdit')), /EN DEHORS du dépôt/);
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'export-modules-'));
  try {
    const r = C.exporter(['server/kofi-comptes-rendus.js', 'comptes-rendus.html', 'tests/kofi-comptes-rendus.test.js'].filter((f) => fs.existsSync(path.join(racine, f))), d);
    assert.equal(r.nonRanges.length, 0);
    assert.ok(fs.existsSync(path.join(d, '14-koffi-assistant', 'serveur', 'server', 'kofi-comptes-rendus.js')));
    assert.ok(fs.existsSync(path.join(d, '07-comptes-rendus', 'pages', 'comptes-rendus.html')));
    assert.ok(fs.existsSync(path.join(d, '14-koffi-assistant', 'tests', 'tests', 'kofi-comptes-rendus.test.js')));
    assert.match(fs.readFileSync(path.join(d, '07-comptes-rendus', 'LISEZ-MOI.md'), 'utf8'), /Comptes-rendus d'événements/);
  } finally { fs.rmSync(d, { recursive: true, force: true }); }
});
