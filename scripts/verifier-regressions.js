#!/usr/bin/env node
// ============================================================================
// DIASPO'ACTIF — détection de régressions dans la suite de tests
//
// Le dépôt porte 73 échecs préexistants (voir tests/ECHECS-CONNUS.txt). Sans
// outil, impossible de distinguer « j'ai cassé quelque chose » de « c'était
// déjà rouge ». Ce script compare les NOMS des tests en échec à la référence.
//
// Usage :
//   node --test --test-concurrency=1 "tests/**/*.test.js" > sortie.txt 2>&1
//   node scripts/verifier-regressions.js sortie.txt
//
// Codes de sortie :
//   0  aucune régression (des tests réparés sont seulement signalés)
//   1  RÉGRESSION — au moins un échec absent de la référence
//   2  sortie illisible (suite interrompue, format inattendu)
// ============================================================================
"use strict";

const fs = require("node:fs");
const path = require("node:path");

const REFERENCE = path.join(__dirname, "..", "tests", "ECHECS-CONNUS.txt");

const rouge = (s) => `\x1b[31m${s}\x1b[0m`;
const vert = (s) => `\x1b[32m${s}\x1b[0m`;
const jaune = (s) => `\x1b[33m${s}\x1b[0m`;
const gras = (s) => `\x1b[1m${s}\x1b[0m`;

function lireReference() {
  if (!fs.existsSync(REFERENCE)) {
    console.error(rouge(`Référence introuvable : ${REFERENCE}`));
    process.exit(2);
  }
  return new Set(
    fs.readFileSync(REFERENCE, "utf8")
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l && !l.startsWith("#"))
  );
}

/* Le reporter `spec` répète TOUS les échecs en détail après le résumé
   (`ℹ tests N`). Ne lire que la zone inline, sinon chaque échec compte double. */
function lireEchecs(fichier) {
  if (!fs.existsSync(fichier)) {
    console.error(rouge(`Fichier de sortie introuvable : ${fichier}`));
    process.exit(2);
  }
  const lignes = fs.readFileSync(fichier, "utf8").split(/\r?\n/);

  const iResume = lignes.findIndex((l) => /^\s*ℹ\s+tests\s+\d+/.test(l));
  if (iResume === -1) {
    console.error(rouge("Aucun résumé « ℹ tests N » dans la sortie."));
    console.error("La suite a probablement été interrompue — résultat inexploitable.");
    process.exit(2);
  }

  const totaux = {};
  for (const l of lignes.slice(iResume, iResume + 10)) {
    const m = /^\s*ℹ\s+(tests|pass|fail|cancelled|skipped|todo|duration_ms)\s+([\d.]+)/.exec(l);
    if (m) totaux[m[1]] = Number(m[2]);
  }

  const echecs = new Set();
  for (const l of lignes.slice(0, iResume)) {
    const m = /^\s*✖\s+(.*?)(?:\s+\([\d.]+ms\))?\s*$/.exec(l);
    if (m && m[1]) echecs.add(m[1].trim());
  }
  return { echecs, totaux };
}

const fichier = process.argv[2];
if (!fichier) {
  console.error("Usage : node scripts/verifier-regressions.js <sortie-de-la-suite.txt>");
  process.exit(2);
}

const reference = lireReference();
const { echecs, totaux } = lireEchecs(fichier);

const regressions = [...echecs].filter((n) => !reference.has(n)).sort();
const reparees = [...reference].filter((n) => !echecs.has(n)).sort();

console.log(gras("\nSuite de tests"));
console.log(`  ${totaux.tests ?? "?"} tests · ${totaux.pass ?? "?"} réussites · ${totaux.fail ?? "?"} échecs · ${totaux.skipped ?? 0} ignorés`);
if (totaux.duration_ms) console.log(`  durée : ${(totaux.duration_ms / 60000).toFixed(1)} min`);
console.log(`  référence : ${reference.size} échecs connus · relevé : ${echecs.size}`);

if (reparees.length) {
  console.log(jaune(`\n${reparees.length} test(s) de la référence n'échouent plus :`));
  for (const n of reparees) console.log(`  + ${n}`);
  console.log(jaune("  → retirez ces lignes de tests/ECHECS-CONNUS.txt dans le même commit."));
}

if (regressions.length) {
  console.log(rouge(gras(`\n❌ ${regressions.length} RÉGRESSION(S) — échec(s) absent(s) de la référence :`)));
  for (const n of regressions) console.log(rouge(`  ✖ ${n}`));
  console.log(rouge("\nCes tests passaient avant. À corriger avant la fusion."));
  process.exit(1);
}

console.log(vert(gras("\n✅ Aucune régression.")) + " Tous les échecs relevés figurent dans la référence.");
process.exit(0);
