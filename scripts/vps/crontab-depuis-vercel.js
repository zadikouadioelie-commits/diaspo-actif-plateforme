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
const vercel = require(path.join(RACINE, 'vercel.json'));

const BASE = process.env.BASE_URL || 'http://127.0.0.1:3000';
const JOURNAL = process.env.JOURNAL_CRON || '/var/log/diaspoactif/cron.log';

const taches = Array.isArray(vercel.crons) ? vercel.crons : [];
if (!taches.length) {
  console.error("Aucune tâche dans vercel.json — rien à produire. Si elles viennent d'en être retirées, gardez le crontab déjà installé.");
  process.exit(1);
}

/* Le secret est lu par cron au moment de l'exécution, depuis le fichier d'environnement du
   service : on ne l'écrit JAMAIS dans le crontab, qui est lisible par le propriétaire et
   finirait dans n'importe quelle sauvegarde de /var/spool/cron. */
const lignes = [
  '# ═══════════════════════════════════════════════════════════════════════════',
  "# Diaspo'Actif — tâches planifiées du VPS",
  `# Produit par scripts/vps/crontab-depuis-vercel.js depuis vercel.json (${taches.length} tâches).`,
  '# NE PAS MODIFIER À LA MAIN : modifiez vercel.json puis régénérez.',
  '#',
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
