/* ===========================================================
   DIASPO'ACTIF — Couche base de données
   En production (DATABASE_URL définie) : PostgreSQL via Neon
   En développement local : SQLite via node:sqlite
   =========================================================== */

/* Génération du DS-ID — DÉFINIE UNE SEULE FOIS, partagée entre local et production.
   Avant cette refonte, la production utilisait un repli séparé écrit ici même
   (Math.random(), format "DS-XXXXXX" sur 9 caractères) tandis que le local utilisait
   une fonction différente plus bas dans ce fichier (format "DAS-XXXX-XXXX-XXXX").
   Deux implémentations divergentes pour la même donnée de sécurité critique — l'une
   nettement plus faible que l'autre. Une seule fonction désormais, utilisée par les
   deux environnements : 10 caractères, alphabet [A-Z0-9], generation cryptographique
   (crypto.randomInt, pas Math.random() qui n'est pas un generateur sûr). L'unicité
   est vérifiée au point d'appel réel (server/index.js, à la création à la volée),
   via db.prepare(...) qui fonctionne déjà de façon identique sur les deux moteurs
   à cet endroit du code — sauf pour le rattrapage local ci-dessous (backfillDsIds),
   qui ne s'exécute jamais en production et embarque donc sa propre vérification. */
const crypto = require('node:crypto');
/* Sans le chiffre 0 ni la lettre O (2026-11-01, demande explicite : « les gens sont un peu perdus » entre les deux). Les codes déjà émis ne changent pas. */
const DS_ID_ALPHABET = 'ABCDEFGHIJKLMNPQRSTUVWXYZ123456789';
function sharedGenerateDsId() {
  let out = '';
  for (let i = 0; i < 10; i++) out += DS_ID_ALPHABET[crypto.randomInt(DS_ID_ALPHABET.length)];
  return out;
}

if (process.env.DATABASE_URL) {
  const pg = require('./db-pg');
  module.exports = pg;
  module.exports.backfillOfficialFollow = () => {};
  /* DA-ID de production : 8 caractères, sans le chiffre 0 ni la lettre O (même règle que le DS-ID) ; les identifiants déjà attribués ne changent pas. */
  module.exports.generateDaId = () => { let out = ''; for (let i = 0; i < 8; i++) out += DS_ID_ALPHABET[crypto.randomInt(DS_ID_ALPHABET.length)]; return out; };
  module.exports.generateDsId = sharedGenerateDsId;
  return;
}

const { DatabaseSync } = require("node:sqlite");
const path = require("node:path");

const IS_PROD = process.env.VERCEL || process.env.NODE_ENV === "production";
/* DIASPOACTIF_TEST_DB_PATH (2026-09-01) : permet à un test d'intégration de démarrer le
   serveur contre un fichier SQLite isolé (ex. un temp file) au lieu de la base de dev
   partagée — jamais utilisé en dehors des tests, absent => comportement strictement
   inchangé. Voir tests/cagnotte-acces.test.js. */
const DB_PATH = process.env.DIASPOACTIF_TEST_DB_PATH || (IS_PROD ? "/tmp/diaspoactif.db" : path.join(__dirname, "diaspoactif.db"));
const db = new DatabaseSync(DB_PATH);

db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    nom TEXT NOT NULL,
    prenom TEXT,
    email TEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    password_salt TEXT NOT NULL,
    -- Identifiant Google STABLE (claim "sub" du jeton d'identité), pour « Continuer avec Google ».
    -- Surtout pas l'e-mail : celui d'un compte Google peut changer, "sub" jamais.
    -- (Pas d'accent grave dans ce commentaire : il vit dans un littéral de gabarit JavaScript.)
    -- NULL = compte créé par mot de passe seul. Voir server/auth-google.js.
    google_sub TEXT,
    -- 'officiel'/'institutionnel' sont déjà utilisés en prod hors de cette liste (rôles consolidés
    -- vers administrateur/collectivite) sans problème : CREATE TABLE IF NOT EXISTS ne touche jamais
    -- une table existante, donc ce CHECK n'est vérifié qu'à la toute première création de la table.
    role TEXT NOT NULL CHECK(role IN ('utilisateur','initiative','administrateur','collectivite','administrateur_junior','partenaire')),
    ville TEXT,
    pays TEXT,
    adresse TEXT,
    code_postal TEXT,
    telephone TEXT,
    date_naissance TEXT,
    nationalite1 TEXT,
    nationalite2 TEXT,
    nationalite3 TEXT,
    region TEXT,
    departement TEXT,
    centres_interet TEXT DEFAULT '[]',
    situation_pro TEXT,
    type_institution TEXT,
    statut_verification TEXT DEFAULT 'auto',
    profil_json         TEXT DEFAULT '{}',
    privacy_json        TEXT DEFAULT '{}',
    bio                 TEXT,
    photo_url           TEXT,
    banner_url          TEXT,
    titre_pro           TEXT,
    competences         TEXT DEFAULT '[]',
    experiences         TEXT DEFAULT '[]',
    theme_couleur       TEXT DEFAULT 'ocean',
    is_verified         INTEGER DEFAULT 0,
    is_official         INTEGER DEFAULT 0,
    nb_connexions       INTEGER DEFAULT 0,
    pwa_prompt_dismiss  INTEGER DEFAULT 0,
    temoignage_statut   TEXT DEFAULT 'non_demande' CHECK(temoignage_statut IN ('non_demande','en_attente','fourni','refuse')),
    temoignage_derniere_demande TEXT,
    demo_vue                INTEGER DEFAULT 0,
    created_at TEXT DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS initiatives (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    slug TEXT UNIQUE,
    nom TEXT NOT NULL,
    sigle TEXT,
    pays TEXT,
    region TEXT,
    ville TEXT,
    zone TEXT,
    nationalite1 TEXT,
    nationalite2 TEXT,
    nationalites_concernees TEXT DEFAULT '[]',
    nationalite_unique INTEGER DEFAULT 0,
    origine1 TEXT,
    origine2 TEXT,
    rayonnement TEXT DEFAULT 'locale',
    domaine TEXT,
    domaines_secondaires_json TEXT DEFAULT '[]',
    /* Villes/pays d'implantation (2026-08-30, demande explicite) : distincts du siège
       (ville/pays "classiques" déjà existants) — une initiative peut être implantée dans
       plusieurs villes/pays à la fois. Sert à signaler une expansion d'activité (notification
       aux abonnés quand une nouvelle entrée est ajoutée, voir PUT /api/initiatives/:id/vitrine). */
    villes_implantation_json TEXT DEFAULT '[]',
    pays_implantation_json TEXT DEFAULT '[]',
    type TEXT,
    /* Statut de création (voir "Statut de l'initiative") : 'en_creation' tant que la structure
       n'est pas officiellement créée (infos administratives facultatives, compte utilisable
       immédiatement), 'existante' une fois la structure officiellement créée. */
    statut_creation TEXT DEFAULT 'existante',
    denomination_officielle TEXT,
    forme_juridique TEXT,
    date_creation_structure TEXT,
    /* Uniquement pour statut_creation='en_creation' : quand le porteur a commencé les
       démarches, distinct de date_creation_structure qui suppose une structure déjà créée. */
    date_debut_creation TEXT,
    /* Module "Avancement de mon initiative" — le % global est toujours public dès que le
       module est utilisé (statut_creation='en_creation') ; ce booléen contrôle en plus la
       publication du détail (critères/notes/descriptions), jamais des commentaires privés. */
    avancement_detail_public INTEGER DEFAULT 0,
    /* Statut de l'initiative — rappel mensuel automatique tant que statut_creation='en_creation'
       (cron /api/cron/avancement-initiative-relances). Une seule colonne suffit ici (pas de
       paliers comme le Premium) : on compare juste au mois calendaire courant pour éviter les
       doublons si le cron est rejoué. */
    relance_avancement_mensuelle_le TEXT,
    numero_fiscal TEXT,
    genre_responsable TEXT,
    tel_responsable_2 TEXT,
    tel_responsable_3 TEXT,
    membres INTEGER DEFAULT 0,
    vues INTEGER DEFAULT 0,
    abonnes INTEGER DEFAULT 0,
    description TEXT,
    mission TEXT,
    historique TEXT,
    site_web TEXT,
    reseaux_sociaux TEXT DEFAULT '{}',
    galerie_json TEXT DEFAULT '[]',
    lat REAL,
    lon REAL,
    adresse TEXT,
    code_postal TEXT,
    objectifs TEXT,
    pays_intervention TEXT DEFAULT '[]',
    logo_url TEXT,
    nom_responsable TEXT,
    prenom_responsable TEXT,
    fonction_responsable TEXT,
    email_responsable TEXT,
    tel_responsable TEXT,
    owner_user_id INTEGER,
    abonnement_actif INTEGER DEFAULT 0,
    created_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(owner_user_id) REFERENCES users(id)
  );

  CREATE TABLE IF NOT EXISTS user_follows (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    follower_id INTEGER NOT NULL,
    followed_id INTEGER NOT NULL,
    created_at TEXT DEFAULT (datetime('now')),
    UNIQUE(follower_id, followed_id),
    FOREIGN KEY(follower_id) REFERENCES users(id),
    FOREIGN KEY(followed_id) REFERENCES users(id)
  );

  CREATE TABLE IF NOT EXISTS abonnements (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    initiative_id INTEGER NOT NULL,
    created_at TEXT DEFAULT (datetime('now')),
    UNIQUE(user_id, initiative_id),
    FOREIGN KEY(user_id) REFERENCES users(id),
    FOREIGN KEY(initiative_id) REFERENCES initiatives(id)
  );

  /* Demande d'adhésion self-service (bouton "Adhérer", réservé aux Associations/ONG) — version
     volontairement simple : une demande en attente que le propriétaire valide/refuse depuis son
     tableau de bord. Distincte du module "Adhésions" (adhesion_formules/adhesion_membres, Premium,
     avec cotisation et paiement) : ce module-ci pourra brancher dessus plus tard, mais fonctionne
     dès maintenant même pour une association qui n'a rien configuré côté paiement. */
  CREATE TABLE IF NOT EXISTS initiative_adhesion_demandes (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    initiative_id INTEGER NOT NULL,
    user_id       INTEGER NOT NULL,
    statut        TEXT NOT NULL DEFAULT 'en_attente' CHECK(statut IN ('en_attente','acceptee','refusee')),
    created_at    TEXT DEFAULT (datetime('now')),
    updated_at    TEXT DEFAULT (datetime('now')),
    UNIQUE(initiative_id, user_id),
    FOREIGN KEY(initiative_id) REFERENCES initiatives(id) ON DELETE CASCADE,
    FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  /* ===== ABONNEMENTS AUX PROFILS PUBLICS COLLECTIVITÉ ===== */
  CREATE TABLE IF NOT EXISTS abonnements_collectivite (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    collectivite_id INTEGER NOT NULL,
    prefs TEXT DEFAULT 'toutes',
    created_at TEXT DEFAULT (datetime('now')),
    UNIQUE(user_id, collectivite_id),
    FOREIGN KEY(user_id) REFERENCES users(id),
    FOREIGN KEY(collectivite_id) REFERENCES users(id)
  );

  CREATE TABLE IF NOT EXISTS formations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    titre TEXT NOT NULL,
    type_formation TEXT,
    organisme TEXT,
    domaine TEXT,
    nationalite TEXT,
    langue TEXT DEFAULT 'Français',
    niveau TEXT,
    description TEXT,
    prix REAL DEFAULT 0,
    gratuit INTEGER DEFAULT 1,
    duree TEXT,
    places INTEGER,
    initiative_id INTEGER,
    owner_user_id INTEGER,
    created_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(initiative_id) REFERENCES initiatives(id),
    FOREIGN KEY(owner_user_id) REFERENCES users(id)
  );

  /* Besoins en formation exprimés par la communauté (avant qu'un formateur ne crée le contenu) */
  CREATE TABLE IF NOT EXISTS formation_besoins (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    titre TEXT NOT NULL,
    domaine TEXT,
    description TEXT,
    statut TEXT NOT NULL DEFAULT 'ouvert' CHECK(statut IN ('ouvert','en_cours','satisfait','clos')),
    created_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(user_id) REFERENCES users(id)
  );

  CREATE TABLE IF NOT EXISTS formation_favoris (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    formation_id INTEGER NOT NULL,
    created_at TEXT DEFAULT (datetime('now')),
    UNIQUE(user_id, formation_id),
    FOREIGN KEY(user_id) REFERENCES users(id),
    FOREIGN KEY(formation_id) REFERENCES formations(id)
  );

  CREATE TABLE IF NOT EXISTS formation_besoins_votes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    besoin_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    commentaire TEXT,
    created_at TEXT DEFAULT (datetime('now')),
    UNIQUE(besoin_id, user_id),
    FOREIGN KEY(besoin_id) REFERENCES formation_besoins(id),
    FOREIGN KEY(user_id) REFERENCES users(id)
  );

  CREATE TABLE IF NOT EXISTS actualites (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    titre TEXT NOT NULL,
    source TEXT,
    date_pub TEXT,
    resume TEXT,
    owner_user_id INTEGER,
    created_at TEXT DEFAULT (datetime('now'))
  );
  /* Purge des lignes de démonstration (2026-09-10, demande explicite : "ces informations sont
     fictives, retire-les") — aucune route de création n'existe pour cette table (confirmé par
     recherche dans server/index.js) : les seules lignes jamais insérées viennent de server/seed.js,
     jamais d'un vrai utilisateur. Vide la table à chaque démarrage plutôt qu'un DELETE ponctuel
     manuel sur la base de production — self-healing, sans effet dès la première exécution. */
  DELETE FROM actualites;

  CREATE TABLE IF NOT EXISTS evenements (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    titre TEXT NOT NULL,
    organisateur TEXT,
    date_evt TEXT,
    lieu TEXT,
    statut TEXT,
    owner_user_id INTEGER,
    created_at TEXT DEFAULT (datetime('now'))
  );

  /* ===== MODULE CAGNOTTE — Phase 1 (socle) =====
     statut_manuel : NULL (rien de particulier) | 'pausee' | 'cloturee' — override manuel du
     créateur, prioritaire sur le statut calculé depuis les dates (voir calculerStatutCagnotte
     côté serveur). est_publiee distingue le brouillon (jamais montré publiquement) du reste. */
  CREATE TABLE IF NOT EXISTS cagnottes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    slug TEXT UNIQUE,
    owner_user_id INTEGER NOT NULL,
    initiative_id INTEGER,
    titre TEXT NOT NULL,
    description TEXT,
    categorie TEXT,
    image_url TEXT,
    /* Association avec un événement (Phase 2 point 2) — facultative, un événement peut avoir
       plusieurs cagnottes liées. Affichée sur la page de l'événement avec un bouton participer. */
    evenement_id INTEGER,
    /* Dons récurrents/occasionnels (2026-09-28, demande explicite) — type_don distingue la
       cagnotte-objectif historique ('campagne', défaut) des deux modes simplifiés 'recurrent'
       (abonnement Stripe, voir recurrence_periodicite) et 'occasionnel' (paiement unique,
       éventuellement lié à une fiche d'inscription via insc_fiche_id). est_vedette : un seul don
       affiché "partout" par owner_user_id (appliqué par PATCH .../vedette, jamais écrit ailleurs). */
    type_don TEXT DEFAULT 'campagne',
    recurrence_periodicite TEXT,
    est_vedette INTEGER DEFAULT 0,
    insc_fiche_id INTEGER,
    objectif_montant REAL,
    devise TEXT DEFAULT 'EUR',
    date_debut TEXT,
    date_fin TEXT,
    est_publiee INTEGER DEFAULT 0,
    statut_manuel TEXT,
    visibilite TEXT DEFAULT 'publique' CHECK(visibilite IN ('publique','privee')),
    montant_collecte REAL DEFAULT 0,
    nb_contributeurs INTEGER DEFAULT 0,
    /* Compteur de vues de la page publique (Phase 2 point 7, statistiques : taux de
       conversion = contributeurs distincts / vues). Incrémenté sur GET public/:slug,
       jamais pour le propriétaire consultant sa propre cagnotte. */
    vues INTEGER DEFAULT 0,
    /* Préférences d'affichage public du créateur — indépendantes du choix individuel de chaque
       participant (anonyme ou non) : un participant anonyme n'est jamais nommé, quoi qu'il arrive. */
    afficher_participants INTEGER DEFAULT 1,
    afficher_montants INTEGER DEFAULT 1,
    /* Rappel "fin proche" au créateur (Phase 2 point 4, cron /api/cron/cagnotte-fin-proche) —
       une seule notification par cagnotte, jamais renvoyée même si le cron est rejoué. */
    relance_fin_proche_le TEXT,
    created_at TEXT DEFAULT (datetime('now')),
    updated_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(owner_user_id) REFERENCES users(id),
    FOREIGN KEY(initiative_id) REFERENCES initiatives(id)
  );

  /* Participants autorisés d'une cagnotte privée — ajout manuel (Phase 1). */
  CREATE TABLE IF NOT EXISTS cagnotte_participants_autorises (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    cagnotte_id INTEGER NOT NULL,
    user_id INTEGER,
    email TEXT,
    created_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(cagnotte_id) REFERENCES cagnottes(id),
    FOREIGN KEY(user_id) REFERENCES users(id)
  );

  /* Co-organisateurs (Phase 2 point 6) — plusieurs gestionnaires par cagnotte, droits
     différenciés. "administrateur" : modifier/publier/consulter les paiements, comme le
     créateur. "communication" : publier des nouvelles uniquement (voir cagnotte_actualites). */
  CREATE TABLE IF NOT EXISTS cagnotte_co_organisateurs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    cagnotte_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    role TEXT NOT NULL DEFAULT 'communication' CHECK(role IN ('administrateur','communication')),
    invite_par_user_id INTEGER,
    created_at TEXT DEFAULT (datetime('now')),
    UNIQUE(cagnotte_id, user_id),
    FOREIGN KEY(cagnotte_id) REFERENCES cagnottes(id),
    FOREIGN KEY(user_id) REFERENCES users(id)
  );

  /* Actualités d'une cagnotte (Phase 2 point 8) — nouvelles publiées par le créateur ou un
     co-organisateur "communication", visibles sur la page publique. */
  CREATE TABLE IF NOT EXISTS cagnotte_actualites (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    cagnotte_id INTEGER NOT NULL,
    auteur_user_id INTEGER,
    contenu TEXT NOT NULL,
    image_url TEXT,
    created_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(cagnotte_id) REFERENCES cagnottes(id),
    FOREIGN KEY(auteur_user_id) REFERENCES users(id)
  );

  /* Invitations par e-mail à une cagnotte (personne sans compte Diaspo'Actif) — même standard
     de sécurité que partenariat_invitations (voir server/cagnotte-invitations.js) : seul le
     hash SHA-256 du token est stocké, jamais le token en clair. Statuts : 'envoyee' (e-mail
     parti, pas encore ouverte) → 'ouverte' (lien cliqué au moins une fois) → 'participee' (une
     contribution payée lui a été rattachée, via contribution_id) ; 'expiree' calculée à la
     lecture (voir appliquerExpiration), jamais recalculée en 'expiree' une fois 'participee'.
     Contrairement à partenariat_invitations (usage unique), plusieurs visites/tentatives
     restent possibles avant le paiement réel — seule l'expiration bloque vraiment. */
  CREATE TABLE IF NOT EXISTS cagnotte_invitations (
    id                  INTEGER PRIMARY KEY AUTOINCREMENT,
    cagnotte_id         INTEGER NOT NULL,
    email               TEXT NOT NULL,
    message_personnalise TEXT,
    token_hash          TEXT NOT NULL UNIQUE,
    statut              TEXT NOT NULL DEFAULT 'envoyee' CHECK(statut IN ('envoyee','ouverte','participee','expiree')),
    expire_at           TEXT NOT NULL,
    invite_par_user_id  INTEGER NOT NULL,
    contribution_id     INTEGER,
    ouverte_at          TEXT,
    created_at          TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(cagnotte_id) REFERENCES cagnottes(id),
    FOREIGN KEY(invite_par_user_id) REFERENCES users(id),
    FOREIGN KEY(contribution_id) REFERENCES cagnotte_contributions(id)
  );
  CREATE INDEX IF NOT EXISTS idx_cagnotte_invitations_cagnotte ON cagnotte_invitations(cagnotte_id);

  /* Contributions (paiements) à une cagnotte — Phase 1 "Participation + paiement".
     user_id nullable + nom/prenom/email (incrément "contribution invitée", 2026-08-17) : une
     personne sans compte Diaspo'Actif peut participer directement, son identité vient alors de
     ces 3 colonnes plutôt que du compte — même modèle que adhesion_membres.linked_user_id NULL,
     déjà en production depuis le 2026-08-08. */
  CREATE TABLE IF NOT EXISTS cagnotte_contributions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    cagnotte_id INTEGER NOT NULL,
    user_id INTEGER,
    nom TEXT,
    prenom TEXT,
    email TEXT,
    montant REAL NOT NULL,
    devise TEXT DEFAULT 'EUR',
    anonyme INTEGER DEFAULT 0,
    message TEXT,
    statut TEXT DEFAULT 'en_attente' CHECK(statut IN ('en_attente','paye','echoue','rembourse')),
    stripe_session_id TEXT,
    /* Don récurrent (2026-09-28) — identifie l'abonnement Stripe ; même rôle que
       adhesion_paiements.stripe_subscription_id. Une ligne par facture (jamais un UPDATE de la
       1ère ligne), voir le webhook invoice.payment_succeeded. */
    stripe_subscription_id TEXT,
    created_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(cagnotte_id) REFERENCES cagnottes(id),
    FOREIGN KEY(user_id) REFERENCES users(id)
  );

  /* ===== FORMULAIRES D'INSCRIPTION (2026-08-15) =====
     Constructeur générique de formulaires (événement/rencontre/conférence/formation/networking/
     forum/projet/initiative/autre) — module INDÉPENDANT de evenements_participants (RSVP léger
     réservé aux comptes) et de event_inscriptions_securisees (inscription liée à un compte D'A) :
     décision actée avec l'utilisateur, aucune fusion, juste des liens optionnels ci-dessous.
     L'option "Faire un don" LIE une cagnotte existante plutôt que de dupliquer le paiement. */
  CREATE TABLE IF NOT EXISTS formulaires_inscription (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    owner_user_id INTEGER NOT NULL,
    nom TEXT NOT NULL,
    type TEXT,
    date_evt TEXT,
    heure_debut TEXT,
    heure_fin TEXT,
    lieu TEXT,
    adresse TEXT,
    description TEXT,
    affiche_url TEXT,
    organisateur TEXT,
    statut TEXT NOT NULL DEFAULT 'brouillon' CHECK(statut IN ('brouillon','ouvert','ferme','archive')),
    date_ouverture_inscriptions TEXT,
    date_fermeture_inscriptions TEXT,
    places_max INTEGER,
    validation_auto INTEGER NOT NULL DEFAULT 1,
    annulation_autorisee INTEGER NOT NULL DEFAULT 1,
    confirmation_auto INTEGER NOT NULL DEFAULT 1,
    autoriser_projet INTEGER NOT NULL DEFAULT 0,
    don_active INTEGER NOT NULL DEFAULT 0,
    cagnotte_id INTEGER,
    evenement_id INTEGER,
    initiative_id INTEGER,
    champs_custom_json TEXT DEFAULT '[]',
    slug TEXT UNIQUE,
    created_at TEXT DEFAULT (datetime('now')),
    updated_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(owner_user_id) REFERENCES users(id),
    FOREIGN KEY(cagnotte_id) REFERENCES cagnottes(id),
    FOREIGN KEY(evenement_id) REFERENCES evenements(id),
    FOREIGN KEY(initiative_id) REFERENCES initiatives(id)
  );
  CREATE INDEX IF NOT EXISTS idx_formulaires_owner ON formulaires_inscription(owner_user_id);
  CREATE INDEX IF NOT EXISTS idx_formulaires_statut ON formulaires_inscription(statut);

  /* Une inscription = un participant. user_id nullable : même pattern "invité" que les
     adhésions/cagnottes (nom+email/téléphone de repli, fusion possible après création de
     compte). reponses_json porte les champs conditionnels par type de participation + les
     champs custom du formulaire (même format que adhesion_membres.reponses_json). */
  CREATE TABLE IF NOT EXISTS formulaire_inscriptions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    formulaire_id INTEGER NOT NULL,
    reference TEXT UNIQUE,
    user_id INTEGER,
    nom TEXT NOT NULL,
    prenom TEXT NOT NULL,
    profession TEXT,
    telephone TEXT,
    email TEXT,
    adresse TEXT,
    observation TEXT,
    type_participation TEXT NOT NULL DEFAULT 'participant' CHECK(type_participation IN ('participant','benevole','intervenant','exposant')),
    reponses_json TEXT DEFAULT '{}',
    presente_projet INTEGER NOT NULL DEFAULT 0,
    projet_nom TEXT,
    projet_description TEXT,
    projet_objectifs TEXT,
    projet_photos_json TEXT DEFAULT '[]',
    projet_video_url TEXT,
    projet_pdf_url TEXT,
    statut TEXT NOT NULL DEFAULT 'inscrit' CHECK(statut IN ('inscrit','confirme','present','absent','annule')),
    qr_payload TEXT,
    ip_creation TEXT,
    created_at TEXT DEFAULT (datetime('now')),
    updated_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(formulaire_id) REFERENCES formulaires_inscription(id),
    FOREIGN KEY(user_id) REFERENCES users(id)
  );
  CREATE INDEX IF NOT EXISTS idx_form_insc_formulaire ON formulaire_inscriptions(formulaire_id);
  CREATE INDEX IF NOT EXISTS idx_form_insc_reference ON formulaire_inscriptions(reference);
  CREATE INDEX IF NOT EXISTS idx_form_insc_statut ON formulaire_inscriptions(statut);
  /* ⚠️ Les deux tables ci-dessus (formulaires_inscription / formulaire_inscriptions) sont
     INERTES depuis le 2026-09-08 (commit 213ab1d) : plus aucune route ni page ne les utilise.
     Conservées uniquement pour ne pas perdre d'éventuelles inscriptions déjà enregistrées.
     Le module "Formulaires & Inscriptions Événementielles" est reconstruit ci-dessous avec un
     schéma volontairement différent (multi-types, multi-événements, tarifs/quotas/champs par
     type) — voir le cahier des charges complet fourni par l'utilisateur le 2026-09-08. */

  /* ===== FORMULAIRES & INSCRIPTIONS ÉVÉNEMENTIELLES v2 (2026-09-08) =====
     Architecture : Fiche → (N événements liés) → N Types d'inscription → N Champs par type →
     Inscriptions. Rattachement à la table evenements (module Programmation), jamais events
     (Billetterie) — même choix que l'ancien module, pour ne pas mélanger deux logiques de
     paiement distinctes. Priorité 1 (fondations) + confirmation/QR ; paiement réel, gel J+5,
     contrôle entrée/sortie, communication ciblée : passes suivantes. */
  CREATE TABLE IF NOT EXISTS insc_fiches (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    owner_user_id INTEGER NOT NULL,
    initiative_id INTEGER,
    nom TEXT NOT NULL,
    slug TEXT UNIQUE,
    description TEXT,
    affiche_url TEXT,
    organisateur TEXT,
    contact_nom TEXT, contact_email TEXT, contact_telephone TEXT,
    statut TEXT NOT NULL DEFAULT 'brouillon' CHECK(statut IN ('brouillon','programmee','publiee','suspendue','fermee','archivee')),
    date_ouverture_inscriptions TEXT, date_fermeture_inscriptions TEXT,
    visibilite TEXT NOT NULL DEFAULT 'public' CHECK(visibilite IN ('public','membres','prive','invitation')),
    code_acces TEXT,
    gele_le TEXT, gele_motif TEXT,
    sponsors_json TEXT DEFAULT '[]', partenaires_json TEXT DEFAULT '[]',
    /* « Fiche partagée » (2026-10-08, demande explicite) : volontairement SANS contrainte
       FOREIGN KEY sur fiche_origine_id (une référence purement informative, pour le badge
       "Partagée N fois" sur l'originale — jamais pour l'intégrité) afin que l'originale, ma
       trace d'envoi et la copie reçue restent 3 fiches totalement indépendantes ; supprimer
       n'importe laquelle des trois ne doit jamais impacter les deux autres. Voir
       partage_role (NULL normale / 'envoi_trace' / 'reception') et partage_accepte (la copie
       reçue n'apparaît dans la liste principale du destinataire qu'une fois acceptée). */
    partage_role TEXT, partage_contact_nom TEXT, partage_le TEXT, partage_accepte INTEGER DEFAULT 0, fiche_origine_id INTEGER,
    created_at TEXT DEFAULT (datetime('now')), updated_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(owner_user_id) REFERENCES users(id),
    FOREIGN KEY(initiative_id) REFERENCES initiatives(id)
  );
  CREATE INDEX IF NOT EXISTS idx_insc_fiches_owner ON insc_fiches(owner_user_id);
  CREATE INDEX IF NOT EXISTS idx_insc_fiches_statut ON insc_fiches(statut);

  /* Une fiche peut couvrir plusieurs événements (cahier des charges, annexe §9-14) */
  CREATE TABLE IF NOT EXISTS insc_fiches_evenements (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    fiche_id INTEGER NOT NULL,
    evenement_id INTEGER NOT NULL,
    UNIQUE(fiche_id, evenement_id),
    FOREIGN KEY(fiche_id) REFERENCES insc_fiches(id),
    FOREIGN KEY(evenement_id) REFERENCES evenements(id)
  );

  CREATE TABLE IF NOT EXISTS insc_types (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    fiche_id INTEGER NOT NULL,
    cle TEXT NOT NULL,
    label TEXT NOT NULL,
    description TEXT,
    icone TEXT,
    actif INTEGER NOT NULL DEFAULT 1,
    gratuit INTEGER NOT NULL DEFAULT 1,
    prix REAL,
    places_max INTEGER,
    liste_attente_active INTEGER NOT NULL DEFAULT 0,
    validation_auto INTEGER NOT NULL DEFAULT 1,
    date_ouverture TEXT, date_fermeture TEXT,
    ordre INTEGER DEFAULT 0,
    created_at TEXT DEFAULT (datetime('now')), updated_at TEXT DEFAULT (datetime('now')),
    UNIQUE(fiche_id, cle),
    FOREIGN KEY(fiche_id) REFERENCES insc_fiches(id)
  );
  CREATE INDEX IF NOT EXISTS idx_insc_types_fiche ON insc_types(fiche_id);

  /* Formulaire dynamique propre à CHAQUE type (cahier des charges §10). condition_json permet
     la logique conditionnelle (§12) : {champ_source, operateur, valeur} évaluée côté client
     (affichage) ET revalidée côté serveur à la soumission. */
  CREATE TABLE IF NOT EXISTS insc_champs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    type_id INTEGER NOT NULL,
    nom TEXT NOT NULL,
    libelle TEXT NOT NULL,
    description_aide TEXT,
    type_champ TEXT NOT NULL,
    obligatoire INTEGER NOT NULL DEFAULT 0,
    actif INTEGER NOT NULL DEFAULT 1,
    position INTEGER DEFAULT 0,
    valeur_defaut TEXT, placeholder TEXT,
    options_json TEXT DEFAULT '[]',
    regle_validation TEXT,
    condition_json TEXT,
    created_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(type_id) REFERENCES insc_types(id)
  );
  CREATE INDEX IF NOT EXISTS idx_insc_champs_type ON insc_champs(type_id);

  CREATE TABLE IF NOT EXISTS insc_inscriptions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    fiche_id INTEGER NOT NULL,
    type_id INTEGER NOT NULL,
    evenement_id INTEGER,
    user_id INTEGER,
    reference TEXT UNIQUE,
    nom TEXT NOT NULL, prenom TEXT NOT NULL, email TEXT, telephone TEXT,
    reponses_json TEXT DEFAULT '{}',
    statut TEXT NOT NULL DEFAULT 'inscrit' CHECK(statut IN ('inscrit','confirme','present','absent','annule','liste_attente')),
    statut_paiement TEXT NOT NULL DEFAULT 'non_concerne' CHECK(statut_paiement IN ('non_concerne','non_paye','en_attente','paye','echec','rembourse','partiellement_rembourse','litige','annule')),
    qr_token TEXT UNIQUE,
    consentements_json TEXT DEFAULT '{}',
    ip_creation TEXT,
    created_at TEXT DEFAULT (datetime('now')), updated_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(fiche_id) REFERENCES insc_fiches(id),
    FOREIGN KEY(type_id) REFERENCES insc_types(id),
    FOREIGN KEY(evenement_id) REFERENCES evenements(id),
    FOREIGN KEY(user_id) REFERENCES users(id)
  );
  CREATE INDEX IF NOT EXISTS idx_insc_inscriptions_fiche ON insc_inscriptions(fiche_id);
  CREATE INDEX IF NOT EXISTS idx_insc_inscriptions_type ON insc_inscriptions(type_id);
  CREATE INDEX IF NOT EXISTS idx_insc_inscriptions_reference ON insc_inscriptions(reference);
  CREATE INDEX IF NOT EXISTS idx_insc_inscriptions_user ON insc_inscriptions(user_id);

  /* Journal d'audit — même esprit que da_codes_audit_log (qui/quand/quoi) */
  CREATE TABLE IF NOT EXISTS insc_historique (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    fiche_id INTEGER NOT NULL,
    acteur_id INTEGER, acteur_nom TEXT,
    action TEXT NOT NULL, details TEXT,
    created_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(fiche_id) REFERENCES insc_fiches(id)
  );
  CREATE INDEX IF NOT EXISTS idx_insc_historique_fiche ON insc_historique(fiche_id);

  /* Formulaires & Inscriptions v2 -- Passe 2 (2026-09-09) : Communication ciblee, Controle QR
     (liens temporaires + entree/sortie), Presences. Finances/paiement reel restent hors de
     cette passe (voir plan) -- seules 2 colonnes de gel administratif des fonds sont ajoutees
     plus bas via MIGRATIONS, sans logique de paiement derriere. */
  CREATE TABLE IF NOT EXISTS insc_liens_controle (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    fiche_id INTEGER NOT NULL,
    evenement_id INTEGER,
    token TEXT UNIQUE NOT NULL,
    duree_choisie TEXT NOT NULL,
    valide_jusqua TEXT NOT NULL,
    actif INTEGER NOT NULL DEFAULT 1,
    cree_par_admin_id INTEGER,
    created_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(fiche_id) REFERENCES insc_fiches(id),
    FOREIGN KEY(evenement_id) REFERENCES evenements(id)
  );
  CREATE INDEX IF NOT EXISTS idx_insc_liens_fiche ON insc_liens_controle(fiche_id);
  CREATE INDEX IF NOT EXISTS idx_insc_liens_token ON insc_liens_controle(token);

  CREATE TABLE IF NOT EXISTS insc_checkins (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    inscription_id INTEGER NOT NULL,
    fiche_id INTEGER NOT NULL,
    evenement_id INTEGER,
    lien_controle_id INTEGER,
    direction TEXT NOT NULL CHECK(direction IN ('entree','sortie')),
    resultat TEXT NOT NULL CHECK(resultat IN ('accepted','rejected')),
    motif_rejet TEXT,
    created_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(inscription_id) REFERENCES insc_inscriptions(id),
    FOREIGN KEY(fiche_id) REFERENCES insc_fiches(id)
  );
  CREATE INDEX IF NOT EXISTS idx_insc_checkins_inscription ON insc_checkins(inscription_id);
  CREATE INDEX IF NOT EXISTS idx_insc_checkins_fiche ON insc_checkins(fiche_id);

  CREATE TABLE IF NOT EXISTS insc_communications (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    fiche_id INTEGER NOT NULL,
    expediteur_id INTEGER,
    destinataire_type TEXT NOT NULL,
    canal TEXT NOT NULL CHECK(canal IN ('email','notification','les_deux')),
    objet TEXT, message TEXT NOT NULL,
    nb_email INTEGER DEFAULT 0, nb_notif INTEGER DEFAULT 0,
    statut TEXT NOT NULL DEFAULT 'termine',
    created_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(fiche_id) REFERENCES insc_fiches(id)
  );
  CREATE INDEX IF NOT EXISTS idx_insc_comm_fiche ON insc_communications(fiche_id);

  CREATE TABLE IF NOT EXISTS insc_fiches_medias (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    fiche_id INTEGER NOT NULL,
    type TEXT NOT NULL CHECK(type IN ('photo','pdf','video')),
    url TEXT NOT NULL,
    libelle TEXT,
    duree_sec INTEGER,
    position INTEGER DEFAULT 0,
    created_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(fiche_id) REFERENCES insc_fiches(id)
  );
  CREATE INDEX IF NOT EXISTS idx_insc_medias_fiche ON insc_fiches_medias(fiche_id);

  /* Candidature (2026-09-27, demande explicite) — parcours de candidature PDF hors ligne
     attaché à une fiche d'inscription (jamais à l'événement). Volontairement simple : pas de
     remplissage dans l'app, pas de détection IA (écarté explicitement par l'utilisateur) —
     l'organisateur dépose des PDF + une adresse e-mail de réception, le candidat télécharge/
     remplit/envoie par e-mail hors plateforme, puis peut déclarer sa candidature (bouton
     "J'ai candidaté", compte requis) pour apparaître dans la gestion de la fiche. Préfixe
     insc_candidature_ volontaire : ne pas confondre avec les tables candidatures/
     offres_candidatures/candidature_historique du module recrutement (sans rapport). */
  CREATE TABLE IF NOT EXISTS insc_candidature_config (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    fiche_id INTEGER NOT NULL UNIQUE,
    actif INTEGER NOT NULL DEFAULT 0,
    titre TEXT, description TEXT, instructions TEXT, message_candidat TEXT,
    email_reception TEXT,
    date_ouverture TEXT, date_fermeture TEXT,
    created_at TEXT DEFAULT (datetime('now')), updated_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(fiche_id) REFERENCES insc_fiches(id)
  );
  CREATE TABLE IF NOT EXISTS insc_candidature_documents (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    config_id INTEGER NOT NULL,
    titre TEXT NOT NULL, description TEXT,
    pdf_url TEXT NOT NULL,
    obligatoire INTEGER NOT NULL DEFAULT 1,
    ordre INTEGER DEFAULT 0,
    created_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(config_id) REFERENCES insc_candidature_config(id)
  );
  CREATE INDEX IF NOT EXISTS idx_insc_cand_docs_config ON insc_candidature_documents(config_id);
  /* nom/prenom/email dupliqués depuis users à la déclaration (comme insc_inscriptions) :
     instantané stable même si le compte candidat change ensuite ses informations. */
  CREATE TABLE IF NOT EXISTS insc_candidature_declarations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    config_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    nom TEXT, prenom TEXT, email TEXT,
    statut TEXT NOT NULL DEFAULT 'en_attente' CHECK(statut IN ('en_attente','acceptee','refusee')),
    declare_le TEXT DEFAULT (datetime('now')),
    UNIQUE(config_id, user_id),
    FOREIGN KEY(config_id) REFERENCES insc_candidature_config(id),
    FOREIGN KEY(user_id) REFERENCES users(id)
  );
  CREATE INDEX IF NOT EXISTS idx_insc_cand_decl_config ON insc_candidature_declarations(config_id);
  /* Dépôt de document candidat (2026-09-28, demande explicite : "créer un onglet Déposer un
     document qui permet de déposer le même document que celui qui a été téléchargé") — le
     candidat peut désormais renvoyer directement sur la plateforme la version remplie d'un
     document listé dans insc_candidature_documents, en plus (ou à la place) de l'envoi par
     e-mail. UNIQUE(document_id, user_id) : un seul dépôt par candidat et par document — un
     nouveau dépôt REMPLACE le précédent (upsert), jamais d'historique à gérer ici. */
  CREATE TABLE IF NOT EXISTS insc_candidature_uploads (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    document_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    url TEXT NOT NULL,
    depose_le TEXT DEFAULT (datetime('now')),
    /* Refus PAR DOCUMENT (2026-09-28, demande explicite : "si jamais une candidature est
       refusée, le compte qui a refusé puisse rapidement se rendre compte de ce qui n'allait
       pas... demander à ce que tel ou tel document soit refait") — statut distinct de celui de
       la candidature entière (insc_candidature_declarations.statut) : un document peut être
       marqué à refaire sans que la candidature globale soit encore tranchée. */
    statut TEXT NOT NULL DEFAULT 'en_attente' CHECK(statut IN ('en_attente','valide','a_refaire')),
    motif_refus TEXT,
    UNIQUE(document_id, user_id),
    FOREIGN KEY(document_id) REFERENCES insc_candidature_documents(id),
    FOREIGN KEY(user_id) REFERENCES users(id)
  );
  CREATE INDEX IF NOT EXISTS idx_insc_cand_uploads_user ON insc_candidature_uploads(user_id);
  /* Candidature d'un visiteur SANS compte Diaspo'Actif (2026-09-28, demande explicite : "pas
     besoin de créer un compte... juste une petite cartouche avec nom, prénom, nom de
     l'organisme, adresse mail, numéro de téléphone... les informations que cette personne aura
     saisies elle-même"). Miroir volontaire d'insc_candidature_declarations (mêmes colonnes de
     contact + statut de traitement) mais SANS user_id — une vraie colonne user_id NOT NULL
     existe déjà sur la table des candidats connectés, la rendre nullable aurait exigé une
     reconstruction de table risquée sur une base partagée en cours de modification par une autre
     session ; une table jumelle dédiée est le choix le plus sûr. L'onglet "Traitement
     candidatures" doit lire les deux tables (déclarations connectées ET visiteurs) pour avoir la
     liste complète — voir GET /api/insc/fiches/:id/candidature/declarations qui renvoie
     désormais aussi declarations_visiteurs. */
  CREATE TABLE IF NOT EXISTS insc_candidature_declarations_visiteurs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    config_id INTEGER NOT NULL,
    nom TEXT NOT NULL, prenom TEXT NOT NULL, nom_organisme TEXT, email TEXT NOT NULL, telephone TEXT,
    message TEXT,
    statut TEXT NOT NULL DEFAULT 'en_attente' CHECK(statut IN ('en_attente','acceptee','refusee')),
    declare_le TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(config_id) REFERENCES insc_candidature_config(id)
  );
  CREATE INDEX IF NOT EXISTS idx_insc_cand_decl_visit_config ON insc_candidature_declarations_visiteurs(config_id);
  /* Dépôts de documents pour ces mêmes visiteurs sans compte — jumelle d'insc_candidature_uploads,
     clé déclaration_id (au lieu de user_id) puisqu'un visiteur n'a pas de compte. */
  CREATE TABLE IF NOT EXISTS insc_candidature_visiteur_uploads (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    document_id INTEGER NOT NULL,
    declaration_id INTEGER NOT NULL,
    url TEXT NOT NULL,
    depose_le TEXT DEFAULT (datetime('now')),
    statut TEXT NOT NULL DEFAULT 'en_attente' CHECK(statut IN ('en_attente','valide','a_refaire')),
    motif_refus TEXT,
    UNIQUE(document_id, declaration_id),
    FOREIGN KEY(document_id) REFERENCES insc_candidature_documents(id),
    FOREIGN KEY(declaration_id) REFERENCES insc_candidature_declarations_visiteurs(id)
  );
  CREATE INDEX IF NOT EXISTS idx_insc_cand_visit_uploads_decl ON insc_candidature_visiteur_uploads(declaration_id);

  CREATE TABLE IF NOT EXISTS conversations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user1_id INTEGER NOT NULL,
    user2_id INTEGER NOT NULL,
    sujet TEXT,
    archive_u1 INTEGER DEFAULT 0,
    archive_u2 INTEGER DEFAULT 0,
    archive_dossier_u1 TEXT,
    archive_dossier_u2 TEXT,
    deleted_u1 INTEGER DEFAULT 0,
    deleted_u2 INTEGER DEFAULT 0,
    created_at TEXT DEFAULT (datetime('now')),
    UNIQUE(user1_id, user2_id)
  );

  CREATE TABLE IF NOT EXISTS messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    conversation_id INTEGER NOT NULL,
    sender_id INTEGER NOT NULL,
    contenu TEXT NOT NULL,
    type TEXT DEFAULT 'text',
    fichier_json TEXT,
    lu INTEGER DEFAULT 0,
    created_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(conversation_id) REFERENCES conversations(id)
  );

  CREATE TABLE IF NOT EXISTS fil_posts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    auteur_id INTEGER,
    auteur_nom TEXT,
    type TEXT,
    categorie TEXT,
    contenu TEXT NOT NULL,
    created_at TEXT DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS fil_vitrine_clics (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    initiative_id INTEGER NOT NULL,
    type_carte TEXT NOT NULL,
    user_id INTEGER,
    created_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(initiative_id) REFERENCES initiatives(id)
  );

  CREATE TABLE IF NOT EXISTS fil_reactions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    post_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    type TEXT NOT NULL,
    UNIQUE(post_id, user_id, type),
    FOREIGN KEY(post_id) REFERENCES fil_posts(id)
  );

  CREATE TABLE IF NOT EXISTS fil_commentaires (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    post_id INTEGER NOT NULL,
    auteur_id INTEGER,
    auteur_nom TEXT NOT NULL,
    contenu TEXT NOT NULL,
    created_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(post_id) REFERENCES fil_posts(id)
  );

  /* Réactions/commentaires par photo de galerie (comptes utilisateur ou initiative) */
  CREATE TABLE IF NOT EXISTS galerie_reactions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    owner_type TEXT NOT NULL,   -- 'user' | 'initiative'
    owner_id INTEGER NOT NULL,
    photo_id TEXT NOT NULL,
    user_id INTEGER NOT NULL,
    type TEXT NOT NULL DEFAULT 'jaime',
    UNIQUE(owner_type, owner_id, photo_id, user_id, type)
  );

  CREATE TABLE IF NOT EXISTS galerie_commentaires (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    owner_type TEXT NOT NULL,
    owner_id INTEGER NOT NULL,
    photo_id TEXT NOT NULL,
    auteur_id INTEGER,
    auteur_nom TEXT NOT NULL,
    contenu TEXT NOT NULL,
    created_at TEXT DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS financements (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    projet TEXT NOT NULL,
    montant TEXT NOT NULL,
    date_don TEXT DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS collaborations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    partenaire TEXT NOT NULL,
    statut TEXT,
    titre TEXT,
    description TEXT,
    type_collab TEXT DEFAULT 'benevolat',
    competences TEXT DEFAULT '[]',
    deadline TEXT,
    initiative_id INTEGER,
    created_at TEXT DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS candidatures (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    collaboration_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    message TEXT,
    statut TEXT DEFAULT 'en_attente',
    created_at TEXT DEFAULT (datetime('now')),
    UNIQUE(collaboration_id, user_id),
    FOREIGN KEY(collaboration_id) REFERENCES collaborations(id),
    FOREIGN KEY(user_id) REFERENCES users(id)
  );

  CREATE TABLE IF NOT EXISTS notifications (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    type TEXT NOT NULL,
    titre TEXT,
    contenu TEXT,
    lue INTEGER DEFAULT 0,
    data_json TEXT DEFAULT '{}',
    created_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(user_id) REFERENCES users(id)
  );

  /* Notifications push téléphone (Web Push, 2026-09-07) — un compte peut avoir plusieurs
     abonnements (plusieurs appareils/navigateurs). endpoint UNIQUE : ré-abonner le même
     appareil ne crée jamais de doublon (INSERT OR IGNORE plus bas). Aucune donnée de
     paiement/carte ici — uniquement les clés publiques nécessaires au protocole Web Push. */
  CREATE TABLE IF NOT EXISTS push_subscriptions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    endpoint TEXT NOT NULL UNIQUE,
    p256dh TEXT NOT NULL,
    auth TEXT NOT NULL,
    user_agent TEXT,
    created_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(user_id) REFERENCES users(id)
  );

  CREATE TABLE IF NOT EXISTS evenements_participants (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    evenement_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    created_at TEXT DEFAULT (datetime('now')),
    UNIQUE(evenement_id, user_id),
    FOREIGN KEY(evenement_id) REFERENCES evenements(id),
    FOREIGN KEY(user_id) REFERENCES users(id)
  );

  CREATE TABLE IF NOT EXISTS counters (
    key TEXT PRIMARY KEY,
    value INTEGER NOT NULL DEFAULT 0
  );

  /* ===== TRACKING ACTIVITÉ & ENGAGEMENT PLATEFORME ===== */

  CREATE TABLE IF NOT EXISTS user_activity (
    user_id INTEGER NOT NULL,
    date    TEXT    NOT NULL,
    PRIMARY KEY(user_id, date),
    FOREIGN KEY(user_id) REFERENCES users(id)
  );

  CREATE TABLE IF NOT EXISTS user_sessions (
    user_id   INTEGER NOT NULL,
    date      TEXT    NOT NULL,
    duree_sec INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY(user_id, date),
    FOREIGN KEY(user_id) REFERENCES users(id)
  );

  /* ===== PLANS D'ABONNEMENT, TRANSACTIONS, PROMOS, PARAMÈTRES ===== */

  CREATE TABLE IF NOT EXISTS transactions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER,
    plan_id INTEGER,
    montant REAL NOT NULL,
    type TEXT DEFAULT 'abonnement',
    statut TEXT DEFAULT 'reussi',
    reference TEXT,
    code_promo_id INTEGER,
    date_transaction TEXT DEFAULT (datetime('now')),
    periode_debut TEXT,
    periode_fin TEXT,
    notes TEXT,
    FOREIGN KEY(user_id) REFERENCES users(id)
  );

  CREATE TABLE IF NOT EXISTS parametres_plateforme (
    cle TEXT PRIMARY KEY,
    valeur TEXT NOT NULL DEFAULT '',
    type TEXT DEFAULT 'booleen',
    description TEXT,
    updated_at TEXT DEFAULT (datetime('now')),
    updated_by INTEGER
  );


  /* ===== MODULE INSTITUTIONS & OBSERVATOIRE DIASPORA ===== */

  /* Accréditations Observatoire délivrées par Diaspo'Actif */
  CREATE TABLE IF NOT EXISTS accreditations_observatoire (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    institution_id INTEGER NOT NULL,
    statut TEXT NOT NULL DEFAULT 'actif' CHECK(statut IN ('actif','suspendu','retire')),
    date_debut TEXT DEFAULT (date('now')),
    date_fin TEXT,
    nationalites_autorisees TEXT DEFAULT '[]',
    territoires_autorises TEXT DEFAULT '[]',
    droits TEXT DEFAULT '{}',
    notes_admin TEXT,
    created_at TEXT DEFAULT (datetime('now')),
    updated_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(institution_id) REFERENCES users(id)
  );

  CREATE TABLE IF NOT EXISTS accreditations_historique (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    accreditation_id INTEGER NOT NULL,
    action TEXT NOT NULL,
    admin_id INTEGER,
    admin_nom TEXT,
    details TEXT,
    created_at TEXT DEFAULT (datetime('now'))
  );

  /* Communications institutionnelles ciblées */
  CREATE TABLE IF NOT EXISTS communications_institutionnelles (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    emetteur_id INTEGER NOT NULL,
    titre TEXT NOT NULL,
    contenu TEXT NOT NULL,
    type TEXT DEFAULT 'info' CHECK(type IN ('info','invitation','consultation','appel_projets','alerte','financement','forum')),
    cible_json TEXT DEFAULT '{}',
    nb_destinataires INTEGER DEFAULT 0,
    statut TEXT DEFAULT 'envoyee',
    photos_json TEXT DEFAULT '[]',
    video_b64 TEXT DEFAULT NULL,
    audio_b64 TEXT DEFAULT NULL,
    created_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(emetteur_id) REFERENCES users(id)
  );

  CREATE TABLE IF NOT EXISTS comm_desabonnements (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    institution_id INTEGER,
    created_at TEXT DEFAULT (datetime('now')),
    UNIQUE(user_id, institution_id)
  );

  /* ===== ABONNÉS ACTUALITÉS — site institutionnel Diaspo'Actif ===== */
  CREATE TABLE IF NOT EXISTS vitrine_actualites_abonnes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    email TEXT NOT NULL UNIQUE,
    created_at TEXT DEFAULT (datetime('now'))
  );

  /* ===== COMPTE ADMINISTRATEUR DU SITE INSTITUTIONNEL — distinct des comptes de la plateforme ===== */
  CREATE TABLE IF NOT EXISTS vitrine_site_admins (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    email TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    password_salt TEXT NOT NULL,
    created_at TEXT DEFAULT (datetime('now')),
    last_login_at TEXT,
    reset_token TEXT,
    reset_expires INTEGER,
    twofa_code TEXT,
    twofa_expires INTEGER
  );

  /* ===== RAPPORTS DIASPO IMPACT — bibliothèque publique protégée par code d'accès ===== */
  CREATE TABLE IF NOT EXISTS vitrine_rapports (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    titre TEXT NOT NULL,
    sous_titre TEXT,
    categorie TEXT NOT NULL DEFAULT 'Autres',
    type TEXT NOT NULL DEFAULT 'Rapport PDF',
    pays TEXT,
    date_publication TEXT,
    resume TEXT,
    lien TEXT,
    cover_image TEXT,
    statut TEXT NOT NULL DEFAULT 'brouillon',
    created_by INTEGER,
    created_at TEXT DEFAULT (datetime('now')),
    updated_at TEXT DEFAULT (datetime('now'))
  );

  /* ===== ACTUALITÉS DU SITE INSTITUTIONNEL ===== */
  CREATE TABLE IF NOT EXISTS vitrine_articles (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    titre TEXT NOT NULL,
    resume TEXT,
    contenu TEXT,
    categorie TEXT,
    cover_image TEXT,
    statut TEXT NOT NULL DEFAULT 'brouillon',
    date_publication TEXT,
    created_by INTEGER,
    created_at TEXT DEFAULT (datetime('now')),
    updated_at TEXT DEFAULT (datetime('now'))
  );

  /* ===== MODULE AMBASSADE / COLLECTIVITÉ ===== */

  CREATE TABLE IF NOT EXISTS ambassade_profil (
    user_id INTEGER PRIMARY KEY,
    nom_officiel TEXT,
    pays_represente TEXT,
    ambassadeur TEXT,
    adresse TEXT,
    telephone TEXT,
    email_officiel TEXT,
    site_web TEXT,
    horaires TEXT DEFAULT '{"lun_ven":"09:00-17:00"}',
    zone_pays TEXT DEFAULT '[]',
    zone_regions TEXT DEFAULT '[]',
    zone_villes TEXT DEFAULT '[]',
    consulats TEXT DEFAULT '[]',
    logo_url TEXT,
    photo_couverture TEXT,
    description TEXT,
    updated_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(user_id) REFERENCES users(id)
  );

  CREATE TABLE IF NOT EXISTS ambassade_services (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    nom TEXT NOT NULL,
    type TEXT DEFAULT 'document',
    icone TEXT DEFAULT '📄',
    description TEXT,
    conditions TEXT,
    documents_requis TEXT DEFAULT '[]',
    delai TEXT,
    tarif TEXT,
    procedure TEXT,
    actif INTEGER DEFAULT 1,
    ordre INTEGER DEFAULT 0,
    created_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(user_id) REFERENCES users(id)
  );

  CREATE TABLE IF NOT EXISTS ambassade_agenda (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    titre TEXT NOT NULL,
    type TEXT DEFAULT 'evenement',
    description TEXT,
    date_debut TEXT NOT NULL,
    date_fin TEXT,
    lieu TEXT,
    lien TEXT,
    public INTEGER DEFAULT 1,
    created_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(user_id) REFERENCES users(id)
  );

  CREATE TABLE IF NOT EXISTS ambassade_partenariats (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    nom TEXT NOT NULL,
    type TEXT DEFAULT 'institutionnel',
    description TEXT,
    logo_url TEXT,
    site_web TEXT,
    created_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(user_id) REFERENCES users(id)
  );

  CREATE TABLE IF NOT EXISTS ambassade_opportunites (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    titre TEXT NOT NULL,
    type TEXT DEFAULT 'appel_offres',
    description TEXT,
    date_limite TEXT,
    lien TEXT,
    budget TEXT,
    actif INTEGER DEFAULT 1,
    created_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(user_id) REFERENCES users(id)
  );

  /* Consultations et sondages officiels */
  CREATE TABLE IF NOT EXISTS consultations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    emetteur_id INTEGER NOT NULL,
    titre TEXT NOT NULL,
    description TEXT,
    type TEXT DEFAULT 'sondage' CHECK(type IN ('sondage','enquete','consultation_citoyenne','consultation_diaspora')),
    statut TEXT DEFAULT 'ouverte' CHECK(statut IN ('brouillon','ouverte','cloturee')),
    date_cloture TEXT,
    cible_json TEXT DEFAULT '{}',
    created_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(emetteur_id) REFERENCES users(id)
  );

  CREATE TABLE IF NOT EXISTS consultation_questions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    consultation_id INTEGER NOT NULL,
    texte TEXT NOT NULL,
    type TEXT DEFAULT 'texte_libre' CHECK(type IN ('texte_libre','choix_unique','choix_multiple','echelle')),
    options_json TEXT DEFAULT '[]',
    ordre INTEGER DEFAULT 0,
    FOREIGN KEY(consultation_id) REFERENCES consultations(id)
  );

  CREATE TABLE IF NOT EXISTS consultation_reponses (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    consultation_id INTEGER NOT NULL,
    question_id INTEGER NOT NULL,
    user_id INTEGER,
    reponse TEXT,
    created_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(consultation_id) REFERENCES consultations(id),
    FOREIGN KEY(question_id) REFERENCES consultation_questions(id)
  );

  /* ===== OPPORTUNITÉS STRATÉGIQUES (pont entre Observatoire Mondial et action) ===== */
  CREATE TABLE IF NOT EXISTS opportunites (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    collectivite_id INTEGER NOT NULL,
    titre TEXT NOT NULL,
    description TEXT,
    pays TEXT,
    ville TEXT,
    origine TEXT,
    secteur TEXT,
    priorite TEXT DEFAULT 'moyenne' CHECK(priorite IN ('basse','moyenne','haute','critique')),
    responsable TEXT,
    echeance TEXT,
    etat TEXT DEFAULT 'detectee' CHECK(etat IN ('detectee','en_analyse','planifiee','en_action','realisee','abandonnee')),
    notes TEXT,
    pieces_json TEXT DEFAULT '[]',
    source_json TEXT DEFAULT '{}',
    created_at TEXT DEFAULT (datetime('now')),
    updated_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(collectivite_id) REFERENCES users(id)
  );

  CREATE TABLE IF NOT EXISTS opportunite_historique (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    opportunite_id INTEGER NOT NULL,
    action TEXT NOT NULL,
    detail TEXT,
    action_type TEXT,
    action_ref_id INTEGER,
    created_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(opportunite_id) REFERENCES opportunites(id)
  );

  /* ===== MODULE EXPANSION (2026-08-26) — fiches projet structurées d'une collectivité,
     destinées à être montrées publiquement à la diaspora (contrairement à la table
     opportunites ci-dessus, qui reste un outil de veille 100% interne). Remplace, côté
     profil-collectivite.html, les anciens blocs "Projets en cours"/"Réalisations" (simples
     listes JSON sur users, saisies par prompt()) et le bloc "Appels à projets" (posts
     fil_posts non structurés) : un seul champ statut pilote maintenant les trois affichages
     (en_cours / recherche_partenaires / termine).
     Table dédiée plutôt que de réutiliser la table projets : cette dernière sert de pipeline
     de VALIDATION (une collectivité y valide des projets soumis PAR D'AUTRES) — y mélanger
     les propres vitrines de la collectivité aurait fait apparaître ses propres fiches dans
     les listes "à valider" de toutes les autres collectivités (GET /api/projets pour
     role=collectivite montre tous les projets non-DA de la plateforme). */
  CREATE TABLE IF NOT EXISTS collectivite_projets_expansion (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    collectivite_id INTEGER NOT NULL,
    titre TEXT NOT NULL,
    description TEXT,
    secteur TEXT,
    statut TEXT DEFAULT 'en_cours' CHECK(statut IN ('en_cours','recherche_partenaires','termine')),
    budget_recherche REAL,
    devise TEXT DEFAULT 'EUR',
    montant_deja_leve REAL,
    date_debut TEXT,
    date_fin_prevue TEXT,
    lieu TEXT,
    image_url TEXT,
    business_plan_id INTEGER,
    contact_email TEXT,
    contact_nom TEXT,
    visible_public INTEGER DEFAULT 1,
    ordre INTEGER DEFAULT 0,
    created_at TEXT DEFAULT (datetime('now')),
    updated_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(collectivite_id) REFERENCES users(id),
    FOREIGN KEY(business_plan_id) REFERENCES business_plans(id)
  );
  CREATE INDEX IF NOT EXISTS idx_coll_proj_expansion_coll ON collectivite_projets_expansion(collectivite_id);

  /* ===== SYSTÈME DE CERTIFICATION ===== */

  /* Certification active d'une initiative */
  CREATE TABLE IF NOT EXISTS certifications (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    initiative_id INTEGER NOT NULL UNIQUE,
    niveau TEXT NOT NULL DEFAULT 'verifie',
    statut TEXT NOT NULL DEFAULT 'actif' CHECK(statut IN ('actif','suspendu','retire')),
    date_attribution TEXT DEFAULT (datetime('now')),
    admin_id INTEGER,
    created_at TEXT DEFAULT (datetime('now')),
    updated_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(initiative_id) REFERENCES initiatives(id),
    FOREIGN KEY(admin_id) REFERENCES users(id)
  );

  /* Historique de toutes les décisions (attribution, suspension, retrait, note, rapport) */
  CREATE TABLE IF NOT EXISTS certification_historique (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    initiative_id INTEGER NOT NULL,
    action TEXT NOT NULL,
    admin_id INTEGER NOT NULL,
    admin_nom TEXT,
    motif TEXT,
    contenu TEXT,
    created_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(initiative_id) REFERENCES initiatives(id)
  );

  /* Vérification documentaire de l'organisation, indexée sur le type d'initiative déclaré
     (Entreprise → SIRET, Association → RNA, etc.). Distincte de "certifications" ci-dessus
     (badge qualité attribué manuellement par l'équipe) : ici on vérifie que la structure
     existe légalement. Une soumission par ligne — plusieurs lignes possibles par initiative
     en cas de rejet + nouvelle tentative (historique conservé). */
  CREATE TABLE IF NOT EXISTS verifications_organisation (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    initiative_id INTEGER NOT NULL,
    type_compte TEXT NOT NULL,
    numero TEXT,
    document_url TEXT NOT NULL,
    document_type TEXT,
    statut TEXT NOT NULL DEFAULT 'en_attente' CHECK(statut IN ('en_attente','verifiee','rejetee')),
    methode TEXT DEFAULT 'manuelle' CHECK(methode IN ('auto_stripe','manuelle')),
    motif_alerte TEXT,
    motif_rejet TEXT,
    admin_id INTEGER,
    admin_nom TEXT,
    created_at TEXT DEFAULT (datetime('now')),
    traite_le TEXT,
    FOREIGN KEY(initiative_id) REFERENCES initiatives(id),
    FOREIGN KEY(admin_id) REFERENCES users(id)
  );

  /* Fiches « qui contacter » par pays (2026-10-18) : organisme qui tient le registre, coordonnées et marche à suivre pour faire confirmer un numéro. */
  CREATE TABLE IF NOT EXISTS pays_verification_fiches (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    pays_nom TEXT NOT NULL,
    organisme TEXT NOT NULL,
    role_organisme TEXT,
    telephone TEXT,
    email TEXT,
    site_web TEXT,
    marche_a_suivre TEXT,
    actif INTEGER DEFAULT 1,
    maj_le TEXT DEFAULT (datetime('now')),
    maj_par TEXT
  );

  /* Demande de passage "Statut de l'initiative" : En création → Existante, validée par un
     administrateur (voir module Avancement pour le % d'avancement joint en contexte à la
     demande). Une ligne par tentative — historique conservé en cas de refus + nouvel essai. */
  CREATE TABLE IF NOT EXISTS initiative_passage_demandes (
    id                              INTEGER PRIMARY KEY AUTOINCREMENT,
    initiative_id                   INTEGER NOT NULL,
    statut                          TEXT NOT NULL DEFAULT 'en_attente' CHECK(statut IN ('en_attente','approuvee','refusee')),
    message                         TEXT,
    avancement_pourcentage_snapshot INTEGER,
    admin_id                        INTEGER,
    admin_nom                       TEXT,
    motif_refus                     TEXT,
    created_at                      TEXT DEFAULT (datetime('now')),
    traite_le                       TEXT,
    FOREIGN KEY(initiative_id) REFERENCES initiatives(id),
    FOREIGN KEY(admin_id) REFERENCES users(id)
  );

  /* Fiche d'évaluation interne par initiative */
  CREATE TABLE IF NOT EXISTS certification_evaluations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    initiative_id INTEGER NOT NULL UNIQUE,
    -- Activité sur la plateforme
    anciennete_score INTEGER DEFAULT 0,
    publications_regularite INTEGER DEFAULT 0,
    profil_completude INTEGER DEFAULT 0,
    participation_communaute INTEGER DEFAULT 0,
    -- Réactivité
    taux_reponse INTEGER DEFAULT 0,
    delai_reponse TEXT DEFAULT '',
    qualite_echanges INTEGER DEFAULT 0,
    -- Réalisations
    projets_realises TEXT DEFAULT '',
    actions_concretes TEXT DEFAULT '',
    partenariats TEXT DEFAULT '',
    emplois_crees INTEGER DEFAULT 0,
    investissements TEXT DEFAULT '',
    impacts TEXT DEFAULT '',
    -- Témoignages
    avis_utilisateurs TEXT DEFAULT '',
    recommandations TEXT DEFAULT '',
    retours_experience TEXT DEFAULT '',
    -- Vérifications administratives
    documents_officiels INTEGER DEFAULT 0,
    existence_legale INTEGER DEFAULT 0,
    coordonnees_verifiees INTEGER DEFAULT 0,
    infos_administratives TEXT DEFAULT '',
    -- Vérifications complémentaires
    entretien_realise INTEGER DEFAULT 0,
    visioconference INTEGER DEFAULT 0,
    rencontre_physique INTEGER DEFAULT 0,
    visite_site INTEGER DEFAULT 0,
    verification_partenaires INTEGER DEFAULT 0,
    verification_beneficiaires INTEGER DEFAULT 0,
    verification_institutions INTEGER DEFAULT 0,
    -- Notes et rapport
    notes_internes TEXT DEFAULT '',
    rapport_verification TEXT DEFAULT '',
    updated_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(initiative_id) REFERENCES initiatives(id)
  );
`);

/* ── MODULE PROJETS / INITIATIVES (cycle de vie) ── */
db.exec(`
  CREATE TABLE IF NOT EXISTS projets (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    titre TEXT NOT NULL,
    description TEXT,
    type TEXT DEFAULT 'projet',
    statut TEXT DEFAULT 'brouillon',
    createur_id INTEGER NOT NULL,
    categorie TEXT DEFAULT 'Général',
    pays TEXT,
    region TEXT,
    ville TEXT,
    budget_estime REAL,
    date_debut TEXT,
    date_fin TEXT,
    pieces_jointes TEXT DEFAULT '[]',
    tags TEXT DEFAULT '[]',
    note_evaluation INTEGER,
    score_reputation INTEGER DEFAULT 0,
    validateur_id INTEGER,
    date_validation TEXT,
    motif_rejet TEXT,
    nb_vues INTEGER DEFAULT 0,
    presentation TEXT,
    territoire_concerne TEXT,
    objectifs TEXT,
    public_concerne TEXT,
    niveau_avancement TEXT,
    besoins TEXT DEFAULT '[]',
    besoins_autres_precisions TEXT,
    infos_complementaires TEXT,
    date_soumission_da TEXT,
    /* Transmission d'un Business Plan à Diaspo'Actif (2026-08-30) : business_plan_id NULL pour
       toute soumission générique (module "Projets"), renseigné uniquement quand ce dossier
       provient du bouton "📤 Transmettre à Diaspo'Actif" sur une cartouche business-plan.html.
       organismes_vises_texte est volontairement du texte libre (pas de table de référence
       d'organismes) : le porteur décrit simplement à qui il veut avoir accès, Diaspo'Actif fait
       le reste manuellement — décision explicite de l'utilisateur, pas une sélection structurée. */
    business_plan_id INTEGER,
    laisser_da_choisir INTEGER DEFAULT 0,
    organismes_vises_texte TEXT,
    commentaire_transmission TEXT,
    created_at TEXT DEFAULT (datetime('now')),
    updated_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(createur_id) REFERENCES users(id),
    FOREIGN KEY(validateur_id) REFERENCES users(id),
    FOREIGN KEY(business_plan_id) REFERENCES business_plans(id)
  );

  CREATE TABLE IF NOT EXISTS projets_commentaires (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    projet_id INTEGER NOT NULL,
    auteur_id INTEGER NOT NULL,
    contenu TEXT NOT NULL,
    type TEXT DEFAULT 'commentaire',
    created_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(projet_id) REFERENCES projets(id) ON DELETE CASCADE,
    FOREIGN KEY(auteur_id) REFERENCES users(id)
  );

  /* Documents joints à un dossier de soumission à Diaspo'Actif (type='soumission_da' sur projets).
     categorie distingue le dossier initial des pièces envoyées en réponse à une demande d'infos
     complémentaires (incrément 5), pour ne jamais les mélanger dans l'affichage. */
  CREATE TABLE IF NOT EXISTS projets_documents (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    projet_id INTEGER NOT NULL,
    uploader_id INTEGER NOT NULL,
    nom_fichier TEXT NOT NULL,
    type_mime TEXT,
    taille INTEGER,
    categorie TEXT NOT NULL DEFAULT 'dossier_initial' CHECK(categorie IN ('dossier_initial','reponse_infos_complementaires','autre')),
    url_bunny TEXT NOT NULL,
    created_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(projet_id) REFERENCES projets(id) ON DELETE CASCADE,
    FOREIGN KEY(uploader_id) REFERENCES users(id)
  );
`);

/* Migration : colonnes "soumission à Diaspo'Actif" sur projets (table déjà créée par IF NOT EXISTS
   sur les bases locales existantes, donc ajoutées à part — cahier des charges "Partenariat" incrément 4). */
;(function migrateProjetsSoumissionDA() {
  const cols = db.prepare("PRAGMA table_info(projets)").all().map(c => c.name);
  [["presentation","TEXT"],["territoire_concerne","TEXT"],["objectifs","TEXT"],["public_concerne","TEXT"],
   ["niveau_avancement","TEXT"],["besoins","TEXT DEFAULT '[]'"],["besoins_autres_precisions","TEXT"],
   ["infos_complementaires","TEXT"],["date_soumission_da","TEXT"]].forEach(([col,type]) => {
    if (!cols.includes(col)) db.exec(`ALTER TABLE projets ADD COLUMN ${col} ${type}`);
  });
})();

/* Migration : transmission d'un Business Plan à Diaspo'Actif sur projets (même remarque que
   ci-dessus — déjà déclarées dans le CREATE TABLE plus haut, self-healing auto sur PostgreSQL ;
   ces lignes ne servent qu'au SQLite local déjà créé). */
;(function migrateBPTransmissionDA() {
  const cols = db.prepare("PRAGMA table_info(projets)").all().map(c => c.name);
  [["business_plan_id","INTEGER"],["laisser_da_choisir","INTEGER DEFAULT 0"],
   ["organismes_vises_texte","TEXT"],["commentaire_transmission","TEXT"]].forEach(([col,type]) => {
    if (!cols.includes(col)) db.exec(`ALTER TABLE projets ADD COLUMN ${col} ${type}`);
  });
})();

/* ══ MODULE BILLETTERIE / ÉVÉNEMENTS ══ */
db.exec(`
  /* ── ÉVÉNEMENTS (modifiable) ── */
  CREATE TABLE IF NOT EXISTS events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    titre TEXT NOT NULL,
    description TEXT,
    organisateur_id INTEGER NOT NULL,       -- user.id (role initiative)
    pays TEXT,
    ville TEXT,
    adresse TEXT,
    date_debut TEXT NOT NULL,
    date_fin TEXT,
    capacite INTEGER DEFAULT 0,
    image_b64 TEXT,
    categorie TEXT DEFAULT 'Général',
    statut TEXT DEFAULT 'brouillon',        -- brouillon|publie|archive|ferme
    commission_pct REAL DEFAULT 2.0,        -- % plateforme (2026-08-26 : 5% -> 3% ; 2026-11-01 : 3% -> 4% ; 2026-11-02 : 4% -> 2% ; le DEFAULT ne
                                             -- sert que pour une base neuve, jamais rejoue sur une
                                             -- table existante -- voir la constante explicite
                                             -- PLATFORM_COMMISSION_PCT dans POST /api/events)
    created_at TEXT DEFAULT (datetime('now')),
    updated_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(organisateur_id) REFERENCES users(id)
  );

  /* ── TYPES DE BILLETS (modifiable si 0 ventes) ── */
  CREATE TABLE IF NOT EXISTS ticket_types (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    event_id INTEGER NOT NULL,
    nom TEXT NOT NULL,
    description TEXT,
    prix REAL NOT NULL DEFAULT 0,
    quantite_totale INTEGER NOT NULL DEFAULT 100,
    quantite_vendue INTEGER DEFAULT 0,
    type TEXT DEFAULT 'standard',           -- standard|vip|early|sponsor
    actif INTEGER DEFAULT 1,
    FOREIGN KEY(event_id) REFERENCES events(id) ON DELETE CASCADE
  );

  /* ── BILLETS ACHETÉS (IMMUABLE — pas de DELETE ni UPDATE statut sauf used/cancelled) ── */
  CREATE TABLE IF NOT EXISTS tickets (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    event_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    ticket_type_id INTEGER NOT NULL,
    prix_paye REAL NOT NULL,
    commission REAL NOT NULL DEFAULT 0,
    payment_status TEXT DEFAULT 'pending',  -- pending|paid|failed|refunded
    statut TEXT DEFAULT 'valid',            -- valid|used|cancelled
    qr_token TEXT NOT NULL UNIQUE,          -- HMAC signé
    transaction_ref TEXT,                   -- ref transaction paiement
    created_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(event_id) REFERENCES events(id),
    FOREIGN KEY(user_id) REFERENCES users(id),
    FOREIGN KEY(ticket_type_id) REFERENCES ticket_types(id)
  );

  /* ── CHECK-IN LOGS (IMMUABLE — INSERT ONLY) ── */
  CREATE TABLE IF NOT EXISTS event_checkins (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ticket_id INTEGER NOT NULL,
    event_id INTEGER NOT NULL,
    scanner_id INTEGER NOT NULL,            -- user.id du scanneur
    resultat TEXT NOT NULL,                 -- accepted|rejected
    motif_rejet TEXT,                       -- raison si rejected
    timestamp TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(ticket_id) REFERENCES tickets(id),
    FOREIGN KEY(event_id) REFERENCES events(id),
    FOREIGN KEY(scanner_id) REFERENCES users(id)
  );

  /* ── PARTICIPANTS (IMMUABLE — anonymisation seulement) ── */
  CREATE TABLE IF NOT EXISTS event_attendees (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ticket_id INTEGER NOT NULL UNIQUE,
    event_id INTEGER NOT NULL,
    user_id INTEGER,                        -- NULL si anonymisé
    nom_display TEXT,
    pays TEXT,
    anonymise INTEGER DEFAULT 0,
    created_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(ticket_id) REFERENCES tickets(id),
    FOREIGN KEY(event_id) REFERENCES events(id)
  );

  /* ── CONFIGURATION BILLETTERIE (1 ligne par événement) ── */
  CREATE TABLE IF NOT EXISTS event_billetterie_config (
    event_id INTEGER PRIMARY KEY,
    billetterie_active INTEGER DEFAULT 0,
    vente_ouverture TEXT,
    vente_fermeture TEXT,
    places_totales INTEGER,
    max_billets_par_commande INTEGER DEFAULT 10,
    vente_en_ligne INTEGER DEFAULT 1,
    billets_nominatifs INTEGER DEFAULT 0,
    billets_remboursables INTEGER DEFAULT 1,
    validation_commande TEXT DEFAULT 'auto',    -- 'auto' | 'manuelle' (billets gratuits uniquement)
    autoriser_partage_billet INTEGER DEFAULT 1,
    created_at TEXT DEFAULT (datetime('now')),
    updated_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(event_id) REFERENCES events(id) ON DELETE CASCADE
  );

  /* ── CODES PROMO BILLETTERIE (par événement, distinct de la table codes_promo générique plateforme) ── */
  CREATE TABLE IF NOT EXISTS event_codes_promo (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    event_id INTEGER NOT NULL,
    code TEXT NOT NULL,
    nom TEXT,
    description TEXT,
    type TEXT NOT NULL DEFAULT 'pourcentage',   -- pourcentage|montant_fixe
    valeur REAL NOT NULL DEFAULT 0,
    date_debut TEXT,
    date_fin TEXT,
    nb_max_utilisations INTEGER,
    nb_utilisations INTEGER DEFAULT 0,
    nb_max_par_utilisateur INTEGER DEFAULT 1,
    ticket_type_ids TEXT DEFAULT '[]',          -- JSON array, vide = tous les types de l'événement
    actif INTEGER DEFAULT 1,
    created_by INTEGER,
    created_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(event_id) REFERENCES events(id) ON DELETE CASCADE,
    UNIQUE(event_id, code)
  );

  /* ── UTILISATIONS DE CODES PROMO (IMMUABLE — INSERT ONLY, pour respecter nb_max_par_utilisateur) ── */
  CREATE TABLE IF NOT EXISTS event_codes_promo_usages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    code_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    ticket_id INTEGER,
    created_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(code_id) REFERENCES event_codes_promo(id) ON DELETE CASCADE
  );
`);

/* ══ LISTES DE DIFFUSION ══ */
db.exec(`
  CREATE TABLE IF NOT EXISTS listes_diffusion (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    proprietaire_id INTEGER NOT NULL,
    nom TEXT NOT NULL,
    description TEXT,
    couleur TEXT DEFAULT '#1B3A6B',
    icone TEXT DEFAULT '📋',
    notes TEXT,
    ordre INTEGER DEFAULT 0,
    created_at TEXT DEFAULT (datetime('now')),
    updated_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(proprietaire_id) REFERENCES users(id) ON DELETE CASCADE
  );
  CREATE TABLE IF NOT EXISTS listes_diffusion_contacts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    liste_id INTEGER NOT NULL,
    user_id INTEGER,
    email TEXT,
    nom TEXT,
    created_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(liste_id) REFERENCES listes_diffusion(id) ON DELETE CASCADE,
    FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE SET NULL
  );
`);
// Migrations listes_diffusion v2
const _ldCols = db.prepare("PRAGMA table_info(listes_diffusion)").all().map(c=>c.name);
[["couleur TEXT DEFAULT '#1B3A6B'","couleur"],["icone TEXT DEFAULT '📋'","icone"],["notes TEXT","notes"],["ordre INTEGER DEFAULT 0","ordre"],
 ["visibilite TEXT DEFAULT 'privee'","visibilite"],["mode TEXT DEFAULT 'figee'","mode"],["filtres_json TEXT","filtres_json"],["archived INTEGER DEFAULT 0","archived"]]
  .forEach(([def,col])=>{ if(!_ldCols.includes(col)) try{db.prepare(`ALTER TABLE listes_diffusion ADD COLUMN ${def}`).run();}catch(e){} });
const _ldcCols = db.prepare("PRAGMA table_info(listes_diffusion_contacts)").all().map(c=>c.name);
if(!_ldcCols.includes('user_id')) try{db.prepare("ALTER TABLE listes_diffusion_contacts ADD COLUMN user_id INTEGER REFERENCES users(id) ON DELETE SET NULL").run();}catch(e){}
// Téléphone (2026-12-02, demande explicite : « prendre en compte les personnes qui n'ont pas de
// compte Diaspo'Actif ») — une personne sans compte ET sans e-mail (inscription par téléphone
// seul, cas déjà accepté par POST /api/insc/public/:slug/inscriptions) n'avait jusqu'ici aucun
// moyen d'être reconnue dans une liste Réseau Pro : ajouterContactListe() ne savait dédoublonner
// que par compte lié ou par e-mail. Voir le 3ᵉ embranchement ajouté dans cette fonction.
if(!_ldcCols.includes('telephone')) try{db.prepare("ALTER TABLE listes_diffusion_contacts ADD COLUMN telephone TEXT").run();}catch(e){}
if(!_ldcCols.includes('email') && _ldcCols.includes('email')) {} // email already exists
const _vsaCols = db.prepare("PRAGMA table_info(vitrine_site_admins)").all().map(c=>c.name);
[["reset_token TEXT","reset_token"],["reset_expires INTEGER","reset_expires"],["twofa_code TEXT","twofa_code"],["twofa_expires INTEGER","twofa_expires"]]
  .forEach(([def,col])=>{ if(!_vsaCols.includes(col)) try{db.prepare(`ALTER TABLE vitrine_site_admins ADD COLUMN ${def}`).run();}catch(e){} });

/* ── Table "publicites" ré-utilisée depuis l'ancien module ad-hoc : ajoute les colonnes du nouveau module régie publicitaire ── */
const _pubCols = db.prepare("PRAGMA table_info(publicites)").all().map(c=>c.name);
[["user_id INTEGER","user_id"],["media_type TEXT DEFAULT 'image'","media_type"],["media_url TEXT","media_url"],
 ["thumbnail_url TEXT","thumbnail_url"],["cta TEXT DEFAULT 'En savoir plus'","cta"],["duree_jours INTEGER DEFAULT 7","duree_jours"],
 ["cible_langue TEXT DEFAULT '[]'","cible_langue"],["cible_interet TEXT DEFAULT '[]'","cible_interet"],
 ["motif_rejet TEXT","motif_rejet"],["nb_video_views INTEGER DEFAULT 0","nb_video_views"],["nb_full_video_views INTEGER DEFAULT 0","nb_full_video_views"],
 ["charte_acceptee_le TEXT","charte_acceptee_le"]]
  .forEach(([def,col])=>{ if(!_pubCols.includes(col)) try{db.prepare(`ALTER TABLE publicites ADD COLUMN ${def}`).run();}catch(e){} });

/* ══ WALLET SYSTÈME ══ */
db.exec(`
  /* ── WALLET LEDGER (IMMUABLE — INSERT ONLY) ── */
  CREATE TABLE IF NOT EXISTS wallet_transactions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ticket_id INTEGER,                        -- billet source
    event_id INTEGER,
    type TEXT NOT NULL,                       -- 'platform_fee' | 'organizer_credit'
    beneficiaire_id INTEGER,                  -- NULL = plateforme, sinon user.id initiative
    montant REAL NOT NULL,                    -- toujours positif
    commission_rate REAL DEFAULT 0.02,
    prix_billet REAL NOT NULL,
    platform_fee REAL NOT NULL,               -- 5% du prix billet
    organizer_amount REAL NOT NULL,           -- 95% du prix billet
    timestamp TEXT DEFAULT (datetime('now'))
    -- PAS de FOREIGN KEY sur ticket_id pour préserver l'immuabilité même si ticket est modifié
  );

  /* ── PLATFORM WALLET SUMMARY ── */
  CREATE TABLE IF NOT EXISTS platform_wallet (
    id INTEGER PRIMARY KEY CHECK (id = 1),    -- ligne unique
    total_commissions REAL DEFAULT 0,
    total_transactions INTEGER DEFAULT 0,
    updated_at TEXT DEFAULT (datetime('now'))
  );
  INSERT OR IGNORE INTO platform_wallet (id, total_commissions, total_transactions) VALUES (1, 0, 0);

  /* ── Module Paiements — Lot 1 : moyens de paiement centralisés (lecture seule sur l'existant) ──
     Volontairement limité à carte bancaire / PayPal / virement bancaire pour l'instant.
     N'écrit dans aucune table de paiement existante (wallet_transactions, commandes_vitrine,
     adhesion_paiements, transactions) : ce module ne fait qu'agréger en lecture et piloter
     l'activation des moyens de paiement. */
  CREATE TABLE IF NOT EXISTS payment_methods_config (
    code TEXT PRIMARY KEY CHECK(code IN ('carte','paypal','virement')),
    libelle TEXT NOT NULL,
    actif INTEGER DEFAULT 1,
    updated_at TEXT DEFAULT (datetime('now'))
  );
  INSERT OR IGNORE INTO payment_methods_config (code, libelle, actif) VALUES
    ('carte', 'Carte bancaire', 1),
    ('paypal', 'PayPal', 1),
    ('virement', 'Virement bancaire', 1);
`);

/* -- Migration douce : ajoute les colonnes si elles n'existent pas encore -- */
const MIGRATIONS = [
  // Maracana Tracker (2026-10-17) : catégorie du match (match officiel ou entraînement entre équipes du même club), noms des
  // deux équipes, arrivée en retard d'un joueur, 2e poste d'un joueur. Aussi présentes dans les CREATE TABLE tracker_* plus bas.
  ["tracker_matchs", "categorie TEXT NOT NULL DEFAULT 'match'"],
  ["tracker_matchs", "equipe_a TEXT"],
  ["tracker_matchs", "equipe_b TEXT"],
  ["tracker_notes", "arrive_en_retard INTEGER NOT NULL DEFAULT 0"],
  ["tracker_joueurs", "poste_2 TEXT"],
  // Séance d'entraînement : un match d'entraînement appartient à une séance (présents du jour + équipes + enchaînement de matchs).
  ["tracker_matchs", "seance_id INTEGER"],
  ["tracker_matchs", "equipe_a_id INTEGER"],
  ["tracker_matchs", "equipe_b_id INTEGER"],
  ["tracker_matchs", "ordre_seance INTEGER"],
  // Point de fair-play automatique accordé à un joueur qui change d'équipe en cours de séance (s'ajoute à la note, bornée à 10).
  ["tracker_notes", "fp_bonus INTEGER NOT NULL DEFAULT 0"],
  // Points rapides et cartons d'un joueur sur un match : fair-play (points ajoutés), Joga Bonito (0 à 10), 4 cartons cumulables.
  ["tracker_notes", "fp_points INTEGER NOT NULL DEFAULT 0"],
  ["tracker_notes", "joga_bonito INTEGER NOT NULL DEFAULT 0"],
  ["tracker_notes", "carton_rouge INTEGER NOT NULL DEFAULT 0"],
  ["tracker_notes", "carton_jaune INTEGER NOT NULL DEFAULT 0"],
  ["tracker_notes", "carton_vert INTEGER NOT NULL DEFAULT 0"],
  ["tracker_notes", "carton_blanc INTEGER NOT NULL DEFAULT 0"],
  // Réglage des cartons de la journée (malus, durée, type de match) gardé avec la séance / la rencontre : modifier le réglage plus tard ne change pas le passé.
  ["tracker_seances", "cartons_json TEXT"],
  ["tracker_matchs", "cartons_json TEXT"],
  // Module "Équipe" de la vitrine (2026-09-10, demande explicite : "Équipe c'est un
  // organigramme") — tableau de {nom, fonction, rattache_a, photo}, l'arbre hiérarchique est
  // reconstruit à l'affichage à partir de rattache_a (nom du responsable), voir profil-app.html.
  ["initiatives", "vitrine_equipe_json TEXT DEFAULT '[]'"],
  // Historique fiche d'inscription — rattache une entrée à un événement précis quand la fiche
  // en couvre plusieurs (2026-09-09, demande explicite : "historique supprimable par fiche par
  // événements"). NULL pour les entrées non liées à une inscription (édition de fiche, gel...).
  ["insc_historique", "evenement_id INTEGER"],
  // Adresse exacte / coordonnées GPS d'un événement (2026-09-09, demande explicite) — texte
  // libre : adresse complète, "lat,lng" ou lien Google Maps collé (ex: depuis WhatsApp).
  // Distinct de evenements.ville/lieu (repères courts) — voir aussi le lien Itinéraire généré
  // côté evenements.html sur le même modèle que profil-app.html (mapsQuery).
  ["evenements", "lieu_gps TEXT"],
  // E-mail de bienvenue "Sceau" (Initiative/Utilisateur, 2026-09-07) — horodatage pour
  // déclencher une fois par compte (création ET rattrapage rétroactif), jamais deux fois.
  ["users", "bienvenue_envoyee_at TEXT"],
  // « Continuer avec Google » : identifiant Google stable (claim `sub`). Pour les bases déjà
  // créées — le CREATE TABLE ci-dessus ne s'applique qu'à une base neuve. L'équivalent
  // PostgreSQL est dans server/pg-init.js : les trois endroits de CLAUDE.md §5.1.
  ["users", "google_sub TEXT"],
  // Pont Billetterie → Mobiliser la diaspora (2026-09-07, demande explicite) : relie une ligne
  // "evenements" à l'événement Billetterie ("events") qui l'a générée, pour la mettre à jour
  // ou la supprimer au lieu d'en recréer une à chaque synchronisation.
  ["evenements", "source_events_id INTEGER"],
  // Formulaires & Inscriptions v2 -- Passe 2 (2026-09-09) : gel administratif des fonds,
  // orthogonal au gel de fiche deja existant (gele_le/gele_motif) -- aucune logique de
  // paiement reel derriere pour l'instant, juste le drapeau + motif.
  ["insc_fiches", "fonds_geles_le TEXT"],
  ["insc_fiches", "fonds_geles_motif TEXT"],
  // Documents & médias -- ajout de la vidéo (2026-09-09) : durée en secondes, vérifiée
  // réellement via ffprobe à l'upload, jamais déduite ou acceptée sans preuve.
  ["insc_fiches_medias", "duree_sec INTEGER"],
  // Modèle standard (2026-09-09) : une fiche par compte peut être appliquée automatiquement
  // a chaque nouvel événement créé -- un seul modèle actif a la fois par compte.
  ["insc_fiches", "est_modele_standard INTEGER DEFAULT 0"],
  // Remplace le parcours natif ID DA + DS-ID pour les modes obligatoire/validation (2026-09-09,
  // demande explicite : ne pas superposer les deux methodes sur un meme evenement).
  ["events", "insc_fiche_id INTEGER"],
  // Filtre "Gratuit / payant" de la page Événements (2026-09-07) — prix le plus bas des
  // billets de l'événement source, NULL/0 = gratuit.
  ["evenements", "prix_min REAL"],
  // Chaîne WhatsApp affichée sur la page publique (2026-09-07, demande explicite) — synchronisée
  // depuis events.whatsapp_lien par le pont Billetterie, comme prix_min ci-dessus.
  ["evenements", "whatsapp_lien TEXT"],
  // Formations — ajout du niveau Chapitre entre Module et Leçon
  ["formation_lecons", "chapitre_id INTEGER"],
  // Formations — permission de téléchargement par ressource + nombre de pages (PDF)
  ["formation_lecons", "telechargement_autorise INTEGER DEFAULT 1"],
  ["formation_lecons", "nb_pages INTEGER"],
  // Formations — enrichissement Infos générales (médias, formateur, disponibilité, accessibilité, badge)
  ["formations", "galerie_json TEXT"],
  ["formations", "resultats_attendus TEXT"],
  ["formations", "metier_concerne TEXT"],
  ["formations", "date_ouverture TEXT"],
  ["formations", "date_fermeture_inscriptions TEXT"],
  ["formations", "date_debut TEXT"],
  ["formations", "date_fin TEXT"],
  ["formations", "accessible_ordinateur INTEGER DEFAULT 1"],
  ["formations", "accessible_tablette INTEGER DEFAULT 1"],
  ["formations", "accessible_mobile INTEGER DEFAULT 1"],
  ["formations", "accessible_hors_ligne INTEGER DEFAULT 0"],
  ["formations", "temps_conseille TEXT"],
  ["formations", "badge TEXT"],
  ["formations", "langues_disponibles_json TEXT"],
  ["formations", "sous_titres INTEGER DEFAULT 0"],
  ["formations", "transcription INTEGER DEFAULT 0"],
  ["formations", "lecteur_ecran INTEGER DEFAULT 0"],
  ["formations", "police_dyslexie INTEGER DEFAULT 0"],
  ["formations", "formateur_bio TEXT"],
  ["formations", "formateur_fonction TEXT"],
  ["formations", "formateur_organisation TEXT"],
  ["formations", "formateur_annees_exp INTEGER"],
  ["formations", "formateur_site TEXT"],
  ["formations", "formateur_reseaux TEXT"],
  ["formations", "formateur_photo_url TEXT"],
  ["formations", "formateur_nom TEXT"],
  ["formations", "date_suppression_prevue TEXT"],
  ["formations", "suppression_alerte_envoyee INTEGER DEFAULT 0"],
  ["formations", "suppression_alerte_7j INTEGER DEFAULT 0"],
  ["formations", "suppression_alerte_3j INTEGER DEFAULT 0"],
  ["formations", "suppression_alerte_24h INTEGER DEFAULT 0"],
  ["formations", "date_archivage TEXT"],
  ["formations", "date_suppression_definitive TEXT"],
  ["formations", "logo_url TEXT"],
  // Billetterie V1 — early-bird + attributs enrichis par type de billet
  ["ticket_types", "avantages TEXT"],
  ["ticket_types", "devise TEXT DEFAULT 'EUR'"],
  ["ticket_types", "max_par_acheteur INTEGER"],
  ["ticket_types", "date_vente_debut TEXT"],
  ["ticket_types", "date_vente_fin TEXT"],
  ["ticket_types", "couleur TEXT DEFAULT '#2563EB'"],
  ["ticket_types", "prix_early_bird REAL"],
  ["ticket_types", "early_bird_fin TEXT"],
  // Billetterie V1 — commandes multi-billets, nominatif, code promo appliqué, validation manuelle
  ["tickets", "commande_id TEXT"],
  ["tickets", "titulaire_nom TEXT"],
  ["tickets", "titulaire_prenom TEXT"],
  ["tickets", "code_promo_id INTEGER"],
  ["tickets", "montant_reduction REAL DEFAULT 0"],
  ["tickets", "validation_manuelle_statut TEXT"],
  // Billetterie V1 — lignes de compensation remboursement (sens='debit'), historique existant reste 'credit'
  ["wallet_transactions", "sens TEXT DEFAULT 'credit'"],
  ["conversations", "sujet TEXT"],
  ["conversations", "archive_u1 INTEGER DEFAULT 0"],
  ["conversations", "archive_u2 INTEGER DEFAULT 0"],
  // Dossiers d'archivage nommés (2026-08-26) : titre choisi par chaque utilisateur à
  // l'archivage, indépendant pour chacune des deux parties de la conversation.
  ["conversations", "archive_dossier_u1 TEXT"],
  ["conversations", "archive_dossier_u2 TEXT"],
  ["conversations", "deleted_u1 INTEGER DEFAULT 0"],
  ["conversations", "deleted_u2 INTEGER DEFAULT 0"],
  ["messages", "type TEXT DEFAULT 'text'"],
  ["messages", "fichier_json TEXT"],
  ["messages", "lu INTEGER DEFAULT 0"],
  // Wallet initiative
  ["users", "wallet_balance REAL DEFAULT 0"],
  // Champs étendus utilisateurs
  ["users", "prenom TEXT"],
  ["users", "date_naissance TEXT"],
  ["users", "nationalite1 TEXT"],
  ["users", "nationalite2 TEXT"],
  ["users", "nationalite3 TEXT"],
  ["users", "origine1 TEXT"],
  ["users", "origine2 TEXT"],
  ["users", "adresse TEXT"],
  ["users", "code_postal TEXT"],
  ["users", "telephone TEXT"],
  ["users", "centres_interet TEXT DEFAULT '[]'"],
  ["users", "situation_pro TEXT"],
  // Module d'affiliation Initiative → Utilisateur (2026-07-27)
  ["initiative_membres", "message TEXT"],
  // Sync module Adhésions → Affiliations (incrément 6, 2026-08-07) : une adhésion validée
  // crée/tient à jour automatiquement l'affiliation correspondante (formule à l'origine,
  // mode payant/gratuit, dates de validité, visibilité choisie par le membre lui-même).
  ["initiative_membres", "formule_id INTEGER"],
  ["initiative_membres", "mode_adhesion TEXT"],
  ["initiative_membres", "date_debut TEXT"],
  ["initiative_membres", "date_fin TEXT"],
  ["initiative_membres", "visible_publiquement INTEGER DEFAULT 1"],
  // Partenaires identifiés depuis les affiliations (2026-12-06, server/partenariats-affilies.js) : case « partenaire », début et fin du partenariat (fin vide = sans limite).
  ["initiative_membres", "partenaire INTEGER DEFAULT 0"],
  ["initiative_membres", "partenariat_debut TEXT"],
  ["initiative_membres", "partenariat_fin TEXT"],
  ["initiative_partenaires", "source TEXT"],
  ["initiative_partenaires", "date_debut TEXT"],
  ["initiative_partenaires", "date_fin TEXT"],
  // Affichage public des membres, choisi par l'association (incrément 6) : 'tous' (défaut,
  // comportement historique inchangé) / 'dirigeants' / 'nombre' / 'masque'.
  ["initiatives", "affichage_membres TEXT DEFAULT 'tous'"],
  // Case « Afficher mon adresse publiquement » (2026-10-07) : 1 = visible (défaut), 0 = adresse, code postal, GPS et carte masqués au public.
  ["initiatives", "adresse_visible INTEGER DEFAULT 1"],
  // Photo de couverture d'un scrutin (2026-10-07).
  ["vote_scrutins", "image_url TEXT"],
  // Types de questions d'un scrutin (2026-10-10) : réglages (mode, nombre de réponses acceptées, commentaire autorisé) et commentaire anonyme du votant.
  ["vote_resolutions", "config_json TEXT"],
  ["vote_bulletins", "commentaire TEXT"],
  // Demande d'affiliation à l'initiative du côté du compte utilisateur (2026-09-09) :
  // distingue qui a lancé la relation. 'invitation' (défaut, comportement historique
  // inchangé) = l'initiative a invité le compte. 'demande' = le compte a lui-même demandé
  // à être affilié, en attente d'acceptation/refus par le responsable de l'initiative.
  ["initiative_membres", "origine TEXT DEFAULT 'invitation'"],
  // Liste de diffusion générale "Tous les membres" (2026-08-08) : alimentée à la fois par le
  // module Adhésions (formules payantes) et par la demande d'adhésion simple (sans formule),
  // pour que les deux chemins nourrissent la même fiche Réseau Pro — jamais deux contacts
  // séparés pour la même personne.
  ["initiatives", "liste_membres_generale_id INTEGER"],
  // Liste de diffusion « Toutes les affiliations » (2026-10-09) : miroir automatique des affiliations
  // acceptées de l'initiative (module Affiliations), voir syncListeAffiliations() dans server/index.js.
  ["initiatives", "liste_affiliations_id INTEGER"],
  ["users", "type_institution TEXT"],
  ["users", "statut_verification TEXT DEFAULT 'auto'"],
  // Champs de base initiatives (peuvent manquer sur DB ancienne)
  ["initiatives", "site_web TEXT"],
  ["initiatives", "reseaux_sociaux TEXT DEFAULT '{}'"],
  ["initiatives", "galerie_json TEXT DEFAULT '[]'"],
  ["initiatives", "mission TEXT"],
  ["initiatives", "historique TEXT"],
  ["initiatives", "abonnement_actif INTEGER DEFAULT 0"],
  // Champs étendus initiatives
  ["initiatives", "adresse TEXT"],
  ["initiatives", "code_postal TEXT"],
  ["initiatives", "objectifs TEXT"],
  ["initiatives", "pays_intervention TEXT DEFAULT '[]'"],
  ["initiatives", "logo_url TEXT"],
  ["initiatives", "nom_responsable TEXT"],
  ["initiatives", "prenom_responsable TEXT"],
  ["initiatives", "fonction_responsable TEXT"],
  ["initiatives", "email_responsable TEXT"],
  ["initiatives", "tel_responsable TEXT"],
  // Profil utilisateur enrichi (LinkedIn-style)
  ["users", "photo_url TEXT"],
  ["users", "bio TEXT"],
  ["users", "banner_url TEXT"],
  ["users", "titre_pro TEXT"],
  ["users", "competences TEXT DEFAULT '[]'"],
  ["users", "experiences TEXT DEFAULT '[]'"],
  ["users", "theme_couleur TEXT DEFAULT 'ocean'"],
  ["users", "privacy_json TEXT DEFAULT '{}'"],
  // Événements enrichis
  ["evenements", "description TEXT"],
  ["evenements", "places_max INTEGER"],
  ["evenements", "image_url TEXT"],
  ["evenements", "domaine TEXT"],
  ["evenements", "type_evt TEXT DEFAULT 'evenement'"],
  ["evenements", "pays TEXT"],
  ["evenements", "ville TEXT"],
  ["evenements", "origine TEXT"],
  // Formulaire d'inscription à un événement
  ["evenements_participants", "nom_complet TEXT"],
  ["evenements_participants", "email TEXT"],
  ["evenements_participants", "telephone TEXT"],
  ["evenements_participants", "nb_personnes INTEGER DEFAULT 1"],
  ["evenements_participants", "message TEXT"],
  // QR code d'inscription (2026-09-08, demande explicite) — "Mes Billets" doit garder
  // automatiquement toute preuve de participation, pas seulement les billets payés de la
  // Billetterie. Même secret HMAC que signTicket() (server/index.js), namespace distinct.
  ["evenements_participants", "qr_token TEXT"],
  ["evenements", "inscription_ouverte INTEGER DEFAULT 1"],
  ["evenements", "lien_inscription TEXT"],
  // Événements v2 — champs complémentaires
  ["evenements", "heure_debut TEXT"],
  ["evenements", "heure_fin TEXT"],
  ["evenements", "date_fin TEXT"],
  ["evenements", "lien_visio TEXT"],
  ["evenements", "visibilite TEXT DEFAULT 'public'"],
  // Événements v3 — multimédia
  ["evenements", "image_couverture TEXT"],
  ["evenements", "galerie_photos TEXT DEFAULT '[]'"],
  ["evenements", "video1_url TEXT"],
  ["evenements", "video1_titre TEXT"],
  ["evenements", "video2_url TEXT"],
  ["evenements", "video2_titre TEXT"],
  ["evenements", "pdf_url TEXT"],
  ["evenements", "pdf_nom TEXT"],
  ["evenements", "pdf_acces TEXT DEFAULT 'public'"],
  // Module Programmation — enrichissement pour le moteur de priorité
  ["evenements", "langue TEXT DEFAULT 'francais'"],
  ["evenements", "mode_participation TEXT DEFAULT 'presentiel'"],
  ["evenements", "region TEXT"],
  ["evenements", "departement TEXT"],
  // Mon Agenda — intégration Google Calendar
  ["users", "google_calendar_access_token TEXT"],
  ["users", "google_calendar_refresh_token TEXT"],
  ["users", "google_calendar_token_expiry TEXT"],
  ["users", "google_calendar_sync_mode TEXT DEFAULT 'desactive'"],
  ["users", "google_calendar_connected_email TEXT"],
  ["users", "google_calendar_last_sync TEXT"],
  ["agenda_events", "google_event_id TEXT"],
  // Ciblage d'audience des publicités (zone géographique + listes Réseau Pro)
  ["publicites", "cible_zones TEXT DEFAULT '[]'"],
  ["publicites", "cible_ville TEXT"],
  ["publicites", "cible_departement TEXT"],
  ["publicites", "cible_region TEXT"],
  ["publicites", "cible_listes TEXT DEFAULT '[]'"],
  // Billetterie events v2 — multimédia
  ["events", "image_couverture TEXT"],
  ["events", "galerie_photos TEXT DEFAULT '[]'"],
  ["events", "video1_url TEXT"],
  ["events", "video1_titre TEXT"],
  ["events", "video2_url TEXT"],
  ["events", "video2_titre TEXT"],
  ["events", "pdf_url TEXT"],
  ["events", "pdf_nom TEXT"],
  ["events", "pdf_acces TEXT DEFAULT 'public'"],
  // Billetterie events v3 — cible
  ["events", "cible_type TEXT DEFAULT 'tous'"],
  ["events", "cible_liste_ids TEXT DEFAULT '[]'"],
  // Billetterie events v4 — fiche conceptuelle
  ["events", "fc_resume TEXT"],
  ["events", "fc_objectifs TEXT"],
  ["events", "fc_public TEXT"],
  ["events", "fc_programme TEXT"],
  ["events", "fc_partenaires TEXT"],
  ["events", "fc_contact TEXT"],
  ["events", "fc_notes TEXT"],
  // Billetterie events v5 — partenaires structurés, vidéos fichiers, planification
  ["events", "fc_partenaires_ids TEXT DEFAULT '[]'"],
  ["events", "video1_thumb TEXT"],
  ["events", "video2_thumb TEXT"],
  ["events", "programmed_at TEXT"],
  ["events", "timezone TEXT DEFAULT 'Europe/Paris'"],
  // Billetterie events v6 — gestion inscriptions sécurisées
  ["events", "inscription_mode TEXT DEFAULT 'libre'"],
  ["events", "nb_places INTEGER"],
  ["events", "liste_attente INTEGER DEFAULT 0"],
  // Billetterie events v7 — rayon de publication + métriques + exposition
  ["events", "rayon_publication TEXT DEFAULT 'international'"],
  ["events", "vues_total INTEGER DEFAULT 0"],
  ["events", "vues_uniques INTEGER DEFAULT 0"],
  ["events", "nb_partages INTEGER DEFAULT 0"],
  ["events", "nb_sauvegardes INTEGER DEFAULT 0"],
  ["events", "publie_at TEXT"],
  ["events", "duree_exposition_jours INTEGER DEFAULT 20"],
  // Dossier QR Code Participants — cycle de vie
  ["events", "qr_folder_notified_at TEXT"],
  ["events", "qr_folder_purged_at TEXT"],
  // Fiche conceptuelle — pièces jointes complémentaires (2026-09-02, demande explicite) :
  // pdf_url/pdf_nom restent le PDF principal (inchangés) ; pdf_extra_json accueille les PDF
  // ajoutés via "+ Ajouter un autre PDF", au même format que galerie_photos (tableau JSON,
  // base64 comme le reste de la fiche conceptuelle — jamais un système de stockage parallèle).
  ["events", "pdf_extra_json TEXT DEFAULT '[]'"],
  // Pièce jointe (image ou PDF) spécifique au champ "Programme / Déroulé" de la fiche
  // structurée — un planning détaillé au format affiche/PDF, distinct du PDF principal.
  ["events", "fc_programme_fichier_url TEXT"],
  ["events", "fc_programme_fichier_nom TEXT"],
  // Inscription via un lien externe (2026-09-02, demande explicite) : l'organisateur a déjà
  // créé sa propre liste d'inscription ailleurs (Google Forms, etc.) et colle simplement son
  // URL — un 5e mode à côté de libre/facultative/obligatoire/validation, jamais suivi côté
  // Diaspo'Actif (pas d'ID DA/DS-ID pour ce mode, juste un bouton qui ouvre le lien).
  ["events", "inscription_lien_externe TEXT"],
  // Chaîne WhatsApp (2026-09-07, demande explicite) : logo/bouton affiché sur la page
  // publique de l'événement, ouvrant le lien de la chaîne/du groupe renseigné par
  // l'organisateur — simple lien à coller, même logique qu'inscription_lien_externe.
  ["events", "whatsapp_lien TEXT"],
  // CRM — pièces jointes (2026-09-09, demande explicite) : jusqu'à 2 photos + 3 PDF par fiche
  // Contact/Prospect, Opportunité ou Tâche. Tableaux JSON d'URLs Bunny (photos) / {url,nom}
  // (documents), même stockage que pdf_extra_json des événements — pas de table séparée.
  ["crm_contacts", "photos_json TEXT DEFAULT '[]'"],
  ["crm_contacts", "documents_json TEXT DEFAULT '[]'"],
  ["crm_opportunites", "photos_json TEXT DEFAULT '[]'"],
  ["crm_opportunites", "documents_json TEXT DEFAULT '[]'"],
  ["crm_taches", "photos_json TEXT DEFAULT '[]'"],
  ["crm_taches", "documents_json TEXT DEFAULT '[]'"],
  // Lien de la tâche étendu au-delà du seul contact CRM (2026-09-09, demande explicite) :
  // une tâche peut désormais être liée à UNE SEULE de ces 4 cibles (contact_id déjà existant,
  // ou l'une des 3 colonnes suivantes) — jamais plusieurs à la fois, voir crmResoudreLienTache()
  // dans server/index.js qui applique cette exclusivité à l'écriture.
  ["crm_taches", "liste_id INTEGER"],
  ["crm_taches", "linked_user_id INTEGER"],
  ["crm_taches", "email_libre TEXT"],
  // Pays cible / origine diaspora visée (2026-09-07, demande explicite) — jusqu'à deux pays,
  // distincts du pays/lieu physique de l'événement (pays/ville déjà existants). Nommage
  // origine1/origine2 aligné sur la convention déjà utilisée ailleurs sur la plateforme
  // (users.origine1/origine2, initiatives.origine1/origine2). Côté `events` (module
  // Billetterie), les deux colonnes sont nouvelles. Côté `evenements` (page publique),
  // origine1 réutilise la colonne `origine` déjà existante (déjà écrite par le formulaire de
  // création direct de evenements.html, champ "Origine (diaspora ciblée)") — seule origine2
  // est réellement nouvelle, pour ne pas dupliquer un mécanisme équivalent sous deux noms.
  ["events", "origine1 TEXT"],
  ["events", "origine2 TEXT"],
  ["evenements", "origine2 TEXT"],
  // Prototype de carte de membre d'une formule d'adhésion (2026-10-08) : images recto/verso + zones prénom/nom (JSON).
  ["adhesion_formules", "carte_proto_json TEXT"],
  // Promotion J-7 d'un événement (2026-10-05, demande explicite) : date de lancement (NULL = jamais lancée,
  // un seul lancement par événement), nombre de membres notifiés et post du fil créé.
  ["evenements", "promo_lancee_at TEXT"],
  ["evenements", "promo_nb_cibles INTEGER"],
  ["evenements", "promo_post_id INTEGER"],
  ["fil_posts", "promo_evenement_id INTEGER"],
  /* Compte-rendu d'événement (2026-10-05, demande explicite) : date de la relance envoyée au
     créateur (une seule fois par événement, NULL = pas encore relancé), publication dans le fil
     (fil_posts.compte_rendu_evenement_id) et emplacement « Programme » de la fiche d'inscription
     (texte + pièce jointe, mêmes champs que fc_programme de l'événement). */
  ["evenements", "cr_relance_at TEXT"],
  // Annonces officielles Diaspo'Actif (2026-10-05) : publication épinglée du fil rattachée à une annonce.
  ["fil_posts", "annonce_officielle_id INTEGER"],
  ["fil_posts", "compte_rendu_evenement_id INTEGER"],
  // Tuto vidéo partagé sur le fil (2026-10-12) : id du tuto (da_videos_tutoriels) — voir server/tuto-partage.js
  ["fil_posts", "tuto_video_id INTEGER"],
  ["da_videos_tutoriels", "diffuse_le TEXT"], /* première diffusion (fil + cloche) d'un tuto publié (2026-10-28) */
  ["insc_fiches", "programme_texte TEXT"],
  ["insc_fiches", "billet_theme TEXT DEFAULT 'dore'"], /* couleur du billet de confirmation : dore | bordeaux | gris | bleu (2026-10-28) */
  ["insc_fiches", "programme_fichier_url TEXT"],
  ["insc_fiches", "programme_fichier_nom TEXT"],
  // Formulaire « Bouton d'action » créé depuis un compte-rendu (2026-10-07) : cartouche bleue pailletée, titre du bouton, nom de l'événement.
  ["insc_fiches", "est_bouton_action INTEGER DEFAULT 0"],
  ["insc_fiches", "action_bouton_titre TEXT"],
  ["insc_fiches", "action_evenement_titre TEXT"],
  // Places restantes visibles des inscrits seulement si l'organisateur coche l'option (2026-10-31) : 0 = masquées (défaut).
  ["insc_fiches", "afficher_places INTEGER DEFAULT 0"],
  // Compte-rendu : logo de l'organisateur, partenaires (nom/logo/lien) et personnes mises en lumière (alimentent les graphiques) — 2026-10-06.
  ["evenement_comptes_rendus", "logo_url TEXT"],
  ["evenement_comptes_rendus", "partenaires_json TEXT DEFAULT '[]'"],
  ["evenement_comptes_rendus", "profils_json TEXT DEFAULT '[]'"],
  // Masquer le nombre d'inscrits sur la fiche publique (2026-09-08, demande explicite) —
  // les deux tables, comme prix_min/whatsapp_lien/origine plus haut.
  // Masqué au public PAR DÉFAUT (2026-11-02, demande explicite) : plus aucun « N inscrits »
  // public tant que l'organisateur ne l'a pas explicitement rendu visible.
  ["events", "masquer_inscrits INTEGER DEFAULT 1"],
  ["evenements", "masquer_inscrits INTEGER DEFAULT 1"],
  // Exclure un événement public de la page boutique de son organisateur, sans le rendre privé
  // (2026-10-01, demande explicite, voir POST /api/evenements et GET /api/evenements
  // &boutique=1 côté serveur) — déjà auto-réparé au runtime par ce dernier, ajouté ici aussi
  // pour les installations locales neuves.
  ["evenements", "masquer_boutique INTEGER DEFAULT 0"],
  // Agenda events — lien source
  ["agenda_events", "source_type TEXT DEFAULT 'manuel'"],
  ["agenda_events", "source_id INTEGER"],
  ["agenda_events", "event_id INTEGER"],
  // Collaborations enrichies
  ["collaborations", "titre TEXT"],
  ["collaborations", "description TEXT"],
  ["collaborations", "type_collab TEXT DEFAULT 'benevolat'"],
  ["collaborations", "competences TEXT DEFAULT '[]'"],
  ["collaborations", "deadline TEXT"],
  ["collaborations", "initiative_id INTEGER"],
  // Publications enrichies (système de publication)
  ["fil_posts", "media_url TEXT"],
  ["fil_posts", "media_type TEXT"],
  ["fil_posts", "article_titre TEXT"],
  ["fil_posts", "article_contenu TEXT"],
  ["fil_posts", "video_duree INTEGER"],
  ["fil_posts", "mentions_json TEXT DEFAULT '[]'"],
  // Reposts (style LinkedIn)
  ["fil_posts", "pub_type TEXT"],
  ["fil_posts", "original_post_id INTEGER"],
  ["fil_posts", "repost_commentaire TEXT"],
  // Tracking date sur les réactions (pour tendances engagement)
  ["fil_reactions", "created_at TEXT DEFAULT (datetime('now'))"],
  // Vues initiatives
  ["initiatives", "nb_vues INTEGER DEFAULT 0"],
  // CV & Lettres de motivation
  ["offres_candidatures", "cv_profile_id INTEGER"],
  ["offres_candidatures", "lettre_id INTEGER"],
  ["offres_candidatures", "statut_detail TEXT DEFAULT 'envoyee'"],
  ["offres_candidatures", "vu_recruteur INTEGER DEFAULT 0"],
  ["offres_candidatures", "notes_recruteur TEXT"],
  ["offres_candidatures", "evaluation_json TEXT DEFAULT '{}'"],
  ["offres_candidatures", "date_entretien TEXT"],
  ["offres_candidatures", "lieu_entretien TEXT"],
  ["offres_candidatures", "type_entretien TEXT DEFAULT 'presentiel'"],
  ["offres_candidatures", "type_candidature TEXT DEFAULT 'offre'"],
  // CV versions history
  ["cv_profiles", "versions_json TEXT DEFAULT '[]'"],
  // Page publique du CV (2026-10-09) : jeton NON devinable (jamais l'identifiant du compte) lu par le QR code, le
  // bouton « Accéder aux médias » et les envois WhatsApp/e-mail/messagerie ; partage_actif=0 coupe la page.
  ["cv_profiles", "partage_token TEXT"],
  ["cv_profiles", "partage_actif INTEGER DEFAULT 1"],
  // ── Module Recherche d'emploi & Stage : alertes ──
  ["offres", "initiative_id INTEGER"],
  ["offres", "contrat TEXT"],
  ["offres", "duree_alternance TEXT"],
  ["offres", "region TEXT"],
  ["offres", "departement TEXT"],
  ["offres", "ville TEXT"],
  ["offres", "commune TEXT"],
  ["offres", "domaine TEXT"],
  ["offres", "niveau_experience TEXT"],
  ["offres", "niveau_etudes TEXT"],
  ["offres", "teletravail INTEGER DEFAULT 0"],
  ["offres", "temps TEXT DEFAULT 'plein'"],
  ["offres", "salaire_min REAL"],
  ["offres", "salaire_max REAL"],
  ["offres", "salaire_communique INTEGER DEFAULT 1"],
  ["offres", "avantages TEXT DEFAULT '[]'"],
  ["offres", "horaires TEXT"],
  ["offres", "debut_mission TEXT"],
  ["offres", "missions TEXT DEFAULT '[]'"],
  ["offres", "diplome_requis TEXT"],
  ["offres", "langues_requises TEXT DEFAULT '[]'"],
  ["offres", "permis_requis TEXT"],
  ["offres", "certifications_requises TEXT DEFAULT '[]'"],
  ["offres", "pieces_demandees TEXT DEFAULT '[\"cv\",\"lettre\"]'"],
  ["offres", "nb_vues INTEGER DEFAULT 0"],
  // ── Module Réseau Professionnel ──
  ["initiatives", "numero_immatriculation TEXT"],
  ["initiatives", "pays_immatriculation TEXT"],
  /* Type du numéro d'immatriculation choisi par la personne (RCCM, SIREN, SIRET, RNA, IFU, AUTRE) — 2026-10-08, voir server/immatriculation.js. */
  ["initiatives", "type_immatriculation TEXT"],
  /* Niveau de vérification du numéro d'immatriculation, affiché publiquement (2026-10-18) : 'registre' (registre officiel interrogé),
     'appel' / 'courriel' / 'portail' (confirmé par l'équipe auprès de l'autorité du pays), 'justificatif_seul' (document examiné). */
  ["initiatives", "immat_verif_mode TEXT"],
  ["initiatives", "immat_verif_organisme TEXT"],
  ["initiatives", "immat_verif_le TEXT"],
  /* Journal de vérification d'un dossier (2026-10-18) : jamais public, sauf l'organisme et la date repris sur la fiche de la structure. */
  ["verifications_organisation", "mode_verification TEXT"],
  ["verifications_organisation", "verifie_aupres_de TEXT"],
  ["verifications_organisation", "contact_interlocuteur TEXT"],
  ["verifications_organisation", "dirigeant_nom TEXT"],
  ["verifications_organisation", "lien_dirigeant_ok INTEGER DEFAULT 0"],
  ["verifications_organisation", "notes_internes TEXT"],
  ["verifications_organisation", "date_verification TEXT"],
  /* Ouverture automatique de la page Premium après le profil public rempli (2026-10-12) : date à laquelle elle a été montrée (une seule fois). */
  ["profil_obligatoire", "abonnement_ouvert_at TEXT"],
  ["initiatives", "taille_structure TEXT"],
  ["initiatives", "annee_creation INTEGER"],
  ["initiatives", "services TEXT DEFAULT '[]'"],
  ["initiatives", "langues TEXT DEFAULT '[]'"],
  ["initiatives", "reseau_visible INTEGER DEFAULT 1"],
  ["initiatives", "accepte_messages INTEGER DEFAULT 1"],
  // Scanner billets — info appareil et localisation
  ["event_checkins", "device_info TEXT"],
  ["event_checkins", "latitude REAL"],
  ["event_checkins", "longitude REAL"],
  // ── Trust & Réactivité ──
  ["users", "identite_verifiee INTEGER DEFAULT 0"],
  ["users", "documents_verifies INTEGER DEFAULT 0"],
  ["users", "diplomes_verifies INTEGER DEFAULT 0"],
  ["users", "entreprise_verifiee INTEGER DEFAULT 0"],
  ["users", "trust_score REAL DEFAULT 0"],
  ["users", "trust_computed_at TEXT"],
  ["users", "reactivity_stars INTEGER DEFAULT 0"],
  ["users", "avg_response_hours REAL"],
  ["users", "response_rate REAL"],
  ["users", "last_active TEXT DEFAULT (datetime('now'))"],
  ["users", "signalements_confirmes INTEGER DEFAULT 0"],
  ["users", "is_verified INTEGER DEFAULT 0"],
  ["users", "is_official INTEGER DEFAULT 0"],
  ["users", "nb_connexions INTEGER DEFAULT 0"],
  // ── Relance "première publication" (2026-10-09, demande explicite) — voir server/relance-publication.js.
  // Posée une seule fois, jamais réinitialisée : marque la 1re publication propre (pas un partage/republication).
  ["users", "premiere_publication_le TEXT"],
  // ── Publication préparée automatiquement (2026-11-12, demande explicite) — voir server/proposition-publication.js.
  // nb = propositions déjà affichées (2 au plus), en_cours = carte à montrer, vue = l'affichage du cycle en cours est déjà compté.
  ["users", "prop_pub_nb INTEGER DEFAULT 0"],
  ["users", "prop_pub_en_cours INTEGER DEFAULT 0"],
  ["users", "prop_pub_vue INTEGER DEFAULT 0"],
  // ── Événement épinglé "3 mois de Premium offerts" (2026-10-09, demande explicite) : marque
  // l'événement qui doit toujours apparaître en premier, quels que soient les autres événements
  // créés ensuite — même idiome que produits_vitrine.mis_en_avant / cagnottes.est_vedette.
  ["evenements", "epingle_permanent INTEGER DEFAULT 0"],
  ["evenements", "lien_plus_info TEXT"],
  // « Ajouter à mon agenda » (2026-10-13) : événement du Calendrier Diaspora copié dans l'agenda personnel — évite les doublons.
  ["agenda_events", "evenement_id INTEGER"],
  // Souscription Premium (2026-10-13) : preuve de la renonciation au droit de rétractation + date du premier prélèvement (fin de la période offerte).
  ["accred_paiements", "renonciation_at TEXT"],
  ["accred_paiements", "renonciation_version TEXT"],
  ["accred_paiements", "renonciation_ip TEXT"],
  ["accred_paiements", "facturation_debut TEXT"],
  // ── Bannière "Installer l'app" (PWA) — 2026-08-18 : réglage "Ne plus afficher" lié au compte,
  // réactivable depuis Confidentialité (voir buildPrivacyPanel() dans profil-app.html) ──
  ["users", "pwa_prompt_dismiss INTEGER DEFAULT 0"],
  ["users", "temoignage_statut TEXT DEFAULT 'non_demande'"],
  ["users", "temoignage_derniere_demande TEXT"],
  ["users", "demo_vue INTEGER DEFAULT 0"],
  // ── Vérification d'identité (Stripe Identity) — 🔐 "Vérifier mon identité" ──
  ["users", "stripe_identity_session_id TEXT"],
  ["users", "identite_verifiee_le TEXT"],
  ["users", "identite_expire_le TEXT"],
  ["users", "identite_renouvellement_notifie INTEGER DEFAULT 0"],
  // ── Cohérence origine/nationalité déclarée vs document Stripe Identity ──
  ["users", "identite_pays_document TEXT"],
  ["users", "identite_mismatch INTEGER DEFAULT 0"],
  // ── Galerie photo personnelle (miroir de initiatives.galerie_json) ──
  ["users", "galerie_json TEXT"],
  // ── Vérification d'organisation (initiatives) — 🏢 "Organisation vérifiée" ──
  ["initiatives", "organisation_verifiee INTEGER DEFAULT 0"],
  ["initiatives", "organisation_verifiee_le TEXT"],
  ["initiatives", "organisation_expire_le TEXT"],
  ["initiatives", "stripe_identity_session_id TEXT"],
  ["initiatives", "signalements_confirmes INTEGER DEFAULT 0"],
  ["initiatives", "commune TEXT"],
  ["initiatives", "departement TEXT"],
  ["initiatives", "comment_entendu TEXT"],
  ["initiatives", "attentes TEXT"],
  ["initiatives", "autorisation_temoignage INTEGER DEFAULT 0"],
  ["initiatives", "nb_salaries INTEGER DEFAULT 0"],
  ["initiatives", "linkedin TEXT"],
  ["initiatives", "twitter TEXT"],
  ["initiatives", "youtube TEXT"],
  ["initiatives", "forme_autre TEXT"],
  ["initiatives", "pays_origine TEXT"],
  // Partenaires Officiels — champs de configuration visibilité
  ["partenaires_officiels", "priorite INTEGER DEFAULT 0"],
  ["partenaires_officiels", "mise_en_avant INTEGER DEFAULT 0"],
  ["partenaires_officiels", "periode_debut TEXT"],
  ["partenaires_officiels", "periode_fin TEXT"],
  ["partenaires_officiels", "slogan TEXT"],
  ["partenaires_officiels", "cles_matching TEXT DEFAULT '[]'"],
  // ── Comptes Étatiques ──
  ["users", "type_organisme TEXT"],
  ["users", "nom_institution TEXT"],
  ["users", "sigle_institution TEXT"],
  ["users", "description_institution TEXT"],
  ["users", "tel_secondaire TEXT"],
  ["users", "email_officiel TEXT"],
  ["users", "email_secondaire TEXT"],
  ["users", "site_officiel TEXT"],
  ["users", "facebook_officiel TEXT"],
  ["users", "twitter_officiel TEXT"],
  ["users", "linkedin_officiel TEXT"],
  ["users", "youtube_officiel TEXT"],
  ["users", "instagram_officiel TEXT"],
  ["users", "tiktok_officiel TEXT"],
  ["users", "whatsapp_officiel TEXT"],
  ["users", "telegram_officiel TEXT"],
  ["users", "nom_responsable_etatique TEXT"],
  ["users", "prenom_responsable_etatique TEXT"],
  ["users", "fonction_responsable_etatique TEXT"],
  ["users", "service_direction_responsable TEXT"],
  ["users", "adresse_pro_responsable TEXT"],
  ["users", "date_prise_fonction TEXT"],
  ["users", "date_fin_mandat TEXT"],
  ["users", "photo_responsable TEXT"],
  ["users", "email_responsable_etatique TEXT"],
  ["users", "tel_responsable_etatique TEXT"],
  ["users", "declaration_officielle INTEGER DEFAULT 0"],
  ["users", "statut_etatique TEXT DEFAULT 'declare'"],
  ["users", "domaine_utilisateur TEXT"],
  // ── Comptes Étatiques v2 : 4 sections ──
  // Section 1 – Institution
  ["users", "date_creation_institution TEXT"],
  ["users", "devise_institution TEXT"],
  ["users", "logo_url TEXT"],
  // Section 2 – Pays d'origine / autorité de rattachement
  ["users", "pays_origine_institution TEXT"],
  ["users", "ministere_tutelle TEXT"],
  ["users", "administration_rattachement TEXT"],
  ["users", "region_origine TEXT"],
  // Section 3 – Pays d'exercice
  ["users", "pays_exercice TEXT"],
  ["users", "region_exercice TEXT"],
  ["users", "departement_exercice TEXT"],
  ["users", "ville_exercice TEXT"],
  ["users", "adresse_exercice TEXT"],
  ["users", "code_postal_exercice TEXT"],
  ["users", "coordonnees_gps TEXT"],
  ["users", "horaires_ouverture TEXT"],
  ["users", "site_local TEXT"],
  // Profil public Collectivité
  ["users", "reseaux_sociaux_officiels TEXT"],
  ["users", "documents_publics_json TEXT DEFAULT '[]'"],
  ["users", "presentation_gouvernance TEXT"],
  ["users", "projets_en_cours_json TEXT DEFAULT '[]'"],
  // Section 4 – Responsable
  ["users", "signature_responsable TEXT"],
  // Hiérarchie institutionnelle
  ["users", "parent_institution_id INTEGER"],
  // ── Badge disponibilité emploi ──
  ["users", "disponible_pour_travailler INTEGER DEFAULT 0"],
  // ── Recrutement campagnes enrichies ──
  ["recrutement_campagnes", "titre_poste TEXT"],
  ["recrutement_campagnes", "secteur_activite TEXT"],
  ["recrutement_campagnes", "region TEXT"],
  ["recrutement_campagnes", "departement TEXT"],
  ["recrutement_campagnes", "teletravail TEXT DEFAULT 'non'"],
  ["recrutement_campagnes", "niveau_etudes TEXT"],
  ["recrutement_campagnes", "experience_annees TEXT"],
  ["recrutement_campagnes", "competences TEXT DEFAULT '[]'"],
  ["recrutement_campagnes", "langues TEXT DEFAULT '[]'"],
  ["recrutement_campagnes", "certifications TEXT DEFAULT '[]'"],
  ["recrutement_campagnes", "qualites TEXT DEFAULT '[]'"],
  ["recrutement_campagnes", "date_debut TEXT"],
  ["recrutement_campagnes", "duree_mission TEXT"],
  ["recrutement_campagnes", "remuneration TEXT"],
  ["recrutement_campagnes", "devise TEXT DEFAULT 'EUR'"],
  ["recrutement_campagnes", "nb_postes INTEGER DEFAULT 1"],
  ["recrutement_campagnes", "photos_json TEXT DEFAULT '[]'"],
  ["recrutement_campagnes", "pdf_b64 TEXT"],
  ["recrutement_campagnes", "pdf_nom TEXT"],
  ["recrutement_campagnes", "date_limite_candidature TEXT"],
  ["recrutement_campagnes", "nb_commentaires INTEGER DEFAULT 0"],
  ["recrutement_campagnes", "nb_favoris INTEGER DEFAULT 0"],
  ["recrutement_campagnes", "nb_republications INTEGER DEFAULT 0"],
  ["recrutement_campagnes", "fil_post_id INTEGER"],
  ["recrutement_campagnes", "type_contrat TEXT"],
  // ── Recrutement candidatures enrichies ──
  ["recrutement_candidatures", "cv_snapshot TEXT"],
  ["recrutement_candidatures", "lettre_snapshot TEXT"],
  ["recrutement_candidatures", "documents_json TEXT DEFAULT '[]'"],
  // ── Sondages enrichis ──
  ["sondages", "rayon_publication TEXT DEFAULT 'national'"],
  ["sondages", "nb_vues INTEGER DEFAULT 0"],
  ["sondages", "nb_reactions INTEGER DEFAULT 0"],
  ["sondages", "nb_commentaires INTEGER DEFAULT 0"],
  ["sondages", "nb_republications INTEGER DEFAULT 0"],
  ["sondages", "nb_favoris INTEGER DEFAULT 0"],
  ["sondages", "photos_json TEXT DEFAULT '[]'"],
  ["sondages", "pdf_b64 TEXT"],
  ["sondages", "pdf_nom TEXT"],
  ["sondages", "video_url TEXT"],
  ["sondages", "objectif TEXT"],
  ["sondages", "categorie TEXT DEFAULT 'autre'"],
  ["sondages", "ville TEXT"],
  ["sondages", "pays TEXT"],
  ["sondages", "region TEXT"],
  ["sondages", "departement TEXT"],
  ["sondages", "confidentialite TEXT DEFAULT 'anonyme'"],
  ["sondages", "resultats_visibles TEXT DEFAULT 'apres_cloture'"],
  ["sondages", "date_debut TEXT"],
  ["sondages", "une_reponse_par_compte INTEGER DEFAULT 1"],
  ["sondages", "modification_autorisee INTEGER DEFAULT 0"],
  ["sondages", "fil_post_id INTEGER"],
  // Sondages (2026-11-04) : informations demandées aux répondants + historique des périodes de publication (30 jours max chacune)
  ["sondages", "champs_repondant_json TEXT DEFAULT '[]'"],
  ["sondages", "periodes_json TEXT DEFAULT '[]'"],
  // Sondages (2026-11-05) : lieux de diffusion choisis par le créateur ({fil, profil}) + réponses de personnes sans compte
  ["sondages", "diffusion_json TEXT DEFAULT '{}'"],
  ["sondage_reponses", "repondant_id INTEGER"],
  // ── Questions sondage enrichies ──
  ["sondage_questions", "description TEXT"],
  ["sondage_questions", "min_label TEXT"],
  ["sondage_questions", "max_label TEXT"],
  ["sondage_questions", "min_val INTEGER DEFAULT 1"],
  ["sondage_questions", "max_val INTEGER DEFAULT 5"],
  // Module Signalement de compte & Gestion des litiges — suspension effective
  ["users", "suspendu_jusqu_au TEXT"],
  ["users", "suspendu_definitif INTEGER DEFAULT 0"],
  // Traçabilité de la migration ponctuelle depuis account_reports/initiative_reports
  // (ex: "account_reports:12") — empêche une double migration si le bouton est cliqué 2 fois
  ["signalements", "origine_migration TEXT"],
  // Pénalité disciplinaire cumulée (0-100) issue des décisions de signalement avérées,
  // appliquée au score de confiance UNIQUEMENT après décision admin (jamais sur simple signalement)
  ["users", "penalite_disciplinaire INTEGER DEFAULT 0"],
  // Module Premium — délai de grâce après échec de prélèvement (même pattern que pub_abonnements)
  ["user_accreditations", "grace_until TEXT"],
  // Module Parrainage Initiative -50% — traçabilité générique multi-mécanisme (D'A +
  // parrainage, et tout futur mécanisme) : "ce Premium a-t-il été payé à 100% ou réduit ?".
  // accred_paiements.montant reste TOUJOURS le prix plein (cf. commentaire à sa création,
  // POST /api/accreditations/:type/payer) donc inutilisable seul pour cette question.
  ["accred_paiements", "reduction_pct_appliquee REAL DEFAULT 0"],
  ["user_accreditations", "reduction_pct_appliquee REAL DEFAULT 0"],
  // Réduction automatique « comptes liés » (2026-10-31) — date du PREMIER prélèvement réel (jamais la gratuité),
  // posée par le webhook invoice.payment_succeeded ; sert de délai de sécurité avant d'accorder la réduction.
  ["user_accreditations", "premier_paiement_le TEXT"],
  // Rubrique Vitrines — date de dernière modification publique de la vitrine (tri "Dernière mise à jour")
  ["initiatives", "updated_at TEXT"],
  // Module Administrateurs Junior — suspension manuelle (réversible), distincte du verrouillage
  // automatique à 3 échecs (echecs_connexion) : action explicite de l'administrateur principal.
  ["admin_junior_meta", "suspendu INTEGER DEFAULT 0"],
  // Formulaires d'inscription v2 — visibilité configurable par formulaire (cahier des charges
  // 2026-08-19, règles #15-19) : montant collecté visible par défaut, participants masqués par
  // défaut. Deux colonnes séparées (pas un seul JSON) pour rester filtrable en SQL simplement.
  ["formulaires_inscription", "visibilite_montant TEXT DEFAULT 'visible'"],
  ["formulaires_inscription", "visibilite_participants TEXT DEFAULT 'masque'"],
  ["formulaires_inscription", "code_acces TEXT"],
  ["formulaire_inscriptions", "checkin_at TEXT"],
  ["formulaire_inscriptions", "checkin_par INTEGER"],
  // Onglet "Votes publiés" (2026-08-19) : quelle liste Réseau professionnel précise a résolu
  // chaque électeur — resolveVoteElecteurs() ne trackait jusqu'ici que la catégorie large
  // (source), jamais l'id de liste. Reste NULL pour les sources sans liste (tous_actifs,
  // abonnes, adhesion) et pour les électeurs déjà résolus avant cette migration.
  ["vote_electeurs", "liste_id INTEGER"],
  // Business Plan — 3 niveaux de profondeur (Essentiel/Professionnel/Investisseur),
  // mémorise le dernier niveau choisi pour rouvrir le formulaire dans le même état.
  ["business_plans", "niveau_profondeur TEXT DEFAULT 'essentiel'"],
  // Business Plan — présentation visuelle (2026-08-31) : photo principale (réutilisée partout :
  // carte liste, bannière consultation, export), galerie de photos secondaires, vidéo de pitch
  // courte (≤2 min, vérifié côté client — voir POST /api/business-plans/:id/media).
  ["business_plans", "photo_principale_url TEXT"],
  ["business_plans", "galerie_json TEXT DEFAULT '[]'"],
  ["business_plans", "video_pitch_url TEXT"],
  // Business Plan — gestion multidevise (2026-08-31, cahier des charges dédié) : monnaie de
  // référence obligatoire + jusqu'à 2 monnaies secondaires avec taux figé par plan (point 7).
  // Colonne racine (comme niveau_profondeur) plutôt que nichée dans sections_json : c'est un
  // réglage de tout le document, pas d'une section précise, et il doit pouvoir se sauvegarder
  // indépendamment de la section en cours d'édition (voir PUT /api/business-plans/:id/devise-config).
  // Rétrocompatibilité (point 28) : NULL ici => CurrencyManager applique EUR par défaut, aucune
  // donnée existante n'est modifiée.
  ["business_plans", "devise_config TEXT"],
  // Cagnotte — demande d'accès (cahier des charges 2026-09-01) : la table
  // cagnotte_participants_autorises devient la source unique pour l'accès à une cagnotte
  // privée, qu'il soit accordé directement par le créateur (comportement historique,
  // statut='approved' par défaut ci-dessous pour toutes les lignes déjà en production) ou
  // demandé par un visiteur puis validé/refusé. Un seul historique par (cagnotte_id, email) —
  // pas une table séparée, conformément à la consigne « ne pas recréer un système parallèle » :
  // les vérifications d'accès existantes (public/:slug, participer, actualites) gagnent
  // simplement un filtre AND statut='approved'.
  // Valeurs possibles : 'pending' | 'approved' | 'rejected' | 'revoked' — validées en JS
  // (server/index.js), pas par CHECK ici : aucune autre entrée MIGRATIONS n'en utilise
  // (ALTER TABLE ADD COLUMN + CHECK est risqué sur SQLite ancien, et non repris par le
  // parseur de colonnes de pg-init.js), donc on reste sur le même standard que le reste
  // du fichier plutôt que d'introduire un cas particulier.
  ["cagnotte_participants_autorises", "statut TEXT NOT NULL DEFAULT 'approved'"],
  ["cagnotte_participants_autorises", "nom TEXT"],
  ["cagnotte_participants_autorises", "message TEXT"],
  ["cagnotte_participants_autorises", "requested_at TEXT"],
  ["cagnotte_participants_autorises", "approved_at TEXT"],
  ["cagnotte_participants_autorises", "rejected_at TEXT"],
  ["cagnotte_participants_autorises", "revoked_at TEXT"],
  ["cagnotte_participants_autorises", "approved_by INTEGER"],
  ["cagnotte_participants_autorises", "rejected_by INTEGER"],
  ["cagnotte_participants_autorises", "revoked_by INTEGER"],
  // adhesion_membres.reponses_json (module Adhésions, incrément 2, 2026-08-07) — vivait comme
  // ALTER TABLE ad-hoc isolé plus loin dans ce fichier, AVANT la CREATE TABLE de
  // adhesion_membres (donc jamais appliqué sur une base neuve, cf. correctif du 2026-09-01
  // sur l'ordre des migrations) ; déplacé ici pour repasser par appliquerMigrations(), déjà
  // appelée une seconde fois après la création de cette table (voir plus bas).
  ["adhesion_membres", "reponses_json TEXT DEFAULT '{}'"],
  // Dossier des adhérents (2026-11-05, demande explicite) : date de naissance + statut de la carte
  // de membre physique (not_edited | edited | delivered). Miroir dans pg-init.js (COLONNES_MIGRATION).
  ["adhesion_membres", "date_naissance TEXT"],
  ["adhesion_membres", "card_status TEXT DEFAULT 'not_edited'"],
  ["adhesion_membres", "card_edited_at TEXT"],
  ["adhesion_membres", "card_delivered_at TEXT"],
  ["adhesion_membres", "card_updated_by INTEGER"],
  ["adhesion_membres", "numero_adherent TEXT"],
  ["adhesion_membres", "fonction TEXT"],
  /* Membres « par affiliation » (2026-12-19, server/adhesion-affiliation.js) : catégorie de la fiche (par paiement / par affiliation) et formule technique
     « Membre par affiliation » (inactive, jamais proposée sur la page publique « Adhérer »). Fiches existantes = par paiement. */
  ["adhesion_membres", "origine TEXT DEFAULT 'paiement'"],
  ["adhesion_formules", "origine TEXT"],
  // Module Paramètres du compte — taxonomie "domaine d'activité" unifiée (2026-09-04) :
  // un domaine (liste fermée avec icône, assets/domaines-activite.js) + jusqu'à 2 sous-domaines
  // en texte libre, partagée entre comptes individuels (users) et initiatives, remplaçant à
  // terme les anciennes listes disjointes (users.domaine_utilisateur jamais affiché nulle part ;
  // initiatives.domaine, liste différente sans icônes). Additif : les anciennes colonnes restent
  // intactes, l'affichage bascule sur les nouvelles UNIQUEMENT quand un compte les a renseignées
  // (migration "self-service", jamais de ré-écriture automatique des comptes existants).
  ["users", "domaine_principal TEXT"],
  ["users", "sous_domaine_1 TEXT"],
  ["users", "sous_domaine_2 TEXT"],
  ["initiatives", "domaine_principal TEXT"],
  ["initiatives", "sous_domaine_1 TEXT"],
  ["initiatives", "sous_domaine_2 TEXT"],
  // Notifications (Paramètres du compte) : réutilise le seul pattern de préférence réel et
  // générique disponible (pas de fabrication de catégories qui ne déclenchent rien) — un
  // opt-out des e-mails non essentiels. Les e-mails de sécurité/transactionnels (vérification,
  // réinitialisation, confirmation de billet...) restent TOUJOURS envoyés, ce booléen ne les
  // concerne pas.
  ["users", "notif_emails_non_essentiels INTEGER DEFAULT 1"],
  // Recensement — image d'illustration de la campagne (facultative) + suppression différée
  // (3 jours de latence avant suppression définitive, pour rattraper une erreur). Pas de
  // nouvelle valeur dans le CHECK de `statut` (jamais modifier un CHECK sur une table
  // existante) : la suppression programmée est un état ORTHOGONAL porté par cette seule
  // colonne, quel que soit le statut (brouillon/actif/suspendu/termine) au moment de la
  // demande.
  ["recensements", "image_url TEXT"],
  ["recensements", "suppression_prevue_le TEXT"],
  // Gel administratif (module Observatoire Recensement) — même principe : ORTHOGONAL au
  // `statut` existant, jamais de nouvelle valeur dans son CHECK. gele_le non NULL bloque les
  // nouvelles déclarations et le retire de la liste publique, sans toucher au statut propre
  // du créateur (actif/suspendu/...), qui reprend son cours normal dès le dégel.
  ["recensements", "gele_le TEXT"],
  ["recensements", "gele_motif TEXT"],
  // Carnet professionnel (2026-09-18, cahier des charges §1-35) — second type de recensement.
  // `type` reste verrouillé CHECK(type IN ('denombrement')) — jamais touché (voir commentaire
  // ci-dessus). `modele` est le VRAI discriminant applicatif pour tout code écrit depuis cette
  // extension ('denombrement'|'carnet_professionnel'), en colonne libre donc sans ce risque.
  ["recensements", "modele TEXT DEFAULT 'denombrement'"],
  // Qui peut voir la campagne/ses fiches (§15-17) : { publique:bool, membres:bool,
  // emails_autorises:[...], listes_ids:[...] } — JSON libre, indépendant du champs_config_json
  // existant qui ne porte que la LISTE des champs, pas les règles d'accès à la fiche.
  ["recensements", "acces_config_json TEXT DEFAULT '{}'"],
  // Déclarations Carnet professionnel (§18) : visibilité PAR CHAMP, orthogonale à
  // acces_config_json ci-dessus qui régit l'accès à LA FICHE. "Une donnée collectée n'est pas
  // nécessairement une donnée publiée" (§32) — appliquée en la stockant par déclaration (pas
  // par recensement) : deux personnes du même carnet peuvent choisir des niveaux différents
  // pour le même champ. { [champ_id]: 'prive'|'autorises'|'membres'|'public' }, absent = privé.
  ["recensement_declarations", "visibilite_champs_json TEXT DEFAULT '{}'"],
  // Action administrateur directe depuis l'annuaire (2026-09-19) — invisibilité temporaire ou
  // définitive dans les résultats de recherche, même modèle que suspendu_jusqu_au/definitif
  // ci-dessus mais ORTHOGONALE à la suspension : un compte invisible reste pleinement
  // fonctionnel (connexion, messages...), juste absent de l'annuaire public le temps choisi.
  ["users", "invisible_annuaire_jusqu_au TEXT"],
  ["users", "invisible_annuaire_definitif INTEGER DEFAULT 0"],
  // Koffi, conseiller de l'Annuaire (2026-10-31) : 1 = le compte a choisi de NE PAS être proposé par Koffi (et, par réciprocité, ne peut pas utiliser le conseiller). Décoché par défaut.
  ["users", "kofi_non_propose INTEGER DEFAULT 0"],
  // Collaboration CRM (2026-09-24, demande explicite : "crée une affiliation au CRM bien
  // spécifique") — "à qui appartient ce contact/cette opportunité/cette tâche" au sein d'une
  // équipe, une fois que le CRM n'est plus mono-utilisateur (voir crm_collaborateurs,
  // server/index.js). NULL = non assigné. Pas de colonne sur crm_pipeline : une ligne pipeline
  // est 1:1 avec un contact (voir son commentaire de création), l'assignation du contact suffit
  // déjà — une deuxième colonne y ferait juste deux sources de vérité à resynchroniser.
  ["crm_contacts", "assigne_a INTEGER"],
  ["crm_opportunites", "assigne_a INTEGER"],
  ["crm_taches", "assigne_a INTEGER"],
  // Sponsors / Partenaires d'une fiche d'inscription (2026-09-28, demande explicite) — miroir de
  // pg-init.js COLONNES_MIGRATION (voir son commentaire sur le pourquoi de cette duplication).
  ["insc_fiches", "sponsors_json TEXT DEFAULT '[]'"],
  ["insc_fiches", "partenaires_json TEXT DEFAULT '[]'"],
  // Lien de parrainage attaché à une fiche (2026-09-28, demande explicite) — permet à un
  // visiteur sans compte Diaspo'Actif d'en créer un via ce lien d'invitation depuis la page
  // publique, sans fermer l'inscription en cours (ouvert dans un nouvel onglet côté client).
  // Référence la table invitations (module Parrainage), jamais copiée/dupliquée ici.
  ["insc_fiches", "parrainage_invitation_id INTEGER"],
  // Refus PAR DOCUMENT de candidature (2026-09-28, demande explicite) — voir le commentaire
  // détaillé sur les CREATE TABLE insc_candidature_uploads / insc_candidature_visiteur_uploads.
  ["insc_candidature_uploads", "statut TEXT NOT NULL DEFAULT 'en_attente'"],
  ["insc_candidature_uploads", "motif_refus TEXT"],
  ["insc_candidature_visiteur_uploads", "statut TEXT NOT NULL DEFAULT 'en_attente'"],
  ["insc_candidature_visiteur_uploads", "motif_refus TEXT"],
  // Mini-formulaire de candidature (2026-10-06, demande explicite) : définition (champs demandés/obligatoires) sur la
  // configuration + réponses du candidat (connecté ou visiteur). Miroir manuel dans server/pg-init.js.
  // Compte-rendu : plusieurs boutons d'action cumulables (2026-10-06), miroir dans server/pg-init.js.
  ["evenement_comptes_rendus", "actions_json TEXT"],
  ["insc_candidature_config", "formulaire_json TEXT"],
  ["insc_candidature_declarations", "reponses_json TEXT"],
  ["insc_candidature_declarations_visiteurs", "reponses_json TEXT"],
  // Partenaires & sponsors PAR DÉFAUT d'une initiative (2026-09-28, demande explicite) — liste
  // [{nom, logo_url}] indépendante de vitrine_partenaires_json (la vitrine reste en saisie
  // manuelle, décision explicite) : sert uniquement de point de départ recopié sur CHAQUE
  // NOUVELLE fiche d'inscription (insc_fiches.partenaires_json/sponsors_json) au moment de sa
  // création — jamais un lien vivant, l'organisateur reste libre de retirer/masquer sur une
  // fiche précise sans jamais modifier cette liste source ni les fiches déjà créées.
  ["initiatives", "partenaires_evenements_json TEXT DEFAULT '[]'"],
  ["initiatives", "sponsors_evenements_json TEXT DEFAULT '[]'"],
  // Image d'illustration à droite du texte "Présentation de la boutique" (2026-09-29, demande
  // explicite) — facultative, jamais requise.
  ["initiatives", "vitrine_presentation_image_url TEXT"],
  // Relais Diaspora (2026-10-13, prototype local demandé explicitement — PAS encore sur Neon).
  // Producteur : compte Initiative classique + ce drapeau, créé/géré par l'administrateur.
  ["users", "est_relais_diaspora INTEGER DEFAULT 0"],
  // Invité "Utilisateur Relais Diaspora" : compte temporaire scopé à UNE fiche d'inscription,
  // effacé définitivement à relais_invite_expire_le (purge paresseuse, voir server/index.js).
  ["users", "relais_invite_fiche_id INTEGER"],
  ["users", "relais_invite_axe TEXT"],
  ["users", "relais_invite_expire_le TEXT"],
  ["users", "relais_invite_permissions_json TEXT DEFAULT '{}'"],
  ["users", "relais_invite_cree_par_user_id INTEGER"],
  // Publication programmée d'un événement brouillon (2026-10-28, demande explicite, depuis la
  // liaison fiche↔événement d'inscriptions-admin.html) : seule source de programmation pour la
  // table evenements (aucune autre n'existe à ce jour) — écrasée à chaque nouvel appel de
  // PATCH /api/evenements/:id/programmer-publication, donc par construction toujours prioritaire
  // sur toute programmation précédente. Vérifiée paresseusement (pas de cron) à chaque lecture
  // publique (GET /api/evenements et GET /api/evenements/:id) : passée l'échéance, l'événement
  // bascule statut='ouvert' et ce champ est effacé.
  ["evenements", "publication_programmee_le TEXT"],
  // Prolongation des inscriptions (2026-10-30, demande explicite : « pouvoir prolonger la durée
  // des inscriptions quand la date est arrivée à terme ») — concerne uniquement le formulaire
  // d'inscription minimal intégré à l'événement (sans fiche liée, sans lien externe) : une fiche
  // liée garde sa propre date de fermeture (insc_fiches.date_fermeture_inscriptions, déjà
  // modifiable depuis inscriptions-admin.html). Tant que cette date est dans le futur, le
  // bouton "S'inscrire" reste proposé même si l'événement est par ailleurs "terminé"
  // (evenementEstTermine) — voir inscriptionsProlongeesActives() côté serveur.
  ["evenements", "inscriptions_prolongees_jusquau TEXT"],
  // Prolongation d'une fiche d'inscription (2026-10-31, demande explicite : pouvoir prolonger aussi
  // les fiches liées et leurs candidatures, par ex. Trophée Ngovu) — pose la nouvelle date de
  // fermeture dans date_fermeture_inscriptions ; cette colonne en garde la trace pour que la fiche
  // reste ouverte même si l'événement lié est déjà terminé (voir GET /api/insc/public/:slug).
  ["insc_fiches", "prolongee_jusquau TEXT"],
  // Liste Réseau Pro créée automatiquement à la création de la fiche (2026-12-02, demande
  // explicite : garder une trace de tous les inscrits même si la fiche est supprimée) —
  // référence listes_diffusion.id SANS clé étrangère : la liste doit survivre à la suppression
  // de la fiche (voir DELETE /api/insc/fiches/:id, qui ne touche jamais à listes_diffusion).
  ["insc_fiches", "reseau_pro_liste_id INTEGER"],
  // Dossiers par événement (2026-12-10, demande explicite : un espace « Fiches par événement » qui range
  // les listes générées automatiquement pour chaque événement, afin de pouvoir joindre les participants
  // par e-mail ou par Diaspo'Actif même une fois la fiche d'inscription supprimée). evenement_id est
  // volontairement SANS clé étrangère : le dossier survit à la suppression de l'événement ; son titre,
  // sa date et son lieu sont recopiés dans evenement_json. type_liste : 'inscrits' | 'presents' |
  // 'attente' | 'billets' pour une liste d'événement, 'fiche' pour la liste Réseau Pro d'une fiche.
  ["listes_diffusion", "evenement_id INTEGER"],
  ["listes_diffusion", "type_liste TEXT"],
  ["listes_diffusion", "evenement_json TEXT"],
  // Coordonnées complètes d'un contact de liste (prénom, nom de famille, adresse...) + copie de tout ce
  // que la personne a donné à l'inscription (donnees_json), conservée même si l'inscription disparaît.
  ["listes_diffusion_contacts", "prenom TEXT"],
  ["listes_diffusion_contacts", "nom_famille TEXT"],
  ["listes_diffusion_contacts", "adresse TEXT"],
  ["listes_diffusion_contacts", "code_postal TEXT"],
  ["listes_diffusion_contacts", "ville TEXT"],
  ["listes_diffusion_contacts", "pays TEXT"],
  ["listes_diffusion_contacts", "donnees_json TEXT"],
  // Encaissement ouvert aux particuliers (2026-12-03) : 'individual' ou 'company'. Miroir de la
  // colonne ajoutée au CREATE TABLE de stripe_connect_accounts (voir le commentaire là-bas) — cette
  // table est créée APRÈS le premier appel à appliquerMigrations(), c'est le second passage (bas de
  // ce fichier) qui applique cette entrée aux bases déjà existantes.
  // ⚠ Rappel : les ALTER TABLE SQLite ne sont JAMAIS joués sur PostgreSQL — l'entrée équivalente est
  // dans COLONNES_MIGRATION de server/pg-init.js, seul chemin automatique vers la production.
  ["stripe_connect_accounts", "business_type TEXT"],
];

/* Initialise updated_at pour les initiatives déjà existantes (jamais modifiées depuis) —
   sans ce repli, elles resteraient NULL et disparaîtraient toujours en dernier du tri
   "Dernière mise à jour" au lieu de refléter leur date de création. */
try { db.exec("UPDATE initiatives SET updated_at=created_at WHERE updated_at IS NULL"); } catch (_) {}

/* ===== COMPTES ÉTATIQUES : tables spécifiques ===== */
db.exec(`
  CREATE TABLE IF NOT EXISTS partenaires_institutionnels (
    id               INTEGER PRIMARY KEY AUTOINCREMENT,
    institution_id   INTEGER NOT NULL,
    partenaire_id    INTEGER NOT NULL,
    statut           TEXT NOT NULL DEFAULT 'en_attente' CHECK(statut IN ('en_attente','accepte','refuse')),
    comment_connu    TEXT,
    invited_by       INTEGER,
    created_at       TEXT DEFAULT (datetime('now')),
    updated_at       TEXT DEFAULT (datetime('now')),
    UNIQUE(institution_id, partenaire_id),
    FOREIGN KEY(institution_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY(partenaire_id)  REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY(invited_by)     REFERENCES users(id)
  );

  CREATE TABLE IF NOT EXISTS historique_responsables (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id      INTEGER NOT NULL,
    nom          TEXT NOT NULL,
    prenom       TEXT,
    fonction     TEXT,
    date_debut   TEXT,
    date_fin     TEXT,
    created_at   TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS representations_institutionnelles (
    id                  INTEGER PRIMARY KEY AUTOINCREMENT,
    institution_id      INTEGER NOT NULL,
    nom                 TEXT NOT NULL,
    pays_exercice       TEXT NOT NULL,
    region              TEXT,
    departement         TEXT,
    ville               TEXT,
    adresse             TEXT,
    code_postal         TEXT,
    coordonnees_gps     TEXT,
    telephone           TEXT,
    tel_secondaire      TEXT,
    email_officiel      TEXT,
    site_local          TEXT,
    horaires_ouverture  TEXT,
    facebook_officiel   TEXT,
    twitter_officiel    TEXT,
    linkedin_officiel   TEXT,
    youtube_officiel    TEXT,
    instagram_officiel  TEXT,
    nom_responsable     TEXT,
    prenom_responsable  TEXT,
    fonction_responsable TEXT,
    email_responsable   TEXT,
    tel_responsable     TEXT,
    date_prise_fonction TEXT,
    date_fin_mandat     TEXT,
    statut              TEXT DEFAULT 'active' CHECK(statut IN ('active','inactive','fermee')),
    created_at          TEXT DEFAULT (datetime('now')),
    updated_at          TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(institution_id) REFERENCES users(id) ON DELETE CASCADE
  );
`);

/* ===== SYSTÈME D'ACCRÉDITATIONS DIASPO'ACTIF ===== */
db.exec(`
  CREATE TABLE IF NOT EXISTS compte_accreditations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    type TEXT NOT NULL,
    statut TEXT NOT NULL DEFAULT 'active' CHECK(statut IN ('active','suspendue','retiree')),
    date_attribution TEXT DEFAULT (datetime('now')),
    date_expiration TEXT,
    frais_acces REAL DEFAULT 0,
    admin_id INTEGER,
    notes TEXT,
    created_at TEXT DEFAULT (datetime('now')),
    updated_at TEXT DEFAULT (datetime('now')),
    UNIQUE(user_id, type),
    FOREIGN KEY(user_id) REFERENCES users(id),
    FOREIGN KEY(admin_id) REFERENCES users(id)
  );

  /* ===== API PARTENAIRES — applications tierces autorisées à vérifier un compte par DS-ID =====
     Premier partenaire : application "Diaspo Sportif" (2026-08-13). La clé n'est jamais stockée
     en clair (même principe que les mots de passe) — seul son hash SHA-256 est conservé, comparé
     au hash de la clé reçue à chaque appel. */
  CREATE TABLE IF NOT EXISTS api_partenaires (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    nom TEXT NOT NULL,
    api_key_hash TEXT NOT NULL UNIQUE,
    actif INTEGER NOT NULL DEFAULT 1,
    created_at TEXT DEFAULT (datetime('now')),
    dernier_appel_at TEXT
  );

  CREATE TABLE IF NOT EXISTS accreditations_da_historique (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    type TEXT NOT NULL,
    action TEXT NOT NULL,
    admin_id INTEGER,
    admin_nom TEXT,
    motif TEXT,
    frais_acces REAL,
    created_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(user_id) REFERENCES users(id)
  );

  CREATE TABLE IF NOT EXISTS demandes_accreditation (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    type TEXT NOT NULL,
    message TEXT,
    statut TEXT DEFAULT 'en_attente' CHECK(statut IN ('en_attente','approuvee','refusee')),
    motif_refus TEXT,
    created_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(user_id) REFERENCES users(id)
  );

  CREATE TABLE IF NOT EXISTS sondages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    createur_id INTEGER NOT NULL,
    titre TEXT NOT NULL,
    description TEXT,
    type TEXT NOT NULL DEFAULT 'sondage' CHECK(type IN ('sondage','consultation_citoyenne','consultation_diaspora','consultation_associative','consultation_sectorielle','appel_projets','mobilisation')),
    sous_type TEXT,
    statut TEXT DEFAULT 'ouvert' CHECK(statut IN ('brouillon','ouvert','cloture','archive')),
    anonyme INTEGER DEFAULT 0,
    cible_roles TEXT DEFAULT '[]',
    cible_pays TEXT DEFAULT '[]',
    date_cloture TEXT,
    nb_reponses INTEGER DEFAULT 0,
    created_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(createur_id) REFERENCES users(id)
  );

  CREATE TABLE IF NOT EXISTS sondage_questions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    sondage_id INTEGER NOT NULL,
    texte TEXT NOT NULL,
    type TEXT NOT NULL DEFAULT 'choix_unique',
    options_json TEXT DEFAULT '[]',
    obligatoire INTEGER DEFAULT 1,
    ordre INTEGER DEFAULT 0,
    FOREIGN KEY(sondage_id) REFERENCES sondages(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS sondage_reponses (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    sondage_id INTEGER NOT NULL,
    question_id INTEGER NOT NULL,
    user_id INTEGER,
    reponse TEXT,
    created_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(sondage_id) REFERENCES sondages(id),
    FOREIGN KEY(question_id) REFERENCES sondage_questions(id)
  );

  CREATE TABLE IF NOT EXISTS offres (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    createur_id INTEGER NOT NULL,
    titre TEXT NOT NULL,
    type TEXT NOT NULL DEFAULT 'emploi' CHECK(type IN ('emploi','stage','mission','contrat','partenariat','investissement','distribution','fournisseur','representant','incubation','acceleration','mentorat','coaching','forum_emploi','rencontre_b2b','networking','salon')),
    description TEXT,
    competences_requises TEXT DEFAULT '[]',
    localisation TEXT,
    pays TEXT,
    remuneration TEXT,
    date_limite TEXT,
    nb_postes INTEGER DEFAULT 1,
    statut TEXT DEFAULT 'publiee' CHECK(statut IN ('brouillon','publiee','suspendue','cloturee','archivee')),
    nb_candidatures INTEGER DEFAULT 0,
    recruteur_contact TEXT,
    created_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(createur_id) REFERENCES users(id)
  );

  CREATE TABLE IF NOT EXISTS offres_candidatures (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    offre_id INTEGER NOT NULL,
    candidat_id INTEGER NOT NULL,
    message TEXT,
    cv_url TEXT,
    lettre_url TEXT,
    statut TEXT DEFAULT 'recu' CHECK(statut IN ('recu','en_etude','entretien','accepte','refuse')),
    created_at TEXT DEFAULT (datetime('now')),
    UNIQUE(offre_id, candidat_id),
    FOREIGN KEY(offre_id) REFERENCES offres(id),
    FOREIGN KEY(candidat_id) REFERENCES users(id)
  );

  CREATE TABLE IF NOT EXISTS offres_alertes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    domaine TEXT,
    pays TEXT,
    ville TEXT,
    type TEXT,
    created_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(user_id) REFERENCES users(id)
  );
`);

/* Table uploads (créée séparément car hors liste MIGRATIONS) */
db.exec(`
  CREATE TABLE IF NOT EXISTS uploads (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER,
    nom TEXT,
    mime TEXT NOT NULL DEFAULT 'image/jpeg',
    taille INTEGER DEFAULT 0,
    data BLOB NOT NULL,
    created_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(user_id) REFERENCES users(id)
  );

  CREATE TABLE IF NOT EXISTS chatbot_memoire (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    titre TEXT NOT NULL,
    contenu TEXT NOT NULL,
    categorie TEXT DEFAULT 'Général',
    mots_cles TEXT DEFAULT '[]',
    priorite INTEGER DEFAULT 5,
    liens_json TEXT DEFAULT '[]',
    source TEXT DEFAULT 'admin',
    actif INTEGER DEFAULT 1,
    nb_consultations INTEGER DEFAULT 0,
    ordre INTEGER DEFAULT 0,
    created_by INTEGER,
    created_at TEXT DEFAULT (datetime('now')),
    updated_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(created_by) REFERENCES users(id)
  );

  CREATE TABLE IF NOT EXISTS chatbot_memoire_historique (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    memoire_id INTEGER NOT NULL,
    auteur_id INTEGER,
    auteur_nom TEXT,
    ancien_titre TEXT,
    nouveau_titre TEXT,
    ancien_contenu TEXT,
    nouveau_contenu TEXT,
    ancien_categorie TEXT,
    nouveau_categorie TEXT,
    commentaire TEXT,
    created_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(memoire_id) REFERENCES chatbot_memoire(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS chatbot_questions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    question TEXT NOT NULL,
    question_norm TEXT NOT NULL,
    nb_fois INTEGER DEFAULT 1,
    langue TEXT DEFAULT 'fr',
    categorie_estimee TEXT,
    utilisateur_id INTEGER,
    contexte TEXT,
    statut TEXT DEFAULT 'ouvert',
    memoire_id INTEGER,
    reponse_admin TEXT,
    first_asked_at TEXT DEFAULT (datetime('now')),
    last_asked_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(utilisateur_id) REFERENCES users(id),
    FOREIGN KEY(memoire_id) REFERENCES chatbot_memoire(id)
  );

  CREATE TABLE IF NOT EXISTS cv_profiles (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    numero INTEGER NOT NULL DEFAULT 1 CHECK(numero IN (1,2)),
    titre TEXT DEFAULT 'Mon CV',
    theme TEXT DEFAULT 'bleu',
    data_json TEXT DEFAULT '{}',
    created_at TEXT DEFAULT (datetime('now')),
    updated_at TEXT DEFAULT (datetime('now')),
    UNIQUE(user_id, numero),
    FOREIGN KEY(user_id) REFERENCES users(id)
  );

  /* ── Médias des CV (2026-10-09) ── bibliothèque propre à chaque compte : un média (une vidéo de 30 s OU une
     galerie de 1 à 4 images) peut être lié au CV n°1, au CV n°2, aux deux ou à aucun. Les liens se font sur le
     NUMÉRO d'emplacement (1/2) et non sur l'identifiant du CV : un CV dupliqué ou recréé garde ses médias.
     Supprimer un média le retire de tous les CV ; le délier d'un CV ne le supprime pas. */
  CREATE TABLE IF NOT EXISTS cv_medias (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    kind TEXT NOT NULL DEFAULT 'galerie',
    titre TEXT,
    urls_json TEXT NOT NULL DEFAULT '[]',
    duree_s INTEGER,
    created_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(user_id) REFERENCES users(id)
  );
  CREATE INDEX IF NOT EXISTS idx_cv_medias_user ON cv_medias(user_id);
  CREATE TABLE IF NOT EXISTS cv_media_liens (
    media_id INTEGER NOT NULL,
    cv_numero INTEGER NOT NULL CHECK(cv_numero IN (1,2)),
    PRIMARY KEY(media_id, cv_numero),
    FOREIGN KEY(media_id) REFERENCES cv_medias(id) ON DELETE CASCADE
  );
  /* Journal des envois de CV (e-mail, messagerie, WhatsApp) : sert surtout de plafond quotidien anti-spam
     pour l'envoi par e-mail, qui écrit à des adresses extérieures à la plateforme. */
  CREATE TABLE IF NOT EXISTS cv_partages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    cv_numero INTEGER,
    canal TEXT NOT NULL,
    destinataire TEXT,
    created_at TEXT DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS idx_cv_partages_user ON cv_partages(user_id, created_at);

  /* ── Dossiers de recrutement (2026-10-12) ── un compte qui reçoit des CV les range dans des DOSSIERS (ex. « Candidature — Poste de manager
     principal »), les note de 0 à 10, leur donne un verdict (idéal / intéressant / ne correspond pas) et les commente. Le CV est COPIÉ
     (snapshot_json) au moment de l'enregistrement : il reste consultable, avec toutes ses notes, même si son propriétaire le retire ensuite.
     Tout est privé au compte qui évalue (user_id) ; voir server/recrutement.js. */
  CREATE TABLE IF NOT EXISTS recrut_dossiers (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    titre TEXT NOT NULL,
    description TEXT,
    created_at TEXT DEFAULT (datetime('now')),
    updated_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(user_id) REFERENCES users(id)
  );
  CREATE INDEX IF NOT EXISTS idx_recrut_dossiers_user ON recrut_dossiers(user_id);
  CREATE TABLE IF NOT EXISTS recrut_candidats (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    dossier_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    cv_jeton TEXT,
    cv_user_id INTEGER,
    nom TEXT,
    titre_pro TEXT,
    titre_cv TEXT,
    snapshot_json TEXT NOT NULL DEFAULT '{}',
    note INTEGER CHECK(note IS NULL OR (note >= 0 AND note <= 10)),
    verdict TEXT CHECK(verdict IS NULL OR verdict IN ('ideal','interessant','non')),
    created_at TEXT DEFAULT (datetime('now')),
    updated_at TEXT DEFAULT (datetime('now')),
    UNIQUE(dossier_id, cv_jeton),
    FOREIGN KEY(dossier_id) REFERENCES recrut_dossiers(id) ON DELETE CASCADE
  );
  CREATE INDEX IF NOT EXISTS idx_recrut_candidats_dossier ON recrut_candidats(dossier_id);
  CREATE INDEX IF NOT EXISTS idx_recrut_candidats_user ON recrut_candidats(user_id, cv_jeton);
  CREATE TABLE IF NOT EXISTS recrut_commentaires (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    candidat_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    texte TEXT NOT NULL,
    created_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(candidat_id) REFERENCES recrut_candidats(id) ON DELETE CASCADE
  );
  CREATE INDEX IF NOT EXISTS idx_recrut_commentaires_candidat ON recrut_commentaires(candidat_id);

  /* ── Notifications d'administration (2026-10-13) : historique des envois + un envoi par compte (plafond quotidien, aucun doublon) ── */
  CREATE TABLE IF NOT EXISTS notifications_admin (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    admin_id INTEGER,
    titre TEXT NOT NULL,
    contenu TEXT,
    lien TEXT,
    lien_m TEXT,
    source_type TEXT,
    source_id INTEGER,
    cible_json TEXT DEFAULT '{}',
    nb_cibles INTEGER DEFAULT 0,
    nb_envoyes INTEGER DEFAULT 0,
    nb_push INTEGER DEFAULT 0,
    nb_ignores_plafond INTEGER DEFAULT 0,
    statut TEXT DEFAULT 'en_cours',
    created_at TEXT DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS notifications_admin_envois (
    notif_admin_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    envoye_le TEXT NOT NULL,
    PRIMARY KEY (notif_admin_id, user_id)
  );
  CREATE INDEX IF NOT EXISTS idx_notifs_admin_envois_user ON notifications_admin_envois(user_id, envoye_le);

  /* ── Documents légaux : versions, preuve d'acceptation, droits des personnes, registre des incidents (2026-10-12) ── */
  CREATE TABLE IF NOT EXISTS legal_versions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    document TEXT NOT NULL,
    version TEXT NOT NULL,
    publiee_le TEXT,
    note TEXT,
    reacceptation INTEGER DEFAULT 0,
    publiee_par INTEGER,
    created_at TEXT DEFAULT (datetime('now')),
    UNIQUE(document, version)
  );
  CREATE TABLE IF NOT EXISTS legal_acceptations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    document TEXT NOT NULL,
    version TEXT NOT NULL,
    contexte TEXT,
    accepted_at TEXT DEFAULT (datetime('now')),
    UNIQUE(user_id, document, version),
    FOREIGN KEY(user_id) REFERENCES users(id)
  );
  CREATE INDEX IF NOT EXISTS idx_legal_acc_user ON legal_acceptations(user_id);
  CREATE TABLE IF NOT EXISTS demandes_donnees (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    type TEXT NOT NULL,
    message TEXT,
    statut TEXT NOT NULL DEFAULT 'nouvelle',
    reponse TEXT,
    traitee_par INTEGER,
    traitee_at TEXT,
    created_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(user_id) REFERENCES users(id)
  );
  CREATE INDEX IF NOT EXISTS idx_demandes_donnees_user ON demandes_donnees(user_id, statut);
  CREATE TABLE IF NOT EXISTS incidents_securite (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    titre TEXT NOT NULL,
    description TEXT,
    date_detection TEXT NOT NULL,
    gravite TEXT NOT NULL DEFAULT 'faible',
    donnees_perso INTEGER DEFAULT 0,
    cnil_notifiee INTEGER DEFAULT 0,
    cnil_date TEXT,
    personnes_informees INTEGER DEFAULT 0,
    mesures TEXT,
    statut TEXT NOT NULL DEFAULT 'ouvert',
    created_by INTEGER,
    created_at TEXT DEFAULT (datetime('now')),
    updated_at TEXT
  );

  CREATE TABLE IF NOT EXISTS lettres_motivation (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    numero INTEGER NOT NULL DEFAULT 1 CHECK(numero IN (1,2)),
    titre TEXT DEFAULT 'Ma lettre',
    data_json TEXT DEFAULT '{}',
    created_at TEXT DEFAULT (datetime('now')),
    updated_at TEXT DEFAULT (datetime('now')),
    UNIQUE(user_id, numero),
    FOREIGN KEY(user_id) REFERENCES users(id)
  );

  CREATE TABLE IF NOT EXISTS candidature_historique (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    candidature_id INTEGER NOT NULL,
    statut TEXT NOT NULL,
    note TEXT,
    auteur_id INTEGER,
    created_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(candidature_id) REFERENCES offres_candidatures(id),
    FOREIGN KEY(auteur_id) REFERENCES users(id)
  );

  /* ===== AGENDA PERSONNEL ===== */
  CREATE TABLE IF NOT EXISTS agenda_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    titre TEXT NOT NULL,
    description TEXT,
    date_debut TEXT NOT NULL,
    date_fin TEXT NOT NULL,
    lieu TEXT,
    lieu_type TEXT DEFAULT 'physique',
    couleur TEXT DEFAULT '#4a90d9',
    participants_json TEXT DEFAULT '[]',
    notes_privees TEXT,
    rdv_id INTEGER,
    meeting_id INTEGER,
    all_day INTEGER DEFAULT 0,
    recurrence TEXT DEFAULT 'none',
    created_at TEXT DEFAULT (datetime('now')),
    updated_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(user_id) REFERENCES users(id)
  );

  /* ===== RENDEZ-VOUS (PROPOSITIONS) ===== */
  CREATE TABLE IF NOT EXISTS rdv_proposals (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    proposeur_id INTEGER NOT NULL,
    destinataire_id INTEGER NOT NULL,
    titre TEXT NOT NULL,
    description TEXT,
    date_proposee TEXT NOT NULL,
    heure_debut TEXT NOT NULL,
    heure_fin TEXT NOT NULL,
    duree_minutes INTEGER DEFAULT 30,
    lieu TEXT,
    lieu_type TEXT DEFAULT 'virtuel',
    statut TEXT DEFAULT 'en_attente' CHECK(statut IN ('en_attente','accepte','refuse','contre_proposition','annule','expire')),
    contre_date TEXT,
    contre_heure_debut TEXT,
    contre_heure_fin TEXT,
    message_reponse TEXT,
    document_url TEXT,
    meeting_id INTEGER,
    event_proposeur_id INTEGER,
    event_destinataire_id INTEGER,
    created_at TEXT DEFAULT (datetime('now')),
    updated_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(proposeur_id) REFERENCES users(id),
    FOREIGN KEY(destinataire_id) REFERENCES users(id)
  );

  /* ===== ÉTABLIR CONTACT =====
     Porte d'entrée de TOUTE nouvelle conversation privée : aucune conversation ne peut
     être créée entre deux comptes tant que la demande n'a pas été acceptée. Règle unique,
     sans distinction de type de compte — seule l'administration en est exemptée, pour
     qu'un membre ne puisse jamais devenir injoignable par le support.

     Deux garde-fous portés par le schéma lui-même plutôt que par le code, afin qu'aucun
     chemin d'appel ne puisse les contourner :
       - une seule demande EN ATTENTE par couple (demandeur, destinataire) ;
       - la colonne statut restreinte aux quatre états réellement gérés.
     L'index unique est partiel : une fois la demande traitée, elle n'occupe plus la place,
     donc une nouvelle demande reste possible après un refus. */
  CREATE TABLE IF NOT EXISTS demandes_contact (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    demandeur_id INTEGER NOT NULL,
    destinataire_id INTEGER NOT NULL,
    message TEXT NOT NULL,
    statut TEXT NOT NULL DEFAULT 'en_attente'
      CHECK(statut IN ('en_attente','acceptee','refusee','bloquee')),
    conversation_id INTEGER,
    created_at TEXT DEFAULT (datetime('now')),
    repondu_at TEXT,
    FOREIGN KEY(demandeur_id) REFERENCES users(id),
    FOREIGN KEY(destinataire_id) REFERENCES users(id)
  );
  CREATE UNIQUE INDEX IF NOT EXISTS idx_dc_en_attente_unique
    ON demandes_contact(demandeur_id, destinataire_id) WHERE statut='en_attente';
  CREATE INDEX IF NOT EXISTS idx_dc_destinataire ON demandes_contact(destinataire_id, statut);
  CREATE INDEX IF NOT EXISTS idx_dc_demandeur ON demandes_contact(demandeur_id, statut);

  /* Messages « hors Diaspo'Actif » (2026-11-09, demande explicite) : une personne SANS compte écrit à un membre de l'annuaire
     (nom, prénom, motif ≤ 300 caractères, e-mail obligatoire, téléphone facultatif). Voir server/contact-externe.js.
     Les coordonnées d'un tiers ne sont gardées que le temps utile : le destinataire peut supprimer le message pour de bon. */
  CREATE TABLE IF NOT EXISTS messages_hors_diaspo (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    destinataire_id INTEGER NOT NULL,
    nom TEXT NOT NULL,
    prenom TEXT NOT NULL,
    motif TEXT NOT NULL,
    email TEXT NOT NULL,
    telephone TEXT,
    lu INTEGER DEFAULT 0,
    created_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(destinataire_id) REFERENCES users(id)
  );
  CREATE INDEX IF NOT EXISTS idx_mhd_destinataire ON messages_hors_diaspo(destinataire_id, lu);

  /* ===== HISTORIQUE DES MODIFICATIONS DE CONTACT =====
     Trace des changements de coordonnées et de leur visibilité : qui a modifié quoi, quand.

     Les valeurs sont volontairement MASQUÉES (quatre derniers chiffres). Un historique
     d'audit ne doit pas devenir un second entrepôt de données personnelles : recopier les
     numéros complets multiplierait les endroits à protéger sans rien apporter — savoir
     QUE le numéro a changé, et vers quelle terminaison, suffit à lever un doute. */
  CREATE TABLE IF NOT EXISTS contact_historique (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    initiative_id INTEGER,
    champ TEXT NOT NULL,
    ancienne_valeur TEXT,
    nouvelle_valeur TEXT,
    created_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(user_id) REFERENCES users(id)
  );
  CREATE INDEX IF NOT EXISTS idx_contact_hist ON contact_historique(user_id, created_at);

  /* ===== RENCONTRES DIASPO ACTIF =====
     Echange reel entre un membre et un agent de la plateforme, en presentiel ou en
     visioconference. C est le seul critere de l indice de fiabilite qui repose sur une
     verification humaine.

     Deux choses distinctes, et c est voulu : que le rendez vous ait EU LIEU, et que
     Diaspo Actif le VALIDE. Un echange peut se tenir sans emporter la conviction de
     l agent : les points ne tombent qu au statut validee, jamais automatiquement.

     Parcours : demandee -> planifiee -> en_attente_validation -> validee | non_validee
     refusee = la demande est ecartee AVANT tout rendez vous (hors sujet, doublon).
     non_validee = le rendez vous a eu lieu mais n est pas retenu ; le motif est
     obligatoire et transmis au membre, et date_reouverture fixe la date a partir de
     laquelle il pourra redemander. */
  CREATE TABLE IF NOT EXISTS rencontres_diaspoactif (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    statut TEXT NOT NULL DEFAULT 'demandee',
    mode TEXT NOT NULL DEFAULT 'visio',
    message TEXT,
    disponibilites TEXT,        -- creneau propose par le membre (date + heure)
    pieces_json TEXT DEFAULT '[]',  -- documents et images joints par le membre
    date_prevue TEXT,
    lieu_ou_lien TEXT,
    date_rencontre TEXT,
    agent_id INTEGER,
    agent_nom TEXT,
    compte_rendu TEXT,
    motif_refus TEXT,
    date_reouverture TEXT,
    created_at TEXT DEFAULT (datetime('now')),
    updated_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(user_id) REFERENCES users(id)
  );
  CREATE INDEX IF NOT EXISTS idx_rencontres_user ON rencontres_diaspoactif(user_id, statut);
  CREATE INDEX IF NOT EXISTS idx_rencontres_statut ON rencontres_diaspoactif(statut, created_at);

  /* ===== SAUVEGARDES DE VITRINE =====
     Prise AVANT toute transformation liée à un changement de type. Sans elle, « Repartir
     à zéro » serait irréversible et une conversion ratée laisserait l'utilisateur devant
     une vitrine abîmée sans recours.

     On stocke le contenu complet en JSON plutôt que colonne par colonne : la liste des
     champs de vitrine change au fil des versions, et une sauvegarde qui ne restaurerait
     que les champs connus au moment de sa prise serait une fausse sauvegarde. */
  CREATE TABLE IF NOT EXISTS vitrine_sauvegardes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    initiative_id INTEGER NOT NULL,
    contenu_json TEXT NOT NULL,
    type_avant TEXT,
    type_apres TEXT,
    mode TEXT,
    created_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(initiative_id) REFERENCES initiatives(id)
  );
  CREATE INDEX IF NOT EXISTS idx_vitrine_sauv ON vitrine_sauvegardes(initiative_id, created_at);

  /* ===== AUTORISATIONS DE DIFFUSION INTER-ORIGINES =====
     Une collectivité ne diffuse qu'auprès de sa propre communauté d'origine. Cette table
     porte les dérogations accordées par l'administration : organisations internationales,
     événements multiculturels, campagnes communes, partenariats validés.

     Chaque dérogation est TRACÉE — qui l'a accordée, quand, pour quelle origine, pour quel
     motif — parce qu'une communication institutionnelle vers une autre diaspora peut avoir
     des conséquences diplomatiques : il faut pouvoir dire qui l'a permise. */
  CREATE TABLE IF NOT EXISTS autorisations_diffusion (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    collectivite_id INTEGER NOT NULL,
    origine_cible TEXT NOT NULL,
    motif TEXT,
    accordee_par INTEGER,
    created_at TEXT DEFAULT (datetime('now')),
    expire_le TEXT,
    revoquee_le TEXT,
    FOREIGN KEY(collectivite_id) REFERENCES users(id),
    FOREIGN KEY(accordee_par) REFERENCES users(id)
  );
  CREATE INDEX IF NOT EXISTS idx_autor_diff ON autorisations_diffusion(collectivite_id, origine_cible);

  /* ===== BLOCAGES DE CONTACT =====
     Un blocage interdit désormais RÉELLEMENT l'échange : plus de demande possible, et
     plus aucun message. Auparavant la table existait mais n'était vérifiée nulle part. */
  CREATE TABLE IF NOT EXISTS contacts_bloques (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    bloqueur_id INTEGER NOT NULL,
    bloque_id INTEGER NOT NULL,
    created_at TEXT DEFAULT (datetime('now')),
    UNIQUE(bloqueur_id, bloque_id),
    FOREIGN KEY(bloqueur_id) REFERENCES users(id),
    FOREIGN KEY(bloque_id) REFERENCES users(id)
  );

  /* Rappels programmés */
  CREATE TABLE IF NOT EXISTS agenda_reminders (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    event_id INTEGER NOT NULL,
    remind_at TEXT NOT NULL,
    type TEXT DEFAULT '1h',
    sent INTEGER DEFAULT 0,
    created_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(user_id) REFERENCES users(id),
    FOREIGN KEY(event_id) REFERENCES agenda_events(id)
  );

  /* ============================================================
     MODULE RÉSEAU PROFESSIONNEL — Annuaires des Initiatives
  ============================================================ */

  CREATE TABLE IF NOT EXISTS reseau_affiliations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    demandeur_id INTEGER NOT NULL,    -- initiative qui demande
    destinataire_id INTEGER NOT NULL, -- initiative qui reçoit / tient l'annuaire
    statut TEXT DEFAULT 'en_attente' CHECK(statut IN ('en_attente','accepte','refuse','suspendu','info_demandee')),
    message TEXT,
    mise_en_avant INTEGER DEFAULT 0,
    reponse TEXT,
    created_at TEXT DEFAULT (datetime('now')),
    updated_at TEXT DEFAULT (datetime('now')),
    UNIQUE(demandeur_id, destinataire_id),
    FOREIGN KEY(demandeur_id) REFERENCES initiatives(id),
    FOREIGN KEY(destinataire_id) REFERENCES initiatives(id)
  );

  CREATE TABLE IF NOT EXISTS reseau_recommandations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    initiative_id INTEGER NOT NULL,        -- initiative recommandée
    auteur_initiative_id INTEGER NOT NULL,  -- initiative qui recommande
    contenu TEXT,
    created_at TEXT DEFAULT (datetime('now')),
    UNIQUE(initiative_id, auteur_initiative_id),
    FOREIGN KEY(initiative_id) REFERENCES initiatives(id),
    FOREIGN KEY(auteur_initiative_id) REFERENCES initiatives(id)
  );

`);
/* Applique les colonnes MIGRATIONS dont la table existe déjà à cet instant — no-op silencieux
   pour toute table pas encore créée (ALTER TABLE sur une table absente échoue, capturé par le
   try/catch). Appelée ici une première fois (couvre la grande majorité des tables, déjà créées
   plus haut), puis une seconde fois plus bas dans ce fichier (voir appliquerMigrationsRestantes,
   après la dernière table encore référencée par MIGRATIONS mais créée plus loin dans le
   fichier) — sans quoi ces colonnes n'étaient JAMAIS ajoutées sur une base neuve : bug
   pré-existant, invisible sur une base qui a déjà cette colonne depuis longtemps, mais qui
   faisait planter tout démarrage à froid (constaté le 2026-09-01 en isolant un test contre un
   fichier SQLite vide — voir tests/cagnotte-acces.test.js). Idempotente (relire deux fois ne
   fait rien de plus la seconde fois pour une table déjà couverte). */
function appliquerMigrations() {
  for (const [table, col] of MIGRATIONS) {
    const colName = col.split(" ")[0];
    const exists = db.prepare(`PRAGMA table_info(${table})`).all().some(r => r.name === colName);
    if (!exists) {
      try { db.exec(`ALTER TABLE ${table} ADD COLUMN ${col}`); } catch (e) { /* déjà présent, ou table pas encore créée */ }
    }
  }
}
appliquerMigrations();

/* Statut de la carte : l'ancien champ `statut_carte` (non_creee / creee / livree, commit 38bb2fb) est remplacé par
   `card_status` (not_edited / edited / delivered) + historique. Recopie UNIQUE des valeurs déjà saisies, puis remise
   de l'ancien champ à « non_creee » pour qu'elle ne se rejoue jamais (une carte remise volontairement à « non éditée »
   ne doit pas être ressuscitée au redémarrage suivant). Sans effet si l'ancienne colonne n'existe pas. */
(function recopierStatutCarte() {
  try {
    const cols = db.prepare("PRAGMA table_info(adhesion_membres)").all().map(r => r.name);
    if (!cols.includes('statut_carte') || !cols.includes('card_status')) return;
    db.exec(`UPDATE adhesion_membres SET card_status = CASE statut_carte WHEN 'creee' THEN 'edited' ELSE 'delivered' END, statut_carte = 'non_creee'
             WHERE statut_carte IN ('creee','livree') AND (card_status IS NULL OR card_status = 'not_edited')`);
  } catch (e) { /* table absente au tout premier démarrage : rien à recopier */ }
})();

/* =====================================================================
   TRUST SCORE · RÉACTIVITÉ · ABSENCE · SIGNALEMENTS
   ===================================================================== */
db.exec(`

  /* ── Mode absence utilisateur ── */
  CREATE TABLE IF NOT EXISTS user_absence (
    user_id   INTEGER PRIMARY KEY,
    mode      TEXT NOT NULL CHECK(mode IN ('vacances','deplacement','indisponible','mission','conge','autre')),
    debut     TEXT DEFAULT (date('now')),
    fin       TEXT,
    message   TEXT,
    created_at TEXT DEFAULT (datetime('now')),
    updated_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(user_id) REFERENCES users(id)
  );

  /* ── Signalements compte inactif ── */
  CREATE TABLE IF NOT EXISTS account_reports (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    reporter_id INTEGER NOT NULL,
    reported_id INTEGER NOT NULL,
    conv_id     INTEGER,                              -- preuve : conversation concernée
    statut      TEXT DEFAULT 'en_attente'
                  CHECK(statut IN ('en_attente','classe','rappel_envoye','masque','resolu')),
    admin_id    INTEGER,
    admin_note  TEXT,
    created_at  TEXT DEFAULT (datetime('now')),
    updated_at  TEXT DEFAULT (datetime('now')),
    UNIQUE(reporter_id, reported_id),                 -- un seul signalement par paire
    FOREIGN KEY(reporter_id) REFERENCES users(id),
    FOREIGN KEY(reported_id) REFERENCES users(id)
  );

  /* ── Signalements d'initiative ── */
  CREATE TABLE IF NOT EXISTS initiative_reports (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    reporter_id   INTEGER NOT NULL,
    initiative_id INTEGER NOT NULL,
    motif         TEXT NOT NULL,
    description   TEXT,
    preuves       TEXT DEFAULT '[]',                  -- JSON [{type,url,nom}]
    statut        TEXT DEFAULT 'en_attente'
                    CHECK(statut IN ('en_attente','en_cours','classe','suspendu','masque','transmis')),
    admin_id      INTEGER,
    admin_note    TEXT,
    admin_action  TEXT,
    created_at    TEXT DEFAULT (datetime('now')),
    updated_at    TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(reporter_id) REFERENCES users(id),
    FOREIGN KEY(initiative_id) REFERENCES initiatives(id)
  );

  /* ── Historique des actions de modération (immuable) ── */
  CREATE TABLE IF NOT EXISTS report_history (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    report_type TEXT NOT NULL CHECK(report_type IN ('account','initiative')),
    report_id   INTEGER NOT NULL,
    admin_id    INTEGER,
    admin_nom   TEXT,
    action      TEXT NOT NULL,
    note        TEXT,
    created_at  TEXT DEFAULT (datetime('now'))
  );

  /* =====================================================================
     MODULE SIGNALEMENT DE COMPTE & GESTION DES LITIGES
     Remplace account_reports/initiative_reports (conservées telles quelles,
     non réutilisées, pour historique) par un vrai modèle de dossier :
     signalement → analyse → litige (médiation) → décision → sanction.
     ===================================================================== */

  /* ── Dossier de signalement (SIGN-000001) ── */
  CREATE TABLE IF NOT EXISTS signalements (
    id             INTEGER PRIMARY KEY AUTOINCREMENT,
    numero_dossier TEXT,
    cible_type     TEXT NOT NULL CHECK(cible_type IN ('utilisateur','initiative','collectivite')),
    cible_id       INTEGER NOT NULL,                    -- users.id du compte signalé, quel que soit son role
    reporter_id    INTEGER NOT NULL,
    motif          TEXT NOT NULL,
    description    TEXT,
    preuves_json   TEXT DEFAULT '[]',                   -- [{type:'image'|'document'|'capture'|'lien', url, nom}]
    gravite        INTEGER CHECK(gravite IS NULL OR gravite BETWEEN 1 AND 4),
    statut         TEXT NOT NULL DEFAULT 'nouveau'
                     CHECK(statut IN ('nouveau','en_analyse','litige_ouvert','decision_attente','classe_sans_suite','archive','suspendu')),
    admin_id       INTEGER,                             -- administrateur médiateur assigné
    created_at     TEXT DEFAULT (datetime('now')),
    updated_at     TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(cible_id) REFERENCES users(id),
    FOREIGN KEY(reporter_id) REFERENCES users(id),
    FOREIGN KEY(admin_id) REFERENCES users(id)
  );

  /* ── Litige ouvert sur un dossier (LITIGE-000001) ── */
  CREATE TABLE IF NOT EXISTS signalement_litiges (
    id                  INTEGER PRIMARY KEY AUTOINCREMENT,
    dossier_id          INTEGER NOT NULL,
    numero_litige       TEXT,
    statut              TEXT NOT NULL DEFAULT 'ouvert' CHECK(statut IN ('ouvert','clos')),
    ouvert_par_admin_id INTEGER,
    created_at          TEXT DEFAULT (datetime('now')),
    closed_at           TEXT,
    FOREIGN KEY(dossier_id) REFERENCES signalements(id),
    FOREIGN KEY(ouvert_par_admin_id) REFERENCES users(id)
  );

  /* ── Échanges du dossier (admin ↔ compte signalé), + notes internes admin (interne=1, invisibles
     au compte signalé et au signalant) ── */
  CREATE TABLE IF NOT EXISTS signalement_messages (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    dossier_id   INTEGER NOT NULL,
    sender_id    INTEGER,
    contenu      TEXT NOT NULL,
    fichier_json TEXT,
    interne      INTEGER DEFAULT 0,
    lu           INTEGER DEFAULT 0,
    created_at   TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(dossier_id) REFERENCES signalements(id),
    FOREIGN KEY(sender_id) REFERENCES users(id)
  );

  /* ── Traçabilité de toutes les actions d'un dossier (création, analyse, litige, décision...) ── */
  CREATE TABLE IF NOT EXISTS signalement_historique (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    dossier_id  INTEGER NOT NULL,
    admin_id    INTEGER,
    admin_nom   TEXT,
    action      TEXT NOT NULL,
    note        TEXT,
    created_at  TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(dossier_id) REFERENCES signalements(id)
  );

  /* ── Historique disciplinaire d'un compte : sanction issue d'une décision de dossier
     (archivage = trace sans sanction immédiate, suspension = sanction effective) ── */
  CREATE TABLE IF NOT EXISTS sanctions_disciplinaires (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    cible_type  TEXT NOT NULL,
    cible_id    INTEGER NOT NULL,
    dossier_id  INTEGER,
    type        TEXT NOT NULL CHECK(type IN ('avertissement','surveillance','suspension_temporaire','suspension_definitive','archive')),
    gravite     INTEGER,
    motif       TEXT,
    date_debut  TEXT DEFAULT (datetime('now')),
    date_fin    TEXT,                                   -- NULL = permanent (definitive) ou sans échéance (avertissement/surveillance/archive)
    created_at  TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(cible_id) REFERENCES users(id),
    FOREIGN KEY(dossier_id) REFERENCES signalements(id)
  );

  /* ── Historique des suppressions directes par un admin (bouton "Suppr." de Gestion des membres),
     distinct du workflow RGPD "Demandes de suppression" (deletion_requests) initié par l'utilisateur ── */
  CREATE TABLE IF NOT EXISTS admin_suppressions_membres (
    id                   INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id              INTEGER NOT NULL,
    role                 TEXT,
    nom                  TEXT,
    prenom               TEXT,
    email                TEXT,
    date_creation_compte TEXT,
    motif                TEXT,
    admin_id             INTEGER,
    admin_nom            TEXT,
    created_at           TEXT DEFAULT (datetime('now'))
  );

  /* ── Demandes de suppression définitive de compte (RGPD, workflow admin) ── */
  CREATE TABLE IF NOT EXISTS deletion_requests (
    id                INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id           INTEGER NOT NULL,
    type_compte       TEXT NOT NULL,
    initiative_id     INTEGER,
    motif             TEXT,
    statut            TEXT NOT NULL DEFAULT 'demande_recue'
                        CHECK(statut IN ('demande_recue','en_discussion','en_cours_analyse','validee','refusee','compte_supprime')),
    admin_id          INTEGER,
    admin_justification TEXT,
    documents_json    TEXT DEFAULT '[]',
    numero_dossier    TEXT,
    created_at        TEXT DEFAULT (datetime('now')),
    updated_at        TEXT DEFAULT (datetime('now')),
    deleted_at        TEXT,
    /* Délai de grâce de 5 jours avant suppression définitive : le compte est masqué (compte_masque=1)
       dès la validation admin (statut reste 'validee'), mais les données ne sont anonymisées qu'à
       l'expiration du délai (cron, qui passe alors statut='compte_supprime'), sauf restauration par
       le propriétaire via le lien envoyé par e-mail (restauration_token) — auquel cas restauree_le
       est renseigné et le compte redevient visible, sans jamais toucher au CHECK existant sur statut. */
    suppression_definitive_le TEXT,
    restauration_token         TEXT,
    restauree_le                TEXT,
    FOREIGN KEY(user_id) REFERENCES users(id),
    FOREIGN KEY(admin_id) REFERENCES users(id)
  );

  CREATE TABLE IF NOT EXISTS deletion_request_messages (
    id                    INTEGER PRIMARY KEY AUTOINCREMENT,
    deletion_request_id  INTEGER NOT NULL,
    sender_id             INTEGER NOT NULL,
    contenu               TEXT NOT NULL,
    fichier_json          TEXT,
    lu                    INTEGER DEFAULT 0,
    created_at            TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(deletion_request_id) REFERENCES deletion_requests(id),
    FOREIGN KEY(sender_id) REFERENCES users(id)
  );

  CREATE TABLE IF NOT EXISTS deletion_request_history (
    id                    INTEGER PRIMARY KEY AUTOINCREMENT,
    deletion_request_id  INTEGER NOT NULL,
    admin_id              INTEGER,
    admin_nom             TEXT,
    action                TEXT NOT NULL,
    note                  TEXT,
    created_at            TEXT DEFAULT (datetime('now'))
  );

  /* ── Module Recensement (2026-09-07) — première version : type "dénombrement" uniquement,
     colonne type prête à accueillir d'autres types de recensement plus tard (voir cahier
     des charges §2 : "prépare l'architecture pour qu'ils puissent être ajoutés ultérieurement").
     Une campagne est créée par une Initiative (initiative_id) ; chaque personne recensée est
     UNE déclaration (jamais de "fiche famille" — règle fondamentale du module, §22). */
  CREATE TABLE IF NOT EXISTS recensements (
    id                          INTEGER PRIMARY KEY AUTOINCREMENT,
    identifiant                 TEXT UNIQUE NOT NULL,
    type                        TEXT NOT NULL DEFAULT 'denombrement' CHECK(type IN ('denombrement')),
    initiative_id                INTEGER NOT NULL,
    owner_user_id                INTEGER NOT NULL,
    nom                          TEXT NOT NULL,
    description                  TEXT NOT NULL,
    population_concernee         TEXT NOT NULL,
    territoire_json              TEXT DEFAULT '{}',
    date_debut                   TEXT NOT NULL,
    date_fin                     TEXT,
    champs_config_json           TEXT DEFAULT '[]',
    mineurs_autorises            INTEGER DEFAULT 0,
    champs_mineur_config_json    TEXT DEFAULT '[]',
    verification_identite        TEXT DEFAULT 'desactivee' CHECK(verification_identite IN ('desactivee','activee')),
    verification_identite_documents TEXT DEFAULT 'les_deux' CHECK(verification_identite_documents IN ('residence','origine','les_deux')),
    statut                       TEXT DEFAULT 'brouillon' CHECK(statut IN ('brouillon','actif','suspendu','termine')),
    nb_declarations               INTEGER DEFAULT 0,
    created_at                   TEXT DEFAULT (datetime('now')),
    updated_at                   TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(initiative_id) REFERENCES initiatives(id),
    FOREIGN KEY(owner_user_id) REFERENCES users(id)
  );

  /* Une personne recensée = une ligne, adulte ou mineur (§22). Accès à SA déclaration soit par
     compte Diaspo'Actif (user_id), soit par accès dédié email+mot de passe (acces_*) — jamais
     les deux, jamais de création automatique de compte Diaspo'Actif (§9). Les colonnes match_*
     sont une extraction dénormalisée des réponses servant UNIQUEMENT à la détection de
     doublons (§10) — jamais affichées publiquement, jamais utilisées comme identifiant (§12,
     "ne jamais utiliser uniquement le nom/prénom comme identifiant" — identifiant réel = id
     ci-dessous, cf. identifiant). Aucun document d'identité stocké ici (§8/§20) : seul le
     statut Stripe Identity l'est. */
  CREATE TABLE IF NOT EXISTS recensement_declarations (
    id                     INTEGER PRIMARY KEY AUTOINCREMENT,
    identifiant            TEXT UNIQUE NOT NULL,
    recensement_id          INTEGER NOT NULL,
    est_mineur              INTEGER DEFAULT 0,
    user_id                 INTEGER,
    acces_email              TEXT,
    acces_password_hash      TEXT,
    acces_password_salt      TEXT,
    reponses_json            TEXT DEFAULT '{}',
    match_nom TEXT, match_prenom TEXT, match_date_naissance TEXT, match_email TEXT,
    match_pays_residence TEXT, match_pays_origine TEXT,
    responsable_nom TEXT, responsable_prenom TEXT, responsable_email TEXT, responsable_telephone TEXT,
    identite_statut          TEXT DEFAULT 'non_verifie' CHECK(identite_statut IN ('non_verifie','en_cours','verifie','echec')),
    stripe_identity_session_id TEXT,
    supprime_le              TEXT,
    created_at               TEXT DEFAULT (datetime('now')),
    updated_at               TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(recensement_id) REFERENCES recensements(id),
    FOREIGN KEY(user_id) REFERENCES users(id)
  );

  /* Demande de modification d'une déclaration (§18) — même squelette que deletion_requests
     (table demande + statut + réponse admin) déjà éprouvé sur ce dépôt. */
  CREATE TABLE IF NOT EXISTS recensement_modification_demandes (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    declaration_id   INTEGER NOT NULL,
    recensement_id   INTEGER NOT NULL,
    champ            TEXT NOT NULL,
    nouvelle_valeur  TEXT NOT NULL,
    motif            TEXT,
    statut           TEXT DEFAULT 'en_attente' CHECK(statut IN ('en_attente','acceptee','refusee')),
    admin_reponse    TEXT,
    created_at       TEXT DEFAULT (datetime('now')),
    traite_le        TEXT,
    FOREIGN KEY(declaration_id) REFERENCES recensement_declarations(id),
    FOREIGN KEY(recensement_id) REFERENCES recensements(id)
  );

  /* ── Cache du indice de fiabilité ── */
  CREATE TABLE IF NOT EXISTS trust_cache (
    user_id     INTEGER PRIMARY KEY,
    score       REAL NOT NULL DEFAULT 0,
    detail_json TEXT DEFAULT '[]',
    label       TEXT DEFAULT 'Faible',
    computed_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(user_id) REFERENCES users(id)
  );

  /* ── Journal d'erreurs serveur (monitoring maison, sans service externe) ── */
  CREATE TABLE IF NOT EXISTS error_logs (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    message    TEXT,
    stack      TEXT,
    context    TEXT,
    url        TEXT,
    method     TEXT,
    user_id    INTEGER,
    resolu     INTEGER DEFAULT 0,
    created_at TEXT DEFAULT (datetime('now'))
  );

`);

/* ── Package Diaspo'Actif ── */
db.exec(`
  CREATE TABLE IF NOT EXISTS da_packages (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    name        TEXT NOT NULL,
    slug        TEXT UNIQUE NOT NULL,
    icon        TEXT NOT NULL,
    url         TEXT NOT NULL DEFAULT '',
    enabled     INTEGER NOT NULL DEFAULT 1,
    sort_order  INTEGER NOT NULL DEFAULT 0,
    show_on     TEXT NOT NULL DEFAULT '["home","footer","profil"]',
    category    TEXT NOT NULL DEFAULT 'social',
    created_at  TEXT DEFAULT (datetime('now')),
    updated_at  TEXT DEFAULT (datetime('now'))
  );
`);

// Seed via prepared statements pour éviter les problèmes d'encodage emoji dans db.exec()
;(function seedPackages() {
  const existing = db.prepare('SELECT COUNT(*) as n FROM da_packages').get();
  if (existing.n > 0) return;
  const ins = db.prepare(
    'INSERT OR IGNORE INTO da_packages (slug,name,icon,url,enabled,sort_order,show_on,category) VALUES (?,?,?,?,?,?,?,?)'
  );
  const H = JSON.stringify; // shorthand
  [
    ['site-officiel', "Site Diaspo'Actif", '\u{1F310}', 'https://www.diaspoactif.com',             1,  0, '["home","footer","profil","menu"]', 'officiel'],
    ['blog',          "Blog Diaspo'Actif", '\u{1F4DD}', 'https://blog.diaspoactif.com',             1,  1, '["home","footer"]',                 'officiel'],
    ['centre-aide',   "Centre d'aide",     '\u{1F4A1}', 'https://aide.diaspoactif.com',             1,  2, '["home","footer","menu"]',          'officiel'],
    ['documentation', 'Documentation',     '\u{1F4DA}', 'https://docs.diaspoactif.com',             0,  3, '["footer"]',                        'officiel'],
    ['newsletter',    'Newsletter',        '\u{1F4E7}', 'https://newsletter.diaspoactif.com',       1,  4, '["home","footer"]',                 'officiel'],
    ['espace-presse', 'Espace presse',     '\u{1F4F0}', 'https://presse.diaspoactif.com',           0,  5, '["footer"]',                        'officiel'],
    ['youtube',       'YouTube',           '\u{25B6}️', 'https://youtube.com/@diaspoactif',    1, 10, '["home","footer","profil"]',        'social'],
    ['linkedin',      'LinkedIn',          '\u{1F4BC}', 'https://linkedin.com/company/diaspoactif', 1, 11, '["home","footer","profil"]',        'social'],
    ['instagram',     'Instagram',         '\u{1F4F8}', 'https://instagram.com/diaspoactif',        1, 12, '["home","footer","profil"]',        'social'],
    ['facebook',      'Facebook',          '\u{1F465}', 'https://facebook.com/diaspoactif',         1, 13, '["home","footer"]',                 'social'],
    ['twitter-x',     'X (Twitter)',       'X',         'https://x.com/diaspoactif',                1, 14, '["home","footer"]',                 'social'],
    ['tiktok',        'TikTok',            '\u{1F3B5}', 'https://tiktok.com/@diaspoactif',          0, 15, '["home"]',                          'social'],
    ['whatsapp',      'WhatsApp',          '\u{1F4AC}', '',                                         0, 20, '["home"]',                          'messagerie'],
    ['telegram',      'Telegram',          '✉',    '',                                         0, 21, '["home"]',                          'messagerie'],
    ['discord',       'Discord',           '\u{1F3AE}', '',                                         0, 22, '["home"]',                          'messagerie'],
  ].forEach(([slug, name, icon, url, enabled, sort_order, show_on, cat]) => {
    ins.run(slug, name, icon, url, enabled, sort_order, show_on, cat);
  });
})();

/* ══════════════════════════════════════════════════════
   MODULE GÉRER UN DEAL
══════════════════════════════════════════════════════ */
db.exec(`
  /* Accréditation "Gérer un Deal" par initiative */
  CREATE TABLE IF NOT EXISTS deal_accreditations (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    initiative_id INTEGER NOT NULL UNIQUE,
    statut        TEXT NOT NULL DEFAULT 'active' CHECK(statut IN ('active','suspendue','retiree')),
    admin_id      INTEGER,
    admin_nom     TEXT,
    motif         TEXT,
    created_at    TEXT DEFAULT (datetime('now')),
    updated_at    TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(initiative_id) REFERENCES initiatives(id)
  );

  /* Deals (espaces de collaboration privés) */
  CREATE TABLE IF NOT EXISTS deals (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    titre           TEXT NOT NULL,
    description     TEXT,
    objectif        TEXT,
    categorie       TEXT DEFAULT 'partenariat',
    confidentialite TEXT DEFAULT 'prive' CHECK(confidentialite IN ('prive','confidentiel','ultra_confidentiel')),
    statut          TEXT DEFAULT 'brouillon' CHECK(statut IN ('brouillon','en_attente','actif','cloture','archive')),
    createur_id     INTEGER NOT NULL,
    date_debut      TEXT,
    date_fin_prev   TEXT,
    created_at      TEXT DEFAULT (datetime('now')),
    updated_at      TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(createur_id) REFERENCES initiatives(id)
  );

  /* Participants au deal */
  CREATE TABLE IF NOT EXISTS deal_participants (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    deal_id       INTEGER NOT NULL,
    initiative_id INTEGER NOT NULL,
    role          TEXT DEFAULT 'participant' CHECK(role IN ('createur','participant','observateur')),
    statut        TEXT DEFAULT 'invite' CHECK(statut IN ('invite','accepte','refuse','retire')),
    message_inv   TEXT,
    repondu_at    TEXT,
    joined_at     TEXT DEFAULT (datetime('now')),
    UNIQUE(deal_id, initiative_id),
    FOREIGN KEY(deal_id) REFERENCES deals(id),
    FOREIGN KEY(initiative_id) REFERENCES initiatives(id)
  );

  /* Tâches du deal */
  CREATE TABLE IF NOT EXISTS deal_tasks (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    deal_id       INTEGER NOT NULL,
    titre         TEXT NOT NULL,
    description   TEXT,
    assignee_id   INTEGER,
    priorite      TEXT DEFAULT 'normale' CHECK(priorite IN ('basse','normale','haute','urgente')),
    statut        TEXT DEFAULT 'a_faire' CHECK(statut IN ('a_faire','en_cours','bloquee','terminee','annulee')),
    date_echeance TEXT,
    created_by    INTEGER,
    created_at    TEXT DEFAULT (datetime('now')),
    updated_at    TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(deal_id) REFERENCES deals(id)
  );

  /* Documents du deal */
  CREATE TABLE IF NOT EXISTS deal_documents (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    deal_id     INTEGER NOT NULL,
    dossier     TEXT DEFAULT '/',
    nom         TEXT NOT NULL,
    type_mime   TEXT,
    taille      INTEGER DEFAULT 0,
    contenu_b64 TEXT,
    version     INTEGER DEFAULT 1,
    uploaded_by INTEGER,
    created_at  TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(deal_id) REFERENCES deals(id)
  );

  /* Messages internes du deal */
  CREATE TABLE IF NOT EXISTS deal_messages (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    deal_id       INTEGER NOT NULL,
    auteur_id     INTEGER NOT NULL,
    auteur_nom    TEXT,
    contenu       TEXT NOT NULL,
    type          TEXT DEFAULT 'message' CHECK(type IN ('message','annonce','decision')),
    created_at    TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(deal_id) REFERENCES deals(id)
  );

  /* Notes collaboratives du deal */
  CREATE TABLE IF NOT EXISTS deal_notes (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    deal_id       INTEGER NOT NULL,
    titre         TEXT NOT NULL,
    contenu       TEXT,
    type          TEXT DEFAULT 'note' CHECK(type IN ('note','compte_rendu','proposition','contrat','autre')),
    auteur_id     INTEGER,
    auteur_nom    TEXT,
    created_at    TEXT DEFAULT (datetime('now')),
    updated_at    TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(deal_id) REFERENCES deals(id)
  );

  /* Événements calendrier du deal */
  CREATE TABLE IF NOT EXISTS deal_events (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    deal_id     INTEGER NOT NULL,
    titre       TEXT NOT NULL,
    description TEXT,
    type        TEXT DEFAULT 'reunion' CHECK(type IN ('reunion','echeance','rappel','appel','autre')),
    date_debut  TEXT NOT NULL,
    date_fin    TEXT,
    created_by  INTEGER,
    created_at  TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(deal_id) REFERENCES deals(id)
  );

  /* Journal d'activité du deal (immuable) */
  CREATE TABLE IF NOT EXISTS deal_history (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    deal_id    INTEGER NOT NULL,
    acteur_id  INTEGER,
    acteur_nom TEXT,
    action     TEXT NOT NULL,
    detail     TEXT,
    created_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(deal_id) REFERENCES deals(id)
  );
  CREATE TABLE IF NOT EXISTS deal_objectifs (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    deal_id         INTEGER NOT NULL,
    titre           TEXT NOT NULL,
    responsable_nom TEXT,
    date_limite     TEXT,
    progression     INTEGER DEFAULT 0 CHECK(progression BETWEEN 0 AND 100),
    statut          TEXT DEFAULT 'en_cours' CHECK(statut IN ('en_cours','atteint','abandonne')),
    ordre           INTEGER DEFAULT 0,
    created_at      TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(deal_id) REFERENCES deals(id)
  );
  CREATE TABLE IF NOT EXISTS deal_jalons (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    deal_id     INTEGER NOT NULL,
    titre       TEXT NOT NULL,
    description TEXT,
    date_prevue TEXT,
    date_reelle TEXT,
    statut      TEXT DEFAULT 'prevu' CHECK(statut IN ('prevu','en_cours','valide','reporte')),
    ordre       INTEGER DEFAULT 0,
    created_at  TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(deal_id) REFERENCES deals(id)
  );

  /* ═══════════════════════════════════════════════════════════════
     MODULE ÉVALUATION DE PROJET — envoi peer-to-peer d'un projet à un
     ou plusieurs destinataires, évaluation totalement indépendante entre
     destinataires (aucun ne voit le dossier des autres). Système PARALLÈLE
     à la table "projets" existante (modération admin à validateur unique,
     différent) — préfixe proj_eval_* pour éviter toute collision.
     ═══════════════════════════════════════════════════════════════ */
  CREATE TABLE IF NOT EXISTS proj_eval_projets (
    id                     INTEGER PRIMARY KEY AUTOINCREMENT,
    createur_id            INTEGER NOT NULL,
    nom_projet             TEXT NOT NULL,
    categorie              TEXT,
    secteur                TEXT,
    pays                   TEXT,
    resume                 TEXT,
    description            TEXT,
    objectifs              TEXT,
    budget_estime          REAL,
    avancement             TEXT,
    date_souhaitee         TEXT,
    business_plan_id       INTEGER,
    lettre_accompagnement  TEXT,
    statut_global          TEXT DEFAULT 'brouillon' CHECK(statut_global IN ('brouillon','envoye','archive')),
    created_at             TEXT DEFAULT (datetime('now')),
    updated_at             TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(createur_id) REFERENCES users(id),
    FOREIGN KEY(business_plan_id) REFERENCES business_plans(id)
  );
  /* Cœur du modèle : 1 ligne par destinataire = dossier indépendant (à la deal_participants) */
  CREATE TABLE IF NOT EXISTS proj_eval_destinataires (
    id                 INTEGER PRIMARY KEY AUTOINCREMENT,
    projet_id          INTEGER NOT NULL,
    destinataire_id    INTEGER NOT NULL,
    type_destinataire  TEXT DEFAULT 'membre',
    statut             TEXT DEFAULT 'recu' CHECK(statut IN ('recu','en_analyse','documents_demandes','entretien_propose','accepte','refuse','amelioration_demandee')),
    note_qualite       INTEGER CHECK(note_qualite BETWEEN 1 AND 5),
    note_faisabilite   INTEGER CHECK(note_faisabilite BETWEEN 1 AND 5),
    note_impact        INTEGER CHECK(note_impact BETWEEN 1 AND 5),
    commentaire_eval   TEXT,
    motif_decision     TEXT,
    pris_en_charge_at  TEXT,
    decision_at        TEXT,
    created_at         TEXT DEFAULT (datetime('now')),
    updated_at         TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(projet_id) REFERENCES proj_eval_projets(id) ON DELETE CASCADE,
    FOREIGN KEY(destinataire_id) REFERENCES users(id),
    UNIQUE(projet_id, destinataire_id)
  );
  CREATE TABLE IF NOT EXISTS proj_eval_documents (
    id               INTEGER PRIMARY KEY AUTOINCREMENT,
    projet_id        INTEGER NOT NULL,
    destinataire_id  INTEGER,
    nom              TEXT,
    type_mime        TEXT,
    categorie        TEXT DEFAULT 'autre' CHECK(categorie IN ('business_plan','devis','contrat','plan','audio','video','image','autre')),
    taille           INTEGER,
    url_bunny        TEXT,
    contenu_b64      TEXT,
    duree_secondes   INTEGER,
    uploaded_by      INTEGER,
    created_at       TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(projet_id) REFERENCES proj_eval_projets(id) ON DELETE CASCADE,
    FOREIGN KEY(destinataire_id) REFERENCES proj_eval_destinataires(id) ON DELETE CASCADE
  );
  /* Checklist de documents complémentaires demandés, par dossier */
  CREATE TABLE IF NOT EXISTS proj_eval_demandes_documents (
    id               INTEGER PRIMARY KEY AUTOINCREMENT,
    destinataire_id  INTEGER NOT NULL,
    items_json       TEXT DEFAULT '[]',
    message          TEXT,
    statut           TEXT DEFAULT 'en_attente' CHECK(statut IN ('en_attente','repondu')),
    created_at       TEXT DEFAULT (datetime('now')),
    repondu_at       TEXT,
    FOREIGN KEY(destinataire_id) REFERENCES proj_eval_destinataires(id) ON DELETE CASCADE
  );
  /* Audit log immuable par dossier (pattern deal_history) */
  CREATE TABLE IF NOT EXISTS proj_eval_historique (
    id               INTEGER PRIMARY KEY AUTOINCREMENT,
    destinataire_id  INTEGER NOT NULL,
    acteur_id        INTEGER,
    acteur_nom       TEXT,
    action           TEXT NOT NULL,
    detail           TEXT,
    created_at       TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(destinataire_id) REFERENCES proj_eval_destinataires(id) ON DELETE CASCADE
  );
  /* Messages liés à UN dossier précis — pas la messagerie 1-1 générique
     (conversations/messages a une contrainte UNIQUE(user1_id,user2_id) qui empêcherait
     plusieurs fils indépendants entre les deux mêmes comptes pour plusieurs projets/dossiers) */
  CREATE TABLE IF NOT EXISTS proj_eval_messages (
    id               INTEGER PRIMARY KEY AUTOINCREMENT,
    destinataire_id  INTEGER NOT NULL,
    auteur_id        INTEGER NOT NULL,
    contenu          TEXT,
    fichier_json     TEXT,
    created_at       TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(destinataire_id) REFERENCES proj_eval_destinataires(id) ON DELETE CASCADE
  );
  CREATE TABLE IF NOT EXISTS proj_eval_rendezvous (
    id               INTEGER PRIMARY KEY AUTOINCREMENT,
    destinataire_id  INTEGER NOT NULL,
    propose_par      INTEGER NOT NULL,
    date_heure       TEXT NOT NULL,
    lieu_ou_lien     TEXT,
    note             TEXT,
    statut           TEXT DEFAULT 'propose' CHECK(statut IN ('propose','accepte','refuse')),
    created_at       TEXT DEFAULT (datetime('now')),
    updated_at       TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(destinataire_id) REFERENCES proj_eval_destinataires(id) ON DELETE CASCADE
  );

  /* ───── Partenaires Officiels Diaspo'Actif ───── */
  CREATE TABLE IF NOT EXISTS partenaires_officiels (
    id                   INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id              INTEGER NOT NULL UNIQUE,
    statut               TEXT NOT NULL DEFAULT 'active' CHECK(statut IN ('active','suspendue','retiree')),
    domaines_expertise   TEXT DEFAULT '[]',
    pays_intervention    TEXT DEFAULT '[]',
    services             TEXT DEFAULT '[]',
    description_complete TEXT,
    site_web             TEXT,
    liens_utiles         TEXT DEFAULT '[]',
    categorie            TEXT DEFAULT 'general',
    niveau_visibilite    TEXT DEFAULT 'public' CHECK(niveau_visibilite IN ('public','membres')),
    nbr_recommandations  INTEGER DEFAULT 0,
    admin_id             INTEGER,
    admin_notes          TEXT,
    date_attribution     TEXT DEFAULT (datetime('now')),
    date_expiration      TEXT,
    priorite             INTEGER DEFAULT 0,
    mise_en_avant        INTEGER DEFAULT 0,
    periode_debut        TEXT,
    periode_fin          TEXT,
    slogan               TEXT,
    cles_matching        TEXT DEFAULT '[]',
    created_at           TEXT DEFAULT (datetime('now')),
    updated_at           TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(user_id)  REFERENCES users(id),
    FOREIGN KEY(admin_id) REFERENCES users(id)
  );

  CREATE TABLE IF NOT EXISTS partenaires_officiels_historique (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id    INTEGER NOT NULL,
    action     TEXT NOT NULL,
    admin_id   INTEGER,
    admin_nom  TEXT,
    motif      TEXT,
    created_at TEXT DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS partenaires_impressions (
    id             INTEGER PRIMARY KEY AUTOINCREMENT,
    partenaire_id  INTEGER NOT NULL,
    user_id        INTEGER,
    event_type     TEXT NOT NULL DEFAULT 'view' CHECK(event_type IN ('view','click','contact','profile_visit')),
    source         TEXT DEFAULT 'homepage',
    created_at     TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(partenaire_id) REFERENCES partenaires_officiels(id)
  );

  CREATE TABLE IF NOT EXISTS partenaires_config (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    cle           TEXT NOT NULL UNIQUE,
    valeur        TEXT NOT NULL,
    description   TEXT,
    updated_at    TEXT DEFAULT (datetime('now'))
  );

  /* Deal Master (distinction d'excellence semestrielle liée aux Deals) retiré le 2026-09-08,
     demande explicite de l'utilisateur : les 5 tables dédiées (editions/criteres/laureats/
     scores/temoignages), le moteur de calcul automatique et toutes les pages/boutons associés
     ont été supprimés. Jamais aucun lauréat réel n'avait été attribué en production (les 5
     tables n'existaient d'ailleurs même pas côté Postgres — voir COLONNES_MIGRATION,
     server/pg-init.js — seules 2 colonnes de la table users avaient été déclarées côté
     production). */

  /* ── Ils ont rejoint Diaspo'Actif — Témoignages utilisateurs ── */
  CREATE TABLE IF NOT EXISTS temoignages (
    id                      INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id                 INTEGER NOT NULL UNIQUE,
    note                    INTEGER CHECK(note BETWEEN 1 AND 5),
    description             TEXT NOT NULL,
    fonctionnalites         TEXT DEFAULT '[]',
    points_positifs         TEXT,
    suggestions             TEXT,
    type_usage              TEXT DEFAULT 'personnel' CHECK(type_usage IN ('personnel','professionnel','organisation','collectivite')),
    consentement_affichage  INTEGER DEFAULT 0,
    nom_affichage           TEXT,
    pays_utilisateur        TEXT,
    role_utilisateur        TEXT,
    statut                  TEXT DEFAULT 'en_attente' CHECK(statut IN ('en_attente','approuve','rejete','signale')),
    score_pertinence        REAL DEFAULT 0,
    admin_id                INTEGER,
    admin_note              TEXT,
    created_at              TEXT DEFAULT (datetime('now')),
    updated_at              TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(user_id)  REFERENCES users(id),
    FOREIGN KEY(admin_id) REFERENCES users(id)
  );
`);

/* backfillOfficialFollow est appelé depuis seed.js après création du compte officiel */
function backfillOfficialFollow() {
  try {
    const official = db.prepare("SELECT id FROM users WHERE is_official=1 LIMIT 1").get();
    if (!official) return;
    const oid = official.id;
    const users = db.prepare(
      "SELECT id FROM users WHERE id != ? AND id NOT IN (SELECT follower_id FROM user_follows WHERE followed_id=?)"
    ).all(oid, oid);
    const ins = db.prepare("INSERT OR IGNORE INTO user_follows (follower_id, followed_id) VALUES (?,?)");
    users.forEach(u => ins.run(u.id, oid));
  } catch(e) { /* ignoré */ }
}

/* ═══════════════════════════════════════════════════════════════════
   MODULE GESTION DES ASSOCIATIONS — Accréditation + Documents.
   Le reste (adhérents, cotisations, finances, votes internes, DAA-Lang)
   a été retiré : jamais provisionné en production (server/pg-init.js ne
   créait aucune de ces tables) et intégralement doublé par des modules
   Premium plus aboutis (Cotisations & Adhésions, Votes sécurisés,
   Centre Financier).
   ═══════════════════════════════════════════════════════════════════ */
db.exec(`

  /* ── Accréditation association (vérifiée / accréditée) ── */
  CREATE TABLE IF NOT EXISTS asso_accreditations (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id       INTEGER NOT NULL UNIQUE,
    niveau        TEXT NOT NULL DEFAULT 'verifiee'
                  CHECK(niveau IN ('verifiee','accreditee')),
    statut        TEXT NOT NULL DEFAULT 'en_attente'
                  CHECK(statut IN ('en_attente','active','suspendue','retiree','expiree')),
    plan_id       INTEGER,
    periodicite   TEXT DEFAULT 'annuel'
                  CHECK(periodicite IN ('mensuel','trimestriel','annuel')),
    date_debut    TEXT,
    date_fin      TEXT,
    admin_id      INTEGER,
    motif         TEXT,
    created_at    TEXT DEFAULT (datetime('now')),
    updated_at    TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(user_id)  REFERENCES users(id),
    FOREIGN KEY(admin_id) REFERENCES users(id)
  );

  /* ── Demandes d'accréditation ── */
  CREATE TABLE IF NOT EXISTS asso_demandes (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id       INTEGER NOT NULL,
    niveau        TEXT NOT NULL DEFAULT 'verifiee'
                  CHECK(niveau IN ('verifiee','accreditee')),
    periodicite   TEXT DEFAULT 'annuel',
    nom_asso      TEXT NOT NULL,
    pays          TEXT,
    ville         TEXT,
    siret         TEXT,
    description   TEXT,
    documents_json TEXT DEFAULT '[]',
    statut        TEXT DEFAULT 'en_attente'
                  CHECK(statut IN ('en_attente','approuvee','refusee','info_demandee')),
    motif_refus   TEXT,
    created_at    TEXT DEFAULT (datetime('now')),
    updated_at    TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(user_id) REFERENCES users(id)
  );

  /* ── Historique des accréditations ── */
  CREATE TABLE IF NOT EXISTS asso_accred_historique (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id       INTEGER NOT NULL,
    action        TEXT NOT NULL,
    niveau        TEXT,
    admin_id      INTEGER,
    motif         TEXT,
    created_at    TEXT DEFAULT (datetime('now'))
  );

  /* ── Documents (GED) ── */
  CREATE TABLE IF NOT EXISTS asso_documents (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    asso_user_id  INTEGER NOT NULL,
    nom           TEXT NOT NULL,
    type          TEXT DEFAULT 'autre',
    url           TEXT,
    taille        INTEGER,
    acces         TEXT DEFAULT 'bureau'
                  CHECK(acces IN ('public','adherents','bureau','admin')),
    created_by    INTEGER,
    created_at    TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(asso_user_id) REFERENCES users(id)
  );

  /* ════════════════════════════════════════════════════════════════════
     DAA-Lang — tables des modules complémentaires
     ════════════════════════════════════════════════════════════════════ */

  /* ── INITIATIVE MEMBRES : affiliations avec validation ── */
  CREATE TABLE IF NOT EXISTS initiative_membres (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    initiative_id   INTEGER NOT NULL,
    user_id         INTEGER NOT NULL,
    fonction        TEXT,
    statut          TEXT NOT NULL DEFAULT 'en_attente' CHECK(statut IN ('en_attente','accepte','refuse')),
    created_at      TEXT DEFAULT (datetime('now')),
    updated_at      TEXT DEFAULT (datetime('now')),
    UNIQUE(initiative_id, user_id),
    FOREIGN KEY(initiative_id) REFERENCES initiatives(id) ON DELETE CASCADE,
    FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  /* ── DSL SECURITY.AUDIT_LOGS / FINANCE.AUDIT_TRAIL ── */
  CREATE TABLE IF NOT EXISTS asso_audit_log (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    asso_user_id  INTEGER NOT NULL,
    acteur_id     INTEGER,
    action        TEXT NOT NULL,
    entite        TEXT,
    entite_id     INTEGER,
    details       TEXT,
    created_at    TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(asso_user_id) REFERENCES users(id)
  );

  /* ── DSL DOCUMENTS : métadonnées OCR / classification / anti-doublon ── */
  CREATE TABLE IF NOT EXISTS asso_doc_meta (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    document_id   INTEGER NOT NULL UNIQUE,
    type_detecte  TEXT,
    ocr_text      TEXT,
    fournisseur   TEXT,
    montant_ttc   REAL,
    montant_ht    REAL,
    tva           REAL,
    date_facture  TEXT,
    num_facture   TEXT,
    hash_doublon  TEXT,
    classement    TEXT,
    created_at    TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(document_id) REFERENCES asso_documents(id)
  );

`);

/* ═══════════════════════════════════════════════════════════════════
   MODULES EXPANSION — modules non-standard pour le type d'initiative
   (Association/Entreprise/ONG), activables individuellement par une
   initiative Abonné. La répartition socle/expansion par type vit
   côté serveur (server/index.js), pas en base.
   ═══════════════════════════════════════════════════════════════════ */
db.exec(`
  CREATE TABLE IF NOT EXISTS initiative_modules_actifs (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    initiative_id INTEGER NOT NULL,
    module_slug   TEXT NOT NULL,
    created_at    TEXT DEFAULT (datetime('now')),
    UNIQUE(initiative_id, module_slug),
    FOREIGN KEY(initiative_id) REFERENCES initiatives(id)
  );
`);

/* ═══════════════════════════════════════════════════════════════════
   MODULE "AVANCEMENT DE MON INITIATIVE" — increment 1 (fondations)
   La grille de critères est statique côté serveur (AVANCEMENT_CRITERES
   dans server/index.js) ; seules les notes/commentaires sont en base,
   un critère n'a de ligne qu'une fois noté au moins une fois.
   ═══════════════════════════════════════════════════════════════════ */
db.exec(`
  CREATE TABLE IF NOT EXISTS initiative_avancement_notes (
    id                  INTEGER PRIMARY KEY AUTOINCREMENT,
    initiative_id       INTEGER NOT NULL,
    critere_cle         TEXT NOT NULL,
    note                INTEGER NOT NULL DEFAULT 0,
    commentaire_prive   TEXT,
    updated_at          TEXT DEFAULT (datetime('now')),
    updated_by_user_id  INTEGER,
    UNIQUE(initiative_id, critere_cle),
    FOREIGN KEY(initiative_id) REFERENCES initiatives(id)
  );
`);

/* ═══════════════════════════════════════════════════════════════════
   MODULE ADHÉSIONS — journal d'audit (tâche #70)
   Trace création/renouvellement/modification/suspension/changement de
   catégorie sur une fiche adhérent. acteur_id est NULL pour les
   confirmations automatiques (webhook Stripe) — acteur_nom garde alors
   une trace lisible ("Stripe (paiement automatique)"). ═══════════ */
db.exec(`
  CREATE TABLE IF NOT EXISTS adhesion_audit_log (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    initiative_id   INTEGER NOT NULL,
    membre_id       INTEGER,
    action          TEXT NOT NULL,
    acteur_id       INTEGER,
    acteur_nom      TEXT,
    details         TEXT,
    created_at      TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(initiative_id) REFERENCES initiatives(id)
  );
`);

/* Historique des modifications de notation (increment 2 — cahier des charges point 9) :
   une ligne par changement de note (pas les modifications de commentaire seul, pour éviter
   le bruit). Alimente aussi le "tableau de bord" (dernière mise à jour, point 10). */
db.exec(`
  CREATE TABLE IF NOT EXISTS initiative_avancement_historique (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    initiative_id   INTEGER NOT NULL,
    critere_cle     TEXT NOT NULL,
    ancienne_note   INTEGER NOT NULL,
    nouvelle_note   INTEGER NOT NULL,
    user_id         INTEGER,
    created_at      TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(initiative_id) REFERENCES initiatives(id)
  );
`);

/* Catalogue des critères du module "Avancement de mon initiative" (increment 3 — gestion par
   l'admin plateforme). Remplace la liste statique AVANCEMENT_CRITERES de server/index.js.
   `actif=0` = archivé plutôt que supprimé : les notes/historique déjà enregistrés référencent
   `cle` et doivent rester lisibles même si un critère est retiré du catalogue. */
db.exec(`
  CREATE TABLE IF NOT EXISTS avancement_criteres (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    cle          TEXT UNIQUE NOT NULL,
    titre        TEXT NOT NULL,
    description  TEXT,
    ordre        INTEGER DEFAULT 0,
    actif        INTEGER DEFAULT 1,
    created_at   TEXT DEFAULT (datetime('now')),
    updated_at   TEXT DEFAULT (datetime('now'))
  );
`);
/* Seed des 10 critères par défaut du cahier des charges — une seule fois (ON CONFLICT DO NOTHING
   sur `cle`), pour ne jamais écraser une modification faite depuis par un admin. */
(function seedAvancementCriteres() {
  const defauts = [
    { cle: "production_offre",         titre: "Production / Offre",                  description: "Le produit, service ou activité proposé est défini et prêt à être présenté." },
    { cle: "immatriculation",          titre: "Immatriculation de la structure",     description: "Les démarches administratives de création officielle de la structure." },
    { cle: "implantation_geo",         titre: "Implantation géographique",           description: "Le ou les lieux d'implantation de l'initiative sont identifiés." },
    { cle: "business_plan",            titre: "Business plan",                       description: "Le plan d'affaires (marché, stratégie, prévisionnel) est rédigé." },
    { cle: "financement",              titre: "Financement",                         description: "Le financement du projet est identifié et/ou sécurisé." },
    { cle: "equipe",                   titre: "Équipe",                              description: "L'équipe fondatrice ou opérationnelle est constituée." },
    { cle: "partenariats",             titre: "Partenariats",                        description: "Des partenariats utiles au projet sont noués ou en discussion." },
    { cle: "juridique_administratif",  titre: "Aspects juridiques et administratifs", description: "Statuts, autorisations, assurances et obligations légales." },
    { cle: "communication_visibilite", titre: "Communication et visibilité",         description: "Présence en ligne, supports de communication, notoriété naissante." },
    { cle: "premiers_clients",         titre: "Premiers clients ou bénéficiaires",   description: "Les premiers retours concrets du terrain (clients, usagers, bénéficiaires)." },
  ];
  const stmt = db.prepare(`
    INSERT INTO avancement_criteres (cle, titre, description, ordre) VALUES (?,?,?,?)
    ON CONFLICT(cle) DO NOTHING
  `);
  defauts.forEach((c, i) => stmt.run(c.cle, c.titre, c.description, i));
})();

/* ═══════════════════════════════════════════════════════════════════
   MOTEUR D'ACCRÉDITATIONS DYNAMIQUE
   Remplace le tableau statique ACCREDITATIONS_DA de data.js
   ═══════════════════════════════════════════════════════════════════ */
db.exec(`
  /* Catalogue des accréditations */
  CREATE TABLE IF NOT EXISTS accred_definitions (
    id             INTEGER PRIMARY KEY AUTOINCREMENT,
    type           TEXT NOT NULL UNIQUE,
    label          TEXT NOT NULL,
    emoji          TEXT DEFAULT '',
    description    TEXT,
    droits         TEXT DEFAULT '[]',
    couleur        TEXT DEFAULT '#6366f1',
    couleur_bg     TEXT DEFAULT '#f5f3ff',
    couleur_border TEXT DEFAULT '#6366f1',
    couleur_text   TEXT DEFAULT '#3730a3',
    module         TEXT,
    fonctionnalite TEXT,
    actif          INTEGER DEFAULT 1,
    ordre          INTEGER DEFAULT 0,
    created_by     INTEGER,
    created_at     TEXT DEFAULT (datetime('now')),
    updated_at     TEXT DEFAULT (datetime('now'))
  );

  /* Règles d'accès par type de compte */
  CREATE TABLE IF NOT EXISTS accred_regles (
    id        INTEGER PRIMARY KEY AUTOINCREMENT,
    accred_id INTEGER NOT NULL,
    role      TEXT NOT NULL CHECK(role IN ('utilisateur','initiative','collectivite')),
    mode      TEXT NOT NULL DEFAULT 'non_concerne'
              CHECK(mode IN ('automatique','sur_demande','non_concerne')),
    UNIQUE(accred_id, role),
    FOREIGN KEY(accred_id) REFERENCES accred_definitions(id) ON DELETE CASCADE
  );

  /* Tarification par type de compte */
  CREATE TABLE IF NOT EXISTS accred_tarifs (
    id                  INTEGER PRIMARY KEY AUTOINCREMENT,
    accred_id           INTEGER NOT NULL,
    role                TEXT NOT NULL CHECK(role IN ('utilisateur','initiative','collectivite')),
    type_tarif          TEXT NOT NULL DEFAULT 'gratuit'
                        CHECK(type_tarif IN ('gratuit','paiement_unique','mensuel','annuel')),
    montant             REAL DEFAULT 0,
    devise              TEXT DEFAULT 'EUR',
    renouvellement_auto INTEGER DEFAULT 0,
    periode_grace_jours INTEGER DEFAULT 7,
    validation_admin    INTEGER DEFAULT 1,
    UNIQUE(accred_id, role),
    FOREIGN KEY(accred_id) REFERENCES accred_definitions(id) ON DELETE CASCADE
  );

  /* Accréditations attribuées (nouveau système dynamique) */
  CREATE TABLE IF NOT EXISTS user_accreditations (
    id               INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id          INTEGER NOT NULL,
    accred_id        INTEGER NOT NULL,
    statut           TEXT NOT NULL DEFAULT 'active'
                     CHECK(statut IN ('active','suspendue','gelee','retiree','expiree')),
    date_attribution TEXT DEFAULT (datetime('now')),
    date_expiration  TEXT,
    type_tarif       TEXT DEFAULT 'gratuit',
    montant_paye     REAL DEFAULT 0,
    admin_id         INTEGER,
    notes            TEXT,
    created_at       TEXT DEFAULT (datetime('now')),
    updated_at       TEXT DEFAULT (datetime('now')),
    UNIQUE(user_id, accred_id),
    FOREIGN KEY(user_id)   REFERENCES users(id),
    FOREIGN KEY(accred_id) REFERENCES accred_definitions(id)
  );

  /* Demandes d'accréditation (nouveau système dynamique) */
  CREATE TABLE IF NOT EXISTS accred_demandes (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id     INTEGER NOT NULL,
    accred_id   INTEGER NOT NULL,
    message     TEXT,
    statut      TEXT DEFAULT 'en_attente'
                CHECK(statut IN ('brouillon','en_attente','deposee','en_cours_analyse','info_complementaire_demandee','approuvee','refusee')),
    motif_refus TEXT,
    commentaire_interne TEXT,
    assignee_id INTEGER,
    date_limite TEXT,
    created_at  TEXT DEFAULT (datetime('now')),
    UNIQUE(user_id, accred_id),
    FOREIGN KEY(user_id)   REFERENCES users(id),
    FOREIGN KEY(accred_id) REFERENCES accred_definitions(id),
    FOREIGN KEY(assignee_id) REFERENCES users(id)
  );

  /* Historique du moteur dynamique */
  CREATE TABLE IF NOT EXISTS accred_historique_v2 (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id    INTEGER,
    accred_id  INTEGER,
    action     TEXT NOT NULL,
    admin_id   INTEGER,
    admin_nom  TEXT,
    motif      TEXT,
    created_at TEXT DEFAULT (datetime('now'))
  );
`);

/* Seed des accréditations existantes dans le nouveau système */
;(function seedAccredDefinitions() {
  const count = db.prepare("SELECT COUNT(*) AS n FROM accred_definitions").get().n;
  if (count > 0) return;

  const insD = db.prepare(`INSERT OR IGNORE INTO accred_definitions
    (type,label,emoji,description,droits,couleur,couleur_bg,couleur_border,couleur_text,module,ordre)
    VALUES (?,?,?,?,?,?,?,?,?,?,?)`);
  const insR = db.prepare(`INSERT OR IGNORE INTO accred_regles (accred_id,role,mode) VALUES (?,?,?)`);
  const insT = db.prepare(`INSERT OR IGNORE INTO accred_tarifs
    (accred_id,role,type_tarif,montant,devise,validation_admin) VALUES (?,?,?,?,?,?)`);
  const getD = db.prepare("SELECT id FROM accred_definitions WHERE type=?");

  const SEED = [
    {
      type:'mobilisation_active', label:'Mobilisation Active', emoji:'📢',
      description:"Autorisation d'exercer des fonctions de mobilisation au sein de Diaspo'Actif.",
      droits:JSON.stringify(['Participer à des missions rémunérées','Répondre à des appels de mobilisation','Réaliser des enquêtes de terrain','Participer à des campagnes de sensibilisation']),
      couleur:'#f59e0b',bg:'#fffbeb',border:'#f59e0b',text:'#92400e', module:null, ordre:1,
      regles:[{role:'utilisateur',mode:'sur_demande'},{role:'initiative',mode:'sur_demande'}],
      tarifs:[{role:'utilisateur',type:'paiement_unique',montant:19,validation_admin:0},{role:'initiative',type:'paiement_unique',montant:29,validation_admin:0}]
    },
    {
      type:'createur_opportunites', label:"Créateur d'Opportunités", emoji:'💼',
      description:"Autorisation de publier des offres et de créer des opportunités professionnelles.",
      droits:JSON.stringify(['Publier des offres (emplois, stages, marchés)','Mettre en relation des acteurs','Participer à des programmes de recrutement']),
      couleur:'#3b82f6',bg:'#eff6ff',border:'#3b82f6',text:'#1e40af', module:null, ordre:2,
      regles:[{role:'initiative',mode:'sur_demande'},{role:'collectivite',mode:'sur_demande'}],
      tarifs:[{role:'initiative',type:'paiement_unique',montant:39,validation_admin:0},{role:'collectivite',type:'gratuit',montant:0,validation_admin:0}]
    },
    {
      type:'observatoire_diaspora', label:'Observatoire Diaspora', emoji:'📊',
      description:"Autorisation d'accéder aux données statistiques et outils d'analyse de la plateforme.",
      droits:JSON.stringify(['Accéder aux statistiques autorisées','Consulter les tableaux de bord','Réaliser des consultations publiques','Obtenir des rapports périodiques']),
      couleur:'#059669',bg:'#f0fdf4',border:'#059669',text:'#065f46', module:null, ordre:3,
      regles:[{role:'collectivite',mode:'sur_demande'}],
      tarifs:[{role:'collectivite',type:'gratuit',montant:0,validation_admin:0}]
    },
    {
      type:'institutionnelle', label:'Institutionnelle', emoji:'🏛️',
      description:"Autorisation d'exercer des fonctions institutionnelles sur la plateforme.",
      droits:JSON.stringify(['Diffuser des communications officielles','Organiser des consultations publiques','Interagir avec un territoire donné','Publier des avis et informations officiels']),
      couleur:'#7c3aed',bg:'#f5f3ff',border:'#7c3aed',text:'#4c1d95', module:null, ordre:4,
      regles:[{role:'collectivite',mode:'sur_demande'}],
      tarifs:[{role:'collectivite',type:'gratuit',montant:0,validation_admin:0}]
    },
    {
      type:'gestion_associations', label:'Gestion des Associations', emoji:'🏅',
      description:"Accréditation premium pour gérer entièrement votre association : adhérents, cotisations, trésorerie, comptabilité intelligente, assemblées générales et votes électroniques.",
      droits:JSON.stringify(['Gérer les adhérents et cartes de membre (QR Code)','Encaisser les cotisations et relances automatiques','Tenir la trésorerie et la comptabilité (OCR des factures)','Organiser des assemblées générales et des votes électroniques','Consulter les statistiques avancées','Assistant IA : analyses financières, prédictions, rapports']),
      couleur:'#7c3aed',bg:'#f5f3ff',border:'#7c3aed',text:'#4c1d95', module:'asso', ordre:6,
      regles:[{role:'initiative',mode:'sur_demande'}],
      tarifs:[{role:'initiative',type:'annuel',montant:0,validation_admin:0}]
    }
  ];

  for (const d of SEED) {
    insD.run(d.type, d.label, d.emoji, d.description, d.droits,
             d.couleur, d.bg, d.border, d.text, d.module||null, d.ordre);
    const { id } = getD.get(d.type);
    for (const r of d.regles) insR.run(id, r.role, r.mode);
    for (const t of d.tarifs) insT.run(id, t.role, t.type||'gratuit', t.montant||0, 'EUR', t.validation_admin===0?0:1);
  }
})();

/* ===== MODULE DIASPO FORMATION ===== */

/* Extension de la table formations (colonnes optionnelles ajoutées si absentes) */
;['statut TEXT DEFAULT \'brouillon\'','mode_acces TEXT DEFAULT \'gratuit\'','commission_pct REAL DEFAULT 0',
  'telecharge_autorise INTEGER DEFAULT 0','image_url TEXT','duree_heures REAL',
  'prerequis TEXT','objectifs TEXT','video_intro TEXT','categorie TEXT',
  'motif_refus TEXT','validateur_id INTEGER','valide_at TEXT',
  'nb_inscrits INTEGER DEFAULT 0','revenu_total REAL DEFAULT 0',
  /* Assistant de création — Étape 1 : informations générales */
  'sous_titre TEXT','description_courte TEXT','competences_acquises TEXT','public_concerne TEXT',
  'nombre_modules_prevu INTEGER','nombre_lecons_approx INTEGER',
  /* Étape 2 : catégorie */
  'sous_categorie TEXT','mots_cles TEXT','pays_concerne TEXT','secteur_activite TEXT',
  /* Étape 4 : tarification */
  'devise TEXT DEFAULT \'EUR\'','promo_active INTEGER DEFAULT 0','promo_reduction_pct REAL','promo_date_fin TEXT',
  /* Étape 9 : accès */
  'acces_type TEXT DEFAULT \'public\'','acces_liste_id INTEGER','banniere_url TEXT'
].forEach(col => {
  try { db.exec(`ALTER TABLE formations ADD COLUMN ${col}`); } catch(_) {}
});

db.exec(`
  CREATE TABLE IF NOT EXISTS formation_coupons (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    formation_id INTEGER NOT NULL,
    code TEXT NOT NULL,
    reduction_pct REAL NOT NULL DEFAULT 0,
    max_utilisations INTEGER,
    nb_utilises INTEGER DEFAULT 0,
    actif INTEGER DEFAULT 1,
    created_at TEXT DEFAULT (datetime('now')),
    UNIQUE(formation_id, code),
    FOREIGN KEY(formation_id) REFERENCES formations(id)
  );

  CREATE TABLE IF NOT EXISTS formation_inscriptions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    formation_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    statut TEXT DEFAULT 'active' CHECK(statut IN ('active','annulee','expiree')),
    code_acces TEXT,
    montant_paye REAL DEFAULT 0,
    acces_gratuit_membre INTEGER DEFAULT 0,
    avancement_pct INTEGER DEFAULT 0,
    paiement_statut TEXT DEFAULT 'paye' CHECK(paiement_statut IN ('paye','en_attente','echoue')),
    stripe_session_id TEXT,
    date_inscription TEXT DEFAULT (datetime('now')),
    created_at TEXT DEFAULT (datetime('now')),
    UNIQUE(formation_id, user_id),
    FOREIGN KEY(formation_id) REFERENCES formations(id),
    FOREIGN KEY(user_id) REFERENCES users(id)
  );
  CREATE TABLE IF NOT EXISTS formation_avis (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    formation_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    note INTEGER NOT NULL CHECK(note BETWEEN 1 AND 5),
    commentaire TEXT,
    reponse_createur TEXT,
    created_at TEXT DEFAULT (datetime('now')),
    UNIQUE(formation_id, user_id),
    FOREIGN KEY(formation_id) REFERENCES formations(id),
    FOREIGN KEY(user_id) REFERENCES users(id)
  );
  CREATE TABLE IF NOT EXISTS formation_codes_acces (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    code TEXT NOT NULL UNIQUE,
    description TEXT,
    actif INTEGER DEFAULT 1,
    nb_utilisations INTEGER DEFAULT 0,
    limite_utilisations INTEGER,
    date_expiration TEXT,
    created_by INTEGER,
    created_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(created_by) REFERENCES users(id)
  );
  CREATE TABLE IF NOT EXISTS formation_historique (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    formation_id INTEGER NOT NULL,
    action TEXT NOT NULL,
    admin_id INTEGER,
    admin_nom TEXT,
    motif TEXT,
    created_at TEXT DEFAULT (datetime('now'))
  );

  /* ── Étapes 5-6 : construction de la formation (modules et leçons) ── */
  CREATE TABLE IF NOT EXISTS formation_modules (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    formation_id INTEGER NOT NULL,
    titre TEXT NOT NULL,
    description TEXT,
    ordre INTEGER DEFAULT 0,
    created_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(formation_id) REFERENCES formations(id)
  );
  CREATE TABLE IF NOT EXISTS formation_chapitres (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    module_id INTEGER NOT NULL,
    titre TEXT NOT NULL,
    description TEXT,
    ordre INTEGER DEFAULT 0,
    created_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(module_id) REFERENCES formation_modules(id)
  );
  CREATE TABLE IF NOT EXISTS formation_lecons (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    module_id INTEGER NOT NULL,
    chapitre_id INTEGER,
    titre TEXT NOT NULL,
    description TEXT,
    type TEXT NOT NULL DEFAULT 'texte' CHECK(type IN (
      'video','texte','pdf','audio','presentation','images','telechargement',
      'exercice','etude_cas','travail_pratique','quiz','classe_virtuelle','session_direct'
    )),
    duree_minutes INTEGER,
    contenu_url TEXT,
    contenu_texte TEXT,
    ressources_json TEXT,
    image_url TEXT,
    ordre INTEGER DEFAULT 0,
    telechargement_autorise INTEGER DEFAULT 1,
    nb_pages INTEGER,
    obligatoire INTEGER DEFAULT 1,
    apercu_gratuit INTEGER DEFAULT 0,
    created_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(module_id) REFERENCES formation_modules(id),
    FOREIGN KEY(chapitre_id) REFERENCES formation_chapitres(id)
  );

  /* ── Étape 7 : quiz et évaluations (rattachés à une leçon de type quiz, ou à la formation pour l'examen final) ── */
  CREATE TABLE IF NOT EXISTS formation_quiz (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    formation_id INTEGER NOT NULL,
    lecon_id INTEGER,
    titre TEXT NOT NULL,
    type TEXT NOT NULL DEFAULT 'intermediaire' CHECK(type IN ('intermediaire','exercice','travail_pratique','examen_final')),
    note_minimale INTEGER DEFAULT 50,
    temps_limite_min INTEGER,
    correction_auto INTEGER DEFAULT 1,
    commentaires_personnalises TEXT,
    ordre INTEGER DEFAULT 0,
    max_tentatives INTEGER,
    melanger INTEGER DEFAULT 0,
    depot_fichier TEXT DEFAULT 'non',
    created_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(formation_id) REFERENCES formations(id),
    FOREIGN KEY(lecon_id) REFERENCES formation_lecons(id)
  );
  CREATE TABLE IF NOT EXISTS formation_quiz_questions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    quiz_id INTEGER NOT NULL,
    question TEXT NOT NULL,
    type TEXT NOT NULL DEFAULT 'qcm' CHECK(type IN ('qcm','vrai_faux','texte_libre')),
    options_json TEXT,
    reponse_correcte TEXT,
    points INTEGER DEFAULT 1,
    ordre INTEGER DEFAULT 0,
    FOREIGN KEY(quiz_id) REFERENCES formation_quiz(id)
  );

  /* ── Étape 11 : messagerie de dossier entre formateur et équipe Diaspo'Actif pendant l'analyse ── */
  CREATE TABLE IF NOT EXISTS formation_dossier_messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    formation_id INTEGER NOT NULL,
    sender_id INTEGER NOT NULL,
    sender_role TEXT NOT NULL,
    message TEXT NOT NULL,
    lu INTEGER DEFAULT 0,
    created_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(formation_id) REFERENCES formations(id),
    FOREIGN KEY(sender_id) REFERENCES users(id)
  );

  /* ── Espace apprenant : progression par leçon ── */
  CREATE TABLE IF NOT EXISTS formation_lecons_progression (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    inscription_id INTEGER NOT NULL,
    lecon_id INTEGER NOT NULL,
    termine INTEGER DEFAULT 0,
    date_completion TEXT,
    UNIQUE(inscription_id, lecon_id),
    FOREIGN KEY(inscription_id) REFERENCES formation_inscriptions(id),
    FOREIGN KEY(lecon_id) REFERENCES formation_lecons(id)
  );
`);

/* Extension de formations pour les étapes 8 (certificat) et 11 (soumission/analyse) */
;['certificat_actif INTEGER DEFAULT 0','certificat_modele TEXT','certificat_conditions TEXT',
  'certificat_qr INTEGER DEFAULT 1','date_soumission TEXT',
  /* Lot 1 « Diaspo'Actif Formation » (2026-10-18) : participation | suivi | reussite */
  "certificat_type TEXT DEFAULT 'suivi'"
].forEach(col => {
  try { db.exec(`ALTER TABLE formations ADD COLUMN ${col}`); } catch(_) {}
});

/* Lot 1 « Diaspo'Actif Formation » (2026-10-18) : leçons obligatoires/facultatives (SQLite déjà existant : la colonne est aussi dans le CREATE TABLE ci-dessus),
   tentatives de quiz corrigées côté serveur, et attestations délivrées par la plateforme (vérifiables publiquement par leur code). */
try { db.exec('ALTER TABLE formation_lecons ADD COLUMN obligatoire INTEGER DEFAULT 1'); } catch(_) {}
/* Lot 4 (2026-10-18) : colonnes ajoutées à des tables déjà existantes (SQLite ; Postgres : pg-init.js). */
;['apercu_gratuit INTEGER DEFAULT 0'].forEach(col => { try { db.exec(`ALTER TABLE formation_lecons ADD COLUMN ${col}`); } catch(_) {} });
;['max_tentatives INTEGER','melanger INTEGER DEFAULT 0',"depot_fichier TEXT DEFAULT 'non'"].forEach(col => { try { db.exec(`ALTER TABLE formation_quiz ADD COLUMN ${col}`); } catch(_) {} });
;['fichier_url TEXT','fichier_nom TEXT'].forEach(col => { try { db.exec(`ALTER TABLE formation_quiz_tentatives ADD COLUMN ${col}`); } catch(_) {} });
/* Rendu du formateur (2026-10-31) : réponse jointe à une correction manuelle (texte = commentaire_formateur + PDF), date d'envoi et de première ouverture par l'apprenant (cloche de la cartouche). */
;['retour_fichier_url TEXT','retour_fichier_nom TEXT','retour_envoye_le TEXT','retour_lu_le TEXT','kofi_brouillon_json TEXT','kofi_brouillon_le TEXT'].forEach(col => { try { db.exec(`ALTER TABLE formation_quiz_tentatives ADD COLUMN ${col}`); } catch(_) {} });
;['modele TEXT'].forEach(col => { try { db.exec(`ALTER TABLE formation_attestations ADD COLUMN ${col}`); } catch(_) {} });
;["suivi_mode TEXT DEFAULT 'auto'",'droits_confirmes_le TEXT','droits_confirmes_par INTEGER'].forEach(col => { try { db.exec(`ALTER TABLE formations ADD COLUMN ${col}`); } catch(_) {} });
/* Lot 2 (2026-10-18) : correction manuelle d'un quiz par le formateur (statut a_corriger -> corrige) ; ALTER pour une base SQLite qui possède déjà la table du lot 1. */
;["statut TEXT DEFAULT 'corrige'",'commentaire_formateur TEXT','corrige_par INTEGER','corrige_le TEXT'].forEach(col => {
  try { db.exec(`ALTER TABLE formation_quiz_tentatives ADD COLUMN ${col}`); } catch(_) {}
});
db.exec(`
  CREATE TABLE IF NOT EXISTS formation_quiz_tentatives (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    inscription_id INTEGER NOT NULL,
    quiz_id INTEGER NOT NULL,
    note_pct REAL DEFAULT 0,
    points_obtenus REAL DEFAULT 0,
    points_total REAL DEFAULT 0,
    reussi INTEGER DEFAULT 0,
    nb_non_notees INTEGER DEFAULT 0,
    reponses_json TEXT,
    statut TEXT DEFAULT 'corrige',
    commentaire_formateur TEXT,
    corrige_par INTEGER,
    corrige_le TEXT,
    fichier_url TEXT,
    fichier_nom TEXT,
    created_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(inscription_id) REFERENCES formation_inscriptions(id),
    FOREIGN KEY(quiz_id) REFERENCES formation_quiz(id)
  );
  CREATE INDEX IF NOT EXISTS idx_fqt_insc_quiz ON formation_quiz_tentatives(inscription_id, quiz_id);

  CREATE TABLE IF NOT EXISTS formation_attestations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    code TEXT NOT NULL UNIQUE,
    inscription_id INTEGER NOT NULL UNIQUE,
    formation_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    type TEXT NOT NULL DEFAULT 'suivi',
    formation_titre TEXT,
    organisme TEXT,
    apprenant_nom TEXT,
    resultat_pct REAL,
    date_emission TEXT DEFAULT (datetime('now')),
    statut TEXT DEFAULT 'valide',
    motif_revocation TEXT,
    modele TEXT,
    created_at TEXT DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS idx_fatt_user ON formation_attestations(user_id);
`);
/* Les attestations n'ont volontairement AUCUNE clé étrangère : titre, organisme et nom du titulaire y sont recopiés pour qu'un document reste vérifiable
   même si la formation ou le compte disparaît ensuite. */

/* Lot 3 « Diaspo'Actif Formation » (2026-10-18) : cartes mentales, prérequis entre formations, parcours de formation. */
db.exec(`
  CREATE TABLE IF NOT EXISTS cartes_mentales (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    owner_user_id INTEGER NOT NULL,
    formation_id INTEGER,
    titre TEXT NOT NULL,
    data_json TEXT NOT NULL,
    nb_noeuds INTEGER DEFAULT 1,
    created_at TEXT DEFAULT (datetime('now')),
    updated_at TEXT DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS idx_cm_owner ON cartes_mentales(owner_user_id);
  CREATE INDEX IF NOT EXISTS idx_cm_formation ON cartes_mentales(formation_id);

  CREATE TABLE IF NOT EXISTS formation_prerequis (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    formation_id INTEGER NOT NULL,
    prerequis_formation_id INTEGER NOT NULL,
    UNIQUE(formation_id, prerequis_formation_id)
  );

  CREATE TABLE IF NOT EXISTS formation_parcours (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    owner_user_id INTEGER NOT NULL,
    titre TEXT NOT NULL,
    description TEXT,
    objectif TEXT,
    statut TEXT DEFAULT 'brouillon',
    created_at TEXT DEFAULT (datetime('now')),
    updated_at TEXT DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS formation_parcours_etapes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    parcours_id INTEGER NOT NULL,
    formation_id INTEGER NOT NULL,
    ordre INTEGER DEFAULT 0,
    UNIQUE(parcours_id, formation_id)
  );
  CREATE INDEX IF NOT EXISTS idx_fpe_parcours ON formation_parcours_etapes(parcours_id);
`);

/* Lot 4 « Diaspo'Actif Formation » (2026-10-18) : quiz chronométrés, espace d'échange, formateurs invités. */
db.exec(`
  CREATE TABLE IF NOT EXISTS formation_quiz_sessions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    inscription_id INTEGER NOT NULL,
    quiz_id INTEGER NOT NULL,
    debut TEXT NOT NULL,
    ordre_json TEXT,
    UNIQUE(inscription_id, quiz_id)
  );

  CREATE TABLE IF NOT EXISTS formation_discussions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    formation_id INTEGER NOT NULL,
    lecon_id INTEGER,
    user_id INTEGER NOT NULL,
    parent_id INTEGER,
    role TEXT DEFAULT 'apprenant',
    contenu TEXT NOT NULL,
    statut TEXT DEFAULT 'visible',
    resolue INTEGER DEFAULT 0,
    nb_signalements INTEGER DEFAULT 0,
    created_at TEXT DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS idx_fdisc_formation ON formation_discussions(formation_id, lecon_id);
  CREATE INDEX IF NOT EXISTS idx_fdisc_parent ON formation_discussions(parent_id);

  CREATE TABLE IF NOT EXISTS formation_discussion_signalements (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    discussion_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    motif TEXT,
    created_at TEXT DEFAULT (datetime('now')),
    UNIQUE(discussion_id, user_id)
  );

  /* Espace privé de la formation : jusqu'à quel message chaque personne a lu chaque thème (pastille « nouveau »). */
  CREATE TABLE IF NOT EXISTS formation_discussion_vus (
    user_id INTEGER NOT NULL,
    discussion_id INTEGER NOT NULL,
    vu_jusqu_id INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (user_id, discussion_id)
  );

  CREATE TABLE IF NOT EXISTS formation_formateurs_invites (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL UNIQUE,
    invite_par INTEGER,
    motif TEXT,
    statut TEXT DEFAULT 'actif',
    created_at TEXT DEFAULT (datetime('now')),
    revoque_le TEXT
  );

  CREATE TABLE IF NOT EXISTS formation_demandes_formateur (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    statut TEXT DEFAULT 'en_attente',
    created_at TEXT DEFAULT (datetime('now')),
    decide_le TEXT,
    decide_par INTEGER
  );
`);

/* Formation Diaspora — lot A (2026-10-30) : commandes, droits d'accès par formation OU par module, expiration.
   formation_acces est la source des droits (états : en_attente, actif, expire, revoque — pas de remboursement de formation) ; module_cle = 0 pour la formation complète, sinon l'id du module
   (colonne ordinaire plutôt qu'une expression NULL : l'unicité fonctionne pareil en SQLite et en Postgres). formation_inscriptions reste le « parcours » (progression). */
db.exec(`
  CREATE TABLE IF NOT EXISTS formation_commandes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    formation_id INTEGER NOT NULL,
    montant REAL DEFAULT 0,
    devise TEXT DEFAULT 'EUR',
    statut TEXT DEFAULT 'en_attente',
    code_acces TEXT,
    stripe_session_id TEXT,
    created_at TEXT DEFAULT (datetime('now')),
    paye_le TEXT
  );
  CREATE TABLE IF NOT EXISTS formation_commande_lignes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    commande_id INTEGER NOT NULL,
    module_id INTEGER,
    libelle TEXT,
    prix REAL DEFAULT 0
  );
  CREATE TABLE IF NOT EXISTS formation_acces (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    formation_id INTEGER NOT NULL,
    module_cle INTEGER NOT NULL DEFAULT 0,
    type_acces TEXT DEFAULT 'gratuit',
    statut TEXT DEFAULT 'en_attente',
    montant_paye REAL DEFAULT 0,
    commande_id INTEGER,
    inscription_id INTEGER,
    date_debut TEXT,
    date_expiration TEXT,
    motif TEXT,
    created_at TEXT DEFAULT (datetime('now')),
    UNIQUE(user_id, formation_id, module_cle)
  );
`);
/* Studio de création (lot D, 2026-10-30) : brouillon courant d'un module studio (une leçon = un document) et son historique de versions. */
db.exec(`
  CREATE TABLE IF NOT EXISTS formation_studio_docs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    lecon_id INTEGER NOT NULL UNIQUE,
    formation_id INTEGER NOT NULL,
    mode TEXT DEFAULT 'structure',
    contenu_json TEXT,
    rev INTEGER DEFAULT 1,
    publiee_version INTEGER,
    updated_at TEXT DEFAULT (datetime('now')),
    updated_by INTEGER,
    created_at TEXT DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS formation_studio_versions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    doc_id INTEGER NOT NULL,
    version INTEGER NOT NULL,
    mode TEXT,
    contenu_json TEXT,
    publiee INTEGER DEFAULT 0,
    auteur_id INTEGER,
    libelle TEXT,
    created_at TEXT DEFAULT (datetime('now')),
    UNIQUE(doc_id, version)
  );
`);
/* Questions privées de l'élève au formateur (2026-10-30) : le lien entre un message de la messagerie et la formation / le module / la leçon concernés, avec son état de traitement. */
db.exec(`
  CREATE TABLE IF NOT EXISTS formation_questions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    formation_id INTEGER NOT NULL,
    module_id INTEGER NOT NULL,
    lecon_id INTEGER,
    eleve_id INTEGER NOT NULL,
    formateur_id INTEGER NOT NULL,
    conversation_id INTEGER NOT NULL,
    message_id INTEGER,
    statut TEXT DEFAULT 'ouverte',
    created_at TEXT DEFAULT (datetime('now')),
    traitee_le TEXT
  );
`);
;['questions_actives INTEGER DEFAULT 0'].forEach(col => { try { db.exec(`ALTER TABLE formation_modules ADD COLUMN ${col}`); } catch(_) {} });
/* Formation Diaspora — lot B, l'argent (2026-10-30) : coupons étendus (montant fixe, dates, limite par personne), coupons valables sur toutes les formations d'un formateur, commission propre à un formateur, et trace de chaque vente (prix avant remise, remise, commission, net) sur la commande. Aucun remboursement de formation (décision du 2026-10-30). */
db.exec(`
  CREATE TABLE IF NOT EXISTS formation_coupons_globaux (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    owner_user_id INTEGER NOT NULL,
    code TEXT NOT NULL,
    type_reduction TEXT DEFAULT 'pourcentage',
    reduction_pct REAL NOT NULL DEFAULT 0,
    montant_fixe REAL,
    date_debut TEXT,
    date_fin TEXT,
    max_utilisations INTEGER,
    max_par_utilisateur INTEGER DEFAULT 1,
    actif INTEGER DEFAULT 1,
    created_at TEXT DEFAULT (datetime('now')),
    UNIQUE(owner_user_id, code)
  );
  /* Tarifs réservés aux membres d'une initiative (2026-10-31) : formation_cle = 0 → toutes les formations du formateur. */
  CREATE TABLE IF NOT EXISTS formation_regles_membres (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    owner_user_id INTEGER NOT NULL,
    formation_cle INTEGER NOT NULL DEFAULT 0,
    initiative_id INTEGER NOT NULL,
    mode TEXT NOT NULL DEFAULT 'pourcentage',
    reduction_pct REAL NOT NULL DEFAULT 0,
    actif INTEGER DEFAULT 1,
    created_at TEXT DEFAULT (datetime('now')),
    UNIQUE(owner_user_id, formation_cle, initiative_id)
  );
  CREATE TABLE IF NOT EXISTS formation_commissions_formateurs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL UNIQUE,
    pct REAL NOT NULL,
    note TEXT,
    modifie_par INTEGER,
    updated_at TEXT DEFAULT (datetime('now'))
  );
`);
;['type_reduction TEXT DEFAULT \'pourcentage\'','montant_fixe REAL','date_debut TEXT','date_fin TEXT','max_par_utilisateur INTEGER DEFAULT 1','type_code TEXT'].forEach(col => { try { db.exec(`ALTER TABLE formation_coupons ADD COLUMN ${col}`); } catch(_) {} }); /* type_code : codes générés en un clic (2026-10-31) */
try { db.exec("ALTER TABLE formations ADD COLUMN en_boutique INTEGER DEFAULT 0"); } catch(_) {} /* « Vendre cette formation sur ma boutique » (2026-11-01) : désactivé par défaut */
/* Fin de module (2026-10-31) : options « carte mentale » et « récapitulatif PDF » de la formation ; carte automatique rattachée à son module. */
;['carte_module INTEGER DEFAULT 0','recap_module INTEGER DEFAULT 0'].forEach(col => { try { db.exec(`ALTER TABLE formations ADD COLUMN ${col}`); } catch(_) {} });
;['module_id INTEGER'].forEach(col => { try { db.exec(`ALTER TABLE cartes_mentales ADD COLUMN ${col}`); } catch(_) {} });
;['prix_initial REAL','remise REAL DEFAULT 0','coupon_code TEXT','coupon_source TEXT','coupon_id INTEGER','promo_pct REAL','commission_pct REAL','commission REAL','net_formateur REAL','consentement_le TEXT'].forEach(col => { try { db.exec(`ALTER TABLE formation_commandes ADD COLUMN ${col}`); } catch(_) {} });
/* Formation Diaspora — lot C, relances programmables (2026-10-30) : règles écrites par le formateur + journal de chaque envoi (le journal sert aussi de verrou : (règle, inscription, canal, rang) est unique). */
db.exec(`
  CREATE TABLE IF NOT EXISTS formation_relances_regles (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    owner_user_id INTEGER NOT NULL,
    formation_id INTEGER,
    nom TEXT NOT NULL,
    evenement TEXT NOT NULL,
    valeur INTEGER NOT NULL,
    canal_notif INTEGER DEFAULT 1,
    canal_email INTEGER DEFAULT 0,
    objet TEXT,
    message TEXT NOT NULL,
    repetition_jours INTEGER DEFAULT 0,
    max_envois INTEGER DEFAULT 1,
    actif INTEGER DEFAULT 1,
    bloque_admin INTEGER DEFAULT 0,
    motif_admin TEXT,
    created_at TEXT DEFAULT (datetime('now')),
    updated_at TEXT DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS formation_relances_journal (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    regle_id INTEGER NOT NULL DEFAULT 0,
    libelle TEXT,
    formation_id INTEGER NOT NULL,
    inscription_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    canal TEXT NOT NULL DEFAULT 'notif',
    statut TEXT NOT NULL DEFAULT 'envoye',
    erreur TEXT,
    rang INTEGER NOT NULL DEFAULT 1,
    envoye_le TEXT DEFAULT (datetime('now')),
    UNIQUE(regle_id, inscription_id, canal, rang)
  );
`);
;['relances_off INTEGER DEFAULT 0','relance_derniere_le TEXT'].forEach(col => { try { db.exec(`ALTER TABLE formation_inscriptions ADD COLUMN ${col}`); } catch(_) {} });
;['relances_defaut INTEGER DEFAULT 1'].forEach(col => { try { db.exec(`ALTER TABLE formations ADD COLUMN ${col}`); } catch(_) {} });
/* KOFFI — tuteur IA des formations (2026-10-30) : socle (server/kofi.js). Tables 100 % additives.
   kofi_reglages : réglages modifiables par l'administration (modèle, questions gratuites, forfait, conservation, plafonds…) ;
   kofi_formations : réglage par formation (activée ? coupée pendant une évaluation ? consignes du formateur) ;
   kofi_conversations / kofi_messages / kofi_feedback : échanges, conservés 60 jours puis purgés ;
   kofi_credits : QUESTIONS de l'élève, au niveau du COMPTE (valables dans toutes ses formations) : lot « gratuit » (une fois) ou « achat » (12 mois) ;
   kofi_usage + kofi_budget : coût estimé de chaque appel et recharges des crédits chez le fournisseur → registre « Budget IA » ;
   kofi_chunks / kofi_indexation : extraits du cours (UNIQUEMENT du contenu publié ; jamais de quiz ni de corrigé), filtrés par droits à CHAQUE question. */
db.exec(`
  CREATE TABLE IF NOT EXISTS kofi_reglages (
    cle TEXT PRIMARY KEY,
    valeur TEXT,
    updated_at TEXT DEFAULT (datetime('now')),
    updated_by INTEGER
  );
  CREATE TABLE IF NOT EXISTS kofi_formations (
    formation_id INTEGER PRIMARY KEY,
    actif INTEGER DEFAULT 1,
    desactive_evaluation INTEGER DEFAULT 1,
    consignes TEXT,
    updated_at TEXT DEFAULT (datetime('now')),
    updated_by INTEGER
  );
  CREATE TABLE IF NOT EXISTS kofi_conversations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    formation_id INTEGER NOT NULL,
    contexte TEXT DEFAULT 'formation',
    langue TEXT DEFAULT 'fr',
    statut TEXT DEFAULT 'ouverte',
    created_at TEXT DEFAULT (datetime('now')),
    derniere_activite TEXT DEFAULT (datetime('now')),
    dossier_id INTEGER,
    titre TEXT
  );
  /* Assistant du formateur : des DOSSIERS pour ranger les discussions (ex. « Module 3 »), chacun pouvant contenir plusieurs discussions. */
  CREATE TABLE IF NOT EXISTS kofi_dossiers (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    formation_id INTEGER NOT NULL,
    nom TEXT NOT NULL,
    created_at TEXT DEFAULT (datetime('now')),
    derniere_activite TEXT DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS idx_kofi_dossiers_user ON kofi_dossiers(user_id, formation_id);
  CREATE TABLE IF NOT EXISTS kofi_messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    conversation_id INTEGER NOT NULL,
    role TEXT NOT NULL,
    contenu TEXT NOT NULL,
    citations_json TEXT,
    modele TEXT,
    jetons_entree INTEGER DEFAULT 0,
    jetons_sortie INTEGER DEFAULT 0,
    flags TEXT,
    created_at TEXT DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS kofi_feedback (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    message_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    note INTEGER,
    type TEXT,
    commentaire TEXT,
    traite_le TEXT,
    created_at TEXT DEFAULT (datetime('now')),
    UNIQUE(message_id, user_id)
  );
  CREATE TABLE IF NOT EXISTS kofi_credits (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    origine TEXT NOT NULL,
    questions_total INTEGER NOT NULL,
    questions_restantes INTEGER NOT NULL,
    expire_le TEXT,
    reference TEXT,
    created_at TEXT DEFAULT (datetime('now')),
    portee TEXT DEFAULT 'eleve'
  );
  CREATE TABLE IF NOT EXISTS kofi_usage (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    formation_id INTEGER,
    conversation_id INTEGER,
    message_id INTEGER,
    categorie TEXT NOT NULL,
    jetons_entree INTEGER DEFAULT 0,
    jetons_sortie INTEGER DEFAULT 0,
    cout_eur REAL DEFAULT 0,
    modele TEXT,
    created_at TEXT DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS kofi_budget (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    type TEXT NOT NULL,
    montant_eur REAL NOT NULL,
    reference TEXT,
    note TEXT,
    created_by INTEGER,
    created_at TEXT DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS kofi_chunks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    formation_id INTEGER NOT NULL,
    module_id INTEGER,
    chapitre_id INTEGER,
    lecon_id INTEGER NOT NULL,
    ordre INTEGER DEFAULT 0,
    titre TEXT,
    chemin TEXT,
    texte TEXT NOT NULL,
    created_at TEXT DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS kofi_indexation (
    lecon_id INTEGER PRIMARY KEY,
    formation_id INTEGER NOT NULL,
    empreinte TEXT,
    statut TEXT DEFAULT 'pret',
    raison TEXT,
    nb_chunks INTEGER DEFAULT 0,
    indexe_le TEXT DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS idx_kofi_conversations_user ON kofi_conversations(user_id, formation_id);
  CREATE INDEX IF NOT EXISTS idx_kofi_messages_conv ON kofi_messages(conversation_id);
  CREATE INDEX IF NOT EXISTS idx_kofi_credits_user ON kofi_credits(user_id);
  CREATE INDEX IF NOT EXISTS idx_kofi_usage_user ON kofi_usage(user_id, created_at);
  CREATE INDEX IF NOT EXISTS idx_kofi_chunks_formation ON kofi_chunks(formation_id, lecon_id);
  CREATE UNIQUE INDEX IF NOT EXISTS ux_kofi_credits_gratuit ON kofi_credits(user_id) WHERE origine='gratuit';
  /* Achats du forfait de questions (Stripe) : une ligne par tentative ; le crédit n'est posé qu'à la confirmation du paiement (webhook). */
  CREATE TABLE IF NOT EXISTS kofi_commandes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    formation_id INTEGER,
    questions INTEGER NOT NULL,
    montant REAL NOT NULL,
    statut TEXT NOT NULL DEFAULT 'en_attente',
    stripe_session_id TEXT,
    consentement_le TEXT,
    credit_id INTEGER,
    created_at TEXT DEFAULT (datetime('now')),
    paye_le TEXT,
    portee TEXT DEFAULT 'eleve'
  );
  CREATE INDEX IF NOT EXISTS idx_kofi_commandes_user ON kofi_commandes(user_id, statut);
  /* Assistant du formateur (2026-10-31) : chaque mission que Koffi PROPOSE (ajouter un module, une leçon, une carte mentale, importer un texte) est une ligne ici ;
     rien n'est écrit dans la formation tant que le formateur n'a pas cliqué « Appliquer » (statut proposee → appliquee | annulee | echec). */
  CREATE TABLE IF NOT EXISTS kofi_actions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    conversation_id INTEGER NOT NULL,
    message_id INTEGER,
    user_id INTEGER NOT NULL,
    formation_id INTEGER NOT NULL,
    type TEXT NOT NULL,
    titre TEXT,
    params_json TEXT NOT NULL,
    statut TEXT NOT NULL DEFAULT 'proposee',
    resultat_json TEXT,
    created_at TEXT DEFAULT (datetime('now')),
    applique_le TEXT
  );
  CREATE INDEX IF NOT EXISTS idx_kofi_actions_conv ON kofi_actions(conversation_id, statut);
  /* Koffi réservé aux personnes MAJEURES (2026-10-30) : preuve datée de la confirmation « j'ai 18 ans ou plus » (une ligne par compte). */
  CREATE TABLE IF NOT EXISTS kofi_majorite (
    user_id INTEGER PRIMARY KEY,
    confirme_le TEXT NOT NULL,
    version TEXT
  );
  /* Présentation de Koffi à la première connexion (2026-10-31) : une ligne par compte et par rôle (portee = 'eleve' ou 'createur'), écrite quand la personne a vu la scène. */
  CREATE TABLE IF NOT EXISTS kofi_presentations (
    user_id INTEGER NOT NULL,
    portee TEXT NOT NULL,
    vue_le TEXT NOT NULL,
    PRIMARY KEY (user_id, portee)
  );
  /* Portefeuille de Koffi (2026-10-31) : UN solde en euros pour tout Koffi (tuteur, assistant de création, conseiller de l'Annuaire).
     origine « mensuel » = crédit offert du mois civil (mois = AAAA-MM, un seul par compte et par mois) ; « achat » = recharge payée (valable 12 mois). */
  CREATE TABLE IF NOT EXISTS kofi_solde (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    origine TEXT NOT NULL,
    mois TEXT,
    montant_total REAL NOT NULL,
    montant_restant REAL NOT NULL,
    expire_le TEXT,
    reference TEXT,
    created_at TEXT DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS idx_kofi_solde_user ON kofi_solde(user_id);
  CREATE UNIQUE INDEX IF NOT EXISTS ux_kofi_solde_mensuel ON kofi_solde(user_id, mois) WHERE origine='mensuel';
  /* Koffi, assistant de l'administrateur (2026-11-01) : tâches proposées par Koffi, validées ou programmées par l'administrateur.
     statut : proposee | planifiee (autonome, attend l'heure) | planifiee_validation (attend l'heure puis la validation) | a_valider | en_cours | executee | echec | annulee.
     mode : « autonome » (Koffi l'exécute seul à l'heure dite) ou « a_valider » (l'administrateur valide lui-même). Historique conservé (preuve de ce qui a été fait). */
  CREATE TABLE IF NOT EXISTS kofi_admin_taches (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    admin_id INTEGER NOT NULL,
    conversation_id INTEGER,
    type TEXT NOT NULL,
    libelle TEXT,
    params_json TEXT NOT NULL,
    mode TEXT NOT NULL DEFAULT 'a_valider',
    statut TEXT NOT NULL DEFAULT 'proposee',
    planifiee_le TEXT,
    executee_le TEXT,
    resultat_json TEXT,
    erreur TEXT,
    created_at TEXT DEFAULT (datetime('now')),
    updated_at TEXT DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS idx_kofi_admin_taches_statut ON kofi_admin_taches(statut, planifiee_le);
  CREATE INDEX IF NOT EXISTS idx_kofi_admin_taches_admin ON kofi_admin_taches(admin_id, id);
  /* Koffi joue l'investisseur / le banquier / le client dans le Business Plan (2026-11-01) : preuve du consentement du PROPRIÉTAIRE du plan, par plan
     (le résumé du plan part chez le prestataire d'IA). Une ligne par plan et par personne ; version = version du texte accepté. */
  CREATE TABLE IF NOT EXISTS kofi_bp_consentements (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    bp_id INTEGER NOT NULL,
    version TEXT NOT NULL,
    consenti_le TEXT DEFAULT (datetime('now')),
    UNIQUE(user_id, bp_id)
  );
`);
/* Dossiers de discussion de l'assistant du formateur : colonnes ajoutées aux conversations (déjà dans le CREATE TABLE : PostgreSQL les crée seul ; SQLite local déjà créé : ici). */
;['dossier_id INTEGER', 'titre TEXT'].forEach(col => { try { db.exec(`ALTER TABLE kofi_conversations ADD COLUMN ${col}`); } catch(_) {} });
/* Assistant du formateur : « portee » sépare les crédits / commandes de l'ÉLÈVE (questions du tuteur) de ceux du FORMATEUR (messages de l'assistant de création). Déjà dans les CREATE TABLE
   ci-dessus (PostgreSQL : self-healing par ajouterColonnesManquantes) ; ces lignes ne servent qu'au SQLite local déjà créé. */
;['kofi_credits', 'kofi_commandes'].forEach(t => { try { db.exec(`ALTER TABLE ${t} ADD COLUMN portee TEXT DEFAULT 'eleve'`); } catch(_) {} });

/* Documents PDF / Excel affichés dans la page du cours (2026-10-30) : doc_integre = NULL → par défaut selon le type (PDF : affiché ; autre : pièce jointe) ; doc_hauteur = hauteur d'affichage en px. */
;['doc_integre INTEGER','doc_hauteur INTEGER'].forEach(col => { try { db.exec(`ALTER TABLE formation_lecons ADD COLUMN ${col}`); } catch(_) {} });
/* Studio — suivi de visionnage des vidéos (2026-10-30) : les morceaux de 5 s réellement regardés (chaîne de 0 et de 1), par apprenant, leçon et élément vidéo. */
db.exec(`
  CREATE TABLE IF NOT EXISTS formation_studio_video (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    lecon_id INTEGER NOT NULL,
    element_id TEXT NOT NULL,
    segments TEXT NOT NULL DEFAULT '',
    pct INTEGER NOT NULL DEFAULT 0,
    position REAL DEFAULT 0,
    duree REAL DEFAULT 0,
    updated_at TEXT DEFAULT (datetime('now')),
    UNIQUE(user_id, lecon_id, element_id)
  );
`);
/* Catégories de formations modifiables par l’administration (lot E, 2026-10-30) : formations.domaine reste un texte ; cette table fournit la liste de choix, l’ordre et l’icône. */
db.exec(`
  CREATE TABLE IF NOT EXISTS formation_categories (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    nom TEXT NOT NULL UNIQUE,
    icone TEXT DEFAULT '📚',
    ordre INTEGER DEFAULT 0,
    actif INTEGER DEFAULT 1,
    created_at TEXT DEFAULT (datetime('now'))
  );
`);
/* Bibliothèque de médias du formateur (2026-10-30) : les fichiers envoyés depuis le Studio, réutilisables dans toutes ses formations. L'entrée ne contient que l'adresse (le fichier reste sur le CDN). */
db.exec(`
  CREATE TABLE IF NOT EXISTS formation_medias (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    nom TEXT NOT NULL,
    url TEXT NOT NULL,
    type TEXT NOT NULL DEFAULT 'document',
    taille INTEGER,
    created_at TEXT DEFAULT (datetime('now')),
    UNIQUE(user_id, url)
  );
`);
;['studio INTEGER DEFAULT 0'].forEach(col => { try { db.exec(`ALTER TABLE formation_lecons ADD COLUMN ${col}`); } catch(_) {} });
;['prix REAL','vendable_seul INTEGER DEFAULT 0'].forEach(col => { try { db.exec(`ALTER TABLE formation_modules ADD COLUMN ${col}`); } catch(_) {} });
;['explication TEXT'].forEach(col => { try { db.exec(`ALTER TABLE formation_quiz_questions ADD COLUMN ${col}`); } catch(_) {} });
;['duree_acces_jours INTEGER'].forEach(col => { try { db.exec(`ALTER TABLE formations ADD COLUMN ${col}`); } catch(_) {} });
;["portee TEXT DEFAULT 'formation'"].forEach(col => { try { db.exec(`ALTER TABLE formation_inscriptions ADD COLUMN ${col}`); } catch(_) {} });
;['titre TEXT'].forEach(col => { try { db.exec(`ALTER TABLE formation_discussions ADD COLUMN ${col}`); } catch(_) {} }); /* thème de discussion de l'espace privé : message racine avec titre, hors leçon */
/* Rattrapage (SQLite) : chaque inscription existante reçoit son droit « formation complète » — idempotent ; côté Postgres, server/formation-droits.js le refait par compte à la demande. */
try { require("./formation-droits").rattrapageSQL(db); } catch(_) {}

/* L'accréditation createur_formations est supprimée : la création de formations est désormais
   réservée aux comptes Premium (accréditation utilisateur_abonne / initiative_abonne), plus besoin
   de demande séparée. On nettoie les définitions résiduelles pour les bases déjà seedées. */
;(function retirerCreateurFormations() {
  const def = db.prepare("SELECT id FROM accred_definitions WHERE type='createur_formations'").get();
  if (!def) return;
  db.prepare("DELETE FROM accred_regles WHERE accred_id=?").run(def.id);
  db.prepare("DELETE FROM accred_tarifs WHERE accred_id=?").run(def.id);
  db.prepare("DELETE FROM accred_demandes WHERE accred_id=?").run(def.id);
  db.prepare("DELETE FROM user_accreditations WHERE accred_id=?").run(def.id);
  db.prepare("DELETE FROM accred_definitions WHERE id=?").run(def.id);
  try { db.exec("DELETE FROM compte_accreditations WHERE type='createur_formations'"); } catch(_) {}
})();

/* Retrait du flux « demande à valider par un administrateur » pour les accréditations restantes
   (mobilisation_active, createur_opportunites, observatoire_diaspora, institutionnelle,
   gestion_associations) : l'accréditation est désormais accordée immédiatement à la demande,
   sans passer par une file d'attente admin. Migration idempotente qui (1) seed la définition
   si absente — seedAccredDefinitions() ci-dessus ne s'exécute qu'à la toute première création
   des tables, donc une base déjà peuplée (ex. par seedCreateurFormations) ne les a jamais eues —
   et (2) force validation_admin=0 dans tous les cas. */
;(function retirerValidationAdminAccreds() {
  const insD = db.prepare(`INSERT OR IGNORE INTO accred_definitions
    (type,label,emoji,description,droits,couleur,couleur_bg,couleur_border,couleur_text,module,ordre)
    VALUES (?,?,?,?,?,?,?,?,?,?,?)`);
  const insR = db.prepare(`INSERT OR IGNORE INTO accred_regles (accred_id,role,mode) VALUES (?,?,?)`);
  const insT = db.prepare(`INSERT OR IGNORE INTO accred_tarifs
    (accred_id,role,type_tarif,montant,devise,validation_admin) VALUES (?,?,?,?,?,0)`);
  const getD = db.prepare("SELECT id FROM accred_definitions WHERE type=?");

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
    insD.run(d.type, d.label, d.emoji, d.description, JSON.stringify(d.droits),
             d.couleur, d.bg, d.border, d.text, d.module, d.ordre);
    const { id } = getD.get(d.type);
    for (const [role, mode] of d.regles) insR.run(id, role, mode);
    for (const [role, type_tarif, montant] of d.tarifs) insT.run(id, role, type_tarif, montant);
  }

  const types = SEED.map(d => d.type);
  const ph = types.map(()=>'?').join(',');
  db.prepare(`UPDATE accred_tarifs SET validation_admin=0
    WHERE accred_id IN (SELECT id FROM accred_definitions WHERE type IN (${ph}))`).run(...types);
})();

/* Extension de accred_tarifs — abonnement mensuel avec réduction sur le total annuel.
   DOIT rester avant seedUtilisateurAbonne() juste en dessous : ce seed insère une ligne
   accred_tarifs avec reduction_annuelle_pct dès le chargement du module, donc la colonne doit
   déjà exister. Vivait plus bas dans ce fichier (section "MOTEUR ACCRÉDITATIONS v2") jusqu'au
   2026-09-01 — invisible sur les bases existantes (colonne déjà présente depuis longtemps),
   mais provoquait un crash immédiat au tout premier démarrage contre une base neuve
   ("table accred_tarifs has no column named reduction_annuelle_pct"), découvert en isolant un
   test contre un fichier SQLite vide (voir tests/cagnotte-acces.test.js). */
;["reduction_annuelle_pct REAL DEFAULT 0"].forEach(col => {
  try { db.exec(`ALTER TABLE accred_tarifs ADD COLUMN ${col}`); } catch(_) {}
});

/* Accréditation "Utilisateur Abonné" : débloque Réseau Pro, Business Plans, Mes projets
   pour les comptes Utilisateur individuels. Paiement carte bancaire (Stripe), auto-activée
   au paiement (pas de validation admin). Une seule ligne accred_tarifs par rôle (contrainte
   UNIQUE(accred_id,role)) : on stocke le prix mensuel + une réduction annuelle en %, le prix
   annuel (50€, soit -16.5% vs 12×4.99€) se calcule à la volée — même pattern que le
   calculateur d'abonnement déjà utilisé dans dashboard-administrateur.html. */
;(function seedUtilisateurAbonne() {
  const exists = db.prepare("SELECT id FROM accred_definitions WHERE type='utilisateur_abonne'").get();
  if (exists) return;
  const insD = db.prepare(`INSERT OR IGNORE INTO accred_definitions
    (type,label,emoji,description,droits,couleur,couleur_bg,couleur_border,couleur_text,module,ordre)
    VALUES (?,?,?,?,?,?,?,?,?,?,?)`);
  const insR = db.prepare(`INSERT OR IGNORE INTO accred_regles (accred_id,role,mode) VALUES (?,?,?)`);
  const insT = db.prepare(`INSERT OR IGNORE INTO accred_tarifs
    (accred_id,role,type_tarif,montant,devise,validation_admin,reduction_annuelle_pct) VALUES (?,?,?,?,?,?,?)`);
  insD.run('utilisateur_abonne','Utilisateur Abonné','⭐',
    "Abonnement individuel qui débloque le Réseau Pro, les Business Plans et Mes projets.",
    JSON.stringify(['Accès au Réseau Pro','Création de Business Plans','Création de projets']),
    '#7c3aed','#f5f3ff','#7c3aed','#4c1d95','compte_utilisateur', 1);
  const { id } = db.prepare("SELECT id FROM accred_definitions WHERE type='utilisateur_abonne'").get();
  insR.run(id,'utilisateur','automatique');
  insT.run(id,'utilisateur','mensuel',4.99,'EUR',0,16.5);
})();

/* Fix-up idempotent : corrige les bases où le premier seed a partiellement échoué
   (mode='payant' invalide dans accred_regles, 2e ligne accred_tarifs rejetée par
   UNIQUE(accred_id,role)) avant la correction du bug ci-dessus. */
;(function fixUtilisateurAbonne() {
  const def = db.prepare("SELECT id FROM accred_definitions WHERE type='utilisateur_abonne'").get();
  if (!def) return;
  const regle = db.prepare("SELECT id FROM accred_regles WHERE accred_id=? AND role='utilisateur'").get(def.id);
  if (!regle) db.prepare("INSERT INTO accred_regles (accred_id,role,mode) VALUES (?,'utilisateur','automatique')").run(def.id);
  const tarif = db.prepare("SELECT id,reduction_annuelle_pct FROM accred_tarifs WHERE accred_id=? AND role='utilisateur'").get(def.id);
  if (tarif && !tarif.reduction_annuelle_pct) db.prepare("UPDATE accred_tarifs SET reduction_annuelle_pct=16.5 WHERE id=?").run(tarif.id);
})();

/* Accréditation "Initiative Abonnée" : débloque le Module paiement (Stripe Connect),
   Diaspo Formation (Espace Formateur), Publicités, Événements, Business Plans,
   Cotisations & Adhésions, Votes sécurisés, et la visibilité publique de la vitrine,
   pour les comptes Initiative. 12,99€/mois ou 132,50€/an (-15%, cf. dashboard-initiative.html). */
;(function seedInitiativeAbonne() {
  const exists = db.prepare("SELECT id FROM accred_definitions WHERE type='initiative_abonne'").get();
  if (exists) return;
  const insD = db.prepare(`INSERT OR IGNORE INTO accred_definitions
    (type,label,emoji,description,droits,couleur,couleur_bg,couleur_border,couleur_text,module,ordre)
    VALUES (?,?,?,?,?,?,?,?,?,?,?)`);
  const insR = db.prepare(`INSERT OR IGNORE INTO accred_regles (accred_id,role,mode) VALUES (?,?,?)`);
  const insT = db.prepare(`INSERT OR IGNORE INTO accred_tarifs
    (accred_id,role,type_tarif,montant,devise,validation_admin,reduction_annuelle_pct) VALUES (?,?,?,?,?,?,?)`);
  insD.run('initiative_abonne','Initiative Abonnée','⭐',
    "Abonnement qui débloque le module paiement, la publicité, les événements, les business plans, les cotisations & adhésions, les votes sécurisés et la visibilité publique de la boutique.",
    JSON.stringify(['Module paiement (Stripe Connect)','Publicités','Événements','Business Plans','Cotisations & Adhésions','Votes sécurisés','Boutique visible au public']),
    '#c8960c','#fffbeb','#f2c94c','#8a6400','compte_initiative', 1);
  const { id } = db.prepare("SELECT id FROM accred_definitions WHERE type='initiative_abonne'").get();
  insR.run(id,'initiative','automatique');
  insT.run(id,'initiative','mensuel',12.99,'EUR',0,15);
})();

/* Accréditation "Mon Associé" : donne accès au module de recherche de collaborations
   (publier une annonce, candidater). Consultation des annonces libre sans accréditation
   (mode SAS visiteur, gérée côté frontend/route publique) - seule l'interaction est gatée.
   Sur demande, validée par un admin (pas d'auto-activation), gratuite pour l'instant. */
;(function seedMonAssocie() {
  const exists = db.prepare("SELECT id FROM accred_definitions WHERE type='mon_associe'").get();
  if (exists) return;
  const insD = db.prepare(`INSERT OR IGNORE INTO accred_definitions
    (type,label,emoji,description,droits,couleur,couleur_bg,couleur_border,couleur_text,module,ordre)
    VALUES (?,?,?,?,?,?,?,?,?,?,?)`);
  const insR = db.prepare(`INSERT OR IGNORE INTO accred_regles (accred_id,role,mode) VALUES (?,?,?)`);
  const insT = db.prepare(`INSERT OR IGNORE INTO accred_tarifs
    (accred_id,role,type_tarif,montant,devise,validation_admin) VALUES (?,?,?,?,?,?)`);
  insD.run('mon_associe','Mon Associé','💎',
    "Accès au module Mon Associé : publier des annonces de recherche de collaborations (associés, partenaires, bénévoles, investisseurs...) et candidater aux annonces publiées.",
    JSON.stringify(['Publier des annonces','Candidater aux annonces','Messagerie et coffre de documents dédiés']),
    '#2E74E0','#EEF4FF','#2E74E0','#0F2A50','mon_associe', 1);
  const { id } = db.prepare("SELECT id FROM accred_definitions WHERE type='mon_associe'").get();
  insR.run(id,'utilisateur','sur_demande');
  insR.run(id,'initiative','sur_demande');
  insT.run(id,'utilisateur','gratuit',0,'EUR',1);
  insT.run(id,'initiative','gratuit',0,'EUR',1);
})();

/* ===== MOTEUR ACCRÉDITATIONS v2 : audit + champs étendus + packs ===== */

/* Extension de accred_definitions */
;[
  "duree_validite_jours INTEGER",
  "conditions_obtention TEXT",
  "documents_requis TEXT DEFAULT '[]'",
  "renouvellement_auto INTEGER DEFAULT 0",
  "double_validation INTEGER DEFAULT 0",
  "controle_documentaire INTEGER DEFAULT 0",
  "date_application TEXT"
].forEach(col => { try { db.exec(`ALTER TABLE accred_definitions ADD COLUMN ${col}`); } catch(_) {} });

db.exec(`
  /* Journal d'audit des modifications d'accréditations */
  CREATE TABLE IF NOT EXISTS accred_audit_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    accred_id INTEGER NOT NULL,
    admin_id INTEGER NOT NULL,
    admin_nom TEXT,
    champ TEXT NOT NULL,
    ancienne_valeur TEXT,
    nouvelle_valeur TEXT,
    motif TEXT,
    mode_application TEXT DEFAULT 'nouvelles_demandes',
    date_application TEXT,
    nb_comptes_impactes INTEGER DEFAULT 0,
    created_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(accred_id) REFERENCES accred_definitions(id)
  );

  /* Packs d'accréditations */
  CREATE TABLE IF NOT EXISTS accred_packs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    slug TEXT NOT NULL UNIQUE,
    nom TEXT NOT NULL,
    description TEXT,
    emoji TEXT DEFAULT '📦',
    couleur TEXT DEFAULT '#6366f1',
    couleur_bg TEXT DEFAULT '#f5f3ff',
    actif INTEGER DEFAULT 1,
    date_debut TEXT,
    date_fin TEXT,
    ordre INTEGER DEFAULT 0,
    created_by INTEGER,
    created_at TEXT DEFAULT (datetime('now')),
    updated_at TEXT DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS accred_pack_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    pack_id INTEGER NOT NULL,
    accred_id INTEGER NOT NULL,
    UNIQUE(pack_id, accred_id),
    FOREIGN KEY(pack_id) REFERENCES accred_packs(id) ON DELETE CASCADE,
    FOREIGN KEY(accred_id) REFERENCES accred_definitions(id)
  );

  CREATE TABLE IF NOT EXISTS accred_pack_regles (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    pack_id INTEGER NOT NULL,
    role TEXT NOT NULL CHECK(role IN ('utilisateur','initiative','collectivite')),
    mode TEXT NOT NULL DEFAULT 'non_concerne'
          CHECK(mode IN ('automatique','sur_demande','non_concerne')),
    UNIQUE(pack_id, role),
    FOREIGN KEY(pack_id) REFERENCES accred_packs(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS accred_pack_tarifs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    pack_id INTEGER NOT NULL,
    role TEXT NOT NULL CHECK(role IN ('utilisateur','initiative','collectivite')),
    type_tarif TEXT NOT NULL DEFAULT 'gratuit'
                CHECK(type_tarif IN ('gratuit','paiement_unique','mensuel','annuel')),
    montant REAL DEFAULT 0,
    devise TEXT DEFAULT 'EUR',
    validation_admin INTEGER DEFAULT 1,
    UNIQUE(pack_id, role),
    FOREIGN KEY(pack_id) REFERENCES accred_packs(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS user_packs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    pack_id INTEGER NOT NULL,
    statut TEXT NOT NULL DEFAULT 'active'
             CHECK(statut IN ('active','suspendue','expiree')),
    date_attribution TEXT DEFAULT (datetime('now')),
    date_expiration TEXT,
    admin_id INTEGER,
    notes TEXT,
    created_at TEXT DEFAULT (datetime('now')),
    UNIQUE(user_id, pack_id),
    FOREIGN KEY(user_id) REFERENCES users(id),
    FOREIGN KEY(pack_id) REFERENCES accred_packs(id)
  );

  CREATE TABLE IF NOT EXISTS accred_pack_demandes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    pack_id INTEGER NOT NULL,
    message TEXT,
    statut TEXT DEFAULT 'en_attente'
            CHECK(statut IN ('en_attente','approuvee','refusee')),
    motif_refus TEXT,
    created_at TEXT DEFAULT (datetime('now')),
    UNIQUE(user_id, pack_id),
    FOREIGN KEY(user_id) REFERENCES users(id),
    FOREIGN KEY(pack_id) REFERENCES accred_packs(id)
  );

  /* ===== TARIFICATION PREMIUM — module Gestion des abonnements ===== */

  /* Étape 1 (catégorie) : override du tarif de base pour role='initiative' selon
     initiatives.type regroupé en 'association' (Association/ONG/Fondation/...) ou
     'entreprise' (Entreprise/Startup) — accred_tarifs (1 ligne/rôle) reste la base
     Entreprise, cette table ne stocke que l'exception Association. */
  CREATE TABLE IF NOT EXISTS accred_tarifs_categorie (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    accred_id INTEGER NOT NULL,
    role TEXT NOT NULL CHECK(role IN ('utilisateur','initiative','collectivite')),
    categorie TEXT NOT NULL CHECK(categorie IN ('association','entreprise')),
    montant REAL NOT NULL DEFAULT 0,
    devise TEXT DEFAULT 'EUR',
    reduction_annuelle_pct REAL DEFAULT 0,
    created_at TEXT DEFAULT (datetime('now')),
    updated_at TEXT DEFAULT (datetime('now')),
    UNIQUE(accred_id, role, categorie),
    FOREIGN KEY(accred_id) REFERENCES accred_definitions(id) ON DELETE CASCADE
  );

  /* Étape 2 : coefficient de modulation selon la taille de l'organisation (nombre de
     membres pour une association, nombre de salariés pour une entreprise). */
  CREATE TABLE IF NOT EXISTS accred_tarifs_paliers (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    accred_id INTEGER NOT NULL,
    role TEXT NOT NULL CHECK(role IN ('utilisateur','initiative','collectivite')),
    categorie TEXT CHECK(categorie IN ('association','entreprise')),
    label TEXT NOT NULL,
    seuil_min INTEGER NOT NULL DEFAULT 0,
    seuil_max INTEGER,
    coefficient REAL NOT NULL DEFAULT 1,
    ordre INTEGER DEFAULT 0,
    actif INTEGER DEFAULT 1,
    created_at TEXT DEFAULT (datetime('now')),
    updated_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(accred_id) REFERENCES accred_definitions(id) ON DELETE CASCADE
  );

  /* Étape 3 : promotions temporaires (% ou montant fixe ou mois offerts). */
  CREATE TABLE IF NOT EXISTS accred_promotions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    nom TEXT NOT NULL,
    description TEXT,
    date_debut TEXT NOT NULL,
    date_fin TEXT NOT NULL,
    reduction_pct REAL,
    reduction_fixe REAL,
    mois_offerts INTEGER DEFAULT 0,
    roles_json TEXT DEFAULT '[]',
    categories_json TEXT DEFAULT '[]',
    cible TEXT NOT NULL DEFAULT 'tous' CHECK(cible IN ('tous','nouveaux','existants')),
    actif INTEGER DEFAULT 1,
    created_by INTEGER,
    created_at TEXT DEFAULT (datetime('now')),
    updated_at TEXT DEFAULT (datetime('now'))
  );

  /* Étapes 4-5 : tarif personnalisé par compte, prioritaire sur tout le reste. */
  CREATE TABLE IF NOT EXISTS accred_tarifs_personnalises (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    accred_id INTEGER NOT NULL,
    montant_mensuel REAL,
    montant_annuel REAL,
    date_debut TEXT NOT NULL,
    date_fin TEXT,
    motif TEXT NOT NULL,
    actif INTEGER DEFAULT 1,
    created_by INTEGER,
    created_at TEXT DEFAULT (datetime('now')),
    updated_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(user_id) REFERENCES users(id),
    FOREIGN KEY(accred_id) REFERENCES accred_definitions(id)
  );
`);

/* Tarification Premium — tarif de base catégorie Association (initiative_abonne reste la
   base Entreprise à 12,99€ dans accred_tarifs). Depuis le 2026-10-05 (demande explicite) TOUTES les
   initiatives (entreprise, association, ONG…) sont à 12,99€/mois quelle que soit leur taille : tous les
   paliers de taille valent coefficient 1, la réduction annuelle reste en pourcentage (donc au prorata). */
;(function seedTarifCategorieAssociation() {
  const def = db.prepare("SELECT id FROM accred_definitions WHERE type='initiative_abonne'").get();
  if (!def) return;
  const exists = db.prepare("SELECT id FROM accred_tarifs_categorie WHERE accred_id=? AND role='initiative' AND categorie='association'").get(def.id);
  if (exists) return;
  db.prepare(`INSERT INTO accred_tarifs_categorie (accred_id,role,categorie,montant,devise,reduction_annuelle_pct) VALUES (?,?,?,?,?,?)`)
    .run(def.id, 'initiative', 'association', 12.99, 'EUR', 15);
})();

/* Tarification Premium — ramène Utilisateur Abonné à 3,99€/mois (mise à jour de la grille
   tarifaire) sans écraser une valeur déjà modifiée manuellement par un administrateur. */
;(function fixTarifUtilisateurAbonne() {
  const def = db.prepare("SELECT id FROM accred_definitions WHERE type='utilisateur_abonne'").get();
  if (!def) return;
  db.prepare("UPDATE accred_tarifs SET montant=3.99 WHERE accred_id=? AND role='utilisateur' AND montant=4.99").run(def.id);
})();

/* Tarification Premium — paliers de taille par défaut (entièrement ajustables ensuite
   depuis le module d'administration). Les seuils entreprise reprennent exactement le
   cahier des charges (nombre de salariés) ; les seuils association (nombre de membres)
   couvrent les 3 premiers niveaux chiffrés du cahier des charges, Fédération et
   Organisation internationale étant positionnées au-delà par défaut. */
;(function seedPaliersTaille() {
  const def = db.prepare("SELECT id FROM accred_definitions WHERE type='initiative_abonne'").get();
  if (!def) return;
  const exists = db.prepare("SELECT id FROM accred_tarifs_paliers WHERE accred_id=?").get(def.id);
  if (exists) return;
  const ins = db.prepare(`INSERT INTO accred_tarifs_paliers
    (accred_id,role,categorie,label,seuil_min,seuil_max,coefficient,ordre) VALUES (?,'initiative',?,?,?,?,1,?)`);
  const PALIERS_ASSOCIATION = [
    ['Petite association', 0, 49],
    ['Association moyenne', 50, 500],
    ['Grande association', 501, 4999],
    ['Fédération', 5000, 49999],
    ['Organisation internationale', 50000, null],
  ];
  const PALIERS_ENTREPRISE = [
    ['Micro-entreprise', 1, 9],
    ['PME', 10, 49],
    ['Entreprise moyenne', 50, 249],
    ['Grande entreprise', 250, 999],
    ['Grand groupe', 1000, null],
  ];
  PALIERS_ASSOCIATION.forEach(([label, min, max], i) => ins.run(def.id, 'association', label, min, max, i));
  PALIERS_ENTREPRISE.forEach(([label, min, max], i) => ins.run(def.id, 'entreprise', label, min, max, i));
})();

/* ===== FEATURE ENGINE — OS applicatif Diaspo'Actif ===== */

db.exec(`
  /* A. Feature Registry — catalogue de toutes les fonctionnalités */
  CREATE TABLE IF NOT EXISTS features (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    slug TEXT NOT NULL UNIQUE,
    nom TEXT NOT NULL,
    description TEXT,
    categorie TEXT DEFAULT 'general'
              CHECK(categorie IN ('communication','formation','evenements','collaboration',
                                  'publication','observatoire','administration','general')),
    statut TEXT DEFAULT 'active' CHECK(statut IN ('active','beta','deprecated','disabled')),
    visibilite_defaut TEXT DEFAULT 'hidden'
                      CHECK(visibilite_defaut IN ('visible','hidden','locked')),
    require_accreditation INTEGER DEFAULT 0,
    accred_type TEXT,           -- slug de l'accréditation requise (si require_accreditation=1)
    require_pack INTEGER DEFAULT 0,
    roles_acces TEXT DEFAULT '[]', -- JSON ["initiative","collectivite"] = accès par défaut sans accred
    emoji TEXT DEFAULT '⚙️',
    couleur TEXT DEFAULT '#6366f1',
    ordre INTEGER DEFAULT 0,
    actif INTEGER DEFAULT 1,
    created_at TEXT DEFAULT (datetime('now')),
    updated_at TEXT DEFAULT (datetime('now'))
  );

  /* B. User Feature State — état de chaque fonction pour chaque utilisateur */
  CREATE TABLE IF NOT EXISTS user_features (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    feature_id INTEGER NOT NULL,
    statut TEXT NOT NULL DEFAULT 'locked'
             CHECK(statut IN ('active','frozen','locked','pending_accreditation')),
    source TEXT DEFAULT 'manuel'
             CHECK(source IN ('automatique','accreditation','pack','manuel','demande')),
    frozen_at TEXT,
    activated_at TEXT DEFAULT (datetime('now')),
    notes TEXT,
    UNIQUE(user_id, feature_id),
    FOREIGN KEY(user_id) REFERENCES users(id),
    FOREIGN KEY(feature_id) REFERENCES features(id)
  );

  /* C. Usage Tracker — journal d'utilisation par fonction */
  CREATE TABLE IF NOT EXISTS feature_usage (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    feature_id INTEGER NOT NULL,
    nb_utilisations INTEGER DEFAULT 0,
    derniere_utilisation TEXT,
    premiere_utilisation TEXT DEFAULT (datetime('now')),
    updated_at TEXT DEFAULT (datetime('now')),
    UNIQUE(user_id, feature_id),
    FOREIGN KEY(user_id) REFERENCES users(id),
    FOREIGN KEY(feature_id) REFERENCES features(id)
  );

  /* D. Freeze Suggestions — candidats au gel (inactivité > N jours) */
  CREATE TABLE IF NOT EXISTS freeze_suggestions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    feature_id INTEGER NOT NULL,
    inactive_days INTEGER DEFAULT 0,
    niveau TEXT DEFAULT 'low' CHECK(niveau IN ('low','medium','high')),
    dismissed INTEGER DEFAULT 0,
    dismissed_at TEXT,
    created_at TEXT DEFAULT (datetime('now')),
    UNIQUE(user_id, feature_id),
    FOREIGN KEY(user_id) REFERENCES users(id),
    FOREIGN KEY(feature_id) REFERENCES features(id)
  );

  /* E. Feature Recommendations */
  CREATE TABLE IF NOT EXISTS feature_recommendations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    feature_id INTEGER NOT NULL,
    raison TEXT,
    action TEXT DEFAULT 'unlock' CHECK(action IN ('unlock','activate','upgrade','explore')),
    score REAL DEFAULT 0,
    vu INTEGER DEFAULT 0,
    dismissed INTEGER DEFAULT 0,
    created_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(user_id) REFERENCES users(id),
    FOREIGN KEY(feature_id) REFERENCES features(id)
  );

  /* F. Notification Logs — 1 message / semaine / fonction max */
  CREATE TABLE IF NOT EXISTS feature_notification_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    feature_id INTEGER NOT NULL,
    type TEXT DEFAULT 'freeze_suggestion'
          CHECK(type IN ('freeze_suggestion','recommendation','inactivity','reactivation')),
    message TEXT,
    semaine_iso TEXT, -- ex: "2026-W26" pour dédoublonnage
    created_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(user_id) REFERENCES users(id),
    FOREIGN KEY(feature_id) REFERENCES features(id)
  );
`);

/* Extension user_accreditations : lier à la feature si accred donne accès à une feature */
try { db.exec("ALTER TABLE user_accreditations ADD COLUMN feature_slug TEXT"); } catch(_) {}

/* Extension user_accreditations : suivi de l'abonnement Stripe (accréditations payantes récurrentes) */
try { db.exec("ALTER TABLE user_accreditations ADD COLUMN stripe_subscription_id TEXT"); } catch(_) {}

/* Extension admin_suppressions_membres : informations du compte au moment de la suppression
   (nom/prénom/email/date de création figés avant l'anonymisation, + motif de l'admin). */
try { db.exec("ALTER TABLE admin_suppressions_membres ADD COLUMN nom TEXT"); } catch(_) {}
try { db.exec("ALTER TABLE admin_suppressions_membres ADD COLUMN prenom TEXT"); } catch(_) {}
try { db.exec("ALTER TABLE admin_suppressions_membres ADD COLUMN email TEXT"); } catch(_) {}
try { db.exec("ALTER TABLE admin_suppressions_membres ADD COLUMN date_creation_compte TEXT"); } catch(_) {}
try { db.exec("ALTER TABLE admin_suppressions_membres ADD COLUMN motif TEXT"); } catch(_) {}

/* Extension deletion_requests : délai de grâce de 5 jours avant suppression définitive */
try { db.exec("ALTER TABLE deletion_requests ADD COLUMN suppression_definitive_le TEXT"); } catch(_) {}
try { db.exec("ALTER TABLE deletion_requests ADD COLUMN restauration_token TEXT"); } catch(_) {}
try { db.exec("ALTER TABLE deletion_requests ADD COLUMN restauree_le TEXT"); } catch(_) {}
try { db.exec("ALTER TABLE user_accreditations ADD COLUMN stripe_customer_id TEXT"); } catch(_) {}

/* Paiements d'accréditations payantes (Stripe Checkout) */
db.exec(`
  CREATE TABLE IF NOT EXISTS accred_paiements (
    id                INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id           INTEGER NOT NULL,
    accred_id         INTEGER NOT NULL,
    type_tarif        TEXT NOT NULL,
    montant           REAL NOT NULL,
    devise            TEXT DEFAULT 'EUR',
    statut            TEXT NOT NULL DEFAULT 'en_attente'
                       CHECK(statut IN ('en_attente','paye','echoue')),
    stripe_session_id TEXT,
    stripe_subscription_id TEXT,
    created_at        TEXT DEFAULT (datetime('now')),
    updated_at        TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(user_id)   REFERENCES users(id),
    FOREIGN KEY(accred_id) REFERENCES accred_definitions(id)
  );
`);

/* Seed initial du Feature Registry */
;(function seedFeatureRegistry() {
  const exists = db.prepare("SELECT id FROM features WHERE slug='messagerie'").get();
  if (exists) return;

  const ins = db.prepare(`INSERT OR IGNORE INTO features
    (slug,nom,description,categorie,visibilite_defaut,require_accreditation,accred_type,
     roles_acces,emoji,couleur,ordre,actif)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,1)`);

  const FEATURES = [
    /* Communication */
    ['messagerie','Messagerie','Envoi et réception de messages privés','communication','visible',0,null,
     '["utilisateur","initiative","collectivite"]','💬','#3b82f6',10],
    ['appels_video','Appels vidéo','Appels vidéo en temps réel','communication','hidden',1,'appels_video',
     '[]','📹','#8b5cf6',11],
    ['agenda_partage','Agenda partagé','Agenda collaboratif et planification','communication','hidden',1,null,
     '["initiative","collectivite"]','📅','#06b6d4',12],
    ['reunions','Réunions en ligne','Organisation et tenue de réunions virtuelles','communication','hidden',1,null,
     '["initiative","collectivite"]','🤝','#10b981',13],
    ['signature_electronique','Signature électronique','Signature de documents en ligne','communication','hidden',1,null,
     '["collectivite"]','✍️','#f59e0b',14],

    /* Formation */
    ['createur_formations','Créateur de formations','Créer et publier des formations Diaspo Formation',
     'formation','hidden',1,'utilisateur_abonne','[]','🎓','#f59e0b',20],
    ['catalogue_formations','Catalogue formations','Accéder au catalogue de formations',
     'formation','visible',0,null,'["utilisateur","initiative","collectivite"]','📚','#f59e0b',21],

    /* Événements */
    ['evenements','Événements','Créer et gérer des événements','evenements','visible',0,null,
     '["utilisateur","initiative","collectivite"]','🗓️','#ec4899',30],
    ['billetterie','Billetterie','Vente de billets pour événements payants','evenements','hidden',1,null,
     '["initiative","collectivite"]','🎟️','#ec4899',31],

    /* Collaboration */
    ['collaborations','Collaborations','Appels à contributions et candidatures','collaboration','visible',0,null,
     '["utilisateur","initiative","collectivite"]','🤲','#10b981',40],
    ['offres_emploi','Offres & opportunités','Publier des offres d\'emploi et missions',
     'collaboration','hidden',1,'createur_opportunites','["initiative","collectivite"]','💼','#10b981',41],
    ['sondages','Sondages & consultations','Créer des sondages et mobiliser la communauté',
     'collaboration','hidden',1,'mobilisation_active','[]','📊','#6366f1',42],
    ['gestion_documentaire','Gestion documentaire','Bibliothèque de documents partagée',
     'collaboration','hidden',1,null,'["initiative","collectivite"]','📁','#6366f1',43],

    /* Publication */
    ['fil_actualite','Fil d\'actualité','Publication sur le fil de la communauté',
     'publication','visible',0,null,'["utilisateur","initiative","collectivite"]','📰','#f97316',50],
    ['cv_builder','CV Builder','Création et partage de CV professionnel',
     'publication','hidden',1,null,'["utilisateur"]','📄','#64748b',52],

    /* Observatoire */
    ['observatoire','Observatoire Diaspora','Données statistiques agrégées de la diaspora',
     'observatoire','hidden',1,'observatoire_diaspora','["collectivite"]','🔭','#0284c7',60],
  ];

  for (const f of FEATURES) ins.run(...f);
})();

/* Note : l'initiative virtuelle diaspoactif-platform est créée par seed.js après les users */

/* ===== EXTENSION SYSTÈME DE POSTS (2026-06-29) ===== */

/* Nouvelles colonnes fil_posts */
const postsAlters = [
  "ALTER TABLE fil_posts ADD COLUMN pub_type TEXT",
  "ALTER TABLE fil_posts ADD COLUMN media_url TEXT",
  "ALTER TABLE fil_posts ADD COLUMN media_type TEXT",
  "ALTER TABLE fil_posts ADD COLUMN article_titre TEXT",
  "ALTER TABLE fil_posts ADD COLUMN article_contenu TEXT",
  "ALTER TABLE fil_posts ADD COLUMN video_duree INTEGER",
  "ALTER TABLE fil_posts ADD COLUMN original_post_id INTEGER",
  "ALTER TABLE fil_posts ADD COLUMN repost_commentaire TEXT",
  "ALTER TABLE fil_posts ADD COLUMN visibilite TEXT DEFAULT 'public'",
  "ALTER TABLE fil_posts ADD COLUMN medias TEXT DEFAULT '[]'",
  "ALTER TABLE fil_posts ADD COLUMN hashtags TEXT DEFAULT '[]'",
  "ALTER TABLE fil_posts ADD COLUMN statut TEXT DEFAULT 'publie'",
  "ALTER TABLE fil_posts ADD COLUMN programmed_at TEXT",
  "ALTER TABLE fil_posts ADD COLUMN localisation_pays TEXT",
  "ALTER TABLE fil_posts ADD COLUMN localisation_ville TEXT",
  "ALTER TABLE fil_posts ADD COLUMN vues INTEGER DEFAULT 0",
  "ALTER TABLE fil_posts ADD COLUMN source_import TEXT",
  "ALTER TABLE fil_posts ADD COLUMN titre TEXT",
  "ALTER TABLE fil_posts ADD COLUMN titre_auto INTEGER DEFAULT 0",
  "ALTER TABLE fil_posts ADD COLUMN corps TEXT",
  /* Texte enrichi de la publication (HTML nettoyé par le serveur) ; corps/contenu restent le texte simple. */
  "ALTER TABLE fil_posts ADD COLUMN corps_html TEXT",
];
for (const sql of postsAlters) { try { db.prepare(sql).run(); } catch(e) { /* colonne déjà existante */ } }

/* Nouvelles tables Posts system */
db.exec(`
  CREATE TABLE IF NOT EXISTS fil_bookmarks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    post_id INTEGER NOT NULL,
    created_at TEXT DEFAULT (datetime('now')),
    UNIQUE(user_id, post_id),
    FOREIGN KEY(user_id) REFERENCES users(id),
    FOREIGN KEY(post_id) REFERENCES fil_posts(id)
  );

  CREATE TABLE IF NOT EXISTS fil_contributions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    post_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    user_nom TEXT,
    user_email TEXT,
    type_contribution TEXT NOT NULL,
    message TEXT,
    statut TEXT DEFAULT 'en_attente',
    created_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(post_id) REFERENCES fil_posts(id),
    FOREIGN KEY(user_id) REFERENCES users(id)
  );

  CREATE TABLE IF NOT EXISTS fil_post_views (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    post_id INTEGER NOT NULL,
    user_id INTEGER,
    created_at TEXT DEFAULT (datetime('now')),
    UNIQUE(post_id, user_id)
  );
`);

/* =====================================================================
   INSCRIPTIONS SÉCURISÉES (ID DA + DS-ID)
   ===================================================================== */
db.exec(`
  /* Inscriptions sécurisées aux événements */
  CREATE TABLE IF NOT EXISTS event_inscriptions_securisees (
    id               INTEGER PRIMARY KEY AUTOINCREMENT,
    event_id         INTEGER NOT NULL,
    user_id          INTEGER,
    da_id_utilise    TEXT,
    nom              TEXT NOT NULL,
    prenom           TEXT,
    type_compte      TEXT,
    organisation     TEXT,
    ds_id_signe      INTEGER DEFAULT 0,
    ds_id_signe_at   TEXT,
    statut           TEXT DEFAULT 'identifie' CHECK(statut IN ('identifie','signe','paiement_attente','confirme','annule','liste_attente')),
    billet_qr        TEXT,
    agenda_event_id  INTEGER,
    ip               TEXT,
    user_agent       TEXT,
    created_at       TEXT DEFAULT (datetime('now')),
    updated_at       TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(event_id) REFERENCES events(id),
    FOREIGN KEY(user_id) REFERENCES users(id)
  );

  /* Journal d'audit DS-ID — toutes les signatures numériques */
  CREATE TABLE IF NOT EXISTS ds_id_validations (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id      INTEGER NOT NULL,
    action_type  TEXT NOT NULL,
    action_ref   TEXT,
    action_id    INTEGER,
    da_id        TEXT,
    succes       INTEGER DEFAULT 1,
    ip           TEXT,
    user_agent   TEXT,
    created_at   TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(user_id) REFERENCES users(id)
  );

  /* ── Module Recrutement ── */
  CREATE TABLE IF NOT EXISTS recrutement_campagnes (
    id                   INTEGER PRIMARY KEY AUTOINCREMENT,
    recruteur_id         INTEGER NOT NULL,
    nom                  TEXT NOT NULL,
    description          TEXT,
    type_recrutement     TEXT DEFAULT 'emploi',
    organisme            TEXT,
    pays                 TEXT,
    ville                TEXT,
    adresse              TEXT,
    rayon_publication    TEXT DEFAULT 'national',
    statut               TEXT DEFAULT 'brouillon' CHECK(statut IN ('brouillon','active','expiree','archivee')),
    publie_at            TEXT,
    promotion_fin        TEXT,
    expire_at            TEXT,
    vues_total           INTEGER DEFAULT 0,
    nb_partages          INTEGER DEFAULT 0,
    nb_reactions         INTEGER DEFAULT 0,
    notif_promo_7j       INTEGER DEFAULT 0,
    notif_promo_fin      INTEGER DEFAULT 0,
    notif_expir_7j       INTEGER DEFAULT 0,
    notif_cloture        INTEGER DEFAULT 0,
    image_b64            TEXT,
    created_at           TEXT DEFAULT (datetime('now')),
    updated_at           TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(recruteur_id) REFERENCES users(id)
  );

  CREATE TABLE IF NOT EXISTS recrutement_candidatures (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    campagne_id  INTEGER NOT NULL,
    candidat_id  INTEGER NOT NULL,
    message      TEXT,
    cv_b64       TEXT,
    statut       TEXT DEFAULT 'en_attente' CHECK(statut IN ('en_attente','vue','acceptee','refusee','archivee')),
    created_at   TEXT DEFAULT (datetime('now')),
    updated_at   TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(campagne_id) REFERENCES recrutement_campagnes(id),
    FOREIGN KEY(candidat_id) REFERENCES users(id),
    UNIQUE(campagne_id, candidat_id)
  );

  /* ── Interactions recrutement ── */
  CREATE TABLE IF NOT EXISTS recrutement_reactions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    campagne_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    type TEXT DEFAULT 'jaime' CHECK(type IN ('jaime','interesse','bravo','soutien','informatif')),
    created_at TEXT DEFAULT (datetime('now')),
    UNIQUE(campagne_id, user_id),
    FOREIGN KEY(campagne_id) REFERENCES recrutement_campagnes(id) ON DELETE CASCADE,
    FOREIGN KEY(user_id) REFERENCES users(id)
  );

  CREATE TABLE IF NOT EXISTS recrutement_commentaires (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    campagne_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    contenu TEXT NOT NULL,
    parent_id INTEGER,
    created_at TEXT DEFAULT (datetime('now')),
    updated_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(campagne_id) REFERENCES recrutement_campagnes(id) ON DELETE CASCADE,
    FOREIGN KEY(user_id) REFERENCES users(id)
  );

  CREATE TABLE IF NOT EXISTS recrutement_favoris (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    campagne_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    created_at TEXT DEFAULT (datetime('now')),
    UNIQUE(campagne_id, user_id),
    FOREIGN KEY(campagne_id) REFERENCES recrutement_campagnes(id) ON DELETE CASCADE,
    FOREIGN KEY(user_id) REFERENCES users(id)
  );

  /* ── Alertes emploi (recrutement_campagnes) — 2026-11-05, demande explicite ──
     Un compte enregistre des critères (type + domaine + pays + ville) ; quand une offre
     correspondante est publiée, une notification est envoyée (déclenchée à la publication,
     pas de cron). Distinct de offres_alertes (système séparé /api/offres de emplois-stages.html). */
  CREATE TABLE IF NOT EXISTS recrutement_alertes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    type_recrutement TEXT,
    secteur_activite TEXT,
    pays TEXT,
    ville TEXT,
    created_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(user_id) REFERENCES users(id)
  );

  /* ── Profil Emploi / Espace Candidat ── */
  CREATE TABLE IF NOT EXISTS profil_emploi (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL UNIQUE,
    situation TEXT DEFAULT 'en_recherche',
    types_opportunites TEXT DEFAULT '[]',
    secteurs TEXT DEFAULT '[]',
    metier TEXT,
    competences TEXT DEFAULT '[]',
    experience TEXT DEFAULT 'debutant',
    niveau_etudes TEXT,
    langues TEXT DEFAULT '[]',
    mobilite TEXT DEFAULT 'national',
    teletravail TEXT DEFAULT 'non',
    salaire_min REAL,
    salaire_max REAL,
    devise TEXT DEFAULT 'EUR',
    date_disponibilite TEXT,
    cv_pdf TEXT,
    lettre_pdf TEXT,
    portfolio_pdf TEXT,
    disponible_pour_travailler INTEGER DEFAULT 0,
    suspendre_offres INTEGER DEFAULT 0,
    lettre_contenu TEXT,
    created_at TEXT DEFAULT (datetime('now')),
    updated_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS profil_emploi_experiences (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    poste TEXT NOT NULL,
    entreprise TEXT,
    ville TEXT,
    pays TEXT,
    date_debut TEXT,
    date_fin TEXT,
    en_cours INTEGER DEFAULT 0,
    description TEXT,
    realisations TEXT,
    ordre INTEGER DEFAULT 0,
    created_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS profil_emploi_formations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    diplome TEXT NOT NULL,
    etablissement TEXT,
    ville TEXT,
    pays TEXT,
    date_obtention TEXT,
    description TEXT,
    ordre INTEGER DEFAULT 0,
    created_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  /* ── Interactions sondages ── */
  CREATE TABLE IF NOT EXISTS sondage_reactions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    sondage_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    type TEXT DEFAULT 'jaime',
    created_at TEXT DEFAULT (datetime('now')),
    UNIQUE(sondage_id, user_id),
    FOREIGN KEY(sondage_id) REFERENCES sondages(id) ON DELETE CASCADE,
    FOREIGN KEY(user_id) REFERENCES users(id)
  );

  CREATE TABLE IF NOT EXISTS sondage_commentaires (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    sondage_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    contenu TEXT NOT NULL,
    parent_id INTEGER,
    created_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(sondage_id) REFERENCES sondages(id) ON DELETE CASCADE,
    FOREIGN KEY(user_id) REFERENCES users(id)
  );

  CREATE TABLE IF NOT EXISTS sondage_favoris (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    sondage_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    created_at TEXT DEFAULT (datetime('now')),
    UNIQUE(sondage_id, user_id),
    FOREIGN KEY(sondage_id) REFERENCES sondages(id) ON DELETE CASCADE,
    FOREIGN KEY(user_id) REFERENCES users(id)
  );

  /* Sondages (2026-11-05) — une ligne par PERSONNE ayant répondu : compte connecté (user_id) ou invité sans compte (identité saisie).
     Les réponses (sondage_reponses.repondant_id) pointent ici ; seul le créateur du sondage voit l'identité. */
  CREATE TABLE IF NOT EXISTS sondage_repondants (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    sondage_id INTEGER NOT NULL,
    user_id INTEGER,
    nom TEXT,
    prenom TEXT,
    email TEXT,
    telephone TEXT,
    donnees_json TEXT DEFAULT '{}',
    consentement_recontact INTEGER DEFAULT 0,
    cle_appareil TEXT,
    invitation_id INTEGER,
    created_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(sondage_id) REFERENCES sondages(id) ON DELETE CASCADE
  );
  CREATE INDEX IF NOT EXISTS idx_sondage_repondants_sondage ON sondage_repondants(sondage_id);

  /* Lien personnel à usage unique envoyé par e-mail (anti-doublon) : le jeton ne sert qu'une fois. */
  CREATE TABLE IF NOT EXISTS sondage_invitations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    sondage_id INTEGER NOT NULL,
    email TEXT NOT NULL,
    token TEXT NOT NULL UNIQUE,
    envoye_le TEXT DEFAULT (datetime('now')),
    utilise_le TEXT,
    FOREIGN KEY(sondage_id) REFERENCES sondages(id) ON DELETE CASCADE
  );
  CREATE INDEX IF NOT EXISTS idx_sondage_invitations_sondage ON sondage_invitations(sondage_id);

  /* Un sondage peut être rattaché à PLUSIEURS événements du créateur : « Sondage en cours » sur la page de chacun (jamais dans le parcours d'inscription). */
  /* Alerte « Être informé des prochains sondages » (2026-11-05) : un compte inscrit reçoit une notification à chaque nouveau sondage publié. */
  CREATE TABLE IF NOT EXISTS sondage_alertes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL UNIQUE,
    created_at TEXT DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS sondage_evenements (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    sondage_id INTEGER NOT NULL,
    evenement_id INTEGER NOT NULL,
    created_at TEXT DEFAULT (datetime('now')),
    UNIQUE(sondage_id, evenement_id),
    FOREIGN KEY(sondage_id) REFERENCES sondages(id) ON DELETE CASCADE
  );

  /* Portefeuilles de sondages (2026-11-10, demande explicite) : un ensemble de sondages d'un même créateur, avec titre et image de couverture, affiché
     aux mêmes lieux qu'un sondage et lié à des événements (voir server/sondage-portefeuilles.js). statut : 'brouillon' | 'publie'. */
  CREATE TABLE IF NOT EXISTS sondage_portefeuilles (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    createur_id INTEGER NOT NULL,
    titre TEXT NOT NULL,
    description TEXT,
    photos_json TEXT DEFAULT '[]',
    statut TEXT DEFAULT 'brouillon',
    diffusion_json TEXT DEFAULT '{}',
    fil_post_id INTEGER,
    created_at TEXT DEFAULT (datetime('now')),
    updated_at TEXT DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS sondage_portefeuille_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    portefeuille_id INTEGER NOT NULL,
    sondage_id INTEGER NOT NULL,
    ordre INTEGER DEFAULT 0,
    created_at TEXT DEFAULT (datetime('now')),
    UNIQUE(portefeuille_id, sondage_id),
    FOREIGN KEY(portefeuille_id) REFERENCES sondage_portefeuilles(id) ON DELETE CASCADE,
    FOREIGN KEY(sondage_id) REFERENCES sondages(id) ON DELETE CASCADE
  );
  CREATE TABLE IF NOT EXISTS sondage_portefeuille_evenements (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    portefeuille_id INTEGER NOT NULL,
    evenement_id INTEGER NOT NULL,
    created_at TEXT DEFAULT (datetime('now')),
    UNIQUE(portefeuille_id, evenement_id),
    FOREIGN KEY(portefeuille_id) REFERENCES sondage_portefeuilles(id) ON DELETE CASCADE
  );
  CREATE INDEX IF NOT EXISTS idx_sondage_portefeuilles_createur ON sondage_portefeuilles(createur_id);
`);

/* Good Deal (2026-11-29, demande explicite) : petites annonces solidaires (« Je vends / je propose » et « Je recherche »), ouvertes à tous les comptes,
   lisibles sans compte. Rien ne se vend sur la plateforme, aucune commission. Voir server/good-deal.js.
   - good_deal_annonces : categorie = texte libre saisi, categorie_cle = clé normalisée (sans accents, minuscules, singulier) qui regroupe les variantes.
     pays_cle / ville_cle : même principe. recherche : texte normalisé pour la barre de recherche. statut : active, conclue, retiree, masquee, supprimee.
     Les dates sont des chaînes ISO écrites par le serveur (comparaisons identiques en SQLite et en Postgres). Pas de clé étrangère vers users (types d'identifiant).
   - good_deal_categories : règles de l'administration (fusionner des variantes, renommer). fusion_vers = clé de la catégorie cible.
   - good_deal_messages : messages des visiteurs sans compte, reçus par l'auteur de l'annonce. */
db.exec(`
  CREATE TABLE IF NOT EXISTS good_deal_annonces (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    auteur_id INTEGER NOT NULL,
    type TEXT NOT NULL DEFAULT 'vends',
    titre TEXT NOT NULL,
    description TEXT,
    categorie TEXT NOT NULL,
    categorie_cle TEXT NOT NULL,
    prix REAL,
    devise TEXT,
    pays TEXT,
    pays_cle TEXT,
    ville TEXT,
    ville_cle TEXT,
    photos_json TEXT DEFAULT '[]',
    recherche TEXT,
    statut TEXT DEFAULT 'active',
    expire_le TEXT,
    nb_vues INTEGER DEFAULT 0,
    created_at TEXT,
    updated_at TEXT
  );
  CREATE INDEX IF NOT EXISTS idx_gd_annonces_statut ON good_deal_annonces(statut, expire_le);
  CREATE INDEX IF NOT EXISTS idx_gd_annonces_auteur ON good_deal_annonces(auteur_id);
  CREATE INDEX IF NOT EXISTS idx_gd_annonces_categorie ON good_deal_annonces(categorie_cle);
  CREATE TABLE IF NOT EXISTS good_deal_commentaires (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    annonce_id INTEGER NOT NULL,
    auteur_id INTEGER NOT NULL,
    contenu TEXT NOT NULL,
    statut TEXT DEFAULT 'visible',
    created_at TEXT
  );
  CREATE INDEX IF NOT EXISTS idx_gd_commentaires_annonce ON good_deal_commentaires(annonce_id);
  CREATE TABLE IF NOT EXISTS good_deal_signalements (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    annonce_id INTEGER NOT NULL,
    signaleur_id INTEGER NOT NULL,
    motif TEXT NOT NULL,
    detail TEXT,
    statut TEXT DEFAULT 'ouvert',
    created_at TEXT,
    UNIQUE(annonce_id, signaleur_id)
  );
  CREATE TABLE IF NOT EXISTS good_deal_categories (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    cle TEXT NOT NULL UNIQUE,
    libelle TEXT,
    fusion_vers TEXT
  );
  CREATE TABLE IF NOT EXISTS good_deal_messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    annonce_id INTEGER NOT NULL,
    destinataire_id INTEGER NOT NULL,
    prenom TEXT,
    nom TEXT,
    email TEXT,
    message TEXT,
    statut TEXT DEFAULT 'nouveau',
    created_at TEXT
  );
  CREATE INDEX IF NOT EXISTS idx_gd_messages_dest ON good_deal_messages(destinataire_id);
  CREATE TABLE IF NOT EXISTS good_deal_lieux (
    cle TEXT PRIMARY KEY,
    pays_cle TEXT,
    ville_cle TEXT,
    lat REAL,
    lon REAL,
    trouve INTEGER DEFAULT 0,
    maj TEXT
  );
  CREATE INDEX IF NOT EXISTS idx_gd_lieux_pos ON good_deal_lieux(lat, lon);
`);

/* Influenceur Diaspo'Actif (IDA) — demande d'accès créateur (2026-11-09, demande explicite).
   Réservé aux comptes Initiative et Utilisateur, Premium actif (voir server/ida-demandes-createur.js).
   themes_json : sous-ensemble de la liste THEMES figée dans influenceur.html (à garder synchronisée).
   liens_json : liens vers d'autres réseaux de diffusion, seulement si autres_reseaux=1. */
db.exec(`
  CREATE TABLE IF NOT EXISTS ida_demandes_createur (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    themes_json TEXT DEFAULT '[]',
    objectif TEXT,
    autres_reseaux INTEGER DEFAULT 0,
    liens_json TEXT DEFAULT '[]',
    metier_journalisme INTEGER DEFAULT 0,
    metier_precision TEXT,
    statut TEXT DEFAULT 'en_attente',
    commentaire_admin TEXT,
    created_at TEXT DEFAULT (datetime('now')),
    decide_le TEXT,
    decide_par INTEGER
  );
`);

/* Influenceur Diaspo'Actif (IDA) — contenus publiés : vidéos ET podcasts audio (2026-11-21, demande
   explicite). Remplace la demande d'accès créateur ci-dessus par une vérification automatique au
   moment de publier (voir server/ida-contenus.js, idaPeutPublier) : Administrateur toujours, ou
   Initiative/Collectivité avec Premium actif. Aucune colonne de statut de modération : publier rend
   le contenu visible immédiatement. Si l'auteur perd son Premium ensuite, ses contenus déjà publiés
   restent visibles (cette table n'est jamais filtrée sur le Premium de l'auteur à la lecture) ; lui
   seul (ou l'administrateur) peut les supprimer, à tout moment, qu'il ait encore Premium ou non.
   media_guid : identifiant Bunny Stream (usages ida_video/ida_podcast de server/reels-upload.js) ;
   media_url : adresse de lecture résolue une fois le média prêt (mp4 pour une vidéo, mp4/m4a pour un
   podcast — Bunny Stream encode aussi l'audio seul). theme : sous-ensemble de THEMES (influenceur.html,
   à garder synchronisée). format : étiquette libre affichée sur la fiche (« Interview », « Débat »…). */
db.exec(`
  CREATE TABLE IF NOT EXISTS ida_contenus (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    media_type TEXT NOT NULL,
    titre TEXT NOT NULL,
    description TEXT,
    theme TEXT,
    format TEXT,
    image_couverture TEXT,
    media_guid TEXT,
    media_url TEXT,
    duree_secondes INTEGER,
    vues INTEGER NOT NULL DEFAULT 0,
    created_at TEXT DEFAULT (datetime('now'))
  );
`);

/* Sondages (2026-11-05) : la table sondage_questions avait été créée avec CHECK(type IN ('choix_unique','choix_multiple','texte_libre','echelle','classement')),
   alors que la page Sondages propose oui_non, texte_court, texte_long, echelle_5, echelle_10, etoiles, nombre, date… : toute question d'un de ces types faisait
   échouer la création du sondage. On reconstruit la table SANS cette contrainte (SQLite ; sur Postgres, voir checkFixes dans pg-init.js). Les lignes sont conservées. */
;(function migrateSondageQuestionsSansCheckType() {
  const t = db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='sondage_questions'").get();
  if (!t || !t.sql || !/CHECK\s*\(\s*type\s+IN/i.test(t.sql)) return;
  const anciennes = db.prepare("PRAGMA table_info(sondage_questions)").all().map(c => c.name);
  const voulues = ["id","sondage_id","texte","type","options_json","obligatoire","ordre","description","min_label","max_label","min_val","max_val"];
  const communes = voulues.filter(c => anciennes.includes(c)).join(",");
  db.exec("PRAGMA foreign_keys=OFF;");
  try {
    db.exec(`DROP TABLE IF EXISTS sondage_questions_new;
      CREATE TABLE sondage_questions_new (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        sondage_id INTEGER NOT NULL,
        texte TEXT NOT NULL,
        type TEXT NOT NULL DEFAULT 'choix_unique',
        options_json TEXT DEFAULT '[]',
        obligatoire INTEGER DEFAULT 1,
        ordre INTEGER DEFAULT 0,
        description TEXT,
        min_label TEXT,
        max_label TEXT,
        min_val INTEGER DEFAULT 1,
        max_val INTEGER DEFAULT 5,
        FOREIGN KEY(sondage_id) REFERENCES sondages(id) ON DELETE CASCADE
      );
      INSERT INTO sondage_questions_new(${communes}) SELECT ${communes} FROM sondage_questions;
      DROP TABLE sondage_questions;
      ALTER TABLE sondage_questions_new RENAME TO sondage_questions;`);
  } finally { db.exec("PRAGMA foreign_keys=ON;"); }
})();

/* =====================================================================
   IDENTIFIANT UNIQUE DIASPO'ACTIF (DA-XXXXXXXX)
   ===================================================================== */
db.exec(`
  CREATE TABLE IF NOT EXISTS da_id_counter (
    id         INTEGER PRIMARY KEY CHECK(id=1),
    last_value INTEGER DEFAULT 0
  );
  INSERT OR IGNORE INTO da_id_counter VALUES (1, 0);
`);

// Ajouter la colonne da_id sur users et initiatives (sans UNIQUE inline — SQLite interdit ça en ALTER)
{
  const userCols = db.prepare('PRAGMA table_info(users)').all().map(c => c.name);
  if (!userCols.includes('da_id')) {
    db.exec('ALTER TABLE users ADD COLUMN da_id TEXT');
    try { db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_users_da_id ON users(da_id) WHERE da_id IS NOT NULL'); } catch(_) {}
  }
  const initCols = db.prepare('PRAGMA table_info(initiatives)').all().map(c => c.name);
  if (!initCols.includes('da_id')) {
    db.exec('ALTER TABLE initiatives ADD COLUMN da_id TEXT');
    try { db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_initiatives_da_id ON initiatives(da_id) WHERE da_id IS NOT NULL'); } catch(_) {}
  }
}

// Génère un DA-ID atomique
function generateDaId() {
  db.prepare('UPDATE da_id_counter SET last_value = last_value + 1 WHERE id = 1').run();
  const { last_value } = db.prepare('SELECT last_value FROM da_id_counter WHERE id=1').get();
  return 'DA-' + String(last_value).padStart(8, '0');
}

// Migration : attribuer un DA-ID aux comptes existants qui n'en ont pas
;(function backfillDaIds() {
  const usersWithout = db.prepare('SELECT id FROM users WHERE da_id IS NULL ORDER BY id').all();
  const initsWithout = db.prepare('SELECT id FROM initiatives WHERE da_id IS NULL ORDER BY id').all();
  const setUser = db.prepare('UPDATE users SET da_id=? WHERE id=?');
  const setInit = db.prepare('UPDATE initiatives SET da_id=? WHERE id=?');
  for (const u of usersWithout) {
    try { setUser.run(generateDaId(), u.id); } catch (_) {}
  }
  for (const i of initsWithout) {
    try { setInit.run(generateDaId(), i.id); } catch (_) {}
  }
})();

/* =====================================================================
   CODE DE SÉCURITÉ DIASPO'ACTIF (DS-ID)
   Format : DAS-XXXX-XXXX-XXXX (alphanumérique uppercase sans ambiguïtés)
   Stocké en clair (seul le propriétaire peut le révéler après auth)
   Jamais transmis via API publique
   ===================================================================== */
db.exec(`
  CREATE TABLE IF NOT EXISTS ds_id_history (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id    INTEGER NOT NULL,
    action     TEXT NOT NULL CHECK(action IN ('creation','consultation','copie','regeneration','signature','echec_validation')),
    ip         TEXT,
    user_agent TEXT,
    created_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(user_id) REFERENCES users(id)
  );

  /* ── Transfert de gestionnaire de compte (2026-08-08) ── Protocole sécurisé complet
     (cahier des charges utilisateur) : machine d'état à verrous successifs, credential DS-ID
     versionné par initiative (jamais par simple écrasement), transaction finale atomique.
     Voir memory project_transfert_gestionnaire.md pour le détail des règles métier. */
  CREATE TABLE IF NOT EXISTS account_credentials (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    initiative_id INTEGER NOT NULL,
    version       INTEGER NOT NULL,
    ds_id         TEXT NOT NULL,
    status        TEXT NOT NULL CHECK(status IN ('pending','active','revoked')) DEFAULT 'active',
    created_at    TEXT DEFAULT (datetime('now')),
    activated_at  TEXT,
    revoked_at    TEXT,
    created_by    INTEGER,
    revoked_by    INTEGER,
    FOREIGN KEY(initiative_id) REFERENCES initiatives(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS manager_transfer_requests (
    id                          INTEGER PRIMARY KEY AUTOINCREMENT,
    initiative_id               INTEGER NOT NULL,
    old_manager_user_id         INTEGER NOT NULL,
    new_manager_user_id         INTEGER,
    status                      TEXT NOT NULL DEFAULT 'NOT_STARTED' CHECK(status IN (
      'NOT_STARTED','EMAIL_OLD_VERIFICATION_PENDING','OLD_EMAIL_VERIFIED',
      'NEW_MANAGER_DATA_PENDING','NEW_EMAIL_VERIFICATION_PENDING','NEW_EMAIL_VERIFIED',
      'IDENTITY_VERIFICATION_PENDING','IDENTITY_VERIFIED','FINAL_VALIDATION','COMPLETED',
      'CANCELLED','EXPIRED','FAILED'
    )),
    old_email_code_hash         TEXT,
    old_email_code_expires      TEXT,
    old_email_code_tentatives   INTEGER DEFAULT 0,
    old_email_verified_at       TEXT,
    pending_manager_data_json   TEXT,
    new_password_hash           TEXT,
    new_password_salt           TEXT,
    new_email_code_hash         TEXT,
    new_email_code_expires      TEXT,
    new_email_code_tentatives   INTEGER DEFAULT 0,
    new_email_verified_at       TEXT,
    stripe_identity_session_id  TEXT,
    identity_verification_status TEXT CHECK(identity_verification_status IN ('PENDING','VERIFIED','FAILED','CANCELLED')),
    identity_verified_at        TEXT,
    old_credential_id           INTEGER,
    new_credential_id           INTEGER,
    expires_at                  TEXT NOT NULL,
    completed_at                TEXT,
    created_at                  TEXT DEFAULT (datetime('now')),
    updated_at                  TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(initiative_id) REFERENCES initiatives(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS manager_transfer_log (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    transfer_id  INTEGER,
    initiative_id INTEGER NOT NULL,
    action       TEXT NOT NULL,
    acteur_id    INTEGER,
    details      TEXT,
    created_at   TEXT DEFAULT (datetime('now'))
  );

  /* Quota mensuel alterné (règle utilisateur) : 1 ligne = 1 tentative RÉELLEMENT consommée
     (dès la demande du 1er code, pas au simple clic sur le bouton). Le quota du mois se
     calcule à la volée (voir quotaDuMois() côté serveur) — cette table ne fait que compter
     les tentatives déjà consommées pour vérifier qu'on reste sous ce quota calculé. */
  CREATE TABLE IF NOT EXISTS manager_transfer_attempts (
    id             INTEGER PRIMARY KEY AUTOINCREMENT,
    initiative_id  INTEGER NOT NULL,
    transfer_id    INTEGER,
    attempt_number INTEGER NOT NULL,
    calendar_month INTEGER NOT NULL,
    calendar_year  INTEGER NOT NULL,
    started_at     TEXT DEFAULT (datetime('now')),
    completed_at   TEXT,
    status         TEXT NOT NULL DEFAULT 'EN_COURS',
    ip_hash        TEXT,
    user_agent_hash TEXT,
    FOREIGN KEY(initiative_id) REFERENCES initiatives(id) ON DELETE CASCADE
  );

  /* ── Support Pilote (assistance à distance) — 2026-08-14 ──
     Un membre en difficulté demande qu'un administrateur voie son écran en direct et agisse
     à sa place, mais UNIQUEMENT sur les pages de Diaspo'Actif (jamais le reste de son
     ordinateur) : mot de passe + motif obligatoires à la demande, acceptation explicite du
     membre sous 10 min, session de visualisation/contrôle de 15 min max (+5 à +10 min
     d'extension), tout tracé dans assistance_sessions_audit. Voir memory
     project_transfert_gestionnaire.md pour le modèle de machine à états dont celle-ci
     s'inspire directement (expiration paresseuse à la lecture, pas de cron dédié). */
  CREATE TABLE IF NOT EXISTS assistance_sessions (
    id                  INTEGER PRIMARY KEY AUTOINCREMENT,
    membre_id           INTEGER NOT NULL,
    admin_id            INTEGER,
    motif               TEXT NOT NULL,
    statut              TEXT NOT NULL DEFAULT 'EN_ATTENTE'
                           CHECK(statut IN ('EN_ATTENTE','NOTIFIE','ACTIVE','TERMINEE','EXPIREE','REFUSEE','ANNULEE')),
    notif_expires_at    TEXT,
    session_expires_at  TEXT,
    extension_minutes   INTEGER NOT NULL DEFAULT 0,
    snapshot_url        TEXT,
    snapshot_html       TEXT,
    snapshot_at         TEXT,
    created_at          TEXT DEFAULT (datetime('now')),
    updated_at          TEXT DEFAULT (datetime('now')),
    terminee_le         TEXT,
    FOREIGN KEY(membre_id) REFERENCES users(id),
    FOREIGN KEY(admin_id) REFERENCES users(id)
  );

  CREATE TABLE IF NOT EXISTS assistance_actions (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    session_id  INTEGER NOT NULL,
    type        TEXT NOT NULL CHECK(type IN ('click','input','submit','navigate')),
    selecteur   TEXT,
    valeur      TEXT,
    executee    INTEGER NOT NULL DEFAULT 0,
    created_at  TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(session_id) REFERENCES assistance_sessions(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS assistance_sessions_audit (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    session_id  INTEGER NOT NULL,
    acteur_id   INTEGER,
    acteur_role TEXT,
    action      TEXT NOT NULL,
    details     TEXT,
    created_at  TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(session_id) REFERENCES assistance_sessions(id) ON DELETE CASCADE
  );
`);

{
  const userCols = db.prepare('PRAGMA table_info(users)').all().map(c => c.name);
  if (!userCols.includes('ds_id')) {
    db.exec('ALTER TABLE users ADD COLUMN ds_id TEXT');
  }
}

/* credential_version (2026-08-08) : compteur incrémenté à chaque révocation forcée de session
   (transfert de gestionnaire) — embarqué dans le cookie 'auth' stateless (server/auth.js) et
   revérifié à chaque requête, seul moyen d'invalider les tokens HMAC déjà émis puisqu'ils ne
   dépendent d'aucun état serveur par défaut (DELETE FROM sessions ne les touche pas). */
{
  const userCols2 = db.prepare('PRAGMA table_info(users)').all().map(c => c.name);
  if (!userCols2.includes('credential_version')) {
    db.exec('ALTER TABLE users ADD COLUMN credential_version INTEGER NOT NULL DEFAULT 1');
  }
}

/* crm_contexte_actif_initiative_id (2026-09-29, demande explicite : "collaborer sur plusieurs
   CRM à la fois... voir/basculer entre") — un compte (propriétaire Initiative ou collaborateur
   crm_collaborateurs) peut désormais avoir accès à PLUSIEURS CRM en même temps ; cette colonne
   mémorise lequel est actuellement affiché, persistée en base (et non en mémoire serveur) car une
   fonction serverless Vercel ne garde aucun état entre deux requêtes. NULL = comportement
   inchangé d'avant cette fonctionnalité (voir crmInitOwner() dans server/index.js : repli sur le
   premier CRM disponible, son propre CRM en priorité s'il est propriétaire). */
{
  const userCols3 = db.prepare('PRAGMA table_info(users)').all().map(c => c.name);
  if (!userCols3.includes('crm_contexte_actif_initiative_id')) {
    db.exec('ALTER TABLE users ADD COLUMN crm_contexte_actif_initiative_id INTEGER');
  }
  /* is_demo (2026-10-09) : existait seulement sur PostgreSQL (server/pg-init.js) alors que ~90 requêtes de server/index.js
     la lisent — en local (SQLite) ces routes (annuaire, compteurs, audience publicitaire…) plantaient « no such column ». */
  if (!userCols3.includes('is_demo')) {
    db.exec('ALTER TABLE users ADD COLUMN is_demo INTEGER DEFAULT 0');
  }
  /* email_visible_annuaire (2026-11-01, demande explicite : "tous les adresses mail doivent être
     masquées... avec un bouton qui permet de les démasquer selon les souhaits du propriétaire") —
     0 = masqué par défaut pour tout compte existant ou nouveau (aucun rattrapage à faire, DEFAULT 0
     couvre les deux cas). 1 = le titulaire a choisi de rendre son e-mail trouvable par recherche
     exacte (voir /api/annuaire/recherche) et affiché. Ne concerne QUE l'e-mail privé du compte —
     distinct du champ contact_email de certaines fiches (ex. campagnes Collectivité), qui est une
     adresse publique saisie volontairement pour cette fiche-là et n'a jamais été masquée. */
  if (!userCols3.includes('email_visible_annuaire')) {
    db.exec('ALTER TABLE users ADD COLUMN email_visible_annuaire INTEGER DEFAULT 0');
  }
}

/* Ancien format local (DAS-XXXX-XXXX-XXXX, Math.random) abandonné au profit de
   sharedGenerateDsId — une seule implémentation, identique en local et en
   production (10 caractères, crypto.randomInt). */
function generateDsId() { return sharedGenerateDsId(); }

/* Génère un DS-ID en vérifiant son unicité en base avant de l'accepter — la
   collision est extrêmement improbable (36^10 combinaisons) mais la spécification
   la demande explicitement, et une nouvelle tentative ne coûte rien. */
function generateDsIdUnique() {
  for (let essai = 0; essai < 5; essai++) {
    const candidat = sharedGenerateDsId();
    const existe = db.prepare('SELECT 1 FROM users WHERE ds_id=?').get(candidat);
    if (!existe) return candidat;
  }
  return sharedGenerateDsId(); // improbable : on cède plutôt que de bloquer un compte
}

// Backfill DS-ID pour les comptes existants sans DS-ID
;(function backfillDsIds() {
  const without = db.prepare('SELECT id FROM users WHERE ds_id IS NULL ORDER BY id').all();
  const set = db.prepare('UPDATE users SET ds_id=? WHERE id=?');
  for (const u of without) {
    try { set.run(generateDsIdUnique(), u.id); } catch(_) {}
  }
})();

/* ═══════════════════════════════════════════════════════════════════
   MODULE "LIAISON DE COMPTES" — cahier des charges 7 étapes (2026-08-05)
   Un compte (ligne `users`, quel que soit son rôle) n'appartient qu'à UN
   SEUL groupe à la fois (contrainte UNIQUE sur comptes_lies_membres.user_id,
   voir étape 3 : "le système ne doit pas créer des liaisons deux à deux").
   La clé de liaison réutilise le DS-ID existant (ds_id, voir plus haut) —
   décision explicite de l'utilisateur, pour ne pas multiplier les identi-
   fiants de sécurité de la plateforme.
   ═══════════════════════════════════════════════════════════════════ */
db.exec(`
  CREATE TABLE IF NOT EXISTS comptes_lies_groupes (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    created_at TEXT DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS comptes_lies_membres (
    id                    INTEGER PRIMARY KEY AUTOINCREMENT,
    groupe_id             INTEGER NOT NULL,
    user_id               INTEGER NOT NULL UNIQUE,
    ajoute_par_user_id    INTEGER,
    date_liaison          TEXT DEFAULT (datetime('now')),
    derniere_utilisation  TEXT,
    FOREIGN KEY(groupe_id) REFERENCES comptes_lies_groupes(id),
    FOREIGN KEY(user_id) REFERENCES users(id)
  );

  /* Journal (étape 6) : création/suppression de liaison, changement de compte actif,
     erreurs de liaison. compte_concerne_id peut différer de user_id (ex. l'auteur de
     l'action retire un AUTRE compte du groupe). */
  CREATE TABLE IF NOT EXISTS comptes_lies_journal (
    id                  INTEGER PRIMARY KEY AUTOINCREMENT,
    groupe_id           INTEGER,
    user_id             INTEGER NOT NULL,
    compte_concerne_id  INTEGER,
    action              TEXT NOT NULL CHECK(action IN ('creation_liaison','suppression_liaison','changement_compte_actif','erreur_liaison')),
    details             TEXT,
    created_at          TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(user_id) REFERENCES users(id)
  );

  /* Réduction automatique « comptes liés » (2026-10-31, server/reduction-comptes-lies.js) : une ligne par
     réduction posée sur un abonnement Premium (statut 'active' tant qu'elle est en vigueur, 'retiree'
     ensuite). Sert d'historique et d'état ; la vérité du coupon reste chez Stripe. Plafond absolu : 20 %. */
  CREATE TABLE IF NOT EXISTS reductions_comptes_lies (
    id                     INTEGER PRIMARY KEY AUTOINCREMENT,
    groupe_id              INTEGER,
    user_id                INTEGER NOT NULL,
    stripe_subscription_id TEXT,
    pct                    REAL NOT NULL CHECK(pct > 0 AND pct <= 20),
    rang                   INTEGER,
    prix_mensuel_plein     REAL,
    coupon_id              TEXT,
    statut                 TEXT NOT NULL DEFAULT 'active' CHECK(statut IN ('active','retiree')),
    motif_retrait          TEXT,
    applique_le            TEXT DEFAULT (datetime('now')),
    retire_le              TEXT,
    FOREIGN KEY(user_id) REFERENCES users(id)
  );
  CREATE INDEX IF NOT EXISTS idx_reductions_cl_user ON reductions_comptes_lies(user_id, statut);
`);

/* ═══════════════════════════════════════════════════════════════════
   MODULE "ADMINISTRATEURS JUNIOR" — sous-comptes délégués (2026-08)
   Identité = ligne users (role='administrateur_junior'), rien de plus sur users
   lui-même. Tout le reste (verrouillage, mot de passe courant en clair pour
   affichage/copie manuelle, permissions, journal) vit dans les 3 tables
   satellites ci-dessous — même schéma que le module "Comptes liés" au-dessus.
   password_plain_courant est volontairement en clair : le principe même de la
   fonctionnalité est que l'administrateur principal doit pouvoir le consulter
   et le copier à tout moment pour le transmettre à la main (décision actée
   avec l'utilisateur). Jamais exposé via publicUser() — n'existe pas sur la
   table users, uniquement lu par les routes /api/admin/administrateurs-junior/*.
   ═══════════════════════════════════════════════════════════════════ */
db.exec(`
  CREATE TABLE IF NOT EXISTS admin_junior_meta (
    user_id                 INTEGER PRIMARY KEY,
    created_by_admin_id     INTEGER NOT NULL,
    sequence_number         INTEGER NOT NULL,
    password_plain_courant  TEXT NOT NULL,
    echecs_connexion        INTEGER NOT NULL DEFAULT 0,
    -- Suspension manuelle (réversible), distincte du verrouillage automatique à 3 échecs
    -- ci-dessus : action explicite de l'administrateur principal, jamais déclenchée seule
    -- par le système.
    suspendu                INTEGER NOT NULL DEFAULT 0,
    -- Photo des catalogue_id accordés à la DERNIÈRE connexion réussie (JSON, tableau de
    -- chaînes). hasAdminPermission() lit CETTE colonne, jamais admin_junior_permissions en
    -- direct — c'est ce qui garantit qu'une révocation ne prend effet qu'à la prochaine
    -- connexion (décision actée), au lieu de couper l'accès en cours de session. Mise à jour
    -- uniquement par actualiserSnapshotPermissions(), appelée à la connexion réussie.
    permissions_snapshot_json TEXT DEFAULT '[]',
    derniere_rotation_at    TEXT DEFAULT (datetime('now')),
    created_at              TEXT DEFAULT (datetime('now')),
    UNIQUE(created_by_admin_id, sequence_number),
    FOREIGN KEY(user_id) REFERENCES users(id),
    FOREIGN KEY(created_by_admin_id) REFERENCES users(id)
  );

  CREATE TABLE IF NOT EXISTS admin_junior_permissions (
    id                  INTEGER PRIMARY KEY AUTOINCREMENT,
    junior_user_id      INTEGER NOT NULL,
    catalogue_id        TEXT NOT NULL,
    module_key          TEXT NOT NULL,
    granted_by_admin_id INTEGER NOT NULL,
    granted_at          TEXT DEFAULT (datetime('now')),
    UNIQUE(junior_user_id, catalogue_id),
    FOREIGN KEY(junior_user_id) REFERENCES users(id),
    FOREIGN KEY(granted_by_admin_id) REFERENCES users(id)
  );
  CREATE INDEX IF NOT EXISTS idx_admin_junior_permissions_junior ON admin_junior_permissions(junior_user_id);

  CREATE TABLE IF NOT EXISTS admin_junior_journal (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    junior_user_id  INTEGER NOT NULL,
    acteur_id       INTEGER,
    acteur_nom      TEXT,
    action          TEXT NOT NULL CHECK(action IN (
                      'permission_accordee','permission_revoquee','action_executee',
                      'identifiants_regeneres_cron','identifiants_regeneres_manuel',
                      'compte_verrouille','connexion_echouee','connexion_reussie',
                      'compte_suspendu','compte_reactive')),
    catalogue_id    TEXT,
    details         TEXT,
    created_at      TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(junior_user_id) REFERENCES users(id)
  );
  CREATE INDEX IF NOT EXISTS idx_admin_junior_journal_junior ON admin_junior_journal(junior_user_id, created_at);

  CREATE TABLE IF NOT EXISTS admin_impersonation_journal (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    admin_id        INTEGER NOT NULL,
    admin_nom       TEXT,
    cible_id        INTEGER NOT NULL,
    cible_nom       TEXT,
    action          TEXT NOT NULL CHECK(action IN ('entree','sortie','requete')),
    methode         TEXT,
    chemin          TEXT,
    details         TEXT,
    created_at      TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(admin_id) REFERENCES users(id),
    FOREIGN KEY(cible_id) REFERENCES users(id)
  );
  CREATE INDEX IF NOT EXISTS idx_admin_imperso_journal_admin ON admin_impersonation_journal(admin_id, created_at);
  CREATE INDEX IF NOT EXISTS idx_admin_imperso_journal_cible ON admin_impersonation_journal(cible_id, created_at);

  /* Demande d'accès admin, soumise au consentement du compte concerné (2026-09-29, demande
     explicite : "pour avoir accès à chaque module d'un utilisateur, on produit une demande,
     il reçoit une notification et accepte la demande pour nous donner la main"). Rien n'est
     ouvert tant que statut n'est pas 'acceptee' — voir la route qui ouvre l'accès, qui
     revérifie systématiquement statut ET expire_at avant de laisser passer quoi que ce soit. */
  CREATE TABLE IF NOT EXISTS admin_acces_demandes (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    admin_id        INTEGER NOT NULL,
    admin_nom       TEXT,
    cible_id        INTEGER NOT NULL,
    cible_nom       TEXT,
    motif           TEXT,
    statut          TEXT NOT NULL DEFAULT 'en_attente' CHECK(statut IN ('en_attente','acceptee','refusee','expiree','revoquee')),
    duree_heures    INTEGER NOT NULL DEFAULT 2,
    created_at      TEXT DEFAULT (datetime('now')),
    repondu_at      TEXT,
    expire_at       TEXT,
    FOREIGN KEY(admin_id) REFERENCES users(id),
    FOREIGN KEY(cible_id) REFERENCES users(id)
  );
  CREATE INDEX IF NOT EXISTS idx_admin_acces_demandes_admin ON admin_acces_demandes(admin_id, statut);
  CREATE INDEX IF NOT EXISTS idx_admin_acces_demandes_cible ON admin_acces_demandes(cible_id, statut);

  /* Relance « remplissez votre profil public » (2026-10-08, demande explicite : bouton rouge
     « Relance » de l'annuaire, réservé à l'administrateur et aux administrateurs juniors
     autorisés). Une ligne = une affiche envoyée à un compte. 'active' tant que la personne ne
     l'a ni terminée (plus rien ne manque) ni fermée (« Plus tard »). */
  CREATE TABLE IF NOT EXISTS relances_profil (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id         INTEGER NOT NULL,
    envoye_par      INTEGER NOT NULL,
    envoye_par_nom  TEXT,
    statut          TEXT NOT NULL DEFAULT 'active' CHECK(statut IN ('active','terminee','fermee')),
    created_at      TEXT DEFAULT (datetime('now')),
    repondu_at      TEXT,
    FOREIGN KEY(user_id) REFERENCES users(id)
  );
  CREATE INDEX IF NOT EXISTS idx_relances_profil_user ON relances_profil(user_id, statut);

  /* Profil public obligatoire (2026-10-09) : état de l'obligation par compte — voir server/profil-obligatoire.js.
     'requis' tant que le seuil (100 % utilisateur, 50 % autres) n'est pas atteint ; 'termine' ensuite ;
     'exempt' pour un ancien compte dont le profil n'était pas vide. */
  CREATE TABLE IF NOT EXISTS profil_obligatoire (
    user_id     INTEGER PRIMARY KEY,
    etat        TEXT NOT NULL DEFAULT 'requis' CHECK(etat IN ('requis','termine','exempt')),
    requis_at   TEXT DEFAULT (datetime('now')),
    termine_at  TEXT,
    abonnement_ouvert_at TEXT,
    FOREIGN KEY(user_id) REFERENCES users(id)
  );

  /* Relance « première publication » (2026-10-09, demande explicite) — une ligne par relance
     envoyée, sans clé étrangère (ne doit jamais bloquer la suppression d'un compte) — sert à
     mesurer les 6 jours réels entre deux relances. Voir server/relance-publication.js. S'arrête
     d'elle-même dès que users.premiere_publication_le est posé. */
  CREATE TABLE IF NOT EXISTS publication_relances (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id     INTEGER NOT NULL,
    created_at  TEXT DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS idx_publication_relances_user ON publication_relances(user_id, created_at);

  /* Relance par e-mail d'un message resté sans lecture depuis 3 jours (2026-11-04, demande explicite :
     « les gens n'ont pas encore le réflexe d'aller sur Diaspo'Actif regarder leurs messages »).
     Une ligne par (personne, conversation) et par envoi : message_id = le plus récent message non lu
     couvert par l'e-mail — verrou « jamais deux fois pour le même message ». statut : 'envoye' | 'ignore'
     (e-mails non essentiels coupés, ou pas d'adresse). Sans clé étrangère : ne bloque jamais une suppression
     de compte. Voir server/relance-messages.js. */
  CREATE TABLE IF NOT EXISTS messages_relances_email (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id         INTEGER NOT NULL,
    conversation_id INTEGER NOT NULL,
    message_id      INTEGER NOT NULL,
    statut          TEXT NOT NULL DEFAULT 'envoye',
    created_at      TEXT DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS idx_msg_relances_email_conv ON messages_relances_email(user_id, conversation_id, message_id);
  CREATE INDEX IF NOT EXISTS idx_msg_relances_email_date ON messages_relances_email(user_id, created_at);

  /* Partage de l'événement "3 mois de Premium offerts" (2026-10-09, demande explicite : "Partager
     cet événement va permettre de gagner 3 points de score de fiabilité. Ça ne se cumule pas.") —
     UNIQUE sur user_id, écrite en INSERT OR IGNORE : le bonus +3 (server/index.js,
     computeTrustScore) ne peut donc jamais être compté deux fois pour le même compte, quel que
     soit le nombre de partages réels. Pas de clé étrangère : ne doit jamais bloquer la
     suppression d'un compte. */
  CREATE TABLE IF NOT EXISTS promo_event_partages (
    user_id     INTEGER PRIMARY KEY,
    created_at  TEXT DEFAULT (datetime('now'))
  );

  /* Alertes d'événements (2026-10-13, demande explicite : la cloche du bouton Événements) — « prévenez-moi dès que paraît un événement
     économique dans ma région ». Un compte peut avoir plusieurs alertes ; chaque critère vide = « peu importe ». zone : monde | pays |
     region | ville, comparée à la localisation du PROFIL du compte (jamais une position GPS). en_ligne : inclure aussi les événements
     en ligne, qui n'ont pas de lieu. */
  /* Messages automatiques de remerciement (2026-10-14, demande explicite) — quand une personne ADHÈRE à une initiative, S'ABONNE à elle
     ou SOUTIENT l'une de ses cagnottes, un message part tout seul dans sa messagerie (uniquement si elle a un compte Diaspo'Actif).
     Un modèle appartient à un compte (owner_user_id : le propriétaire de l'initiative). declencheur : adhesion | abonnement | cagnotte.
     Un seul modèle ACTIF par compte et par déclencheur. est_standard : les trois textes de départ, modifiables et réinitialisables.
     messages_auto_envois : un seul remerciement par personne, par compte et par déclencheur (jamais de renvoi à un renouvellement) ;
     message_id sert à classer la conversation dans l'onglet « Automatiques » tant qu'elle ne contient que ce message. */
  CREATE TABLE IF NOT EXISTS messages_auto_modeles (
    id             INTEGER PRIMARY KEY AUTOINCREMENT,
    owner_user_id  INTEGER NOT NULL,
    declencheur    TEXT NOT NULL,
    nom            TEXT NOT NULL,
    contenu        TEXT NOT NULL,
    actif          INTEGER DEFAULT 1,
    est_standard   INTEGER DEFAULT 0,
    created_at     TEXT DEFAULT (datetime('now')),
    updated_at     TEXT DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS idx_msgauto_modeles_owner ON messages_auto_modeles(owner_user_id, declencheur);
  CREATE TABLE IF NOT EXISTS messages_auto_envois (
    id             INTEGER PRIMARY KEY AUTOINCREMENT,
    owner_user_id  INTEGER NOT NULL,
    user_id        INTEGER NOT NULL,
    declencheur    TEXT NOT NULL,
    modele_id      INTEGER,
    message_id     INTEGER,
    created_at     TEXT DEFAULT (datetime('now')),
    UNIQUE(owner_user_id, user_id, declencheur)
  );

  CREATE TABLE IF NOT EXISTS evenement_alertes (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id     INTEGER NOT NULL,
    domaine     TEXT,
    type_evt    TEXT,
    part        TEXT,
    zone        TEXT DEFAULT 'monde',
    en_ligne    INTEGER DEFAULT 1,
    actif       INTEGER DEFAULT 1,
    created_at  TEXT DEFAULT (datetime('now'))
  );
`);

/* ═══════════════════════════════════════════════════════════════════════════
   REGISTRE DES CONNEXIONS (2026-10-05, demande explicite : voir sur combien d'appareils un compte
   est ouvert, pouvoir en déconnecter un ou tous les autres, détecter une session qui n'est pas la
   sienne). Jusqu'ici la session était un jeton signé « sans état » (cookie auth, 7 jours) : le
   serveur ne gardait aucune trace des appareils connectés, donc ne pouvait ni les compter, ni en
   couper un seul. Chaque connexion ouverte (connexion, inscription, bascule de compte lié…)
   écrit désormais une ligne ici ; son identifiant (id) est embarqué dans le jeton (champ jti) et
   revérifié à chaque requête : une ligne révoquée = session morte immédiatement.
   Dates en texte UTC « AAAA-MM-JJ HH:MM:SS » générées côté JS (comparables telles quelles).
   appareil_id = cookie persistant du navigateur (da_dev) : un même navigateur ne cumule jamais
   plusieurs lignes actives. principal : réservé aux appareils principaux (étape ultérieure). */
db.exec(`
  CREATE TABLE IF NOT EXISTS connexions (
    id             TEXT PRIMARY KEY,
    user_id        INTEGER NOT NULL,
    sid_token      TEXT,
    appareil_id    TEXT,
    type_appareil  TEXT,
    navigateur     TEXT,
    os             TEXT,
    ville          TEXT,
    pays           TEXT,
    ip_masquee     TEXT,
    created_at     TEXT,
    last_seen_at   TEXT,
    expire_at      TEXT,
    principal      INTEGER DEFAULT 0,
    revoque_at     TEXT,
    revoque_motif  TEXT,
    FOREIGN KEY(user_id) REFERENCES users(id)
  );
  CREATE INDEX IF NOT EXISTS idx_connexions_user ON connexions(user_id, revoque_at);
  CREATE INDEX IF NOT EXISTS idx_connexions_appareil ON connexions(appareil_id, revoque_at);
`);

/* Connexion à plusieurs endroits à la fois (2026-10-31, demande explicite) — voir server/multi-connexion.js.
   Une ligne par compte : code secret à 4 chiffres (lisible à dessein, « Rendre visible » dans les paramètres de sécurité :
   il ne permet pas de changer le mot de passe), fin de la dernière confirmation d'une heure, compteur d'essais et verrou. */
db.exec(`
  CREATE TABLE IF NOT EXISTS multi_connexion (
    user_id         INTEGER PRIMARY KEY,
    code            TEXT,
    ok_jusqua       TEXT,
    essais          INTEGER DEFAULT 0,
    verrou_jusqua   TEXT,
    code_cree_at    TEXT,
    code_modifie_at TEXT
  );
`);

/* Messages sécurisés (2026-11-01, demande explicite) — voir server/message-securise.js. Le texte n'est JAMAIS dans « messages » (qui ne porte que
   le marqueur « 🔒 Message sécurisé », type='securise') : il vit chiffré ici, lisible 2 minutes après la saisie du DS-ID du destinataire, puis
   effacé (iv/tag/chiffre mis à NULL, detruit_le renseigné). Le verrou de saisie est par COMPTE, pas par message. */
db.exec(`
  CREATE TABLE IF NOT EXISTS messages_securises (
    message_id      INTEGER PRIMARY KEY,
    conversation_id INTEGER NOT NULL,
    expediteur_id   INTEGER NOT NULL,
    destinataire_id INTEGER NOT NULL,
    iv              TEXT,
    tag             TEXT,
    chiffre         TEXT,
    cree_le         TEXT NOT NULL,
    ouvert_le       TEXT,
    expire_le       TEXT,
    detruit_le      TEXT,
    detruit_motif   TEXT
  );
  CREATE INDEX IF NOT EXISTS idx_msg_securises_dest ON messages_securises(destinataire_id, detruit_le);
  CREATE TABLE IF NOT EXISTS messages_securises_verrous (
    user_id         INTEGER PRIMARY KEY,
    essais          INTEGER DEFAULT 0,
    verrou_jusqua   TEXT
  );
`);

/* ═══════════════════════════════════════════════════════════════════════════
   ACCRÉDITATIONS SIMPLIFIÉES (2026-11-02, demande explicite) — voir server/accreditation-simple.js.
   demandes : téléphone, e-mail, motif laissés par le membre. attributions : une ligne par (compte, accréditation), le code
   d'activation n'y est conservé que haché et disparaît à l'activation.
   statut attribution : code_envoye | active | suspendue | revoquee ; statut demande : en_attente | traitee | refusee. */
db.exec(`
  CREATE TABLE IF NOT EXISTS accred_simple_demandes (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id      INTEGER NOT NULL,
    type         TEXT NOT NULL,
    telephone    TEXT,
    email        TEXT,
    motif        TEXT,
    statut       TEXT NOT NULL DEFAULT 'en_attente',
    motif_refus  TEXT,
    created_at   TEXT,
    traitee_at   TEXT,
    traitee_par  INTEGER
  );
  CREATE INDEX IF NOT EXISTS idx_accred_simple_dem ON accred_simple_demandes(user_id, type, statut);
  CREATE TABLE IF NOT EXISTS accred_simple_attributions (
    id             INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id        INTEGER NOT NULL,
    type           TEXT NOT NULL,
    statut         TEXT NOT NULL DEFAULT 'code_envoye',
    code_hash      TEXT,
    code_expire_le TEXT,
    essais         INTEGER DEFAULT 0,
    verrou_jusqua  TEXT,
    attribue_par   INTEGER,
    attribue_le    TEXT,
    active_le      TEXT,
    motif          TEXT,
    maj_le         TEXT,
    UNIQUE(user_id, type)
  );
`);

/* ═══════════════════════════════════════════════════════════════════════════
   CONFIRMATION D'UN NOUVEL APPAREIL (2026-10-05, étape 2 du chantier sécurité des connexions).
   Quand le bon mot de passe est saisi depuis un appareil inconnu alors que le compte est déjà ouvert
   (activité < 24 h) sur un autre, aucune session n'est ouverte : un « défi » est créé ici et la
   personne doit prouver qu'elle est bien le titulaire — Code de Sécurité (DS-ID) du compte ou d'un
   compte lié, ou à défaut un code à 6 chiffres envoyé par e-mail. 5 essais par défi. Le défi
   en attente est aussi présenté sur l'appareil déjà connecté (« Ce n'est pas vous ? Bloquer »).
   statut : en_attente | confirmee | refusee (bloquée par le titulaire) | bloquee (trop d'essais).
   appareils_reconnus : un appareil confirmé n'est plus requestionné pendant 30 jours. */
db.exec(`
  CREATE TABLE IF NOT EXISTS confirmations_appareil (
    id                 TEXT PRIMARY KEY,
    user_id            INTEGER NOT NULL,
    appareil_id        TEXT NOT NULL,
    type_appareil      TEXT,
    navigateur         TEXT,
    os                 TEXT,
    ville              TEXT,
    pays               TEXT,
    ip_masquee         TEXT,
    statut             TEXT NOT NULL DEFAULT 'en_attente',
    essais             INTEGER DEFAULT 0,
    code_email_hash    TEXT,
    code_email_expire  TEXT,
    envois_email       INTEGER DEFAULT 0,
    created_at         TEXT,
    expire_at          TEXT,
    resolu_at          TEXT,
    FOREIGN KEY(user_id) REFERENCES users(id)
  );
  CREATE INDEX IF NOT EXISTS idx_confirmations_appareil_user ON confirmations_appareil(user_id, statut);

  CREATE TABLE IF NOT EXISTS appareils_reconnus (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id      INTEGER NOT NULL,
    appareil_id  TEXT NOT NULL,
    via          TEXT,
    confirme_at  TEXT,
    expire_at    TEXT,
    FOREIGN KEY(user_id) REFERENCES users(id)
  );
  CREATE INDEX IF NOT EXISTS idx_appareils_reconnus ON appareils_reconnus(user_id, appareil_id);
`);

/* ═══════════════════════════════════════════════════════════════════════════
   APPAREILS PRINCIPAUX (2026-10-05, étape 3 du chantier sécurité des connexions).
   Au plus 2 par compte : un « mobile » (téléphone ou tablette) et un « ordinateur ». Un appareil
   principal reste connecté 30 jours (renouvelés à chaque utilisation) ; tout autre appareil est
   déconnecté de force 3 jours après sa connexion. La désignation est attachée au NAVIGATEUR
   (appareil_id, cookie da_dev), pas à une session : se déconnecter puis se reconnecter sur le même
   appareil le garde principal. Une désignation inutilisée depuis 90 jours libère la place.
   Changer d'appareil principal exige le DS-ID. */
db.exec(`
  CREATE TABLE IF NOT EXISTS appareils_principaux (
    id                  INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id             INTEGER NOT NULL,
    appareil_id         TEXT NOT NULL,
    categorie           TEXT NOT NULL,
    designe_at          TEXT,
    derniere_activite   TEXT,
    FOREIGN KEY(user_id) REFERENCES users(id)
  );
  CREATE INDEX IF NOT EXISTS idx_appareils_principaux ON appareils_principaux(user_id, categorie);
`);

/* ═══════════════════════════════════════════════════════════════════════════
   CHANGEMENTS DE NOM (2026-10-08, demande explicite : corriger son prénom/nom, mais avec une confirmation
   pour qu'on ne puisse pas modifier l'identité d'autrui). Chaque changement (mot de passe exigé) est
   journalisé ici : historique pour le titulaire et plafond de 2 changements par période de 30 jours. */
db.exec(`
  CREATE TABLE IF NOT EXISTS profil_nom_historique (
    id               INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id          INTEGER NOT NULL,
    ancien_prenom    TEXT,
    ancien_nom       TEXT,
    nouveau_prenom   TEXT,
    nouveau_nom      TEXT,
    ip_masquee       TEXT,
    created_at       TEXT,
    FOREIGN KEY(user_id) REFERENCES users(id)
  );
  CREATE INDEX IF NOT EXISTS idx_profil_nom_historique ON profil_nom_historique(user_id, created_at);
`);

/* =====================================================================
   MODULE "PARTENARIAT" (2026-08-14) — Incrément 1 : fondations du rôle
   "partenaire" (cahier des charges : soumission de projets à Diaspo'Actif
   + orientation vers des partenaires externes créés exclusivement par
   invitation à usage unique). Nommage "Partenariat" choisi délibérément
   pour ne jamais être confondu avec le module "Partenaires Officiels"
   déjà existant (partenaires_officiels/partenaires-admin) — celui-ci est
   un badge attribué à un compte déjà existant, pas un rôle de compte.
   ===================================================================== */
db.exec(`
  CREATE TABLE IF NOT EXISTS partenariat_comptes (
    id                  INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id             INTEGER NOT NULL UNIQUE,
    nom_organisation    TEXT,
    logo_url            TEXT,
    personne_responsable TEXT,
    email_contact       TEXT,
    telephone_contact   TEXT,
    description         TEXT,
    secteurs            TEXT DEFAULT '[]',
    statut              TEXT NOT NULL DEFAULT 'active' CHECK(statut IN ('active','suspendue','supprimee')),
    origine             TEXT DEFAULT 'Invitation Diaspo''Actif',
    invitation_id       INTEGER,
    admin_notes         TEXT,   -- STRICTEMENT privé : jamais renvoyé au partenaire (voir GET /api/partenariat/moi, sélection explicite de colonnes)
    created_at          TEXT DEFAULT (datetime('now')),
    updated_at          TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(user_id) REFERENCES users(id)
  );

  /* Incrément 2 — invitation à usage unique (cahier des charges Partie 3 + Partie 6
     règles 1-4). Seul le hash SHA-256 du token est stocké — jamais le token en clair
     (voir server/partenariat.js pour la génération/vérification). Statut "🟠 Expire
     bientôt" n'est jamais stocké : calculé à la lecture selon un seuil configurable. */
  CREATE TABLE IF NOT EXISTS partenariat_invitations (
    id                  INTEGER PRIMARY KEY AUTOINCREMENT,
    token_hash          TEXT NOT NULL UNIQUE,
    cree_par            INTEGER NOT NULL,
    statut              TEXT NOT NULL DEFAULT 'disponible' CHECK(statut IN ('disponible','utilisee','expiree','annulee')),
    duree_validite_jours INTEGER NOT NULL DEFAULT 7,
    expire_at           TEXT NOT NULL,
    utilisee_par_user_id INTEGER,
    utilisee_at         TEXT,
    note_admin          TEXT,
    created_at          TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(cree_par) REFERENCES users(id),
    FOREIGN KEY(utilisee_par_user_id) REFERENCES users(id)
  );

  /* Incrément 3 — historique des périodes de partenariat (cahier des charges Partie 4.3-4.5
     + Partie 6 règle 10 : "les dates de partenariat doivent être historisées"). Modèle exact
     de account_credentials (transfert de gestionnaire) : jamais d'UPDATE des dates d'une
     ligne existante, toujours une nouvelle ligne (version+1) au renouvellement — l'ancienne
     passe 'remplacee'. Le statut affiché (🟢 actif/🟠 échéance proche/🔴 expiré) est calculé
     à la lecture depuis la ligne 'active' courante, jamais stocké. */
  CREATE TABLE IF NOT EXISTS partenariat_periodes (
    id                  INTEGER PRIMARY KEY AUTOINCREMENT,
    partenaire_user_id  INTEGER NOT NULL,
    version             INTEGER NOT NULL,
    date_debut          TEXT NOT NULL,
    date_fin            TEXT,
    statut              TEXT NOT NULL DEFAULT 'active' CHECK(statut IN ('active','remplacee','revoquee')),
    cree_par            INTEGER,
    created_at          TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(partenaire_user_id) REFERENCES users(id),
    FOREIGN KEY(cree_par) REFERENCES users(id)
  );
  CREATE INDEX IF NOT EXISTS idx_partenariat_periodes_partenaire ON partenariat_periodes(partenaire_user_id, statut);

  /* Anti-doublon des alertes d'échéance (90/60/30/7 jours avant expiration, seuils
     configurables) — une ligne = une alerte déjà envoyée pour cette période et ce délai,
     pour que le cron quotidien ne relance jamais deux fois la même notification. */
  CREATE TABLE IF NOT EXISTS partenariat_notifications_echeance (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    periode_id  INTEGER NOT NULL,
    delai_jours INTEGER NOT NULL,
    envoye_at   TEXT DEFAULT (datetime('now')),
    UNIQUE(periode_id, delai_jours),
    FOREIGN KEY(periode_id) REFERENCES partenariat_periodes(id)
  );

  /* Lien entre un dossier "soumission à Diaspo'Actif" (projets.type='soumission_da') et un
     partenaire vers lequel Diaspo'Actif l'a orienté — infrastructure partagée entre l'orientation
     décidée par l'admin (incrément 5) et l'espace de consultation/évaluation du partenaire
     (incrément 6). statut_relation reprend les 9 statuts de suivi du cahier des charges Partie 2.5. */
  CREATE TABLE IF NOT EXISTS projets_orientations_partenaires (
    id                          INTEGER PRIMARY KEY AUTOINCREMENT,
    projet_id                  INTEGER NOT NULL,
    partenaire_user_id         INTEGER NOT NULL,
    oriente_par                INTEGER,
    statut_relation            TEXT NOT NULL DEFAULT 'transmis' CHECK(statut_relation IN
      ('transmis','consulte','favorable','defavorable','demande_infos','mise_en_relation','collaboration_active','abouti','sans_suite')),
    date_premiere_consultation TEXT,
    derniere_activite_le       TEXT,
    resultat                   TEXT,
    created_at                 TEXT DEFAULT (datetime('now')),
    updated_at                 TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(projet_id) REFERENCES projets(id),
    FOREIGN KEY(partenaire_user_id) REFERENCES users(id),
    FOREIGN KEY(oriente_par) REFERENCES users(id)
  );
  CREATE INDEX IF NOT EXISTS idx_projets_orient_partenaire ON projets_orientations_partenaires(partenaire_user_id, statut_relation);
  CREATE INDEX IF NOT EXISTS idx_projets_orient_projet ON projets_orientations_partenaires(projet_id);

  /* Évaluation d'un dossier orienté par le partenaire qui le reçoit (incrément 6, cahier des
     charges Partie 2 : section "évaluation partenaire"). */
  CREATE TABLE IF NOT EXISTS partenariat_evaluations (
    id                  INTEGER PRIMARY KEY AUTOINCREMENT,
    orientation_id      INTEGER NOT NULL,
    partenaire_user_id  INTEGER NOT NULL,
    avis                TEXT NOT NULL CHECK(avis IN ('favorable','defavorable','a_approfondir','demande_infos')),
    commentaires        TEXT,
    observations        TEXT,
    recommandations     TEXT,
    note                INTEGER,
    besoins_identifies  TEXT DEFAULT '[]',
    created_at          TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(orientation_id) REFERENCES projets_orientations_partenaires(id),
    FOREIGN KEY(partenaire_user_id) REFERENCES users(id)
  );
  CREATE INDEX IF NOT EXISTS idx_partenariat_evaluations_orientation ON partenariat_evaluations(orientation_id);

  /* Retour d'analyse de Diaspo'Actif sur un dossier soumis (incrément 5, cahier des charges
     Partie 1 : section "Retour de Diaspo'Actif"). Une ligne par retour envoyé — l'historique
     complet reste visible au porteur, jamais écrasé. */
  CREATE TABLE IF NOT EXISTS projets_retours_da (
    id                       INTEGER PRIMARY KEY AUTOINCREMENT,
    projet_id                INTEGER NOT NULL,
    redige_par                INTEGER,
    avis_general               TEXT,
    observations               TEXT,
    points_forts                TEXT,
    points_faibles               TEXT,
    recommandations              TEXT,
    infos_manquantes             TEXT,
    modifications_demandees      TEXT,
    niveau_maturite              TEXT,
    avis_faisabilite             TEXT,
    commentaires                 TEXT,
    created_at                   TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(projet_id) REFERENCES projets(id),
    FOREIGN KEY(redige_par) REFERENCES users(id)
  );
  CREATE INDEX IF NOT EXISTS idx_projets_retours_da_projet ON projets_retours_da(projet_id);

  /* Demande d'informations complémentaires (incrément 5) — le porteur répond via
     PUT /api/projets/demandes-infos/:id/reponse ; les documents joints à la réponse passent
     par projets_documents (categorie='reponse_infos_complementaires'). */
  CREATE TABLE IF NOT EXISTS projets_demandes_infos (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    projet_id     INTEGER NOT NULL,
    demande_par   INTEGER,
    demande_texte TEXT NOT NULL,
    statut        TEXT NOT NULL DEFAULT 'en_attente' CHECK(statut IN ('en_attente','repondu')),
    reponse_texte TEXT,
    repondu_le    TEXT,
    created_at    TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(projet_id) REFERENCES projets(id),
    FOREIGN KEY(demande_par) REFERENCES users(id)
  );
  CREATE INDEX IF NOT EXISTS idx_projets_demandes_infos_projet ON projets_demandes_infos(projet_id);

  /* Historique/audit d'une orientation partenaire (incrément 5) — journalise chaque événement
     (orientation créée, consultation, évaluation, changement de statut_relation) pour que
     Diaspo'Actif puisse reconstituer le fil complet d'une mise en relation. */
  CREATE TABLE IF NOT EXISTS projets_orientations_historique (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    orientation_id  INTEGER NOT NULL,
    evenement       TEXT NOT NULL,
    details         TEXT,
    acteur_id       INTEGER,
    created_at      TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(orientation_id) REFERENCES projets_orientations_partenaires(id),
    FOREIGN KEY(acteur_id) REFERENCES users(id)
  );
  CREATE INDEX IF NOT EXISTS idx_projets_orient_historique ON projets_orientations_historique(orientation_id);
`);

/* =====================================================================
   MODULE OBSERVATIONS — Tables de suivi
   ===================================================================== */
db.exec(`
  CREATE TABLE IF NOT EXISTS profil_visites (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    profil_user_id INTEGER NOT NULL,
    visiteur_id INTEGER,
    visiteur_pays TEXT,
    visiteur_ville TEXT,
    visiteur_role TEXT,
    visiteur_secteur TEXT,
    created_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(profil_user_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY(visiteur_id) REFERENCES users(id) ON DELETE SET NULL
  );

  /* ===== ANALYTICS MAISON — compteur de pages vues (2026-09-17, demande explicite) =====
     Sans dépendance externe (pas de Google Analytics/Plausible/Umami) : la plateforme
     affirme déjà en politique de confidentialité n'utiliser "aucun cookie tiers de traçage" —
     ceci reste cohérent avec cette position : premier acteur, sans cookie, IP jamais stockée
     en clair (voir visiteur_hash, calculé côté serveur dans la route POST /api/analytics/vue,
     hachage salé qui change chaque jour — impossible de reconstituer l'IP, et impossible de
     suivre un même visiteur au-delà d'une journée). Sert uniquement à estimer les pages vues
     et un ordre de grandeur de visiteurs distincts par jour, pas à profiler qui que ce soit. */
  CREATE TABLE IF NOT EXISTS page_vues (
    id             INTEGER PRIMARY KEY AUTOINCREMENT,
    page           TEXT NOT NULL,
    visiteur_hash  TEXT NOT NULL,
    referrer       TEXT,
    created_at     TEXT DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS idx_page_vues_page ON page_vues(page, created_at);
  CREATE INDEX IF NOT EXISTS idx_page_vues_date ON page_vues(created_at);
  CREATE INDEX IF NOT EXISTS idx_page_vues_visiteur ON page_vues(visiteur_hash, created_at);

  /* Abandons de création de compte (2026-12-14) : une ligne par tentative d'inscription, identifiée
     par un identifiant tiré au hasard côté navigateur (assets/inscription-suivi.js). On ne garde
     que le type de compte choisi et le plus haut pourcentage de champs obligatoires remplis.
     Aucun contenu de champ, aucun e-mail, aucune IP. */
  CREATE TABLE IF NOT EXISTS inscription_progres (
    sid         TEXT PRIMARY KEY,
    role        TEXT,
    pct         INTEGER DEFAULT 0,
    termine     INTEGER DEFAULT 0,
    created_at  TEXT DEFAULT (datetime('now')),
    updated_at  TEXT DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS idx_insc_progres_date ON inscription_progres(created_at);

  CREATE TABLE IF NOT EXISTS audit_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    admin_id INTEGER NOT NULL,
    action TEXT NOT NULL,
    cible_type TEXT,
    cible_id INTEGER,
    detail TEXT,
    ip TEXT,
    user_agent TEXT,
    created_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(admin_id) REFERENCES users(id)
  );
`);

/* =====================================================================
   NOUVEAUX MODULES v2 — Messagerie enrichie, Profil, Formations, OZ
   ===================================================================== */
db.exec(`
  /* ── Réactions aux messages ── */
  CREATE TABLE IF NOT EXISTS message_reactions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    message_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    emoji TEXT NOT NULL DEFAULT '👍',
    created_at TEXT DEFAULT (datetime('now')),
    UNIQUE(message_id, user_id, emoji),
    FOREIGN KEY(message_id) REFERENCES messages(id) ON DELETE CASCADE,
    FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  /* ── Messages favoris ── */
  CREATE TABLE IF NOT EXISTS message_favorites (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    message_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    created_at TEXT DEFAULT (datetime('now')),
    UNIQUE(message_id, user_id),
    FOREIGN KEY(message_id) REFERENCES messages(id) ON DELETE CASCADE,
    FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  /* ── Messages épinglés ── */
  CREATE TABLE IF NOT EXISTS message_epingles (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    conversation_id INTEGER NOT NULL,
    message_id INTEGER NOT NULL,
    epingle_par INTEGER NOT NULL,
    created_at TEXT DEFAULT (datetime('now')),
    UNIQUE(conversation_id, message_id),
    FOREIGN KEY(conversation_id) REFERENCES conversations(id) ON DELETE CASCADE,
    FOREIGN KEY(message_id) REFERENCES messages(id) ON DELETE CASCADE
  );

  /* ── Membres groupes ── */
  CREATE TABLE IF NOT EXISTS conversation_members (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    conversation_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    role TEXT DEFAULT 'membre' CHECK(role IN ('admin','membre')),
    joined_at TEXT DEFAULT (datetime('now')),
    left_at TEXT,
    UNIQUE(conversation_id, user_id),
    FOREIGN KEY(conversation_id) REFERENCES conversations(id) ON DELETE CASCADE,
    FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  /* ── Portfolio utilisateur ── */
  CREATE TABLE IF NOT EXISTS user_portfolio (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    titre TEXT NOT NULL,
    description TEXT,
    images_json TEXT DEFAULT '[]',
    fichiers_json TEXT DEFAULT '[]',
    annee INTEGER,
    lien TEXT,
    partenaires TEXT,
    resultats TEXT,
    type TEXT DEFAULT 'projet' CHECK(type IN ('projet','publication','realisation','autre')),
    ordre INTEGER DEFAULT 0,
    created_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  /* ── Langues utilisateur ── */
  CREATE TABLE IF NOT EXISTS user_langues (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    langue TEXT NOT NULL,
    niveau TEXT DEFAULT 'intermediaire' CHECK(niveau IN ('debutant','intermediaire','avance','bilingue','maternelle')),
    is_maternelle INTEGER DEFAULT 0,
    certification TEXT,
    created_at TEXT DEFAULT (datetime('now')),
    UNIQUE(user_id, langue),
    FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  /* ── Recommandations entre utilisateurs ── */
  CREATE TABLE IF NOT EXISTS user_recommendations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    from_user_id INTEGER NOT NULL,
    to_user_id INTEGER NOT NULL,
    texte TEXT NOT NULL,
    relation TEXT,
    note INTEGER DEFAULT 5 CHECK(note BETWEEN 1 AND 5),
    statut TEXT DEFAULT 'en_attente' CHECK(statut IN ('en_attente','approuve','masque','refuse')),
    created_at TEXT DEFAULT (datetime('now')),
    UNIQUE(from_user_id, to_user_id),
    FOREIGN KEY(from_user_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY(to_user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  /* ── Suivi formations utilisateur ── */
  CREATE TABLE IF NOT EXISTS user_formations_suivi (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    formation_id INTEGER,
    titre TEXT NOT NULL,
    organisme TEXT,
    statut TEXT DEFAULT 'en_cours' CHECK(statut IN ('en_cours','termine','abandonne','certifie')),
    progression INTEGER DEFAULT 0 CHECK(progression BETWEEN 0 AND 100),
    date_debut TEXT DEFAULT (date('now')),
    date_fin TEXT,
    notes TEXT,
    created_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY(formation_id) REFERENCES formations(id) ON DELETE SET NULL
  );

  /* ── Certifications numériques utilisateur ── */
  CREATE TABLE IF NOT EXISTS user_certifications_obtenues (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    titre TEXT NOT NULL,
    organisme TEXT,
    formation_id INTEGER,
    date_obtention TEXT DEFAULT (date('now')),
    date_expiration TEXT,
    code_verification TEXT UNIQUE,
    qr_data TEXT,
    partage_public INTEGER DEFAULT 1,
    created_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY(formation_id) REFERENCES formations(id) ON DELETE SET NULL
  );

  /* ── Conversations OZ (historique chat IA) ── */
  CREATE TABLE IF NOT EXISTS oz_conversations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    messages_json TEXT DEFAULT '[]',
    created_at TEXT DEFAULT (datetime('now')),
    updated_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
  );
`);

/* ── Migrations douces v2 ── */
{
  const msgCols = db.prepare('PRAGMA table_info(messages)').all().map(c=>c.name);
  if (!msgCols.includes('parent_message_id')) db.exec('ALTER TABLE messages ADD COLUMN parent_message_id INTEGER REFERENCES messages(id) ON DELETE SET NULL');
  if (!msgCols.includes('est_epingle')) db.exec('ALTER TABLE messages ADD COLUMN est_epingle INTEGER DEFAULT 0');

  const convCols = db.prepare('PRAGMA table_info(conversations)').all().map(c=>c.name);
  if (!convCols.includes('type')) db.exec("ALTER TABLE conversations ADD COLUMN type TEXT DEFAULT 'prive' CHECK(type IN ('prive','groupe'))");
  if (!convCols.includes('nom')) db.exec('ALTER TABLE conversations ADD COLUMN nom TEXT');
  if (!convCols.includes('avatar')) db.exec('ALTER TABLE conversations ADD COLUMN avatar TEXT');
  if (!convCols.includes('created_by')) db.exec('ALTER TABLE conversations ADD COLUMN created_by INTEGER REFERENCES users(id)');

  const userCols2 = db.prepare('PRAGMA table_info(users)').all().map(c=>c.name);
  if (!userCols2.includes('reseaux_sociaux')) db.exec("ALTER TABLE users ADD COLUMN reseaux_sociaux TEXT DEFAULT '{}'");
  if (!userCols2.includes('disponibilites')) db.exec("ALTER TABLE users ADD COLUMN disponibilites TEXT DEFAULT '{}'");
  if (!userCols2.includes('reset_token')) db.exec("ALTER TABLE users ADD COLUMN reset_token TEXT");
  if (!userCols2.includes('reset_expires')) db.exec("ALTER TABLE users ADD COLUMN reset_expires INTEGER");
  if (!userCols2.includes('email_verifie')) db.exec("ALTER TABLE users ADD COLUMN email_verifie INTEGER DEFAULT 0");
  if (!userCols2.includes('email_verif_token')) db.exec("ALTER TABLE users ADD COLUMN email_verif_token TEXT");
  if (!userCols2.includes('email_verif_expires')) db.exec("ALTER TABLE users ADD COLUMN email_verif_expires INTEGER");
  // Comptes démo (adresses fictives) : considérés comme déjà vérifiés
  try { db.exec("UPDATE users SET email_verifie=1 WHERE email LIKE '%@diaspoactif.demo' OR email LIKE '%@demo.fr' OR email LIKE '%@admin.fr'"); } catch(_) {}

  // ── Vitrine commerciale (comptes Initiative) ──
  const initCols2 = db.prepare('PRAGMA table_info(initiatives)').all().map(c=>c.name);
  if (!initCols2.includes('vitrine_active')) db.exec("ALTER TABLE initiatives ADD COLUMN vitrine_active INTEGER DEFAULT 0");
  if (!initCols2.includes('vitrine_banniere_url')) db.exec("ALTER TABLE initiatives ADD COLUMN vitrine_banniere_url TEXT");
  if (!initCols2.includes('vitrine_horaires')) db.exec("ALTER TABLE initiatives ADD COLUMN vitrine_horaires TEXT");
  if (!initCols2.includes('vitrine_services')) db.exec("ALTER TABLE initiatives ADD COLUMN vitrine_services TEXT");

  /* Identité "boutique" distincte du compte (2026-09-29, demande explicite, capture à
     l'appui) : nom et descriptif courts propres à la carte boutique, pour permettre à un
     porteur de nommer/décrire sa boutique différemment de son initiative — jamais utilisés
     ailleurs (l'initiative garde son propre nom/description partout hors de la carte). */
  if (!initCols2.includes('boutique_nom')) db.exec("ALTER TABLE initiatives ADD COLUMN boutique_nom TEXT");
  if (!initCols2.includes('boutique_description')) db.exec("ALTER TABLE initiatives ADD COLUMN boutique_description TEXT");

  // ── Vitrine v2 : statuts d'indisponibilité + messagerie contextuelle ──
  const prodCols = db.prepare('PRAGMA table_info(produits_vitrine)').all().map(c=>c.name);
  if (prodCols.length) {
    if (!prodCols.includes('statut')) db.exec("ALTER TABLE produits_vitrine ADD COLUMN statut TEXT DEFAULT 'disponible'");
    if (!prodCols.includes('date_retour')) db.exec("ALTER TABLE produits_vitrine ADD COLUMN date_retour TEXT");
    if (!prodCols.includes('reference')) db.exec("ALTER TABLE produits_vitrine ADD COLUMN reference TEXT");
    /* Produit vedette (2026-09-29, demande explicite) : jusqu'à 3 produits mis en avant par
       boutique, sélectionnés via une étoile en gestion de boutique — voir la carte publique
       (renderVitrineCard, assets/app.js) et renderVitrineCols() (profil-app.html) qui la
       lisent déjà toutes deux (cette dernière avant même que la colonne existe). */
    if (!prodCols.includes('mis_en_avant')) db.exec("ALTER TABLE produits_vitrine ADD COLUMN mis_en_avant INTEGER DEFAULT 0");
  }
  const msgCols3 = db.prepare('PRAGMA table_info(messages)').all().map(c=>c.name);
  if (!msgCols3.includes('produit_id')) db.exec("ALTER TABLE messages ADD COLUMN produit_id INTEGER");
  if (!msgCols3.includes('edited')) db.exec("ALTER TABLE messages ADD COLUMN edited INTEGER DEFAULT 0");
  if (!msgCols3.includes('edited_at')) db.exec("ALTER TABLE messages ADD COLUMN edited_at TEXT");
  if (!msgCols3.includes('deleted')) db.exec("ALTER TABLE messages ADD COLUMN deleted INTEGER DEFAULT 0");
  if (!msgCols3.includes('deleted_at')) db.exec("ALTER TABLE messages ADD COLUMN deleted_at TEXT");
  const convCols3 = db.prepare('PRAGMA table_info(conversations)').all().map(c=>c.name);
  if (!convCols3.includes('contexte')) db.exec("ALTER TABLE conversations ADD COLUMN contexte TEXT");

  // ── Vitrine v3 : publications promotionnelles ──
  const initCols3 = db.prepare('PRAGMA table_info(initiatives)').all().map(c=>c.name);
  if (!initCols3.includes('vitrine_pub_onglet')) db.exec("ALTER TABLE initiatives ADD COLUMN vitrine_pub_onglet TEXT DEFAULT 'À la une'");
  const cmdCols = db.prepare('PRAGMA table_info(commandes_vitrine)').all().map(c=>c.name);
  if (cmdCols.length && !cmdCols.includes('publication_id')) db.exec("ALTER TABLE commandes_vitrine ADD COLUMN publication_id INTEGER");
  const pubCols = db.prepare('PRAGMA table_info(vitrine_publications)').all().map(c=>c.name);
  if (pubCols.length && !pubCols.includes('media_bg')) db.exec("ALTER TABLE vitrine_publications ADD COLUMN media_bg TEXT");

  // ── Refonte visuelle profil/vitrine : thème couleur de la boutique ──
  const initCols4 = db.prepare('PRAGMA table_info(initiatives)').all().map(c=>c.name);
  if (!initCols4.includes('vitrine_theme')) db.exec("ALTER TABLE initiatives ADD COLUMN vitrine_theme TEXT DEFAULT 'bordeaux'");
  if (!initCols4.includes('reseau_visibilite')) db.exec("ALTER TABLE initiatives ADD COLUMN reseau_visibilite TEXT DEFAULT 'prive'");

  // ── Rubriques Vitrine complémentaires : téléchargements, partenaires, objectif, offre flash ──
  const initCols5 = db.prepare('PRAGMA table_info(initiatives)').all().map(c=>c.name);
  if (!initCols5.includes('vitrine_documents_json'))    db.exec("ALTER TABLE initiatives ADD COLUMN vitrine_documents_json TEXT");
  if (!initCols5.includes('vitrine_partenaires_json'))  db.exec("ALTER TABLE initiatives ADD COLUMN vitrine_partenaires_json TEXT");
  if (!initCols5.includes('vitrine_objectif_cible'))    db.exec("ALTER TABLE initiatives ADD COLUMN vitrine_objectif_cible INTEGER");
  if (!initCols5.includes('vitrine_objectif_libelle'))  db.exec("ALTER TABLE initiatives ADD COLUMN vitrine_objectif_libelle TEXT");
  if (!initCols5.includes('vitrine_offre_flash_titre')) db.exec("ALTER TABLE initiatives ADD COLUMN vitrine_offre_flash_titre TEXT");
  if (!initCols5.includes('vitrine_offre_flash_fin'))   db.exec("ALTER TABLE initiatives ADD COLUMN vitrine_offre_flash_fin TEXT");
  if (!initCols5.includes('vitrine_pourquoi_choisir'))  db.exec("ALTER TABLE initiatives ADD COLUMN vitrine_pourquoi_choisir TEXT");

  // ── Promotions produit (prix barré) ──
  const prodCols2 = db.prepare('PRAGMA table_info(produits_vitrine)').all().map(c=>c.name);
  if (prodCols2.length && !prodCols2.includes('prix_promo')) db.exec("ALTER TABLE produits_vitrine ADD COLUMN prix_promo REAL");

  // ── Vitrine "fiche professionnelle complète" : avis étendus, coordonnées, services par catégories, RDV ──
  const avisCols = db.prepare('PRAGMA table_info(vitrine_avis)').all().map(c=>c.name);
  if (avisCols.length) {
    if (!avisCols.includes('titre'))          db.exec("ALTER TABLE vitrine_avis ADD COLUMN titre TEXT");
    if (!avisCols.includes('reponse_texte'))  db.exec("ALTER TABLE vitrine_avis ADD COLUMN reponse_texte TEXT");
    if (!avisCols.includes('reponse_date'))   db.exec("ALTER TABLE vitrine_avis ADD COLUMN reponse_date TEXT");
  }
  /* Rencontres Diaspo Actif : la colonne a ete ajoutee APRES la premiere creation de la
     table. CREATE TABLE IF NOT EXISTS ne modifie jamais une table existante — sans cet
     ALTER, la date de reouverture n existerait que sur les bases creees de zero. */
  const rdvCols = db.prepare('PRAGMA table_info(rencontres_diaspoactif)').all().map(c=>c.name);
  if (rdvCols.length && !rdvCols.includes('date_reouverture')) db.exec("ALTER TABLE rencontres_diaspoactif ADD COLUMN date_reouverture TEXT");
  if (rdvCols.length && !rdvCols.includes('pieces_json'))      db.exec("ALTER TABLE rencontres_diaspoactif ADD COLUMN pieces_json TEXT DEFAULT '[]'");

  const initCols6 = db.prepare('PRAGMA table_info(initiatives)').all().map(c=>c.name);
  if (!initCols6.includes('vitrine_services_categories_json')) db.exec("ALTER TABLE initiatives ADD COLUMN vitrine_services_categories_json TEXT");
  if (!initCols6.includes('vitrine_ville'))            db.exec("ALTER TABLE initiatives ADD COLUMN vitrine_ville TEXT");
  if (!initCols6.includes('vitrine_region'))           db.exec("ALTER TABLE initiatives ADD COLUMN vitrine_region TEXT");
  if (!initCols6.includes('vitrine_pays'))             db.exec("ALTER TABLE initiatives ADD COLUMN vitrine_pays TEXT");
  if (!initCols6.includes('vitrine_whatsapp'))         db.exec("ALTER TABLE initiatives ADD COLUMN vitrine_whatsapp TEXT");
  if (!initCols6.includes('vitrine_tel_pro'))          db.exec("ALTER TABLE initiatives ADD COLUMN vitrine_tel_pro TEXT");
  /* Visibilite du numero de vitrine — MASQUE par defaut (0). Renseigner un numero ne vaut
     pas consentement a le publier : le proprietaire doit le decider explicitement. */
  if (!initCols6.includes('vitrine_tel_visible'))      db.exec("ALTER TABLE initiatives ADD COLUMN vitrine_tel_visible INTEGER DEFAULT 0");
  if (!initCols6.includes('vitrine_email_pro'))        db.exec("ALTER TABLE initiatives ADD COLUMN vitrine_email_pro TEXT");
  if (!initCols6.includes('vitrine_google_maps_url'))  db.exec("ALTER TABLE initiatives ADD COLUMN vitrine_google_maps_url TEXT");
  if (!initCols6.includes('vitrine_rdv_active'))       db.exec("ALTER TABLE initiatives ADD COLUMN vitrine_rdv_active INTEGER DEFAULT 0");

  // ── Profil public enrichi (colonnes gauche/droite d'initiative.html) ──
  if (!initCols6.includes('publics_json'))      db.exec("ALTER TABLE initiatives ADD COLUMN publics_json TEXT");
  if (!initCols6.includes('besoins_json'))      db.exec("ALTER TABLE initiatives ADD COLUMN besoins_json TEXT");
  if (!initCols6.includes('realisations_json')) db.exec("ALTER TABLE initiatives ADD COLUMN realisations_json TEXT");
  if (!initCols6.includes('stats_perso_json'))  db.exec("ALTER TABLE initiatives ADD COLUMN stats_perso_json TEXT");
  if (!initCols6.includes('annee_creation'))    db.exec("ALTER TABLE initiatives ADD COLUMN annee_creation INTEGER");
  if (!initCols6.includes('assistant_actif'))   db.exec("ALTER TABLE initiatives ADD COLUMN assistant_actif INTEGER DEFAULT 1");

  // ── Module "Paramètres Vitrine" v2 : type de vitrine (modèle) + registre des modules actif/masqué/ordre ──
  // vitrine_modules_json : { [cleModule]: { actif: bool, ordre: number } }. Un module masqué conserve
  // ses données (aucune colonne n'est jamais vidée par ce système) ; seul son affichage public change.
  const initCols7 = db.prepare('PRAGMA table_info(initiatives)').all().map(c=>c.name);
  if (!initCols7.includes('vitrine_type'))                    db.exec("ALTER TABLE initiatives ADD COLUMN vitrine_type TEXT");
  // Sélection multiple de types de vitrine (2026-08-19) : vitrine_type reste synchronisé sur
  // le premier type choisi (compat affichage), vitrine_types_json (tableau) est désormais la
  // source de vérité pour savoir quels modèles sont actifs — voir getVitrineTypesActifs().
  if (!initCols7.includes('vitrine_types_json'))              db.exec("ALTER TABLE initiatives ADD COLUMN vitrine_types_json TEXT DEFAULT '[]'");
  if (!initCols7.includes('vitrine_modules_json'))            db.exec("ALTER TABLE initiatives ADD COLUMN vitrine_modules_json TEXT DEFAULT '{}'");
  // Bonus de la boutique (2026-11-01) : { rubrique: true } = éléments publiés pour les visiteurs.
  if (!initCols7.includes('vitrine_bonus_json'))              db.exec("ALTER TABLE initiatives ADD COLUMN vitrine_bonus_json TEXT DEFAULT '{}'");
  if (!initCols7.includes('vitrine_temoignages_json'))        db.exec("ALTER TABLE initiatives ADD COLUMN vitrine_temoignages_json TEXT");
  if (!initCols7.includes('vitrine_vision_objectifs'))        db.exec("ALTER TABLE initiatives ADD COLUMN vitrine_vision_objectifs TEXT");
  if (!initCols7.includes('vitrine_resultats_impact_json'))   db.exec("ALTER TABLE initiatives ADD COLUMN vitrine_resultats_impact_json TEXT");
  if (!initCols7.includes('vitrine_expertise_json'))          db.exec("ALTER TABLE initiatives ADD COLUMN vitrine_expertise_json TEXT");
  if (!initCols7.includes('vitrine_certifications_json'))     db.exec("ALTER TABLE initiatives ADD COLUMN vitrine_certifications_json TEXT");
  if (!initCols7.includes('vitrine_devis_active'))            db.exec("ALTER TABLE initiatives ADD COLUMN vitrine_devis_active INTEGER DEFAULT 0");
  if (!initCols7.includes('vitrine_partenariat_active'))      db.exec("ALTER TABLE initiatives ADD COLUMN vitrine_partenariat_active INTEGER DEFAULT 0");
  if (!initCols7.includes('vitrine_style_json'))              db.exec("ALTER TABLE initiatives ADD COLUMN vitrine_style_json TEXT DEFAULT '{}'");
  // Options de la boutique (lot B4) : [{ type, copies }] publiées avec la vitrine (le brouillon les garde dans vitrine_draft_json.options).
  if (!initCols7.includes('vitrine_options_json'))            db.exec("ALTER TABLE initiatives ADD COLUMN vitrine_options_json TEXT DEFAULT '[]'");
  // Réglages par boutique (assistant de création, lot 2) : commercial, livraison, confiance — voir server/boutique-reglages.js. Le brouillon les garde dans vitrine_draft_json.reglages.
  if (!initCols7.includes('vitrine_reglages_json'))           db.exec("ALTER TABLE initiatives ADD COLUMN vitrine_reglages_json TEXT DEFAULT '{}'");
  if (!initCols7.includes('slogan'))                          db.exec("ALTER TABLE initiatives ADD COLUMN slogan TEXT");
  // Brouillon du constructeur "Paramètres Vitrine" (aperçu dynamique) : { type, modules, style, theme }.
  // Tant que non publié via POST /vitrine-publish, la vitrine publique reste inchangée.
  if (!initCols7.includes('vitrine_draft_json'))              db.exec("ALTER TABLE initiatives ADD COLUMN vitrine_draft_json TEXT DEFAULT '{}'");
  /* Modules "Galerie vidéos", "Portfolio" et "Réservation" — même principe que Témoignages :
     une colonne JSON par module, éditée sur la vitrine par une liste générique.
     ⚠ Toute colonne ajoutée ici doit l'être AUSSI dans server/pg-init.js (migratePg) :
     les ALTER TABLE SQLite ne sont jamais exécutés sur PostgreSQL. */
  if (!initCols7.includes('vitrine_videos_json'))             db.exec("ALTER TABLE initiatives ADD COLUMN vitrine_videos_json TEXT");
  if (!initCols7.includes('vitrine_portfolio_json'))          db.exec("ALTER TABLE initiatives ADD COLUMN vitrine_portfolio_json TEXT");
  if (!initCols7.includes('vitrine_reservation_json'))        db.exec("ALTER TABLE initiatives ADD COLUMN vitrine_reservation_json TEXT");
  // Domaines secondaires de la vitrine (0 à 2, en plus du domaine principal — catalogue Vitrines).
  // Déjà déclarée dans le CREATE TABLE plus haut : self-healing automatique sur PostgreSQL
  // (ajouterColonnesManquantes, pg-init.js) ; cette ligne ne sert qu'au SQLite local déjà créé.
  if (!initCols7.includes('domaines_secondaires_json'))       db.exec("ALTER TABLE initiatives ADD COLUMN domaines_secondaires_json TEXT DEFAULT '[]'");
  // Villes/pays d'implantation (2026-08-30) — même remarque : déjà dans le CREATE TABLE plus
  // haut, self-healing auto sur PostgreSQL ; ces lignes ne servent qu'au SQLite local déjà créé.
  if (!initCols7.includes('villes_implantation_json'))         db.exec("ALTER TABLE initiatives ADD COLUMN villes_implantation_json TEXT DEFAULT '[]'");
  if (!initCols7.includes('pays_implantation_json'))           db.exec("ALTER TABLE initiatives ADD COLUMN pays_implantation_json TEXT DEFAULT '[]'");
  // Statut de l'initiative (en_creation / existante) — même remarque : déjà dans le CREATE TABLE,
  // ces lignes ne servent qu'au SQLite local déjà créé (self-healing auto sur PostgreSQL).
  if (!initCols7.includes('statut_creation'))                  db.exec("ALTER TABLE initiatives ADD COLUMN statut_creation TEXT DEFAULT 'existante'");
  if (!initCols7.includes('denomination_officielle'))          db.exec("ALTER TABLE initiatives ADD COLUMN denomination_officielle TEXT");
  if (!initCols7.includes('forme_juridique'))                  db.exec("ALTER TABLE initiatives ADD COLUMN forme_juridique TEXT");
  /* Fiches « Taille de l'entreprise » et « Organisme financier » (2026-10-09) : champs facultatifs, vides pour les comptes existants. */
  if (!initCols7.includes('taille_entreprise'))                db.exec("ALTER TABLE initiatives ADD COLUMN taille_entreprise TEXT");
  if (!initCols7.includes('finance_famille'))                  db.exec("ALTER TABLE initiatives ADD COLUMN finance_famille TEXT");
  if (!initCols7.includes('finance_type'))                     db.exec("ALTER TABLE initiatives ADD COLUMN finance_type TEXT");
  if (!initCols7.includes('date_creation_structure'))          db.exec("ALTER TABLE initiatives ADD COLUMN date_creation_structure TEXT");
  if (!initCols7.includes('date_debut_creation'))               db.exec("ALTER TABLE initiatives ADD COLUMN date_debut_creation TEXT");
  if (!initCols7.includes('genre_responsable'))                 db.exec("ALTER TABLE initiatives ADD COLUMN genre_responsable TEXT");
  if (!initCols7.includes('tel_responsable_2'))                 db.exec("ALTER TABLE initiatives ADD COLUMN tel_responsable_2 TEXT");
  if (!initCols7.includes('tel_responsable_3'))                 db.exec("ALTER TABLE initiatives ADD COLUMN tel_responsable_3 TEXT");
  if (!initCols7.includes('numero_fiscal'))                    db.exec("ALTER TABLE initiatives ADD COLUMN numero_fiscal TEXT");
  if (!initCols7.includes('avancement_detail_public'))          db.exec("ALTER TABLE initiatives ADD COLUMN avancement_detail_public INTEGER DEFAULT 0");
  if (!initCols7.includes('relance_avancement_mensuelle_le'))   db.exec("ALTER TABLE initiatives ADD COLUMN relance_avancement_mensuelle_le TEXT");
  /* Ouverture/fermeture des adhésions (tâche #69) : 1=ouvertes par défaut, réversible par
     l'association. Fermer masque le bouton "Adhérer" partout et bloque les nouvelles demandes
     et nouveaux paiements côté serveur — les adhésions déjà actives ne sont pas affectées. */
  if (!initCols7.includes('adhesions_ouvertes'))                db.exec("ALTER TABLE initiatives ADD COLUMN adhesions_ouvertes INTEGER DEFAULT 1");
  /* Délais de relance personnalisables (tâche #71) : tableau JSON de décalages en jours par
     rapport à la date d'expiration (positif = avant, négatif = après). Défaut = comportement
     historique fixe (J-30/J-7/jour J/lendemain). */
  if (!initCols7.includes('adhesion_relances_jours'))           db.exec("ALTER TABLE initiatives ADD COLUMN adhesion_relances_jours TEXT DEFAULT '[30,7,0,-1]'");
  /* Paramètres avancés (tâche #75) : modèles de texte personnalisables, NULL = texte par
     défaut inchangé. Placeholders substitués côté serveur (voir remplacerPlaceholders). */
  if (!initCols7.includes('adhesion_modele_relance'))            db.exec("ALTER TABLE initiatives ADD COLUMN adhesion_modele_relance TEXT");
  if (!initCols7.includes('adhesion_modele_recu'))               db.exec("ALTER TABLE initiatives ADD COLUMN adhesion_modele_recu TEXT");
  /* Liens de paiement supplémentaires joints à chaque relance (2026-10-07) : JSON ["https://…"], 3 au plus, NULL = aucun. */
  if (!initCols7.includes('adhesion_liens_relance'))             db.exec("ALTER TABLE initiatives ADD COLUMN adhesion_liens_relance TEXT");

  /* Migration self-heal (tâche #71) : adhesion_relances.niveau était limité par un CHECK à
     4 valeurs fixes ('avant_30j' etc.) — les délais étant désormais personnalisables, le
     champ doit accepter n'importe quelle valeur ("j14", "j-3"...). SQLite ne permet pas de
     retirer un CHECK via ALTER TABLE : on ne recrée la table QUE si l'ancienne contrainte
     est détectée (ne touche jamais une base déjà migrée). Table purement journal
     (déduplication des envois) : aucune perte fonctionnelle en la recréant vide au pire cas. */
  try {
    const ancienneTable = db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='adhesion_relances'").get();
    if (ancienneTable && /CHECK\(niveau IN/.test(ancienneTable.sql)) {
      db.exec("ALTER TABLE adhesion_relances RENAME TO adhesion_relances_migration_tmp");
      /* IF NOT EXISTS ajouté (2026-09-18, bug trouvé par exécution réelle : "🔧 Réparer la
         base" échouait avec "relation adhesion_relances already exists") — createMissingTables()
         (server/pg-init.js) scrute TOUT db.js par regex et rejoue CHAQUE `db.exec(\`CREATE
         TABLE...\`)` trouvé contre Postgres, sans savoir que celui-ci n'est censé s'exécuter
         qu'après le RENAME ci-dessus, et seulement sur SQLite (la garde ancienneTable/
         sqlite_master n'a aucun sens sur Postgres). Résultat : à chaque clic sur "Réparer la
         base" en production, ce CREATE sans garde percutait la vraie table (créée par la
         version IF NOT EXISTS plus bas, ligne ~6333) qui existe déjà et n'a jamais été
         renommée. Sans effet sur le chemin SQLite réel : à cet endroit, l'ancienne table vient
         d'être renommée, IF NOT EXISTS ne change donc rien pour elle. */
      db.exec(`CREATE TABLE IF NOT EXISTS adhesion_relances (
        id                  INTEGER PRIMARY KEY AUTOINCREMENT,
        membre_id           INTEGER NOT NULL,
        niveau              TEXT NOT NULL,
        canal               TEXT NOT NULL DEFAULT 'app' CHECK(canal IN ('app','email')),
        message             TEXT,
        created_at          TEXT DEFAULT (datetime('now')),
        FOREIGN KEY(membre_id) REFERENCES adhesion_membres(id) ON DELETE CASCADE
      )`);
      db.exec("INSERT INTO adhesion_relances (id,membre_id,niveau,canal,message,created_at) SELECT id,membre_id,niveau,canal,message,created_at FROM adhesion_relances_migration_tmp");
      db.exec("DROP TABLE adhesion_relances_migration_tmp");
    }
  } catch (e) { console.error('[migration adhesion_relances.niveau]', e.message); }

  // Préférences d'affichage public des cagnottes — déjà dans le CREATE TABLE cagnottes plus haut,
  // ces lignes ne servent qu'au SQLite local déjà créé (self-healing auto sur PostgreSQL).
  const cagCols1 = db.prepare('PRAGMA table_info(cagnottes)').all().map(c=>c.name);
  if (!cagCols1.includes('afficher_participants'))              db.exec("ALTER TABLE cagnottes ADD COLUMN afficher_participants INTEGER DEFAULT 1");
  if (!cagCols1.includes('afficher_montants'))                  db.exec("ALTER TABLE cagnottes ADD COLUMN afficher_montants INTEGER DEFAULT 1");
  if (!cagCols1.includes('relance_fin_proche_le'))               db.exec("ALTER TABLE cagnottes ADD COLUMN relance_fin_proche_le TEXT");
  if (!cagCols1.includes('vues'))                                 db.exec("ALTER TABLE cagnottes ADD COLUMN vues INTEGER DEFAULT 0");
  if (!cagCols1.includes('evenement_id'))                         db.exec("ALTER TABLE cagnottes ADD COLUMN evenement_id INTEGER");

  // ── Module "Liste des partenaires" — table dédiée (remplace vitrine_partenaires_json, jamais réellement exploité) ──
  db.exec(`
    CREATE TABLE IF NOT EXISTS initiative_partenaires (
      id                INTEGER PRIMARY KEY AUTOINCREMENT,
      initiative_id     INTEGER NOT NULL,
      type              TEXT DEFAULT 'externe' CHECK(type IN ('compte','externe')),
      linked_user_id    INTEGER,
      nom               TEXT NOT NULL,
      logo_url          TEXT,
      description       TEXT,
      type_partenaire   TEXT,
      site_web          TEXT,
      email             TEXT,
      telephone         TEXT,
      pays              TEXT,
      afficher_contact  INTEGER DEFAULT 0,
      mis_en_avant      INTEGER DEFAULT 0,
      actif             INTEGER DEFAULT 1,
      ordre             INTEGER DEFAULT 0,
      created_at        TEXT DEFAULT (datetime('now')),
      updated_at        TEXT DEFAULT (datetime('now')),
      source            TEXT,
      date_debut        TEXT,
      date_fin          TEXT,
      FOREIGN KEY(initiative_id) REFERENCES initiatives(id) ON DELETE CASCADE,
      FOREIGN KEY(linked_user_id) REFERENCES users(id) ON DELETE SET NULL
    )
  `);
  /* Journal des alertes d'échéance de partenariat (2026-12-06) : une ligne par niveau (j30, j7, j0, j-1…) et par date de fin — prolonger le partenariat change la date et repart sur un cycle neuf. */
  db.exec(`
    CREATE TABLE IF NOT EXISTS partenariat_relances (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      membre_id   INTEGER NOT NULL,
      niveau      TEXT NOT NULL,
      fin         TEXT NOT NULL,
      canal       TEXT NOT NULL DEFAULT 'app',
      message     TEXT,
      created_at  TEXT DEFAULT (datetime('now')),
      FOREIGN KEY(membre_id) REFERENCES initiative_membres(id) ON DELETE CASCADE
    )
  `);

  /* ── Module Cotisations & Adhésions (indépendant du système asso_* premium existant,
     ouvert à toute Initiative — même logique d'ouverture que la Boutique) ── */
  db.exec(`
    CREATE TABLE IF NOT EXISTS adhesion_formules (
      id                  INTEGER PRIMARY KEY AUTOINCREMENT,
      initiative_id       INTEGER NOT NULL,
      nom                 TEXT NOT NULL,
      description         TEXT,
      couleur             TEXT DEFAULT '#f97316',
      icone               TEXT DEFAULT '🎫',
      type_contribution    TEXT NOT NULL DEFAULT 'cotisation_annuelle'
                          CHECK(type_contribution IN ('don_libre','don_ponctuel','cotisation_mensuelle',
                            'cotisation_trimestrielle','cotisation_semestrielle','cotisation_annuelle',
                            'adhesion_unique','participation_projet','contribution_exceptionnelle','autre')),
      montant_type        TEXT NOT NULL DEFAULT 'fixe' CHECK(montant_type IN ('fixe','libre','minimum')),
      montant_fixe        REAL,
      montant_min         REAL,
      montant_max         REAL,
      devise              TEXT DEFAULT 'EUR',
      modes_paiement_json TEXT DEFAULT '["carte"]',
      actif               INTEGER DEFAULT 1,
      ordre               INTEGER DEFAULT 0,
      created_at          TEXT DEFAULT (datetime('now')),
      updated_at          TEXT DEFAULT (datetime('now')),
      FOREIGN KEY(initiative_id) REFERENCES initiatives(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS adhesion_membres (
      id                  INTEGER PRIMARY KEY AUTOINCREMENT,
      formule_id          INTEGER NOT NULL,
      initiative_id       INTEGER NOT NULL,
      linked_user_id      INTEGER,
      nom                 TEXT NOT NULL,
      prenom              TEXT,
      email               TEXT,
      telephone           TEXT,
      photo_url           TEXT,
      /* Champs spécifiques aux membres externes (sans compte Diaspo'Actif) — cahier des charges
         2026-08-04, point 9 : gérés exactement comme les autres pour cotisations/renouvellements/
         historique/paiements, seule cette fiche d'identité diffère d'un membre lié à un compte. */
      adresse             TEXT,
      pays                TEXT,
      ville               TEXT,
      observations        TEXT,
      statut              TEXT NOT NULL DEFAULT 'en_attente'
                          CHECK(statut IN ('en_attente','a_jour','non_a_jour','suspendu')),
      date_adhesion       TEXT,
      date_expiration     TEXT,
      montant_paye        REAL,
      mode_paiement       TEXT,
      numero_recu         TEXT,
      stripe_customer_id  TEXT,
      stripe_subscription_id TEXT,
      badges_json         TEXT DEFAULT '[]',
      created_at          TEXT DEFAULT (datetime('now')),
      updated_at          TEXT DEFAULT (datetime('now')),
      FOREIGN KEY(formule_id) REFERENCES adhesion_formules(id) ON DELETE CASCADE,
      FOREIGN KEY(initiative_id) REFERENCES initiatives(id) ON DELETE CASCADE,
      FOREIGN KEY(linked_user_id) REFERENCES users(id) ON DELETE SET NULL
    );

    /* Historique des changements de statut de la carte de membre (2026-11-05, cahier des charges « Gestion des adhérents »). */
    CREATE TABLE IF NOT EXISTS adhesion_cartes_historique (
      id              INTEGER PRIMARY KEY AUTOINCREMENT,
      membre_id       INTEGER NOT NULL,
      initiative_id   INTEGER NOT NULL,
      ancien_statut   TEXT,
      nouveau_statut  TEXT NOT NULL,
      motif           TEXT,
      acteur_id       INTEGER,
      acteur_nom      TEXT,
      created_at      TEXT DEFAULT (datetime('now')),
      FOREIGN KEY(membre_id) REFERENCES adhesion_membres(id) ON DELETE CASCADE
    );

    /* Demandes de rectification envoyées par un adhérent sur ses propres informations. */
    CREATE TABLE IF NOT EXISTS adhesion_rectifications (
      id              INTEGER PRIMARY KEY AUTOINCREMENT,
      membre_id       INTEGER NOT NULL,
      initiative_id   INTEGER NOT NULL,
      user_id         INTEGER,
      message         TEXT NOT NULL,
      statut          TEXT NOT NULL DEFAULT 'ouverte',
      reponse         TEXT,
      traite_par      INTEGER,
      traite_at       TEXT,
      created_at      TEXT DEFAULT (datetime('now')),
      FOREIGN KEY(membre_id) REFERENCES adhesion_membres(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS adhesion_paiements (
      id                  INTEGER PRIMARY KEY AUTOINCREMENT,
      membre_id           INTEGER NOT NULL,
      formule_id          INTEGER,
      initiative_id       INTEGER,
      montant             REAL NOT NULL,
      devise              TEXT DEFAULT 'EUR',
      mode_paiement       TEXT,
      statut              TEXT NOT NULL DEFAULT 'en_attente'
                          CHECK(statut IN ('en_attente','paye','echoue','rembourse')),
      stripe_session_id   TEXT,
      stripe_subscription_id TEXT,
      numero_recu         TEXT,
      date_paiement       TEXT,
      created_at          TEXT DEFAULT (datetime('now')),
      FOREIGN KEY(membre_id) REFERENCES adhesion_membres(id) ON DELETE CASCADE
    );

    /* ===== RELANCES ORIGINE =====
       Trace chaque relance envoyee pour une origine manquante, pour espacer reellement les
       rappels de 5 jours (pas caler sur un cron calendaire, qui derape a chaque fin de mois)
       et pour alimenter le tableau de bord administrateur. Polymorphe : soit user_id, soit
       initiative_id est rempli, jamais les deux (meme pattern que contact_historique) - un
       utilisateur et son initiative sont deux entites distinctes qui declarent CHACUNE leur
       propre origine, et sont donc relancees independamment. */
    CREATE TABLE IF NOT EXISTS origine_relances (
      id            INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id       INTEGER,
      initiative_id INTEGER,
      rang          INTEGER NOT NULL DEFAULT 1,
      created_at    TEXT DEFAULT (datetime('now')),
      FOREIGN KEY(user_id) REFERENCES users(id),
      FOREIGN KEY(initiative_id) REFERENCES initiatives(id)
    );
    CREATE INDEX IF NOT EXISTS idx_origine_relances_user ON origine_relances(user_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_origine_relances_init ON origine_relances(initiative_id, created_at);

    /* Relances « profil à compléter » (2026-10-08) : une ligne par notification envoyée (sans clé étrangère : ne doit jamais bloquer la suppression d'un compte) — sert à mesurer les 5 jours réels
       entre deux relances et à faire tourner le texte (rang). Voir server/completude.js. */
    CREATE TABLE IF NOT EXISTS completude_relances (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id     INTEGER NOT NULL,
      rang        INTEGER NOT NULL DEFAULT 1,
      pourcentage INTEGER,
      created_at  TEXT DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_completude_relances_user ON completude_relances(user_id, created_at);

    /* ===== CARTE DIASPO'ACTIF — Affiliations =====
       Organisations qu'un membre déclare lui-même (nom + logo), affichées sur sa carte
       de profil condensée. Libre-service, sans validation admin (choix volontaire :
       simplicité d'abord, cf. carte Diaspo'Actif du 2026-07-27). */
    CREATE TABLE IF NOT EXISTS user_affiliations (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id    INTEGER NOT NULL,
      nom        TEXT NOT NULL,
      logo_url   TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY(user_id) REFERENCES users(id)
    );
    CREATE INDEX IF NOT EXISTS idx_user_affiliations_user ON user_affiliations(user_id, created_at);

    /* niveau : libre depuis la tâche #71 (délais personnalisables, ex. "j14", "j-3") —
       auparavant limité à 4 valeurs fixes par un CHECK, retiré (cf. migration self-heal
       plus bas pour les bases déjà créées avec l'ancienne contrainte). */
    CREATE TABLE IF NOT EXISTS adhesion_relances (
      id                  INTEGER PRIMARY KEY AUTOINCREMENT,
      membre_id           INTEGER NOT NULL,
      niveau              TEXT NOT NULL,
      canal               TEXT NOT NULL DEFAULT 'app' CHECK(canal IN ('app','email')),
      message             TEXT,
      created_at          TEXT DEFAULT (datetime('now')),
      FOREIGN KEY(membre_id) REFERENCES adhesion_membres(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS adhesion_campagnes (
      id                  INTEGER PRIMARY KEY AUTOINCREMENT,
      initiative_id       INTEGER NOT NULL,
      nom                 TEXT NOT NULL,
      objectif_membres    INTEGER DEFAULT 0,
      date_debut          TEXT,
      date_fin            TEXT,
      statut              TEXT NOT NULL DEFAULT 'active' CHECK(statut IN ('active','terminee','archivee')),
      created_at          TEXT DEFAULT (datetime('now')),
      FOREIGN KEY(initiative_id) REFERENCES initiatives(id) ON DELETE CASCADE
    );
  `);

  /* ===== MODULE CODES ADHESION D'A =====
     Droit a reduction Premium accorde automatiquement a tout adherent officiel payant
     de l'initiative Diaspo'Actif elle-meme (pas une initiative quelconque - voir
     getInitiativeOfficielleId dans index.js, qui pointe vers cette meme initiative
     via parametres_plateforme). Le proprietaire d'un code est une ligne adhesion_membres
     (les adherents externes sans compte plateforme, linked_user_id NULL, peuvent donc
     posseder un code). Les beneficiaires (utilisations) sont forcement des comptes
     plateforme, adresses par (da_id, source) car da_id est le seul identifiant partage
     entre users et initiatives - une collectivite est une ligne users role=collectivite
     et vaut donc source='user' sans schema dedie.
     Duree ancree a la premiere utilisation, jamais a la creation - voir date_premiere_utilisation
     et date_fin_avantage sur da_codes_adhesion, calcules en JS cote serveur (jamais en SQL,
     toPg ne traduit pas les decalages positifs de date). */
  db.exec(`
    CREATE TABLE IF NOT EXISTS da_codes_adhesion (
      id                        INTEGER PRIMARY KEY AUTOINCREMENT,
      code                      TEXT NOT NULL UNIQUE,
      adhesion_membre_id        INTEGER NOT NULL,
      initiative_id             INTEGER NOT NULL,
      formule_id                INTEGER,
      reduction_pct             REAL NOT NULL DEFAULT 0,
      duree_mois                INTEGER NOT NULL DEFAULT 12,
      nb_max_utilisations       INTEGER NOT NULL DEFAULT 1,
      nb_utilisations           INTEGER NOT NULL DEFAULT 0,
      statut                    TEXT NOT NULL DEFAULT 'cree' CHECK(statut IN ('cree','actif','epuise','expire','suspendu')),
      date_premiere_utilisation TEXT,
      date_fin_avantage         TEXT,
      relance_3_mois_envoyee_le TEXT,
      date_expiration_effective TEXT,
      motif_suspension          TEXT,
      cree_par                  TEXT DEFAULT 'systeme',
      created_at                TEXT DEFAULT (datetime('now')),
      updated_at                TEXT DEFAULT (datetime('now')),
      FOREIGN KEY(adhesion_membre_id) REFERENCES adhesion_membres(id),
      FOREIGN KEY(initiative_id) REFERENCES initiatives(id)
    );
    CREATE UNIQUE INDEX IF NOT EXISTS idx_da_codes_code ON da_codes_adhesion(code);
    CREATE INDEX IF NOT EXISTS idx_da_codes_membre ON da_codes_adhesion(adhesion_membre_id);
    CREATE INDEX IF NOT EXISTS idx_da_codes_statut ON da_codes_adhesion(statut);
    CREATE INDEX IF NOT EXISTS idx_da_codes_fin ON da_codes_adhesion(date_fin_avantage);

    CREATE TABLE IF NOT EXISTS da_codes_utilisations (
      id                     INTEGER PRIMARY KEY AUTOINCREMENT,
      code_id                INTEGER NOT NULL,
      beneficiaire_da_id     TEXT NOT NULL,
      beneficiaire_source    TEXT NOT NULL CHECK(beneficiaire_source IN ('user','initiative')),
      beneficiaire_user_id   INTEGER NOT NULL,
      beneficiaire_role      TEXT,
      accred_id              INTEGER,
      accred_paiement_id     INTEGER,
      type_tarif             TEXT,
      montant_avant          REAL,
      montant_apres          REAL,
      reduction_pct          REAL,
      stripe_coupon_id       TEXT,
      stripe_subscription_id TEXT,
      statut                 TEXT NOT NULL DEFAULT 'en_attente' CHECK(statut IN ('en_attente','active','expiree','annulee')),
      date_redemption        TEXT DEFAULT (datetime('now')),
      date_activation        TEXT,
      date_fin_avantage      TEXT,
      created_at              TEXT DEFAULT (datetime('now')),
      updated_at              TEXT DEFAULT (datetime('now')),
      UNIQUE(code_id, beneficiaire_da_id),
      FOREIGN KEY(code_id) REFERENCES da_codes_adhesion(id)
    );
    CREATE INDEX IF NOT EXISTS idx_da_usages_code ON da_codes_utilisations(code_id);
    CREATE INDEX IF NOT EXISTS idx_da_usages_user ON da_codes_utilisations(beneficiaire_user_id);

    CREATE TABLE IF NOT EXISTS da_codes_audit_log (
      id             INTEGER PRIMARY KEY AUTOINCREMENT,
      code_id        INTEGER NOT NULL,
      utilisation_id INTEGER,
      action         TEXT NOT NULL,
      acteur_id      INTEGER,
      acteur_nom     TEXT,
      avant_json     TEXT,
      apres_json     TEXT,
      details        TEXT,
      created_at     TEXT DEFAULT (datetime('now')),
      FOREIGN KEY(code_id) REFERENCES da_codes_adhesion(id)
    );
    CREATE INDEX IF NOT EXISTS idx_da_audit_code ON da_codes_audit_log(code_id);
  `);

  /* ===== PARRAINAGE INITIATIVE -50% =====
     Un compte Initiative Premium actif ET payé a 100% (jamais lui-meme reduit - voir
     user_accreditations.reduction_pct_appliquee, colonne generique ajoutee via MIGRATIONS
     plus bas, valable pour ce mecanisme comme pour tout futur mecanisme d'avantage) sert de
     reference pour un AUTRE compte du MEME proprietaire (meme comptes_lies_membres.groupe_id
     - systeme deja existant, jamais un parrainage ouvert entre inconnus). Illimite en nombre
     de beneficiaires par reference, contrairement aux Codes Adhesion D'A : la portee est deja
     bornee par la taille du groupe de comptes lies du proprietaire, pas besoin d'un plafond
     configurable supplementaire. Duree figee au moment de la reservation (consommer, cf.
     server/avantages-premium.js), appliquee a partir de l'activation reelle (webhook) -
     jamais recalculee si la reference se reabonne ensuite. */
  db.exec(`
    CREATE TABLE IF NOT EXISTS parrainage_initiative_utilisations (
      id                        INTEGER PRIMARY KEY AUTOINCREMENT,
      reference_user_id         INTEGER NOT NULL,
      reference_da_id           TEXT NOT NULL,
      reference_accred_id       INTEGER NOT NULL,
      beneficiaire_da_id        TEXT NOT NULL,
      beneficiaire_source       TEXT NOT NULL CHECK(beneficiaire_source IN ('user','initiative')),
      beneficiaire_user_id      INTEGER NOT NULL,
      beneficiaire_role         TEXT,
      accred_id                 INTEGER,
      accred_paiement_id        INTEGER,
      type_tarif                TEXT,
      montant_avant             REAL,
      montant_apres             REAL,
      reduction_pct             REAL NOT NULL DEFAULT 50,
      duree_jours_reservee      INTEGER,
      stripe_coupon_id          TEXT,
      stripe_subscription_id    TEXT,
      statut                    TEXT NOT NULL DEFAULT 'en_attente' CHECK(statut IN ('en_attente','active','expiree','annulee')),
      relance_3_mois_envoyee_le TEXT,
      date_redemption           TEXT DEFAULT (datetime('now')),
      date_activation           TEXT,
      date_fin_avantage         TEXT,
      created_at                TEXT DEFAULT (datetime('now')),
      updated_at                TEXT DEFAULT (datetime('now')),
      UNIQUE(reference_user_id, beneficiaire_da_id),
      FOREIGN KEY(reference_user_id) REFERENCES users(id)
    );
    CREATE INDEX IF NOT EXISTS idx_parr_init_reference ON parrainage_initiative_utilisations(reference_user_id);
    CREATE INDEX IF NOT EXISTS idx_parr_init_beneficiaire ON parrainage_initiative_utilisations(beneficiaire_user_id);
    CREATE INDEX IF NOT EXISTS idx_parr_init_statut ON parrainage_initiative_utilisations(statut);
    CREATE INDEX IF NOT EXISTS idx_parr_init_fin ON parrainage_initiative_utilisations(date_fin_avantage);

    CREATE TABLE IF NOT EXISTS parrainage_initiative_journal (
      id             INTEGER PRIMARY KEY AUTOINCREMENT,
      utilisation_id INTEGER NOT NULL,
      action         TEXT NOT NULL,
      acteur_id      INTEGER,
      acteur_nom     TEXT,
      details        TEXT,
      created_at     TEXT DEFAULT (datetime('now')),
      FOREIGN KEY(utilisation_id) REFERENCES parrainage_initiative_utilisations(id)
    );
    CREATE INDEX IF NOT EXISTS idx_parr_init_journal ON parrainage_initiative_journal(utilisation_id);
  `);

  /* ===== REJOINDRE UNE INITIATIVE (benevole / partenaire) =====
     Volontairement distinct de demandes_contact : pas d'acceptation prealable requise
     pour repondre. La ligne elle-meme sert de justificatif legitimant la messagerie
     directe entre le demandeur et le proprietaire de l'initiative (voir
     peutEcrireDirectement dans index.js), sans passer par le circuit etablir-contact. */
  db.exec(`
    CREATE TABLE IF NOT EXISTS initiative_rejoindre_demandes (
      id             INTEGER PRIMARY KEY AUTOINCREMENT,
      initiative_id  INTEGER NOT NULL,
      demandeur_id   INTEGER NOT NULL,
      type           TEXT NOT NULL CHECK(type IN ('benevole','partenaire')),
      message        TEXT,
      statut         TEXT NOT NULL DEFAULT 'envoyee' CHECK(statut IN ('envoyee','lue','repondue')),
      created_at     TEXT DEFAULT (datetime('now')),
      FOREIGN KEY(initiative_id) REFERENCES initiatives(id),
      FOREIGN KEY(demandeur_id) REFERENCES users(id)
    );
    CREATE INDEX IF NOT EXISTS idx_rejoindre_init ON initiative_rejoindre_demandes(initiative_id);
    CREATE INDEX IF NOT EXISTS idx_rejoindre_demandeur ON initiative_rejoindre_demandes(demandeur_id);
  `);

  /* ===== MODULE MON ASSOCIE =====
     Marketplace de recherche de collaborations (associes, partenaires, benevoles,
     investisseurs, mentors...). Independant de la table collaborations existante
     (autre fonctionnalite, en usage ailleurs) - pas de fusion. */
  db.exec(`
    CREATE TABLE IF NOT EXISTS associe_annonces (
      id               INTEGER PRIMARY KEY AUTOINCREMENT,
      auteur_id        INTEGER NOT NULL,
      type_recherche   TEXT NOT NULL,
      domaine          TEXT,
      titre            TEXT NOT NULL,
      description      TEXT,
      localisation     TEXT,
      pays             TEXT,
      duree_mission    TEXT,
      budget           TEXT,
      competences_json TEXT DEFAULT '[]',
      validite_jours   INTEGER DEFAULT 30,
      statut           TEXT NOT NULL DEFAULT 'active' CHECK(statut IN ('active','cloturee')),
      vues             INTEGER DEFAULT 0,
      created_at       TEXT DEFAULT (datetime('now')),
      updated_at       TEXT DEFAULT (datetime('now')),
      FOREIGN KEY(auteur_id) REFERENCES users(id)
    );
    CREATE INDEX IF NOT EXISTS idx_associe_annonces_auteur ON associe_annonces(auteur_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_associe_annonces_statut ON associe_annonces(statut, created_at);

    CREATE TABLE IF NOT EXISTS associe_candidatures (
      id           INTEGER PRIMARY KEY AUTOINCREMENT,
      annonce_id   INTEGER NOT NULL,
      candidat_id  INTEGER NOT NULL,
      message      TEXT,
      cv_url       TEXT,
      statut       TEXT NOT NULL DEFAULT 'nouveau' CHECK(statut IN ('nouveau','retenu','refuse')),
      created_at   TEXT DEFAULT (datetime('now')),
      UNIQUE(annonce_id, candidat_id),
      FOREIGN KEY(annonce_id) REFERENCES associe_annonces(id),
      FOREIGN KEY(candidat_id) REFERENCES users(id)
    );
    CREATE INDEX IF NOT EXISTS idx_associe_candidatures_annonce ON associe_candidatures(annonce_id, statut);

    CREATE TABLE IF NOT EXISTS associe_documents (
      id           INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id      INTEGER NOT NULL,
      nom          TEXT NOT NULL,
      kind         TEXT,
      taille       INTEGER,
      url_bunny    TEXT,
      contenu_b64  TEXT,
      visibilite   TEXT NOT NULL DEFAULT 'prive' CHECK(visibilite IN ('prive','sur_demande')),
      created_at   TEXT DEFAULT (datetime('now')),
      FOREIGN KEY(user_id) REFERENCES users(id)
    );
    CREATE INDEX IF NOT EXISTS idx_associe_documents_user ON associe_documents(user_id, created_at);

    CREATE TABLE IF NOT EXISTS associe_favoris (
      id           INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id      INTEGER NOT NULL,
      annonce_id   INTEGER NOT NULL,
      created_at   TEXT DEFAULT (datetime('now')),
      UNIQUE(user_id, annonce_id),
      FOREIGN KEY(user_id) REFERENCES users(id),
      FOREIGN KEY(annonce_id) REFERENCES associe_annonces(id)
    );
  `);

  /* ── Module Votes sécurisés (ouvert à toute Initiative — même logique
     d'ouverture que Cotisations & Adhésions).
     Anonymisation par séparation structurelle : vote_bulletins n'a AUCUNE colonne
     d'identité ni FK vers vote_electeurs — garantie technique, pas juste applicative. ── */
  db.exec(`
    CREATE TABLE IF NOT EXISTS vote_scrutins (
      id                INTEGER PRIMARY KEY AUTOINCREMENT,
      initiative_id     INTEGER NOT NULL,
      nom               TEXT NOT NULL,
      type_scrutin      TEXT NOT NULL DEFAULT 'ag_ordinaire'
                        CHECK(type_scrutin IN ('ag_ordinaire','ag_extraordinaire','consultation','election')),
      description       TEXT,
      responsable_id    INTEGER,
      date_ouverture    TEXT,
      date_fermeture    TEXT,
      fermeture_mode    TEXT DEFAULT 'auto' CHECK(fermeture_mode IN ('auto','manuelle')),
      vote_secret       INTEGER DEFAULT 1,
      vote_nominatif    INTEGER DEFAULT 0,
      resultats_direct  INTEGER DEFAULT 0,
      pv_auto           INTEGER DEFAULT 1,
      statut            TEXT NOT NULL DEFAULT 'brouillon' CHECK(statut IN ('brouillon','ouvert','clos','annule')),
      quorum_requis     INTEGER DEFAULT 0,
      created_at        TEXT DEFAULT (datetime('now')),
      updated_at        TEXT DEFAULT (datetime('now')),
      FOREIGN KEY(initiative_id) REFERENCES initiatives(id) ON DELETE CASCADE,
      FOREIGN KEY(responsable_id) REFERENCES users(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS vote_resolutions (
      id                INTEGER PRIMARY KEY AUTOINCREMENT,
      scrutin_id        INTEGER NOT NULL,
      ordre             INTEGER DEFAULT 0,
      titre             TEXT NOT NULL,
      description       TEXT,
      type_reponse      TEXT NOT NULL DEFAULT 'oui_non_abstention'
                        CHECK(type_reponse IN ('oui_non_abstention','choix_multiple','classement','election_personnes')),
      options_json      TEXT DEFAULT '[]',
      created_at        TEXT DEFAULT (datetime('now')),
      FOREIGN KEY(scrutin_id) REFERENCES vote_scrutins(id) ON DELETE CASCADE
    );

    /* Base identité : qui a le droit de vote + a-t-il voté — JAMAIS le choix */
    CREATE TABLE IF NOT EXISTS vote_electeurs (
      id                INTEGER PRIMARY KEY AUTOINCREMENT,
      scrutin_id        INTEGER NOT NULL,
      user_id           INTEGER NOT NULL,
      source            TEXT NOT NULL DEFAULT 'liste_perso'
                        CHECK(source IN ('tous_actifs','abonnes','adhesion','cotisation','liste_perso','reseau_pro')),
      liste_id          INTEGER,
      code_acces        TEXT NOT NULL,
      a_vote            INTEGER DEFAULT 0,
      notif_envoyee_at  TEXT,
      notif_ouverte_at  TEXT,
      vote_le           TEXT,
      created_at        TEXT DEFAULT (datetime('now')),
      UNIQUE(scrutin_id, user_id),
      FOREIGN KEY(scrutin_id) REFERENCES vote_scrutins(id) ON DELETE CASCADE,
      FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    /* Base bulletin : ANONYME — aucune colonne d'identité, aucune FK vers vote_electeurs */
    CREATE TABLE IF NOT EXISTS vote_bulletins (
      id                INTEGER PRIMARY KEY AUTOINCREMENT,
      scrutin_id        INTEGER NOT NULL,
      resolution_id     INTEGER NOT NULL,
      choix             TEXT NOT NULL,
      created_at        TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS vote_tentatives (
      id                INTEGER PRIMARY KEY AUTOINCREMENT,
      scrutin_id        INTEGER,
      ip                TEXT,
      raison            TEXT CHECK(raison IN ('code_invalide','deja_vote','non_autorise')),
      created_at        TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS vote_documents (
      id                INTEGER PRIMARY KEY AUTOINCREMENT,
      scrutin_id        INTEGER NOT NULL,
      type              TEXT NOT NULL CHECK(type IN ('pv','resultats','resolutions_adoptees','certificat')),
      contenu_html      TEXT,
      hash_integrite    TEXT,
      created_at        TEXT DEFAULT (datetime('now')),
      FOREIGN KEY(scrutin_id) REFERENCES vote_scrutins(id) ON DELETE CASCADE
    );
  `);

  // ── Archivage des scrutins (préserve électeurs/bulletins/documents, masque juste de la liste active) ──
  const voteScrutinsCols = db.prepare('PRAGMA table_info(vote_scrutins)').all().map(c=>c.name);
  if (voteScrutinsCols.length && !voteScrutinsCols.includes('archived')) {
    db.exec("ALTER TABLE vote_scrutins ADD COLUMN archived INTEGER DEFAULT 0");
  }

  // ── Masquage de compte (remplace la suppression : profil public caché, données conservées) ──
  const userCols3 = db.prepare('PRAGMA table_info(users)').all().map(c=>c.name);
  if (!userCols3.includes('compte_masque')) db.exec("ALTER TABLE users ADD COLUMN compte_masque INTEGER DEFAULT 0");

  // ── Profil public enrichi (colonnes gauche/droite du profil personnel — miroir des initiatives) ──
  if (!userCols3.includes('publics_json'))      db.exec("ALTER TABLE users ADD COLUMN publics_json TEXT");
  if (!userCols3.includes('besoins_json'))      db.exec("ALTER TABLE users ADD COLUMN besoins_json TEXT");
  if (!userCols3.includes('realisations_json')) db.exec("ALTER TABLE users ADD COLUMN realisations_json TEXT");
  if (!userCols3.includes('stats_perso_json'))  db.exec("ALTER TABLE users ADD COLUMN stats_perso_json TEXT");
  if (!userCols3.includes('services_perso'))    db.exec("ALTER TABLE users ADD COLUMN services_perso TEXT");
  if (!userCols3.includes('zones_json'))        db.exec("ALTER TABLE users ADD COLUMN zones_json TEXT");
  if (!userCols3.includes('reseaux_json'))      db.exec("ALTER TABLE users ADD COLUMN reseaux_json TEXT");
  if (!userCols3.includes('annee_debut'))       db.exec("ALTER TABLE users ADD COLUMN annee_debut INTEGER");
  if (!userCols3.includes('assistant_actif'))   db.exec("ALTER TABLE users ADD COLUMN assistant_actif INTEGER DEFAULT 1");

  // ── Registre unique des collectivités : identité territoriale ──
  if (!userCols3.includes('identifiant_territorial')) db.exec("ALTER TABLE users ADD COLUMN identifiant_territorial TEXT");
  db.exec(`CREATE TABLE IF NOT EXISTS collectivite_journal (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    collectivite_id INTEGER NOT NULL,
    action TEXT NOT NULL,
    detail TEXT,
    created_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(collectivite_id) REFERENCES users(id)
  )`);

  /* Journal d'administration du module d'affiliation (2026-07-27) — même modèle que
     collectivite_journal. Alimenté uniquement sur fin d'affiliation (seul cas demandé
     par la spec pour un historique consultable par l'organisation). */
  db.exec(`CREATE TABLE IF NOT EXISTS initiative_journal (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    initiative_id INTEGER NOT NULL,
    action TEXT NOT NULL,
    detail TEXT,
    created_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(initiative_id) REFERENCES initiatives(id)
  )`);

  // ── Catalogues (regroupement des articles de la Vitrine) ──
  const prodCols3 = db.prepare('PRAGMA table_info(produits_vitrine)').all().map(c=>c.name);
  if (prodCols3.length && !prodCols3.includes('catalogue_id')) db.exec("ALTER TABLE produits_vitrine ADD COLUMN catalogue_id INTEGER");

  // ── Paiement réel Boutique (Stripe Checkout, même modèle que la Billetterie) ──
  // Colonne séparée `paiement_statut` (sans CHECK) plutôt que d'élargir le CHECK de `statut`,
  // pour ne jamais avoir à recréer la table (SQLite ne supporte pas ALTER d'un CHECK existant).
  const cmdCols2 = db.prepare('PRAGMA table_info(commandes_vitrine)').all().map(c=>c.name);
  if (cmdCols2.length) {
    if (!cmdCols2.includes('paiement_statut'))  db.exec("ALTER TABLE commandes_vitrine ADD COLUMN paiement_statut TEXT DEFAULT 'aucun'");
    if (!cmdCols2.includes('montant_total'))    db.exec("ALTER TABLE commandes_vitrine ADD COLUMN montant_total REAL");
    if (!cmdCols2.includes('stripe_session_id')) db.exec("ALTER TABLE commandes_vitrine ADD COLUMN stripe_session_id TEXT");
  }
  const wtCols = db.prepare('PRAGMA table_info(wallet_transactions)').all().map(c=>c.name);
  if (wtCols.length && !wtCols.includes('commande_vitrine_id')) db.exec("ALTER TABLE wallet_transactions ADD COLUMN commande_vitrine_id INTEGER");
  if (wtCols.length && !wtCols.includes('adhesion_paiement_id')) db.exec("ALTER TABLE wallet_transactions ADD COLUMN adhesion_paiement_id INTEGER");

  // ── Média de présentation (photo ou courte vidéo ≤60s) pour une formule d'adhésion ──
  const adhFCols = db.prepare('PRAGMA table_info(adhesion_formules)').all().map(c=>c.name);
  if (adhFCols.length) {
    if (!adhFCols.includes('media_type'))            db.exec("ALTER TABLE adhesion_formules ADD COLUMN media_type TEXT");
    if (!adhFCols.includes('media_url'))             db.exec("ALTER TABLE adhesion_formules ADD COLUMN media_url TEXT");
    if (!adhFCols.includes('media_duree_secondes'))  db.exec("ALTER TABLE adhesion_formules ADD COLUMN media_duree_secondes INTEGER");
    /* Liste de stockage des participants (module Réseau professionnel) : à chaque adhésion/cotisation
       validée, le participant est automatiquement ajouté à cette liste (registre officiel réutilisable). */
    if (!adhFCols.includes('liste_stockage_id'))     db.exec("ALTER TABLE adhesion_formules ADD COLUMN liste_stockage_id INTEGER REFERENCES listes_diffusion(id) ON DELETE SET NULL");
    /* Mode de validité (tâche #76) : 'individuel' (défaut, comportement historique — la
       validité de chaque adhérent part de sa propre date d'adhésion) ou 'collectif' (tous
       les adhérents de cette formule partagent la même période, ex. "année scolaire
       2026-2027", définie une fois par l'association). */
    if (!adhFCols.includes('mode_validite'))         db.exec("ALTER TABLE adhesion_formules ADD COLUMN mode_validite TEXT DEFAULT 'individuel'");
    if (!adhFCols.includes('periode_collective_debut')) db.exec("ALTER TABLE adhesion_formules ADD COLUMN periode_collective_debut TEXT");
    if (!adhFCols.includes('periode_collective_fin'))   db.exec("ALTER TABLE adhesion_formules ADD COLUMN periode_collective_fin TEXT");
    /* Module Adhésions — incrément 2 (2026-08-07) : formulaire personnalisable. texte_intro/
       conditions_adhesion/reglement_pdf_url/statuts_pdf_url alimentent l'écran public avant
       paiement ; champs_config_json = { cle_champ_standard: 'obligatoire'|'facultatif'|
       'desactive' } pour le catalogue de champs prédéfini (ADHESION_CHAMPS_STANDARD,
       server/index.js) ; champs_custom_json = [{ id, label, mode }] pour les champs propres
       à l'association (ex. "Numéro de licence sportive"). */
    if (!adhFCols.includes('texte_intro'))           db.exec("ALTER TABLE adhesion_formules ADD COLUMN texte_intro TEXT");
    if (!adhFCols.includes('conditions_adhesion'))   db.exec("ALTER TABLE adhesion_formules ADD COLUMN conditions_adhesion TEXT");
    if (!adhFCols.includes('reglement_pdf_url'))     db.exec("ALTER TABLE adhesion_formules ADD COLUMN reglement_pdf_url TEXT");
    if (!adhFCols.includes('statuts_pdf_url'))       db.exec("ALTER TABLE adhesion_formules ADD COLUMN statuts_pdf_url TEXT");
    /* Règlement intérieur rédigé directement dans le formulaire (2026-10-08, demande explicite) : texte affiché aux personnes qui adhèrent,
       en plus du PDF facultatif reglement_pdf_url. */
    if (!adhFCols.includes('reglement_interieur_texte')) db.exec("ALTER TABLE adhesion_formules ADD COLUMN reglement_interieur_texte TEXT");
    /* Rubriques personnalisables du formulaire d'adhésion (2026-10-08, demande explicite) : { titres:{intro,conditions,reglement}, extra:[{titre,texte}] } —
       titres renommés des 3 blocs de texte + rubriques ajoutées avec leur propre titre. NULL = titres par défaut, aucune rubrique en plus. */
    if (!adhFCols.includes('rubriques_json'))        db.exec("ALTER TABLE adhesion_formules ADD COLUMN rubriques_json TEXT");
    /* Rappels de renouvellement propres à la formule (2026-10-08, demande explicite) : { jours:[30,7,0,-1], canal:'email'|'notification'|'les_deux' }.
       NULL = la formule reprend les réglages généraux de l'association (initiatives.adhesion_relances_jours) et le canal « les deux ». */
    if (!adhFCols.includes('relances_config_json'))      db.exec("ALTER TABLE adhesion_formules ADD COLUMN relances_config_json TEXT");
    if (!adhFCols.includes('champs_config_json'))    db.exec("ALTER TABLE adhesion_formules ADD COLUMN champs_config_json TEXT DEFAULT '{}'");
    if (!adhFCols.includes('champs_custom_json'))    db.exec("ALTER TABLE adhesion_formules ADD COLUMN champs_custom_json TEXT DEFAULT '[]'");
    /* Module Adhésions — cahier des charges 2026-08-06, incrément 1 : durée personnalisée en
       mode "Durée glissante" (duree_valeur/duree_unite/duree_illimitee, prioritaires sur
       l'ancienne durée déduite de type_contribution — NULL = comportement historique inchangé
       pour les formules existantes), renouvellement automatique de la campagne en mode
       "Calendrier fixe" (renouvellement_auto_collectif), et places limitées (max_adherents,
       NULL = illimité). */
    if (!adhFCols.includes('duree_valeur'))          db.exec("ALTER TABLE adhesion_formules ADD COLUMN duree_valeur INTEGER");
    if (!adhFCols.includes('duree_unite'))           db.exec("ALTER TABLE adhesion_formules ADD COLUMN duree_unite TEXT DEFAULT 'mois'");
    if (!adhFCols.includes('duree_illimitee'))       db.exec("ALTER TABLE adhesion_formules ADD COLUMN duree_illimitee INTEGER DEFAULT 0");
    if (!adhFCols.includes('renouvellement_auto_collectif')) db.exec("ALTER TABLE adhesion_formules ADD COLUMN renouvellement_auto_collectif INTEGER DEFAULT 0");
    if (!adhFCols.includes('max_adherents'))         db.exec("ALTER TABLE adhesion_formules ADD COLUMN max_adherents INTEGER");
    /* Adhésion officielle de l'association (2026-09-28, demande explicite, capture à l'appui) :
       une seule formule peut porter ce statut par initiative (contrainte appliquée côté
       serveur, pas ici) — c'est elle, et elle seule, que le bouton public "Adhérer à
       l'initiative" cible désormais directement (les autres formules restent réservées à un
       usage interne/ciblé, ex. liées à un événement précis). */
    if (!adhFCols.includes('est_officielle'))        db.exec("ALTER TABLE adhesion_formules ADD COLUMN est_officielle INTEGER DEFAULT 0");
    /* Adhésion gratuite automatique (2026-10-09, demande explicite) : formule créée UNIQUEMENT quand l'association active l'interrupteur du module Adhésions (jamais automatiquement),
       distincte d'une vraie formule créée plus tard. Tant qu'elle est active elle est aussi l'adhésion officielle (c'est elle que cible le bouton « Adhérer à l'initiative »). */
    if (!adhFCols.includes('est_gratuite_auto'))     db.exec("ALTER TABLE adhesion_formules ADD COLUMN est_gratuite_auto INTEGER DEFAULT 0");
  }

  /* Rappels propres à UNE fiche d'adhérent ajoutée manuellement (2026-10-09, demande explicite :
     « réglage propre à la fiche ») — peut diverger du réglage de la formule. NULL = la fiche
     suit les réglages de sa formule (comportement historique inchangé pour toutes les fiches
     existantes et celles créées en libre-service). */
  const adhMCols = db.prepare('PRAGMA table_info(adhesion_membres)').all().map(c => c.name);
  if (adhMCols.length) {
    if (!adhMCols.includes('relances_jours_json')) db.exec("ALTER TABLE adhesion_membres ADD COLUMN relances_jours_json TEXT");
    if (!adhMCols.includes('relances_canal'))      db.exec("ALTER TABLE adhesion_membres ADD COLUMN relances_canal TEXT");
  }

  /* Réglages par défaut du PROCHAIN ajout manuel d'un adhérent (2026-10-09, demande explicite) :
     { mode_validite, duree_valeur, duree_unite, periode_collective_debut, periode_collective_fin,
       relances_jours, relances_canal }. Posé une seule fois — la première fois qu'un ajout manuel
     précise ces réglages — puis jamais réécrit, même si un ajout suivant les modifie pour SA
     propre fiche : « le premier... reste la norme » (demande explicite), seul le pré-remplissage
     du formulaire change à chaque ajout, pas ce qui est mémorisé comme standard. */
  const initCols8 = db.prepare('PRAGMA table_info(initiatives)').all().map(c => c.name);
  if (!initCols8.includes('adh_manuel_defaut_json')) db.exec("ALTER TABLE initiatives ADD COLUMN adh_manuel_defaut_json TEXT");
}

/* ── Boutique de la Vitrine (produits/services, max 20 par initiative) ── */
db.exec(`
  CREATE TABLE IF NOT EXISTS produits_vitrine (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    initiative_id INTEGER NOT NULL,
    nom TEXT NOT NULL,
    description TEXT,
    prix REAL,
    devise TEXT DEFAULT 'EUR',
    disponible INTEGER DEFAULT 1,
    statut TEXT DEFAULT 'disponible',
    date_retour TEXT,
    reference TEXT,
    categorie TEXT,
    photos_json TEXT DEFAULT '[]',
    ordre INTEGER DEFAULT 0,
    created_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(initiative_id) REFERENCES initiatives(id)
  );

  CREATE TABLE IF NOT EXISTS catalogues_vitrine (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    initiative_id INTEGER NOT NULL,
    nom TEXT NOT NULL,
    description TEXT,
    image_url TEXT,
    categorie TEXT,
    statut TEXT DEFAULT 'visible' CHECK(statut IN ('visible','masque')),
    ordre INTEGER DEFAULT 0,
    created_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(initiative_id) REFERENCES initiatives(id)
  );

  CREATE TABLE IF NOT EXISTS produit_alertes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    produit_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    notifie INTEGER DEFAULT 0,
    created_at TEXT DEFAULT (datetime('now')),
    UNIQUE(produit_id, user_id),
    FOREIGN KEY(produit_id) REFERENCES produits_vitrine(id),
    FOREIGN KEY(user_id) REFERENCES users(id)
  );

  CREATE TABLE IF NOT EXISTS commandes_vitrine (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    produit_id INTEGER NOT NULL,
    initiative_id INTEGER NOT NULL,
    acheteur_id INTEGER NOT NULL,
    publication_id INTEGER,
    message TEXT,
    quantite INTEGER DEFAULT 1,
    statut TEXT DEFAULT 'en_attente' CHECK(statut IN ('en_attente','traitee','annulee')),
    created_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(produit_id) REFERENCES produits_vitrine(id),
    FOREIGN KEY(initiative_id) REFERENCES initiatives(id),
    FOREIGN KEY(acheteur_id) REFERENCES users(id)
  );

  /* ── Demandes de devis (2026-09-07) — module « 📩 Demander un devis » ──
     Table dédiée plutôt que conversations/messages : conversations.user1_id/user2_id ET
     messages.sender_id sont NOT NULL (FK vers users), donc structurellement incapables
     d'accueillir un demandeur SANS compte. Cette table est la source de vérité pour TOUTE
     demande (connectée ou invité) ; conversation_id n'est renseigné que pour un demandeur
     connecté, où une vraie conversation (contexte='vitrine', même mécanique que le bouton
     "Contacter le vendeur" existant) est créée en plus, pour que la messagerie existante reste
     l'unique fil de discussion réel. produit_nom/produit_reference sont un instantané figé au
     moment de la demande : la demande doit rester consultable même si le produit est ensuite
     supprimé/désactivé (produit_id devient alors la seule trace, nullable à dessein).
     statut : pas de contrainte CHECK — volontaire, voir STATUTS_DEVIS/STATUT_TRANSITIONS_DEVIS
     dans server/index.js (même choix que STATUTS_PROJETS_DA, pour rester extensible sans
     migration destructive, cf. cahier des charges point 7 et 22 : Devis → Commande → Facture
     pourra s'ajouter plus tard en pure extension de ce tableau JS).
     guest_access_token_hash : colonne réservée, INUTILISÉE en v1 — si un accès sécurisé direct
     pour l'invité est construit plus tard, réutiliser exactement le mécanisme déjà éprouvé de
     server/cagnotte-invitations.js (token aléatoire, seul le hash SHA-256 est stocké). */
  CREATE TABLE IF NOT EXISTS devis_demandes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    vitrine_id INTEGER NOT NULL,
    produit_id INTEGER,
    produit_nom TEXT NOT NULL,
    produit_reference TEXT,
    owner_id INTEGER NOT NULL,
    conversation_id INTEGER,
    requester_user_id INTEGER,
    requester_first_name TEXT,
    requester_last_name TEXT,
    requester_email TEXT NOT NULL,
    requester_phone TEXT,
    quantity INTEGER,
    desired_date TEXT,
    description TEXT,
    dimensions TEXT,
    additional_information TEXT,
    attachment_url TEXT,
    attachment_nom TEXT,
    extra_fields_json TEXT DEFAULT '{}',
    statut TEXT DEFAULT 'nouvelle',
    guest_access_token_hash TEXT,
    created_at TEXT DEFAULT (datetime('now')),
    updated_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(vitrine_id) REFERENCES initiatives(id),
    FOREIGN KEY(produit_id) REFERENCES produits_vitrine(id) ON DELETE SET NULL,
    FOREIGN KEY(owner_id) REFERENCES users(id),
    FOREIGN KEY(conversation_id) REFERENCES conversations(id),
    FOREIGN KEY(requester_user_id) REFERENCES users(id)
  );

  /* Journal de réponses pour une demande de devis dont le demandeur N'A PAS de compte
     (devis_demandes.conversation_id IS NULL). Ce n'est délibérément PAS un deuxième système
     de messagerie : pas de liste de conversations, pas de lu/non-lu, pas de fil général — un
     simple journal append-only propre à UNE demande, dont la seule raison d'être est de
     combler l'absence de ligne users côté invité. Le parcours connecté n'y touche jamais :
     il passe entièrement par messages/conversations existants. */
  CREATE TABLE IF NOT EXISTS devis_reponses (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    devis_demande_id INTEGER NOT NULL,
    auteur_role TEXT NOT NULL CHECK(auteur_role IN ('owner','guest')),
    auteur_user_id INTEGER,
    contenu TEXT,
    fichier_url TEXT,
    fichier_nom TEXT,
    created_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(devis_demande_id) REFERENCES devis_demandes(id),
    FOREIGN KEY(auteur_user_id) REFERENCES users(id)
  );


  -- Avis clients sur une vitrine (un avis par utilisateur et par initiative)
  CREATE TABLE IF NOT EXISTS vitrine_avis (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    initiative_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    note INTEGER NOT NULL CHECK(note BETWEEN 1 AND 5),
    commentaire TEXT,
    created_at TEXT DEFAULT (datetime('now')),
    UNIQUE(initiative_id, user_id),
    FOREIGN KEY(initiative_id) REFERENCES initiatives(id),
    FOREIGN KEY(user_id) REFERENCES users(id)
  );

  -- Signalement d'un avis client (motif + notification à l'admin, comme pour les publications)
  CREATE TABLE IF NOT EXISTS vitrine_avis_signalements (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    avis_id INTEGER NOT NULL,
    reporter_id INTEGER NOT NULL,
    motif TEXT NOT NULL,
    created_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(avis_id) REFERENCES vitrine_avis(id),
    FOREIGN KEY(reporter_id) REFERENCES users(id)
  );

  -- Arguments "Pourquoi nous choisir" (icône + titre + description, réordonnables)
  CREATE TABLE IF NOT EXISTS vitrine_arguments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    initiative_id INTEGER NOT NULL,
    icone TEXT DEFAULT '✔️',
    titre TEXT NOT NULL,
    description TEXT,
    ordre INTEGER DEFAULT 0,
    FOREIGN KEY(initiative_id) REFERENCES initiatives(id)
  );

  -- Promotions du mois (jusqu'à 3 actives simultanément, expiration automatique par date)
  CREATE TABLE IF NOT EXISTS vitrine_promotions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    initiative_id INTEGER NOT NULL,
    produit_id INTEGER,
    titre TEXT NOT NULL,
    description TEXT,
    photo_url TEXT,
    prix_initial REAL,
    prix_promo REAL NOT NULL,
    date_debut TEXT,
    date_fin TEXT NOT NULL,
    created_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(initiative_id) REFERENCES initiatives(id),
    FOREIGN KEY(produit_id) REFERENCES produits_vitrine(id)
  );

  CREATE TABLE IF NOT EXISTS vitrine_publications (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    initiative_id INTEGER NOT NULL,
    produit_id INTEGER,
    titre TEXT NOT NULL,
    description TEXT,
    prix REAL,
    promo TEXT,
    medias_json TEXT DEFAULT '[]',
    media_bg TEXT,
    cta_type TEXT DEFAULT 'aucun',
    statut TEXT DEFAULT 'publie',
    vues INTEGER DEFAULT 0,
    partages INTEGER DEFAULT 0,
    clics_fiche INTEGER DEFAULT 0,
    ordre INTEGER DEFAULT 0,
    created_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(initiative_id) REFERENCES initiatives(id),
    FOREIGN KEY(produit_id) REFERENCES produits_vitrine(id)
  );

  CREATE TABLE IF NOT EXISTS vitrine_pub_reactions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    publication_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    created_at TEXT DEFAULT (datetime('now')),
    UNIQUE(publication_id, user_id),
    FOREIGN KEY(publication_id) REFERENCES vitrine_publications(id),
    FOREIGN KEY(user_id) REFERENCES users(id)
  );

  CREATE TABLE IF NOT EXISTS vitrine_pub_commentaires (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    publication_id INTEGER NOT NULL,
    auteur_id INTEGER,
    auteur_nom TEXT NOT NULL,
    contenu TEXT NOT NULL,
    created_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(publication_id) REFERENCES vitrine_publications(id)
  );

  -- Comptes Stripe Connect des initiatives (paiements marketplace, commission plateforme)
  CREATE TABLE IF NOT EXISTS stripe_connect_accounts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    initiative_id INTEGER NOT NULL UNIQUE,
    stripe_account_id TEXT NOT NULL UNIQUE,
    -- Type de compte déclaré à Stripe : 'individual' (particulier) ou 'company' (structure) — 2026-12-03,
    -- ouverture de l'encaissement aux particuliers. NULL = compte créé AVANT cette ouverture, donc
    -- forcément 'company' (seule valeur jamais envoyée jusque-là) : tout le code lit NULL comme 'company'.
    -- Jamais écrit depuis le navigateur : à la création d'après ce qui est réellement envoyé à Stripe,
    -- puis resynchronisé depuis le webhook account.updated, qui est la source autoritative.
    business_type TEXT,
    statut TEXT DEFAULT 'pending' CHECK(statut IN ('pending','active','restricted','rejected')),
    charges_enabled INTEGER DEFAULT 0,
    payouts_enabled INTEGER DEFAULT 0,
    details_submitted INTEGER DEFAULT 0,
    created_at TEXT DEFAULT (datetime('now')),
    updated_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(initiative_id) REFERENCES initiatives(id)
  );

  -- Journal des demandes de modification du compte bancaire (2026-12-17) : qui a ouvert l'espace Stripe
  -- pour changer son RIB, quand, depuis quelle adresse. Aucune coordonnée bancaire ici, jamais : seulement
  -- la trace de la demande (changer de RIB est le geste classique d'un détournement de fonds).
  CREATE TABLE IF NOT EXISTS connect_rib_journal (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    initiative_id INTEGER NOT NULL,
    user_id INTEGER,
    action TEXT NOT NULL,
    ip TEXT,
    created_at TEXT DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS idx_connect_rib_journal_init ON connect_rib_journal(initiative_id, created_at);

  -- Comptes vendeurs PayPal (Partner Referrals), même rôle que stripe_connect_accounts ci-dessus
  -- (2026-11-02) : scaffolding posé en attendant l'agrément Partenaire PayPal de Diaspo'Actif —
  -- voir server/paypal-partner.js, inerte tant que PAYPAL_PARTNER_ID n'est pas configuré.
  CREATE TABLE IF NOT EXISTS paypal_connect_accounts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    initiative_id INTEGER NOT NULL UNIQUE,
    merchant_id_paypal TEXT,
    tracking_id TEXT,
    payments_receivable INTEGER DEFAULT 0,
    email_confirmed INTEGER DEFAULT 0,
    statut TEXT DEFAULT 'pending' CHECK(statut IN ('pending','active','restricted')),
    created_at TEXT DEFAULT (datetime('now')),
    updated_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(initiative_id) REFERENCES initiatives(id)
  );

  -- Paiement mobile (Mobile Money) — état de la connexion de chaque initiative (2026-12-20). Table prête avant l'intégration
  -- de l'opérateur : l'onglet « Paiement mobile » du Centre de réception admin la lit et se remplira à l'ouverture.
  -- Aucun numéro de téléphone ni identifiant de compte ici : seulement l'opérateur et l'état.
  CREATE TABLE IF NOT EXISTS mobile_money_comptes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    initiative_id INTEGER NOT NULL UNIQUE,
    operateur TEXT,
    statut TEXT DEFAULT 'pending' CHECK(statut IN ('pending','active','restricted')),
    created_at TEXT DEFAULT (datetime('now')),
    updated_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(initiative_id) REFERENCES initiatives(id)
  );

  -- Journal d'audit des vérifications d'identité (aucun document stocké — uniquement le statut/dates)
  CREATE TABLE IF NOT EXISTS identity_verifications_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER,
    initiative_id INTEGER,
    stripe_session_id TEXT NOT NULL,
    type TEXT NOT NULL CHECK(type IN ('personne','organisation')),
    statut TEXT NOT NULL CHECK(statut IN ('requires_input','processing','verified','canceled')),
    created_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(user_id) REFERENCES users(id),
    FOREIGN KEY(initiative_id) REFERENCES initiatives(id)
  );

  -- Centre Financier : demandes de retrait (Stripe Transfer réel vers le compte Connect de l'utilisateur)
  CREATE TABLE IF NOT EXISTS retraits (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    montant REAL NOT NULL,
    devise TEXT DEFAULT 'EUR',
    statut TEXT DEFAULT 'demande' CHECK(statut IN ('demande','traite','echoue')),
    stripe_transfer_id TEXT,
    erreur_msg TEXT,
    created_at TEXT DEFAULT (datetime('now')),
    traite_at TEXT,
    FOREIGN KEY(user_id) REFERENCES users(id)
  );

  -- Retraits de la commission plateforme (2026-08-08) — distinct de la table "retraits" (qui
  -- sert aux associations, via Stripe Transfer vers leur compte Connect). Ici, il n'y a pas de
  -- compte Connect : la commission Diaspo'Actif reste sur le solde Stripe principal de la
  -- plateforme, et le retrait se fait par un vrai Stripe Payout direct vers la banque de
  -- Diaspo'Actif (le compte configuré dans Paramètres > Comptes bancaires de Stripe).
  CREATE TABLE IF NOT EXISTS commission_retraits (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    montant REAL NOT NULL,
    devise TEXT DEFAULT 'EUR',
    statut TEXT DEFAULT 'demande' CHECK(statut IN ('demande','traite','echoue')),
    stripe_payout_id TEXT,
    erreur_msg TEXT,
    admin_user_id INTEGER,
    created_at TEXT DEFAULT (datetime('now')),
    traite_at TEXT,
    FOREIGN KEY(admin_user_id) REFERENCES users(id)
  );

  -- Centre Financier : préférences de l'utilisateur
  CREATE TABLE IF NOT EXISTS wallet_settings (
    user_id INTEGER PRIMARY KEY,
    devise_preferee TEXT DEFAULT 'EUR',
    frequence_auto TEXT DEFAULT 'manuel' CHECK(frequence_auto IN ('manuel','hebdomadaire','mensuel')),
    seuil_auto REAL DEFAULT 0,
    notifications INTEGER DEFAULT 1,
    FOREIGN KEY(user_id) REFERENCES users(id)
  );

  -- Centre Financier : ledger générique multi-modules (boutique, cotisations, dons, services...)
  -- Distinct de wallet_transactions (billetterie, historique déjà en production) pour ne jamais y toucher.
  -- user_id = vendeur/bénéficiaire (comme wallet_transactions.beneficiaire_id), PAS l'acheteur —
  -- NULL pour un revenu 100% plateforme sans vendeur (Koffi, abonnements/accréditations).
  CREATE TABLE IF NOT EXISTS wallet_ledger (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER,
    module TEXT NOT NULL,
    source_id INTEGER,
    source_label TEXT,
    payeur_user_id INTEGER,
    payeur_nom TEXT,
    payeur_email TEXT,
    montant_brut REAL NOT NULL,
    commission REAL DEFAULT 0,
    frais_prestataire REAL DEFAULT 0,
    montant_net REAL NOT NULL,
    devise TEXT DEFAULT 'EUR',
    statut TEXT DEFAULT 'valide' CHECK(statut IN ('en_attente','valide','rembourse','annule','echoue')),
    numero_recu TEXT,
    moyen_paiement TEXT,
    created_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(user_id) REFERENCES users(id)
  );
`);

/* Migration self-heal : wallet_ledger a gagné payeur_user_id/payeur_email/numero_recu/moyen_paiement,
   user_id est devenu nullable, et le statut 'echoue' a été ajouté au CHECK (registre universel des
   paiements, succès ET échecs, tous modules). SQLite ne permet pas de retirer/élargir un CHECK via
   ALTER TABLE : on ne recrée la table que si l'ancienne contrainte est détectée (même recette que
   adhesion_relances.niveau ci-dessus) — table jamais alimentée en production avant cette
   fonctionnalité, donc aucune perte possible même dans le pire cas. */
try {
  const wlCols = db.prepare('PRAGMA table_info(wallet_ledger)').all().map(c=>c.name);
  if (wlCols.length && !wlCols.includes('payeur_user_id')) db.exec("ALTER TABLE wallet_ledger ADD COLUMN payeur_user_id INTEGER");
  if (wlCols.length && !wlCols.includes('payeur_email'))   db.exec("ALTER TABLE wallet_ledger ADD COLUMN payeur_email TEXT");
  if (wlCols.length && !wlCols.includes('numero_recu'))    db.exec("ALTER TABLE wallet_ledger ADD COLUMN numero_recu TEXT");
  if (wlCols.length && !wlCols.includes('moyen_paiement')) db.exec("ALTER TABLE wallet_ledger ADD COLUMN moyen_paiement TEXT");
  const ancienneWL = db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='wallet_ledger'").get();
  if (ancienneWL && !/'echoue'/.test(ancienneWL.sql)) {
    db.exec("ALTER TABLE wallet_ledger RENAME TO wallet_ledger_migration_tmp");
    db.exec(`CREATE TABLE IF NOT EXISTS wallet_ledger (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER,
      module TEXT NOT NULL,
      source_id INTEGER,
      source_label TEXT,
      payeur_user_id INTEGER,
      payeur_nom TEXT,
      payeur_email TEXT,
      montant_brut REAL NOT NULL,
      commission REAL DEFAULT 0,
      frais_prestataire REAL DEFAULT 0,
      montant_net REAL NOT NULL,
      devise TEXT DEFAULT 'EUR',
      statut TEXT DEFAULT 'valide' CHECK(statut IN ('en_attente','valide','rembourse','annule','echoue')),
      numero_recu TEXT,
      moyen_paiement TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY(user_id) REFERENCES users(id)
    )`);
    db.exec(`INSERT INTO wallet_ledger (id,user_id,module,source_id,source_label,payeur_nom,montant_brut,commission,frais_prestataire,montant_net,devise,statut,created_at)
              SELECT id,user_id,module,source_id,source_label,payeur_nom,montant_brut,commission,frais_prestataire,montant_net,devise,statut,created_at FROM wallet_ledger_migration_tmp`);
    db.exec("DROP TABLE wallet_ledger_migration_tmp");
  }
} catch (e) { console.error('[migration wallet_ledger]', e.message); }

/* Objectifs financiers (tableau de bord admin Finances, 2026-12-08) — seule donnée "saisie" du
   module Finances (lecture des autres), car il n'existe aucune façon de "lire" une cible jamais
   fixée. mois=NULL pour un objectif annuel. */
db.exec(`
  CREATE TABLE IF NOT EXISTS finance_objectifs (
    id INTEGER PRIMARY KEY,
    type TEXT CHECK(type IN ('mensuel','annuel')),
    annee INTEGER NOT NULL,
    mois INTEGER,
    montant_cible REAL NOT NULL,
    devise TEXT DEFAULT 'EUR',
    defini_par INTEGER,
    updated_at TEXT
  );
  CREATE UNIQUE INDEX IF NOT EXISTS idx_finance_objectifs_periode ON finance_objectifs(type, annee, mois);
`);

/* ═══════════════════════════════════════════════
   MODULE PUBLICITÉ (régie publicitaire) — Tables
   ═══════════════════════════════════════════════ */
db.exec(`
  CREATE TABLE IF NOT EXISTS publicites (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    media_type TEXT NOT NULL DEFAULT 'image',
    media_url TEXT,
    thumbnail_url TEXT,
    titre TEXT NOT NULL,
    description TEXT,
    cta TEXT DEFAULT 'En savoir plus',
    lien_url TEXT,
    duree_jours INTEGER DEFAULT 7,
    cible_pays TEXT DEFAULT '[]',
    cible_langue TEXT DEFAULT '[]',
    cible_interet TEXT DEFAULT '[]',
    emplacements TEXT DEFAULT '["homepage_feed"]',
    statut TEXT NOT NULL DEFAULT 'pending_admin',
    motif_rejet TEXT,
    nb_impressions INTEGER DEFAULT 0,
    nb_clics INTEGER DEFAULT 0,
    nb_video_views INTEGER DEFAULT 0,
    nb_full_video_views INTEGER DEFAULT 0,
    date_debut TEXT,
    date_fin TEXT,
    created_at TEXT DEFAULT (datetime('now')),
    updated_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(user_id) REFERENCES users(id)
  );

  CREATE TABLE IF NOT EXISTS pub_abonnements (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL UNIQUE,
    plan TEXT NOT NULL,
    statut TEXT NOT NULL DEFAULT 'en_attente_paiement',
    payment_mode TEXT DEFAULT 'annuel',
    credits_restants INTEGER DEFAULT 0,
    credits_reset_le TEXT,
    stripe_customer_id TEXT,
    stripe_subscription_id TEXT,
    grace_until TEXT,
    created_at TEXT DEFAULT (datetime('now')),
    updated_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(user_id) REFERENCES users(id)
  );
`);

/* ═══════════════════════════════════════════════
   MODULE CRM (comptes Initiative) — Tables (2026-09-07)
   ═══════════════════════════════════════════════
   Un seul module CRM, plusieurs sous-modules internes. Pas de duplication de ce qui existe
   déjà (produits_vitrine, events, publicites, conversations/messages, devis_demandes) — ces
   4 tables ne couvrent QUE ce qui n'a nulle part d'équivalent : un carnet de contacts propre
   à l'initiative, un statut de pipeline commercial, des opportunités chiffrées, et des tâches.
   Toutes rattachées à initiative_id (même convention que produits_vitrine/catalogues_vitrine),
   jamais à owner_user_id directement — la vérification de propriété se fait en resolvant
   l'initiative de l'utilisateur connecté, exactement comme pour la vitrine/les produits. */
db.exec(`
  /* Carnet de contacts du CRM. linked_user_id (optionnel) rattache un contact à un compte
     Diaspo'Actif existant quand on le connaît, pour ne PAS dupliquer son profil (nom/ville/
     photo restent lus depuis users si linked_user_id est renseigné — voir server/index.js) ;
     un contact "externe" (jamais inscrit) n'a que les champs saisis ici. Distincte à dessein
     de adhesion_membres (couplée aux cotisations) et listes_diffusion_contacts (carnet
     d'adresses minimal, sans société/notes/relation) — aucune des deux ne convient à un
     usage commercial générique. */
  CREATE TABLE IF NOT EXISTS crm_contacts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    initiative_id INTEGER NOT NULL,
    linked_user_id INTEGER,
    nom TEXT NOT NULL,
    prenom TEXT,
    email TEXT,
    telephone TEXT,
    ville TEXT,
    pays TEXT,
    societe TEXT,
    fonction TEXT,
    relation TEXT NOT NULL DEFAULT 'autre' CHECK(relation IN ('prospect','client','partenaire','autre')),
    notes TEXT,
    source TEXT,
    devis_demande_id INTEGER,
    tags_json TEXT DEFAULT '[]',
    created_by INTEGER,
    created_at TEXT DEFAULT (datetime('now')),
    updated_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(initiative_id) REFERENCES initiatives(id),
    FOREIGN KEY(linked_user_id) REFERENCES users(id),
    FOREIGN KEY(created_by) REFERENCES users(id)
  );

  /* Statut d'un contact dans le tunnel commercial (sous-module "🎯 Prospects", vues Tableau/
     Kanban) — UNE ligne par contact (UNIQUE), pas un historique : déplacer un prospect entre
     colonnes du kanban MET À JOUR sa ligne, il ne s'agit pas de dupliquer contact+prospect en
     deux fiches séparées (décision actée avec l'utilisateur, 2026-09-07). */
  CREATE TABLE IF NOT EXISTS crm_pipeline (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    contact_id INTEGER NOT NULL UNIQUE,
    initiative_id INTEGER NOT NULL,
    statut TEXT NOT NULL DEFAULT 'nouveau' CHECK(statut IN ('nouveau','contacte','interesse','devis_envoye','negociation','gagne','perdu')),
    valeur_potentielle REAL,
    devise TEXT DEFAULT 'EUR',
    produit_service TEXT,
    derniere_interaction_at TEXT,
    prochaine_action TEXT,
    prochaine_action_date TEXT,
    ordre INTEGER DEFAULT 0,
    created_at TEXT DEFAULT (datetime('now')),
    updated_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(contact_id) REFERENCES crm_contacts(id) ON DELETE CASCADE,
    FOREIGN KEY(initiative_id) REFERENCES initiatives(id)
  );

  /* Opportunité commerciale (sous-module "💼 Opportunités") — plus détaillée qu'une entrée de
     pipeline, liaisons optionnelles vers les modules déjà existants plutôt que dupliquer leurs
     données (produit, événement, demande de devis, campagne). Nom volontairement différent de
     la table "opportunites" déjà existante (veille stratégique réservée aux collectivités,
     server/db.js:936 — aucun rapport, même mot mais domaine totalement différent). */
  CREATE TABLE IF NOT EXISTS crm_opportunites (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    initiative_id INTEGER NOT NULL,
    contact_id INTEGER,
    titre TEXT NOT NULL,
    valeur REAL,
    devise TEXT DEFAULT 'EUR',
    statut TEXT NOT NULL DEFAULT 'nouveau' CHECK(statut IN ('nouveau','contacte','interesse','devis_envoye','negociation','gagne','perdu')),
    probabilite INTEGER DEFAULT 50,
    date_prevue TEXT,
    prochaine_action TEXT,
    notes TEXT,
    lie_produit_id INTEGER,
    lie_event_id INTEGER,
    lie_devis_demande_id INTEGER,
    lie_campagne_id INTEGER,
    created_by INTEGER,
    created_at TEXT DEFAULT (datetime('now')),
    updated_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(initiative_id) REFERENCES initiatives(id),
    FOREIGN KEY(contact_id) REFERENCES crm_contacts(id) ON DELETE SET NULL,
    FOREIGN KEY(lie_produit_id) REFERENCES produits_vitrine(id) ON DELETE SET NULL,
    FOREIGN KEY(lie_event_id) REFERENCES events(id) ON DELETE SET NULL,
    FOREIGN KEY(lie_campagne_id) REFERENCES publicites(id) ON DELETE SET NULL,
    FOREIGN KEY(created_by) REFERENCES users(id)
  );

  /* Tâches professionnelles (sous-module "📋 Tâches") — aucun système générique équivalent
     ailleurs sur la plateforme (deal_tasks est scopé aux espaces "Deal" inter-initiatives,
     agenda_reminders aux événements d'agenda — confirmé avant construction). Liens
     optionnels vers les autres sous-modules CRM, jamais de duplication de leurs champs. */
  CREATE TABLE IF NOT EXISTS crm_taches (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    initiative_id INTEGER NOT NULL,
    titre TEXT NOT NULL,
    description TEXT,
    priorite TEXT NOT NULL DEFAULT 'normale' CHECK(priorite IN ('basse','normale','haute','urgente')),
    statut TEXT NOT NULL DEFAULT 'a_faire' CHECK(statut IN ('a_faire','en_cours','terminee','annulee')),
    date_echeance TEXT,
    heure_echeance TEXT,
    rappel_envoye INTEGER DEFAULT 0,
    contact_id INTEGER,
    opportunite_id INTEGER,
    devis_demande_id INTEGER,
    event_id INTEGER,
    campagne_id INTEGER,
    created_by INTEGER,
    created_at TEXT DEFAULT (datetime('now')),
    updated_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(initiative_id) REFERENCES initiatives(id),
    FOREIGN KEY(contact_id) REFERENCES crm_contacts(id) ON DELETE SET NULL,
    FOREIGN KEY(opportunite_id) REFERENCES crm_opportunites(id) ON DELETE SET NULL,
    FOREIGN KEY(event_id) REFERENCES events(id) ON DELETE SET NULL,
    FOREIGN KEY(campagne_id) REFERENCES publicites(id) ON DELETE SET NULL,
    FOREIGN KEY(created_by) REFERENCES users(id)
  );

  /* Collaborateurs CRM (2026-09-24, demande explicite : "crée une affiliation au CRM bien
     spécifique") — délibérément SÉPARÉE de initiative_membres (module "Affiliation" public,
     lié aux cotisations/adhésions, visible sur le profil du membre) : être collaborateur CRM
     n'a rien à voir avec être membre affilié publiquement d'une initiative, et l'inverse non
     plus — un salarié qui gère le CRM n'est pas forcément adhérent, un adhérent n'a pas
     forcément accès au CRM. Même PRINCIPE que l'affiliation (invitation → acceptation/refus,
     un statut, une notification) mais sa propre table pour ne jamais mélanger les deux usages.
     Un compte avec statut='accepte' obtient un accès restreint AU SEUL module CRM de cette
     initiative (voir crmInitOwner(), server/index.js) — jamais aux autres modules du tableau
     de bord (Vitrine, Cotisations...), réservés au propriétaire. */
  CREATE TABLE IF NOT EXISTS crm_collaborateurs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    initiative_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    fonction TEXT,
    statut TEXT NOT NULL DEFAULT 'en_attente' CHECK(statut IN ('en_attente','accepte','refuse','retire')),
    invited_by INTEGER,
    created_at TEXT DEFAULT (datetime('now')),
    updated_at TEXT DEFAULT (datetime('now')),
    UNIQUE(initiative_id, user_id),
    FOREIGN KEY(initiative_id) REFERENCES initiatives(id) ON DELETE CASCADE,
    FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY(invited_by) REFERENCES users(id)
  );
`);

/* ═══════════════════════════════════════════════
   MARACANA TRACKER (2026-10-17) — suivi des performances d'une association sportive.
   Tables génériques (utilisables par toute association sportive), nommées tracker_*.
   Règle : aucune personne mineure ne doit y figurer (attestation du bureau, voir majeur_atteste).
   ═══════════════════════════════════════════════ */
db.exec(`
  CREATE TABLE IF NOT EXISTS tracker_bureau (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    initiative_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    ajoute_par INTEGER,
    created_at TEXT DEFAULT (datetime('now')),
    UNIQUE(initiative_id, user_id),
    FOREIGN KEY(initiative_id) REFERENCES initiatives(id) ON DELETE CASCADE,
    FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
  );
  CREATE TABLE IF NOT EXISTS tracker_joueurs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    initiative_id INTEGER NOT NULL,
    user_id INTEGER,
    adhesion_membre_id INTEGER,
    nom TEXT NOT NULL,
    prenom TEXT,
    email TEXT,
    poste_habituel TEXT,
    poste_2 TEXT,
    majeur_atteste INTEGER NOT NULL DEFAULT 0,
    majeur_atteste_par INTEGER,
    majeur_atteste_le TEXT,
    actif INTEGER NOT NULL DEFAULT 1,
    created_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(initiative_id) REFERENCES initiatives(id) ON DELETE CASCADE
  );
  CREATE TABLE IF NOT EXISTS tracker_matchs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    initiative_id INTEGER NOT NULL,
    date_match TEXT NOT NULL,
    categorie TEXT NOT NULL DEFAULT 'match',
    cartons_json TEXT,
    seance_id INTEGER,
    equipe_a_id INTEGER,
    equipe_b_id INTEGER,
    ordre_seance INTEGER,
    equipe_a TEXT,
    equipe_b TEXT,
    adversaire TEXT,
    lieu TEXT,
    score_pour INTEGER,
    score_contre INTEGER,
    note_bureau TEXT,
    created_by INTEGER,
    created_at TEXT DEFAULT (datetime('now')),
    updated_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(initiative_id) REFERENCES initiatives(id) ON DELETE CASCADE
  );
  CREATE TABLE IF NOT EXISTS tracker_notes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    match_id INTEGER NOT NULL,
    joueur_id INTEGER NOT NULL,
    equipe TEXT,
    poste_joue TEXT,
    arrive_en_retard INTEGER NOT NULL DEFAULT 0,
    fp_bonus INTEGER NOT NULL DEFAULT 0,
    fp_points INTEGER NOT NULL DEFAULT 0,
    joga_bonito INTEGER NOT NULL DEFAULT 0,
    carton_rouge INTEGER NOT NULL DEFAULT 0,
    carton_jaune INTEGER NOT NULL DEFAULT 0,
    carton_vert INTEGER NOT NULL DEFAULT 0,
    carton_blanc INTEGER NOT NULL DEFAULT 0,
    buts INTEGER NOT NULL DEFAULT 0,
    passes INTEGER NOT NULL DEFAULT 0,
    fair_play INTEGER,
    observations TEXT,
    arrets INTEGER NOT NULL DEFAULT 0,
    buts_encaisses INTEGER NOT NULL DEFAULT 0,
    note_etoiles REAL,
    competences_json TEXT,
    duels_gagnes INTEGER NOT NULL DEFAULT 0,
    interceptions INTEGER NOT NULL DEFAULT 0,
    tacles INTEGER NOT NULL DEFAULT 0,
    updated_at TEXT DEFAULT (datetime('now')),
    UNIQUE(match_id, joueur_id),
    FOREIGN KEY(match_id) REFERENCES tracker_matchs(id) ON DELETE CASCADE,
    FOREIGN KEY(joueur_id) REFERENCES tracker_joueurs(id) ON DELETE CASCADE
  );
  CREATE TABLE IF NOT EXISTS tracker_lots (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    initiative_id INTEGER NOT NULL,
    nom TEXT NOT NULL,
    description TEXT,
    created_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(initiative_id) REFERENCES initiatives(id) ON DELETE CASCADE
  );
  CREATE TABLE IF NOT EXISTS tracker_prix (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    initiative_id INTEGER NOT NULL,
    nom TEXT NOT NULL,
    modele TEXT NOT NULL,
    lot_id INTEGER,
    periode_debut TEXT,
    periode_fin TEXT,
    regle_json TEXT,
    vote_actif INTEGER NOT NULL DEFAULT 0,
    poids_vote INTEGER NOT NULL DEFAULT 0,
    statut TEXT NOT NULL DEFAULT 'ouvert',
    laureat_joueur_id INTEGER,
    created_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(initiative_id) REFERENCES initiatives(id) ON DELETE CASCADE
  );
  CREATE TABLE IF NOT EXISTS tracker_seances (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    initiative_id INTEGER NOT NULL,
    date_seance TEXT NOT NULL,
    titre TEXT,
    regle TEXT NOT NULL DEFAULT 'gagnant_reste',
    suivi_auto INTEGER NOT NULL DEFAULT 1,
    ordre_json TEXT,
    cartons_json TEXT,
    created_by INTEGER,
    created_at TEXT DEFAULT (datetime('now')),
    updated_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(initiative_id) REFERENCES initiatives(id) ON DELETE CASCADE
  );
  CREATE TABLE IF NOT EXISTS tracker_reglages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    initiative_id INTEGER NOT NULL UNIQUE,
    cartons_json TEXT,
    updated_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(initiative_id) REFERENCES initiatives(id) ON DELETE CASCADE
  );
  CREATE TABLE IF NOT EXISTS tracker_equipes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    seance_id INTEGER NOT NULL,
    nom TEXT NOT NULL,
    ordre INTEGER NOT NULL DEFAULT 0,
    FOREIGN KEY(seance_id) REFERENCES tracker_seances(id) ON DELETE CASCADE
  );
  CREATE TABLE IF NOT EXISTS tracker_seance_presents (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    seance_id INTEGER NOT NULL,
    joueur_id INTEGER NOT NULL,
    equipe_id INTEGER,
    poste_joue TEXT,
    arrive_en_retard INTEGER NOT NULL DEFAULT 0,
    bonus_transfert INTEGER NOT NULL DEFAULT 0,
    created_at TEXT DEFAULT (datetime('now')),
    UNIQUE(seance_id, joueur_id),
    FOREIGN KEY(seance_id) REFERENCES tracker_seances(id) ON DELETE CASCADE,
    FOREIGN KEY(joueur_id) REFERENCES tracker_joueurs(id) ON DELETE CASCADE
  );
  CREATE TABLE IF NOT EXISTS tracker_historique (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    initiative_id INTEGER NOT NULL,
    user_id INTEGER,
    action TEXT NOT NULL,
    cible TEXT,
    detail TEXT,
    created_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(initiative_id) REFERENCES initiatives(id) ON DELETE CASCADE
  );
`);

/* ═══════════════════════════════════════════════
   MODULE BUSINESS PLAN — Tables
   ═══════════════════════════════════════════════ */
db.exec(`
  /* ── Business Plans ── */
  CREATE TABLE IF NOT EXISTS business_plans (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    nom_projet TEXT DEFAULT 'Sans titre',
    slogan TEXT,
    logo_url TEXT,
    type_initiative TEXT DEFAULT 'startup',
    secteur TEXT,
    statut TEXT DEFAULT 'brouillon',
    template TEXT DEFAULT 'startup',
    sections_json TEXT DEFAULT '{}',
    version INTEGER DEFAULT 1,
    progression INTEGER DEFAULT 0,
    is_public INTEGER DEFAULT 0,
    niveau_profondeur TEXT DEFAULT 'essentiel',
    created_at TEXT DEFAULT (datetime('now')),
    updated_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  /* ── Versions / historique ── */
  CREATE TABLE IF NOT EXISTS bp_versions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    bp_id INTEGER NOT NULL,
    version INTEGER NOT NULL,
    snapshot_json TEXT NOT NULL,
    saved_by INTEGER,
    label TEXT,
    created_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(bp_id) REFERENCES business_plans(id) ON DELETE CASCADE,
    FOREIGN KEY(saved_by) REFERENCES users(id) ON DELETE SET NULL
  );

  /* ── Collaborateurs ── */
  CREATE TABLE IF NOT EXISTS bp_collaborateurs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    bp_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    role TEXT DEFAULT 'lecteur',
    invite_par INTEGER,
    created_at TEXT DEFAULT (datetime('now')),
    UNIQUE(bp_id, user_id),
    FOREIGN KEY(bp_id) REFERENCES business_plans(id) ON DELETE CASCADE,
    FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  /* ── Commentaires par section ── */
  CREATE TABLE IF NOT EXISTS bp_commentaires (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    bp_id INTEGER NOT NULL,
    section_key TEXT NOT NULL,
    user_id INTEGER NOT NULL,
    texte TEXT NOT NULL,
    created_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(bp_id) REFERENCES business_plans(id) ON DELETE CASCADE,
    FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  /* ── Assistant BP — historique des conversations ── */
  CREATE TABLE IF NOT EXISTS bp_assistant_conv (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    bp_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    messages_json TEXT DEFAULT '[]',
    created_at TEXT DEFAULT (datetime('now')),
    updated_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(bp_id) REFERENCES business_plans(id) ON DELETE CASCADE,
    FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  /* ── Assistant BP — historique des modifications de champs (mémoire IA) ── */
  CREATE TABLE IF NOT EXISTS bp_field_history (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    bp_id INTEGER NOT NULL,
    user_id INTEGER,
    section_key TEXT NOT NULL,
    field_key TEXT NOT NULL,
    old_value TEXT,
    new_value TEXT,
    created_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(bp_id) REFERENCES business_plans(id) ON DELETE CASCADE,
    FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  /* ── Synchronisation des réseaux sociaux — config globale (admin) ── */
  CREATE TABLE IF NOT EXISTS social_reseaux_config (
    reseau TEXT PRIMARY KEY,
    actif INTEGER DEFAULT 1,
    limite_freq_min INTEGER DEFAULT 60
  );

  /* ── Synchronisation des réseaux sociaux — comptes connectés par utilisateur ── */
  CREATE TABLE IF NOT EXISTS social_connections (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    reseau TEXT NOT NULL,
    connecte INTEGER DEFAULT 1,
    permissions_json TEXT DEFAULT '[]',
    derniere_sync TEXT,
    created_at TEXT DEFAULT (datetime('now')),
    UNIQUE(user_id, reseau),
    FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  /* ── Synchronisation des réseaux sociaux — publications détectées ── */
  CREATE TABLE IF NOT EXISTS social_posts_detectes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    connection_id INTEGER,
    reseau TEXT NOT NULL,
    contenu_brut TEXT,
    medias_json TEXT DEFAULT '[]',
    categorie_suggeree TEXT,
    hashtags_suggeres TEXT DEFAULT '[]',
    statut TEXT DEFAULT 'detecte',
    diaspo_post_id INTEGER,
    programmed_at TEXT,
    erreur_msg TEXT,
    detected_at TEXT DEFAULT (datetime('now')),
    imported_at TEXT,
    FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY(connection_id) REFERENCES social_connections(id) ON DELETE SET NULL
  );

  /* ── Synchronisation des réseaux sociaux — préférences utilisateur ── */
  CREATE TABLE IF NOT EXISTS social_sync_settings (
    user_id INTEGER PRIMARY KEY,
    reseaux_surveilles_json TEXT DEFAULT '[]',
    frequence TEXT DEFAULT 'quotidienne',
    notifications INTEGER DEFAULT 1,
    ia_suggestions INTEGER DEFAULT 1,
    programmation_auto INTEGER DEFAULT 0,
    FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  /* ── Simulations de présentation ── */
  CREATE TABLE IF NOT EXISTS bp_simulations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    bp_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    scenario TEXT NOT NULL,
    difficulte TEXT DEFAULT 'intermediaire',
    duree_seconds INTEGER DEFAULT 0,
    statut TEXT DEFAULT 'en_cours',
    messages_json TEXT DEFAULT '[]',
    rapport_json TEXT,
    score INTEGER,
    created_at TEXT DEFAULT (datetime('now')),
    finished_at TEXT,
    FOREIGN KEY(bp_id) REFERENCES business_plans(id) ON DELETE CASCADE,
    FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  /* ── Renforcement Business Plan (2026-08-26) — voir cahier des charges utilisateur ──
     Justificatifs attachés à une donnée précise (traction, annexes...) — calqué sur
     proj_eval_documents, qui a déjà 'business_plan' dans son propre CHECK categorie. */
  CREATE TABLE IF NOT EXISTS bp_documents (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    bp_id        INTEGER NOT NULL,
    section_key  TEXT,              -- ex. 'traction', NULL si document général
    field_key    TEXT,              -- ex. 'ca_realise', NULL si non lié à un champ précis
    categorie    TEXT NOT NULL DEFAULT 'autre' CHECK(categorie IN
                 ('administratif','juridique','financier','commercial','technique',
                  'marche','equipe','traction','contrats','certifications',
                  'propriete_intellectuelle','temoignages','autre')),
    nom          TEXT NOT NULL,
    url_bunny    TEXT NOT NULL,
    type_mime    TEXT,
    uploaded_by  INTEGER,
    created_at   TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(bp_id) REFERENCES business_plans(id) ON DELETE CASCADE,
    FOREIGN KEY(uploaded_by) REFERENCES users(id)
  );

  /* Provenance/qualité d'une donnée chiffrée : déclaré / justifié / vérifié / estimation /
     à confirmer — une ligne par champ annoté plutôt que de complexifier sections_json
     (garde sections_json rétrocompatible avec les Business Plans déjà créés). */
  CREATE TABLE IF NOT EXISTS bp_provenance (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    bp_id        INTEGER NOT NULL,
    section_key  TEXT NOT NULL,
    field_key    TEXT NOT NULL,
    statut       TEXT NOT NULL DEFAULT 'declare' CHECK(statut IN
                 ('declare','justifie','verifie','estimation','a_confirmer')),
    source       TEXT,               -- nom de la source (étude, entretien...)
    source_url   TEXT,
    date_donnee  TEXT,
    methode      TEXT,
    document_id  INTEGER,            -- lien optionnel vers bp_documents (preuve)
    updated_at   TEXT DEFAULT (datetime('now')),
    UNIQUE(bp_id, section_key, field_key),
    FOREIGN KEY(bp_id) REFERENCES business_plans(id) ON DELETE CASCADE,
    FOREIGN KEY(document_id) REFERENCES bp_documents(id) ON DELETE SET NULL
  );

  /* Quota IA mensuel (chantier IA Defender, plus tard — table posée dès maintenant pour
     ne pas re-migrer ensuite) — calqué sur pub_abonnements, reset dans le même webhook
     Stripe invoice.payment_succeeded que le renouvellement Premium, jamais sur la période
     de découverte gratuite (aucun paiement Stripe pendant l'essai, donc jamais crédité). */
  CREATE TABLE IF NOT EXISTS bp_ia_quota (
    user_id           INTEGER PRIMARY KEY,
    credits_restants  INTEGER DEFAULT 0,
    credits_reset_le  TEXT,
    pass_actif_jusqua TEXT,           -- pass complémentaire payant, NULL si aucun
    created_at        TEXT DEFAULT (datetime('now')),
    updated_at        TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(user_id) REFERENCES users(id)
  );

  /* Rapports du Defender IA (chantier IA, plus tard). */
  CREATE TABLE IF NOT EXISTS bp_defender_rapports (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    bp_id        INTEGER NOT NULL,
    user_id      INTEGER NOT NULL,
    rapport_json TEXT NOT NULL,       -- incohérences détectées, questions posées
    cout_usd     REAL,                -- coût réel de l'appel, pour suivre la marge
    created_at   TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(bp_id) REFERENCES business_plans(id) ON DELETE CASCADE,
    FOREIGN KEY(user_id) REFERENCES users(id)
  );

  /* Historique des taux de change (2026-08-31, cahier des charges "Gestion multidevise",
     points 6/8/27) : append-only, jamais mis à jour ni supprimé -- chaque changement de taux
     (y compris le tout premier, à la création de la config) ajoute une ligne. Permet de savoir
     avec quel taux un export a été généré même si le taux courant a changé depuis (point 27),
     et donne l'historique complet des taux utilisés par ce plan dans le temps (point 6). Le taux
     COURANT reste dans business_plans.devise_config (JSON) -- cette table est l'historique, pas
     la source de vérité pour "le taux actif maintenant". */
  CREATE TABLE IF NOT EXISTS bp_taux_historique (
    id                 INTEGER PRIMARY KEY AUTOINCREMENT,
    bp_id              INTEGER NOT NULL,
    devise_reference   TEXT NOT NULL,
    devise_secondaire  TEXT NOT NULL,
    taux               REAL NOT NULL,
    type_taux          TEXT NOT NULL DEFAULT 'manuel' CHECK(type_taux IN ('manuel','automatique')),
    source             TEXT,
    defini_par         INTEGER,
    created_at         TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(bp_id) REFERENCES business_plans(id) ON DELETE CASCADE,
    FOREIGN KEY(defini_par) REFERENCES users(id)
  );
`);

/* Rattrapage de colonnes ajoutées par des ALTER TABLE ad-hoc (hors tableau MIGRATIONS) placés
   plus haut dans ce fichier AVANT la création de leur table — même bug que celui corrigé pour
   MIGRATIONS ci-dessous, mais pour ce pattern-là (`const xCols = PRAGMA table_info(...); if
   (!xCols.includes(...)) db.exec("ALTER TABLE...")`) : sur une base neuve, xCols est un
   tableau vide (table pas encore créée), le if passe, et la colonne n'est donc jamais ajoutée.
   Les lignes d'origine (produits_vitrine ~5664+, commandes_vitrine ~5681+, vitrine_publications
   ~5683, vitrine_avis ~5707+, publicites ~1400) restent en place telles quelles (elles ne font
   plus rien de neuf mais ne cassent rien) — uniquement pour ne pas risquer de casser leur
   contexte en les déplaçant une par une. Trouvé le 2026-09-01 en démarrant le serveur contre un
   fichier SQLite vide (voir tests/cagnotte-acces.test.js). */
;[
  ["produits_vitrine", "statut TEXT DEFAULT 'disponible'"],
  ["produits_vitrine", "date_retour TEXT"],
  ["produits_vitrine", "reference TEXT"],
  ["produits_vitrine", "prix_promo REAL"],
  ["produits_vitrine", "catalogue_id INTEGER"],
  ["commandes_vitrine", "publication_id INTEGER"],
  ["commandes_vitrine", "paiement_statut TEXT DEFAULT 'aucun'"],
  ["commandes_vitrine", "montant_total REAL"],
  ["commandes_vitrine", "stripe_session_id TEXT"],
  /* Paiement multi-prestataires (2026-09-29) : provider = prestataire qui a encaissé, paypal_order_id = équivalent PayPal de
     stripe_session_id. Rétabli le 2026-10-09 : ces deux lignes avaient disparu du code alors que server/index.js les utilise
     (INSERT ... provider) — chaque commande boutique payante échouait en production. */
  ["commandes_vitrine", "provider TEXT DEFAULT 'stripe'"],
  /* Paiement DIRECT au commerçant (2026-11-10) : 1 = l'argent a été encaissé directement par le vendeur
     (Stripe Connect / PayPal), sans transiter par la plateforme → aucun crédit de portefeuille. */
  ["commandes_vitrine", "paiement_direct INTEGER DEFAULT 0"],
  ["commandes_vitrine", "paypal_order_id TEXT"],
  /* Lot G (2026-11-10) — remboursements : références du prestataire nécessaires pour rembourser depuis le compte du commerçant
     (payment_intent Stripe, identifiant de capture PayPal) ; règle de retour choisie par le vendeur pour chaque produit. */
  ["commandes_vitrine", "stripe_payment_intent TEXT"],
  ["commandes_vitrine", "paypal_capture_id TEXT"],
  ["produits_vitrine", "regle_retour_id TEXT"],
  ["vitrine_publications", "media_bg TEXT"],
  ["vitrine_avis", "titre TEXT"],
  ["vitrine_avis", "reponse_texte TEXT"],
  ["vitrine_avis", "reponse_date TEXT"],
  ["publicites", "charte_acceptee_le TEXT"],
  /* Module « Demander un devis » (2026-09-07) — devis_active : tri-état (NULL=hérite le
     réglage de la vitrine, 1=forcé actif, 0=forcé inactif), voir server/index.js pour la
     résolution. vitrine_devis_tel_requis : téléphone obligatoire ou non pour un demandeur
     invité, réglable par vitrine. */
  ["produits_vitrine", "devis_active INTEGER"],
  ["initiatives", "vitrine_devis_tel_requis INTEGER DEFAULT 0"],
  /* Livraison boutique (2026-09-30, demande explicite : "que reste-t-il... le système de
     livraison" → "fait le maximum de choses en automatisation") — jusqu'ici, une commande ne
     recueillait aucune adresse, aucun mode de livraison, aucun frais, et n'avait aucun statut
     d'expédition ni numéro de suivi : payer un produit ne disait jamais au vendeur où l'envoyer.
     Colonnes de configuration côté produit (retrait/expédition, frais) : valeurs par défaut
     choisies pour ne RIEN changer aux produits déjà créés (retrait actif, expédition inactive,
     donc toujours "Envoyer la demande"/"Payer" sans nouveau champ tant que le vendeur n'a pas
     activé l'expédition lui-même). statut_livraison est une colonne SÉPARÉE de `statut`
     (paiement/traitement, CHECK déjà figé) — jamais de CHECK ici, validé uniquement côté
     application (voir PATCH /api/commandes_vitrine/:id/livraison), pour ne jamais toucher à la
     contrainte existante sur une table déjà en production. numero_suivi est généré
     AUTOMATIQUEMENT par le serveur à l'expédition (jamais saisi à la main) — voir la référence
     dans /api/commandes_vitrine/:id/livraison. */
  ["produits_vitrine", "livraison_retrait INTEGER DEFAULT 1"],
  ["produits_vitrine", "livraison_expedition INTEGER DEFAULT 0"],
  ["produits_vitrine", "frais_expedition REAL"],
  /* Boutique vidéo (2026-11-01) : une vidéo à vendre est un produit de la boutique ; l'adresse de la vidéo (aperçu), sa durée en secondes et son genre (courte / explicative / série). */
  ["produits_vitrine", "video_url TEXT"],
  ["produits_vitrine", "video_duree INTEGER"],
  ["produits_vitrine", "video_type TEXT"],
  ["commandes_vitrine", "mode_livraison TEXT"],
  ["commandes_vitrine", "livraison_nom TEXT"],
  ["commandes_vitrine", "livraison_adresse TEXT"],
  ["commandes_vitrine", "livraison_code_postal TEXT"],
  ["commandes_vitrine", "livraison_ville TEXT"],
  ["commandes_vitrine", "livraison_pays TEXT"],
  ["commandes_vitrine", "livraison_telephone TEXT"],
  ["commandes_vitrine", "frais_livraison REAL DEFAULT 0"],
  ["commandes_vitrine", "statut_livraison TEXT"],
  ["commandes_vitrine", "numero_suivi TEXT"],
  ["commandes_vitrine", "expedie_le TEXT"],
  ["commandes_vitrine", "livre_le TEXT"],
  ["commandes_vitrine", "transporteur TEXT"],
  ["commandes_vitrine", "lien_suivi_perso TEXT"],
].forEach(([table, col]) => {
  const colName = col.split(" ")[0];
  try {
    const exists = db.prepare(`PRAGMA table_info(${table})`).all().some(r => r.name === colName);
    if (!exists) db.exec(`ALTER TABLE ${table} ADD COLUMN ${col}`);
  } catch (e) { /* déjà présent */ }
});

/* Panier d'achat multi-vendeurs (2026-10-02, demande explicite : « crée un système de panier
   pour les acheteurs comme pour temus et amazone ») — un article en attente de paiement, par
   acheteur. mode_livraison est choisi dès l'ajout (pré-rempli selon ce que le produit propose,
   modifiable avant paiement). Au passage en caisse, chaque article du panier devient sa propre
   ligne commandes_vitrine (même table, même logique métier que l'achat direct existant) : un
   panier multi-vendeurs produit donc naturellement une commande par vendeur, sans aucune
   nouvelle colonne sur commandes_vitrine. */
db.exec(`
  CREATE TABLE IF NOT EXISTS panier_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    produit_id INTEGER NOT NULL,
    quantite INTEGER DEFAULT 1,
    mode_livraison TEXT DEFAULT 'retrait',
    created_at TEXT DEFAULT (datetime('now')),
    UNIQUE(user_id, produit_id, mode_livraison),
    FOREIGN KEY(user_id) REFERENCES users(id),
    FOREIGN KEY(produit_id) REFERENCES produits_vitrine(id)
  );
`);

/* Compte-rendu d'événement (2026-10-05, demande explicite). Un seul compte-rendu par événement
   (UNIQUE) : résumé court (affiché dans le fil), parties détaillées du canevas, temps forts,
   étape suivante, vidéo. Les commentaires/réactions du compte-rendu publié vivent sur son post du
   fil (fil_post_id) ; ceux de l'événement lui-même ont leurs propres tables ci-dessous. */
db.exec(`
  CREATE TABLE IF NOT EXISTS evenement_comptes_rendus (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    evenement_id INTEGER NOT NULL UNIQUE,
    auteur_id INTEGER NOT NULL,
    titre TEXT,
    type_cr TEXT DEFAULT 'eco',
    type_libre TEXT,
    resume TEXT,
    details_json TEXT DEFAULT '[]',
    forts_json TEXT DEFAULT '[]',
    etape_texte TEXT,
    etape_date TEXT,
    etape_bouton TEXT,
    etape_lien TEXT,
    video_url TEXT,
    medias_json TEXT DEFAULT '[]',
    logo_url TEXT,
    partenaires_json TEXT DEFAULT '[]',
    profils_json TEXT DEFAULT '[]',
    statut TEXT NOT NULL DEFAULT 'brouillon',
    fil_post_id INTEGER,
    published_at TEXT,
    created_at TEXT DEFAULT (datetime('now')),
    updated_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(evenement_id) REFERENCES evenements(id),
    FOREIGN KEY(auteur_id) REFERENCES users(id)
  );

  CREATE TABLE IF NOT EXISTS evenement_identifications (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    evenement_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    ajoute_par INTEGER,
    created_at TEXT DEFAULT (datetime('now')),
    UNIQUE(evenement_id, user_id),
    FOREIGN KEY(evenement_id) REFERENCES evenements(id),
    FOREIGN KEY(user_id) REFERENCES users(id)
  );

  CREATE TABLE IF NOT EXISTS evenement_commentaires (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    evenement_id INTEGER NOT NULL,
    auteur_id INTEGER NOT NULL,
    contenu TEXT NOT NULL,
    created_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(evenement_id) REFERENCES evenements(id),
    FOREIGN KEY(auteur_id) REFERENCES users(id)
  );

  CREATE TABLE IF NOT EXISTS evenement_reactions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    evenement_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    emoji TEXT NOT NULL,
    created_at TEXT DEFAULT (datetime('now')),
    UNIQUE(evenement_id, user_id, emoji),
    FOREIGN KEY(evenement_id) REFERENCES evenements(id),
    FOREIGN KEY(user_id) REFERENCES users(id)
  );

  /* Annonces officielles Diaspo'Actif (2026-10-05) — visibles de tous pendant une fenêtre de dates : accueil,
     événement « Trophée de la diaspora », fil épinglé, notification à tous les comptes. */
  CREATE TABLE IF NOT EXISTS annonces_officielles (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    slug TEXT UNIQUE NOT NULL,
    titre TEXT NOT NULL,
    accroche TEXT,
    contenu TEXT,
    image_url TEXT,
    decompte_cible TEXT,
    voir_plus_json TEXT DEFAULT '{}',
    statut TEXT NOT NULL DEFAULT 'brouillon',
    date_debut TEXT,
    date_fin TEXT,
    evenement_id INTEGER,
    fil_post_id INTEGER,
    notifie_at TEXT,
    nb_notifies INTEGER DEFAULT 0,
    created_by INTEGER,
    created_at TEXT DEFAULT (datetime('now')),
    updated_at TEXT DEFAULT (datetime('now'))
  );

  /* Comptes à l'honneur / Trophée de la Diaspora (2026-10-05). Cycles de 3 mois ; scores = DONNÉES PRIVÉES
     (jamais exposées publiquement) ; lauréats = historique consultable de tous les comptes récompensés. */
  CREATE TABLE IF NOT EXISTS honneur_cycles (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    cle TEXT UNIQUE NOT NULL,
    debut TEXT NOT NULL,
    fin_mesure TEXT NOT NULL,
    fin TEXT NOT NULL,
    statut TEXT NOT NULL DEFAULT 'en_cloture',
    cloture_at TEXT,
    nb_candidats INTEGER DEFAULT 0,
    nb_eligibles INTEGER DEFAULT 0,
    mode_eligibilite TEXT,
    created_at TEXT DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS honneur_scores (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    cycle_cle TEXT NOT NULL,
    user_id INTEGER NOT NULL,
    categorie TEXT,
    origine_premium TEXT,
    valeurs_json TEXT DEFAULT '{}',
    pct_base REAL DEFAULT 0,
    boost_pct REAL DEFAULT 0,
    total REAL DEFAULT 0,
    rang_cat INTEGER,
    laureat INTEGER DEFAULT 0,
    created_at TEXT DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS honneur_laureats (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    cycle_cle TEXT NOT NULL,
    user_id INTEGER NOT NULL,
    initiative_id INTEGER,
    categorie TEXT NOT NULL,
    rang INTEGER,
    nom_snapshot TEXT,
    origine_premium TEXT,
    mois_offert_statut TEXT,
    mois_offert_detail TEXT,
    created_at TEXT DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS honneur_coups_de_pouce (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    cycle_cle TEXT NOT NULL,
    pct REAL NOT NULL,
    motif TEXT,
    admin_id INTEGER,
    created_at TEXT DEFAULT (datetime('now'))
  );

  /* Qui a déjà reçu la notification d'une annonce : relancer l'envoi ne double jamais personne. */
  CREATE TABLE IF NOT EXISTS annonce_notifications (
    annonce_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    PRIMARY KEY (annonce_id, user_id)
  );

  /* Adresses qui ont utilisé le lien « Ne plus recevoir ces comptes-rendus » : jamais ciblées par un envoi. */
  CREATE TABLE IF NOT EXISTS cr_desinscriptions (
    email TEXT PRIMARY KEY,
    created_at TEXT DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS evenement_cr_envois (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    evenement_id INTEGER NOT NULL,
    auteur_id INTEGER NOT NULL,
    objet TEXT,
    nb_destinataires INTEGER DEFAULT 0,
    nb_envoyes INTEGER DEFAULT 0,
    detail TEXT,
    created_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(evenement_id) REFERENCES evenements(id)
  );

  /* Messages laissés par les lecteurs d'un compte-rendu (2026-10-07, demande explicite : bouton d'action
     par défaut sur TOUS les comptes-rendus — nom, prénom, e-mail, petit commentaire — consultable par
     l'auteur sans rien configurer). Sans compte requis : user_id seulement si le lecteur est connecté. */
  CREATE TABLE IF NOT EXISTS evenement_cr_messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    evenement_id INTEGER NOT NULL,
    user_id INTEGER,
    nom TEXT NOT NULL,
    prenom TEXT NOT NULL,
    email TEXT NOT NULL,
    message TEXT NOT NULL,
    lu INTEGER DEFAULT 0,
    created_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(evenement_id) REFERENCES evenements(id)
  );
  CREATE INDEX IF NOT EXISTS idx_cr_messages_evt ON evenement_cr_messages(evenement_id, created_at);
`);

/* Second passage de appliquerMigrations() (voir sa définition ~ligne 2679) : 13 tables
   référencées par MIGRATIONS sont créées plus haut dans ce fichier mais APRÈS le premier
   passage (le module Business Plan ci-dessus, business_plans compris, est la dernière) — sur
   une base neuve, ces colonnes n'étaient donc jamais ajoutées par le premier passage (table
   pas encore créée à ce moment-là). Placé ICI précisément : après la création de ces 13
   tables, mais AVANT les migrations de reconstruction plus bas (migrateInitiativeMembresStatuts,
   migrateAdhesionMembresRadie, etc.) qui lisent certaines de ces colonnes (ex.
   initiative_membres.message) et plantaient sinon au tout premier démarrage sur une base vide. */
appliquerMigrations();


/* Remplace l'ANCIENNE table demandes_contact par celle du module « Établir contact ».
   L'ancienne portait motif NOT NULL, que le nouveau module n'enregistre pas : ses
   insertions échoueraient. CREATE TABLE IF NOT EXISTS ne modifiant jamais une table
   existante, cette étape est le seul moyen d'appliquer la nouvelle définition.
   On reconnaît l'ancienne forme à sa colonne « motif », absente de la nouvelle. */
{
  const dc = db.prepare("PRAGMA table_info(demandes_contact)").all().map(c => c.name);
  if (dc.includes('motif')) {
    db.exec("DROP TABLE IF EXISTS demandes_contact");
    /* Parenthèse fermante et point-virgule remis sur leur propre ligne (2026-08-29) — pas
       une simple question de style : colonnesDeclareesParTable() (server/pg-init.js) repère
       la fin d'un CREATE TABLE par la séquence "\n  );" en fin de ligne. L'ancienne écriture
       compacte ("...id))`);", parenthèse de FOREIGN KEY et parenthèse de CREATE TABLE collées,
       jamais suivies d'un ';') ne correspondait jamais à ce motif : la capture "avalait" tout
       le texte jusqu'au PROCHAIN "\n  );" trouvé plus bas dans le fichier — celui de la table
       support_tickets qui suit juste après — et lui attribuait toutes ses colonnes (dont
       user_id NOT NULL). Reproduit en production : ajouterColonnesManquantes() (rejoué à
       chaque cold start ET par /api/admin/reparer-schema) ajoutait bel et bien ces colonnes
       sur demandes_contact, faisant échouer toute nouvelle demande de contact
      ("null value in column user_id of relation demandes_contact"). */
    db.exec(`CREATE TABLE IF NOT EXISTS demandes_contact (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      demandeur_id INTEGER NOT NULL,
      destinataire_id INTEGER NOT NULL,
      message TEXT NOT NULL,
      statut TEXT NOT NULL DEFAULT 'en_attente'
        CHECK(statut IN ('en_attente','acceptee','refusee','bloquee')),
      conversation_id INTEGER,
      created_at TEXT DEFAULT (datetime('now')),
      repondu_at TEXT,
      FOREIGN KEY(demandeur_id) REFERENCES users(id),
      FOREIGN KEY(destinataire_id) REFERENCES users(id)
    );`);
    db.exec("CREATE UNIQUE INDEX IF NOT EXISTS idx_dc_en_attente_unique ON demandes_contact(demandeur_id, destinataire_id) WHERE statut='en_attente'");
  }
}

/* ===== SUPPORT TECHNIQUE — signalement de dysfonctionnements =====
   Distinct du module "Parler à Diaspo'Actif" (chatbot, demandes générales) :
   exclusivement dédié aux bugs/problèmes techniques de la plateforme. */
db.exec(`
  CREATE TABLE IF NOT EXISTS support_tickets (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    numero TEXT UNIQUE,
    user_id INTEGER NOT NULL,
    role TEXT,
    categorie TEXT NOT NULL,
    gravite TEXT NOT NULL DEFAULT 'moyenne',
    description TEXT NOT NULL,
    module_concerne TEXT,
    page_url TEXT,
    navigateur TEXT,
    os TEXT,
    app_version TEXT,
    screenshots_json TEXT DEFAULT '[]',
    statut TEXT NOT NULL DEFAULT 'nouveau',
    admin_id INTEGER,
    priorite_ia TEXT,
    groupe_ia TEXT,
    notes_internes TEXT,
    created_at TEXT DEFAULT (datetime('now')),
    updated_at TEXT DEFAULT (datetime('now')),
    resolved_at TEXT,
    FOREIGN KEY(user_id) REFERENCES users(id),
    FOREIGN KEY(admin_id) REFERENCES users(id)
  );
  CREATE INDEX IF NOT EXISTS idx_support_tickets_statut ON support_tickets(statut);
  CREATE INDEX IF NOT EXISTS idx_support_tickets_user ON support_tickets(user_id);

  CREATE TABLE IF NOT EXISTS support_ticket_reponses (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ticket_id INTEGER NOT NULL,
    auteur_id INTEGER NOT NULL,
    auteur_role TEXT,
    message TEXT NOT NULL,
    interne INTEGER DEFAULT 0,
    created_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(ticket_id) REFERENCES support_tickets(id) ON DELETE CASCADE,
    FOREIGN KEY(auteur_id) REFERENCES users(id)
  );
  CREATE INDEX IF NOT EXISTS idx_support_reponses_ticket ON support_ticket_reponses(ticket_id);
`);

/* ===== Carte bancaire réutilisable (Stripe Customer générique par utilisateur) ===== */
{
  const userColsPay = db.prepare('PRAGMA table_info(users)').all().map(c => c.name);
  if (!userColsPay.includes('stripe_customer_id')) db.exec("ALTER TABLE users ADD COLUMN stripe_customer_id TEXT");
}

/* ===== Module Programmation (préférences utilisateur + enrichissement events) ===== */
{
  const userColsProg = db.prepare('PRAGMA table_info(users)').all().map(c => c.name);
  if (!userColsProg.includes('programmation_json')) db.exec("ALTER TABLE users ADD COLUMN programmation_json TEXT DEFAULT '{}'");

  const eventColsProg = db.prepare('PRAGMA table_info(events)').all().map(c => c.name);
  if (!eventColsProg.includes('langue')) db.exec("ALTER TABLE events ADD COLUMN langue TEXT DEFAULT 'francais'");
  if (!eventColsProg.includes('mode_participation')) db.exec("ALTER TABLE events ADD COLUMN mode_participation TEXT DEFAULT 'presentiel'");
  if (!eventColsProg.includes('region')) db.exec("ALTER TABLE events ADD COLUMN region TEXT");
  if (!eventColsProg.includes('departement')) db.exec("ALTER TABLE events ADD COLUMN departement TEXT");
  if (!eventColsProg.includes('communaute')) db.exec("ALTER TABLE events ADD COLUMN communaute TEXT");
}

/* ===== Tracking comportemental OZ (Priorité 3 de la loi de priorité du fil) ===== */
db.exec(`
  CREATE TABLE IF NOT EXISTS fil_post_dwell (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    post_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    duree_sec INTEGER NOT NULL,
    created_at TEXT DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS idx_fil_post_dwell_user ON fil_post_dwell(user_id);
  CREATE INDEX IF NOT EXISTS idx_fil_post_dwell_post ON fil_post_dwell(post_id);

  CREATE TABLE IF NOT EXISTS recherches_utilisateur (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    requete TEXT NOT NULL,
    created_at TEXT DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS idx_recherches_user ON recherches_utilisateur(user_id);
`);

/* ===== Anti brute-force persistant (tentatives de connexion) =====
   Le rate-limit en mémoire de security.js est réinitialisé à chaque cold start
   serverless (Vercel) — un attaquant peut le contourner en répartissant ses
   requêtes. Cette table persiste en base (SQLite local / Postgres prod) et
   garantit la limite même entre invocations distinctes. */
db.exec(`
  CREATE TABLE IF NOT EXISTS auth_tentatives (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    cle TEXT NOT NULL,
    reussite INTEGER DEFAULT 0,
    created_at TEXT DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS idx_auth_tentatives_cle ON auth_tentatives(cle, created_at);
`);

/* ===== Migration : élargissement des statuts/colonnes du module Accréditations =====
   Sur une base déjà créée, "CREATE TABLE IF NOT EXISTS" ne touche pas les tables
   existantes — donc l'ancien CHECK (type IN ('mobilisation_active','createur_opportunites'))
   restait actif et bloquait l'insertion des types 'observatoire_diaspora'/'institutionnelle'
   pourtant utilisés par le code (bug réel identifié en audit). SQLite ne permet pas
   d'ALTER un CHECK : on reconstruit la table (rename → recreate → copy → drop). */
;(function migrateAccredCheckConstraints() {
  function rebuildIfOldCheck(table, oldCheckFragment, createSql, columns) {
    const row = db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name=?").get(table);
    if (!row || !row.sql.includes(oldCheckFragment)) return;
    db.exec(`ALTER TABLE ${table} RENAME TO ${table}_old_migr`);
    db.exec(createSql);
    db.exec(`INSERT INTO ${table} (${columns}) SELECT ${columns} FROM ${table}_old_migr`);
    db.exec(`DROP TABLE ${table}_old_migr`);
  }

  rebuildIfOldCheck(
    "compte_accreditations",
    "CHECK(type IN ('mobilisation_active','createur_opportunites'))",
    `CREATE TABLE compte_accreditations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      type TEXT NOT NULL,
      statut TEXT NOT NULL DEFAULT 'active' CHECK(statut IN ('active','suspendue','retiree')),
      date_attribution TEXT DEFAULT (datetime('now')),
      date_expiration TEXT,
      frais_acces REAL DEFAULT 0,
      admin_id INTEGER,
      notes TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now')),
      UNIQUE(user_id, type),
      FOREIGN KEY(user_id) REFERENCES users(id),
      FOREIGN KEY(admin_id) REFERENCES users(id)
    )`,
    "id,user_id,type,statut,date_attribution,date_expiration,frais_acces,admin_id,notes,created_at,updated_at"
  );

  rebuildIfOldCheck(
    "demandes_accreditation",
    "CHECK(type IN ('mobilisation_active','createur_opportunites'))",
    `CREATE TABLE demandes_accreditation (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      type TEXT NOT NULL,
      message TEXT,
      statut TEXT DEFAULT 'en_attente' CHECK(statut IN ('en_attente','approuvee','refusee')),
      motif_refus TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY(user_id) REFERENCES users(id)
    )`,
    "id,user_id,type,message,statut,motif_refus,created_at"
  );

  rebuildIfOldCheck(
    "user_accreditations",
    "CHECK(statut IN ('active','suspendue','retiree','expiree'))",
    `CREATE TABLE user_accreditations (
      id               INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id          INTEGER NOT NULL,
      accred_id        INTEGER NOT NULL,
      statut           TEXT NOT NULL DEFAULT 'active'
                       CHECK(statut IN ('active','suspendue','gelee','retiree','expiree')),
      date_attribution TEXT DEFAULT (datetime('now')),
      date_expiration  TEXT,
      type_tarif       TEXT DEFAULT 'gratuit',
      montant_paye     REAL DEFAULT 0,
      admin_id         INTEGER,
      notes            TEXT,
      feature_slug     TEXT,
      created_at       TEXT DEFAULT (datetime('now')),
      updated_at       TEXT DEFAULT (datetime('now')),
      UNIQUE(user_id, accred_id),
      FOREIGN KEY(user_id)   REFERENCES users(id),
      FOREIGN KEY(accred_id) REFERENCES accred_definitions(id)
    )`,
    "id,user_id,accred_id,statut,date_attribution,date_expiration,type_tarif,montant_paye,admin_id,notes,feature_slug,created_at,updated_at"
  );

  rebuildIfOldCheck(
    "accred_demandes",
    "CHECK(statut IN ('en_attente','approuvee','refusee'))",
    `CREATE TABLE accred_demandes (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id     INTEGER NOT NULL,
      accred_id   INTEGER NOT NULL,
      message     TEXT,
      statut      TEXT DEFAULT 'en_attente'
                  CHECK(statut IN ('brouillon','en_attente','deposee','en_cours_analyse','info_complementaire_demandee','approuvee','refusee')),
      motif_refus TEXT,
      commentaire_interne TEXT,
      assignee_id INTEGER,
      date_limite TEXT,
      documents_json TEXT,
      lettre_motivation TEXT,
      video_url TEXT,
      champs_specifiques_json TEXT,
      created_at  TEXT DEFAULT (datetime('now')),
      UNIQUE(user_id, accred_id),
      FOREIGN KEY(user_id)   REFERENCES users(id),
      FOREIGN KEY(accred_id) REFERENCES accred_definitions(id),
      FOREIGN KEY(assignee_id) REFERENCES users(id)
    )`,
    "id,user_id,accred_id,message,statut,motif_refus,created_at"
  );
})();

/* Colonnes ajoutées à accred_demandes si la table existait déjà sans le rebuild ci-dessus
   (cas où le CHECK était déjà large mais les colonnes de gestion manquaient). */
;(function addAccredDemandesColumns() {
  const cols = db.prepare("PRAGMA table_info(accred_demandes)").all().map(c => c.name);
  if (!cols.includes("commentaire_interne")) db.exec("ALTER TABLE accred_demandes ADD COLUMN commentaire_interne TEXT");
  if (!cols.includes("assignee_id")) db.exec("ALTER TABLE accred_demandes ADD COLUMN assignee_id INTEGER");
  if (!cols.includes("date_limite")) db.exec("ALTER TABLE accred_demandes ADD COLUMN date_limite TEXT");
  if (!cols.includes("documents_json")) db.exec("ALTER TABLE accred_demandes ADD COLUMN documents_json TEXT");
  if (!cols.includes("lettre_motivation")) db.exec("ALTER TABLE accred_demandes ADD COLUMN lettre_motivation TEXT");
  if (!cols.includes("video_url")) db.exec("ALTER TABLE accred_demandes ADD COLUMN video_url TEXT");
  if (!cols.includes("champs_specifiques_json")) db.exec("ALTER TABLE accred_demandes ADD COLUMN champs_specifiques_json TEXT");
})();

/* Migration : colonnes de suivi de paiement Stripe sur formation_inscriptions
   (table déjà créée par IF NOT EXISTS sur les bases existantes, donc ajoutées à part). */
;(function migrateFormationInscriptionsPaiement() {
  const cols = db.prepare("PRAGMA table_info(formation_inscriptions)").all().map(c => c.name);
  if (!cols.includes("paiement_statut")) db.exec("ALTER TABLE formation_inscriptions ADD COLUMN paiement_statut TEXT DEFAULT 'paye'");
  if (!cols.includes("stripe_session_id")) db.exec("ALTER TABLE formation_inscriptions ADD COLUMN stripe_session_id TEXT");
})();

/* Migration : colonnes de relance de progression (Lot 1 — notifications plateforme uniquement).
   derniere_activite_le est mise à jour à chaque complétion de leçon ; les 4 flags relance_*
   évitent de renvoyer plusieurs fois la même relance pour une même inscription. */
;(function migrateFormationInscriptionsRelances() {
  const cols = db.prepare("PRAGMA table_info(formation_inscriptions)").all().map(c => c.name);
  [["derniere_activite_le","TEXT"],["relance_25_le","TEXT"],["relance_50_le","TEXT"],
   ["relance_75_le","TEXT"],["relance_inactivite_le","TEXT"]].forEach(([col,type]) => {
    if (!cols.includes(col)) db.exec(`ALTER TABLE formation_inscriptions ADD COLUMN ${col} ${type}`);
  });
})();

/* Migration : offres_candidatures — Gestion des candidatures (tags, documents complémentaires,
   date d'embauche pour le calcul du temps moyen de recrutement, source de la candidature). */
;(function migrateCandidaturesGestion() {
  const cols = db.prepare("PRAGMA table_info(offres_candidatures)").all().map(c => c.name);
  [["tags","TEXT DEFAULT '[]'"],["documents_demande_le","TEXT"],["documents_demande_message","TEXT"],
   ["documents_recus_json","TEXT DEFAULT '[]'"],["embauche_le","TEXT"],["source","TEXT DEFAULT 'plateforme'"]]
    .forEach(([col,type]) => { if (!cols.includes(col)) db.exec(`ALTER TABLE offres_candidatures ADD COLUMN ${col} ${type}`); });
})();

/* Migration : offres — flags de relance (bientôt expirée / expirée / clôturée notifiée). */
;(function migrateOffresRelances() {
  const cols = db.prepare("PRAGMA table_info(offres)").all().map(c => c.name);
  [["relance_bientot_expiree_le","TEXT"],["relance_expiree_le","TEXT"]]
    .forEach(([col,type]) => { if (!cols.includes(col)) db.exec(`ALTER TABLE offres ADD COLUMN ${col} ${type}`); });
})();

/* Migration : user_accreditations — flags de relance 🥇 Découverte Premium (évite les doublons). */
;(function migrateDecouvertePremiumRelances() {
  const cols = db.prepare("PRAGMA table_info(user_accreditations)").all().map(c => c.name);
  /* Paliers J-60 à J-1 du cahier des charges "fin d'abonnement Premium". Les colonnes
     10j et 5j sont conservées : d'anciennes relances y sont déjà enregistrées, les
     supprimer ferait renvoyer des notifications déjà reçues.
     ⚠ Miroir obligatoire dans server/pg-init.js. */
  [["relance_10j_le","TEXT"],["relance_5j_le","TEXT"],["relance_3j_le","TEXT"],
   ["relance_24h_le","TEXT"],["relance_expire_le","TEXT"],
   ["relance_60j_le","TEXT"],["relance_21j_le","TEXT"],["relance_30j_le","TEXT"],["relance_15j_le","TEXT"],
   ["relance_7j_le","TEXT"]].forEach(([col,type]) => {
    if (!cols.includes(col)) db.exec(`ALTER TABLE user_accreditations ADD COLUMN ${col} ${type}`);
  });
})();

/* Migration : offres — colonne recruteur_contact + statut 'suspendue' (rebuild pour lever l'ancien CHECK).
   Les 4 CREATE TABLE *_new de ce fichier (ici et les 3 migrations de rebuild suivantes) ne
   portent délibérément PAS IF NOT EXISTS (2026-09-18, bug trouvé par exécution réelle sur
   "🔧 Réparer la base" en production, en deux temps) :
   - 1er correctif tenté : ajouter IF NOT EXISTS, comme pour adhesion_relances plus haut — a
     bien supprimé l'erreur "relation ... already exists" (createMissingTables(), server/
     pg-init.js, qui scrute tout ce fichier par regex et rejoue CHAQUE `db.exec` CREATE TABLE
     trouvé contre Postgres sans savoir qu'il ne devrait s'exécuter que dans le flux SQLite
     ci-dessous, après un DROP TABLE IF EXISTS juste avant).
   - Mais a introduit un second problème : colonnesDeclareesParTable() (même fichier) exige
     justement la présence de "IF NOT EXISTS" dans son regex pour reconnaître une table comme
     déclarée — ces 4 tables *_new, jamais censées exister de façon permanente, se sont donc
     mises à apparaître comme "déclarées mais absentes" dans le rapport, alors qu'elles
     n'avaient simplement jamais eu besoin d'exister sur Postgres.
   Revert : sans IF NOT EXISTS, ni createMissingTables() ni colonnesDeclareesParTable() ne les
   reconnaissent plus comme de vraies tables à créer/attendre — cohérent avec leur rôle réel de
   table de travail éphémère, jamais recréée telle quelle sur Postgres (le flux SQLite qui les
   utilise n'y est jamais atteint). Seul adhesion_relances (nom final réel, pas suffixé _new)
   garde IF NOT EXISTS : lui doit rester reconnu comme table déclarée, ce qu'il était déjà via
   sa définition correctement gardée plus bas dans ce fichier. */
;(function migrateOffresSuspendueEtContact() {
  const cols = db.prepare("PRAGMA table_info(offres)").all().map(c => c.name);
  if (!cols.includes("recruteur_contact")) db.exec("ALTER TABLE offres ADD COLUMN recruteur_contact TEXT");
  const tblSql = db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='offres'").get();
  if (tblSql && tblSql.sql && !tblSql.sql.includes("'suspendue'")) {
    db.exec(`PRAGMA foreign_keys=OFF;`);
    db.exec(`DROP TABLE IF EXISTS offres_new;`);
    db.exec(`
      CREATE TABLE offres_new (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        createur_id INTEGER NOT NULL,
        titre TEXT NOT NULL,
        type TEXT NOT NULL DEFAULT 'emploi' CHECK(type IN ('emploi','stage','mission','contrat','partenariat','investissement','distribution','fournisseur','representant','incubation','acceleration','mentorat','coaching','forum_emploi','rencontre_b2b','networking','salon')),
        description TEXT,
        competences_requises TEXT DEFAULT '[]',
        localisation TEXT,
        pays TEXT,
        remuneration TEXT,
        date_limite TEXT,
        nb_postes INTEGER DEFAULT 1,
        statut TEXT DEFAULT 'publiee' CHECK(statut IN ('brouillon','publiee','suspendue','cloturee','archivee')),
        nb_candidatures INTEGER DEFAULT 0,
        recruteur_contact TEXT,
        created_at TEXT DEFAULT (datetime('now')),
        FOREIGN KEY(createur_id) REFERENCES users(id)
      );
      INSERT INTO offres_new SELECT id,createur_id,titre,type,description,competences_requises,localisation,pays,remuneration,date_limite,nb_postes,statut,nb_candidatures,recruteur_contact,created_at FROM offres;
      DROP TABLE offres;
      ALTER TABLE offres_new RENAME TO offres;
    `);
    [["initiative_id","INTEGER"],["contrat","TEXT"],["duree_alternance","TEXT"],["missions","TEXT DEFAULT '[]'"],
     ["region","TEXT"],["departement","TEXT"],["ville","TEXT"],["commune","TEXT"],["domaine","TEXT"],
     ["niveau_experience","TEXT"],["niveau_etudes","TEXT"],["teletravail","INTEGER DEFAULT 0"],["temps","TEXT"],
     ["salaire_min","INTEGER"],["salaire_max","INTEGER"],["salaire_communique","INTEGER DEFAULT 1"],
     ["avantages","TEXT DEFAULT '[]'"],["horaires","TEXT"],["debut_mission","TEXT"],["diplome_requis","TEXT"],
     ["langues_requises","TEXT DEFAULT '[]'"],["permis_requis","TEXT"],["certifications_requises","TEXT DEFAULT '[]'"],
     ["pieces_demandees","TEXT DEFAULT '[]'"],["nb_vues","INTEGER DEFAULT 0"]].forEach(([col,type]) => {
      db.exec(`ALTER TABLE offres ADD COLUMN ${col} ${type}`);
    });
    db.exec(`PRAGMA foreign_keys=ON;`);
  }
})();

/* Migration : cagnotte_contributions — contribution invitée (2026-08-17). user_id devient
   nullable + colonnes nom/prenom/email ; rebuild pour lever l'ancien NOT NULL sur user_id
   (SQLite ne sait pas faire un simple DROP NOT NULL), même pattern que les migrations
   offres/adhesion_membres ci-dessus. */
;(function migrateCagnotteContributionsInvite() {
  const cols = db.prepare("PRAGMA table_info(cagnotte_contributions)").all();
  const userIdCol = cols.find(c => c.name === "user_id");
  const dejaNullable = userIdCol && userIdCol.notnull === 0;
  if (dejaNullable) return;
  db.exec(`PRAGMA foreign_keys=OFF;`);
  db.exec(`DROP TABLE IF EXISTS cagnotte_contributions_new;`);
  db.exec(`
    CREATE TABLE cagnotte_contributions_new (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      cagnotte_id INTEGER NOT NULL,
      user_id INTEGER,
      nom TEXT,
      prenom TEXT,
      email TEXT,
      montant REAL NOT NULL,
      devise TEXT DEFAULT 'EUR',
      anonyme INTEGER DEFAULT 0,
      message TEXT,
      statut TEXT DEFAULT 'en_attente' CHECK(statut IN ('en_attente','paye','echoue','rembourse')),
      stripe_session_id TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY(cagnotte_id) REFERENCES cagnottes(id),
      FOREIGN KEY(user_id) REFERENCES users(id)
    );
    INSERT INTO cagnotte_contributions_new (id,cagnotte_id,user_id,montant,devise,anonyme,message,statut,stripe_session_id,created_at)
      SELECT id,cagnotte_id,user_id,montant,devise,anonyme,message,statut,stripe_session_id,created_at FROM cagnotte_contributions;
    DROP TABLE cagnotte_contributions;
    ALTER TABLE cagnotte_contributions_new RENAME TO cagnotte_contributions;
  `);
  db.exec(`PRAGMA foreign_keys=ON;`);
})();

/* Migration : initiative_membres — statuts 'suspendu'/'radie'/'expire' (module Adhésions,
   incrément 6, 2026-08-07 : sync avec le module Affiliations — rebuild pour lever l'ancien
   CHECK, même pattern que les migrations offres/adhesion_membres ci-dessus). Le workflow de
   demande simple garde en_attente/accepte/refuse ; ces 3 nouveaux statuts ne sont utilisés
   que pour les affiliations synchronisées depuis une adhésion. */
;(function migrateInitiativeMembresStatuts() {
  const tblSql = db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='initiative_membres'").get();
  if (!tblSql || !tblSql.sql || tblSql.sql.includes("'radie'")) return;
  db.exec(`PRAGMA foreign_keys=OFF;`);
  db.exec(`DROP TABLE IF EXISTS initiative_membres_new;`);
  db.exec(`
    CREATE TABLE initiative_membres_new (
      id                    INTEGER PRIMARY KEY AUTOINCREMENT,
      initiative_id         INTEGER NOT NULL,
      user_id               INTEGER NOT NULL,
      fonction              TEXT,
      statut                TEXT NOT NULL DEFAULT 'en_attente'
                            CHECK(statut IN ('en_attente','accepte','refuse','suspendu','radie','expire')),
      created_at            TEXT DEFAULT (datetime('now')),
      updated_at            TEXT DEFAULT (datetime('now')),
      message               TEXT,
      formule_id            INTEGER,
      mode_adhesion         TEXT,
      date_debut            TEXT,
      date_fin              TEXT,
      visible_publiquement  INTEGER DEFAULT 1,
      UNIQUE(initiative_id, user_id),
      FOREIGN KEY(initiative_id) REFERENCES initiatives(id) ON DELETE CASCADE,
      FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
    );
    INSERT INTO initiative_membres_new SELECT id,initiative_id,user_id,fonction,statut,created_at,updated_at,message,formule_id,mode_adhesion,date_debut,date_fin,visible_publiquement FROM initiative_membres;
    DROP TABLE initiative_membres;
    ALTER TABLE initiative_membres_new RENAME TO initiative_membres;
  `);
  db.exec(`PRAGMA foreign_keys=ON;`);
})();

/* Migration : adhesion_membres — statut 'radie' (module Adhésions, incrément 3, 2026-08-07 :
   rebuild pour lever l'ancien CHECK, même pattern que la migration offres ci-dessus). Un
   membre radié ne doit plus jamais réapparaître comme actif nulle part (relances, listes de
   diffusion, quota de places) — traité comme une fin définitive, contrairement à "suspendu"
   qui reste réversible. */
;(function migrateAdhesionMembresRadie() {
  const tblSql = db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='adhesion_membres'").get();
  if (!tblSql || !tblSql.sql || tblSql.sql.includes("'radie'")) return;
  db.exec(`PRAGMA foreign_keys=OFF;`);
  db.exec(`DROP TABLE IF EXISTS adhesion_membres_new;`);
  db.exec(`
    CREATE TABLE adhesion_membres_new (
      id                  INTEGER PRIMARY KEY AUTOINCREMENT,
      formule_id          INTEGER NOT NULL,
      initiative_id       INTEGER NOT NULL,
      linked_user_id      INTEGER,
      nom                 TEXT NOT NULL,
      prenom              TEXT,
      email               TEXT,
      telephone           TEXT,
      photo_url           TEXT,
      adresse             TEXT,
      pays                TEXT,
      ville               TEXT,
      observations        TEXT,
      statut              TEXT NOT NULL DEFAULT 'en_attente'
                          CHECK(statut IN ('en_attente','a_jour','non_a_jour','suspendu','radie')),
      date_adhesion       TEXT,
      date_expiration     TEXT,
      montant_paye        REAL,
      mode_paiement       TEXT,
      numero_recu         TEXT,
      stripe_customer_id  TEXT,
      stripe_subscription_id TEXT,
      badges_json         TEXT DEFAULT '[]',
      reponses_json       TEXT DEFAULT '{}',
      created_at          TEXT DEFAULT (datetime('now')),
      updated_at          TEXT DEFAULT (datetime('now')),
      relances_jours_json TEXT,
      relances_canal      TEXT,
      date_naissance      TEXT,
      card_status        TEXT DEFAULT 'not_edited',
      card_edited_at      TEXT,
      card_delivered_at   TEXT,
      card_updated_by     INTEGER,
      numero_adherent     TEXT,
      fonction            TEXT,
      FOREIGN KEY(formule_id) REFERENCES adhesion_formules(id) ON DELETE CASCADE,
      FOREIGN KEY(initiative_id) REFERENCES initiatives(id) ON DELETE CASCADE,
      FOREIGN KEY(linked_user_id) REFERENCES users(id) ON DELETE SET NULL
    );
  `);
  /* Copie de TOUTES les colonnes communes (l'ancienne liste figée faisait perdre, sur une base neuve,
     relances_jours_json / relances_canal ajoutées plus haut par ALTER, puis les nouvelles colonnes). */
  const ancCols = db.prepare('PRAGMA table_info(adhesion_membres)').all().map(c => c.name);
  const nvCols = db.prepare('PRAGMA table_info(adhesion_membres_new)').all().map(c => c.name);
  const communes = nvCols.filter(c => ancCols.includes(c)).join(',');
  db.exec(`
    INSERT INTO adhesion_membres_new (${communes}) SELECT ${communes} FROM adhesion_membres;
    DROP TABLE adhesion_membres;
    ALTER TABLE adhesion_membres_new RENAME TO adhesion_membres;
  `);
  db.exec(`PRAGMA foreign_keys=ON;`);
})();

/* Complète conditions_obtention / documents_requis pour l'accréditation Formateur,
   restées vides depuis sa création initiale (colonnes ajoutées après coup). */
;(function completerAccredFormateur() {
  const def = db.prepare("SELECT id, conditions_obtention FROM accred_definitions WHERE type='createur_formations'").get();
  if (!def || def.conditions_obtention) return;
  db.prepare("UPDATE accred_definitions SET conditions_obtention=?, documents_requis=? WHERE id=?").run(
    "Disposer d'une expertise démontrable dans le domaine de formation visé (diplôme, certification professionnelle ou expérience équivalente) et s'engager à respecter la charte qualité des formateurs Diaspo'Actif.",
    JSON.stringify(["Pièce d'identité", "Justificatif de diplôme ou certification (si applicable)", "CV ou portfolio détaillant l'expérience professionnelle"]),
    def.id
  );
})();

/* ── Retours, réclamations et remboursements des commandes de boutique (lot G, 2026-11-10) ──
   Règles : voir server/retours.js et server/retours-config.js.
   - `retours` : un dossier par réclamation. Statuts : envoyee, precisions, acceptee, refusee, remboursement_en_cours, remboursee, litige, litige_traite.
   - `dispute_events` : historique en AJOUT SEUL (jamais de UPDATE ni de DELETE) : auteur, rôle, action, statut avant/après, heure serveur.
   - `refunds` : un remboursement demandé au prestataire. « confirme » n'est posé que sur preuve du prestataire (webhook Stripe ou état renvoyé par l'API PayPal).
   Les instantanés (nom du produit, prix) sont figés à l'ouverture du dossier : ils restent lisibles même si le produit est modifié ou supprimé. */
db.exec(`
  CREATE TABLE IF NOT EXISTS retours (
    id                   INTEGER PRIMARY KEY AUTOINCREMENT,
    commande_id          INTEGER NOT NULL,
    initiative_id        INTEGER NOT NULL,
    acheteur_id          INTEGER NOT NULL,
    produit_nom          TEXT,
    quantite             INTEGER DEFAULT 1,
    montant_commande     REAL,
    devise               TEXT DEFAULT 'EUR',
    regle_retour         TEXT,
    motif                TEXT NOT NULL,
    details              TEXT NOT NULL,
    photo_url            TEXT,
    statut               TEXT NOT NULL DEFAULT 'envoyee',
    decision             TEXT,
    motif_decision       TEXT,
    derniere_activite_at TEXT DEFAULT (datetime('now')),
    created_at           TEXT DEFAULT (datetime('now')),
    updated_at           TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(commande_id) REFERENCES commandes_vitrine(id),
    FOREIGN KEY(initiative_id) REFERENCES initiatives(id),
    FOREIGN KEY(acheteur_id) REFERENCES users(id)
  );
  CREATE INDEX IF NOT EXISTS idx_retours_acheteur ON retours(acheteur_id);
  CREATE INDEX IF NOT EXISTS idx_retours_initiative ON retours(initiative_id);
  CREATE INDEX IF NOT EXISTS idx_retours_commande ON retours(commande_id);

  CREATE TABLE IF NOT EXISTS dispute_events (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    retour_id     INTEGER NOT NULL,
    auteur_id     INTEGER,
    role          TEXT NOT NULL,
    action        TEXT NOT NULL,
    statut_avant  TEXT,
    statut_apres  TEXT,
    message       TEXT,
    piece_url     TEXT,
    created_at    TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(retour_id) REFERENCES retours(id)
  );
  CREATE INDEX IF NOT EXISTS idx_dispute_events_retour ON dispute_events(retour_id);

  CREATE TABLE IF NOT EXISTS refunds (
    id                  INTEGER PRIMARY KEY AUTOINCREMENT,
    retour_id           INTEGER NOT NULL,
    commande_id         INTEGER NOT NULL,
    provider            TEXT NOT NULL,
    compte_beneficiaire TEXT,
    montant             REAL NOT NULL,
    devise              TEXT DEFAULT 'EUR',
    provider_refund_id  TEXT,
    statut              TEXT NOT NULL DEFAULT 'demande',
    confirme_par        TEXT,
    confirme_at         TEXT,
    erreur              TEXT,
    demande_par         INTEGER,
    created_at          TEXT DEFAULT (datetime('now')),
    updated_at          TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(retour_id) REFERENCES retours(id),
    FOREIGN KEY(commande_id) REFERENCES commandes_vitrine(id)
  );
  CREATE INDEX IF NOT EXISTS idx_refunds_retour ON refunds(retour_id);
  CREATE INDEX IF NOT EXISTS idx_refunds_provider_ref ON refunds(provider_refund_id);
`);

/* Newsletter des initiatives (2026-11-11, étape N1) : abonnés d'UNE boutique, avec double confirmation et désabonnement propre à
   cette boutique. Aucun abonné n'est ajouté sans son consentement : un abonné « en_attente » ne reçoit jamais la newsletter.
   `jeton` : valeur aléatoire propre à la ligne, utilisée par les liens de confirmation et de désabonnement (jamais déductible de l'adresse). */
db.exec(`
  CREATE TABLE IF NOT EXISTS nl_abonnes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    initiative_id INTEGER NOT NULL,
    email TEXT NOT NULL,
    nom TEXT,
    source TEXT NOT NULL DEFAULT 'formulaire',
    statut TEXT NOT NULL DEFAULT 'en_attente',
    jeton TEXT NOT NULL,
    consentement_le TEXT,
    confirme_le TEXT,
    desabonne_le TEXT,
    derniere_confirmation_le TEXT,
    created_at TEXT DEFAULT (datetime('now')),
    UNIQUE(initiative_id, email),
    UNIQUE(jeton),
    FOREIGN KEY(initiative_id) REFERENCES initiatives(id)
  );
  CREATE INDEX IF NOT EXISTS idx_nl_abonnes_init ON nl_abonnes(initiative_id, statut);
`);

/* Newsletter, étape N2 (2026-11-11) : campagnes d'une boutique, liste figée des destinataires à l'envoi, liens suivis et signalements.
   Aucune statistique individuelle : les clics sont comptés par LIEN de campagne (jamais par personne), pas de pixel d'ouverture.
   nl_envois.statut : en_attente | envoi | envoye | echec | a_blanc | ignore (désabonné entre-temps). */
db.exec(`
  CREATE TABLE IF NOT EXISTS nl_campagnes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    initiative_id INTEGER NOT NULL,
    sujet TEXT NOT NULL,
    texte TEXT NOT NULL,
    modele TEXT NOT NULL DEFAULT 'libre',
    elements_json TEXT NOT NULL DEFAULT '[]',
    statut TEXT NOT NULL DEFAULT 'brouillon',
    mode_envoi TEXT,
    nb_destinataires INTEGER NOT NULL DEFAULT 0,
    envoye_le TEXT,
    termine_le TEXT,
    created_at TEXT DEFAULT (datetime('now')),
    updated_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(initiative_id) REFERENCES initiatives(id)
  );
  CREATE INDEX IF NOT EXISTS idx_nl_campagnes_init ON nl_campagnes(initiative_id, statut);

  CREATE TABLE IF NOT EXISTS nl_envois (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    campagne_id INTEGER NOT NULL,
    abonne_id INTEGER NOT NULL,
    statut TEXT NOT NULL DEFAULT 'en_attente',
    envoye_le TEXT,
    UNIQUE(campagne_id, abonne_id),
    FOREIGN KEY(campagne_id) REFERENCES nl_campagnes(id)
  );
  CREATE INDEX IF NOT EXISTS idx_nl_envois_camp ON nl_envois(campagne_id, statut);

  CREATE TABLE IF NOT EXISTS nl_liens (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    campagne_id INTEGER NOT NULL,
    chemin TEXT NOT NULL,
    libelle TEXT,
    clics INTEGER NOT NULL DEFAULT 0,
    FOREIGN KEY(campagne_id) REFERENCES nl_campagnes(id)
  );
  CREATE INDEX IF NOT EXISTS idx_nl_liens_camp ON nl_liens(campagne_id);

  CREATE TABLE IF NOT EXISTS nl_signalements (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    campagne_id INTEGER NOT NULL,
    abonne_id INTEGER NOT NULL,
    created_at TEXT DEFAULT (datetime('now')),
    UNIQUE(campagne_id, abonne_id),
    FOREIGN KEY(campagne_id) REFERENCES nl_campagnes(id)
  );
`);

/* Newsletter, étape N3 (2026-11-11) : demande d'accord unique envoyée aux comptes qui SUIVENT une boutique. Un compte n'est jamais ajouté
   à la liste sans répondre « oui » ; UNIQUE(initiative_id, user_id) garantit qu'il n'est interrogé qu'une seule fois par boutique. */
db.exec(`
  CREATE TABLE IF NOT EXISTS nl_demandes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    initiative_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    statut TEXT NOT NULL DEFAULT 'en_attente',
    created_at TEXT DEFAULT (datetime('now')),
    repondu_le TEXT,
    UNIQUE(initiative_id, user_id),
    FOREIGN KEY(initiative_id) REFERENCES initiatives(id),
    FOREIGN KEY(user_id) REFERENCES users(id)
  );
`);

/* Newsletter, étape N5 (2026-11-12) : suspension de l'envoi par l'administration. Une boutique suspendue garde ses brouillons et ses abonnés, mais ne peut
   plus faire de test ni lancer d'envoi. Une seule ligne par boutique ; la lever la supprime. Le motif est montré à la boutique. */
db.exec(`
  CREATE TABLE IF NOT EXISTS nl_suspensions (
    initiative_id INTEGER PRIMARY KEY,
    motif TEXT NOT NULL,
    par_user_id INTEGER,
    created_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(initiative_id) REFERENCES initiatives(id)
  );
`);

/* ── Équipe d'une boutique (2026-11-15) ── règles dans server/boutique-equipe.js.
   - boutique_equipe : une ligne par boutique et par personne. statut : invite, accepte, refuse, retire. droits_json : liste des droits cochés pour ce poste.
   - boutique_equipe_journal : qui a fait quoi sur la boutique au nom du propriétaire (ajout seul). */
db.exec(`
  CREATE TABLE IF NOT EXISTS boutique_equipe (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    initiative_id INTEGER NOT NULL,
    user_id       INTEGER NOT NULL,
    poste         TEXT NOT NULL,
    droits_json   TEXT DEFAULT '[]',
    message       TEXT,
    statut        TEXT NOT NULL DEFAULT 'invite',
    invite_par    INTEGER,
    accepte_le    TEXT,
    created_at    TEXT DEFAULT (datetime('now')),
    updated_at    TEXT DEFAULT (datetime('now')),
    UNIQUE(initiative_id, user_id),
    FOREIGN KEY(initiative_id) REFERENCES initiatives(id),
    FOREIGN KEY(user_id) REFERENCES users(id)
  );
  CREATE INDEX IF NOT EXISTS idx_boutique_equipe_user ON boutique_equipe(user_id, statut);

  CREATE TABLE IF NOT EXISTS boutique_equipe_journal (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    initiative_id INTEGER NOT NULL,
    acteur_id     INTEGER,
    poste         TEXT,
    action        TEXT NOT NULL,
    details       TEXT,
    created_at    TEXT DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS idx_boutique_equipe_journal_init ON boutique_equipe_journal(initiative_id, id);
`);

module.exports = db;
module.exports.backfillOfficialFollow = backfillOfficialFollow;
module.exports.generateDaId = generateDaId;
module.exports.generateDsId = generateDsId;

/* Transaction réelle (2026-08-09) — équivalent SQLite de db-pg.js:transaction().
   SQLite (une seule connexion persistante par processus, jamais de pool) n'a pas le piège de
   db-pg.js : `db` lui-même sert directement de "txDb", ses prepare()/exec() étant déjà tous
   sur la même connexion par construction. Même signature côté appelant dans les deux
   environnements : `await db.transaction(async (tx) => { ... tx.prepare(...)... })`. */
module.exports.transaction = async function transaction(fn) {
  db.exec("BEGIN");
  try {
    const resultat = await fn(db);
    db.exec("COMMIT");
    return resultat;
  } catch (e) {
    try { db.exec("ROLLBACK"); } catch (_) { /* rien à faire si déjà rompue */ }
    throw e;
  }
};
