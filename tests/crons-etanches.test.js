/* ===========================================================
   tests/crons-etanches.test.js — une tâche planifiée refuse quand le secret n'est pas configuré
   ===========================================================
   Avant, les 29 contrôles d'authentification des tâches planifiées s'écrivaient :

       if (cronSecret && authHeader !== `Bearer ${cronSecret}`) return 401;

   Si CRON_SECRET n'était pas définie, le contrôle disparaissait ENTIÈREMENT : les 33 chemins,
   publiés tels quels dans vercel.json, acceptaient n'importe quel appel anonyme. Parmi eux
   /api/cron/backup, qui charge toutes les tables en mémoire et téléverse une copie complète de
   la base — répété, un déni de service bon marché. Et /api/cron/recensement-purge n'avait aucun
   contrôle du tout.

   Ce test ne peut pas se contenter d'appeler sans en-tête : sur un serveur OÙ LE SECRET EST
   DÉFINI, l'ancien code refusait déjà. Le défaut n'apparaît que sur un serveur démarré SANS
   CRON_SECRET — c'est donc ce que ce fichier met en place.

   Lancer : node --test tests/crons-etanches.test.js
   =========================================================== */
const test = require('node:test');
const assert = require('node:assert/strict');
const H = require('./_formation-harness');

/* Un échantillon qui couvre les trois familles : la plus coûteuse, la plus destructrice,
   celle qui n'avait aucun contrôle, et une qui vit dans un autre module. */
const TACHES = [
  { chemin: '/api/cron/backup', quoi: 'export complet de la base vers Bunny' },
  { chemin: '/api/cron/finaliser-suppressions-comptes', quoi: 'suppression définitive de comptes' },
  { chemin: '/api/cron/messages-securises', quoi: 'destruction des messages expirés' },
  { chemin: '/api/cron/adhesion-relances', quoi: 'e-mails aux adhérents' },
  { chemin: '/api/cron/recensement-purge', quoi: 'suppression de campagnes de recensement' },
  { chemin: '/api/cron/retours-escalade', quoi: 'tâche servie par server/retours.js' },
];

/* ─────────── Serveur SANS secret : tout doit être refusé ─────────── */
test('sans CRON_SECRET configurée, aucune tâche planifiée ne peut être déclenchée', async (t) => {
  delete process.env.CRON_SECRET;
  const env = await H.demarrer('crons-sans-secret');
  try {
    for (const { chemin, quoi } of TACHES) {
      const res = await fetch(env.base + chemin);
      assert.equal(res.status, 401, `${chemin} (${quoi}) accepte un appel anonyme`);
    }

    /* recensement-purge est exposée en GET *et* en POST : les deux doivent refuser. */
    const parPost = await fetch(env.base + '/api/cron/recensement-purge', { method: 'POST' });
    assert.equal(parPost.status, 401, '/api/cron/recensement-purge accepte un POST anonyme');

    /* Un en-tête inventé ne doit pas davantage ouvrir la porte. */
    const inventé = await fetch(env.base + '/api/cron/backup', { headers: { Authorization: 'Bearer nimporte-quoi' } });
    assert.equal(inventé.status, 401, 'un jeton inventé est accepté alors qu\'aucun secret n\'est configuré');
  } finally {
    env.stop();
  }
});

/* ─────────── Serveur AVEC secret : le bon appel passe toujours ─────────── */
test('avec CRON_SECRET configurée, l\'invocateur légitime passe et un anonyme est refusé', async (t) => {
  process.env.CRON_SECRET = 'cron_test_factice';
  const env = await H.demarrer('crons-avec-secret');
  try {
    const autorise = await env.cron('/api/cron/messages-securises');
    assert.equal(autorise.status, 200, `l'appel authentifié doit passer (réponse : ${JSON.stringify(autorise.data)})`);

    const anonyme = await fetch(env.base + '/api/cron/messages-securises');
    assert.equal(anonyme.status, 401, 'un appel anonyme doit être refusé');

    const mauvais = await fetch(env.base + '/api/cron/messages-securises', { headers: { Authorization: 'Bearer mauvais-secret' } });
    assert.equal(mauvais.status, 401, 'un mauvais secret doit être refusé');
  } finally {
    env.stop();
    delete process.env.CRON_SECRET;
  }
});
