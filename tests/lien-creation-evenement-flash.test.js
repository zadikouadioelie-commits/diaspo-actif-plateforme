/* ===========================================================
   tests/lien-creation-evenement-flash.test.js — lien « Publier un événement flash » (2026-11-25)
   Un lien (evenements.html?creer_flash=1) qu'on envoie à quelqu'un qui a annoncé son événement sur WhatsApp / Facebook :
   il ouvre le formulaire flash (site ET téléphone), propose la connexion si besoin, et l'aperçu WhatsApp est dédié.
   Lancer : node --test tests/lien-creation-evenement-flash.test.js
   =========================================================== */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const source = f => fs.readFileSync(path.join(ROOT, f), 'utf8');

/* m-redirect.js s'enregistre sur « root » : on le charge comme un navigateur sans fenêtre. */
function chargerRedirect() {
  const root = {};
  new Function('window', 'globalThis', source('assets/m-redirect.js') + '\n;return 0;').call(root, undefined, root);
  return root.MRedirect;
}

test('Téléphone : le lien ouvre le formulaire flash de l’appli', () => {
  const M = chargerRedirect();
  assert.ok(M && typeof M.cible === 'function');
  assert.equal(M.cible('/evenements.html', '?creer_flash=1', ''), '#/mesevenements/flash');
  assert.equal(M.cible('/evenements.html', '?creer_flash=1&via=12&r=abc', ''), '#/mesevenements/flash');
  assert.equal(M.cible('/evenements-app.html', '?creer_flash=1', ''), '#/mesevenements/flash');
});

test('Téléphone : les autres liens d’événements ne changent pas', () => {
  const M = chargerRedirect();
  assert.equal(M.cible('/evenements.html', '', ''), '#/evenements');
  assert.equal(M.cible('/evenements.html', '?evt=42', ''), '#/evenement/42');
});

test('Téléphone : bouton de partage (carte, formulaire, aide) + lien neuf à chaque partage', () => {
  const m = source('assets/m-mod-mesevenements.js');
  assert.match(m, /data-flash-partage/);
  assert.match(m, /\/evenements\.html\?creer_flash=1/);
  assert.match(m, /Date\.now\(\)\.toString\(36\)/);
  /* Carte flash, formulaire de création et fenêtre d'aide : trois entrées vers le même partage. */
  assert.ok((m.match(/data-flash-partage/g) || []).length >= 4);
  /* Pas de « text » dans le partage natif : WhatsApp ne construirait plus la carte d'aperçu. */
  assert.doesNotMatch(m, /navigator\.share\(\{[^}]*text:/);
  assert.match(source('m.html'), /m-mod-mesevenements\.js\?v=20261125a/);
});

test('Site : bouton de partage, ouverture directe du formulaire, invitation à se connecter', () => {
  const h = source('evenements-app.html');
  assert.match(h, /onclick="flashPartagerLien\(\)"/);
  assert.match(h, /window\.flashPartagerLien = async function/);
  assert.match(h, /function flashDepuisLien\(\)/);
  assert.match(h, /get\('creer_flash'\)/);
  /* Retour au formulaire après connexion / création de compte. */
  assert.match(h, /login\.html\?redirect=' \+ retour/);
  assert.match(h, /inscription\.html\?redirect=' \+ retour/);
  assert.match(h, /encodeURIComponent\('evenements\.html\?creer_flash=1'\)/);
});

test('Site : tous les scripts de la page se chargent (une erreur de syntaxe ferait disparaître tout le formulaire)', () => {
  const vm = require('node:vm');
  const h = source('evenements-app.html');
  const re = /<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g;
  let m, n = 0;
  while ((m = re.exec(h))) { n++; assert.doesNotThrow(() => new vm.Script(m[1]), `bloc <script> n°${n}`); }
  assert.ok(n >= 3);
});

test('Serveur : aperçu WhatsApp dédié au lien (titre, description, personne qui invite)', () => {
  const s = source('server/index.js');
  assert.match(s, /parsed\.query\.creer_flash/);
  assert.match(s, /vous invite à publier votre événement sur Diaspo'Actif/);
  assert.match(s, /\[evenements-og-flash\]/);
  /* Une « / » perdue dans une expression régulière du bloc casserait tout le serveur : on vérifie que le fichier se charge. */
  const r = require('node:child_process').spawnSync(process.execPath, ['--check', path.join(ROOT, 'server', 'index.js')], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
});

test('Site : la fenêtre de partage passe AU-DESSUS du formulaire flash (z-index 2500)', () => {
  const h = source('evenements-app.html');
  assert.match(h, /ouvrirModalePartage\(url, titre, null\);[\s\S]{0,400}style\.zIndex = '2600'/);
});
