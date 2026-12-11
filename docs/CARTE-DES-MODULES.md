# Carte des modules de Diaspo'Actif

> Fichier **généré** par `node scripts/carte-des-modules.js` — ne pas le modifier à la main : modifiez `scripts/modules-config.js`, puis relancez la commande.

Le code du site est « à plat » (pages à la racine, `assets/`, `server/`, `tests/`) : c'est ce qui permet au site de fonctionner. Cette carte range **chacun des 1140 fichiers** dans **un module de travail**. Pour obtenir un dossier trié par module (copie), lancer : `node scripts/carte-des-modules.js --export <dossier>`.

## Les modules

| Module | Contenu | Fichiers |
|---|---|---:|
| [01-socle-technique — Socle technique : serveur, base de données, déploiement, outils](#01-socle-technique) | Serveur Node.js, base de données (SQLite/Neon), authentification, envoi d'e-mails, sauvegarde, déploiement Vercel, scripts de migration, banc de test commun. | 56 |
| [02-design-et-interface — Design, styles et composants communs](#02-design-et-interface) | Feuilles de style communes (thème Nuit dorée, adaptation écran), composants d'interface réutilisables, bannières, icônes, logos, animations. | 72 |
| [03-comptes-connexion-securite — Comptes, connexion et sécurité](#03-comptes-connexion-securite) | Inscription, connexion, mot de passe, vérification d'e-mail, multi-appareils, comptes liés, comptes administrateur junior, accréditations, sécurité informatique, accès délégué. | 40 |
| [04-profils-annuaire-reseau — Profils, annuaire et recherche](#04-profils-annuaire-reseau) | Profil public (obligatoire, checklist), annuaire, recherche, comptes à l'honneur, structures et initiatives, immatriculation, score de confiance, QR de profil, contact externe. | 42 |
| [05-fil-publications-messagerie — Fil d'actualité, publications, reels et messagerie](#05-fil-publications-messagerie) | Fil d'actualité (ordre chronologique, grille), publications et propositions de publication, reels, messagerie et messages sécurisés, relances de messages, notifications, actualités. | 47 |
| [06-evenements-billetterie — Événements, billetterie et agenda](#06-evenements-billetterie) | Création et page des événements (dont événement flash), inscriptions, billets, scanner, billetterie, agenda, programmation d'alertes, tracker de séances, partage WhatsApp. | 50 |
| [07-comptes-rendus — Comptes-rendus d'événements](#07-comptes-rendus) | Rédiger, publier, partager et relancer les comptes-rendus d'événements ; cartouche de rappel ; espace public des comptes-rendus. | 11 |
| [08-boutiques-vitrines-commerce — Boutiques, vitrines et commerce](#08-boutiques-vitrines-commerce) | Boutiques des comptes (types, rubriques, événements, finance, impact, portfolio, vidéo), exemples de boutiques, panier multi-vendeurs, devis, livraison, retours, commissions, avis. | 142 |
| [09-paiements-adhesions-cagnottes — Paiements, adhésions, cotisations et cagnottes](#09-paiements-adhesions-cagnottes) | Stripe, PayPal, Mobile Money, remboursements, centre financier, adhésions et cotisations, gestion des adhérents et cartes de membre, cagnottes, bouton Soutenir, litiges. | 41 |
| [10-premium-abonnements — Premium et abonnements](#10-premium-abonnements) | Offre Premium (avantages, découverte, cycle de vie, renonciation), abonnement des comptes, parrainage, réductions de comptes liés, abonnements Réseau Pro. | 20 |
| [11-formations — Formations en ligne](#11-formations) | Catalogue, studio de création, parcours, quiz, certificats PDF, documents, paiements des formations, relances, formations en boutique, FORMATION DIASPORA. | 70 |
| [12-business-plan — Business Plan](#12-business-plan) | Éditeur de Business Plan (canvas, prévisionnel, SWOT, marché, dossier complet, Excel), exemples, évaluation de projets. | 45 |
| [13-cv-candidatures-emploi — CV, lettres, candidatures, emploi et recrutement](#13-cv-candidatures-emploi) | Créateur de CV, lettre de motivation, dossiers de candidatures, espace candidat, emplois et stages, recrutement, cartographie des compétences. | 27 |
| [14-koffi-assistant — Koffi — l'assistant intelligent](#14-koffi-assistant) | Koffi : guide de navigation, tuteur des formations, assistant du Business Plan, des sondages, des événements, des inscriptions, des comptes-rendus, du Réseau Pro, de l'Annuaire ; crédits et portefeuille Koffi ; administration de Koffi. | 67 |
| [15-sondages-votes — Sondages, scrutins et votes](#15-sondages-votes) | Création et passation de sondages, portefeuilles de sondages, rapports, partage ; votes sécurisés. | 16 |
| [16-good-deal-associe-collaborations — Good Deal, Mon Associé, collaborations, offres](#16-good-deal-associe-collaborations) | Marché solidaire Good Deal, module Mon Associé, appels à contribution, offres et opportunités, annonces officielles. | 20 |
| [17-newsletter-communication — Newsletter, influenceurs, assistance et FAQ](#17-newsletter-communication) | Newsletter (abonnés, campagnes, administration), Influenceur Diaspo'Actif (IDA), partage de comptes, support technique, assistance, FAQ. | 24 |
| [18-site-vitrine-partenaires — Portail d'accueil, site vitrine et partenaires](#18-site-vitrine-partenaires) | Le site de présentation de Diaspo'Actif (qui sommes-nous, nos actions, rapports, FAQ), partenaires officiels et partenariats, photos et équipe. | 67 |
| [19-version-telephone — Version téléphone (application)](#19-version-telephone) | L'application téléphone m.html : écran de chaque module, redirection téléphone, installation (PWA), téléchargement de l'appli, invitation. | 49 |
| [20-administration — Administration et tableaux de bord](#20-administration) | Tableaux de bord de chaque type de compte (utilisateur, initiative, collectivité, partenaire, administrateur…), panneaux d'administration, modération, statistiques, menus. | 24 |
| [21-medias-films-tutoriels — Médias, films, musiques et tutoriels](#21-medias-films-tutoriels) | Bibliothèque de génériques, animations, musiques et sons ; films « Comment ça marche » et leurs voix ; scénarios de motion ; centre des tutoriels et vidéos tutoriels. | 90 |
| [22-legal-conformite — Documents légaux et conformité](#22-legal-conformite) | CGU, CGV, mentions légales, politique de confidentialité et de cookies, charte, conformité interne, bandeau de cookies, pied de page légal. | 13 |
| [23-documentation — Documentation](#23-documentation) | Notes de conception et cahiers des charges. | 3 |
| [24-outils-de-conception-claude — Outils de conception (Claude Code, Impeccable)](#24-outils-de-conception-claude) | Compétences et réglages de l'assistant de développement (Claude Code) et du contrôle de design (Impeccable). Ne fait pas partie du site. | 104 |

<a id="01-socle-technique"></a>
## 01-socle-technique — Socle technique : serveur, base de données, déploiement, outils

Serveur Node.js, base de données (SQLite/Neon), authentification, envoi d'e-mails, sauvegarde, déploiement Vercel, scripts de migration, banc de test commun.

56 fichiers.

<details><summary><b>Pages (ce que voit la personne)</b> — 1</summary>

- `404.html`

</details>

<details><summary><b>Serveur : routes et logique (server/, api/)</b> — 31</summary>

- `api/index.js`
- `server/README.md`
- `server/auth.js`
- `server/backup.js`
- `server/check-fil-posts.js`
- `server/db-pg.js`
- `server/db.js`
- `server/depot-detourne.js`
- `server/fix-bigint.js`
- `server/fix-db-await.js`
- `server/fix-neon.js`
- `server/images-cdn.js`
- `server/index.js`
- `server/mailer.js`
- `server/migrer-documents-prives.js`
- `server/migrer-images-cdn.js`
- `server/package-lock.json`
- `server/package.json`
- `server/pdf-metrics.js`
- `server/pdf-simple.js`
- `server/pg-init.js`
- `server/push.js`
- `server/qr-code.js`
- `server/routes_list.txt`
- `server/seed-comptes.js`
- `server/seed.js`
- `server/test-conv.js`
- `server/upload.js`
- `server/xls-formules.js`
- `server/xls-lecteur.js`
- `server/xlsx-lecteur.js`

</details>

<details><summary><b>Tests automatiques</b> — 11</summary>

- `tests/_documents-fabrique.js`
- `tests/_faux-connect-preload.js`
- `tests/_faux-retours-preload.js`
- `tests/_xls-fabrique.js`
- `tests/carte-des-modules.test.js`
- `tests/codes-sans-ambiguite.test.js`
- `tests/corps-volumineux-query.test.js`
- `tests/db-fresh-boot.test.js`
- `tests/depot-detourne.test.js`
- `tests/xls-lecteur.test.js`
- `tests/xlsx-lecteur.test.js`

</details>

<details><summary><b>Configuration et outils</b> — 13</summary>

- `.github/workflows/claude-code-review.yml`
- `.github/workflows/claude.yml`
- `.gitignore`
- `package-lock.json`
- `package.json`
- `robots.txt`
- `scripts/add-await.js`
- `scripts/carte-des-modules.js`
- `scripts/generer-miniatures.js`
- `scripts/inject-design.js`
- `scripts/modules-config.js`
- `start-local.ps1`
- `vercel.json`

</details>

<a id="02-design-et-interface"></a>
## 02-design-et-interface — Design, styles et composants communs

Feuilles de style communes (thème Nuit dorée, adaptation écran), composants d'interface réutilisables, bannières, icônes, logos, animations.

72 fichiers.

<details><summary><b>Pages (ce que voit la personne)</b> — 16</summary>

- `design-demos/Accueil Diaspo'Actif — Refonte Impeccable.html`
- `design-demos/Promo Diaspo'Actif — Motion.html`
- `design-system-docs.html`
- `ds-audit.html`
- `maquettes-design/accueil-A-prestige.html`
- `maquettes-design/accueil-B-nuit-doree.html`
- `maquettes-design/apercu/audit.js`
- `maquettes-design/apercu/engine.js`
- `maquettes-design/apercu/maintenance-texte-ordinateur.png`
- `maquettes-design/apercu/maintenance-texte-telephone.png`
- `maquettes-design/apercu/proxy.js`
- `maquettes-design/apercu/theme.css`
- `maquettes-design/apercu/vitrines-reel.png`
- `maquettes-design/mes-produits-parametres.html`
- `maquettes-design/verif-mes-produits.html`
- `maquettes-design/verif-mes-videos.html`

</details>

<details><summary><b>Interface : scripts, styles, images (assets/)</b> — 56</summary>

- `assets/accueil-pourquoi-dispersion.png`
- `assets/accueil-pourquoi-impact.png`
- `assets/accueil-pourquoi-reseau.png`
- `assets/app.js`
- `assets/back-button.js`
- `assets/back-to-dashboard.js`
- `assets/bandeau-cotisations-adhesions.webp`
- `assets/banner-angles.svg`
- `assets/banner-bordeaux.svg`
- `assets/banner-circuit.svg`
- `assets/banner-damier.svg`
- `assets/banner-default.svg`
- `assets/banner-diagonale.svg`
- `assets/banner-foret.svg`
- `assets/banner-map.svg`
- `assets/banner-moutarde.svg`
- `assets/banner-presets.js`
- `assets/banner-skyline-violet.svg`
- `assets/banner-tech-bleu.svg`
- `assets/banniere-projets-diaspora.png`
- `assets/data.js`
- `assets/design-upgrade.css`
- `assets/design-upgrade.v2.css`
- `assets/doc-viewer.css`
- `assets/doc-viewer.js`
- `assets/ds.css`
- `assets/ds.js`
- `assets/expansion-nuit-doree.css`
- `assets/galerie-lightbox.js`
- `assets/gsap-animations.js`
- `assets/guide-champ.js`
- `assets/guided-tour.css`
- `assets/guided-tour.js`
- `assets/icones-uniformes.js`
- `assets/image-cropper.js`
- `assets/logo-roundel.webp`
- `assets/logo.png`
- `assets/logo.svg`
- `assets/mes-espace-nuit-doree.css`
- `assets/module-aide-ui.js`
- `assets/module-aide.js`
- `assets/og-image.png`
- `assets/oz.js`
- `assets/pages-initiative-nuit-doree.css`
- `assets/responsive.css`
- `assets/responsive.v2.css`
- `assets/rich-editor.js`
- `assets/simulations-registre.js`
- `assets/styles.css`
- `assets/styles.v2.css`
- `assets/theme-manager.css`
- `assets/theme-manager.js`
- `assets/theme-nuit-doree.css`
- `assets/trophee-diaspora-affiche.webp`
- `assets/ui-enhancements.css`
- `assets/ui-enhancements.v2.css`

</details>

<a id="03-comptes-connexion-securite"></a>
## 03-comptes-connexion-securite — Comptes, connexion et sécurité

Inscription, connexion, mot de passe, vérification d'e-mail, multi-appareils, comptes liés, comptes administrateur junior, accréditations, sécurité informatique, accès délégué.

40 fichiers.

<details><summary><b>Pages (ce que voit la personne)</b> — 19</summary>

- `accreditation-admin.html`
- `accreditation.html`
- `accreditations.html`
- `admin-acces-delegue.html`
- `bienvenue.html`
- `comptes-lies-admin.html`
- `comptes-lies.html`
- `comptes-test.html`
- `connexion.html`
- `inscription-partenaire.html`
- `inscription.html`
- `login-administrateur-junior.html`
- `login.html`
- `mot-de-passe-oublie.html`
- `parametres-compte.html`
- `reset-password.html`
- `restaurer-compte.html`
- `securite-informatique.html`
- `verifier-email.html`

</details>

<details><summary><b>Interface : scripts, styles, images (assets/)</b> — 9</summary>

- `assets/comptes-lies-nuit-doree.css`
- `assets/confirmation-appareil.js`
- `assets/connexion-nuit-doree.css`
- `assets/connexions.js`
- `assets/inscription-nuit-doree.css`
- `assets/multi-connexion.js`
- `assets/onboarding.js`
- `assets/parametres-compte-nuit-doree.css`
- `assets/password-toggle.js`

</details>

<details><summary><b>Serveur : routes et logique (server/, api/)</b> — 8</summary>

- `server/acces-reserve.js`
- `server/accreditation-simple.js`
- `server/admin-junior.js`
- `server/confirmation-appareil.js`
- `server/connexions.js`
- `server/daa-lang.js`
- `server/multi-connexion.js`
- `server/security.js`

</details>

<details><summary><b>Tests automatiques</b> — 4</summary>

- `tests/accreditation-simple.test.js`
- `tests/admin-junior.test.js`
- `tests/connexion-code-email.test.js`
- `tests/multi-connexion.test.js`

</details>

<a id="04-profils-annuaire-reseau"></a>
## 04-profils-annuaire-reseau — Profils, annuaire et recherche

Profil public (obligatoire, checklist), annuaire, recherche, comptes à l'honneur, structures et initiatives, immatriculation, score de confiance, QR de profil, contact externe.

42 fichiers.

<details><summary><b>Pages (ce que voit la personne)</b> — 11</summary>

- `annuaire.html`
- `honneur-admin.html`
- `initiative-app.html`
- `join.html`
- `profil-app.html`
- `profil-collectivite-app.html`
- `recherche.html`
- `relais-diaspora-admin.html`
- `relais-diaspora-invite.html`
- `reseau.html`
- `reseaux-sociaux.html`

</details>

<details><summary><b>Interface : scripts, styles, images (assets/)</b> — 22</summary>

- `assets/annuaire-cards.css`
- `assets/annuaire-nuit-doree.css`
- `assets/carte-monde-anime.js`
- `assets/carte-monde-animee.js`
- `assets/contact-externe.js`
- `assets/domaines-activite.js`
- `assets/geo.js`
- `assets/honneur-affichage.js`
- `assets/honneur-compte.js`
- `assets/immat-type.js`
- `assets/profil-accueil.js`
- `assets/profil-checklist.js`
- `assets/profil-nuit-doree.css`
- `assets/profile-qr.js`
- `assets/prolonger-fiche.js`
- `assets/recherche-contacts.js`
- `assets/recherche-nuit-doree.css`
- `assets/reseau-nuit-doree.css`
- `assets/reseau-pro.css`
- `assets/reseaux-sociaux-nuit-doree.css`
- `assets/structures-initiative.js`
- `assets/trust-score.js`

</details>

<details><summary><b>Serveur : routes et logique (server/, api/)</b> — 7</summary>

- `server/completude.js`
- `server/contact-externe.js`
- `server/honneur.js`
- `server/immatriculation.js`
- `server/profil-obligatoire.js`
- `server/profil-public.js`
- `server/transfert-gestionnaire.js`

</details>

<details><summary><b>Tests automatiques</b> — 2</summary>

- `tests/profil-clic-boutique.test.js`
- `tests/reseau-comptes-supprimes.test.js`

</details>

<a id="05-fil-publications-messagerie"></a>
## 05-fil-publications-messagerie — Fil d'actualité, publications, reels et messagerie

Fil d'actualité (ordre chronologique, grille), publications et propositions de publication, reels, messagerie et messages sécurisés, relances de messages, notifications, actualités.

47 fichiers.

<details><summary><b>Pages (ce que voit la personne)</b> — 4</summary>

- `actualites.html`
- `annonces-admin.html`
- `fil-actualite-app.html`
- `messagerie.html`

</details>

<details><summary><b>Interface : scripts, styles, images (assets/)</b> — 26</summary>

- `assets/accueil-fil.js`
- `assets/actualites-nuit-doree.css`
- `assets/annonce-officielle.css`
- `assets/annonce-officielle.js`
- `assets/fil-cartouches.css`
- `assets/fil-grille.css`
- `assets/fil-grille.js`
- `assets/fil-nuit-doree.css`
- `assets/media-galerie.js`
- `assets/media-viewer.css`
- `assets/media-viewer.js`
- `assets/message-securise.js`
- `assets/messagerie-nuit-doree.css`
- `assets/messages-auto.js`
- `assets/miniature-video.js`
- `assets/mp3-couper.js`
- `assets/notif-invite.js`
- `assets/posts-modal-nuit-doree.css`
- `assets/posts.js`
- `assets/pub-photo-musique.js`
- `assets/reels-creer.js`
- `assets/reels-profil.js`
- `assets/reels-upload.js`
- `assets/reels.js`
- `assets/signalement.js`
- `assets/upload-media.js`

</details>

<details><summary><b>Serveur : routes et logique (server/, api/)</b> — 9</summary>

- `server/fil-accueil.js`
- `server/fil-programmes.js`
- `server/message-securise.js`
- `server/musique-publication.js`
- `server/notifs-admin.js`
- `server/proposition-publication.js`
- `server/reels-upload.js`
- `server/relance-messages.js`
- `server/relance-publication.js`

</details>

<details><summary><b>Tests automatiques</b> — 8</summary>

- `tests/fichiers-refus-messages.test.js`
- `tests/fil-accueil.test.js`
- `tests/message-securise.test.js`
- `tests/mp3-couper.test.js`
- `tests/musique-publication.test.js`
- `tests/photo-publication-mobile.test.js`
- `tests/proposition-publication.test.js`
- `tests/relance-messages.test.js`

</details>

<a id="06-evenements-billetterie"></a>
## 06-evenements-billetterie — Événements, billetterie et agenda

Création et page des événements (dont événement flash), inscriptions, billets, scanner, billetterie, agenda, programmation d'alertes, tracker de séances, partage WhatsApp.

50 fichiers.

<details><summary><b>Pages (ce que voit la personne)</b> — 11</summary>

- `agenda.html`
- `billetterie.html`
- `evenements-app.html`
- `inscription-publique.html`
- `inscriptions-admin.html`
- `maquettes-design/networking-evenement.html`
- `mes-billets.html`
- `mes-evenements-nouveau-design.html`
- `mes-inscriptions-evt.html`
- `programmation.html`
- `scanner.html`

</details>

<details><summary><b>Interface : scripts, styles, images (assets/)</b> — 19</summary>

- `assets/agenda-nuit-doree.css`
- `assets/alertes-evenements.js`
- `assets/billetterie-nuit-doree.css`
- `assets/evenement-cartes-boutons.css`
- `assets/evenement-flash-nuit-doree.css`
- `assets/evenement-promo.css`
- `assets/evenements-nuit-doree.css`
- `assets/evt-temporel.js`
- `assets/inscription-film.js`
- `assets/inscription-publique-nuit-doree.css`
- `assets/inscriptions-admin-nuit-doree.css`
- `assets/mes-inscriptions-nuit-doree.css`
- `assets/programmation-nuit-doree.css`
- `assets/scanner-nuit-doree.css`
- `assets/tours/tour-evenement-dashboard.js`
- `assets/tours/tour-evenement.js`
- `assets/tours/tour-inscription.js`
- `assets/tours/tour-inscriptions-admin.js`
- `assets/tracker-ui.js`

</details>

<details><summary><b>Serveur : routes et logique (server/, api/)</b> — 6</summary>

- `server/insc-export.js`
- `server/networking-regles.js`
- `server/partage-evenement.js`
- `server/tracker-calcul.js`
- `server/tracker-routes.js`
- `server/tracker-seances.js`

</details>

<details><summary><b>Tests automatiques</b> — 13</summary>

- `tests/evenement-date-fin.test.js`
- `tests/insc-controle-affluence.test.js`
- `tests/insc-export.test.js`
- `tests/insc-jamais-fermee.test.js`
- `tests/insc-reprise.test.js`
- `tests/insc-reseau-pro.test.js`
- `tests/inscription-presentation-bio.test.js`
- `tests/inscrits-evenements.test.js`
- `tests/lien-creation-evenement-flash.test.js`
- `tests/lien-publication-porte-entree.test.js`
- `tests/networking-regles.test.js`
- `tests/partage-evenement-whatsapp.test.js`
- `tests/partage-publication-whatsapp.test.js`

</details>

<details><summary><b>Documentation</b> — 1</summary>

- `docs/networking-evenement-cahier-des-charges.md`

</details>

<a id="07-comptes-rendus"></a>
## 07-comptes-rendus — Comptes-rendus d'événements

Rédiger, publier, partager et relancer les comptes-rendus d'événements ; cartouche de rappel ; espace public des comptes-rendus.

11 fichiers.

<details><summary><b>Pages (ce que voit la personne)</b> — 3</summary>

- `compte-rendu-app.html`
- `comptes-rendus.html`
- `relances-comptes-rendus-admin.html`

</details>

<details><summary><b>Interface : scripts, styles, images (assets/)</b> — 4</summary>

- `assets/bouton-compte-rendu.css`
- `assets/compte-rendu.css`
- `assets/comptes-rendus-nuit-doree.css`
- `assets/cr-rappel-carte.js`

</details>

<details><summary><b>Serveur : routes et logique (server/, api/)</b> — 1</summary>

- `server/cr-rappel.js`

</details>

<details><summary><b>Tests automatiques</b> — 3</summary>

- `tests/compte-rendu-partage.test.js`
- `tests/comptes-rendus-espace.test.js`
- `tests/cr-rappel.test.js`

</details>

<a id="08-boutiques-vitrines-commerce"></a>
## 08-boutiques-vitrines-commerce — Boutiques, vitrines et commerce

Boutiques des comptes (types, rubriques, événements, finance, impact, portfolio, vidéo), exemples de boutiques, panier multi-vendeurs, devis, livraison, retours, commissions, avis.

142 fichiers.

<details><summary><b>Pages (ce que voit la personne)</b> — 50</summary>

- `apercu-profil-vitrine.html`
- `atelier-boutiques.html`
- `avis.html`
- `boutique-evenements.html`
- `boutique-finance.html`
- `boutique-impact.html`
- `boutique-nouveau-design.html`
- `boutique-video.html`
- `boutique.html`
- `exemples-boutiques/boutique.html`
- `exemples-boutiques/evenements.html`
- `exemples-boutiques/exemple-commun.js`
- `exemples-boutiques/fin-img/fin-hero.jpg`
- `exemples-boutiques/fin-img/fin-prog-entreprendre.jpg`
- `exemples-boutiques/fin-img/fin-prog-port.jpg`
- `exemples-boutiques/fin-img/fin-prog-solaire.jpg`
- `exemples-boutiques/img/provisoire/p01.svg`
- `exemples-boutiques/img/provisoire/p02.svg`
- `exemples-boutiques/img/provisoire/p03.svg`
- `exemples-boutiques/img/provisoire/p04.svg`
- `exemples-boutiques/img/provisoire/p05.svg`
- `exemples-boutiques/img/provisoire/p06.svg`
- `exemples-boutiques/img/provisoire/p07.svg`
- `exemples-boutiques/img/provisoire/p08.svg`
- `exemples-boutiques/img/provisoire/p09.svg`
- `exemples-boutiques/img/provisoire/p10.svg`
- `exemples-boutiques/impact-img/card-couture.jpg`
- `exemples-boutiques/impact-img/card-ecole.jpg`
- `exemples-boutiques/impact-img/card-solaire.jpg`
- `exemples-boutiques/impact-img/hero.jpg`
- `exemples-boutiques/impact-img/solaire-fiche.jpg`
- `exemples-boutiques/impact-img/solaire-maison.jpg`
- `exemples-boutiques/ma-boutique.html`
- `exemples-boutiques/miniatures/ecom.webp`
- `exemples-boutiques/miniatures/events.webp`
- `exemples-boutiques/miniatures/finance.webp`
- `exemples-boutiques/miniatures/impact.webp`
- `exemples-boutiques/miniatures/portfolio.webp`
- `exemples-boutiques/miniatures/video.webp`
- `exemples-boutiques/parametres-vitrine.html`
- `exemples-boutiques/portfolio.html`
- `exemples-boutiques/video.html`
- `maquettes-design/boutiques-maintenance-texte.html`
- `mes-devis.html`
- `panier.html`
- `portfolio.html`
- `preview-portfolio-artiste.html`
- `retours.html`
- `verification-locale.html`
- `vitrines.html`

</details>

<details><summary><b>Interface : scripts, styles, images (assets/)</b> — 52</summary>

- `assets/admin-avis-panel.js`
- `assets/atelier-demo/demo-souris.mp4`
- `assets/atelier-demo/step1.png`
- `assets/atelier-demo/step2.png`
- `assets/atelier-demo/step3.png`
- `assets/atelier-demo/step4.png`
- `assets/atelier-demo/step5.png`
- `assets/avis-section.js`
- `assets/boutique-a11y.css`
- `assets/boutique-a11y.js`
- `assets/boutique-assistant.css`
- `assets/boutique-assistant.js`
- `assets/boutique-barre-proprio.js`
- `assets/boutique-commerce.css`
- `assets/boutique-commerce.js`
- `assets/boutique-couleurs.js`
- `assets/boutique-diagrammes.js`
- `assets/boutique-evenements.css`
- `assets/boutique-evenements.js`
- `assets/boutique-events-espace.js`
- `assets/boutique-exemple-bouton.js`
- `assets/boutique-finance.css`
- `assets/boutique-finance.js`
- `assets/boutique-globe-afrique.jpg`
- `assets/boutique-impact.css`
- `assets/boutique-impact.js`
- `assets/boutique-maintenance.js`
- `assets/boutique-membre-carte.webp`
- `assets/boutique-membre-personnes.webp`
- `assets/boutique-membres.jpg`
- `assets/boutique-options-ui.js`
- `assets/boutique-parametres.js`
- `assets/boutique-portfolio.css`
- `assets/boutique-portfolio.js`
- `assets/boutique-produits.css`
- `assets/boutique-produits.js`
- `assets/boutique-reglages-public.js`
- `assets/boutique-reglages-ui.js`
- `assets/boutique-rubriques.js`
- `assets/boutique-types-ui.js`
- `assets/boutique-types.js`
- `assets/boutique-video-hero.jpg`
- `assets/boutique-video.css`
- `assets/boutique-video.js`
- `assets/boutiques-maintenance-affiche.webp`
- `assets/hero-boutiques-diaspora.webp`
- `assets/hero-boutiques.png`
- `assets/panier-nuit-doree.css`
- `assets/retours-commun.js`
- `assets/retours-nuit-doree.css`
- `assets/retours-vendeur.js`
- `assets/vitrines-nuit-doree.css`

</details>

<details><summary><b>Serveur : routes et logique (server/, api/)</b> — 10</summary>

- `server/apercu-robot.js`
- `server/atelier.js`
- `server/boutique-equipe.js`
- `server/boutique-events.js`
- `server/boutique-reglages.js`
- `server/boutique-types.js`
- `server/commission.js`
- `server/partenariats-affilies.js`
- `server/retours-config.js`
- `server/retours.js`

</details>

<details><summary><b>Tests automatiques</b> — 30</summary>

- `tests/acceptation-boutiques-migration.test.js`
- `tests/acceptation-boutiques.test.js`
- `tests/affiliation-completude-compte.test.js`
- `tests/apercu-miniature-video.test.js`
- `tests/apercu-robot.test.js`
- `tests/boutique-a11y-4d-impact-finance.test.js`
- `tests/boutique-a11y-4d.test.js`
- `tests/boutique-assistant-lot3.test.js`
- `tests/boutique-assistant.test.js`
- `tests/boutique-bande-membre.test.js`
- `tests/boutique-barre-proprio.test.js`
- `tests/boutique-blocs-4c.test.js`
- `tests/boutique-couleurs.test.js`
- `tests/boutique-equipe.test.js`
- `tests/boutique-evenements-page.test.js`
- `tests/boutique-events-espace.test.js`
- `tests/boutique-events-ouverture.test.js`
- `tests/boutique-events.test.js`
- `tests/boutique-finance-page.test.js`
- `tests/boutique-impact-page.test.js`
- `tests/boutique-nuancier.test.js`
- `tests/boutique-options-ecran.test.js`
- `tests/boutique-produits-parametres.test.js`
- `tests/boutique-reglages-publics.test.js`
- `tests/boutique-reglages-ui.test.js`
- `tests/boutique-reglages.test.js`
- `tests/boutique-rubriques.test.js`
- `tests/boutique-types-v2.test.js`
- `tests/partenariats-affilies.test.js`
- `tests/retours.test.js`

</details>

<a id="09-paiements-adhesions-cagnottes"></a>
## 09-paiements-adhesions-cagnottes — Paiements, adhésions, cotisations et cagnottes

Stripe, PayPal, Mobile Money, remboursements, centre financier, adhésions et cotisations, gestion des adhérents et cartes de membre, cagnottes, bouton Soutenir, litiges.

41 fichiers.

<details><summary><b>Pages (ce que voit la personne)</b> — 9</summary>

- `adhesions.html`
- `cagnotte-app.html`
- `cagnottes.html`
- `centre-financier.html`
- `gestion-adherents.html`
- `inscription-adherent.html`
- `litiges-admin.html`
- `mes-paiements.html`
- `paiements-admin.html`

</details>

<details><summary><b>Interface : scripts, styles, images (assets/)</b> — 14</summary>

- `assets/adhesions-cockpit.css`
- `assets/adhesions-nuit-doree.css`
- `assets/adhesions-publique-nuit-doree.css`
- `assets/bandeau-gestion-adherents.webp`
- `assets/cagnotte-nuit-doree.css`
- `assets/carte-diaspoactif.js`
- `assets/carte-membre-recto.webp`
- `assets/carte-membre-verso.webp`
- `assets/carte-proto.js`
- `assets/centre-financier-nuit-doree.css`
- `assets/currency-manager.js`
- `assets/don-banner.js`
- `assets/mes-paiements-nuit-doree.css`
- `assets/soutenir.js`

</details>

<details><summary><b>Serveur : routes et logique (server/, api/)</b> — 12</summary>

- `server/cagnotte-invitations.js`
- `server/ledger-historique.js`
- `server/ledger.js`
- `server/payments/index.js`
- `server/payments/paypal-provider.js`
- `server/payments/pays-couverture.js`
- `server/payments/refunds.js`
- `server/payments/registry.js`
- `server/payments/stripe-provider.js`
- `server/paypal-client.js`
- `server/paypal-partner.js`
- `server/stripe-client.js`

</details>

<details><summary><b>Tests automatiques</b> — 6</summary>

- `tests/_faux-stripe-preload.js`
- `tests/cagnotte-acces.test.js`
- `tests/connect-particuliers.test.js`
- `tests/fiche-liaison-fin-assistant.test.js`
- `tests/ledger-historique.test.js`
- `tests/paiement-direct.test.js`

</details>

<a id="10-premium-abonnements"></a>
## 10-premium-abonnements — Premium et abonnements

Offre Premium (avantages, découverte, cycle de vie, renonciation), abonnement des comptes, parrainage, réductions de comptes liés, abonnements Réseau Pro.

20 fichiers.

<details><summary><b>Pages (ce que voit la personne)</b> — 3</summary>

- `mon-abonnement.html`
- `parrainage.html`
- `premium.html`

</details>

<details><summary><b>Interface : scripts, styles, images (assets/)</b> — 12</summary>

- `assets/admin-parrainage-panel.js`
- `assets/decouverte-premium.js`
- `assets/mon-abonnement-nuit-doree.css`
- `assets/packages.js`
- `assets/parrainage-nuit-doree.css`
- `assets/premium-nuit-doree.css`
- `assets/premium-page.css`
- `assets/premium-page.js`
- `assets/premium-renonciation.js`
- `assets/sidebar-premium-cadre.js`
- `assets/subscription-required.css`
- `assets/subscription-required.js`

</details>

<details><summary><b>Serveur : routes et logique (server/, api/)</b> — 3</summary>

- `server/avantages-premium.js`
- `server/etendre-decouverte-premium.js`
- `server/reduction-comptes-lies.js`

</details>

<details><summary><b>Tests automatiques</b> — 2</summary>

- `tests/parrainage-initiative.test.js`
- `tests/reduction-comptes-lies.test.js`

</details>

<a id="11-formations"></a>
## 11-formations — Formations en ligne

Catalogue, studio de création, parcours, quiz, certificats PDF, documents, paiements des formations, relances, formations en boutique, FORMATION DIASPORA.

70 fichiers.

<details><summary><b>Pages (ce que voit la personne)</b> — 6</summary>

- `attestation.html`
- `formation-fiche.html`
- `formation-studio.html`
- `formations.html`
- `suivre-formation.html`
- `verifier-attestation.html`

</details>

<details><summary><b>Interface : scripts, styles, images (assets/)</b> — 8</summary>

- `assets/catalogue-formations.css`
- `assets/formation-achat-consent.js`
- `assets/formation-diaspora.js`
- `assets/formations-nuit-doree.css`
- `assets/media/bp-exemple/canvas-chaine-2-transformation.jpg`
- `assets/studio-engine.js`
- `assets/studio-render.js`
- `assets/studio.css`

</details>

<details><summary><b>Serveur : routes et logique (server/, api/)</b> — 17</summary>

- `server/formation-acces.js`
- `server/formation-boutique.js`
- `server/formation-catalogue.js`
- `server/formation-certificat-pdf.js`
- `server/formation-demandes-formateur.js`
- `server/formation-documents.js`
- `server/formation-droits.js`
- `server/formation-echanges.js`
- `server/formation-finances.js`
- `server/formation-parcours.js`
- `server/formation-prive.js`
- `server/formation-questions.js`
- `server/formation-recap-module.js`
- `server/formation-regles-membres.js`
- `server/formation-relances.js`
- `server/formation-studio.js`
- `server/parcours-formation.js`

</details>

<details><summary><b>Tests automatiques</b> — 31</summary>

- `tests/_formation-harness.js`
- `tests/formation-acces.test.js`
- `tests/formation-analyse.test.js`
- `tests/formation-apercu-automatique.test.js`
- `tests/formation-auteur.test.js`
- `tests/formation-boutique.test.js`
- `tests/formation-cartes-parcours.test.js`
- `tests/formation-catalogue.test.js`
- `tests/formation-certificat-pdf.test.js`
- `tests/formation-codes-generes.test.js`
- `tests/formation-documents.test.js`
- `tests/formation-droits.test.js`
- `tests/formation-echanges.test.js`
- `tests/formation-fiabilite-reductions.test.js`
- `tests/formation-finances.test.js`
- `tests/formation-non-remboursable.test.js`
- `tests/formation-paiement-simule.test.js`
- `tests/formation-parcours.test.js`
- `tests/formation-prerequis-parcours.test.js`
- `tests/formation-prive.test.js`
- `tests/formation-questions.test.js`
- `tests/formation-quiz-apercu-proprietaire.test.js`
- `tests/formation-quiz-reglages.test.js`
- `tests/formation-recap-module.test.js`
- `tests/formation-regles-membres.test.js`
- `tests/formation-relances.test.js`
- `tests/formation-rendus-formateur.test.js`
- `tests/formation-reordonner.test.js`
- `tests/formation-studio-video.test.js`
- `tests/formation-studio.test.js`
- `tests/nav-formations-bouton.test.js`

</details>

<details><summary><b>Documentation</b> — 8</summary>

- `docs/catalogue-formation.md`
- `docs/codes-promotion-formation.md`
- `docs/documents-formation.md`
- `docs/fichiers-prives-formation.md`
- `docs/fin-de-module-formation.md`
- `docs/formations-en-boutique.md`
- `docs/studio-formation.md`
- `docs/tarifs-membres-formation.md`

</details>

<a id="12-business-plan"></a>
## 12-business-plan — Business Plan

Éditeur de Business Plan (canvas, prévisionnel, SWOT, marché, dossier complet, Excel), exemples, évaluation de projets.

45 fichiers.

<details><summary><b>Pages (ce que voit la personne)</b> — 6</summary>

- `business-plan-dossier.html`
- `business-plan-edit.html`
- `business-plan-simulation.html`
- `business-plan-view.html`
- `business-plan.html`
- `projets-evaluation.html`

</details>

<details><summary><b>Interface : scripts, styles, images (assets/)</b> — 26</summary>

- `assets/bp-canvas.js`
- `assets/bp-dossier-complet.js`
- `assets/bp-dossier-nuit-doree.js`
- `assets/bp-enrichi.js`
- `assets/bp-finance-avancee.js`
- `assets/bp-marche.js`
- `assets/bp-marketing.js`
- `assets/bp-nuit-doree.css`
- `assets/bp-organisation.js`
- `assets/bp-previsionnel.js`
- `assets/bp-swot.js`
- `assets/bp-tableaux-excel.js`
- `assets/bp-test-questions.js`
- `assets/business-plan-calc.js`
- `assets/business-plan-excel.js`
- `assets/media/bp-exemple/canvas-chaine-1-production.jpg`
- `assets/media/bp-exemple/canvas-chaine-3-controle.jpg`
- `assets/media/bp-exemple/canvas-chaine-4-distribution.jpg`
- `assets/media/bp-exemple/canvas-chaine-5-commercialisation.jpg`
- `assets/media/bp-exemple/canvas-chaine-6-clients.jpg`
- `assets/media/bp-exemple/canvas-proposition-de-valeur.jpg`
- `assets/media/bp-exemple/canvas-segment-consommateurs.jpg`
- `assets/media/bp-exemple/canvas-segment-diaspora.jpg`
- `assets/media/bp-exemple/canvas-segment-distributeurs.jpg`
- `assets/media/bp-exemple/canvas-segment-professionnels.jpg`
- `assets/projets-evaluation-nuit-doree.css`

</details>

<details><summary><b>Tests automatiques</b> — 12</summary>

- `tests/bp-canvas.test.js`
- `tests/bp-dossier-complet.test.js`
- `tests/bp-enrichi.test.js`
- `tests/bp-equipe.test.js`
- `tests/bp-finance-avancee.test.js`
- `tests/bp-organisation-rh.test.js`
- `tests/bp-previsionnel.test.js`
- `tests/bp-swot-marche.test.js`
- `tests/bp-tableaux-excel.test.js`
- `tests/business-plan-calc.test.js`
- `tests/business-plan-fiscal.test.js`
- `tests/business-plan-produits-masse.test.js`

</details>

<details><summary><b>Documentation</b> — 1</summary>

- `docs/business-plan-audit.md`

</details>

<a id="13-cv-candidatures-emploi"></a>
## 13-cv-candidatures-emploi — CV, lettres, candidatures, emploi et recrutement

Créateur de CV, lettre de motivation, dossiers de candidatures, espace candidat, emplois et stages, recrutement, cartographie des compétences.

27 fichiers.

<details><summary><b>Pages (ce que voit la personne)</b> — 8</summary>

- `carte-mentale.html`
- `cv-builder.html`
- `cv-public.html`
- `dossiers-candidatures.html`
- `emplois-stages.html`
- `espace-candidat.html`
- `lettre-builder.html`
- `recrutement.html`

</details>

<details><summary><b>Interface : scripts, styles, images (assets/)</b> — 15</summary>

- `assets/admin-cartographie-competences.js`
- `assets/cv-ajuste-apercu.js`
- `assets/cv-builder.js`
- `assets/cv-carte.js`
- `assets/cv-evaluation.js`
- `assets/cv-extras.js`
- `assets/cv-nuit-doree.css`
- `assets/cv-template-nuit-doree.js`
- `assets/cv-templates.js`
- `assets/dossiers-candidatures-nuit-doree.css`
- `assets/emplois-stages-nuit-doree.css`
- `assets/lettre-builder-nuit-doree.css`
- `assets/lettre-templates.js`
- `assets/recrut-partage.js`
- `assets/recrutement-nuit-doree.css`

</details>

<details><summary><b>Serveur : routes et logique (server/, api/)</b> — 4</summary>

- `server/cartes-mentales.js`
- `server/cartographie-competences.js`
- `server/cv-extras.js`
- `server/recrutement.js`

</details>

<a id="14-koffi-assistant"></a>
## 14-koffi-assistant — Koffi — l'assistant intelligent

Koffi : guide de navigation, tuteur des formations, assistant du Business Plan, des sondages, des événements, des inscriptions, des comptes-rendus, du Réseau Pro, de l'Annuaire ; crédits et portefeuille Koffi ; administration de Koffi.

67 fichiers.

<details><summary><b>Interface : scripts, styles, images (assets/)</b> — 18</summary>

- `assets/admin-kofi.js`
- `assets/formation-koffi-reglages.js`
- `assets/koffi-admin.js`
- `assets/koffi-annuaire.js`
- `assets/koffi-avatar-256.webp`
- `assets/koffi-avatar-96.webp`
- `assets/koffi-businessplan.js`
- `assets/koffi-comptes-rendus.js`
- `assets/koffi-createur.js`
- `assets/koffi-credit.js`
- `assets/koffi-deplacable.js`
- `assets/koffi-evenements.js`
- `assets/koffi-inscriptions.js`
- `assets/koffi-navigation.js`
- `assets/koffi-presentation.js`
- `assets/koffi-reseaupro.js`
- `assets/koffi-sondages.js`
- `assets/koffi-widget.js`

</details>

<details><summary><b>Serveur : routes et logique (server/, api/)</b> — 26</summary>

- `server/kofi-actions.js`
- `server/kofi-admin.js`
- `server/kofi-annuaire.js`
- `server/kofi-brouillon.js`
- `server/kofi-businessplan.js`
- `server/kofi-carte.js`
- `server/kofi-competences.js`
- `server/kofi-comprehension.js`
- `server/kofi-comptes-rendus.js`
- `server/kofi-createur-guide.js`
- `server/kofi-createur.js`
- `server/kofi-evenements-flash.js`
- `server/kofi-evenements.js`
- `server/kofi-fichiers.js`
- `server/kofi-ia.js`
- `server/kofi-inscriptions.js`
- `server/kofi-interdits.js`
- `server/kofi-navigation-pages.js`
- `server/kofi-navigation.js`
- `server/kofi-pays.js`
- `server/kofi-portefeuille.js`
- `server/kofi-publication.js`
- `server/kofi-reseaupro.js`
- `server/kofi-sans-reponse.js`
- `server/kofi-sondages.js`
- `server/kofi.js`

</details>

<details><summary><b>Tests automatiques</b> — 22</summary>

- `tests/koffi-texte-noir.test.js`
- `tests/kofi-actions-adherent.test.js`
- `tests/kofi-admin.test.js`
- `tests/kofi-annuaire.test.js`
- `tests/kofi-brouillon.test.js`
- `tests/kofi-businessplan.test.js`
- `tests/kofi-competences.test.js`
- `tests/kofi-comptes-rendus-front.test.js`
- `tests/kofi-comptes-rendus.test.js`
- `tests/kofi-createur.test.js`
- `tests/kofi-evenements-flash.test.js`
- `tests/kofi-evenements.test.js`
- `tests/kofi-forfait.test.js`
- `tests/kofi-inscriptions.test.js`
- `tests/kofi-interdits.test.js`
- `tests/kofi-navigation.test.js`
- `tests/kofi-portefeuille.test.js`
- `tests/kofi-prerogatives.test.js`
- `tests/kofi-publication.test.js`
- `tests/kofi-reseaupro.test.js`
- `tests/kofi-socle.test.js`
- `tests/kofi-sondages.test.js`

</details>

<details><summary><b>Documentation</b> — 1</summary>

- `KOFFI-UN-SEUL-ESPRIT.md`

</details>

<a id="15-sondages-votes"></a>
## 15-sondages-votes — Sondages, scrutins et votes

Création et passation de sondages, portefeuilles de sondages, rapports, partage ; votes sécurisés.

16 fichiers.

<details><summary><b>Pages (ce que voit la personne)</b> — 5</summary>

- `portefeuille-sondages.html`
- `sondage-rapport.html`
- `sondage.html`
- `sondages.html`
- `votes.html`

</details>

<details><summary><b>Interface : scripts, styles, images (assets/)</b> — 6</summary>

- `assets/sondage-nuit-doree.css`
- `assets/sondage-partage.js`
- `assets/sondage-portefeuilles-ui.js`
- `assets/sondages-en-cours.js`
- `assets/sondages-hero.webp`
- `assets/sondages-nuit-doree.css`

</details>

<details><summary><b>Serveur : routes et logique (server/, api/)</b> — 2</summary>

- `server/sondage-portefeuilles.js`
- `server/sondage-rapport.js`

</details>

<details><summary><b>Tests automatiques</b> — 3</summary>

- `tests/sondage-partage.test.js`
- `tests/sondage-portefeuilles.test.js`
- `tests/sondage-rapport.test.js`

</details>

<a id="16-good-deal-associe-collaborations"></a>
## 16-good-deal-associe-collaborations — Good Deal, Mon Associé, collaborations, offres

Marché solidaire Good Deal, module Mon Associé, appels à contribution, offres et opportunités, annonces officielles.

20 fichiers.

<details><summary><b>Pages (ce que voit la personne)</b> — 8</summary>

- `collaborations.html`
- `deal.html`
- `good-deal-app.html`
- `mon-associe.html`
- `observations.html`
- `observatoire.html`
- `offres.html`
- `recensement.html`

</details>

<details><summary><b>Interface : scripts, styles, images (assets/)</b> — 8</summary>

- `assets/collaborations-nuit-doree.css`
- `assets/good-deal-etal.webp`
- `assets/good-deal-nuit-doree.css`
- `assets/good-deal.js`
- `assets/mon-associe-bandeau.webp`
- `assets/mon-associe-nuit-doree.css`
- `assets/og-good-deal.jpg`
- `assets/recensement-nuit-doree.css`

</details>

<details><summary><b>Serveur : routes et logique (server/, api/)</b> — 2</summary>

- `server/good-deal-geo.js`
- `server/good-deal.js`

</details>

<details><summary><b>Tests automatiques</b> — 2</summary>

- `tests/good-deal.test.js`
- `tests/mon-associe-acces.test.js`

</details>

<a id="17-newsletter-communication"></a>
## 17-newsletter-communication — Newsletter, influenceurs, assistance et FAQ

Newsletter (abonnés, campagnes, administration), Influenceur Diaspo'Actif (IDA), partage de comptes, support technique, assistance, FAQ.

24 fichiers.

<details><summary><b>Pages (ce que voit la personne)</b> — 7</summary>

- `faq.html`
- `influenceur-editeur.html`
- `influenceur.html`
- `newsletter-accord.html`
- `newsletter-admin.html`
- `partage-compte-app.html`
- `support-pilote.html`

</details>

<details><summary><b>Interface : scripts, styles, images (assets/)</b> — 7</summary>

- `assets/assistance.js`
- `assets/chatbot.js`
- `assets/influenceur-hero.jpg`
- `assets/newsletter-init.css`
- `assets/newsletter-init.js`
- `assets/support-pilote-nuit-doree.css`
- `assets/support-technique.js`

</details>

<details><summary><b>Serveur : routes et logique (server/, api/)</b> — 5</summary>

- `server/ida-contenus.js`
- `server/newsletter-abonnes.js`
- `server/newsletter-admin.js`
- `server/newsletter-campagnes.js`
- `server/newsletter.js`

</details>

<details><summary><b>Tests automatiques</b> — 5</summary>

- `tests/newsletter-abonnes.test.js`
- `tests/newsletter-admin.test.js`
- `tests/newsletter-campagnes.test.js`
- `tests/newsletter-vitrine.test.js`
- `tests/newsletter.test.js`

</details>

<a id="18-site-vitrine-partenaires"></a>
## 18-site-vitrine-partenaires — Portail d'accueil, site vitrine et partenaires

Le site de présentation de Diaspo'Actif (qui sommes-nous, nos actions, rapports, FAQ), partenaires officiels et partenariats, photos et équipe.

67 fichiers.

<details><summary><b>Pages (ce que voit la personne)</b> — 17</summary>

- `demo-nuit-doree.html`
- `demo.html`
- `index.html`
- `partenaires.html`
- `site-vitrine.html`
- `vitrine-actualites.html`
- `vitrine-admin-connexion.html`
- `vitrine-admin-dashboard.html`
- `vitrine-admin-reset-password.html`
- `vitrine-contact.html`
- `vitrine-diaspo-impact.html`
- `vitrine-faq.html`
- `vitrine-nos-actions.html`
- `vitrine-partenaires.html`
- `vitrine-plateforme.html`
- `vitrine-qui-sommes-nous.html`
- `vitrine-rapports.html`

</details>

<details><summary><b>Interface : scripts, styles, images (assets/)</b> — 48</summary>

- `assets/demo-nuit-doree.css`
- `assets/demo.js`
- `assets/depot-central.js`
- `assets/partenaires/akomca.png`
- `assets/partenaires/cosim-occitanie-pyrenees.png`
- `assets/soumission-da.js`
- `assets/vitrine-brand.css`
- `assets/vitrine/logo-diaspo-actif-transparent.png`
- `assets/vitrine/logo-diaspo-actif.png`
- `assets/vitrine/partners/aito.png`
- `assets/vitrine/partners/akomca.png`
- `assets/vitrine/partners/amxpertives.png`
- `assets/vitrine/partners/cegom.png`
- `assets/vitrine/partners/cosim.png`
- `assets/vitrine/photos/16909091-004ed3.jpeg`
- `assets/vitrine/photos/16909091-2e2ed7.jpeg`
- `assets/vitrine/photos/27694579-ac0eb2.jpeg`
- `assets/vitrine/photos/27694579-b5217c.jpeg`
- `assets/vitrine/photos/4400277-5bd787.jpeg`
- `assets/vitrine/photos/5831529-73e4d3.jpeg`
- `assets/vitrine/photos/6615099-0a33ab.jpeg`
- `assets/vitrine/photos/6615099-357606.jpeg`
- `assets/vitrine/photos/7263556-64bd0e.jpeg`
- `assets/vitrine/photos/7421766-1da2b4.jpeg`
- `assets/vitrine/photos/7421766-f1a753.jpeg`
- `assets/vitrine/photos/776077-65d6a4.jpeg`
- `assets/vitrine/photos/8370426-6b984d.jpeg`
- `assets/vitrine/photos/8654753-267e0c.jpeg`
- `assets/vitrine/photos/8654753-298a7b.jpeg`
- `assets/vitrine/photos/capture-d-cran-2026-06-29-230718-standard-cc44e7.png`
- `assets/vitrine/photos/capture-d-cran-2026-07-02-150508-high-8b736c.png`
- `assets/vitrine/photos/capture-d-cran-2026-07-02-150508-high-ae861d.png`
- `assets/vitrine/photos/capture-d-cran-2026-07-02-150508-high-bc0909.png`
- `assets/vitrine/photos/capture-d-cran-2026-07-02-151112-high-9faf05.png`
- `assets/vitrine/photos/capture-d-cran-2026-07-02-151112-high-bc8190.png`
- `assets/vitrine/photos/capture-d-cran-2026-07-02-151112-high-eb094c.png`
- `assets/vitrine/photos/yobo-ci-high-2ad3c8.png`
- `assets/vitrine/photos/yobo-ci-high-330418.png`
- `assets/vitrine/photos/yobo-ci-high-baaad7.png`
- `assets/vitrine/team/akissi-kouassi.jpeg`
- `assets/vitrine/team/anaelle-zadi.png`
- `assets/vitrine/team/equipe-groupe.jpeg`
- `assets/vitrine/team/ondet-zadi.png`
- `assets/vitrine/team/pascal-sevethien.png`
- `assets/vitrine/team/paul-caius-yobo.png`
- `assets/vitrine/team/sarah-sanogo.png`
- `assets/vitrine/team/serge-ebongue.png`
- `assets/vitrine/team/stephane-nidjin.png`

</details>

<details><summary><b>Serveur : routes et logique (server/, api/)</b> — 1</summary>

- `server/partenariat.js`

</details>

<details><summary><b>Configuration et outils</b> — 1</summary>

- `tmpcook.txt`

</details>

<a id="19-version-telephone"></a>
## 19-version-telephone — Version téléphone (application)

L'application téléphone m.html : écran de chaque module, redirection téléphone, installation (PWA), téléchargement de l'appli, invitation.

49 fichiers.

<details><summary><b>Pages (ce que voit la personne)</b> — 3</summary>

- `m.html`
- `maquettes-design/apercu/m-reel.png`
- `prototype-mobile.html`

</details>

<details><summary><b>Interface : scripts, styles, images (assets/)</b> — 41</summary>

- `assets/icons/icon-192.png`
- `assets/icons/icon-512.png`
- `assets/icons/icon-maskable-512.png`
- `assets/invitation-telechargement.js`
- `assets/m-bureau.js`
- `assets/m-map.js`
- `assets/m-mod-abonnement.js`
- `assets/m-mod-admin.js`
- `assets/m-mod-agenda.js`
- `assets/m-mod-associe.js`
- `assets/m-mod-boutique.js`
- `assets/m-mod-businessplan.js`
- `assets/m-mod-cagnottes.js`
- `assets/m-mod-centrefinancier.js`
- `assets/m-mod-confidentialite.js`
- `assets/m-mod-cotisations.js`
- `assets/m-mod-creation-formation.js`
- `assets/m-mod-cvlettres.js`
- `assets/m-mod-droits.js`
- `assets/m-mod-formations.js`
- `assets/m-mod-inscriptions.js`
- `assets/m-mod-koffi.js`
- `assets/m-mod-mesevenements.js`
- `assets/m-mod-msgboutique.js`
- `assets/m-mod-parrainage.js`
- `assets/m-mod-profil.js`
- `assets/m-mod-proposition-publication.js`
- `assets/m-mod-reseaupro.js`
- `assets/m-mod-sondages.js`
- `assets/m-mod-structure.js`
- `assets/m-mod-tracker.js`
- `assets/m-nuit-doree.css`
- `assets/m-nuit-doree.js`
- `assets/m-publier-rapide.css`
- `assets/m-publier-rapide.js`
- `assets/m-redirect.js`
- `assets/m-site.css`
- `assets/m.css`
- `assets/m.js`
- `assets/pwa-install.js`
- `assets/telecharger-app.js`

</details>

<details><summary><b>Tests automatiques</b> — 2</summary>

- `tests/m-publier-rapide.test.js`
- `tests/telecharger-app-illustrations.test.js`

</details>

<details><summary><b>Configuration et outils</b> — 3</summary>

- `manifest-m.json`
- `manifest.json`
- `sw.js`

</details>

<a id="20-administration"></a>
## 20-administration — Administration et tableaux de bord

Tableaux de bord de chaque type de compte (utilisateur, initiative, collectivité, partenaire, administrateur…), panneaux d'administration, modération, statistiques, menus.

24 fichiers.

<details><summary><b>Pages (ce que voit la personne)</b> — 12</summary>

- `controle.html`
- `dashboard-administrateur-junior.html`
- `dashboard-administrateur.html`
- `dashboard-collectivite.html`
- `dashboard-initiative.html`
- `dashboard-institutionnel.html`
- `dashboard-officiel.html`
- `dashboard-partenaire.html`
- `dashboard-utilisateur.html`
- `dashboard-visiteur.html`
- `espace-simulation.html`
- `statistiques.html`

</details>

<details><summary><b>Interface : scripts, styles, images (assets/)</b> — 12</summary>

- `assets/admin-moderation-panels.js`
- `assets/admin-notifications-panel.js`
- `assets/dashboard-administrateur-nuit-doree.css`
- `assets/dashboard-nuit-doree.css`
- `assets/dashboard-nuit-doree.js`
- `assets/dashboard-utilisateur-nuit-doree.css`
- `assets/menu-admin-categories.js`
- `assets/menu-modules-cartes.js`
- `assets/nav-deux-bandes.css`
- `assets/sidebar-reorder.js`
- `assets/widget-board.css`
- `assets/widget-board.js`

</details>

<a id="21-medias-films-tutoriels"></a>
## 21-medias-films-tutoriels — Médias, films, musiques et tutoriels

Bibliothèque de génériques, animations, musiques et sons ; films « Comment ça marche » et leurs voix ; scénarios de motion ; centre des tutoriels et vidéos tutoriels.

90 fichiers.

<details><summary><b>Pages (ce que voit la personne)</b> — 2</summary>

- `tutoriels.html`
- `videos-tutoriels-app.html`

</details>

<details><summary><b>Interface : scripts, styles, images (assets/)</b> — 22</summary>

- `assets/admin-videos-tutoriels-panel.js`
- `assets/koffi-voix.js`
- `assets/media/business-plan-voix.mp3`
- `assets/media/evenement-flash-voix.mp3`
- `assets/media/fiche-inscription-voix.mp3`
- `assets/media/film-business-plan-poster.jpg`
- `assets/media/film-fiche-poster.jpg`
- `assets/media/film-flash-poster.jpg`
- `assets/media/film-flash-poster.svg`
- `assets/media/film-inscription-poster.jpg`
- `assets/media/film-telephone-poster.jpg`
- `assets/media/inscription-voix-long.mp3`
- `assets/media/inscription-voix.mp3`
- `assets/media/logo-film.webp`
- `assets/media/telephone-initiative-voix.mp3`
- `assets/tuto-lecture.js`
- `assets/tuto-partage-nuit-doree.css`
- `assets/tuto-partage.js`
- `assets/tutoriels-nuit-doree.css`
- `assets/videos-bientot-disponible.jpg`
- `assets/videos-tutoriels-public.css`
- `assets/videos-tutoriels-public.js`

</details>

<details><summary><b>Serveur : routes et logique (server/, api/)</b> — 61</summary>

- `server/assets/animations/braise.mp4`
- `server/assets/animations/cellauto.mp4`
- `server/assets/animations/grad-bleu.mp4`
- `server/assets/animations/grad-coucher.mp4`
- `server/assets/animations/grad-nuit.mp4`
- `server/assets/animations/grad-vert.mp4`
- `server/assets/animations/grad-violet.mp4`
- `server/assets/animations/life.mp4`
- `server/assets/animations/mandelbrot.mp4`
- `server/assets/animations/neon.mp4`
- `server/assets/animations/ondes.mp4`
- `server/assets/animations/plasma.mp4`
- `server/assets/animations/rgbtest.mp4`
- `server/assets/animations/sable.mp4`
- `server/assets/animations/testsrc2.mp4`
- `server/assets/generiques/intro-bleu.mp4`
- `server/assets/generiques/intro-bordeaux.mp4`
- `server/assets/generiques/intro-diaspora.mp4`
- `server/assets/generiques/intro-noir.mp4`
- `server/assets/generiques/intro-orange.mp4`
- `server/assets/generiques/intro-sobre.mp4`
- `server/assets/generiques/intro-vert.mp4`
- `server/assets/generiques/intro-violet.mp4`
- `server/assets/generiques/outro-abonnez.mp4`
- `server/assets/generiques/outro-contact.mp4`
- `server/assets/generiques/outro-merci.mp4`
- `server/assets/generiques/outro-suivez.mp4`
- `server/assets/generiques/titre-gala.mp4`
- `server/assets/generiques/titre-simple.mp4`
- `server/assets/generiques/titre-terracotta.mp4`
- `server/assets/musiques/afro-groove.mp3`
- `server/assets/musiques/afro-percussion.mp3`
- `server/assets/musiques/ambiance-douce.mp3`
- `server/assets/musiques/celebration.mp3`
- `server/assets/musiques/cinematique.mp3`
- `server/assets/musiques/corporate-clair.mp3`
- `server/assets/musiques/energie-pop.mp3`
- `server/assets/musiques/espoir.mp3`
- `server/assets/musiques/inspiration.mp3`
- `server/assets/musiques/lo-fi-calme.mp3`
- `server/assets/musiques/meditation.mp3`
- `server/assets/musiques/motivation.mp3`
- `server/assets/musiques/nature.mp3`
- `server/assets/musiques/urbain.mp3`
- `server/assets/musiques/voyage.mp3`
- `server/assets/sons/alerte.mp3`
- `server/assets/sons/bip-bas.mp3`
- `server/assets/sons/bip-haut.mp3`
- `server/assets/sons/blip.mp3`
- `server/assets/sons/boom.mp3`
- `server/assets/sons/carillon.mp3`
- `server/assets/sons/clic.mp3`
- `server/assets/sons/ding.mp3`
- `server/assets/sons/erreur.mp3`
- `server/assets/sons/notification.mp3`
- `server/assets/sons/pop.mp3`
- `server/assets/sons/succes.mp3`
- `server/assets/sons/swoosh.mp3`
- `server/assets/sons/tic.mp3`
- `server/assets/sons/whoosh.mp3`
- `server/tuto-partage.js`

</details>

<details><summary><b>Documentation</b> — 5</summary>

- `motion/scenario-business-plan.md`
- `motion/scenario-evenement-flash.md`
- `motion/scenario-fiche-inscription.md`
- `motion/scenario-inscription.md`
- `motion/scenario-telephone-initiative.md`

</details>

<a id="22-legal-conformite"></a>
## 22-legal-conformite — Documents légaux et conformité

CGU, CGV, mentions légales, politique de confidentialité et de cookies, charte, conformité interne, bandeau de cookies, pied de page légal.

13 fichiers.

<details><summary><b>Pages (ce que voit la personne)</b> — 7</summary>

- `cgu.html`
- `cgv.html`
- `charte.html`
- `confidentialite.html`
- `mentions-legales.html`
- `politique-confidentialite.html`
- `politique-cookies.html`

</details>

<details><summary><b>Interface : scripts, styles, images (assets/)</b> — 4</summary>

- `assets/confidentialite-code-secret.js`
- `assets/confidentialite-nuit-doree.css`
- `assets/cookies-banner.js`
- `assets/legal-footer.js`

</details>

<details><summary><b>Serveur : routes et logique (server/, api/)</b> — 1</summary>

- `server/legal.js`

</details>

<details><summary><b>Documentation</b> — 1</summary>

- `CONFORMITE-INTERNE.md`

</details>

<a id="23-documentation"></a>
## 23-documentation — Documentation

Notes de conception et cahiers des charges.

3 fichiers.

<details><summary><b>Documentation</b> — 3</summary>

- `DESIGN.md`
- `PRODUCT.md`
- `docs/CARTE-DES-MODULES.md`

</details>

<a id="24-outils-de-conception-claude"></a>
## 24-outils-de-conception-claude — Outils de conception (Claude Code, Impeccable)

Compétences et réglages de l'assistant de développement (Claude Code) et du contrôle de design (Impeccable). Ne fait pas partie du site.

104 fichiers.

<details><summary><b>Documentation</b> — 33</summary>

- `.claude/skills/impeccable/SKILL.md`
- `.claude/skills/impeccable/reference/adapt.md`
- `.claude/skills/impeccable/reference/adapt.native.md`
- `.claude/skills/impeccable/reference/android.md`
- `.claude/skills/impeccable/reference/animate.md`
- `.claude/skills/impeccable/reference/audit.md`
- `.claude/skills/impeccable/reference/audit.native.md`
- `.claude/skills/impeccable/reference/bolder.md`
- `.claude/skills/impeccable/reference/brand.md`
- `.claude/skills/impeccable/reference/clarify.md`
- `.claude/skills/impeccable/reference/codex.md`
- `.claude/skills/impeccable/reference/colorize.md`
- `.claude/skills/impeccable/reference/craft.md`
- `.claude/skills/impeccable/reference/critique.md`
- `.claude/skills/impeccable/reference/delight.md`
- `.claude/skills/impeccable/reference/distill.md`
- `.claude/skills/impeccable/reference/document.md`
- `.claude/skills/impeccable/reference/extract.md`
- `.claude/skills/impeccable/reference/harden.md`
- `.claude/skills/impeccable/reference/hooks.md`
- `.claude/skills/impeccable/reference/init.md`
- `.claude/skills/impeccable/reference/interaction-design.md`
- `.claude/skills/impeccable/reference/ios.md`
- `.claude/skills/impeccable/reference/layout.md`
- `.claude/skills/impeccable/reference/live.md`
- `.claude/skills/impeccable/reference/onboard.md`
- `.claude/skills/impeccable/reference/optimize.md`
- `.claude/skills/impeccable/reference/overdrive.md`
- `.claude/skills/impeccable/reference/polish.md`
- `.claude/skills/impeccable/reference/product.md`
- `.claude/skills/impeccable/reference/quieter.md`
- `.claude/skills/impeccable/reference/shape.md`
- `.claude/skills/impeccable/reference/typeset.md`

</details>

<details><summary><b>Configuration et outils</b> — 71</summary>

- `.claude/launch.json`
- `.claude/skills/impeccable/scripts/command-metadata.json`
- `.claude/skills/impeccable/scripts/context-signals.mjs`
- `.claude/skills/impeccable/scripts/context.mjs`
- `.claude/skills/impeccable/scripts/critique-storage.mjs`
- `.claude/skills/impeccable/scripts/detect-csp.mjs`
- `.claude/skills/impeccable/scripts/detect.mjs`
- `.claude/skills/impeccable/scripts/detector/browser/injected/index.mjs`
- `.claude/skills/impeccable/scripts/detector/cli/main.mjs`
- `.claude/skills/impeccable/scripts/detector/design-system.mjs`
- `.claude/skills/impeccable/scripts/detector/detect-antipatterns-browser.js`
- `.claude/skills/impeccable/scripts/detector/detect-antipatterns.mjs`
- `.claude/skills/impeccable/scripts/detector/engines/browser/detect-url.mjs`
- `.claude/skills/impeccable/scripts/detector/engines/regex/detect-text.mjs`
- `.claude/skills/impeccable/scripts/detector/engines/static-html/css-cascade.mjs`
- `.claude/skills/impeccable/scripts/detector/engines/static-html/detect-html.mjs`
- `.claude/skills/impeccable/scripts/detector/engines/visual/screenshot-contrast.mjs`
- `.claude/skills/impeccable/scripts/detector/findings.mjs`
- `.claude/skills/impeccable/scripts/detector/node/file-system.mjs`
- `.claude/skills/impeccable/scripts/detector/profile/profiler.mjs`
- `.claude/skills/impeccable/scripts/detector/registry/antipatterns.mjs`
- `.claude/skills/impeccable/scripts/detector/rules/checks.mjs`
- `.claude/skills/impeccable/scripts/detector/shared/color.mjs`
- `.claude/skills/impeccable/scripts/detector/shared/constants.mjs`
- `.claude/skills/impeccable/scripts/detector/shared/fonts.mjs`
- `.claude/skills/impeccable/scripts/detector/shared/inline-ignores.mjs`
- `.claude/skills/impeccable/scripts/detector/shared/page.mjs`
- `.claude/skills/impeccable/scripts/hook-admin.mjs`
- `.claude/skills/impeccable/scripts/hook-before-edit.mjs`
- `.claude/skills/impeccable/scripts/hook-lib.mjs`
- `.claude/skills/impeccable/scripts/hook.mjs`
- `.claude/skills/impeccable/scripts/lib/design-parser.mjs`
- `.claude/skills/impeccable/scripts/lib/impeccable-config.mjs`
- `.claude/skills/impeccable/scripts/lib/impeccable-paths.mjs`
- `.claude/skills/impeccable/scripts/lib/is-generated.mjs`
- `.claude/skills/impeccable/scripts/lib/provider.mjs`
- `.claude/skills/impeccable/scripts/lib/target-args.mjs`
- `.claude/skills/impeccable/scripts/live-accept.mjs`
- `.claude/skills/impeccable/scripts/live-browser-dom.js`
- `.claude/skills/impeccable/scripts/live-browser-session.js`
- `.claude/skills/impeccable/scripts/live-browser.js`
- `.claude/skills/impeccable/scripts/live-commit-manual-edits.mjs`
- `.claude/skills/impeccable/scripts/live-complete.mjs`
- `.claude/skills/impeccable/scripts/live-copy-edit-agent.mjs`
- `.claude/skills/impeccable/scripts/live-discard-manual-edits.mjs`
- `.claude/skills/impeccable/scripts/live-inject.mjs`
- `.claude/skills/impeccable/scripts/live-insert.mjs`
- `.claude/skills/impeccable/scripts/live-manual-edit-evidence.mjs`
- `.claude/skills/impeccable/scripts/live-poll.mjs`
- `.claude/skills/impeccable/scripts/live-resume.mjs`
- `.claude/skills/impeccable/scripts/live-server.mjs`
- `.claude/skills/impeccable/scripts/live-status.mjs`
- `.claude/skills/impeccable/scripts/live-target.mjs`
- `.claude/skills/impeccable/scripts/live-wrap.mjs`
- `.claude/skills/impeccable/scripts/live.mjs`
- `.claude/skills/impeccable/scripts/live/browser-script-parts.mjs`
- `.claude/skills/impeccable/scripts/live/completion.mjs`
- `.claude/skills/impeccable/scripts/live/event-validation.mjs`
- `.claude/skills/impeccable/scripts/live/insert-ui.mjs`
- `.claude/skills/impeccable/scripts/live/manual-apply.mjs`
- `.claude/skills/impeccable/scripts/live/manual-edit-routes.mjs`
- `.claude/skills/impeccable/scripts/live/manual-edits-buffer.mjs`
- `.claude/skills/impeccable/scripts/live/session-store.mjs`
- `.claude/skills/impeccable/scripts/live/svelte-component.mjs`
- `.claude/skills/impeccable/scripts/live/sveltekit-adapter.mjs`
- `.claude/skills/impeccable/scripts/live/ui-core.mjs`
- `.claude/skills/impeccable/scripts/live/vocabulary.mjs`
- `.claude/skills/impeccable/scripts/modern-screenshot.umd.js`
- `.claude/skills/impeccable/scripts/palette.mjs`
- `.claude/skills/impeccable/scripts/pin.mjs`
- `.impeccable/design.json`

</details>
