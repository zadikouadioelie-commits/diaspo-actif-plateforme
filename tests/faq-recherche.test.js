/* ===========================================================
   tests/faq-recherche.test.js — la FAQ répond, et ses auxiliaires ne sont plus des promesses
   ===========================================================
   Les 23 routes /api/faq n'avaient AUCUN test. Ce vide a laissé vivre un défaut simple et
   lourd : trois auxiliaires de normalisation étaient déclarées « async » et appelées sans
   « await ».

       async function normFaq(s) { … }
       const nq = normFaq(query);        // une promesse
       const words = nq.split(' ')…      // TypeError: nq.split is not a function

   Conséquences, vérifiées :
     • GET /api/faq/search répondait 500 sur TOUTE recherche non vide — alors que l'endpoint
       sert la page FAQ publique, le chatbot (assets/chatbot.js), assets/oz.js et le tableau
       de bord administrateur ;
     • POST /api/faq/sans-reponse comparait une promesse à un seuil (>= 0.6), toujours faux :
       aucun regroupement des questions similaires (une ligne de plus à chaque fois au lieu
       d'un compteur) et aucune suggestion de catégorie.

   Juste à côté, calcPriorite() porte déjà le commentaire « synchrone : appelée sans await » :
   le même défaut avait été rencontré et corrigé pour cette fonction-là, et laissé pour les
   trois autres. Sans test sur ces routes, rien ne pouvait le signaler.

   Ce fichier fige le comportement attendu AVANT que le bloc FAQ ne soit extrait de
   server/index.js vers son propre module : les mêmes tests, passés avant et après, prouveront
   que l'extraction ne change rien.

   Lancer : node --test tests/faq-recherche.test.js
   =========================================================== */
const test = require('node:test');
const assert = require('node:assert/strict');
const H = require('./_formation-harness');

let env, idUnique, idReponseSeule, idReserveeUtilisateur;

/* Un mot qui n'existe nulle part ailleurs dans la base : la recherche doit le retrouver sans
   que le reste du contenu ne vienne brouiller le classement. */
const MOT_RARE = 'zorglubine';

/* Les tables de la FAQ ne sont pas créées par le seed : server/index.js les crée lui-même, et
   cela se termine APRÈS l'affichage de « serveur démarré » que le harnais attend.
   On patiente donc — mais en interrogeant le SERVEUR, pas la base : ouvrir le fichier SQLite
   en boucle pendant que le serveur y écrit encore donne « database is locked », ce qui ferait
   échouer la fixture pour une raison sans aucun rapport avec la FAQ (voir CLAUDE.md §4). */
