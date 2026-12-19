'use strict';
/* Page « Confidentialité » (confidentialite.html) sur le fond sombre Nuit dorée — textes illisibles (2026-12-19, demande explicite).
   Cause : design-upgrade.v2.css impose `label:not(.da-pill){color:#374151!important}` (gris foncé), qui écrasait « Nouveau code (4 chiffres) »
   (contraste 1,8) et « Ne pas être proposé par Koffi » (1,9) ; l'historique de sécurité (bleu #2563eb, violet #7c3aed), l'identifiant DA, le bouton
   « Carte » (blanc sur orange) et les messages d'état écrits en JS (#374151, #166534, #b91c1c) étaient eux aussi trop foncés ou trop pâles.
   La feuille de la page doit donc les rendre lisibles AVEC !important, et le lien de la feuille doit changer de version pour renouveler le cache. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const racine = path.join(__dirname, '..');
const css = fs.readFileSync(path.join(racine, 'assets', 'confidentialite-nuit-doree.css'), 'utf8');
const html = fs.readFileSync(path.join(racine, 'confidentialite.html'), 'utf8');
const globale = fs.readFileSync(path.join(racine, 'assets', 'design-upgrade.v2.css'), 'utf8');

test('la cause existe bien : une règle globale force les libellés en gris foncé avec !important', () => {
  assert.match(globale, /label:not\(\.da-pill\)[^{]*\{[^}]*color:\s*#374151\s*!important/);
});

test('« Nouveau code (4 chiffres) » et le libellé Koffi repassent en clair, avec !important', () => {
  assert.match(css, /html body\.nd \.cs-carte \.cs-etiquette\{color:var\(--fr-b\)!important\}/);
  assert.match(css, /html body\.nd #koffi-annuaire-bloc label,html body\.nd #koffi-annuaire-bloc label b\{color:#E8ECF6!important\}/);
  assert.ok(html.includes('id="koffi-annuaire-bloc"'), 'le bloc Koffi doit exister dans la page');
});

test('les textes foncés écrits en ligne (gris, vert, rouge, bleu, violet) sont éclaircis, y compris sérialisés en rgb()', () => {
  for (const [hex, rgb, clair] of [
    ['#374151', 'rgb(55, 65, 81)', '#CBD5E1'],
    ['#166534', 'rgb(22, 101, 52)', '#86EFAC'],
    ['#dc2626', 'rgb(220, 38, 38)', '#FCA5A5'],
    ['#b91c1c', 'rgb(185, 28, 28)', '#FCA5A5'],
    ['#2563eb', 'rgb(37, 99, 235)', '#7DB2FF'],
    ['#7c3aed', 'rgb(124, 58, 237)', '#C4B5FD'],
  ]) {
    const ligne = css.split('\n').find(l => l.includes('[style*="' + hex + '"') && l.includes('color:' + clair + '!important'));
    assert.ok(ligne, 'règle manquante pour ' + hex + ' → ' + clair);
    assert.ok(ligne.includes(rgb), hex + ' : la forme rgb() (posée par le script) doit aussi être couverte');
  }
});

test('le bouton « Carte » (blanc sur orange) prend du texte foncé', () => {
  assert.match(css, /html body\.nd #init-qr-confidentialite \.pqr-btn\.primary\{color:#1a1202!important\}/);
});

test('les règles ne touchent pas les boutons (qui ont leur propre fond) et la feuille est rechargée (version du lien)', () => {
  const regles = css.split('\n').filter(l => /\[style\*="#(374151|166534|b91c1c|2563eb|7c3aed)/i.test(l));
  assert.ok(regles.length >= 5);
  for (const l of regles) assert.ok(l.includes(':not(button)'), 'règle sans :not(button) : ' + l.slice(0, 80));
  const m = html.match(/confidentialite-nuit-doree\.css\?v=(\d+)/);
  assert.ok(m && Number(m[1]) >= 4, 'le lien de la feuille doit être en v=4 au moins (cache renouvelé)');
});
