/* ===========================================================
   tests/insc-export.test.js — « Exporter les inscrits » (2026-12-02)
   Fiche partageable des inscrits : un par un, par type d'inscription ou tous ; colonnes (nom, prénom, e-mail, téléphone, adresse postale,
   réponses du formulaire, statut…) + récapitulatif ; Excel / CSV / PDF imprimable / e-mail.
   Lancer : node --test tests/insc-export.test.js
   =========================================================== */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const H = require('./_formation-harness');
const X = require('../server/insc-export');

const source = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

const TYPES = [
  { id: 1, label: 'Participant', champs: [{ nom: 'adresse', libelle: 'Adresse postale', position: 1 }, { nom: 'cp', libelle: 'Code postal', position: 2 }, { nom: 'regime', libelle: 'Régime alimentaire', position: 3 }] },
  { id: 2, label: 'Bénévole', champs: [{ nom: 'dispo', libelle: 'Disponibilités', position: 1 }] },
];
const LIGNES = [
  { id: 10, type_id: 1, type_label: 'Participant', reference: 'DA-1', nom: 'Kouassi', prenom: 'Awa', email: 'awa@example.com', telephone: '+33612345678', statut: 'confirme', statut_paiement: 'paye', created_at: '2026-11-20 10:00:00', user_id: 5, reponses_json: JSON.stringify({ adresse: '12 rue des Lilas', cp: '01000', regime: 'Végétarien' }) },
  { id: 11, type_id: 1, type_label: 'Participant', reference: 'DA-2', nom: 'Traoré', prenom: 'Issa', email: 'issa@example.com', telephone: '', statut: 'inscrit', statut_paiement: 'non_concerne', created_at: '2026-11-21 10:00:00', user_id: null, reponses_json: JSON.stringify({ adresse: '=HYPERLINK("http://x")' }) },
  { id: 12, type_id: 2, type_label: 'Bénévole', reference: 'DA-3', nom: 'Diallo', prenom: 'Fatou', email: 'fatou@example.com', telephone: '0600000000', statut: 'liste_attente', statut_paiement: 'non_concerne', created_at: '2026-11-22 10:00:00', user_id: null, reponses_json: JSON.stringify({ dispo: ['Samedi', 'Dimanche'], inconnu_importe: 'valeur importée' }) },
];

test('construire : colonnes (adresse juste après le téléphone), réponses, récapitulatif par type', () => {
  const ex = X.construire({ fiche: { nom: 'Gala' }, inscriptions: LIGNES, types: TYPES, comptes: { 5: { ville: 'Lyon', pays: 'France' } }, scans: { 10: { entree: '2026-12-01 19:00:00', derniere: 'entree' } } });
  const e = ex.entetes;
  assert.deepEqual(e.slice(0, 6), ['Référence', "Type d'inscription", 'Nom', 'Prénom', 'E-mail', 'Téléphone']);
  assert.ok(e.indexOf('Adresse postale') === 6 && e.indexOf('Code postal') === 7, 'les colonnes d\'adresse postale suivent le téléphone');
  assert.ok(e.includes('Ville (compte Diaspo\'Actif)') && e.includes('Pays (compte Diaspo\'Actif)'), 'ville et pays du compte repris quand le formulaire ne les demande pas');
  assert.ok(e.includes('Régime alimentaire') && e.includes('Disponibilités') && e.includes('inconnu_importe'), 'toutes les réponses, même les clés importées sans question');
  const col = (n) => e.indexOf(n);
  assert.equal(ex.lignes[0][col('Code postal')], '01000');
  assert.equal(ex.lignes[0][col('Statut')], 'Confirmée');
  assert.equal(ex.lignes[0][col('Paiement')], 'Payé');
  assert.equal(ex.lignes[0][col('Présence')], 'Dans la salle');
  assert.equal(ex.lignes[1][col('Présence')], 'Non pointé');
  assert.equal(ex.lignes[2][col('Disponibilités')], 'Samedi ; Dimanche');
  assert.equal(ex.lignes[0][col("Ville (compte Diaspo'Actif)")], 'Lyon');
  assert.equal(ex.lignes[1][col('Compte Diaspo\'Actif')], 'Non');
  /* Récapitulatif : 2 types + total. */
  assert.deepEqual(ex.recapLignes.map(l => l[0]), ['Participant', 'Bénévole', 'Total']);
  assert.deepEqual(ex.recapLignes[0].slice(1), [2, 1, 1, 0, 0, 1, 1]);
  assert.deepEqual(ex.recapLignes[2].slice(1), [3, 1, 1, 1, 0, 1, 1]);
});

