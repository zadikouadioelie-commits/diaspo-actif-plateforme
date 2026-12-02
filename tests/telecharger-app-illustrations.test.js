/* ===========================================================
   tests/telecharger-app-illustrations.test.js — petites illustrations du guide « Télécharger Diaspo'Actif » sur iPhone (2026-12-02)
   Demande : « pour le téléchargement de l'application sur iPhone, crée des petites illustrations pour que les personnes sachent où cliquer ».
   1. iPhone + Safari : 4 étapes, chacune avec son dessin (Partager, « Sur l'écran d'accueil », « Ajouter », icône obtenue).
   2. iPhone + autre navigateur (Chrome…) : le premier dessin montre Partager en haut à droite.
   3. Chaque dessin est un SVG bien formé, décrit pour les lecteurs d'écran (role="img" + aria-label non vide).
   4. Android et ordinateur : guide inchangé (pas de dessin d'iPhone).
   5. L'animation du rond doré respecte « réduire les animations ».
   Lancer : node --test tests/telecharger-app-illustrations.test.js
   =========================================================== */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'assets', 'telecharger-app.js'), 'utf8');

const UA = {
  safariIphone: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
  chromeIphone: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/120.0 Mobile/15E148 Safari/604.1',
  android: 'Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Mobile Safari/537.36',
  windows: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36',
};

/* Faux navigateur minimal : de quoi faire tourner le module et lire le HTML de la fenêtre qu'il construit. */
function ouvrirGuide(ua, hote = 'exemple.test') {
  const elements = {};
  const faux = (id) => {
    const e = { id, style: {}, dataset: {}, classList: { add() {}, remove() {} }, children: [], innerHTML: '', textContent: '',
      appendChild(c) { this.children.push(c); if (c && c.id) elements[c.id] = c; return c; }, remove() {}, focus() {}, addEventListener() {}, setAttribute() {}, click() {} };
    return e;
  };
  const document = {
    body: faux('body'), head: faux('head'), activeElement: null,
    createElement: () => faux(''),
    getElementById: (id) => { if (id === 'dai-css') return elements['dai-css'] || null; return elements[id] || (id.startsWith('dai-') && id !== 'dai-voile' ? faux(id) : elements[id] || null); },
    querySelectorAll: () => [], addEventListener() {}, removeEventListener() {},
  };
  const fenetre = {
    document, navigator: { userAgent: ua, maxTouchPoints: 0 }, location: { origin: 'https://' + hote, host: hote },
    matchMedia: () => ({ matches: false }), addEventListener() {}, URL: { createObjectURL: () => 'blob:x', revokeObjectURL() {} },
    Blob: function () {}, setTimeout, console,
  };
  fenetre.window = fenetre;
  vm.createContext(fenetre);
  vm.runInContext(source, fenetre);
  fenetre.DAInstall.ouvrir();
  const voile = elements['dai-voile'] || document.body.children.find(c => c.id === 'dai-voile');
  const css = (document.head.children.find(c => c.id === 'dai-css') || {}).textContent || '';
  return { html: voile ? voile.innerHTML : '', css, plateforme: fenetre.DAInstall.plateforme() };
}

/* Vérifie qu'un fragment SVG est bien formé : chaque balise ouverte est refermée dans le bon ordre. */
function svgBienForme(svg) {
  const pile = [];
  const re = /<(\/?)([a-zA-Z][\w:-]*)((?:"[^"]*"|'[^']*'|[^'">])*?)(\/?)>/g;
  let m;
  while ((m = re.exec(svg))) {
    const [, fermante, nom, , autoFermante] = m;
    if (autoFermante) continue;
    if (fermante) { if (pile.pop() !== nom) return false; } else pile.push(nom);
  }
  return pile.length === 0;
}
const figures = (html) => [...html.matchAll(/<figure class="dai-fig">([\s\S]*?)<\/figure>/g)].map(m => m[1]);

test('iPhone + Safari : 4 étapes, chacune avec son dessin', () => {
  const { html, plateforme } = ouvrirGuide(UA.safariIphone);
  assert.equal(plateforme.os, 'ios'); assert.equal(plateforme.nav, 'safari');
  const etapes = html.match(/<li>/g) || [];
  assert.equal(etapes.length, 4);
  const f = figures(html);
  assert.equal(f.length, 4, 'un dessin par étape');
  /* 1 Partager, 2 « Sur l'écran d'accueil », 3 « Ajouter », 4 résultat */
  assert.match(f[0], /Partager/); assert.match(f[0], /Touchez ici/);
  assert.match(f[1], /Sur l'écran d'accueil/); assert.match(f[1], /Touchez ici/);
  assert.match(f[2], /Ajouter/);
  assert.match(f[3], /Diaspo'Actif/);
  /* les textes disent la même chose que les dessins */
  assert.match(html, /<b>Partager<\/b>/); assert.match(html, /Sur l'écran d'accueil/); assert.match(html, /<b>« Ajouter »<\/b>/);
});

test('chaque dessin est un SVG bien formé et décrit pour les lecteurs d\'écran', () => {
  for (const ua of [UA.safariIphone, UA.chromeIphone]) {
    const { html } = ouvrirGuide(ua);
    for (const [i, svg] of figures(html).entries()) {
      assert.ok(svg.startsWith('<svg '), `dessin ${i + 1} : commence par <svg>`);
      assert.match(svg, /role="img"/);
      const alt = (svg.match(/aria-label="([^"]*)"/) || [])[1];
      assert.ok(alt && alt.length > 20, `dessin ${i + 1} : description présente`);
      assert.ok(svgBienForme(svg), `dessin ${i + 1} : balises équilibrées`);
      assert.ok(!/undefined|NaN|\[object/.test(svg), `dessin ${i + 1} : aucune valeur cassée`);
    }
  }
});

test('iPhone + Chrome (ou autre navigateur) : Partager est montré en haut à droite', () => {
  const { html, plateforme } = ouvrirGuide(UA.chromeIphone);
  assert.equal(plateforme.os, 'ios'); assert.notEqual(plateforme.nav, 'safari');
  const f = figures(html);
  assert.equal(f.length, 4);
  assert.match(f[0], /en haut à droite près de l(?:'|&#39;)adresse/);
  assert.match(html, /ouvrez cette page dans <b>Safari<\/b>/);
});

test('Android et ordinateur : le guide reste sans dessin d\'iPhone', () => {
  for (const ua of [UA.android, UA.windows]) {
    const { html } = ouvrirGuide(ua);
    assert.equal(figures(html).length, 0);
    assert.match(html, /dai-etapes/);
  }
});

test('le rond doré qui pulse respecte « réduire les animations »', () => {
  const { css } = ouvrirGuide(UA.safariIphone);
  assert.match(css, /prefers-reduced-motion:no-preference\)\{\.dai-pouls\{animation/);
  assert.match(css, /prefers-reduced-motion:reduce\)\{\.dai-pouls\{display:none\}/);
});

test('une adresse de site très longue est raccourcie dans les dessins (jamais de débordement)', () => {
  const longue = 'diaspo-actif-plateforme.vercel.app';
  const { html } = ouvrirGuide(UA.safariIphone, longue);
  assert.ok(!html.includes(longue), "l'adresse complète ne doit pas être écrite dans les dessins");
  assert.match(html, /diaspo-actif-platefor…/);
  const courte = ouvrirGuide(UA.safariIphone, 'diaspoactif.com').html;
  assert.match(courte, />diaspoactif\.com</);
});
