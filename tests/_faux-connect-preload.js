/* Faux Stripe pour les tests Stripe Connect : reprend tests/_faux-stripe-preload.js et y ajoute
   - accounts.create     → renvoie un compte « acct_faux_N » et journalise (params + options) dans FAUX_CONNECT_LOG ;
   - accounts.retrieve   → renvoie le compte créé (avec un compte bancaire factice) ;
   - accounts.createLoginLink → renvoie un lien vers l'espace Express et journalise l'appel ;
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
    if (!comptes[id]) return { id };
    /* Compte bancaire factice, avec des champs qu'un résumé ne doit JAMAIS laisser passer (routing_number, fingerprint). */
    return { ...comptes[id],
      external_accounts: { data: [{ object: 'bank_account', bank_name: 'Banque Test', last4: '4242', country: 'FR', currency: 'eur', default_for_currency: true, routing_number: '30002', fingerprint: 'fp_secret_ne_pas_afficher' }] },
      requirements: { currently_due: ['individual.verification.document'], disabled_reason: null } };
  },
  /* Lien vers l'espace Express (modification du compte bancaire) — journalisé : c'est la seule trace côté test. */
  async createLoginLink(id) {
    journaliser({ appel: 'accounts.createLoginLink', id });
    return { url: 'https://connect.stripe.test/express/' + id };
  },
};
stripe.accountLinks = {
  async create(params, options) {
    journaliser({ appel: 'accountLinks.create', params, options });
    return { url: 'https://connect.stripe.test/setup/' + params.account, expires_at: Math.floor(Date.now() / 1000) + 300 };
  },
};
