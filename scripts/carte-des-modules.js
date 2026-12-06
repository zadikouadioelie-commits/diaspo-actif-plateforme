#!/usr/bin/env node
/* ═════════════════════════════════════════════════════════════════════
   scripts/carte-des-modules.js — range, liste et exporte le code de Diaspo'Actif PAR MODULE (2026-12-06)
   Les modules sont définis dans scripts/modules-config.js.

   Usage :
     node scripts/carte-des-modules.js                  → régénère docs/CARTE-DES-MODULES.md (carte lisible, à relire / à donner à l'informaticien)
     node scripts/carte-des-modules.js --verifier       → code de sortie 1 s'il reste des fichiers non rangés (utilisé par tests/carte-des-modules.test.js)
     node scripts/carte-des-modules.js --export <dossier>
                                                        → copie le projet par module : <dossier>/<module>/{pages,interface,serveur,tests,docs,autres}/…
                                                          (COPIE : le code du site, lui, reste à sa place pour ne rien casser)
   ═════════════════════════════════════════════════════════════════════ */
"use strict";
const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const { MODULES: MODULES_BRUTS, moduleDe } = require("./modules-config");
const MODULES = [...MODULES_BRUTS].sort((a, b) => a.id.localeCompare(b.id));   /* affichage dans l'ordre des numéros */

const RACINE = path.join(__dirname, "..");

/* Fichiers du dépôt : suivis par git + nouveaux non ignorés (donc le travail en cours est vérifié aussi). */
function fichiers() {
  const sortie = execFileSync("git", ["ls-files", "-co", "--exclude-standard", "-z"], { cwd: RACINE, maxBuffer: 64 * 1024 * 1024 }).toString("utf8");
  return [...new Set(sortie.split("\0").filter(Boolean))].filter((f) => fs.existsSync(path.join(RACINE, f))).sort();
}

