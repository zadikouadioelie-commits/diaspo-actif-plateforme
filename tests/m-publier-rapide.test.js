/* ===========================================================
   tests/m-publier-rapide.test.js — Bouton bordeaux « Publier » de l'accueil téléphone (2026-11-29)
   1. m.html charge le CSS et le script (avec ?v=) ; m.js pose l'emplacement et monte le bouton.
   2. Le bouton est bordeaux, ses cibles tactiles font ≥ 44 px, pas d'émoji, mouvement réduit respecté.
   3. Le module ouvre 4 choix, exige une légende (photo/vidéo) ou un titre + texte (article), réutilise ReelsCreer pour le Réel.
   4. Le serveur : branche video_direct vérifiée côté serveur (guid + jeton), refusée au compte « utilisateur », sans passer par l'adresse du client.
   5. Le compositeur historique ne laisse plus partir une photo sans légende (400 côté serveur).
   Lancer : node --test tests/m-publier-rapide.test.js
   =========================================================== */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const RACINE = path.join(__dirname, '..');
const lire = (rel) => fs.readFileSync(path.join(RACINE, rel), 'utf8');

test('P1 m.html charge la feuille et le script du bouton, après m.js', () => {
  const h = lire('m.html');
  assert.match(h, /assets\/m-publier-rapide\.css\?v=\d+\w*/);
  const iJs = h.indexOf('assets/m.js?'), iMod = h.indexOf('assets/m-publier-rapide.js?');
  assert.ok(iJs > 0 && iMod > iJs, 'le module doit venir après m.js');
});

