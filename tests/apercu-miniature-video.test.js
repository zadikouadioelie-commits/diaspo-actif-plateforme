/* ===========================================================
   tests/apercu-miniature-video.test.js — Miniature automatique des publications vidéo dans l'aperçu des liens partagés (2026-11-29)
   1. Chaîne d'image d'une publication : miniature choisie → image prise dans la vidéo (guid Bunny, même ancienne publication) → photo → photo du compte → image du site.
   2. Une miniature choisie n'est acceptée que si elle vient de NOTRE envoi d'image (jamais une adresse libre, data:, ..).
   3. L'image de l'hébergeur vidéo passe par notre adresse (/api/fil/<id>/apercu.jpg), uniquement pour l'hébergeur configuré.
   4. Câblage : serveur (reel + vidéo directe + article vidéo), module client, Reels, téléphone ; profils et comptes sans logo si une photo existe.
   Lancer : node --test tests/apercu-miniature-video.test.js
   =========================================================== */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const RACINE = path.join(__dirname, '..');
const lire = (rel) => fs.readFileSync(path.join(RACINE, rel), 'utf8');
const SRC = lire('server/index.js');

/* On extrait les fonctions pures du serveur (sans le démarrer) pour les exécuter pour de vrai. */
function charger(env, db) {
  const a = SRC.indexOf('const CDN_MEDIAS_URL'), b = SRC.indexOf('route("GET", "/api/fil/:id/apercu.jpg"');
  assert.ok(a > 0 && b > a, 'bloc introuvable');
  const bac = { process: { env }, URL, db: db || { prepare: () => ({ get: async () => null }) } };
  vm.createContext(bac);
  vm.runInContext(SRC.slice(a, b) + '\nthis.f = { miniaturePersoValide, imageBruteApercuPost, urlApercuPost };', bac);
  return bac.f;
}
const GUID = '7a1155b3-b957-4584-b0ba-89d2b4bbb86f';
const ENV = { BUNNY_STREAM_HOSTNAME: 'vz-test-123.b-cdn.net', BUNNY_CDN_URL: 'https://diaspoactif-media.b-cdn.net' };

test('A1 vidéo avec miniature choisie : c\'est elle qui sert', () => {
  const { imageBruteApercuPost } = charger(ENV);
  const p = { medias: JSON.stringify([{ type: 'video', url: `https://vz-test-123.b-cdn.net/${GUID}/play_720p.mp4`, guid: GUID, poster: 'https://diaspoactif-media.b-cdn.net/posts/ma-miniature.jpg', miniature_perso: true }]) };
  assert.equal(imageBruteApercuPost(p), 'https://diaspoactif-media.b-cdn.net/posts/ma-miniature.jpg');
});

test('A2 vidéo sans miniature enregistrée : image prise par l\'hébergeur, retrouvée par le guid — et même pour une ANCIENNE publication sans guid noté', () => {
  const { imageBruteApercuPost } = charger(ENV);
  assert.equal(imageBruteApercuPost({ medias: JSON.stringify([{ type: 'video', url: 'x', guid: GUID }]) }), `https://vz-test-123.b-cdn.net/${GUID}/thumbnail.jpg`);
  assert.equal(imageBruteApercuPost({ medias: JSON.stringify([{ type: 'video', url: `https://vz-test-123.b-cdn.net/${GUID}/play_720p.mp4` }]) }), `https://vz-test-123.b-cdn.net/${GUID}/thumbnail.jpg`);
  assert.equal(imageBruteApercuPost({ medias: '[]', media_url: `https://vz-test-123.b-cdn.net/${GUID}/play_480p.mp4`, media_type: 'video' }), `https://vz-test-123.b-cdn.net/${GUID}/thumbnail.jpg`);
});

test('A3 poster déjà présent (Reel) gagne ; photo seule : la photo ; rien : null', () => {
  const { imageBruteApercuPost } = charger(ENV);
  assert.equal(imageBruteApercuPost({ medias: JSON.stringify([{ type: 'video', url: 'https://x/v.mp4', poster: 'https://x/p.jpg' }]) }), 'https://x/p.jpg');
  assert.equal(imageBruteApercuPost({ medias: JSON.stringify([{ type: 'image', url: 'https://x/a.jpg' }]) }), 'https://x/a.jpg');
  assert.equal(imageBruteApercuPost({ medias: '[]' }), null);
  /* vidéo + photo : la vidéo (sa miniature) passe devant */
  assert.equal(imageBruteApercuPost({ medias: JSON.stringify([{ type: 'image', url: 'https://x/a.jpg' }, { type: 'video', url: 'https://x/v.mp4', poster: 'https://x/p.jpg' }]) }), 'https://x/p.jpg');
});

