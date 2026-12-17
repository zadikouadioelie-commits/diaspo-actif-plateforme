/* ===========================================================
   tests/environnement-neutralisations.test.js — aucune neutralisation ne s'applique en production
   ===========================================================
   Le code déduisait la production de la présence de process.env.VERCEL. Juste tant que
   l'hébergeur est Vercel ; faux partout ailleurs — Docker, VPS, préproduction. Le cas le plus
   coûteux portait sur l'argent :

       function paiementSimule() { return process.env.FORMATION_PAIEMENT_SIMULE === "1" && !process.env.VERCEL; }
       // Jamais actif sur Vercel (production), quoi qu'on y configure.

   Le commentaire disait vrai… sur Vercel. Hors Vercel, la variable VERCEL n'existe pas : si
   FORMATION_PAIEMENT_SIMULE traînait dans l'environnement, les paiements de formation étaient
   SIMULÉS EN PRODUCTION — les accès s'ouvraient sans qu'un centime soit encaissé.

   ENVIRONNEMENT déclare désormais le contexte au lieu de le laisser deviner. Tant que la
   variable n'est pas posée, la déduction historique s'applique : le comportement actuel est
   strictement inchangé.

   Lancer : node --test tests/environnement-neutralisations.test.js
   =========================================================== */
const test = require('node:test');
const assert = require('node:assert/strict');

const CHEMIN_ENV = require.resolve('../server/environnement');
const CHEMIN_DROITS = require.resolve('../server/formation-droits');

const VARIABLES = ['ENVIRONNEMENT', 'VERCEL', 'NODE_ENV', 'FORMATION_PAIEMENT_SIMULE'];
const original = {};
test.before(() => { for (const v of VARIABLES) original[v] = process.env[v]; });
test.after(() => {
  for (const v of VARIABLES) {
    if (original[v] === undefined) delete process.env[v]; else process.env[v] = original[v];
  }
});

/* Modules rechargés : environnement.js met en cache son avertissement, et formation-droits
   lit son drapeau à chaque appel mais via le module environnement. */
function charger(chemin, valeurs = {}) {
  for (const v of VARIABLES) delete process.env[v];
  for (const [k, val] of Object.entries(valeurs)) process.env[k] = val;
  delete require.cache[chemin];
  delete require.cache[CHEMIN_ENV];
  return require(chemin);
}

test('le contexte est déclaré par ENVIRONNEMENT, et déduit à défaut', () => {
  const cas = [
    [{},                                                      true,  'poste de travail'],
    [{ VERCEL: '1' },                                         false, 'Vercel, déduction historique'],
    [{ NODE_ENV: 'production' },                              false, 'hors Vercel, déduction par NODE_ENV'],
    [{ ENVIRONNEMENT: 'production' },                         false, 'déclaré production'],
    [{ ENVIRONNEMENT: 'preproduction', NODE_ENV: 'production' }, true, 'préproduction Docker : NODE_ENV=production mais tout est neutralisé'],
    [{ ENVIRONNEMENT: 'production', NODE_ENV: 'development' }, false, 'la déclaration l\'emporte sur NODE_ENV'],
    [{ ENVIRONNEMENT: 'nimporte-quoi', VERCEL: '1' },         false, 'valeur inconnue ignorée, la déduction reprend la main'],
  ];
  for (const [contexte, attendu, quoi] of cas) {
    const E = charger(CHEMIN_ENV, contexte);
    assert.equal(E.neutralisationAutorisee(), attendu, `${quoi} — ${JSON.stringify(contexte)}`);
  }
});

test('une valeur inconnue d\'ENVIRONNEMENT ne fait jamais passer pour la production', () => {
  /* Une faute de frappe ne doit pas ouvrir les neutralisations : on retombe sur la déduction,
     jamais sur « ce n'est pas production ». */
  const E = charger(CHEMIN_ENV, { ENVIRONNEMENT: 'produktion', NODE_ENV: 'production' });
  assert.equal(E.estProduction(), true, 'une faute de frappe ne doit pas désarmer la production');
});

test('paiementSimule() ne s\'applique jamais en production', async (t) => {
  const paiement = (contexte) => charger(CHEMIN_DROITS, { FORMATION_PAIEMENT_SIMULE: '1', ...contexte }).paiementSimule();

  await t.test('sur Vercel : refusé (comportement d\'origine, inchangé)', () => {
    assert.equal(paiement({ VERCEL: '1' }), false);
  });

  await t.test('hors Vercel, en production : refusé — c\'est le défaut corrigé', () => {
    /* Avant : VERCEL étant absente sur un VPS ou en conteneur, la simulation s\'appliquait. */
    assert.equal(paiement({ NODE_ENV: 'production' }), false);
    assert.equal(paiement({ ENVIRONNEMENT: 'production' }), false);
  });

  await t.test('en préproduction : autorisé, même avec NODE_ENV=production', () => {
    assert.equal(paiement({ ENVIRONNEMENT: 'preproduction', NODE_ENV: 'production' }), true);
  });

  await t.test('sur un poste de travail : autorisé', () => {
    assert.equal(paiement({}), true);
  });

  await t.test('sans le drapeau, jamais de simulation où que ce soit', () => {
    for (const contexte of [{}, { ENVIRONNEMENT: 'preproduction' }, { NODE_ENV: 'production' }]) {
      const D = charger(CHEMIN_DROITS, contexte);
      assert.equal(D.paiementSimule(), false, JSON.stringify(contexte));
    }
  });
});
