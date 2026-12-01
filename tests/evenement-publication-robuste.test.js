/* ===========================================================
   tests/evenement-publication-robuste.test.js — publication d'événements (2026-12-01)
   Demande : « le compte Moov To Learn n'arrive pas à publier un événement — assure-toi que tout fonctionne (flash ou avec fiche d'inscription) ».
   1. Une image illisible (HEIC d'iPhone, fichier abîmé) ne bloque plus l'ajout de photo en silence : compressImage échoue avec un message, chaque appelant l'affiche,
      et le recadreur referme sans enregistrer d'image vide.
   2. Un événement flash en ligne se publie sans adresse, avec un lien de visioconférence (comme sur le téléphone).
   3. API : flash en ligne, flash avec adresse, événement complet et événement lié à une fiche se publient (201).
   Lancer : node --test tests/evenement-publication-robuste.test.js
   =========================================================== */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const H = require('./_formation-harness');

const source = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

test('EP1 compressImage échoue avec un message au lieu de ne jamais répondre', () => {
  const html = source('evenements-app.html');
  const f = html.slice(html.indexOf('function compressImage('), html.indexOf('function compressImage(') + 900);
  assert.match(f, /new Promise\(\(resolve, reject\)/);
  assert.match(f, /img\.onerror\s*=/);
  assert.match(html, /const MSG_IMAGE_ILLISIBLE = /);
});

test('EP2 chaque appel à compressImage affiche l\'échec (aucun appel nu)', () => {
  const html = source('evenements-app.html');
  const appels = html.split('\n').filter(l => /await compressImage\(/.test(l));
  assert.equal(appels.length, 5, '5 appels attendus');
  appels.forEach(l => assert.match(l, /try \{.*await compressImage|^\s*try \{/, 'appel protégé : ' + l.trim().slice(0, 80)));
  const lignes = html.split('\n');
  lignes.forEach((l, i) => {
    if (/await compressImage\(/.test(l) && !/try \{/.test(l)) assert.match(lignes[i - 1] || '', /try \{/, 'try sur la ligne précédente : ' + l.trim().slice(0, 80));
  });
  assert.ok((html.match(/catch \(e\) \{[^}]*MSG_IMAGE_ILLISIBLE/g) || []).length >= 5, 'chaque catch affiche le message');
});

test('EP3 le recadreur referme sans image vide quand la photo est illisible', () => {
  const js = source('assets/image-cropper.js');
  assert.match(js, /img\.onerror\s*=\s*\(\)\s*=>\s*\{.*cleanup\(null\)/);
});

test('EP4 flash : adresse OU lien de visioconférence', () => {
  const html = source('evenements-app.html');
  assert.match(html, /id="fl-visio"/);
  assert.match(html, /!\(c\.lieu \|\| c\.lien_visio\)/);
  assert.match(html, /lien_visio: c\.lien_visio \|\| null/);
  assert.match(html, /mode_participation: 'distanciel'/);
  assert.ok(!/Titre, date, adresse et description sont requis/.test(html), 'ancien message retiré');
  assert.match(html, /document\.getElementById\('fl-visio'\)\.value = ''/, 'champ remis à zéro à l\'ouverture');
});

test('EP5 API : publication flash (en ligne / adresse), événement complet, événement avec fiche', async () => {
  const env = await H.demarrer('pub-robuste');
  try {
    const rnd = Date.now().toString(36);
    const jar = H.cookieJar();
    const c = await H.creerApprenant(env, jar, rnd, 'Moov');
    const sq = new H.DatabaseSync(env.dbPath);
    sq.exec('PRAGMA busy_timeout=15000');
    const uid = sq.prepare('SELECT id FROM users WHERE email=?').get(c.email).id;
    sq.prepare("UPDATE users SET role='initiative' WHERE id=?").run(uid);
    sq.prepare('INSERT INTO initiatives (slug, nom, owner_user_id) VALUES (?,?,?)').run('moov-' + rnd, 'Moov essai', uid);
    sq.close();
    const base = { date_evt: '2027-03-10', heure_debut: '18:00', description: 'Test', type_evt: 'evenement', statut: 'ouvert', inscription_ouverte: false, appliquer_fiche_standard: false, visibilite: 'public', masquer_boutique: false, programme: [], inscription_rapide_active: false, type_participation: 'gratuit' };

    const enLigne = await env.call(jar, 'POST', '/api/evenements', { ...base, titre: 'Flash en ligne', lieu: '', lien_visio: 'https://meet.example.com/abc', mode_participation: 'distanciel' });
    assert.equal(enLigne.status, 201, JSON.stringify(enLigne.data));
    const detail = await env.call(jar, 'GET', '/api/evenements/' + enLigne.data.id);
    assert.equal(detail.status, 200);
    const evt = detail.data.evenement || detail.data;
    assert.equal(evt.lien_visio, 'https://meet.example.com/abc');
    assert.equal(evt.mode_participation, 'distanciel');

    const adresse = await env.call(jar, 'POST', '/api/evenements', { ...base, titre: 'Flash adresse', lieu: '12 rue de Paris', lien_visio: null });
    assert.equal(adresse.status, 201, JSON.stringify(adresse.data));

    const complet = await env.call(jar, 'POST', '/api/evenements', { ...base, titre: 'Complet', inscription_ouverte: true, places_max: '50', type_evt: 'conference' });
    assert.equal(complet.status, 201, JSON.stringify(complet.data));

    const fi = await env.call(jar, 'POST', '/api/insc/fiches', { nom: 'Fiche essai', type_evenement: 'evenement' });
    assert.equal(fi.status, 201, JSON.stringify(fi.data));
    const avecFiche = await env.call(jar, 'POST', '/api/evenements', { ...base, titre: 'Avec fiche', inscription_ouverte: true, fiche_choisie_id: fi.data.fiche.id });
    assert.equal(avecFiche.status, 201, JSON.stringify(avecFiche.data));
    assert.equal(avecFiche.data.fiche_appliquee && avecFiche.data.fiche_appliquee.id, fi.data.fiche.id);
  } finally { env.stop(); }
});
