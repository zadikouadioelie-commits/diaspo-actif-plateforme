"use strict";

/* ═════════════════════════════════════════════════
   server/moyens-paiement-admin.js — « Comptes de réception » de l'administrateur, par moyen de paiement (2026-12-20)

   Trois onglets séparés : Stripe (RIB / compte bancaire), PayPal, Paiement mobile. Pour chacun :
   - où en est chaque initiative (pas commencé / commencé sans terminer / en vérification / actif) ;
   - si le moyen de paiement est OUVERT sur la plateforme (clé Stripe présente, programme Partenaire PayPal configuré,
     intégration mobile branchée) — inutile de relancer vers un service qui ne marche pas encore ;
   - la relance : individuelle, ou en masse pour ceux qui ont commencé sans terminer. E-mail + notification dans
     l'application + trace au journal, et jamais deux relances en moins de 24 h pour la même initiative et le même moyen.

   Aucune coordonnée bancaire, aucun numéro de téléphone ni identifiant de compte n'est lu ou renvoyé ici : seulement des états.
   ═════════════════════════════════════════════════ */

const CB = require('./stripe-compte-bancaire');

const DELAI_RELANCE_HEURES = CB.DELAI_RELANCE_HEURES;   // 24
const MAX_PAR_LOT = CB.MAX_RELANCES_PAR_LOT;            // 300
const ETATS_RELANCABLES = CB.ETATS_RELANCABLES;         // inacheve, non_cree

const LIBELLES_GENERIQUES = {
  non_cree: { libelle: 'Pas commencé', detail: "L'initiative n'a pas encore commencé la connexion." },
  inacheve: { libelle: 'Commencé, pas terminé', detail: "L'initiative a commencé mais n'a pas terminé la connexion." },
  verification: { libelle: 'En vérification', detail: 'Le dossier est complet, le prestataire le vérifie.' },
  valide: { libelle: 'Actif', detail: 'Le moyen de paiement est opérationnel.' },
};

const MOYENS = {
  stripe: {
    code: 'stripe', libelle: 'Stripe (compte bancaire / RIB)', court: 'Stripe', icone: '💳',
    join: 'LEFT JOIN stripe_connect_accounts a ON a.initiative_id=i.id',
    etatSql: CB.SQL_ETAT_RIB,
    majSql: 'a.updated_at',
    typeSql: 'a.business_type',
    action: 'relance',
    etats: CB.ETATS_RIB,
  },
  paypal: {
    code: 'paypal', libelle: 'PayPal', court: 'PayPal', icone: '🅿️',
    join: 'LEFT JOIN paypal_connect_accounts a ON a.initiative_id=i.id',
    etatSql: `CASE WHEN a.id IS NULL THEN 'non_cree'
      WHEN a.statut='active' AND COALESCE(a.payments_receivable,0)=1 THEN 'valide'
      ELSE 'inacheve' END`,
    majSql: 'a.updated_at',
    typeSql: 'NULL',
    action: 'relance_paypal',
    etats: {
      non_cree: { libelle: 'Pas commencé', detail: "L'initiative n'a pas encore connecté son compte PayPal." },
      inacheve: { libelle: 'Commencé, pas terminé', detail: "PayPal n'est pas encore prêt à recevoir des paiements (e-mail ou dossier PayPal à finir)." },
      verification: LIBELLES_GENERIQUES.verification,
      valide: { libelle: 'PayPal actif', detail: 'PayPal peut recevoir des paiements pour cette initiative.' },
    },
  },
  mobile: {
    code: 'mobile', libelle: 'Paiement mobile (Mobile Money)', court: 'Paiement mobile', icone: '📱',
    join: 'LEFT JOIN mobile_money_comptes a ON a.initiative_id=i.id',
    etatSql: `CASE WHEN a.id IS NULL THEN 'non_cree' WHEN a.statut='active' THEN 'valide' ELSE 'inacheve' END`,
    majSql: 'a.updated_at',
    typeSql: 'a.operateur',
    action: 'relance_mobile',
    etats: {
      non_cree: { libelle: 'Pas commencé', detail: "L'initiative n'a pas encore enregistré de compte de paiement mobile." },
      inacheve: { libelle: 'Commencé, pas terminé', detail: 'Le compte de paiement mobile est enregistré mais pas encore validé.' },
      verification: LIBELLES_GENERIQUES.verification,
      valide: { libelle: 'Paiement mobile actif', detail: 'Le paiement mobile est opérationnel pour cette initiative.' },
    },
  },
};

function moyenOuDefaut(code) { return MOYENS[String(code || '')] || MOYENS.stripe; }

