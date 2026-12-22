"use strict";

/* ═════════════════════════════════════════════════
   server/centre-financier-admin.js — Centre Financier du compte administrateur (2026-12-20)

   Deux lectures, toutes deux construites sur le registre universel `wallet_ledger` (server/ledger.js),
   qui reçoit TOUS les paiements de la plateforme (billetterie, boutique, cagnottes, adhésions,
   formations, inscriptions, accréditations…) — jamais sur l'ancienne table `transactions`, qui ne
   voyait que quatre circuits et laissait l'observatoire à zéro :

   - observatoireEco(db, periode)   → chiffres de l'« Observatoire Économique Global » ;
   - centreFinancier(db, opts)      → commissions de la plateforme par module et par mois, remboursements,
                                      retraits de commission (la route de retrait elle-même reste
                                      POST /api/admin/wallet/withdraw, inchangée).

   Données agrégées uniquement : aucun nom, aucun e-mail d'acheteur n'est renvoyé.
   ═════════════════════════════════════════════════ */

const MODULES = {
  billetterie:           ['🎟️', 'Billetterie'],
  boutique:              ['🛍️', 'Boutique'],
  cagnotte:              ['💝', 'Cagnottes'],
  adhesion:              ['🪪', 'Adhésions'],
  formation_inscription: ['🎓', 'Formations'],
  inscription:           ['📝', 'Inscriptions'],
  accreditation:         ['✅', 'Accréditations'],
  abonnement:            ['⭐', 'Abonnements'],
  koffi:                 ['🤖', 'Crédits Koffi'],
};

function libelleModule(m) {
  const e = MODULES[m];
  return e ? { emoji: e[0], nom: e[1] } : { emoji: '💶', nom: String(m || 'Autre') };
}

const arrondi = (v) => Math.round((Number(v) || 0) * 100) / 100;

/* Condition SQL (sur wallet_ledger.created_at) pour la période de l'observatoire. */
function conditionPeriode(periode, col = 'created_at') {
  switch (periode) {
    case 'year':  return ` AND strftime('%Y',${col})=strftime('%Y','now')`;
    case 'month': return ` AND strftime('%Y-%m',${col})=strftime('%Y-%m','now')`;
    case 'day':   return ` AND ${col} >= date('now')`;
    default:      return '';
  }
}

