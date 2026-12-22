/* ═══════════════════════════════════════════════════════════════════════════════════════════════════
   server/adhesion-affiliation.js — Membres « par affiliation » (2026-12-19)

   Demande : quand un compte est affilié à une association (affiliation ACCEPTÉE, table initiative_membres), il est
   automatiquement reconnu comme MEMBRE de cette association, exactement comme s'il avait adhéré par la route « Adhérer » :
   une fiche est créée dans le registre des membres (adhesion_membres). Sa cotisation a pu être réglée en dehors de la plateforme ;
   l'affiliation suffit à prouver qu'il est membre (membre d'honneur, fondateur, bienfaiteur…).

   Deux catégories, visibles dans « Gestion des adhérents » :
   • « par paiement »    → adhesion_membres.origine = 'paiement' (valeur par défaut : toutes les fiches existantes)
   • « par affiliation » → adhesion_membres.origine = 'affiliation' (créée par ce module)

   Règles :
   • Déclencheur = l'affiliation passe à « acceptée » (une invitation en attente ne fait personne membre).
   • La fiche est rattachée à une formule TECHNIQUE « Membre par affiliation » (adhesion_formules.origine = 'affiliation'), à 0 €, inactive :
     elle n'apparaît jamais sur la page publique « Adhérer ». 0 € = « rien payé sur la plateforme », pas une adhésion offerte. L'association
     peut la renommer, ou changer la catégorie d'un membre vers une autre formule.
   • Statut de départ « À jour ». Dates facultatives : sans date de fin = membre sans échéance (computeAdhesionStatut le gère déjà) ; avec une
     date de fin, la fiche passe « Non à jour » toute seule à cette date, comme toute adhésion.
   • Les dates peuvent être saisies à l'envoi de l'affiliation (initiative_membres.date_debut / date_fin), puis réglées depuis la fiche.
   • Anti-boucle : syncAffiliationDepuisAdhesion (adhésion → affiliation) existe déjà dans l'autre sens. Ce module n'est appelé que par les
     routes d'affiliation (jamais par la synchronisation inverse), et ne crée rien si une fiche existe déjà pour ce compte.
   • Affiliation retirée ou refusée après coup : la fiche « par affiliation » n'est PAS supprimée, elle passe « Suspendue » (historique
     conservé). Une affiliation de nouveau acceptée la réactive. Une fiche « par paiement » n'est jamais touchée.
   • Rattrapage des affiliations déjà acceptées : rattrapage({ dryRun }) — comptage à blanc par défaut.
   ═══════════════════════════════════════════════════════════════════════════════════════════════════ */
'use strict';

const RE_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const NOM_FORMULE = 'Membre par affiliation';

const jourIso = (d = new Date()) => d.toISOString().slice(0, 10);

function dateValide(s) {
  const m = RE_DATE.exec(String(s || ''));
  if (!m) return false;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3];
}

/* Début et fin sont facultatifs : vide = non renseigné (null). Renvoie { debut, fin } ou { erreur }. */
function normaliserDates(debut, fin) {
  const nettoie = (v) => { const s = String(v == null ? '' : v).trim().slice(0, 10); return s === '' ? null : s; };
  const d = nettoie(debut), f = nettoie(fin);
  if (d && !dateValide(d)) return { erreur: "La date de début n'est pas valide (format AAAA-MM-JJ)." };
  if (f && !dateValide(f)) return { erreur: "La date de fin n'est pas valide (format AAAA-MM-JJ)." };
  if (d && f && f < d) return { erreur: 'La date de fin doit être après la date de début.' };
  return { debut: d, fin: f };
}

/* Catégorie affichée d'une fiche du registre. */
function categorie(m) { return m && m.origine === 'affiliation' ? 'affiliation' : 'paiement'; }

