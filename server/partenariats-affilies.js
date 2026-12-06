/* ═════════════════════════════════════════════════════════════════
   server/partenariats-affilies.js — Partenaires identifiés depuis les affiliations (2026-12-06)

   Demande : dans « Membres affiliés », l'association peut indiquer qu'un compte affilié est AUSSI un partenaire, choisir la durée du
   partenariat et être alertée à l'approche de l'échéance avec le même système que les adhésions ; le partenaire apparaît alors sur le profil
   public de l'association (« Nos partenaires » + bande récapitulative).

   Comment ça marche :
   • initiative_membres porte l'état : partenaire (0/1), partenariat_debut, partenariat_fin (vide = sans limite de durée).
   • Dès que l'affiliation est ACCEPTÉE (jamais avant : on n'affiche pas quelqu'un qui n'a pas dit oui) et que la case partenaire est cochée, une
     ligne est créée (ou reprise) dans initiative_partenaires — la liste « Liste des partenaires » déjà affichée sur le profil public. Elle est
     marquée source='affiliation' ; si la personne était déjà dans la liste saisie à la main, la ligne existante est reprise (pas de doublon) et
     elle n'est jamais supprimée par ce module.
   • Le profil public ne montre un partenaire que jusqu'à sa date de fin (filtre par la date, sans attendre un passage automatique).
   • Alertes : relances() est appelée chaque jour par le cron des relances d'adhésion (/api/cron/adhesion-relances). Mêmes délais que ceux choisis
     par l'association pour ses adhésions (initiatives.adhesion_relances_jours, défaut J-30 / J-7 / jour J / lendemain) : notification Diaspo'Actif
     + e-mail au responsable. Une seule alerte par niveau et par échéance (partenariat_relances) : prolonger le partenariat repart sur un cycle neuf.
   ═════════════════════════════════════════════════════════════════ */
'use strict';

const MOIS_MAX = 120;               // 10 ans au plus pour une durée en mois
const JOURS_PAR_DEFAUT = [30, 7, 0, -1];
const SEUIL_BIENTOT = 30;           // « à renouveler » : fin dans 30 jours ou moins

const RE_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const jourIso = (d = new Date()) => d.toISOString().slice(0, 10);

function dateValide(s) {
  const m = RE_DATE.exec(String(s || ''));
  if (!m) return false;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3];
}

/* Ajoute n mois à une date AAAA-MM-JJ ; le 31 janvier + 1 mois donne le 28 (ou 29) février, jamais un débordement sur mars. */
function ajouterMois(iso, n) {
  const m = RE_DATE.exec(iso);
  const y = +m[1], mo = +m[2] - 1, j = +m[3];
  const cible = new Date(Date.UTC(y, mo + n, 1));
  const dernier = new Date(Date.UTC(cible.getUTCFullYear(), cible.getUTCMonth() + 1, 0)).getUTCDate();
  cible.setUTCDate(Math.min(j, dernier));
  return jourIso(cible);
}

function ecartJours(finIso, aujourdhui) {
  const a = RE_DATE.exec(finIso), b = RE_DATE.exec(aujourdhui);
  if (!a || !b) return null;
  return Math.round((Date.UTC(+a[1], +a[2] - 1, +a[3]) - Date.UTC(+b[1], +b[2] - 1, +b[3])) / 86400000);
}

/* Lit ce que l'écran envoie et renvoie { partenaire, debut, fin } ou { erreur }.
   Entrées : partenaire (bool), partenariat_debut (date, défaut aujourd'hui), puis UNE des trois façons de dire la durée :
   indetermine:true (sans limite) · partenariat_fin (date) · duree_mois (nombre). */
