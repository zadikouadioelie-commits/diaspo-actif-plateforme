'use strict';
/* « Mes coordonnées » (Confidentialité & Sécurité du profil) : l'e-mail et le téléphone étaient écrits en clair sur le fond blanc de la carte
   (texte sans couleur propre = couleur claire héritée du thème). La feuille doit imposer l'encre foncée à tout le panneau, champs de saisie compris. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const css = fs.readFileSync(path.join(__dirname, '..', 'assets', 'profil-nuit-doree.css'), 'utf8');
const html = fs.readFileSync(path.join(__dirname, '..', 'profil-app.html'), 'utf8');

test('le panneau de confidentialité impose une encre foncée (le fond de la carte est blanc)', () => {
  assert.match(html, /\.privacy-section\s*\{\s*background:#fff/, 'la carte reste blanche : le texte doit donc être foncé');
  assert.match(css, /html body\.nd \.privacy-section\{color:#0D2B4E!important\}/);
});

test('l’e-mail, le téléphone et la vérification d’identité reprennent l’encre foncée', () => {
  assert.match(css, /\.privacy-section :is\(#coord-card-body,#identity-card-body[^)]*\) :is\(div,span,b,strong,li\):not\(\[style\*="color"\]\)\{color:#0D2B4E\}/);
  /* ces blocs existent bien dans le panneau : la règle ne vise pas dans le vide */
  for (const id of ['coord-card-body', 'identity-card-body', 'del-req-zone', 'mes-signalements-zone']) {
    assert.ok(html.includes('id="' + id + '"'), id + ' absent de profil-app.html');
  }
});

test('les champs de saisie des coordonnées sont foncés sur fond clair, et le vert « confirmée » est lisible', () => {
  assert.match(css, /\.privacy-section :is\(input,textarea,select\):not\(#_\)\{color:#0D2B4E!important;background:#F8FAFC!important/);
  assert.match(css, /color:#16a34a" i\]:not\(#_\)\{color:#15803D!important\}/);
});
