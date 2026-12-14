#!/usr/bin/env node
/* ═══════════════════════════════════════════════════════════════════════════════════════
   scripts/copier-medias-bunny.js — sortir les médias de chez leur hébergeur

   Pourquoi ce fichier existe
   ──────────────────────────
   La sauvegarde quotidienne ne contient QUE la base. Images, documents, affiches et pièces
   jointes vivent sur Bunny ; la base ne stocke que des adresses. Une base restaurée redonne
   donc une plateforme complète dont CHAQUE IMAGE EST UN LIEN MORT si la zone a disparu.

   Pire : les sauvegardes elles-mêmes sont déposées sur Bunny, là où vivent déjà les médias.
   Un incident de compte emporte les deux. Une sauvegarde doit vivre ailleurs que ce qu'elle
   sauvegarde.

   Ce script recopie les zones de stockage vers un dossier local — à poser ensuite où l'on
   veut : disque du VPS, stockage objet d'un autre fournisseur, disque externe.

   Les trois zones
   ───────────────
     publique      BUNNY_STORAGE_ZONE / BUNNY_API_KEY      images, documents publics
     privee        BUNNY_PRIVATE_ZONE / BUNNY_PRIVATE_KEY  documents de cours privés
     sauvegardes   BACKUP_BUNNY_ZONE  / BACKUP_BUNNY_KEY   les exports nocturnes eux-mêmes

   Usage
   ─────
     node scripts/copier-medias-bunny.js --vers /chemin/de/destination
     node scripts/copier-medias-bunny.js --vers D:/copies --zone publique
     node scripts/copier-medias-bunny.js --vers D:/copies --essai     (ne télécharge rien)

   Incrémental : un fichier déjà présent, de même taille, n'est pas retéléchargé. Relancer le
   script coûte donc une liste, pas une re-copie.

   ⚠ NON COUVERT : les VIDÉOS. Elles vivent sur Bunny Stream, une autre interface
     (BUNNY_STREAM_*), avec ses propres identifiants et des fichiers d'un tout autre volume.
     Les recopier est un chantier distinct, à décider en connaissance de cause plutôt qu'à
     laisser croire qu'il est fait.
   ═══════════════════════════════════════════════════════════════════════════════════════ */

const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const { pipeline } = require('node:stream/promises');
const { Readable } = require('node:stream');

/* ── Arguments ───────────────────────────────────────────────────────────────────────── */
const args = process.argv.slice(2);
const valeurDe = (nom) => { const i = args.indexOf(nom); return i >= 0 ? args[i + 1] : undefined; };
const present = (nom) => args.includes(nom);

const DESTINATION = valeurDe('--vers');
const ZONE_DEMANDEE = valeurDe('--zone');
const ESSAI = present('--essai');
const CONCURRENCE = Math.max(1, Math.min(16, Number(valeurDe('--concurrence')) || 4));

if (!DESTINATION) {
  console.error('Usage : node scripts/copier-medias-bunny.js --vers <dossier> [--zone publique|privee|sauvegardes] [--essai]');
  process.exit(1);
}

/* ── Les zones, telles que le reste du dépôt les nomme ───────────────────────────────── */
const ZONES = [
  {
    cle: 'publique',
    zone: () => process.env.BUNNY_STORAGE_ZONE || 'diaspoactif-media',
    acces: () => process.env.BUNNY_API_KEY,
    base: () => 'https://storage.bunnycdn.com',               // comme server/upload.js
    variable: 'BUNNY_API_KEY',
  },
  {
    cle: 'privee',
    zone: () => process.env.BUNNY_PRIVATE_ZONE,
    acces: () => process.env.BUNNY_PRIVATE_KEY,
    base: () => (process.env.BUNNY_PRIVATE_URL || 'https://storage.bunnycdn.com').replace(/\/+$/, ''),   // comme server/formation-prive.js
    variable: 'BUNNY_PRIVATE_ZONE + BUNNY_PRIVATE_KEY',
  },
  {
    cle: 'sauvegardes',
    zone: () => process.env.BACKUP_BUNNY_ZONE,
    acces: () => process.env.BACKUP_BUNNY_KEY,
    base: () => 'https://' + (process.env.BACKUP_BUNNY_REGION || 'storage.bunnycdn.com'),
    variable: 'BACKUP_BUNNY_ZONE + BACKUP_BUNNY_KEY',
  },
];

