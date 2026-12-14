/* ===========================================================
   tests/partage-publication-apercu.test.js — aperçu d'une publication partagée + barre d'accueil du lien (2026-12-14)
   « Nom de l'auteur vous invite à découvrir son actualité : titre », début du texte, miniature de l'élément conservée (jamais d'image vide),
   et barre Accueil / Créer mon compte / Reels (site + appli téléphone) pour la personne arrivée par un lien partagé.
   Lancer : node --test tests/partage-publication-apercu.test.js
   =========================================================== */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const P = require('../server/partage-publication');

const racine = path.join(__dirname, '..');
const src = fs.readFileSync(path.join(racine, 'server', 'index.js'), 'utf8');
const page = fs.readFileSync(path.join(racine, 'fil-actualite-app.html'), 'utf8');

test('P1 le titre porte le nom de l\'auteur et l\'invitation à découvrir', () => {
  const t = P.titreApercuPublication('Association Les Ponts du Sahel', 'Collecte de fournitures scolaires');
  assert.ok(t.startsWith('Association Les Ponts du Sahel vous invite à découvrir son actualité'));
  assert.ok(t.length <= P.MAX_TITRE);
  assert.match(P.titreApercuPublication('Awa', 'Bonjour'), /^Awa vous invite à découvrir son actualité : Bonjour$/);
});

test('P2 le titre ne dépasse jamais la longueur limite, même avec un long titre ou un long nom', () => {
  const long = 'x'.repeat(300);
  assert.ok(P.titreApercuPublication('Awa', long).length <= P.MAX_TITRE);
  assert.ok(P.titreApercuPublication('Awa', long).endsWith('…'));
  assert.ok(P.titreApercuPublication('N'.repeat(200), 'Titre').length <= P.MAX_TITRE + 1);
});

test('P3 sans titre ou sans nom, l\'aperçu reste lisible', () => {
  assert.equal(P.titreApercuPublication('Awa', ''), 'Awa vous invite à découvrir son actualité');
  assert.match(P.titreApercuPublication('', 'Salut'), /^Diaspo'Actif vous invite à découvrir son actualité : Salut$/);
});

test('P4 la description retire les balises et ne répète pas le titre', () => {
  assert.equal(P.descriptionApercuPublication('<p>Titre</p> Voici le texte **important**', 'Titre'), 'Voici le texte important');
  assert.ok(P.descriptionApercuPublication('a'.repeat(500), '').length <= P.MAX_DESCRIPTION);
  assert.match(P.descriptionApercuPublication('', ''), /Une publication sur Diaspo'Actif/);
});

test('P5 le serveur utilise ces fonctions pour ?post= et garde la miniature de l\'élément (urlApercuPost) avec repli sur une vraie image', () => {
  assert.match(src, /const PartagePublication = require\("\.\/partage-publication"\)/);
  assert.match(src, /PartagePublication\.titreApercuPublication\(p\.auteur_nom/);
  assert.match(src, /PartagePublication\.descriptionApercuPublication\(/);
  const bloc = src.slice(src.indexOf('} else if (!estCR && parsed.query.post) {'));
  assert.match(bloc.slice(0, 1800), /const image = await urlApercuPost\(p, base\)/);
  // chaîne d'image : miniature perso → vidéo → photo → photo du compte → image générique : jamais vide
  const f = src.slice(src.indexOf('async function urlApercuPost'), src.indexOf('async function urlApercuPost') + 1400);
  assert.match(f, /return defaut;/);
  assert.match(f, /photo_url/);
  assert.match(f, /logo_url/);
});

test('B1 la barre d\'accueil existe : Accueil, Créer mon compte (non connecté), Reels', () => {
  assert.match(page, /function montrerBarrePartage\(postId\)/);
  assert.match(page, /href="index\.html">🏠 Accueil/);
  assert.match(page, /\(currentUser \? '' : '<a class="dbp-btn dbp-or" href="inscription\.html\?redirect='/);
  assert.match(page, /<button type="button" class="dbp-btn" id="dbp-reels">🎬 Reels<\/button>/);
  assert.match(page, /window\.Reels\.ouvrir\(\)/);
  assert.ok(!/Voir toutes les actualités<\/a>/.test(page), 'le bouton « Voir toutes les actualités » est remplacé par Reels');
});

test('B4 les trois boutons restent alignés sur UNE ligne, y compris sur petit écran', () => {
  assert.match(page, /#da-barre-partage\{[^}]*flex-wrap:nowrap/);
  assert.match(page, /\.dbp-btn\{[^}]*white-space:nowrap/);
  assert.match(page, /@media\(max-width:400px\)\{#da-barre-partage\{gap:6px/);
});

test('M1 appli téléphone : même barre en bas de la publication partagée (Accueil · Créer mon compte · Reels) + autres actualités', () => {
  const mjs = fs.readFileSync(path.join(__dirname, '..', 'assets', 'm.js'), 'utf8');
  const f = mjs.slice(mjs.indexOf('async function panePost(id)'), mjs.indexOf('/* Action par défaut de tous les comptes-rendus'));
  assert.match(f, /const pied = S\.me \? ''/, 'barre réservée aux visiteurs non connectés');
  assert.match(f, /href="#\/accueil">🏠 Accueil<\/a>/);
  assert.match(f, />Créer mon compte<\/a>/);
  assert.match(f, /id="pp-reels">🎬 Reels<\/button>/);
  assert.match(f, /MediaViewer\.openReels\(MV_OPTS\)/);
  assert.match(f, /setPane\('Publication', [^;]*, pied\);/);
  assert.match(f, /AUTRES ACTUALITÉS/);
  assert.match(f, /\/api\/fil\?mode=tous&page=1&limit=14/);
});

test('S1 le défilement continue sur le fil général quand les publications du compte sont épuisées', () => {
  const f = page.slice(page.indexOf('async function chargerSequenceCompte'), page.indexOf('/* ── Colonne droite : comptes suggérés'));
  assert.match(f, /let phaseFil = false, pageFil = 1;/);
  assert.match(f, /fetch\(`\/api\/fil\?mode=\$\{feedMode\}&page=\$\{pageFil\}&limit=15`/);
  assert.match(f, /Posts\.setDetailSequence\(premiers/);
});

test('B2 la barre n\'apparaît que pour un lien partagé (r) ou un visiteur non connecté, et seulement avec ?post=', () => {
  assert.match(page, /if \(postId && \(urlParams\.get\('r'\) \|\| !currentUser\)\) montrerBarrePartage\(postId\);/);
});

test('B3 la barre passe au-dessus de la vue détaillée sans cacher le champ de commentaire (place réservée)', () => {
  assert.match(page, /#da-barre-partage\{position:fixed;[^}]*z-index:1300/);
  assert.match(page, /body\.da-barre-partage \.posts-modal-overlay\.pd-overlay\{padding-bottom:calc\(var\(--dbp-h,64px\) \+ 8px\);?\}/);
  assert.match(page, /setProperty\('--dbp-h'/);
});
