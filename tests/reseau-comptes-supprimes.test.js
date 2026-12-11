/* Le Réseau Professionnel ne montre pas les initiatives dont le compte est supprimé (adresse anonymisée en
   « compte-supprime-…@diaspoactif.invalid ») ni celles des comptes de démonstration (constat du 2026-12-10 :
   des fiches de test restaient visibles du public après la suppression de leur compte). */
const test = require('node:test');
const assert = require('node:assert/strict');
const H = require('./_formation-harness');

let env;
test.before(async () => { env = await H.demarrer('reseau-supprimes'); });
test.after(() => { if (env) env.stop(); });
const sql = (req, ...args) => { const db = new H.DatabaseSync(env.dbPath); try { db.exec('PRAGMA busy_timeout = 8000'); return req.trim().toLowerCase().startsWith('select') ? db.prepare(req).all(...args) : db.prepare(req).run(...args); } finally { db.close(); } };

test("une initiative dont le compte est supprimé n'apparaît plus dans le Réseau Pro, les autres oui", async () => {
  const rnd = Date.now();
  const creer = async (nom, email) => {
    const c = H.compte(rnd, nom, 'utilisateur');
    const s = await env.call(H.cookieJar(), 'POST', '/api/auth/signup', c);
    assert.equal(s.status, 201, JSON.stringify(s.data));
    const id = sql('SELECT id FROM users WHERE email=?', c.email)[0].id;
    if (email) sql('UPDATE users SET email=? WHERE id=?', email, id);
    sql("INSERT INTO initiatives (nom, owner_user_id, numero_immatriculation) VALUES (?,?,?)", `Structure ${nom} ${rnd}`, id, `RNA-${nom}-${rnd}`);
  };
  await creer('Vivante', null);
  await creer('Supprimee', `compte-supprime-1-${rnd}@diaspoactif.invalid`);
  const r = await env.call(null, 'GET', '/api/reseau?limit=200');
  assert.equal(r.status, 200);
  const noms = r.data.initiatives.map(i => i.nom);
  assert.ok(noms.includes(`Structure Vivante ${rnd}`), 'la structure active reste visible');
  assert.ok(!noms.includes(`Structure Supprimee ${rnd}`), 'la structure du compte supprimé est masquée');
});

/* Refonte de l'Annuaire (lot 2) : chaque fiche porte les mentions réelles « partenaire officiel » (ligne active de
   partenaires_officiels) et le nombre d'abonnés du propriétaire — jamais déduits ni inventés. */
test("les fiches du Réseau Pro indiquent partenaire_officiel et nb_abonnes d'après les données réelles", async () => {
  const rnd = Date.now() + 1;
  const creer = async (nom) => {
    const c = H.compte(rnd, nom, 'utilisateur');
    const s = await env.call(H.cookieJar(), 'POST', '/api/auth/signup', c);
    assert.equal(s.status, 201, JSON.stringify(s.data));
    const id = sql('SELECT id FROM users WHERE email=?', c.email)[0].id;
    sql("INSERT INTO initiatives (nom, owner_user_id, numero_immatriculation, organisation_verifiee) VALUES (?,?,?,?)", `Orga ${nom} ${rnd}`, id, `RNA-${nom}-${rnd}`, nom === 'Partenaire' ? 1 : 0);
    return id;
  };
  const idPartenaire = await creer('Partenaire');
  const idSimple = await creer('Simple');
  const idSuiveur = await creer('Suiveur');
  sql("INSERT INTO partenaires_officiels (user_id, statut) VALUES (?, 'active')", idPartenaire);
  sql('INSERT INTO user_follows (follower_id, followed_id) VALUES (?,?)', idSuiveur, idPartenaire);
  sql('INSERT INTO user_follows (follower_id, followed_id) VALUES (?,?)', idSuiveur, idSimple);
  const r = await env.call(null, 'GET', '/api/reseau?limit=500');
  assert.equal(r.status, 200);
  const trouve = nom => r.data.initiatives.find(i => i.nom === `Orga ${nom} ${rnd}`);
  assert.equal(trouve('Partenaire').partenaire_officiel, true);
  assert.equal(trouve('Simple').partenaire_officiel, false, 'sans ligne active, jamais partenaire officiel');
  assert.equal(trouve('Partenaire').nb_abonnes, 1);
  assert.equal(trouve('Suiveur').nb_abonnes, 0);
  sql("UPDATE partenaires_officiels SET statut='suspendue' WHERE user_id=?", idPartenaire);
  const r2 = await env.call(null, 'GET', '/api/reseau?limit=500');
  assert.equal(r2.data.initiatives.find(i => i.nom === `Orga Partenaire ${rnd}`).partenaire_officiel, false, 'un partenariat suspendu ne s\'affiche plus');
});