/* Sous-dossier du module où range l'export : pour s'y retrouver d'un coup d'œil. */
function rubrique(f) {
  if (/^(server|api)\//.test(f)) return "serveur";
  if (/^tests\//.test(f)) return "tests";
  if (/^(docs)\//.test(f) || /\.md$/.test(f)) return "docs";
  if (/^assets\//.test(f)) return "interface";
  if (/^[^/]+\.html$/.test(f) || /^(exemples-boutiques|maquettes-design|design-demos)\//.test(f)) return "pages";
  return "autres";
}
const TITRES = { pages: "Pages (ce que voit la personne)", interface: "Interface : scripts, styles, images (assets/)", serveur: "Serveur : routes et logique (server/, api/)", tests: "Tests automatiques", docs: "Documentation", autres: "Configuration et outils" };

function classer(liste) {
  const parModule = new Map(MODULES.map((m) => [m.id, []]));
  const nonRanges = [];
  for (const f of liste) {
    const m = moduleDe(f);
    if (m === null) continue;
    if (m === undefined) { nonRanges.push(f); continue; }
    parModule.get(m.id).push(f);
  }
  return { parModule, nonRanges };
}

function carteMarkdown(liste) {
  const { parModule, nonRanges } = classer(liste);
  const total = [...parModule.values()].reduce((n, l) => n + l.length, 0);
  const L = [];
  L.push("# Carte des modules de Diaspo'Actif", "");
  L.push("> Fichier **généré** par `node scripts/carte-des-modules.js` — ne pas le modifier à la main : modifiez `scripts/modules-config.js`, puis relancez la commande.", "");
  L.push(`Le code du site est « à plat » (pages à la racine, \`assets/\`, \`server/\`, \`tests/\`) : c'est ce qui permet au site de fonctionner. Cette carte range **chacun des ${total} fichiers** dans **un module de travail**. `
    + "Pour obtenir un dossier trié par module (copie), lancer : `node scripts/carte-des-modules.js --export <dossier>`.", "");
  L.push("## Les modules", "", "| Module | Contenu | Fichiers |", "|---|---|---:|");
  for (const m of MODULES) L.push(`| [${m.id} — ${m.nom}](#${m.id}) | ${m.desc} | ${parModule.get(m.id).length} |`);
  if (nonRanges.length) L.push(`| ⚠️ Non rangés | à ranger : ajouter une règle dans \`scripts/modules-config.js\` | ${nonRanges.length} |`);
  L.push("");
  for (const m of MODULES) {
    const fs_ = parModule.get(m.id);
    L.push(`<a id="${m.id}"></a>`, `## ${m.id} — ${m.nom}`, "", m.desc, "", `${fs_.length} fichiers.`, "");
    const rub = {};
    for (const f of fs_) (rub[rubrique(f)] ||= []).push(f);
    for (const r of ["pages", "interface", "serveur", "tests", "docs", "autres"]) {
      if (!rub[r]) continue;
      L.push(`<details><summary><b>${TITRES[r]}</b> — ${rub[r].length}</summary>`, "", ...rub[r].map((f) => `- \`${f}\``), "", "</details>", "");
    }
  }
  if (nonRanges.length) {
    L.push("## ⚠️ Fichiers non rangés", "", "Ajouter une règle dans `scripts/modules-config.js` :", "", ...nonRanges.map((f) => `- \`${f}\``), "");
  }
  return L.join("\n");
}

function exporter(liste, dossier) {
  const cible = path.resolve(dossier);
  if (cible.startsWith(path.resolve(RACINE) + path.sep)) throw new Error("L'export doit être EN DEHORS du dépôt (sinon il serait pris pour du code).");
  const { parModule, nonRanges } = classer(liste);
  fs.mkdirSync(cible, { recursive: true });
  let n = 0;
  for (const m of MODULES) {
    const dm = path.join(cible, m.id);
    fs.rmSync(dm, { recursive: true, force: true });          /* uniquement les dossiers de module qu'on régénère */
    const fs_ = parModule.get(m.id);
    if (!fs_.length) continue;
    for (const f of fs_) {
      const dest = path.join(dm, rubrique(f), f);
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.copyFileSync(path.join(RACINE, f), dest); n++;
    }
    const rub = {};
    for (const f of fs_) (rub[rubrique(f)] ||= []).push(f);
    const lisezmoi = [`# ${m.id} — ${m.nom}`, "", m.desc, "", `${fs_.length} fichiers (copie du dépôt : le code qui tourne est dans \`diaspoactif-site/\`).`, ""];
    for (const r of ["pages", "interface", "serveur", "tests", "docs", "autres"]) if (rub[r]) lisezmoi.push(`## ${TITRES[r]}`, "", ...rub[r].map((f) => `- ${f}`), "");
    fs.writeFileSync(path.join(dm, "LISEZ-MOI.md"), lisezmoi.join("\n"), "utf8");
  }
  return { n, nonRanges };
}

if (require.main === module) {
  const args = process.argv.slice(2);
  const liste = fichiers();
  if (args.includes("--verifier")) {
    const { nonRanges } = classer(liste);
    if (nonRanges.length) { console.error("Fichiers non rangés dans un module (ajouter une règle dans scripts/modules-config.js) :\n" + nonRanges.map((f) => "  - " + f).join("\n")); process.exit(1); }
    console.log("Tous les fichiers sont rangés dans un module (" + liste.length + ").");
  } else if (args.includes("--export")) {
    const d = args[args.indexOf("--export") + 1];
    if (!d) { console.error("Indiquez le dossier : --export <dossier>"); process.exit(2); }
    const r = exporter(liste, d);
    console.log(`Export terminé : ${r.n} fichiers copiés dans ${path.resolve(d)}` + (r.nonRanges.length ? ` — ATTENTION ${r.nonRanges.length} fichiers non rangés (non copiés).` : ""));
  } else {
    const md = carteMarkdown(liste);
    fs.mkdirSync(path.join(RACINE, "docs"), { recursive: true });
    fs.writeFileSync(path.join(RACINE, "docs", "CARTE-DES-MODULES.md"), md, "utf8");
    const { parModule, nonRanges } = classer(liste);
    for (const m of MODULES) console.log(String(parModule.get(m.id).length).padStart(5), m.id);
    console.log(String(nonRanges.length).padStart(5), "NON RANGÉS");
  }
}

module.exports = { fichiers, classer, carteMarkdown, exporter, rubrique };