test('P2 m.js pose l\'emplacement en tête d\'accueil et monte le bouton', () => {
  const s = lire('assets/m.js');
  assert.match(s, /el\.innerHTML = `<div id="home-pubrapide"><\/div>\$\{pubSlot\('homepage_top'\)\}/);
  assert.match(s, /MMods\.publierRapide\.monter\(\$\('#home-pubrapide'\)\)/);
});

test('P3 style : bordeaux, cibles tactiles, focus visible, mouvement réduit', () => {
  const c = lire('assets/m-publier-rapide.css');
  assert.match(c, /--pr-bordeaux:\s*#6E1230/i);
  assert.match(c, /\.pr-bouton\s*\{[^}]*min-height:\s*(2\d|3\d)px/s);               // pastille discrète
  assert.match(c, /\.pr-bouton::before\s*\{[^}]*inset:\s*-8px\s+-6px/s);          // zone tactile d'au moins 44 px
  assert.match(c, /\.pr-etincelle\s*\{[^}]*animation:\s*pr-brille/s);
  assert.match(c, /\.pr-etincelle\s*\{\s*animation:\s*none/s);                        // mouvement réduit
  assert.match(c, /\.pr-go\s*\{[^}]*min-height:\s*5\dpx/s);
  assert.match(c, /\.pr-retour\s*\{[^}]*width:\s*44px;\s*height:\s*44px/s);
  assert.match(c, /focus-visible/);
  assert.match(c, /prefers-reduced-motion/);
  assert.ok(!/[\u{1F300}-\u{1FAFF}]/u.test(lire('assets/m-publier-rapide.js')), 'pas d\'émoji comme pictogramme');
});

/* Module exécuté dans un faux navigateur minimal pour contrôler le menu et les règles de saisie. */
function monter(role) {
  const el = () => { const e = { innerHTML: '', hidden: false, dataset: {}, style: {}, children: [], onclick: null, set textContent(v) { this.innerHTML = String(v); }, get textContent() { return this.innerHTML; }, querySelectorAll() { return []; } }; return e; };
  const hote = el(); const sb = el(); const bouton = el();
  const calls = { sheet: 0, toast: [], api: [] };
  const document = {
    getElementById: (id) => (id === 'home-pubrapide' ? null : null),
    /* « #pr-brouillons » : le bouton d'accès aux brouillons, ajouté au menu le 2026-12-14 (menu() lui pose un onclick). */
    querySelector: (s) => (s === '#sheet .sb' ? sb : s === '#pr-brouillons' ? el() : null),
    head: { appendChild() {} },
    createElement: () => el(),
  };
  const sandbox = {
    window: {}, document, console, URL: { createObjectURL: () => 'blob:x' },
    uploadMedia: async () => '/uploads/x.jpg',
  };
  sandbox.window = sandbox;
  sandbox.window.MApp = {
    S: { me: { id: 1, role } }, api: async (u, o) => { calls.api.push([u, o]); return {}; }, esc: String, toast: (m, e) => calls.toast.push([m, e]),
    needLogin: async () => true, openSheet: (h) => { calls.sheet++; sb.innerHTML = h; return () => { }; }, refreshTab: () => { },
  };
  vm.createContext(sandbox);
  vm.runInContext(lire('assets/m-publier-rapide.js'), sandbox);
  return { sandbox, hote, sb, bouton, calls };
}

test('P4 le module s\'enregistre et construit le bouton « Publier »', () => {
  const { sandbox, hote } = monter('initiative');
  assert.ok(sandbox.window.MMods && sandbox.window.MMods.publierRapide, 'MMods.publierRapide absent');
  hote.querySelector = () => ({ set onclick(f) { } });
  sandbox.window.MMods.publierRapide.monter(hote);
  assert.match(hote.innerHTML, /class="pr-bouton"/);
  assert.match(hote.innerHTML, /Publier/);
  assert.match(hote.innerHTML, /class="pr-plume"/);          // petite illustration
  assert.match(hote.innerHTML, /pr-etincelle/);
  assert.ok(!/Photo · Vidéo · Article · Réel/.test(hote.innerHTML), 'plus de sous-titre : le bouton reste discret');
  assert.match(hote.innerHTML, /aria-label="Publier/);
});

test('P5 la feuille propose les 4 choix ; la vidéo est désactivée pour un compte Utilisateur', async () => {
  let { sandbox, sb } = monter('initiative');
  await sandbox.window.MMods.publierRapide.ouvrir();
  for (const k of ['photo', 'video', 'article', 'reel', 'articlevideo']) assert.match(sb.innerHTML, new RegExp('data-k="' + k + '"'));
  assert.ok(!/pr-off/.test(sb.innerHTML), 'vidéo et article vidéo ouverts à une initiative');
  ({ sandbox, sb } = monter('utilisateur'));
  await sandbox.window.MMods.publierRapide.ouvrir();
  assert.equal((sb.innerHTML.match(/pr-off/g) || []).length, 2, 'vidéo et article vidéo désactivés');
  assert.match(sb.innerHTML, /publiez un Réel/);
});

test('P6 règles de saisie : légende exigée (photo, vidéo) avec message visible au clic — pas un bouton muet —, titre + texte (article), adresse vidéo jamais fournie par le client', () => {
  const j = lire('assets/m-publier-rapide.js');
  /* Le bouton ne doit s'activer que sur le fichier choisi : sinon taper « Publier » juste après avoir
     choisi la photo/vidéo (sans légende) ne faisait RIEN de visible, le bouton désactivé ne déclenchant
     jamais son onclick — seul endroit où l'erreur de légende manquante s'affiche (bug réel signalé
     « sur téléphone il ne se passe rien », corrigé 2026-12-10). La légende reste exigée, mais au clic,
     avec un message. */
  assert.ok(j.includes("$('#pr-go').disabled = !fichier;"), 'photo : le bouton s’active dès la photo choisie (pas besoin de la légende pour cliquer)');
  assert.ok(j.includes("if (!legende) { erreur('Ajoutez une courte légende.'); return; }"), 'photo : la légende reste exigée au clic, avec un message visible');
  assert.ok(j.includes('fichier && diag && diag.ok && (!article || texteOk())'), 'vidéo simple : fichier contrôlé suffit à activer le bouton ; article vidéo : texte encore exigé pour activer');
  assert.ok(j.includes("if (!texteOk()) { erreur(article ? 'Ajoutez un titre et un texte (30 caractères au moins).' : 'Ajoutez une courte légende.'); return; }"), 'vidéo simple : la légende reste exigée au clic, avec un message visible');
  assert.ok(j.includes("$('#pr-titre').value.trim().length >= 3 && $('#pr-texte').value.trim().length >= 30"), 'article : titre + texte');
  assert.ok(j.includes('video_direct: preuve'));
  assert.ok(j.includes("pub_type: 'article_video', article_titre"));
  assert.ok(!/media_url:\s*(env|pret)/.test(j) && !/reel:\s*true/.test(j), 'le client ne fournit ni adresse vidéo ni marqueur reel');
  assert.ok(j.includes('window.ReelsCreer.ouvrir'));
  assert.ok(j.includes("usage: 'evenement'"));
  assert.ok(j.includes('envPret'), 'une vidéo déjà envoyée n’est pas renvoyée après un refus de publication');
});

test('P7 serveur : video_direct vérifié (guid + jeton + état prêt), refusé à l\'Utilisateur, sans doublon', () => {
  const s = lire('server/index.js');
  const i = s.indexOf('body.video_direct.guid');
  assert.ok(i > 0, 'branche video_direct absente');
  const bloc = s.slice(i - 400, i + 3200);
  assert.match(bloc, /user\.role \|\| ""\) === "utilisateur"\) return sendJSON\(res, 403/);
  assert.match(bloc, /R\.guidValide\(body\.video_direct\.guid\) \|\| !R\.jetonValide\(user\.id/);
  assert.match(bloc, /R\.etatVideo\(body\.video_direct\.guid, R\.SPEC_EVENEMENT\)/);
  assert.match(bloc, /etatV\.etat !== "pret"/);
  assert.match(bloc, /SEC\.rateLimit\(`fil-video-directe/);
  assert.match(bloc, /Cette vidéo est déjà publiée/);
  assert.match(s, /\(reelVerifie \|\| videoDirecteVerifiee\) \? null : validerMediasUtilisateur/);
});

