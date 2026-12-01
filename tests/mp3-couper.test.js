/* ===========================================================
   tests/mp3-couper.test.js — la musique d'une publication est coupée à 30 secondes (2026-12-01)
   ===========================================================
   Demande explicite : « une musique d'une durée maximale de 30 secondes en MP3. Tu la coupes toi-même, peu importe la taille,
   la longueur. » Coupe image par image (aucun ré-encodage) : assets/mp3-couper.js, utilisé par le navigateur ET le serveur.
   Les MP3 de test sont fabriqués ici trame par trame : le test n'a besoin d'aucun outil externe (un contrôle avec ffprobe
   s'ajoute seulement s'il est installé).

   Lancer : node --test tests/mp3-couper.test.js
   =========================================================== */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const M = require('../assets/mp3-couper.js');

/* MPEG-1 couche III, 44,1 kHz, stéréo. Indice de débit → kbit/s. */
const DEBIT_IDX = { 128: 9, 96: 7, 160: 10, 192: 11, 64: 5 };
function trame(kbps, pad) {
  const taille = Math.floor(144 * kbps * 1000 / 44100) + pad;
  const t = new Uint8Array(taille);                    /* données à zéro = silence */
  t[0] = 0xFF; t[1] = 0xFB; t[2] = (DEBIT_IDX[kbps] << 4) | (pad << 1); t[3] = 0x00;
  return t;
}
/* Suite de trames couvrant `secondes` ; `debits` = liste de débits en alternance (une seule valeur = CBR). */
function mp3(secondes, debits = [128]) {
  const n = Math.ceil(secondes / (1152 / 44100));
  const morceaux = []; let reste = 0;
  for (let i = 0; i < n; i++) {
    const kbps = debits[i % debits.length];
    reste += 144 * kbps * 1000 / 44100 - Math.floor(144 * kbps * 1000 / 44100);
    const pad = reste >= 1 ? 1 : 0; if (pad) reste -= 1;
    morceaux.push(trame(kbps, pad));
  }
  return morceaux;
}
function concat(...parts) {
  const tot = parts.reduce((a, p) => a + p.length, 0); const o = new Uint8Array(tot); let w = 0;
  for (const p of parts) { o.set(p, w); w += p.length; }
  return o;
}
const flat = (m) => concat(...m);
/* Étiquette ID3v2 (pochette fictive de `n` octets) et ID3v1 (128 octets). */
function id3v2(n) { const t = new Uint8Array(10 + n); t.set([0x49, 0x44, 0x33, 3, 0, 0, (n >> 21) & 127, (n >> 14) & 127, (n >> 7) & 127, n & 127]); t.fill(0x41, 10); return t; }
function id3v1() { const t = new Uint8Array(128); t.set([0x54, 0x41, 0x47]); return t; }

/* Relit la durée d'un résultat en recomptant ses trames avec le même module. */
function dureeRelue(octets) { return M.couper(octets, 9999).duree; }

test('un morceau de 70 s est coupé à 30 s au plus, étiquettes retirées', () => {
  const src = concat(id3v2(500000), flat(mp3(70)), id3v1());   /* 500 Ko de pochette devant : plus lourd que 30 s de son */
  const r = M.couper(src);
  assert.equal(r.coupe, true);
  assert.ok(r.duree <= 30 && r.duree >= 29.9, 'durée ' + r.duree);
  assert.ok(Math.abs(r.dureeOrigine - 70) < 1.5, 'durée d\'origine estimée ' + r.dureeOrigine);
  assert.ok(r.octets.length < 520000, 'la pochette (500 Ko) a disparu : ' + r.octets.length);
  assert.ok(r.octets.length < src.length / 2);
  assert.notEqual(String.fromCharCode(r.octets[0], r.octets[1], r.octets[2]), 'ID3');
  assert.ok(dureeRelue(r.octets) <= 30);
});

test('un morceau de 4 minutes à débit variable est coupé aussi, avec une durée annoncée juste (trame Xing)', () => {
  const r = M.couper(flat(mp3(240, [64, 128, 192, 96])));
  assert.equal(r.coupe, true);
  assert.ok(r.duree <= 30 && r.duree >= 29.9);
  const tete = Buffer.from(r.octets.subarray(0, 60)).toString('latin1');
  assert.ok(tete.includes('Xing'), 'une trame Xing neuve annonce le nombre de trames');
  assert.ok(dureeRelue(r.octets) <= 30);
});