function normaliser(corps, aujourdhui = jourIso()) {
  const c = corps || {};
  if (!c.partenaire) return { partenaire: 0, debut: null, fin: null };
  const debut = c.partenariat_debut ? String(c.partenariat_debut).slice(0, 10) : aujourdhui;
  if (!dateValide(debut)) return { erreur: "La date de début du partenariat n'est pas valide." };
  if (c.indetermine) return { partenaire: 1, debut, fin: null };
  if (c.partenariat_fin) {
    const fin = String(c.partenariat_fin).slice(0, 10);
    if (!dateValide(fin)) return { erreur: "La date de fin du partenariat n'est pas valide." };
    if (fin < debut) return { erreur: 'La fin du partenariat doit être après son début.' };
    if (ecartJours(fin, debut) > MOIS_MAX * 31) return { erreur: 'La durée du partenariat ne peut pas dépasser 10 ans (choisissez « sans limite » au-delà).' };
    return { partenaire: 1, debut, fin };
  }
  const n = Math.round(Number(c.duree_mois));
  if (Number.isFinite(n) && n >= 1 && n <= MOIS_MAX) return { partenaire: 1, debut, fin: ajouterMois(debut, n) };
  return { erreur: 'Indiquez la durée du partenariat (en mois, une date de fin, ou « sans limite »).' };
}

/* Situation d'un partenariat à une date donnée. */
function situation(ligne, aujourdhui = jourIso()) {
  if (!ligne || !ligne.partenaire) return null;
  if (ligne.statut && ligne.statut !== 'accepte') return 'attente';          // invité, pas encore accepté
  if (!ligne.partenariat_fin) return 'sans_limite';
  const j = ecartJours(String(ligne.partenariat_fin).slice(0, 10), aujourdhui);
  if (j === null) return 'sans_limite';
  if (j < 0) return 'expire';
  return j <= SEUIL_BIENTOT ? 'bientot' : 'actif';
}

const frDate = iso => { const m = RE_DATE.exec(String(iso || '').slice(0, 10)); return m ? `${m[3]}/${m[2]}/${m[1]}` : ''; };

