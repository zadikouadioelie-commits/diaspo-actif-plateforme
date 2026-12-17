# Migration vers le VPS — mode opératoire

Ce document est fait pour être **suivi ligne à ligne le jour J**, pas lu une fois. Chaque
commande est à exécuter sur la machine indiquée, dans l'ordre.

> **Machine retenue** : OVHcloud **VPS‑2** — 4 vCores, 8 Go, 75 Go NVMe, ~7,21 à 8,49 € HT/mois.
> Le dimensionnement est justifié dans la note de proposition : la machine héberge en même
> temps la production, la préproduction, les deux bases et Claude en session détachée.

---

## Avant toute chose : ce que la bascule NE doit pas casser

Quatre points appris à la dure pendant la préparation. Ils commandent tout le reste.

| | |
|---|---|
| **Les secrets** | Sans `AUTH_SECRET`, `TICKET_SECRET` et `INSC_QR_SECRET`, le service **refuse de démarrer** (`server/secrets.js`). Ça a déjà coupé la production une fois. Posez-les **avant** le premier démarrage. |
| **Les 33 tâches** | Tant que l'ancien hébergeur tire les mêmes crons sur la même base, **tout part en double** : deux relances par adhérent, deux sauvegardes. Un seul côté à la fois. |
| **Le premier démarrage** | Contre une base vide, il crée tout le schéma : **45 à 65 secondes** mesurées. `TimeoutStartSec=180` en tient compte. Ne concluez pas à une panne. |
| **TLS de la base** | `server/db-pg.js` impose TLS par défaut (Neon l'exige). Un PostgreSQL local ne le propose pas : l'URL doit porter `?sslmode=disable`, sinon « The server does not support SSL connections ». |

---

## 1. Armer la machine

Rien n'est exposé au public à cette étape.

```bash
# ── Compte de travail et durcissement SSH ───────────────────────────────────
adduser --disabled-password --gecos "" diaspoactif
usermod -aG sudo diaspoactif
mkdir -p /home/diaspoactif/.ssh && chmod 700 /home/diaspoactif/.ssh
# Collez votre clé publique :
nano /home/diaspoactif/.ssh/authorized_keys
chmod 600 /home/diaspoactif/.ssh/authorized_keys
chown -R diaspoactif:diaspoactif /home/diaspoactif/.ssh

# Mot de passe et accès root direct désactivés — après avoir VÉRIFIÉ que votre clé
# fonctionne depuis une seconde session, sinon vous vous enfermez dehors.
sed -i 's/^#*PasswordAuthentication .*/PasswordAuthentication no/' /etc/ssh/sshd_config
sed -i 's/^#*PermitRootLogin .*/PermitRootLogin no/' /etc/ssh/sshd_config
systemctl restart ssh

# ── Pare-feu : rien d'ouvert sauf le web et SSH ─────────────────────────────
apt update && apt install -y ufw fail2ban
ufw default deny incoming && ufw default allow outgoing
ufw allow 22/tcp && ufw allow 80/tcp && ufw allow 443/tcp
ufw --force enable
systemctl enable --now fail2ban

# ── Mises à jour de sécurité automatiques ───────────────────────────────────
apt install -y unattended-upgrades
dpkg-reconfigure -plow unattended-upgrades
```

### Node 24 et PostgreSQL

```bash
curl -fsSL https://deb.nodesource.com/setup_24.x | bash -
apt install -y nodejs postgresql postgresql-client nginx certbot python3-certbot-nginx git
node -v    # doit afficher v24.x — « engines » du package.json l'impose

# PostgreSQL à l'écoute de la machine SEULE, jamais de l'extérieur
grep -q "^listen_addresses" /etc/postgresql/*/main/postgresql.conf \
  && sed -i "s/^listen_addresses.*/listen_addresses = 'localhost'/" /etc/postgresql/*/main/postgresql.conf
systemctl restart postgresql

sudo -u postgres psql -c "CREATE USER diaspoactif WITH PASSWORD 'À_REMPLACER';"
sudo -u postgres psql -c "CREATE DATABASE diaspoactif OWNER diaspoactif;"
```

---

## 2. Le code et les secrets

```bash
mkdir -p /opt/diaspoactif /etc/diaspoactif /var/log/diaspoactif
chown diaspoactif:diaspoactif /opt/diaspoactif /var/log/diaspoactif
chmod 750 /etc/diaspoactif

sudo -u diaspoactif git clone https://github.com/zadikouadioelie-commits/diaspo-actif-plateforme.git /opt/diaspoactif
cd /opt/diaspoactif && sudo -u diaspoactif npm ci --omit=dev
```

### Le fichier d'environnement

```bash
nano /etc/diaspoactif/env       # puis : chmod 600, chown diaspoactif:diaspoactif
```

```ini
NODE_ENV=production
ENVIRONNEMENT=production
PORT=3000

# sslmode=disable : la base est locale et ne propose pas TLS (voir plus haut).
DATABASE_URL=postgres://diaspoactif:MOT_DE_PASSE@127.0.0.1:5432/diaspoactif?sslmode=disable

# Reprendre EXACTEMENT les valeurs de l'ancien hébergeur — ne pas en générer de nouvelles
# pendant la bascule : changer AUTH_SECRET déconnecterait tout le monde le jour même, et
# MESSAGES_SECURISES_CLE est indispensable à la lecture des messages déjà chiffrés.
AUTH_SECRET=…
TICKET_SECRET=…
INSC_QR_SECRET=…
MESSAGES_SECURISES_CLE=…
CRON_SECRET=…

# Bunny, Resend, Stripe, PayPal, Anthropic, VAPID, GeoNames : à recopier tels quels.
# Voir .env.example pour la liste complète (~80 variables).

# ⚠ FORMATION_PAIEMENT_SIMULE, KOFI_UPLOAD_FAUX et KOFI_IA_FAUSSE doivent être ABSENTES.
```

> **Le piège à ne pas reproduire** : `FORMATION_PAIEMENT_SIMULE` était jusqu'ici neutralisée
> par la présence de `VERCEL`. Hors Vercel cette protection n'existe plus — d'où
> `ENVIRONNEMENT=production`, qui la rétablit quel que soit l'hébergeur.

---

## 3. Le service, le serveur web, le certificat

```bash
cp scripts/vps/diaspoactif.service /etc/systemd/system/
systemctl daemon-reload && systemctl enable --now diaspoactif
journalctl -u diaspoactif -f      # le premier démarrage prend jusqu'à une minute
```

Nginx en façade, puis le certificat :

```nginx
# /etc/nginx/sites-available/diaspoactif
server {
    server_name diaspoactif.com www.diaspoactif.com;
    # 25 Mo : le plafond de 4,5 Mo de l'ancien hébergeur DISPARAÎT ici. Les envois
    # d'images passaient par une compression contrainte par cette limite ; elle n'a plus
    # lieu d'être, mais gardez une borne — ce n'est pas une raison pour tout accepter.
    client_max_body_size 25M;
    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_read_timeout 300s;   # les sauvegardes et gros traitements vont au bout
    }
}
```

```bash
ln -s /etc/nginx/sites-available/diaspoactif /etc/nginx/sites-enabled/
nginx -t && systemctl reload nginx
certbot --nginx -d diaspoactif.com -d www.diaspoactif.com   # pose aussi la redirection HTTPS
systemctl list-timers | grep certbot                        # le renouvellement est-il armé ?
```

---

## 4. La préproduction

La même pile, port 3001, **sa propre base**, tout neutralisé. C'est elle qui porte l'URL de
test.

```bash
sudo -u postgres psql -c "CREATE DATABASE diaspoactif_preprod OWNER diaspoactif;"
# Copie du dépôt dans /opt/diaspoactif-preprod, fichier /etc/diaspoactif/env-preprod avec :
#   ENVIRONNEMENT=preproduction   PORT=3001
#   DATABASE_URL=…/diaspoactif_preprod?sslmode=disable
#   DESACTIVER_EMAILS=1  FORMATION_PAIEMENT_SIMULE=1  KOFI_IA_FAUSSE=1  RESEND_API_KEY=
#   des secrets DIFFÉRENTS de la production
# Unité systemd diaspoactif-preprod.service, bloc Nginx sur test.diaspoactif.com,
# protégé par mot de passe (auth_basic) et noindex.
```

> **La règle absolue** : la préproduction ne doit **jamais** recevoir le `DATABASE_URL` de
> production. `server/pg-init.js` applique le schéma au démarrage en relisant `db.js` au
> runtime, et contient un `DROP TABLE … CASCADE` : elle migrerait la base de production au
> schéma de la branche en essai. **Une seule machine au monde connaît l'adresse de la base de
> production.**

Les tâches planifiées ne tournent **que** côté production.

---

## 5. La bascule

### La veille

```bash
# Durée de vie DNS abaissée, pour que le changement se propage vite
# (chez votre registraire : TTL de l'enregistrement A à 300 s)

# Répétition à blanc de la reprise, sur la machine
./scripts/reprise.sh <une-sauvegarde-recente.json>
```

### Le jour J

```bash
# 1. Site en lecture seule le temps du transfert : page de maintenance côté ANCIEN hébergeur
#    PUT /api/admin/maintenance { "actif": true }   (session administrateur)

# 2. Transfert de la base, depuis le poste ou la machine
pg_dump --no-owner --no-privileges -Fc "$ANCIEN_DATABASE_URL" > diaspoactif.dump
pg_restore --no-owner --no-privileges -d "postgres://diaspoactif:…@127.0.0.1:5432/diaspoactif" diaspoactif.dump

# 3. Recomptage des deux côtés — ne pas s'en passer
psql "$ANCIEN_DATABASE_URL" -c "SELECT count(*) FROM users"
psql "postgres://…@127.0.0.1:5432/diaspoactif" -c "SELECT count(*) FROM users"

# 4. Les tâches planifiées changent de camp — dans CET ordre
#    a) retirer le bloc « crons » de vercel.json, committer, laisser l'ancien hébergeur déployer
#    b) puis seulement :
node scripts/vps/crontab-depuis-vercel.js > /tmp/diaspoactif.cron
sudo -u diaspoactif crontab /tmp/diaspoactif.cron
sudo -u diaspoactif crontab -l | head

# 5. Bascule du domaine : enregistrement A vers l'IP du VPS

# 6. Lever la maintenance une fois le site vérifié
```

### Vérifier, dans cet ordre

```bash
curl -I https://diaspoactif.com                      # 200, certificat valide
curl -s https://diaspoactif.com/api/backup-status    # répond (503 si pas de sauvegarde récente : normal)
# Connexion d'un compte réel, achat d'un billet d'essai, scan d'un QR déjà émis
```

> Le scan d'un **QR déjà émis** est le contrôle qui compte : il vérifie que la validation lit
> bien le jeton stocké en base et non une signature recalculée. Si les billets en circulation
> passent, la migration n'a rien cassé de ce qui a été vendu.

---

## 6. Le retour en arrière

**À préparer avant, pas à improviser.** L'ancien hébergement reste en place quelques jours.

1. Remettre l'enregistrement A sur l'ancien hébergeur (TTL à 300 s : quelques minutes).
2. Y remettre le bloc `crons` de `vercel.json`.
3. Ne **pas** rebasculer la base : les écritures faites sur le VPS depuis la bascule seraient
   perdues. S'il faut vraiment revenir après des écritures, il faut d'abord rapatrier le delta
   — d'où l'intérêt d'une fenêtre de bascule courte et d'un site en maintenance pendant le
   transfert.

---

## Après la migration

- **Sauvegardes** : `pg_dump` remplace l'export JSON. `scripts/sauvegarde-verifiee.sh` le fait
  déjà, restauration vérifiée comprise.
- **Médias** : `scripts/copier-medias-bunny.js --vers /sauvegardes/medias`, en tâche
  planifiée. La base ne stocke que des adresses ; sans cette copie, une restauration redonne
  une plateforme dont chaque image est un lien mort.
- **Claude sur la machine** : en session détachée (`tmux`), dans le répertoire de
  **préproduction** et avec ses réglages — jamais avec le `DATABASE_URL` de production.
- **Répéter la reprise** la semaine suivante, pour de bon.

## Ce que la machine apporte, et ce qu'elle coûte

Disparaissent : le plafond de 4,5 Mo par réponse, la limite de 30 secondes par requête, le
disque éphémère, et la réapplication du schéma à chaque réveil.

Apparaissent : une seule machine (si elle tombe, le site tombe — sauvegarde quotidienne OVH
comprise, mais pas de reprise automatique), les mises à jour système, le renouvellement du
certificat et la surveillance à votre charge, et des URL de test qui ne se fabriquent plus
toutes seules.