async function observatoireEco(db, periode) {
  const per = ['all', 'year', 'month', 'day'].includes(periode) ? periode : 'all';
  const cond = conditionPeriode(per);

  const tot = (await db.prepare(`SELECT COUNT(*) AS n, COALESCE(SUM(montant_brut),0) AS v, COALESCE(SUM(commission),0) AS c
    FROM wallet_ledger WHERE statut='valide'${cond}`).get()) || {};
  // « Ventes » = paiements encaissés par un vendeur tiers ; « Achats » = tous les paiements reçus par la plateforme.
  const ven = (await db.prepare(`SELECT COUNT(*) AS n FROM wallet_ledger WHERE statut='valide' AND user_id IS NOT NULL${cond}`).get()) || {};
  // Revenus directs de la plateforme : paiements sans vendeur tiers (abonnements Premium, crédits Koffi…) — 100 % pour Diaspo'Actif, donc sans « commission ».
  const dir = (await db.prepare(`SELECT COALESCE(SUM(montant_brut),0) AS v FROM wallet_ledger WHERE statut='valide' AND user_id IS NULL${cond}`).get()) || {};

  const totalTx = Number(tot.n) || 0;
  const totalVal = arrondi(tot.v);
  const compter = async (c) => Number((await db.prepare(`SELECT COUNT(*) AS n FROM wallet_ledger WHERE statut='valide'${c}`).get())?.n) || 0;
  const txJour = await compter(` AND created_at >= date('now')`);
  const txMois = await compter(` AND created_at >= datetime('now','-30 days')`);
  const txAn   = await compter(` AND created_at >= datetime('now','-365 days')`);

  // Catégories = modules de paiement, avec l'évolution des 30 derniers jours contre les 30 précédents.
  const lignes = await db.prepare(`SELECT module, COUNT(*) AS ventes, COALESCE(SUM(montant_brut),0) AS ca
    FROM wallet_ledger WHERE statut='valide'${cond} GROUP BY module ORDER BY ca DESC`).all();
  const recents = await db.prepare(`SELECT module, COALESCE(SUM(montant_brut),0) AS v FROM wallet_ledger
    WHERE statut='valide' AND created_at >= datetime('now','-30 days') GROUP BY module`).all();
  const precedents = await db.prepare(`SELECT module, COALESCE(SUM(montant_brut),0) AS v FROM wallet_ledger
    WHERE statut='valide' AND created_at >= datetime('now','-60 days') AND created_at < datetime('now','-30 days') GROUP BY module`).all();
  const mapR = Object.fromEntries(recents.map(r => [r.module, Number(r.v) || 0]));
  const mapP = Object.fromEntries(precedents.map(r => [r.module, Number(r.v) || 0]));
  const categories = lignes.map(l => {
    const lib = libelleModule(l.module);
    const r = mapR[l.module] || 0, p = mapP[l.module] || 0;
    return { module: l.module, emoji: lib.emoji, nom: lib.nom, ventes: Number(l.ventes) || 0, ca: arrondi(l.ca),
             evol_pct: p > 0 ? Math.round(((r - p) / p) * 100) : 0 };
  });

  return {
    global: { totalVal, totalTx, nbAchats: totalTx, nbVentes: Number(ven.n) || 0,
              valMoy: totalTx > 0 ? arrondi(totalVal / totalTx) : 0,
              commissions: arrondi(tot.c), revenusDirects: arrondi(dir.v), gainTotal: arrondi((Number(tot.c) || 0) + (Number(dir.v) || 0)),
              txJour, txMois, txAn, periode: per },
    // Pas de donnée réelle de répartition par diaspora, secteur ou pays dans le registre : « aucune donnée ».
    diasporas: [], categories, secteurs: [], flux_pays: [],
    indices: { igcv: 0, idc: 0, ied: 0, icd: 0, ipe: 0 }, top_pays: [],
    ai_insights: { croissance: [], recherches: [], marches: [], tendances: [], opportunites: [] },
  };
}

/* annee/mois facultatifs (chaînes ou nombres) ; sans filtre : depuis la création. */
async function centreFinancier(db, opts = {}) {
  const annee = opts.annee ? String(parseInt(opts.annee, 10)) : null;
  const mois = opts.mois ? String(parseInt(opts.mois, 10)).padStart(2, '0') : null;
  let cond = '';
  const prm = [];
  if (annee && /^\d{4}$/.test(annee)) { cond += ` AND strftime('%Y',created_at)=?`; prm.push(annee); }
  if (mois && /^\d{2}$/.test(mois))   { cond += ` AND strftime('%m',created_at)=?`; prm.push(mois); }

  const t = (await db.prepare(`SELECT COUNT(*) AS n, COALESCE(SUM(montant_brut),0) AS brut,
      COALESCE(SUM(commission),0) AS commission, COALESCE(SUM(montant_net),0) AS net
    FROM wallet_ledger WHERE statut='valide'${cond}`).get(...prm)) || {};
  const r = (await db.prepare(`SELECT COUNT(*) AS n, COALESCE(SUM(montant_brut),0) AS brut, COALESCE(SUM(commission),0) AS commission
    FROM wallet_ledger WHERE statut='rembourse'${cond}`).get(...prm)) || {};
  const ech = (await db.prepare(`SELECT COUNT(*) AS n FROM wallet_ledger WHERE statut='echoue'${cond}`).get(...prm)) || {};
  const dir = (await db.prepare(`SELECT COUNT(*) AS n, COALESCE(SUM(montant_brut),0) AS v FROM wallet_ledger WHERE statut='valide' AND user_id IS NULL${cond}`).get(...prm)) || {};

  const parModule = (await db.prepare(`SELECT module, COUNT(*) AS nb, COALESCE(SUM(montant_brut),0) AS brut,
      COALESCE(SUM(commission),0) AS commission, COALESCE(SUM(montant_net),0) AS net,
      COALESCE(SUM(CASE WHEN user_id IS NULL THEN montant_brut ELSE 0 END),0) AS direct
    FROM wallet_ledger WHERE statut='valide'${cond} GROUP BY module ORDER BY commission DESC, brut DESC`).all(...prm))
    .map(m => ({ module: m.module, ...libelleModule(m.module), nb: Number(m.nb) || 0, brut: arrondi(m.brut),
                 commission: arrondi(m.commission), net: arrondi(m.net), direct: arrondi(m.direct) }));

  // 12 derniers mois glissants (indépendant du filtre de période).
  const parMois = (await db.prepare(`SELECT strftime('%Y-%m',created_at) AS mois, COUNT(*) AS nb,
      COALESCE(SUM(montant_brut),0) AS brut, COALESCE(SUM(commission),0) AS commission
    FROM wallet_ledger WHERE statut='valide' AND created_at >= datetime('now','-12 months')
    GROUP BY strftime('%Y-%m',created_at) ORDER BY mois DESC`).all())
    .map(m => ({ mois: m.mois, nb: Number(m.nb) || 0, brut: arrondi(m.brut), commission: arrondi(m.commission) }));

  return {
    filtre: { annee, mois },
    totaux: { nb: Number(t.n) || 0, brut: arrondi(t.brut), commission: arrondi(t.commission), net: arrondi(t.net) },
    directs: { nb: Number(dir.n) || 0, montant: arrondi(dir.v) },
    gain_total: arrondi((Number(t.commission) || 0) + (Number(dir.v) || 0)),
    rembourses: { nb: Number(r.n) || 0, brut: arrondi(r.brut), commission: arrondi(r.commission) },
    echecs: Number(ech.n) || 0,
    par_module: parModule,
    par_mois: parMois,
  };
}