test('construire : la rue, le code postal et la date de naissance du compte ne sont jamais ajoutés', () => {
  const ex = X.construire({ fiche: { nom: 'Gala' }, inscriptions: [LIGNES[2]], types: TYPES, comptes: { 5: { ville: 'Lyon', pays: 'France', adresse: '1 rue secrète', code_postal: '69000' } }, scans: {} });
  const tout = JSON.stringify(ex);
  assert.ok(!tout.includes('rue secrète') && !tout.includes('69000'));
});

test('formats : CSV neutralise les formules mais garde le « + » d\'un numéro ; Excel force le texte (zéros du code postal)', () => {
  const ex = X.construire({ fiche: { nom: 'Gala' }, inscriptions: LIGNES, types: TYPES, comptes: {}, scans: {} });
  const csv = X.versCsv(ex);
  assert.ok(csv.startsWith('﻿'), 'BOM : Excel lit l\'UTF-8');
  assert.ok(csv.includes('"+33612345678"'), 'le + d\'un numéro de téléphone est conservé');
  assert.ok(csv.includes('"\'=HYPERLINK'), 'une réponse qui commence par = ne devient jamais une formule');
  assert.ok(csv.includes('"01000"'));
  const xls = X.versExcel(ex);
  assert.ok(xls.includes("mso-number-format:'\\@'"), 'cellules en texte');
  assert.ok(xls.includes('Récapitulatif') && xls.includes('Liste des inscrits (3)'));
  assert.ok(xls.includes('=HYPERLINK(&quot;http://x&quot;)'), 'le HTML est échappé (aucune balise injectée par une réponse)');
});

test('une seule personne : page imprimable et e-mail en fiche verticale ; plusieurs : récapitulatif + tableau', () => {
  const un = X.construire({ fiche: { nom: 'Gala' }, inscriptions: [LIGNES[0]], types: TYPES, comptes: {}, scans: {} });
  const pdf1 = X.versImprimable(un);
  assert.ok(pdf1.includes('A4 portrait') && pdf1.includes('Awa Kouassi'), 'fiche individuelle verticale (prénom puis nom)');
  assert.ok(pdf1.includes('12 rue des Lilas') && pdf1.includes('window.print'));
  const mail1 = X.versEmailHtml(un, { message: 'Voici la fiche <script>alert(1)</script>', expediteur: 'Marie' });
  assert.ok(mail1.includes('12 rue des Lilas') && !mail1.includes('<script>alert'), 'le message est échappé');
  const tous = X.construire({ fiche: { nom: 'Gala' }, inscriptions: LIGNES, types: TYPES, comptes: {}, scans: {} });
  const pdfN = X.versImprimable(tous);
  assert.ok(pdfN.includes('landscape') && pdfN.includes('Récapitulatif') && pdfN.includes('Traoré'));
});

