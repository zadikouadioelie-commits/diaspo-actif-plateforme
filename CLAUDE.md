# Diaspo'Actif — guide du dépôt

Plateforme numérique de la diaspora africaine. Ce fichier est la référence de travail :
conventions, commandes, et surtout **les pièges qui ne se devinent pas en lisant le code**.

> `server/README.md` est **obsolète** (il décrit un prototype : sessions en mémoire, aucun
> e-mail réel, SQLite en production). Ne pas s'y fier. Ce fichier-ci fait autorité.

---

## 1. Nature du projet

- **Aucune étape de build.** Pas de framework, pas de bundler, pas de transpilation.
- **Front** : 153 fichiers `.html` à la racine, servis tels quels. CSS/JS dans `assets/`.
- **Back** : un serveur `node:http` — `server/index.js` (~56 000 lignes, ~1 214 routes).
  Il exporte `handleRequest` pour le serverless **et** démarre un serveur HTTP s'il est
  lancé directement (`if (require.main === module)`).
- **Hébergement** : Vercel. `api/index.js` est le point d'entrée serverless unique ;
  tout `/api/*` y est réécrit par `vercel.json`.
- **Base** : PostgreSQL (Neon) en production, SQLite (`node:sqlite`) en local.
- Node **24.x** (`engines` dans `package.json`).

---

## 2. Commandes

```bash
npm start                      # serveur sur http://localhost:3000
npm run seed                   # initialise la base locale + comptes de démo
./start-local.ps1              # idem, en chargeant .env (Windows)

# TESTS — le mode séquentiel est OBLIGATOIRE (voir §4)
node --test --test-concurrency=1 "tests/**/*.test.js"
```

Réinitialiser la base locale : supprimer `server/diaspoactif.db` puis `npm run seed`.

Les variables d'environnement sont documentées dans **`.env.example`** (~80 variables).

---

## 3. Flux de travail

Jamais de commit direct sur `main` — **la fusion dans `main` déclenche le déploiement en
production.**

```
git switch -c <type>/<sujet>   →   implémenter   →   tester   →   PR   →   fusion dans main
```

- Une branche par étape / fonctionnalité.
- Messages de commit **en français**, style Conventional Commits, comme l'historique :
  `feat(scope): …`, `fix(scope): …`, `chore(scope): …`.
- Demander confirmation avant toute fusion dans `main`.

### Préproduction : `dev.diaspoactif.com`

En place depuis le 17/12/2026, sur le VPS. Deux instances, cloisonnées.

```
main              production      diaspoactif.com       port 3000   diaspoactif
dev               préproduction   dev.diaspoactif.com   port 3001   diaspoactif-dev
<type>/<sujet>    une branche par tâche → PR vers dev → on regarde → PR dev → main
```

Déploiement — le script revient tout seul à la version précédente si la nouvelle ne
répond pas :

```bash
./scripts/vps/deployer.sh dev      # sans confirmation : c'est le rôle de la préproduction
./scripts/vps/deployer.sh prod     # demande « oui » en toutes lettres
```

La préproduction est protégée par mot de passe et sert un en-tête
`X-Robots-Tag: noindex` : elle expose les mêmes contenus que le site réel et créerait
sinon du contenu dupliqué sous une seconde adresse.

#### Ce qui est cloisonné, et comment le vérifier

Trois barrières, posées parce que la préproduction est l'endroit où tourne du code non
éprouvé. Aucune ne repose sur une convention : toutes se vérifient.

| Ce qui est séparé | Vérification |
|---|---|
| Les bases | `SELECT has_database_privilege('diaspoactif_dev','diaspoactif','CONNECT');` → `f` |
| Les secrets | `sudo -u diaspoactif-dev cat /etc/diaspoactif/env` → refusé |
| Les comptes système | `diaspoactif` et `diaspoactif-dev`, sans shell ni répertoire personnel |

> ⚠️ **La séparation des bases n'est pas du confort.** `pg-init.js` applique le schéma au
> démarrage en relisant `db.js` au runtime (§5.2), et contient un `DROP TABLE … CASCADE`.
> Une URL de test branchée sur la base de production la migrerait au schéma de la branche
> en cours d'essai. `REVOKE CONNECT … FROM PUBLIC` sur les deux bases rend l'erreur
> impossible, et pas seulement déconseillée.

La règle qui en découle, et qui vaut pour toute machine : **une seule machine au monde
connaît l'adresse de la base de production, et c'est celle qui sert le site.**

#### Ce qui est volontairement absent de la préproduction

La base de préproduction est une **copie de la production** : elle contient de vraies
personnes, de vraies adresses, de vraies commandes. D'où quatre absences délibérées dans
`/etc/diaspoactif-dev/env` — ne les comblez pas « pour tester » :

