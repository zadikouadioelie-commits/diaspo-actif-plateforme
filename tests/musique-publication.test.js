/* ===========================================================
   tests/musique-publication.test.js — envoi d'une musique MP3 pour une publication (2026-12-01)
   ===========================================================
   POST /api/upload/musique : connexion exigée, seul un vrai MP3 passe, le serveur recoupe à 30 s (même si le navigateur n'a pas coupé),
   un fichier trop lourd reçoit une réponse claire. Sans clé Bunny le fichier est rangé dans server/uploads (poste de développement).
   Lancer : node --test tests/musique-publication.test.js
   =========================================================== */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const H = require('./_formation-harness');
const Musique = require('../server/musique-publication');

let env;
test.before(async () => { process.env.BUNNY_API_KEY = ''; env = await H.demarrer('musique-pub'); });
test.after(() => { if (env) env.stop(); });

/* MP3 synthétique : trames MPEG-1 couche III, 128 kbit/s, 44,1 kHz (silence). */
function mp3(secondes) {
  const n = Math.ceil(secondes / (1152 / 44100)); const parts = []; let reste = 0;
  for (let i = 0; i < n; i++) {
    reste += 144 * 128000 / 44100 - 417; const pad = reste >= 1 ? 1 : 0; if (pad) reste -= 1;
    const t = Buffer.alloc(417 + pad); t[0] = 0xFF; t[1] = 0xFB; t[2] = 0x90 | (pad << 1); parts.push(t);
  }
  return Buffer.concat(parts);
}
const envoyer = (jar, buf, nom = 'chanson.mp3') => {
  const fd = new FormData(); fd.append('musique', new Blob([buf], { type: 'audio/mpeg' }), nom);
  const headers = {}; if (jar) jar.apply(headers);
  return fetch(env.base + '/api/upload/musique', { method: 'POST', headers, body: fd }).then(async r => ({ status: r.status, data: await r.json().catch(() => null) }));
};

test('sans connexion : refusé', async () => {
  const r = await envoyer(null, mp3(5));
  assert.equal(r.status, 401);
});

test('un MP3 de 70 s envoyé tel quel est recoupé à 30 s par le serveur et rangé', async () => {
  const jar = H.cookieJar(); await H.creerFormateur(env, jar, Math.random().toString(36).slice(2, 7), 'Mus');
  const r = await envoyer(jar, mp3(70));
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.ok(r.data.duree <= 30 && r.data.duree >= 29.9, 'durée ' + r.data.duree);
  assert.equal(r.data.coupe, true);
  assert.match(r.data.url, /^\/uploads\/musique-\d+-\d+-[0-9a-f]{8}\.mp3$/);
  /* Le fichier rangé est bien la version coupée, et se relit à 30 s au plus. */
  const fichier = path.join(__dirname, '..', 'server', 'uploads', path.basename(r.data.url));
  try {
    const octets = fs.readFileSync(fichier);
    assert.ok(octets.length < mp3(31).length);
    assert.ok(require('../assets/mp3-couper.js').couper(octets, 999).duree <= 30);
    const lu = await fetch(env.base + r.data.url);
    assert.equal(lu.status, 200); assert.equal(lu.headers.get('content-type'), 'audio/mpeg');
  } finally { try { fs.unlinkSync(fichier); } catch (e) {} }
});

test('un fichier qui n\'est pas un MP3 est refusé avec un message clair', async () => {
  const jar = H.cookieJar(); await H.creerFormateur(env, jar, Math.random().toString(36).slice(2, 7), 'Mus');
  const r = await envoyer(jar, Buffer.from('<script>alert(1)</script>'.repeat(300)), 'faux.mp3');
  assert.equal(r.status, 400);
  assert.match(r.data.error, /n'est pas un MP3/);
});

test('un fichier beaucoup trop lourd reçoit une réponse claire (413)', async () => {
  const jar = H.cookieJar(); await H.creerFormateur(env, jar, Math.random().toString(36).slice(2, 7), 'Mus');
  const r = await envoyer(jar, Buffer.alloc(Musique.ENTREE_MAX + 200000, 1));
  assert.equal(r.status, 413);
  assert.match(r.data.error, /trop lourd/);
});

test('le module : fichier vide refusé, stockage injecté', async () => {
  await assert.rejects(Musique.recevoir(Buffer.alloc(0), 1), /Aucun fichier/);
  let nom = null;
  const r = await Musique.recevoir(mp3(40), 7, { ranger: async (o, n) => { nom = n; assert.ok(o.length > 0); return 'https://cdn.exemple/' + n; } });
  assert.match(nom, /^musique-7-\d+-[0-9a-f]{8}\.mp3$/);
  assert.equal(r.url, 'https://cdn.exemple/' + nom);
  assert.ok(r.duree <= 30);
});
