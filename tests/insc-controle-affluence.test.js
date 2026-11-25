/* ===========================================================
   tests/insc-controle-affluence.test.js — scan d'entrée en forte affluence (2026-11-25)
   ===========================================================
   Avant : 60 scans par 15 minutes et par adresse IP → à l'entrée d'un gros événement (plusieurs téléphones derrière
   le même Wi-Fi), la file se bloquait au 61e scan. Désormais : plafonds de sécurité très larges (par lien et par IP,
   à la minute) et un durcissement seulement contre les QR codes inventés. Les erreurs ordinaires de file d'attente
   (déjà à l'intérieur, sortie impossible) ne comptent jamais.

   Lancer : node --test tests/insc-controle-affluence.test.js
   =========================================================== */
const test = require('node:test');
const assert = require('node:assert/strict');
const H = require('./_formation-harness');

let env, insc, lien;
test.before(async () => {
  env = await H.demarrer('insc-controle-affluence');
  const db = new H.DatabaseSync(env.dbPath); db.exec('PRAGMA busy_timeout=8000');
  try {
    insc = db.prepare("SELECT id, fiche_id, evenement_id, qr_token FROM insc_inscriptions WHERE qr_token IS NOT NULL AND statut NOT IN ('annule') AND evenement_id IS NULL LIMIT 1").get();
    if (!insc) return;
    insc = { ...insc };
    db.prepare('DELETE FROM insc_checkins WHERE inscription_id=?').run(insc.id);
    const token = 'CTRL-TEST' + Math.random().toString(16).slice(2, 8).toUpperCase();
    db.prepare("INSERT INTO insc_liens_controle (fiche_id, evenement_id, token, duree_choisie, valide_jusqua) VALUES (?,NULL,?,'24h',datetime('now','+1 day'))").run(insc.fiche_id, token);
    lien = token;
  } finally { db.close(); }
});
test.after(() => { if (env) env.stop(); });

const payload = (o) => Buffer.from(JSON.stringify(o)).toString('base64');
const scanner = async (ip, direction, qr_payload) => {
  const res = await fetch(`${env.base}/api/controle/${lien}/scanner`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': ip }, body: JSON.stringify({ direction, qr_payload }) });
  let data = null; try { data = await res.json(); } catch (e) {}
  return { status: res.status, data };
};

test('200 scans valides depuis la même connexion passent tous (l\'ancienne limite bloquait au 61e)', async (t) => {
  if (!insc) return t.skip('aucune inscription confirmée avec QR code dans la base de test');
  const bon = payload({ iid: insc.id, eid: insc.evenement_id, sig: insc.qr_token });
  const ip = '10.77.0.1';
  let refus = 0, valides = 0;
  for (let i = 0; i < 200; i++) {
    const r = await scanner(ip, i % 2 === 0 ? 'entree' : 'sortie', bon);
    if (r.status === 429) refus++;
    if (r.data && r.data.valid) valides++;
  }
  assert.equal(refus, 0, 'aucun scan refusé pour cause de limite');
  assert.equal(valides, 200, 'les 200 scans alternés entrée / sortie sont tous valides');
});

test('les erreurs ordinaires de file d\'attente ne comptent jamais comme QR inventés', async (t) => {
  if (!insc) return t.skip('aucune inscription confirmée avec QR code dans la base de test');
  const bon = payload({ iid: insc.id, eid: insc.evenement_id, sig: insc.qr_token });
  const ip = '10.77.0.2';
  await scanner(ip, 'entree', bon); // la personne est dedans
  let r;
  for (let i = 0; i < 700; i++) {
    r = await scanner('10.77.1.' + (i % 250), 'entree', bon); // la même personne se présente 700 fois, depuis des adresses différentes
    assert.notEqual(r.status, 429, `scan ${i + 1} refusé à tort`);
    assert.equal(r.data.valid, false);
    assert.match(r.data.error, /déjà à l'intérieur/);
  }
});

test('un flot de QR codes inventés est arrêté (sur un lien neuf, à partir de 600)', async (t) => {
  if (!insc) return t.skip('aucune inscription confirmée avec QR code dans la base de test');
  const neuf = 'CTRL-FAUX' + Math.random().toString(16).slice(2, 8).toUpperCase();
  const db = new H.DatabaseSync(env.dbPath); db.exec('PRAGMA busy_timeout=8000');
  try { db.prepare("INSERT INTO insc_liens_controle (fiche_id, evenement_id, token, duree_choisie, valide_jusqua) VALUES (?,NULL,?,'24h',datetime('now','+1 day'))").run(insc.fiche_id, neuf); } finally { db.close(); }
  const faux = payload({ iid: 999999999, sig: 'nimporte-quoi' });
  let premierRefus = 0;
  for (let i = 1; i <= 650; i++) {
    const res = await fetch(`${env.base}/api/controle/${neuf}/scanner`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': '10.77.0.3' }, body: JSON.stringify({ direction: 'entree', qr_payload: faux }) });
    if (res.status === 429 && !premierRefus) premierRefus = i;
  }
  assert.ok(premierRefus > 100, `le plafond ne doit pas gêner avant 100 faux QR (refus au n° ${premierRefus})`);
  assert.ok(premierRefus > 0 && premierRefus <= 650, 'un flot de faux QR codes finit par être arrêté');
});
