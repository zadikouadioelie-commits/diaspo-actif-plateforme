/* ===========================================================
   tests/fiche-liaison-fin-assistant.test.js — liaison fiche ↔ événement à la FIN de l'assistant (2026-12-01)
   Demande : « une fois la fiche terminée, la liaison se fait automatiquement et l'événement sort du brouillon ».
   La liaison n'a plus lieu à la création de la fiche (fiche vide, étapes sautées) mais au clic sur « Terminer la création ».
   Lancer : node --test tests/fiche-liaison-fin-assistant.test.js
   =========================================================== */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const html = fs.readFileSync(path.join(__dirname, '..', 'inscriptions-admin.html'), 'utf8');

test('création de fiche depuis un événement : aucune liaison immédiate, l\'événement est seulement mémorisé', () => {
  const debut = html.indexOf('async function iaConfirmerCreerFiche()');
  const corps = html.slice(debut, html.indexOf('async function iaChargerFiche', debut));
  assert.ok(corps.includes('iaEvtAttenteMemoriser(fiche.id, state.modalCreerFicheEvenementId'), 'événement mémorisé');
  assert.ok(!/api\('PUT'/.test(corps), 'pas de PUT de liaison à la création');
});

test('« Terminer la création » lie la fiche et déclenche la publication', () => {
  const debut = html.indexOf('async icSuivant()');
  const corps = html.slice(debut, html.indexOf('async icQuitterBrouillon()', debut));
  assert.ok(corps.includes('iaFinaliserLiaisonEvenement(state.selectedFicheId)'));
  const f = html.indexOf('async function iaFinaliserLiaisonEvenement');
  const fin = html.slice(f, html.indexOf('async function iaConfirmerCreerFiche', f));
  assert.ok(fin.includes("api('PUT', '/insc/fiches/' + ficheId, { evenement_ids: [att.id] })"));
  assert.ok(fin.includes('iaMessagePublication(rep'));
});

test('un échec de liaison est annoncé avec la marche à suivre (jamais silencieux)', () => {
  const f = html.indexOf('async function iaFinaliserLiaisonEvenement');
  const fin = html.slice(f, html.indexOf('async function iaConfirmerCreerFiche', f));
  assert.ok(fin.includes("n'a pas pu être lié"));
  assert.ok(fin.includes('Lier à un événement'));
});

test('les messages du module ne passent plus par alert() (bloqué en silence sur l\'appli iPhone)', () => {
  const debut = html.indexOf('function ia_toast(');
  const corps = html.slice(debut, html.indexOf('/* Choix Gratuit/Payant', debut));
  assert.ok(corps.includes("id = 'ia-toast-zone'"), 'bulle dans la page');
  assert.ok(/catch \(e\) \{ alert\(msg\); \}/.test(corps), 'alert() seulement en dernier recours');
});
