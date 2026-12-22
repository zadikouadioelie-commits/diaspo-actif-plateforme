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
#
# L'étape 2-3 est la seule qui compte vraiment. `server/backup.js` produisait un
# export JSON que *rien* ne savait relire : un fichier jamais restauré n'est pas
# une sauvegarde, c'est une croyance.
#
# ⚠️ CE QUI MANQUE ENCORE, ET QU'IL FAUT DIRE : ces copies vivent sur le DISQUE DE
#    LA MACHINE SAUVEGARDÉE. Elles protègent d'une erreur humaine, d'une migration
#    ratée, d'une table vidée par mégarde. Elles ne protègent de RIEN si la machine
#    est perdue, saisie ou compromise. La copie hors-site s'active en posant
#    BACKUP_BUNNY_KEY / _ZONE / _REGION dans /etc/diaspoactif/env (voir plus bas).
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
# Tant que les identifiants Bunny de sauvegarde ne sont pas reposés, on le DIT à
# chaque passage plutôt que de laisser croire que la copie existe.
if [ -n "${BACKUP_BUNNY_KEY:-}" ] && [ -n "${BACKUP_BUNNY_ZONE:-}" ]; then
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
  echo "   AUCUNE — BACKUP_BUNNY_KEY/_ZONE absentes."
  echo "   Les copies ne sont QUE sur le disque de la machine sauvegardée :"
  echo "   elles ne protègent pas de la perte de la machine."
fi

echo
if [ "$CODE" -eq 0 ]; then
  echo "SAUVEGARDE VÉRIFIÉE : restaurée et recomptée, les deux côtés concordent."
else
  echo "SAUVEGARDE EN DÉFAUT — voir ci-dessus. Ne pas la considérer comme acquise."
fi
exit "$CODE"
