/* ===========================================================
   server/dossiers-evenements.js — « Fiches par événement » (2026-12-10)
   ===========================================================
   Demande explicite du titulaire : créer un espace qui range, pour CHAQUE événement, les listes
   générées automatiquement (inscrits, présents, liste d'attente) afin de pouvoir joindre les
   participants par e-mail ou par Diaspo'Actif, MÊME une fois la fiche d'inscription supprimée ;
   chaque contact porte toutes les informations disponibles (nom, prénom, e-mail, téléphone,
   adresse, réponses du formulaire...).

   Principes :
   - Les listes sont de vraies lignes de listes_diffusion (même moteur que « Mes listes » : écrire
     à la liste, CSV, déplacer...), repérées par evenement_id + type_liste. evenement_id n'a PAS de
     clé étrangère : le dossier survit à la suppression de l'événement ET de la fiche.
   - Chaque contact reçoit une COPIE des informations données à l'inscription (donnees_json + colonnes
     prénom/nom/adresse...) : rien ne dépend plus de la fiche ou de l'inscription d'origine.
   - Le profil du compte (adresse, téléphone...) n'est JAMAIS recopié : l'organisateur ne voit que ce
     que la personne lui a donné pour cet événement.
   - Une personne inscrite à un événement est joignable directement par l'organisateur, sans demande
     de contact (voir estParticipantDe, utilisé par peutEcrireDirectement dans index.js).

   Partie « pure » (sans base) en tête de fichier — testée dans tests/dossiers-evenements.test.js ;
   partie « base de données » dans creer(db).
   =========================================================== */
"use strict";

const CATEGORIES = {
  inscrits: { nom: "Inscrits", icone: "📝", ordre: 1, description: "Toutes les personnes inscrites à cet événement — alimentée automatiquement à chaque inscription." },
  presents: { nom: "Présents", icone: "✅", ordre: 2, description: "Les personnes réellement entrées (scan à l'entrée ou présence validée)." },
  attente: { nom: "Liste d'attente", icone: "⏳", ordre: 3, description: "Les personnes en liste d'attente faute de place." },
};

const STATUTS = {
  inscrit: "Inscrit(e)", confirme: "Confirmé(e)", present: "Présent(e)", absent: "Absent(e)",
  annule: "Annulé(e)", liste_attente: "Liste d'attente",
};
const PAIEMENTS = {
  non_concerne: "Gratuit", paye: "Payé", non_paye: "Non payé", en_attente: "Paiement en attente", echec: "Paiement échoué",
  rembourse: "Remboursé", partiellement_rembourse: "Partiellement remboursé", litige: "Litige", annule: "Annulé",
};
const ROLES = {
  utilisateur: "Particulier", initiative: "Initiative", collectivite: "Collectivité", administrateur: "Administrateur",
  administrateur_junior: "Administrateur junior", partenaire: "Partenaire",
};

function norm(s) {
  return String(s == null ? "" : s).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
}

/* Valeur de réponse d'un formulaire -> texte lisible (chaîne, liste de choix, objet d'options...). */
function valeurLisible(v) {
  if (v == null) return "";
  if (Array.isArray(v)) return v.map(valeurLisible).filter(Boolean).join(", ");
  if (typeof v === "object") {
    if (v.label != null && v.quantite != null) return `${v.label} × ${v.quantite}`;
    if (v.label != null) return String(v.label);
    if (v.nom != null) return String(v.nom);
    if (v.url != null) return String(v.url);
    return Object.values(v).map(valeurLisible).filter(Boolean).join(" ");
  }
  if (v === true) return "Oui";
  if (v === false) return "Non";
  return String(v).trim();
}

/* Un champ du formulaire correspond-il à l'adresse, au code postal, à la ville ou au pays ?
   Reconnu par son libellé (les formulaires sont libres) ; les autres champs restent dans « autres ». */
function typeDeChamp(libelle) {
  const l = norm(libelle);
  if (/code\s*postal|\bcp\b|zip/.test(l)) return "code_postal";
  if (/\bville\b|\bcommune\b|\bcity\b/.test(l)) return "ville";
  if (/\bpays\b|\bcountry\b/.test(l)) return "pays";
  if (/\badresse\b|\brue\b|\baddress\b/.test(l)) return "adresse";
  return null;
}

