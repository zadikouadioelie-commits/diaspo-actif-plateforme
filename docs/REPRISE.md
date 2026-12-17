# Reprise après sinistre

Ce que recouvre « tout récupérer s'il y a un pépin » : remonter la plateforme
entière à partir de rien, et le **prouver** plutôt que l'espérer.

```bash
./scripts/reprise.sh diaspoactif-backup-2026-12-14T03-00-00-000Z.json
```

Une commande, sur n'importe quelle machine où Docker tourne. Ni Node ni PostgreSQL
à installer. À la fin, la plateforme répond sur `http://localhost:3000` avec les
données de la sauvegarde.

---

## Ce qui se passe réellement

| Étape | Ce qui est fait |
|---|---|
| 1 | Table rase — volume de base compris, pour partir *vraiment* de rien |
| 2 | PostgreSQL 17 neuf et vide |
| 3 | Construction de l'image du site (Node 24) |
| 4 | Schéma appliqué par `server/pg-init.js` — **le chemin de production** —, données insérées, compteurs de clés primaires recalés |
| 5 | Serveur démarré, pages et API contrôlées, comptes recomptés en base |

L'étape 4 est celle qui manquait. Voir ci-dessous.

---

## Ce qui n'existait pas avant

`/api/cron/backup` exporte chaque nuit toutes les tables en un seul JSON déposé sur
Bunny, et `/api/cron/backup-verify` alerte par e-mail s'il n'a pas tourné. Mais
**rien dans le dépôt ne savait relire ce fichier.** Ce n'était pas une sauvegarde,
c'était un export.

`scripts/restaurer-sauvegarde-json.js` le relit, et traite trois manques de l'export
qu'une simple réinsertion aurait laissés passer :

1. **Aucun schéma.** Le JSON ne contient que des lignes. Le schéma est appliqué par
   `server/pg-init.js`, c'est-à-dire exactement comme en production.
2. **Aucun ordre sûr.** Les tables sont exportées par ordre alphabétique, pas dans un
   ordre compatible avec les clés étrangères. Elles sont donc neutralisées le temps de
   l'insertion (`session_replication_role`), puis rétablies.
3. **Aucune séquence.** Les compteurs des colonnes `SERIAL` ne sont pas exportés. Sans
   recalage, **la première écriture après restauration entre en collision sur une clé
   primaire déjà prise** — le site a l'air réparé, et casse à la première inscription.
   C'est le plus silencieux des trois.

La restauration se termine par un **recomptage table par table des deux côtés**, et
sort en erreur au moindre écart.

---

## Ce qui reste à découvert

À dire franchement, parce qu'une procédure de reprise qui tait ses trous est pire que
pas de procédure.

### Les médias ne sont pas sauvegardés

Images, documents, affiches, vidéos vivent sur **Bunny**. La base ne stocke que des
adresses. Une sauvegarde restaurée redonne donc une plateforme complète **dont chaque
image est un lien mort** si la zone Bunny a disparu.

→ À traiter : une copie périodique des zones Bunny vers un autre fournisseur.

### Les sauvegardes sont chez le même hébergeur que les médias

Les exports quotidiens sont déposés sur Bunny, là où vivent déjà les médias. Un
incident de compte emporte les deux. Une sauvegarde doit vivre ailleurs que ce qu'elle
sauvegarde.

→ À traiter : une copie hors Bunny (et hors du compte principal).

### L'export quotidien ne passera pas l'échelle

`/api/cron/backup` charge **toutes les tables en mémoire** puis sérialise le tout en un
seul JSON, dans une fonction limitée à 30 secondes (`vercel.json`). Cela tient
aujourd'hui ; cela cessera de tenir sans prévenir, et l'alerte de `backup-verify` ne
dira pas pourquoi.

→ Sur le VPS, `pg_dump` remplace cet export : format natif, pas de limite de durée,
schéma et séquences compris. Voir `scripts/sauvegarde-verifiee.sh`.

### Les secrets ne sont pas dans la sauvegarde

Et c'est volontaire. Mais une reprise complète en a besoin : `AUTH_SECRET`,
`TICKET_SECRET`, `INSC_QR_SECRET`, `MESSAGES_SECURISES_CLE`, `CRON_SECRET`, les clés
Bunny, Stripe, PayPal, Resend, Anthropic.

→ À conserver **hors du dépôt et hors de l'hébergeur**, dans un gestionnaire de mots de
passe auquel au moins deux personnes ont accès. Sans eux, la base revient mais les
sessions, les QR codes et les paiements ne repartent pas.

---

## À quelle fréquence répéter

Une sauvegarde non testée se dégrade en silence : une colonne ajoutée d'un seul côté,
une table renommée, et la restauration échoue le jour où elle doit marcher.

**Après chaque changement de schéma, et au minimum une fois par trimestre.** La
répétition est sans danger : elle ne touche jamais la production, tout vit dans des
conteneurs jetables.

---

## Précaution

`docker-compose.yml` ne doit **jamais** recevoir le `DATABASE_URL` de production.
`server/pg-init.js` applique le schéma au démarrage en relisant `server/db.js` au
runtime : il migrerait la base de production au schéma de la branche en cours, et peut
y supprimer une table.

La base de la pile Docker vit dans son conteneur, et nulle part ailleurs.
