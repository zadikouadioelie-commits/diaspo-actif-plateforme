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
