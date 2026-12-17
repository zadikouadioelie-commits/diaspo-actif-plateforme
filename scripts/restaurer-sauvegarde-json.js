#!/usr/bin/env node
/* ═══════════════════════════════════════════════════════════════════════════
   scripts/restaurer-sauvegarde-json.js — relire une sauvegarde /api/cron/backup

   Pourquoi ce fichier existe
   ──────────────────────────
   /api/cron/backup exporte chaque nuit toutes les tables en un seul JSON, déposé
   sur Bunny. Jusqu'ici, RIEN dans le dépôt ne savait relire ce fichier : ce n'était
   pas une sauvegarde, c'était un export. Une sauvegarde qu'on ne sait pas restaurer
   n'existe pas.

   Ce script la restaure réellement, et vérifie son travail.

   Trois pièges que l'export ne traite pas et que ce script traite
   ──────────────────────────────────────────────────────────────
   1. AUCUN SCHÉMA. Le JSON ne contient que des lignes. Le schéma est donc appliqué
      ici par server/pg-init.js — exactement le chemin de production.
   2. AUCUN ORDRE SÛR. Les tables sont exportées par ordre alphabétique, pas dans un
      ordre compatible avec les clés étrangères. Les contraintes sont donc neutralisées
      le temps de l'insertion (session_replication_role), puis rétablies.
   3. AUCUNE SÉQUENCE. Les compteurs des colonnes SERIAL ne sont pas exportés. Sans
      les recaler, la première écriture après restauration entrerait en collision sur
      une clé primaire déjà prise. C'est le piège le plus silencieux des trois.

   Usage
   ─────
     DATABASE_URL=postgres://… node scripts/restaurer-sauvegarde-json.js <fichier.json>

     --vider        vide (TRUNCATE) les tables présentes dans la sauvegarde avant insertion
     --sans-schema  n'applique pas le schéma (la base cible l'a déjà)

   ⚠ Ne jamais lancer avec le DATABASE_URL de production. Ce script écrit.
   ═══════════════════════════════════════════════════════════════════════════ */

const fs = require('node:fs');
const path = require('node:path');

const args = process.argv.slice(2);
const options = new Set(args.filter(a => a.startsWith('--')));
const fichier = args.find(a => !a.startsWith('--'));

const sortir = (message) => { console.error(message); process.exit(1); };

if (!fichier) sortir('Usage : DATABASE_URL=… node scripts/restaurer-sauvegarde-json.js <fichier.json> [--vider] [--sans-schema]');
if (!fs.existsSync(fichier)) sortir(`Fichier introuvable : ${fichier}`);
if (!process.env.DATABASE_URL) sortir('DATABASE_URL manquante. Ce script restaure vers PostgreSQL, pas vers SQLite.');

/* Garde-fou : une restauration vers une base dont le nom ressemble à la production
   mérite une confirmation explicite. Mieux vaut un refus de trop. */
if (/prod/i.test(process.env.DATABASE_URL) && !options.has('--oui-je-sais')) {
  sortir('DATABASE_URL contient « prod ». Si c\'est volontaire, ajoutez --oui-je-sais.');
}

const { Pool } = require('pg');

const MAX_PARAMS_REQUETE = 60000;   // la limite PostgreSQL est 65535 paramètres par requête

