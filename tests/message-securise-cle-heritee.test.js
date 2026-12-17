/* ===========================================================
   tests/message-securise-cle-heritee.test.js — changer de clé ne perd plus les messages fermés
   ===========================================================
   Un message sécurisé reste chiffré avec la clé en vigueur au moment de son envoi. Deux
   changements parfaitement légitimes rendaient donc définitivement illisibles les messages
   encore fermés (AES-256-GCM, aucune récupération possible) :

     • poser MESSAGES_SECURISES_CLE pour la première fois — ce que le code lui-même réclame
       dans un avertissement : la clé cesse alors d'être dérivée d'AUTH_SECRET ;
     • faire tourner AUTH_SECRET quand la clé en est dérivée, faute de la variable dédiée.

   Or faire tourner ces secrets est exactement ce qu'impose le retrait de leurs valeurs de
   repli écrites en clair dans le dépôt. Sans le présent repli, la mise en conformité se
   paierait en messages perdus.

   Le déchiffrement essaie désormais la clé courante, puis celles d'hier. Ce fichier vérifie
   les deux bascules — ET qu'aucune garantie n'est desserrée au passage.

   Lancer : node --test tests/message-securise-cle-heritee.test.js
   =========================================================== */
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');

const CHEMIN = require.resolve('../server/message-securise');

const AAD = Buffer.from('ms:10:20');
const TEXTE = 'Le code du coffre est 4821. À détruire après lecture.';
const CLE_POSEE = 'a'.repeat(64);          // 64 caractères hexadécimaux, le format attendu
const AUTRE_CLE = 'b'.repeat(64);

/* Les clés sont mises en cache au premier usage. Pour qu'un changement de variables soit
   réellement pris en compte, le module est RECHARGÉ plutôt que remis à zéro par une couture
   exportée : le code de production n'a ainsi rien à exposer pour les besoins du test — et
   celui-ci reste exécutable tel quel sur la version d'avant le correctif, ce qui permet de
   le vérifier dans les deux sens.
   Les variables sont remises à plat à chaque fois : sans cela un scénario hériterait de
   l'environnement du précédent et prouverait autre chose que ce qu'il annonce. */
const VARIABLES = ['MESSAGES_SECURISES_CLE', 'AUTH_SECRET', 'ANCIEN_AUTH_SECRET'];
function charger(valeurs = {}) {
  for (const v of VARIABLES) delete process.env[v];
  for (const [k, val] of Object.entries(valeurs)) process.env[k] = val;
  delete require.cache[CHEMIN];
  return require(CHEMIN);
}
test.after(() => { for (const v of VARIABLES) delete process.env[v]; });

test('poser MESSAGES_SECURISES_CLE ne perd pas les messages déjà chiffrés', () => {
  const ligne = charger({ AUTH_SECRET: 'auth-de-production' })._chiffrer(TEXTE, AAD);

  const apres = charger({ AUTH_SECRET: 'auth-de-production', MESSAGES_SECURISES_CLE: CLE_POSEE });
  assert.equal(apres._dechiffrer(ligne, AAD), TEXTE, 'un message chiffré avant la pose de la clé doit rester lisible');
});

test('faire tourner AUTH_SECRET ne perd rien si ANCIEN_AUTH_SECRET est renseignée', () => {
  const ligne = charger({ AUTH_SECRET: 'auth-d-avant' })._chiffrer(TEXTE, AAD);

  const apres = charger({ AUTH_SECRET: 'auth-d-apres', ANCIEN_AUTH_SECRET: 'auth-d-avant' });
  assert.equal(apres._dechiffrer(ligne, AAD), TEXTE, 'la clé d\'hier doit prendre le relais');
});

test('sans AUTH_SECRET ni clé dédiée, la graine locale historique est retrouvée', () => {
  const ligne = charger()._chiffrer(TEXTE, AAD);        // une production qui n'avait rien posé

  const apres = charger({ MESSAGES_SECURISES_CLE: CLE_POSEE });
  assert.equal(apres._dechiffrer(ligne, AAD), TEXTE);
});

test('faire tourner AUTH_SECRET SANS renseigner ANCIEN_AUTH_SECRET perd bien le message', () => {
  /* Ce n'est pas un défaut, c'est la raison d'être de la variable : ce test fige la consigne.
     S'il se met un jour à passer, c'est que le repli est devenu trop large. */
  const ligne = charger({ AUTH_SECRET: 'auth-d-avant' })._chiffrer(TEXTE, AAD);

  const apres = charger({ AUTH_SECRET: 'auth-d-apres' });
  assert.throws(() => apres._dechiffrer(ligne, AAD));
});

test('le repli ne desserre aucune garantie', async (t) => {
  await t.test('les données associées lient toujours le texte à son message et à son destinataire', () => {
    const ligne = charger({ AUTH_SECRET: 'auth-d-avant' })._chiffrer(TEXTE, AAD);

    const apres = charger({ AUTH_SECRET: 'auth-d-apres', ANCIEN_AUTH_SECRET: 'auth-d-avant' });
    assert.throws(
      () => apres._dechiffrer(ligne, Buffer.from('ms:11:20')),
      'une ligne recopiée sur un autre message ne doit pas s\'ouvrir, clé d\'hier ou non'
    );
  });

  await t.test('un texte altéré échoue, quelle que soit la clé essayée', () => {
    const avant = charger({ AUTH_SECRET: 'auth-d-avant' });
    const ligne = avant._chiffrer(TEXTE, AAD);
    const altere = { ...ligne, chiffre: crypto.randomBytes(Buffer.from(ligne.chiffre, 'base64').length).toString('base64') };

    const apres = charger({ AUTH_SECRET: 'auth-d-apres', ANCIEN_AUTH_SECRET: 'auth-d-avant' });
    assert.throws(() => apres._dechiffrer(altere, AAD));
  });

  await t.test('une clé dédiée remplacée par une autre ne s\'ouvre pas par les clés d\'hier', () => {
    const ligne = charger({ MESSAGES_SECURISES_CLE: AUTRE_CLE })._chiffrer(TEXTE, AAD);

    const apres = charger({ MESSAGES_SECURISES_CLE: CLE_POSEE, AUTH_SECRET: 'auth-quelconque', ANCIEN_AUTH_SECRET: 'auth-ancien' });
    assert.throws(
      () => apres._dechiffrer(ligne, AAD),
      'seules les clés DÉRIVÉES sont rattrapables : une clé 64-hex perdue reste perdue'
    );
  });
});
