/* ===========================================================
   server/stripe-compte-bancaire.js — État du RIB des initiatives (2026-12-17)
   ===========================================================
   Demande : savoir si une initiative a bien donné son RIB, qu'elle le voie elle-même, et qu'elle puisse
   le modifier. Le RIB n'est JAMAIS stocké ni lu en entier chez nous : tout passe par Stripe (comptes
   « Express »). Ce module ne fait que traduire les statuts que Stripe nous envoie déjà
   (stripe_connect_accounts.details_submitted / payouts_enabled) en un état lisible, et résumer le compte
   bancaire tel que Stripe le renvoie (banque + 4 derniers chiffres, jamais l'IBAN).
   =========================================================== */

/* Les quatre états, du moins avancé au plus avancé. `ordre` sert au tri de l'écran administrateur. */
const ETATS_RIB = {
  non_cree: { code: "non_cree", ordre: 1, ok: false, libelle: "Compte non créé", detail: "Aucun compte de réception n'a encore été ouvert." },
  inacheve: { code: "inacheve", ordre: 2, ok: false, libelle: "Formulaire Stripe inachevé", detail: "Le formulaire Stripe n'a pas été terminé : le RIB n'est pas encore donné." },
  verification: { code: "verification", ordre: 3, ok: false, libelle: "En vérification chez Stripe", detail: "Le formulaire est terminé, Stripe vérifie les informations et le compte bancaire." },
  valide: { code: "valide", ordre: 4, ok: true, libelle: "RIB validé, virements actifs", detail: "Stripe a accepté le compte bancaire : les virements sont possibles." },
};

const vrai = (v) => v === true || v === 1 || v === "1" || v === "t" || v === "true";

/* `ligne` = une ligne de stripe_connect_accounts (ou null / undefined si le compte n'existe pas). */
function etatRib(ligne) {
  if (!ligne) return ETATS_RIB.non_cree;
  if (vrai(ligne.payouts_enabled)) return ETATS_RIB.valide;
  if (vrai(ligne.details_submitted)) return ETATS_RIB.verification;
  return ETATS_RIB.inacheve;
}

/* Même règle, écrite en SQL (filtres et compteurs de l'écran administrateur). `a` = alias de la table
   stripe_connect_accounts, LEFT JOINée : a.id NULL ⇒ pas de compte. Compatible SQLite et PostgreSQL. */
const SQL_ETAT_RIB = `CASE WHEN a.id IS NULL THEN 'non_cree'
  WHEN COALESCE(a.payouts_enabled,0)=1 THEN 'valide'
  WHEN COALESCE(a.details_submitted,0)=1 THEN 'verification'
  ELSE 'inacheve' END`;

/* Résumé d'un compte Stripe (objet renvoyé par stripe.accounts.retrieve). Ne retient QUE ce qui est
   affichable sans risque : nom de la banque, 4 derniers chiffres, pays, devise, et les pièces que Stripe
   réclame encore. Stripe ne renvoie de toute façon jamais l'IBAN complet. */
function resumeCompteBancaire(compte) {
  if (!compte || typeof compte !== "object") return null;
  const liste = (compte.external_accounts && Array.isArray(compte.external_accounts.data)) ? compte.external_accounts.data : [];
  const banque = liste.find((x) => x && x.object === "bank_account" && x.default_for_currency) || liste.find((x) => x && x.object === "bank_account") || null;
  const exigences = compte.requirements || {};
  const dues = Array.isArray(exigences.currently_due) ? exigences.currently_due : [];
  return {
    rib_present: !!banque,
    banque: banque ? String(banque.bank_name || "").slice(0, 80) || null : null,
    quatre_derniers: banque ? String(banque.last4 || "").replace(/\D/g, "").slice(-4) || null : null,
    pays: banque ? String(banque.country || "").slice(0, 2).toUpperCase() || null : null,
    devise: banque ? String(banque.currency || "").slice(0, 3).toUpperCase() || null : null,
    pieces_demandees: dues.length,
    raison_blocage: exigences.disabled_reason ? String(exigences.disabled_reason).slice(0, 80) : null,
  };
}

/* Texte lisible des raisons de blocage les plus courantes (sinon le code brut de Stripe n'est pas montré). */
function libelleBlocage(raison) {
  const r = String(raison || "");
  if (!r) return null;
  if (r.startsWith("requirements.past_due")) return "Stripe attend encore des informations ou des pièces de votre part.";
  if (r.startsWith("requirements.pending_verification")) return "Stripe vérifie les informations envoyées.";
  if (r === "under_review") return "Votre compte est en cours d'examen par Stripe.";
  if (r.startsWith("rejected")) return "Stripe a refusé ce compte.";
  return "Les virements sont momentanément suspendus par Stripe.";
}

/* ── Relances (2026-12-20) : l'administrateur peut rappeler à une initiative de terminer son compte Stripe. ──
   Relançables : « formulaire inachevé » (commencé, pas terminé) et « compte non créé » (jamais commencé).
   « En vérification » attend Stripe, « validé » est terminé : aucune relance. La relance de masse ne vise que
   le formulaire inachevé (« ce qu'ils ont commencé »). Une même initiative n'est pas relancée deux fois en moins de 24 h. */
const ETATS_RELANCABLES = ['inacheve', 'non_cree'];
const DELAI_RELANCE_HEURES = 24;
const MAX_RELANCES_PAR_LOT = 300;
function relancable(code) { return ETATS_RELANCABLES.includes(code); }
function messageRelance(code, initiative) {
  const nom = String(initiative || 'votre initiative');
  return code === 'inacheve'
    ? { titre: 'Terminez votre compte de réception', contenu: `Vous avez commencé à connecter le compte bancaire de « ${nom} » chez Stripe, mais il manque encore quelques informations. Terminez-le pour pouvoir recevoir vos paiements et les retirer.` }
    : { titre: 'Connectez votre compte de réception', contenu: `Pour recevoir les paiements de « ${nom} » (billets, ventes, dons), connectez votre compte bancaire chez Stripe. Cela prend quelques minutes.` };
}

module.exports = { ETATS_RIB, etatRib, SQL_ETAT_RIB, resumeCompteBancaire, libelleBlocage, ETATS_RELANCABLES, DELAI_RELANCE_HEURES, MAX_RELANCES_PAR_LOT, relancable, messageRelance };