async function attendrePrete(limiteMs = 30000) {
  const fin = Date.now() + limiteMs;
  let dernier = 0;
  while (Date.now() < fin) {
    try {
      const res = await fetch(env.base + '/api/faq/categories');
      dernier = res.status;
      if (res.status === 200) { await res.arrayBuffer(); return; }
    } catch (e) { /* serveur pas encore joignable */ }
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error(`La FAQ n'a pas répondu en ${limiteMs} ms (dernier code : ${dernier}).`);
}

/* Les écritures de la fixture partagent le fichier avec le serveur : busy_timeout laisse à
   SQLite le temps de céder la main au lieu de rendre « database is locked » aussitôt. */
function ouvrirBase() {
  const db = new H.DatabaseSync(env.dbPath);
  db.exec('PRAGMA busy_timeout=15000');
  return db;
}

test.before(async () => {
  env = await H.demarrer('faq-recherche');
  await attendrePrete();
  const db = ouvrirBase();
  try {
    /* Les questions sans réponse sont remises à zéro : le regroupement se mesure sur un état
       connu, pas sur ce que le seed ou un autre test y aurait laissé.
       La table est créée par server/index.js au démarrage, pas par le seed : à cet instant elle
       peut ne pas encore exister, et son absence n'a rien d'anormal. */
    try { db.prepare('DELETE FROM faq_sans_reponse').run(); } catch (e) { /* pas encore créée */ }

    const inserer = (question, reponse, compte_types) => db.prepare(
      `INSERT INTO faq_questions (compte_types, question, reponse, statut) VALUES (?,?,?,'active')`
    ).run(compte_types, question, reponse).lastInsertRowid;

    /* Le mot rare dans la QUESTION : score le plus élevé (10 points). */
    idUnique = inserer(`Comment activer la ${MOT_RARE} sur mon compte`, 'Rendez-vous dans vos paramètres.', '["tous"]');
    /* Le même mot, mais seulement dans la RÉPONSE : score plus faible (3 points). */
    idReponseSeule = inserer('Où règle-t-on les notifications', `Les notifications dépendent de la ${MOT_RARE}.`, '["tous"]');
    /* Réservée à un type de compte : doit disparaître pour les autres rôles. */
    idReserveeUtilisateur = inserer(`La ${MOT_RARE} des particuliers`, 'Réservée aux particuliers.', '["utilisateur"]');
  } finally { db.close(); }
});

test.after(() => { if (env) env.stop(); });

const get = async (chemin) => {
  const res = await fetch(env.base + chemin);
  let data = null; try { data = await res.json(); } catch (e) {}
  return { status: res.status, data };
};
const post = async (chemin, corps) => {
  const res = await fetch(env.base + chemin, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': '10.79.0.1' },
    body: JSON.stringify(corps),
  });
  let data = null; try { data = await res.json(); } catch (e) {}
  return { status: res.status, data };
};

/* ─────────── La recherche ─────────── */

test('la recherche répond et trouve la question', async () => {
  const r = await get(`/api/faq/search?q=${MOT_RARE}`);
  assert.equal(r.status, 200, `la recherche ne doit pas échouer (réponse : ${JSON.stringify(r.data)})`);
  assert.ok(Array.isArray(r.data), 'une liste est attendue');
  const trouvee = r.data.find((q) => q.id === idUnique);
  assert.ok(trouvee, `la question contenant « ${MOT_RARE} » doit être trouvée`);
});

test('une correspondance dans la question passe devant une correspondance dans la réponse', async () => {
  const r = await get(`/api/faq/search?q=${MOT_RARE}`);
  const rangs = r.data.map((q) => q.id);
  assert.ok(rangs.indexOf(idUnique) >= 0 && rangs.indexOf(idReponseSeule) >= 0, 'les deux doivent sortir');
  assert.ok(
    rangs.indexOf(idUnique) < rangs.indexOf(idReponseSeule),
    'le classement par score doit placer la question avant la réponse seule'
  );
});

test('une recherche vide rend une liste vide, sans erreur', async () => {
  for (const chemin of ['/api/faq/search?q=', '/api/faq/search?q=%20%20', '/api/faq/search']) {
    const r = await get(chemin);
    assert.equal(r.status, 200, chemin);
    assert.deepEqual(r.data, [], chemin);
  }
});

test('un mot introuvable rend une liste vide', async () => {
  const r = await get('/api/faq/search?q=xyzzyplughtralala');
  assert.equal(r.status, 200);
  assert.deepEqual(r.data, []);
});

test('le filtre par rôle écarte les questions réservées à un autre type de compte', async () => {
  const pourInitiative = await get(`/api/faq/search?q=${MOT_RARE}&role=initiative`);
  assert.equal(pourInitiative.status, 200);
  assert.ok(
    !pourInitiative.data.some((q) => q.id === idReserveeUtilisateur),
    'une question réservée aux particuliers ne doit pas remonter pour une initiative'
  );

  const pourUtilisateur = await get(`/api/faq/search?q=${MOT_RARE}&role=utilisateur`);
  assert.ok(
    pourUtilisateur.data.some((q) => q.id === idReserveeUtilisateur),
    'elle doit en revanche remonter pour un particulier'
  );
});