function creer({ db, journaliser }) {
  const journal = async (initiativeId, membreId, action, acteur, details) => {
    try { if (journaliser) await journaliser(initiativeId, membreId, action, acteur || null, details); } catch (_) { /* le journal ne bloque jamais */ }
  };

  /* La formule technique de l'association (créée à la première utilisation). */
  async function formuleAffiliation(initiativeId) {
    const f = await db.prepare("SELECT id FROM adhesion_formules WHERE initiative_id=? AND origine='affiliation' ORDER BY id ASC LIMIT 1").get(initiativeId);
    if (f) return Number(f.id);
    const maxOrdre = Number((await db.prepare('SELECT COALESCE(MAX(ordre),0) AS m FROM adhesion_formules WHERE initiative_id=?').get(initiativeId))?.m || 0);
    const r = await db.prepare(`INSERT INTO adhesion_formules
        (initiative_id,nom,description,couleur,icone,type_contribution,montant_type,montant_fixe,devise,modes_paiement_json,actif,ordre,origine)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`)
      .run(initiativeId, NOM_FORMULE,
        "Membres reconnus par leur affiliation à l'association (cotisation réglée hors plateforme, membres d'honneur…). Formule technique : elle n'apparaît pas sur la page « Adhérer ».",
        '#818cf8', '🔗', 'autre', 'fixe', 0, 'EUR', '["carte"]', 0, maxOrdre + 1, 'affiliation');
    return Number(r.lastInsertRowid);
  }

  /* Mémorise début/fin choisis à l'envoi (ou à l'acceptation) de l'affiliation. Renvoie { erreur } si une date est invalide. */
  async function memoriserDates(initiativeId, userId, debut, fin) {
    const n = normaliserDates(debut, fin);
    if (n.erreur) return n;
    await db.prepare("UPDATE initiative_membres SET date_debut=?, date_fin=?, updated_at=datetime('now') WHERE initiative_id=? AND user_id=?")
      .run(n.debut, n.fin, initiativeId, userId);
    return n;
  }

  /* Affiliation ACCEPTÉE → fiche de membre « par affiliation » (une seule par compte et par association). */
  async function membreDepuisAffiliation(initiativeId, userId, opts = {}) {
    const aff = await db.prepare('SELECT * FROM initiative_membres WHERE initiative_id=? AND user_id=?').get(initiativeId, userId);
    if (!aff || aff.statut !== 'accepte') return { cree: false, raison: 'non_acceptee' };

    const existant = await db.prepare('SELECT id, statut, origine FROM adhesion_membres WHERE initiative_id=? AND linked_user_id=? ORDER BY id ASC LIMIT 1').get(initiativeId, userId);
    if (existant) {
      /* Fiche « par affiliation » suspendue PARCE QUE l'affiliation avait été retirée : elle redevient active. Une suspension décidée
         à la main par l'association (dernière action du journal différente) n'est jamais annulée ici. */
      if (existant.origine === 'affiliation' && existant.statut === 'suspendu') {
        const dernier = await db.prepare('SELECT action FROM adhesion_audit_log WHERE membre_id=? ORDER BY id DESC LIMIT 1').get(existant.id);
        if (dernier && dernier.action === 'affiliation_retiree') {
          /* Les dates choisies à cette nouvelle affiliation (facultatives) remplacent les anciennes ; sans date, l'ancienne durée est conservée. */
          await db.prepare("UPDATE adhesion_membres SET statut='a_jour', date_adhesion=COALESCE(?, date_adhesion), date_expiration=COALESCE(?, date_expiration), updated_at=datetime('now') WHERE id=?")
            .run(aff.date_debut || null, aff.date_fin || null, existant.id);
          await journal(initiativeId, existant.id, 'affiliation_reconnue', opts.acteur, "Affiliation de nouveau acceptée : la fiche « par affiliation » est réactivée.");
          return { cree: false, reactive: true, membreId: Number(existant.id) };
        }
      }
      return { cree: false, raison: 'fiche_existante', membreId: Number(existant.id) };
    }

    const u = await db.prepare('SELECT nom, prenom, email, telephone, photo_url FROM users WHERE id=?').get(userId);
    if (!u) return { cree: false, raison: 'compte_introuvable' };
    const formuleId = await formuleAffiliation(initiativeId);
    const debut = aff.date_debut || opts.dateParDefaut || jourIso();
    const fin = aff.date_fin || null;
    const r = await db.prepare(`INSERT INTO adhesion_membres
        (formule_id,initiative_id,linked_user_id,nom,prenom,email,telephone,photo_url,statut,date_adhesion,date_expiration,montant_paye,mode_paiement,origine,fonction)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
      .run(formuleId, initiativeId, userId, u.nom || '—', u.prenom || null, u.email || null, u.telephone || null, u.photo_url || null,
        'a_jour', debut, fin, 0, 'affiliation', 'affiliation', aff.fonction || null);
    const membreId = Number(r.lastInsertRowid);
    await db.prepare("UPDATE initiative_membres SET formule_id=?, mode_adhesion='gratuite', date_debut=COALESCE(date_debut,?), updated_at=datetime('now') WHERE id=?")
      .run(formuleId, debut, aff.id);
    await journal(initiativeId, membreId, 'affiliation_reconnue', opts.acteur,
      `Reconnu membre par affiliation${fin ? ` (jusqu'au ${fin})` : ' (sans échéance)'} : aucun paiement sur Diaspo'Actif.`);
    return { cree: true, membreId };
  }

  /* Affiliation retirée ou refusée : la fiche « par affiliation » est suspendue, jamais supprimée. */
  async function retirerMembreAffiliation(initiativeId, userId, opts = {}) {
    const m = await db.prepare("SELECT id, statut FROM adhesion_membres WHERE initiative_id=? AND linked_user_id=? AND origine='affiliation' ORDER BY id ASC LIMIT 1").get(initiativeId, userId);
    if (!m || m.statut === 'suspendu' || m.statut === 'radie') return { suspendu: false };
    await db.prepare("UPDATE adhesion_membres SET statut='suspendu', updated_at=datetime('now') WHERE id=?").run(m.id);
    await journal(initiativeId, Number(m.id), 'affiliation_retiree', opts.acteur, "Affiliation retirée : la fiche « par affiliation » est suspendue (historique conservé).");
    return { suspendu: true, membreId: Number(m.id) };
  }

  /* Depuis la fiche : régler la date de début, programmer la fin, ou « sans échéance » (fin = null). Fiches « par affiliation » seulement. */
  async function reglerDates(membreId, { debut, fin, sansEcheance } = {}, opts = {}) {
    const m = await db.prepare('SELECT id, initiative_id, linked_user_id, origine, date_adhesion, date_expiration FROM adhesion_membres WHERE id=?').get(membreId);
    if (!m) return { erreur: 'Membre introuvable.' };
    if (m.origine !== 'affiliation') return { erreur: "Les dates ne se règlent ici que pour un membre par affiliation." };
    const debutFinal = debut === undefined ? (m.date_adhesion ? String(m.date_adhesion).slice(0, 10) : null) : debut;
    const finFinal = sansEcheance ? null : (fin === undefined ? (m.date_expiration ? String(m.date_expiration).slice(0, 10) : null) : fin);
    const n = normaliserDates(debutFinal, finFinal);
    if (n.erreur) return n;
    await db.prepare("UPDATE adhesion_membres SET date_adhesion=?, date_expiration=?, updated_at=datetime('now') WHERE id=?").run(n.debut, n.fin, m.id);
    if (m.linked_user_id) {
      await db.prepare("UPDATE initiative_membres SET date_debut=?, date_fin=?, updated_at=datetime('now') WHERE initiative_id=? AND user_id=?")
        .run(n.debut, n.fin, m.initiative_id, m.linked_user_id);
    }
    await journal(m.initiative_id, Number(m.id), 'modification', opts.acteur,
      n.fin ? `Adhésion par affiliation : fin programmée au ${n.fin}.` : 'Adhésion par affiliation : sans échéance.');
    return { ok: true, debut: n.debut, fin: n.fin };
  }

  /* Rattrapage : toutes les affiliations déjà acceptées qui n'ont pas de fiche. dryRun (défaut) = comptage seulement, rien n'est écrit. */
  async function rattrapage({ dryRun = true, initiativeId = null } = {}) {
    const rows = await db.prepare(`SELECT im.initiative_id, im.user_id, im.created_at, im.updated_at
        FROM initiative_membres im
        LEFT JOIN adhesion_membres am ON am.initiative_id = im.initiative_id AND am.linked_user_id = im.user_id
        WHERE im.statut = 'accepte' AND am.id IS NULL ${initiativeId ? 'AND im.initiative_id = ?' : ''}
        ORDER BY im.initiative_id, im.id`).all(...(initiativeId ? [initiativeId] : []));
    const parInitiative = {};
    rows.forEach(r => { parInitiative[r.initiative_id] = (parInitiative[r.initiative_id] || 0) + 1; });
    const bilan = { dryRun: !!dryRun, aTraiter: rows.length, parInitiative, cree: 0, erreurs: [] };
    if (dryRun) return bilan;
    for (const r of rows) {
      try {
        const res = await membreDepuisAffiliation(r.initiative_id, r.user_id, { dateParDefaut: String(r.updated_at || r.created_at || '').slice(0, 10) || undefined });
        if (res.cree) bilan.cree++;
      } catch (e) { bilan.erreurs.push(`initiative ${r.initiative_id} / compte ${r.user_id} : ${e.message}`); }
    }
    return bilan;
  }

  return { formuleAffiliation, memoriserDates, membreDepuisAffiliation, retirerMembreAffiliation, reglerDates, rattrapage };
}

module.exports = { creer, normaliserDates, dateValide, categorie, NOM_FORMULE };