| Absente | Sinon |
|---|---|
| `RESEND_API_KEY` | des relances d'adhésion partent à 159 adresses réelles |
| `STRIPE_SECRET_KEY` | un encaissement réel depuis une branche en essai |
| `BUNNY_API_KEY` | des écritures dans le stockage de **production** |
| *(aucune crontab)* | les 33 tâches tournent deux fois — tout en double |

`BUNNY_CDN_URL` reste posée : les images déjà en ligne s'affichent, en lecture seule.
Conséquence à connaître : **l'envoi d'images échoue sur la préproduction**
(`server/upload.js:57` lève `BUNNY_API_KEY manquant`). C'est un échec franc et visible,
préféré à une écriture silencieuse dans le stockage réel. Pour éprouver un parcours
d'envoi d'images, il faut une zone Bunny dédiée à la préproduction.

Et une présence, elle aussi délibérée : `ENVIRONNEMENT=preproduction`, qui autorise les
neutralisations (`FORMATION_PAIEMENT_SIMULE`, `KOFI_IA_FAUSSE`, `KOFI_UPLOAD_FAUX`).
`server/environnement.js` les refuse en production quoi qu'on configure (§5.7).

---

## 4. Tests : le mode séquentiel est obligatoire

`npm test` lance les 154 fichiers **en parallèle** sur la base SQLite de développement
partagée. Résultat : ~97 échecs dont une grande part sont des `database is locked`, sans
aucun rapport avec le code.

**La seule référence exploitable :**

```bash
node --test --test-concurrency=1 "tests/**/*.test.js"
```

Les échecs préexistants sont figés dans **`tests/ECHECS-CONNUS.txt`**. Ne jamais conclure à
une régression sans comparer les **listes de noms** en échec avec ce fichier — un échec qui
y figure n'est pas de votre fait.

Deux règles de survie :

- **Ne jamais éditer un fichier pendant qu'une suite tourne.** Le serveur est relancé en
  processus enfant à chaque test et lirait du code à moitié modifié.
- Pour comparer proprement avant/après, utiliser un arbre de travail isolé
  (`git worktree add`) en y recopiant `server/diaspoactif.db` et `node_modules` (les deux
  sont ignorés par git ; sous Windows, jonction via `New-Item -ItemType Junction`).

Un test peut s'isoler sur sa propre base via `DIASPOACTIF_TEST_DB_PATH`.

### Deux choses que le mode séquentiel ne règle pas

**1. Une base vide fait s'IGNORER les tests, en silence.** Beaucoup de fichiers cherchent une
donnée existante et se contentent de `t.skip()` s'ils ne la trouvent pas. Sur une base vide,
ils affichent donc « ignoré » au lieu d'« échoué » — et une route peut n'avoir AUCUNE
couverture réelle sans que rien ne le signale. C'est arrivé aux deux routes de validation de
QR codes. La CI lance `npm run seed` ; votre poste doit faire de même, sinon vos mesures et
les siennes ne parlent pas de la même chose.

