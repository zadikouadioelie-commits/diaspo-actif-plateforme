/* ===========================================================
   tests/insc-consommation-individuelle.test.js — 4e type de participation « Consommation individuelle » (2026-12-27)
   ===========================================================
   Demande explicite : ajouter « consommation individuelle » (entrée libre, chacun règle sa consommation sur place)
   au choix Gratuit / Partiellement payant / Payant d'un événement, et au parcours de la fiche d'inscription.
   - Un type d'inscription « consommation individuelle » reste enregistré gratuit (aucun prix, aucun paiement via la
     plateforme) mais porte l'indicateur conso_individuelle.
   - La synchro fiche → événement : uniquement des types conso/gratuits → « consommation individuelle » (valeur technique chacun_paye) ;
     avec au moins un type payant → « partiellement_payant » ; un type payant seul → « payant ».
   - Le formulaire d'événement accepte la valeur, et le filtre ?gratuit=chacun la retrouve.

   Lancer : node --test tests/insc-consommation-individuelle.test.js
   =========================================================== */
const test = require('node:test');
const assert = require('node:assert/strict');
const H = require('./_formation-harness');

let env;
test.before(async () => { env = await H.demarrer('insc-conso'); });
test.after(() => { if (env) env.stop(); });

const sql = (req, ...args) => { const db = new H.DatabaseSync(env.dbPath); try { db.exec('PRAGMA busy_timeout = 8000'); return req.trim().toLowerCase().startsWith('select') ? db.prepare(req).all(...args) : db.prepare(req).run(...args); } finally { db.close(); } };

test("fiche d'inscription : type conso, synchro vers l'événement lié, bascule gratuit/payant", async () => {
  const jar = H.cookieJar();
  const rnd = Date.now();
  const c = H.compte(rnd, 'Organisateur', 'utilisateur');
  assert.equal((await env.call(jar, 'POST', '/api/auth/signup', c)).status, 201);
  sql("UPDATE users SET role='initiative' WHERE email=?", c.email);
  await env.call(jar, 'POST', '/api/auth/login', { email: c.email, password: c.password });
  const uid = sql('SELECT id FROM users WHERE email=?', c.email)[0].id;

  const creation = await env.call(jar, 'POST', '/api/insc/fiches', { nom: `Soirée conso ${rnd}`, visibilite: 'public' });
  assert.equal(creation.status, 201, JSON.stringify(creation.data));
  const fiche = creation.data.fiche;
  sql("UPDATE insc_fiches SET statut='publiee' WHERE id=?", fiche.id);
  sql("INSERT INTO evenements (owner_user_id, titre, date_evt, statut, type_participation) VALUES (?, 'Soirée conso (test)', '2030-01-01', 'publie', 'gratuit')", uid);
  const evt = sql("SELECT id FROM evenements WHERE titre='Soirée conso (test)' ORDER BY id DESC LIMIT 1")[0];
  sql('INSERT INTO insc_fiches_evenements (fiche_id, evenement_id) VALUES (?, ?)', fiche.id, evt.id);
  const partEvt = () => sql('SELECT type_participation, prix_min FROM evenements WHERE id=?', evt.id)[0];

  // 1. Type « consommation individuelle » : enregistré gratuit, sans prix, avec l'indicateur.
  const t1 = await env.call(jar, 'POST', `/api/insc/fiches/${fiche.id}/types`, { label: 'Entrée libre', conso_individuelle: 1, gratuit: 0, prix: 25 });
  assert.equal(t1.status, 201, JSON.stringify(t1.data));
  const ligne1 = sql('SELECT gratuit, prix, conso_individuelle FROM insc_types WHERE id=?', t1.data.id)[0];
  assert.equal(Number(ligne1.gratuit), 1, 'un type conso est enregistré gratuit, même si on envoie gratuit=0');
  assert.equal(ligne1.prix, null, 'aucun prix pour un type conso');
  assert.equal(Number(ligne1.conso_individuelle), 1);
  assert.equal(partEvt().type_participation, 'chacun_paye', "l'événement lié passe en consommation individuelle");
  assert.ok(!(partEvt().prix_min > 0), 'aucun prix minimum');

  // 2. La page publique de la fiche renvoie l'indicateur.
  const pub = await env.call(null, 'GET', `/api/insc/public/${fiche.slug}`);
  assert.equal(pub.status, 200);
  assert.equal(Number(pub.data.types.find(t => t.id === t1.data.id).conso_individuelle), 1);

  // 3. Un type payant en plus : l'événement devient « partiellement payant ».
  const t2 = await env.call(jar, 'POST', `/api/insc/fiches/${fiche.id}/types`, { label: 'VIP', gratuit: 0, prix: 40 });
  assert.equal(t2.status, 201, JSON.stringify(t2.data));
  assert.equal(Number(sql('SELECT conso_individuelle FROM insc_types WHERE id=?', t2.data.id)[0].conso_individuelle), 0);
  assert.equal(partEvt().type_participation, 'partiellement_payant');
  assert.equal(Number(partEvt().prix_min), 40);

  // 4. Le type payant repasse en « consommation individuelle » (PUT) : plus de prix, événement en conso.
  const maj = await env.call(jar, 'PUT', `/api/insc/types/${t2.data.id}`, { gratuit: 1, conso_individuelle: 1 });
  assert.equal(maj.status, 200, JSON.stringify(maj.data));
  const l2 = sql('SELECT gratuit, prix, conso_individuelle FROM insc_types WHERE id=?', t2.data.id)[0];
  assert.equal(Number(l2.conso_individuelle), 1);
  assert.equal(l2.prix, null);
  assert.equal(partEvt().type_participation, 'chacun_paye');

  // 5. « Gratuit » choisi sans préciser conso_individuelle : l'indicateur retombe à 0. Le choix « consommation individuelle » déjà posé sur l'événement n'est pas écrasé par un simple « gratuit » (règle de l'autre session : jamais écrasé par un tarif gratuit).
  assert.equal((await env.call(jar, 'PUT', `/api/insc/types/${t1.data.id}`, { gratuit: 1 })).status, 200);
  assert.equal((await env.call(jar, 'PUT', `/api/insc/types/${t2.data.id}`, { gratuit: 1 })).status, 200);
  assert.equal(Number(sql('SELECT conso_individuelle FROM insc_types WHERE id=?', t1.data.id)[0].conso_individuelle), 0);
  assert.equal(partEvt().type_participation, 'chacun_paye');

  // 6. Un seul type payant sans aucun conso : « payant ».
  assert.equal((await env.call(jar, 'PUT', `/api/insc/types/${t1.data.id}`, { gratuit: 0, prix: 15 })).status, 200);
  assert.equal(partEvt().type_participation, 'partiellement_payant', 't2 reste gratuit simple + t1 payant');
  sql('UPDATE insc_types SET actif=0 WHERE id=?', t2.data.id);
  assert.equal((await env.call(jar, 'PUT', `/api/insc/types/${t1.data.id}`, { prix: 20 })).status, 200);
  assert.equal(partEvt().type_participation, 'payant');
});

