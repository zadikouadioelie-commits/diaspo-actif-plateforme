/* ===========================================================
   tests/sondage-partage.test.js — Partager et commenter un sondage (2026-12-02)
   Demande : « un bouton de partage : WhatsApp, e-mail, copie de lien et QR code » + « même possibilité de commenter ».
   1. Le panneau de partage propose WhatsApp, e-mail, copie du lien, QR code (et « Autres applications » si le téléphone sait partager).
   2. Les liens WhatsApp / e-mail contiennent le bon lien public (…/sondage.html?id=N), le titre est protégé (pas d'injection).
   3. Portefeuille de sondages : mêmes canaux, textes adaptés.
   4. Page des sondages : bouton Partager et bouton Commenter sur chaque carte, Partager dans la fenêtre du sondage, invitation à se connecter pour commenter.
   5. Version téléphone : « Partager » ouvre le même panneau (avec repli sur l'ancien partage), version du script mise à jour.
   Lancer : node --test tests/sondage-partage.test.js
   =========================================================== */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const racine = path.join(__dirname, '..');
const lire = (f) => fs.readFileSync(path.join(racine, f), 'utf8');
const source = lire('assets/sondage-partage.js');

/* Faux navigateur minimal : de quoi faire tourner le module et lire le HTML de la fenêtre qu'il construit. */
function ouvrirPanneau(opts, { share = false } = {}) {
  const elements = {};
  const faux = (id) => ({ id, style: {}, dataset: {}, classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } }, children: [], innerHTML: '', textContent: '',
    appendChild(c) { this.children.push(c); if (c && c.id) elements[c.id] = c; return c; }, remove() {}, focus() {}, addEventListener() {}, setAttribute() {}, click() {} });
  const document = {
    body: faux('body'), head: faux('head'), activeElement: null,
    createElement: () => faux(''),
    getElementById: (id) => elements[id] || (/^sp-/.test(id) && id !== 'sp-voile' && id !== 'sp-css' ? faux(id) : null),
    querySelectorAll: () => [], addEventListener() {}, removeEventListener() {},
  };
  const nav = { userAgent: 'test' };
  if (share) nav.share = () => Promise.resolve();
  const fenetre = { document, navigator: nav, location: { origin: 'https://diaspoactif.com', host: 'diaspoactif.com' }, URL, console, setTimeout };
  fenetre.window = fenetre;
  vm.createContext(fenetre);
  vm.runInContext(source, fenetre);
  fenetre.SondagePartage.ouvrir(opts);
  const voile = elements['sp-voile'] || document.body.children.find(c => c.id === 'sp-voile');
  return { html: voile ? voile.innerHTML : '', api: fenetre.SondagePartage };
}

test('le panneau propose WhatsApp, e-mail, copie du lien et QR code', () => {
  const { html } = ouvrirPanneau({ url: '/sondage.html?id=42', titre: 'Santé mentale & relations' });
  assert.match(html, /id="sp-wa"/); assert.match(html, />\s*<span class="sp-ico sp-i-wa">/);
  assert.match(html, /id="sp-mail"/); assert.match(html, /id="sp-copier"/); assert.match(html, /id="sp-qr-btn"/); assert.match(html, /id="sp-qr-dl"/);
  assert.match(html, /role="dialog" aria-modal="true"/);
  assert.match(html, /Partager ce sondage/);
  assert.ok(!/id="sp-natif"/.test(html), 'pas de « Autres applications » si le navigateur ne sait pas partager');
});

test('« Autres applications » apparaît quand le téléphone sait partager', () => {
  const { html } = ouvrirPanneau({ url: '/sondage.html?id=1', titre: 'T' }, { share: true });
  assert.match(html, /id="sp-natif"/);
});

test('les liens contiennent l\'adresse publique du sondage (rendue absolue)', () => {
  const { html, api } = ouvrirPanneau({ url: '/sondage.html?id=42', titre: 'Mon sondage' });
  const lien = 'https://diaspoactif.com/sondage.html?id=42';
  assert.ok(html.includes('value="' + lien + '"'), 'champ du lien');
  const wa = api.lienWhatsApp('Mon sondage', lien);
  assert.ok(wa.startsWith('https://wa.me/?text='));
  assert.ok(decodeURIComponent(wa).includes(lien));
  const ml = api.lienMail('Mon sondage', lien);
  assert.ok(ml.startsWith('mailto:?subject='));
  assert.ok(decodeURIComponent(ml).includes(lien));
  assert.ok(html.includes('href="https://wa.me/?text='));
  assert.ok(html.includes('href="mailto:?subject='));
});

test('le titre est protégé : aucune balise ni attribut ne peut être injecté', () => {
  const { html } = ouvrirPanneau({ url: '/sondage.html?id=7', titre: '"><img src=x onerror=alert(1)>' });
  assert.ok(!html.includes('<img src=x'), 'balise injectée');
  assert.ok(!/onerror=alert/.test(html.replace(/&quot;|&gt;|&lt;/g, '')) || !html.includes('<img'), 'attribut injecté');
  assert.match(html, /&lt;img src=x onerror=alert\(1\)&gt;/);
});

test('portefeuille de sondages : mêmes canaux, textes adaptés', () => {
  const { html, api } = ouvrirPanneau({ url: '/sondages.html?portefeuille=3', titre: 'Santé', type: 'portefeuille' });
  assert.match(html, /Partager ce portefeuille de sondages/);
  assert.match(html, /le portefeuille s'ouvre directement/);
  assert.match(html, /id="sp-wa"/); assert.match(html, /id="sp-qr-btn"/);
  assert.match(decodeURIComponent(api.lienWhatsApp('Santé', 'https://x/y', 'portefeuille')), /Portefeuille de sondages Diaspo'Actif/);
});

test('page des sondages : Partager + Commenter sur chaque carte, Partager dans la fenêtre, invitation à se connecter', () => {
  const h = lire('sondages.html');
  assert.match(h, /onclick="commenterSond\(\$\{s\.id\}\)"/, 'bouton 💬 → commenter');
  assert.match(h, /onclick="partagerSond\(\$\{s\.id\}\)"[^>]*>📤 Partager/, 'bouton Partager sur la carte');
  assert.match(h, /onclick="partagerSond\(\$\{sid\}\)"[^>]*>📤 Partager/, 'bouton Partager dans la fenêtre du sondage');
  assert.match(h, /sondage-partage\.js\?v=1/);
  assert.match(h, /pour commenter ce sondage/, 'visiteur : invitation à se connecter');
  assert.match(h, /onkeydown="if\(event\.key==='Enter'/, 'Entrée envoie le commentaire');
  assert.match(h, /function commenterSond[\s\S]*?scrollIntoView[\s\S]*?\.focus\(/, 'la zone de commentaire est amenée à l\'écran et activée');
});

test('version téléphone : « Partager » ouvre le même panneau, avec repli', () => {
  const j = lire('assets/m-mod-sondages.js');
  assert.match(j, /sondage-partage\.js\?v=1/);
  assert.match(j, /window\.SondagePartage\.ouvrir\(\{ url, titre, type \}\)/);
  assert.match(j, /partager\(lien, p\.titre, 'portefeuille'\)/, 'le portefeuille utilise le même panneau');
  assert.match(j, /repli : partage simple/);
  assert.match(j, /navigator\.clipboard\.writeText\(url\)/, 'l\'ancien partage reste en secours');
  assert.match(lire('m.html'), /m-mod-sondages\.js\?v=20261202a/, 'version du script mise à jour');
});
