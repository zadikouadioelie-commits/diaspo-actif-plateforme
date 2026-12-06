/* ===========================================================
   tests/affiliation-completude-compte.test.js — le garde-fou « profil rempli » juge chaque compte selon SON type (2026-12-06)
   Avant : « demander une affiliation » et « accepter une invitation » évaluaient toujours la ligne users avec les critères
   Utilisateur ; un compte Initiative au profil complet se voyait réclamer titre pro, compétences, expériences…
   Lancer : node --test tests/affiliation-completude-compte.test.js
   =========================================================== */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Completude = require('../server/completude');

const src = fs.readFileSync(path.join(__dirname, '..', 'server', 'index.js'), 'utf8');
const app = fs.readFileSync(path.join(__dirname, '..', 'assets', 'app.js'), 'utf8');
const css = fs.readFileSync(path.join(__dirname, '..', 'assets', 'annuaire-nuit-doree.css'), 'utf8');

test('A1 une fiche Initiative complète passe le seuil, mais pas avec les critères Utilisateur', () => {
  const fiche = {};
  Completude.CRITERES.initiative.forEach((c) => { fiche[c.cles[0]] = 'x'; });
  assert.ok(Completude.evaluer('initiative', fiche).pct >= Completude.SEUIL_PCT);
  // Le compte (ligne users) d'une Initiative n'a pas ces champs : c'était l'erreur.
  assert.ok(Completude.evaluer('utilisateur', { nom: 'AITO', photo_url: 'x' }).pct < Completude.SEUIL_PCT);
});

test('A2 un seul point de décision du type de compte, utilisé par les 3 routes concernées', () => {
  assert.match(src, /async function evaluerProfilDuCompte\(user\)/);
  assert.equal((src.match(/evaluerProfilDuCompte\(user\)/g) || []).length, 4, 'définition + /moi + demande + acceptation');
  assert.ok(!/evaluerProfilPourAffiliation\('utilisateur', user\.id\)\s*;?\s*\n\s*if \(evDemandeAff/.test(src), 'la demande évalue encore toujours « utilisateur »');
});

test('A3 la fenêtre « Profil incomplet » a des couleurs explicites (plus de blanc sur blanc)', () => {
  const f = app.slice(app.indexOf('function afficherModalProfilIncomplet'), app.indexOf('window.afficherModalProfilIncomplet'));
  assert.match(f, /background:#fff;color:#0D2B4E/);
  assert.match(f, /id="api-titre" style="margin:0 0 6px;color:#0D2B4E;"/);
  assert.match(f, /text-decoration:none;color:#0D2B4E/);
});

test('A4 la liste de suggestions de la recherche de l\'annuaire a un fond sombre imposé sous Nuit dorée', () => {
  assert.match(css, /body\.nd #f-motcle-suggestions\{background:#0B1226!important/);
});

/* ── « Notez ici » : chaque point cliqué ouvre la bonne page et anime la zone à remplir (2026-12-06) ── */
const guide = fs.readFileSync(path.join(__dirname, '..', 'assets', 'guide-champ.js'), 'utf8');
const pageInit = fs.readFileSync(path.join(__dirname, '..', 'initiative-app.html'), 'utf8');
const pageProfil = fs.readFileSync(path.join(__dirname, '..', 'profil-app.html'), 'utf8');

test('G1 le serveur renvoie la référence de l\'initiative avec la liste des points manquants', () => {
  assert.match(src, /ev\.ref_initiative = ligne\.slug \|\| ligne\.id/);
  assert.match(src, /manquants: ev\.manquants_detail, ref_initiative: ev\.ref_initiative \|\| null/);
});

test('G2 la fenêtre mène un compte Initiative à la page de son initiative, sauf galerie et réseaux (vitrine)', () => {
  const f = app.slice(app.indexOf('function afficherModalProfilIncomplet'), app.indexOf('window.afficherModalProfilIncomplet'));
  assert.match(f, /initiative\.html\?id=\$\{encodeURIComponent\(refInit\)\}/);
  assert.match(f, /\['galerie_json', 'reseaux_sociaux'\]\.includes\(m\.cle\)/);
});

test('G3 la page initiative ouvre l\'éditeur de chaque clé de complétude et anime la zone', () => {
  assert.match(pageInit, /assets\/guide-champ\.js/);
  const bloc = pageInit.slice(pageInit.indexOf("_paramsChamp.get('completer') === 'champ'"));
  ['description', 'mission', 'historique', 'vitrine_horaires', 'site_web', 'adresse', 'vitrine_services', 'publics_json', 'besoins_json', 'realisations_json', 'annee_creation', 'logo_url']
    .forEach((k) => assert.ok(bloc.slice(0, 2500).includes(k), 'clé non gérée : ' + k));
  assert.match(bloc, /GuideChamp\.montrer/);
});

test('G4 la vitrine anime galerie et réseaux sociaux (ouvre la fenêtre des réseaux)', () => {
  assert.match(pageProfil, /assets\/guide-champ\.js/);
  assert.match(pageProfil, /_cle === 'reseaux_sociaux' && typeof pvtEditReseaux === 'function'/);
  assert.match(pageProfil, /guide\('#pv-galerie'\)/);
});

test('G5 le guide s\'arrête au clic/saisie/Échap, respecte « réduire les animations » et attend la zone', () => {
  assert.match(guide, /prefers-reduced-motion/);
  assert.match(guide, /\['pointerdown', 'focusin', 'input'\]/);
  assert.match(guide, /key === 'Escape'/);
  assert.match(guide, /attendre\(cible, 6000\)/);
});
