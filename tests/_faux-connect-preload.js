/* Faux Stripe pour les tests Stripe Connect : reprend tests/_faux-stripe-preload.js et y ajoute
   - accounts.create     → renvoie un compte « acct_faux_N » et journalise (params + options) dans FAUX_CONNECT_LOG ;
   - accounts.retrieve   → renvoie le compte créé ;
   - accountLinks.create → renvoie une URL d'onboarding hébergé et journalise l'appel.
   Le journal est le SEUL moyen pour un test de vérifier ce qui a été envoyé à Stripe : le serveur
   est un autre processus (voir tests/_formation-harness.js).
   Aucune requête réseau. (Fichier sans suffixe .test.js : le lanceur de tests ne l'exécute pas lui-même.) */
const path = require('node:path');
const fs = require('node:fs');

require('./_faux-stripe-preload');
const chemin = path.join(__dirname, '..', 'server', 'stripe-client.js');
const stripe = require.cache[chemin].exports.stripe;

let compteur = 0;
const comptes = {};
const journaliser = (ligne) => {
  if (!process.env.FAUX_CONNECT_LOG) return;
  try { fs.appendFileSync(process.env.FAUX_CONNECT_LOG, JSON.stringify(ligne) + '\n'); } catch (e) { /* sans importance */ }
};

stripe.accounts = {
  async create(params, options) {
    const id = 'acct_faux_' + (++compteur);
    journaliser({ appel: 'accounts.create', id, params, options });
    comptes[id] = { id, ...params, charges_enabled: false, payouts_enabled: false, details_submitted: false };
    return comptes[id];
  },
  async retrieve(id, params, options) {
    journaliser({ appel: 'accounts.retrieve', id, options });
    return comptes[id] || { id };
  },
};
stripe.accountLinks = {
  async create(params, options) {
    journaliser({ appel: 'accountLinks.create', params, options });
    return { url: 'https://connect.stripe.test/setup/' + params.account, expires_at: Math.floor(Date.now() / 1000) + 300 };
  },
};