function creer({ db, creerNotif, envoyerEmail, journalInit }) {
  async function nomEtLogo(userId) {
    const init = await db.prepare('SELECT id, slug, nom, logo_url FROM initiatives WHERE owner_user_id=?').get(userId);
    if (init) return { nom: init.nom, logo_url: init.logo_url || null, profil: `/initiative.html?id=${init.slug || init.id}` };
    const u = await db.prepare('SELECT nom, prenom, photo_url FROM users WHERE id=?').get(userId);
    return { nom: u ? [u.prenom, u.nom].filter(Boolean).join(' ') : 'Partenaire', logo_url: u ? u.photo_url || null : null, profil: `/profil.html?id=${userId}` };
  }

  async function appliquer(initiativeId, userId, p) {
    await db.prepare(`UPDATE initiative_membres SET partenaire=?, partenariat_debut=?, partenariat_fin=?, updated_at=datetime('now') WHERE initiative_id=? AND user_id=?`)
      .run(p.partenaire ? 1 : 0, p.debut || null, p.fin || null, initiativeId, userId);
  }

  /* Remet la liste « Nos partenaires » d'accord avec l'affiliation de ce compte. */
  async function synchroniser(initiativeId, userId) {
    const m = await db.prepare('SELECT * FROM initiative_membres WHERE initiative_id=? AND user_id=?').get(initiativeId, userId);
    const ligne = await db.prepare(`SELECT id, source FROM initiative_partenaires WHERE initiative_id=? AND type='compte' AND linked_user_id=?`).get(initiativeId, userId);
    if (!m || m.statut !== 'accepte' || !m.partenaire) {
      if (!ligne) return;
      if (ligne.source === 'affiliation') await db.prepare('DELETE FROM initiative_partenaires WHERE id=?').run(ligne.id);
      else await db.prepare(`UPDATE initiative_partenaires SET date_debut=NULL, date_fin=NULL, updated_at=datetime('now') WHERE id=?`).run(ligne.id);
      return;
    }
    if (ligne) {
      await db.prepare(`UPDATE initiative_partenaires SET date_debut=?, date_fin=?, updated_at=datetime('now') WHERE id=?`).run(m.partenariat_debut || null, m.partenariat_fin || null, ligne.id);
      return;
    }
    const info = await nomEtLogo(userId);
    const ordre = (await db.prepare('SELECT COALESCE(MAX(ordre),0) AS m FROM initiative_partenaires WHERE initiative_id=?').get(initiativeId)).m;
    await db.prepare(`INSERT INTO initiative_partenaires (initiative_id,type,linked_user_id,nom,logo_url,type_partenaire,actif,ordre,source,date_debut,date_fin)
      VALUES (?,?,?,?,?,?,1,?,?,?,?)`)
      .run(initiativeId, 'compte', userId, info.nom, info.logo_url, m.fonction || 'Partenaire', Number(ordre) + 1, 'affiliation', m.partenariat_debut || null, m.partenariat_fin || null);
  }

  /* Alertes d'échéance — appelée chaque jour par le cron des relances d'adhésion. */
  async function relances(aujourdhui = jourIso()) {
    const lignes = await db.prepare(`
      SELECT m.id, m.initiative_id, m.user_id, m.partenariat_fin,
             i.nom AS init_nom, i.owner_user_id, i.adhesion_relances_jours AS cfg,
             o.email AS owner_email, o.prenom AS owner_prenom
      FROM initiative_membres m
      JOIN initiatives i ON i.id = m.initiative_id
      LEFT JOIN users o ON o.id = i.owner_user_id
      WHERE m.statut='accepte' AND m.partenaire=1 AND m.partenariat_fin IS NOT NULL AND m.partenariat_fin <> ''`).all();
    let envoyees = 0;
    for (const m of lignes) {
      const fin = String(m.partenariat_fin).slice(0, 10);
      const jours = ecartJours(fin, aujourdhui);
      if (jours === null) continue;
      let delais; try { delais = JSON.parse(m.cfg || 'null'); } catch (_) { delais = null; }
      if (!Array.isArray(delais) || !delais.length) delais = JOURS_PAR_DEFAUT;
      if (!delais.map(Number).includes(jours)) continue;
      const niveau = `j${jours}`;
      if (await db.prepare('SELECT 1 FROM partenariat_relances WHERE membre_id=? AND niveau=? AND fin=? LIMIT 1').get(m.id, niveau, fin)) continue;
      const info = await nomEtLogo(m.user_id);
      const quand = jours > 0 ? `arrive à échéance dans ${jours} jour${jours > 1 ? 's' : ''} (le ${frDate(fin)})`
        : jours === 0 ? `arrive à échéance aujourd'hui (${frDate(fin)})`
        : `est arrivé à échéance il y a ${-jours} jour${-jours > 1 ? 's' : ''} (le ${frDate(fin)}) : il n'apparaît plus sur votre profil public`;
      const texte = `Le partenariat avec « ${info.nom} » ${quand}. Prolongez-le dans Membres affiliés › Partenaires.`;
      const lien = '/dashboard-initiative.html#affiliation';
      let fait = false;
      if (m.owner_user_id) {
        creerNotif(m.owner_user_id, 'partenariat_relance', 'Échéance de partenariat', texte, { membre_id: m.id, user_id: m.user_id, initiative_id: m.initiative_id, lien });
        await db.prepare('INSERT INTO partenariat_relances (membre_id, niveau, fin, canal, message) VALUES (?,?,?,?,?)').run(m.id, niveau, fin, 'app', texte);
        fait = true;
      }
      if (m.owner_email && envoyerEmail) {
        try {
          const esc = s => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
          await envoyerEmail({ to: m.owner_email, subject: `Échéance de partenariat — ${info.nom}`,
            html: `<p>Bonjour ${esc(m.owner_prenom || '')},</p><p>${esc(texte)}</p><p><a href="${(process.env.PUBLIC_ORIGIN || 'https://diaspoactif.com')}${lien}" style="color:#2563EB;font-weight:700;">Gérer mes partenaires</a></p>` });
          await db.prepare('INSERT INTO partenariat_relances (membre_id, niveau, fin, canal, message) VALUES (?,?,?,?,?)').run(m.id, niveau, fin, 'email', texte);
          fait = true;
        } catch (_) { /* e-mail indisponible (clé absente en local) : la notification, elle, est enregistrée */ }
      }
      if (fait) envoyees++;
    }
    return envoyees;
  }

  /* Associations dont ce compte est actuellement partenaire (affichage « Partenaire de… » sur son propre profil public). */
  async function partenaireDe(ownerUserId) {
    return db.prepare(`
      SELECT i.id, i.slug, i.nom, i.logo_url
      FROM initiative_partenaires p JOIN initiatives i ON i.id = p.initiative_id
      WHERE p.type='compte' AND p.linked_user_id=? AND p.actif=1 AND (p.date_fin IS NULL OR p.date_fin = '' OR p.date_fin >= date('now'))
      ORDER BY p.mis_en_avant DESC, p.id ASC LIMIT 20`).all(ownerUserId);
  }

  /* Routes : réglage du partenariat d'un compte affilié, et « Partenaire de… » d'une initiative. */
  function installerRoutes({ route, sendJSON, getCurrentUser, getInitiativeByIdOrSlug }) {
    route('PUT', '/api/initiatives/:id/membres/:userId/partenariat', async (req, res, params, body) => {
      const user = await getCurrentUser(req);
      if (!user) return sendJSON(res, 401, { error: 'Connexion requise.' });
      const init = await db.prepare('SELECT id, nom, owner_user_id FROM initiatives WHERE id=?').get(params.id);
      if (!init) return sendJSON(res, 404, { error: 'Initiative introuvable.' });
      if (Number(init.owner_user_id) !== Number(user.id) && user.role !== 'administrateur') return sendJSON(res, 403, { error: 'Seul le responsable peut gérer les partenaires.' });
      const membre = await db.prepare('SELECT * FROM initiative_membres WHERE initiative_id=? AND user_id=?').get(params.id, params.userId);
      if (!membre) return sendJSON(res, 404, { error: "Ce compte n'est ni affilié ni invité." });
      const p = normaliser(body);
      if (p.erreur) return sendJSON(res, 400, { error: p.erreur });
      const etaitPartenaire = !!membre.partenaire;
      await appliquer(init.id, Number(params.userId), p);
      await synchroniser(init.id, Number(params.userId));
      if (membre.statut === 'accepte' && (p.partenaire || etaitPartenaire)) {
        const texte = p.partenaire
          ? `« ${init.nom} » vous identifie comme partenaire${p.fin ? ` jusqu'au ${frDate(p.fin)}` : ' (sans limite de durée)'}. Vous apparaissez sur son profil public.`
          : `« ${init.nom} » ne vous identifie plus comme partenaire.`;
        creerNotif(Number(params.userId), 'partenariat_modifie', 'Partenariat', texte, { initiative_id: init.id, nom: init.nom });
      }
      if (journalInit) journalInit(init.id, p.partenaire ? 'partenariat' : 'fin_partenariat', `${p.partenaire ? 'Partenariat' : 'Fin du partenariat'} avec le compte #${params.userId}${p.fin ? ` jusqu'au ${p.fin}` : ''}`);
      sendJSON(res, 200, { ok: true, partenaire: !!p.partenaire, partenariat_debut: p.debut, partenariat_fin: p.fin });
    });

    route('GET', '/api/initiatives/:id/partenaire-de', async (req, res, params) => {
      const init = await getInitiativeByIdOrSlug(params.id, 'id, owner_user_id');
      if (!init || !init.owner_user_id) return sendJSON(res, 200, { associations: [] });
      sendJSON(res, 200, { associations: await partenaireDe(init.owner_user_id) });
    });
  }

  return { appliquer, synchroniser, relances, partenaireDe, installerRoutes };
}

module.exports = { creer, normaliser, situation, ajouterMois, ecartJours, dateValide, frDate, SEUIL_BIENTOT, JOURS_PAR_DEFAUT };
