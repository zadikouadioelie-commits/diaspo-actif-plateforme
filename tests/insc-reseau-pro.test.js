/* ===========================================================
   tests/insc-reseau-pro.test.js — fiche d'inscription → liste Réseau Pro automatique (2026-12-02)
   ===========================================================
   Demande explicite : « quand on crée une fiche d'inscription, il faut automatiquement créer dans
   l'onglet Réseau Pro une fiche du même nom et répertorier toutes les personnes qui s'inscrivent ;
   même si la fiche est supprimée, cette liste doit demeurer ».

   Lancer : node --test tests/insc-reseau-pro.test.js
   =========================================================== */
const test = require('node:test');
const assert = require('node:assert/strict');
const H = require('./_formation-harness');

let env;
test.before(async () => { env = await H.demarrer('insc-reseau-pro'); });
test.after(() => { if (env) env.stop(); });

const sql = (req, ...args) => { const db = new H.DatabaseSync(env.dbPath); try { db.exec('PRAGMA busy_timeout = 8000'); return req.trim().toLowerCase().startsWith('select') ? db.prepare(req).all(...args) : db.prepare(req).run(...args); } finally { db.close(); } };

test("création d'une fiche : liste Réseau Pro créée au même nom, inscrits ajoutés, survit à la suppression de la fiche", async () => {
  const jar = H.cookieJar();
  const rnd = Date.now();
  const c = H.compte(rnd, 'Organisateur', 'utilisateur');
  const signup = await env.call(jar, 'POST', '/api/auth/signup', c);
  assert.equal(signup.status, 201, JSON.stringify(signup.data));
  sql("UPDATE users SET role='initiative' WHERE email=?", c.email);
  // La session doit être relue pour prendre en compte le nouveau rôle.
  await env.call(jar, 'POST', '/api/auth/login', { email: c.email, password: c.password });

  const nomFiche = `Gala Test Réseau Pro ${rnd}`;
  const creation = await env.call(jar, 'POST', '/api/insc/fiches', { nom: nomFiche, visibilite: 'public' });
  assert.equal(creation.status, 201, JSON.stringify(creation.data));
  const fiche = creation.data.fiche;
  assert.ok(fiche.reseau_pro_liste_id, 'reseau_pro_liste_id doit être renseigné dès la création');

  const liste = sql('SELECT * FROM listes_diffusion WHERE id=?', fiche.reseau_pro_liste_id)[0];
  assert.ok(liste, 'la liste doit exister dans listes_diffusion');
  assert.equal(liste.nom, nomFiche, 'la liste porte le même nom que la fiche');
  assert.equal(Number(liste.proprietaire_id), Number(sql('SELECT id FROM users WHERE email=?', c.email)[0].id));

  // Un type d'inscription gratuit, créé directement (le formulaire complet de l'admin n'est pas l'objet de ce test).
  sql("INSERT INTO insc_types (fiche_id, cle, label, actif, gratuit, validation_auto) VALUES (?, 'standard', 'Standard', 1, 1, 1)", fiche.id);
  sql("UPDATE insc_fiches SET statut='publiee' WHERE id=?", fiche.id);

  const r1 = await env.call(null, 'POST', `/api/insc/public/${fiche.slug}/inscriptions`, { type_id: sql('SELECT id FROM insc_types WHERE fiche_id=?', fiche.id)[0].id, nom: 'Konate', prenom: 'Fatou', email: `fatou-${rnd}@example.com` });
  assert.equal(r1.status, 201, JSON.stringify(r1.data));

  const contacts = sql('SELECT * FROM listes_diffusion_contacts WHERE liste_id=?', fiche.reseau_pro_liste_id);
  assert.equal(contacts.length, 1, "l'inscrite doit être ajoutée à la liste Réseau Pro");
  assert.equal(contacts[0].nom, 'Fatou Konate');
  assert.equal(contacts[0].email, `fatou-${rnd}@example.com`);

  // Renommer la fiche renomme aussi la liste.
  const nomRenomme = nomFiche + ' (renommée)';
  const maj = await env.call(jar, 'PUT', `/api/insc/fiches/${fiche.id}`, { nom: nomRenomme });
  assert.equal(maj.status, 200, JSON.stringify(maj.data));
  assert.equal(sql('SELECT nom FROM listes_diffusion WHERE id=?', fiche.reseau_pro_liste_id)[0].nom, nomRenomme);

  // Suppression réelle de la fiche (en base, pour contourner le refus légitime de DELETE tant qu'il y a des
  // inscrits — voir §47, et en nettoyant nous-mêmes les tables liées comme le fait la vraie route) : la liste
  // et son contact doivent survivre, aucune clé étrangère ne les lie à la fiche.
  sql('DELETE FROM insc_inscriptions WHERE fiche_id=?', fiche.id);
  sql('DELETE FROM insc_types WHERE fiche_id=?', fiche.id);
  sql('DELETE FROM insc_historique WHERE fiche_id=?', fiche.id);
  sql('DELETE FROM insc_fiches_evenements WHERE fiche_id=?', fiche.id);
  sql('DELETE FROM insc_fiches WHERE id=?', fiche.id);
  assert.equal(sql('SELECT COUNT(*) n FROM insc_fiches WHERE id=?', fiche.id)[0].n, 0, 'la fiche est bien supprimée');
  assert.equal(sql('SELECT COUNT(*) n FROM listes_diffusion WHERE id=?', fiche.reseau_pro_liste_id)[0].n, 1, 'la liste Réseau Pro survit à la suppression de la fiche');
  assert.equal(sql('SELECT COUNT(*) n FROM listes_diffusion_contacts WHERE liste_id=?', fiche.reseau_pro_liste_id)[0].n, 1, "l'inscrite reste dans la liste après suppression de la fiche");

  // Cette liste apparaît dans le module Réseau Pro comme toute autre liste du compte.
  const mesListes = await env.call(jar, 'GET', '/api/listes-diffusion');
  assert.ok(mesListes.data.listes.some(l => l.id === fiche.reseau_pro_liste_id), "la liste apparaît dans GET /api/listes-diffusion");
});