test('API : propriétaire et administrateur exportent (tous / par type / une personne) ; un tiers ou un visiteur anonyme sont refusés ; e-mail validé', async () => {
  const env = await H.demarrer('insc-export');
  try {
    const rnd = Date.now().toString(36);
    const jarProprio = H.cookieJar(), jarTiers = H.cookieJar(), jarAdmin = H.cookieJar();
    const proprio = await H.creerApprenant(env, jarProprio, rnd, 'Proprio');
    await H.creerApprenant(env, jarTiers, rnd, 'Tiers');
    await H.creerFormateur(env, jarAdmin, rnd, 'Admin');

    const sq = new H.DatabaseSync(env.dbPath);
    sq.exec('PRAGMA busy_timeout=15000');
    const idProprio = sq.prepare('SELECT id FROM users WHERE email=?').get(proprio.email).id;
    const fiche = Number(sq.prepare("INSERT INTO insc_fiches (owner_user_id, nom, slug, statut) VALUES (?,?,?,'publiee')").run(idProprio, 'Gala export', 'gala-export-' + rnd).lastInsertRowid);
    const t1 = Number(sq.prepare("INSERT INTO insc_types (fiche_id, cle, label) VALUES (?,?,?)").run(fiche, 'participant', 'Participant').lastInsertRowid);
    const t2 = Number(sq.prepare("INSERT INTO insc_types (fiche_id, cle, label) VALUES (?,?,?)").run(fiche, 'benevole', 'Bénévole').lastInsertRowid);
    sq.prepare("INSERT INTO insc_champs (type_id, nom, libelle, type_champ, position) VALUES (?,?,?,?,?)").run(t1, 'adresse', 'Adresse postale', 'texte', 1);
    const ins = sq.prepare("INSERT INTO insc_inscriptions (fiche_id, type_id, reference, nom, prenom, email, telephone, reponses_json, statut, qr_token) VALUES (?,?,?,?,?,?,?,?,?,?)");
    const id1 = Number(ins.run(fiche, t1, 'REF-' + rnd + '1', 'Kouassi', 'Awa', 'awa@example.com', '+33612345678', JSON.stringify({ adresse: '12 rue des Lilas' }), 'confirme', 'QR1' + rnd).lastInsertRowid);
    ins.run(fiche, t1, 'REF-' + rnd + '2', 'Traoré', 'Issa', 'issa@example.com', '', '{}', 'inscrit', 'QR2' + rnd);
    ins.run(fiche, t2, 'REF-' + rnd + '3', 'Diallo', 'Fatou', 'fatou@example.com', '', '{}', 'confirme', 'QR3' + rnd);
    ins.run(fiche, t2, 'REF-' + rnd + '4', 'Annulé', 'Paul', 'paul@example.com', '', '{}', 'annule', 'QR4' + rnd);
    sq.close();

    const get = async (jar, qs) => {
      const headers = {}; if (jar) jar.apply(headers);
      const r = await fetch(`${env.base}/api/insc/fiches/${fiche}/export-inscrits?${qs}`, { headers });
      return { status: r.status, type: r.headers.get('content-type') || '', dispo: r.headers.get('content-disposition') || '', texte: await r.text() };
    };

    /* Accès : anonyme 401, tiers 403, propriétaire et administrateur 200. */
    assert.equal((await get(null, 'format=csv')).status, 401);
    assert.equal((await get(jarTiers, 'format=csv')).status, 403);
    const tous = await get(jarProprio, 'format=csv');
    assert.equal(tous.status, 200); assert.ok(tous.type.includes('text/csv') && tous.dispo.includes('.csv'));
    assert.ok(tous.texte.includes('Kouassi') && tous.texte.includes('Traoré') && tous.texte.includes('Diallo'));
    assert.ok(!tous.texte.includes('paul@example.com'), 'les annulées sont exclues par défaut');
    assert.ok(tous.texte.includes('12 rue des Lilas') && tous.texte.includes('Adresse postale'));
    assert.equal((await get(jarAdmin, 'format=csv')).status, 200);

    /* Inclure les annulées. */
    assert.ok((await get(jarProprio, 'format=csv&inclure=1')).texte.includes('paul@example.com'));

    /* Par type d'inscription. */
    const parType = await get(jarProprio, `format=csv&type_ids=${t2}`);
    assert.ok(parType.texte.includes('Diallo') && !parType.texte.includes('Kouassi'));

    /* Une personne : Excel, et page imprimable en fiche individuelle. */
    const xls = await get(jarProprio, `format=excel&ids=${id1}`);
    assert.ok(xls.type.includes('ms-excel') && xls.dispo.includes('.xls') && xls.texte.includes('Kouassi') && !xls.texte.includes('Traoré'));
    const pdf = await get(jarProprio, `format=pdf&ids=${id1}`);
    assert.ok(pdf.type.includes('text/html') && pdf.texte.includes('12 rue des Lilas') && pdf.texte.includes('window.print'));

    /* Sélection vide → 404 clair ; mauvais id ne fuit pas d'autres fiches. */
    assert.equal((await get(jarProprio, 'format=csv&ids=999999')).status, 404);

    /* Envoi par e-mail : validations (aucune clé d'envoi dans les tests → on atteint bien l'étape d'envoi avec une adresse valide). */
    const envoyer = (jar, corps) => env.call(jar, 'POST', `/api/insc/fiches/${fiche}/export-inscrits/envoyer`, corps);
    assert.equal((await envoyer(null, { destinataires: 'a@example.com' })).status, 401);
    assert.equal((await envoyer(jarTiers, { destinataires: 'a@example.com' })).status, 403);
    assert.equal((await envoyer(jarProprio, { destinataires: '' })).status, 400);
    assert.equal((await envoyer(jarProprio, { destinataires: 'pas-une-adresse' })).status, 400);
    assert.equal((await envoyer(jarProprio, { destinataires: 'a@example.com, b@example.com, c@example.com, d@example.com, e@example.com, f@example.com' })).status, 400);
    const sansCle = await envoyer(jarProprio, { destinataires: 'a@example.com', ids: String(id1) });
    assert.equal(sansCle.status, 502, 'adresse valide : la requête arrive jusqu\'à l\'envoi (désactivé en test)');
    assert.match(sansCle.data.error, /pas disponible/);
  } finally { env.stop(); }
});

test('écran : boutons d\'export dans Présences et dans la liste des inscrits, fenêtre avec Excel / CSV / PDF / e-mail', () => {
  const html = source('inscriptions-admin.html');
  assert.ok(html.includes('async function iaOuvrirExportInscrits'));
  assert.ok((html.match(/data-action="exporterInscrits"/g) || []).length >= 4, 'Présences (barre + fiche détaillée), liste des inscrits (barre + par personne)');
  ['data-ex-fmt="excel"', 'data-ex-fmt="csv"', 'data-ex-fmt="pdf"', 'data-ex-envoyer', 'Des personnes précises', 'Un ou plusieurs types'].forEach(m => assert.ok(html.includes(m), m));
  assert.ok(html.includes('exporterInscrits(el)'));
});
