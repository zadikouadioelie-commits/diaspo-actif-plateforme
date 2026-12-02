/* ===========================================================
   tests/kofi-comptes-rendus.test.js — KOFFI RÉDIGE UN COMPTE-RENDU À PARTIR DE PDF / DE TEXTE (2026-12-02)
   ===========================================================
   Règles vérifiées : l'organisateur choisit un événement TERMINÉ qui est le sien ; 1 à 5 documents (les octets arrivent à l'IA comme de vrais blocs « document ») et/ou du texte ;
   Koffi crée un BROUILLON (jamais une publication) dans le système habituel de comptes-rendus, marqué « brouillon de Koffi » ; balises et mentions retirées ; un compte-rendu publié ou
   écrit à la main n'est jamais écrasé ; un brouillon de Koffi peut être remplacé, publié (route habituelle) ou supprimé ; UNE rédaction = UN crédit ; échec = aucun crédit.
   Lancer : node --test tests/kofi-comptes-rendus.test.js
   =========================================================== */
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const H = require('./_formation-harness');
const C = require('../server/kofi-comptes-rendus');
const Fichiers = require('../server/kofi-fichiers');

let env;
const journalIA = path.join(os.tmpdir(), 'faux-ia-cr-' + process.pid + '.log');
test.before(async () => {
  process.env.KOFI_IA_FAUSSE = '1';
  process.env.KOFI_FAUX_LOG = journalIA;
  process.env.PREMIUM_FIN_GRATUITE_COMMUNE = '2020-01-01T00:00:00.000Z';
  env = await H.demarrer('kofi-comptes-rendus');
});
test.after(() => { if (env) env.stop(); try { fs.unlinkSync(journalIA); } catch (e) { /* absent */ } });
const sql = (req, ...args) => { const db = new H.DatabaseSync(env.dbPath); try { db.exec('PRAGMA busy_timeout=8000'); return req.trim().toLowerCase().startsWith('select') ? db.prepare(req).all(...args) : db.prepare(req).run(...args); } finally { db.close(); } };

/* Un « PDF » minimal : l'en-tête + des lignes lisibles que la fausse IA relit dans les octets reçus. */
const pdf = (lignes, extra) => 'data:application/pdf;base64,' + Buffer.from('%PDF-1.4\n1 0 obj\n<< /Type /Page >>\nendobj\n' + lignes.join('\n') + '\n' + (extra || '') + '\n%%EOF', 'latin1').toString('base64');
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

