/* ===========================================================
   tests/nav-formations-bouton.test.js — « Formations » en bouton doré dans la barre du haut (2026-12-01)
   Demande : un accès plus facile aux formations sur ordinateur, en plus des modules.
   Lancer : node --test tests/nav-formations-bouton.test.js
   =========================================================== */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const app = fs.readFileSync(path.join(__dirname, '..', 'assets', 'app.js'), 'utf8');

test('Formations : accès de base jamais retiré faute de place (fixe)', () => {
  assert.match(app, /\{ href: 'formations\.html', label: 'Formations', fixe: true \}/);
});

test('Formations : placée juste après les Boutiques dans l’ordre prioritaire', () => {
  assert.match(app, /var PRIORITE = \['index\.html', 'good-deal\.html', 'annuaire\.html', 'evenements\.html', 'vitrines\.html', 'formations\.html'\];/);
});

test('Formations : bouton doré posé sur le lien déjà présent ou ajouté, avant tout retour anticipé', () => {
  assert.match(app, /function marquerFormations\(nav\)/);
  assert.match(app, /classList\.add\('nav-formations'\)/);
  assert.match(app, /ordonnerLiens\(nav\);\s*marquerFormations\(nav\);\s*if \(!ajoutes\.length\) return;/);
  assert.match(app, /a\.nav-formations\.nav-formations/);
});
