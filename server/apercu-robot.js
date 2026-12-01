"use strict";
/* Aperçu de lien allégé pour les robots (WhatsApp, Facebook, Telegram, LinkedIn, X…) — 2026-12-01.
   Constat : le lien d'un événement partagé sur WhatsApp s'affichait sans miniature ni titre (carte « diaspoactif.com » seule). Les balises étaient
   pourtant bonnes, mais le robot recevait la page ENTIÈRE (près de 300 Ko) alors qu'il ne lit que l'en-tête ; sur une connexion mobile lente la
   récupération échoue et WhatsApp n'affiche rien. On lui sert donc un petit document (quelques Ko) ne contenant que le titre et les balises
   d'aperçu. Les visiteurs normaux, et les robots des moteurs de recherche (Google, Bing), reçoivent la page complète, inchangée. */

const ROBOTS_APERCU = /WhatsApp|facebookexternalhit|facebot|Twitterbot|TelegramBot|LinkedInBot|Slackbot|Discordbot|Pinterestbot|SkypeUriPreview|vkShare|Viber/i;

function estRobotApercu(userAgent) {
  return ROBOTS_APERCU.test(String(userAgent || ""));
}

/* Ne garde que <title> et les <meta> d'aperçu (og:*, twitter:*, description, charset) de l'en-tête. Renvoie null si la page n'a pas
   d'aperçu à protéger (pas d'og:title) : l'appelant sert alors la page telle quelle. */
function allegerPourRobot(html) {
  const s = String(html || "");
  const fin = s.search(/<\/head>/i);
  const tete = fin > 0 ? s.slice(0, fin) : s.slice(0, 20000);
  if (!/<meta\s+property="og:title"/i.test(tete)) return null;
  const garde = [];
  const titre = /<title>[^<]*<\/title>/i.exec(tete);
  const metas = tete.match(/<meta\s[^>]*>/gi) || [];
  for (const m of metas) {
    if (/\sproperty="og:|\sname="(twitter:|description")/i.test(m)) garde.push(m);
  }
  const aDescription = garde.some(m => /name="description"/i.test(m));
  if (!aDescription) {
    const d = /<meta\s+property="og:description"\s+content="([^"]*)"/i.exec(tete);
    if (d) garde.push(`<meta name="description" content="${d[1]}">`);
  }
  return `<!DOCTYPE html>\n<html lang="fr"><head>\n<meta charset="UTF-8">\n${titre ? titre[0] + "\n" : ""}${garde.join("\n")}\n</head><body></body></html>\n`;
}

/* Branche l'allègement sur res.end : s'applique uniquement aux réponses HTML envoyées en une seule chaîne par un robot d'aperçu,
   sans Content-Length fixé (sinon la taille annoncée ne correspondrait plus). */
function brancher(req, res) {
  if (!estRobotApercu(req.headers && req.headers["user-agent"])) return;
  const finOriginal = res.end.bind(res);
  res.end = function (chunk, ...reste) {
    try {
      if (typeof chunk === "string" && /^\s*(﻿)?\s*<!doctype html|^\s*(﻿)?\s*<html/i.test(chunk)
          && !/content-length/i.test(String(res._header || "")) && !res.getHeader("content-length")) {
        const leger = allegerPourRobot(chunk);
        if (leger) chunk = leger;
      }
    } catch (_) { /* repli : page complète */ }
    return finOriginal(chunk, ...reste);
  };
}

module.exports = { estRobotApercu, allegerPourRobot, brancher };
