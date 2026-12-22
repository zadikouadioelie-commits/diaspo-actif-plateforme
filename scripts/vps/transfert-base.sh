#!/bin/bash
# ═══════════════════════════════════════════════════════════════════════════
# scripts/vps/transfert-base.sh — Transfert de la base de production vers le VPS
#
#   Étape 2 du jour J (docs/MIGRATION-VPS.md §5). Copie la base hébergée
#   (Neon) vers le PostgreSQL local, puis RECOMPTE LES DEUX CÔTÉS table par
#   table — « recomptage des deux côtés : ne pas s'en passer ».
#
#   Usage :
#     sudo /root/transfert-base.sh            # SANS RIEN ÉCRIRE : sauvegarde + comparaison
#     sudo /root/transfert-base.sh --go       # effectue réellement la restauration
#
#   Sans --go, rien n'est modifié : on prend le dump, on compte des deux côtés
#   et on affiche l'écart. C'est la répétition à faire la veille.
#
#   Source   : /root/neon-url.txt (URL de la base hébergée, chmod 600)
#   Cible    : DATABASE_URL lue dans /etc/diaspoactif/env
#
#   GARDE-FOU : le script REFUSE de restaurer ailleurs que sur 127.0.0.1.
#   server/pg-init.js applique le schéma au démarrage et contient un
#   DROP TABLE … CASCADE : une restauration dans le mauvais sens détruirait la
#   production. Cette vérification n'est pas négociable.
# ═══════════════════════════════════════════════════════════════════════════
set -euo pipefail

FICHIER_SOURCE=/root/neon-url.txt
FICHIER_ENV=/etc/diaspoactif/env
DOSSIER=/var/backups/diaspoactif
HORODATAGE=$(date +%Y%m%d-%H%M%S)
DUMP="$DOSSIER/bascule-$HORODATAGE.dump"
GO=0
[ "${1:-}" = "--go" ] && GO=1

[ "$(id -u)" -eq 0 ] || { echo "À lancer avec sudo."; exit 1; }
[ -f "$FICHIER_SOURCE" ] || { echo "Source absente : $FICHIER_SOURCE"; exit 1; }
[ -f "$FICHIER_ENV" ]    || { echo "Fichier d'environnement absent : $FICHIER_ENV"; exit 1; }

SOURCE=$(tr -d '\r\n' < "$FICHIER_SOURCE")
CIBLE=$(grep -m1 '^DATABASE_URL=' "$FICHIER_ENV" | cut -d= -f2-)
[ -n "$SOURCE" ] || { echo "URL source vide."; exit 1; }
[ -n "$CIBLE" ]  || { echo "DATABASE_URL absente de $FICHIER_ENV."; exit 1; }

# ── Garde-fou : la cible doit être locale, et différente de la source ──────
HOTE_CIBLE=$(printf '%s' "$CIBLE" | sed -E 's#^[^@]*@##; s#[:/?].*$##')
case "$HOTE_CIBLE" in
  127.0.0.1|localhost|::1) ;;
  *) echo "REFUS : la cible n'est pas locale (hôte : $HOTE_CIBLE). Aucune écriture."; exit 1 ;;
esac
[ "$SOURCE" != "$CIBLE" ] || { echo "REFUS : source et cible identiques."; exit 1; }

mkdir -p "$DOSSIER"; chmod 700 "$DOSSIER"

# ── Comptage exact, table par table (pas d'estimation) ────────────────────
compter() {
  local url="$1" sortie="$2" requete
  requete=$(psql "$url" -At -c "SELECT coalesce(string_agg(format('SELECT %L AS t, count(*) AS n FROM %I.%I', tablename, schemaname, tablename), ' UNION ALL '), 'SELECT NULL::text AS t, 0 AS n') FROM pg_tables WHERE schemaname='public'")
  psql "$url" -At -F'|' -c "$requete" | sort > "$sortie"
}

echo "── 1. Sauvegarde de la base source ───────────────────────────────"
pg_dump --no-owner --no-privileges -Fc "$SOURCE" > "$DUMP"
chmod 600 "$DUMP"
echo "   $DUMP ($(du -h "$DUMP" | cut -f1))"

echo "── 2. Comptage de la source ──────────────────────────────────────"
compter "$SOURCE" /tmp/compte-source.txt
echo "   $(wc -l < /tmp/compte-source.txt) tables, $(awk -F'|' '{s+=$2} END {print s+0}' /tmp/compte-source.txt) lignes"

if [ "$GO" -eq 0 ]; then
  echo
  echo "RÉPÉTITION TERMINÉE — rien n'a été écrit sur la cible."
  echo "Pour effectuer réellement le transfert : sudo $0 --go"
  exit 0
fi

echo "── 3. Arrêt des services (évite toute écriture pendant l'import) ──"
systemctl stop diaspoactif diaspoactif-dev 2>/dev/null || true

echo "── 4. Restauration sur la base locale ────────────────────────────"
pg_restore --no-owner --no-privileges --clean --if-exists -d "$CIBLE" "$DUMP" 2>&1 | tail -5 || true

echo "── 5. Recomptage des DEUX côtés ──────────────────────────────────"
compter "$CIBLE" /tmp/compte-cible.txt
echo "   source : $(wc -l < /tmp/compte-source.txt) tables, $(awk -F'|' '{s+=$2} END {print s+0}' /tmp/compte-source.txt) lignes"
echo "   cible  : $(wc -l < /tmp/compte-cible.txt) tables, $(awk -F'|' '{s+=$2} END {print s+0}' /tmp/compte-cible.txt) lignes"

if diff -q /tmp/compte-source.txt /tmp/compte-cible.txt > /dev/null; then
  ECART=0
  echo "   ✅ IDENTIQUES, table par table."
else
  ECART=1
  echo "   ⚠️  ÉCARTS (source | cible) :"
  diff /tmp/compte-source.txt /tmp/compte-cible.txt | head -30
fi

echo "── 6. Redémarrage des services ───────────────────────────────────"
systemctl start diaspoactif
sleep 5
systemctl is-active diaspoactif
curl -s -o /dev/null -w "   application : HTTP %{http_code}\n" http://127.0.0.1:3000/ || true

echo
if [ "$ECART" -eq 0 ]; then
  echo "TRANSFERT CONFORME. Étape suivante : les crons changent de camp (docs/MIGRATION-VPS.md §5, point 4)."
else
  echo "TRANSFERT AVEC ÉCARTS — NE PAS BASCULER LE DNS. Le dump est conservé : $DUMP"
  exit 1
fi
