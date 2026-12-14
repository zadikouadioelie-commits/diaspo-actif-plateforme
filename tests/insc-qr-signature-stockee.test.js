/* ===========================================================
   tests/insc-qr-signature-stockee.test.js — la signature d'un QR code reste celle de l'émission
   ===========================================================
   Avant : au contrôle d'entrée, la signature du QR n'était pas comparée à celle stockée en base
   (insc_inscriptions.qr_token) mais RECALCULÉE depuis INSC_QR_SECRET. La validité d'un QR déjà
   envoyé à un inscrit dépendait donc de la valeur courante du secret : en changer un jour aurait
   fait rejeter à l'entrée tous les QR codes en circulation, au motif « signature incorrecte ».

   La colonne qr_token contient pourtant déjà exactement la valeur présente dans le QR. Elle est
   désormais la référence, le recalcul ne servant plus que de recours pour les lignes sans jeton.

   Lancer : node --test tests/insc-qr-signature-stockee.test.js
   =========================================================== */
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const H = require('./_formation-harness');

/* Même résolution que le serveur, et le serveur de test hérite de l'environnement du test :
   les deux côtés voient donc toujours le même secret, défini ou non. */
const INSC_QR_SECRET = process.env.INSC_QR_SECRET || 'diaspoactif-insc-2026-secret';
const signer = (iid, eid, ts) =>
  crypto.createHmac('sha256', INSC_QR_SECRET).update(`${iid}:${eid || 0}:${ts}`).digest('hex').slice(0, 40);

const CREE_LE = '2026-01-15 10:00:00';
/* Un jeton qu'aucun secret ne saurait produire : c'est précisément ce qu'est un QR émis sous un
   secret précédent, du point de vue du serveur qui tourne aujourd'hui. */
const JETON_ANCIEN = 'a'.repeat(40);

let env, fiche, lien, inscAvecJeton, inscSansJeton;

test.before(async () => {
  env = await H.demarrer('insc-qr-signature-stockee');
  const db = new H.DatabaseSync(env.dbPath);
  db.exec('PRAGMA busy_timeout=8000');
  try {
    /* Le test fabrique toute sa donnée dans sa copie isolée de la base : il ne dépend ni du seed,
       ni de ce que d'autres tests y auraient laissé. Le propriétaire de la fiche n'intervient pas
       dans le contrôle d'entrée — un identifiant suffit, réel s'il en existe un. */
    const rnd = Math.random().toString(16).slice(2, 8);
    const u = db.prepare('SELECT id FROM users ORDER BY id LIMIT 1').get();
    const proprietaire = u ? u.id : db.prepare(
      "INSERT INTO users (nom, email, password_hash, password_salt, role) VALUES ('Organisateur',?,'x','y','initiative')"
    ).run(`controle-signature-${rnd}@test.invalid`).lastInsertRowid;

    fiche = db.prepare(
      "INSERT INTO insc_fiches (owner_user_id, nom, slug, statut, visibilite) VALUES (?,?,?,'publiee','public')"
    ).run(proprietaire, `Contrôle signature ${rnd}`, `controle-signature-${rnd}`).lastInsertRowid;

    const type = db.prepare(
      "INSERT INTO insc_types (fiche_id, cle, label) VALUES (?,'standard','Standard')"
    ).run(fiche).lastInsertRowid;

    const inscrire = (nom, qrToken) => db.prepare(
      `INSERT INTO insc_inscriptions (fiche_id, type_id, evenement_id, reference, nom, prenom, statut, qr_token, created_at)
       VALUES (?,?,NULL,?,?,'Awa','confirme',?,?)`
    ).run(fiche, type, `REF-${rnd}-${nom}`, nom, qrToken, CREE_LE).lastInsertRowid;

    inscAvecJeton = inscrire('AvecJeton', JETON_ANCIEN);
    inscSansJeton = inscrire('SansJeton', null);

    lien = 'CTRL-SIG' + rnd.toUpperCase();
    db.prepare(
      `INSERT INTO insc_liens_controle (fiche_id, evenement_id, token, duree_choisie, valide_jusqua)
       VALUES (?,NULL,?,'24h',datetime('now','+1 day'))`
    ).run(fiche, lien);
  } finally { db.close(); }
});

test.after(() => { if (env) env.stop(); });

const scanner = async (iid, sig, direction = 'entree') => {
  const qr_payload = Buffer.from(JSON.stringify({ iid, eid: null, sig })).toString('base64');
  const res = await fetch(`${env.base}/api/controle/${lien}/scanner`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': '10.78.0.1' },
    body: JSON.stringify({ direction, qr_payload }),
  });
  let data = null; try { data = await res.json(); } catch (e) {}
  return { status: res.status, data };
};

test("un QR code émis sous un secret précédent reste valide à l'entrée", async () => {
  const r = await scanner(inscAvecJeton, JETON_ANCIEN);
  assert.equal(r.status, 200);
  assert.equal(r.data.valid, true, `le jeton stocké doit faire référence (réponse : ${JSON.stringify(r.data)})`);
  assert.equal(r.data.nom, 'AvecJeton');
});

test('une signature inventée est toujours refusée', async () => {
  const r = await scanner(inscAvecJeton, 'b'.repeat(40), 'sortie');
  assert.equal(r.data.valid, false);
  assert.match(r.data.error, /signature incorrecte/);
});

test("la signature recalculée reste refusée quand un jeton est stocké", async () => {
  /* Le contrôle est bien ancré sur le jeton et non sur le secret : la signature que le serveur
     aurait calculée ne doit PAS ouvrir la porte d'une inscription dont le jeton diffère. */
  const r = await scanner(inscAvecJeton, signer(inscAvecJeton, null, CREE_LE), 'sortie');
  assert.equal(r.data.valid, false);
  assert.match(r.data.error, /signature incorrecte/);
});

test("sans jeton stocké, le recalcul fait toujours référence", async () => {
  const r = await scanner(inscSansJeton, signer(inscSansJeton, null, CREE_LE));
  assert.equal(r.status, 200);
  assert.equal(r.data.valid, true, `le recours par recalcul doit rester opérant (réponse : ${JSON.stringify(r.data)})`);
  assert.equal(r.data.nom, 'SansJeton');
});