test('A4 miniature choisie : seulement notre CDN d\'images ou /uploads ; refus des adresses libres, data: et ..', () => {
  const { miniaturePersoValide: v } = charger(ENV);
  assert.equal(v('https://diaspoactif-media.b-cdn.net/posts/a_b-1.jpg'), 'https://diaspoactif-media.b-cdn.net/posts/a_b-1.jpg');
  assert.equal(v('/uploads/posts/a.jpg'), '/uploads/posts/a.jpg');
  for (const mauvais of ['https://evil.example/p.jpg', 'data:image/png;base64,AAAA', 'https://diaspoactif-media.b-cdn.net/posts/../x.jpg', 'https://diaspoactif-media.b-cdn.net/avatars/a.jpg', '', null, 'javascript:alert(1)', 'https://diaspoactif-media.b-cdn.net/posts/a.jpg"onerror=']) assert.equal(v(mauvais), null, String(mauvais));
});

test('A5 aperçu : l\'image de l\'hébergeur vidéo passe par notre adresse ; sinon l\'adresse directe ; sinon la photo du compte ; le logo du site en dernier', async () => {
  const base = 'https://diaspoactif.com';
  const f1 = charger(ENV);
  assert.equal(await f1.urlApercuPost({ id: 36, medias: JSON.stringify([{ type: 'video', url: 'x', guid: GUID }]) }, base), `${base}/api/fil/36/apercu.jpg`);
  assert.equal(await f1.urlApercuPost({ id: 5, medias: JSON.stringify([{ type: 'image', url: 'https://x/a.jpg' }]) }, base), 'https://x/a.jpg');
  assert.equal(await f1.urlApercuPost({ id: 6, medias: JSON.stringify([{ type: 'video', url: 'x', poster: 'https://diaspoactif-media.b-cdn.net/posts/m.jpg' }]) }, base), 'https://diaspoactif-media.b-cdn.net/posts/m.jpg');
  const dbCompte = { prepare: () => ({ get: async () => ({ photo_url: 'https://diaspoactif-media.b-cdn.net/avatars/moi.jpg', role: 'utilisateur' }) }) };
  assert.equal(await charger(ENV, dbCompte).urlApercuPost({ id: 7, auteur_id: 1, medias: '[]' }, base), 'https://diaspoactif-media.b-cdn.net/avatars/moi.jpg');
  assert.equal(await f1.urlApercuPost({ id: 8, auteur_id: 1, medias: '[]' }, base), `${base}/assets/og-image.png`);
});

test('A6 serveur : le relais n\'atteint que l\'hébergeur vidéo configuré ; la page partagée utilise la nouvelle chaîne ; miniature_url acceptée (Reel, vidéo, article vidéo)', () => {
  const i = SRC.indexOf('route("GET", "/api/fil/:id/apercu.jpg"');
  const bloc = SRC.slice(i, i + 1900);
  assert.ok(bloc.includes('hoteRaw !== hote'), 'filtre sur l\'hôte');
  assert.ok(bloc.includes('Referer: base + "/"'));
  assert.ok(bloc.includes('["archive", "brouillon", "programme"]'), 'seulement le public publié');
  assert.ok(SRC.includes('const image = await urlApercuPost(p, base);'));
  assert.equal((SRC.match(/miniaturePersoValide\(body\.miniature_url\)/g) || []).length, 2, 'Reel + vidéo directe (l\'article vidéo passe par la vidéo directe)');
});

test('A7 profils et comptes : photo/bannière/logo avant le logo du site', () => {
  assert.ok(SRC.includes("image = imageAbs(init.vitrine_banniere_url) || imageAbs(init.logo_url) || imageAbs(u && u.photo_url) || `${base}/assets/logo.png`;   /* 2026-11-29"));
  assert.ok(SRC.includes('image = imageAbs(u.photo_url) || imageAbs(u.banner_url) || `${base}/assets/logo.png`;'));
  assert.ok(SRC.includes('photo_url, banner_url, titre_pro, ville, pays, compte_masque FROM users'));
});

test('A8 client : module de miniature, branché sur le téléphone et sur les Reels (cache renouvelé)', () => {
  const m = lire('assets/miniature-video.js');
  assert.ok(m.includes("'image/jpeg'") && m.includes('toBlob') && m.includes("type=\"range\"") && m.includes('Choisir ma propre image'));
  assert.ok(m.includes("uploadMedia(aEnvoyer, 'post')"));
  const p = lire('assets/m-publier-rapide.js');
  assert.equal((p.match(/miniature_url: miniatureUrl/g) || []).length, 2);
  assert.ok(p.includes('id="pr-miniature"') && p.includes('MiniatureVideo.monter'));
  const r = lire('assets/reels-creer.js');
  assert.ok(r.includes('miniature_url: miniatureUrl') && r.includes('id=\\"rc-miniature\\"') || r.includes('rc-miniature'));
  for (const f of ['assets/m.js', 'assets/media-viewer.js', 'assets/profil-accueil.js', 'assets/reels-profil.js']) assert.ok(lire(f).includes('reels-creer.js?v=20261129a'), f);
});