/* Fusionne l'inscription et les réponses de son formulaire en une fiche de coordonnées. */
function coordonneesDepuisInscription({ insc, champs, reponses }) {
  const rep = reponses && typeof reponses === "object" ? reponses : {};
  const out = {
    prenom: String(insc.prenom || "").trim() || null,
    nom_famille: String(insc.nom || "").trim() || null,
    email: String(insc.email || "").trim() || null,
    telephone: String(insc.telephone || "").trim() || null,
    adresse: null, code_postal: null, ville: null, pays: null,
    autres: [],
  };
  const vus = new Set();
  for (const c of Array.isArray(champs) ? champs : []) {
    if (!c || !c.nom) continue;
    const brut = rep[c.nom];
    const valeur = valeurLisible(brut);
    vus.add(c.nom);
    if (!valeur) continue;
    const libelle = String(c.libelle || c.nom).trim();
    const t = typeDeChamp(libelle);
    if (t && !out[t]) { out[t] = valeur; continue; }
    out.autres.push({ label: libelle, valeur });
  }
  // Réponses sans champ connu (formulaire modifié depuis, import CSV...) : conservées telles quelles.
  for (const [k, v] of Object.entries(rep)) {
    if (vus.has(k) || k === "importe_depuis") continue;
    const valeur = valeurLisible(v);
    if (valeur) out.autres.push({ label: k.replace(/_/g, " "), valeur });
  }
  return out;
}

function instantane({ insc, type, fiche, evenement, coordonnees }) {
  return {
    reference: insc.reference || null,
    type_label: (type && type.label) || null,
    statut: insc.statut || null,
    statut_paiement: insc.statut_paiement || null,
    inscrit_le: insc.created_at || null,
    evenement_titre: (evenement && evenement.titre) || null,
    fiche_nom: (fiche && fiche.nom) || null,
    autres: coordonnees.autres || [],
  };
}

function parserJson(s, repli) {
  if (s == null || s === "") return repli;
  if (typeof s === "object") return s;
  try { return JSON.parse(s); } catch (e) { return repli; }
}

/* Ligne de base de données (contact de liste + éventuel compte lié) -> enregistrement à plat. */
/* Pays / ville du profil : repli seulement si la personne n'a donné AUCUN élément de lieu à l'inscription
   (sinon on mélangerait, par exemple, une ville saisie au formulaire et le pays du profil). */
function lieuAvecRepli(l) {
  if (l.adresse || l.code_postal || l.ville || l.pays) return { pays: l.pays, ville: l.ville };
  return { pays: l.pays_plateforme || null, ville: l.ville_plateforme || null };
}

function aplatirContact(c) {
  const donnees = parserJson(c.donnees_json, {}) || {};
  let prenom = c.prenom || c.prenom_plateforme || null;
  let nomFamille = c.nom_famille || null;
  if (!nomFamille) {
    const complet = String(c.nom_plateforme || c.nom || "").trim();
    if (prenom && norm(complet).startsWith(norm(prenom) + " ")) nomFamille = complet.slice(prenom.length).trim();
    else nomFamille = complet || null;
  }
  const autres = {};
  for (const a of Array.isArray(donnees.autres) ? donnees.autres : []) {
    if (a && a.label && a.valeur && !(a.label in autres)) autres[a.label] = a.valeur;
  }
  return {
    id: c.id,
    user_id: c.user_id || null,
    prenom,
    nom_famille: nomFamille,
    email: c.email || c.email_plateforme || null,
    telephone: c.telephone || null,
    adresse: c.adresse || null,
    code_postal: c.code_postal || null,
    ville: c.ville || null,
    pays: c.pays || null,
    role: c.role ? (ROLES[c.role] || c.role) : null,
    type: donnees.type_label || null,
    statut: donnees.statut ? (STATUTS[donnees.statut] || donnees.statut) : null,
    paiement: donnees.statut_paiement ? (PAIEMENTS[donnees.statut_paiement] || donnees.statut_paiement) : null,
    inscrit_le: donnees.inscrit_le ? String(donnees.inscrit_le).slice(0, 10) : null,
    reference: donnees.reference || null,
    photo_url: c.photo_url || null,
    joignable_diaspoactif: !!c.user_id,
    autres,
  };
}

