/* ===========================================================
   tests/photo-publication-mobile.test.js — photo d'une publication, téléphone ET ordinateur (2026-11-29)
   Une photo de téléphone pèse souvent 4 à 12 Mo ; au-delà de 4,5 Mo l'hébergeur répond 413
   (FUNCTION_PAYLOAD_TOO_LARGE) avant même d'atteindre le serveur : la photo s'affichait dans
   l'aperçu mais la publication échouait. Le formulaire doit donc réduire la photo avant l'envoi.
   Lancer : node --test tests/photo-publication-mobile.test.js
   =========================================================== */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const m = fs.readFileSync(path.join(__dirname, '..', 'assets', 'm.js'), 'utf8');
const bloc = m.slice(m.indexOf('function ouvrirComposerPublication()'), m.indexOf('ÉVÉNEMENTS\n') > 0 ? m.indexOf('ÉVÉNEMENTS\n') : undefined);

test('PP1 la photo est réduite (compressIfImage) avant d\'être envoyée', () => {
  assert.match(bloc, /compressIfImage\(photoFile, 1600, 1600, 0\.85\)/);
  assert.match(bloc, /uploadMedia\(aEnvoyer, 'post'\)/);
  assert.ok(!/uploadMedia\(photoFile, 'post'\)/.test(bloc), 'envoi de la photo brute');
});

