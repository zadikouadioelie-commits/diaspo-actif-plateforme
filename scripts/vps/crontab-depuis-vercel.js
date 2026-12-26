#!/usr/bin/env node
/* ═══════════════════════════════════════════════════════════════════════════════════════
   scripts/vps/crontab-depuis-vercel.js — produire le crontab du VPS à partir de vercel.json

   Les 33 tâches planifiées sont déclarées dans vercel.json. Les recopier à la main dans un
   crontab, c'est 33 occasions de se tromper d'horaire ou d'oublier une ligne — et une
   divergence qui ne se verrait qu'au moment où une relance cesse de partir.

   Ce script les DÉRIVE. vercel.json reste la source unique : ajouter une tâche là-bas et
   régénérer suffit.

       node scripts/vps/crontab-depuis-vercel.js > diaspoactif.cron
       crontab diaspoactif.cron          # puis : crontab -l pour vérifier

   Deux points qui comptent
   ────────────────────────
   • HORAIRES EN UTC. Vercel interprète les expressions cron en UTC. Le cron système suit le
     fuseau de la machine : sur un VPS réglé sur Paris, « 0 3 * * * » partirait à 3 h locales,
     soit 1 h ou 2 h UTC selon la saison. Le crontab produit pose donc TZ=UTC en tête.

   • UNE SEULE MACHINE À LA FOIS. Tant que l'hébergeur actuel tire les mêmes tâches sur la
     même base, tout partirait EN DOUBLE : deux relances par adhérent, deux sauvegardes. Le
     bloc « crons » de vercel.json doit être retiré AVANT d'installer celui-ci. Voir
     docs/MIGRATION-VPS.md.
   ═══════════════════════════════════════════════════════════════════════════════════════ */
"use strict";

const path = require('node:path');

const RACINE = path.join(__dirname, '..', '..');

/* OÙ VIT LA LISTE DES TÂCHES — et pourquoi elle a déménagé (2026-12-26).
   Elle était dans `vercel.json`, et c'était juste tant que Vercel servait le site. La
   bascule sur le VPS a retiré ce bloc (sinon les deux hébergeurs auraient tiré les mêmes
   tâches sur la même base) — et la liste des 33 tâches ne vivait plus NULLE PART en
   versionné : uniquement dans le crontab installé sur une seule machine. Une
   réinstallation l'aurait perdue en silence.
   Elle a donc son propre fichier, `scripts/vps/taches-planifiees.json`, qui est
   désormais la source unique. `vercel.json` reste accepté en repli, pour que ce script
   continue de fonctionner sur un dépôt antérieur à ce changement. */
const FICHIER_TACHES = path.join(__dirname, 'taches-planifiees.json');
let source = FICHIER_TACHES;
let vercel;
try {
  vercel = require(FICHIER_TACHES);
} catch (e) {
  source = path.join(RACINE, 'vercel.json');
  vercel = require(source);
}

const BASE = process.env.BASE_URL || 'http://127.0.0.1:3000';
const JOURNAL = process.env.JOURNAL_CRON || '/var/log/diaspoactif/cron.log';

/* Tâches qui N'ONT PAS LIEU D'ÊTRE sur le VPS, avec le motif. Elles restent déclarées
   dans le fichier source (pour mémoire) mais sont écartées du crontab produit.
   Sans cette liste, elles échoueraient chaque nuit et l'échec finirait par ne plus
   être lu — le pire état possible pour une alerte. */
const HORS_VPS = {
  '/api/cron/backup':
    "sur le VPS, c'est scripts/vps/sauvegarde-vps.sh qui sauvegarde (pg_dump + " +
    "restauration de contrôle + recomptage + copie hors-site), et c'est lui qui écrit " +
    "backup_journal. Cette route-ci est l'ancien export JSON conçu pour le serverless, " +
    "où aucun cron ni disque n'existait ; la laisser tourner ferait deux sauvegardes " +
    "concurrentes dont la plus faible écraserait le journal de la plus solide.",
};

const toutes = Array.isArray(vercel.crons) ? vercel.crons : [];
const taches = toutes.filter(t => !HORS_VPS[t.path]);
const ecartees = toutes.filter(t => HORS_VPS[t.path]);
if (!taches.length) {
  console.error("Aucune tâche dans vercel.json — rien à produire. Si elles viennent d'en être retirées, gardez le crontab déjà installé.");
  process.exit(1);
}
/* Sur la sortie d'erreur : le crontab produit part sur la sortie standard, on ne le
   pollue pas — mais une tâche écartée en silence est une tâche qu'on croira active. */
for (const t of ecartees) console.error(`[écartée] ${t.path} — ${HORS_VPS[t.path]}`);

/* Le secret est lu par cron au moment de l'exécution, depuis le fichier d'environnement du
   service : on ne l'écrit JAMAIS dans le crontab, qui est lisible par le propriétaire et
   finirait dans n'importe quelle sauvegarde de /var/spool/cron. */
const lignes = [
  '# ═══════════════════════════════════════════════════════════════════════════',
  "# Diaspo'Actif — tâches planifiées du VPS",
  `# Produit par scripts/vps/crontab-depuis-vercel.js depuis ${path.relative(RACINE, source).replace(/\\/g, '/')} (${taches.length} tâches).`,
  `# NE PAS MODIFIER À LA MAIN : modifiez ${path.basename(source)} puis régénérez.`,
  '#',
  ...(ecartees.length ? [
    `# ÉCARTÉES VOLONTAIREMENT (${ecartees.length}) — motif dans HORS_VPS, au début du script :`,
    ...ecartees.map(t => `#   ${t.path}`),
    '#',
  ] : []),
  '# Les horaires sont ceux de Vercel, donc en UTC : TZ=UTC ci-dessous est indispensable,',
  '# sans quoi tout se décalerait du fuseau de la machine.',
  '#',
  '# CRON_SECRET est lu à l\'exécution depuis le fichier d\'environnement du service — jamais',
  '# écrit ici : un crontab se retrouve dans les sauvegardes de /var/spool/cron.',
  '# ═══════════════════════════════════════════════════════════════════════════',
  'TZ=UTC',
  'SHELL=/bin/bash',
  '',
];

const appel = (chemin) =>
  `set -a; . /etc/diaspoactif/env; set +a; ` +
  `curl -fsS -m 300 -H "Authorization: Bearer $CRON_SECRET" "${BASE}${chemin}" ` +
  `>> ${JOURNAL} 2>&1 || echo "[$(date -Is)] ECHEC ${chemin}" >> ${JOURNAL}`;

for (const { path: chemin, schedule } of taches) {
  lignes.push(`# ${chemin}`);
  lignes.push(`${schedule} ${appel(chemin)}`);
}

lignes.push('');
lignes.push('# Rotation du journal : voir /etc/logrotate.d/diaspoactif (docs/MIGRATION-VPS.md).');

process.stdout.write(lignes.join('\n') + '\n');