const COLONNES_BASE = [
  { cle: "prenom", label: "Prénom" }, { cle: "nom_famille", label: "Nom" }, { cle: "email", label: "E-mail" },
  { cle: "telephone", label: "Téléphone" }, { cle: "adresse", label: "Adresse" }, { cle: "code_postal", label: "Code postal" },
  { cle: "ville", label: "Ville" }, { cle: "pays", label: "Pays" }, { cle: "role", label: "Type de compte" },
  { cle: "type", label: "Billet / type" }, { cle: "statut", label: "Statut" }, { cle: "paiement", label: "Paiement" },
  { cle: "inscrit_le", label: "Inscrit le" },
];

/* Colonnes à afficher : celles qui ont au moins une valeur, plus une colonne par question de formulaire. */
function colonnesVisibles(plats) {
  const cols = COLONNES_BASE.filter(col => plats.some(p => p[col.cle]));
  const libelles = [];
  for (const p of plats) for (const l of Object.keys(p.autres || {})) if (!libelles.includes(l)) libelles.push(l);
  for (const l of libelles.slice(0, 15)) cols.push({ cle: "autres:" + l, label: l });
  return cols;
}

function valeurColonne(plat, cle) {
  if (cle.startsWith("autres:")) return (plat.autres || {})[cle.slice(7)] || "";
  return plat[cle] == null ? "" : String(plat[cle]);
}

/* Lignes CSV complètes (en-tête + une ligne par contact). */
function lignesCsv(plats) {
  const cols = colonnesVisibles(plats);
  const lignes = [cols.map(c => c.label).concat(["Joignable sur Diaspo'Actif"])];
  for (const p of plats) lignes.push(cols.map(c => valeurColonne(p, c.cle)).concat([p.joignable_diaspoactif ? "Oui" : "Non"]));
  return lignes;
}

/* Protège les cellules CSV d'une interprétation comme formule par un tableur (=, +, -, @). */
function cellulePrudente(v) {
  const s = String(v == null ? "" : v);
  return /^[=+\-@\t\r]/.test(s) ? "'" + s : s;
}

/* Excel en français sépare les colonnes par « ; » : sans cela tout le fichier tient dans la colonne A (2026-12-18).
   Un numéro français à 10 chiffres est groupé par deux (06 79 68 23 16) : Excel garde alors le 0 de tête. */
function telephoneLisible(v) {
  const s = String(v == null ? "" : v).trim();
  return /^0\d{9}$/.test(s) ? s.replace(/(\d{2})(?=\d)/g, "$1 ") : s;
}

function csvTexte(plats, separateur = ",") {
  const lignes = lignesCsv(plats);
  const cols = colonnesVisibles(plats);
  const iTel = cols.findIndex(c => c.cle === "telephone");
  return lignes.map((r, n) => r.map((v, i) => {
    const val = (n > 0 && i === iTel) ? telephoneLisible(v) : v;
    return `"${cellulePrudente(val).replace(/"/g, '""')}"`;
  }).join(separateur)).join("\r\n");
}

/* ===========================================================
   Partie base de données
   =========================================================== */
