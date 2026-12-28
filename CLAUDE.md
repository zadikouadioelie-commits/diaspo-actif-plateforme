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

### Préproduction : `dev` doit avoir SA PROPRE BASE

Le flux visé ajoute une étape de relecture visuelle :

```
main              production — toute fusion déclenche le live
dev               intégration — déployée sur l'URL de test
<type>/<sujet>    une branche par tâche → PR vers dev → on regarde → PR dev → main
```

> ⚠️ **Condition non négociable : une base de données séparée pour `dev`.**
> `pg-init.js` applique le schéma au démarrage en relisant `db.js` au runtime (§5.2). Une
> URL de test branchée sur la base de production la migrerait au schéma de la branche en
> cours d'essai — et pg-init contient un `DROP TABLE … CASCADE`. **Sans base séparée, ce
> flux n'est pas un garde-fou : c'est un levier de panne.**

La règle qui en découle, et qui vaut pour toute machine : **une seule machine au monde
connaît l'adresse de la base de production, et c'est celle qui sert le site.**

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

---

## 8. L'infrastructure réelle — ce que le dépôt ne peut pas dire

Cette section existe pour une raison précise : **une nouvelle session de Claude ne sait rien de
l'état des machines.** Le code dit comment déployer ; il ne dit jamais *où*, ni *si c'est fait*.
Tenir cette section à jour est la condition pour reprendre le travail sans tout redéduire.

### 8.1 Où en est la migration VPS — relevé du 2026-12-21

> **Machine retenue** : OVHcloud **VPS‑2** — 4 vCores, 8 Go, 75 Go NVMe, ~7,21 à 8,49 € HT/mois.
> Mode opératoire complet : `docs/MIGRATION-VPS.md`, fait pour être suivi ligne à ligne le jour J.

Déjà écrit et commité :

| Fichier | Rôle | Commit |
|---|---|---|
| `docs/MIGRATION-VPS.md` | le mode opératoire | `ca2f2b1` (2026‑12‑16) |
| `scripts/vps/diaspoactif.service` | unité systemd de production (`TimeoutStartSec=180`, cf. §5.9) | |
| `scripts/vps/diaspoactif-sauvegarde.{service,timer}` + `sauvegarde-vps.sh` | sauvegarde quotidienne, vérifiée **par restauration réelle** | `34c890c` (2026‑12‑17) |
| `scripts/vps/crontab-depuis-vercel.js` | convertit les 33 crons de `vercel.json` en crontab | |
| `scripts/reprise.sh` + `docs/REPRISE.md` | remontée complète depuis une sauvegarde | `0b8ecc1` |
| préproduction `dev.diaspoactif.com`, base cloisonnée | | `c38f8a5` (2026‑12‑17) |

**La machine — relevée et vérifiée en SSH le 2026‑12‑21 :**

| | |
|---|---|
| Hôte SSH | `DiaspoActif` → **159.173.81.117**, utilisateur `ubuntu`, clé `~/.ssh/id_ed25519` |
| Système | Ubuntu 26.04 LTS (OVHcloud VPS‑2), `vps-0171c437-vps-ovh-net`, Node v24.24.0 |
| Code | `/opt/diaspoactif` en place |
| Services | `diaspoactif.service` **actif** (port 3000) · `diaspoactif-dev.service` **actif** (préproduction, port 3001) · nginx et postgresql **actifs** |
| Nginx | `diaspoactif.com` → `:3000`, `dev.diaspoactif.com` → `:3001`, et un bloc par défaut en `return 444` |
| Pare‑feu | ufw actif : 22, 80, 443 seulement. Les ports 3000/3001 écoutent sur `*` mais ne sont **pas** exposés. |

> ℹ️ **Un appel par IP ne répond rien, et c'est voulu** : le bloc nginx par défaut fait
> `return 444` (fermeture sans réponse). Selon le client, ça se lit « 502 » ou « connexion
> réinitialisée » — **ce n'est pas une panne.** Pour tester réellement l'application :
> `curl -s -o /dev/null -w "%{http_code}" http://127.0.0.1:3000/` **depuis la machine** (répond 200).

