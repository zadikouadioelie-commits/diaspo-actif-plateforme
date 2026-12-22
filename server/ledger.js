"use strict";

/* ═════════════════════════════════════════════════
   server/ledger.js — Registre universel des transactions (2026-12-02)

   wallet_ledger enregistre UNE ligne par tentative de paiement (réussie ou échouée), sur TOUS
   les circuits de paiement de la plateforme, avec l'identité de l'acheteur (nom/prénom/e-mail) —
   distinct de wallet_transactions (billetterie + cagnottes uniquement, pilote les commissions
   et les soldes de portefeuille, jamais touché ici). user_id = vendeur/bénéficiaire (comme
   wallet_transactions.beneficiaire_id), jamais l'acheteur ; NULL pour un revenu 100% plateforme
   sans vendeur (crédits Koffi, abonnements/accréditations).
   ═════════════════════════════════════════════════ */

function esc(v) { return String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }

/* Résout nom/prénom/e-mail d'un acheteur connecté quand seul son user_id est en portée. */
async function identiteAcheteur(db, userId) {
  if (!userId) return { nom: null, prenom: null, email: null };
  const u = await db.prepare(`SELECT nom, prenom, email FROM users WHERE id=?`).get(Number(userId));
  return u ? { nom: u.nom, prenom: u.prenom, email: u.email } : { nom: null, prenom: null, email: null };
}

/* Enregistre une tentative de paiement (statut 'valide' ou 'echoue') dans le registre universel.
   N'échoue jamais : une erreur d'écriture du registre ne doit jamais faire échouer le paiement
   lui-même (avalée + loggée, même discipline que le reste du webhook). Renvoie la ligne insérée
   (numero_recu renseigné), ou null si l'insertion a échoué. */
async function enregistrerTransaction(db, opts) {
  try {
    const {
      userId = null, module: moduleAchat, sourceId = null, sourceLabel = null,
      payeurUserId = null, payeurNom = null, payeurEmail = null,
      montantBrut, commission = 0, fraisPrestataire = 0, montantNet,
      devise = 'EUR', statut = 'valide', numeroRecu = null, moyenPaiement = 'stripe',
    } = opts;
    const id = Number((await db.prepare(`
      INSERT INTO wallet_ledger (user_id, module, source_id, source_label, payeur_user_id, payeur_nom, payeur_email, montant_brut, commission, frais_prestataire, montant_net, devise, statut, numero_recu, moyen_paiement)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
    `).run(userId, moduleAchat, sourceId, sourceLabel, payeurUserId, payeurNom, payeurEmail, montantBrut, commission, fraisPrestataire, montantNet, devise, statut, numeroRecu, moyenPaiement)).lastInsertRowid);
    if (!numeroRecu) await db.prepare(`UPDATE wallet_ledger SET numero_recu=? WHERE id=?`).run(`LEDG-${id}`, id);
    return await db.prepare(`SELECT * FROM wallet_ledger WHERE id=?`).get(id);
  } catch (e) { console.error('[ledger] enregistrerTransaction', e.message); return null; }
}

/* Envoie le reçu (texte + lien HTML imprimable) à l'acheteur — uniquement si le paiement est
   confirmé et qu'une adresse e-mail est connue. Jamais appelé pour un échec. N'échoue jamais. */
async function envoyerRecuPaiement(db, ledgerRowId) {
  try {
    const row = await db.prepare(`SELECT * FROM wallet_ledger WHERE id=?`).get(ledgerRowId);
    if (!row || row.statut !== 'valide' || !row.payeur_email) return;
    const { sendEmail } = require('./mailer');
    const lienRecu = `${process.env.PUBLIC_ORIGIN || 'https://diaspo-actif-plateforme.vercel.app'}/api/ledger/${row.id}/recu`;
    const date = new Date(row.created_at).toLocaleDateString('fr-FR');
    const prenom = (row.payeur_nom || '').split(' ')[0] || '';
    const corps = `Bonjour ${prenom},\n\nVotre paiement pour « ${row.source_label || 'votre achat'} » a bien été enregistré : ${row.montant_brut} ${row.devise}.\nDate : ${date}.\nNuméro de reçu : ${row.numero_recu}.\n\nMerci !`;
    await sendEmail({
      to: row.payeur_email,
      subject: `Reçu de paiement — ${row.source_label || "Diaspo'Actif"}`,
      html: `<div style="white-space:pre-line;">${corps.replace(/</g, '&lt;')}</div><p style="margin-top:16px;"><a href="${lienRecu}">📄 Télécharger le reçu (PDF)</a></p>`,
    });
  } catch (e) { console.error('[ledger] envoyerRecuPaiement', e.message); }
}