test('P8 compositeur historique : une photo sans légende est refusée côté appareil (le serveur répondait 400)', () => {
  const s = lire('assets/m.js');
  assert.match(s, /if \(!texte\) \{ toast\('Ajoutez une courte légende à votre photo\.', true\); return; \}/);
});

test('P9 article vidéo : titre + texte exigés, vidéo vérifiée, SANS marqueur reel (hors Reels) mais dans le fil et les filtres Articles', () => {
  const s = lire('server/index.js');
  const i = s.indexOf('const veutArticleVideo');
  assert.ok(i > 0);
  const bloc = s.slice(i, i + 2600);
  assert.ok(bloc.includes('body.pub_type = "article_video"'));
  assert.ok(bloc.includes('titreAV.length < 3) return sendJSON(res, 400'));
  assert.ok(bloc.includes('texteAV.length < 30) return sendJSON(res, 400'));
  assert.ok(!/reel:\s*true/.test(bloc.slice(0, bloc.indexOf('videoDirecteVerifiee = true'))), 'jamais marqué reel : sinon il quitterait le fil');
  assert.ok(s.includes("p.pub_type IN ('article','article_video') OR p.type='article') AND (u.is_demo"));
  assert.ok(lire('server/fil-accueil.js').includes("p.pub_type IN ('article','article_video') OR p.type='article'"));
  assert.ok(lire('assets/app.js').includes('article_video:"🎬"'));
});

