/* ===========================================================
   DIASPO'ACTIF — Initialisation schéma PostgreSQL (Neon)
   Lit les blocs db.exec() depuis db.js et les exécute via pg.
   Appelé au cold start Vercel quand DATABASE_URL est définie.
   =========================================================== */
const fs     = require('fs');
const path   = require('path');
const crypto = require('crypto');
const pg     = require('./db-pg');

let _initialized = false;

/* Exécute tous les blocs db.exec(`CREATE TABLE...`) trouvés dans db.js (hors ALTER).
   Idempotent grâce à `CREATE TABLE IF NOT EXISTS` — donc appelable SANS RISQUE
   même sur une base déjà initialisée : les tables existantes sont ignorées,
   seules les NOUVELLES tables (ajoutées après le premier déploiement) sont créées.
   Corrige le bug racine : avant, une base déjà initialisée ne recevait jamais
   les nouvelles tables ajoutées ultérieurement dans db.js (ex: error_logs). */
async function createMissingTables(pool) {
  const echecs = [];
  const dbSrc = fs.readFileSync(path.join(__dirname, 'db.js'), 'utf8');
  const sqlRegex = /db\.exec\(`([\s\S]*?)`\)/g;
  let match;
  while ((match = sqlRegex.exec(dbSrc)) !== null) {
    const sql = match[1];
    // Ignore les blocs de migration ALTER TABLE (gérés séparément par migratePg)
    if (/^\s*ALTER TABLE/im.test(sql)) continue;
    // Ne garder que les instructions CREATE TABLE / CREATE INDEX (idempotentes grâce à IF NOT EXISTS).
    // Certains blocs mélangent CREATE TABLE + INSERT OR IGNORE de seed — ces INSERT ne sont
    // pas rejouables sans risque ici (rôle de seedPg()), donc on les exclut explicitement.
    /* Les commentaires sont retirés AVANT le découpage, et non après.

       Cause racine du 2026-07-25 : un commentaire de db.js contenait un point-virgule
       (« ...voir PEUT_INITIER) ; disponible aussi pour tout compte... »). Le découpage le
       coupait en deux, et le morceau suivant commençait par « disponible aussi... » au lieu
       de CREATE TABLE. Le filtre l'écartait, et demandes_contact n'a JAMAIS été soumise à
       PostgreSQL — pendant que ses index, eux, partaient bien et échouaient. Table absente
       en production pendant des semaines, sans le moindre signal.

       Une ponctuation dans une phrase en français ne doit pas pouvoir supprimer une table. */
    const sansCommentaires = sql.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/--[^\n]*/g, ' ');
    const statements = sansCommentaires.split(';').map(s => s.trim()).filter(Boolean);
    // On ignore les commentaires SQL (-- ... et /* ... */) en tête de bloc avant de tester le préfixe
    // CREATE, sinon un commentaire juste avant CREATE TABLE fait échouer le filtre (table jamais créée
    // sur Postgres). Bug réel observé sur abonnements_collectivite (commentaire /* */ non filtré).
    const stripLeadingComments = s => s.replace(/^(\s*(--[^\n]*\n|\/\*[\s\S]*?\*\/))+/g, '').trim();
    /* Exclut aussi les CREATE TABLE ciblant un nom en "_new" (2026-09-18, bug trouvé par
       exécution réelle : "relation offres_new/cagnotte_contributions_new/initiative_membres_new/
       adhesion_membres_new already exists" sur "🔧 Réparer la base" en production) — ce suffixe
       n'est utilisé dans tout ce fichier QUE comme table de travail éphémère d'un rebuild SQLite
       (CHECK trop restrictif, colonne à rendre nullable...), toujours recréée puis renommée dans
       la MÊME transaction JS, jamais dans le flux réel exécuté sur Postgres (ce flux ne se
       déclenche que via une lecture de sqlite_master, absente sur Postgres). Les rejouer ici,
       hors contexte, créait au mieux une table permanente et inutile, au pire une erreur
       "already exists" dès le second clic — voir aussi le commentaire devant
       migrateOffresSuspendueEtContact() dans server/db.js. */
    const createOnly = statements
      .filter(s => /^CREATE (TABLE|INDEX|UNIQUE INDEX)/i.test(stripLeadingComments(s)))
      .filter(s => !/^CREATE TABLE\s+(?:IF NOT EXISTS\s+)?[a-zA-Z0-9_]*_new\b/i.test(stripLeadingComments(s)));
    if (!createOnly.length) continue;
    for (const stmt of createOnly) {
      try {
        /* pool.query et NON pg.exec() : exec() intercepte toute erreur et se contente de
           l'ecrire en console (db-pg.js). Le try/catch ci-dessous ne voyait donc jamais
           rien, et le rapport annoncait « rien a reparer » alors que demandes_contact
           n'avait jamais ete creee. C'est ce silence qui a masque la panne des semaines. */
        await pool.query(pg.toPg(stmt));
      } catch (e) {
        /* Une table qui ne se crée pas est une panne SILENCIEUSE : la route qui l'utilise
           renvoie 500 à chaque appel, sans que rien ne le signale. Cas réel du 2026-07-25 —
           demandes_contact absente en production, découvert par un utilisateur en cliquant
           sur « Écrire ». La console Vercel ne se consulte pas ; le journal d'erreurs si.
           On y écrit donc l'objet fautif ET le message PostgreSQL exact. */
        const objet = (stmt.match(/CREATE (?:TABLE|INDEX|UNIQUE INDEX)(?: IF NOT EXISTS)? ([a-zA-Z0-9_]+)/i) || [])[1] || '(inconnu)';
        echecs.push({ objet, erreur: e.message });
        console.error(`[pg-init] createMissingTables — échec sur ${objet}:`, e.message);
        try {
          /* pool.query et non pg.exec() : exec() n'accepte pas de paramètres et découpe
             sur « ; » — un message PostgreSQL en contenant un casserait l'insertion. */
          await pool.query(
            "INSERT INTO error_logs (message, stack, context, url, method) VALUES ($1,$2,$3,$4,$5)",
            [`Création impossible : ${objet} — ${e.message}`, stmt.slice(0, 2000), 'pg-init/createMissingTables', null, null]
          );
        } catch (_) { /* si error_logs elle-même manque, la console reste le dernier recours */ }
      }
    }
  }
  return echecs;
}

/* Réparation du schéma à la demande, déclenchée depuis le tableau de bord administrateur.

   Pourquoi une route dédiée alors que pgInit() fait déjà ce travail au démarrage :
   pgInit() n'agit que sur l'instance qui décroche le verrou consultatif, et ses échecs
   partent dans une console Vercel que personne ne consulte. Résultat observé le
   2026-07-25 : une table absente pendant des semaines, sa route en 500 permanent,
   aucun signal. Ici l'exécution est immédiate, sur l'instance qui répond, et le
   message PostgreSQL exact revient dans la réponse HTTP — le diagnostic et la
   réparation dans le même geste, plutôt qu'une hypothèse suivie d'un déploiement. */
/* Colonnes déclarées dans les CREATE TABLE de db.js, table par table.

   Angle mort majeur : `CREATE TABLE IF NOT EXISTS` ne modifie JAMAIS une table existante.
   Une colonne ajoutée à un CREATE TABLE après le premier déploiement n'atteint donc
   jamais la production, et rien ne le signale — la table existe, schema-check la voit,
   le bouton Réparer n'a rien à créer, et pourtant chaque requête qui touche la nouvelle
   colonne renvoie 500. C'est le cas de demandes_contact, constaté le 2026-07-25 :
   demandes_contact_config (même bloc) répondait 200 pendant que demandes_contact
   échouait systématiquement.

   COLONNES_MIGRATION couvrait ce besoin, mais uniquement pour les colonnes qu'on pense
   à y recopier à la main. Ici on lit la source de vérité : la définition elle-même. */
function colonnesDeclareesParTable() {
  /* Commentaires retirés d'abord : sans cela l'expression débordait de la table et avalait
     du code JavaScript, produisant des « colonnes » fantômes (event_codes_promo.vide,
     wallet_transactions.sinon — « vide » et « sinon » venant de phrases en français).
     Elles échouaient ensuite bruyamment dans le rapport de réparation. */
  const dbSrc = fs.readFileSync(path.join(__dirname, 'db.js'), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/--[^\n]*/g, ' ');
  const parTable = {};
  const reTable = /CREATE TABLE IF NOT EXISTS\s+([a-zA-Z0-9_]+)\s*\(([\s\S]*?)\n\s*\)\s*;/g;
  let m;
  while ((m = reTable.exec(dbSrc)) !== null) {
    const table = m[1];
    const corps = m[2];
    const colonnes = [];
    let profondeur = 0, courante = '';
    for (const c of corps) {
      if (c === '(') profondeur++;
      else if (c === ')') profondeur--;
      if (c === ',' && profondeur === 0) { colonnes.push(courante); courante = ''; }
      else courante += c;
    }
    colonnes.push(courante);
    parTable[table] = colonnes
      .map(l => l.replace(/--[^\n]*/g, '').trim())
      .filter(Boolean)
      // On ignore les contraintes de table : ce ne sont pas des colonnes.
      .filter(l => !/^(PRIMARY KEY|FOREIGN KEY|UNIQUE|CHECK|CONSTRAINT)\b/i.test(l))
      .map(l => {
        const nom = (l.match(/^([a-zA-Z0-9_]+)/) || [])[1];
        return nom ? { nom, definition: l.slice(nom.length).trim() } : null;
      })
      .filter(Boolean);
  }

  /* Colonnes ajoutées via le tableau `MIGRATIONS` de db.js (pattern `["table", "colonne
     DEFINITION"]`, appliqué localement via une boucle ALTER TABLE ADD COLUMN) -- jusqu'ici
     invisibles ici, donc invisibles à ajouterColonnesManquantes()/reparerSchema() et au bouton
     admin "Réparer le schéma", qui reposent tous deux sur cette fonction. Seul le mirroir manuel
     COLONNES_MIGRATION (plus bas dans ce fichier) les couvrait, et seulement pour les entrées
     qu'on pensait à y recopier à la main -- oubli constaté le 2026-08-31 (business_plans.
     photo_principale_url/devise_config absentes en production malgré un déploiement réussi,
     corrigées manuellement en urgence). Ajoutées ici pour que TOUTE colonne MIGRATIONS future
     soit détectée automatiquement, sans dépendre d'une recopie manuelle. Ne remplace pas
     COLONNES_MIGRATION (laissé intact, toujours utilisé par migratePg()) -- purement additif. */
  const migBloc = dbSrc.match(/const MIGRATIONS\s*=\s*\[([\s\S]*?)\n\];/);
  if (migBloc) {
    const reEntry = /\[\s*"([a-zA-Z0-9_]+)"\s*,\s*"([^"]+)"\s*\]/g;
    let e;
    while ((e = reEntry.exec(migBloc[1])) !== null) {
      const [, table, definition] = e;
      const nom = (definition.match(/^([a-zA-Z0-9_]+)/) || [])[1];
      if (!nom) continue;
      if (!parTable[table]) parTable[table] = [];
      if (parTable[table].some(c => c.nom.toLowerCase() === nom.toLowerCase())) continue; // déjà dans le CREATE TABLE
      parTable[table].push({ nom, definition: definition.slice(nom.length).trim() });
    }
  }

  return parTable;
}

/* Ajoute les colonnes déclarées mais absentes des tables déjà existantes. */
async function ajouterColonnesManquantes(pool) {
  const ajoutees = [], echecs = [];
  const declarees = colonnesDeclareesParTable();
  const { rows: tablesReelles } = await pool.query(
    "SELECT table_name FROM information_schema.tables WHERE table_schema='public'"
  );
  const existe = new Set(tablesReelles.map(r => r.table_name));

  for (const [table, colonnes] of Object.entries(declarees)) {
    if (!existe.has(table)) continue;   // absente : c'est createMissingTables qui s'en charge
    const { rows } = await pool.query(
      "SELECT column_name FROM information_schema.columns WHERE table_schema='public' AND table_name=$1", [table]
    );
    const presentes = new Set(rows.map(r => r.column_name.toLowerCase()));
    for (const c of colonnes) {
      if (presentes.has(c.nom.toLowerCase())) continue;
      /* La définition passe par le même traducteur SQLite→Postgres que le reste du schéma,
         sinon des types comme INTEGER PRIMARY KEY AUTOINCREMENT arriveraient tels quels. */
      const def = pg.toPg(`X ${c.definition}`).replace(/^X\s*/, '').replace(/\bREFERENCES\b[\s\S]*$/i, '').trim();
      try {
        /* pool.query et non pg.exec(), pour la meme raison : exec() avale les erreurs. */
        await pool.query(`ALTER TABLE ${table} ADD COLUMN IF NOT EXISTS ${c.nom} ${def}`);
        ajoutees.push(`${table}.${c.nom}`);
      } catch (e) {
        echecs.push({ objet: `${table}.${c.nom}`, erreur: e.message });
      }
    }
  }
  return { ajoutees, echecs };
}

async function listerTables(pool) {
  const { rows } = await pool.query(
    "SELECT table_name FROM information_schema.tables WHERE table_schema='public' ORDER BY table_name"
  );
  return rows.map(r => r.table_name);
}

async function reparerSchema() {
  const { pool } = pg;
  const avant  = await listerTables(pool);
  const echecs = await createMissingTables(pool);
  let migration = 'ok';
  try { await migratePg(pool); } catch (e) { migration = e.message; }
  /* Après les tables, les colonnes : une table créée avant l'ajout d'une colonne à sa
     définition ne l'obtient jamais autrement (CREATE TABLE IF NOT EXISTS ne modifie rien). */
  let colonnes = { ajoutees: [], echecs: [] };
  try { colonnes = await ajouterColonnesManquantes(pool); }
  catch (e) { colonnes.echecs.push({ objet: '(analyse des colonnes)', erreur: e.message }); }
  const apres = await listerTables(pool);

  /* Contrôle de lecture réelle. Compter les tables ne suffit pas : le 2026-07-25, le rapport
     annonçait « 294 sur 294, rien à réparer » pendant que toute requête sur demandes_contact
     renvoyait 500. Une table peut exister et rester illisible (colonne absente, type
     incompatible). On interroge donc chacune pour de bon, et on remonte le message PostgreSQL
     tel quel — c'est lui qu'on cherche depuis le début, et rien ne le remplace. */
  const declarees = Object.keys(colonnesDeclareesParTable());
  const presentes = new Set(apres);
  const tables_absentes = declarees.filter(t => !presentes.has(t));
  const tables_illisibles = [];
  for (const t of declarees) {
    if (!presentes.has(t)) continue;
    try { await pool.query(`SELECT * FROM ${t} LIMIT 1`); }
    catch (e) { tables_illisibles.push({ table: t, erreur: e.message }); }
  }

  return {
    tables_avant: avant.length,
    tables_apres: apres.length,
    tables_creees: apres.filter(t => !avant.includes(t)),
    colonnes_ajoutees: colonnes.ajoutees,
    tables_absentes,
    tables_illisibles,
    echecs: [...echecs, ...colonnes.echecs],
    migration,
  };
}

/* Verrou consultatif Postgres — évite que plusieurs cold starts Vercel concurrents
   (plusieurs instances serverless démarrant en même temps juste après un déploiement)
   ne lancent leurs CREATE TABLE / ALTER TABLE en parallèle sur la même base Neon.
   Cause identifiée des erreurs 500 transitoires observées juste après déploiement
   (ex: 2026-07-02 sur /api/evenements, /api/users/:id/trust-score — stables au réessai).

   IMPORTANT — verrou NON BLOQUANT (pg_try_advisory_lock, pas pg_advisory_lock) :
   incident du 2026-07-03 — une instance Vercel figée en plein milieu de sa migration
   (sans jamais libérer le verrou bloquant) a mis TOUT le site hors service pendant
   plusieurs minutes : chaque nouvelle requête/instance attendait ce verrou indéfiniment.
   Avec un verrou non bloquant, une seule instance fait la migration ; toutes les
   autres démarrent immédiatement sans jamais attendre (le schéma est quasi toujours
   déjà à jour — ce n'est qu'à la toute première seconde après un déploiement modifiant
   le schéma que ça a un intérêt, et même alors une requête concurrente sert simplement
   avec l'ancien schéma le temps que l'instance qui a le verrou termine, au lieu de
   bloquer). Le statement_timeout ajouté dans db-pg.js reste un filet de sécurité
   supplémentaire si jamais la migration elle-même se grippe. */
const PG_INIT_LOCK_KEY = 84210001;

/* Empreinte du schéma attendu — pour ne pas rejouer 877 requêtes à chaque réveil du site.

   Mesuré le 2026-07-25 : 290 CREATE TABLE/INDEX + 587 ALTER TABLE ADD COLUMN étaient
   soumis à CHAQUE démarrage à froid, sur un pool de 5 connexions. Vercel éteint le site
   quand personne ne l'utilise et le rallume au premier visiteur, donc des dizaines de fois
   par jour. D'où les « timeout exceeded when trying to connect » et « Query read timeout »
   qui subsistaient après la correction du bloc Chatbot.

   Or le schéma ne change qu'aux déploiements qui le modifient. On enregistre donc une
   empreinte de sa définition : tant qu'elle est identique, il n'y a rien à rejouer. Un
   déploiement touchant db.js ou la liste des colonnes change l'empreinte et relance les
   migrations une fois — puis plus rien jusqu'au suivant. */
