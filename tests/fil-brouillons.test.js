'use strict';
/* Brouillons de publication : GET /api/fil/brouillons était déclarée APRÈS GET /api/fil/:id (« brouillons » lu comme un numéro → 404 « Publication introuvable. »)
   et ne patientait pas sur enrichPost (chaque brouillon sortait en {}). Un vrai serveur, une base isolée. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const H = require('./_formation-harness');

const rnd = Math.random().toString(36).slice(2, 8);
let env;
const alice = H.cookieJar(), bob = H.cookieJar(), anonyme = H.cookieJar();

test.before(async () => {
  env = await H.demarrer('brouillons');
  await H.creerApprenant(env, alice, rnd, 'Alice');
  await H.creerApprenant(env, bob, rnd, 'Bob');
});
test.after(() => env && env.stop());

test('la route des brouillons est déclarée avant « /api/fil/:id » (le routeur prend la première qui correspond)', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'server', 'index.js'), 'utf8');
  const iBrouillons = src.indexOf('route("GET", "/api/fil/brouillons"');
  const iParId = src.indexOf('route("GET", "/api/fil/:id", ');
  assert.ok(iBrouillons > 0 && iParId > 0);
  assert.ok(iBrouillons < iParId, '/api/fil/brouillons doit précéder /api/fil/:id');
});

test('sans connexion : 401', async () => {
  const r = await env.call(anonyme, 'GET', '/api/fil/brouillons');
  assert.equal(r.status, 401);
});

test('un brouillon enregistré se retrouve dans la liste (contenu complet), et seulement chez son auteur', async () => {
  const c = await env.call(alice, 'POST', '/api/fil', { contenu: 'Brouillon d’Alice — vœux de fin d’année', contenu_html: '<p>Brouillon d’Alice — vœux de fin d’année</p>', statut: 'brouillon', categorie: 'Actualité', visibilite: 'public' });
  assert.ok(c.status === 200 || c.status === 201, 'création : ' + JSON.stringify(c.data));

  const mine = await env.call(alice, 'GET', '/api/fil/brouillons');
  assert.equal(mine.status, 200, JSON.stringify(mine.data));
  assert.equal(mine.data.brouillons.length, 1);
  const b = mine.data.brouillons[0];
  assert.ok(b.id, 'le brouillon doit porter son identifiant (il sortait en {})');
  assert.equal(b.statut, 'brouillon');
  assert.match(String(b.contenu || b.corps), /Brouillon d’Alice/);

  const autre = await env.call(bob, 'GET', '/api/fil/brouillons');
  assert.equal(autre.status, 200);
  assert.deepEqual(autre.data.brouillons, [], 'Bob ne voit jamais les brouillons d’Alice');
});

test('publier un brouillon (PUT statut publie) le sort de la liste ; le supprimer aussi', async () => {
  const liste = (await env.call(alice, 'GET', '/api/fil/brouillons')).data.brouillons;
  const id = liste[0].id;
  const p = await env.call(alice, 'PUT', '/api/fil/' + id, { statut: 'publie' });
  assert.equal(p.status, 200, JSON.stringify(p.data));
  assert.equal((await env.call(alice, 'GET', '/api/fil/brouillons')).data.brouillons.length, 0);

  const c2 = await env.call(alice, 'POST', '/api/fil', { contenu: 'Second brouillon', statut: 'brouillon', categorie: 'Actualité', visibilite: 'public' });
  assert.ok(c2.status === 200 || c2.status === 201);
  const id2 = (await env.call(alice, 'GET', '/api/fil/brouillons')).data.brouillons[0].id;
  const interdit = await env.call(bob, 'DELETE', '/api/fil/' + id2);
  assert.equal(interdit.status, 403, 'un autre compte ne peut pas supprimer le brouillon');
  const d = await env.call(alice, 'DELETE', '/api/fil/' + id2);
  assert.equal(d.status, 200);
  assert.equal((await env.call(alice, 'GET', '/api/fil/brouillons')).data.brouillons.length, 0);
});