const octets = (n) => (n < 1024 ? `${n} o` : n < 1048576 ? `${(n / 1024).toFixed(1)} Ko` : n < 1073741824 ? `${(n / 1048576).toFixed(1)} Mo` : `${(n / 1073741824).toFixed(2)} Go`);

/* ── Interface de stockage Bunny ─────────────────────────────────────────────────────── */
async function lister(z, chemin) {
  const url = `${z.base()}/${z.zone()}/${chemin}`;
  const res = await fetch(url, { headers: { AccessKey: z.acces(), Accept: 'application/json' } });
  if (!res.ok) throw new Error(`liste ${chemin || '/'} : ${res.status} ${(await res.text()).slice(0, 120)}`);
  const corps = await res.json();
  return Array.isArray(corps) ? corps : [];
}

/* Parcours récursif. Bunny renvoie IsDirectory : on descend, sinon on retient le fichier. */
async function parcourir(z, chemin = '', trouves = []) {
  for (const entree of await lister(z, chemin)) {
    const relatif = chemin + entree.ObjectName + (entree.IsDirectory ? '/' : '');
    if (entree.IsDirectory) await parcourir(z, relatif, trouves);
    else trouves.push({ chemin: relatif, taille: Number(entree.Length) || 0, modifie: entree.LastChanged || null });
  }
  return trouves;
}

async function telecharger(z, fichier, destination) {
  const res = await fetch(`${z.base()}/${z.zone()}/${fichier.chemin}`, { headers: { AccessKey: z.acces() } });
  if (!res.ok) throw new Error(`${fichier.chemin} : ${res.status}`);
  await fsp.mkdir(path.dirname(destination), { recursive: true });
  /* Écriture sous un nom provisoire puis renommage : une copie interrompue ne laisse jamais
     un fichier tronqué qui passerait pour complet au prochain passage. */
  const partiel = destination + '.partiel';
  await pipeline(Readable.fromWeb(res.body), fs.createWriteStream(partiel));
  await fsp.rename(partiel, destination);
}

/* ── Une zone ────────────────────────────────────────────────────────────────────────── */
async function copierZone(z) {
  const nomZone = z.zone();
  if (!nomZone || !z.acces()) {
    console.log(`\n── ${z.cle} : non configurée (${z.variable}) — ignorée`);
    return null;
  }

  console.log(`\n── ${z.cle}  (zone « ${nomZone} » sur ${z.base()})`);
  process.stdout.write('   inventaire…');
  const fichiers = await parcourir(z);
  const total = fichiers.reduce((n, f) => n + f.taille, 0);
  console.log(` ${fichiers.length} fichiers, ${octets(total)}`);

  const racine = path.join(DESTINATION, z.cle);
  const bilan = { fichiers: fichiers.length, octets: total, copies: 0, octetsCopies: 0, dejaLa: 0, erreurs: [] };

  /* Incrémental : même chemin, même taille ⇒ déjà copié. */
  const aCopier = [];
  for (const f of fichiers) {
    const destination = path.join(racine, f.chemin);
    try {
      const stat = await fsp.stat(destination);
      if (stat.size === f.taille) { bilan.dejaLa++; continue; }
    } catch (e) { /* absent : à copier */ }
    aCopier.push({ f, destination });
  }
  console.log(`   ${bilan.dejaLa} déjà sur place, ${aCopier.length} à copier`);

  if (ESSAI) {
    console.log('   (essai : rien n\'est téléchargé)');
    return bilan;
  }

  /* Quelques téléchargements de front : Bunny tient très bien, et une zone de plusieurs
     milliers de vignettes prendrait des heures en série. */
  let curseur = 0;
  const ouvrier = async () => {
    while (curseur < aCopier.length) {
      const { f, destination } = aCopier[curseur++];
      try {
        await telecharger(z, f, destination);
        bilan.copies++;
        bilan.octetsCopies += f.taille;
        if (bilan.copies % 25 === 0) process.stdout.write(`\r   copiés : ${bilan.copies}/${aCopier.length}   `);
      } catch (e) {
        bilan.erreurs.push(`${f.chemin} : ${e.message}`);
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(CONCURRENCE, aCopier.length || 1) }, ouvrier));
  if (aCopier.length) process.stdout.write(`\r   copiés : ${bilan.copies}/${aCopier.length}   \n`);

  /* Un manifeste par zone : de quoi vérifier une copie sans réinterroger l'hébergeur, et
     repérer ce qui a disparu côté source entre deux passages. */
  await fsp.mkdir(racine, { recursive: true });
  await fsp.writeFile(
    path.join(racine, 'manifeste.json'),
    JSON.stringify({ zone: nomZone, releve_le: new Date().toISOString(), fichiers }, null, 1)
  );

  return bilan;
}

