"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { estRobotApercu, allegerPourRobot, brancher } = require("../server/apercu-robot");

const PAGE = `﻿<!DOCTYPE html>
<html lang="fr">
<head>
<meta charset="UTF-8">
<script src="/assets/m-redirect.js"></script>
<title>Titre de l'événement</title>
<meta property="og:type" content="website">
<meta property="og:title" content="Titre de l'événement">
<meta property="og:description" content="📅 samedi — 📍 Toulouse">
<meta property="og:image" content="https://diaspoactif-media.b-cdn.net/evenements/x.jpg">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:image" content="https://diaspoactif-media.b-cdn.net/evenements/x.jpg">
<meta name="viewport" content="width=device-width">
<style>${"a{color:red}".repeat(5000)}</style>
</head>
<body>${"<p>contenu</p>".repeat(5000)}</body></html>`;

test("reconnaît les robots d'aperçu, pas les navigateurs ni Google", () => {
  assert.ok(estRobotApercu("WhatsApp/2.23.20.0 A"));
  assert.ok(estRobotApercu("facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)"));
  assert.ok(estRobotApercu("Mozilla/5.0 (compatible; Twitterbot/1.0)"));
  assert.ok(estRobotApercu("TelegramBot (like TwitterBot)"));
  assert.ok(!estRobotApercu("Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/120 Safari/537.36"));
  assert.ok(!estRobotApercu("Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)"));
  assert.ok(!estRobotApercu(undefined));
});

test("la page allégée garde le titre et les balises d'aperçu, et seulement elles", () => {
  const out = allegerPourRobot(PAGE);
  assert.ok(out.length < 2000, "petit document : " + out.length);
  assert.match(out, /<title>Titre de l'événement<\/title>/);
  assert.match(out, /property="og:title"/);
  assert.match(out, /property="og:image" content="https:\/\/diaspoactif-media\.b-cdn\.net\/evenements\/x\.jpg"/);
  assert.match(out, /name="twitter:image"/);
  assert.match(out, /name="description" content="📅 samedi — 📍 Toulouse"/);
  assert.match(out, /<meta charset="UTF-8">/);
  assert.ok(!/m-redirect|<style|contenu/.test(out));
});

test("une page sans aperçu est laissée telle quelle", () => {
  assert.equal(allegerPourRobot("<html><head><title>x</title></head><body>y</body></html>"), null);
});

function fausseReponse(ua, entetes) {
  const req = { headers: { "user-agent": ua } };
  const sortie = { corps: null };
  const res = {
    _header: entetes || "HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\n\r\n",
    getHeader: () => undefined,
    end(chunk) { sortie.corps = chunk; },
  };
  brancher(req, res);
  return { res, sortie };
}

test("un robot reçoit la page allégée, un navigateur la page complète", () => {
  const robot = fausseReponse("WhatsApp/2.23.20.0 A");
  robot.res.end(PAGE);
  assert.ok(robot.sortie.corps.length < 2000);

  const humain = fausseReponse("Mozilla/5.0 Chrome/120");
  humain.res.end(PAGE);
  assert.equal(humain.sortie.corps, PAGE);
});

test("réponse non HTML, ou taille déjà annoncée : rien n'est modifié", () => {
  const json = fausseReponse("WhatsApp/2.23.20.0 A");
  json.res.end('{"ok":true}');
  assert.equal(json.sortie.corps, '{"ok":true}');

  const fixe = fausseReponse("WhatsApp/2.23.20.0 A", "HTTP/1.1 200 OK\r\nContent-Length: 99999\r\n\r\n");
  fixe.res.end(PAGE);
  assert.equal(fixe.sortie.corps, PAGE);
});
