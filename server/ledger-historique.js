"use strict";

/* ═════════════════════════════════════════════════
   server/ledger-historique.js — Reprise de l'HISTORIQUE des paiements dans le registre universel
   (wallet_ledger, voir server/ledger.js), 2026-12-06.

   Pourquoi : wallet_ledger n'est alimenté qu'à partir du déploiement du registre. Sans cette
   reprise, l'onglet Finances de l'administrateur n'affiche AUCUN des paiements antérieurs (boutique,
   billets, inscriptions, adhésions, formations, abonnements Premium, crédits Koffi) alors qu'ils
   existent bien dans leurs tables d'origine.

   Règles :
   - Idempotent : relançable sans doublon (clé = numero_recu 'HIST-…' ou couple module + source_id).
   - Jamais de doublon avec les lignes « vivantes » : on ne reprend que ce qui est ANTÉRIEUR à la
     première ligne vivante du registre (coupure), et on ignore tout couple module + source_id déjà présent.
   - On ne reprend que les paiements ABOUTIS ou ÉCHOUÉS/REMBOURSÉS : un panier « en_attente » n'est pas une
     transaction (le registre vivant n'en écrit pas non plus).
   - Aucune table d'origine n'est modifiée ni lue en écriture ; wallet_transactions (commissions/soldes) n'est pas touché.
   - Un échec de reprise ne doit jamais empêcher le serveur de démarrer : tout est attrapé et journalisé.
   ═════════════════════════════════════════════════ */

const CLE_MARQUEUR = 'ledger_historique_importe';

/* true si la colonne existe (le même code tourne sur SQLite local et PostgreSQL de production). */
async function colonneExiste(db, table, colonne) {
  try { await db.prepare(`SELECT ${colonne} FROM ${table} LIMIT 1`).get(); return true; }
  catch (_) { return false; }
}

/* Nom affiché d'un utilisateur : « Prénom Nom », NULL si vide. */
const NOM_USER = (alias) => `NULLIF(TRIM(COALESCE(${alias}.prenom,'') || ' ' || COALESCE(${alias}.nom,'')), '')`;

const COLONNES = `user_id, module, source_id, source_label, payeur_user_id, payeur_nom, payeur_email,
  montant_brut, commission, frais_prestataire, montant_net, devise, statut, numero_recu, created_at`;

async function executer(db, sql, params) {
  const r = await db.prepare(sql).run(...params);
  return Number(r?.changes ?? r?.rowCount ?? 0);
}

