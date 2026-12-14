"use strict";
/* Aperçu de lien d'une publication partagée (WhatsApp, statut, Facebook…) — 2026-12-14, demande explicite :
   « quand je partage une actualité en texte, je veux un aperçu avec le nom du compte qui l'a créée, une invitation à découvrir et un
   aperçu du contenu ». L'image (miniature de l'élément) n'est PAS touchée ici : voir urlApercuPost() dans server/index.js. */

const MAX_TITRE = 90;      // au-delà, WhatsApp coupe le titre
const MAX_NOM = 40;        // un nom de structure très long ne doit pas manger tout le titre
const MAX_DESCRIPTION = 200;

/* Texte brut : sans balises, sans marques de mise en forme, espaces simplifiés. */
function texteBrut(s) {
  return String(s == null ? "" : s)
    .replace(/<[^>]*>/g, " ").replace(/&nbsp;/g, " ").replace(/\*\*|__|`/g, "")
    .replace(/\s+/g, " ").trim();
}

/* « Nom du compte vous invite à découvrir son actualité : titre » — le titre est raccourci (avec …) pour que l'ensemble tienne en MAX_TITRE. */
function titreApercuPublication(auteur, titre) {
  let nom = texteBrut(auteur) || "Diaspo'Actif";
  if (nom.length > MAX_NOM) nom = nom.slice(0, MAX_NOM - 1).trimEnd() + "…";
  const debut = `${nom} vous invite à découvrir son actualité`;
  const t = texteBrut(titre);
  const place = MAX_TITRE - debut.length - 3;   // 3 = « : » entouré d'espaces
  if (!t || place < 15) return debut;
  return `${debut} : ${t.length > place ? t.slice(0, place - 1).trimEnd() + "…" : t}`;
}

/* Début du texte, sans répéter le titre quand la publication commence par lui. */
function descriptionApercuPublication(corps, titre) {
  const t = texteBrut(titre);
  let reste = texteBrut(corps);
  if (t && reste.startsWith(t)) reste = reste.slice(t.length).trim();
  if (reste.length > MAX_DESCRIPTION) reste = reste.slice(0, MAX_DESCRIPTION - 1).trimEnd() + "…";
  return reste || "Une publication sur Diaspo'Actif, la plateforme mondiale de la diaspora engagée.";
}

module.exports = { texteBrut, titreApercuPublication, descriptionApercuPublication, MAX_TITRE, MAX_DESCRIPTION };
