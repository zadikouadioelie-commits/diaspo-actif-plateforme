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
d'adhésion, de formation, expirations). Deux environnements qui tirent les mêmes crons sur
la même base = tout en double.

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
*.html                les 153 pages, à la racine
assets/               CSS, JS, images, médias
```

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