/* ── Vérification : on recompte sur le disque ────────────────────────────────────────── */
async function verifier(z, bilan) {
  const racine = path.join(DESTINATION, z.cle);
  const manifeste = JSON.parse(await fsp.readFile(path.join(racine, 'manifeste.json'), 'utf8'));
  const manquants = [];
  let octetsLocaux = 0;
  for (const f of manifeste.fichiers) {
    try {
      const stat = await fsp.stat(path.join(racine, f.chemin));
      if (stat.size !== f.taille) manquants.push(`${f.chemin} (${stat.size} o au lieu de ${f.taille})`);
      else octetsLocaux += stat.size;
    } catch (e) { manquants.push(`${f.chemin} (absent)`); }
  }
  return { manquants, octetsLocaux, attendus: manifeste.fichiers.length };
}

/* ── Enchaînement ────────────────────────────────────────────────────────────────────── */
async function main() {
  const choisies = ZONE_DEMANDEE ? ZONES.filter((z) => z.cle === ZONE_DEMANDEE) : ZONES;
  if (!choisies.length) {
    console.error(`Zone « ${ZONE_DEMANDEE} » inconnue. Valeurs admises : ${ZONES.map((z) => z.cle).join(', ')}.`);
    process.exit(1);
  }

  console.log(`Destination : ${path.resolve(DESTINATION)}${ESSAI ? '   (essai)' : ''}`);
  await fsp.mkdir(DESTINATION, { recursive: true });

  let echecs = 0;
  let configurees = 0;

  for (const z of choisies) {
    let bilan;
    try {
      bilan = await copierZone(z);
    } catch (e) {
      console.error(`   ✖ ${z.cle} : ${e.message}`);
      echecs++;
      continue;
    }
    if (!bilan) continue;
    configurees++;

    if (bilan.erreurs.length) {
      console.log(`   ✖ ${bilan.erreurs.length} fichier(s) en erreur :`);
      bilan.erreurs.slice(0, 10).forEach((e) => console.log(`     - ${e}`));
      if (bilan.erreurs.length > 10) console.log(`     … et ${bilan.erreurs.length - 10} autres`);
      echecs++;
    }

    if (!ESSAI) {
      const v = await verifier(z, bilan);
      if (v.manquants.length) {
        console.log(`   ✖ vérification : ${v.manquants.length} écart(s) sur ${v.attendus}`);
        v.manquants.slice(0, 10).forEach((m) => console.log(`     - ${m}`));
        echecs++;
      } else {
        console.log(`   ✔ vérifié : ${v.attendus} fichiers, ${octets(v.octetsLocaux)} sur le disque`);
      }
    }
  }

  console.log('\n' + '─'.repeat(70));
  if (!configurees) {
    console.log('Aucune zone configurée. Rien n\'a été copié.');
    process.exitCode = 1;
  } else if (echecs) {
    console.log(`✖ ${echecs} zone(s) avec des écarts — la copie n'est PAS complète.`);
    process.exitCode = 1;
  } else if (ESSAI) {
    console.log('✔ Essai terminé : l\'inventaire est lisible et la destination accessible.');
  } else {
    console.log('✔ Copie vérifiée : chaque fichier du manifeste est sur le disque, à la bonne taille.');
  }
  console.log('Rappel : les VIDÉOS (Bunny Stream) ne sont pas couvertes par ce script.');
  console.log('─'.repeat(70));
}

main().catch((e) => { console.error('\nÉCHEC :', e.stack || e.message); process.exit(1); });