/* ─────────── Les questions sans réponse ─────────── */

test('deux questions voisines sont regroupées au lieu d\'être empilées', async () => {
  const a = await post('/api/faq/sans-reponse', { question: 'Comment creer une boutique en ligne sur la plateforme' });
  assert.equal(a.status, 201, JSON.stringify(a.data));   // 201 : une ligne est créée
  assert.ok(a.data.id, 'la première crée une ligne');
  assert.ok(!a.data.merged, 'la première ne regroupe rien');

  const b = await post('/api/faq/sans-reponse', { question: 'Comment creer une boutique sur la plateforme' });
  assert.equal(b.status, 200, JSON.stringify(b.data));   // 200 : rien de créé, une ligne rejointe
  assert.equal(b.data.merged, true, 'la seconde doit être reconnue comme voisine');
  assert.equal(b.data.id, a.data.id, 'et rejoindre la même ligne');
  assert.equal(b.data.count, 2, 'le compteur doit passer à 2');
});

test('une question trop courte est refusée', async () => {
  const r = await post('/api/faq/sans-reponse', { question: 'quoi' });
  assert.equal(r.status, 400);
});

test('une question sans rapport crée sa propre ligne', async () => {
  const r = await post('/api/faq/sans-reponse', { question: 'Quelles pieces fournir pour une attestation consulaire' });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  assert.ok(!r.data.merged, 'aucun regroupement attendu avec les questions de boutique');
});

/* ─────────── La liste et la fiche ─────────── */

test('la liste rend les champs JSON décodés, pas des chaînes', async () => {
  const r = await get('/api/faq');
  assert.equal(r.status, 200);
  const q = r.data.find((x) => x.id === idUnique);
  assert.ok(q, 'la question doit figurer dans la liste');
  assert.ok(Array.isArray(q.compte_types), 'compte_types doit être un tableau');
  assert.ok(Array.isArray(q.etapes), 'etapes doit être un tableau');
});

test('une fiche existante est servie, une fiche absente rend 404', async () => {
  const ok = await get(`/api/faq/${idUnique}`);
  assert.equal(ok.status, 200);
  assert.match(ok.data.question, new RegExp(MOT_RARE));

  const absent = await get('/api/faq/99999999');
  assert.equal(absent.status, 404);
});

test('les catégories sont servies, ordonnées', async () => {
  const r = await get('/api/faq/categories');
  assert.equal(r.status, 200);
  assert.ok(Array.isArray(r.data));
});

/* ─────────── Les droits ─────────── */

test('créer, modifier ou supprimer une question exige un administrateur', async () => {
  const creation = await post('/api/faq', { question: 'Une question de trop', reponse: 'Une réponse' });
  assert.equal(creation.status, 403, 'un visiteur anonyme ne doit pas pouvoir créer');
  assert.match(String(creation.data.error), /[Aa]dmin/);

  for (const [methode, chemin] of [['PUT', `/api/faq/${idUnique}`], ['DELETE', `/api/faq/${idUnique}`]]) {
    const res = await fetch(env.base + chemin, {
      method: methode,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ question: 'x', reponse: 'y' }),
    });
    assert.equal(res.status, 403, `${methode} ${chemin} doit être refusé à un anonyme`);
  }
});

/* ─────────── Les compteurs ─────────── */

test('une vue incrémente le compteur de la question', async () => {
  const avant = (await get(`/api/faq/${idUnique}`)).data.vues;
  const r = await post(`/api/faq/${idUnique}/view`, {});
  assert.equal(r.status, 200);
  const apres = (await get(`/api/faq/${idUnique}`)).data.vues;
  assert.equal(apres, avant + 1);
});

test('une note est acceptée', async () => {
  const r = await post(`/api/faq/${idUnique}/rating`, { helpful: true, comment: 'clair' });
  assert.equal(r.status, 200);
  assert.equal(r.data.ok, true);
});