test('P10 « Actualités » à côté de « Publier » : accueil téléphone (#/actualites) et barre du haut du site (fil-actualite.html)', () => {
  const { sandbox, hote } = monter('initiative');
  hote.querySelector = () => ({ set onclick(f) { } });
  sandbox.window.MMods.publierRapide.monter(hote);
  assert.match(hote.innerHTML, /id="pr-actu" href="#\/actualites"/);
  assert.match(hote.innerHTML, /<b>Actualités<\/b>/);
  assert.match(hote.innerHTML, /aria-label="Actualités/);
  assert.ok(hote.innerHTML.indexOf('pr-ouvrir') < hote.innerHTML.indexOf('pr-actu'), 'Actualités vient après Publier');
  assert.ok(lire('assets/m.js').includes("else if (a === 'actualites') paneActus();"), 'la route #/actualites existe');
  assert.match(lire('assets/m-publier-rapide.css'), /\.pr-rangee\s*\{[^}]*display:\s*flex/s);
  const app = lire('assets/app.js');
  assert.match(app, /id="tb-actus" href="fil-actualite\.html"/);
  assert.ok(app.indexOf('${creerPubBtnHtml}') < app.indexOf('${actusBtnHtml}'), 'à côté de « Créer une publication »');
  assert.match(app, /\.tb-creer-pub,\.tb-actus\{display:none!important\}/);
});

test('P11 « Publier » et « Actualités » aussi sur le profil public (onglet Moi), identifiants uniques, rafraîchi après publication', () => {
  const m = lire('assets/m.js');
  assert.match(m, /<div id="moi-pubrapide"><\/div><div class="moi-bar">/, "emplacement posé dans l'onglet Moi");
  assert.match(m, /publierRapide\.monter\(\$\('#moi-pubrapide', el\)\)/, "bouton monté dans l'onglet Moi");
  assert.match(m, /\[pub, barre, reels\]\.forEach/, "posé sous l'en-tête, avec la barre Partager et les Reels");
  const mod = lire('assets/m-publier-rapide.js');
  assert.match(mod, /const sfx = hote\.id === 'moi-pubrapide' \? '-moi' : ''/, 'identifiants du second emplacement suffixés (page à deux hôtes)');
  assert.match(mod, /const apresPublication = \(\) => \{ refreshTab\('accueil'\); if \(S\.tab === 'moi'\) refreshTab\('moi'\); \}/);
  assert.match(mod, /function succes\(msg\) \{[^}]*apresPublication\(\)/);
  assert.match(mod, /onPublie: apresPublication/);
  assert.match(lire('assets/m-publier-rapide.css'), /#moi-pubrapide:empty/);
  assert.match(lire('m.html'), /assets\/m-publier-rapide\.js\?v=20261130[a-z]/, 'version anti-cache changée pour que les téléphones rechargent');
});

test('P12 « Publier » et « Actualités » aussi sur le profil public du SITE (les deux pages de profil), seulement sur son propre profil', () => {
  const pa = lire('assets/profil-accueil.js');
  assert.match(pa, /function monterBoutons\(el, o\)/);
  assert.match(pa, /monterBoutons: monterBoutons/, 'exporté dans window.ProfilAccueil');
  assert.match(pa, /data-pa-pub="publier"/);
  assert.match(pa, /href="fil-actualite\.html"[\s\S]{0,300}Actualités<\/span>/, 'Actualités mène au fil d\'actualité');
  assert.match(pa, /window\.Posts\.openModal\(\)/, 'Publier ouvre le compositeur du site');
  assert.match(pa, /sc\.src = '\/assets\/posts\.js'/, 'charge le compositeur s\'il manque');
  assert.match(pa, /\.pa-pub-btn\{[^']*min-height:44px/, 'cible tactile de 44 px');
  assert.match(pa, /prefers-reduced-motion:reduce\)\{\.pa-pub-btn/, 'mouvement réduit respecté');
  /* Page de profil des utilisateurs (carte-diaspoactif.js) : hôte créé au-dessus de la bande de Reels, dans le mode « son profil » seulement. */
  const carte = lire('assets/carte-diaspoactif.js');
  assert.match(carte, /mBtn\.id = 'cda-accueil-boutons'/);
  assert.match(carte, /monterBoutons\(mBtn, \{ moi \}\)/);
  assert.ok(carte.indexOf('monterBoutons(mBtn') < carte.indexOf('window.ProfilAccueil.monterReels(mReels'), 'les boutons passent avant les Reels');
  assert.ok(carte.indexOf('monterBoutons(mBtn') > carte.indexOf('if (modeAccueil) {'), 'seulement quand modeAccueil (son propre profil)');
  /* Page de profil des initiatives et organismes (profil-app.html) : hôte avant la bande de Reels, seulement pour le titulaire. */
  const app = lire('profil-app.html');
  assert.match(app, /isOwn && window\.ProfilAccueil \? '<div id="pa-boutons-top"><\/div><div id="pa-reels-top"><\/div>'/);
  assert.match(app, /monterBoutons\(document\.getElementById\('pa-boutons-top'\), \{ moi: CU \}\)/);
  assert.match(app, /profil-accueil\.js\?v=20261130a/);
  assert.match(app, /carte-diaspoactif\.js\?v=9/);
});