> ⚠️ Le même `~/.ssh/config` contient un autre hôte, `vps` → `152.228.141.121` (utilisateur
> `marc`) : **ce n'est pas la machine de Diaspo'Actif.** Ne pas les confondre.

> 🔑 La clé `id_ed25519` a une **phrase de passe**, et le `ssh-add` de **Git Bash ne voit pas
> l'agent de Windows** (« Could not open a connection to your authentication agent »). La clé
> est chargée dans le service `ssh-agent` de Windows : **passer par l'outil PowerShell**
> (`C:\WINDOWS\System32\OpenSSH\ssh.exe`), jamais par Bash, pour toute commande sur le VPS.
> Attention aussi : PowerShell interprète les `$` — entourer la commande distante de
> **guillemets simples**.

**État TLS au 2026‑12‑22 — RÉSOLU.** Certificat Let's Encrypt obtenu par défi **DNS‑01** et
installé dans nginx : `diaspoactif.com` + `www.diaspoactif.com`, expire le **22/03/2027**. Un
second certificat couvre `dev.diaspoactif.com` (défi HTTP‑01, `certbot.timer` armé).
Répétition vérifiée **sans toucher au DNS**, par résolution forcée :

```
curl --resolve diaspoactif.com:443:159.173.81.117 https://diaspoactif.com/   -> HTTP 200, TLS valide
curl --resolve diaspoactif.com:80:159.173.81.117  http://diaspoactif.com/    -> 308 vers HTTPS
```

Le VPS sert bien le vrai site (`<title>Diaspo'Actif — Portail mondial…`) et `/api/backup-status`
répond 200. La sauvegarde quotidienne tourne (dernière : 22/12 à 03:15 UTC, prochaine 03:17).
**Le VPS est prêt à recevoir le domaine.**

> ⚠️ Le certificat de production vient d'un défi **manuel** : il **ne se renouvellera pas tout
> seul**. Rejouer `sudo certbot --nginx -d diaspoactif.com -d www.diaspoactif.com` **juste après
> la bascule** — HTTP‑01 fonctionnera alors — pour rétablir le renouvellement automatique.
> Sauvegarde de la conf nginx d'avant TLS : `/root/diaspoactif.com.avant-tls`.

**Ce qu'il reste** : les 15 variables d'environnement manquantes (§8.6) et le choix de la fenêtre
de bascule. Rien n'a encore basculé : le site est toujours servi par Vercel.

### 8.2 Le DNS de `diaspoactif.com`

Relevé le 2026‑12‑21 — `Resolve-DnsName -Name diaspoactif.com -Type NS -Server 8.8.8.8` :

| Enregistrement | Valeur | TTL |
|---|---|---|
| NS | `ns1041.ui-dns.de`, `ns1079.ui-dns.com`, `ns1051.ui-dns.biz`, `ns1106.ui-dns.org` → **IONOS** | — |
| A `@` | `76.76.21.21` → Vercel | 3600 s |
| CNAME `www` | `cname.vercel-dns.com` → Vercel | 21600 s |
| MX | `mx00.ionos.fr`, `mx01.ionos.fr` → **messagerie IONOS** | 3600 s |

**Le domaine et sa zone DNS sont chez IONOS**, pas chez Vercel : toute bascule se fait donc dans
l'espace client IONOS.

La bascule, le jour J : `A @` vers l'IP du VPS, et `www` **cesse d'être un CNAME** vers Vercel
pour devenir un **A vers la même IP**. La veille : TTL des deux à 300 s — celui de `www`, à 6 h,
est le vrai frein.

> ⚠️ **Ne jamais toucher aux MX ni aux TXT** (SPF/DKIM) : c'est la messagerie, totalement
> indépendante du site. Basculer le site ne coupe pas les e-mails — à condition de ne pas y
> toucher.

