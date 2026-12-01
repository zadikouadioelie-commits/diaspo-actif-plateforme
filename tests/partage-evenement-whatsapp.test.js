"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const src = fs.readFileSync(path.join(__dirname, "..", "evenements-app.html"), "utf8");
const debut = src.indexOf("function ouvrirModalePartage(");
const fenetre = src.slice(debut, src.indexOf("window.gererInscrits", debut));

test("la fenêtre « Partager » d'un événement propose WhatsApp pour tout le monde", () => {
  assert.ok(debut > 0, "fonction trouvée");
  assert.match(fenetre, /id="btn-evt-whatsapp"[^>]*>💬 Envoyer sur WhatsApp</);
  /* hors du bloc réservé aux connectés (celui de l'e-mail) */
  assert.ok(fenetre.indexOf('id="btn-evt-whatsapp"') < fenetre.indexOf("CURRENT_USER && id"), "avant le bloc e-mail des connectés");
});

test("le bouton envoie le lien SEUL à wa.me, sans texte devant (sinon pas de carte d'aperçu)", () => {
  assert.match(fenetre, /window\.open\('https:\/\/wa\.me\/\?text=' \+ encodeURIComponent\(url\), '_blank', 'noopener'\)/);
  assert.ok(!/wa\.me\/\?text=' \+ encodeURIComponent\(titre/.test(fenetre));
});
