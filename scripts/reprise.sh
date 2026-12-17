#!/usr/bin/env bash
# ═══════════════════════════════════════════════════════════════════════════
# scripts/reprise.sh — répétition de reprise après sinistre
#
# Remonte la plateforme entière à partir d'une seule sauvegarde, sur une machine
# où il n'y a rien : PostgreSQL neuf, schéma appliqué, données restaurées,
# compteurs recalés, serveur démarré, pages servies. Puis vérifie son travail.
#
# Tant qu'une sauvegarde n'a pas été restaurée pour de bon, elle n'existe pas.
# Ce script est là pour que la réponse à « est-ce qu'on peut tout récupérer ? »
# soit une commande, pas une opinion.
#
# Usage :
#   ./scripts/reprise.sh <sauvegarde.json>        répétition complète
#   ./scripts/reprise.sh --arreter                tout éteindre et effacer
#
# Prérequis : Docker en service. Rien d'autre — ni Node, ni PostgreSQL sur le poste.
# ═══════════════════════════════════════════════════════════════════════════
set -euo pipefail

cd "$(dirname "$0")/.."

titre() { printf '\n\033[1m── %s\033[0m\n' "$1"; }
ok()    { printf '\033[32m✔\033[0m %s\n' "$1"; }
ko()    { printf '\033[31m✖\033[0m %s\n' "$1" >&2; }

if [ "${1:-}" = "--arreter" ]; then
  titre "Arrêt et effacement"
  docker compose down -v
  ok "Pile arrêtée, base effacée."
  exit 0
fi

SAUVEGARDE="${1:-}"
if [ -z "$SAUVEGARDE" ]; then
  ko "Usage : ./scripts/reprise.sh <sauvegarde.json>"
  echo "       La sauvegarde se télécharge depuis la zone Bunny de secours" >&2
  echo "       (BACKUP_BUNNY_ZONE), fichier diaspoactif-backup-<horodatage>.json." >&2
  exit 1
fi
[ -f "$SAUVEGARDE" ] || { ko "Fichier introuvable : $SAUVEGARDE"; exit 1; }

docker info > /dev/null 2>&1 || { ko "Docker n'est pas en service. Démarrez-le puis relancez."; exit 1; }

DOSSIER_SAUVEGARDE="$(cd "$(dirname "$SAUVEGARDE")" && pwd)"
NOM_SAUVEGARDE="$(basename "$SAUVEGARDE")"
DEBUT=$(date +%s)

# ── 1. Table rase ────────────────────────────────────────────────────────────
titre "1/5 — Table rase"
# La répétition ne vaut que si l'on part VRAIMENT de rien : volume de base compris.
docker compose down -v > /dev/null 2>&1 || true
ok "Aucun reste de la pile précédente."

# ── 2. Une base PostgreSQL neuve ─────────────────────────────────────────────
titre "2/5 — PostgreSQL neuf"
docker compose up -d base
printf '   attente de la base'
for _ in $(seq 1 60); do
  etat="$(docker compose ps base --format '{{.Health}}' 2>/dev/null || echo '')"
  [ "$etat" = "healthy" ] && break
  printf '.'
  sleep 2
done
printf '\n'
[ "$(docker compose ps base --format '{{.Health}}' 2>/dev/null)" = "healthy" ] \
  || { ko "La base n'est pas prête."; docker compose logs base | tail -30; exit 1; }
ok "Base prête, et vide."

# ── 3. L'image du site ───────────────────────────────────────────────────────
titre "3/5 — Construction de l'image du site"
docker compose build site
ok "Image construite."

# ── 4. Schéma + restauration + recalage des compteurs ────────────────────────
titre "4/5 — Restauration de la sauvegarde"
echo "   $NOM_SAUVEGARDE"
# MSYS_NO_PATHCONV : sous Git Bash, « /sauvegardes/… » est un chemin DANS LE CONTENEUR, mais
# MSYS le prend pour un chemin local et le réécrit en « C:/Program Files/Git/… ». Sans effet
# sous Linux : le script reste identique des deux côtés.
MSYS_NO_PATHCONV=1 docker compose run --rm \
  -v "$DOSSIER_SAUVEGARDE:/sauvegardes:ro" \
  site node scripts/restaurer-sauvegarde-json.js "/sauvegardes/$NOM_SAUVEGARDE" --vider
ok "Restauration vérifiée par recomptage."

# ── 5. La plateforme répond-elle vraiment ? ──────────────────────────────────
titre "5/5 — Démarrage et contrôle"
docker compose up -d site
printf '   attente du site'
for _ in $(seq 1 60); do
  etat="$(docker compose ps site --format '{{.Health}}' 2>/dev/null || echo '')"
  [ "$etat" = "healthy" ] && break
  printf '.'
  sleep 2
done
printf '\n'

PORT="${PORT_SITE:-3000}"
BASE_URL="http://localhost:${PORT}"
echecs=0

# Plusieurs codes peuvent être légitimes pour une même adresse : « 200 503 » les accepte tous
# les deux. Voir /api/backup-status ci-dessous.
verifier() {
  local chemin="$1" attendus="$2" libelle="$3"
  local code
  code="$(curl -s -o /dev/null -w '%{http_code}' "${BASE_URL}${chemin}" || echo 000)"
  case " $attendus " in
    *" $code "*) ok "$libelle ($chemin → $code)" ;;
    *) ko "$libelle ($chemin → $code, attendu : $attendus)"; echecs=$((echecs + 1)) ;;
  esac
}

verifier "/"                  "200"     "page d'accueil servie"
verifier "/connexion.html"    "200"     "page de connexion servie"
# 503 est la BONNE réponse ici juste après une restauration : l'endpoint signale qu'aucune
# sauvegarde récente n'a tourné dans cet environnement, ce qui est exact. Ce qu'on vérifie,
# c'est que la route répond et sait lire backup_journal — pas qu'elle dise « tout va bien ».
verifier "/api/backup-status" "200 503" "état de la sauvegarde lisible"

# Une table réellement peuplée : la preuve que les données sont revenues, pas
# seulement que le serveur se lève.
comptes="$(docker compose exec -T base psql -U diaspoactif -d diaspoactif -tAc \
  'SELECT COUNT(*) FROM users' 2>/dev/null | tr -d '[:space:]' || echo '?')"
if [ "$comptes" != "?" ] && [ "$comptes" -gt 0 ] 2>/dev/null; then
  ok "comptes restaurés : $comptes"
else
  ko "aucun compte en base après restauration (lu : $comptes)"
  echecs=$((echecs + 1))
fi

DUREE=$(( $(date +%s) - DEBUT ))
printf '\n%s\n' "──────────────────────────────────────────────────────────────────────"
if [ "$echecs" -eq 0 ]; then
  ok "REPRISE RÉUSSIE en ${DUREE}s — la plateforme tourne sur ${BASE_URL}"
  echo "   Pour tout éteindre et effacer : ./scripts/reprise.sh --arreter"
else
  ko "REPRISE INCOMPLÈTE — $echecs contrôle(s) en échec (${DUREE}s)"
  echo "   Journaux : docker compose logs site | tail -50"
  exit 1
fi
printf '%s\n' "──────────────────────────────────────────────────────────────────────"
