/* ═════════════════════════════════════════════════════════════════════
   scripts/modules-config.js — LA CARTE OFFICIELLE DES MODULES DE DIASPO'ACTIF (2026-12-06)

   Règle du propriétaire : « tout ce qui est créé est rangé dans le dossier du travail correspondant ».
   Le code du site est « à plat » (pages à la racine, assets/, server/, tests/) : on ne peut pas le déplacer sans casser
   les adresses du site et les `require` du serveur. Le rangement se fait donc par CETTE CARTE :
     • chaque fichier du dépôt appartient à UN module (le premier dont une règle correspond, dans l'ordre ci-dessous) ;
     • `node scripts/carte-des-modules.js`            → régénère docs/CARTE-DES-MODULES.md (la carte lisible) ;
     • `node scripts/carte-des-modules.js --export D`  → construit le dossier de l'informaticien : D/<module>/<chemin> ;
     • `node --test tests/carte-des-modules.test.js`   → ÉCHOUE si un fichier n'est rangé dans aucun module.

   QUAND VOUS AJOUTEZ UN FICHIER : s'il ne tombe dans aucun module, ajoutez une règle (regex sur le chemin) au bon module ci-dessous,
   ou créez un module. Les règles les plus précises vont AVANT les générales (le premier module qui correspond l'emporte).
   ═════════════════════════════════════════════════════════════════════ */
"use strict";