function empreinteSchema() {
  const dbSrc = fs.readFileSync(path.join(__dirname, 'db.js'), 'utf8');
  return crypto.createHash('sha1')
    .update(dbSrc)
    .update(JSON.stringify(COLONNES_MIGRATION))
    .digest('hex');
}

const CLE_EMPREINTE = 'schema_empreinte';

async function empreinteEnregistree(client) {
  try {
    const { rows } = await client.query('SELECT valeur FROM parametres_plateforme WHERE cle=$1', [CLE_EMPREINTE]);
    return rows[0] ? rows[0].valeur : null;
  } catch (e) { return null; }   // table pas encore créée : premier démarrage
}

async function enregistrerEmpreinte(client, empreinte) {
  try {
    await client.query(
      `INSERT INTO parametres_plateforme (cle, valeur, type, description) VALUES ($1,$2,'texte',$3)
       ON CONFLICT (cle) DO UPDATE SET valeur = EXCLUDED.valeur`,
      [CLE_EMPREINTE, empreinte, "Empreinte du schéma appliqué — évite de rejouer les migrations à chaque démarrage à froid"]
    );
  } catch (e) { console.error('[pg-init] empreinte non enregistrée :', e.message); }
}

/* Migration ponctuelle : remplacer l'ANCIENNE table demandes_contact par la nouvelle.

   L'ancienne portait motif/urgence/expires_at, dont motif NOT NULL — le module « Établir
   contact » n'en enregistre aucun, ses insertions échoueraient donc. Or CREATE TABLE
   IF NOT EXISTS ne modifie jamais une table existante : sans cette étape, la nouvelle
   définition ne serait jamais appliquée et la panne serait silencieuse.

   On reconnaît l'ancienne forme à sa colonne « motif », absente de la nouvelle. La
   suppression du contenu a été explicitement demandée le 2026-07-25 ; ces demandes
   n'avaient de toute façon plus de module pour les traiter. */
async function remplacerAncienneTableDemandesContact(client) {
  try {
    const { rows } = await client.query(
      "SELECT column_name FROM information_schema.columns WHERE table_schema='public' AND table_name='demandes_contact' AND column_name='motif'"
    );
    if (!rows.length) return;                       // absente, ou déjà à la nouvelle forme
    await client.query('DROP TABLE IF EXISTS demandes_contact CASCADE');
    console.log('[pg-init] ancienne table demandes_contact remplacée (module Établir contact).');
  } catch (e) {
    console.error('[pg-init] remplacement de demandes_contact impossible :', e.message);
  }
}

async function pgInit() {
  if (_initialized) return;

  const { pool } = pg;
  const client = await pool.connect();
  try {
    const { rows: lockRows } = await client.query('SELECT pg_try_advisory_lock($1) AS got', [PG_INIT_LOCK_KEY]);
    if (!lockRows[0].got) {
      // Une autre instance migre déjà — ne jamais attendre, servir la requête tout de suite.
      // _initialized reste false : cette instance retentera au prochain cold start éventuel,
      // mais initPromise (api/index.js) est déjà résolue donc cette requête n'est pas bloquée.
      console.log('[pg-init] Verrou déjà pris par une autre instance — migration ignorée pour ce démarrage.');
      return;
    }
    try {
      /* Schéma inchangé depuis le dernier passage réussi : rien à rejouer. Une lecture
         au lieu de 877 écritures — c'est ce qui saturait le pool à chaque réveil du site. */
      const empreinte = empreinteSchema();
      if (await empreinteEnregistree(client) === empreinte) {
        _initialized = true;
        return;
      }

      await remplacerAncienneTableDemandesContact(client);

      // Vérifie si les tables existent déjà
      const { rows } = await client.query(
        "SELECT COUNT(*)::int AS cnt FROM information_schema.tables WHERE table_schema = 'public'"
      );
      let echecs;
      if (rows[0].cnt > 3) {
        /* Schéma déjà en place — créer les tables manquantes (nouvelles depuis le dernier
           déploiement) + migrations de colonnes + corriger les comptes démo */
        echecs = await createMissingTables(pool);
        await migratePg(pool);
        await seedPg(pool);
      } else {
        console.log('[pg-init] Création du schéma Postgres...');
        echecs = await createMissingTables(pool);

        console.log('[pg-init] Schéma créé. Migrations + seeding...');
        await migratePg(pool);
        await seedPg(pool);
        console.log('[pg-init] ✅ Base de données Postgres prête.');
      }

      /* Empreinte enregistrée UNIQUEMENT si tout est passé. Sinon on rejoue au prochain
         démarrage : une création ratée ne doit jamais être figée comme « déjà faite »,
         c'est exactement ce qui a rendu demandes_contact absente pendant des semaines. */
      if (!echecs || echecs.length === 0) await enregistrerEmpreinte(client, empreinte);
      else console.error(`[pg-init] ${echecs.length} échec(s) — empreinte non enregistrée, migrations rejouées au prochain démarrage.`);
    } finally {
      await client.query('SELECT pg_advisory_unlock($1)', [PG_INIT_LOCK_KEY]);
    }
    _initialized = true;
  } finally {
    client.release();
  }
}

/* Migrations de colonnes ajoutées via ALTER TABLE dans db.js
   (jamais exécutées en Postgres car pg-init ignore les ALTER).
   Idempotent grâce à ADD COLUMN IF NOT EXISTS. */
/* Liste unique des colonnes attendues — partagee entre la migration et le controle
   post-deploiement, pour qu'elles ne puissent jamais diverger. */
