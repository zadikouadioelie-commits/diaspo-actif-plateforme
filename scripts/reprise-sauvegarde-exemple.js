#!/usr/bin/env node
/* ═══════════════════════════════════════════════════════════════════════════
   scripts/reprise-sauvegarde-exemple.js — fabriquer une sauvegarde d'essai

   Permet de répéter une reprise sans attendre d'avoir sous la main une sauvegarde
   de production (et sans avoir à manipuler de vraies données personnelles pour
   vérifier qu'une procédure fonctionne).

   Le fichier produit a le format exact de /api/cron/backup, et il est construit
   pour mettre en échec une restauration naïve sur les trois points qui comptent :

   1. ORDRE DES TABLES — elles sont rangées par ordre alphabétique, comme dans le
      vrai export. « insc_fiches » arrive donc AVANT « users », alors qu'elle
      référence un compte : insérer dans cet ordre viole la clé étrangère.
   2. COMPTEURS — les identifiants sont volontairement hauts (4242…). Sans recalage
      des séquences, la première écriture après restauration entre en collision.
   3. COLONNE INCONNUE — une colonne absente du schéma est glissée dans une ligne,
      comme le ferait une sauvegarde prise sur une version plus récente du code.
      Elle doit être signalée et abandonnée, pas faire échouer la reprise.

   Usage :
     node scripts/reprise-sauvegarde-exemple.js [fichier-de-sortie.json]
   ═══════════════════════════════════════════════════════════════════════════ */

const fs = require('node:fs');

const sortie = process.argv[2] || 'sauvegarde-exemple.json';
const maintenant = new Date().toISOString();
const jour = maintenant.slice(0, 19).replace('T', ' ');

/* Identifiants hauts et fixes : le recalage des compteurs doit les dépasser. */
const COMPTE = 4242;
const FICHE = 4243;
const TYPE = 4244;
const INSCRIPTION = 4245;

const sauvegarde = {
  exported_at: maintenant,
  tables: {
    /* Rangé par ordre alphabétique, exactement comme /api/cron/backup. */
    insc_fiches: [
      {
        id: FICHE,
        owner_user_id: COMPTE,            // ← le compte n'arrive qu'en fin de fichier
        nom: 'Assemblée générale (exemple de reprise)',
        slug: 'assemblee-generale-exemple-reprise',
        statut: 'publiee',
        visibilite: 'public',
        sponsors_json: '[]',
        partenaires_json: '[]',
        created_at: jour,
        updated_at: jour,
      },
    ],
    insc_inscriptions: [
      {
        id: INSCRIPTION,
        fiche_id: FICHE,
        type_id: TYPE,                    // ← le type n'arrive qu'après
        evenement_id: null,
        reference: 'REPRISE-EXEMPLE-0001',
        nom: 'Kouadio',
        prenom: 'Awa',
        email: 'awa.kouadio@exemple.invalid',
        statut: 'confirme',
        statut_paiement: 'non_concerne',
        qr_token: 'e'.repeat(40),
        reponses_json: '{}',
        consentements_json: '{}',
        created_at: jour,
        updated_at: jour,
        colonne_dun_futur_schema: 'doit être signalée et abandonnée',
      },
    ],
    insc_types: [
      {
        id: TYPE,
        fiche_id: FICHE,
        cle: 'standard',
        label: 'Participation',
        actif: 1,
        gratuit: 1,
        validation_auto: 1,
        ordre: 0,
      },
    ],
    /* Une table exportée en erreur : le vrai export en produit, le restaurateur
       doit la signaler sans s'arrêter. */
    table_absente_du_schema: { _error: 'relation "table_absente_du_schema" does not exist' },
    users: [
      {
        id: COMPTE,
        nom: 'Organisation Exemple',
        prenom: null,
        email: 'organisation@exemple.invalid',
        password_hash: 'reprise-exemple-sans-valeur',
        password_salt: 'reprise-exemple-sans-valeur',
        role: 'initiative',
        pays: "Côte d'Ivoire",
        centres_interet: '[]',
        created_at: jour,
      },
    ],
  },
};

fs.writeFileSync(sortie, JSON.stringify(sauvegarde));
const lignes = Object.values(sauvegarde.tables).filter(Array.isArray).reduce((n, t) => n + t.length, 0);
console.log(`Sauvegarde d'essai écrite : ${sortie}`);
console.log(`${Object.keys(sauvegarde.tables).length} tables, ${lignes} lignes.`);
console.log('\nRépéter la reprise avec :');
console.log(`  ./scripts/reprise.sh ${sortie}`);
