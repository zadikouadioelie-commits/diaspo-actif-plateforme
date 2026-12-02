/* ═══════════════════════════════════════════════════════════════════
   server/insc-export.js — « Exporter les inscrits » d'une fiche d'inscription (2026-12-02).

   Demande : extraire, sous forme de fiche partageable par e-mail, les informations des inscrits —
   un par un, par type d'inscription ou tous ensemble — avec nom, prénom, adresse e-mail, adresse
   postale, téléphone et toutes les informations disponibles, classées par colonnes, plus un récapitulatif.

   Ce module ne touche ni à la base ni au réseau : il reçoit des lignes déjà lues et rend des tableaux,
   du CSV et du HTML (Excel, page imprimable, corps d'e-mail). Les routes sont dans server/index.js.

   Ce qui est exporté : ce que la personne a donné en s'inscrivant (nom, prénom, e-mail, téléphone, réponses
   au formulaire — dont l'adresse postale quand le formulaire la demande) + l'état de son inscription.
   De son compte Diaspo'Actif, seules la ville et le pays sont repris (déjà visibles sur un profil) ; la rue,
   le code postal et la date de naissance du profil ne sont JAMAIS exportés sans que la personne les ait
   donnés dans le formulaire.
   ═══════════════════════════════════════════════════════════════════ */
"use strict";

const STATUT_LABELS = { inscrit: "En attente de validation", confirme: "Confirmée", present: "Présent", absent: "Absent", annule: "Annulée", liste_attente: "Liste d'attente" };
const PAIEMENT_LABELS = { non_concerne: "Sans paiement", non_paye: "Non payé", en_attente: "Paiement en attente", paye: "Payé", echec: "Paiement échoué", rembourse: "Remboursé", partiellement_rembourse: "Partiellement remboursé", litige: "Litige", annule: "Paiement annulé" };