> 🚨 **L'ordre est contraint, et une erreur ici coupe le site pour TOUT LE MONDE.**
>
> `https://diaspoactif.com` renvoie aujourd'hui l'en‑tête **`Strict-Transport-Security:
> max-age=63072000`** (HSTS, 2 ans). Tout navigateur ayant déjà visité le site **refuse
> catégoriquement le HTTP en clair** — pas d'avertissement contournable, page blanche.
>
> Or le VPS **n'a aucun certificat** : rien n'écoute sur le 443, `/etc/letsencrypt/live/` est
> vide (vérifié le 2026‑12‑21).
>
> **Donc : ne JAMAIS basculer l'enregistrement A avant que le VPS serve un certificat valide.**
> La bonne séquence est l'inverse de l'intuition :
>
> 1. obtenir le certificat **par défi DNS‑01** (`certbot certonly --manual
>    --preferred-challenges dns -d diaspoactif.com -d www.diaspoactif.com`), en posant le TXT
>    `_acme-challenge` chez IONOS — **pendant que le domaine pointe encore sur Vercel** ;
> 2. activer le bloc nginx en 443 sur le VPS et le vérifier avec `curl --resolve` ;
> 3. **seulement ensuite** basculer les enregistrements A ;
> 4. une fois le DNS en place, rejouer `certbot --nginx` pour repasser en défi HTTP‑01 et
>    retrouver le **renouvellement automatique** (`systemctl list-timers | grep certbot`).
>
> Les emplacements `/.well-known/acme-challenge/` sont déjà prévus dans les deux blocs nginx.

> ❗ **Vercel sert le domaine, mais n'en détient ni le registre ni la zone.** `diaspoactif.com`
> et `www.diaspoactif.com` sont rattachés au projet `diaspo-actif-plateforme`
> (`prj_xAMKCJE6TNDNhIc1PjOm0tNNF7kN`, équipe `team_gXR6j2ehWDchOiJdeHqFC8iD`) et marqués
> `verified` — mais le registraire est **1&1 IONOS SE** (IANA 83, RDAP du 2026‑12‑22) et les
> serveurs de noms sont ceux d'IONOS. **Aucun enregistrement DNS ne se modifie depuis Vercel.**
> Domaine créé le **21/12/2025**, expire le **21/12/2027**, statut `clientTransferProhibited`.

### 8.3 IONOS : le webmail et l'espace client sont deux interfaces différentes

Piège vécu, qui a coûté une session entière : la connexion renvoie au **webmail**, où le DNS
n'existe tout simplement pas.

- `mail.ionos.fr` → la boîte aux lettres seule. **Aucun réglage DNS.**
- `my.ionos.fr` → l'espace client. **Domaines & SSL** → le domaine → onglet **DNS**.

Si « Domaines & SSL » n'apparaît nulle part, c'est le **mauvais contrat** : changer de numéro
client via le sélecteur en haut à droite.

> 🔁 **Blocage récurrent — constaté sur au moins trois sessions (dont les 21 et 22/12/2026) :
> personne n'est jamais entré dans l'espace client IONOS.** Recherche déjà faite dans les
> transcriptions locales (`~/.claude/projects/D--Application-diaspo-actif-plateforme/*.jsonl`) :
> **aucun numéro de client, aucune adresse de compte titulaire nulle part.** Ne pas relancer
> cette fouille, elle ne donnera rien.
>
> Les deux seules issues :
> 1. **« Mot de passe oublié ? »** avec `diaspoactif.com` comme identifiant — IONOS affiche
>    l'adresse de destination **masquée**, ce qui révèle quelle boîte détient le compte ;
> 2. **le support IONOS par téléphone** (numéro sur `ionos.fr/contact`), muni du nom de domaine,
>    de la date de création **21/12/2025**, de l'expiration 21/12/2027 et d'une pièce d'identité
>    du titulaire.
>
> Repère pour retrouver la boîte : la confirmation de commande date du **21/12/2025** et la
> facture de renouvellement de **~21/12/2026**. La messagerie qui contient ces deux messages
> *est* le compte. `contact@diaspoactif.com` est une **boîte aux lettres**, pas le compte client :
> son mot de passe n'ouvre que le webmail.