async function main() {
  console.log(`Lecture de ${path.basename(fichier)} (${(fs.statSync(fichier).size / 1e6).toFixed(1)} Mo)…`);
  const sauvegarde = JSON.parse(fs.readFileSync(fichier, 'utf8'));
  if (!sauvegarde || typeof sauvegarde.tables !== 'object') {
    sortir('Ce fichier ne ressemble pas à une sauvegarde /api/cron/backup (clé « tables » absente).');
  }
  console.log(`Sauvegarde du ${sauvegarde.exported_at || 'date inconnue'}, ${Object.keys(sauvegarde.tables).length} tables.`);

  if (!options.has('--sans-schema')) {
    console.log('\nApplication du schéma (server/pg-init.js — le chemin de production)…');
    await require('../server/pg-init')();
    console.log('Schéma appliqué.');
  }

  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  const client = await pool.connect();

  const rapport = { inserees: {}, ignorees: [], colonnesAbandonnees: [], erreurs: [] };

  try {
    /* Types réels de la base cible : ils commandent la conversion des valeurs. */
    const colonnes = new Map();   // table -> Map(colonne -> type)
    const { rows: infos } = await client.query(`
      SELECT table_name, column_name, data_type
      FROM information_schema.columns
      WHERE table_schema = 'public'
    `);
    for (const { table_name, column_name, data_type } of infos) {
      if (!colonnes.has(table_name)) colonnes.set(table_name, new Map());
      colonnes.get(table_name).set(column_name, data_type);
    }

    const convertir = (valeur, type) => {
      if (valeur === null || valeur === undefined) return null;
      /* Un bytea exporté en JSON arrive sous la forme { type: 'Buffer', data: [...] }. */
      if (valeur && typeof valeur === 'object' && valeur.type === 'Buffer' && Array.isArray(valeur.data)) {
        return Buffer.from(valeur.data);
      }
      if (type === 'json' || type === 'jsonb') {
        return typeof valeur === 'string' ? valeur : JSON.stringify(valeur);
      }
      /* Le schéma est issu de SQLite : le JSON applicatif vit dans des colonnes TEXT.
         Un objet arrivant sur une colonne texte doit donc être re-sérialisé. */
      if (typeof valeur === 'object' && !Array.isArray(valeur) && !(valeur instanceof Date)) {
        return JSON.stringify(valeur);
      }
      return valeur;
    };

    /* ── Contraintes neutralisées le temps de l'insertion ───────────────────── */
    let contraintesDesactivees = false;
    try {
      await client.query("SET session_replication_role = 'replica'");
      contraintesDesactivees = true;
      console.log('\nContraintes de clés étrangères neutralisées pour la session.');
    } catch (e) {
      console.warn(`\n⚠ Impossible de neutraliser les contraintes (${e.message}).`);
      console.warn('  Les tables seront insérées dans l\'ordre du fichier : des échecs de clé étrangère sont possibles.');
      console.warn('  Sur une base gérée (Neon), ce droit est parfois refusé — restaurez alors vers un PostgreSQL dont vous êtes superutilisateur.');
    }

    const nomsTables = Object.keys(sauvegarde.tables).sort();

    if (options.has('--vider')) {
      const presentes = nomsTables.filter(t => colonnes.has(t));
      if (presentes.length) {
        console.log(`\nVidage de ${presentes.length} tables…`);
        await client.query(`TRUNCATE ${presentes.map(t => `"${t}"`).join(', ')} RESTART IDENTITY CASCADE`);
      }
    }

    /* ── Insertion ─────────────────────────────────────────────────────────── */
    console.log('\nInsertion…');
    for (const table of nomsTables) {
      const lignes = sauvegarde.tables[table];

      if (!Array.isArray(lignes)) {
        rapport.ignorees.push(`${table} (exportée en erreur : ${lignes && lignes._error ? lignes._error : 'format inattendu'})`);
        continue;
      }
      if (lignes.length === 0) { rapport.inserees[table] = 0; continue; }
      if (!colonnes.has(table)) {
        rapport.ignorees.push(`${table} (absente du schéma de la base cible)`);
        continue;
      }

      const typesCible = colonnes.get(table);
      /* On n'insère que les colonnes qui existent des deux côtés : une sauvegarde plus
         ancienne ou plus récente que le schéma ne doit pas faire échouer la reprise. */
      const colonnesSource = Object.keys(lignes[0]);
      const retenues = colonnesSource.filter(c => typesCible.has(c));
      const abandonnees = colonnesSource.filter(c => !typesCible.has(c));
      if (abandonnees.length) rapport.colonnesAbandonnees.push(`${table} : ${abandonnees.join(', ')}`);
      if (retenues.length === 0) {
        rapport.ignorees.push(`${table} (aucune colonne commune avec le schéma cible)`);
        continue;
      }

      const parLot = Math.max(1, Math.min(500, Math.floor(MAX_PARAMS_REQUETE / retenues.length)));
      const listeColonnes = retenues.map(c => `"${c}"`).join(', ');
      let inserees = 0;

      for (let debut = 0; debut < lignes.length; debut += parLot) {
        const lot = lignes.slice(debut, debut + parLot);
        const valeurs = [];
        const place = lot.map((ligne, i) => {
          const trous = retenues.map((c, j) => {
            valeurs.push(convertir(ligne[c], typesCible.get(c)));
            return `$${i * retenues.length + j + 1}`;
          });
          return `(${trous.join(', ')})`;
        }).join(', ');

        try {
          await client.query(`INSERT INTO "${table}" (${listeColonnes}) VALUES ${place} ON CONFLICT DO NOTHING`, valeurs);
          inserees += lot.length;
        } catch (e) {
          rapport.erreurs.push(`${table} (lignes ${debut + 1}–${debut + lot.length}) : ${e.message}`);
        }
      }

      rapport.inserees[table] = inserees;
      process.stdout.write(`  ${table} : ${inserees}/${lignes.length}\n`);
    }

    if (contraintesDesactivees) {
      await client.query("SET session_replication_role = 'origin'");
      console.log('\nContraintes rétablies.');
    }

    /* ── Séquences : le piège silencieux ───────────────────────────────────── */
    console.log('\nRecalage des compteurs de clés primaires…');
    let recalees = 0;
    for (const [table, cols] of colonnes) {
      for (const [colonne] of cols) {
        const { rows } = await client.query('SELECT pg_get_serial_sequence($1, $2) AS seq', [`public.${table}`, colonne]);
        const seq = rows[0] && rows[0].seq;
        if (!seq) continue;
        await client.query(
          `SELECT setval($1, COALESCE((SELECT MAX("${colonne}") FROM "${table}"), 0) + 1, false)`,
          [seq]
        );
        recalees++;
      }
    }
    console.log(`${recalees} compteurs recalés.`);

    /* ── Vérification : on recompte des deux côtés ─────────────────────────── */
    console.log('\nVérification — recomptage ligne à ligne :');
    const ecarts = [];
    for (const table of Object.keys(rapport.inserees)) {
      const attendu = sauvegarde.tables[table].length;
      const { rows } = await client.query(`SELECT COUNT(*)::int AS n FROM "${table}"`);
      const reel = rows[0].n;
      if (reel !== attendu) ecarts.push(`${table} : ${reel} en base, ${attendu} dans la sauvegarde`);
    }

    console.log('\n' + '─'.repeat(70));
    const totalAttendu = Object.keys(rapport.inserees).reduce((n, t) => n + sauvegarde.tables[t].length, 0);
    console.log(`Tables restaurées   : ${Object.keys(rapport.inserees).length}`);
    console.log(`Lignes attendues    : ${totalAttendu}`);
    if (rapport.ignorees.length) {
      console.log(`\nTables ignorées (${rapport.ignorees.length}) :`);
      rapport.ignorees.forEach(t => console.log(`  - ${t}`));
    }
    if (rapport.colonnesAbandonnees.length) {
      console.log(`\nColonnes absentes du schéma cible (${rapport.colonnesAbandonnees.length} tables) :`);
      rapport.colonnesAbandonnees.forEach(t => console.log(`  - ${t}`));
    }
    if (rapport.erreurs.length) {
      console.log(`\nErreurs d'insertion (${rapport.erreurs.length}) :`);
      rapport.erreurs.slice(0, 20).forEach(e => console.log(`  - ${e}`));
      if (rapport.erreurs.length > 20) console.log(`  … et ${rapport.erreurs.length - 20} autres`);
    }

    if (ecarts.length) {
      console.log(`\n✖ ÉCARTS DE COMPTAGE (${ecarts.length}) :`);
      ecarts.forEach(e => console.log(`  - ${e}`));
      console.log('\nLa restauration est INCOMPLÈTE.');
      process.exitCode = 1;
    } else if (rapport.erreurs.length) {
      console.log('\n✖ Comptages conformes, mais des lots ont échoué. À examiner.');
      process.exitCode = 1;
    } else {
      console.log('\n✔ Restauration vérifiée : chaque table contient exactement le nombre de lignes sauvegardées.');
    }
    console.log('─'.repeat(70));
  } finally {
    client.release();
    await pool.end();
  }
}

main().catch((e) => { console.error('\nÉCHEC :', e.stack || e.message); process.exit(1); });