test("formulaire d'événement : la valeur est acceptée et le filtre « conso » la retrouve", async () => {
  const jar = H.cookieJar();
  const rnd = Date.now() + 1;
  const c = H.compte(rnd, 'Organisateur', 'utilisateur');
  assert.equal((await env.call(jar, 'POST', '/api/auth/signup', c)).status, 201);
  sql("UPDATE users SET role='initiative' WHERE email=?", c.email);
  await env.call(jar, 'POST', '/api/auth/login', { email: c.email, password: c.password });

  const r = await env.call(jar, 'POST', '/api/evenements', { titre: `Afterwork conso ${rnd}`, date_evt: '2030-03-03', type_participation: 'chacun_paye', statut: 'publie' });
  assert.ok(r.status === 200 || r.status === 201, JSON.stringify(r.data));
  const id = r.data.id || r.data.evenement?.id;
  assert.ok(id, 'événement créé');
  assert.equal(sql('SELECT type_participation FROM evenements WHERE id=?', id)[0].type_participation, 'chacun_paye');

  // Une valeur inconnue est toujours ramenée à « gratuit ».
  const r2 = await env.call(jar, 'POST', '/api/evenements', { titre: `Valeur inconnue ${rnd}`, date_evt: '2030-03-04', type_participation: 'n_importe_quoi', statut: 'publie' });
  const id2 = r2.data.id || r2.data.evenement?.id;
  assert.equal(sql('SELECT type_participation FROM evenements WHERE id=?', id2)[0].type_participation, 'gratuit');

  const liste = await env.call(jar, 'GET', '/api/evenements?gratuit=chacun');
  assert.equal(liste.status, 200);
  const ids = (liste.data.evenements || []).map(e => Number(e.id));
  assert.ok(ids.includes(Number(id)), 'le filtre conso retrouve l\'événement');
  assert.ok(!ids.includes(Number(id2)), 'et pas les autres');
});
