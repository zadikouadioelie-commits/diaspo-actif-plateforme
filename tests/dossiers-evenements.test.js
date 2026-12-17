/* ===========================================================
   tests/dossiers-evenements.test.js — « Fiches par événement » (2026-12-10)
   ===========================================================
   Demande explicite : ranger, pour chaque événement, les listes générées automatiquement (inscrits,
   présents, liste d'attente) avec TOUTES les informations de chaque personne, pour pouvoir la joindre
   par e-mail ou par Diaspo'Actif même une fois la fiche supprimée — et lever la demande de contact
   dès l'inscription.

   Lancer : node --test tests/dossiers-evenements.test.js
   =========================================================== */
const test = require('node:test');
const assert = require('node:assert/strict');
const D = require('../server/dossiers-evenements');
const H = require('./_formation-harness');

/* ---------- Partie pure ---------- */
test("typeDeChamp reconnaît adresse, code postal, ville et pays (accents et majuscules tolérés)", () => {
  assert.equal(D.typeDeChamp("Adresse postale"), "adresse");
  assert.equal(D.typeDeChamp("Code postal"), "code_postal");
  assert.equal(D.typeDeChamp("Ville de résidence"), "ville");
  assert.equal(D.typeDeChamp("PAYS"), "pays");
  assert.equal(D.typeDeChamp("Régime alimentaire"), null);
});

test("coordonneesDepuisInscription fusionne l'inscription et les réponses du formulaire", () => {
  const c = D.coordonneesDepuisInscription({
    insc: { prenom: "Fatou", nom: "Konaté", email: "f@x.org", telephone: "+33600000000" },
    champs: [
      { nom: "adr", libelle: "Adresse", type_champ: "texte" }, { nom: "v", libelle: "Ville", type_champ: "texte" },
      { nom: "r", libelle: "Régime alimentaire", type_champ: "choix" }, { nom: "vide", libelle: "Commentaire", type_champ: "texte" },
    ],
    reponses: { adr: "12 rue des Lilas", v: "Lyon", r: ["Végétarien", "Sans gluten"], vide: "", importe_depuis: "CSV", orpheline: "valeur conservée" },
  });
  assert.equal(c.prenom, "Fatou"); assert.equal(c.nom_famille, "Konaté");
  assert.equal(c.adresse, "12 rue des Lilas"); assert.equal(c.ville, "Lyon");
  assert.deepEqual(c.autres.find(a => a.label === "Régime alimentaire"), { label: "Régime alimentaire", valeur: "Végétarien, Sans gluten" });
  assert.ok(c.autres.some(a => a.label === "orpheline"), "une réponse sans champ connu est conservée");
  assert.ok(!c.autres.some(a => a.label === "Commentaire"), "une réponse vide n'est pas listée");
  assert.ok(!c.autres.some(a => a.label === "importe_depuis"));
});

test("aplatirContact sépare prénom et nom, lit la copie des réponses et traduit les statuts", () => {
  const p = D.aplatirContact({ id: 1, user_id: null, nom: "Fatou Konaté", prenom: "Fatou", email: "f@x.org", telephone: "+33",
    donnees_json: JSON.stringify({ type_label: "VIP", statut: "confirme", statut_paiement: "paye", inscrit_le: "2026-12-01 10:00:00", reference: "DA-1", autres: [{ label: "Régime", valeur: "Halal" }] }) });
  assert.equal(p.prenom, "Fatou"); assert.equal(p.nom_famille, "Konaté");
  assert.equal(p.statut, "Confirmé(e)"); assert.equal(p.paiement, "Payé"); assert.equal(p.inscrit_le, "2026-12-01");
  assert.equal(p.autres["Régime"], "Halal"); assert.equal(p.joignable_diaspoactif, false);
});

