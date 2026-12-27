/* ===========================================================
   tests/evenement-chacun-regle-sa-part.test.js — type de participation « 🍽️ Consommation individuelle » (2026-12-27)
   Entrée libre, chacun paie sur place ce qu'il consomme (dîner au restaurant, sortie entre amis).
   Vérifie la valeur « chacun_paye » de bout en bout : formulaire (site + téléphone), serveur (création, modification,
   filtre, alertes, synchro avec la fiche d'inscription), badges. Lancer : node --test tests/evenement-chacun-regle-sa-part.test.js
   =========================================================== */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const lire = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8').replace(/\r\n/g, '\n');

test('serveur : valeur acceptée à la création et à la modification, valeur inconnue → gratuit', () => {
  const src = lire('server/index.js');
  assert.equal(src.split("['payant','partiellement_payant','chacun_paye'].includes(type_participation)").length - 1, 2);
  assert.doesNotMatch(src, /\['payant','partiellement_payant'\]\.includes\(type_participation\)/);
});

test('serveur : le choix « chacun règle sa part » passe avant la fiche liée et n\'est jamais écrasé par un simple gratuit', () => {
  const src = lire('server/index.js');
  const f = /function participationEffective\(evt\) \{[\s\S]*?\n\}/.exec(src)[0];
  const effective = new Function(f + '; return participationEffective;')();
  assert.equal(effective({ type_participation: 'chacun_paye', prix_min: 25 }), 'chacun_paye');
  assert.equal(effective({ type_participation: 'partiellement_payant' }), 'partiellement_payant');
  assert.equal(effective({ type_participation: 'payant' }), 'payant');
  assert.equal(effective({ type_participation: 'gratuit' }), 'gratuit');
  /* Seul un vrai tarif payant (payant / partiellement payant, calculé depuis la fiche) remplace ce choix : un simple « gratuit » ne l'écrase jamais. */
  assert.match(src, /type_participation=CASE WHEN type_participation='chacun_paye' AND \? IN \('gratuit','chacun_paye'\) THEN type_participation ELSE \? END/);
});

test('serveur : filtre « chacun » et alertes (jamais confondu avec « gratuit »)', () => {
  const src = lire('server/index.js');
  assert.match(src, /query\.gratuit === 'chacun'\) rows = rows\.filter\(r => participationEffective\(r\) === 'chacun_paye'\)/);
  const a = /function alerteEvtPart\(e\) \{[\s\S]*?\n\}/.exec(src)[0];
  const part = new Function(a + '; return alerteEvtPart;')();
  assert.equal(part({ type_participation: 'chacun_paye' }), 'chacun');
  assert.equal(part({ type_participation: 'gratuit' }), '1');
  assert.equal(part({ type_participation: 'payant' }), '0');
  assert.equal(part({ type_participation: 'partiellement_payant' }), 'partiel');
});

test('site : bouton, explication, filtre, badge, bascule des styles et pré-remplissage à la modification', () => {
  const h = lire('evenements-app.html');
  assert.match(h, /id="e-radio-chacun" value="chacun_paye"/);
  assert.match(h, /id="e-chacun-notice"/);
  assert.match(h, /<option value="chacun">Consommation individuelle<\/option>/);
  assert.match(h, /chacun_paye:\s+\{ id: 'e-chacun-lbl'/);
  assert.match(h, /evt\.type_participation === 'chacun_paye' \? 'e-radio-chacun'/);
  assert.match(h, /🍽️ Consommation individuelle<\/span>/);
  /* le rappel « liez une fiche payante » ne s'affiche que pour payant / partiellement payant */
  assert.match(h, /\(valeur === 'payant' \|\| valeur === 'partiellement_payant'\) && !orgEditFlash/);
});

test('téléphone, boutique, Soutenir, Koffi : même libellé partout', () => {
  assert.match(lire('assets/m-mod-mesevenements.js'), /opt\('mev-part', 'chacun_paye', '🍽️ Consommation individuelle'/);
  assert.match(lire('assets/m.js'), /\['chacun', 'Consommation individuelle'\]/);
  assert.match(lire('assets/m.js'), /e\.type_participation === 'chacun_paye' \? 'chacun'/);
  const b = lire('assets/boutique-evenements.js');
  assert.match(b, /return 'Consommation individuelle'/);
  assert.match(b, /function payant\(e\) \{ return e\.type_participation !== 'chacun_paye'/);
  assert.match(lire('assets/soutenir.js'), /e\.participation === 'chacun_paye'/);
  assert.match(lire('server/kofi-evenements.js'), /if \(e\.type_participation === "chacun_paye"\) return "chacun"/);
});
