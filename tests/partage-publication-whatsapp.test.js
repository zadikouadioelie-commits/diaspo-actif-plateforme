"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const src = fs.readFileSync(path.join(__dirname, "..", "assets", "posts.js"), "utf8");
const debut = src.indexOf("  share(postId) {");
const bloc = src.slice(debut, src.indexOf("  copyLink(postId)", debut));

test("partager une publication : lien unique par partage, feuille native sur téléphone, fenêtre sur ordinateur", () => {
  assert.ok(debut > 0, "fonction share trouvée");
  assert.match(bloc, /fil-actualite\.html\?post=\$\{postId\}&r=\$\{Date\.now\(\)\.toString\(36\)\}/);
  assert.match(bloc, /navigator\.share && window\.matchMedia && matchMedia\('\(pointer:coarse\)'\)\.matches/);
  assert.match(bloc, /this\.openShareModal\(url\)/);
});

test("la fenêtre propose Copier et WhatsApp (lien seul, sans texte devant)", () => {
  assert.match(bloc, /id="posts-share-copy"/);
  assert.match(bloc, /id="posts-share-wa"[^>]*>💬 Envoyer sur WhatsApp</);
  assert.match(bloc, /window\.open\('https:\/\/wa\.me\/\?text=' \+ encodeURIComponent\(url\), '_blank', 'noopener'\)/);
});