/* Rattrapage (2026-12-20) : avant ce jour, les paiements de formation entraient au registre SANS commission
   (formation_inscription : commission omise) ou n'y entraient pas du tout en direct (formation_commande).
   Cette fonction recalcule la commission des lignes concernées, à partir du taux réel de chaque formateur
   (ou de la commande, qui l'a mémorisé). Elle ne touche NI aux soldes des vendeurs, NI au portefeuille de
   la plateforme, NI aux retraits : seulement les colonnes commission / montant_net du registre.
   Sans { appliquer: true } elle ne fait qu'un aperçu (nombre de lignes et commission à ajouter). */
async function rattraperCommissionsFormations(db, opts = {}) {
  const FF = require('./formation-finances');
  const lignes = await db.prepare(`SELECT w.id, w.module, w.source_id, w.montant_brut, w.user_id
      FROM wallet_ledger w
      WHERE w.statut='valide' AND w.module IN ('formation_inscription','formation_commande')
        AND w.user_id IS NOT NULL AND COALESCE(w.commission,0) = 0 AND COALESCE(w.montant_brut,0) > 0`).all();
  let nb = 0, total = 0;
  const modifs = [];
  for (const l of lignes) {
    let commission = 0;
    if (l.module === 'formation_commande' && l.source_id) {
      const c = await db.prepare('SELECT commission FROM formation_commandes WHERE id=?').get(l.source_id);
      commission = Number(c && c.commission) || 0;
    }
    if (!commission) {
      // Taux réel du formateur (4 % par défaut) — même règle que la vente d'origine.
      const pct = await FF.commissionPour(db, l.user_id);
      commission = FF.partager(Number(l.montant_brut), pct).commission;
    }
    commission = arrondi(commission);
    if (!(commission > 0)) continue;
    modifs.push({ id: l.id, commission, net: arrondi(Number(l.montant_brut) - commission) });
    nb++; total += commission;
  }
  if (opts.appliquer) {
    for (const m of modifs) await db.prepare('UPDATE wallet_ledger SET commission=?, montant_net=? WHERE id=?').run(m.commission, m.net, m.id);
  }
  return { appliquer: !!opts.appliquer, lignes: nb, commission_ajoutee: arrondi(total) };
}

module.exports = { observatoireEco, centreFinancier, libelleModule, conditionPeriode, rattraperCommissionsFormations };