/* Reprend l'historique. Renvoie { deja: true } si déjà fait, sinon { importes: { source: n, … } }. */
async function rattraperHistorique(db, { force = false } = {}) {
  try {
    if (!force) {
      const dejaFait = await db.prepare(`SELECT valeur FROM parametres_plateforme WHERE cle=?`).get(CLE_MARQUEUR);
      if (dejaFait) return { deja: true, le: dejaFait.valeur };
    }

    /* Coupure : tout ce qui est >= à la première ligne vivante a déjà été écrit par le registre vivant. */
    const coupure = (await db.prepare(
      `SELECT MIN(created_at) AS m FROM wallet_ledger WHERE numero_recu IS NULL OR numero_recu NOT LIKE 'HIST-%'`
    ).get())?.m || null;
    const avant = (expr) => coupure ? ` AND ${expr} < ?` : '';
    const pCoupure = coupure ? [coupure] : [];

    const importes = {};

    /* 1. « transactions » : boutique, billets d'événement, inscriptions payantes (+ lignes manuelles de type abonnement).
          Aucun identifiant de source exploitable (l'id n'est pas celui du billet/de la commande) → source_id NULL,
          dédoublonnage par numero_recu 'HIST-T-<id>'. Le vendeur n'est pas connu pour ces lignes. */
    const aDescription = await colonneExiste(db, 'transactions', 'description');
    const libelleT = aDescription ? `COALESCE(t.description, t.notes)` : `t.notes`;
    importes.transactions = await executer(db, `
      INSERT INTO wallet_ledger (${COLONNES})
      SELECT CAST(NULL AS INTEGER),
             CASE t.type WHEN 'commande_boutique' THEN 'boutique' WHEN 'billet_evenement' THEN 'billetterie'
                         WHEN 'inscription_evenement' THEN 'inscription' ELSE COALESCE(t.type,'autre') END,
             CAST(NULL AS INTEGER), ${libelleT}, t.user_id, ${NOM_USER('u')}, u.email,
             t.montant, 0, 0, t.montant, 'EUR',
             CASE t.statut WHEN 'reussi' THEN 'valide' WHEN 'rembourse' THEN 'rembourse' ELSE 'echoue' END,
             'HIST-T-' || t.id, COALESCE(t.date_transaction, datetime('now'))
      FROM transactions t LEFT JOIN users u ON u.id = t.user_id
      WHERE t.statut IN ('reussi','echoue','rembourse')
        AND NOT EXISTS (SELECT 1 FROM wallet_ledger w WHERE w.numero_recu = 'HIST-T-' || t.id)
        ${avant('COALESCE(t.date_transaction, datetime(\'now\'))')}
    `, pCoupure);

    /* 2. Cotisations / adhésions : acheteur = fiche du membre ; vendeur = propriétaire de l'initiative. */
    importes.adhesion = await executer(db, `
      INSERT INTO wallet_ledger (${COLONNES})
      SELECT i.owner_user_id, 'adhesion', ap.id,
             COALESCE(f.nom, 'Adhésion') || COALESCE(' — ' || i.nom, ''),
             am.linked_user_id, NULLIF(TRIM(COALESCE(am.prenom,'') || ' ' || COALESCE(am.nom,'')), ''), am.email,
             ap.montant, 0, 0, ap.montant, COALESCE(ap.devise,'EUR'),
             CASE ap.statut WHEN 'paye' THEN 'valide' WHEN 'rembourse' THEN 'rembourse' ELSE 'echoue' END,
             COALESCE(ap.numero_recu, 'HIST-A-' || ap.id), COALESCE(ap.date_paiement, ap.created_at)
      FROM adhesion_paiements ap
      LEFT JOIN adhesion_membres am ON am.id = ap.membre_id
      LEFT JOIN adhesion_formules f ON f.id = ap.formule_id
      LEFT JOIN initiatives i ON i.id = COALESCE(ap.initiative_id, am.initiative_id)
      WHERE ap.statut IN ('paye','echoue','rembourse')
        AND NOT EXISTS (SELECT 1 FROM wallet_ledger w WHERE w.module='adhesion' AND w.source_id = ap.id)
        ${avant('COALESCE(ap.date_paiement, ap.created_at)')}
    `, pCoupure);

    /* 3. Achats de formation : vendeur = propriétaire de la formation ; commission/net si déjà calculés. */
    const aCommission = await colonneExiste(db, 'formation_commandes', 'commission');
    const aNet = await colonneExiste(db, 'formation_commandes', 'net_formateur');
    importes.formation_commande = await executer(db, `
      INSERT INTO wallet_ledger (${COLONNES})
      SELECT f.owner_user_id, 'formation_commande', fc.id, f.titre,
             fc.user_id, ${NOM_USER('u')}, u.email,
             COALESCE(fc.montant,0), ${aCommission ? 'COALESCE(fc.commission,0)' : '0'}, 0,
             ${aNet ? 'COALESCE(fc.net_formateur, fc.montant, 0)' : 'COALESCE(fc.montant,0)'}, COALESCE(fc.devise,'EUR'),
             CASE fc.statut WHEN 'payee' THEN 'valide' ELSE 'echoue' END,
             'HIST-F-' || fc.id, COALESCE(fc.paye_le, fc.created_at)
      FROM formation_commandes fc
      LEFT JOIN formations f ON f.id = fc.formation_id
      LEFT JOIN users u ON u.id = fc.user_id
      WHERE fc.statut IN ('payee','expiree')
        AND NOT EXISTS (SELECT 1 FROM wallet_ledger w WHERE w.module='formation_commande' AND w.source_id = fc.id)
        ${avant('COALESCE(fc.paye_le, fc.created_at)')}
    `, pCoupure);

    /* 4. Abonnements / accréditations Premium : revenu 100 % plateforme (vendeur NULL). */
    importes.accreditation = await executer(db, `
      INSERT INTO wallet_ledger (${COLONNES})
      SELECT CAST(NULL AS INTEGER), 'accreditation', acp.id, COALESCE(d.label, 'Abonnement Premium'),
             acp.user_id, ${NOM_USER('u')}, u.email,
             acp.montant, 0, 0, acp.montant, COALESCE(acp.devise,'EUR'),
             CASE acp.statut WHEN 'paye' THEN 'valide' ELSE 'echoue' END,
             'HIST-P-' || acp.id, COALESCE(acp.updated_at, acp.created_at)
      FROM accred_paiements acp
      LEFT JOIN accred_definitions d ON d.id = acp.accred_id
      LEFT JOIN users u ON u.id = acp.user_id
      WHERE acp.statut IN ('paye','echoue')
        AND NOT EXISTS (SELECT 1 FROM wallet_ledger w WHERE w.module='accreditation' AND w.source_id = acp.id)
        ${avant('COALESCE(acp.updated_at, acp.created_at)')}
    `, pCoupure);

    /* 5. Crédits Koffi : revenu 100 % plateforme (vendeur NULL). */
    importes.kofi = await executer(db, `
      INSERT INTO wallet_ledger (${COLONNES})
      SELECT CAST(NULL AS INTEGER), 'kofi', kc.id, 'Koffi — forfait de questions',
             kc.user_id, ${NOM_USER('u')}, u.email,
             kc.montant, 0, 0, kc.montant, 'EUR',
             CASE kc.statut WHEN 'payee' THEN 'valide' ELSE 'echoue' END,
             'HIST-K-' || kc.id, COALESCE(kc.paye_le, kc.created_at)
      FROM kofi_commandes kc
      LEFT JOIN users u ON u.id = kc.user_id
      WHERE kc.statut IN ('payee','expiree')
        AND NOT EXISTS (SELECT 1 FROM wallet_ledger w WHERE w.module='kofi' AND w.source_id = kc.id)
        ${avant('COALESCE(kc.paye_le, kc.created_at)')}
    `, pCoupure);

    const maintenant = new Date().toISOString();
    const existe = await db.prepare(`SELECT cle FROM parametres_plateforme WHERE cle=?`).get(CLE_MARQUEUR);
    if (existe) await db.prepare(`UPDATE parametres_plateforme SET valeur=? WHERE cle=?`).run(maintenant, CLE_MARQUEUR);
    else await db.prepare(`INSERT INTO parametres_plateforme (cle, valeur, type, description) VALUES (?,?,?,?)`)
      .run(CLE_MARQUEUR, maintenant, 'texte', "Reprise de l'historique des paiements dans le registre universel (wallet_ledger) — faite une seule fois.");

    const total = Object.values(importes).reduce((a, n) => a + n, 0);
    console.log(`[ledger-historique] ${total} ligne(s) reprise(s) :`, JSON.stringify(importes));
    return { deja: false, importes, total };
  } catch (e) {
    console.error('[ledger-historique] échec de la reprise (le serveur continue) :', e.message);
    return { erreur: e.message };
  }
}

module.exports = { rattraperHistorique, CLE_MARQUEUR };
