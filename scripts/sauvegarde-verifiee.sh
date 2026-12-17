#!/usr/bin/env bash
# ============================================================================
# DIASPO'ACTIF — Sauvegarde PostgreSQL **vérifiée**
#
# Fait ce que server/backup.js ne fait pas : prouver que la sauvegarde est
# restaurable. Un fichier qu'on n'a jamais restauré n'est pas une sauvegarde.
#
#   1. pg_dump de la base source          (LECTURE SEULE — la source n'est jamais modifiée)
#   2. démarrage d'un PostgreSQL jetable  (conteneur Docker local)
#   3. pg_restore de la sauvegarde dedans
#   4. comparaison du nombre de lignes, table par table, source ↔ restauré
#   5. suppression du conteneur ; le fichier de sauvegarde est conservé
#
# Usage :
#   DATABASE_URL='postgresql://…' ./scripts/sauvegarde-verifiee.sh
#   DATABASE_URL='postgresql://…' ./scripts/sauvegarde-verifiee.sh --out /chemin/dossier
#
# Prérequis : Docker. Aucun client PostgreSQL local n'est nécessaire — tout
# passe par le conteneur, ce qui garantit que pg_dump a la MÊME version majeure
# que le serveur (pg_dump refuse de lire un serveur plus récent que lui).
# ============================================================================
set -uo pipefail

PG_IMAGE="${PG_IMAGE:-postgres:17-alpine}"
CONTENEUR="daa-restauration-test-$$"
OUT_DIR="."
[ "${1:-}" = "--out" ] && OUT_DIR="${2:?--out attend un dossier}"

rouge()  { printf '\033[31m%s\033[0m\n' "$*"; }
vert()   { printf '\033[32m%s\033[0m\n' "$*"; }
jaune()  { printf '\033[33m%s\033[0m\n' "$*"; }
titre()  { printf '\n\033[1m── %s\033[0m\n' "$*"; }

nettoyer() {
  if docker ps -aq -f "name=^${CONTENEUR}$" | grep -q .; then
    docker rm -f "$CONTENEUR" >/dev/null 2>&1
    echo "   conteneur de test supprimé"
  fi
}
trap nettoyer EXIT

# ─── Garde-fous ──────────────────────────────────────────────────────────────
if [ -z "${DATABASE_URL:-}" ]; then
  rouge "DATABASE_URL manquant."
  echo "   Exemple : DATABASE_URL='postgresql://user:mdp@hote/base?sslmode=require' $0"
  exit 1
fi
command -v docker >/dev/null 2>&1 || { rouge "Docker est requis."; exit 1; }
docker info >/dev/null 2>&1 || { rouge "Docker ne répond pas (démon arrêté ?)."; exit 1; }
mkdir -p "$OUT_DIR" || { rouge "Dossier de sortie inaccessible : $OUT_DIR"; exit 1; }

HOTE_SOURCE=$(printf '%s' "$DATABASE_URL" | sed -E 's#.*@([^/:?]+).*#\1#')
echo "Source      : $HOTE_SOURCE  (lecture seule)"
echo "Destination : conteneur jetable $CONTENEUR"
echo "Sortie      : $OUT_DIR"

# ─── 1. Sauvegarde ───────────────────────────────────────────────────────────
titre "1/4  Sauvegarde (pg_dump, format personnalisé)"
HORODATAGE=$(date +%Y-%m-%dT%H-%M-%S)
FICHIER="$OUT_DIR/diaspoactif-$HORODATAGE.dump"

# --no-owner / --no-acl : la base restaurée n'a pas les rôles de Neon.
if ! docker run --rm -i -e PGCONNECT_TIMEOUT=30 "$PG_IMAGE" \
      pg_dump "$DATABASE_URL" -Fc --no-owner --no-acl > "$FICHIER" 2>/tmp/daa-dump.err; then
  rouge "Échec de pg_dump :"; cat /tmp/daa-dump.err; exit 1
fi
[ -s "$FICHIER" ] || { rouge "Sauvegarde vide — abandon."; exit 1; }
vert "   OK  $(du -h "$FICHIER" | cut -f1)  →  $FICHIER"

# ─── 2. Inventaire de la source ──────────────────────────────────────────────
titre "2/4  Inventaire de la source"
REQUETE_INVENTAIRE="
SELECT relname, n_live_tup FROM pg_stat_user_tables
UNION ALL SELECT '__TABLES__', count(*)::bigint FROM information_schema.tables
  WHERE table_schema='public' AND table_type='BASE TABLE'
ORDER BY 1;"
docker run --rm -i "$PG_IMAGE" psql "$DATABASE_URL" -At -F'|' -c "$REQUETE_INVENTAIRE" \
  > /tmp/daa-source.txt 2>/tmp/daa-inv.err \
  || { rouge "Inventaire impossible :"; cat /tmp/daa-inv.err; exit 1; }
