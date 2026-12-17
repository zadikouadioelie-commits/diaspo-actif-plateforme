# ═══════════════════════════════════════════════════════════════════════════
# Diaspo'Actif — image du serveur
#
# Aucune étape de build : le dépôt n'a ni bundler ni transpilation. On installe
# les dépendances, on copie les sources, on démarre. C'est tout.
#
# Node 24 : imposé par "engines" dans package.json (node:sqlite y est natif).
# ═══════════════════════════════════════════════════════════════════════════
FROM node:24-bookworm-slim

# curl sert au healthcheck ; les sauvegardes utilisent pg_dump / psql quand on
# restaure depuis le conteneur du site plutôt que depuis celui de la base.
RUN apt-get update \
 && apt-get install -y --no-install-recommends curl postgresql-client \
 && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Les dépendances d'abord : cette couche n'est reconstruite que si elles changent.
COPY package.json package-lock.json ./
RUN npm ci --omit=dev

COPY . .

ENV NODE_ENV=production
ENV PORT=3000
EXPOSE 3000

# Sonde de VIE : la page d'accueil. Surtout pas /api/backup-status — cet endpoint renvoie 503
# quand la sauvegarde est en retard, ce qui est le cas NORMAL d'un environnement fraîchement
# restauré : le conteneur resterait « unhealthy » pour toujours alors que le site répond.
HEALTHCHECK --interval=15s --timeout=5s --start-period=40s --retries=5 \
  CMD curl -fsS "http://localhost:${PORT}/" > /dev/null || exit 1

CMD ["node", "server/index.js"]