const COLONNES_MIGRATION = [
    /* Module "Équipe" de la vitrine (2026-09-10) — miroir exact de l'ALTER db.js, voir le
       commentaire équivalent là-bas. */
    ['initiatives', 'vitrine_equipe_json', "TEXT DEFAULT '[]'"],
    /* Historique fiche d'inscription — rattachement événement (2026-09-09) — miroir exact de
       l'ALTER db.js, voir le commentaire équivalent là-bas. */
    ['insc_historique', 'evenement_id', 'INTEGER'],
    /* Adresse exacte / GPS événement (2026-09-09) — miroir exact de l'ALTER db.js. */
    ['evenements', 'lieu_gps', 'TEXT'],
    /* E-mail de bienvenue "Sceau" (Initiative/Utilisateur, 2026-09-07) — miroir exact de
       l'ALTER db.js, voir le commentaire équivalent là-bas. */
    ['users', 'bienvenue_envoyee_at', 'TEXT'],
    /* Pont Billetterie → Mobiliser la diaspora (2026-09-07) — miroir exact de l'ALTER db.js,
       voir le commentaire équivalent là-bas. */
    ['evenements', 'source_events_id', 'INTEGER'],
    /* Filtre "Gratuit / payant" de la page Événements (2026-09-07) — prix le plus bas des
       billets de l'événement source, NULL/0 = gratuit. Miroir exact de l'ALTER db.js. */
    ['evenements', 'prix_min', 'REAL'],
    // Chaîne WhatsApp affichée sur la page publique (2026-09-07) — miroir exact de l'ALTER db.js.
    ['evenements', 'whatsapp_lien', 'TEXT'],
    /* Module d'affiliation Initiative → Utilisateur (2026-07-27) — miroir de l'ALTER db.js. */
    ['initiative_membres', 'message', 'TEXT'],
    /* Rencontres Diaspo'Actif — miroir de l'ALTER ajouté dans db.js. Sans cette ligne,
       la colonne n'existerait qu'en local et toute non-validation ferait échouer la
       route en production. */
    ['rencontres_diaspoactif', 'date_reouverture', 'TEXT'],
    ['rencontres_diaspoactif', 'pieces_json', "TEXT DEFAULT '[]'"],

    // Billetterie V1 — early-bird + attributs enrichis par type de billet
    ['ticket_types', 'avantages', 'TEXT'],
    ['ticket_types', 'devise', "TEXT DEFAULT 'EUR'"],
    ['ticket_types', 'max_par_acheteur', 'INTEGER'],
    ['ticket_types', 'date_vente_debut', 'TEXT'],
    ['ticket_types', 'date_vente_fin', 'TEXT'],
    ['ticket_types', 'couleur', "TEXT DEFAULT '#2563EB'"],
    ['ticket_types', 'prix_early_bird', 'REAL'],
    ['ticket_types', 'early_bird_fin', 'TEXT'],
    // Billetterie V1 — commandes multi-billets, nominatif, code promo appliqué, validation manuelle
    ['tickets', 'commande_id', 'TEXT'],
    ['tickets', 'titulaire_nom', 'TEXT'],
    ['tickets', 'titulaire_prenom', 'TEXT'],
    ['tickets', 'code_promo_id', 'INTEGER'],
    ['tickets', 'montant_reduction', 'REAL DEFAULT 0'],
    ['tickets', 'validation_manuelle_statut', 'TEXT'],
    // Billetterie V1 — lignes de compensation remboursement (sens='debit'), historique existant reste 'credit'
    ['wallet_transactions', 'sens', "TEXT DEFAULT 'credit'"],
    // users
    ['users', 'da_id', 'TEXT'],
    ['users', 'ds_id', 'TEXT'],
    // « Continuer avec Google » — identifiant Google stable (claim `sub`). Troisième des trois
    // endroits de CLAUDE.md §5.1 : sans cette ligne, la colonne existerait en SQLite (local) et
    // PAS en production, et le bug ne se reproduirait jamais sur le poste de développement.
    ['users', 'google_sub', 'TEXT'],
    ['users', 'disponibilites', 'TEXT'],
    ['users', 'reseaux_sociaux', 'TEXT'],
    ['users', 'email_verifie', 'INTEGER DEFAULT 0'],
    ['users', 'email_verif_token', 'TEXT'],
    ['users', 'email_verif_expires', 'BIGINT'],
    ['users', 'stripe_customer_id', 'TEXT'],
    ['users', 'programmation_json', "TEXT DEFAULT '{}'"],
    // events (billetterie) — colonnes ajoutées en prévision, non utilisées par le moteur de priorité (voir evenements ci-dessous)
    ['events', 'langue', "TEXT DEFAULT 'francais'"],
    ['events', 'mode_participation', "TEXT DEFAULT 'presentiel'"],
    ['events', 'region', 'TEXT'],
    ['events', 'departement', 'TEXT'],
    ['events', 'communaute', 'TEXT'],
    /* Chaîne WhatsApp (2026-09-07) — présente dans MIGRATIONS (db.js) mais oubliée ici,
       même défaut que les 5 colonnes juste au-dessus : corrigé avant que ça casse en
       production (voir aussi le filet ensureEventGeoColumns() dans index.js). */
    ['events', 'whatsapp_lien', 'TEXT'],
    // Pays cible / origine diaspora visée (2026-09-07) — miroir exact de l'ALTER db.js.
    ['events', 'origine1', 'TEXT'],
    ['events', 'origine2', 'TEXT'],
    ['evenements', 'origine2', 'TEXT'],
    // Prototype de carte de membre d'une formule d'adhésion (2026-10-08) — miroir de db.js.
    ['adhesion_formules', 'carte_proto_json', 'TEXT'],
    // Promotion J-7 d'un événement (2026-10-05) — miroir exact des ALTER db.js.
    ['evenements', 'promo_lancee_at', 'TEXT'],
    ['evenements', 'promo_nb_cibles', 'INTEGER'],
    ['evenements', 'promo_post_id', 'INTEGER'],
    ['fil_posts', 'promo_evenement_id', 'INTEGER'],
    // Compte-rendu d'événement (2026-10-05) — miroir exact des ALTER db.js.
    ['evenements', 'cr_relance_at', 'TEXT'],
    // Annonces officielles (2026-10-05) — miroir exact de l'ALTER db.js.
    ['fil_posts', 'annonce_officielle_id', 'INTEGER'],
    ['fil_posts', 'compte_rendu_evenement_id', 'INTEGER'],
    ['fil_posts', 'tuto_video_id', 'INTEGER'],
    ['insc_fiches', 'programme_texte', 'TEXT'],
    ['insc_fiches', 'programme_fichier_url', 'TEXT'],
    ['insc_fiches', 'programme_fichier_nom', 'TEXT'],
    // Formulaire « Bouton d'action » (2026-10-07) — miroir exact des ALTER db.js.
    ['insc_fiches', 'est_bouton_action', 'INTEGER DEFAULT 0'],
    ['insc_fiches', 'action_bouton_titre', 'TEXT'],
    ['insc_fiches', 'action_evenement_titre', 'TEXT'],
    // Places restantes visibles des inscrits (2026-10-31) — miroir exact de l'ALTER db.js.
    ['insc_fiches', 'afficher_places', 'INTEGER DEFAULT 0'],
    // Prolongation d'une fiche d'inscription (2026-10-31) — miroir exact de l'ALTER db.js.
    ['insc_fiches', 'prolongee_jusquau', 'TEXT'],
    // Compte-rendu : logo organisateur, partenaires, personnes mises en lumière (2026-10-06) — miroir des ALTER db.js.
    ['evenement_comptes_rendus', 'logo_url', 'TEXT'],
    ['evenement_comptes_rendus', 'partenaires_json', "TEXT DEFAULT '[]'"],
    ['evenement_comptes_rendus', 'profils_json', "TEXT DEFAULT '[]'"],
    // Masqué au public PAR DÉFAUT (2026-11-02) — miroir exact de l'ALTER db.js.
    ['events', 'masquer_inscrits', 'INTEGER DEFAULT 1'],
    ['evenements', 'masquer_inscrits', 'INTEGER DEFAULT 1'],
    // Exclure un événement public de la page boutique de son organisateur (2026-10-01, demande
    // explicite) — déjà auto-réparé au runtime par POST /api/evenements, ajouté ici aussi.
    ['evenements', 'masquer_boutique', 'INTEGER DEFAULT 0'],
    // evenements (module Programmation — moteur de priorité, table réellement utilisée par evenements.html)
    ['evenements', 'langue', "TEXT DEFAULT 'francais'"],
    ['evenements', 'mode_participation', "TEXT DEFAULT 'presentiel'"],
    ['evenements', 'region', 'TEXT'],
    ['evenements', 'departement', 'TEXT'],
    // Mon Agenda — intégration Google Calendar
    ['users', 'google_calendar_access_token', 'TEXT'],
    ['users', 'google_calendar_refresh_token', 'TEXT'],
    ['users', 'google_calendar_token_expiry', 'TEXT'],
    ['users', 'google_calendar_sync_mode', "TEXT DEFAULT 'desactive'"],
    ['users', 'google_calendar_connected_email', 'TEXT'],
    ['users', 'google_calendar_last_sync', 'TEXT'],
    ['agenda_events', 'google_event_id', 'TEXT'],
    // Ciblage d'audience des publicités (zone géographique + listes Réseau Pro)
    ['publicites', 'cible_zones', "TEXT DEFAULT '[]'"],
    ['publicites', 'cible_ville', 'TEXT'],
    ['publicites', 'cible_departement', 'TEXT'],
    ['publicites', 'cible_region', 'TEXT'],
    ['publicites', 'cible_listes', "TEXT DEFAULT '[]'"],
    // initiatives
    ['initiatives', 'da_id', 'TEXT'],
    ['initiatives', 'vitrine_active', 'INTEGER DEFAULT 0'],
    ['initiatives', 'vitrine_banniere_url', 'TEXT'],
    ['initiatives', 'vitrine_horaires', 'TEXT'],
    ['initiatives', 'vitrine_services', 'TEXT'],
    ['initiatives', 'boutique_nom', 'TEXT'],
    ['initiatives', 'boutique_description', 'TEXT'],
    // vitrine v2 : statuts + messagerie contextuelle
    ['produits_vitrine', 'statut', "TEXT DEFAULT 'disponible'"],
    ['produits_vitrine', 'date_retour', 'TEXT'],
    ['produits_vitrine', 'reference', 'TEXT'],
    ['produits_vitrine', 'mis_en_avant', 'INTEGER DEFAULT 0'],
    ['messages', 'produit_id', 'INTEGER'],
    ['messages', 'edited', 'INTEGER DEFAULT 0'],
    ['messages', 'edited_at', 'TEXT'],
    ['messages', 'deleted', 'INTEGER DEFAULT 0'],
    ['messages', 'deleted_at', 'TEXT'],
    ['conversations', 'contexte', 'TEXT'],
    // vitrine v3 : publications promotionnelles
    ['initiatives', 'vitrine_pub_onglet', "TEXT DEFAULT 'À la une'"],
    ['commandes_vitrine', 'publication_id', 'INTEGER'],
    ['vitrine_publications', 'media_bg', 'TEXT'],
    // fil_posts
    ['fil_posts', 'media_url', 'TEXT'],
    ['fil_posts', 'media_type', 'TEXT'],
    ['fil_posts', 'article_titre', 'TEXT'],
    ['fil_posts', 'article_contenu', 'TEXT'],
    ['fil_posts', 'video_duree', 'INTEGER'],
    ['fil_posts', 'repost_commentaire', 'TEXT'],
    ['fil_posts', 'visibilite', "TEXT DEFAULT 'public'"],
    ['fil_posts', 'medias', 'TEXT'],
    ['fil_posts', 'hashtags', 'TEXT'],
    ['fil_posts', 'statut', 'TEXT'],
    ['fil_posts', 'programmed_at', 'TEXT'],
    ['fil_posts', 'localisation_pays', 'TEXT'],
    ['fil_posts', 'localisation_ville', 'TEXT'],
    ['fil_posts', 'vues', 'INTEGER DEFAULT 0'],
    // conversations
    ['conversations', 'type', 'TEXT'],
    ['conversations', 'nom', 'TEXT'],
    ['conversations', 'avatar', 'TEXT'],
    ['conversations', 'created_by', 'INTEGER'],
    // messages
    ['messages', 'parent_message_id', 'INTEGER'],
    ['messages', 'est_epingle', 'INTEGER DEFAULT 0'],
    // user_accreditations
    ['user_accreditations', 'feature_slug', 'TEXT'],
    // Trust & Réactivité (manquait depuis le chantier précédent — révélé par /api/identity/status)
    ['users', 'identite_verifiee', 'INTEGER DEFAULT 0'],
    ['users', 'documents_verifies', 'INTEGER DEFAULT 0'],
    ['users', 'diplomes_verifies', 'INTEGER DEFAULT 0'],
    ['users', 'entreprise_verifiee', 'INTEGER DEFAULT 0'],
    ['users', 'trust_score', 'REAL DEFAULT 0'],
    ['users', 'trust_computed_at', 'TEXT'],
    ['users', 'reactivity_stars', 'INTEGER DEFAULT 0'],
    ['users', 'avg_response_hours', 'REAL'],
    ['users', 'response_rate', 'REAL'],
    ['users', 'last_active', "TEXT DEFAULT to_char(NOW(),'YYYY-MM-DD HH24:MI:SS')"],
    ['users', 'signalements_confirmes', 'INTEGER DEFAULT 0'],
    ['users', 'is_verified', 'INTEGER DEFAULT 0'],
    ['users', 'is_official', 'INTEGER DEFAULT 0'],
    ['users', 'nb_connexions', 'INTEGER DEFAULT 0'],
    // Bannière "Installer l'app" (PWA) — 2026-08-18
    ['users', 'pwa_prompt_dismiss', 'INTEGER DEFAULT 0'],
    ['users', 'temoignage_statut', "TEXT DEFAULT 'non_demande'"],
    ['users', 'temoignage_derniere_demande', 'TEXT'],
    ['users', 'demo_vue', 'INTEGER DEFAULT 0'],
    // vérification d'identité (Stripe Identity)
    ['users', 'stripe_identity_session_id', 'TEXT'],
    ['users', 'identite_verifiee_le', 'TEXT'],
    ['users', 'identite_expire_le', 'TEXT'],
    ['users', 'identite_renouvellement_notifie', 'INTEGER DEFAULT 0'],
    ['users', 'identite_pays_document', 'TEXT'],
    ['users', 'identite_mismatch', 'INTEGER DEFAULT 0'],
    ['users', 'galerie_json', 'TEXT'],
    ['users', 'origine1', 'TEXT'],
    ['users', 'origine2', 'TEXT'],
    ['initiatives', 'organisation_verifiee', 'INTEGER DEFAULT 0'],
    ['initiatives', 'organisation_verifiee_le', 'TEXT'],
    ['initiatives', 'organisation_expire_le', 'TEXT'],
    ['initiatives', 'stripe_identity_session_id', 'TEXT'],
    // Refonte visuelle profil/vitrine : thème couleur de la boutique
    ['initiatives', 'vitrine_theme', "TEXT DEFAULT 'bordeaux'"],
    // Rubriques Vitrine complémentaires : téléchargements, partenaires, objectif, offre flash
    ['initiatives', 'vitrine_documents_json', 'TEXT'],
    ['initiatives', 'vitrine_partenaires_json', 'TEXT'],
    ['initiatives', 'vitrine_objectif_cible', 'INTEGER'],
    ['initiatives', 'vitrine_objectif_libelle', 'TEXT'],
    ['initiatives', 'vitrine_offre_flash_titre', 'TEXT'],
    ['initiatives', 'vitrine_offre_flash_fin', 'TEXT'],
    ['initiatives', 'vitrine_pourquoi_choisir', 'TEXT'],
    ['produits_vitrine', 'prix_promo', 'REAL'],
    // Vitrine "fiche professionnelle complète" : avis étendus, coordonnées, services, RDV
    ['vitrine_avis', 'titre', 'TEXT'],
    ['vitrine_avis', 'reponse_texte', 'TEXT'],
    ['vitrine_avis', 'reponse_date', 'TEXT'],
    ['initiatives', 'vitrine_services_categories_json', 'TEXT'],
    ['initiatives', 'vitrine_ville', 'TEXT'],
    ['initiatives', 'vitrine_region', 'TEXT'],
    ['initiatives', 'vitrine_pays', 'TEXT'],
    ['initiatives', 'vitrine_whatsapp', 'TEXT'],
    ['initiatives', 'vitrine_tel_pro', 'TEXT'],
    ['initiatives', 'vitrine_tel_visible', 'INTEGER DEFAULT 0'],
    ['initiatives', 'vitrine_email_pro', 'TEXT'],
    ['initiatives', 'vitrine_google_maps_url', 'TEXT'],
    ['initiatives', 'vitrine_rdv_active', 'INTEGER DEFAULT 0'],
    ['users', 'compte_masque', 'INTEGER DEFAULT 0'],
    ['produits_vitrine', 'catalogue_id', 'INTEGER'],
    // Sécurité renforcée du compte administrateur du site institutionnel
    ['vitrine_site_admins', 'reset_token', 'TEXT'],
    ['vitrine_site_admins', 'reset_expires', 'BIGINT'],
    ['vitrine_site_admins', 'twofa_code', 'TEXT'],
    ['vitrine_site_admins', 'twofa_expires', 'BIGINT'],
    // Régie publicitaire (nouveau module) — table "publicites" réutilisée depuis l'ancien module
    ['publicites', 'user_id', 'INTEGER'],
    ['publicites', 'media_type', "TEXT DEFAULT 'image'"],
    ['publicites', 'media_url', 'TEXT'],
    ['publicites', 'thumbnail_url', 'TEXT'],
    ['publicites', 'cta', "TEXT DEFAULT 'En savoir plus'"],
    ['publicites', 'duree_jours', 'INTEGER DEFAULT 7'],
    ['publicites', 'cible_langue', "TEXT DEFAULT '[]'"],
    ['publicites', 'cible_interet', "TEXT DEFAULT '[]'"],
    ['publicites', 'motif_rejet', 'TEXT'],
    ['publicites', 'nb_video_views', 'INTEGER DEFAULT 0'],
    ['publicites', 'nb_full_video_views', 'INTEGER DEFAULT 0'],
    ['publicites', 'charte_acceptee_le', 'TEXT'],
    // Synchronisation des réseaux sociaux — badge "Importé depuis X" sur les posts du fil
    ['fil_posts', 'source_import', 'TEXT'],
    // Titre des publications (HTML en ligne : gras/italique/souligné) ; titre_auto=1 = généré depuis le contenu
    ['fil_posts', 'titre', 'TEXT'],
    ['fil_posts', 'titre_auto', 'INTEGER DEFAULT 0'],
    // Texte seul de la publication (sans le titre) — contenu reste la version complète
    ['fil_posts', 'corps', 'TEXT'],
    // Texte enrichi (HTML nettoyé) ; corps/contenu restent le texte simple
    ['fil_posts', 'corps_html', 'TEXT'],
    // ─── Rattrapage massif : colonnes présentes dans db.js (SQLite) mais jamais migrées vers Postgres ───
    // Découvert le 2026-07-07 en investiguant une panne FUNCTION_INVOCATION_FAILED sur GET /api/events
    // (colonne events.publie_at absente en production). Ce tableau ne couvrait qu'une fraction des
    // colonnes ajoutées au fil du temps directement dans les CREATE TABLE de db.js (sans entrée ALTER
    // correspondante ici) — createMissingTables() ignore les CREATE TABLE si la table existe déjà.
    ['conversations', 'sujet', "TEXT"],
    ['messages', 'type', "TEXT DEFAULT 'text'"],
    ['messages', 'fichier_json', "TEXT"],
    ['messages', 'lu', "INTEGER DEFAULT 0"],
    ['users', 'wallet_balance', "REAL DEFAULT 0"],
    ['users', 'prenom', "TEXT"],
    ['users', 'date_naissance', "TEXT"],
    ['users', 'adresse', "TEXT"],
    ['users', 'code_postal', "TEXT"],
    ['users', 'telephone', "TEXT"],
    ['users', 'centres_interet', "TEXT DEFAULT '[]'"],
    ['users', 'situation_pro', "TEXT"],
    ['users', 'type_institution', "TEXT"],
    ['users', 'statut_verification', "TEXT DEFAULT 'auto'"],
    ['initiatives', 'site_web', "TEXT"],
    ['initiatives', 'reseaux_sociaux', "TEXT DEFAULT '{}'"],
    ['initiatives', 'galerie_json', "TEXT DEFAULT '[]'"],
    ['initiatives', 'mission', "TEXT"],
    ['initiatives', 'historique', "TEXT"],
    ['initiatives', 'abonnement_actif', "INTEGER DEFAULT 0"],
    ['initiatives', 'adresse', "TEXT"],
    ['initiatives', 'code_postal', "TEXT"],
    ['initiatives', 'objectifs', "TEXT"],
    ['initiatives', 'pays_intervention', "TEXT DEFAULT '[]'"],
    ['initiatives', 'logo_url', "TEXT"],
    ['initiatives', 'nom_responsable', "TEXT"],
    ['initiatives', 'prenom_responsable', "TEXT"],
    ['initiatives', 'fonction_responsable', "TEXT"],
    ['initiatives', 'email_responsable', "TEXT"],
    ['initiatives', 'tel_responsable', "TEXT"],
    ['users', 'photo_url', "TEXT"],
    ['users', 'bio', "TEXT"],
    ['users', 'banner_url', "TEXT"],
    ['users', 'titre_pro', "TEXT"],
    ['users', 'competences', "TEXT DEFAULT '[]'"],
    ['users', 'experiences', "TEXT DEFAULT '[]'"],
    ['users', 'theme_couleur', "TEXT DEFAULT 'ocean'"],
    ['users', 'privacy_json', "TEXT DEFAULT '{}'"],
    ['evenements', 'description', "TEXT"],
    ['evenements', 'places_max', "INTEGER"],
    ['evenements', 'image_url', "TEXT"],
    ['evenements', 'domaine', "TEXT"],
    ['evenements', 'type_evt', "TEXT DEFAULT 'evenement'"],
    ['evenements', 'pays', "TEXT"],
    ['evenements', 'ville', "TEXT"],
    ['evenements', 'origine', "TEXT"],
    ['evenements_participants', 'nom_complet', "TEXT"],
    ['evenements_participants', 'email', "TEXT"],
    ['evenements_participants', 'telephone', "TEXT"],
    ['evenements_participants', 'nb_personnes', "INTEGER DEFAULT 1"],
    ['evenements_participants', 'message', "TEXT"],
    // Miroir exact de l'ALTER db.js (2026-09-08) — QR code d'inscription pour "Mes Billets".
    ['evenements_participants', 'qr_token', "TEXT"],
    ['evenements', 'inscription_ouverte', "INTEGER DEFAULT 1"],
    ['evenements', 'lien_inscription', "TEXT"],
    ['evenements', 'heure_debut', "TEXT"],
    ['evenements', 'heure_fin', "TEXT"],
    ['evenements', 'date_fin', "TEXT"],
    ['evenements', 'lien_visio', "TEXT"],
    ['evenements', 'visibilite', "TEXT DEFAULT 'public'"],
    ['evenements', 'image_couverture', "TEXT"],
    ['evenements', 'galerie_photos', "TEXT DEFAULT '[]'"],
    ['evenements', 'pdf_url', "TEXT"],
    ['evenements', 'pdf_nom', "TEXT"],
    ['evenements', 'pdf_acces', "TEXT DEFAULT 'public'"],
    ['events', 'image_couverture', "TEXT"],
    ['events', 'galerie_photos', "TEXT DEFAULT '[]'"],
    ['events', 'pdf_url', "TEXT"],
    ['events', 'pdf_nom', "TEXT"],
    ['events', 'pdf_acces', "TEXT DEFAULT 'public'"],
    ['events', 'cible_type', "TEXT DEFAULT 'tous'"],
    ['events', 'cible_liste_ids', "TEXT DEFAULT '[]'"],
    ['events', 'fc_resume', "TEXT"],
    ['events', 'fc_objectifs', "TEXT"],
    ['events', 'fc_public', "TEXT"],
    ['events', 'fc_programme', "TEXT"],
    ['events', 'fc_partenaires', "TEXT"],
    ['events', 'fc_contact', "TEXT"],
    ['events', 'fc_notes', "TEXT"],
    ['events', 'fc_partenaires_ids', "TEXT DEFAULT '[]'"],
    ['events', 'programmed_at', "TEXT"],
    ['events', 'timezone', "TEXT DEFAULT 'Europe/Paris'"],
    ['events', 'inscription_mode', "TEXT DEFAULT 'libre'"],
    ['events', 'nb_places', "INTEGER"],
    ['events', 'liste_attente', "INTEGER DEFAULT 0"],
    ['events', 'rayon_publication', "TEXT DEFAULT 'international'"],
    ['events', 'vues_total', "INTEGER DEFAULT 0"],
    ['events', 'vues_uniques', "INTEGER DEFAULT 0"],
    ['events', 'nb_partages', "INTEGER DEFAULT 0"],
    ['events', 'nb_sauvegardes', "INTEGER DEFAULT 0"],
    ['events', 'publie_at', "TEXT"],
    ['events', 'duree_exposition_jours', "INTEGER DEFAULT 20"],
    ['events', 'qr_folder_notified_at', "TEXT"],
    ['events', 'qr_folder_purged_at', "TEXT"],
    ['agenda_events', 'source_type', "TEXT DEFAULT 'manuel'"],
    ['agenda_events', 'source_id', "INTEGER"],
    ['agenda_events', 'event_id', "INTEGER"],
    ['collaborations', 'titre', "TEXT"],
    ['collaborations', 'description', "TEXT"],
    ['collaborations', 'type_collab', "TEXT DEFAULT 'benevolat'"],
    ['collaborations', 'competences', "TEXT DEFAULT '[]'"],
    ['collaborations', 'deadline', "TEXT"],
    ['collaborations', 'initiative_id', "INTEGER"],
    ['fil_posts', 'mentions_json', "TEXT DEFAULT '[]'"],
    ['fil_posts', 'pub_type', "TEXT"],
    ['fil_posts', 'original_post_id', "INTEGER"],
    ['fil_reactions', 'created_at', "TEXT DEFAULT to_char(NOW(),'YYYY-MM-DD HH24:MI:SS')"],
    ['initiatives', 'nb_vues', "INTEGER DEFAULT 0"],
    ['offres_candidatures', 'cv_profile_id', "INTEGER"],
    ['offres_candidatures', 'lettre_id', "INTEGER"],
    ['offres_candidatures', 'statut_detail', "TEXT DEFAULT 'envoyee'"],
    ['offres_candidatures', 'vu_recruteur', "INTEGER DEFAULT 0"],
    ['offres_candidatures', 'notes_recruteur', "TEXT"],
    ['offres_candidatures', 'evaluation_json', "TEXT DEFAULT '{}'"],
    ['offres_candidatures', 'date_entretien', "TEXT"],
    ['offres_candidatures', 'lieu_entretien', "TEXT"],
    ['offres_candidatures', 'type_entretien', "TEXT DEFAULT 'presentiel'"],
    ['offres_candidatures', 'type_candidature', "TEXT DEFAULT 'offre'"],
    ['cv_profiles', 'versions_json', "TEXT DEFAULT '[]'"],
    ['initiatives', 'numero_immatriculation', "TEXT"],
    ['initiatives', 'pays_immatriculation', "TEXT"],
    ['initiatives', 'taille_structure', "TEXT"],
    ['initiatives', 'taille_entreprise', 'TEXT'],
    ['initiatives', 'finance_famille', 'TEXT'],
    ['initiatives', 'finance_type', 'TEXT'],
    ['initiatives', 'annee_creation', "INTEGER"],
    ['initiatives', 'services', "TEXT DEFAULT '[]'"],
    ['initiatives', 'langues', "TEXT DEFAULT '[]'"],
    ['initiatives', 'reseau_visible', "INTEGER DEFAULT 1"],
    ['initiatives', 'accepte_messages', "INTEGER DEFAULT 1"],
    ['event_checkins', 'device_info', "TEXT"],
    ['event_checkins', 'latitude', "REAL"],
    ['event_checkins', 'longitude', "REAL"],
    ['initiatives', 'signalements_confirmes', "INTEGER DEFAULT 0"],
    ['initiatives', 'commune', "TEXT"],
    ['initiatives', 'departement', "TEXT"],
    ['initiatives', 'comment_entendu', "TEXT"],
    ['initiatives', 'attentes', "TEXT"],
    ['initiatives', 'autorisation_temoignage', "INTEGER DEFAULT 0"],
    ['initiatives', 'nb_salaries', "INTEGER DEFAULT 0"],
    ['initiatives', 'linkedin', "TEXT"],
    ['initiatives', 'twitter', "TEXT"],
    ['initiatives', 'youtube', "TEXT"],
    ['initiatives', 'forme_autre', "TEXT"],
    ['initiatives', 'pays_origine', "TEXT"],
    ['partenaires_officiels', 'priorite', "INTEGER DEFAULT 0"],
    ['partenaires_officiels', 'mise_en_avant', "INTEGER DEFAULT 0"],
    ['partenaires_officiels', 'periode_debut', "TEXT"],
    ['partenaires_officiels', 'periode_fin', "TEXT"],
    ['partenaires_officiels', 'slogan', "TEXT"],
    ['partenaires_officiels', 'cles_matching', "TEXT DEFAULT '[]'"],
    ['users', 'type_organisme', "TEXT"],
    ['users', 'sigle_institution', "TEXT"],
    ['users', 'description_institution', "TEXT"],
    ['users', 'tel_secondaire', "TEXT"],
    ['users', 'email_officiel', "TEXT"],
    ['users', 'email_secondaire', "TEXT"],
    ['users', 'site_officiel', "TEXT"],
    ['users', 'facebook_officiel', "TEXT"],
    ['users', 'twitter_officiel', "TEXT"],
    ['users', 'linkedin_officiel', "TEXT"],
    ['users', 'youtube_officiel', "TEXT"],
    ['users', 'instagram_officiel', "TEXT"],
    ['users', 'tiktok_officiel', "TEXT"],
    ['users', 'whatsapp_officiel', "TEXT"],
    ['users', 'telegram_officiel', "TEXT"],
    ['users', 'nom_responsable_etatique', "TEXT"],
    ['users', 'prenom_responsable_etatique', "TEXT"],
    ['users', 'fonction_responsable_etatique', "TEXT"],
    ['users', 'date_prise_fonction', "TEXT"],
    ['users', 'date_fin_mandat', "TEXT"],
    ['users', 'photo_responsable', "TEXT"],
    ['users', 'email_responsable_etatique', "TEXT"],
    ['users', 'tel_responsable_etatique', "TEXT"],
    ['users', 'declaration_officielle', "INTEGER DEFAULT 0"],
    ['users', 'statut_etatique', "TEXT DEFAULT 'declare'"],
    ['users', 'domaine_utilisateur', "TEXT"],
    ['users', 'date_creation_institution', "TEXT"],
    ['users', 'devise_institution', "TEXT"],
    ['users', 'logo_url', "TEXT"],
    ['users', 'pays_origine_institution', "TEXT"],
    ['users', 'ministere_tutelle', "TEXT"],
    ['users', 'administration_rattachement', "TEXT"],
    ['users', 'region_origine', "TEXT"],
    ['users', 'pays_exercice', "TEXT"],
    ['users', 'region_exercice', "TEXT"],
    ['users', 'departement_exercice', "TEXT"],
    ['users', 'ville_exercice', "TEXT"],
    ['users', 'adresse_exercice', "TEXT"],
    ['users', 'code_postal_exercice', "TEXT"],
    ['users', 'coordonnees_gps', "TEXT"],
    ['users', 'horaires_ouverture', "TEXT"],
    ['users', 'site_local', "TEXT"],
    ['users', 'signature_responsable', "TEXT"],
    ['users', 'parent_institution_id', "INTEGER"],
    ['users', 'disponible_pour_travailler', "INTEGER DEFAULT 0"],
    ['recrutement_campagnes', 'titre_poste', "TEXT"],
    ['recrutement_campagnes', 'secteur_activite', "TEXT"],
    ['recrutement_campagnes', 'region', "TEXT"],
    ['recrutement_campagnes', 'departement', "TEXT"],
    ['recrutement_campagnes', 'teletravail', "TEXT DEFAULT 'non'"],
    ['recrutement_campagnes', 'niveau_etudes', "TEXT"],
    ['recrutement_campagnes', 'experience_annees', "TEXT"],
    ['recrutement_campagnes', 'competences', "TEXT DEFAULT '[]'"],
    ['recrutement_campagnes', 'langues', "TEXT DEFAULT '[]'"],
    ['recrutement_campagnes', 'certifications', "TEXT DEFAULT '[]'"],
    ['recrutement_campagnes', 'qualites', "TEXT DEFAULT '[]'"],
    ['recrutement_campagnes', 'date_debut', "TEXT"],
    ['recrutement_campagnes', 'duree_mission', "TEXT"],
    ['recrutement_campagnes', 'remuneration', "TEXT"],
    ['recrutement_campagnes', 'devise', "TEXT DEFAULT 'EUR'"],
    ['recrutement_campagnes', 'nb_postes', "INTEGER DEFAULT 1"],
    ['recrutement_campagnes', 'photos_json', "TEXT DEFAULT '[]'"],
    ['recrutement_campagnes', 'pdf_nom', "TEXT"],
    ['recrutement_campagnes', 'date_limite_candidature', "TEXT"],
    ['recrutement_campagnes', 'nb_commentaires', "INTEGER DEFAULT 0"],
    ['recrutement_campagnes', 'nb_favoris', "INTEGER DEFAULT 0"],
    ['recrutement_campagnes', 'nb_republications', "INTEGER DEFAULT 0"],
    ['recrutement_campagnes', 'fil_post_id', "INTEGER"],
    ['recrutement_candidatures', 'cv_snapshot', "TEXT"],
    ['recrutement_candidatures', 'lettre_snapshot', "TEXT"],
    ['recrutement_candidatures', 'documents_json', "TEXT DEFAULT '[]'"],
    ['sondages', 'rayon_publication', "TEXT DEFAULT 'national'"],
    ['sondages', 'nb_vues', "INTEGER DEFAULT 0"],
    ['sondages', 'nb_reactions', "INTEGER DEFAULT 0"],
    ['sondages', 'nb_commentaires', "INTEGER DEFAULT 0"],
    ['sondages', 'nb_republications', "INTEGER DEFAULT 0"],
    ['sondages', 'nb_favoris', "INTEGER DEFAULT 0"],
    ['sondages', 'photos_json', "TEXT DEFAULT '[]'"],
    ['sondages', 'pdf_nom', "TEXT"],
    ['sondages', 'video_url', "TEXT"],
    ['sondages', 'objectif', "TEXT"],
    ['sondages', 'categorie', "TEXT DEFAULT 'autre'"],
    ['sondages', 'ville', "TEXT"],
    ['sondages', 'pays', "TEXT"],
    ['sondages', 'region', "TEXT"],
    ['sondages', 'departement', "TEXT"],
    ['sondages', 'confidentialite', "TEXT DEFAULT 'anonyme'"],
    ['sondages', 'resultats_visibles', "TEXT DEFAULT 'apres_cloture'"],
    ['sondages', 'date_debut', "TEXT"],
    ['sondages', 'une_reponse_par_compte', "INTEGER DEFAULT 1"],
    ['sondages', 'modification_autorisee', "INTEGER DEFAULT 0"],
    ['sondages', 'fil_post_id', "INTEGER"],
    ['sondages', 'champs_repondant_json', "TEXT DEFAULT '[]'"],
    ['sondages', 'periodes_json', "TEXT DEFAULT '[]'"],
    ['sondages', 'diffusion_json', "TEXT DEFAULT '{}'"],
    ['sondage_reponses', 'repondant_id', "INTEGER"],
    ['sondage_questions', 'description', "TEXT"],
    ['sondage_questions', 'min_label', "TEXT"],
    ['sondage_questions', 'max_label', "TEXT"],
    ['sondage_questions', 'min_val', "INTEGER DEFAULT 1"],
    ['sondage_questions', 'max_val', "INTEGER DEFAULT 5"],
    ['initiatives', 'reseau_visibilite', "TEXT DEFAULT 'prive'"],
    ['listes_diffusion', 'visibilite', "TEXT DEFAULT 'privee'"],
    ['listes_diffusion', 'mode', "TEXT DEFAULT 'figee'"],
    ['listes_diffusion', 'filtres_json', "TEXT"],
    ['listes_diffusion', 'archived', "INTEGER DEFAULT 0"],
    // Dossiers par événement (2026-12-10) — miroir des entrées MIGRATIONS de db.js
    ['listes_diffusion', 'evenement_id', "INTEGER"],
    ['listes_diffusion', 'type_liste', "TEXT"],
    ['listes_diffusion', 'evenement_json', "TEXT"],
    // Téléphone (db.js l'ajoute par PRAGMA, donc jamais en PostgreSQL) : sans cette ligne, en production, chaque inscription échouait à
    // se recopier dans les listes d'événement (« column telephone … does not exist ») et les listes restaient à 0 (2026-12-17).
    ['listes_diffusion_contacts', 'telephone', "TEXT"],
    ['listes_diffusion_contacts', 'prenom', "TEXT"],
    ['listes_diffusion_contacts', 'nom_famille', "TEXT"],
    ['listes_diffusion_contacts', 'adresse', "TEXT"],
    ['listes_diffusion_contacts', 'code_postal', "TEXT"],
    ['listes_diffusion_contacts', 'ville', "TEXT"],
    ['listes_diffusion_contacts', 'pays', "TEXT"],
    ['listes_diffusion_contacts', 'donnees_json', "TEXT"],
    // Paiement réel Boutique (Stripe Checkout, même modèle que la Billetterie)
    ['commandes_vitrine', 'paiement_statut', "TEXT DEFAULT 'aucun'"],
    ['commandes_vitrine', 'montant_total', 'REAL'],
    ['commandes_vitrine', 'stripe_session_id', 'TEXT'],
    ['wallet_transactions', 'commande_vitrine_id', 'INTEGER'],
    // Module Cotisations & Adhésions
    ['wallet_transactions', 'adhesion_paiement_id', 'INTEGER'],
    ['adhesion_formules', 'media_type', 'TEXT'],
    ['adhesion_formules', 'media_url', 'TEXT'],
    ['adhesion_formules', 'media_duree_secondes', 'INTEGER'],
    // Module Votes sécurisés
    ['vote_scrutins', 'archived', 'INTEGER DEFAULT 0'],
    // Photo de couverture d'un scrutin (2026-10-07) — miroir exact de l'ALTER db.js.
    ['vote_scrutins', 'image_url', 'TEXT'],
    // Types de questions d'un scrutin (2026-10-10) — miroir exact des ALTER db.js.
    ['vote_resolutions', 'config_json', 'TEXT'],
    ['vote_bulletins', 'commentaire', 'TEXT'],
    // Colonnes déclarées dans db.js mais jamais reprises ici (constaté en production le 2026-10-10 : absentes de Neon, créées à la main) —
    // page publique du CV (partage par jeton) et épinglage permanent d'un événement.
    ['cv_profiles', 'partage_token', 'TEXT'],
    ['cv_profiles', 'partage_actif', 'INTEGER DEFAULT 1'],
    ['evenements', 'epingle_permanent', 'INTEGER DEFAULT 0'],
    ['agenda_events', 'evenement_id', 'INTEGER'],
    // Souscription Premium (2026-10-13) — miroir exact des ALTER db.js.
    ['accred_paiements', 'renonciation_at', 'TEXT'],
    ['accred_paiements', 'renonciation_version', 'TEXT'],
    ['accred_paiements', 'renonciation_ip', 'TEXT'],
    ['accred_paiements', 'facturation_debut', 'TEXT'],
    // Liste de stockage des participants (Cotisations & Adhésions ↔ Réseau professionnel)
    ['adhesion_formules', 'liste_stockage_id', 'INTEGER'],
    // Profil public enrichi des initiatives
    ['initiatives', 'publics_json', 'TEXT'],
    ['initiatives', 'besoins_json', 'TEXT'],
    ['initiatives', 'realisations_json', 'TEXT'],
    ['initiatives', 'stats_perso_json', 'TEXT'],
    ['initiatives', 'annee_creation', 'INTEGER'],
    ['initiatives', 'assistant_actif', 'INTEGER DEFAULT 1'],
    // Module "Paramètres Vitrine" v2 : type de vitrine (modèle) + registre des modules actif/masqué/ordre
    ['initiatives', 'vitrine_type', 'TEXT'],
    // Sélection multiple de types de vitrine (2026-08-19) — source de vérité, vitrine_type
    // ci-dessus reste synchronisé sur le premier type pour compat affichage.
    ['initiatives', 'vitrine_types_json', "TEXT DEFAULT '[]'"],
    ['initiatives', 'vitrine_modules_json', "TEXT DEFAULT '{}'"],
    ['initiatives', 'vitrine_bonus_json', "TEXT DEFAULT '{}'"],
    ['initiatives', 'vitrine_temoignages_json', 'TEXT'],
    ['initiatives', 'vitrine_vision_objectifs', 'TEXT'],
    ['initiatives', 'vitrine_resultats_impact_json', 'TEXT'],
    ['initiatives', 'vitrine_expertise_json', 'TEXT'],
    ['initiatives', 'vitrine_certifications_json', 'TEXT'],
    ['initiatives', 'vitrine_devis_active', 'INTEGER DEFAULT 0'],
    ['initiatives', 'vitrine_partenariat_active', 'INTEGER DEFAULT 0'],
    ['initiatives', 'vitrine_style_json', "TEXT DEFAULT '{}'"],
    ['initiatives', 'vitrine_options_json', "TEXT DEFAULT '[]'"],
    ['initiatives', 'vitrine_reglages_json', "TEXT DEFAULT '{}'"],
    ['initiatives', 'slogan', 'TEXT'],
    ['initiatives', 'vitrine_draft_json', "TEXT DEFAULT '{}'"],
    // Modules "Galerie vidéos", "Portfolio", "Réservation" — miroir de server/db.js
    ['initiatives', 'vitrine_videos_json', 'TEXT'],
    ['initiatives', 'vitrine_portfolio_json', 'TEXT'],
    ['initiatives', 'vitrine_reservation_json', 'TEXT'],
    // Profil public enrichi des comptes personnels (miroir)
    ['users', 'publics_json', 'TEXT'],
    ['users', 'besoins_json', 'TEXT'],
    ['users', 'realisations_json', 'TEXT'],
    ['users', 'stats_perso_json', 'TEXT'],
    ['users', 'services_perso', 'TEXT'],
    ['users', 'zones_json', 'TEXT'],
    ['users', 'reseaux_json', 'TEXT'],
    ['users', 'annee_debut', 'INTEGER'],
    ['users', 'assistant_actif', 'INTEGER DEFAULT 1'],
    // Mise en relation : objet + image d'illustration
    /* Colonnes retirées le 2026-07-25 avec la table demandes_contact. */
    // Module Accréditations — file d'attente enrichie (commentaire interne, assignation, deadline)
    ['accred_demandes', 'commentaire_interne', 'TEXT'],
    ['accred_demandes', 'assignee_id', 'INTEGER'],
    ['accred_demandes', 'date_limite', 'TEXT'],
    ['accred_demandes', 'documents_json', 'TEXT'],
    ['accred_demandes', 'lettre_motivation', 'TEXT'],
    ['accred_demandes', 'video_url', 'TEXT'],
    ['accred_demandes', 'champs_specifiques_json', 'TEXT'],
    // Paiement Stripe réel pour l'inscription à une formation payante
    ['formation_inscriptions', 'paiement_statut', "TEXT DEFAULT 'paye'"],
    ['formation_inscriptions', 'stripe_session_id', 'TEXT'],
    // Relances de progression (Lot 1 — notifications plateforme)
    ['formation_inscriptions', 'derniere_activite_le', 'TEXT'],
    ['formation_inscriptions', 'relance_25_le', 'TEXT'],
    ['formation_inscriptions', 'relance_50_le', 'TEXT'],
    ['formation_inscriptions', 'relance_75_le', 'TEXT'],
    ['formation_inscriptions', 'relance_inactivite_le', 'TEXT'],
    // Formation Diaspora — lot A (2026-10-30) : achat par module, durée d'accès, portée de l'inscription
    ['formation_lecons', 'studio', 'INTEGER DEFAULT 0'], // Studio de création (lot D)
    ['formation_quiz_questions', 'explication', 'TEXT'], // Studio : explication affichée après réussite
    ['formation_modules', 'questions_actives', 'INTEGER DEFAULT 0'], // questions privées de l'élève au formateur
    ['formation_discussions', 'titre', 'TEXT'], // espace privé de la formation : titre d'un thème de discussion
    // Formation Diaspora — lot B (2026-10-30) : coupons étendus, trace des ventes sur les commandes
    ['formation_coupons', 'type_reduction', "TEXT DEFAULT 'pourcentage'"],
    ['formation_coupons', 'montant_fixe', 'REAL'],
    ['formation_coupons', 'date_debut', 'TEXT'],
    ['formation_coupons', 'date_fin', 'TEXT'],
    ['formation_coupons', 'max_par_utilisateur', 'INTEGER DEFAULT 1'],
    ['formation_coupons', 'type_code', 'TEXT'], // codes générés en un clic : 'individuel' | 'collectif' (2026-10-31)
    ['formations', 'en_boutique', 'INTEGER DEFAULT 0'], // « Vendre cette formation sur ma boutique » : bande de formations de la boutique (2026-11-01)
    ['formations', 'carte_module', 'INTEGER DEFAULT 0'], // fin de module : carte mentale automatique (2026-10-31)
    ['formations', 'recap_module', 'INTEGER DEFAULT 0'], // fin de module : récapitulatif PDF automatique (2026-10-31)
    ['cartes_mentales', 'module_id', 'INTEGER'], // carte automatique d'un module
    ['formation_commandes', 'prix_initial', 'REAL'],
    ['formation_commandes', 'remise', 'REAL DEFAULT 0'],
    ['formation_commandes', 'coupon_code', 'TEXT'],
    ['formation_commandes', 'coupon_source', 'TEXT'],
    ['formation_commandes', 'coupon_id', 'INTEGER'],
    ['formation_commandes', 'promo_pct', 'REAL'],
    ['formation_commandes', 'commission_pct', 'REAL'],
    ['formation_commandes', 'commission', 'REAL'],
    ['formation_commandes', 'net_formateur', 'REAL'],
    ['formation_commandes', 'consentement_le', 'TEXT'],   // preuve du consentement « achat non remboursable » (date + version du texte)
    // Formation Diaspora — lot C (2026-10-30) : relances programmables
    ['formation_inscriptions', 'relances_off', 'INTEGER DEFAULT 0'],
    ['formation_inscriptions', 'relance_derniere_le', 'TEXT'],
    ['formations', 'relances_defaut', 'INTEGER DEFAULT 1'],
    // Documents PDF / Excel affichés dans la page du cours (2026-10-30)
    ['formation_lecons', 'doc_integre', 'INTEGER'],
    ['formation_lecons', 'doc_hauteur', 'INTEGER'],
    ['formation_modules', 'prix', 'REAL'],
    ['formation_modules', 'vendable_seul', 'INTEGER DEFAULT 0'],
    ['formations', 'duree_acces_jours', 'INTEGER'],
    ['formation_inscriptions', 'portee', "TEXT DEFAULT 'formation'"],
    // Module Diaspo Formation — extension de la table formations (jamais migrée en Postgres jusqu'ici)
    ['formations', 'statut', "TEXT DEFAULT 'brouillon'"],
    // Lot 1 « Diaspo'Actif Formation » (2026-10-18)
    ['formations', 'certificat_type', "TEXT DEFAULT 'suivi'"],
    ['formation_lecons', 'obligatoire', 'INTEGER DEFAULT 1'],
    ['formation_quiz_tentatives', 'statut', "TEXT DEFAULT 'corrige'"],
    ['formation_quiz_tentatives', 'commentaire_formateur', 'TEXT'],
    ['formation_quiz_tentatives', 'corrige_par', 'INTEGER'],
    ['formation_quiz_tentatives', 'corrige_le', 'TEXT'],
    // Lot 4 « Diaspo'Actif Formation » (2026-10-18)
    ['formation_lecons', 'apercu_gratuit', 'INTEGER DEFAULT 0'],
    ['formation_quiz', 'max_tentatives', 'INTEGER'],
    ['formation_quiz', 'melanger', 'INTEGER DEFAULT 0'],
    ['formation_quiz', 'depot_fichier', "TEXT DEFAULT 'non'"],
    ['formation_quiz_tentatives', 'fichier_url', 'TEXT'],
    ['formation_quiz_tentatives', 'fichier_nom', 'TEXT'],
    ['formation_quiz_tentatives', 'retour_fichier_url', 'TEXT'],
    ['formation_quiz_tentatives', 'retour_fichier_nom', 'TEXT'],
    ['formation_quiz_tentatives', 'retour_envoye_le', 'TEXT'],
    ['formation_quiz_tentatives', 'retour_lu_le', 'TEXT'],
    ['formation_quiz_tentatives', 'kofi_brouillon_json', 'TEXT'],
    ['formation_quiz_tentatives', 'kofi_brouillon_le', 'TEXT'],
    ['formation_attestations', 'modele', 'TEXT'],
    ['formations', 'suivi_mode', "TEXT DEFAULT 'auto'"],
    ['formations', 'droits_confirmes_le', 'TEXT'],
    ['formations', 'droits_confirmes_par', 'INTEGER'],
    ['formations', 'mode_acces', "TEXT DEFAULT 'gratuit'"],
    ['formations', 'commission_pct', 'REAL DEFAULT 0'],
    ['formations', 'telecharge_autorise', 'INTEGER DEFAULT 0'],
    ['formations', 'image_url', 'TEXT'],
    ['formations', 'duree_heures', 'REAL'],
    ['formations', 'prerequis', 'TEXT'],
    ['formations', 'objectifs', 'TEXT'],
    ['formations', 'video_intro', 'TEXT'],
    ['formations', 'categorie', 'TEXT'],
    ['formations', 'motif_refus', 'TEXT'],
    ['formations', 'validateur_id', 'INTEGER'],
    ['formations', 'valide_at', 'TEXT'],
    ['formations', 'nb_inscrits', 'INTEGER DEFAULT 0'],
    ['formations', 'revenu_total', 'REAL DEFAULT 0'],
    // Assistant de création — Étape 1 : informations générales
    ['formations', 'sous_titre', 'TEXT'],
    ['formations', 'description_courte', 'TEXT'],
    ['formations', 'competences_acquises', 'TEXT'],
    ['formations', 'public_concerne', 'TEXT'],
    ['formations', 'nombre_modules_prevu', 'INTEGER'],
    ['formations', 'nombre_lecons_approx', 'INTEGER'],
    // Étape 2 : catégorie
    ['formations', 'sous_categorie', 'TEXT'],
    ['formations', 'mots_cles', 'TEXT'],
    ['formations', 'pays_concerne', 'TEXT'],
    ['formations', 'secteur_activite', 'TEXT'],
    // Étape 4 : tarification
    ['formations', 'devise', "TEXT DEFAULT 'EUR'"],
    ['formations', 'promo_active', 'INTEGER DEFAULT 0'],
    ['formations', 'promo_reduction_pct', 'REAL'],
    ['formations', 'promo_date_fin', 'TEXT'],
    // Étape 9 : accès
    ['formations', 'acces_type', "TEXT DEFAULT 'public'"],
    ['formations', 'acces_liste_id', 'INTEGER'],
    ['formations', 'banniere_url', 'TEXT'],
    // Étape 8 : certificat / Étape 11 : soumission
    ['formations', 'certificat_actif', 'INTEGER DEFAULT 0'],
    ['formations', 'certificat_modele', 'TEXT'],
    ['formations', 'certificat_conditions', 'TEXT'],
    ['formations', 'certificat_qr', 'INTEGER DEFAULT 1'],
    ['formations', 'date_soumission', 'TEXT'],
    // Moteur Accréditations v2 — champs étendus (jamais migrés en Postgres jusqu'ici,
    // ce qui empêchait aussi le seed du catalogue de s'appliquer correctement en prod)
    ['accred_definitions', 'duree_validite_jours', 'INTEGER'],
    ['accred_definitions', 'conditions_obtention', 'TEXT'],
    ['accred_definitions', 'documents_requis', "TEXT DEFAULT '[]'"],
    ['accred_definitions', 'renouvellement_auto', 'INTEGER DEFAULT 0'],
    ['accred_definitions', 'double_validation', 'INTEGER DEFAULT 0'],
    ['accred_definitions', 'controle_documentaire', 'INTEGER DEFAULT 0'],
    ['accred_definitions', 'date_application', 'TEXT'],
    ['accred_tarifs', 'reduction_annuelle_pct', 'REAL DEFAULT 0'],
    // Abonnement Utilisateur Premium — suivi Stripe
    ['user_accreditations', 'feature_slug', 'TEXT'],
    ['user_accreditations', 'stripe_subscription_id', 'TEXT'],
    ['user_accreditations', 'stripe_customer_id', 'TEXT'],
    // Module Recherche d'emploi & Stage
    ['offres', 'initiative_id', 'INTEGER'],
    ['offres', 'contrat', 'TEXT'],
    ['offres', 'duree_alternance', 'TEXT'],
    ['offres', 'region', 'TEXT'],
    ['offres', 'departement', 'TEXT'],
    ['offres', 'ville', 'TEXT'],
    ['offres', 'commune', 'TEXT'],
    ['offres', 'domaine', 'TEXT'],
    ['offres', 'niveau_experience', 'TEXT'],
    ['offres', 'niveau_etudes', 'TEXT'],
    ['offres', 'teletravail', 'INTEGER DEFAULT 0'],
    ['offres', 'temps', "TEXT DEFAULT 'plein'"],
    ['offres', 'salaire_min', 'REAL'],
    ['offres', 'salaire_max', 'REAL'],
    ['offres', 'salaire_communique', 'INTEGER DEFAULT 1'],
    ['offres', 'avantages', "TEXT DEFAULT '[]'"],
    ['offres', 'horaires', 'TEXT'],
    ['offres', 'debut_mission', 'TEXT'],
    ['offres', 'missions', "TEXT DEFAULT '[]'"],
    ['offres', 'diplome_requis', 'TEXT'],
    ['offres', 'langues_requises', "TEXT DEFAULT '[]'"],
    ['offres', 'permis_requis', 'TEXT'],
    ['offres', 'certifications_requises', "TEXT DEFAULT '[]'"],
    ['offres', 'pieces_demandees', 'TEXT DEFAULT \'["cv","lettre"]\''],
    ['offres', 'nb_vues', 'INTEGER DEFAULT 0'],
    ['offres', 'recruteur_contact', 'TEXT'],
    // Module Gestion des candidatures
    ['offres_candidatures', 'tags', "TEXT DEFAULT '[]'"],
    ['offres_candidatures', 'documents_demande_le', 'TEXT'],
    ['offres_candidatures', 'documents_demande_message', 'TEXT'],
    ['offres_candidatures', 'documents_recus_json', "TEXT DEFAULT '[]'"],
    ['offres_candidatures', 'embauche_le', 'TEXT'],
    ['offres_candidatures', 'source', "TEXT DEFAULT 'plateforme'"],
    ['offres', 'relance_bientot_expiree_le', 'TEXT'],
    ['offres', 'relance_expiree_le', 'TEXT'],
    // 🥇 Découverte Premium — flags de relance (évite les doublons)
    ['user_accreditations', 'relance_10j_le', 'TEXT'],
    ['user_accreditations', 'relance_5j_le', 'TEXT'],
    ['user_accreditations', 'relance_3j_le', 'TEXT'],
    ['user_accreditations', 'relance_24h_le', 'TEXT'],
    ['user_accreditations', 'relance_expire_le', 'TEXT'],
    // Paliers J-60 à J-7 (fin d'abonnement Premium) — miroir de server/db.js
    ['user_accreditations', 'relance_60j_le', 'TEXT'],
    ['user_accreditations', 'relance_21j_le', 'TEXT'],
    ['user_accreditations', 'relance_30j_le', 'TEXT'],
    ['user_accreditations', 'relance_15j_le', 'TEXT'],
    ['user_accreditations', 'relance_7j_le', 'TEXT'],
    ['formation_lecons', 'chapitre_id', 'INTEGER'],
    ['formation_lecons', 'telechargement_autorise', 'INTEGER DEFAULT 1'],
    ['formation_lecons', 'nb_pages', 'INTEGER'],
    ['formations', 'galerie_json', 'TEXT'],
    ['formations', 'resultats_attendus', 'TEXT'],
    ['formations', 'metier_concerne', 'TEXT'],
    ['formations', 'date_ouverture', 'TEXT'],
    ['formations', 'date_fermeture_inscriptions', 'TEXT'],
    ['formations', 'date_debut', 'TEXT'],
    ['formations', 'date_fin', 'TEXT'],
    ['formations', 'accessible_ordinateur', 'INTEGER DEFAULT 1'],
    ['formations', 'accessible_tablette', 'INTEGER DEFAULT 1'],
    ['formations', 'accessible_mobile', 'INTEGER DEFAULT 1'],
    ['formations', 'accessible_hors_ligne', 'INTEGER DEFAULT 0'],
    ['formations', 'temps_conseille', 'TEXT'],
    ['formations', 'badge', 'TEXT'],
    ['formations', 'langues_disponibles_json', 'TEXT'],
    ['formations', 'sous_titres', 'INTEGER DEFAULT 0'],
    ['formations', 'transcription', 'INTEGER DEFAULT 0'],
    ['formations', 'lecteur_ecran', 'INTEGER DEFAULT 0'],
    ['formations', 'police_dyslexie', 'INTEGER DEFAULT 0'],
    ['formations', 'formateur_bio', 'TEXT'],
    ['formations', 'formateur_fonction', 'TEXT'],
    ['formations', 'formateur_organisation', 'TEXT'],
    ['formations', 'formateur_annees_exp', 'INTEGER'],
    ['formations', 'formateur_site', 'TEXT'],
    ['formations', 'formateur_reseaux', 'TEXT'],
    ['formations', 'formateur_photo_url', 'TEXT'],
    ['formations', 'formateur_nom', 'TEXT'],
    ['formations', 'date_suppression_prevue', 'TEXT'],
    ['formations', 'suppression_alerte_envoyee', 'INTEGER DEFAULT 0'],
    ['formations', 'suppression_alerte_7j', 'INTEGER DEFAULT 0'],
    ['formations', 'suppression_alerte_3j', 'INTEGER DEFAULT 0'],
    ['formations', 'suppression_alerte_24h', 'INTEGER DEFAULT 0'],
    ['formations', 'date_archivage', 'TEXT'],
    ['formations', 'date_suppression_definitive', 'TEXT'],
    ['formations', 'logo_url', 'TEXT'],
    // Module Signalement de compte & Gestion des litiges — suspension effective
    ['users', 'suspendu_jusqu_au', 'TEXT'],
    ['users', 'suspendu_definitif', 'INTEGER DEFAULT 0'],
    ['signalements', 'origine_migration', 'TEXT'],
    ['users', 'penalite_disciplinaire', 'INTEGER DEFAULT 0'],
    // Module Premium — délai de grâce après échec de prélèvement (même pattern que pub_abonnements)
    ['user_accreditations', 'grace_until', 'TEXT'],
    // Module Parrainage Initiative -50% — traçabilité générique multi-mécanisme, miroir des
    // deux mêmes colonnes ajoutées côté SQLite via MIGRATIONS dans server/db.js.
    ['accred_paiements', 'reduction_pct_appliquee', 'REAL DEFAULT 0'],
    ['user_accreditations', 'reduction_pct_appliquee', 'REAL DEFAULT 0'],
    // Formulaires d'inscription v2 — visibilité configurable par formulaire, miroir de l'ALTER db.js
    ['formulaires_inscription', 'visibilite_montant', "TEXT DEFAULT 'visible'"],
    ['formulaires_inscription', 'visibilite_participants', "TEXT DEFAULT 'masque'"],
    ['formulaires_inscription', 'code_acces', 'TEXT'],
    ['formulaire_inscriptions', 'checkin_at', 'TEXT'],
    ['formulaire_inscriptions', 'checkin_par', 'INTEGER'],
    // Onglet "Votes publiés" (2026-08-19) — miroir de la migration db.js
    ['vote_electeurs', 'liste_id', 'INTEGER'],
    // Rubrique Vitrines — date de dernière modification publique de la vitrine
    ['initiatives', 'updated_at', 'TEXT'],
    // Module Adhésions — ouverture/fermeture globale (miroir de l'ALTER db.js)
    ['initiatives', 'adhesions_ouvertes', 'INTEGER DEFAULT 1'],
    // Module Adhésions — délais de relance personnalisables (miroir de l'ALTER db.js)
    ['initiatives', 'adhesion_relances_jours', "TEXT DEFAULT '[30,7,0,-1]'"],
    // Module Adhésions — modèles de texte personnalisables (miroir de l'ALTER db.js)
    ['initiatives', 'adhesion_modele_relance', 'TEXT'],
    ['initiatives', 'adhesion_modele_recu', 'TEXT'],
    ['initiatives', 'adhesion_liens_relance', 'TEXT'],
    // Case « Afficher mon adresse publiquement » (2026-10-07) — miroir exact de l'ALTER db.js.
    ['initiatives', 'adresse_visible', 'INTEGER DEFAULT 1'],
    // Module Adhésions — mode de validité individuel/collectif (miroir de l'ALTER db.js)
    ['adhesion_formules', 'mode_validite', "TEXT DEFAULT 'individuel'"],
    ['adhesion_formules', 'periode_collective_debut', 'TEXT'],
    ['adhesion_formules', 'periode_collective_fin', 'TEXT'],
    // Module Adhésions — incrément 1 (2026-08-07) : durée personnalisée, renouvellement auto
    // de campagne, places limitées (miroir des ALTER db.js)
    ['adhesion_formules', 'duree_valeur', 'INTEGER'],
    ['adhesion_formules', 'duree_unite', "TEXT DEFAULT 'mois'"],
    ['adhesion_formules', 'duree_illimitee', 'INTEGER DEFAULT 0'],
    ['adhesion_formules', 'renouvellement_auto_collectif', 'INTEGER DEFAULT 0'],
    ['adhesion_formules', 'max_adherents', 'INTEGER'],
    // Module Adhésions — incrément 2 (2026-08-07) : formulaire personnalisable (miroir des ALTER db.js)
    ['adhesion_formules', 'texte_intro', 'TEXT'],
    ['adhesion_formules', 'conditions_adhesion', 'TEXT'],
    ['adhesion_formules', 'reglement_pdf_url', 'TEXT'],
    ['adhesion_formules', 'statuts_pdf_url', 'TEXT'],
    ['adhesion_formules', 'reglement_interieur_texte', 'TEXT'],
    ['adhesion_formules', 'rubriques_json', 'TEXT'],
    ['adhesion_formules', 'relances_config_json', 'TEXT'],
    ['initiatives', 'type_immatriculation', 'TEXT'],
    // Niveau de vérification du numéro d'immatriculation + journal de vérification (2026-10-18, miroir de server/db.js)
    ['initiatives', 'immat_verif_mode', 'TEXT'],
    ['initiatives', 'immat_verif_organisme', 'TEXT'],
    ['initiatives', 'immat_verif_le', 'TEXT'],
    ['verifications_organisation', 'mode_verification', 'TEXT'],
    ['verifications_organisation', 'verifie_aupres_de', 'TEXT'],
    ['verifications_organisation', 'contact_interlocuteur', 'TEXT'],
    ['verifications_organisation', 'dirigeant_nom', 'TEXT'],
    ['verifications_organisation', 'lien_dirigeant_ok', 'INTEGER DEFAULT 0'],
    ['verifications_organisation', 'notes_internes', 'TEXT'],
    ['verifications_organisation', 'date_verification', 'TEXT'],
    ['profil_obligatoire', 'abonnement_ouvert_at', 'TEXT'],
    ['adhesion_formules', 'champs_config_json', "TEXT DEFAULT '{}'"],
    ['adhesion_formules', 'champs_custom_json', "TEXT DEFAULT '[]'"],
    // Adhésion officielle de l'association (2026-09-28, miroir de server/db.js) — une seule
    // formule par initiative, ciblée directement par le bouton public "Adhérer à l'initiative".
    ['adhesion_formules', 'est_officielle', 'INTEGER DEFAULT 0'],
    ['adhesion_formules', 'est_gratuite_auto', 'INTEGER DEFAULT 0'],
    ['adhesion_membres', 'reponses_json', "TEXT DEFAULT '{}'"],
    // Dossier des adhérents (2026-11-05) : date de naissance + statut de la carte de membre (miroir de db.js)
    ['adhesion_membres', 'date_naissance', 'TEXT'],
    ['adhesion_membres', 'card_status', "TEXT DEFAULT 'not_edited'"],
    ['adhesion_membres', 'card_edited_at', 'TEXT'],
    ['adhesion_membres', 'card_delivered_at', 'TEXT'],
    ['adhesion_membres', 'card_updated_by', 'INTEGER'],
    ['adhesion_membres', 'numero_adherent', 'TEXT'],
    ['adhesion_membres', 'fonction', 'TEXT'],
    /* Membres « par affiliation » (2026-12-19, server/adhesion-affiliation.js) : catégorie de la fiche + formule technique. */
    ['adhesion_membres', 'origine', "TEXT DEFAULT 'paiement'"],
    ['adhesion_formules', 'origine', 'TEXT'],
    // Module Adhésions — incrément 6 (2026-08-07) : sync avec le module Affiliations (miroir des ALTER db.js)
    ['initiative_membres', 'formule_id', 'INTEGER'],
    ['initiative_membres', 'mode_adhesion', 'TEXT'],
    ['initiative_membres', 'date_debut', 'TEXT'],
    ['initiative_membres', 'date_fin', 'TEXT'],
    ['initiative_membres', 'visible_publiquement', 'INTEGER DEFAULT 1'],
    // Partenaires identifiés depuis les affiliations (2026-12-06) : miroir des ALTER db.js
    ['initiative_membres', 'partenaire', 'INTEGER DEFAULT 0'],
    ['initiative_membres', 'partenariat_debut', 'TEXT'],
    ['initiative_membres', 'partenariat_fin', 'TEXT'],
    ['initiative_partenaires', 'source', 'TEXT'],
    ['initiative_partenaires', 'date_debut', 'TEXT'],
    ['initiative_partenaires', 'date_fin', 'TEXT'],
    ['initiatives', 'affichage_membres', "TEXT DEFAULT 'tous'"],
    // Liste générale "Tous les membres" (2026-08-08) : miroir de l'ALTER db.js
    ['initiatives', 'liste_membres_generale_id', 'INTEGER'],
    // Liste de diffusion « Toutes les affiliations » (2026-10-09) : miroir de l'ALTER db.js
    ['initiatives', 'liste_affiliations_id', 'INTEGER'],
    // Transfert de gestionnaire (2026-08-08) : compteur d'invalidation des tokens 'auth' stateless
    ['users', 'credential_version', 'INTEGER NOT NULL DEFAULT 1'],
    // Module Administrateurs Junior — suspension manuelle (miroir de l'ALTER db.js)
    ['admin_junior_meta', 'suspendu', 'INTEGER DEFAULT 0'],
    // Recensement — image d'illustration + suppression differee 3 jours (miroir de l'ALTER db.js)
    ['recensements', 'image_url', 'TEXT'],
    ['recensements', 'suppression_prevue_le', 'TEXT'],
    // Gel administratif (module Observatoire Recensement, miroir de l'ALTER db.js)
    ['recensements', 'gele_le', 'TEXT'],
    ['recensements', 'gele_motif', 'TEXT'],
    /* Module « Demander un devis » (2026-09-07) — miroir des deux entrées du tableau additif
       de server/db.js. La table devis_demandes n'a pas besoin d'entrée ici : createMissingTables()
       (plus haut dans ce fichier) parse dynamiquement les blocs db.exec(`CREATE TABLE...`) de
       db.js, seules les colonnes ajoutées via ALTER TABLE doivent être déclarées manuellement ici
       pour que /api/admin/reparer-schema (et migratePg() au cold start) les appliquent. Bug
       découvert le 2026-09-07 : sans cette entrée, reparerSchema() rapportait "rien à réparer"
       tout en laissant la colonne durablement absente — même défaut de silence que celui déjà
       documenté plus haut pour d'autres tables (demandes_contact). */
    ['produits_vitrine', 'devis_active', 'INTEGER'],
    ['initiatives', 'vitrine_devis_tel_requis', 'INTEGER DEFAULT 0'],
    /* Invisibilité annuaire (miroir des 2 entrées de server/db.js) — bug réel constaté en
       production le 2026-09-19 : ces colonnes n'existaient QUE dans le tableau MIGRATIONS de
       server/db.js (SQLite), jamais mirées ici. GET /api/initiatives et /api/annuaire/recherche
       les lisent directement dans leur SELECT principal (u.invisible_annuaire_definitif /
       u.invisible_annuaire_jusqu_au) sans aucun try/catch possible autour d'un SELECT unique —
       "column does not exist" sur Postgres faisait tomber l'annuaire public entier en 500.
       Sans lien avec le correctif try/catch d'attachAvisAggregate (bug voisin, même déploiement,
       cause distincte). */
    ['users', 'invisible_annuaire_jusqu_au', 'TEXT'],
    ['users', 'invisible_annuaire_definitif', 'INTEGER DEFAULT 0'],
    /* Koffi, conseiller de l'Annuaire (2026-10-31) : le conseiller lit cette colonne dans son SELECT principal — toujours dupliquer ici tout ajout de colonne de users (voir server/db.js). */
    ['users', 'kofi_non_propose', 'INTEGER DEFAULT 0'],
    /* E-mail visible dans l'Annuaire (2026-11-01) : lu par getCurrentUser et par GET /api/annuaire/recherche ; créée côté SQLite par un ALTER hors MIGRATIONS (db.js), donc jamais mirée ici — la recherche de l'annuaire renvoyait 500 en production le 2026-11-02. */
    ['users', 'email_visible_annuaire', 'INTEGER DEFAULT 0'],
    /* Sponsors / Partenaires d'une fiche d'inscription (2026-09-28, demande explicite) — même
       principe que insc_champs.options_json : un tableau JSON ({nom, logo_url}), pas de table
       séparée. Mirroir de server/db.js (CREATE TABLE insc_fiches) — voir le commentaire du 2026-
       09-27 juste au-dessus sur les colonnes invisible_annuaire_* : toujours dupliquer ici toute
       colonne ajoutée côté SQLite, ou GET /api/insc/* casse en 500 sur Postgres. */
    ['insc_fiches', 'sponsors_json', "TEXT DEFAULT '[]'"],
    ['insc_fiches', 'partenaires_json', "TEXT DEFAULT '[]'"],
    /* Inscription payante mise volontairement en brouillon : jamais supprimée au bout de 24 h (2026-10-29). */
    ['insc_inscriptions', 'brouillon', 'INTEGER DEFAULT 0'],
    /* Refus PAR DOCUMENT de candidature (2026-09-28, demande explicite) — distinct du statut de
       la candidature entière (insc_candidature_declarations.statut) : permet de marquer un
       document précis "à refaire" avec un motif, sans trancher toute la candidature. Mirroir de
       server/db.js (CREATE TABLE insc_candidature_uploads / insc_candidature_visiteur_uploads). */
    ['insc_candidature_uploads', 'statut', "TEXT NOT NULL DEFAULT 'en_attente'"],
    ['insc_candidature_uploads', 'motif_refus', "TEXT"],
    ['insc_candidature_visiteur_uploads', 'statut', "TEXT NOT NULL DEFAULT 'en_attente'"],
    ['insc_candidature_visiteur_uploads', 'motif_refus', "TEXT"],
    // Mini-formulaire de candidature (2026-10-06) — miroir des ALTER de server/db.js.
    ['evenement_comptes_rendus', 'actions_json', 'TEXT'],
    ['insc_candidature_config', 'formulaire_json', 'TEXT'],
    ['insc_candidature_declarations', 'reponses_json', 'TEXT'],
    ['insc_candidature_declarations_visiteurs', 'reponses_json', 'TEXT'],
    // CRM multi-collaboration — quel CRM est actuellement affiché (2026-09-29, miroir de l'ALTER db.js)
    ['users', 'crm_contexte_actif_initiative_id', 'INTEGER'],
    // Livraison boutique (2026-09-30, miroir exact de l'ALTER db.js, voir le commentaire
    // équivalent là-bas) — statut_livraison volontairement sans CHECK, numero_suivi généré
    // automatiquement par le serveur, jamais saisi à la main.
    ['produits_vitrine', 'livraison_retrait', 'INTEGER DEFAULT 1'],
    ['produits_vitrine', 'livraison_expedition', 'INTEGER DEFAULT 0'],
    ['produits_vitrine', 'frais_expedition', 'REAL'],
    ['produits_vitrine', 'video_url', 'TEXT'],
    ['produits_vitrine', 'video_duree', 'INTEGER'],
    ['produits_vitrine', 'video_type', 'TEXT'],
    ['commandes_vitrine', 'mode_livraison', 'TEXT'],
    // Paiement multi-prestataires (2026-09-29, rétabli 2026-10-09) — miroir de l'ALTER db.js
    ['commandes_vitrine', 'provider', "TEXT DEFAULT 'stripe'"],
    ['commandes_vitrine', 'paypal_order_id', 'TEXT'],
    ['commandes_vitrine', 'livraison_nom', 'TEXT'],
    ['commandes_vitrine', 'livraison_adresse', 'TEXT'],
    ['commandes_vitrine', 'livraison_code_postal', 'TEXT'],
    ['commandes_vitrine', 'livraison_ville', 'TEXT'],
    ['commandes_vitrine', 'livraison_pays', 'TEXT'],
    ['commandes_vitrine', 'livraison_telephone', 'TEXT'],
    ['commandes_vitrine', 'frais_livraison', 'REAL DEFAULT 0'],
    ['commandes_vitrine', 'statut_livraison', 'TEXT'],
    ['commandes_vitrine', 'numero_suivi', 'TEXT'],
    ['commandes_vitrine', 'expedie_le', 'TEXT'],
    ['commandes_vitrine', 'livre_le', 'TEXT'],
    ['commandes_vitrine', 'transporteur', 'TEXT'],
    ['commandes_vitrine', 'lien_suivi_perso', 'TEXT'],
    // Ajouts manuels d'adhérents — réglage propre à la fiche (2026-10-09, miroir de l'ALTER db.js)
    ['adhesion_membres', 'relances_jours_json', 'TEXT'],
    ['adhesion_membres', 'relances_canal', 'TEXT'],
    ['initiatives', 'adh_manuel_defaut_json', 'TEXT'],
    // Registre universel des transactions (succès + échecs, tous modules, avec reçu) — wallet_ledger existait déjà mais n'était jamais alimenté.
    ['wallet_ledger', 'payeur_user_id', 'INTEGER'],
    ['wallet_ledger', 'payeur_email', 'TEXT'],
    ['wallet_ledger', 'numero_recu', 'TEXT'],
    ['wallet_ledger', 'moyen_paiement', 'TEXT'],
    // Encaissement ouvert aux particuliers (2026-12-03) — miroir de l'ALTER db.js
    // (["stripe_connect_accounts", "business_type TEXT"]) : 'individual' ou 'company', NULL = compte
    // antérieur, lu comme 'company'.
    ['stripe_connect_accounts', 'business_type', 'TEXT'],
];