/* Le moyen est-il vraiment utilisable aujourd'hui sur la plateforme ? { ouvert, message }. */
function statutOuverture(code) {
  if (code === 'paypal') {
    let ok = false;
    try { ok = !!require('./paypal-partner').paypalPartnerEnabled; } catch (e) { ok = false; }
    return ok ? { ouvert: true, message: null }
      : { ouvert: false, message: "PayPal n'est pas encore actif pour les initiatives : le programme Partenaire PayPal n'est pas configuré sur le serveur (PAYPAL_PARTNER_ID absent). Elles ne peuvent pas encore connecter leur PayPal." };
  }
  if (code === 'mobile') {
    return { ouvert: false, message: "Le paiement mobile n'est pas encore intégré : aucun opérateur n'est branché sur la plateforme. Cet onglet se remplira dès son ouverture." };
  }
  let ok = false;
  try { ok = !!require('./stripe-client').stripe; } catch (e) { ok = false; }
  return ok ? { ouvert: true, message: null }
    : { ouvert: false, message: "Stripe n'est pas configuré sur le serveur (clé secrète absente)." };
}

function messageRelance(code, etat, initiative) {
  const nom = String(initiative || 'votre initiative');
  if (code === 'stripe') return CB.messageRelance(etat, nom);
  const m = code === 'paypal' ? 'PayPal' : 'le paiement mobile';
  return etat === 'inacheve'
    ? { titre: code === 'paypal' ? 'Terminez la connexion de votre PayPal' : 'Terminez votre compte de paiement mobile',
        contenu: `Vous avez commencé à connecter ${m} pour « ${nom} », mais il reste une étape. Terminez-la pour pouvoir recevoir vos paiements de cette façon.` }
    : { titre: code === 'paypal' ? 'Connectez votre PayPal' : 'Ajoutez le paiement mobile',
        contenu: `Pour recevoir les paiements de « ${nom} » avec ${m}, connectez-le depuis votre Centre Financier. Cela prend quelques minutes.` };
}

/* ── Liste + compteurs d'un onglet ── */
async function listeComptes(db, codeMoyen, { etat, q, page, ouverture: fournirOuverture } = {}) {
  const M = moyenOuDefaut(codeMoyen);
  const ouverture = (fournirOuverture || statutOuverture)(M.code);
  const etatFiltre = etat && M.etats[String(etat)] ? String(etat) : null;
  const recherche = String(q || '').trim().slice(0, 80).toLowerCase();
  const pageN = Math.max(1, parseInt(page, 10) || 1);
  const limite = 50;

  const base = `FROM initiatives i ${M.join} LEFT JOIN users u ON u.id=i.owner_user_id WHERE i.owner_user_id IS NOT NULL`;
  const filtreNom = recherche ? ` AND (LOWER(i.nom) LIKE ? OR LOWER(u.nom) LIKE ?)` : '';
  const argsNom = recherche ? [`%${recherche}%`, `%${recherche}%`] : [];

  const lignesCompteurs = await db.prepare(`SELECT ${M.etatSql} AS etat, COUNT(*) AS n ${base}${filtreNom} GROUP BY ${M.etatSql}`).all(...argsNom);
  const compteurs = { non_cree: 0, inacheve: 0, verification: 0, valide: 0 };
  for (const l of lignesCompteurs) if (l.etat in compteurs) compteurs[l.etat] = Number(l.n) || 0;
  const total = Object.values(compteurs).reduce((a, b) => a + b, 0);

  const filtreEtat = etatFiltre ? ` AND ${M.etatSql} = ?` : '';
  const argsListe = [...argsNom, ...(etatFiltre ? [etatFiltre] : [])];
  const lignes = await db.prepare(`SELECT i.id AS initiative_id, i.nom AS initiative_nom, u.nom AS proprietaire_nom, ${M.etatSql} AS etat,
      ${M.typeSql} AS type_brut, ${M.majSql} AS maj,
      (SELECT MAX(j.created_at) FROM connect_rib_journal j WHERE j.initiative_id=i.id AND j.action='${M.action}') AS derniere_relance,
      (SELECT COUNT(*) FROM connect_rib_journal j WHERE j.initiative_id=i.id AND j.action='${M.action}') AS nb_relances
    ${base}${filtreNom}${filtreEtat} ORDER BY i.nom ASC LIMIT ? OFFSET ?`).all(...argsListe, limite, (pageN - 1) * limite);

  return {
    moyen: M.code, moyen_libelle: M.libelle, icone: M.icone,
    ouvert: ouverture.ouvert, message_ouverture: ouverture.message,
    total, compteurs, page: pageN, limite,
    nb_affichees: etatFiltre ? compteurs[etatFiltre] : total,
    nb_relancables_en_masse: compteurs.inacheve,
    etats: Object.fromEntries(Object.entries(M.etats).map(([k, v]) => [k, v.libelle])),
    initiatives: lignes.map((l) => ({
      initiative_id: l.initiative_id, initiative_nom: l.initiative_nom, proprietaire_nom: l.proprietaire_nom || null,
      etat: l.etat, etat_libelle: M.etats[l.etat] ? M.etats[l.etat].libelle : l.etat,
      type: l.etat === 'non_cree' ? null
        : (M.code === 'stripe' ? (l.type_brut === 'individual' ? 'particulier' : 'structure') : (l.type_brut || null)),
      derniere_maj: l.maj || null,
      relancable: ETATS_RELANCABLES.includes(l.etat), derniere_relance: l.derniere_relance || null, nb_relances: Number(l.nb_relances) || 0,
    })),
  };
}

