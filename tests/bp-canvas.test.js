'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const C = require('../assets/bp-canvas.js');

test('urlImage : https et chemins du site seulement', () => {
  assert.equal(C.urlImage('https://cdn.exemple.com/a.jpg'), 'https://cdn.exemple.com/a.jpg');
  assert.equal(C.urlImage('/assets/media/a.jpg'), '/assets/media/a.jpg');
  for (const m of ['javascript:alert(1)', 'data:image/png;base64,AAA', '//evil.com/a.jpg', 'http://x.com/a.jpg', 'https://x.com/a b.jpg', '', null, undefined, '/a"onerror="x'])
    assert.equal(C.urlImage(m), '', String(m));
});

test('visuels : normalise, ignore les entrées vides, plafonne', () => {
  const v = C.visuels({
    photo_proposition: 'https://cdn.x/p.jpg',
    segments_visuels: [{ url: 'https://cdn.x/1.jpg', nom: 'Diaspora' }, { url: '', nom: '' }, { url: 'javascript:x', nom: 'Sans photo valide' }, ...Array(10).fill({ nom: 'x' })],
    chaine_valeur: [{ url: '/assets/a.jpg', titre: 'Production' }, { titre: '' }, ...Array(12).fill({ titre: 'y' })]
  });
  assert.equal(v.proposition, 'https://cdn.x/p.jpg');
  assert.equal(v.segments.length, C.MAX_SEGMENTS);
  assert.equal(v.segments[1].url, '');            /* l'adresse dangereuse est retirée, le nom reste */
  assert.equal(v.segments[1].nom, 'Sans photo valide');
  assert.equal(v.chaine.length, C.MAX_CHAINE);
  assert.equal(v.chaine[0].titre, 'Production');
});

test('sans photo : rien n\'est produit (le Canvas reste comme avant)', () => {
  for (const b of [undefined, null, {}, { segments_visuels: [], chaine_valeur: [] }]) {
    assert.equal(C.aDesVisuels(b), false);
    assert.equal(C.propositionHtml(b) + C.segmentsHtml(b) + C.chaineHtml(b), '');
  }
});

test('HTML : texte échappé, ordre de la chaîne conservé', () => {
  const b = { segments_visuels: [{ url: '/assets/s.jpg', nom: '<b>Pro</b>', detail: 'a & b' }], chaine_valeur: [{ url: '/assets/1.jpg', titre: 'Production' }, { url: '/assets/2.jpg', titre: 'Vente "en ligne"' }] };
  const s = C.segmentsHtml(b), c = C.chaineHtml(b);
  assert.ok(!s.includes('<b>Pro</b>') && s.includes('&lt;b&gt;Pro&lt;/b&gt;') && s.includes('a &amp; b'));
  assert.ok(c.indexOf('Production') < c.indexOf('Vente'));
  assert.ok(c.includes('alt="Vente &quot;en ligne&quot;"'));
  assert.ok(C.aDesVisuels(b));
});

test('étape sans photo : un cadre neutre, pas d\'image cassée', () => {
  const c = C.chaineHtml({ chaine_valeur: [{ titre: 'Production' }] });
  assert.ok(c.includes('bpc-vide') && !c.includes('<img'));
});