async function migratePg(pool) {
  const cols = COLONNES_MIGRATION;
  for (const [table, col, type] of cols) {
    try {
      await pool.query(`ALTER TABLE ${table} ADD COLUMN IF NOT EXISTS ${col} ${type}`);
    } catch (e) {
      console.error(`[pg-init migration] ${table}.${col}:`, e.message);
    }
  }

  /* ── Statut de la carte : recopie unique statut_carte → card_status (voir server/db.js, recopierStatutCarte) ──
     Sans effet (erreur ignorée) si l'ancienne colonne n'a jamais existé sur cette base. */
  try {
    await pool.query(`UPDATE adhesion_membres SET card_status = CASE statut_carte WHEN 'creee' THEN 'edited' ELSE 'delivered' END, statut_carte = 'non_creee'
                      WHERE statut_carte IN ('creee','livree') AND (card_status IS NULL OR card_status = 'not_edited')`);
  } catch (e) { /* colonne statut_carte absente : rien à recopier */ }

  /* ── Nettoyage demandes_contact (2026-08-29) ──
     Bug de parsing dans colonnesDeclareesParTable() (voir le commentaire sur le CREATE TABLE
     concerné, server/db.js) : la parenthèse fermante du CREATE TABLE demandes_contact
     "secondaire" (migration de l'ancien schéma avec colonne motif) était collée sur la même
     ligne sans point-virgule propre, jamais reconnue comme fin de table par le motif recherché
     ("\n  );"). Le texte capturé "débordait" jusqu'à la table support_tickets qui suit
     immédiatement dans le fichier, et ajouterColonnesManquantes() (rejouée à chaque cold
     start ET par /api/admin/reparer-schema) a donc ajouté toutes SES colonnes sur
     demandes_contact — dont user_id NOT NULL, jamais rempli par la vraie insertion
     (demandeur_id/destinataire_id/message), provoquant l'échec de toute nouvelle demande de
     contact. Formatage corrigé pour empêcher la récidive ; ce nettoyage retire les colonnes
     déjà ajoutées à tort. Aucune perte de données réelle : demandes_contact était vide au
     moment du diagnostic (table jamais utilisable depuis l'introduction du bug). */
  const COLONNES_DEMANDES_CONTACT_A_RETIRER = [
    'numero', 'user_id', 'role', 'categorie', 'gravite', 'description', 'module_concerne',
    'page_url', 'navigateur', 'os', 'app_version', 'screenshots_json', 'admin_id',
    'priorite_ia', 'groupe_ia', 'notes_internes', 'updated_at', 'resolved_at',
  ];
  for (const col of COLONNES_DEMANDES_CONTACT_A_RETIRER) {
    try { await pool.query(`ALTER TABLE demandes_contact DROP COLUMN IF EXISTS ${col}`); }
    catch (e) { console.error(`[pg-init migration] demandes_contact.${col} (retrait):`, e.message); }
  }
  // Rubrique Vitrines — initialise updated_at pour les initiatives déjà existantes (jamais
  // modifiées depuis), sinon elles resteraient NULL et disparaîtraient toujours en dernier
  // du tri "Dernière mise à jour" au lieu de refléter leur date de création.
  try { await pool.query(`UPDATE initiatives SET updated_at=created_at WHERE updated_at IS NULL`); } catch(_) {}
  // Index unique da_id (comme en SQLite)
  try { await pool.query(`CREATE UNIQUE INDEX IF NOT EXISTS idx_users_da_id ON users(da_id) WHERE da_id IS NOT NULL`); } catch(_) {}
  try { await pool.query(`CREATE UNIQUE INDEX IF NOT EXISTS idx_initiatives_da_id ON initiatives(da_id) WHERE da_id IS NOT NULL`); } catch(_) {}

  /* ── Accréditation "Créateur de formations" retirée ──
     La création de formations est désormais réservée aux comptes Premium
     (accréditation utilisateur_abonne / initiative_abonne), plus besoin de demande séparée.
     Nettoyage idempotent des définitions résiduelles si l'accréditation avait déjà été seedée. */
  try {
    const { rows: defRows } = await pool.query("SELECT id FROM accred_definitions WHERE type='createur_formations'");
    if (defRows[0]) {
      const defId = defRows[0].id;
      await pool.query("DELETE FROM accred_regles WHERE accred_id=$1", [defId]);
      await pool.query("DELETE FROM accred_tarifs WHERE accred_id=$1", [defId]);
      await pool.query("DELETE FROM accred_demandes WHERE accred_id=$1", [defId]);
      await pool.query("DELETE FROM user_accreditations WHERE accred_id=$1", [defId]);
      await pool.query("DELETE FROM accred_definitions WHERE id=$1", [defId]);
      console.log('[pg-init] Accréditation "createur_formations" retirée (id=' + defId + ').');
    }
    await pool.query("DELETE FROM compte_accreditations WHERE type='createur_formations'");
  } catch (e) { console.error('[pg-init migration] retrait createur_formations:', e.message); }

  /* ── Accréditations mobilisation_active / createur_opportunites / observatoire_diaspora /
     institutionnelle / gestion_associations — même bug racine que createur_formations : jamais
     seedées en Postgres (existent seulement si un admin les a recréées manuellement via l'UI).
     On les seed ici (idempotent, ON CONFLICT DO NOTHING) ET on retire le flux « demande à
     valider par un admin » : validation_admin=0 pour toutes, qu'elles viennent d'être seedées
     ou qu'elles existaient déjà (créées manuellement avec validation_admin=1). */
  try {
    const SEED = [
      { type:'mobilisation_active', label:'Mobilisation Active', emoji:'📢',
        description:"Autorisation d'exercer des fonctions de mobilisation au sein de Diaspo'Actif.",
        droits:['Participer à des missions rémunérées','Répondre à des appels de mobilisation','Réaliser des enquêtes de terrain','Participer à des campagnes de sensibilisation'],
        couleur:'#f59e0b',bg:'#fffbeb',border:'#f59e0b',text:'#92400e', module:null, ordre:1,
        regles:[['utilisateur','sur_demande'],['initiative','sur_demande']],
        tarifs:[['utilisateur','paiement_unique',19],['initiative','paiement_unique',29]] },
      { type:'createur_opportunites', label:"Créateur d'Opportunités", emoji:'💼',
        description:"Autorisation de publier des offres et de créer des opportunités professionnelles.",
        droits:['Publier des offres (emplois, stages, marchés)','Mettre en relation des acteurs','Participer à des programmes de recrutement'],
        couleur:'#3b82f6',bg:'#eff6ff',border:'#3b82f6',text:'#1e40af', module:null, ordre:2,
        regles:[['initiative','sur_demande'],['collectivite','sur_demande']],
        tarifs:[['initiative','paiement_unique',39],['collectivite','gratuit',0]] },
      { type:'observatoire_diaspora', label:'Observatoire Diaspora', emoji:'📊',
        description:"Autorisation d'accéder aux données statistiques et outils d'analyse de la plateforme.",
        droits:['Accéder aux statistiques autorisées','Consulter les tableaux de bord','Réaliser des consultations publiques','Obtenir des rapports périodiques'],
        couleur:'#059669',bg:'#f0fdf4',border:'#059669',text:'#065f46', module:null, ordre:3,
        regles:[['collectivite','sur_demande']], tarifs:[['collectivite','gratuit',0]] },
      { type:'institutionnelle', label:'Institutionnelle', emoji:'🏛️',
        description:"Autorisation d'exercer des fonctions institutionnelles sur la plateforme.",
        droits:['Diffuser des communications officielles','Organiser des consultations publiques','Interagir avec un territoire donné','Publier des avis et informations officiels'],
        couleur:'#7c3aed',bg:'#f5f3ff',border:'#7c3aed',text:'#4c1d95', module:null, ordre:4,
        regles:[['collectivite','sur_demande']], tarifs:[['collectivite','gratuit',0]] },
      { type:'gestion_associations', label:'Gestion des Associations', emoji:'🏅',
        description:"Accréditation premium pour gérer entièrement votre association : adhérents, cotisations, trésorerie, comptabilité intelligente, assemblées générales et votes électroniques.",
        droits:['Gérer les adhérents et cartes de membre (QR Code)','Encaisser les cotisations et relances automatiques','Tenir la trésorerie et la comptabilité (OCR des factures)','Organiser des assemblées générales et des votes électroniques','Consulter les statistiques avancées','Assistant IA : analyses financières, prédictions, rapports'],
        couleur:'#7c3aed',bg:'#f5f3ff',border:'#7c3aed',text:'#4c1d95', module:'asso', ordre:6,
        regles:[['initiative','sur_demande']], tarifs:[['initiative','annuel',0]] },
    ];
    for (const d of SEED) {
      const { rows } = await pool.query(
        `INSERT INTO accred_definitions
          (type,label,emoji,description,droits,couleur,couleur_bg,couleur_border,couleur_text,module,ordre)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
         ON CONFLICT (type) DO NOTHING RETURNING id`,
        [d.type, d.label, d.emoji, d.description, JSON.stringify(d.droits), d.couleur, d.bg, d.border, d.text, d.module, d.ordre]
      );
      if (rows[0]) {
        const defId = rows[0].id;
        for (const [role, mode] of d.regles) await pool.query("INSERT INTO accred_regles (accred_id,role,mode) VALUES ($1,$2,$3)", [defId, role, mode]);
        for (const [role, type_tarif, montant] of d.tarifs) await pool.query("INSERT INTO accred_tarifs (accred_id,role,type_tarif,montant,devise,validation_admin) VALUES ($1,$2,$3,$4,'EUR',0)", [defId, role, type_tarif, montant]);
        console.log('[pg-init] Accréditation "' + d.type + '" seedée (id=' + defId + ').');
      }
    }
    await pool.query(
      `UPDATE accred_tarifs SET validation_admin=0
       WHERE accred_id IN (SELECT id FROM accred_definitions WHERE type = ANY($1))`,
      [SEED.map(d => d.type)]
    );
  } catch (e) { console.error('[pg-init migration] seed/maj accréditations sans validation admin:', e.message); }

  /* ── Accréditation "Utilisateur Abonné" — même bug racine que createur_formations :
     le seed dans db.js (seedUtilisateurAbonne) ne s'exécute que via better-sqlite3, jamais
     contre Postgres. Idempotent via ON CONFLICT (type) DO NOTHING. */
  try {
    const { rows: insRows } = await pool.query(
      `INSERT INTO accred_definitions
        (type,label,emoji,description,droits,couleur,couleur_bg,couleur_border,couleur_text,module,ordre)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
       ON CONFLICT (type) DO NOTHING RETURNING id`,
      [
        'utilisateur_abonne', 'Utilisateur Abonné', '⭐',
        "Abonnement individuel qui débloque le Réseau Pro, les Business Plans et Mes projets.",
        JSON.stringify(['Accès au Réseau Pro','Création de Business Plans','Création de projets']),
        '#7c3aed', '#f5f3ff', '#7c3aed', '#4c1d95', 'compte_utilisateur', 1,
      ]
    );
    if (insRows[0]) {
      const defId = insRows[0].id;
      // Une seule ligne accred_tarifs par rôle (UNIQUE(accred_id,role)) : prix mensuel +
      // réduction annuelle en %, le prix annuel se calcule à la volée (50€ = -16.5% vs 12×4.99€).
      await pool.query("INSERT INTO accred_regles (accred_id,role,mode) VALUES ($1,'utilisateur','automatique')", [defId]);
      await pool.query("INSERT INTO accred_tarifs (accred_id,role,type_tarif,montant,devise,validation_admin,reduction_annuelle_pct) VALUES ($1,'utilisateur','mensuel',4.99,'EUR',0,16.5)", [defId]);
      console.log('[pg-init] Accréditation "utilisateur_abonne" seedée (id=' + defId + ').');
    }
  } catch (e) { console.error('[pg-init migration] seed utilisateur_abonne:', e.message); }

  /* ── Accréditation "Initiative Abonnée" — même bug : jamais seedée côté Postgres,
     alors que tout le Premium-gating de dashboard-initiative.html/initiative.html en dépend
     via hasAccreditation(userId,'initiative_abonne'). Idempotent via ON CONFLICT (type). */
  try {
    const { rows: insRowsInit } = await pool.query(
      `INSERT INTO accred_definitions
        (type,label,emoji,description,droits,couleur,couleur_bg,couleur_border,couleur_text,module,ordre)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
       ON CONFLICT (type) DO NOTHING RETURNING id`,
      [
        'initiative_abonne', 'Initiative Abonnée', '⭐',
        "Abonnement qui débloque le module paiement, la publicité, les événements, les business plans, les cotisations & adhésions, les votes sécurisés et la visibilité publique de la boutique.",
        JSON.stringify(['Module paiement (Stripe Connect)','Publicités','Événements','Business Plans','Cotisations & Adhésions','Votes sécurisés','Boutique visible au public']),
        '#c8960c', '#fffbeb', '#f2c94c', '#8a6400', 'compte_initiative', 1,
      ]
    );
    if (insRowsInit[0]) {
      const defId = insRowsInit[0].id;
      await pool.query("INSERT INTO accred_regles (accred_id,role,mode) VALUES ($1,'initiative','automatique')", [defId]);
      await pool.query("INSERT INTO accred_tarifs (accred_id,role,type_tarif,montant,devise,validation_admin,reduction_annuelle_pct) VALUES ($1,'initiative','mensuel',12.99,'EUR',0,15)", [defId]);
      console.log('[pg-init] Accréditation "initiative_abonne" seedée (id=' + defId + ').');
    }
  } catch (e) { console.error('[pg-init migration] seed initiative_abonne:', e.message); }

  /* ── Accréditation "Mon Associé" — même bug racine que les autres : le seed dans db.js
     (seedMonAssocie) ne s'exécute que via better-sqlite3, jamais contre Postgres.
     Sur demande, validée par un admin (validation_admin=1), gratuite. Idempotent via
     ON CONFLICT (type). */
  try {
    const { rows: insRowsAssocie } = await pool.query(
      `INSERT INTO accred_definitions
        (type,label,emoji,description,droits,couleur,couleur_bg,couleur_border,couleur_text,module,ordre)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
       ON CONFLICT (type) DO NOTHING RETURNING id`,
      [
        'mon_associe', 'Mon Associé', '💎',
        "Accès au module Mon Associé : publier des annonces de recherche de collaborations (associés, partenaires, bénévoles, investisseurs...) et candidater aux annonces publiées.",
        JSON.stringify(['Publier des annonces','Candidater aux annonces','Messagerie et coffre de documents dédiés']),
        '#2E74E0', '#EEF4FF', '#2E74E0', '#0F2A50', 'mon_associe', 1,
      ]
    );
    if (insRowsAssocie[0]) {
      const defId = insRowsAssocie[0].id;
      await pool.query("INSERT INTO accred_regles (accred_id,role,mode) VALUES ($1,'utilisateur','sur_demande')", [defId]);
      await pool.query("INSERT INTO accred_regles (accred_id,role,mode) VALUES ($1,'initiative','sur_demande')", [defId]);
      await pool.query("INSERT INTO accred_tarifs (accred_id,role,type_tarif,montant,devise,validation_admin) VALUES ($1,'utilisateur','gratuit',0,'EUR',1)", [defId]);
      await pool.query("INSERT INTO accred_tarifs (accred_id,role,type_tarif,montant,devise,validation_admin) VALUES ($1,'initiative','gratuit',0,'EUR',1)", [defId]);
      console.log('[pg-init] Accréditation "mon_associe" seedée (id=' + defId + ').');
    }
  } catch (e) { console.error('[pg-init migration] seed mon_associe:', e.message); }

  /* Fix-up idempotent (Postgres) : même correction que db.js si le premier déploiement
     avait tourné avec le bug mode='payant' / double INSERT accred_tarifs. */
  try {
    const { rows: uaRows } = await pool.query("SELECT id FROM accred_definitions WHERE type='utilisateur_abonne'");
    if (uaRows[0]) {
      const uaId = uaRows[0].id;
      const { rows: uaRegle } = await pool.query("SELECT id FROM accred_regles WHERE accred_id=$1 AND role='utilisateur'", [uaId]);
      if (!uaRegle[0]) await pool.query("INSERT INTO accred_regles (accred_id,role,mode) VALUES ($1,'utilisateur','automatique')", [uaId]);
      await pool.query("UPDATE accred_tarifs SET reduction_annuelle_pct=16.5 WHERE accred_id=$1 AND role='utilisateur' AND (reduction_annuelle_pct IS NULL OR reduction_annuelle_pct=0)", [uaId]);
    }
  } catch (e) { console.error('[pg-init migration] fixup utilisateur_abonne:', e.message); }

  /* ── Module Premium : tarification par catégorie/taille — miroir des seeds db.js
     (accred_tarifs_categorie / accred_tarifs_paliers), les tables elles-mêmes sont créées
     automatiquement par createMissingTables() (parsing générique des CREATE TABLE de db.js). */
  try {
    const { rows: initAbo } = await pool.query("SELECT id FROM accred_definitions WHERE type='initiative_abonne'");
    if (initAbo[0]) {
      const initAboId = initAbo[0].id;
      const { rows: catAsso } = await pool.query(
        "SELECT id FROM accred_tarifs_categorie WHERE accred_id=$1 AND role='initiative' AND categorie='association'", [initAboId]);
      if (!catAsso[0]) {
        await pool.query(
          "INSERT INTO accred_tarifs_categorie (accred_id,role,categorie,montant,devise,reduction_annuelle_pct) VALUES ($1,'initiative','association',12.99,'EUR',15)",
          [initAboId]);
        console.log('[pg-init] Tarif catégorie "association" seedé pour initiative_abonne.');
      }
      const { rows: paliers } = await pool.query("SELECT id FROM accred_tarifs_paliers WHERE accred_id=$1", [initAboId]);
      if (!paliers.length) {
        const PALIERS_ASSOCIATION = [
          ['Petite association', 0, 49], ['Association moyenne', 50, 500],
          ['Grande association', 501, 4999], ['Fédération', 5000, 49999],
          ['Organisation internationale', 50000, null],
        ];
        const PALIERS_ENTREPRISE = [
          ['Micro-entreprise', 1, 9], ['PME', 10, 49], ['Entreprise moyenne', 50, 249],
          ['Grande entreprise', 250, 999], ['Grand groupe', 1000, null],
        ];
        for (const [categorie, liste] of [['association', PALIERS_ASSOCIATION], ['entreprise', PALIERS_ENTREPRISE]]) {
          for (let i = 0; i < liste.length; i++) {
            const [label, min, max] = liste[i];
            await pool.query(
              `INSERT INTO accred_tarifs_paliers (accred_id,role,categorie,label,seuil_min,seuil_max,coefficient,ordre)
               VALUES ($1,'initiative',$2,$3,$4,$5,1,$6)`,
              [initAboId, categorie, label, min, max, i]);
          }
        }
        console.log('[pg-init] Paliers de taille seedés pour initiative_abonne.');
      }
    }
    const { rows: utilAbo } = await pool.query("SELECT id FROM accred_definitions WHERE type='utilisateur_abonne'");
    if (utilAbo[0]) {
      await pool.query("UPDATE accred_tarifs SET montant=3.99 WHERE accred_id=$1 AND role='utilisateur' AND montant=4.99", [utilAbo[0].id]);
    }
  } catch (e) { console.error('[pg-init migration] tarification Premium (catégorie/paliers):', e.message); }

  /* ── Module Accréditations : élargissement des CHECK constraints ──
     Bug réel : compte_accreditations.type / demandes_accreditation.type limitaient les
     valeurs à 2 types alors que le code en insère 4 (observatoire_diaspora, institutionnelle).
     Postgres nomme ses contraintes CHECK "<table>_<colonne>_check" par défaut. On les
     supprime (si présentes, best-effort) avant de les recréer plus larges / de les retirer. */
  const checkFixes = [
    { table: 'compte_accreditations', constraint: 'compte_accreditations_type_check', addBack: null },
    { table: 'demandes_accreditation', constraint: 'demandes_accreditation_type_check', addBack: null },
    { table: 'user_accreditations', constraint: 'user_accreditations_statut_check',
      addBack: "CHECK (statut IN ('active','suspendue','gelee','retiree','expiree'))" },
    { table: 'accred_demandes', constraint: 'accred_demandes_statut_check',
      addBack: "CHECK (statut IN ('brouillon','en_attente','deposee','en_cours_analyse','info_complementaire_demandee','approuvee','refusee'))" },
    { table: 'offres', constraint: 'offres_statut_check',
      addBack: "CHECK (statut IN ('brouillon','publiee','suspendue','cloturee','archivee'))" },
    /* Module Adhésions — délais de relance personnalisables (tâche #71) : niveau était
       limité à 4 valeurs fixes, désormais libre ("j14", "j-3"...). */
    { table: 'adhesion_relances', constraint: 'adhesion_relances_niveau_check', addBack: null },
    /* Module Adhésions — incrément 3 (2026-08-07) : statut "radié", fin définitive distincte
       de "suspendu" (réversible). */
    { table: 'adhesion_membres', constraint: 'adhesion_membres_statut_check',
      addBack: "CHECK (statut IN ('en_attente','a_jour','non_a_jour','suspendu','radie'))" },
    /* Module Adhésions — incrément 6 (2026-08-07) : sync Affiliations, 3 statuts en plus du
       workflow de demande simple (en_attente/accepte/refuse). */
    { table: 'initiative_membres', constraint: 'initiative_membres_statut_check',
      addBack: "CHECK (statut IN ('en_attente','accepte','refuse','suspendu','radie','expire'))" },
    /* Module "Administrateurs Junior" — ajout de la suspension manuelle (2026-08-14) : le CHECK
       sur admin_junior_journal.action, déjà en production avec 3 comptes réels créés, ne liste
       pas encore 'compte_suspendu'/'compte_reactive'. Même traitement. */
    { table: 'admin_junior_journal', constraint: 'admin_junior_journal_action_check',
      addBack: "CHECK (action IN ('permission_accordee','permission_revoquee','action_executee','identifiants_regeneres_cron','identifiants_regeneres_manuel','compte_verrouille','connexion_echouee','connexion_reussie','compte_suspendu','compte_reactive'))" },
    /* Module "Partenariat" (2026-08-14) : nouveau type de compte 'partenaire' (cahier des
       charges — soumission de projets à Diaspo'Actif + orientation vers des partenaires
       externes créés exclusivement par invitation à usage unique). Même piège que rencontré
       la veille avec 'administrateur_junior' (Module "Administrateurs Junior", 2026-08-13) :
       la contrainte existante sur users.role ne liste pas la nouvelle valeur — vérifié en
       local (SQLite) que le CHECK d'une table déjà créée bloque bel et bien l'insertion
       d'une valeur hors liste, CREATE TABLE IF NOT EXISTS ne suffit pas ici, contrairement à
       ce qu'on pourrait croire en observant 'officiel'/'institutionnel' (jamais réellement
       insérés dans users.role, juste comparés — le CHECK n'a jamais été testé pour eux).
       Fusionné en une seule entrée à jour (2026-08-19) : une première entrée ne listant que
       'administrateur_junior' existait ici, devenue redondante dès l'ajout de 'partenaire' le
       lendemain — elle échouait silencieusement (log d'erreur inoffensif mais bruyant) à
       chaque reparerSchema() une fois un compte partenaire réel créé, cette entrée-ci la
       remplaçant de toute façon immédiatement après dans la boucle. */
    { table: 'users', constraint: 'users_role_check',
      addBack: "CHECK (role IN ('utilisateur','initiative','administrateur','collectivite','administrateur_junior','partenaire'))" },
    /* Formulaires & Inscriptions -- Documents & médias : ajout de la vidéo (2026-09-09),
       la table avait déjà été créée en production avec seulement 'photo'/'pdf'. */
    { table: 'insc_fiches_medias', constraint: 'insc_fiches_medias_type_check',
      addBack: "CHECK (type IN ('photo','pdf','video'))" },
    /* Sondages (2026-11-05) : la page propose oui_non, texte_long, echelle_5, etoiles… mais la contrainte d'origine n'acceptait que 5 types
       ('choix_unique','choix_multiple','texte_libre','echelle','classement') -> création impossible. On la retire (aucune remise). */
    { table: 'sondage_questions', constraint: 'sondage_questions_type_check', addBack: null },
    /* Registre universel des transactions (2026-12-02) : wallet_ledger n'acceptait que 4 statuts,
       il faut désormais pouvoir enregistrer aussi les paiements échoués/expirés. */
    { table: 'wallet_ledger', constraint: 'wallet_ledger_statut_check',
      addBack: "CHECK (statut IN ('en_attente','valide','rembourse','annule','echoue'))" },
  ];
  for (const { table, constraint, addBack } of checkFixes) {
    try { await pool.query(`ALTER TABLE ${table} DROP CONSTRAINT IF EXISTS ${constraint}`); } catch (e) {
      console.error(`[pg-init migration] drop constraint ${constraint}:`, e.message);
    }
    if (addBack) {
      try { await pool.query(`ALTER TABLE ${table} ADD CONSTRAINT ${constraint} ${addBack}`); } catch (e) {
        console.error(`[pg-init migration] add constraint ${constraint}:`, e.message);
      }
    }
  }

  /* notifications.created_at — table créée avant que toPg() traduise datetime('now') en
     to_char(...) (voir server/db-pg.js). CREATE TABLE IF NOT EXISTS ne réapplique jamais un
     DEFAULT sur une table déjà existante, donc la colonne a gardé le DEFAULT Postgres brut
     "now()" : les nouvelles notifications stockent "YYYY-MM-DD HH:MM:SS.ffffff+00"
     (microsecondes + décalage UTC) au lieu du format texte SQLite attendu côté client
     (assets/app.js:fmtDateGlobal), d'où "Invalid Date" affiché. Sans risque : ne touche
     aucune ligne existante, seulement le DEFAULT appliqué aux futurs INSERT sans valeur
     explicite. Idempotent (ALTER COLUMN SET DEFAULT peut être rejoué sans effet de bord). */
  try {
    await pool.query(`ALTER TABLE notifications ALTER COLUMN created_at SET DEFAULT to_char(NOW(),'YYYY-MM-DD HH24:MI:SS')`);
  } catch (e) { console.error('[pg-init migration] notifications.created_at default:', e.message); }

  /* cagnotte_contributions.user_id — contribution invitée (2026-08-17) : une personne sans
     compte peut désormais participer (identité dans nom/prenom/email, colonnes ajoutées par
     ajouterColonnesManquantes ci-dessus). NOT NULL déjà en production sur les tables créées
     avant ce correctif — CREATE TABLE IF NOT EXISTS ne le retire jamais tout seul. Idempotent :
     DROP NOT NULL sur une colonne déjà nullable ne fait rien. */
  try {
    await pool.query(`ALTER TABLE cagnotte_contributions ALTER COLUMN user_id DROP NOT NULL`);
  } catch (e) { console.error('[pg-init migration] cagnotte_contributions.user_id nullable:', e.message); }

  /* wallet_ledger.user_id — registre universel des transactions (2026-12-02) : user_id désigne le
     vendeur/bénéficiaire, pas l'acheteur ; NULL quand le paiement est un revenu 100% plateforme
     sans vendeur (crédits Koffi, abonnements/accréditations). NOT NULL en production sur les
     bases créées avant ce correctif. Idempotent. */
  try {
    await pool.query(`ALTER TABLE wallet_ledger ALTER COLUMN user_id DROP NOT NULL`);
  } catch (e) { console.error('[pg-init migration] wallet_ledger.user_id nullable:', e.message); }

  /* ── Module "Avancement de mon initiative" — catalogue de critères ──
     Le seed de db.js (seedAvancementCriteres) ne s'exécute que via node:sqlite, jamais contre
     Postgres (même piège que les accréditations plus haut). Idempotent via ON CONFLICT (cle). */
  try {
    const DEFAUTS_AVANCEMENT = [
      ['production_offre', 'Production / Offre', "Le produit, service ou activité proposé est défini et prêt à être présenté."],
      ['immatriculation', 'Immatriculation de la structure', "Les démarches administratives de création officielle de la structure."],
      ['implantation_geo', 'Implantation géographique', "Le ou les lieux d'implantation de l'initiative sont identifiés."],
      ['business_plan', 'Business plan', "Le plan d'affaires (marché, stratégie, prévisionnel) est rédigé."],
      ['financement', 'Financement', "Le financement du projet est identifié et/ou sécurisé."],
      ['equipe', 'Équipe', "L'équipe fondatrice ou opérationnelle est constituée."],
      ['partenariats', 'Partenariats', "Des partenariats utiles au projet sont noués ou en discussion."],
      ['juridique_administratif', 'Aspects juridiques et administratifs', "Statuts, autorisations, assurances et obligations légales."],
      ['communication_visibilite', 'Communication et visibilité', "Présence en ligne, supports de communication, notoriété naissante."],
      ['premiers_clients', 'Premiers clients ou bénéficiaires', "Les premiers retours concrets du terrain (clients, usagers, bénéficiaires)."],
    ];
    for (let i = 0; i < DEFAUTS_AVANCEMENT.length; i++) {
      const [cle, titre, description] = DEFAUTS_AVANCEMENT[i];
      await pool.query(
        `INSERT INTO avancement_criteres (cle, titre, description, ordre) VALUES ($1,$2,$3,$4)
         ON CONFLICT (cle) DO NOTHING`,
        [cle, titre, description, i]
      );
    }
  } catch (e) { console.error('[pg-init migration] seed avancement_criteres:', e.message); }
}