**2. L'interférence entre fichiers subsiste même en séquentiel.** Sur les 11 échecs apparus
entre deux relevés de référence, **7 passaient intégralement quand leur fichier tournait
seul** (vérifié un par un, voir l'en-tête de `tests/ECHECS-CONNUS.txt`). Le séquentiel
supprime le `database is locked` massif du mode parallèle, pas tout le bruit.

> **La seule parade fiable : rejouer SEUL le fichier concerné avant de conclure.**
> Dans un sens comme dans l'autre — ni « c'est cassé », ni « ce n'est rien ».

Et comparer les **noms**, jamais les comptes : deux passages de la même suite ne rendent pas
le même nombre d'échecs.

---

## 5. Les pièges

### 5.1 Ajouter une colonne = TROIS endroits

1. `server/db.js` — le `CREATE TABLE` concerné
2. `server/db.js` — le tableau `MIGRATIONS` (ligne ~1792), pour les bases existantes
3. `server/pg-init.js` — l'équivalent PostgreSQL

Oublier le 3ᵉ donne un bug qui **ne se reproduit pas en local** : la colonne existe en
SQLite, pas en production. Deux commentaires du dépôt affirment le contraire — ils ont tort.

### 5.2 `pg-init.js` applique le schéma au démarrage, en lisant `db.js` au runtime

`api/index.js` appelle `pgInit()` **à chaque démarrage à froid**. `pg-init.js` lit le
*texte source* de `server/db.js` par expression régulière et exécute tous les blocs
`db.exec()` qu'il y trouve, puis 14 `ALTER TABLE` — dont un `DROP COLUMN` et un
`DROP TABLE IF EXISTS … CASCADE`.

**Conséquence : le schéma appliqué dépend de la branche qui tourne.**

> ⚠️ Ne JAMAIS démarrer du code de développement avec le `DATABASE_URL` de production.
> Cela migrerait la base de prod — et pourrait y supprimer une table. Un environnement de
> test doit avoir sa propre base (branche Neon dédiée, ou Postgres local).

### 5.3 Deux moteurs de base, et un traducteur SQL maison

`server/db.js` bascule sur `server/db-pg.js` dès que `DATABASE_URL` est définie. L'adaptateur
traduit du SQL SQLite vers PostgreSQL à la volée (`julianday()` → `EXTRACT(EPOCH …)`,
`date()` → `to_char`, …).

Donc **le local n'est pas la production**. En écrivant du SQL :

- rester dans le sous-ensemble déjà utilisé ailleurs dans le fichier ;
- se méfier des fonctions de date et des agrégats — `COUNT()` revient en **texte** depuis
  Postgres (déjà cause d'un bug d'addition en production) ;
- pour toute requête non triviale, vérifier le comportement côté Postgres.

### 5.4 Plafond de 4,5 Mo par réponse

L'hébergeur refuse toute réponse de plus de 4,5 Mo.

- **Jamais** d'image en base64 dans la base. Toute image part sur **Bunny CDN** et seule son
  adresse est stockée (`server/images-cdn.js`, `server/upload.js`).
- Les vidéos sont envoyées **directement du navigateur vers Bunny Stream** — elles ne
  traversent jamais le serveur (`server/reels-upload.js`, `server/formation-studio.js`).

### 5.5 Le disque n'est pas persistant

Le système de fichiers est éphémère en serverless. Tout fichier durable va sur Bunny.
Il reste quelques `fs.writeFileSync` dans le code (`server/index.js`,
`server/musique-publication.js`) : ce sont des reliquats, ne pas s'en inspirer.

### 5.6 Les crons

33 tâches planifiées déclarées dans `vercel.json`, toutes servies par `/api/*` et protégées
par `CRON_SECRET`. Elles envoient de **vrais e-mails à de vrais adhérents** (relances
d'adhésion, de formation, expirations), en suppriment aussi (purges, comptes). Deux
environnements qui tirent les mêmes crons sur la même base = tout en double.

**Le contrôle échoue FERMÉ**, et c'est récent : 29 des 33 s'écrivaient `if (cronSecret && …)`,
donc le contrôle disparaissait entièrement quand la variable était absente — et `vercel.json`
publie la liste exacte des chemins. Un appel anonyme répété sur `/api/cron/backup`, qui charge
toutes les tables en mémoire et les téléverse, suffisait à épuiser le quota mensuel de
processeur. Écrivez donc `if (!cronSecret || …)`, jamais l'inverse.

> ⚠️ Conséquence : **sans `CRON_SECRET`, plus AUCUNE tâche ne s'exécute** — ni relance, ni
> sauvegarde — et l'alerte `/api/cron/backup-verify`, étant elle-même une tâche, serait refusée
> en même temps. Personne ne serait prévenu. Un avertissement au démarrage le signale.

---

### 5.7 Trois variables qui NE DOIVENT JAMAIS exister en production

Elles neutralisent paiements, intelligence artificielle et téléversements pour les tests :

| Variable | Ce qu'elle neutralise |
|---|---|
| `FORMATION_PAIEMENT_SIMULE` | « payer » ouvre l'accès sans encaisser |
| `KOFI_UPLOAD_FAUX` | le fichier n'est pas envoyé |
| `KOFI_IA_FAUSSE` | aucun appel au fournisseur d'IA |

Le code déduisait « je suis en production » de la présence de `process.env.VERCEL`. Juste
chez cet hébergeur, **faux partout ailleurs** : sur un VPS ou en conteneur, la variable
n'existe pas. `server/environnement.js` remplace la déduction par une déclaration :

```
ENVIRONNEMENT = production | preproduction | developpement | test
```

La préproduction rend ce drapeau indispensable : elle tourne en `NODE_ENV=production` —
c'est le même code que la production — tout en devant neutraliser. Aucune lecture
automatique ne peut être juste dans ce cas. **Posez `ENVIRONNEMENT=production` en
production.**

### 5.8 Faire tourner un secret : l'ordre n'est pas négociable

Chaque étape rend la suivante sans perte :

1. **`MESSAGES_SECURISES_CLE`** d'abord. Un message sécurisé reste chiffré avec la clé en
   vigueur à son envoi ; poser cette clé, ou faire tourner `AUTH_SECRET` dont elle est
   dérivée, rendrait illisibles les messages encore fermés (AES-256-GCM, aucune
   récupération). `ANCIEN_AUTH_SECRET` sert de recours **le temps de la rotation** ; les
   messages non ouverts expirant à 30 jours, la variable se retire ensuite.
2. **`TICKET_SECRET` et `INSC_QR_SECRET`**. La validation d'un QR compare au jeton stocké
   (`qr_token`) et non à une signature recalculée : les billets déjà distribués survivent.
   Avant ce correctif, les changer rejetait **tous les billets en circulation**.
3. **`AUTH_SECRET`**. Déconnecte tout le monde — durée de vie des jetons : 7 jours de toute
   façon — et invalide les codes d'accréditation en attente (validité 7 jours).
4. **`CRON_SECRET`** : à poser **avant** tout déploiement, sinon les 33 tâches refusent tout
   appel (§5.6). Écrire une nouvelle valeur est sans risque : seul l'invocateur de
   l'hébergeur s'en sert, et il utilise la valeur courante.

### 5.9 Le premier démarrage sur une base vide prend une MINUTE

Mesuré : **45,8 s** puis **63,1 s** sur deux passages pour créer tout le schéma sur un fichier
SQLite neuf, contre **6,4 s** sur une base existante.

Toute sonde de démarrage doit en tenir compte — `TimeoutStartSec` de systemd sur le VPS,
période de grâce d'un conteneur, vérification de déploiement. C'est le genre de détail qui
fait croire à une panne le jour de la bascule.

---

## 6. Où se trouve quoi

```
api/index.js          point d'entrée serverless (init base + délégation)
server/index.js       serveur HTTP, les ~1 214 routes
server/db.js          schéma SQLite + MIGRATIONS + bascule vers Postgres
server/db-pg.js       adaptateur PostgreSQL (traduction SQL)
server/pg-init.js     application du schéma en production
server/mailer.js      e-mails (Resend)
server/upload.js      envoi Bunny + compression des images (sharp)
server/kofi*.js       Koffi, l'assistant IA (API Anthropic)
server/payments/      Stripe, PayPal
tests/                154 fichiers de test (`node:test`)
tests/ECHECS-CONNUS.txt  échecs préexistants — la référence
docs/                 notes fonctionnelles (formations, business plan)
scripts/modules-config.js  LA CARTE DES MODULES — tout fichier y est rattaché
docs/CARTE-DES-MODULES.md  la carte lisible (régénérer : node scripts/carte-des-modules.js)
*.html                les 153 pages, à la racine
assets/               CSS, JS, images, médias
```

---

### La carte des modules : tout fichier créé doit y être rangé

Le code est « à plat » — pages à la racine, `assets/`, `server/`, `tests/` — et ne peut pas
être déplacé sans casser les adresses du site et les `require` du serveur. Le rangement se
fait donc par une **carte** : `scripts/modules-config.js` rattache chaque fichier à un module,
et `node scripts/carte-des-modules.js --export <dossier>` en construit l'arborescence.

`tests/carte-des-modules.test.js` **échoue si un fichier n'est rangé nulle part**. En ajoutant
un fichier, ajoutez sa règle (expression régulière sur le chemin) au bon module — les règles
les plus précises AVANT les générales, le premier module qui correspond l'emporte — puis
régénérez la carte.

> Quand plusieurs branches ajoutent des fichiers, groupez **toutes** les règles sur une seule
> d'entre elles : sinon chacune modifie le même tableau et les fusions se disputent. Une règle
> qui désigne un fichier pas encore présent est sans effet.

---

## 7. Services externes

| Service | Rôle | Variables |
|---|---|---|
| Neon | PostgreSQL de production | `DATABASE_URL` |
| Bunny.net | CDN images/documents + Stream vidéo + sauvegardes | `BUNNY_*`, `BACKUP_BUNNY_*` |
| Resend | e-mails transactionnels | `RESEND_API_KEY` |
| Stripe (+ Connect) | paiements, abonnements | `STRIPE_*` |
| PayPal (+ Partner) | paiements | `PAYPAL_*` |
| API Anthropic | Koffi (`claude-haiku-5-5`, `claude-sonnet-5-5`) | `ANTHROPIC_API_KEY` |
| web-push | notifications push (auto-hébergé) | `VAPID_*` |
| GeoNames | géolocalisation | `GEONAMES_USERNAME` |
| Google Calendar | OAuth agenda | `GOOGLE_CALENDAR_*` |

Beaucoup de variables `FAUX_*`, `*_SIMULE`, `*_FAUSSE`, `DESACTIVER_*` existent pour
neutraliser paiements, IA ou envois en développement et dans les tests. Les utiliser plutôt
que de modifier le code.