test("colonnesVisibles masque les colonnes vides ; l'export CSV est complet et protège les formules", () => {
  const plats = [
    D.aplatirContact({ id: 1, nom: "A B", prenom: "A", nom_famille: "B", email: "a@x.org", adresse: "=HYPERLINK(\"x\")", donnees_json: JSON.stringify({ autres: [{ label: "Régime", valeur: "Halal" }] }) }),
    D.aplatirContact({ id: 2, user_id: 9, nom: "C D", email: "c@x.org" }),
  ];
  const cles = D.colonnesVisibles(plats).map(c => c.cle);
  assert.ok(cles.includes("prenom") && cles.includes("adresse") && cles.includes("autres:Régime"));
  assert.ok(!cles.includes("telephone") && !cles.includes("pays"), "colonnes vides masquées");
  const csv = D.csvTexte(plats);
  assert.match(csv.split("\r\n")[0], /Prénom.*Nom.*E-mail.*Adresse.*Régime.*Joignable sur Diaspo'Actif/);
  assert.ok(csv.includes(`"'=HYPERLINK(""x"")"`), "une cellule commençant par = est neutralisée");
  assert.ok(csv.split("\r\n")[2].endsWith('"Oui"'), "le contact avec compte est joignable sur Diaspo'Actif");
});

test("CSV pour Excel français : séparateur « ; » et numéro de téléphone groupé pour garder le 0", () => {
  const plats = [D.aplatirContact({ id: 1, nom: "A B", prenom: "A", nom_famille: "B", email: "a@x.org", telephone: "0679682316" })];
  const csv = D.csvTexte(plats, ";");
  const [entete, ligne] = csv.split("\r\n");
  assert.ok(entete.startsWith('"Prénom";"Nom";"E-mail"'), "colonnes séparées par des points-virgules");
  assert.ok(ligne.includes('"06 79 68 23 16"'), "le 0 de tête du téléphone survit à Excel");
  assert.ok(D.csvTexte(plats).split("\r\n")[0].includes('","'), "séparateur par défaut inchangé");
});

/* ---------- Intégration ---------- */
let env;
test.before(async () => { env = await H.demarrer('dossiers-evenements'); });
test.after(() => { if (env) env.stop(); });
const sql = (req, ...args) => { const db = new H.DatabaseSync(env.dbPath); try { db.exec('PRAGMA busy_timeout = 8000'); return req.trim().toLowerCase().startsWith('select') ? db.prepare(req).all(...args) : db.prepare(req).run(...args); } finally { db.close(); } };

async function creerCompte(rnd, nom, role) {
  const jar = H.cookieJar();
  const c = H.compte(rnd, nom, 'utilisateur');
  const s = await env.call(jar, 'POST', '/api/auth/signup', c);
  assert.equal(s.status, 201, JSON.stringify(s.data));
  if (role !== 'utilisateur') sql("UPDATE users SET role=? WHERE email=?", role, c.email);
  await env.call(jar, 'POST', '/api/auth/login', { email: c.email, password: c.password });
  return { jar, c, id: sql('SELECT id FROM users WHERE email=?', c.email)[0].id };
}

test("un événement a son dossier ; une inscription y copie toutes les coordonnées ; tout survit à la suppression de la fiche", async () => {
  const rnd = Date.now();
  const orga = await creerCompte(rnd, 'Orga', 'initiative');
  const evId = Number(sql("INSERT INTO evenements (titre, date_evt, owner_user_id, statut) VALUES (?,?,?,'ouvert')", `Gala ${rnd}`, '2027-03-01', orga.id).lastInsertRowid);

  const fiche = (await env.call(orga.jar, 'POST', '/api/insc/fiches', { nom: `Fiche Gala ${rnd}`, visibilite: 'public' })).data.fiche;
  sql("INSERT INTO insc_fiches_evenements (fiche_id, evenement_id) VALUES (?,?)", fiche.id, evId);
  sql("INSERT INTO insc_types (fiche_id, cle, label, actif, gratuit, validation_auto) VALUES (?, 'standard', 'Standard', 1, 1, 1)", fiche.id);
  sql("UPDATE insc_fiches SET statut='publiee' WHERE id=?", fiche.id);
  const typeId = sql('SELECT id FROM insc_types WHERE fiche_id=?', fiche.id)[0].id;
  sql("INSERT INTO insc_champs (type_id, nom, libelle, type_champ, obligatoire, actif, position) VALUES (?,?,?,?,0,1,1)", typeId, 'adr', 'Adresse', 'texte');
  sql("INSERT INTO insc_champs (type_id, nom, libelle, type_champ, obligatoire, actif, position) VALUES (?,?,?,?,0,1,2)", typeId, 'ville', 'Ville', 'texte');
  sql("INSERT INTO insc_champs (type_id, nom, libelle, type_champ, obligatoire, actif, position) VALUES (?,?,?,?,0,1,3)", typeId, 'menu', 'Menu souhaité', 'texte');

  const participant = await creerCompte(rnd + 1, 'Participante', 'utilisateur');
  const r = await env.call(participant.jar, 'POST', `/api/insc/public/${fiche.slug}/inscriptions`, {
    type_id: typeId, nom: 'Konaté', prenom: 'Fatou', email: `fatou-${rnd}@example.com`, telephone: '+33611223344',
    reponses: { adr: '12 rue des Lilas', ville: 'Lyon', menu: 'Végétarien' },
  });
  assert.equal(r.status, 201, JSON.stringify(r.data));

  // Le dossier de l'événement existe, avec sa liste « Inscrits » alimentée.
  const dossiers = (await env.call(orga.jar, 'GET', '/api/dossiers-evenements')).data.dossiers;
  const d = dossiers.find(x => x.evenement_id === evId);
  assert.ok(d, "l'événement a son dossier");
  assert.deepEqual(d.listes.map(l => l.type_liste), ['inscrits', 'presents']);
  const inscrits = d.listes.find(l => l.type_liste === 'inscrits');
  assert.equal(inscrits.nb_contacts, 1);

  // Le contact porte toutes les informations disponibles.
  const detail = (await env.call(orga.jar, 'GET', `/api/listes-diffusion/${inscrits.id}/contacts`)).data;
  const p = detail.plats[0];
  assert.equal(p.prenom, 'Fatou'); assert.equal(p.nom_famille, 'Konaté');
  assert.equal(p.email, `fatou-${rnd}@example.com`); assert.equal(p.telephone, '+33611223344');
  assert.equal(p.adresse, '12 rue des Lilas'); assert.equal(p.ville, 'Lyon');
  assert.equal(p.autres['Menu souhaité'], 'Végétarien'); assert.equal(p.type, 'Standard');
  assert.equal(p.joignable_diaspoactif, true);
  assert.ok(detail.colonnes.some(c => c.cle === 'adresse'));
  assert.ok(Array.isArray(detail.contacts) && detail.contacts.length === 1, "le format historique « contacts » est conservé");

  // Fiche complète d'un contact.
  const fc = await env.call(orga.jar, 'GET', `/api/dossiers-evenements/contacts/${p.id}`);
  assert.equal(fc.status, 200); assert.equal(fc.data.contact.adresse, '12 rue des Lilas');
  // Un autre compte ne peut pas lire cette fiche.
  const intrus = await creerCompte(rnd + 2, 'Intrus', 'initiative');
  assert.equal((await env.call(intrus.jar, 'GET', `/api/dossiers-evenements/contacts/${p.id}`)).status, 404);

  // Export CSV complet.
  const entetes = {}; orga.jar.apply(entetes);
  const csv = await fetch(env.base + `/api/listes-diffusion/${inscrits.id}/export`, { headers: entetes });
  assert.equal(csv.status, 200);
  const texte = await csv.text();
  assert.match(texte, /Prénom/); assert.match(texte, /12 rue des Lilas/); assert.match(texte, /Menu souhaité/);

  // Suppression de la fiche et de ses inscriptions : le dossier et le contact restent.
  sql('DELETE FROM insc_inscriptions WHERE fiche_id=?', fiche.id);
  sql('DELETE FROM insc_champs WHERE type_id=?', typeId);
  sql('DELETE FROM insc_types WHERE fiche_id=?', fiche.id);
  sql('DELETE FROM insc_historique WHERE fiche_id=?', fiche.id);
  sql('DELETE FROM insc_fiches_evenements WHERE fiche_id=?', fiche.id);
  sql('DELETE FROM insc_fiches WHERE id=?', fiche.id);
  const apres = (await env.call(orga.jar, 'GET', `/api/listes-diffusion/${inscrits.id}/contacts`)).data;
  assert.equal(apres.plats.length, 1, "le contact survit à la suppression de la fiche");
  assert.equal(apres.plats[0].adresse, '12 rue des Lilas', "ses informations aussi");

  // Même l'événement supprimé : le dossier reste, signalé comme supprimé.
  sql('DELETE FROM evenements WHERE id=?', evId);
  const dApres = (await env.call(orga.jar, 'GET', '/api/dossiers-evenements')).data.dossiers.find(x => x.evenement_id === evId);
  assert.ok(dApres && dApres.supprime === true, "le dossier d'un événement supprimé est conservé");
  assert.equal(dApres.evenement.titre, `Gala ${rnd}`);
});

test("une personne inscrite est joignable sans demande de contact (message direct et message de groupe) ; un inconnu ne l'est pas", async () => {
  const rnd = Date.now() + 100;
  const orga = await creerCompte(rnd, 'Orga2', 'initiative');
  const evId = Number(sql("INSERT INTO evenements (titre, date_evt, owner_user_id, statut) VALUES (?,?,?,'ouvert')", `Soirée ${rnd}`, '2027-04-01', orga.id).lastInsertRowid);
  const fiche = (await env.call(orga.jar, 'POST', '/api/insc/fiches', { nom: `Fiche Soirée ${rnd}`, visibilite: 'public' })).data.fiche;
  sql("INSERT INTO insc_fiches_evenements (fiche_id, evenement_id) VALUES (?,?)", fiche.id, evId);
  sql("INSERT INTO insc_types (fiche_id, cle, label, actif, gratuit, validation_auto) VALUES (?, 'standard', 'Standard', 1, 1, 1)", fiche.id);
  sql("UPDATE insc_fiches SET statut='publiee' WHERE id=?", fiche.id);
  const typeId = sql('SELECT id FROM insc_types WHERE fiche_id=?', fiche.id)[0].id;

  const inscrit = await creerCompte(rnd + 1, 'Inscrit', 'utilisateur');
  const inconnu = await creerCompte(rnd + 2, 'Inconnu', 'utilisateur');

  // Avant l'inscription : demande de contact exigée.
  const avant = await env.call(orga.jar, 'POST', '/api/conversations', { user_id: inscrit.id });
  assert.equal(avant.status, 403); assert.equal(avant.data.code, 'contact_requis');

  const r = await env.call(inscrit.jar, 'POST', `/api/insc/public/${fiche.slug}/inscriptions`, { type_id: typeId, nom: 'Inscrit', prenom: 'Test', email: inscrit.c.email });
  assert.equal(r.status, 201, JSON.stringify(r.data));

  // Après l'inscription : la demande de contact est levée automatiquement.
  const apres = await env.call(orga.jar, 'POST', '/api/conversations', { user_id: inscrit.id });
  assert.equal(apres.status, 201, JSON.stringify(apres.data));
  // Un compte qui n'est pas inscrit reste soumis à la demande.
  const non = await env.call(orga.jar, 'POST', '/api/conversations', { user_id: inconnu.id });
  assert.equal(non.status, 403); assert.equal(non.data.code, 'contact_requis');

  // Message de groupe : une conversation est créée pour chaque participant qui n'en a pas, sans demande préalable.
  const inscrit2 = await creerCompte(rnd + 3, 'Inscrit2', 'utilisateur');
  const r2 = await env.call(inscrit2.jar, 'POST', `/api/insc/public/${fiche.slug}/inscriptions`, { type_id: typeId, nom: 'Deux', prenom: 'Test', email: inscrit2.c.email });
  assert.equal(r2.status, 201, JSON.stringify(r2.data));
  const liste = (await env.call(orga.jar, 'GET', '/api/dossiers-evenements')).data.dossiers.find(x => x.evenement_id === evId).listes.find(l => l.type_liste === 'inscrits');
  const g = await env.call(orga.jar, 'POST', `/api/listes-diffusion/${liste.id}/message-groupe`, { contenu: 'Bonjour à toutes et à tous' });
  assert.equal(g.status, 200, JSON.stringify(g.data));
  assert.equal(g.data.envoyes, 2); assert.equal(g.data.ignores, 0);
  assert.equal(sql('SELECT COUNT(*) n FROM messages m JOIN conversations c ON c.id=m.conversation_id WHERE c.user1_id=? AND c.user2_id=?', orga.id, inscrit2.id)[0].n, 1, "la conversation est créée à la volée pour le second participant");

  // Canal e-mail : une personne sans adresse exploitable est comptée, jamais de plantage (envoi non configuré en test).
  const m = await env.call(orga.jar, 'POST', `/api/listes-diffusion/${liste.id}/message-groupe`, { contenu: 'Rappel par e-mail', par_diaspoactif: false, par_email: true });
  assert.equal(m.status, 200, JSON.stringify(m.data));
  assert.equal(m.data.envoyes, 0, "aucun message Diaspo'Actif quand ce canal est décoché");
  const aucun = await env.call(orga.jar, 'POST', `/api/listes-diffusion/${liste.id}/message-groupe`, { contenu: 'x', par_diaspoactif: false, par_email: false });
  assert.equal(aucun.status, 400, 'au moins un canal est exigé');

  // Le blocage l'emporte toujours.
  sql("INSERT INTO contacts_bloques (bloqueur_id, bloque_id) VALUES (?,?)", inscrit.id, orga.id);
  const bloque = await env.call(orga.jar, 'POST', '/api/conversations', { user_id: inscrit.id });
  assert.equal(bloque.status, 403);
});

test("chaque colonne de contact utilisée par les listes d'événement existe aussi en PostgreSQL (la production)", () => {
  // db.js ajoute certaines colonnes par PRAGMA (SQLite seulement) : sans miroir dans pg-init.js, la production plante
  // (« column telephone … does not exist », 2026-12-17) et les listes d'inscrits restent vides.
  const fs = require("node:fs"), path = require("node:path");
  const pg = fs.readFileSync(path.join(__dirname, "..", "server", "pg-init.js"), "utf8");
  const insert = fs.readFileSync(path.join(__dirname, "..", "server", "dossiers-evenements.js"), "utf8")
    .match(/INSERT INTO listes_diffusion_contacts \(([^)]+)\)/);
  assert.ok(insert, "requête d'insertion introuvable");
  const dansLeSchemaDeBase = ["id", "liste_id", "user_id", "email", "nom", "created_at"];
  for (const col of insert[1].split(",").map((c) => c.trim()).filter((c) => !dansLeSchemaDeBase.includes(c))) {
    assert.ok(pg.includes("['listes_diffusion_contacts', '" + col + "'"), "colonne absente de pg-init.js : " + col);
  }
});