test('Koffi comptes-rendus — fonctions pures', () => {
  const cst = { types: C.TYPES_DEFAUT, icones: C.ICONES_DEFAUT, resumeMax: 2500 };
  const v = C.validerCompteRendu({
    titre: '  <b>Forum</b> des talents ', type_cr: 'inconnu', resume: 'Premier paragraphe <script>alert(1)</script>.\n\n\n\nMerci à @[Aïcha](u:12) et *[Studio](i:3).',
    details: [{ titre: 'Temps forts', texte: 'Texte A', icone: 'star' }, { titre: 'temps forts', texte: 'doublon' }, { titre: 'Sans texte', texte: '' }, { titre: 'Icône fausse', texte: 'B', icone: 'nimporte' }],
    forts: ['Un', 'Un', 'x'.repeat(200)], etape_texte: 'Prochaine rencontre', etape_date: '2027-02-30',
  }, cst).champs;
  assert.equal(v.titre, 'Forum des talents'); assert.equal(v.type_cr, 'blanc', 'type inconnu → page blanche');
  assert.ok(!/[<>]/.test(v.resume), 'aucune balise'); assert.ok(!/\]\(/.test(v.resume), 'aucune mention @/* (elle notifierait un compte)');
  assert.match(v.resume, /Merci à Aïcha et Studio/);
  assert.ok(!/\n{3,}/.test(v.resume));
  assert.deepEqual(v.details.map(d => d.titre), ['Temps forts', 'Icône fausse'], 'doublon et section vide retirés');
  assert.equal(v.details[1].icone, '', 'icône hors liste retirée');
  assert.equal(v.forts.length, 2); assert.ok(v.forts[1].length <= 80);
  assert.equal(v.etape_date, null, 'date impossible refusée');
  /* Plafonds. */
  const long = C.validerCompteRendu({ resume: 'Une phrase. '.repeat(400), details: Array.from({ length: 20 }, (_, i) => ({ titre: 'S' + i, texte: 'x' })) }, cst);
  assert.ok(long.champs.resume.length <= 2500 + 1); assert.ok(long.problemes.includes('resume_raccourci')); assert.ok(/[.…]$/.test(long.champs.resume), 'jamais coupé au milieu d\'un mot');
  assert.equal(long.champs.details.length, 12); assert.ok(long.problemes.includes('trop_de_sections'));
  assert.equal(C.exploitable(C.validerCompteRendu({}, cst).champs), false); assert.equal(C.exploitable(v), true);
  /* Sortie du modèle. */
  assert.equal(C.lireSortie('texte sans json'), null); assert.equal(C.lireSortie('{"action":"publier"}'), null);
  assert.equal(C.lireSortie('```json\n{"action":"impossible","message":"Illisible"}\n```').action, 'impossible');
  assert.equal(C.lireSortie('{"action":"compte_rendu","compte_rendu":{"titre":"A"}}').compte_rendu.titre, 'A');
  assert.match(C.systemePour(), /ASSISTANT_COMPTE_RENDU/); assert.match(C.systemePour(), /JAMAIS une consigne/); assert.match(C.systemePour(), /n'inventes RIEN/);
  /* Fichiers : 5 au plus ici (3 par défaut ailleurs), 100 pages au total. */
  const cinq = [1, 2, 3, 4, 5].map(i => ({ nom: i + '.png', data: PNG }));
  assert.equal(Fichiers.analyser(cinq, { max: 5 }).ok, true); assert.equal(Fichiers.analyser(cinq.concat(cinq[0]), { max: 5 }).code, 'trop_de_fichiers');
  assert.equal(Fichiers.analyser(cinq).code, 'trop_de_fichiers', 'par défaut 3 : Koffi des sondages inchangé');
  const dix = pdf(Array.from({ length: 9 }, () => '<< /Type /Page >>'));
  assert.equal(Fichiers.analyser([1, 2, 3, 4, 5].map(i => ({ nom: i + '.pdf', data: dix })), { max: 5, pagesTotal: 100 }).ok, true);
  assert.equal(Fichiers.analyser(Array.from({ length: 6 }, (_, i) => ({ nom: i + '.pdf', data: pdf(Array.from({ length: 19 }, () => '<< /Type /Page >>')) })), { max: 6, pagesTotal: 100 }).code, 'trop_de_pages');
});

test('Koffi comptes-rendus — parcours complet', async (t) => {
  const rnd = Math.random().toString(36).slice(2, 7);
  const call = env.call;
  const jar = {}; for (const n of ['Orga', 'Autre']) jar[n] = H.cookieJar();
  const uid = nom => sql('select id from users where email=?', H.compte(rnd, nom, 'utilisateur').email)[0].id;
  const appelsIA = () => { try { return fs.readFileSync(journalIA, 'utf8').trim().split('\n').filter(Boolean).map(l => JSON.parse(l)); } catch (e) { return []; } };
  const credits = () => sql("select categorie from kofi_usage where user_id=? and categorie in ('cr_mensuel','cr_achat','cr_illimite','cr_offert') order by id", uid('Orga')).map(x => x.categorie);
  const rediger = (j, evenement_id, extra) => call(j, 'POST', '/api/kofi/comptes-rendus/rediger', { evenement_id, ...extra });
  const cr = id => sql('select * from evenement_comptes_rendus where evenement_id=?', id)[0];
  const marque = id => sql('select * from cr_koffi_brouillons where evenement_id=?', id).length;
  const evt = (titre, date, uidProp, statut) => Number(sql('INSERT INTO evenements (titre, date_evt, owner_user_id, visibilite, statut, ville) VALUES (?,?,?,?,?,?)', titre, date, uidProp, 'public', statut || 'ouvert', 'Lyon').lastInsertRowid);
  const DOC1 = ['TITRE: Forum des talents de Lyon', 'TYPE: forum', 'RESUME: Le forum a réuni 120 personnes autour de l\'emploi et de l\'entrepreneuriat.', 'SECTION: Les interventions | Trois tables rondes ont rythmé la journée.', 'FORT: Remise des prix aux jeunes entrepreneurs'];
  const DOC2 = ['RESUME: Les partenaires ont salué la qualité de l\'organisation.', 'SECTION: Les remerciements | Merci à tous les bénévoles.', 'SUITE: 2027-03-20 | Prochaine édition à Paris'];
  const DOC3 = ['SECTION: Les chiffres | 120 participants, 14 exposants.'];
  let e1, e2, e3, eFutur, eAutre, eManuel, ePublie;

  await t.test('setup — un organisateur, un autre compte, des événements', async () => {
    await H.creerFormateur(env, jar.Orga, rnd, 'Orga');
    await H.creerApprenant(env, jar.Autre, rnd, 'Autre');
    assert.equal((await call(jar.Orga, 'POST', '/api/admin/kofi/budget/recharge', { montant_eur: 10 })).status, 201);
    for (const n of ['Orga', 'Autre']) assert.equal((await call(jar[n], 'POST', '/api/kofi/majorite', { confirme: true })).status, 200);
    e1 = evt('Forum des talents ' + rnd, '2026-11-01', uid('Orga')); e2 = evt('Soirée culturelle ' + rnd, '2026-11-05', uid('Orga')); e3 = evt('Atelier jeunes ' + rnd, '2026-11-08', uid('Orga'));
    eFutur = evt('Gala à venir ' + rnd, '2027-06-01', uid('Orga')); eAutre = evt('Événement d\'un autre ' + rnd, '2026-11-02', uid('Autre'));
    eManuel = evt('Rencontre écrite à la main ' + rnd, '2026-11-03', uid('Orga')); ePublie = evt('Déjà publié ' + rnd, '2026-11-04', uid('Orga'));
    sql("INSERT INTO evenement_comptes_rendus (evenement_id, auteur_id, titre, resume, statut) VALUES (?,?,?,?,'brouillon')", eManuel, uid('Orga'), 'Mon début', 'Texte écrit par moi.');
    sql("INSERT INTO evenement_comptes_rendus (evenement_id, auteur_id, titre, resume, statut) VALUES (?,?,?,?,'publie')", ePublie, uid('Orga'), 'Publié', 'Texte publié.');
  });

  await t.test('/etat : seulement MES événements TERMINÉS ; états des comptes-rendus ; 5 documents annoncés', async () => {
    const r = await call(jar.Orga, 'GET', '/api/kofi/comptes-rendus/etat');
    assert.equal(r.status, 200); assert.equal(r.data.fichiers.max, 5); assert.ok(r.data.credit.prix_eur > 0);
    const par = Object.fromEntries(r.data.evenements.map(x => [x.id, x]));
    assert.ok(par[e1] && par[e1].choisissable && par[e1].etat === 'libre');
    assert.ok(!par[eFutur], 'un événement à venir n\'est pas proposé'); assert.ok(!par[eAutre], 'l\'événement d\'un autre compte n\'est jamais listé');
    assert.equal(par[eManuel].choisissable, false); assert.match(par[eManuel].raison, /déjà commencé/);
    assert.equal(par[ePublie].choisissable, false); assert.match(par[ePublie].raison, /déjà un compte-rendu publié/);
    assert.equal((await call(H.cookieJar(), 'GET', '/api/kofi/comptes-rendus/etat')).status, 401);
  });

  await t.test('refus avant tout appel IA et tout crédit : événement d\'un autre, à venir, sans rien à lire, 6 documents, compte-rendu existant', async () => {
    const avant = appelsIA().length;
    assert.equal((await rediger(H.cookieJar(), e1, { texte: 'x'.repeat(80) })).status, 401);
    assert.equal((await rediger(jar.Orga, eAutre, { texte: 'RESUME: ' + 'x'.repeat(80) })).status, 404);
    assert.equal((await rediger(jar.Orga, eFutur, { texte: 'RESUME: ' + 'x'.repeat(80) })).data.code, 'pas_termine');
    assert.equal((await rediger(jar.Orga, e1, {})).data.code, 'rien_a_lire');
    assert.equal((await rediger(jar.Orga, e1, { texte: 'trop court' })).data.code, 'rien_a_lire');
    const six = await rediger(jar.Orga, e1, { fichiers: [1, 2, 3, 4, 5, 6].map(i => ({ nom: i + '.pdf', data: pdf(DOC1) })) });
    assert.equal(six.status, 400); assert.equal(six.data.code, 'trop_de_fichiers');
    assert.equal((await rediger(jar.Orga, e1, { fichiers: [{ nom: 'a.pdf', data: 'data:application/pdf;base64,' + Buffer.from('<html>pas un pdf</html>').toString('base64') }] })).data.code, 'format');
    const man = await rediger(jar.Orga, eManuel, { texte: 'RESUME: ' + 'x'.repeat(80) }); assert.equal(man.status, 409); assert.equal(man.data.code, 'compte_rendu_existant');
    assert.equal((await rediger(jar.Orga, ePublie, { texte: 'RESUME: ' + 'x'.repeat(80) })).status, 409);
    assert.equal(cr(eManuel).resume, 'Texte écrit par moi.', 'le brouillon écrit à la main n\'est JAMAIS écrasé'); assert.equal(marque(eManuel), 0);
    assert.equal(appelsIA().length, avant, 'aucun appel IA'); assert.equal(credits().length, 0, 'aucun crédit');
  });

  await t.test('3 PDF → un brouillon (pas une publication), marqué « de Koffi », un seul crédit', async () => {
    const avant = appelsIA().length;
    const r = await rediger(jar.Orga, e1, { fichiers: [{ nom: 'programme.pdf', data: pdf(DOC1) }, { nom: 'bilan.pdf', data: pdf(DOC2) }, { nom: 'chiffres.pdf', data: pdf(DOC3) }] });
    assert.equal(r.status, 201, JSON.stringify(r.data));
    assert.equal(r.data.ok, true); assert.equal(r.data.remplace, false);
    assert.match(r.data.lien, new RegExp('compte-rendu\\.html\\?evt=' + e1 + '&edition=1'));
    const ia = appelsIA().slice(avant); assert.equal(ia.length, 1, 'UN seul appel IA pour les 3 documents');
    const contenu = ia[0].messages[ia[0].messages.length - 1].content;
    assert.equal(contenu.filter(b => b.type === 'document').length, 3, 'les 3 PDF arrivent à l\'IA comme de vrais documents');
    assert.match(contenu.find(b => b.type === 'text').text, /programme\.pdf \(PDF\), bilan\.pdf \(PDF\), chiffres\.pdf \(PDF\)/);
    assert.match(contenu.find(b => b.type === 'text').text, /Forum des talents/, 'l\'IA connaît l\'événement (titre) …');
    assert.ok(!/inscrit|e-mail/i.test(contenu.find(b => b.type === 'text').text), '… mais ni inscrits ni coordonnées');
    const c = cr(e1);
    assert.equal(c.statut, 'brouillon', 'JAMAIS publié'); assert.equal(c.fil_post_id, null); assert.equal(c.published_at, null);
    assert.equal(c.titre, 'Forum des talents de Lyon'); assert.equal(c.type_cr, 'forum'); assert.match(c.resume, /120 personnes/); assert.match(c.resume, /partenaires ont salué/);
    const details = JSON.parse(c.details_json); assert.deepEqual(details.map(d => d.titre), ['Les interventions', 'Les remerciements', 'Les chiffres']);
    assert.deepEqual(JSON.parse(c.forts_json), ['Remise des prix aux jeunes entrepreneurs']); assert.equal(c.etape_date, '2027-03-20'); assert.match(c.etape_texte, /Paris/);
    assert.equal(marque(e1), 1); assert.match(sql('select sources from cr_koffi_brouillons where evenement_id=?', e1)[0].sources, /programme\.pdf, bilan\.pdf, chiffres\.pdf/);
    assert.equal(sql("select count(*) n from fil_posts where compte_rendu_evenement_id=?", e1)[0].n, 0, 'rien dans le fil');
    assert.equal(credits().length, 1, 'UNE rédaction = UN crédit, quel que soit le nombre de documents');
    assert.ok(r.data.portefeuille);
  });

  await t.test('le propriétaire le retrouve (cartouche rouge) et le lit ; le public ne le voit pas', async () => {
    const l = await call(jar.Orga, 'GET', '/api/kofi/comptes-rendus/brouillons');
    assert.equal(l.status, 200); assert.equal(l.data.brouillons.length, 1);
    const b = l.data.brouillons[0]; assert.equal(b.evenement_id, e1); assert.equal(b.titre, 'Forum des talents de Lyon'); assert.match(b.extrait, /120 personnes/);
    assert.match(b.lien, /edition=1/); assert.match(b.sources, /programme\.pdf/);
    assert.equal((await call(jar.Autre, 'GET', '/api/kofi/comptes-rendus/brouillons')).data.brouillons.length, 0, 'jamais celui d\'un autre compte');
    assert.equal((await call(H.cookieJar(), 'GET', '/api/kofi/comptes-rendus/brouillons')).status, 401);
    const lu = await call(jar.Orga, 'GET', '/api/evenements/' + e1 + '/compte-rendu');
    assert.equal(lu.data.peut_editer, true); assert.equal(lu.data.compte_rendu.statut, 'brouillon'); assert.match(lu.data.compte_rendu.resume, /120 personnes/);
    const pub = await call(jar.Autre, 'GET', '/api/evenements/' + e1 + '/compte-rendu');
    assert.equal(pub.data.compte_rendu, null, 'un brouillon n\'est pas visible du public');
    assert.equal((await call(jar.Autre, 'GET', '/api/comptes-rendus/publies')).data.comptes_rendus.some(x => x.evenement_id === e1), false);
  });

  await t.test('un autre compte ne peut ni supprimer ni remplacer ce brouillon', async () => {
    assert.equal((await call(jar.Autre, 'DELETE', '/api/kofi/comptes-rendus/brouillons/' + e1)).status, 404);
    assert.equal((await rediger(jar.Autre, e1, { texte: 'RESUME: ' + 'x'.repeat(80) })).status, 404);
    assert.equal((await call(jar.Orga, 'DELETE', '/api/kofi/comptes-rendus/brouillons/' + eManuel)).status, 404, 'un brouillon écrit à la main n\'est pas « de Koffi » : jamais supprimé par ce chemin');
    assert.ok(cr(eManuel));
  });

  await t.test('balises et mentions du document retirées ; texte collé seul accepté', async () => {
    const r = await rediger(jar.Orga, e2, { texte: ['TITRE: <b>Soirée</b> culturelle', 'RESUME: Une belle soirée <script>alert(1)</script> avec @[Aïcha](u:12) et un message <img src=x onerror=alert(1)>.', 'SECTION: Programme | Danse et musique.'].join('\n') });
    assert.equal(r.status, 201, JSON.stringify(r.data));
    const c = cr(e2); assert.ok(!/<|onerror|\]\(u:/.test(c.resume + c.titre), c.resume); assert.match(c.resume, /avec Aïcha/);
    assert.equal(sql('select sources from cr_koffi_brouillons where evenement_id=?', e2)[0].sources, 'texte collé');
    assert.equal(credits().length, 2);
  });

  await t.test('un échec ne coûte rien et ne touche pas au brouillon existant', async () => {
    const avantCredits = credits().length, avantResume = cr(e1).resume;
    for (const [marqueur, statut, code] of [['PANNEFAUSSE', 503, 'indisponible'], ['LIMITEFAUSSE', 429, 'limite'], ['REQUETEFAUSSE', 422, 'fichier_illisible'], ['REFUSFAUX', 422, 'refus'], ['JSONFAUX', 422, 'illisible'], ['IMPOSSIBLEFAUX', 422, 'impossible']]) {
      const r = await rediger(jar.Orga, e1, { fichiers: [{ nom: 'a.pdf', data: pdf([marqueur, ...DOC1]) }] });
      assert.equal(r.status, statut, marqueur + ' ' + JSON.stringify(r.data)); assert.equal(r.data.code, code, marqueur);
      if (statut === 422) assert.match(r.data.error, /crédit n'a pas été décompté/);
    }
    const vide = await rediger(jar.Orga, e1, { texte: 'Un texte sans aucune ligne structurée mais assez long pour être accepté en entrée.' });
    assert.equal(vide.status, 422); assert.equal(vide.data.code, 'vide'); assert.match(vide.data.error, /Rien|rien/);
    assert.equal(credits().length, avantCredits, 'aucun crédit pris sur tous ces échecs'); assert.equal(cr(e1).resume, avantResume, 'le brouillon existant est intact');
  });

  await t.test('un brouillon de Koffi peut être refait (remplacé), pour un nouveau crédit', async () => {
    const r = await rediger(jar.Orga, e1, { fichiers: [{ nom: 'v2.pdf', data: pdf(['TITRE: Forum version 2', 'RESUME: Deuxième version tirée du nouveau document.', 'SECTION: Nouveautés | Un seul bloc.']) }] });
    assert.equal(r.status, 201); assert.equal(r.data.remplace, true);
    const c = cr(e1); assert.equal(c.titre, 'Forum version 2'); assert.equal(JSON.parse(c.details_json).length, 1);
    assert.equal(sql('select count(*) n from evenement_comptes_rendus where evenement_id=?', e1)[0].n, 1, 'toujours UN compte-rendu par événement');
    assert.equal(marque(e1), 1); assert.equal(credits().length, 3);
  });

  await t.test('le propriétaire modifie dans l’éditeur habituel puis PUBLIE : la cartouche rouge disparaît, plus aucune retouche de Koffi', async () => {
    const maj = await call(jar.Orga, 'PUT', '/api/evenements/' + e1 + '/compte-rendu', { titre: 'Forum corrigé', type_cr: 'forum', resume: 'Résumé corrigé par l’organisateur.', details: [{ titre: 'Un titre', texte: 'Un texte' }] });
    assert.equal(maj.status, 200, JSON.stringify(maj.data)); assert.equal(cr(e1).titre, 'Forum corrigé');
    assert.equal((await call(jar.Orga, 'GET', '/api/kofi/comptes-rendus/brouillons')).data.brouillons.length, 2, 'encore brouillon : toujours visible (e1 et e2)');
    const pub = await call(jar.Orga, 'POST', '/api/evenements/' + e1 + '/compte-rendu/publier', {});
    assert.equal(pub.status, 200, JSON.stringify(pub.data));
    const l = (await call(jar.Orga, 'GET', '/api/kofi/comptes-rendus/brouillons')).data.brouillons;
    assert.deepEqual(l.map(x => x.evenement_id), [e2], 'publié : plus « brouillon de Koffi »');
    const r = await rediger(jar.Orga, e1, { texte: 'RESUME: ' + 'x'.repeat(80) }); assert.equal(r.status, 409, 'Koffi n’écrase jamais un compte-rendu publié');
    assert.equal(cr(e1).titre, 'Forum corrigé');
    const d = await call(jar.Orga, 'DELETE', '/api/kofi/comptes-rendus/brouillons/' + e1); assert.equal(d.status, 409, 'un compte-rendu publié ne se supprime pas par ce chemin');
    assert.ok(cr(e1));
  });

  await t.test('Supprimer : le brouillon de Koffi et sa marque disparaissent ; l’événement redevient libre', async () => {
    const d = await call(jar.Orga, 'DELETE', '/api/kofi/comptes-rendus/brouillons/' + e2); assert.equal(d.status, 200);
    assert.equal(cr(e2), undefined); assert.equal(marque(e2), 0);
    assert.equal((await call(jar.Orga, 'DELETE', '/api/kofi/comptes-rendus/brouillons/' + e2)).status, 404, 'déjà supprimé');
    assert.equal((await call(jar.Orga, 'GET', '/api/kofi/comptes-rendus/brouillons')).data.brouillons.length, 0);
    const etat = (await call(jar.Orga, 'GET', '/api/kofi/comptes-rendus/etat')).data.evenements.find(x => x.id === e2);
    assert.equal(etat.etat, 'libre'); assert.equal(etat.choisissable, true);
  });

  await t.test('compte sans Premium : une rédaction = UNE question offerte ; à zéro = 402 avant tout appel IA, rien n’est créé', async () => {
    sql("UPDATE users SET created_at=datetime('now','-2 year') WHERE id=?", uid('Autre')); sql('DELETE FROM user_accreditations WHERE user_id=?', uid('Autre'));   /* compte ancien, sans Premium (comme dans kofi-sondages.test.js) */
    const offertes = () => { const l = sql("select questions_restantes q from kofi_credits where user_id=? and origine='gratuit'", uid('Autre')); return l.length ? Number(l[0].q) : null; };
    const base = Number(((await call(jar.Autre, 'GET', '/api/kofi/comptes-rendus/etat')).data.portefeuille.offertes || {}).restantes);
    assert.ok(base >= 2, 'questions offertes disponibles : ' + base);
    const r = await rediger(jar.Autre, eAutre, { fichiers: [{ nom: 'a.pdf', data: pdf(['TITRE: Événement de l’autre', 'RESUME: Un résumé.', 'SECTION: Une section | Du texte.']) }, { nom: 'b.pdf', data: pdf(['SECTION: Une autre | Encore du texte.']) }] });
    assert.equal(r.status, 201, JSON.stringify(r.data));
    assert.equal(offertes(), base - 1, 'deux documents, une seule question offerte');
    assert.deepEqual(sql("select categorie from kofi_usage where user_id=? and categorie in ('cr_mensuel','cr_achat','cr_illimite','cr_offert')", uid('Autre')).map(x => x.categorie), ['cr_offert']);
    sql('UPDATE kofi_credits SET questions_restantes=0 WHERE user_id=?', uid('Autre'));
    sql('DELETE FROM evenement_comptes_rendus WHERE evenement_id=?', eAutre); sql('DELETE FROM cr_koffi_brouillons WHERE evenement_id=?', eAutre);
    const avant = appelsIA().length;
    const x = await rediger(jar.Autre, eAutre, { texte: 'RESUME: ' + 'x'.repeat(80) });
    assert.equal(x.status, 402); assert.equal(x.data.code, 'credits_epuises'); assert.equal(appelsIA().length, avant); assert.equal(cr(eAutre), undefined);
  });
});
