/* ===========================================================
   tests/good-deal.test.js — Good Deal, le marché solidaire (2026-11-29)
   1. Catégories automatiques : « Textile », « textile », « textiles », « TEXTILE » = une seule catégorie ; « Textile enfant » reste à part.
   2. Pays / villes : accents et casse ignorés ; les pays courants sont écrits proprement.
   3. Une annonce est validée (type, titre, description, catégorie libre, prix, lieu) avant d'entrer en base.
   4. Les fichiers de la page existent, l'accès « Good Deal » est dans la barre et le menu téléphone.
   Lancer : node --test tests/good-deal.test.js
   =========================================================== */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const gd = require('../server/good-deal.js');
const racine = path.join(__dirname, '..');
const lire = (f) => fs.readFileSync(path.join(racine, f), 'utf8');

test('catégories : singulier, pluriel, casse et accents donnent la même clé', () => {
  const cle = gd.cleCategorie('Textile');
  assert.ok(cle);
  for (const v of ['textile', 'TEXTILE', 'Textiles', '  textiles  ', 'Téxtile'.replace('é', 'e')]) assert.equal(gd.cleCategorie(v), cle, v);
  assert.notEqual(gd.cleCategorie('Textile enfant'), cle);
  assert.equal(gd.cleCategorie('Éducation'), gd.cleCategorie('education'));
});

test('normaliser : accents, ponctuation et espaces', () => {
  assert.equal(gd.normaliser("  Été à L'ÉCOLE!! "), 'ete a l ecole');
  assert.equal(gd.normaliser(null), '');
});

test('lieux : clé sans accent, pays courants écrits proprement', () => {
  assert.equal(gd.cleLieu("Côte d'Ivoire"), 'cote d ivoire');
  assert.equal(gd.cleLieu('PARIS'), gd.cleLieu('paris'));
  assert.equal(gd.paysCanonique('cote d ivoire'), "Côte d'Ivoire");
  assert.equal(gd.paysCanonique('france'), 'France');
  assert.equal(gd.paysCanonique('Narnia'), 'Narnia');
});

test('recherche : le pluriel retrouve le singulier', () => {
  assert.equal(gd.singulier('chaussettes'), 'chaussette');
});

test('lireAnnonce : une annonce valide est normalisée', () => {
  const r = gd.lireAnnonce({ type: 'vends', titre: 'Lot de chaussettes', description: 'Une description assez longue', categorie: 'Textile', prix_mode: 'montant', prix: '12,5', pays: 'france', ville: 'Lyon' });
  assert.equal(r.err, undefined);
  assert.equal(r.v.prix, 12.5);
  assert.equal(r.v.devise, 'EUR');
  assert.equal(r.v.pays, 'France');
  assert.equal(r.v.categorie_cle, gd.cleCategorie('textile'));
  assert.match(r.v.recherche, /chaussettes/);
});

test('lireAnnonce : « À discuter » = pas de prix, « Gratuit » = 0', () => {
  const base = { type: 'recherche', titre: 'Cours de maths', description: 'Niveau lycée, deux heures par semaine', categorie: 'Éducation', pays: 'France', ville: 'Paris' };
  assert.equal(gd.lireAnnonce({ ...base, prix_mode: 'discuter' }).v.prix, null);
  assert.equal(gd.lireAnnonce({ ...base, prix_mode: 'discuter' }).v.devise, '');
  assert.equal(gd.lireAnnonce({ ...base, prix_mode: 'gratuit' }).v.prix, 0);
});

test('lireAnnonce : les champs obligatoires sont exigés, avec un message clair', () => {
  const ok = { type: 'vends', titre: 'Un titre', description: 'Une description assez longue', categorie: 'Textile', pays: 'France', ville: 'Lyon' };
  assert.match(gd.lireAnnonce({ ...ok, type: 'x' }).err, /vente, don, échange/);
  assert.match(gd.lireAnnonce({ ...ok, titre: 'ab' }).err, /titre/i);
  assert.match(gd.lireAnnonce({ ...ok, description: 'court' }).err, /Décrivez/);
  assert.match(gd.lireAnnonce({ ...ok, categorie: 'a' }).err, /catégorie/i);
  assert.match(gd.lireAnnonce({ ...ok, pays: '' }).err, /pays/i);
  assert.match(gd.lireAnnonce({ ...ok, ville: '' }).err, /ville/i);
  assert.match(gd.lireAnnonce({ ...ok, prix_mode: 'montant', prix: 'abc' }).err, /prix/i);
  assert.match(gd.lireAnnonce({ ...ok, prix_mode: 'montant', prix: '-5' }).err, /prix/i);
});

