/* ═══════════════════════════════════════════════════════════════════════════════════════
   server/environnement.js — « suis-je en production ? », déclaré au lieu d'être deviné

   Le code déduisait la production de la présence de process.env.VERCEL. Cette déduction est
   juste tant que l'hébergeur est Vercel, et fausse partout ailleurs — Docker, VPS, machine de
   préproduction. Le cas le plus coûteux :

       function paiementSimule() { return process.env.FORMATION_PAIEMENT_SIMULE === "1" && !process.env.VERCEL; }
       // Jamais actif sur Vercel (production), quoi qu'on y configure.

   Le commentaire dit vrai… sur Vercel. Hors Vercel, la garantie disparaît : si la variable
   traîne dans l'environnement, les paiements de formation sont SIMULÉS EN PRODUCTION — les
   accès s'ouvrent sans qu'un centime soit encaissé.

   D'où une variable déclarative, ENVIRONNEMENT, qui dit les choses au lieu de les laisser
   deviner :

       ENVIRONNEMENT=production      le vrai site, celui qui encaisse
       ENVIRONNEMENT=preproduction   l'URL de test : tout est neutralisé, rien ne sort
       ENVIRONNEMENT=developpement   un poste de travail
       ENVIRONNEMENT=test            la suite de tests

   Tant qu'elle n'est pas posée, la déduction historique s'applique : le comportement actuel
   est donc strictement inchangé. Elle devient indispensable le jour où la plateforme tourne
   ailleurs que sur Vercel — c'est-à-dire sur le VPS, et dès la préproduction Docker, qui
   tourne en NODE_ENV=production tout en devant neutraliser paiements, e-mails et IA.
   ═══════════════════════════════════════════════════════════════════════════════════════ */

const PRODUCTION = 'production';
const CONNUS = [PRODUCTION, 'preproduction', 'developpement', 'test'];

let dejaPrevenu = false;

function nom() {
  const brut = String(process.env.ENVIRONNEMENT || '').trim().toLowerCase();
  if (CONNUS.includes(brut)) return brut;

  if (brut && !dejaPrevenu) {
    dejaPrevenu = true;
    console.warn(`[environnement] ENVIRONNEMENT="${brut}" inconnu, ignoré. Valeurs admises : ${CONNUS.join(', ')}.`);
  }

  /* Déduction historique — conservée telle quelle pour ne rien changer tant que la variable
     n'est pas posée. En son absence, Vercel et NODE_ENV restent les seuls indices disponibles. */
  return (process.env.VERCEL || process.env.NODE_ENV === PRODUCTION) ? PRODUCTION : 'developpement';
}

const estProduction = () => nom() === PRODUCTION;

/* Une neutralisation — paiement simulé, IA fausse, téléversement feint — ne doit JAMAIS
   s'appliquer en production, quoi qu'on configure. C'est le seul garde-fou qui compte : la
   variable de neutralisation elle-même peut parfaitement traîner dans un environnement par
   simple report de configuration. */
const neutralisationAutorisee = () => !estProduction();

module.exports = { nom, estProduction, neutralisationAutorisee, CONNUS };