async function seedPg(pool) {
  const crypto = require('crypto');
  /* Utiliser scrypt — même algo que auth.js */
  function hashPassword(pwd) {
    const salt = crypto.randomBytes(16).toString('hex');
    const hash = crypto.scryptSync(pwd, salt, 64).toString('hex');
    return { hash, salt };
  }

  const demoUsers = [
    { nom: "Diaspo'Actif Admin", prenom: null,       email: 'admin@diaspoactif.demo',              role: 'administrateur' },
    { nom: 'Jean K.',            prenom: 'Jean',      email: 'jean@diaspoactif.demo',               role: 'utilisateur' },
    { nom: 'Keïta',              prenom: 'Aminata',   email: 'aminata.keita@diaspoactif.demo',      role: 'utilisateur' },
    { nom: 'Diallo',             prenom: 'Ibrahim',   email: 'ibrahim.diallo@diaspoactif.demo',     role: 'utilisateur' },
    { nom: 'Bah',                prenom: 'Fatoumata', email: 'fatoumata.bah@diaspoactif.demo',      role: 'initiative' },
    { nom: 'Coulibaly',          prenom: 'Moussa',    email: 'moussa.coulibaly@diaspoactif.demo',   role: 'collectivite' },
  ];

  /* Vérifier si des utilisateurs existent déjà */
  const { rows: cnt } = await pool.query('SELECT COUNT(*)::int AS cnt FROM users');

  if (cnt[0].cnt === 0) {
    /* Première installation : créer tous les comptes démo */
    for (const u of demoUsers) {
      const { hash, salt } = hashPassword('Demo1234!');
      await pool.query(
        `INSERT INTO users (nom, prenom, email, password_hash, password_salt, role)
         VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT (email) DO NOTHING`,
        [u.nom, u.prenom, u.email, hash, salt, u.role]
      );
    }
  } else {
    /* Migration : re-hasher les mots de passe avec scrypt si nécessaire
       (corrige les anciens comptes hashés avec HMAC-SHA256) */
    for (const u of demoUsers) {
      const { hash, salt } = hashPassword('Demo1234!');
      await pool.query(
        `INSERT INTO users (nom, prenom, email, password_hash, password_salt, role)
         VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT (email) DO UPDATE SET password_hash=$4, password_salt=$5`,
        [u.nom, u.prenom, u.email, hash, salt, u.role]
      );
    }
  }

  // Comptes de démonstration : pas de vraie adresse email → déjà "vérifiés"
  await pool.query(`UPDATE users SET email_verifie=1 WHERE email LIKE '%@diaspoactif.demo'`).catch(()=>{});
  // Comptes de démonstration (connexion "Comptes test" + comptes créés par seed-comptes.js) :
  // jamais dans l'annuaire, les recherches ni les compteurs de membres — voir les clauses "is_demo"
  // du code. Ciblage précis par liste d'emails exacte (PAS un LIKE '%@diaspoactif.demo' large : ce
  // domaine est aussi partagé par d'autres comptes légitimes comme des mairies/préfectures ou de
  // vraies initiatives, qu'un LIKE trop large masquait par erreur — initiatives vidées de l'annuaire).
  // Reset complet puis réapplication à chaque cold start : état déterministe, jamais dépendant de
  // ce qu'un autre script a pu positionner avant.
  const emailsComptesTest = [
    ...demoUsers.map(u => u.email),
    // 'admin@diaspoactif.com' est l'email prévu par seed-comptes.js, mais n'existe pas en
    // production : le compte administrateur réel (id=4) a été créé avec contact@diaspoactif.com
    // (voir vitrine-admin-connexion.html) — sans cette entrée, l'UPDATE ci-dessous ne matchait
    // aucune ligne (silencieusement, via le .catch(()=>{}) plus bas) et la carte "Administrateur"
    // restait visible dans /api/annuaire/recherche malgré un seedPg() qui s'exécutait correctement.
    'admin@diaspoactif.com', 'contact@diaspoactif.com', 'test-utilisateur@diaspoactif.com',
    'test-initiative@diaspoactif.com', 'test-collectivite@diaspoactif.com',
  ];
  await pool.query(`UPDATE users SET is_demo=FALSE WHERE is_demo IS DISTINCT FROM FALSE`).catch(()=>{});
  await pool.query(
    `UPDATE users SET is_demo=TRUE WHERE email = ANY($1::text[])`,
    [emailsComptesTest]
  ).catch(()=>{});

  // Initialise le compteur de visites
  await pool.query(
    `INSERT INTO counters (key, value) VALUES ('visits', 0) ON CONFLICT (key) DO NOTHING`
  );

  // Initialise platform_wallet et da_id_counter (id=1) — idempotent, requis dès la création des tables
  await pool.query(`INSERT INTO platform_wallet (id, total_commissions, total_transactions) VALUES (1, 0, 0) ON CONFLICT (id) DO NOTHING`).catch(()=>{});
  await pool.query(`INSERT INTO da_id_counter (id, last_value) VALUES (1, 0) ON CONFLICT (id) DO NOTHING`).catch(()=>{});

  // Données démo — initiative pour fatoumata.bah
  const { rows: [fatou] } = await pool.query(`SELECT id FROM users WHERE email='fatoumata.bah@diaspoactif.demo'`);
  if (fatou) {
    await pool.query(`
      INSERT INTO initiatives (owner_user_id, nom, slug, domaine, description, pays, ville, vues)
      VALUES ($1, 'Diaspora Santé Africa', 'diaspora-sante-africa',
              'Santé', 'Initiative dédiée à l''amélioration de l''accès aux soins pour la diaspora africaine et les communautés locales.',
              'France', 'Paris', 128)
      ON CONFLICT (slug) DO NOTHING
    `, [fatou.id]).catch(() => {});
  }

  // Données démo — profil ambassade pour moussa.coulibaly
  const { rows: [moussa] } = await pool.query(`SELECT id FROM users WHERE email='moussa.coulibaly@diaspoactif.demo'`);
  if (moussa) {
    await pool.query(`
      INSERT INTO ambassade_profil (user_id, nom_officiel, pays_represente, description, site_web)
      VALUES ($1, 'Ambassade de Guinée en France', 'Guinée',
              'Représentation diplomatique officielle de la République de Guinée en France.',
              'https://ambassade-guinee.fr')
      ON CONFLICT (user_id) DO NOTHING
    `, [moussa.id]).catch(() => {});
  }
}

module.exports = pgInit;
module.exports.reparerSchema = reparerSchema;

/* Colonnes attendues par le schema, exposees pour le controle post-deploiement.
   migratePg() les applique au demarrage, mais uniquement lors d'un demarrage a froid ET si
   le verrou consultatif est libre : une instance qui ne l'obtient pas sert les requetes avec
   l'ancien schema. Une migration non jouee etait donc INVISIBLE — elle ne se manifestait que
   par une erreur 500 au premier enregistrement touchant une colonne manquante.
   /api/admin/schema-check compare cette liste au schema reel pour rendre l'ecart verifiable
   immediatement apres un deploiement. */
module.exports.colonnesAttendues = function colonnesAttendues() {
  return COLONNES_MIGRATION;
};