const norm = (s) => String(s == null ? "" : s).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const echap = (v) => String(v == null ? "" : v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/* Libellés qui décrivent une adresse postale : leurs colonnes viennent juste après le téléphone. */
const RE_ADRESSE = /\b(adresse|rue|code postal|cp|ville|commune|pays|region|quartier|departement)\b/;

function dateFr(v) {
  if (!v) return "";
  let s = String(v);
  if (!/[zZ]|[+-]\d\d:?\d\d$/.test(s)) s = s.replace(" ", "T") + "Z";
  const d = new Date(s);
  return isNaN(d.getTime()) ? String(v) : d.toLocaleDateString("fr-FR", { timeZone: "Europe/Paris" });
}
function heureFr(v) {
  if (!v) return "";
  let s = String(v);
  if (!/[zZ]|[+-]\d\d:?\d\d$/.test(s)) s = s.replace(" ", "T") + "Z";
  const d = new Date(s);
  return isNaN(d.getTime()) ? "" : d.toLocaleString("fr-FR", { timeZone: "Europe/Paris", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

/* Une réponse de formulaire → un texte lisible dans une cellule. */
function formaterReponse(v) {
  if (v == null || v === "") return "";
  if (Array.isArray(v)) {
    return v.map((e) => {
      if (e && typeof e === "object") return e.titre ? `${e.titre}${e.url ? " (" + e.url + ")" : ""}` : (e.libelle || e.nom || JSON.stringify(e));
      return String(e);
    }).join(" ; ");
  }
  if (typeof v === "boolean") return v ? "Oui" : "Non";
  if (typeof v === "object") return v.titre || v.libelle || JSON.stringify(v);
  return String(v);
}

/* ── Construction du tableau ─────────────────────────────────────────
   inscriptions : lignes insc_inscriptions (+ type_label, evenement_titre)
   types        : [{ id, label, champs: [{ nom, libelle, position }] }]
   comptes      : { [user_id]: { ville, pays } }
   scans        : { [inscription_id]: { entree, derniere } }  (derniere = 'entree' | 'sortie')            */
function construire({ fiche, inscriptions, types, comptes, scans }) {
  comptes = comptes || {}; scans = scans || {};
  const champsParType = {};
  (types || []).forEach((t) => { champsParType[t.id] = {}; (t.champs || []).forEach((c) => { champsParType[t.id][c.nom] = c; }); });

  /* Colonnes « réponses » : une par libellé, dans l'ordre du formulaire ; les clés sans question connue (fichier importé) en dernier. */
  const colonnes = []; const parCle = new Map();
  const ajouterColonne = (label) => {
    const cle = norm(label) || label;
    if (!parCle.has(cle)) { parCle.set(cle, colonnes.length); colonnes.push({ cle, label: String(label) }); }
    return cle;
  };
  const typesUtiles = new Set(inscriptions.map((i) => Number(i.type_id)));
  (types || []).filter((t) => typesUtiles.has(Number(t.id))).forEach((t) => {
    [...(t.champs || [])].sort((a, b) => (a.position || 0) - (b.position || 0)).forEach((c) => ajouterColonne(c.libelle || c.nom));
  });
  const lignesReponses = inscriptions.map((i) => {
    let rep = {}; try { rep = JSON.parse(i.reponses_json || "{}") || {}; } catch (e) { rep = {}; }
    const out = {};
    Object.entries(rep).forEach(([k, v]) => {
      const c = (champsParType[i.type_id] || {})[k];
      const cle = ajouterColonne(c ? (c.libelle || c.nom) : k);
      const txt = formaterReponse(v);
      if (txt !== "") out[cle] = out[cle] ? out[cle] + " ; " + txt : txt;
    });
    return out;
  });
  /* On n'affiche que les colonnes réellement remplies pour au moins une personne. */
  const remplies = colonnes.filter((c) => lignesReponses.some((r) => r[c.cle] !== undefined));
  const colAdresse = remplies.filter((c) => RE_ADRESSE.test(c.cle));
  const colAutres = remplies.filter((c) => !RE_ADRESSE.test(c.cle));
  const aVille = colAdresse.some((c) => /\bville|commune\b/.test(c.cle));
  const aPays = colAdresse.some((c) => /\bpays\b/.test(c.cle));
  const avecCompteVille = !aVille && inscriptions.some((i) => i.user_id && comptes[i.user_id] && comptes[i.user_id].ville);
  const avecComptePays = !aPays && inscriptions.some((i) => i.user_id && comptes[i.user_id] && comptes[i.user_id].pays);

  const entetes = ["Référence", "Type d'inscription", "Nom", "Prénom", "E-mail", "Téléphone"]
    .concat(colAdresse.map((c) => c.label))
    .concat(avecCompteVille ? ["Ville (compte Diaspo'Actif)"] : [])
    .concat(avecComptePays ? ["Pays (compte Diaspo'Actif)"] : [])
    .concat(colAutres.map((c) => c.label))
    .concat(["Statut", "Paiement", "Présence", "Heure d'entrée", "Événement", "Date d'inscription", "Compte Diaspo'Actif"]);

  const lignes = inscriptions.map((i, n) => {
    const rep = lignesReponses[n]; const cpt = (i.user_id && comptes[i.user_id]) || {};
    const sc = scans[i.id];
    const presence = !sc ? "Non pointé" : sc.derniere === "entree" ? "Dans la salle" : "Sorti";
    return ["" + (i.reference || ""), i.type_label || "", i.nom || "", i.prenom || "", i.email || "", i.telephone || ""]
      .concat(colAdresse.map((c) => rep[c.cle] || ""))
      .concat(avecCompteVille ? [cpt.ville || ""] : [])
      .concat(avecComptePays ? [cpt.pays || ""] : [])
      .concat(colAutres.map((c) => rep[c.cle] || ""))
      .concat([STATUT_LABELS[i.statut] || i.statut || "", PAIEMENT_LABELS[i.statut_paiement] || i.statut_paiement || "", presence, sc && sc.entree ? heureFr(sc.entree) : "", i.evenement_titre || "", dateFr(i.created_at), i.user_id ? "Oui" : "Non"]);
  });

  /* Récapitulatif : une ligne par type d'inscription + un total. */
  const recapEntetes = ["Type d'inscription", "Inscrits", "Confirmés", "En attente", "Liste d'attente", "Annulés", "Payés", "Pointés à l'entrée"];
  const groupes = new Map();
  inscriptions.forEach((i) => {
    const k = i.type_label || "Autre";
    if (!groupes.has(k)) groupes.set(k, { n: 0, ok: 0, att: 0, liste: 0, ann: 0, paye: 0, point: 0 });
    const g = groupes.get(k); g.n++;
    if (i.statut === "confirme" || i.statut === "present" || i.statut === "absent") g.ok++;
    else if (i.statut === "inscrit") g.att++;
    else if (i.statut === "liste_attente") g.liste++;
    else if (i.statut === "annule") g.ann++;
    if (i.statut_paiement === "paye") g.paye++;
    if (scans[i.id]) g.point++;
  });
  const recapLignes = [...groupes.entries()].map(([k, g]) => [k, g.n, g.ok, g.att, g.liste, g.ann, g.paye, g.point]);
  const total = recapLignes.reduce((t, l) => t.map((v, idx) => idx === 0 ? "Total" : v + l[idx]), ["Total", 0, 0, 0, 0, 0, 0, 0]);
  if (recapLignes.length > 1) recapLignes.push(total);

  return { titre: fiche && fiche.nom ? fiche.nom : "Inscrits", entetes, lignes, recapEntetes, recapLignes, nb: inscriptions.length };
}

/* ── CSV (séparateur « ; » : Excel en français l'ouvre en colonnes) ── */
function neutraliserFormule(v) {
  const s = String(v == null ? "" : v);
  if (/^[=+\-@\t\r]/.test(s) && !/^\+[\d\s().-]+$/.test(s)) return "'" + s;
  return s;
}
function versCsv(ex) {
  const cell = (v) => `"${neutraliserFormule(v).replace(/"/g, '""')}"`;
  const recap = [ex.recapEntetes, ...ex.recapLignes].map((r) => r.map(cell).join(";"));
  const detail = [ex.entetes, ...ex.lignes].map((r) => r.map(cell).join(";"));
  return "﻿" + recap.concat([""], detail).join("\r\n");
}

/* ── Excel : tableau HTML ouvert nativement par Excel ; chaque cellule est forcée en texte (zéros d'un code
   postal, « + » d'un numéro, jamais de formule). Mêmes conventions que l'export des adhérents. ── */
function tableHtml(entetes, lignes, couleur) {
  return `<table><thead><tr>${entetes.map((h) => `<th style="background:${couleur};color:#fff;font-weight:bold;padding:6px 10px;border:1px solid #ccc;">${echap(h)}</th>`).join("")}</tr></thead>
<tbody>${lignes.map((l) => `<tr>${l.map((v) => `<td style="padding:5px 10px;border:1px solid #ddd;mso-number-format:'\\@';">${echap(v)}</td>`).join("")}</tr>`).join("")}</tbody></table>`;
}
function versExcel(ex) {
  return "﻿" + `<html xmlns:x="urn:schemas-microsoft-com:office:excel"><head><meta charset="UTF-8"><style>table{border-collapse:collapse;font-family:Calibri,sans-serif;}</style></head><body>
<h2 style="font-family:Calibri,sans-serif;">Récapitulatif — ${echap(ex.titre)}</h2>
${tableHtml(ex.recapEntetes, ex.recapLignes, "#B45309")}
<br><h2 style="font-family:Calibri,sans-serif;">Liste des inscrits (${ex.nb})</h2>
${tableHtml(ex.entetes, ex.lignes, "#1B3A6B")}
</body></html>`;
}

/* ── Fiche d'une personne : tableau vertical « information / valeur », sans les cases vides. ── */
function ficheVerticale(ex, index) {
  const l = ex.lignes[index];
  return ex.entetes.map((h, k) => [h, l[k]]).filter(([, v]) => v !== "" && v != null);
}
function ficheHtml(ex, index) {
  const lignes = ficheVerticale(ex, index);
  const nom = [ex.lignes[index][3], ex.lignes[index][2]].filter(Boolean).join(" ");
  return `<h2 style="margin:0 0 4px;font-size:18px;color:#0D1B2A;">${echap(nom || "Inscrit")}</h2>
<div style="color:#64748B;font-size:12.5px;margin-bottom:12px;">${echap(ex.lignes[index][1] || "")}</div>
<table style="width:100%;border-collapse:collapse;font-size:13.5px;">${lignes.map(([h, v]) => `<tr><td style="padding:7px 10px;border-bottom:1px solid #E2E8F0;color:#64748B;width:38%;vertical-align:top;">${echap(h)}</td><td style="padding:7px 10px;border-bottom:1px solid #E2E8F0;font-weight:600;color:#0D1B2A;">${echap(v)}</td></tr>`).join("")}</table>`;
}

/* ── Page imprimable (le navigateur l'enregistre en PDF) : une fiche par personne si une seule est demandée,
   sinon récapitulatif + tableau. ── */
function versImprimable(ex) {
  const entete = `<h1>${echap(ex.titre)}</h1><p>${ex.nb} inscrit${ex.nb > 1 ? "s" : ""} — exporté le ${new Date().toLocaleDateString("fr-FR", { timeZone: "Europe/Paris" })}</p>`;
  const corps = ex.nb === 1
    ? ficheHtml(ex, 0)
    : `<h2>Récapitulatif</h2>${tableHtml(ex.recapEntetes, ex.recapLignes, "#B45309")}<h2>Liste des inscrits</h2>${tableHtml(ex.entetes, ex.lignes, "#1B3A6B")}`;
  return `<!DOCTYPE html><html lang="fr"><head><meta charset="UTF-8"><title>Inscrits — ${echap(ex.titre)}</title><style>
@page { size: A4 ${ex.nb === 1 ? "portrait" : "landscape"}; margin: 12mm; }
body{font-family:Arial,sans-serif;color:#111;font-size:${ex.nb === 1 ? 13 : 9.5}px;}
h1{font-size:17px;margin:0 0 2px;} h2{font-size:13px;margin:16px 0 6px;} p{margin:0 0 10px;color:#555;}
table{width:100%;border-collapse:collapse;} th,td{text-align:left;} td,th{word-break:break-word;}
tr:nth-child(even) td{background:#f8fafc;}
</style></head><body>${entete}${corps}<script>window.onload=function(){window.print();};</script></body></html>`;
}

/* ── Corps de l'e-mail : récapitulatif + (une personne : sa fiche ; sinon un tableau limité, la liste complète
   étant en pièce jointe). ── */
const LIGNES_MAX_MAIL = 40;
function versEmailHtml(ex, { message, expediteur } = {}) {
  const detail = ex.nb === 1
    ? ficheHtml(ex, 0)
    : `<h3 style="margin:22px 0 8px;font-size:14px;color:#0D1B2A;">Liste des inscrits</h3>
<div style="overflow-x:auto;">${tableHtml(ex.entetes, ex.lignes.slice(0, LIGNES_MAX_MAIL), "#1B3A6B").replace(/<td /g, '<td nowrap ').replace(/font-weight:bold;padding:6px 10px/g, "font-weight:bold;padding:5px 8px;font-size:11px")}</div>
${ex.nb > LIGNES_MAX_MAIL ? `<p style="color:#64748B;font-size:12px;">… et ${ex.nb - LIGNES_MAX_MAIL} autre(s) : la liste complète est dans le fichier joint.</p>` : ""}`;
  return `<!DOCTYPE html><html lang="fr"><head><meta charset="UTF-8"></head><body style="margin:0;padding:0;background:#F0F4FF;font-family:Inter,Arial,sans-serif;">
<div style="max-width:760px;margin:30px auto;background:#fff;border-radius:16px;overflow:hidden;">
  <div style="background:linear-gradient(135deg,#0D1B2A,#1B3A6B);padding:26px;text-align:center;"><div style="font-size:24px;font-weight:900;color:#fff;">DIASPO'ACTIF</div><div style="color:rgba(255,255,255,.65);font-size:12.5px;margin-top:4px;">Fiche des inscrits</div></div>
  <div style="padding:26px 28px;">
    <h1 style="margin:0 0 4px;font-size:19px;color:#0D1B2A;">${echap(ex.titre)}</h1>
    <p style="margin:0 0 14px;color:#64748B;font-size:13px;">${ex.nb} inscrit${ex.nb > 1 ? "s" : ""}${expediteur ? " — partagé par " + echap(expediteur) : ""}</p>
    ${message ? `<div style="background:#F8FAFF;border-left:3px solid #2563EB;padding:12px 14px;margin:0 0 16px;font-size:13.5px;line-height:1.6;color:#334155;white-space:pre-line;">${echap(message)}</div>` : ""}
    <h3 style="margin:0 0 8px;font-size:14px;color:#0D1B2A;">Récapitulatif</h3>
    ${tableHtml(ex.recapEntetes, ex.recapLignes, "#B45309")}
    ${detail}
    <p style="color:#94A3B8;font-size:11.5px;line-height:1.6;margin:22px 0 0;">Le fichier Excel et le fichier CSV joints contiennent toutes les informations, classées par colonnes. Ces données personnelles sont confidentielles : ne les transmettez qu'aux personnes qui en ont besoin pour l'organisation de l'événement.</p>
  </div>
</div></body></html>`;
}

function nomFichier(ex, extension) {
  const base = norm(ex.titre).replace(/\s+/g, "-").slice(0, 50) || "inscrits";
  return `inscrits-${base}-${new Date().toISOString().slice(0, 10)}.${extension}`;
}

module.exports = { construire, versCsv, versExcel, versImprimable, versEmailHtml, ficheVerticale, nomFichier, formaterReponse, neutraliserFormule, STATUT_LABELS, PAIEMENT_LABELS };
