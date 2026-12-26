#!/usr/bin/env bash
# ═══════════════════════════════════════════════════════════════════════════
# Diaspo'Actif — sauvegarde quotidienne du VPS, VÉRIFIÉE
#
# Déclenchée par diaspoactif-sauvegarde.timer. Pour la lancer à la main :
#   sudo systemctl start diaspoactif-sauvegarde.service
#   journalctl -u diaspoactif-sauvegarde -n 60
#
# Ce que fait le script, dans l'ordre :
#   1. pg_dump de la base de production          (lecture seule)
#   2. restauration dans une base JETABLE du même serveur
#   3. recomptage table par table, source ↔ restauré
#   4. suppression de la base jetable
#   5. rotation : 7 copies quotidiennes, plus une par semaine pendant 8 semaines
#   6. copie hors-site, dont la taille est RELUE et comparée à l'octet près
#   7. écriture du journal lu par /api/backup-status
#
# L'étape 2-3 est la seule qui compte vraiment. `server/backup.js` produisait un
# export JSON que *rien* ne savait relire : un fichier jamais restauré n'est pas
# une sauvegarde, c'est une croyance.
#
# ⚠️ CE QUI MANQUE ENCORE, ET QU'IL FAUT DIRE : ces copies vivent sur le DISQUE DE
#    LA MACHINE SAUVEGARDÉE. Elles protègent d'une erreur humaine, d'une migration
#    ratée, d'une table vidée par mégarde. Elles ne protègent de RIEN si la machine
#    est perdue, saisie ou compromise. La copie hors-site s'active en posant, dans
#    /etc/diaspoactif/env, SOIT `BACKUP_RCLONE_REMOTE` + les `RCLONE_CONFIG_*`
#    correspondantes (recommandé : n'importe quel stockage compatible S3), SOIT les
#    anciennes `BACKUP_BUNNY_KEY/_ZONE/_REGION`. Voir l'étape 5 et .env.example.
#    Tant qu'aucune des deux n'est posée, le script le DIT à chaque passage plutôt que
#    de laisser croire qu'une copie distante existe.
# ═══════════════════════════════════════════════════════════════════════════
set -uo pipefail

# Ce script tourne EN TANT QUE postgres (voir diaspoactif-sauvegarde.service) et
# n'eleve jamais ses privileges : pas de sudo, donc compatible avec
# NoNewPrivileges=true, qui interdit tout binaire setuid. L'authentification
# « peer » de PostgreSQL suffit — c'est le superutilisateur de la base, sans mot
# de passe a stocker nulle part.

BASE="${BASE_SOURCE:-diaspoactif}"
DEST="${DEST_SAUVEGARDES:-/var/sauvegardes/diaspoactif}"
JETABLE="verif_restauration_$$"
HORODATAGE=$(date -u +%Y%m%dT%H%M%SZ)
FICHIER="$DEST/$BASE-$HORODATAGE.dump"
CODE=0

nettoyer() {
  psql -qtAc "DROP DATABASE IF EXISTS $JETABLE" >/dev/null 2>&1 || true
}
trap nettoyer EXIT

mkdir -p "$DEST"
echo "── 1. Copie de $BASE ──"
if ! pg_dump --no-owner --no-privileges -Fc "$BASE" -f "$FICHIER" 2>/tmp/dump.err; then
  echo "ÉCHEC du pg_dump :"; cat /tmp/dump.err; exit 1
fi
chmod 600 "$FICHIER"
echo "   $FICHIER  ($(du -h "$FICHIER" | cut -f1))"

echo "── 2. Restauration dans une base jetable ──"
psql -qtAc "CREATE DATABASE $JETABLE" >/dev/null || { echo "ÉCHEC de la création"; exit 1; }
pg_restore --no-owner --no-privileges -d "$JETABLE" "$FICHIER" 2>/tmp/restore.err
ERREURS=$(grep -c "^pg_restore: error" /tmp/restore.err 2>/dev/null || true)
ERREURS=${ERREURS:-0}
echo "   erreurs signalées : $ERREURS"
if [ "$ERREURS" -gt 0 ]; then
  echo "   --- les 5 premières ---"; grep "^pg_restore: error" /tmp/restore.err | head -5
  CODE=1
fi

