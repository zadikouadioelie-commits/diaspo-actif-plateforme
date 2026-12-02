/* ===========================================================
   tests/compte-rendu-partage.test.js — Partager un compte-rendu d'événement (2026-12-02)
   Demande : « ajoute une option de partage » sur les cartes de l'espace Comptes-rendus (site + téléphone).
   1. Le panneau commun (WhatsApp, e-mail, copie du lien, QR code) existe aussi pour le type « compte_rendu », avec des textes adaptés.
   2. Les liens partagés pointent vers la page publique du compte-rendu ; les sondages gardent leurs textes d'origine.
   3. Chaque carte du site et du téléphone porte un bouton « Partager » branché sur ce panneau.
   Lancer : node --test tests/compte-rendu-partage.test.js
   =========================================================== */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const racine = path.join(__dirname, '..');
const lire = (f) => fs.readFileSync(path.join(racine, f), 'utf8');
const source = lire('assets/sondage-partage.js');

function ouvrirPanneau(opts) {
  const elements = {};
  const faux = (id) => ({ id, style: {}, dataset: {}, classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } }, children: [], innerHTML: '', textContent: '',
    appendChild(c) { this.children.push(c); if (c && c.id) elements[c.id] = c; return c; }, remove() {}, focus() {}, addEventListener() {}, setAttribute() {}, click() {} });
  const document = {
    body: faux('body'), head: faux('head'), activeElement: null,
    createElement: () => faux(''),
    getElementById: (id) => elements[id] || (/^sp-/.test(id) && id !== 'sp-voile' && id !== 'sp-css' ? faux(id) : null),
    querySelectorAll: () => [], addEventListener() {}, removeEventListener() {},
  };
  const fenetre = { document, navigator: { userAgent: 'test' }, location: { origin: 'https://diaspoactif.com', host: 'diaspoactif.com' }, URL, console, setTimeout };
  fenetre.window = fenetre;
  vm.createContext(fenetre);
  vm.runInContext(source, fenetre);
  fenetre.SondagePartage.ouvrir(opts);
  const voile = elements['sp-voile'] || document.body.children.find(c => c.id === 'sp-voile');
  return { html: voile ? voile.innerHTML : '', api: fenetre.SondagePartage };
}

test('le panneau d\'un compte-rendu propose les quatre canaux avec des textes de compte-rendu', () => {
  const { html } = ouvrirPanneau({ url: '/compte-rendu.html?evt=6', titre: 'Acte fondateur de Diaspo\'Actif', type: 'compte_rendu' });
  assert.match(html, /id="sp-wa"/); assert.match(html, /id="sp-mail"/); assert.match(html, /id="sp-copier"/); assert.match(html, /id="sp-qr-btn"/);
  assert.match(html, /Partager ce compte-rendu/);
  assert.match(html, /Lien du compte-rendu/);
  assert.ok(!/sondage/i.test(html), 'aucun mot « sondage » dans le panneau d\'un compte-rendu');
  assert.ok(html.includes('value="https://diaspoactif.com/compte-rendu.html?evt=6"'), 'lien public rendu absolu');
});

test('WhatsApp et e-mail invitent à lire le compte-rendu, avec le bon lien', () => {
  const { api } = ouvrirPanneau({ url: '/compte-rendu.html?evt=6', titre: 'Acte fondateur', type: 'compte_rendu' });
  const lien = 'https://diaspoactif.com/compte-rendu.html?evt=6';
  const wa = decodeURIComponent(api.lienWhatsApp('Acte fondateur', lien, 'compte_rendu'));
  assert.ok(wa.includes('📄 Compte-rendu Diaspo\'Actif'), wa);
  assert.ok(wa.includes('lisez-le') && wa.includes(lien));
  const ml = decodeURIComponent(api.lienMail('Acte fondateur', lien, 'compte_rendu'));
  assert.ok(ml.includes('Je vous invite à lire ce compte-rendu') && ml.includes(lien), ml);
  assert.ok(!/avis/.test(wa + ml), 'plus de « donnez votre avis »');
});

test('les sondages gardent leurs textes d\'origine', () => {
  const { api } = ouvrirPanneau({ url: '/sondage.html?id=1', titre: 'Un sondage' });
  const wa = decodeURIComponent(api.lienWhatsApp('Un sondage', 'https://diaspoactif.com/sondage.html?id=1'));
  assert.ok(wa.includes('📊 Sondage Diaspo\'Actif') && wa.includes('donnez votre avis en quelques minutes'), wa);
  const ml = decodeURIComponent(api.lienMail('Un sondage', 'https://diaspoactif.com/sondage.html?id=1', 'portefeuille'));
  assert.ok(ml.includes('donner votre avis sur ce portefeuille de sondages'), ml);
});

test('un type inconnu retombe sur le sondage ; le titre d\'un compte-rendu est protégé', () => {
  const { html } = ouvrirPanneau({ url: '/x', titre: 'T', type: 'n-importe-quoi' });
  assert.match(html, /Partager ce sondage/);
  const p = ouvrirPanneau({ url: '/compte-rendu.html?evt=1', titre: '"><img src=x onerror=alert(1)>', type: 'compte_rendu' });
  assert.ok(!p.html.includes('<img src=x'));
});

test('site : chaque carte a un bouton Partager qui charge le panneau commun', () => {
  const h = lire('comptes-rendus.html');
  assert.match(h, /class="cr-btn out crl-partage" data-evt="/);
  assert.match(h, /closest\('\.crl-partage'\)/);
  assert.match(h, /type: 'compte_rendu'/);
  assert.match(h, /\/compte-rendu\.html\?evt=/);
  assert.match(h, /\/assets\/sondage-partage\.js/);
});

test('téléphone : chaque cartouche a un bouton Partager qui ouvre le même panneau', () => {
  const m = lire('assets/m.js');
  assert.match(m, /data-cr-partage="\$\{esc\(c\.evenement_id\)\}"/);
  assert.match(m, /type: 'compte_rendu'/);
  assert.match(m, /closest\('\[data-cr-partage\]'\)/);
  assert.match(m, /\/compte-rendu\.html\?evt=/);
  assert.match(lire('m.html'), /assets\/m\.js\?v=20261202c/, 'version du script mise à jour');
});
