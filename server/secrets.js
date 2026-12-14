/* ═══════════════════════════════════════════════════════════════════════════════════════
   server/secrets.js — les secrets de signature ne retombent plus sur une valeur publique

   Chaque secret de signature avait, écrite en clair dans le dépôt, une valeur de repli :

       const AUTH_SECRET = process.env.AUTH_SECRET || "diaspo-actif-2026-secret";

   Faute de variable d'environnement, sessions et QR codes étaient donc signés avec une
   chaîne que n'importe quel lecteur du dépôt pouvait lire — c'est-à-dire forger. Et rien ne
   le signalait : le repli est silencieux par construction.

   Ce repli avait une bonne raison d'être : permettre au développement et aux tests de
   fonctionner sans configuration. Il n'en a jamais eu aucune en production.

   D'où la règle appliquée ici :

     • en production, un secret absent est une ERREUR — le service refuse de démarrer plutôt
       que de signer avec une valeur publique ;
     • ailleurs, le repli est conservé, avec un avertissement une fois par secret.

   Un refus de démarrage est bruyant, et c'est le but : api/index.js le transforme en réponse
   500 explicite sur chaque requête. Mieux vaut une panne qu'on voit qu'une signature qu'on
   croit sûre.
   ═══════════════════════════════════════════════════════════════════════════════════════ */

const enProduction = () => !!process.env.VERCEL || process.env.NODE_ENV === 'production';

const dejaPrevenus = new Set();

/* Rend la variable si elle est définie ; sinon le repli de développement, et seulement hors
   production. `nom` est le nom de la variable d'environnement, repris tel quel dans le
   message d'erreur pour que la correction soit évidente. */
function secretSigne(nom, replDeveloppement) {
  const valeur = process.env[nom];
  if (valeur) return valeur;

  if (enProduction()) {
    throw new Error(
      `${nom} n'est pas définie. En production, ce secret ne peut pas retomber sur la valeur ` +
      `de repli écrite dans le dépôt : sessions et QR codes seraient signés avec une chaîne ` +
      `lisible — donc falsifiable — par quiconque accède au code. Définissez ${nom} dans ` +
      `l'environnement, puis redéployez.`
    );
  }

  if (!dejaPrevenus.has(nom)) {
    dejaPrevenus.add(nom);
    console.warn(`[secrets] ${nom} absente : repli de développement utilisé. Jamais toléré en production.`);
  }
  return replDeveloppement;
}

module.exports = { secretSigne, enProduction };