### 8.4 Décisions d'hébergement tranchées — ne pas les rouvrir

| Décision | Date | Motif |
|---|---|---|
| **VPS OVH** plutôt que rester en serverless | 2026‑12‑16 | une machine unique porte production, préproduction, les deux bases et Claude en session détachée, pour ~8 € HT/mois |
| **Pas d'Azure / Microsoft** | 2026‑12‑21 | Azure Media Services est **fermé depuis le 30/06/2024** (plus d'encodage ni de streaming managé) et la bande passante sortante y coûte environ **10× celle de Bunny**. L'équivalent du VPS‑2 revient 5 à 10× plus cher. Les crédits Microsoft for Startups (1 000 $) ne font que repousser la facture d'un an ou deux. |
| **Les vidéos restent chez Bunny Stream** | | le navigateur envoie la vidéo **directement** à Bunny en TUS (`server/reels-upload.js`) : aucun transit serveur, aucun plafond de taille, reprise après coupure. Déplacer ça ailleurs coûterait plus cher **et** ferait perdre l'encodage et le lecteur. |

### 8.5 Règle de travail : aucun identifiant dans la conversation

Ne jamais demander ni accepter un mot de passe IONOS, OVH, Neon, Stripe ou autre. Un identifiant
collé dans un échange y reste, et il n'est de toute façon pas nécessaire : **l'utilisateur reste
connecté dans son navigateur et on le guide**, en pilotant au besoin l'onglet déjà ouvert
(extension Claude in Chrome). Même principe que §3 : une seule machine au monde connaît l'adresse
de la base de production.

### 8.6 Les variables manquantes sur le VPS — et pourquoi Vercel ne les rendra pas

Relevé du 2026‑12‑22. `/etc/diaspoactif/env` contient **22** variables ; la production Vercel en
déclare **28** (hors `VERCEL_*`, `TURBO_*`, `NX_*`). Écart : **11 variables**.

