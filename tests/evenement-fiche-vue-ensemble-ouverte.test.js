/* ===========================================================
   tests/evenement-fiche-vue-ensemble-ouverte.test.js — « Vue d'ensemble » de la fiche d'inscription (2026-12-27)
   ===========================================================
   Demande : « affiche directement cette rubrique ouverte, comme si on avait déjà appuyé sur le bouton Modifier ».
   À l'entrée dans une fiche (clic dans la liste, après création, lien direct ?fiche=), le panneau
   « Informations générales » est ouvert d'office (description, photo de couverture, sponsors…), au lieu du
   résumé en lecture seule avec son bouton « Modifier ». Le bouton « Fermer » reste disponible.
   Lancer : node --test tests/evenement-fiche-vue-ensemble-ouverte.test.js
   =========================================================== */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const html = fs.readFileSync(path.join(__dirname, '..', 'inscriptions-admin.html'), 'utf8');

test('le panneau d\'édition est ouvert d\'office à l\'entrée dans une fiche', () => {
  // clic sur une fiche de la liste
  assert.match(html, /async selectFiche\(el\) \{\s*state\.selectedFicheId = parseInt\(el\.dataset\.id\); state\.view = 'detail'; state\.activeTab = 'overview'; state\.selectedTypeId = null;\s*state\.editionInfosOuverte = true;/);
  // juste après la création d'une fiche
  assert.match(html, /state\.selectedFicheId = fiche\.id; state\.view = 'detail'; state\.activeTab = 'overview';\s*state\.editionInfosOuverte = true;/);
  // lien direct ?fiche=<id>
  assert.match(html, /state\.selectedFicheId = parseInt\(ficheIdParam\); state\.view = 'detail';\s*state\.editionInfosOuverte = true;/);
});

test('le bouton « Fermer » et le résumé « Modifier » existent toujours', () => {
  assert.match(html, /data-action="toggleEditionInfos">Fermer</);
  assert.match(html, /data-action="toggleEditionInfos"[^>]*>[^<]*Modifier/);
  assert.match(html, /toggleEditionInfos\(\) \{ state\.editionInfosOuverte = !state\.editionInfosOuverte; \}/);
});