/* ── Relance : { tous:true } = ceux qui ont commencé sans terminer ; sinon { initiative_id }.
   Renvoie { status, body }. `envoyerMail({email, prenom, titre, contenu, lien})` est injecté (testable). ── */
async function relancer(db, { moyen, tous, initiativeId, adminId, lien, ip, envoyerMail, journaliser, ouverture: fournirOuverture }) {
  const M = moyenOuDefaut(moyen);
  const ouverture = (fournirOuverture || statutOuverture)(M.code);
  if (!ouverture.ouvert) {
    return { status: 409, body: { error: `${ouverture.message} Relancer maintenant renverrait les titulaires vers un service qui ne fonctionne pas encore.` } };
  }
  const base = `SELECT i.id AS initiative_id, i.nom AS initiative_nom, i.owner_user_id, ${M.etatSql} AS etat, u.email AS email, u.prenom AS prenom
    FROM initiatives i ${M.join} LEFT JOIN users u ON u.id=i.owner_user_id WHERE i.owner_user_id IS NOT NULL`;
  let cibles;
  if (tous) {
    cibles = await db.prepare(`${base} AND ${M.etatSql} = 'inacheve' ORDER BY i.id ASC LIMIT ?`).all(MAX_PAR_LOT);
  } else {
    const id = parseInt(initiativeId, 10);
    if (!id) return { status: 400, body: { error: "Indiquez l'initiative à relancer." } };
    const une = await db.prepare(`${base} AND i.id = ?`).get(id);
    if (!une) return { status: 404, body: { error: 'Initiative introuvable (ou sans titulaire).' } };
    if (!ETATS_RELANCABLES.includes(une.etat)) {
      return { status: 400, body: { error: `Cette initiative n'a rien à terminer pour ${M.court} : c'est déjà actif ou en cours de vérification.` } };
    }
    cibles = [une];
  }

  const envoyees = [], ignorees = [];
  for (const c of cibles) {
    const recent = (await db.prepare(`SELECT COUNT(*) AS n FROM connect_rib_journal WHERE initiative_id=? AND action=? AND created_at >= datetime('now','-${DELAI_RELANCE_HEURES} hours')`).get(c.initiative_id, M.action))?.n || 0;
    if (Number(recent) > 0) { ignorees.push({ initiative_id: c.initiative_id, initiative_nom: c.initiative_nom, raison: `déjà relancée il y a moins de ${DELAI_RELANCE_HEURES} h` }); continue; }
    const msg = messageRelance(M.code, c.etat, c.initiative_nom);
    let mailOk = false;
    if (c.email) {
      try { const r = await envoyerMail({ email: c.email, prenom: c.prenom, titre: msg.titre, contenu: msg.contenu, lien }); mailOk = !r || r.ok !== false; }
      catch (e) { if (journaliser) journaliser(e, 'relance-email'); }
    }
    let notifOk = false;
    try {
      await db.prepare('INSERT INTO notifications (user_id, type, titre, contenu, data_json) VALUES (?,?,?,?,?)')
        .run(c.owner_user_id, 'rib_relance', msg.titre, msg.contenu, JSON.stringify({ initiative_id: c.initiative_id, moyen: M.code, lien: 'centre-financier.html' }));
      notifOk = true;
    } catch (e) { if (journaliser) journaliser(e, 'relance-notification'); }
    if (!mailOk && !notifOk) { ignorees.push({ initiative_id: c.initiative_id, initiative_nom: c.initiative_nom, raison: 'aucun moyen de la joindre' }); continue; }
    await db.prepare('INSERT INTO connect_rib_journal (initiative_id, user_id, action, ip) VALUES (?,?,?,?)').run(c.initiative_id, adminId, M.action, String(ip || '').slice(0, 64));
    envoyees.push({ initiative_id: c.initiative_id, initiative_nom: c.initiative_nom, email: mailOk, notification: notifOk });
  }
  return { status: 200, body: { moyen: M.code, demandees: cibles.length, envoyees: envoyees.length, details: envoyees, ignorees } };
}

module.exports = { MOYENS, moyenOuDefaut, statutOuverture, messageRelance, listeComptes, relancer, DELAI_RELANCE_HEURES };
