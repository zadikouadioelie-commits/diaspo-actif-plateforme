/* ===========================================================
   tests/kofi-comptes-rendus-front.test.js — Koffi rédige un brouillon de compte-rendu : côté pages (2026-12-02)
   Demande : « que Koffi puisse utiliser le système de création de compte-rendu : choisir un événement, donner 1 à 5 PDF ou du texte,
   il crée un brouillon que le propriétaire lit, modifie, publie ; cartouche rouge « brouillon de Koffi » avec modifier / publier / supprimer ».
   1. Koffi de navigation propose la fonction (au lieu de « je ne fais que vous indiquer où aller »), avec un lien qui ouvre la fenêtre.
   2. La page du site monte le bouton + les cartouches rouges ; la version téléphone aussi, et le lien ?koffi=1 survit à la bascule vers l'appli.
   3. Le widget expose Modifier / Publier / Supprimer, texte noir sur fond lisible, 5 fichiers maximum.
   Lancer : node --test tests/kofi-comptes-rendus-front.test.js
   =========================================================== */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const racine = path.join(__dirname, '..');
const lire = (f) => fs.readFileSync(path.join(racine, f), 'utf8');

test('Koffi de navigation : la fonction « Koffi rédige votre compte-rendu » est dans le catalogue, avec un lien d\'ouverture direct', () => {
  const Pages = require('../server/kofi-navigation-pages');
  const p = Pages.PAGES.find((x) => x.cle === 'compte_rendu_koffi');
  assert.ok(p, 'entrée du catalogue');
  assert.equal(p.url, 'comptes-rendus.html?koffi=1');
  assert.equal(p.tel, '#/comptesrendus?koffi=1');
  assert.ok(!/^https?:/.test(p.url) && !p.url.startsWith('/'), 'adresse relative');
  assert.match(p.desc, /Brouillon de Koffi/);
  assert.match(p.desc, /Modifier, Publier et Supprimer/);
  assert.ok(Pages.CLES.includes('compte_rendu_koffi'));
  /* Sur la page des comptes-rendus, Koffi sait qu'on y est déjà. */
  assert.equal(Pages.pageActuelle('/comptes-rendus.html').cle, 'compte_rendu_koffi');
  /* Disponible pour tous les comptes connectés (le serveur ne laisse rédiger que sur SES événements). */
  assert.ok(Pages.pagesPour({ role: 'utilisateur', id: 5 }).some((x) => x.cle === 'compte_rendu_koffi'));
  assert.ok(Pages.pagesPour({ role: 'initiative', id: 5 }).some((x) => x.cle === 'compte_rendu_koffi'));
});

test('Koffi de navigation : la règle 5 ne dit plus « je ne fais que vous indiquer » pour la rédaction d\'un compte-rendu', () => {
  const Nav = lire('server/kofi-navigation.js');
  assert.match(Nav, /Cas particulier : si la personne veut que Koffi RÉDIGE un compte-rendu/);
  assert.match(Nav, /compte_rendu_koffi/);
  assert.match(Nav, /tu ne rédiges pas le compte-rendu dans cette conversation/);
  /* La phrase d'avertissement existante reste (test kofi-actions-adherent). */
  assert.match(Nav, /il ne fait rien à votre place dans cette conversation/);
});

test('page du site : bouton Koffi + cartouches rouges montés, scripts chargés', () => {
  const h = lire('comptes-rendus.html');
  assert.match(h, /id="kcrr"/);
  assert.match(h, /assets\/koffi-comptes-rendus\.js\?v=1/);
  assert.match(h, /assets\/koffi-credit\.js/);
  assert.match(h, /KoffiCR\.monter\(/);
});

test('version téléphone : l\'écran Comptes-rendus monte le widget, le routeur ignore ?koffi=1, la bascule le conserve', () => {
  const m = lire('assets/m.js');
  assert.match(m, /<div id="kcrr"/);
  assert.match(m, /window\.KoffiCR\.monter\(zone, \{ telephone: true/);
  assert.match(m, /koffi-comptes-rendus\.js\?v=1/);
  assert.match(m, /replace\(\/\\\?\.\*\$\/, ''\)/, 'la partie ?… du hash n\'est pas lue comme un écran');
  assert.match(lire('m.html'), /assets\/m\.js\?v=20261202b/, 'version de m.js mise à jour');
});

test('la bascule vers l\'appli garde le lien de Koffi (?koffi=1) et ne change rien d\'autre', () => {
  const vm = require('node:vm');
  const ctx = { window: undefined, globalThis: {} };
  ctx.globalThis = ctx; vm.createContext(ctx);
  vm.runInContext(lire('assets/m-redirect.js'), ctx);
  const { cible } = ctx.MRedirect;
  assert.equal(cible('/comptes-rendus.html', '?koffi=1', ''), '#/comptesrendus?koffi=1');
  assert.equal(cible('/comptes-rendus.html', '', ''), '#/comptesrendus');
  assert.equal(cible('/compte-rendu.html', '?evt=5&edition=1', ''), '', 'l\'éditeur reste sur le site');
  assert.equal(cible('/compte-rendu.html', '?evt=5', ''), '#/cr/5');
});

test('widget : Modifier / Publier / Supprimer, 5 fichiers, liens relatifs seulement, texte lisible', () => {
  const w = lire('assets/koffi-comptes-rendus.js');
  assert.match(w, /mod: 'Modifier', pub: 'Publier', sup: 'Supprimer'/);
  assert.match(w, /✏️ ' \+ esc\(T\.mod\)/); assert.match(w, /📣 ' \+ esc\(T\.pub\)/); assert.match(w, /🗑️ ' \+ esc\(T\.sup\)/);
  assert.match(w, /rouge: 'Brouillon de Koffi'/);
  assert.match(w, /FICHIERS_MAX = 5/);
  assert.match(w, /koffi=1/, 'ouverture automatique par le lien de Koffi');
  /* Seuls les liens relatifs « page.html?… » venant du serveur sont suivis (jamais javascript:, http: ni //). */
  const m = w.match(/function lienSur\(l\) \{ return (\/.*?\/)\.test/);
  assert.ok(m, 'filtre des liens présent');
  const re = new RegExp(m[1].slice(1, -1));
  assert.ok(re.test('compte-rendu.html?evt=263&edition=1'));
  for (const mauvais of ['javascript:alert(1)', 'https://x.com/a.html', '//x.com/a.html', '/a.html', 'a.html?x=<']) assert.ok(!re.test(mauvais), mauvais);
});
