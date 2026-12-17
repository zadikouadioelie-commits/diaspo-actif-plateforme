#!/usr/bin/env bash
# ═══════════════════════════════════════════════════════════════════════════
# Diaspo'Actif — déploiement sur le VPS
#
#   ./scripts/vps/deployer.sh dev      branche dev  → dev.diaspoactif.com (port 3001)
#   ./scripts/vps/deployer.sh prod     branche main → diaspoactif.com     (port 3000)
#
# Ce que le script garantit, et qui est la seule raison de ne pas enchaîner les
# commandes à la main : si la version déployée ne RÉPOND pas, il remet la
# précédente et redémarre. Un « git pull && systemctl restart » ne le fait pas,
# et laisse le site mort pendant qu'on cherche pourquoi.
#
# Il ne touche JAMAIS à la base. Une migration de schéma s'applique au démarrage
# du serveur (server/pg-init.js) ; c'est précisément pour cela que la
# préproduction a sa propre base.
# ═══════════════════════════════════════════════════════════════════════════
set -uo pipefail

CIBLE="${1:-}"
case "$CIBLE" in
  dev)  REP=/opt/diaspoactif-dev; BRANCHE=dev;  SERVICE=diaspoactif-dev; PORT=3001; NOM="PRÉPRODUCTION" ;;
  prod) REP=/opt/diaspoactif;     BRANCHE=main; SERVICE=diaspoactif;     PORT=3000; NOM="PRODUCTION" ;;
  *)    echo "usage : $0 dev|prod" >&2; exit 2 ;;
esac

echo "═══ Déploiement $NOM — branche $BRANCHE ═══"
cd "$REP" || { echo "répertoire $REP introuvable" >&2; exit 1; }

# ── Ce qui arrive ──────────────────────────────────────────────────────────
git fetch origin --quiet || { echo "échec du fetch" >&2; exit 1; }
AVANT=$(git rev-parse HEAD)
APRES=$(git rev-parse "origin/$BRANCHE")

if [ "$AVANT" = "$APRES" ]; then
  echo "déjà à jour sur $(git rev-parse --short HEAD) — rien à faire."
  systemctl is-active --quiet "$SERVICE" && { echo "service actif."; exit 0; }
  echo "…mais le service est ARRÊTÉ. On le relance."
else
  echo "de   $(git rev-parse --short "$AVANT")"
  echo "vers $(git rev-parse --short "$APRES")"
  echo
  echo "── commits qui arrivent ──"
  git log --oneline --no-decorate "$AVANT..$APRES" | sed 's/^/  /'
  echo
  echo "── fichiers touchés ──"
  git diff --stat "$AVANT" "$APRES" | tail -12 | sed 's/^/  /'
  echo
fi

# La production mérite une confirmation explicite ; la préproduction est là pour
# qu'on y aille sans réfléchir, c'est son rôle.
if [ "$CIBLE" = "prod" ] && [ "${2:-}" != "--sans-confirmation" ]; then
  printf 'Déployer en PRODUCTION ? [oui/NON] '
  read -r REPONSE
  [ "$REPONSE" = "oui" ] || { echo "annulé."; exit 0; }
fi

# ── Mise à jour ────────────────────────────────────────────────────────────
echo "── 1. Code ──"
git reset --hard "origin/$BRANCHE" --quiet || { echo "échec du reset" >&2; exit 1; }
echo "   $(git rev-parse --short HEAD)"

echo "── 2. Dépendances ──"
# npm ci efface et reconstruit node_modules : quelques minutes, et sharp se
# recompile. On ne le fait donc que si le verrou a réellement bougé.
if git diff --name-only "$AVANT" "$APRES" 2>/dev/null | grep -qE '^(package|package-lock)\.json$'; then
  echo "   package-lock.json a changé — npm ci"
  npm ci --omit=dev --no-audit --no-fund 2>&1 | tail -3 | sed 's/^/   /'
else
  echo "   inchangées, rien à réinstaller"
fi

echo "── 3. Redémarrage ──"
sudo systemctl restart "$SERVICE"

# ── La vérification qui décide ─────────────────────────────────────────────
echo "── 4. Le service répond-il ? ──"
OK=non
for i in $(seq 1 90); do
  CODE=$(curl -s -o /dev/null -w '%{http_code}' --max-time 10 "http://127.0.0.1:$PORT/" 2>/dev/null || echo 000)
  API=$(curl -s -o /dev/null -w '%{http_code}' --max-time 10 "http://127.0.0.1:$PORT/api/initiatives" 2>/dev/null || echo 000)
  if [ "$CODE" = "200" ] && [ "$API" = "200" ]; then
    echo "   pages 200, API 200 — après environ $((i*2)) s"
    OK=oui; break
  fi
  systemctl is-active --quiet "$SERVICE" || { echo "   le service s'est arrêté"; break; }
  sleep 2
done

if [ "$OK" = "oui" ]; then
  echo
  echo "═══ $NOM déployée sur $(git rev-parse --short HEAD) ═══"
  exit 0
fi

# ── Retour en arrière ──────────────────────────────────────────────────────
echo
echo "╔══════════════════════════════════════════════════════════════╗"
echo "║  LA NOUVELLE VERSION NE RÉPOND PAS — retour à la précédente  ║"
echo "╚══════════════════════════════════════════════════════════════╝"
echo "── journal de l'échec ──"
sudo journalctl -u "$SERVICE" --since "-3 min" --no-pager | tail -25 | sed 's/^/  /'
echo
echo "── remise de $(git rev-parse --short "$AVANT") ──"
git reset --hard "$AVANT" --quiet
if git diff --name-only "$AVANT" "$APRES" 2>/dev/null | grep -qE '^(package|package-lock)\.json$'; then
  npm ci --omit=dev --no-audit --no-fund 2>&1 | tail -2 | sed 's/^/  /'
fi
sudo systemctl restart "$SERVICE"
for i in $(seq 1 90); do
  [ "$(curl -s -o /dev/null -w '%{http_code}' --max-time 10 "http://127.0.0.1:$PORT/" 2>/dev/null || echo 000)" = "200" ] \
    && { echo "  version précédente rétablie et fonctionnelle."; exit 1; }
  sleep 2
done
echo "  LA VERSION PRÉCÉDENTE NE REPART PAS NON PLUS — intervention manuelle nécessaire."
echo "  journalctl -u $SERVICE -n 100"
exit 1