test('PP2 une photo encore trop lourde après réduction est refusée avec un texte clair, avant tout envoi', () => {
  assert.match(bloc, /aEnvoyer\.size > 4 \* 1024 \* 1024\) throw new Error\('Cette photo est trop lourde/);
});

test('PP3 un refus 413/504 de l\'hébergeur est expliqué, et le bouton redevient « Publier »', () => {
  assert.match(bloc, /\(413\|504\)/);
  assert.match(bloc, /go\.disabled = false; go\.textContent = 'Publier'/);
});

test('PP4 le plafond du fichier brut est large (30 Mo) puisque la réduction le ramène à quelques centaines de Ko', () => {
  assert.match(bloc, /f\.size > 30 \* 1024 \* 1024/);
});

/* ── Site ordinateur (assets/posts.js, Posts.uploadMediaFile) — même plafond de l'hébergeur ── */
const posts = fs.readFileSync(path.join(__dirname, '..', 'assets', 'posts.js'), 'utf8');
const blocPosts = posts.slice(posts.indexOf('async uploadMediaFile('), posts.indexOf('renderMediasList() {'));

test('PD1 ordinateur : la photo est réduite (compressIfImage) avant l\'envoi, un petit GIF reste tel quel', () => {
  assert.match(blocPosts, /type === 'image' && !\(file\.type === 'image\/gif' && file\.size <= 4 \* 1024 \* 1024\)/);
  assert.match(blocPosts, /compressIfImage\(file, 1600, 1600, 0\.85\)/);
  assert.match(blocPosts, /fd\.append\(fieldNames\[type\] \|\| 'file', aEnvoyer\)/);
  assert.ok(!/fd\.append\(fieldNames\[type\] \|\| 'file', file\)/.test(blocPosts), 'envoi de la photo brute');
});

test('PD2 ordinateur : une photo encore trop lourde après réduction est refusée avec un texte clair', () => {
  assert.match(blocPosts, /aEnvoyer\.size > 4 \* 1024 \* 1024\) throw new Error\('Cette photo est trop lourde/);
});

test('PD3 ordinateur : un refus 413/504 en texte brut est expliqué au lieu d\'une erreur de lecture JSON', () => {
  assert.match(blocPosts, /try \{ data = await resp\.json\(\); \} catch/);
  assert.match(blocPosts, /resp\.status === 413 \|\| resp\.status === 504/);
  assert.match(blocPosts, /La photo n’a pas pu être envoyée \(trop lourde\)/);
});

/* ── Bouton bordeaux « Publier » du téléphone (assets/m-publier-rapide.js) : photo ET image d'article ── */
const rapide = fs.readFileSync(path.join(__dirname, '..', 'assets', 'm-publier-rapide.js'), 'utf8');

test('PR1 « Publier » : la photo et l\'image de couverture d\'un article sont réduites avant l\'envoi', () => {
  assert.match(rapide, /uploadMedia\(await alleger\(fichier\), 'post'\)/);
  assert.match(rapide, /uploadMedia\(await alleger\(couverture\), 'post'\)/);
  assert.match(rapide, /compressIfImage\(f, 1600, 1600, 0\.85\)/);
  assert.ok(!/uploadMedia\((fichier|couverture), 'post'\)/.test(rapide), 'envoi d\'une photo brute');
});

test('PR2 « Publier » : photo encore trop lourde refusée en clair, refus 413/504 expliqué, plafond brut large', () => {
  assert.match(rapide, /f\.size > 4 \* 1024 \* 1024\) throw new Error\('Cette photo est trop lourde/);
  assert.ok(rapide.includes('(413|504)'), 'refus 413/504 non expliqué');
  assert.match(rapide, /f\.size > 30 \* 1024 \* 1024\) \{ erreur\('Photo trop lourde \(30 Mo au plus\)/);
});

/* ── Réduction progressive partagée (assets/upload-media.js) + Good Deal + serveur (2026-11-30, ONG Compassion du Christ) ── */
const media = fs.readFileSync(path.join(__dirname, '..', 'assets', 'upload-media.js'), 'utf8');
const gd = fs.readFileSync(path.join(__dirname, '..', 'assets', 'good-deal.js'), 'utf8');
const serveur = fs.readFileSync(path.join(__dirname, '..', 'server', 'index.js'), 'utf8');

test('PG1 reduirePourEnvoi essaie plusieurs réductions de plus en plus fortes et laisse un petit GIF intact', () => {
  assert.match(media, /async function reduirePourEnvoi\(file, maxOctets = 4 \* 1024 \* 1024\)/);
  assert.match(media, /\[\[1600, 0\.85\], \[1400, 0\.75\], \[1200, 0\.65\], \[1000, 0\.55\]\]/);
  assert.match(media, /image\/gif' && file\.size <= maxOctets\) return file/);
});

test('PG2 les trois formulaires de publication utilisent la réduction progressive (repli sur compressIfImage)', () => {
  assert.match(bloc, /await reduirePourEnvoi\(photoFile\)/);
  assert.match(blocPosts, /await reduirePourEnvoi\(file\)/);
  assert.match(rapide, /await reduirePourEnvoi\(f\)/);
});

test('PG3 image de couverture d\'un article : plafond brut de 30 Mo (plus 10 Mo)', () => {
  assert.match(rapide, /f\.size > 30 \* 1024 \* 1024\) \{ erreur\('Image trop lourde \(30 Mo au plus\)/);
  assert.ok(!/10 \* 1024 \* 1024/.test(rapide), 'plafond de 10 Mo resté');
});

test('PG4 Good Deal : les photos sont réduites avant l\'envoi (elles partaient brutes, 413 au-delà de 4,5 Mo), plafond brut 30 Mo', () => {
  assert.match(gd, /fi\.size > 30 \* 1024 \* 1024/);
  assert.match(gd, /window\.reduirePourEnvoi\(fi\)/);
  assert.match(gd, /fd\.append\('file', fic\)/);
  assert.ok(!/fd\.append\('file', fi\)/.test(gd), 'photo brute envoyée');
  const page = fs.readFileSync(path.join(__dirname, '..', 'good-deal-app.html'), 'utf8');
  assert.match(page, /upload-media\.js[^>]*><\/script>\s*<script src="assets\/good-deal\.js/);
});

test('PG5 serveur : /api/upload/post accepte jusqu\'à 30 Mo en entrée (il recompresse lui-même)', () => {
  const b = serveur.slice(serveur.indexOf('route("POST", "/api/upload/post"'), serveur.indexOf('route("POST", "/api/upload/produit"'));
  assert.match(b, /file\.buffer\.length > 30 \* 1024 \* 1024/);
});