function creer(db, { journaliser } = {}) {
  const log = journaliser || ((e, ctx) => console.error("[dossiers-evenements]", ctx || "", e && e.message ? e.message : e));
  const enCours = new Map(); // sérialise la création d'une même liste (inscriptions simultanées)

  async function chargerEvenement(id) {
    if (!id) return null;
    return (await db.prepare("SELECT id, titre, date_evt, heure_debut, lieu, ville, pays, image_url, owner_user_id FROM evenements WHERE id=?").get(id)) || null;
  }

  function instantaneEvenement(evt) {
    return JSON.stringify({ titre: evt.titre, date_evt: evt.date_evt || null, heure_debut: evt.heure_debut || null, lieu: evt.lieu || null, ville: evt.ville || null, pays: evt.pays || null, image_url: evt.image_url || null });
  }

  /* Liste d'une catégorie pour un événement : créée à la première demande, jamais en double. */
  async function assurerListe(evt, ownerId, type) {
    const cle = `${ownerId}:${evt.id}:${type}`;
    if (enCours.has(cle)) return enCours.get(cle);
    const p = (async () => {
      const cat = CATEGORIES[type];
      const nom = `${cat.nom} — ${evt.titre}`;
      const ex = await db.prepare("SELECT id, nom, evenement_json FROM listes_diffusion WHERE proprietaire_id=? AND evenement_id=? AND type_liste=?").get(ownerId, evt.id, type);
      if (ex) {
        const snap = instantaneEvenement(evt);
        if (ex.nom !== nom || ex.evenement_json !== snap) {
          await db.prepare("UPDATE listes_diffusion SET nom=?, evenement_json=? WHERE id=?").run(nom, snap, ex.id);
        }
        return ex.id;
      }
      return (await db.prepare("INSERT INTO listes_diffusion (proprietaire_id, nom, description, icone, mode, evenement_id, type_liste, evenement_json) VALUES (?,?,?,?,?,?,?,?)")
        .run(ownerId, nom, cat.description, cat.icone, "figee", evt.id, type, instantaneEvenement(evt))).lastInsertRowid;
    })();
    enCours.set(cle, p);
    try { return await p; } finally { enCours.delete(cle); }
  }

  /* Crée (si besoin) les listes de base d'un événement — appelée à la création de l'événement. */
  async function assurerDossier(evenementId) {
    const evt = await chargerEvenement(evenementId);
    if (!evt || !evt.owner_user_id) return null;
    const ids = {};
    for (const t of ["inscrits", "presents"]) ids[t] = await assurerListe(evt, evt.owner_user_id, t);
    return { evenement: evt, listes: ids };
  }

  /* Ajoute ou met à jour un contact (dédoublonné par compte, sinon e-mail, sinon téléphone). */
  async function upsertContact(listeId, c) {
    const nomComplet = [c.prenom, c.nom_famille].filter(Boolean).join(" ") || c.nom || "";
    let ex = null;
    if (c.user_id) ex = await db.prepare("SELECT id FROM listes_diffusion_contacts WHERE liste_id=? AND user_id=?").get(listeId, c.user_id);
    if (!ex && c.email) ex = await db.prepare("SELECT id FROM listes_diffusion_contacts WHERE liste_id=? AND LOWER(email)=LOWER(?)").get(listeId, c.email);
    if (!ex && !c.email && c.telephone) ex = await db.prepare("SELECT id FROM listes_diffusion_contacts WHERE liste_id=? AND telephone=?").get(listeId, c.telephone);
    const donnees = c.donnees ? JSON.stringify(c.donnees) : null;
    if (ex) {
      await db.prepare(`UPDATE listes_diffusion_contacts SET nom=?, prenom=COALESCE(?,prenom), nom_famille=COALESCE(?,nom_famille), telephone=COALESCE(?,telephone),
          adresse=COALESCE(?,adresse), code_postal=COALESCE(?,code_postal), ville=COALESCE(?,ville), pays=COALESCE(?,pays), donnees_json=COALESCE(?,donnees_json),
          user_id=COALESCE(user_id,?), email=CASE WHEN email IS NULL OR email='' THEN ? ELSE email END WHERE id=?`)
        .run(nomComplet, c.prenom || null, c.nom_famille || null, c.telephone || null, c.adresse || null, c.code_postal || null, c.ville || null, c.pays || null, donnees, c.user_id || null, c.email || "", ex.id);
      return ex.id;
    }
    return (await db.prepare(`INSERT INTO listes_diffusion_contacts (liste_id,user_id,email,telephone,nom,prenom,nom_famille,adresse,code_postal,ville,pays,donnees_json,created_at)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,datetime('now'))`)
      .run(listeId, c.user_id || null, c.email || "", c.telephone || null, nomComplet, c.prenom || null, c.nom_famille || null, c.adresse || null, c.code_postal || null, c.ville || null, c.pays || null, donnees)).lastInsertRowid;
  }

  async function retirerContact(listeId, c) {
    if (c.user_id) await db.prepare("DELETE FROM listes_diffusion_contacts WHERE liste_id=? AND user_id=?").run(listeId, c.user_id);
    else if (c.email) await db.prepare("DELETE FROM listes_diffusion_contacts WHERE liste_id=? AND LOWER(email)=LOWER(?)").run(listeId, c.email);
    else if (c.telephone) await db.prepare("DELETE FROM listes_diffusion_contacts WHERE liste_id=? AND telephone=?").run(listeId, c.telephone);
  }

  /* Événement auquel se rattache une inscription : celui qu'elle porte, sinon le premier lié à sa fiche. */
  async function evenementDeInscription(insc) {
    let eid = insc.evenement_id;
    if (!eid) eid = (await db.prepare("SELECT evenement_id FROM insc_fiches_evenements WHERE fiche_id=? ORDER BY id ASC LIMIT 1").get(insc.fiche_id))?.evenement_id;
    return eid ? chargerEvenement(eid) : null;
  }

  /* Recopie une inscription dans les listes de son événement (inscrits / liste d'attente / présents)
     ET complète le contact de la liste Réseau Pro de sa fiche. Idempotente : peut être rappelée à
     chaque changement de statut. Ne lève jamais d'exception vers l'appelant. */
  async function synchroniserInscription(inscriptionId) {
    try {
      const insc = await db.prepare("SELECT * FROM insc_inscriptions WHERE id=?").get(inscriptionId);
      if (!insc) return false;
      const fiche = await db.prepare("SELECT id, nom, owner_user_id, reseau_pro_liste_id FROM insc_fiches WHERE id=?").get(insc.fiche_id);
      const type = await db.prepare("SELECT id, label FROM insc_types WHERE id=?").get(insc.type_id);
      const evt = await evenementDeInscription(insc);
      const champs = await db.prepare("SELECT nom, libelle, type_champ FROM insc_champs WHERE type_id=? ORDER BY position ASC, id ASC").all(insc.type_id);
      const coord = coordonneesDepuisInscription({ insc, champs, reponses: parserJson(insc.reponses_json, {}) });
      const contact = { user_id: insc.user_id || null, ...coord, donnees: instantane({ insc, type, fiche, evenement: evt, coordonnees: coord }) };
      if (!contact.email && !contact.telephone && !contact.user_id) return false;
      if (insc.statut === "annule") {
        // Une personne qui annule reste joignable (elle l'a été) : on met seulement son statut à jour.
        if (fiche && fiche.reseau_pro_liste_id) await majSiPresent(fiche.reseau_pro_liste_id, contact);
        if (evt && evt.owner_user_id) for (const t of Object.keys(CATEGORIES)) await majSiPresent(await idListe(evt, t), contact);
        return true;
      }
      if (fiche && fiche.reseau_pro_liste_id) await upsertContact(fiche.reseau_pro_liste_id, contact);
      if (!evt || !evt.owner_user_id) return true;
      const attente = insc.statut === "liste_attente";
      const entree = insc.statut === "present" || !!(await db.prepare("SELECT id FROM insc_checkins WHERE inscription_id=? AND resultat='accepted' AND direction='entree' LIMIT 1").get(insc.id));
      if (attente) {
        await upsertContact(await assurerListe(evt, evt.owner_user_id, "attente"), contact);
      } else {
        await upsertContact(await assurerListe(evt, evt.owner_user_id, "inscrits"), contact);
        const idAttente = await idListe(evt, "attente");
        if (idAttente) await retirerContact(idAttente, contact);
        if (entree) await upsertContact(await assurerListe(evt, evt.owner_user_id, "presents"), contact);
      }
      return true;
    } catch (e) { log(e, "synchroniserInscription"); return false; }
  }

  async function idListe(evt, type) {
    return (await db.prepare("SELECT id FROM listes_diffusion WHERE proprietaire_id=? AND evenement_id=? AND type_liste=?").get(evt.owner_user_id, evt.id, type))?.id || null;
  }
  async function majSiPresent(listeId, contact) {
    if (listeId) await db.prepare("UPDATE listes_diffusion_contacts SET donnees_json=? WHERE liste_id=? AND (user_id=? OR (? <> '' AND LOWER(email)=LOWER(?)))")
      .run(JSON.stringify(contact.donnees), listeId, contact.user_id || -1, contact.email || "", contact.email || "");
  }

  /* Rattrapage à l'ouverture de l'espace : crée le dossier de chaque événement du compte (y compris
     ceux créés avant cette fonction ou par un autre chemin) et reporte les inscrits manquants. */
  async function rattraperProprietaire(ownerId) {
    const evts = await db.prepare("SELECT id FROM evenements WHERE owner_user_id=? ORDER BY id DESC LIMIT 300").all(ownerId);
    for (const e of evts) {
      try {
        const d = await assurerDossier(e.id);
        if (!d) continue;
        const attendus = (await db.prepare(`SELECT COUNT(DISTINCT COALESCE(CAST(user_id AS TEXT), LOWER(email), telephone, CAST(id AS TEXT))) n FROM insc_inscriptions
            WHERE statut NOT IN ('annule','liste_attente') AND statut_paiement IN ('non_concerne','paye')
              AND (evenement_id=? OR (evenement_id IS NULL AND fiche_id IN (SELECT fiche_id FROM insc_fiches_evenements WHERE evenement_id=?)))`).get(e.id, e.id))?.n || 0;
        const presents = (await db.prepare("SELECT COUNT(*) n FROM listes_diffusion_contacts WHERE liste_id=?").get(d.listes.inscrits))?.n || 0;
        if (Number(presents) >= Number(attendus)) continue;
        const lignes = await db.prepare(`SELECT id FROM insc_inscriptions
            WHERE statut_paiement IN ('non_concerne','paye') AND (evenement_id=? OR (evenement_id IS NULL AND fiche_id IN (SELECT fiche_id FROM insc_fiches_evenements WHERE evenement_id=?)))
            ORDER BY id ASC LIMIT 5000`).all(e.id, e.id);
        for (const l of lignes) await synchroniserInscription(l.id);
      } catch (err) { log(err, "rattraperProprietaire#" + e.id); }
    }
  }

  /* Dossiers du compte : un par événement (existant ou supprimé), avec le nombre de contacts de chaque liste. */
  async function listerDossiers(ownerId) {
    const lignes = await db.prepare(`SELECT l.id, l.evenement_id, l.type_liste, l.nom, l.evenement_json, l.updated_at, l.archived,
        (SELECT COUNT(*) FROM listes_diffusion_contacts c WHERE c.liste_id=l.id) AS nb_contacts
        FROM listes_diffusion l WHERE l.proprietaire_id=? AND l.evenement_id IS NOT NULL ORDER BY l.evenement_id DESC, l.id ASC`).all(ownerId);
    const dossiers = new Map();
    for (const l of lignes) {
      if (!dossiers.has(l.evenement_id)) dossiers.set(l.evenement_id, { evenement_id: l.evenement_id, snapshot: parserJson(l.evenement_json, {}), listes: [] });
      const d = dossiers.get(l.evenement_id);
      if (!d.snapshot || !d.snapshot.titre) d.snapshot = parserJson(l.evenement_json, {});
      d.listes.push({ id: l.id, type_liste: l.type_liste, nom: l.nom, nb_contacts: Number(l.nb_contacts) || 0, icone: (CATEGORIES[l.type_liste] || {}).icone || "📋", ordre: (CATEGORIES[l.type_liste] || {}).ordre || 9 });
    }
    const out = [];
    for (const d of dossiers.values()) {
      const vivant = await chargerEvenement(d.evenement_id);
      const evt = vivant ? { titre: vivant.titre, date_evt: vivant.date_evt, heure_debut: vivant.heure_debut, lieu: vivant.lieu, ville: vivant.ville, pays: vivant.pays, image_url: vivant.image_url } : d.snapshot;
      d.listes.sort((a, b) => a.ordre - b.ordre);
      out.push({ evenement_id: d.evenement_id, evenement: evt, supprime: !vivant, listes: d.listes, nb_contacts: d.listes.reduce((n, l) => n + (l.type_liste === "inscrits" ? l.nb_contacts : 0), 0) });
    }
    out.sort((a, b) => String(b.evenement.date_evt || "").localeCompare(String(a.evenement.date_evt || "")));
    return out;
  }

  /* Contacts d'une liste, enrichis (profil public du compte lié) puis mis à plat. */
  async function contactsDeListe(listeId) {
    const lignes = await db.prepare(`SELECT c.id, c.user_id, c.email, c.telephone, c.nom, c.prenom, c.nom_famille, c.adresse, c.code_postal, c.ville, c.pays, c.donnees_json, c.created_at,
        u.nom AS nom_plateforme, u.prenom AS prenom_plateforme, u.email AS email_plateforme, u.photo_url, u.role, u.pays AS pays_plateforme, u.ville AS ville_plateforme
        FROM listes_diffusion_contacts c LEFT JOIN users u ON u.id = c.user_id WHERE c.liste_id=? ORDER BY COALESCE(c.nom_famille, u.nom, c.nom) ASC`).all(listeId);
    // Pays / ville du profil : visibles dans l'annuaire, utilisés seulement faute d'une valeur donnée à l'inscription.
    const plats = lignes.map(l => aplatirContact({ ...l, ...lieuAvecRepli(l) }));
    return { plats, colonnes: colonnesVisibles(plats) };
  }

  /* Fiche complète d'un contact + listes de ce même compte où il figure aussi. */
  async function ficheContact(contactId, ownerId) {
    const l = await db.prepare(`SELECT c.*, u.nom AS nom_plateforme, u.prenom AS prenom_plateforme, u.email AS email_plateforme, u.photo_url, u.role, u.pays AS pays_plateforme, u.ville AS ville_plateforme,
        li.nom AS liste_nom, li.id AS liste_id_ok, li.type_liste, li.evenement_id
        FROM listes_diffusion_contacts c JOIN listes_diffusion li ON li.id=c.liste_id LEFT JOIN users u ON u.id=c.user_id
        WHERE c.id=? AND li.proprietaire_id=?`).get(contactId, ownerId);
    if (!l) return null;
    const plat = aplatirContact({ ...l, ...lieuAvecRepli(l) });
    const memes = l.user_id
      ? await db.prepare("SELECT li.id, li.nom, li.type_liste, li.evenement_id FROM listes_diffusion_contacts c JOIN listes_diffusion li ON li.id=c.liste_id WHERE li.proprietaire_id=? AND c.user_id=? ORDER BY li.id")
          .all(ownerId, l.user_id)
      : (l.email ? await db.prepare("SELECT li.id, li.nom, li.type_liste, li.evenement_id FROM listes_diffusion_contacts c JOIN listes_diffusion li ON li.id=c.liste_id WHERE li.proprietaire_id=? AND LOWER(c.email)=LOWER(?) ORDER BY li.id").all(ownerId, l.email) : []);
    return { contact: plat, liste: { id: l.liste_id_ok, nom: l.liste_nom, type_liste: l.type_liste, evenement_id: l.evenement_id }, autres_listes: memes.filter(m => Number(m.id) !== Number(l.liste_id_ok)) };
  }

  /* Cette personne est-elle inscrite à un événement (ou une fiche) de cet organisateur ? Si oui, il peut
     lui écrire directement : l'inscription vaut autorisation de contact (demande explicite 2026-12-10). */
  async function estParticipantDe(organisateurId, cibleId) {
    if (!organisateurId || !cibleId) return false;
    const r = await db.prepare(`SELECT c.id FROM listes_diffusion_contacts c JOIN listes_diffusion l ON l.id=c.liste_id
        WHERE l.proprietaire_id=? AND c.user_id=? AND l.type_liste IS NOT NULL LIMIT 1`).get(organisateurId, cibleId);
    return !!r;
  }

  /* Rattrapage unique : les listes Réseau Pro de fiches déjà existantes reçoivent leur marqueur 'fiche'. */
  async function marquerListesDeFiches() {
    try { await db.prepare("UPDATE listes_diffusion SET type_liste='fiche' WHERE type_liste IS NULL AND id IN (SELECT reseau_pro_liste_id FROM insc_fiches WHERE reseau_pro_liste_id IS NOT NULL)").run(); }
    catch (e) { log(e, "marquerListesDeFiches"); }
  }

  return { assurerDossier, assurerListe, synchroniserInscription, rattraperProprietaire, listerDossiers, contactsDeListe, ficheContact, estParticipantDe, marquerListesDeFiches, upsertContact };
}

module.exports = {
  CATEGORIES, STATUTS, PAIEMENTS, ROLES,
  valeurLisible, typeDeChamp, coordonneesDepuisInscription, instantane, aplatirContact, colonnesVisibles, lignesCsv, csvTexte, cellulePrudente,
  creer,
};
