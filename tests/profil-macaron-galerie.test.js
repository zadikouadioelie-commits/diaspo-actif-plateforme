/* ===========================================================
   tests/profil-macaron-galerie.test.js — macaron d'affiliation officielle + galerie de profil avec fichiers (2026-12-19)
   1. Toute affiliation à Diaspo'Actif Officiel affiche le macaron « Membre » à la place du logo de l'initiative (serveur + carte du profil).
   2. La galerie accepte photos ET vidéos (titre, légende) ; les adresses dangereuses sont refusées côté serveur.
   3. Les vidéos de galerie ont leurs propres règles (5 min, 500 Mo) choisies par le serveur.
   Lancer : node --test tests/profil-macaron-galerie.test.js
   =========================================================== */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const racine = path.join(__dirname, '..');
const lire = f => fs.readFileSync(path.join(racine, f), 'utf8').replace(/\r\n/g, '\n');

test('le macaron existe et le serveur le donne à toute affiliation officielle', () => {
  assert.ok(fs.statSync(path.join(racine, 'assets/profil-macaron-membre-diaspoactif.webp')).size > 10000);
  const src = lire('server/index.js');
  assert.match(src, /const MACARON_MEMBRE_DIASPOACTIF = '\/assets\/profil-macaron-membre-diaspoactif\.webp'/);
  const emplois = src.match(/badge_image: \(officielleId != null && Number\(a\.initiative_id\) === Number\(officielleId\)\) \? MACARON_MEMBRE_DIASPOACTIF/g) || [];
  assert.equal(emplois.length, 2, 'profil public ET statut-lot des cartouches');
});

test('la carte du profil affiche le macaron pour l\'affiliation officielle (badge du nom, sans repli sur assets/logo.png)', () => {
  const src = lire('assets/carte-diaspoactif.js');
  assert.match(src, /const icone = officiel\n\s+\? `<img class="cda-macaron" src="assets\/profil-macaron-membre-diaspoactif\.webp"/);
  assert.doesNotMatch(src, /officiel\n\s+\? `<img src="assets\/logo\.png"/);
});

function nettoyerGalerie() {
  const src = lire('server/index.js');
  const m = /function nettoyerGalerie\(g\) \{[\s\S]*?\n\}\n/.exec(src);
  assert.ok(m, 'nettoyerGalerie introuvable');
  return new Function(m[0] + '; return nettoyerGalerie;')();
}

test('galerie : photos et vidéos gardées avec titre et légende, adresses dangereuses refusées', () => {
  const n = nettoyerGalerie();
  const r = n([
    { id: 'a', url: 'https://cdn.exemple.com/p.jpg', titre: 'Titre', caption: 'Légende' },
    { id: 'b', url: 'https://vz-x.b-cdn.net/g/play_720p.mp4', titre: 'Vidéo', type: 'video', miniature: 'https://vz-x.b-cdn.net/g/thumbnail.jpg' },
    { url: 'javascript:alert(1)' }, { url: 'data:text/html,x' }, { url: 'https://a.fr/x y' }, { url: '' }, null, 42,
    'https://cdn.exemple.com/ancienne-photo.jpg',
  ]);
  assert.equal(r.length, 3);
  assert.deepEqual(r[0], { id: 'a', url: 'https://cdn.exemple.com/p.jpg', titre: 'Titre', caption: 'Légende' });
  assert.equal(r[1].type, 'video'); assert.equal(r[1].miniature, 'https://vz-x.b-cdn.net/g/thumbnail.jpg');
  assert.equal(r[2].url, 'https://cdn.exemple.com/ancienne-photo.jpg');
  assert.deepEqual(n('pas un tableau'), []);
  assert.equal(n(Array.from({ length: 100 }, (_, i) => ({ url: 'https://a.fr/' + i }))).length, 60);
  assert.equal(n([{ url: 'https://a.fr/1', titre: 'x'.repeat(500) }])[0].titre.length, 120);
});

test('vidéo de galerie : règles propres, choisies par le serveur', () => {
  const R = require('../server/reels-upload');
  assert.equal(R.SPEC_GALERIE.duree_max, 300);
  assert.equal(R.SPEC_GALERIE.taille_max_mo, 500);
  assert.equal(R.SPEC_GALERIE.duree_reel, null);
  assert.deepEqual(R.SPEC_GALERIE.extensions, ['mp4', 'mov']);
  assert.match(lire('server/reels-upload.js'), /usage === "galerie" \? SPEC_GALERIE/);
});

test('la page profil charge l\'envoi de fichiers, la fenêtre remplace les boîtes « URL de la photo »', () => {
  const html = lire('profil-app.html');
  assert.match(html, /assets\/reels-upload\.js/);
  assert.match(html, /assets\/profil-galerie-envoi\.js/);
  assert.doesNotMatch(html, /prompt\("URL de la photo/);
  assert.match(html, /GalerieEnvoi\.ouvrir\(/);
  const fen = lire('assets/profil-galerie-envoi.js');
  assert.match(fen, /type="file" id="pge-fichiers" multiple accept=/);
  assert.match(fen, /placeholder="Titre \(facultatif\)"/);
  assert.match(fen, /placeholder="Légende \(facultatif\)"/);
  assert.match(lire('assets/galerie-lightbox.js'), /<video src=/);
});
