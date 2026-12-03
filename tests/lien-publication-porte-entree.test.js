/* ===========================================================
   tests/lien-publication-porte-entree.test.js — lien d'une publication partagée = porte d'entrée (2026-12-03)
   Demande : à l'ouverture du lien, voir les autres publications du compte et disposer de « Créer un compte » / « Se connecter ».
   Lancer : node --test tests/lien-publication-porte-entree.test.js
   =========================================================== */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const lire = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const posts = lire('assets/posts.js');
const fil = lire('fil-actualite-app.html');
const mobile = lire('assets/m.js');

test('site : la vue détaillée propose Créer un compte / Se connecter aux visiteurs, retour sur la même publication', () => {
  assert.match(posts, /<div class="pd-invite" id="pd-invite" style="display:none"><\/div>/);
  assert.match(posts, /_majInvitation\(post\) \{/);
  assert.match(posts, /if \(this\._currentUserId \|\| !post\)/);
  assert.match(posts, /inscription\.html\?redirect=\$\{retour\}">Créer un compte</);
  assert.match(posts, /login\.html\?redirect=\$\{retour\}">Se connecter</);
  assert.match(posts, /this\._majInvitation\(r\.post\);/);
  assert.match(posts, /\.pd-overlay\.pd-ad-mode [^{]*\.pd-invite\{display:none;\}/);
});

test('site : le lien ?post= fait défiler les publications du MÊME compte', () => {
  assert.match(fil, /async function chargerSequenceCompte\(postId\)/);
  assert.match(fil, /\/api\/profil\/\$\{p\.auteur_id\}\/publications\?page=\$\{page\}/);
  assert.match(fil, /if \(postId\) await chargerSequenceCompte\(postId\);/);
  assert.match(fil, /Posts\.setDetailSequence\(premiers,/);
  assert.match(fil, /Posts\.appendDetailItems\(suite, plus\)/);
});

test('téléphone : publication partagée = invitation à deux boutons + autres publications du compte', () => {
  assert.match(mobile, /inscription\.html\?redirect=' \+ retour \+ '">Créer un compte</);
  assert.match(mobile, /id="pp-login">Se connecter</);
  assert.match(mobile, /openLogin\('Connectez-vous pour réagir et commenter\.'\)/);
  assert.match(mobile, /'\/api\/profil\/' \+ encodeURIComponent\(p\.auteur_id\) \+ '\/publications'/);
  assert.match(mobile, /AUTRES PUBLICATIONS DE/);
});

test('les scripts modifiés restent valides', () => {
  const vm = require('node:vm');
  assert.doesNotThrow(() => new vm.Script(posts));
  assert.doesNotThrow(() => new vm.Script(mobile));
  const blocs = [...fil.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)].map(m => m[1]).filter(s => s.trim());
  blocs.forEach(b => assert.doesNotThrow(() => new vm.Script(b)));
});
