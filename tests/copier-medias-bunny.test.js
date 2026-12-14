/* ===========================================================
   tests/copier-medias-bunny.test.js — la copie des médias, vérifiée de bout en bout
   ===========================================================
   La sauvegarde quotidienne ne contient que la BASE. Images, documents et pièces jointes
   vivent sur Bunny, la base ne stockant que des adresses : une base restaurée redonne une
   plateforme dont chaque image est un lien mort si la zone a disparu. Et les sauvegardes
   elles-mêmes sont déposées sur Bunny — un incident de compte emporte les deux.

   scripts/copier-medias-bunny.js recopie les zones de stockage ailleurs. Comme il ne sert
   qu'un jour de sinistre, il doit être éprouvé AVANT ce jour-là.

   Ce fichier monte un faux stockage Bunny (l'interface de la vraie : listage avec
   IsDirectory, téléchargement par chemin, en-tête AccessKey) et lance le script pour de bon,
   en processus enfant, contre ce serveur. Aucun identifiant réel n'est nécessaire.

   Lancer : node --test tests/copier-medias-bunny.test.js
   =========================================================== */
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { execFile } = require('node:child_process');

const SCRIPT = path.join(__dirname, '..', 'scripts', 'copier-medias-bunny.js');
const ZONE = 'zone-dessai';
const CLE = 'cle-dessai';

/* Le contenu du faux stockage : chemin relatif → octets. Deux niveaux de dossiers, un nom
   accentué et un fichier vide — autant de cas que la vraie zone contient. */
const CONTENU = {
  'affiche.png': Buffer.from('affiche-binaire'),
  'avatars/membre-1.webp': Buffer.from('avatar un'),
  'avatars/membre-2.webp': Buffer.from('avatar deux, plus long'),
  'documents/2026/rapport-général.pdf': Buffer.from('%PDF-faux'),
  'documents/vide.txt': Buffer.alloc(0),
};

let serveur, base, appels;

function demarrerFauxBunny() {
  appels = { listages: 0, telechargements: 0, refus: 0 };
  return new Promise((resolve) => {
    serveur = http.createServer((req, res) => {
      if (req.headers.accesskey !== CLE) {
        appels.refus++;
        res.writeHead(401).end('AccessKey invalide');
        return;
      }
      const brut = decodeURIComponent(req.url);
      const prefixe = `/${ZONE}/`;
      if (!brut.startsWith(prefixe)) { res.writeHead(404).end('zone inconnue'); return; }
      const chemin = brut.slice(prefixe.length);

      /* Un chemin terminé par « / » est un dossier : Bunny renvoie son contenu en JSON. */
      if (chemin === '' || chemin.endsWith('/')) {
        appels.listages++;
        const directs = new Map();
        for (const [f, octets] of Object.entries(CONTENU)) {
          if (!f.startsWith(chemin)) continue;
          const reste = f.slice(chemin.length);
          const coupe = reste.indexOf('/');
          if (coupe === -1) directs.set(reste, { ObjectName: reste, IsDirectory: false, Length: octets.length, LastChanged: '2026-12-01T00:00:00Z' });
          else directs.set(reste.slice(0, coupe), { ObjectName: reste.slice(0, coupe), IsDirectory: true, Length: 0 });
        }
        res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify([...directs.values()]));
        return;
      }

      const octets = CONTENU[chemin];
      if (!octets) { res.writeHead(404).end('introuvable'); return; }
      appels.telechargements++;
      res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': octets.length }).end(octets);
    });
    serveur.listen(0, '127.0.0.1', () => {
      base = `http://127.0.0.1:${serveur.address().port}`;
      resolve();
    });
  });
}

/* Le script est lancé en VRAI, en processus enfant : c'est le script livré qu'on éprouve,
   pas une réimplémentation de sa logique dans le test. */
function lancer(args, surcharges = {}) {
  return new Promise((resolve) => {
    execFile(process.execPath, [SCRIPT, ...args], {
      cwd: path.join(__dirname, '..'),
      env: {
        ...process.env,
        BUNNY_PRIVATE_URL: base,
        BUNNY_PRIVATE_ZONE: ZONE,
        BUNNY_PRIVATE_KEY: CLE,
        /* Les deux autres zones restent non configurées : le script doit les ignorer. */
        BUNNY_API_KEY: '',
        BUNNY_STORAGE_ZONE: '',
        BACKUP_BUNNY_ZONE: '',
        BACKUP_BUNNY_KEY: '',
        ...surcharges,
      },
    }, (erreur, sortie, erreurs) => resolve({ code: erreur ? erreur.code ?? 1 : 0, sortie: String(sortie) + String(erreurs) }));
  });
}