module.exports = { identiteAcheteur, enregistrerTransaction, envoyerRecuPaiement };

module.exports.register = function register(deps) {
  const { route, db, sendJSON, getCurrentUser } = deps;

  /* Reçu individuel téléchargeable, registre universel — même pattern que
     GET /api/adhesion-paiements/:id/recu (page imprimable, window.print() automatique, pas de
     librairie PDF serveur). Accessible par l'acheteur (compte lié) ou le vendeur — jamais un tiers,
     un reçu contient des informations personnelles et un montant payé. */
  route("GET", "/api/ledger/:id/recu", async (req, res, params) => {
    const user = await getCurrentUser(req);
    if (!user) return sendJSON(res, 401, { error: "Connexion requise." });
    const row = await db.prepare(`SELECT * FROM wallet_ledger WHERE id=?`).get(params.id);
    if (!row) return sendJSON(res, 404, { error: "Reçu introuvable." });
    const estAcheteur = row.payeur_user_id && Number(row.payeur_user_id) === Number(user.id);
    const estVendeur = row.user_id && Number(row.user_id) === Number(user.id);
    /* L'administrateur peut ouvrir le reçu de n'importe quelle transaction depuis l'onglet « Ventes & Transactions » (2026-12-20). */
    const estAdmin = user.role === 'administrateur';
    if (!estAcheteur && !estVendeur && !estAdmin) return sendJSON(res, 403, { error: "Ce reçu ne vous appartient pas." });
    if (row.statut !== 'valide') return sendJSON(res, 404, { error: "Aucun reçu disponible pour ce paiement (non confirmé)." });

    const datePaiement = new Date(row.created_at).toLocaleDateString('fr-FR');
    const html = `<!DOCTYPE html><html><head><meta charset="UTF-8"><title>Reçu ${esc(row.numero_recu || row.id)}</title>
      <style>
        @page { size: A4; margin: 20mm; }
        body{font-family:Arial,sans-serif;color:#111;font-size:13px;max-width:600px;margin:0 auto;}
        h1{font-size:20px;margin:0 0 4px;color:#1B3A6B;} .sub{color:#666;margin:0 0 24px;font-size:12px;}
        .ligne{display:flex;justify-content:space-between;padding:8px 0;border-bottom:1px solid #e5e7eb;}
        .label{color:#666;} .montant{font-size:22px;font-weight:800;color:#1B3A6B;text-align:right;margin:20px 0;}
        .footer{margin-top:30px;color:#94a3b8;font-size:11px;text-align:center;}
        .disclaimer{margin-top:14px;color:#94a3b8;font-size:10.5px;text-align:center;line-height:1.5;}
      </style></head><body>
      <h1>Reçu de paiement</h1>
      <p class="sub">${esc(row.source_label || "Diaspo'Actif")}</p>
      <div class="ligne"><span class="label">Acheteur</span><span>${esc(row.payeur_nom || '—')}</span></div>
      <div class="ligne"><span class="label">Type d'achat</span><span>${esc(row.module)}</span></div>
      <div class="ligne"><span class="label">Numéro de reçu</span><span>${esc(row.numero_recu || row.id)}</span></div>
      <div class="ligne"><span class="label">Date de paiement</span><span>${datePaiement}</span></div>
      <div class="montant">${row.montant_brut} ${esc(row.devise || 'EUR')}</div>
      <div class="footer">Reçu généré automatiquement le ${new Date().toLocaleDateString('fr-FR')} — Diaspo'Actif</div>
      <p class="disclaimer">Ce document est un justificatif de paiement, pas un reçu fiscal officiel.</p>
      <script>window.onload = () => window.print();</script>
      </body></html>`;
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(html);
  });
};