> 🧱 **`vercel env pull` ne les récupérera jamais.** Elles sont déclarées *Sensitive* chez Vercel :
> l'API répond `[SENSITIVE]` et **le tableau de bord ne les affiche pas non plus**. Vérifié
> variable par variable. Seule `DATABASE_URL` est lisible (c'est l'URL Neon, nécessaire au
> `pg_dump` de l'étape 2). **Il faut donc les relire ou les recréer chez chaque prestataire.**

| Variable manquante | Où la retrouver |
|---|---|
| `BUNNY_STREAM_LIBRARY_ID` | Bunny → Stream → la bibliothèque → **visible** |
| `BUNNY_STREAM_HOSTNAME` | idem (`vz-xxx.b-cdn.net`) — **visible** |
| `BUNNY_STREAM_API_KEY` | Bunny → Stream → bibliothèque → API — **secret** |
| `BACKUP_BUNNY_ZONE` | Bunny → Storage → nom de la zone — **visible** |
| `BACKUP_BUNNY_REGION` | Bunny → Storage → région de la zone — **visible, et facultative** : `server/index.js:36072` retombe sur `storage.bunnycdn.com`. À poser seulement si la zone est hors région par défaut. |
| `BACKUP_BUNNY_KEY` | Bunny → Storage → *FTP & API Access* — **secret** |
| ~~`STRIPE_WEBHOOK_SECRET_CONNECT`~~ | ✅ **POSÉE le 2026-12-22** sur le VPS (23 variables, service redémarré 12:46 UTC, `POST /api/stripe/webhook` répond 400 = vérification de signature active). |
| `ANTHROPIC_API_KEY` | console.anthropic.com → **créer une nouvelle clé** (les anciennes ne se réaffichent jamais) |
| ~~`RESEND_KEY_PROD`~~ | **RIEN À FAIRE** — `server/mailer.js:2` lit `RESEND_API_KEY || RESEND_KEY_PROD`, et `RESEND_API_KEY` est déjà posée sur le VPS. Variable redondante. |
| `GEONAMES_USERNAME` | le nom d'utilisateur GeoNames — **pas un secret** |
| `MESSAGES_RELANCES_EMAIL` | **Ce n’est pas une adresse, c’est un interrupteur** : `server/relance-messages.js:69` exige la valeur `1` pour envoyer réellement (sinon la relance tourne « à blanc »). Poser `MESSAGES_RELANCES_EMAIL=1`. |

**Bonne nouvelle : rien n'est perdu.** `PAYPAL_*`, `PUBLIC_ORIGIN`, `BUNNY_PRIVATE_*` et
`ACCRED_CODE_SECRET` n'existent **pas non plus** chez Vercel : ils ne sont pas configurés en
production. Leur absence sur le VPS n'est donc **pas** une régression — PayPal n'encaisse rien
aujourd'hui.

**Ce qui est déjà vérifié bon** : `STRIPE_SECRET_KEY` est **identique** des deux côtés (comparaison
par empreinte SHA‑256) — les 22 variables du VPS sont donc bien les vraies valeurs de production.
`AUTH_SECRET`, `TICKET_SECRET`, `INSC_QR_SECRET` et `CRON_SECRET` sont illisibles chez Vercel, donc
invérifiables : **test d'égalité d'`AUTH_SECRET` avant la bascule** — prendre un cookie de session
émis par le site en production et vérifier qu'il est accepté par le VPS. S'il l'est, les secrets
concordent.

**`MESSAGES_SECURISES_CLE` : fausse alerte.** Elle est absente chez Vercel (clé dérivée
d'`AUTH_SECRET`) mais posée explicitement sur le VPS. `clesHeritees()` dans
`server/message-securise.js` retente justement la clé dérivée d'`AUTH_SECRET` après échec de la
clé courante : **les messages chiffrés en production resteront lisibles.** Aucune action.

> ⚠️ Le classificateur de permissions du mode auto bloque aussi bien le connecteur Vercel
> (`filter_project_envs`) que les commandes SSH manipulant `DATABASE_URL`. Prévoir une
> autorisation explicite, ou faire exécuter ces commandes par l'utilisateur.

### 8.7 Taille réelle de la production, et ce que la migration coûte

**Mesuré le 2026‑12‑22** via `GET https://diaspoactif.com/api/backup-status` (route publique) :

```
538 tables · 55 502 lignes · 27,16 Mo · dernière sauvegarde réussie le 22/12 à 03:00
```

Donc : les tâches planifiées **tournent bien** chez Vercel, et le `pg_dump`/`pg_restore` du jour J
prendra **des secondes**. La fenêtre de maintenance peut être courte.

**Ce que la bascule change côté facture :**

| Service | Aujourd'hui | Après |
|---|---|---|
| Vercel | plan **hobby**, donc 0 € | **plus nécessaire** — garder quelques jours pour le retour arrière |
| Neon | PostgreSQL | **plus nécessaire** — la base tourne sur le VPS |
| OVH VPS‑2 | — | **nouveau : ~7,21 à 8,49 € HT/mois** |
| Bunny, Resend, Stripe/PayPal, API Anthropic, IONOS | inchangés | inchangés |

La migration **n'économise donc rien** par rapport à aujourd'hui : elle ajoute ~8 €/mois. Sa
justification est ailleurs (plafond de 4,5 Mo supprimé, disque persistant, préproduction avec sa
propre base, maîtrise des 33 crons) — **et surtout : le plan Hobby de Vercel est réservé aux
projets non commerciaux.** Une plateforme qui encaisse des paiements devrait passer en Pro
(~20 $/mois). Le vrai point de comparaison est donc VPS à 8 € **contre** Vercel Pro à 20 $ + Neon
payant, et non contre le gratuit actuel.

### 8.8 Le piège des crons le jour J — vérifié le 2026‑12‑22

`scripts/vps/crontab-depuis-vercel.js:36` **dérive la crontab de `vercel.json`**. Or le dépôt du
VPS (`/opt/diaspoactif`) suit la branche **`main`** (relevé : commit `a5cb187`, 33 crons encore
présents, crontab **vide**).

> ⚠️ **Conséquence : ne jamais faire `git pull` sur le VPS entre la fusion du retrait des crons et
> la génération de la crontab.** Le script lirait un `vercel.json` sans crons et ne produirait
> rien. Il le dit lui-même (ligne 38) mais ne peut pas l'empêcher.

**Ordre corrigé, qui remplace le point 4 de `docs/MIGRATION-VPS.md` §5 :**

1. maintenance, puis `sudo /root/transfert-base.sh --go` ;
2. **générer et installer la crontab sur le VPS** — pendant que son `vercel.json` porte encore les
   33 tâches ;
3. **puis** fusionner le retrait des crons dans `main`, et laisser Vercel redéployer ;
4. **puis** mettre le code du VPS à jour (`git pull`, `npm ci --omit=dev`, redémarrage) — la
   crontab étant déjà posée, le `vercel.json` vidé n'a plus d'importance ;
5. bascule DNS, `certbot --nginx`, levée de la maintenance, contrôles.

Le VPS tourne aujourd'hui sur un `main` **en retard** : prévoir cette mise à jour du code dans la
fenêtre, pas après.

Branche prête, **non fusionnée** : `chore/bascule-production` (3 commits — CLAUDE.md,
`scripts/vps/transfert-base.sh`, retrait des crons de `vercel.json`).

### 8.9 LA BASCULE A EU LIEU — 22 décembre 2026, 16 h 15 UTC

**La production est servie par le VPS.** Les §8.1 et §8.2 ci-dessus décrivent l'état *d'avant* ;
voici ce qui est vrai depuis :

| | |
|---|---|
| DNS | `diaspoactif.com` **A → 159.173.81.117** · `www` **A → 159.173.81.117** (le CNAME Vercel a disparu) · TTL **60 s** |
| Transfert de base | `sudo /root/transfert-base.sh --go` à 16:12 — **538 tables, 55 597 lignes des deux côtés, identiques** |
| Code | `main` à `acc1ab1` (PR #20 fusionnée à 16:07 UTC) |
| Crons | **33 tâches sur le VPS** (`crontab -l` sous `diaspoactif`, `TZ=UTC`, appels sur `http://127.0.0.1:3000`), **retirées de `vercel.json`** |
| TLS | certificat réémis via **nginx/HTTP‑01** — `authenticator = nginx`, `certbot.timer` armé : **le renouvellement est de nouveau automatique** |
| Contrôles | apex et `www` : HTTP 200, TLS valide, servis par `159.173.81.117` · `/api/backup-status` : 200, et il renvoie l'enregistrement écrit par le cron de **Vercel dans Neon** le matin même — preuve que les données restaurées sont bien celles de la production |
| Préproduction | `dev.diaspoactif.com` : 401 (auth\_basic), toujours debout |
| Filet | `diaspo-actif-plateforme.vercel.app` répond encore 200 — **Vercel et Neon restent en place** |

**Retour arrière, tant que le filet existe** : remettre `A @` et `A www` sur `76.76.21.21` chez
IONOS (TTL 60 s → effet en une minute), puis remettre le bloc `crons` dans `vercel.json`. **Ne pas
rebasculer la base** : les écritures faites sur le VPS depuis 16:12 seraient perdues.

**Ce qui reste à faire, par ordre d'échéance :**

1. contrôles humains : connexion d'un compte réel, achat d'essai, et surtout **scan d'un QR déjà
   émis** — c'est lui qui prouve que rien de ce qui a été vendu n'est cassé ;
2. révoquer le jeton Vercel, supprimer le projet parasite `vercel-pull` ;
3. supprimer les deux enregistrements TXT `_acme-challenge` chez IONOS (ils ne servent plus) ;
4. **dans une semaine**, si tout est stable : remonter les TTL à 3600 s, supprimer la base Neon et
   le projet Vercel. Le mot de passe Neon ayant été exposé, la suppression vaut rotation ;
5. les variables encore absentes (§8.6) : `BUNNY_STREAM_*` (envoi de vidéo), `BACKUP_BUNNY_*`
   (sauvegarde hors machine), `ANTHROPIC_API_KEY` (Koffi), `GEONAMES_USERNAME`,
   `MESSAGES_RELANCES_EMAIL=1`.

### 8.10 « Continuer avec Google » — en production depuis le 22/12/2026

| | |
|---|---|
| Activation | `GOOGLE_AUTH_CLIENT_ID` dans `/etc/diaspoactif/env` **et** `/etc/diaspoactif-dev/env`. Absente = bouton absent, le mot de passe continue de fonctionner. |
| Aucun secret | Le flux ne vérifie qu'un jeton d'identité signé par Google : **pas de secret client**, rien à faire tourner (§5.8). |
| Console Google | Origines JavaScript autorisées : `https://diaspoactif.com`, `https://www.diaspoactif.com`, `https://dev.diaspoactif.com`. Aucune URI de redirection. Une origine ajoutée met quelques minutes à se propager — un `origin_mismatch` juste après n'est pas un bug du code. |
| Parcours | Google **identifie** ; il ne crée pas le compte. Compte inconnu → scellé de 15 min → `inscription.html?google=1` → création par `POST /api/auth/signup`, qui reçoit le scellé. **Une seule voie de création de compte.** |
| Colonne | `users.google_sub` (claim `sub`, jamais l'e-mail), posée aux trois endroits du §5.1 et **vérifiée présente dans les deux bases PostgreSQL**. |

> ⚠️ **`refusDeConnexion()`** (`server/index.js`) : les contrôles de suspension vivaient en ligne
> dans la route de connexion. Toute NOUVELLE façon de s'identifier les contournerait en silence —
> une sanction administrative n'en serait plus une. Ils sont désormais partagés. **Un futur moyen
> de connexion doit appeler cette fonction**, pas réécrire les contrôles.

> ℹ️ Le bouton est sur le **site** (`login.html`). L'application mobile (`assets/m.js`) a son propre
> écran de connexion, qui ne l'a pas.

**Rappel qui vaut pour toute nouvelle intégration tierce** : `server/security.js` impose une
politique de sécurité du contenu stricte. Un script, une iframe ou un `fetch` vers un domaine non
déclaré est bloqué **en silence, sans erreur visible**. Quatre directives ont dû être étendues pour
Google (`script-src`, `style-src`, `connect-src`, `frame-src`), au chemin près.

### 8.11 Première nuit sur le VPS — relevé du 23/12/2026

**32 des 33 tâches planifiées ont tourné sans erreur** (`/var/log/diaspoactif/cron.log`). Une seule
échoue, et toujours la même :

```
[2026-12-23T03:00:01+00:00] ECHEC /api/cron/backup
{"error":"BACKUP_BUNNY_ZONE / BACKUP_BUNNY_KEY manquants."}
```

Ce n'est pas un plantage : la route refuse proprement et inscrit l'échec dans `backup_journal`.
Conséquence en chaîne, normale et voulue : `/api/backup-status` répond désormais `ok:false` et
`en_retard:true`, et `/api/cron/backup-verify` (05:00 UTC) **enverra une alerte chaque nuit** tant
que la zone n'est pas configurée. Ne pas désactiver cette tâche pour faire taire l'alerte : elle
signale un vrai trou.

**Ce qui protège quand même aujourd'hui** : le minuteur systemd `diaspoactif-sauvegarde` tourne à
03:18 et conserve **8 copies locales**, vérifiées par restauration réelle. Il écrit lui-même la
limite dans son journal :

```
── 5. Copie hors-site ──
   AUCUNE — BACKUP_BUNNY_KEY/_ZONE absentes.
   Les copies ne sont QUE sur le disque de la machine sauvegardée
```

Donc : protégé contre une migration ratée, une corruption, une suppression accidentelle. **Pas
protégé contre la perte de la machine.**

> 💡 **Il ne faut PAS retrouver l'ancienne zone de sauvegarde.** Les copies de l'époque Vercel ne
> servent plus à rien. Il suffit de créer une zone neuve dans Bunny (*Storage* → *Add Storage
> Zone*) et d'en copier le mot de passe. Deux minutes, contre une enquête pour retrouver
> l'ancienne.

**État des clés au 23/12** : `ANTHROPIC_API_KEY` est posée et **authentifie correctement** — le
compte Anthropic n'a simplement plus de crédit (`400 : credit balance is too low`), d'où Koffi
muet. `BUNNY_API_KEY`/`BUNNY_STORAGE_ZONE` (zone `diaspoactif-media`) fonctionnent : **tous les
médias du site en dépendent, et la base stocke des adresses `diaspoactif-media.b-cdn.net`.
Résilier Bunny ferait disparaître toutes les images du site.** `BUNNY_STREAM_*` reste absente mais
n'a aucune conséquence : aucune table « reels » n'existe en base et aucun hôte `vz-*.b-cdn.net`
n'y figure — Bunny Stream n'a jamais servi en production.

### 8.12 Un autre service cohabite sur cette machine — et ce n'est pas Diaspo'Actif

Un **serveur MCP générique** est déployé dans `/srv/mcp-projets` (service `mcp-projets`,
utilisateur éphémère, racine `/var/lib/mcp-projets/projets`). Il permet de créer et modifier des
projets depuis Claude, téléphone compris. **Il n'a aucun rapport avec cette plateforme et ne doit
jamais en avoir** : son dépôt est séparé — `github.com/zadikouadioelie-commits/mcp-projets`.

Ce qu'une session travaillant sur Diaspo'Actif doit en savoir, et rien de plus :

- il est **joignable depuis l'internet public**, protégé par un jeton. Son `DynamicUser=yes` le
  prive de tout groupe, donc il ne peut lire ni `/opt/diaspoactif`, ni `/etc/diaspoactif`, ni les
  bases, ni les sauvegardes — **ne défaites jamais ce cloisonnement** ;
- la tentation, un jour, sera d'élargir sa racine à `/opt/diaspoactif` « pour corriger le site
  depuis le téléphone ». Ce jour-là, un jeton volé permet d'écrire du code que le service de
  production exécute **avec** les clés Stripe et la base des membres. Si le besoin se présente :
  un **second** serveur MCP, son propre jeton, en lecture seule.

### 8.13 Si vous êtes une session Claude qui tourne SUR le VPS

Trois choses que la machine ne dira pas d'elle-même :

1. **`/opt/diaspoactif` est la PRODUCTION**, servie en direct à de vrais membres — pas un bac à
   sable. La préproduction est `/opt/diaspoactif-dev` (branche `dev`, port 3001, base
   `diaspoactif_dev`, protégée par `auth_basic`) : c'est **là** qu'on essaie.
2. **Le dépôt appartient à `ubuntu`**, pas à `diaspoactif` : git s'y lance sans `sudo`. Le
   service, lui, tourne en `diaspoactif` et lit `/etc/diaspoactif/env`, illisible sans `sudo` —
   c'est voulu.
3. **Toute fusion dans `main` déclenche le déploiement.** La règle du §3 ne change pas parce
   qu'on travaille depuis le serveur : branche, PR, et l'accord du propriétaire avant la fusion.