let destination;
test.before(async () => {
  await demarrerFauxBunny();
  destination = await fsp.mkdtemp(path.join(os.tmpdir(), 'copie-medias-'));
});
test.after(async () => {
  if (serveur) await new Promise((r) => serveur.close(r));
  try { await fsp.rm(destination, { recursive: true, force: true }); } catch (e) { /* déjà parti */ }
});

test('un premier passage copie tout, dossiers imbriqués compris, et se vérifie', async () => {
  const r = await lancer(['--vers', destination, '--zone', 'privee']);
  assert.equal(r.code, 0, r.sortie);
  assert.match(r.sortie, /Copie vérifiée/, r.sortie);

  for (const [relatif, octets] of Object.entries(CONTENU)) {
    const surDisque = await fsp.readFile(path.join(destination, 'privee', relatif));
    assert.deepEqual(surDisque, octets, `${relatif} doit être copié à l'identique`);
  }
  assert.equal(appels.telechargements, Object.keys(CONTENU).length, 'chaque fichier téléchargé une fois');
});

test('le manifeste décrit la zone et chacun de ses fichiers', async () => {
  const m = JSON.parse(await fsp.readFile(path.join(destination, 'privee', 'manifeste.json'), 'utf8'));
  assert.equal(m.zone, ZONE);
  assert.ok(m.releve_le, 'la date du relevé doit être consignée');
  assert.equal(m.fichiers.length, Object.keys(CONTENU).length);
  const rapport = m.fichiers.find((f) => f.chemin === 'documents/2026/rapport-général.pdf');
  assert.ok(rapport, 'un chemin accentué et imbriqué doit figurer au manifeste');
  assert.equal(rapport.taille, CONTENU['documents/2026/rapport-général.pdf'].length);
});

test('un second passage ne retélécharge rien', async () => {
  const avant = appels.telechargements;
  const r = await lancer(['--vers', destination, '--zone', 'privee']);
  assert.equal(r.code, 0, r.sortie);
  assert.match(r.sortie, new RegExp(`${Object.keys(CONTENU).length} déjà sur place, 0 à copier`), r.sortie);
  assert.equal(appels.telechargements, avant, 'aucun téléchargement supplémentaire');
});

test('un fichier abîmé sur le disque est recopié au passage suivant', async () => {
  const abime = path.join(destination, 'privee', 'avatars/membre-2.webp');
  await fsp.writeFile(abime, 'tronqué');            // taille différente de la source

  const r = await lancer(['--vers', destination, '--zone', 'privee']);
  assert.equal(r.code, 0, r.sortie);
  assert.match(r.sortie, /1 à copier/, r.sortie);
  assert.deepEqual(await fsp.readFile(abime), CONTENU['avatars/membre-2.webp'], 'le fichier doit être rétabli');
});

test('l\'essai n\'écrit rien', async () => {
  const vierge = await fsp.mkdtemp(path.join(os.tmpdir(), 'copie-essai-'));
  try {
    const r = await lancer(['--vers', vierge, '--zone', 'privee', '--essai']);
    assert.equal(r.code, 0, r.sortie);
    assert.match(r.sortie, /Essai terminé/, r.sortie);
    const restes = await fsp.readdir(vierge);
    assert.deepEqual(restes, [], 'aucun fichier ne doit être écrit en essai');
  } finally {
    await fsp.rm(vierge, { recursive: true, force: true });
  }
});

test('une clé d\'accès refusée fait échouer le script, elle ne le fait pas mentir', async () => {
  const vierge = await fsp.mkdtemp(path.join(os.tmpdir(), 'copie-refus-'));
  try {
    const r = await lancer(['--vers', vierge, '--zone', 'privee'], { BUNNY_PRIVATE_KEY: 'mauvaise-cle' });
    assert.notEqual(r.code, 0, 'le script doit sortir en erreur');
    assert.match(r.sortie, /401/, r.sortie);
    assert.doesNotMatch(r.sortie, /Copie vérifiée/, 'il ne doit surtout pas annoncer une copie réussie');
  } finally {
    await fsp.rm(vierge, { recursive: true, force: true });
  }
});

test('aucune zone configurée : le script le dit et sort en erreur', async () => {
  const vierge = await fsp.mkdtemp(path.join(os.tmpdir(), 'copie-vide-'));
  try {
    const r = await lancer(['--vers', vierge], { BUNNY_PRIVATE_ZONE: '', BUNNY_PRIVATE_KEY: '' });
    assert.notEqual(r.code, 0);
    assert.match(r.sortie, /Aucune zone configurée/, r.sortie);
  } finally {
    await fsp.rm(vierge, { recursive: true, force: true });
  }
});

test('le rappel sur les vidéos est toujours affiché', async () => {
  const r = await lancer(['--vers', destination, '--zone', 'privee']);
  assert.match(r.sortie, /VIDÉOS \(Bunny Stream\) ne sont pas couvertes/, 'ce que le script NE fait pas doit rester visible');
});