test("import CSV d'inscrits : eux aussi rejoignent la liste Réseau Pro", async () => {
  const jar = H.cookieJar();
  const rnd = Date.now() + 1;
  const c = H.compte(rnd, 'Organisateur2', 'utilisateur');
  const signup = await env.call(jar, 'POST', '/api/auth/signup', c);
  assert.equal(signup.status, 201, JSON.stringify(signup.data));
  sql("UPDATE users SET role='initiative' WHERE email=?", c.email);
  await env.call(jar, 'POST', '/api/auth/login', { email: c.email, password: c.password });

  const nomFiche = `Import CSV Test ${rnd}`;
  const creation = await env.call(jar, 'POST', '/api/insc/fiches', { nom: nomFiche, visibilite: 'public' });
  assert.equal(creation.status, 201, JSON.stringify(creation.data));
  const fiche = creation.data.fiche;
  sql("INSERT INTO insc_types (fiche_id, cle, label, actif, gratuit, validation_auto) VALUES (?, 'standard', 'Standard', 1, 1, 1)", fiche.id);

  const csv = `Nom;Prenom;Email\nDiallo;Moussa;moussa-${rnd}@example.com`;
  const apercu = await env.call(jar, 'POST', `/api/insc/fiches/${fiche.id}/importer`, { csv });
  assert.equal(apercu.status, 200);
  assert.equal(apercu.data.importables, 1);
  const importReel = await env.call(jar, 'POST', `/api/insc/fiches/${fiche.id}/importer`, { csv, apercu: false });
  assert.equal(importReel.status, 200, JSON.stringify(importReel.data));
  assert.equal(importReel.data.importes, 1);

  const contacts = sql('SELECT * FROM listes_diffusion_contacts WHERE liste_id=?', fiche.reseau_pro_liste_id);
  assert.equal(contacts.length, 1, "l'inscrit importé doit être ajouté à la liste Réseau Pro");
  assert.equal(contacts[0].nom, 'Moussa Diallo');
});

test("inscrit sans compte Diaspo'Actif ET sans e-mail (téléphone seul) : rejoint quand même la liste Réseau Pro", async () => {
  const jar = H.cookieJar();
  const rnd = Date.now() + 2;
  const c = H.compte(rnd, 'Organisateur3', 'utilisateur');
  const signup = await env.call(jar, 'POST', '/api/auth/signup', c);
  assert.equal(signup.status, 201, JSON.stringify(signup.data));
  sql("UPDATE users SET role='initiative' WHERE email=?", c.email);
  await env.call(jar, 'POST', '/api/auth/login', { email: c.email, password: c.password });

  const nomFiche = `Sans Compte Test ${rnd}`;
  const creation = await env.call(jar, 'POST', '/api/insc/fiches', { nom: nomFiche, visibilite: 'public' });
  assert.equal(creation.status, 201, JSON.stringify(creation.data));
  const fiche = creation.data.fiche;
  sql("INSERT INTO insc_types (fiche_id, cle, label, actif, gratuit, validation_auto) VALUES (?, 'standard', 'Standard', 1, 1, 1)", fiche.id);
  sql("UPDATE insc_fiches SET statut='publiee' WHERE id=?", fiche.id);
  const typeId = sql('SELECT id FROM insc_types WHERE fiche_id=?', fiche.id)[0].id;

  // Aucun compte connecté (pas de cookie jar), aucun e-mail — seulement un téléphone, accepté par la route publique.
  const r = await env.call(null, 'POST', `/api/insc/public/${fiche.slug}/inscriptions`, { type_id: typeId, nom: 'Bamba', prenom: 'Issa', telephone: `+225${rnd}` });
  assert.equal(r.status, 201, JSON.stringify(r.data));

  const contacts = sql('SELECT * FROM listes_diffusion_contacts WHERE liste_id=?', fiche.reseau_pro_liste_id);
  assert.equal(contacts.length, 1, "la personne sans compte et sans e-mail doit quand même rejoindre la liste Réseau Pro");
  assert.equal(contacts[0].nom, 'Issa Bamba');
  assert.equal(contacts[0].telephone, `+225${rnd}`);
  assert.equal(contacts[0].user_id, null);
  assert.equal(contacts[0].email, ''); // email est NOT NULL dans ce schéma : chaîne vide quand aucune adresse n'est fournie.
});