test('un morceau à débit constant reçoit une trame « Info », et celle d\'origine n\'est pas comptée deux fois', () => {
  /* Fichier qui commence déjà par une trame Info (cas de tous les MP3 faits avec LAME) : elle est remplacée, pas ajoutée. */
  const info = trame(128, 0); info.set([0x49, 0x6E, 0x66, 0x6F], 4 + 32);           /* « Info » après les 32 octets de données latérales */
  const r = M.couper(concat(info, flat(mp3(50))));
  assert.ok(r.duree <= 30 && r.duree >= 29.9);
  const tete = Buffer.from(r.octets.subarray(0, 60)).toString('latin1');
  assert.ok(tete.includes('Info') && !tete.includes('Xing'));
  const nbInfo = Buffer.from(r.octets).toString('latin1').split('Info').length - 1;
  assert.equal(nbInfo, 1, 'une seule trame Info');
});

test('un morceau de moins de 30 s est gardé en entier', () => {
  const r = M.couper(flat(mp3(12)));
  assert.equal(r.coupe, false);
  assert.ok(r.duree >= 11.9 && r.duree <= 12.1, 'durée ' + r.duree);
});

test('un fichier qui n\'est pas un MP3 est refusé avec un message clair', () => {
  assert.throws(() => M.couper(new Uint8Array(5000).fill(7)), /n'est pas un MP3/);
  assert.throws(() => M.couper(new TextEncoder().encode('<html>pas de la musique</html>'.repeat(50))), /n'est pas un MP3/);
  assert.throws(() => M.couper(new Uint8Array(0)), /n'est pas un MP3/);
});

test('un fichier trop court ou presque vide est refusé', () => {
  assert.throws(() => M.couper(flat(mp3(0.3))), /trop court/);
});

test('du bruit entre deux trames ou une trame finale tronquée ne casse pas la coupe', () => {
  const m = mp3(60);
  const src = concat(flat(m.slice(0, 400)), new Uint8Array(37).fill(9), flat(m.slice(400)), new Uint8Array(100).fill(3));
  const r = M.couper(src);
  assert.ok(r.duree > 20 && r.duree <= 30, 'durée ' + r.duree);
  const tronque = M.couper(flat(mp3(40)).subarray(0, 40 * 16000 - 123));
  assert.ok(tronque.duree > 20 && tronque.duree <= 30);
});

test('une durée maximale différente est respectée', () => {
  const r = M.couper(flat(mp3(70)), 10);
  assert.ok(r.duree <= 10 && r.duree >= 9.9);
});

/* Contrôle avec un vrai décodeur, seulement si ffmpeg est installé sur cette machine. */
const ffmpeg = spawnSync('ffmpeg', ['-version'], { encoding: 'utf8' });
test('un vrai MP3 (ffmpeg) coupé se relit sans erreur, durée ≤ 30 s', { skip: ffmpeg.status !== 0 && 'ffmpeg absent' }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mp3couper-'));
  try {
    const src = path.join(dir, 'src.mp3'), out = path.join(dir, 'out.mp3');
    const g = spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=75', '-c:a', 'libmp3lame', '-q:a', '4', '-metadata', 'title=Essai', src], { encoding: 'utf8' });
    if (g.status !== 0) return;   /* pas d'encodeur MP3 : rien à contrôler */
    const r = M.couper(fs.readFileSync(src));
    fs.writeFileSync(out, Buffer.from(r.octets));
    const dec = spawnSync('ffmpeg', ['-v', 'error', '-i', out, '-f', 'null', '-'], { encoding: 'utf8' });
    assert.equal(dec.stderr.trim(), '', 'décodage sans erreur : ' + dec.stderr);
    const p = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=nw=1:nk=1', out], { encoding: 'utf8' });
    const d = parseFloat(p.stdout);
    assert.ok(d <= 30.01 && d >= 29.5, 'durée vue par ffprobe : ' + d);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