const MODULES = [
  /* ───────────── Modules métier (du plus précis au plus général) ───────────── */
  {
    id: "14-koffi-assistant", nom: "Koffi — l'assistant intelligent",
    desc: "Koffi : guide de navigation, tuteur des formations, assistant du Business Plan, des sondages, des événements, des inscriptions, des comptes-rendus, du Réseau Pro, de l'Annuaire ; crédits et portefeuille Koffi ; administration de Koffi.",
    regles: [/(^|\/)(kofi|koffi)[-_.]/, /^server\/kofi\.js$/, /^KOFFI-/, /formation-koffi-reglages/, /(^|\/)admin-kofi\.js$/, /^tests\/koffi-/],
  },
  {
    id: "07-comptes-rendus", nom: "Comptes-rendus d'événements",
    desc: "Rédiger, publier, partager et relancer les comptes-rendus d'événements ; cartouche de rappel ; espace public des comptes-rendus.",
    regles: [/compte-rendu/, /comptes-rendus/, /(^|\/)cr-rappel/, /relances-comptes-rendus/, /bouton-compte-rendu/],
  },
  {
    id: "15-sondages-votes", nom: "Sondages, scrutins et votes",
    desc: "Création et passation de sondages, portefeuilles de sondages, rapports, partage ; votes sécurisés.",
    regles: [/sondage/, /(^|\/)votes\.html$/],
  },
  {
    id: "11-formations", nom: "Formations en ligne",
    desc: "Catalogue, studio de création, parcours, quiz, certificats PDF, documents, paiements des formations, relances, formations en boutique, FORMATION DIASPORA.",
    regles: [/formation/, /studio-(engine|render)/, /(^|\/)studio\.css$/, /^studio\.html$/, /parcours-formation/, /(^|\/)suivre-formation/, /(^|\/)tuto-lecture\.js$/, /^tests\/_formation-harness/, /(^|\/)attestation(-|\.)/, /verifier-attestation/],
  },
  {
    id: "12-business-plan", nom: "Business Plan",
    desc: "Éditeur de Business Plan (canvas, prévisionnel, SWOT, marché, dossier complet, Excel), exemples, évaluation de projets.",
    regles: [/(^|\/)bp-/, /business-plan/, /(^|\/)projets-evaluation/, /^docs\/business-plan/, /^assets\/media\/bp-exemple\//, /^motion\/scenario-business-plan/, /film-business-plan/, /business-plan-voix/],
  },
  {
    id: "13-cv-candidatures-emploi", nom: "CV, lettres, candidatures, emploi et recrutement",
    desc: "Créateur de CV, lettre de motivation, dossiers de candidatures, espace candidat, emplois et stages, recrutement, cartographie des compétences.",
    regles: [/(^|\/)cv-/, /(^|\/)cv\.|cv-extras/, /lettre/, /dossiers-candidatures/, /espace-candidat/, /emplois-stages/, /recrut/, /cartographie-competences/, /(^|\/)carte-mentale/, /cartes-mentales/],
  },
  {
    id: "16-good-deal-associe-collaborations", nom: "Good Deal, Mon Associé, collaborations, offres",
    desc: "Marché solidaire Good Deal, module Mon Associé, appels à contribution, offres et opportunités, annonces officielles.",
    regles: [/good-deal/, /(^|\/)deal\.html$/, /og-good-deal/, /mon-associe/, /collaborations/, /(^|\/)offres\.html$/, /offres-nuit/, /(^|\/)observations\.html$/, /(^|\/)observatoire\.html$/, /(^|\/)recensement/],
  },
  {
    id: "08-boutiques-vitrines-commerce", nom: "Boutiques, vitrines et commerce",
    desc: "Boutiques des comptes (types, rubriques, événements, finance, impact, portfolio, vidéo), exemples de boutiques, panier multi-vendeurs, devis, livraison, retours, commissions, avis.",
    regles: [/^exemples-boutiques\//, /(^|\/)boutique/, /(^|\/)atelier/, /atelier-demo/, /(^|\/)vitrines(-nuit-doree)?[.]/, /vitrines-nuit/, /apercu-profil-vitrine/, /(^|\/)panier/, /mes-devis/, /(^|\/)retours/, /commission/, /livraison/, /avis/, /acceptation-boutiques/, /publication-boutique/, /hero-boutiques/, /boutiques-maintenance/, /^maquettes-design\/boutiques/, /(^|\/)portfolio[.]/, /(^|\/)affiliation/, /(^|\/)apercu-(robot|miniature)/, /partenariats-affilies/, /preview-portfolio/, /verification-locale/],
  },
  {
    id: "09-paiements-adhesions-cagnottes", nom: "Paiements, adhésions, cotisations et cagnottes",
    desc: "Stripe, PayPal, Mobile Money, remboursements, centre financier, adhésions et cotisations, gestion des adhérents et cartes de membre, cagnottes, bouton Soutenir, litiges.",
    regles: [/^server\/payments\//, /paypal/, /stripe/, /paiement/, /(^|\/)adhesion/, /gestion-adherents/, /inscription-adherent/, /carte-(membre|diaspoactif|proto)/, /cagnotte/, /(^|\/)soutenir/, /centre-financier/, /ventes-transactions/, /litiges/, /don-banner/, /currency-manager/, /connect-particuliers/, /fiche-liaison/, /(^|\/)ledger/],
  },
  {
    id: "10-premium-abonnements", nom: "Premium et abonnements",
    desc: "Offre Premium (avantages, découverte, cycle de vie, renonciation), abonnement des comptes, parrainage, réductions de comptes liés, abonnements Réseau Pro.",
    regles: [/premium/, /(^|\/)mon-abonnement/, /subscription/, /parrainage/, /avantages-/, /reduction-comptes-lies/, /(^|\/)packages\.js$/, /abonnement/, /sidebar-premium/],
  },
  {
    id: "06-evenements-billetterie", nom: "Événements, billetterie et agenda",
    desc: "Création et page des événements (dont événement flash), inscriptions, billets, scanner, billetterie, agenda, programmation d'alertes, tracker de séances, partage WhatsApp.",
    regles: [/evenement/, /(^|\/)evt-/, /billet/, /(^|\/)scanner/, /(^|\/)agenda/, /programmation/, /alertes-evenements/, /(^|\/)tracker/, /(^|\/)tours\//, /(^|\/)partage-(evenement|publication)/, /^motion\/scenario-(evenement|fiche|inscription|telephone)/, /^assets\/media\/(evenement|fiche|inscription|telephone)/, /film-(flash|fiche|inscription|telephone)/, /lien-creation-evenement/, /(^|\/)mes-inscriptions/, /networking/, /lien-publication-porte-entree/, /(^|\/)insc-/, /inscription-publique/, /(^|\/)inscriptions-admin/, /inscrits-evenements/, /(^|\/)inscription-(presentation|film)/, /mes-evenements/],
  },
  {
    id: "05-fil-publications-messagerie", nom: "Fil d'actualité, publications, reels et messagerie",
    desc: "Fil d'actualité (ordre chronologique, grille), publications et propositions de publication, reels, messagerie et messages sécurisés, relances de messages, notifications, actualités.",
    regles: [/(^|\/)fil[-.]/, /(^|\/)fil-/, /(^|\/)posts?[-.]/, /accueil-fil/, /(^|\/)reels/, /messag/, /(^|\/)relance-/, /(^|\/)proposition-publication/, /musique-publication/, /pub-photo-musique/, /(^|\/)notif/, /(^|\/)actualites/, /photo-publication/, /(^|\/)upload-media/, /(^|\/)media-galerie/, /(^|\/)media-viewer/, /(^|\/)miniature-video/, /(^|\/)mp3-couper/, /(^|\/)signalement/, /(^|\/)annonce-officielle/, /(^|\/)annonces-admin/],
  },
  {
    id: "04-profils-annuaire-reseau", nom: "Profils, annuaire et recherche",
    desc: "Profil public (obligatoire, checklist), annuaire, recherche, comptes à l'honneur, structures et initiatives, immatriculation, score de confiance, QR de profil, contact externe.",
    regles: [/(^|\/)profil/, /(^|\/)profile-/, /annuaire/, /(^|\/)recherche/, /honneur/, /structures-initiative/, /immat/, /trust-score/, /completude/, /contact-externe/, /(^|\/)initiative-app/, /(^|\/)prolonger-fiche/, /(^|\/)domaines-activite/, /(^|\/)geo\.js/, /(^|\/)carte-monde/, /relais-diaspora/, /(^|\/)join\.html/, /(^|\/)invitation-apercu/, /transfert-gestionnaire/, /(^|\/)reseau[.]/, /(^|\/)reseau-/, /(^|\/)reseaux-sociaux/],
  },
  {
    id: "03-comptes-connexion-securite", nom: "Comptes, connexion et sécurité",
    desc: "Inscription, connexion, « Continuer avec Google », mot de passe, vérification d'e-mail, multi-appareils, comptes liés, comptes administrateur junior, accréditations, sécurité informatique, accès délégué.",
    /* `auth-google` placé ici, et non dans le module d'infrastructure : la règle /^server\// de
       celui-ci attraperait server/auth-google.js, mais c'est bien de connexion qu'il s'agit — et
       assets/auth-google.js ne tombait, lui, dans aucun module (le test l'a signalé). */
    regles: [/auth-google/, /(^|\/)(login|connexion|inscription|reset-password|mot-de-passe|verifier-email|restaurer-compte|bienvenue)/, /comptes-lies/, /comptes-test/, /multi-connexion/, /(^|\/)connexions?[.-]/, /confirmation-appareil/, /confirmation-code/, /connexion-code/, /accreditation/, /admin-(junior|acces)/, /acces-reserve/, /securite-informatique/, /(^|\/)security[.]/, /profil-obligatoire/, /(^|\/)onboarding/, /password-toggle/, /parametres-compte/, /daa-lang/],
  },
  {
    id: "17-newsletter-communication", nom: "Newsletter, influenceurs, assistance et FAQ",
    desc: "Newsletter (abonnés, campagnes, administration), Influenceur Diaspo'Actif (IDA), partage de comptes, support technique, assistance, FAQ.",
    regles: [/newsletter/, /influenceur/, /(^|\/)ida-/, /(^|\/)partage-compte/, /(^|\/)support-/, /(^|\/)assistance/, /(^|\/)chatbot/, /(^|\/)faq[.]/, /(^|\/)faq-/, /^tests\/faq-/],
  },
  {
    id: "18-site-vitrine-partenaires", nom: "Portail d'accueil, site vitrine et partenaires",
    desc: "Le site de présentation de Diaspo'Actif (qui sommes-nous, nos actions, rapports, FAQ), partenaires officiels et partenariats, photos et équipe.",
    regles: [/(^|\/)vitrine-/, /^site-vitrine/, /(^|\/)assets\/vitrine\//, /(^|\/)partenaires/, /partenariat/, /^assets\/partenaires\//, /(^|\/)vitrine-brand/, /(^|\/)index\.html$/, /(^|\/)demo(-nuit-doree)?[.]/, /soumission-da/, /depot-central/, /(^|\/)tmpcook/],
  },
  {
    id: "19-version-telephone", nom: "Version téléphone (application)",
    desc: "L'application téléphone m.html : écran de chaque module, redirection téléphone, installation (PWA), téléchargement de l'appli, invitation.",
    regles: [/(^|\/)m[.-]/, /(^|\/)m\.(html|js|css)$/, /^assets\/m-/, /^manifest/, /prototype-mobile/, /pwa-install/, /telecharger-app/, /invitation-telechargement/, /(^|\/)sw\.js$/, /(^|\/)icons\//],
  },
  {
    id: "20-administration", nom: "Administration et tableaux de bord",
    desc: "Tableaux de bord de chaque type de compte (utilisateur, initiative, collectivité, partenaire, administrateur…), panneaux d'administration, modération, statistiques, menus.",
    regles: [/(^|\/)dashboard/, /(^|\/)admin-/, /menu-(admin|modules)/, /-admin[.]/, /(^|\/)statistiques/, /(^|\/)controle\.html/, /(^|\/)widget-/, /(^|\/)nav-/, /sidebar/, /notifs-admin/, /espace-simulation/],
  },
  {
    id: "22-legal-conformite", nom: "Documents légaux et conformité",
    desc: "CGU, CGV, mentions légales, politique de confidentialité et de cookies, charte, conformité interne, bandeau de cookies, pied de page légal.",
    regles: [/(^|\/)(cgu|cgv|charte|mentions-legales|politique-)/, /confidentialite/, /cookies/, /CONFORMITE/, /legal/],
  },
  {
    id: "21-medias-films-tutoriels", nom: "Médias, films, musiques et tutoriels",
    desc: "Bibliothèque de génériques, animations, musiques et sons ; films « Comment ça marche » et leurs voix ; scénarios de motion ; centre des tutoriels et vidéos tutoriels.",
    regles: [/^server\/assets\//, /^motion\//, /^assets\/media\/(?!bp-exemple\/)/, /^assets\/videos/, /(^|\/)videos-/, /(^|\/)admin-videos/, /(^|\/)tutoriels/, /(^|\/)tuto-/, /voix/],
  },
  /* ───────────── Fondations (en dernier : ce qui reste du socle commun) ───────────── */
  {
    id: "02-design-et-interface", nom: "Design, styles et composants communs",
    desc: "Feuilles de style communes (thème Nuit dorée, adaptation écran), composants d'interface réutilisables, bannières, icônes, logos, animations.",
    regles: [/-nuit-doree[.]/, /^assets\/(styles|responsive|design-upgrade|ui-enhancements|theme|icones|banner|banniere|ui|guided|gsap|rich-editor|image-cropper|galerie|doc-viewer|module-aide|oz|guide-champ|hero|bandeau|logo|og-|back|data|app|trophee|accueil-pourquoi|simulations|ds[.])/, /design-system/, /ds-audit/, /^maquettes-design\//, /^design-demos\//],
  },
  {
    id: "01-socle-technique", nom: "Socle technique : serveur, base de données, déploiement, outils",
    desc: "Serveur Node.js, base de données (SQLite/Neon), authentification, envoi d'e-mails, sauvegarde, déploiement Vercel, scripts de migration, banc de test commun.",
    regles: [/^server\//, /^api\//, /^scripts\//, /^tools\//, /^backups\//, /^\.github\//, /^vercel\.json$/, /^package(-lock)?\.json$/, /^\.gitignore$/, /^\.gitattributes$/, /^\.dockerignore$/, /^\.env\.example$/, /^docker-compose\.yml$/, /^docker\//, /^robots\.txt$/, /^start-local\.ps1$/, /carte-des-modules/, /modules-config/, /^404\.html$/, /^tests\/_/, /^tests\/(db-|corps-|codes-|depot-|xls|xlsx)/, /^tests\/ECHECS-CONNUS\.txt$/, /^tests\/(crons-etanches|secrets-|environnement-|copier-medias-)/],
  },
  {
    id: "24-outils-de-conception-claude", nom: "Outils de conception (Claude Code, Impeccable)",
    desc: "Compétences et réglages de l'assistant de développement (Claude Code) et du contrôle de design (Impeccable). Ne fait pas partie du site.",
    regles: [/^\.claude\//, /^\.impeccable\//],
  },
  {
    id: "23-documentation", nom: "Documentation",
    desc: "Notes de conception et cahiers des charges.",
    regles: [/^docs\//, /\.md$/, /^CLAUDE\.md$/],
  },
];

/* Fichiers qui ne sont pas du travail livrable (jamais rangés, jamais exportés). */
/* `_debug*` / `_tmp*` : scripts jetables de dépannage (souvent avec des clés en dur) — jamais à remettre à l'informaticien. */
const IGNORER = [/^node_modules\//, /^\.git\//, /(^|\/)\.DS_Store$/, /\.db(-wal|-shm|-journal)?$/, /^_(debug|tmp)[^/]*$/];

/* Modules testés EN PREMIER (leurs fichiers ressemblent à ceux d'autres modules : tout `m-…` est l'appli téléphone, tout film est dans les médias…). */
const PRIORITAIRES = ["24-outils-de-conception-claude", "19-version-telephone", "21-medias-films-tutoriels"];
const ORDRE = [...PRIORITAIRES.map((id) => MODULES.find((m) => m.id === id)), ...MODULES.filter((m) => !PRIORITAIRES.includes(m.id))];

function moduleDe(chemin) {
  const c = String(chemin).replace(/\\/g, "/");
  if (IGNORER.some((r) => r.test(c))) return null;
  for (const m of ORDRE) if (m.regles.some((r) => r.test(c))) return m;
  return undefined;   /* undefined = non rangé (à ranger) ; null = volontairement ignoré */
}

module.exports = { MODULES, IGNORER, moduleDe };