NB_TABLES=$(grep '^__TABLES__|' /tmp/daa-source.txt | cut -d'|' -f2)
echo "   $NB_TABLES tables dans le schéma public"

# ─── 3. Restauration dans un conteneur jetable ───────────────────────────────
titre "3/4  Restauration de test"
docker run -d --name "$CONTENEUR" \
  -e POSTGRES_PASSWORD=test -e POSTGRES_DB=verif "$PG_IMAGE" >/dev/null \
  || { rouge "Impossible de démarrer le conteneur."; exit 1; }

printf '   démarrage'
for _ in $(seq 1 40); do
  docker exec "$CONTENEUR" pg_isready -U postgres -d verif >/dev/null 2>&1 && break
  printf '.'; sleep 1
done
echo
docker exec "$CONTENEUR" pg_isready -U postgres -d verif >/dev/null 2>&1 \
  || { rouge "PostgreSQL de test n'a pas démarré."; exit 1; }

# pg_restore peut signaler des erreurs bénignes (extensions, rôles absents) :
# on ne se fie donc pas à son code retour, mais à la comparaison des lignes.
docker exec -i "$CONTENEUR" pg_restore -U postgres -d verif --no-owner --no-acl \
  < "$FICHIER" >/tmp/daa-restore.log 2>&1
NB_ERREURS=$(grep -ci "^pg_restore: error" /tmp/daa-restore.log || true)
[ "$NB_ERREURS" -gt 0 ] && jaune "   $NB_ERREURS avertissement(s) pg_restore (détail : /tmp/daa-restore.log)"

# ─── 4. Vérification : comparaison des lignes table par table ───────────────
titre "4/4  Vérification source ↔ restauré"
docker exec "$CONTENEUR" psql -U postgres -d verif -At -F'|' -c "
  SELECT relname, n_live_tup FROM pg_stat_user_tables
  UNION ALL SELECT '__TABLES__', count(*)::bigint FROM information_schema.tables
    WHERE table_schema='public' AND table_type='BASE TABLE'
  ORDER BY 1;" > /tmp/daa-restaure.txt 2>&1

# n_live_tup est une estimation ; on recompte exactement des deux côtés.
compter_exact() { # $1 = "source" | "conteneur"
  local tables; tables=$(grep -v '^__TABLES__|' /tmp/daa-source.txt | cut -d'|' -f1)
  local sql=""
  for t in $tables; do
    sql="$sql SELECT '$t' AS t, count(*) AS n FROM \"$t\" UNION ALL"
  done
  sql="${sql% UNION ALL} ORDER BY t;"
  if [ "$1" = "source" ]; then
    docker run --rm -i "$PG_IMAGE" psql "$DATABASE_URL" -At -F'|' -c "$sql" 2>/dev/null
  else
    docker exec "$CONTENEUR" psql -U postgres -d verif -At -F'|' -c "$sql" 2>/dev/null
  fi
}
compter_exact source     | sort > /tmp/daa-src-exact.txt
compter_exact conteneur  | sort > /tmp/daa-res-exact.txt

TAB_SRC=$(wc -l < /tmp/daa-src-exact.txt)
TAB_RES=$(wc -l < /tmp/daa-res-exact.txt)
LIGNES_SRC=$(awk -F'|' '{s+=$2} END {print s+0}' /tmp/daa-src-exact.txt)
LIGNES_RES=$(awk -F'|' '{s+=$2} END {print s+0}' /tmp/daa-res-exact.txt)

echo "   tables  source $TAB_SRC   restauré $TAB_RES"
echo "   lignes  source $LIGNES_SRC   restauré $LIGNES_RES"

if ! diff -q /tmp/daa-src-exact.txt /tmp/daa-res-exact.txt >/dev/null; then
  rouge "ÉCARTS DÉTECTÉS — la sauvegarde n'est PAS fidèle :"
  diff /tmp/daa-src-exact.txt /tmp/daa-res-exact.txt | head -40
  echo
  rouge "Ne lancez aucune opération risquée avant d'avoir compris ces écarts."
  exit 2
fi

echo
vert "✅ Sauvegarde VÉRIFIÉE : $TAB_SRC tables, $LIGNES_SRC lignes, restaurées à l'identique."
echo "   Fichier : $FICHIER"
echo "   Restauration réelle le jour J :"
echo "     pg_restore -d \"\$DATABASE_URL_CIBLE\" --no-owner --no-acl '$FICHIER'"
echo
jaune "Conservez ce fichier AILLEURS que chez Neon (Bunny Storage, disque local)."
