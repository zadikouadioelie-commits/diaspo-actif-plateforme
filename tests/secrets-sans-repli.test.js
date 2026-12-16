/* ===========================================================
   tests/secrets-sans-repli.test.js — en production, un secret absent arrête le service
   ===========================================================
   Chaque secret de signature avait, écrite en clair dans le dépôt, une valeur de repli :

       const AUTH_SECRET = process.env.AUTH_SECRET || "diaspo-actif-2026-secret";

   Faute de variable d'environnement, sessions et QR codes étaient donc signés avec une chaîne
   que n'importe quel lecteur du dépôt pouvait lire — c'est-à-dire forger. Et rien ne le
   signalait : le repli est silencieux par construction.

   Le repli reste nécessaire en développement et dans les tests (sinon toute la suite tombe).
   Il n'a jamais eu de raison d'être en production. C'est cette distinction que ce fichier fige.

   Lancer : node --test tests/secrets-sans-repli.test.js
   =========================================================== */
const test = require('node:test');
const assert = require('node:assert/strict');

const os = require('node:os');
const path = require('node:path');

const CHEMIN_SECRETS = require.resolve('../server/secrets');
const CHEMIN_AUTH = require.resolve('../server/auth');
const CHEMIN_DB = require.resolve('../server/db');

/* server/auth.js charge la base avant d'atteindre son secret. En « production », db.js viserait
   /tmp/diaspoactif.db, introuvable sous Windows : l'erreur de base masquerait celle du secret.
   DIASPOACTIF_TEST_DB_PATH (prévu pour cet usage, voir server/db.js) la pose dans un fichier
   temporaire, pour que le scénario mesure bien ce qu'il annonce. */
const BASE_JETABLE = path.join(os.tmpdir(), `diaspoactif-secrets-${process.pid}.db`);

/* Modules rechargés à chaque scénario : les secrets sont lus une fois, au chargement. */
const VARIABLES = ['AUTH_SECRET', 'TICKET_SECRET', 'INSC_QR_SECRET', 'NODE_ENV', 'VERCEL', 'DIASPOACTIF_TEST_DB_PATH'];
const original = {};
test.before(() => { for (const v of VARIABLES) original[v] = process.env[v]; });
test.after(() => {
  for (const v of VARIABLES) {
    if (original[v] === undefined) delete process.env[v]; else process.env[v] = original[v];
  }
  try { require('node:fs').unlinkSync(BASE_JETABLE); } catch (e) { /* déjà absent */ }
});

function charger(chemin, valeurs = {}) {
  for (const v of VARIABLES) delete process.env[v];
  process.env.DIASPOACTIF_TEST_DB_PATH = BASE_JETABLE;
  for (const [k, val] of Object.entries(valeurs)) process.env[k] = val;
  delete require.cache[chemin];
  delete require.cache[CHEMIN_SECRETS];
  delete require.cache[CHEMIN_DB];
  return require(chemin);
}

test('hors production, le repli de développement reste disponible', () => {
  const S = charger(CHEMIN_SECRETS);
  assert.equal(S.secretSigne('AUTH_SECRET', 'repli-de-dev'), 'repli-de-dev');
});

test('la variable définie l\'emporte toujours sur le repli', () => {
  for (const contexte of [{}, { NODE_ENV: 'production' }, { VERCEL: '1' }]) {
    const S = charger(CHEMIN_SECRETS, { ...contexte, AUTH_SECRET: 'le-vrai-secret' });
    assert.equal(S.secretSigne('AUTH_SECRET', 'repli-de-dev'), 'le-vrai-secret', JSON.stringify(contexte));
  }
});

test('en production, un secret absent lève — sur NODE_ENV comme sur VERCEL', () => {
  for (const contexte of [{ NODE_ENV: 'production' }, { VERCEL: '1' }]) {
    const S = charger(CHEMIN_SECRETS, contexte);
    assert.throws(
      () => S.secretSigne('AUTH_SECRET', 'repli-de-dev'),
      /AUTH_SECRET/,
      `le repli ne doit jamais s'appliquer avec ${JSON.stringify(contexte)}`
    );
  }
});

test('le message d\'erreur nomme la variable et dit quoi faire', () => {
  const S = charger(CHEMIN_SECRETS, { NODE_ENV: 'production' });
  try {
    S.secretSigne('TICKET_SECRET', 'repli-de-dev');
    assert.fail('aurait dû lever');
  } catch (e) {
    assert.match(e.message, /TICKET_SECRET/, 'la variable manquante doit être nommée');
    assert.match(e.message, /Définissez TICKET_SECRET/, 'la correction doit être indiquée');
  }
});

test('server/auth.js refuse de se charger en production sans AUTH_SECRET', () => {
  /* La vérification a lieu au CHARGEMENT du module, pas à la première signature : c'est ce qui
     fait échouer le démarrage du service au lieu de le laisser servir des sessions forgeables.
     api/index.js transforme cet échec en réponse 500 explicite sur chaque requête — bruyant,
     et c'est le but. */
  assert.throws(() => charger(CHEMIN_AUTH, { NODE_ENV: 'production' }), /AUTH_SECRET/);
});

test('server/auth.js se charge et signe normalement hors production', () => {
  const A = charger(CHEMIN_AUTH);
  const jeton = A.signAuthToken({ id: 7, exp: Math.floor(Date.now() / 1000) + 60 });
  assert.equal(A.verifyAuthToken(jeton).id, 7, 'le repli de développement doit rester pleinement fonctionnel');
});

test('server/auth.js signe avec la variable quand elle est définie, en production comprise', () => {
  const A = charger(CHEMIN_AUTH, { NODE_ENV: 'production', AUTH_SECRET: 'secret-de-production' });
  const jeton = A.signAuthToken({ id: 9, exp: Math.floor(Date.now() / 1000) + 60 });
  assert.equal(A.verifyAuthToken(jeton).id, 9);

  /* Et un jeton signé avec l'ancienne valeur de repli publique n'est plus accepté. */
  const B = charger(CHEMIN_AUTH, { AUTH_SECRET: 'diaspo-actif-2026-secret' });
  const jetonPublic = B.signAuthToken({ id: 9, exp: Math.floor(Date.now() / 1000) + 60 });
  const C = charger(CHEMIN_AUTH, { NODE_ENV: 'production', AUTH_SECRET: 'secret-de-production' });
  assert.equal(C.verifyAuthToken(jetonPublic), null, 'un jeton signé avec la valeur du dépôt doit être rejeté');
});