test('lireAnnonce : au plus 5 photos, uniquement des adresses de photo valides', () => {
  const ok = { type: 'vends', titre: 'Un titre', description: 'Une description assez longue', categorie: 'Textile', pays: 'France', ville: 'Lyon' };
  const photos = ['javascript:alert(1)', 'data:text/html,x', ...Array.from({ length: 8 }, (_, i) => `https://diaspoactif-media.b-cdn.net/posts/${i}.jpg`)];
  const r = gd.lireAnnonce({ ...ok, photos });
  assert.ok(r.v.photos.length <= 5);
  assert.ok(r.v.photos.every((u) => /^https:\/\//.test(u)));
});

test('fusion de catégories : la chaîne est suivie, sans boucle infinie', () => {
  const regl = new Map([['a', { fusion_vers: 'b' }], ['b', { fusion_vers: 'c' }], ['c', { fusion_vers: 'a' }]]);
  assert.ok(['a', 'b', 'c'].includes(gd.resoudre('a', regl)));
  assert.equal(gd.resoudre('x', new Map()), 'x');
  assert.equal(gd.resoudre('a', new Map([['a', { fusion_vers: 'b' }]])), 'b');
});

test('page et accès : fichiers présents, bouton dans la barre et le menu téléphone, formulaire visiteur protégé', () => {
  const html = lire('good-deal-app.html');
  assert.match(html, /m-redirect\.js/);
  assert.match(html, /class="nd"/);
  assert.match(html, /Ouvert à toutes et à tous/);
  assert.match(html, /Aucune commission/);
  const js = lire('assets/good-deal.js');
  assert.match(js, /site_perso/);
  assert.match(js, /_form_ts/);
  assert.match(js, /origine=good_deal/);
  assert.ok(fs.existsSync(path.join(racine, 'assets/good-deal-nuit-doree.css')));
  assert.match(lire('assets/app.js'), /href: 'good-deal\.html'/);
  assert.match(lire('assets/m.js'), /'Good Deal'.*good-deal\.html/);
});

test('Good Deal : juste après Accueil, en vert, sur le site et sur le téléphone', () => {
  const app = lire('assets/app.js');
  assert.match(app, /href: 'good-deal\.html'[^}]*apres: 'index\.html'[^}]*vert: true/);
  assert.match(app, /var PRIORITE = \['index\.html', 'good-deal\.html', 'annuaire\.html'/);
  assert.match(app, /a\.nav-gooddeal\.nav-gooddeal\{background:linear-gradient\(135deg,#1FA45A/);
  const m = lire('assets/m.js');
  const bloc = m.slice(m.indexOf('const LIENS_PLATEFORME = ['), m.indexOf('function menuPlateformeHtml'));
  const titres = [...bloc.matchAll(/^\s*\['\w+', '([^']+)'/gm)].map(x => x[1]);
  assert.equal(titres[0], 'Accueil');
  assert.equal(titres[1], 'Good Deal', 'Good Deal vient juste après Accueil');
  assert.equal(titres.filter(t => t === 'Good Deal').length, 1, 'une seule entrée');
  assert.match(bloc, /'Good Deal'[^\n]*\{ vert: true \}/);
  assert.match(lire('assets/m.css'), /\.li\.vert\{background:linear-gradient\(135deg,#1FA45A,#0B6B36\)!important/);
  assert.match(lire('assets/m-nuit-doree.css'), /body\.nd \.li\.vert/);
});

test('serveur : le module est branché et la messagerie accepte l\'origine Good Deal seulement pour une vraie annonce', () => {
  const idx = lire('server/index.js');
  assert.match(idx, /require\("\.\/good-deal"\)\.register/);
  assert.ok(idx.includes('=== "good_deal"'));
  assert.match(idx, /aAnnonceActive/);
});

test('recherche par ville : champ dans la barre du haut avec suggestions, et le serveur accepte un morceau du nom', () => {
  const html = lire('good-deal-app.html');
  assert.match(html, /id="gd-ville-haut"/);
  assert.ok(html.indexOf('gd-pays-haut') < html.indexOf('gd-ville-haut'), 'la ville vient après le pays');
  const js = lire('assets/good-deal.js');
  assert.ok(js.includes("brancherSuggestions(vilHaut, 'ville'"), 'suggestions de villes');
  assert.ok(js.includes('ajouterVille(vilHaut.value)'), 'le texte tapé est ajouté comme ville puis lance la recherche');
  assert.ok(js.includes("$('gd-pays-haut').addEventListener('change'") && js.includes("vilHaut.value = ''"), 'changer de pays vide la ville');
  const srv = lire('server/good-deal.js');
  assert.ok(srv.includes('ville_cle LIKE ?'), 'un début ou un morceau de nom est accepté');
  assert.ok(srv.includes('SELECT DISTINCT ville_cle FROM good_deal_annonces WHERE ville_cle IN'), 'nom exact en premier');
});

test('cinq types d\'annonce : vente, don, échange de bons procédés, recherche, bénévoles — mêmes règles, prix selon le type', () => {
  const base = { titre: 'Un titre', description: 'Une description assez longue', categorie: 'Entraide', pays: 'France', ville: 'Lyon', prix_mode: 'montant', prix: '12', devise: 'EUR' };
  for (const t of ['vends', 'don', 'echange', 'recherche', 'benevoles']) assert.equal(gd.lireAnnonce({ ...base, type: t }).err, undefined, t);
  assert.equal(gd.lireAnnonce({ ...base, type: 'vends' }).v.prix, 12);
  assert.equal(gd.lireAnnonce({ ...base, type: 'recherche' }).v.prix, 12);
  const don = gd.lireAnnonce({ ...base, type: 'don' }).v; assert.equal(don.prix, 0); assert.equal(don.devise, '');
  for (const t of ['echange', 'benevoles']) { const v = gd.lireAnnonce({ ...base, type: t }).v; assert.equal(v.prix, null, t); assert.equal(v.devise, '', t); }
  assert.match(gd.lireAnnonce({ ...base, type: 'benevoles' }).v.recherche, /benevole/);
  assert.match(gd.lireAnnonce({ ...base, type: 'echange' }).v.recherche, /troc/);
});

test('cinq types : onglets, formulaire et mots de la page', () => {
  const html = lire('good-deal-app.html');
  for (const t of ['vends', 'don', 'echange', 'recherche', 'benevoles']) assert.ok(html.includes('data-type="' + t + '"'), t);
  assert.match(html, /ça se passe toujours pareil/);
  const js = lire('assets/good-deal.js');
  for (const t of ['vends', 'don', 'echange', 'recherche', 'benevoles']) assert.ok(js.includes("k: '" + t + "'"), t);
  assert.ok(js.includes("name=\"type\" value=\""), 'le type se choisit dans le formulaire');
  assert.ok(js.includes("t.prix ? ''"), 'le prix disparaît pour don, échange et bénévoles');
  assert.ok(js.includes("Marquer comme donné") && js.includes("Marquer comme pourvu"));
  const srv = lire('server/good-deal.js');
  assert.ok(srv.includes('const TYPES = ["vends", "don", "echange", "recherche", "benevoles"]'));
  assert.ok(srv.includes('CONCLU[a.type]'));
});

test('rayon et villes multiples : jauge 0-100 km, puces sans limite, pays du compte proposé, distance affichée', () => {
  const html = lire('good-deal-app.html');
  assert.match(html, /id="gd-rayon"[^>]*min="0"[^>]*max="100"/, 'jauge de 0 à 100 km');
  assert.match(html, /id="gd-villes"/, 'les villes choisies s\'affichent en puces');
  const js = lire('assets/good-deal.js');
  assert.ok(js.includes("villes: S.villes.join('|')") && js.includes('rayon: S.villes.length ? S.rayon'), 'villes et rayon partent au serveur');
  assert.ok(js.includes('S.villes.push(nom)') && !/S\.villes\.length\s*>=?\s*\d/.test(js), 'aucune limite du nombre de villes');
  assert.ok(js.includes('S.pays = pc') && js.includes('paysCompte(S.user.pays)'), 'pays de résidence du compte proposé dans la recherche et la publication');
  assert.ok(js.includes("p.has('pays')"), 'une adresse partagée avec son pays prime sur la proposition');
  assert.ok(js.includes('a.distance_km > 0'), 'distance affichée sur les cartes');
  const srv = lire('server/good-deal.js');
  assert.ok(srv.includes('entier(q.rayon, 0, 0, 100)'), 'rayon plafonné à 100 km');
  assert.ok(srv.includes("(pays_cle || '|' || ville_cle) IN"), 'les villes proches sont retrouvées par leur clé');
  assert.ok(srv.includes('zone.villes.length && zone.rayon > 0'), 'un rayon franchit les frontières (pays non imposé)');
  assert.match(lire('server/db.js'), /CREATE TABLE IF NOT EXISTS good_deal_lieux/);
});

test('géographie : distance (haversine), pays reconnu, meilleur résultat', () => {
  const geo = require('../server/good-deal-geo.js');
  const toulouseBlagnac = geo.haversine(43.60426, 1.44367, 43.6371, 1.3903);
  assert.ok(toulouseBlagnac > 4 && toulouseBlagnac < 8, 'Toulouse-Blagnac ≈ 5-6 km, obtenu ' + toulouseBlagnac);
  const toulouseParis = geo.haversine(43.60426, 1.44367, 48.8566, 2.3522);
  assert.ok(toulouseParis > 580 && toulouseParis < 600, 'Toulouse-Paris ≈ 590 km, obtenu ' + toulouseParis);
  assert.equal(geo.haversine(10, 10, 10, 10), 0);
  const fr = { nom: 'Toulouse', pays: 'France', code: 'FR', pop: 500000 }, us = { nom: 'Toulouse', pays: 'États-Unis', code: 'US', pop: 10 };
  assert.ok(geo.memePays(fr, 'france') && geo.memePays(fr, 'FR') && !geo.memePays(us, 'France') && geo.memePays(us, ''));
  assert.equal(geo.meilleur([us, fr], 'toulouse'), fr, 'la plus peuplée avec le nom exact');
  assert.equal(geo.meilleur([{ nom: 'Toulon', pop: 9e9 }, { nom: 'Toulouse', pop: 1 }], 'Toulouse').nom, 'Toulouse', 'le nom exact passe avant la population');
});

test('lien de partage Good Deal : bouton dans le bandeau, fenêtre de partage, accueil par invitation, aperçu de lien dédié', () => {
  const fs = require('node:fs'), path = require('node:path');
  assert.ok(fs.existsSync(path.join(__dirname, '..', 'good-deal-app.html')) && !fs.existsSync(path.join(__dirname, '..', 'good-deal.html')), 'la page est servie depuis good-deal-app.html (sinon Vercel la sert sans aperçu dédié)');
  assert.match(lire('vercel.json'), /"source": "\/good-deal\.html", "destination": "\/api\/index"/, 'rewrite Vercel');
  const html = lire('good-deal-app.html');
  assert.match(html, /id="gd-partager"/, 'bouton « Partager ce message » dans le bandeau');
  const js = lire('assets/good-deal.js');
  assert.ok(js.includes("'?invitation=1'") && js.includes("'&via=' + S.user.id") && js.includes('Date.now().toString(36)'), 'lien = invitation + via + jeton neuf');
  assert.ok(js.includes('navigator.share({ title: TITRES_PARTAGE[lang], url: url })') && !/navigator\.share\(\{[^}]*text:/.test(js), 'partage natif sans « text » (sinon WhatsApp perd la carte d\'aperçu)');
  assert.ok(js.includes("'&lang=en'") && js.includes("p.get('lang') === 'en'") && js.includes('Post my listing'), 'lien en anglais : choix de langue au partage, accueil en anglais');
  assert.ok(html.includes('assets/og-good-deal.jpg') && require('node:fs').existsSync(require('node:path').join(__dirname, '..', 'assets', 'og-good-deal.jpg')), 'image d\'aperçu Good Deal (l\'étal)');
  assert.ok(lire('server/index.js').includes('invites you to Good Deal'), 'aperçu du lien en anglais côté serveur');
  assert.ok(js.includes("p.get('invitation') === '1'") && js.includes('accueilInvitation(publier,'), 'arrivée par le lien : message d\'accueil puis publier');
  assert.ok(js.includes('wa.me/?text=') && js.includes('facebook.com/sharer'), 'WhatsApp et Facebook');
  const idx = lire('server/index.js');
  assert.ok(idx.includes("pathname === '/good-deal.html'") && idx.includes("path.join(ROOT, 'good-deal-app.html')") && idx.includes('gd-invitant'), 'aperçu de lien dédié côté serveur');
});

test('aperçu du lien : un invitant supprimé ne donne jamais « Compte supprimé vous invite… »', () => {
  const srv = lire('server/index.js');
  assert.ok(srv.includes("async function nomInvitant(via)") && srv.includes("nom === 'Compte supprimé' ? '' : nom"), 'utilitaire nomInvitant');
  assert.ok(!srv.includes("parsed.query.via ? await nomCompteAffichage(parsed.query.via)"), 'plus aucun aperçu ne lit le nom brut de la personne qui partage');
});