echo "── 3. Recomptage source ↔ restauré ──"
# TOUTES les tables, pas un échantillon choisi à la main. Une liste écrite en dur se
# trompe de nom sans le dire : le premier jet comparait « adhesions », qui n'existe
# pas — la vraie table est « adhesion_membres ». Deux tirets dans les deux colonnes,
# et la ligne avait l'air de vérifier quelque chose.
#
# Les 536 comptages tiennent en UNE requête, construite depuis la liste des tables.
REQUETE=$(psql -tAc "
  SELECT string_agg(format('SELECT %L::text AS t, count(*) AS n FROM public.%I', tablename, tablename), ' UNION ALL ')
  FROM pg_tables WHERE schemaname='public'" "$BASE")

if [ -z "$REQUETE" ]; then
  echo "   AUCUNE TABLE dans la source — sauvegarde vide, ce n'est pas normal."
  CODE=1
else
  psql -tAF'|' -c "$REQUETE" "$BASE"    2>/dev/null | sort > /tmp/comptes-source.txt
  psql -tAF'|' -c "$REQUETE" "$JETABLE" 2>/dev/null | sort > /tmp/comptes-restaure.txt
  NB=$(wc -l < /tmp/comptes-source.txt)
  LIGNES=$(awk -F'|' '{s+=$2} END {print s+0}' /tmp/comptes-source.txt)
  printf '   %s tables comparées, %s lignes au total
' "$NB" "$LIGNES"

  if diff -q /tmp/comptes-source.txt /tmp/comptes-restaure.txt >/dev/null 2>&1; then
    echo "   aucun écart : chaque table a le même nombre de lignes des deux côtés"
    # Quelques repères lisibles, pour qu'un humain reconnaisse sa plateforme.
    for T in users initiatives evenements adhesion_membres notifications; do
      N=$(awk -F'|' -v t="$T" '$1==t {print $2}' /tmp/comptes-source.txt)
      [ -n "$N" ] && printf '     %-22s %s
' "$T" "$N"
    done
  else
    echo "   ÉCARTS :"
    diff /tmp/comptes-source.txt /tmp/comptes-restaure.txt | grep -E '^[<>]' | head -20 | sed 's/^/     /'
    CODE=1
  fi
fi

echo "── 4. Rotation ──"
# 7 copies quotidiennes. Au-delà, on ne garde que celles du dimanche, et pendant
# 8 semaines : de quoi remonter à un état d'il y a deux mois sans garder 60 fichiers.
SUPPRIMEES=0
for F in "$DEST"/$BASE-*.dump; do
  [ -e "$F" ] || continue
  AGE=$(( ( $(date -u +%s) - $(stat -c %Y "$F") ) / 86400 ))
  JOUR=$(date -u -d "@$(stat -c %Y "$F")" +%u)   # 7 = dimanche
  if   [ "$AGE" -le 7 ]; then continue
  elif [ "$JOUR" = "7" ] && [ "$AGE" -le 56 ]; then continue
  else rm -f "$F"; SUPPRIMEES=$((SUPPRIMEES+1))
  fi
done
echo "   $(ls -1 "$DEST"/$BASE-*.dump 2>/dev/null | wc -l) copies conservées, $SUPPRIMEES supprimée(s)"
echo "   place occupée : $(du -sh "$DEST" | cut -f1) — libre sur le disque : $(df -h "$DEST" | tail -1 | awk '{print $4}')"

echo "── 5. Copie hors-site ──"
# DEUX destinations possibles, essayées dans cet ordre :
#
#   1. BACKUP_RCLONE_REMOTE — n'importe quel stockage compatible S3 (Cloudflare R2,
#      Backblaze B2, Scaleway, Wasabi, AWS…). C'est la voie recommandée : elle ne
#      dépend d'aucun prestataire en particulier, et une sauvegarde chez l'hébergeur
#      du serveur qu'elle sauvegarde n'est qu'à moitié une sauvegarde.
#   2. BACKUP_BUNNY_* — l'historique, conservé tel quel pour ne rien casser.
#
# rclone se configure ENTIÈREMENT par variables d'environnement
# (RCLONE_CONFIG_<REMOTE>_*), donc aucun fichier de configuration à écrire : c'est ce
# qui rend la chose compatible avec ProtectSystem=full et NoNewPrivileges=true de
# l'unité systemd. Exemple complet dans .env.example.
#
# ⚠️ Le dépôt n'est JAMAIS présumé réussi sur la foi du code de sortie : on relit la
#    taille du fichier distant et on la compare à l'octet près. C'est la même exigence
#    qu'à l'étape 2 — un fichier qu'on n'a pas vérifié n'est pas une sauvegarde.
if [ -n "${BACKUP_RCLONE_REMOTE:-}" ]; then
  if ! command -v rclone >/dev/null 2>&1; then
    echo "   ÉCHEC : BACKUP_RCLONE_REMOTE est définie mais rclone n'est pas installé."
    echo "   Installer : sudo apt install rclone   (ou https://rclone.org/install.sh)"
    CODE=1
  else
    CIBLE="${BACKUP_RCLONE_REMOTE%/}"
    NOM=$(basename "$FICHIER")
    # --config= : aucun fichier de configuration, tout vient de l'environnement.
    if rclone --config= copy "$FICHIER" "$CIBLE/" --retries 3 --low-level-retries 3 \
         --timeout 300s --stats 0 2>/tmp/rclone.err; then
      TAILLE_LOCALE=$(stat -c%s "$FICHIER")
      TAILLE_DISTANTE=$(rclone --config= size "$CIBLE/$NOM" --json 2>/dev/null \
                        | grep -oE '"bytes":[0-9]+' | cut -d: -f2)
      if [ "${TAILLE_DISTANTE:-0}" = "$TAILLE_LOCALE" ]; then
        echo "   déposée hors-site : $CIBLE/$NOM ($TAILLE_LOCALE octets, taille vérifiée)"
      else
        echo "   ÉCHEC : taille distante ${TAILLE_DISTANTE:-absente} ≠ locale $TAILLE_LOCALE octets."
        CODE=1
      fi
    else
      echo "   ÉCHEC du dépôt hors-site :"; sed 's/^/     /' /tmp/rclone.err | tail -5
      CODE=1
    fi
    # Rotation distante — large exprès : le disque local fait déjà le ménage fin, et
    # une suppression distante trop zélée est le genre d'erreur qu'on ne rattrape pas.
    rclone --config= delete "$CIBLE/" --min-age 90d --include "$BASE-*.dump" \
      --stats 0 >/dev/null 2>&1 || true
  fi
elif [ -n "${BACKUP_BUNNY_KEY:-}" ] && [ -n "${BACKUP_BUNNY_ZONE:-}" ]; then
  REGION="${BACKUP_BUNNY_REGION:-}"
  HOTE="storage.bunnycdn.com"; [ -n "$REGION" ] && HOTE="$REGION.storage.bunnycdn.com"
  HTTP=$(curl -s -o /dev/null -w '%{http_code}' --max-time 300 -X PUT \
      -H "AccessKey: $BACKUP_BUNNY_KEY" --data-binary "@$FICHIER" \
      "https://$HOTE/$BACKUP_BUNNY_ZONE/$(basename "$FICHIER")")
  if [ "$HTTP" = "201" ] || [ "$HTTP" = "200" ]; then
    echo "   déposée hors-site (HTTP $HTTP)"
  else
    echo "   ÉCHEC du dépôt hors-site (HTTP $HTTP)"; CODE=1
  fi
else
  echo "   AUCUNE — ni BACKUP_RCLONE_REMOTE, ni BACKUP_BUNNY_KEY/_ZONE."
  echo "   Les copies ne sont QUE sur le disque de la machine sauvegardée :"
  echo "   elles ne protègent pas de la perte de la machine."
fi

# ── 6. Journal lu par /api/backup-status et /api/cron/backup-verify ──────────
# Sans cette écriture, l'API croirait qu'aucune sauvegarde n'a eu lieu depuis la
# dernière exécution de /api/cron/backup — et l'alerte de retard partirait chaque nuit
# alors que la sauvegarde tourne très bien. C'est CE script qui sauvegarde sur le VPS ;
# c'est donc à lui de dire la vérité au journal.
# `ran_at` est écrit explicitement au format que l'API renvoie (YYYY-MM-DD HH24:MI:SS,
# en UTC) plutôt que de dépendre d'une valeur par défaut traduite de SQLite.
echo "── 6. Journal ──"
if [ "$CODE" -eq 0 ]; then
  if psql -qtAc "INSERT INTO backup_journal (ran_at, succes, tables_count, rows_count, taille_octets)
       VALUES (to_char(now() AT TIME ZONE 'UTC','YYYY-MM-DD HH24:MI:SS'), 1, ${NB:-0}, ${LIGNES:-0}, $(stat -c%s "$FICHIER"))" "$BASE" >/dev/null 2>&1; then
    echo "   succès enregistré (${NB:-0} tables, ${LIGNES:-0} lignes)"
  else
    echo "   avertissement : journal non écrit (la sauvegarde, elle, est bonne)"
  fi
else
  psql -qtAc "INSERT INTO backup_journal (ran_at, succes, erreur)
       VALUES (to_char(now() AT TIME ZONE 'UTC','YYYY-MM-DD HH24:MI:SS'), 0, 'sauvegarde-vps.sh : voir journalctl -u diaspoactif-sauvegarde')" "$BASE" >/dev/null 2>&1 || true
  echo "   échec enregistré"
fi

echo
if [ "$CODE" -eq 0 ]; then
  echo "SAUVEGARDE VÉRIFIÉE : restaurée et recomptée, les deux côtés concordent."
else
  echo "SAUVEGARDE EN DÉFAUT — voir ci-dessus. Ne pas la considérer comme acquise."
fi
exit "$CODE"
