/* ===========================================================
   DIASPO'ACTIF — Logique du prototype
   Backend réel branché via l'API /api/* (Node + SQLite).
   Les modules paiement réel restent simulés (aucune transaction réelle).
   =========================================================== */

/* ---------- PWA — enregistrement du Service Worker ---------- */
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  });
}

/* ---------- PWA — balises manquantes pour iOS ----------
   manifest.json existe déjà mais iOS/Safari ne le respecte pas complètement : sans ces
   balises, "Sur l'écran d'accueil" donne une icône = capture d'écran de la page et ouvre
   l'app avec la barre d'adresse Safari visible, au lieu d'un vrai plein écran façon
   application. Injectées ici plutôt que dupliquées dans ~80 fichiers HTML — même logique
   que l'enregistrement du service worker juste au-dessus. */
(function injectPwaHeadTags() {
  if (!document.querySelector('link[rel="manifest"]')) {
    const l = document.createElement('link'); l.rel = 'manifest'; l.href = '/manifest.json';
    document.head.appendChild(l);
  }
  if (!document.querySelector('link[rel="apple-touch-icon"]')) {
    const l = document.createElement('link'); l.rel = 'apple-touch-icon'; l.href = '/assets/logo.png';
    document.head.appendChild(l);
  }
  [
    ['apple-mobile-web-app-capable', 'yes'],
    ['apple-mobile-web-app-title', "Diaspo'Actif"],
    ['apple-mobile-web-app-status-bar-style', 'default'],
  ].forEach(([name, content]) => {
    if (document.querySelector(`meta[name="${name}"]`)) return;
    const m = document.createElement('meta'); m.name = name; m.content = content;
    document.head.appendChild(m);
  });
})();

/* ---------- PWA — capture de l'invite d'installation Android/Chrome ----------
   L'événement peut survenir à tout moment après le chargement (heuristiques propres à
   chaque navigateur), y compris avant que /api/auth/me ait répondu : on le capture donc
   sans condition ici, et on ne décide d'afficher la bannière (maybeShowPwaInstallBanner,
   plus bas) qu'une fois l'utilisateur ET l'événement disponibles, quel que soit l'ordre
   d'arrivée des deux. */
let _pwaDeferredPrompt = null;
let _pwaCurrentUser = null;
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  _pwaDeferredPrompt = e;
  if (typeof maybeShowPwaInstallBanner === 'function') maybeShowPwaInstallBanner(_pwaCurrentUser);
});
window.addEventListener('appinstalled', () => { _pwaDeferredPrompt = null; });

/* ---------- Client API ---------- */
const API_BASE = "/api";
async function api(method, path, body) {
  const opts = { method, headers: {}, credentials: "same-origin" };
  if (body !== undefined) {
    opts.headers["Content-Type"] = "application/json";
    opts.body = JSON.stringify(body);
  }
  const res = await fetch(API_BASE + path, opts);
  let data = {};
  try { data = await res.json(); } catch (e) { /* réponse vide */ }
  if (!res.ok) throw Object.assign(new Error(data.error || "Erreur serveur"), { status: res.status, data });
  if (method !== 'GET' && window.__poActif && !/^\/(auth|relances-profil|notifications|messages)/.test(path) && window.profilObligatoireRafraichir) window.profilObligatoireRafraichir();
  return data;
}

let CURRENT_USER = null;
/* Mutualise les appels concurrents : au chargement d'une page, plusieurs scripts
   indépendants (assistance.js, back-button.js, signalement.js, etc.) appellent
   chacun fetchCurrentUser() de leur côté — sans ce partage, ça déclenchait 6 à 8
   requêtes /api/auth/me identiques en quelques millisecondes sur une seule page
   (constaté lors du balayage plateforme du 2026-09-18). Une fois la requête en
   cours terminée, l'appel suivant repart bien sur le réseau (pas de cache figé). */
/* Déconnexion forcée : explique pourquoi (session expirée, fermée depuis un autre appareil…).
   Le serveur ne renvoie la raison qu'une fois (il efface le cookie périmé) ; la bannière reste jusqu'à fermeture. */
function afficherSessionTerminee(raison) {
  try {
    if (!raison || !raison.message || document.getElementById("da-session-terminee")) return;
    const surLogin = /\/(login|connexion|inscription)(\.html)?$/.test(location.pathname);
    const b = document.createElement("div");
    b.id = "da-session-terminee";
    b.setAttribute("role", "alert");
    b.style.cssText = "position:fixed;left:50%;top:14px;transform:translateX(-50%);z-index:100000;width:min(560px,calc(100vw - 24px));box-sizing:border-box;display:flex;flex-wrap:wrap;align-items:center;gap:10px 14px;padding:14px 16px;border-radius:14px;border:1px solid rgba(227,192,110,.45);background:#0B1226;color:#E8ECF6;font:500 14px/1.5 Manrope,'Segoe UI',system-ui,sans-serif;box-shadow:0 14px 40px rgba(0,0,0,.45)";
    const t = document.createElement("span");
    t.style.cssText = "flex:1 1 240px";
    t.textContent = raison.message;
    b.appendChild(t);
    if (!surLogin) {
      const a = document.createElement("a");
      a.href = "login.html?redirect=" + encodeURIComponent(location.pathname.replace(/^\//, "") + location.search);
      a.textContent = "Me reconnecter";
      a.style.cssText = "padding:9px 16px;border-radius:999px;background:linear-gradient(135deg,#F3DC9B,#E3C06E 40%,#B9893A);color:#1A1305;font-weight:700;text-decoration:none";
      b.appendChild(a);
    }
    const x = document.createElement("button");
    x.type = "button";
    x.setAttribute("aria-label", "Fermer");
    x.textContent = "×";
    x.style.cssText = "background:none;border:0;color:#A9B4CC;font-size:22px;line-height:1;cursor:pointer;padding:2px 6px";
    x.onclick = () => b.remove();
    b.appendChild(x);
    (document.body || document.documentElement).appendChild(b);
  } catch (e) { /* message informatif : jamais bloquant */ }
}
let _fetchCurrentUserPromise = null;
async function fetchCurrentUser() {
  if (_fetchCurrentUserPromise) return _fetchCurrentUserPromise;
  _fetchCurrentUserPromise = (async () => {
    try {
      const r = await api("GET", "/auth/me");
      CURRENT_USER = r.user;
      if (!r.user && r.session_terminee) afficherSessionTerminee(r.session_terminee);
      return r.user;
    } catch (e) {
      CURRENT_USER = null;
      return null;
    } finally {
      _fetchCurrentUserPromise = null;
    }
  })();
  return _fetchCurrentUserPromise;
}

const ROLE_DASHBOARD = { utilisateur: "dashboard-utilisateur.html", initiative: "dashboard-initiative.html", administrateur: "dashboard-administrateur.html", collectivite: "dashboard-collectivite.html", administrateur_junior: "dashboard-administrateur-junior.html", partenaire: "dashboard-partenaire.html" };
const ROLE_LABEL_FR = { utilisateur: "Utilisateur", initiative: "Initiative", administrateur: "Super Administrateur", collectivite: "Collectivité", administrateur_junior: "Administrateur Junior", partenaire: "Partenaire" };

/* Destination après CONNEXION (login, bascule entre comptes liés, compte démo) : le profil
   public plutôt que le tableau de bord — décision produit actée avec l'utilisateur. Ne
   remplace PAS ROLE_DASHBOARD, toujours utilisé ailleurs pour les liens "retour au tableau
   de bord" (garde-fous de rôle, boutons retour) qui doivent rester inchangés.
   Seuls utilisateur/initiative ont un profil public sur profil.html (id déduit du compte
   connecté si omis) ; collectivite a sa propre page profil-collectivite.html qui exige l'id
   en paramètre. administrateur/administrateur_junior n'ont pas de profil public : ils
   atterrissent toujours sur leur tableau de bord. */
function loginLandingUrl(user) {
  if (!user) return "index.html";
  /* ?redirect=... (2026-09-18, Carnet professionnel §35 : "retour automatique au formulaire
     après création de compte") — un paramètre générique, réutilisable par n'importe quelle
     page qui a besoin de ramener l'utilisateur exactement là où il était avant de devoir se
     connecter/s'inscrire, plutôt qu'un mécanisme propre au seul module Recensement. N'existait
     nulle part sur ce dépôt avant cette extension (vérifié). Seule une URL du même site est
     honorée (jamais de redirection ouverte vers un domaine externe). */
  try {
    const redirect = new URLSearchParams(location.search).get("redirect");
    if (redirect && /^\/[^/\\]|^[a-z0-9_-]+\.html/i.test(redirect) && !/^\/\//.test(redirect)) return redirect;
  } catch (e) {}
  /* Relais Diaspora — accès invité temporaire (prototype local, 2026-10-13) : vérifié AVANT le cas
     générique "utilisateur" ci-dessous, puisque ce compte porte role==='utilisateur'. */
  if (user.relais_invite_fiche_id) return "relais-diaspora-invite.html";
  /* Téléphone (2026-10-07) : après la connexion, l'appli remplace l'ancien espace (écran « Moi »). */
  if ((user.role === "utilisateur" || user.role === "initiative") && window.MRedirect && window.MRedirect.estTelephone()) return "/m.html#/moi";
  if (user.role === "utilisateur" || user.role === "initiative") return "profil.html";
  if (user.role === "collectivite") return "profil-collectivite.html?id=" + user.id;
  return ROLE_DASHBOARD[user.role] || "index.html";
}

/* ---------- Utilitaires globaux ---------- */
function escH(s){ return String(s||"").replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;"); }

/* Rendu markdown-léger : *texte* et **texte** deviennent tous les deux du gras (jamais de
   l'italique — décision volontaire, pas la convention markdown standard). À appliquer
   TOUJOURS après un échappement HTML (escH/esc/escHtml/...), jamais avant, sinon les
   astérisques d'un texte hostile pourraient interagir avec les entités échappées. Les
   doubles astérisques sont traités en premier pour ne pas laisser d'astérisques isolés
   traîner après la première passe. */
function mdBold(html){
  return String(html || "")
    .replace(/\*\*([^*]+?)\*\*/g, "<strong>$1</strong>")
    .replace(/\*([^*]+?)\*/g, "<strong>$1</strong>");
}
window.mdBold = mdBold;

/* Affichage compatible ascendant d'un champ "texte enrichi" (2026-09-25, assets/rich-editor.js) —
   le même champ peut contenir soit du texte brut historique (saisi avant l'introduction de
   l'éditeur — à échapper puis remettre en forme), soit du HTML déjà sanitisé côté serveur
   (SEC.sanitizeRichHtml, appliqué à l'écriture — jamais fait confiance ici, ce n'est qu'un
   helper d'AFFICHAGE). Détection par présence d'une balise reconnue plutôt qu'une colonne
   séparée : aucune migration de données, aucun contenu existant cassé — exactement le besoin
   exprimé ("ne pas casser les contenus déjà enregistrés"). Pour du texte brut, une ligne vide
   sépare les paragraphes et un simple retour à la ligne devient <br> — jamais un bloc compact
   (autre demande explicite : "ne jamais transformer plusieurs paragraphes en un seul bloc"). */
function renderRichText(value) {
  const s = String(value == null ? "" : value);
  if (!s.trim()) return "";
  if (/<(p|br|strong|b|em|i|u|ul|ol|li|h2|h3|h4|blockquote|a)[\s>]/i.test(s)) return s;
  const esc = s.replace(/[&<>"']/g, c => ({ "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;" }[c]));
  return esc.split(/\n{2,}/).map(para => `<p>${para.replace(/\n/g, "<br>")}</p>`).join("");
}
window.renderRichText = renderRichText;

/* ─── Garde-fou de lisibilité ───
   Un texte dont la couleur (posée en ligne) se confond avec le fond sur lequel il s'affiche (noir sur bleu nuit, blanc sur blanc…) est « fantôme » : il prend de la
   place mais ne se voit pas. On compare la couleur à celle du fond réellement derrière lui ; sous un contraste de 2,2 on retire la couleur (= « Automatique »),
   et le texte reprend la couleur lisible de son contexte. Un blanc sur fond foncé, ou un rouge sur fond clair, ne bouge pas. */
(function () {
  function lireRgb(c) { const m = /rgba?\(\s*(\d+)[ ,]+(\d+)[ ,]+(\d+)(?:[ ,/]+([\d.]+))?/.exec(c || ''); return m ? [+m[1], +m[2], +m[3], m[4] === undefined ? 1 : +m[4]] : null; }
  function luminance(r) { const f = v => { v /= 255; return v <= .03928 ? v / 12.92 : Math.pow((v + .055) / 1.055, 2.4); }; return .2126 * f(r[0]) + .7152 * f(r[1]) + .0722 * f(r[2]); }
  function contraste(a, b) { const x = luminance(a), y = luminance(b); return (Math.max(x, y) + .05) / (Math.min(x, y) + .05); }
  function fondDerriere(el) {
    for (let e = el; e && e.nodeType === 1; e = e.parentElement) {
      const f = lireRgb(getComputedStyle(e).backgroundColor);
      if (f && f[3] > .6) return f;
    }
    return [255, 255, 255, 1];
  }
  function rendreTexteLisible(racine) {
    if (!racine || !racine.querySelectorAll) return 0;
    let n = 0;
    racine.querySelectorAll('[style*="color"]').forEach(el => {
      if (!el.style.color) return;
      const cs = getComputedStyle(el), txt = lireRgb(cs.color);
      if (!txt) return;
      const fond = fondDerriere(el);
      if (contraste(txt, fond) < 2.2) { el.style.removeProperty('color'); if (!el.getAttribute('style')) el.removeAttribute('style'); n++; }
    });
    return n;
  }
  window.rendreTexteLisible = rendreTexteLisible;
})();
/* Application automatique à tout texte enrichi AFFICHÉ (.rich-content) : un texte déjà enregistré avec une couleur qui se confond avec le fond (noir collé sur une fiche
   bleu nuit…) redevient lisible sans que l'auteur ait à le ressaisir. Une seule passe par bloc ; les blocs ajoutés plus tard (fenêtres, onglets) sont repris. */
(function () {
  function passer() {
    document.querySelectorAll('.rich-content:not([data-lisible])').forEach(el => { el.setAttribute('data-lisible', '1'); try { rendreTexteLisible(el); } catch (e) {} });
  }
  let t = null;
  function planifier() { clearTimeout(t); t = setTimeout(passer, 60); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => { passer(); new MutationObserver(planifier).observe(document.body, { childList: true, subtree: true }); });
  else { passer(); new MutationObserver(planifier).observe(document.body, { childList: true, subtree: true }); }
})();

/* Dépouille les balises d'un champ texte enrichi pour un usage en texte brut (résumé chatbot,
   compteur de caractères…) — pas un rendu d'affichage, juste du texte simple. */
function stripRichTags(value) {
  const s = String(value == null ? "" : value);
  return s.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
}
window.stripRichTags = stripRichTags;
/* Texte enrichi -> texte simple en gardant les paragraphes (à afficher avec white-space:pre-line) : pour les fiches détaillées,
   où aplatir tout sur une ligne ferait perdre la mise en forme. */
function richToText(value) {
  const s = String(value == null ? "" : value).replace(/<\s*br\s*\/?>/gi, "\n").replace(/<\/(p|div|li|h[1-6]|blockquote)>/gi, "\n");
  return s.replace(/<[^>]*>/g, "").replace(/[ \t]+/g, " ").replace(/ *\n */g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}
window.richToText = richToText;

/* ========== BADGE INITIATIVE VÉRIFIÉE ========== */
const CERTIF_NIVEAUX = {
  verifie:    { icon: "🛡️", label: "Initiative Vérifiée", cls: "certif-verifie" },
  reference:  { icon: "⭐", label: "Initiative de Référence", cls: "certif-reference" },
  partenaire: { icon: "🤝", label: "Partenaire Certifié", cls: "certif-partenaire" },
};

/* Retourne le HTML du badge (cliquable → modale d'info) */
function badgeCertif(certif, opts = {}) {
  if (!certif || certif.statut !== "actif") return "";
  const n = CERTIF_NIVEAUX[certif.niveau] || CERTIF_NIVEAUX.verifie;
  const size = opts.small ? "certif-badge-sm" : "";
  return `<button class="certif-badge ${n.cls} ${size}" onclick="event.stopPropagation();showCertifModal('${certif.niveau}')" title="${n.label} Diaspo'Actif">${n.icon} ${n.label} <span class="certif-da">Diaspo'Actif</span></button>`;
}

/* ========== BADGES ORGANISATION VÉRIFIÉE / RESPONSABLE IDENTIFIÉ ==========
   Deux badges distincts, jamais fusionnés : "Organisation vérifiée" porte sur la structure
   elle-même (Stripe Connect ou futur dossier documentaire), "Responsable identifié" porte
   sur la personne physique derrière le compte (vérification d'identité Stripe Identity,
   la même que dans confidentialite.html). Un compte peut avoir l'un, l'autre, les deux ou
   aucun — ce ne sont pas des niveaux d'un même badge. */
function badgeVerifications(it, opts = {}) {
  const size = opts.small ? "da-verif-badge-sm" : "";
  const org = it && it.organisation_verifiee
    ? `<span class="da-verif-badge da-verif-org ${size}" title="Organisation vérifiée${it.organisation_verifiee_le ? ' le ' + new Date(it.organisation_verifiee_le).toLocaleDateString('fr-FR') : ''}">🏢 Organisation vérifiée</span>` : "";
  const resp = it && it.owner_identite_verifiee
    ? `<span class="da-verif-badge da-verif-resp ${size}" title="Identité du responsable vérifiée par Diaspo'Actif">🪪 Responsable identifié</span>` : "";
  if (!org && !resp) return "";
  return `<div class="da-verif-row">${org}${resp}</div>`;
}

/* Injection CSS des badges de vérification */
(function injectVerifCSS() {
  const s = document.createElement("style");
  s.textContent = `
    .da-verif-row { display:flex;flex-wrap:wrap;gap:5px;margin:4px 0; }
    .da-verif-badge {
      display:inline-flex;align-items:center;gap:4px;border:none;
      border-radius:20px;font-size:11px;font-weight:700;
      padding:3px 9px;white-space:nowrap;line-height:1.4;cursor:default;
    }
    .da-verif-org  { background:#EFF6FF;color:#1D4ED8; }
    .da-verif-resp { background:#F5F3FF;color:#6D28D9; }
    .da-verif-badge-sm { font-size:10px;padding:2px 7px; }
  `;
  document.head.appendChild(s);
})();
/* ========== FIN BADGES VÉRIFICATION ========== */

/* Modale d'information du badge */
window.showCertifModal = function(niveau) {
  const n = CERTIF_NIVEAUX[niveau] || CERTIF_NIVEAUX.verifie;
  const existing = document.getElementById("certif-modal-overlay");
  if (existing) existing.remove();
  const overlay = document.createElement("div");
  overlay.id = "certif-modal-overlay";
  overlay.className = "modal-overlay";
  overlay.innerHTML = `
    <div class="modal-box" style="max-width:440px;">
      <button class="modal-close" onclick="document.getElementById('certif-modal-overlay').remove()">✕</button>
      <div style="text-align:center;margin-bottom:16px;">
        <div style="font-size:48px;margin-bottom:8px;">${n.icon}</div>
        <div class="certif-badge ${n.cls}" style="font-size:15px;padding:6px 16px;cursor:default;display:inline-flex;">${n.icon} ${n.label} <span class="certif-da">Diaspo'Actif</span></div>
      </div>
      <p style="font-size:14px;line-height:1.7;color:var(--text);margin:0;">
        Cette initiative a fait l'objet d'un processus de vérification réalisé par <strong>Diaspo'Actif</strong> portant notamment sur son <strong>activité</strong>, sa <strong>réactivité</strong>, ses <strong>réalisations</strong>, ses <strong>témoignages</strong> et différents éléments de contrôle jugés nécessaires.
      </p>
      <p style="font-size:12px;color:var(--muted);margin:12px 0 0;line-height:1.6;">
        Ce badge est attribué exclusivement par l'équipe Diaspo'Actif, sans aucune contrepartie financière. Il peut être suspendu ou retiré à tout moment.
      </p>
    </div>`;
  overlay.addEventListener("click", e => { if (e.target === overlay) overlay.remove(); });
  document.body.appendChild(overlay);
};

/* Injection CSS du badge */
(function injectCertifCSS() {
  const s = document.createElement("style");
  s.textContent = `
    .certif-badge {
      display:inline-flex;align-items:center;gap:5px;border:none;
      border-radius:20px;font-size:12px;font-weight:700;
      padding:3px 10px;cursor:pointer;transition:opacity .15s;
      white-space:nowrap;line-height:1.4;
    }
    .certif-badge:hover { opacity:.82; }
    .certif-verifie   { background:#E0F2FE;color:#0369A1; }
    .certif-reference { background:#FEF9C3;color:#A16207; }
    .certif-partenaire{ background:#F0FDF4;color:#166534; }
    .certif-badge-sm  { font-size:10.5px;padding:2px 7px; }
    .certif-da { font-weight:400;opacity:.75;font-size:.9em; }
    /* Annuaire : badge overlay sur la carte */
    .ann-certif-wrap { position:absolute;bottom:8px;left:8px;z-index:2; }
  `;
  document.head.appendChild(s);
})();
/* ========== FIN BADGE ========== */

/* ---------- Avatars (vraie photo/logo si disponible, sinon initiales dessinées ici) ----------
   Ces avatars venaient de api.dicebear.com. Deux raisons de ne plus en dépendre :
   1. chaque affichage envoyait le NOM de la personne à un service tiers, et toute panne
      de ce service vidait les avatars de la plateforme entière ;
   2. pour les personnes, le style demandé ("lorelei") ne dessinait pas des initiales mais
      un VISAGE de dessin animé — une image factice qui n'était celle de personne.
   Le repli est désormais dessiné sur place, en SVG, sans aucune requête sortante. */

const DA_AV_PALETTE_INITIATIVE = ['#1B3A6B', '#1565C0', '#24487E', '#0D2B4E', '#1E4B8F'];
const DA_AV_PALETTE_PERSONNE   = ['#E8F1FC', '#DDE3EC', '#E4ECF7', '#EAF0F6', '#DFE8F3'];

/* Même nom → toujours la même couleur, sur toutes les pages et d'une visite à l'autre. */
function daAvatarTeinte(nom, palette) {
  let h = 0;
  const s = String(nom || '?');
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return palette[h % palette.length];
}

function daAvatarInitiales(nom) {
  return String(nom || '?').trim().split(/[\s'’·.-]+/).filter(Boolean)
    .slice(0, 2).map(m => m[0]).join('').toUpperCase() || '?';
}

/* SVG encodé en data: URI — reste un <img>, donc les 15 points d'appel existants
   n'ont rien à changer (mise en cache, loading="lazy", object-fit inclus). */
function daAvatarLocal(nom, type) {
  const estInit = type === 'initiative';
  const fond = daAvatarTeinte(nom, estInit ? DA_AV_PALETTE_INITIATIVE : DA_AV_PALETTE_PERSONNE);
  const encre = estInit ? '#FFFFFF' : '#1B3A6B';
  const txt = daAvatarInitiales(nom).replace(/[<>&]/g, '');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">`
    + `<rect width="100" height="100" fill="${fond}"/>`
    + `<text x="50" y="50" fill="${encre}" font-family="system-ui,-apple-system,'Segoe UI',Roboto,sans-serif"`
    + ` font-size="42" font-weight="700" text-anchor="middle" dominant-baseline="central">${txt}</text></svg>`;
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
}

function photoAvatar(name, size=48, type='user', photoUrl=null) {
  const alt = String(name || '?').replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
  const src = photoUrl || daAvatarLocal(name, type);
  return `<img src="${src}" alt="${alt}" style="width:${size}px;height:${size}px;border-radius:50%;display:block;object-fit:cover;" loading="lazy">`;
}
window.daAvatarLocal = daAvatarLocal;
window.daAvatarInitiales = daAvatarInitiales;
function avatarDiv(name, size=48, type='user', extraStyle='', photoUrl=null) {
  return `<div class="init-logo" style="width:${size}px;height:${size}px;${extraStyle}">${photoAvatar(name, size, type, photoUrl)}</div>`;
}

/* Modifier la couverture d'une carte de l'annuaire (bouton visible uniquement pour son propriétaire).
   Réutilise le recadreur et l'endpoint d'upload déjà utilisés pour la bannière du profil public,
   pour rester synchronisé avec elle (même colonne users.banner_url). */
async function annuaireEditCover() {
  if (!window.openImageCropper || !window.uploadMedia) {
    alert("Le module de recadrage n'est pas disponible sur cette page.");
    return;
  }
  const input = document.createElement("input");
  input.type = "file";
  input.accept = "image/jpeg,image/png,image/webp";
  input.onchange = async () => {
    const file = input.files[0];
    if (!file) return;
    try {
      const cropped = await openImageCropper(file, { shape: "rect", aspect: 16 / 6, outW: 2000, outH: 750 });
      if (!cropped) return; // annulé par l'utilisateur
      const url = await uploadMedia(cropped, "banner");
      await api("PUT", "/profil", { banner_url: url });
      if (window.annuaireRefresh) window.annuaireRefresh();
    } catch (err) {
      alert("Erreur lors du chargement de la couverture : " + err.message);
    }
  };
  input.click();
}
window.annuaireEditCover = annuaireEditCover;

/* Idem pour une carte Initiative — mêmes recadreur/upload, mais persiste sur
   initiatives.vitrine_banniere_url (même route que "Changer la bannière" de la vitrine). */
async function annuaireEditInitiativeCover(initiativeId, apres) {
  if (!window.openImageCropper || !window.uploadMedia) {
    alert("Le module de recadrage n'est pas disponible sur cette page.");
    return;
  }
  const input = document.createElement("input");
  input.type = "file";
  input.accept = "image/jpeg,image/png,image/webp";
  input.onchange = async () => {
    const file = input.files[0];
    if (!file) return;
    try {
      const cropped = await openImageCropper(file, { shape: "rect", aspect: 16 / 6, outW: 2000, outH: 750 });
      if (!cropped) return;
      /* 'vitrine-banner' (2026-08-30) : même bug que profil-app.html/editVitrineBanner — "banner"
         écrase toujours users.banner_url côté serveur, alors que ceci édite la bannière de
         l'INITIATIVE depuis sa cartouche annuaire, pas le profil personnel du propriétaire. */
      const url = await uploadMedia(cropped, "vitrine-banner");
      await api("PUT", `/initiatives/${initiativeId}/vitrine`, { vitrine_banniere_url: url });
      if (typeof apres === "function") apres(url);
      else if (window.annuaireRefresh) window.annuaireRefresh();
    } catch (err) {
      alert("Erreur lors du chargement de la couverture : " + err.message);
    }
  };
  input.click();
}
window.annuaireEditInitiativeCover = annuaireEditInitiativeCover;

/* Logo d'une initiative — même mécanique, mais recadrage circulaire et persistance
   sur initiatives.logo_url. La colonne existait et la route l'acceptait déjà ;
   il manquait simplement un moyen, pour le propriétaire, de la renseigner. */
async function annuaireEditInitiativeLogo(initiativeId, apres) {
  if (!window.openImageCropper || !window.uploadMedia) {
    alert("Le module de recadrage n'est pas disponible sur cette page.");
    return;
  }
  const input = document.createElement("input");
  input.type = "file";
  input.accept = "image/jpeg,image/png,image/webp";
  input.onchange = async () => {
    const file = input.files[0];
    if (!file) return;
    try {
      const cropped = await openImageCropper(file, { shape: "circle", aspect: 1, outW: 512, outH: 512 });
      if (!cropped) return;
      const url = await uploadMedia(cropped, "logo");
      await api("PUT", `/initiatives/${initiativeId}/vitrine`, { logo_url: url });
      if (typeof apres === "function") apres(url);
      else if (window.annuaireRefresh) window.annuaireRefresh();
    } catch (err) {
      alert("Erreur lors du chargement du logo : " + err.message);
    }
  };
  input.click();
}
window.annuaireEditInitiativeLogo = annuaireEditInitiativeLogo;

/* Badge de messages non lus dans la topbar */
function updateTopbarBadge(count) {
  const badge = document.getElementById("msg-topbar-badge");
  if (!badge) return;
  if (count > 0) {
    badge.textContent = count > 9 ? "9+" : count;
    badge.style.display = "flex";
  } else {
    badge.style.display = "none";
  }
}

/* Badge du nombre d'articles dans le panier (2026-10-02) — même logique que updateTopbarBadge
   ci-dessus, exposée globalement pour être rafraîchie dès un "Ajouter au panier" sans recharger
   toute la topbar (voir ajouterAuPanier() dans profil-app.html). */
function updatePanierBadge(count) {
  const badge = document.getElementById("panier-topbar-badge");
  if (!badge) return;
  if (count > 0) {
    badge.textContent = count > 9 ? "9+" : count;
    badge.style.display = "flex";
  } else {
    badge.style.display = "none";
  }
}
window.updatePanierBadge = updatePanierBadge;

/* Styles du dropdown notifications (injectés une seule fois) */
function injectNotifStyles() {
  if (document.getElementById("notif-dropdown-style")) return;
  const st = document.createElement("style");
  st.id = "notif-dropdown-style";
  st.textContent = `
.notif-bell-wrap { position:relative; display:inline-flex; }
.notif-bell-btn {
  background:none; border:none; cursor:pointer; padding:6px 8px;
  border-radius:8px; color:var(--navy); line-height:1;
  display:flex; align-items:center; position:relative;
  transition:background .15s;
}
.notif-bell-btn:hover { background:#F3F4F6; }
.notif-badge {
  position:absolute; top:-4px; right:-4px;
  background:#EF4444; color:#fff; border-radius:50%;
  min-width:17px; height:17px; font-size:10px; font-weight:800;
  display:none; align-items:center; justify-content:center; padding:0 3px;
  border:2px solid #fff;
}
.notif-badge.show { display:flex; }
.notif-dropdown {
  position:absolute; top:calc(100% + 8px); right:0;
  width:340px; background:#fff; border:1px solid #E5E7EB;
  border-radius:14px; box-shadow:0 8px 32px rgba(0,0,0,.14);
  z-index:9999; overflow:hidden; display:none;
}
.notif-dropdown.open { display:block; }
.notif-dd-head {
  display:flex; align-items:center; justify-content:space-between;
  padding:12px 16px; border-bottom:1px solid #F3F4F6;
}
.notif-dd-title { font-size:14px; font-weight:800; color:#0D1B2A; }
.notif-dd-markall {
  font-size:11.5px; color:#4338CA; cursor:pointer; font-weight:600;
  background:none; border:none; padding:0;
}
.notif-dd-markall:hover { text-decoration:underline; }
.notif-list { max-height:360px; overflow-y:auto; }
.notif-item {
  position:relative; display:flex; flex-direction:column; gap:0; padding:0; cursor:pointer;
  border-bottom:1px solid #EEF0F3; transition:background .13s;
}
.notif-item:hover { background:#F5F7FA; }
.notif-item.unread { background:#EAF0FF; border-left:3px solid #2952CC; }
.notif-item.unread:hover { background:#DCE6FF; }
.notif-icon {
  width:38px; height:38px; border-radius:50%; flex-shrink:0;
  display:flex; align-items:center; justify-content:center;
  font-size:18px; background:#E5E7EB;
}
.notif-icon.mention { background:#C7D2FE; }
.notif-icon.nouveau_abonne { background:#BBF7D0; }
.notif-icon.nouvelle_publication { background:#FDE68A; }
.notif-icon.evenement_promo { background:linear-gradient(135deg,#DDD6FE,#FBCFE8); }
.notif-icon.reaction { background:#FBCFE8; }
.notif-icon.pub_like { background:#FBCFE8; }
.notif-icon.pub_commentaire { background:#BAE6FD; }
.notif-icon.evenement { background:#FED7AA; }
.notif-icon.validation, .notif-icon.demande_contact_acceptee { background:#BBF7D0; }
.notif-icon.demande_contact_refusee, .notif-icon.responsable_refuse { background:#FECACA; }
.notif-content { flex:1; min-width:0; }
.notif-titre { font-size:13px; font-weight:800; color:#0D1B2A; line-height:1.3; margin-bottom:2px; }
.notif-contenu { font-size:12px; color:#4B5563; line-height:1.4; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.notif-date { font-size:11px; color:#6B7280; margin-top:3px; font-weight:600; }
.notif-unread-dot { width:9px; height:9px; border-radius:50%; background:#2952CC; flex-shrink:0; margin-top:4px; box-shadow:0 0 0 2px #fff; }
.notif-empty { text-align:center; padding:28px 16px; color:#9CA3AF; font-size:13px; }
.notif-dd-footer { border-top:1px solid #F3F4F6; text-align:center; padding:10px; }
.notif-dd-footer a { font-size:12.5px; color:#4338CA; font-weight:700; text-decoration:none; }
.notif-dd-footer a:hover { text-decoration:underline; }
  `;
  document.head.appendChild(st);
}

const NOTIF_ICONS = {
  info_admin: "📢",
  mention:    "🔔",
  reaction:   "❤️",
  message:    "💬",
  evenement:  "📅",
  validation: "✅",
  abonnement: "⭐",
  nouveau_abonne: "👤",
  nouvelle_publication: "📰",
  evenement_promo: "🎯",
  relance_profil: "💙",
  pub_commentaire: "💬",
  pub_like: "❤️",
  demande_contact: "📩",
  message_externe: "📨",
  demande_contact_acceptee: "🤝",
  demande_contact_refusee: "🚫",
  affiliation_initiative: "🔗",
  affiliation_acceptee: "🤝",
  affiliation_refusee: "🚫",
  affiliation_fonction_modifiee: "🔗",
  affiliation_terminee: "🔗",
  affiliation_demandee: "📥",
  affiliation_demande_acceptee: "🤝",
  affiliation_demande_refusee: "🚫",
  initiative_expansion: "🌍",
  responsable_a_revalider: "🪪",
  responsable_verifie: "✅",
  responsable_refuse: "⚠️",
  support_reponse: "🛠️",
  support_statut: "🛠️",
  adhesion_fusion_proposee: "🔗",
  cagnotte_fusion_proposee: "🔗",
  initiative_devenir_benevole: "🙋",
  initiative_devenir_partenaire: "🤝",
  bienvenue: "🎉",
  inscription_confirmee: "🎟️",
  insc_nouvelle: "📝",
  insc_fiche_gelee: "🔒",
  insc_fiche_degelee: "🔓",
  candidature_traitee: "🗂️",
  admin_acces_demande: "🔐",
  admin_acces_reponse: "🔐",
  formation_demande_formateur: "🎓",
  formation_formateur_reponse: "🎓",
};

// Destinations pour les data.cta envoyés par certains types de notifications
// (ex: decouverte_premium) quand aucune fiche/conversation précise n'existe.
const NOTIF_CTA_URLS = { passer_premium: "premium.html", avancement: "dashboard-initiative.html" };

function notifUrl(n) {
  const d = (typeof n.data === "object" ? n.data : null) || {};
  // data.lien : URL déjà prête à l'emploi, fournie directement par le serveur
  // (ex: origine_relance/origine_confirmee) — prioritaire sur tout le reste.
  if (d.lien)              return d.lien;
  if (d.demande_id)       return `messagerie.html?demande=${d.demande_id}`;
  if (d.post_id)          return `fil-actualite.html#fp-${d.post_id}`;
  if (d.conversation_id)  return `messagerie.html?conv=${d.conversation_id}`;
  // event_id : alias utilisé par evenement/billet_rembourse/billetterie_validation
  // (evenement_id est le nom historique, les notifs billetterie utilisent event_id).
  if (d.evenement_id)     return `evenements.html#evt-${d.evenement_id}`;
  if (d.event_id)         return `evenements.html#evt-${d.event_id}`;
  // Priorité sur initiative_id : une notif "Rejoindre l'initiative" porte les deux clés,
  // et doit amener directement dans la conversation avec le demandeur, pas sur la fiche.
  if (d.with_user_id)     return `messagerie.html?with=${d.with_user_id}`;
  if (d.follower_id)      return `profil.html?id=${d.follower_id}`;
  if (d.initiative_id)    return `initiative.html?id=${d.initiative_id}`;
  if (d.cta && NOTIF_CTA_URLS[d.cta]) return NOTIF_CTA_URLS[d.cta];
  return "#";
}

function renderNotifItem(n) {
  const icon  = NOTIF_ICONS[n.type] || "🔔";
  const url   = notifUrl(n);
  const unread = !n.lue;
  const d = (typeof n.data === "object" ? n.data : null) || {};
  const showFollowBack = n.type === "nouveau_abonne" && unread && d.follower_id;
  const showAffiliation = n.type === "affiliation_initiative" && unread && d.initiative_id;
  const showFusionAdhesion = n.type === "adhesion_fusion_proposee" && unread && d.membre_id;
  const showFusionCagnotte = n.type === "cagnotte_fusion_proposee" && unread && d.contribution_id;
  const showAccesDemande = n.type === "admin_acces_demande" && unread && d.acces_demande_id;
  return `<div class="notif-item${unread ? " unread" : ""}" data-notif-id="${n.id}">
    <a href="${url}" style="display:flex;gap:11px;padding:12px 16px;text-decoration:none;color:inherit;" onclick="markNotifRead(${n.id})">
      <div class="notif-icon ${n.type}">${icon}</div>
      <div class="notif-content">
        <div class="notif-titre">${escapeHtml(n.titre || "")}</div>
        <div class="notif-contenu">${escapeHtml(n.contenu || "")}</div>
        <div class="notif-date">${fmtDateGlobal(n.created_at)}</div>
      </div>
      ${unread ? `<div class="notif-unread-dot"></div>` : ""}
    </a>
    ${showFollowBack ? `<div class="notif-followback-actions" style="display:flex;gap:6px;margin:0 16px 12px 65px;">
      <button type="button" class="btn btn-sm btn-orange" onclick="event.preventDefault();event.stopPropagation();acceptFollowBack(${n.id},${d.follower_id},this)">↩️ Suivre en retour</button>
      <button type="button" class="btn btn-sm btn-outline" onclick="event.preventDefault();event.stopPropagation();declineFollowBack(${n.id},this)">Ignorer</button>
    </div>` : ""}
    ${showAffiliation ? `<div class="notif-followback-actions" style="display:flex;gap:6px;margin:0 16px 12px 65px;">
      <button type="button" class="btn btn-sm btn-orange" onclick="event.preventDefault();event.stopPropagation();acceptAffiliation(${n.id},${d.initiative_id},this)">✅ Accepter</button>
      <button type="button" class="btn btn-sm btn-outline" onclick="event.preventDefault();event.stopPropagation();refuseAffiliation(${n.id},${d.initiative_id},this)">Refuser</button>
      <button type="button" class="btn btn-sm btn-outline" onclick="event.preventDefault();event.stopPropagation();markNotifRead(${n.id});this.closest('.notif-followback-actions').remove();">Ignorer</button>
    </div>` : ""}
    ${showFusionAdhesion ? `<div class="notif-followback-actions" style="display:flex;gap:6px;margin:0 16px 12px 65px;">
      <button type="button" class="btn btn-sm btn-orange" onclick="event.preventDefault();event.stopPropagation();acceptFusionAdhesion(${n.id},${d.membre_id},this)">🔗 Rattacher</button>
      <button type="button" class="btn btn-sm btn-outline" onclick="event.preventDefault();event.stopPropagation();markNotifRead(${n.id});this.closest('.notif-followback-actions').remove();">Ignorer</button>
    </div>` : ""}
    ${showFusionCagnotte ? `<div class="notif-followback-actions" style="display:flex;gap:6px;margin:0 16px 12px 65px;">
      <button type="button" class="btn btn-sm btn-orange" onclick="event.preventDefault();event.stopPropagation();acceptFusionCagnotte(${n.id},${d.contribution_id},this)">🔗 Rattacher</button>
      <button type="button" class="btn btn-sm btn-outline" onclick="event.preventDefault();event.stopPropagation();markNotifRead(${n.id});this.closest('.notif-followback-actions').remove();">Ignorer</button>
    </div>` : ""}
    ${showAccesDemande ? `<div class="notif-followback-actions" style="display:flex;gap:6px;margin:0 16px 12px 65px;">
      <button type="button" class="btn btn-sm btn-orange" onclick="event.preventDefault();event.stopPropagation();accepterAccesDemande(${n.id},${d.acces_demande_id},this)">✅ Accepter</button>
      <button type="button" class="btn btn-sm btn-outline" onclick="event.preventDefault();event.stopPropagation();refuserAccesDemande(${n.id},${d.acces_demande_id},this)">Refuser</button>
    </div>` : ""}
  </div>`;
}

window.acceptFusionAdhesion = async function(notifId, membreId, btnEl) {
  try {
    await api("POST", `/adhesion-membres/${membreId}/fusionner`);
  } catch(e) { alert("Erreur : " + (e.message || "")); return; }
  try { await api("PATCH", `/notifications/${notifId}/lire`); } catch{}
  const item = document.querySelector(`.notif-item[data-notif-id="${notifId}"]`);
  if (item) {
    item.classList.remove("unread");
    item.querySelector(".notif-unread-dot")?.remove();
    item.querySelector(".notif-followback-actions")?.remove();
  }
  if (typeof showToast === "function") showToast("✅ Fiche adhérent rattachée à votre compte.");
};

window.acceptFusionCagnotte = async function(notifId, contributionId, btnEl) {
  try {
    await api("POST", `/cagnotte-contributions/${contributionId}/fusionner`);
  } catch(e) { alert("Erreur : " + (e.message || "")); return; }
  try { await api("PATCH", `/notifications/${notifId}/lire`); } catch{}
  const item = document.querySelector(`.notif-item[data-notif-id="${notifId}"]`);
  if (item) {
    item.classList.remove("unread");
    item.querySelector(".notif-unread-dot")?.remove();
    item.querySelector(".notif-followback-actions")?.remove();
  }
  if (typeof showToast === "function") showToast("✅ Contribution rattachée à votre compte.");
};

window.acceptAffiliation = async function(notifId, initiativeId, btnEl) {
  try {
    await api("PUT", `/initiatives/${initiativeId}/membres/${CURRENT_USER.id}`, { statut: "accepte" });
  } catch(e) {
    if (e.status === 403 && e.data && e.data.manquants) { afficherModalProfilIncomplet(e); return; }
    alert("Erreur : " + (e.message || "")); return;
  }
  try { await api("PATCH", `/notifications/${notifId}/lire`); } catch{}
  const item = document.querySelector(`.notif-item[data-notif-id="${notifId}"]`);
  if (item) {
    item.classList.remove("unread");
    item.querySelector(".notif-unread-dot")?.remove();
    item.querySelector(".notif-followback-actions")?.remove();
  }
};

window.refuseAffiliation = async function(notifId, initiativeId, btnEl) {
  try {
    await api("PUT", `/initiatives/${initiativeId}/membres/${CURRENT_USER.id}`, { statut: "refuse" });
  } catch(e) { alert("Erreur : " + (e.message || "")); return; }
  try { await api("PATCH", `/notifications/${notifId}/lire`); } catch{}
  const item = document.querySelector(`.notif-item[data-notif-id="${notifId}"]`);
  if (item) {
    item.classList.remove("unread");
    item.querySelector(".notif-unread-dot")?.remove();
    item.querySelector(".notif-followback-actions")?.remove();
  }
};

/* Demande d'accès admin (2026-09-29, demande explicite) — accepter/refuser depuis la
   notification, même patron que acceptAffiliation/refuseAffiliation ci-dessus. Rien d'autre
   ne se passe côté client : c'est la route serveur qui pose expire_at et ouvre réellement
   l'accès, jamais l'interface. */
window.accepterAccesDemande = async function(notifId, demandeId, btnEl) {
  try {
    await api("POST", `/admin/acces-demandes/${demandeId}/repondre`, { accepter: true });
  } catch(e) { alert("Erreur : " + (e.message || "")); return; }
  try { await api("PATCH", `/notifications/${notifId}/lire`); } catch{}
  const item = document.querySelector(`.notif-item[data-notif-id="${notifId}"]`);
  if (item) {
    item.classList.remove("unread");
    item.querySelector(".notif-unread-dot")?.remove();
    item.querySelector(".notif-followback-actions")?.remove();
  }
  if (typeof showToast === 'function') showToast('Accès accordé.', 'success');
};
window.refuserAccesDemande = async function(notifId, demandeId, btnEl) {
  try {
    await api("POST", `/admin/acces-demandes/${demandeId}/repondre`, { accepter: false });
  } catch(e) { alert("Erreur : " + (e.message || "")); return; }
  try { await api("PATCH", `/notifications/${notifId}/lire`); } catch{}
  const item = document.querySelector(`.notif-item[data-notif-id="${notifId}"]`);
  if (item) {
    item.classList.remove("unread");
    item.querySelector(".notif-unread-dot")?.remove();
    item.querySelector(".notif-followback-actions")?.remove();
  }
};

window.acceptFollowBack = async function(notifId, followerId, btnEl) {
  try {
    await api("POST", `/users/${followerId}/suivre-retour`);
    await api("PATCH", `/notifications/${notifId}/lire`);
    const item = document.querySelector(`.notif-item[data-notif-id="${notifId}"]`);
    if (item) {
      item.classList.remove("unread");
      item.querySelector(".notif-unread-dot")?.remove();
      item.querySelector(".notif-followback-actions")?.remove();
    }
  } catch(e) { alert("Erreur : " + (e.message || "")); }
};

window.declineFollowBack = async function(notifId, btnEl) {
  try { await api("PATCH", `/notifications/${notifId}/lire`); } catch{}
  const item = document.querySelector(`.notif-item[data-notif-id="${notifId}"]`);
  if (item) {
    item.classList.remove("unread");
    item.querySelector(".notif-unread-dot")?.remove();
    item.querySelector(".notif-followback-actions")?.remove();
  }
};

function escapeHtml(s) { return String(s||"").replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;"); }
function fmtDateGlobal(str){
  try{
    let s = String(str||"").trim();
    // Certaines colonnes *_at, quand la table existait déjà avant la traduction datetime('now')
    // → to_char(...) (voir server/db-pg.js), gardent un DEFAULT Postgres brut ("now()") : le texte
    // stocké est alors "YYYY-MM-DD HH:MM:SS.ffffff+00" (microsecondes + décalage UTC), pas le format
    // SQLite "YYYY-MM-DD HH:MM:SS" attendu ci-dessous. new Date() n'accepte que 3 décimales de
    // milliseconde, et rajouter un "Z" à une chaîne qui porte déjà un décalage produit un Invalid
    // Date silencieux (pas d'exception) — d'où "Invalid Date" affiché tel quel côté utilisateur.
    s = s.replace(/(\.\d{3})\d+/, "$1");
    // PostgreSQL écrit un décalage court "+00"/"-05" (2 chiffres, sans minutes) — new Date()
    // exige le format complet ISO "±HH:MM", un décalage à 2 chiffres seul est rejeté (Invalid Date).
    s = s.replace(/([+-]\d{2})$/, "$1:00");
    const hasTz = /[zZ]$|[+-]\d{2}:\d{2}$/.test(s);
    const iso = s.replace(" ", "T") + (hasTz ? "" : "Z");
    return new Date(iso).toLocaleDateString("fr-FR",{day:"numeric",month:"short",year:"numeric"});
  } catch{ return str||""; }
}

window.markNotifRead = async function(id) {
  try { await api("PATCH", `/notifications/${id}/lire`); } catch{}
  const item = document.querySelector(`.notif-item[data-notif-id="${id}"]`);
  if (item) { item.classList.remove("unread"); item.querySelector(".notif-unread-dot")?.remove(); }
};

window.markAllNotifsRead = async function() {
  try { await api("POST", "/notifications/lire-tout"); } catch{}
  document.querySelectorAll(".notif-item.unread").forEach(el => {
    el.classList.remove("unread");
    el.querySelector(".notif-unread-dot")?.remove();
  });
  const badge = document.getElementById("notif-badge");
  if (badge) badge.classList.remove("show");
};

async function openNotifDropdown(btn) {
  const dd = document.getElementById("notif-dropdown");
  if (!dd) return;
  const isOpen = dd.classList.contains("open");
  // Ferme tous les dropdowns ouverts
  document.querySelectorAll(".notif-dropdown.open").forEach(el => el.classList.remove("open"));
  if (isOpen) return;
  // Sur mobile, le dropdown passe en position:fixed plein écran (responsive.v2.css) ; mais tant
  // qu'il reste un descendant de <header class="topbar"> (position:sticky, qui crée son propre
  // contexte d'empilement), il ne s'affiche jamais au-dessus des bandeaux de la page (ex. bandeau
  // de vérification d'e-mail) même avec un z-index très élevé, car son empilement reste local au
  // topbar. On le détache donc de <body> directement sur mobile pour qu'il s'affiche réellement
  // au-dessus de tout (bug signalé par un utilisateur sur téléphone le 2026-09-19).
  const bellWrap = btn && btn.closest(".notif-bell-wrap");
  if (window.innerWidth <= 767) {
    if (dd.parentElement !== document.body) document.body.appendChild(dd);
  } else if (bellWrap && dd.parentElement !== bellWrap) {
    bellWrap.appendChild(dd);
  }
  dd.classList.add("open");
  dd.innerHTML = `<div class="notif-dd-head"><span class="notif-dd-title">Notifications</span></div>
    <div class="notif-list"><div class="notif-empty">Chargement…</div></div>`;
  try {
    const data = await api("GET", "/notifications?limit=20");
    const items = data.notifications || [];
    dd.innerHTML = `
      <div class="notif-dd-head">
        <span class="notif-dd-title">Notifications</span>
        <button class="notif-dd-markall" onclick="markAllNotifsRead()">Tout marquer comme lu</button>
      </div>
      <div class="notif-list">
        ${items.length ? items.map(renderNotifItem).join("") : `<div class="notif-empty">Aucune notification</div>`}
      </div>
      <div class="notif-dd-footer"><a href="#">Voir tout →</a></div>`;
    // MAJ badge
    const nb = document.getElementById("notif-badge");
    if (nb) { nb.classList.remove("show"); }
  } catch { dd.innerHTML = `<div class="notif-empty">Erreur de chargement.</div>`; }
}

// Ferme le dropdown au clic extérieur
document.addEventListener("click", e => {
  // Le dropdown peut désormais être détaché de .notif-bell-wrap (voir openNotifDropdown, mobile) :
  // un clic à l'intérieur du dropdown lui-même ne doit pas non plus être considéré comme "extérieur".
  if (!e.target.closest(".notif-bell-wrap") && !e.target.closest("#notif-dropdown")) {
    document.querySelectorAll(".notif-dropdown.open").forEach(el => el.classList.remove("open"));
  }
});

/* ---------- Bandeau de rappel : vérification d'adresse e-mail ---------- */
function showEmailVerifBanner(user) {
  if (!user || user.email_verifie) return;
  const dismissKey = "da_verif_banner_dismiss";
  const dismissedAt = Number(localStorage.getItem(dismissKey) || 0);
  if (Date.now() - dismissedAt < 6 * 3600000) return; // re-proposer après 6h
  if (document.getElementById("email-verif-banner")) return;

  const bar = document.createElement("div");
  bar.id = "email-verif-banner";
  /* z-index:45, volontairement SOUS le .topbar (50) : ce bandeau est prepend() sur <body>,
     donc hors du contexte d'empilement du topbar — à 900, il couvrait complètement le
     bouton menu mobile #sidebar-toggle (position:fixed, piégé dans le contexte du topbar
     malgré son propre z-index élevé, puisqu'un ancêtre position:sticky avec z-index crée
     un contexte d'empilement que ses descendants fixed ne peuvent pas dépasser). Bug réel
     constaté : bouton visible mais clic impossible dès qu'un compte a l'e-mail non vérifié. */
  bar.style.cssText = "position:sticky;top:0;z-index:45;background:#FEF3C7;color:#92400E;padding:10px 16px;font-size:13px;font-weight:600;display:flex;align-items:center;justify-content:center;gap:14px;flex-wrap:wrap;";
  bar.innerHTML = `
    <span>✉️ Confirmez votre adresse e-mail pour sécuriser votre compte.</span>
    <button id="verif-resend-btn" style="background:#92400E;color:#fff;border:none;border-radius:6px;padding:4px 12px;font-size:12px;font-weight:700;cursor:pointer;">Renvoyer l'e-mail</button>
    <button id="verif-dismiss-btn" style="background:none;border:none;color:#92400E;font-size:16px;cursor:pointer;line-height:1;">✕</button>`;
  document.body.prepend(bar);

  document.getElementById("verif-dismiss-btn").onclick = () => {
    localStorage.setItem(dismissKey, String(Date.now()));
    bar.remove();
  };
  document.getElementById("verif-resend-btn").onclick = async (e) => {
    const btn = e.target;
    btn.disabled = true; btn.textContent = "Envoi…";
    try {
      const r = await api("POST", "/auth/resend-verification");
      btn.textContent = r.deja_verifie ? "Déjà vérifié ✓" : "Envoyé ✓";
    } catch (err) {
      btn.textContent = "Réessayer";
      btn.disabled = false;
    }
  };
}

/* ═══════════════════════════════════════════════════════════════════════════
   RELANCE « REMPLISSEZ VOTRE PROFIL PUBLIC » (2026-10-08, demande explicite)
   1) Bouton rouge « Relance » sur les cartes de l'annuaire : visible seulement de
      l'administrateur et des administrateurs juniors autorisés, et seulement pour un compte
      dont le profil public est incomplet (mêmes critères que le serveur : manquantsProfilPublic).
      Le droit réel est revérifié par le serveur à l'envoi : masquer le bouton ne protège rien.
   2) Affiche au milieu de l'écran du compte relancé (bleu apaisant, léger scintillement) :
      elle LISTE chaque information manquante ; chaque ligne mène directement au bon formulaire.
      Après chaque enregistrement elle revient, la ligne remplie est cochée ✅, jusqu'au merci final.
   ═══════════════════════════════════════════════════════════════════════════ */
/* Lu AU CHARGEMENT du script, avant que la page ne nettoie son adresse (replaceState) : sur une
   page ouverte par un clic de l'affiche, le formulaire demandé s'ouvre seul — l'affiche ne
   doit pas se superposer à lui. */
const RP_ARRIVEE_COMPLETER = /[?&]completer=/.test(location.search);

function relanceProfilIncomplet(o, type) {
  const origine = !!daOrigineDeclaree(o);
  if (type === 'initiative') {
    /* Seul le domaine d'activité NOUVEAU compte : l'ancien champ « domaine » n'est pas affiché
       sur la carte, la personne ne le voit donc pas comme rempli. */
    const dom = (typeof domaineActiviteInfo === 'function') ? domaineActiviteInfo(o.domaine_principal) : o.domaine_principal;
    return !origine || !dom;
  }
  if (type === 'organisme') return !origine;
  const dom = (typeof domaineActiviteInfo === 'function') ? domaineActiviteInfo(o.domaine_principal) : o.domaine_principal;
  return !(o.ville && o.pays) || !origine || !dom;
}

let _relanceDroitPromesse = null;
function relanceProfilChargerDroit() {
  if (!_relanceDroitPromesse) {
    _relanceDroitPromesse = api('GET', '/admin/relances-profil/droit')
      .then(r => {
        window.__relanceDroit = !!(r && r.autorise);
        if (window.__relanceDroit) document.querySelectorAll('.relance-profil-btn[data-relance-jr="1"]').forEach(b => { b.style.display = ''; });
      })
      .catch(() => { window.__relanceDroit = false; });
  }
  return _relanceDroitPromesse;
}

function relanceProfilBoutonHtml(cibleId, estMoi, incomplet) {
  if (!incomplet || estMoi || !cibleId || typeof CURRENT_USER === 'undefined' || !CURRENT_USER) return '';
  const role = CURRENT_USER.role;
  if (role !== 'administrateur' && role !== 'administrateur_junior') return '';
  const junior = role === 'administrateur_junior';
  if (junior && window.__relanceDroit === undefined) relanceProfilChargerDroit();
  if (junior && window.__relanceDroit === false) return '';
  const cache = junior && !window.__relanceDroit;
  return `<button type="button" class="ann-card-btn relance-profil-btn" data-relance-jr="${junior ? 1 : 0}"${cache ? ' style="display:none"' : ''} title="Envoie à cette personne une affiche listant ce qu'il lui reste à remplir sur son profil public" onclick="event.stopPropagation(); relanceProfilEnvoyer(${cibleId}, this)">📣 Relance</button>`;
}

window.relanceProfilEnvoyer = async function (cibleId, bouton) {
  if (!confirm("Envoyer une relance à cette personne ? Une affiche lui listera ce qu'il lui reste à remplir sur son profil public.")) return;
  const ancien = bouton ? bouton.innerHTML : '';
  if (bouton) { bouton.disabled = true; bouton.innerHTML = '⏳ Envoi…'; }
  try {
    await api('POST', '/admin/relances-profil', { user_id: cibleId });
    if (bouton) { bouton.innerHTML = '✅ Relance envoyée'; bouton.classList.add('relance-profil-envoyee'); }
  } catch (e) {
    if (bouton) {
      if (e.data && e.data.deja) { bouton.innerHTML = '⏳ Déjà relancé'; bouton.classList.add('relance-profil-envoyee'); }
      else { bouton.disabled = false; bouton.innerHTML = ancien; }
    }
    alert(e.message || "Erreur lors de l'envoi de la relance.");
  }
};

function injectRelanceProfilStyles() {
  if (document.getElementById('relance-profil-style')) return;
  const st = document.createElement('style');
  st.id = 'relance-profil-style';
  st.textContent = `
.relance-profil-btn{background:#dc2626 !important;color:#fff !important;border:1px solid #b91c1c !important;font-weight:700;}
.relance-profil-btn:hover{background:#b91c1c !important;}
.relance-profil-btn.relance-profil-envoyee{background:#fee2e2 !important;color:#991b1b !important;border-color:#fecaca !important;cursor:default;}
.rp-overlay{position:fixed;inset:0;z-index:10000;display:flex;align-items:center;justify-content:center;padding:16px;background:rgba(15,40,80,.45);animation:rp-fondu .35s ease-out;}
.rp-carte{position:relative;overflow:hidden;width:min(560px,100%);max-height:92vh;overflow-y:auto;box-sizing:border-box;padding:30px 28px 22px;border-radius:20px;text-align:center;color:#0c2d5a;
  background:linear-gradient(135deg,#dbeafe 0%,#bfdbfe 45%,#e0f2fe 100%);border:2px solid #93c5fd;
  box-shadow:0 0 0 4px rgba(147,197,253,.35),0 18px 50px rgba(30,64,175,.35);animation:rp-pouls 3.2s ease-in-out infinite;}
.rp-carte::before{content:"";position:absolute;top:0;left:-60%;width:40%;height:100%;pointer-events:none;
  background:linear-gradient(100deg,transparent,rgba(255,255,255,.7),transparent);transform:skewX(-18deg);animation:rp-brillance 3.6s ease-in-out infinite;}
.rp-icone{font-size:38px;line-height:1;margin-bottom:8px;}
.rp-titre{margin:0 0 8px;font-size:22px;font-weight:800;color:#1e3a8a;line-height:1.25;}
.rp-texte{margin:0 0 12px;font-size:15px;line-height:1.55;color:#1e3a5f;}
.rp-ok{margin:0 0 12px;padding:8px 12px;border-radius:10px;background:#dcfce7;border:1px solid #86efac;color:#166534;font-weight:700;font-size:14px;}
.rp-liste{list-style:none;margin:0 0 14px;padding:0;display:flex;flex-direction:column;gap:8px;text-align:left;position:relative;}
.rp-ligne{display:flex;align-items:center;gap:10px;padding:12px 14px;border-radius:12px;background:#fff;border:1.5px solid #93c5fd;color:#1e3a8a;font-weight:700;font-size:15px;text-decoration:none;box-shadow:0 2px 8px rgba(37,99,235,.12);}
a.rp-ligne:hover,a.rp-ligne:focus-visible{background:#eff6ff;border-color:#2563eb;outline:none;}
.rp-ligne .rp-fleche{margin-left:auto;color:#2563eb;font-size:18px;}
.rp-ligne.rp-fait{background:#f0fdf4;border-color:#bbf7d0;color:#15803d;box-shadow:none;}
.rp-ligne.rp-fait .rp-lib{text-decoration:line-through;opacity:.8;}
.rp-signature{margin:8px 0 6px;font-size:13.5px;font-style:italic;color:#3b5b8c;}
/* La carte est CLAIRE (dégradé bleu pâle) et s'ajoute au <body> : sous le design « Nuit dorée » (class="nd"), les règles globales h1/h2 → blanc et, sur
   téléphone, a/p → or / gris clair l'atteignaient (titre, texte et lignes quasi invisibles, capture d'écran du 2026-10-18). Elle restaure donc ses encres
   foncées, quel que soit le thème de la page et l'habillage téléphone. */
html body .rp-carte .rp-titre{color:#1e3a8a!important}
html body .rp-carte .rp-texte{color:#1e3a5f!important}
html body .rp-carte .rp-signature{color:#3b5b8c!important}
html body .rp-carte a.rp-ligne,html body .rp-carte .rp-ligne{color:#1e3a8a!important}
html body .rp-carte .rp-ligne.rp-fait{color:#15803d!important}
html body .rp-carte .rp-ligne .rp-fleche{color:#2563eb!important}
html body .rp-carte .rp-ok{color:#166534!important}
html body .rp-carte .rp-bouton{color:#fff!important}
html body .rp-carte .rp-plus-tard,html body .rp-carte .po-deco{color:#475f86!important}
.rp-bouton{display:inline-block;margin-top:6px;padding:11px 24px;border:none;border-radius:999px;background:#2563eb;color:#fff;font-weight:800;font-size:15px;cursor:pointer;box-shadow:0 6px 16px rgba(37,99,235,.4);}
.rp-bouton:hover{background:#1d4ed8;}
.rp-plus-tard{display:block;margin:10px auto 0;background:none;border:none;color:#475f86;font-size:12.5px;text-decoration:underline;cursor:pointer;padding:6px;}
@keyframes rp-fondu{from{opacity:0}to{opacity:1}}
@keyframes rp-pouls{0%,100%{box-shadow:0 0 0 4px rgba(147,197,253,.35),0 18px 50px rgba(30,64,175,.35)}50%{box-shadow:0 0 0 9px rgba(147,197,253,.18),0 18px 56px rgba(37,99,235,.45)}}
@keyframes rp-brillance{0%{left:-60%}55%,100%{left:130%}}
@media (prefers-reduced-motion:reduce){.rp-carte,.rp-carte::before,.rp-overlay{animation:none}}`;
  document.head.appendChild(st);
}

/* Mémoire de la liste déjà montrée (le temps de l'onglet) : c'est elle qui permet de cocher ✅
   ce qui vient d'être rempli et de dire merci à la fin. Vidée à la clôture. */
const RP_CLE_VUS = 'da_relance_profil_vus';
function rpLireVus() { try { return JSON.parse(sessionStorage.getItem(RP_CLE_VUS) || '[]'); } catch (e) { return []; } }
function rpEcrireVus(v) { try { if (v && v.length) sessionStorage.setItem(RP_CLE_VUS, JSON.stringify(v)); else sessionStorage.removeItem(RP_CLE_VUS); } catch (e) { /* stockage indisponible : l'affiche reste fonctionnelle */ } }

function rpOuvrirOverlay(carteHtml) {
  injectRelanceProfilStyles();
  const ancien = document.getElementById('rp-overlay');
  if (ancien) ancien.remove();
  const ov = document.createElement('div');
  ov.id = 'rp-overlay';
  ov.className = 'rp-overlay';
  ov.setAttribute('role', 'dialog');
  ov.setAttribute('aria-modal', 'true');
  ov.setAttribute('aria-labelledby', 'rp-titre');
  ov.innerHTML = `<div class="rp-carte" id="rp-carte">${carteHtml}</div>`;
  document.body.appendChild(ov);
  return ov;
}

async function afficherRelanceProfil(user, opts) {
  opts = opts || {};
  if (!user) return;
  if (/(^|\/)(login|inscription)\.html$/.test(location.pathname)) return;
  if (!opts.apresSauvegarde && RP_ARRIVEE_COMPLETER) return;
  if (!opts.apresSauvegarde && document.getElementById('rp-overlay')) return;
  let r;
  try { r = await api('GET', '/relances-profil/active'); } catch (e) { return; }
  if (!r) return;
  const vus = rpLireVus();

  if (!r.relance) {
    /* Plus rien ne manque : merci — uniquement si la personne était en plein parcours. */
    if (r.terminee && vus.length) {
      rpEcrireVus([]);
      const ov = rpOuvrirOverlay(`
        <div class="rp-icone" aria-hidden="true">💙</div>
        <h2 class="rp-titre" id="rp-titre">Merci, votre profil public est complet !</h2>
        <p class="rp-texte">Vous êtes maintenant mieux placé pour être trouvé et mis en relation sur la plateforme.</p>
        <p class="rp-signature">L'équipe Diaspo'Actif</p>
        <button type="button" class="rp-bouton" id="rp-fin">Fermer</button>`);
      ov.querySelector('#rp-fin').addEventListener('click', () => ov.remove());
    }
    return;
  }

  const rel = r.relance;
  const restants = rel.manquants || [];
  /* Liste affichée = tout ce qui avait été montré + ce qui manque (dans l'ordre d'origine). */
  const cles = new Set(restants.map(m => m.cle));
  const ordre = [];
  vus.forEach(v => { if (!ordre.find(o => o.cle === v.cle)) ordre.push({ cle: v.cle, libelle: v.libelle }); });
  restants.forEach(m => { if (!ordre.find(o => o.cle === m.cle)) ordre.push({ cle: m.cle, libelle: m.libelle }); });
  rpEcrireVus(ordre);
  const faitsNouveaux = ordre.filter(o => !cles.has(o.cle));

  const lignes = ordre.map(o => {
    const m = restants.find(x => x.cle === o.cle);
    return m
      ? `<li><a class="rp-ligne" href="${m.lien}"><span aria-hidden="true">📝</span><span class="rp-lib">${esc2Rp(o.libelle)}</span><span class="rp-fleche" aria-hidden="true">›</span></a></li>`
      : `<li><div class="rp-ligne rp-fait"><span aria-hidden="true">✅</span><span class="rp-lib">${esc2Rp(o.libelle)}</span></div></li>`;
  }).join('');
  const n = restants.length;
  const ov = rpOuvrirOverlay(`
    <div class="rp-icone" aria-hidden="true">💙</div>
    <h2 class="rp-titre" id="rp-titre">Merci de remplir votre profil public</h2>
    ${opts.apresSauvegarde && faitsNouveaux.length ? '<div class="rp-ok">✅ C’est enregistré, merci !</div>' : ''}
    <p class="rp-texte">Ceci est important pour la mise en relation sur notre plateforme. ${n > 1 ? `Il vous reste <strong>${n} informations</strong> à renseigner : cliquez sur une ligne, vous arrivez directement au bon endroit.` : 'Il vous reste <strong>une information</strong> : cliquez dessus, vous arrivez directement au bon endroit.'}</p>
    <ul class="rp-liste">${lignes}</ul>
    <p class="rp-signature">L'équipe Diaspo'Actif</p>
    <button type="button" class="rp-plus-tard" id="rp-fermer">Plus tard</button>`);
  const fermer = () => { api('POST', `/relances-profil/${rel.id}/fermer`).catch(() => {}); rpEcrireVus([]); ov.remove(); };
  ov.querySelector('#rp-fermer').addEventListener('click', fermer);
  document.addEventListener('keydown', function esc(e) {
    if (e.key === 'Escape' && document.getElementById('rp-overlay') === ov) { fermer(); document.removeEventListener('keydown', esc); }
  });
}
function esc2Rp(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }

/* Cartouche « Faites le compte-rendu de votre événement » (2026-11-21, demande explicite) : à la connexion, le créateur d'un événement terminé sans
   compte-rendu publié voit une vraie cartouche (Ignorer / Me le rappeler plus tard / Ne plus afficher), pas seulement une notification.
   Le script est chargé à la demande ; les règles sont côté serveur (server/cr-rappel.js). */
function proposerCompteRendu(user) {
  if (!user) return;
  const lancer = () => { if (window.DACrRappel) window.DACrRappel.demarrer(); };
  if (window.DACrRappel) { lancer(); return; }
  const s = document.createElement('script');
  s.src = '/assets/cr-rappel-carte.js?v=1'; s.async = true; s.onload = lancer;
  document.head.appendChild(s);
}

/* Appelée après chaque enregistrement d'un formulaire du profil : si la personne est en plein
   parcours « relance », la liste revient, mise à jour. Sans parcours en cours, ne fait rien. */
window.relanceProfilApresSauvegarde = function () {
  if (!rpLireVus().length || typeof CURRENT_USER === 'undefined' || !CURRENT_USER) return;
  setTimeout(() => afficherRelanceProfil(CURRENT_USER, { apresSauvegarde: true }), 450);
};

/* ═══════════════════════════════════════════════════════════════════════════
   PROFIL PUBLIC OBLIGATOIRE (2026-10-09, demande explicite)
   Un compte dont l'obligation est active (GET /api/auth/me → profil_obligatoire.actif, calculé par
   server/profil-obligatoire.js) est AUTOMATIQUEMENT dirigé vers sa fiche dès qu'il se connecte, sans
   pouvoir refuser : sur toute autre page il est ramené à sa fiche. Il y voit « Merci de bien vouloir
   renseigner vos informations », son ÉTAT DE PROFIL (pourcentage et objectif) et chaque point à remplir,
   cliquable pour arriver exactement au bon formulaire. Après chaque enregistrement la liste revient,
   mise à jour, jusqu'au seuil (100 % utilisateur, 50 % autres) puis un message de remerciement.
   ═══════════════════════════════════════════════════════════════════════════ */
const PO_PAGES_EDITION = /(^|\/)(profil|initiative|profil-collectivite|confidentialite|login|inscription|verifier-email|email-verifie|mot-de-passe-oublie|reset-password|reinitialiser|charte)(\.html)?$/;
/* Pages où le membre reste LIBRE de lire et d'agir (commenter, réagir, partager, s'inscrire…) malgré l'obligation (2026-10-12, demande explicite :
   « je ne souhaite pas bloquer les actions telles que commenter, partager ou réagir ») : il n'est pas ramené à sa fiche, un bandeau
   permanent lui rappelle ce qu'il lui reste à remplir. Sur toutes les autres pages le retour à la fiche reste forcé. */
const PO_PAGES_LIBRES = /(^|\/)(fil-actualite(-app)?|evenements(-app)?|actualites|agenda|annuaire|messagerie)(\.html)?$/;
const PO_CLE_ACTIF = 'da_profil_obligatoire_actif';
window.__poActif = false;

function poCibleProfil(user) {
  return user.role === 'collectivite' ? `profil-collectivite.html?id=${encodeURIComponent(user.id)}` : 'profil.html?obligatoire=1';
}
function poMarquer(actif) { try { if (actif) sessionStorage.setItem(PO_CLE_ACTIF, '1'); else sessionStorage.removeItem(PO_CLE_ACTIF); } catch (e) { /* stockage indisponible */ } }
function poFlag() { try { return sessionStorage.getItem(PO_CLE_ACTIF) === '1'; } catch (e) { return false; } }

function injectPoStyles() {
  if (document.getElementById('po-style')) return;
  injectRelanceProfilStyles();
  const st = document.createElement('style');
  st.id = 'po-style';
  st.textContent = `
.po-etat{margin:0 0 14px;padding:12px 14px;border-radius:12px;background:#fff;border:1.5px solid #93c5fd;text-align:left}
.po-etat-titre{display:flex;justify-content:space-between;gap:10px;font-weight:800;color:#1e3a8a;font-size:14.5px;margin-bottom:8px}
.po-barre{position:relative;height:12px;border-radius:999px;background:#dbeafe;overflow:hidden}
.po-barre>i{display:block;height:100%;border-radius:999px;background:linear-gradient(90deg,#2563eb,#38bdf8);transition:width .5s ease}
.po-objectif{margin-top:6px;font-size:12px;color:#3b5b8c}
.po-section{margin:4px 0 6px;font-size:12px;font-weight:800;letter-spacing:.06em;text-transform:uppercase;color:#3b5b8c;text-align:left}
.po-deco{display:block;margin:10px auto 0;background:none;border:none;color:#475f86;font-size:12.5px;text-decoration:underline;cursor:pointer;padding:6px}
#po-bandeau{position:fixed;top:0;left:0;right:0;z-index:9990;display:flex;align-items:center;justify-content:center;gap:12px;flex-wrap:wrap;padding:8px 14px;background:linear-gradient(135deg,#1e3a8a,#2563eb);color:#fff;font-size:13.5px;font-weight:600;box-shadow:0 2px 10px rgba(30,64,175,.35)}
#po-bandeau b{font-weight:800}
#po-bandeau button{border:none;border-radius:999px;padding:6px 14px;background:#fff;color:#1e3a8a;font-weight:800;font-size:12.5px;cursor:pointer}
body.po-avec-bandeau{padding-top:var(--po-h,44px)}
/* Barres collantes de la page (barre du site, barre de l'appli téléphone) : elles se calent SOUS le bandeau au lieu de passer dessous (2026-10-18, capture
   d'écran de l'utilisateur : sur téléphone le bandeau, sur deux lignes, recouvrait la barre « Profil » et le haut du contenu). --po-h = hauteur mesurée. */
body.po-avec-bandeau .topbar,body.po-avec-bandeau #m-site-top{top:var(--po-h,44px)!important}
/* Tiroir latéral et bouton « Menu » des tableaux de bord (tous les types de compte) : calés à 58 px / 74 px du haut, soit sous la barre du site — donc à décaler du bandeau. */
body.po-avec-bandeau .sidebar{top:calc(58px + var(--po-h,44px))!important;height:calc(100vh - 58px - var(--po-h,44px))!important}
@media (max-width:768px){body.po-avec-bandeau .sidebar-toggle{top:calc(74px + var(--po-h,44px))!important}}
#po-bandeau .po-court{display:none}
@media (max-width:600px){
  #po-bandeau{gap:8px;padding:6px 10px;font-size:12.5px;flex-wrap:nowrap;justify-content:space-between;padding-top:calc(6px + env(safe-area-inset-top))}
  #po-bandeau .po-txt{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  #po-bandeau .po-long{display:none}
  #po-bandeau .po-court{display:inline}
  #po-bandeau button{flex:none;padding:6px 12px;min-height:32px}
}`;
  document.head.appendChild(st);
}

function poBandeau(g, versFiche) {
  injectPoStyles();
  let b = document.getElementById('po-bandeau');
  if (!b) {
    b = document.createElement('div');
    b.id = 'po-bandeau';
    document.body.appendChild(b);
    document.body.classList.add('po-avec-bandeau');
  }
  b.innerHTML = g.photo_seule
    ? `<span>📷 Une <b>photo de profil</b> est obligatoire pour utiliser Diaspo’Actif</span><button type="button" id="po-voir">Ajouter ma photo</button>`
    : `<span class="po-txt">📋 <span class="po-long">État de votre profil</span><span class="po-court">Profil</span> : <b>${g.pct} %</b> — objectif <b>${g.seuil} %</b></span><button type="button" id="po-voir" aria-label="Voir ce qu’il me reste à remplir"><span class="po-long">Voir ce qu’il me reste à remplir</span><span class="po-court">Voir</span></button>`;
  poMesurerBandeau();
  /* Page libre : le bouton mène à la fiche (la carte plein écran, sans fermeture, y est réservée). */
  b.querySelector('#po-voir').addEventListener('click', () => versFiche ? window.location.assign(versFiche) : poOuvrirCarte(g));
}
/* Hauteur réelle du bandeau (1 ou 2 lignes selon l'écran) : le contenu est décalé d'autant, les barres collantes se calent dessous. */
function poMesurerBandeau() {
  const b = document.getElementById('po-bandeau');
  if (!b) return;
  document.documentElement.style.setProperty('--po-h', b.offsetHeight + 'px');
  if (!window.__poMesureLie) { window.__poMesureLie = true; window.addEventListener('resize', poMesurerBandeau); window.addEventListener('orientationchange', poMesurerBandeau); }
}
function poRetirerBandeau() {
  const b = document.getElementById('po-bandeau');
  if (b) b.remove();
  document.body.classList.remove('po-avec-bandeau');
  document.documentElement.style.removeProperty('--po-h');
}

async function poDeconnexion() {
  try { await api('POST', '/auth/logout', {}); } catch (e) { /* on part quand même */ }
  poMarquer(false);
  window.location.href = 'index.html';
}
window.poDeconnexion = poDeconnexion;

function poOuvrirCarte(g) {
  injectPoStyles();
  if (g.photo_seule) return poOuvrirCartePhoto(g);
  const manquants = g.points.filter(p => !p.ok);
  const faits = g.points.filter(p => p.ok);
  const ligneFaite = p => `<li><div class="rp-ligne rp-fait"><span aria-hidden="true">✅</span><span class="rp-lib">${esc2Rp(p.libelle)}</span></div></li>`;
  const ligneAFaire = p => `<li><a class="rp-ligne" href="${esc2Rp(p.lien)}"><span aria-hidden="true">📝</span><span class="rp-lib">${esc2Rp(p.libelle)}</span><span class="rp-fleche" aria-hidden="true">›</span></a></li>`;
  const ov = rpOuvrirOverlay(`
    <div class="rp-icone" aria-hidden="true">💙</div>
    <h2 class="rp-titre" id="rp-titre">Merci de bien vouloir renseigner vos informations</h2>
    ${g.apresEnregistrement ? '<div class="rp-ok">✅ C’est enregistré, merci !</div>' : ''}
    <p class="rp-texte">Pour être trouvé et mis en relation sur Diaspo’Actif, votre profil public doit être renseigné à au moins <strong>${g.seuil} %</strong>.</p>
    <div class="po-etat" aria-live="polite">
      <div class="po-etat-titre"><span>État de votre profil</span><span>${g.pct} %</span></div>
      <div class="po-barre" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${g.pct}"><i style="width:${Math.max(2, Math.min(100, g.pct))}%"></i></div>
      <div class="po-objectif">Objectif : ${g.seuil} % · ${g.remplis} élément${g.remplis > 1 ? 's' : ''} renseigné${g.remplis > 1 ? 's' : ''} sur ${g.total}</div>
    </div>
    <div class="po-section">À renseigner (${manquants.length})</div>
    <ul class="rp-liste">${manquants.map(ligneAFaire).join('')}</ul>
    ${faits.length ? `<div class="po-section">Déjà renseigné (${faits.length})</div><ul class="rp-liste">${faits.map(ligneFaite).join('')}</ul>` : ''}
    <p class="rp-signature">L'équipe Diaspo'Actif</p>
    <button type="button" class="po-deco" id="po-deco">Se déconnecter</button>`);
  ov.querySelector('#po-deco').addEventListener('click', poDeconnexion);
  /* Pas de « Plus tard » ni de fermeture : l'obligation n'est levée que par le seuil atteint. */
  return ov;
}

/* Seule la photo manque : message dédié, sans barre de pourcentage. */
function poOuvrirCartePhoto(g) {
  const p = g.points[0];
  const ov = rpOuvrirOverlay(`
    <div class="rp-icone" aria-hidden="true">📷</div>
    <h2 class="rp-titre" id="rp-titre">Merci d’ajouter votre photo de profil</h2>
    <p class="rp-texte">La photo de profil (le logo pour une structure) est <strong>obligatoire</strong> : elle permet aux autres membres de vous reconnaître et de vous faire confiance. Il suffit d’un instant.</p>
    <ul class="rp-liste"><li><a class="rp-ligne" href="${esc2Rp(p.lien)}"><span aria-hidden="true">📝</span><span class="rp-lib">${esc2Rp(p.libelle)}</span><span class="rp-fleche" aria-hidden="true">›</span></a></li></ul>
    <p class="rp-signature">L'équipe Diaspo'Actif</p>
    <button type="button" class="po-deco" id="po-deco">Se déconnecter</button>`);
  ov.querySelector('#po-deco').addEventListener('click', poDeconnexion);
  return ov;
}

function poMerci(photo) {
  poMarquer(false);
  window.__poActif = false;
  poRetirerBandeau();
  const ov = rpOuvrirOverlay(`
    <div class="rp-icone" aria-hidden="true">💙</div>
    <h2 class="rp-titre" id="rp-titre">${photo ? 'Merci, votre photo de profil est enregistrée !' : 'Merci, votre profil public est renseigné !'}</h2>
    <p class="rp-texte">${photo ? 'Les autres membres peuvent maintenant vous reconnaître.' : 'Vous êtes maintenant mieux placé pour être trouvé et mis en relation sur la plateforme.'}</p>
    <p class="rp-signature">L'équipe Diaspo'Actif</p>
    <button type="button" class="rp-bouton" id="po-fin">Continuer</button>`);
  ov.querySelector('#po-fin').addEventListener('click', () => { ov.remove(); ouvrirAbonnementSiDu(window.__poUser); });
}

/* ═══ OUVERTURE DE LA PAGE PREMIUM APRÈS LE PROFIL PUBLIC (2026-10-12, demande explicite) ═══
   Dès que le profil public est rempli, un compte utilisateur ou initiative est dirigé UNE fois vers la page Premium de SON type
   (premium.html?type=…) : il y voit les prix et peut souscrire tout de suite, ou « Reporter à plus tard ». Le serveur décide
   (GET /api/auth/me → ouverture_abonnement) et retient que la page a été montrée (POST /api/auth/ouverture-abonnement-vue,
   appelé par premium.html) : pas de répétition. Garde de session en plus, au cas où l'enregistrement échouerait. */
const ABO_PAGES_EXCLUES = /(^|\/)(premium|mon-abonnement|login|inscription|verifier-email|email-verifie|mot-de-passe-oublie|reset-password|reinitialiser|charte)(\.html)?$/;
function ouvrirAbonnementSiDu(user) {
  try {
    if (!user || !user.ouverture_abonnement || window.__poActif) return;
    if (ABO_PAGES_EXCLUES.test(location.pathname)) return;
    if (document.getElementById('po-fin')) return;               /* le merci est à l'écran : son bouton « Continuer » s'en charge */
    if (new URLSearchParams(location.search).get('paiement')) return;
    if (sessionStorage.getItem('da_abo_ouvert') === '1') return;
    sessionStorage.setItem('da_abo_ouvert', '1');
    location.replace('premium.html?type=' + (user.role === 'initiative' ? 'initiative' : 'utilisateur') + '&bienvenue=1');
  } catch (e) { /* stockage indisponible : on n'ouvre rien plutôt que de risquer une boucle */ }
}
window.ouvrirAbonnementSiDu = ouvrirAbonnementSiDu;

/* Mise à jour des documents légaux (2026-10-12) : bandeau tant que la nouvelle version n'a pas été acceptée. Calculé par GET /api/auth/me (legal_a_accepter). */
/* Invitation à activer les notifications à la connexion (2026-10-13, demande explicite) : voir assets/notif-invite.js. */
function proposerNotifications(user) {
  const go = () => { try { window.DaNotifInvite.proposer(user); } catch (e) { /* silencieux */ } };
  if (window.DaNotifInvite) return go();
  const sc = document.createElement('script'); sc.src = '/assets/notif-invite.js?v=20261013b'; sc.onload = go; document.head.appendChild(sc);
}
function afficherBandeauLegal(user) {
  var a = user && user.legal_a_accepter, ancien = document.getElementById('bandeau-legal');
  if (!a || !a.length) { if (ancien) ancien.remove(); return; }
  if (ancien || /parametres-compte.html/.test(location.pathname)) return;
  var noms = a.map(function (d) { return String(d.titre).replace(/&/g, '&amp;').replace(/</g, '&lt;'); }).join(', ');
  var b = document.createElement('div'); b.id = 'bandeau-legal'; b.setAttribute('role', 'status');
  b.style.cssText = 'background:#FFF7ED;border-bottom:2px solid #FB923C;color:#7C2D12;padding:10px 16px;font-size:13.5px;display:flex;gap:12px;align-items:center;flex-wrap:wrap;justify-content:center;text-align:center;';
  b.innerHTML = '<span>📜 Nos documents ont été mis à jour : <strong>' + noms + '</strong>. Merci de les lire et de les accepter.</span><a href="parametres-compte.html#pc-card-droits" style="background:#C2410C;color:#fff;font-weight:700;font-size:12.5px;padding:6px 14px;border-radius:8px;text-decoration:none;white-space:nowrap;">Lire et accepter</a>';
  document.body.insertBefore(b, document.body.firstChild);
}

/* Retourne true si une obligation est active (la page est alors prise en charge ici). */
function appliquerProfilObligatoire(user, opts) {
  opts = opts || {};
  if (!user) return false;
  window.__poUser = user;
  const g = user.profil_obligatoire;
  if (g && g.termine) { if (poFlag()) poMerci(); return false; }
  if (!g || !g.actif) {
    const etait = window.__poActif || poFlag();
    window.__poActif = false; poMarquer(false); poRetirerBandeau();
    if (etait && opts.force) poMerci(true);
    return false;
  }
  g.apresEnregistrement = !!opts.force && window.__poRemplis != null && g.remplis > window.__poRemplis;
  window.__poRemplis = g.remplis;
  window.__poActif = true;
  poMarquer(true);
  /* Hors des pages où l'on peut remplir son profil : retour forcé à sa fiche. */
  if (!PO_PAGES_EDITION.test(location.pathname)) {
    if (!PO_PAGES_LIBRES.test(location.pathname)) { window.location.replace(poCibleProfil(user)); return true; }
    poBandeau(g, poCibleProfil(user));
    return false;
  }
  poBandeau(g);
  /* Un formulaire est déjà ouvert par l'arrivée depuis la liste (?completer=…) : on ne le recouvre pas. */
  if (!RP_ARRIVEE_COMPLETER || opts.force) poOuvrirCarte(g);
  return true;
}

let _poTimer = null;
window.profilObligatoireRafraichir = function () {
  if (!window.__poActif) return;
  clearTimeout(_poTimer);
  _poTimer = setTimeout(async () => {
    const u = await fetchCurrentUser();
    appliquerProfilObligatoire(u, { force: true });
  }, 600);
};

/* ── Bandeau "Complétez votre origine" ──
   L'indicateur origine_manquante/origine_lien est calculé UNE SEULE FOIS côté serveur
   (GET /api/auth/me) : ce bandeau ne fait que le lire, pour ne pas réécrire une troisième
   fois la définition de "origine complète" (déjà dans le cron de relance et daOrigine()).
   "Ignorer pour le moment" masque le bandeau 24h — assez long pour ne pas harceler à
   chaque page vue, assez court pour revenir avant la prochaine relance par e-mail/cloche
   à 5 jours. */
function showOrigineBanner(user) {
  if (!user || !user.origine_manquante || !user.origine_lien) return;
  const dismissKey = "da_origine_banner_dismiss";
  const dismissedAt = Number(localStorage.getItem(dismissKey) || 0);
  if (Date.now() - dismissedAt < 24 * 3600000) return;
  if (document.getElementById("origine-banner")) return;

  /* Remplissable directement dans la bannière — plus besoin de changer de page. Le nombre
     de champs dépend du type de compte : Utilisateur et Initiative déclarent jusqu'à DEUX
     pays d'origine (origine1/origine2), une Collectivité/Institution/Officiel n'en déclare
     qu'UN SEUL (pays_origine_institution) — on ne fait jamais semblant d'avoir un 2e champ
     qui n'existe pas dans son modèle de données. */
  const estInstitution = ['collectivite', 'institutionnel', 'officiel'].includes(user.role);
  const champsHtml = estInstitution
    ? `<input type="text" id="origine-o1" placeholder="Pays d'origine" style="padding:5px 10px;border-radius:6px;border:1px solid #93C5FD;font-size:12.5px;min-width:160px;">`
    : `<input type="text" id="origine-o1" placeholder="Pays d'origine 1" style="padding:5px 10px;border-radius:6px;border:1px solid #93C5FD;font-size:12.5px;min-width:150px;">
       <input type="text" id="origine-o2" placeholder="Pays d'origine 2 (optionnel)" style="padding:5px 10px;border-radius:6px;border:1px solid #93C5FD;font-size:12.5px;min-width:150px;">`;

  const bar = document.createElement("div");
  bar.id = "origine-banner";
  /* z-index:45 : même correctif et même raison que email-verif-banner ci-dessus — reste
     sous le .topbar (50) pour ne jamais couvrir le bouton menu mobile #sidebar-toggle. */
  bar.style.cssText = "position:sticky;top:0;z-index:45;background:#EFF6FF;color:#1E3A8A;padding:10px 16px;font-size:13px;font-weight:600;display:flex;align-items:center;justify-content:center;gap:10px;flex-wrap:wrap;border-bottom:1px solid #BFDBFE;";
  bar.innerHTML = `
    <span>🌍 Votre origine n'est pas renseignée :</span>
    ${champsHtml}
    <button id="origine-save-btn" type="button" style="background:#F26422;color:#fff;border:none;border-radius:6px;padding:5px 14px;font-size:12px;font-weight:700;cursor:pointer;">Enregistrer</button>
    <button id="origine-dismiss-btn" type="button" style="background:none;border:1.5px solid #1E3A8A;color:#1E3A8A;border-radius:6px;padding:4px 12px;font-size:12px;font-weight:700;cursor:pointer;">Ignorer pour le moment</button>
    <span id="origine-banner-err" style="display:none;color:#DC2626;font-weight:700;width:100%;text-align:center;font-size:12px;"></span>`;
  document.body.prepend(bar);

  document.getElementById("origine-dismiss-btn").onclick = () => {
    localStorage.setItem(dismissKey, String(Date.now()));
    bar.remove();
  };

  document.getElementById("origine-save-btn").onclick = async () => {
    const errEl = document.getElementById("origine-banner-err");
    errEl.style.display = "none";
    const o1 = document.getElementById("origine-o1").value.trim();
    if (!o1) { errEl.textContent = "Le pays d'origine est requis."; errEl.style.display = "block"; return; }
    const btn = document.getElementById("origine-save-btn");
    btn.disabled = true; btn.textContent = "…";
    try {
      if (user.role === "utilisateur") {
        const o2 = document.getElementById("origine-o2").value.trim();
        await api("PUT", "/profil/informations-declarees", { origine1: o1, origine2: o2 });
      } else if (estInstitution) {
        await api("PUT", "/profil/origine-institution", { pays_origine_institution: o1 });
      } else if (user.role === "initiative") {
        if (!user.origine_initiative_id) throw new Error("Initiative introuvable.");
        const o2 = document.getElementById("origine-o2").value.trim();
        await api("PUT", `/initiatives/${user.origine_initiative_id}/profil-public`, { origine1: o1, origine2: o2 });
      } else {
        throw new Error("Type de compte non pris en charge.");
      }
      bar.remove();
      if (window.recheckOrigineBanner) window.recheckOrigineBanner();
    } catch (e) {
      errEl.textContent = e.message || "Erreur lors de l'enregistrement.";
      errEl.style.display = "block";
      btn.disabled = false; btn.textContent = "Enregistrer";
    }
  };
}

/* Après avoir renseigné son origine (modale d'édition, quelle que soit la page), le bandeau
   restait affiché : il est injecté une seule fois au chargement de la page et rien ne le
   ré-évaluait après l'enregistrement — l'utilisateur devait recharger la page pour le voir
   disparaître, ce qui donnait l'impression que sa correction n'avait servi à rien. À appeler
   juste après un enregistrement réussi d'origine, quel que soit le type de compte. */
async function recheckOrigineBanner() {
  if (window.relanceProfilApresSauvegarde) window.relanceProfilApresSauvegarde();
  try {
    const r = await api("GET", "/auth/me");
    if (!r.user || !r.user.origine_manquante) {
      document.getElementById("origine-banner")?.remove();
    }
  } catch (e) { /* silencieux : le bandeau réapparaîtra au pire au prochain chargement */ }
}
window.recheckOrigineBanner = recheckOrigineBanner;

/* ---------- Bandeau "Installer l'app" (PWA) ----------
   Déclenché aux connexions n°1, 4, 7, 10… (nb_connexions déjà en base, incrémenté à
   chaque connexion réelle — aucun nouveau compteur nécessaire). Ne s'affiche jamais si
   l'app est déjà installée sur cet appareil, ni si le compte a désactivé la proposition
   (pwa_prompt_dismiss, réglage lié AU COMPTE — réactivable depuis Confidentialité,
   voir buildPrivacyPanel() dans profil-app.html). Le bouton "Ne plus afficher" n'apparaît
   qu'à partir de la 3e apparition (décision explicite de l'utilisateur, 2026-08-18) :
   un premier refus est souvent réflexe, un refus répété trois fois est un choix éclairé. */
function pwaIsStandalone() {
  return window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
}
function pwaIsIOS() {
  return /iPad|iPhone|iPod/.test(navigator.userAgent) && !window.MSStream;
}
function pwaIsIOSSafari() {
  // Exclut Chrome/Firefox/Edge/Opera pour iOS ainsi que les navigateurs intégrés
  // (Facebook, Instagram, Line…) : ces derniers n'exposent pas "Sur l'écran d'accueil"
  // au même endroit, voire pas du tout — des instructions Safari y seraient inutiles.
  return pwaIsIOS() && /Safari/.test(navigator.userAgent)
    && !/CriOS|FxiOS|EdgiOS|OPiOS|FBAN|FBAV|Instagram|Line\//.test(navigator.userAgent);
}
/* ── Bandeau "Faites votre première publication" (2026-10-09, demande explicite) ──
   Montré à toute personne qui n'a encore rien publié sur le fil (user.a_publie, calculé côté
   serveur dans getCurrentUser/publicUser à partir de users.premiere_publication_le — jamais posé
   par un simple partage/republication). Réapparaît une connexion sur deux (n=2,4,6…), jusqu'à la
   première publication, même principe que checkIdentityReminder/maybeShowPwaInstallBanner
   ci-dessus (nb_connexions + sessionStorage pour ne pas réafficher plusieurs fois pendant la même
   connexion). Complété par une relance automatique tous les 6 jours réels côté serveur
   (server/relance-publication.js, greffée sur le même cron que les autres relances) — ce bandeau
   n'est que le rappel visuel immédiat, pas la seule relance. */
function showPremierePublicationBanner(user) {
  if (!user || user.a_publie) return;
  if (window.__poActif) return; // le profil obligatoire est déjà prioritaire, pas d'empilement
  const n = user.nb_connexions || 0;
  if (n < 2 || n % 2 !== 0) return;
  const flagKey = 'da_premiere_pub_banner_' + n;
  if (sessionStorage.getItem(flagKey)) return;
  sessionStorage.setItem(flagKey, '1');
  if (document.getElementById('premiere-pub-banner')) return;
  const bar = document.createElement('div');
  bar.id = 'premiere-pub-banner';
  bar.style.cssText = 'position:sticky;top:0;z-index:45;background:#DBEAFE;border-bottom:1px solid #93C5FD;color:#1E3A8A;padding:10px 16px;display:flex;align-items:center;justify-content:center;gap:12px;flex-wrap:wrap;font-size:13.5px;font-weight:600;';
  bar.innerHTML = `<span>✍️ Vous n'avez encore rien partagé avec la diaspora. Faites votre première publication ! 🛡️ Cette action fait progresser votre indice de fiabilité.</span>
    <a href="fil-actualite.html?publier=1" style="background:#1E3A8A;color:#fff;padding:6px 14px;border-radius:999px;font-weight:700;text-decoration:none;white-space:nowrap;">Écrire ma publication</a>
    <button type="button" onclick="document.getElementById('premiere-pub-banner').remove()" style="background:none;border:none;color:#1E3A8A;font-size:18px;cursor:pointer;line-height:1;padding:0 4px;" title="Fermer" aria-label="Fermer">✕</button>`;
  document.body.prepend(bar);
}
/* ── Publication préparée automatiquement (2026-11-12, demande explicite) ──
   « À la prochaine connexion (comptes existants) ou dès la fin de l'inscription (nouveaux comptes), écrire une publication
   (nom, descriptif, tweet, disponible pour des rencontres et du networking), la proposer pour le fil. Le compte peut la modifier,
   la publier ou la reporter. Proposée 2 fois, puis plus jamais. Tous les comptes. »
   Le texte et le décompte sont gérés par server/proposition-publication.js (GET /fil/proposition, POST /fil/proposition/reporter) ;
   la publication passe par POST /fil, comme n'importe quelle publication — rien n'est publié sans le clic « Publier ».
   Boutons : Publier = bordeaux, Reporter = vert (demande explicite). Le serveur ne répond « oui » que pour un compte sans
   publication ; sessionStorage (clé par nb_connexions) évite de redemander à chaque page quand la réponse est « non ». */
function proposerPublicationAuto(user) {
  if (!user || user.a_publie || window.__poActif) return;
  if (document.getElementById('prop-pub-carte')) return;
  const cle = 'da_prop_pub_' + (user.nb_connexions || 0);
  try { if (sessionStorage.getItem(cle) === 'non') return; } catch (e) { /* stockage indisponible : on demande au serveur */ }
  api('GET', '/fil/proposition').then(r => {
    if (!r || !r.a_proposer) { try { sessionStorage.setItem(cle, 'non'); } catch (e) { /* ignoré */ } return; }
    afficherPropositionPublication(r, cle);
  }).catch(() => { /* jamais bloquant */ });
}
function afficherPropositionPublication(r, cle) {
  if (document.getElementById('prop-pub-carte')) return;
  if (!document.getElementById('prop-pub-style')) {
    const st = document.createElement('style');
    st.id = 'prop-pub-style';
    st.textContent = `
      #prop-pub-carte{position:fixed;right:18px;bottom:18px;z-index:60;width:min(420px,calc(100vw - 24px));max-height:calc(100vh - 36px);overflow:auto;background:#0A1B3C;color:#E4E9F6;border:1px solid #B7791F;border-radius:14px;padding:16px 16px 14px;box-shadow:0 14px 40px rgba(0,0,0,.45);font-size:14px;line-height:1.5}
      #prop-pub-carte .pp-tete{display:flex;align-items:flex-start;justify-content:space-between;gap:10px;margin-bottom:6px}
      #prop-pub-carte .pp-titre{color:#F2B33D;font-weight:800;font-size:15.5px}
      #prop-pub-carte .pp-sous{color:#B8C2DC;font-size:12.5px;margin:0 0 10px}
      #prop-pub-carte .pp-texte{white-space:pre-wrap;background:rgba(255,255,255,.07);border:1px solid rgba(242,179,61,.28);border-radius:10px;padding:10px 12px;max-height:240px;overflow:auto;margin:0 0 12px;color:#fff}
      #prop-pub-carte textarea.pp-texte{display:block;width:100%;box-sizing:border-box;min-height:190px;font:inherit;resize:vertical;background:#13264F !important;color:#fff !important;border:1px solid rgba(242,179,61,.55) !important;caret-color:#F2B33D;border-radius:10px !important}
      #prop-pub-carte textarea.pp-texte:focus{outline:2px solid #F2B33D;outline-offset:1px;box-shadow:none !important}
      #prop-pub-carte .pp-actions{display:flex;flex-wrap:wrap;gap:8px}
      #prop-pub-carte button{font:inherit;font-weight:700;border-radius:999px;padding:9px 16px;min-height:40px;cursor:pointer;border:2px solid transparent;transition:filter .15s}
      #prop-pub-carte button:hover{filter:brightness(1.12)}
      #prop-pub-carte button:focus-visible{outline:3px solid #F2B33D;outline-offset:2px}
      #prop-pub-carte button:disabled{opacity:.55;cursor:wait}
      #prop-pub-carte .pp-publier{background:#8B1E3F;color:#fff;border-color:#8B1E3F}
      #prop-pub-carte .pp-modifier{background:transparent;color:#F2B33D;border-color:#F2B33D}
      #prop-pub-carte .pp-reporter{background:#1F7A46;color:#fff;border-color:#1F7A46}
      #prop-pub-carte .pp-fermer{background:none;border:none;color:#B8C2DC;font-size:18px;padding:0 4px;min-height:0;line-height:1}
      #prop-pub-carte .pp-msg{margin:8px 0 0;font-size:13px;min-height:1em}
      #prop-pub-carte .pp-msg.err{color:#FFB4B4}
      @media (max-width:560px){#prop-pub-carte{right:8px;left:8px;bottom:8px;width:auto}}
      @media (prefers-reduced-motion:no-preference){#prop-pub-carte{animation:ppEntree .25s ease-out}@keyframes ppEntree{from{opacity:0;transform:translateY(12px)}to{opacity:1;transform:none}}}`;
    document.head.appendChild(st);
  }
  const carte = document.createElement('div');
  carte.id = 'prop-pub-carte';
  carte.setAttribute('role', 'dialog');
  carte.setAttribute('aria-label', 'Publication prête pour le fil d’actualité');
  carte.innerHTML = `
    <div class="pp-tete"><div class="pp-titre">✍️ Votre publication est prête</div></div>
    <p class="pp-sous">Proposition ${Number(r.numero) || 1} sur ${Number(r.max) || 2} — rien n’est publié sans votre accord. Vous pouvez la modifier avant de la publier sur le fil d’actualité.</p>
    <div class="pp-texte" id="pp-apercu">${escapeHtml(r.texte)}</div>
    <div class="pp-actions">
      <button type="button" class="pp-publier">Publier</button>
      <button type="button" class="pp-modifier">Modifier</button>
      <button type="button" class="pp-reporter">Reporter</button>
    </div>
    <p class="pp-msg" role="status" aria-live="polite"></p>`;
  document.body.appendChild(carte);
  /* Se pose AU-DESSUS de la bannière des cookies (fixe, en bas, plus haute en z-index) tant qu'elle est là : sinon elle cache les boutons. */
  const ajusterPosition = () => {
    if (!carte.isConnected) { clearInterval(suiviCookies); return; }
    const ck = document.getElementById('da-cookie-banner');
    const h = ck ? ck.offsetHeight : 0;
    const bas = h + (window.innerWidth <= 560 ? 8 : 18) + (h ? 8 : 0);
    carte.style.bottom = bas + 'px';
    carte.style.maxHeight = 'calc(100vh - ' + (bas + 18) + 'px)';
  };
  const suiviCookies = setInterval(ajusterPosition, 600);
  ajusterPosition();
  const banniere = document.getElementById('premiere-pub-banner');
  if (banniere) banniere.remove(); // même invitation : un seul message à la fois
  const msg = carte.querySelector('.pp-msg');
  const bPub = carte.querySelector('.pp-publier'), bMod = carte.querySelector('.pp-modifier'), bRep = carte.querySelector('.pp-reporter');
  let zone = carte.querySelector('#pp-apercu');
  const texteActuel = () => (zone.tagName === 'TEXTAREA' ? zone.value : r.texte).trim();
  const verrou = (v) => { bPub.disabled = bMod.disabled = bRep.disabled = v; };
  bMod.onclick = () => {
    if (zone.tagName === 'TEXTAREA') { zone.focus(); return; }
    const ta = document.createElement('textarea');
    ta.id = 'pp-apercu'; ta.className = 'pp-texte'; ta.value = r.texte; ta.setAttribute('aria-label', 'Texte de la publication');
    zone.replaceWith(ta); zone = ta; ta.focus();
    bMod.textContent = 'Modification en cours';
    bMod.disabled = true;
  };
  bRep.onclick = async () => {
    verrou(true);
    try { await api('POST', '/fil/proposition/reporter'); } catch (e) { /* le serveur nous reproposera, sans gravité */ }
    try { sessionStorage.setItem(cle, 'non'); } catch (e) { /* ignoré */ }
    carte.remove();
  };
  bPub.onclick = async () => {
    const texte = texteActuel();
    if (!texte) { msg.className = 'pp-msg err'; msg.textContent = 'Le texte est vide : écrivez quelque chose avant de publier.'; return; }
    verrou(true); msg.className = 'pp-msg'; msg.textContent = 'Publication en cours…';
    try {
      await api('POST', '/fil', { contenu: texte, categorie: 'Publication', visibilite: 'public', pub_type: 'texte' });
      try { if (typeof CURRENT_USER === 'object' && CURRENT_USER) CURRENT_USER.a_publie = true; } catch (e) { /* ignoré */ }
      try { sessionStorage.setItem(cle, 'non'); } catch (e) { /* ignoré */ }
      carte.innerHTML = `<div class="pp-titre">✅ Publié sur le fil d’actualité</div><p class="pp-sous" style="margin:6px 0 10px">Merci, votre publication est en ligne.</p><div class="pp-actions"><a class="pp-publier" style="text-decoration:none;display:inline-flex;align-items:center;border-radius:999px;padding:9px 16px;font-weight:700;color:#fff;background:#8B1E3F" href="fil-actualite.html">Voir le fil</a></div>`;
      setTimeout(() => { if (carte.isConnected && !carte.matches(':hover')) carte.remove(); }, 9000);
    } catch (e) {
      verrou(false); if (zone.tagName === 'TEXTAREA') bMod.disabled = true;
      msg.className = 'pp-msg err'; msg.textContent = (e && e.message) || 'La publication n’a pas pu être envoyée. Réessayez.';
    }
  };
}
function showPwaInstallBanner(user) {
  _pwaCurrentUser = user;
  maybeShowPwaInstallBanner(user);
}
function maybeShowPwaInstallBanner(user) {
  if (!user || pwaIsStandalone() || user.pwa_prompt_dismiss) return;
  const n = user.nb_connexions || 0;
  if (n < 1 || (n - 1) % 3 !== 0) return; // occurrences : connexions 1, 4, 7, 10…
  if (document.getElementById('pwa-install-banner')) return;
  const flagKey = 'da_pwa_banner_shown_' + n;
  if (sessionStorage.getItem(flagKey)) return;

  const isIOS = pwaIsIOS();
  const isIOSSafari = isIOS && pwaIsIOSSafari();
  const canAndroidPrompt = !isIOS && !!_pwaDeferredPrompt;
  if (!isIOS && !canAndroidPrompt) return; // rien à proposer sur cette plateforme/navigateur pour l'instant

  let bodyHtml;
  if (canAndroidPrompt) {
    bodyHtml = `<span>📲 Installez Diaspo'Actif sur votre écran d'accueil pour y accéder en un clic.</span>
      <button id="pwa-install-btn" type="button" style="background:#fff;color:#F26422;border:none;border-radius:6px;padding:5px 14px;font-size:12px;font-weight:700;cursor:pointer;">Installer</button>`;
  } else if (isIOSSafari) {
    bodyHtml = `<span>📲 Installez Diaspo'Actif sur votre écran d'accueil : appuyez sur <strong>Partager</strong> <span style="font-size:15px;">📤</span> puis <strong>« Sur l'écran d'accueil »</strong>.</span>`;
  } else {
    // iOS mais pas Safari (Chrome/Firefox iOS, navigateur intégré…) : l'action décrite
    // ci-dessus n'existerait pas dans ce navigateur, on ne montre que ce message-là.
    bodyHtml = `<span>📲 Pour installer Diaspo'Actif sur votre écran d'accueil, ouvrez ce lien dans <strong>Safari</strong>.</span>`;
  }

  const occurrence = Math.floor((n - 1) / 3) + 1;
  const showNeverBtn = occurrence >= 3;
  sessionStorage.setItem(flagKey, '1');

  const bar = document.createElement('div');
  bar.id = 'pwa-install-banner';
  // z-index:45 : même convention que email-verif-banner/origine-banner ci-dessus.
  bar.style.cssText = "position:sticky;top:0;z-index:45;background:#F26422;color:#fff;padding:10px 16px;font-size:13px;font-weight:600;display:flex;align-items:center;justify-content:center;gap:12px;flex-wrap:wrap;";
  bar.innerHTML = `
    ${bodyHtml}
    ${showNeverBtn ? `<button id="pwa-never-btn" type="button" style="background:none;border:1.5px solid rgba(255,255,255,.7);color:#fff;border-radius:6px;padding:4px 12px;font-size:12px;font-weight:700;cursor:pointer;">Ne plus afficher</button>` : ''}
    <button id="pwa-dismiss-btn" type="button" style="background:none;border:none;color:#fff;font-size:16px;cursor:pointer;line-height:1;">✕</button>`;
  document.body.prepend(bar);

  document.getElementById('pwa-dismiss-btn').onclick = () => bar.remove();

  const installBtn = document.getElementById('pwa-install-btn');
  if (installBtn) {
    installBtn.onclick = async () => {
      if (!_pwaDeferredPrompt) { bar.remove(); return; }
      installBtn.disabled = true;
      const prompt = _pwaDeferredPrompt;
      _pwaDeferredPrompt = null;
      prompt.prompt();
      try { await prompt.userChoice; } catch (e) { /* ignoré */ }
      bar.remove();
    };
  }

  const neverBtn = document.getElementById('pwa-never-btn');
  if (neverBtn) {
    neverBtn.onclick = async () => {
      neverBtn.disabled = true;
      try {
        await api('PATCH', '/auth/pwa-prompt-preference', { dismiss: true });
        if (_pwaCurrentUser) _pwaCurrentUser.pwa_prompt_dismiss = true;
        if (window.CURRENT_USER) window.CURRENT_USER.pwa_prompt_dismiss = true;
        bar.innerHTML = `<span>✅ Cette proposition ne sera plus affichée. Si vous changez d'avis, vous la retrouverez dans <strong>Confidentialité</strong>.</span>`;
        setTimeout(() => bar.remove(), 4500);
      } catch (e) {
        neverBtn.disabled = false;
      }
    };
  }
}

/* ─── Comptes de test (démo) — réservé à l'administrateur ───
   Ouvre une fenêtre listant les comptes de démonstration et permet de s'y
   connecter en un clic (déconnexion admin → connexion démo → redirection). */
const DEMO_TEST_ACCOUNTS = [
  { email: "jean@diaspoactif.demo", role: "Utilisateur", icon: "👤", pass: "Demo1234!" },
  { email: "fatoumata.bah@diaspoactif.demo", role: "Initiative", icon: "🌐", pass: "Demo1234!" },
  { email: "moussa.coulibaly@diaspoactif.demo", role: "Collectivité", icon: "🏛️", pass: "Demo1234!" },
];
const DEMO_ROLE_DASHBOARD = { Utilisateur: "dashboard-utilisateur.html", Initiative: "dashboard-initiative.html", "Collectivité": "dashboard-collectivite.html" };

window.openDemoTestModal = function () {
  if (document.getElementById("demo-test-overlay")) {
    document.getElementById("demo-test-overlay").style.display = "flex";
    return;
  }
  const overlay = document.createElement("div");
  overlay.id = "demo-test-overlay";
  overlay.style.cssText = "position:fixed;inset:0;background:rgba(9,17,30,.6);backdrop-filter:blur(3px);z-index:99999;display:flex;align-items:center;justify-content:center;padding:20px;";
  const rows = DEMO_TEST_ACCOUNTS.map(a => `
    <div style="display:flex;align-items:center;gap:12px;padding:12px 14px;border:1px solid var(--border,#e2e8f0);border-radius:12px;background:var(--bg,#fff);">
      <div style="font-size:22px;">${a.icon}</div>
      <div style="flex:1;min-width:0;">
        <div style="font-weight:800;font-size:13.5px;color:var(--text,#0D1B2A);">${a.role}</div>
        <div style="font-size:11.5px;color:var(--muted,#64748b);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${a.email}</div>
      </div>
      <button type="button" onclick="loginAsDemo('${a.email}','${a.pass}','${a.role}')" style="cursor:pointer;background:linear-gradient(135deg,#2563EB,#1d4ed8);color:#fff;border:none;border-radius:99px;font-weight:800;font-size:12px;padding:8px 16px;white-space:nowrap;">Se connecter →</button>
    </div>`).join("");
  overlay.innerHTML = `
    <div style="background:var(--bg,#fff);border-radius:20px;max-width:440px;width:100%;box-shadow:0 24px 64px rgba(0,0,0,.4);overflow:hidden;">
      <div style="background:#0F2A50;color:#fff;padding:18px 22px;display:flex;align-items:center;justify-content:space-between;">
        <div style="font-weight:900;font-size:16px;">🧪 Comptes de test</div>
        <button type="button" onclick="document.getElementById('demo-test-overlay').style.display='none'" style="background:none;border:none;color:#fff;font-size:22px;cursor:pointer;line-height:1;">×</button>
      </div>
      <div style="padding:20px 22px;">
        <p style="font-size:12.5px;color:var(--muted,#64748b);margin:0 0 16px;line-height:1.5;">Vous êtes actuellement connecté en administrateur. Choisir un compte vous déconnecte puis vous connecte au compte de démonstration pour observer les rendus.</p>
        <div style="display:flex;flex-direction:column;gap:10px;">${rows}</div>
        <p id="demo-test-err" style="display:none;color:#EF4444;font-size:12.5px;margin:14px 0 0;"></p>
      </div>
    </div>`;
  overlay.addEventListener("click", (e) => { if (e.target === overlay) overlay.style.display = "none"; });
  document.body.appendChild(overlay);
};

window.loginAsDemo = async function (email, password, role) {
  const err = document.getElementById("demo-test-err");
  if (err) { err.style.display = "none"; }
  try {
    try { await api("POST", "/auth/logout"); } catch (_) {}
    await api("POST", "/auth/login", { email, password });
    window.location.href = DEMO_ROLE_DASHBOARD[role] || "index.html";
  } catch (ex) {
    if (err) { err.textContent = "Connexion impossible : " + (ex && ex.message ? ex.message : "compte de démo indisponible."); err.style.display = "block"; }
  }
};

/* ── Rappel périodique de vérification d'identité ──
   Tant que le compte (utilisateur) n'est pas identite_verifiee, on propose
   la vérification toutes les 5 connexions (5, 10, 15…). Un seul rappel par
   session de navigation (sessionStorage) pour ne pas harceler sur chaque page. */
function checkIdentityReminder(user) {
  if (!user || user.role !== 'utilisateur' || user.identite_verifiee) return;
  const n = user.nb_connexions || 0;
  if (n <= 0 || n % 5 !== 0) return;
  const flagKey = 'da_identity_reminder_' + n;
  if (sessionStorage.getItem(flagKey)) return;
  sessionStorage.setItem(flagKey, '1');
  showIdentityReminderModal();
}
function showIdentityReminderModal() {
  if (document.getElementById('identity-reminder-overlay')) return;
  const overlay = document.createElement('div');
  overlay.id = 'identity-reminder-overlay';
  overlay.style.cssText = 'position:fixed;inset:0;background:rgba(9,17,30,.6);backdrop-filter:blur(3px);z-index:99999;display:flex;align-items:center;justify-content:center;padding:20px;';
  overlay.innerHTML = `
    <div style="background:#fff;border-radius:20px;max-width:420px;width:100%;box-shadow:0 24px 64px rgba(0,0,0,.4);overflow:hidden;">
      <div style="padding:26px 24px 20px;text-align:center;">
        <div style="font-size:40px;margin-bottom:10px;">🔐</div>
        <h3 style="margin:0 0 8px;font-size:17px;color:#0D1B2A;">Vérifiez votre identité</h3>
        <p style="font-size:13px;color:#64748b;line-height:1.5;margin:0 0 20px;">
          Confirmez votre carte d'identité ou passeport pour obtenir le badge « Identité vérifiée »
          et renforcer la confiance sur votre profil. Cela ne prend que quelques minutes.
        </p>
        <div style="display:flex;flex-direction:column;gap:8px;">
          <button id="identity-reminder-verify" class="btn btn-orange" style="width:100%;">🔐 Vérifier maintenant</button>
          <button id="identity-reminder-later" style="background:none;border:none;color:#94a3b8;font-size:13px;cursor:pointer;padding:8px;">Me le rappeler plus tard</button>
        </div>
        <p id="identity-reminder-error" style="display:none;color:#EF4444;font-size:12.5px;margin:12px 0 0;"></p>
      </div>
    </div>`;
  document.body.appendChild(overlay);
  document.getElementById('identity-reminder-later').addEventListener('click', () => overlay.remove());
  document.getElementById('identity-reminder-verify').addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    const errEl = document.getElementById('identity-reminder-error');
    btn.disabled = true; btn.textContent = 'Préparation…';
    try {
      const r = await api('POST', '/identity/verify', {});
      if (r.url) window.location.href = r.url;
    } catch (err) {
      btn.disabled = false; btn.textContent = '🔐 Vérifier maintenant';
      errEl.textContent = 'Vérification impossible pour le moment : ' + err.message;
      errEl.style.display = 'block';
    }
  });
}

/* ── Liaison de comptes — indicateur/bascule permanents (Étape 7) ──
   Initialement scopé aux seuls dashboards (surDashboardLiaison()) ; étendu le 2026-09-08 à
   TOUTE page authentifiée sur demande explicite — le bouton de bascule doit être accessible
   partout où la topbar existe, pas seulement depuis le tableau de bord. N'apparaît que si
   l'utilisateur a au moins un autre compte relié (comptes.length<=1 ci-dessous) — reste
   invisible pour l'immense majorité des comptes qui n'ont rien lié, un seul GET /comptes-lies
   étant de toute façon nécessaire pour le savoir. */
function injectComptesLiesSwitcherStyles() {
  if (document.getElementById("cl-switch-style")) return;
  const st = document.createElement("style");
  st.id = "cl-switch-style";
  st.textContent = `
/* Pastille dorée pleine (plutôt qu'un simple ▾ transparent hérité de la couleur du texte) :
   le bouton doit rester repérable quel que soit le fond de la topbar (navy sur certaines
   pages, blanc sur d'autres) — un fond transparent à opacité réduite s'y fondait trop. */
/* Carré (coins arrondis) plutôt que rond : présentation demandée explicitement, distingue
   aussi mieux ce bouton des icônes rondes (avatar, notifications) qui l'entourent. */
.cl-switch-btn{background:linear-gradient(135deg,#c8960c,#f2c94c);border:none;cursor:pointer;color:#2a1e00;font-size:12px;font-weight:800;width:24px;height:24px;border-radius:6px;display:inline-flex;align-items:center;justify-content:center;margin-left:4px;box-shadow:0 1px 4px rgba(0,0,0,.3);transition:transform .15s;}
.cl-switch-btn:hover{transform:scale(1.1);}
/* color-scheme:light + color explicite sur chaque item : un <button> n'hérite pas toujours
   du color du parent (il applique le rendu "form control" du thème système) — en mode sombre
   système/navigateur, le nom du compte ressortait blanc sur le fond blanc du menu, illisible
   (signalé par capture d'écran). */
/* position:fixed (coordonnées calculées en JS à l'ouverture, voir click sur cl-switch-btn) —
   PAS absolute : .cl-switch-wrap est niché dans #auth-area/.topbar-right, qui devient
   overflow-x:auto sous 768px (styles.v2.css, comportement mobile volontaire pour faire défiler
   les icônes de la topbar) — un descendant position:absolute y est alors ROGNÉ par cet ancêtre
   en overflow, invisible ou tronqué (signalé par capture d'écran : menu réduit à une fine
   bande). position:fixed échappe à ce rognage, quel que soit l'ancêtre qui défile. */
.cl-switch-dd{display:none;position:fixed;background:#fff;color:#111;color-scheme:light;border-radius:12px;box-shadow:0 8px 30px rgba(0,0,0,.18);min-width:220px;max-width:calc(100vw - 16px);padding:8px;z-index:2000;}
.cl-switch-dd.open{display:block;}
.cl-switch-item{display:flex;align-items:center;gap:10px;width:100%;background:none;border:none;text-align:left;padding:8px;border-radius:8px;cursor:pointer;font-size:13px;color:#111;}
.cl-switch-item:hover:not(:disabled){background:#f3f4f6;}
.cl-switch-item:disabled{cursor:default;opacity:.55;}
.cl-switch-avatar{width:26px;height:26px;border-radius:50%;overflow:hidden;flex:none;display:flex;align-items:center;justify-content:center;background:#e5e7eb;font-size:14px;}
.cl-switch-avatar img{width:100%;height:100%;object-fit:cover;}
.cl-switch-info{display:flex;flex-direction:column;line-height:1.3;}
.cl-switch-nom{font-weight:700;color:#111;}
.cl-switch-role{font-size:10.5px;color:#6b7280;}
.cl-switch-lier{display:block;width:100%;text-align:center;font-size:12.5px;font-weight:700;background:none;border:none;border-top:1px solid #e5e7eb;color:#111;padding:9px 4px 3px;margin-top:4px;cursor:pointer;}
.cl-switch-lier:hover{background:#f3f4f6;}
.cl-switch-manage{display:block;text-align:center;font-size:11.5px;font-weight:600;color:var(--navy,#0D2B4E);text-decoration:none;padding:8px 4px 2px;margin-top:4px;border-top:1px solid #e5e7eb;}
/* Déplacé vers la barre du bas sous 768px (#mobile-nav-comptes-toggle, voir
   renderMobileBottomNavAuto()) : le ▾ de la topbar y était difficile à atteindre (défilement
   horizontal de .topbar-right) et source de plusieurs bugs. Un seul déclencheur visible à la
   fois évite aussi deux boutons redondants pour la même action. */
/* Remis visible sur mobile (2026-09-19, demande explicite "déplace changement de compte à cet
   endroit également") : masqué depuis le 2026-09-08 au profit du seul bouton "Comptes" de la
   barre du bas, par crainte de deux déclencheurs redondants pour le même menu — mais le vrai
   bug alors rencontré (piège de z-index de .topbar, voir ouvrirClDd()) est corrigé depuis
   (document.body.appendChild(dd) ci-dessus), donc plus de raison technique de le masquer ici.
   Les deux déclencheurs restent volontairement actifs : demande explicite de l'utilisateur. */`;
  document.head.appendChild(st);
}

/* ── Menu compact "plus d'options" (2026-09-19, demande explicite, capture à l'appui) ──────
   Sous 768px, .nav/.logo/.lang-select disparaissent déjà (styles.v2.css) au profit du tiroir
   latéral — ce n'est PAS le problème signalé. La capture montrait un bandeau encore complet
   (nav + langue visibles) mais trop étroit pour caser en plus tous les boutons du compte :
   une zone INTERMÉDIAIRE, au-dessus de 768px, jamais traitée jusqu'ici. Seuil choisi assez
   large (1180px) pour couvrir ce cas réel plutôt qu'un simple mobile-first classique.
   Deux techniques selon le bouton :
   - Fil d'actualité / Accueil / Projets diasporas (nav), langue, Passer Premium, Déconnexion :
     DÉPLACÉS tels quels (même noeud DOM, mêmes écouteurs) — ils portent déjà un texte lisible.
   - Tableau de bord / Paramètres / Notifications (icônes seules, sans texte) : un lien NEUF
     est ajouté avec libellé, qui déclenche la même action (même href, ou clic proxy sur le
     vrai bouton pour Notifications) — les repositionner tels quels donnerait des icônes nues
     sans étiquette dans un menu, illisible. Les icônes d'origine sont masquées en CSS au même
     seuil pour ne pas les dupliquer visuellement. */
function injectCompactMenuStyles() {
  if (document.getElementById("compact-menu-style")) return;
  const st = document.createElement("style");
  st.id = "compact-menu-style";
  st.textContent = `
.compact-menu-toggle{display:none;}
/* Bordure/ombre volontairement marquées (pas la discrète rgba(255,255,255,.14) d'origine) :
   sur une page dont le hero est déjà bleu marine (ex. annuaire.html : même famille de bleu
   que ce menu), un liseré trop discret rend le panneau quasiment invisible à l'ouverture —
   signalé "le bouton ne fonctionne pas" alors qu'il s'ouvrait bien, juste indétectable à
   l'œil. Doit rester lisible quel que soit le fond de la page en dessous. */
.compact-menu-dd{display:none;position:fixed;background:#0F2A50;border:2px solid rgba(255,255,255,.4);border-radius:12px;box-shadow:0 12px 36px rgba(0,0,0,.45);min-width:220px;max-width:calc(100vw - 16px);padding:8px;z-index:2000;flex-direction:column;gap:3px;}
.compact-menu-dd.open{display:flex;}
.compact-menu-dd a{display:flex;align-items:center;gap:9px;padding:9px 10px;border-radius:8px;color:#fff!important;text-decoration:none;font-size:13.5px;font-weight:600;white-space:nowrap;}
.compact-menu-dd a:hover{background:rgba(255,255,255,.1);}
.compact-menu-dd a svg{flex:none;color:#C7D0E6;}
/* Éléments déplacés tels quels sous 1180px (sélecteur de langue, pastille Premium, Déconnexion) :
   gardent leur propre habillage, juste alignés en colonne — Déconnexion y retrouve donc sa
   pastille blanche habituelle une fois à l'étroit, ce qui est très bien : seule dans la colonne,
   elle ne jure avec rien. */
.compact-menu-dd > *{flex:none;}
/* Déconnexion en icône ronde dans le bandeau plein écran (2026-11-22, demande explicite : « je
   veux avoir accès à ces boutons depuis le hero, sans les emoticon, crée des illustrations
   homogènes ») — même rond que Tableau de bord/Profil/Paramètres juste à côté, au lieu de la
   pastille blanche pleine de html body.nd #logout-link (theme-nuit-doree.css) et .topbar
   #logout-link (design-upgrade.v2.css), pensées pour un bouton texte isolé. Sélecteur
   volontairement surchargé pour l'emporter sur ces deux règles !important existantes (jamais
   touchées : la pastille blanche reste correcte une fois Déconnexion seule, voir ci-dessus),
   et restreint à .topbar pour ne jamais s'appliquer une fois l'élément déplacé dans le menu. */
html body.nd .topbar a.topbar-icon-btn#logout-link{background:rgba(255,255,255,.08)!important;color:#fff!important;border:1px solid rgba(255,255,255,.16)!important;border-radius:10px!important;font-weight:400!important;}
html body.nd .topbar a.topbar-icon-btn#logout-link:hover{background:rgba(255,255,255,.16)!important;}
@media(max-width:1180px){ .compact-menu-toggle{display:flex!important;} }
/* Tableau de bord/Paramètres restent dans le menu compact jusqu'en dessous de 768px aussi
   (icônes seules, pas la place). Notifications, en revanche, redevient visible directement
   sur téléphone (2026-09-19, demande explicite "utilise mieux l'espace du hero... rajoute
   notification") : en dessous de 768px .nav est déjà masquée (styles.v2.css), ce qui libère
   assez de place dans le bandeau pour la vraie cloche (avec son vrai badge de notifs non
   lues) plutôt que de la reléguer dans le menu. */
@media(min-width:769px) and (max-width:1180px){
  #topbar-dashboard-btn,#topbar-parametres-btn,.notif-bell-wrap{display:none!important;}
}
@media(max-width:768px){
  #topbar-dashboard-btn,#topbar-parametres-btn{display:none!important;}
}`;
  document.head.appendChild(st);
}

/* Positionnement identique à ouvrirClDd() (compte-lié) : position:fixed calculée en JS pour
   échapper au overflow-x:auto de .topbar-right (sinon le menu est rogné, bug déjà rencontré),
   et bascule vers le haut si la place manque en dessous du bouton. */
function toggleCompactMenu(triggerBtn) {
  const dd = document.getElementById('compact-menu-dd');
  if (!dd) return;
  const open = dd.classList.contains('open');
  document.querySelectorAll('.compact-menu-dd.open, .cl-switch-dd.open').forEach(x => x.classList.remove('open'));
  if (open) return;
  const r = triggerBtn.getBoundingClientRect();
  dd.style.right = Math.round(window.innerWidth - r.right) + 'px';
  dd.classList.add('open');
  const ddHeight = dd.offsetHeight;
  if (window.innerHeight - r.bottom < ddHeight + 8 && r.top > ddHeight + 8) {
    dd.style.bottom = Math.round(window.innerHeight - r.top + 8) + 'px';
    dd.style.top = 'auto';
  } else {
    dd.style.top = Math.round(r.bottom + 8) + 'px';
    dd.style.bottom = 'auto';
  }
  const fermer = (e) => {
    if (dd.contains(e.target) || triggerBtn.contains(e.target)) return;
    dd.classList.remove('open');
    document.removeEventListener('click', fermer, true);
    window.removeEventListener('scroll', fermer, true);
  };
  setTimeout(() => { document.addEventListener('click', fermer, true); window.addEventListener('scroll', fermer, true); }, 0);
}

function initCompactMenu() {
  const dd = document.getElementById('compact-menu-dd');
  if (!dd) return;
  injectCompactMenuStyles();
  /* Bug réel trouvé le 2026-09-19 (signalé "le bouton ne fonctionne pas" sur téléphone réel,
     invérifiable en local par capture d'écran malgré un état DOM parfaitement correct) :
     .topbar est position:sticky + z-index:50 (styles.v2.css) — cela crée un CONTEXTE
     D'EMPILEMENT que ses descendants position:fixed ne peuvent jamais dépasser, quel que
     soit leur propre z-index (2000 ici ne sert à rien tant qu'on reste dans ce sous-arbre).
     Exactement le même piège déjà documenté plus haut dans ce fichier pour le bandeau de
     vérification d'e-mail et #sidebar-toggle. Le menu s'ouvrait donc réellement (DOM, classe
     .open, position calculée : tout correct) mais pouvait rester peint SOUS un autre élément
     fixed du site (chatbot O-Z, bannière...) sans que rien ne le révèle en inspectant l'état
     seul — d'où l'échec de diagnostic initial. Corrigé en sortant le panneau du sous-arbre
     .topbar : rattaché directement à <body>, il rivalise enfin sur un pied d'égalité avec
     tout le reste de la page. Le bouton déclencheur, lui, reste en place (rien à corriger,
     ce n'est pas un élément position:fixed). */
  if (dd.parentNode !== document.body) document.body.appendChild(dd);
  // Ancrage stable dans le menu (null si compact-menu-dd est vide — insertBefore(el, null)
  // équivaut alors à appendChild, donc aucun cas particulier à gérer) : les éléments déplacés
  // sont insérés juste avant, dans cet ordre.
  const ancre = dd.firstElementChild;
  const cibles = [
    document.querySelector('.topbar .nav a[href="fil-actualite.html"]'),
    document.querySelector('.topbar .nav a[href="index.html"]'),
    document.querySelector('.topbar .nav a[href="actualites.html"]'),
    document.getElementById('lang-select'),
    document.getElementById('premium-topbar-btn'),
    document.getElementById('logout-link'),
  ].filter(Boolean);
  if (!cibles.length) return; // page sans le bandeau standard (nav absente) — rien à déplacer
  const emplacements = cibles.map(el => ({ el, parent: el.parentNode, suivant: el.nextSibling }));
  const mq = window.matchMedia('(max-width:1180px)');
  function appliquer(etroit) {
    if (etroit) {
      emplacements.forEach(({ el }) => dd.insertBefore(el, ancre));
    } else {
      [...emplacements].reverse().forEach(({ el, parent, suivant }) => {
        if (suivant && suivant.parentNode === parent) parent.insertBefore(el, suivant);
        else parent.appendChild(el);
      });
      // Repasser en grand écran pendant que le menu est ouvert (redimensionnement de fenêtre)
      // laissait le panneau flottant à l'écran alors que son bouton déclencheur venait de
      // disparaître — plus aucun moyen de le refermer autrement qu'en rechargeant la page.
      dd.classList.remove('open');
    }
  }
  appliquer(mq.matches);
  mq.addEventListener('change', e => appliquer(e.matches));
}

/* « Mes connexions » (2026-10-05) : script chargé à la demande, une seule fois par page, une fois
   l'utilisateur connu — voir assets/connexions.js. */
function chargerConnexionsUI() {
  if (window.__cxChargement) return;
  window.__cxChargement = true;
  const sc = document.createElement('script');
  sc.src = '/assets/connexions.js?v=1';
  sc.defer = true;
  document.head.appendChild(sc);
}

/* Connexion à plusieurs endroits (2026-10-31) : fenêtre « Est-ce vous ? » chaque heure — voir assets/multi-connexion.js
   et server/multi-connexion.js. Chargé à la demande, une seule fois par page, une fois l'utilisateur connu. */
function chargerMultiConnexionUI() {
  if (window.__mcChargement) return;
  window.__mcChargement = true;
  const sc = document.createElement('script');
  sc.src = '/assets/multi-connexion.js?v=3';
  sc.defer = true;
  document.head.appendChild(sc);
}

/* Relais Diaspora — badge « Accès invité » (prototype local, 2026-10-13) : visible sur TOUTE page
   authentifiée tant que le compte est un accès invité temporaire (relais_invite_fiche_id posé),
   même emplacement que le widget de comptes liés ci-dessous puisque c'est le seul point commun
   à toutes les pages qui appellent applyAuthState(). */
function injecterBadgeAccesInvite(user) {
  if (!user || !user.relais_invite_fiche_id) return;
  if (document.getElementById('relais-invite-badge')) return;
  const badge = document.createElement('div');
  badge.id = 'relais-invite-badge';
  badge.style.cssText = 'position:fixed;top:0;left:0;right:0;z-index:9999;background:#F26422;color:#fff;text-align:center;font-size:13px;font-weight:600;padding:6px 10px;';
  badge.textContent = "🔒 Accès invité Relais Diaspora — consultation limitée à un seul événement";
  document.body.prepend(badge);
  document.body.style.paddingTop = (parseInt(getComputedStyle(document.body).paddingTop || '0', 10) + badge.offsetHeight) + 'px';
}

async function initComptesLiesSwitcher(user) {
  let comptes;
  try {
    const r = await api('GET', '/comptes-lies');
    comptes = r.comptes || [];
  } catch (e) { return; }
  /* Bouton visible AUSSI pour un compte non encore relié (2026-10-31, demande explicite) : le menu
     montre alors le seul compte actuel et propose « Lier un compte » — on peut donc démarrer la
     liaison depuis ce bouton sans passer par la page « Comptes liés ». */
  if (!comptes.length) comptes = [{ id: user.id, nom: user.nom, role: user.role, photo_url: user.photo_url }];
  const wrap = document.getElementById('cl-switch-wrap');
  const btn = document.getElementById('cl-switch-btn');
  const dd = document.getElementById('cl-switch-dd');
  if (!wrap || !btn || !dd) return;
  /* Déplacé directement sous <body> (2026-09-19, bug réel, reproduit avec deux comptes de
     test réellement liés) : le sortir de .cl-switch-wrap suffisait à échapper au display:none
     mobile, mais pas au piège de z-index — .cl-switch-dd reste alors descendant de <header
     class="topbar"> (position:sticky + z-index:50), qui crée SON PROPRE contexte
     d'empilement ; le z-index:2000 du menu n'y gagne plus que contre ses frères DANS le
     header, pas contre le reste de la page. Sur mobile, le menu s'ouvre souvent au-dessus du
     contenu principal (près du bouton "Comptes" de la barre du bas, loin du header) : du
     contenu de page ordinaire passait alors PAR-DESSUS un menu pourtant correctement "ouvert"
     (confirmé par elementFromPoint : un autre élément répondait au point exact du menu).
     Sous <body>, le menu échappe à tout contexte d'empilement ancêtre — son z-index redevient
     comparé au niveau racine, comme un vrai menu "portail". */
  document.body.appendChild(dd);
  injectComptesLiesSwitcherStyles();
  wrap.style.display = 'inline-flex';
  /* Bouton mobile (barre du bas, après "Boutiques") : voir renderMobileBottomNavAuto(). Sur
     mobile, .cl-switch-wrap (topbar) est masqué en CSS — ce bouton-ci prend le relais, seul
     déclencheur visible sous 768px. Absent si la page n'a pas de barre du bas (rare). */
  const btnMobile = document.getElementById('mobile-nav-comptes-toggle');
  if (btnMobile) {
    btnMobile.hidden = false;
    window.__majFlechesBottomNav?.();
  }
  const ROLE_LABELS_CL = { utilisateur:'Utilisateur', initiative:'Initiative', administrateur:'Administrateur', collectivite:'Collectivité' };
  /* style="" inline sur le nom/rôle plutôt que compter sur la classe CSS : malgré color:#111
     explicite sur .cl-switch-nom/.cl-switch-item, le texte restait invisible chez au moins un
     utilisateur (capture d'écran répétée, cause jamais identifiée avec certitude — aucun
     !important concurrent trouvé après recherche exhaustive dans toutes les feuilles de style
     chargées). Un style inline gagne sur toute règle externe non-!important, quelle qu'en soit
     la source — filet de sécurité définitif, indépendant de la cause exacte. */
  function rendreMenu() { dd.innerHTML = comptes.map(c => {
    const estActuel = c.id === user.id;
    return `<button type="button" class="cl-switch-item" data-user-id="${c.id}" ${estActuel ? 'disabled' : ''} style="color:#111;">
      <span class="cl-switch-avatar">${c.photo_url ? `<img src="${c.photo_url}" alt="">` : '👤'}</span>
      <span class="cl-switch-info">
        <span class="cl-switch-nom" style="color:#111;">${escH(c.nom)}${estActuel ? ' · actuel' : ''}</span>
        <span class="cl-switch-role" style="color:#6b7280;">${escH(ROLE_LABELS_CL[c.role] || c.role)}</span>
      </span>
    </button>`;
  }).join('') + `<button type="button" class="cl-switch-lier" style="color:#111;">➕ Lier un compte</button>` + (comptes.length > 1 ? `<a href="comptes-lies.html" class="cl-switch-manage">🔗 Gérer mes comptes liés</a>` : ''); }
  rendreMenu();
  /* Liaison depuis le menu : même route que comptes-lies.html (POST /api/comptes-lies/lier, DS-ID du compte à relier). */
  function ouvrirLiaison() {
    if (document.getElementById('cl-lier-overlay')) return;
    const ov = document.createElement('div');
    ov.id = 'cl-lier-overlay';
    ov.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.55);z-index:3000;display:flex;align-items:center;justify-content:center;padding:16px;';
    ov.innerHTML = `<div style="background:#fff;color:#111;color-scheme:light;border-radius:14px;max-width:380px;width:100%;padding:22px;box-shadow:0 12px 40px rgba(0,0,0,.35);">
      <h3 style="margin:0 0 8px;font-size:17px;color:#111;">🔒 Lier un compte</h3>
      <p style="margin:0 0 12px;font-size:13px;line-height:1.5;color:#374151;">Saisissez le <strong>DS-ID</strong> (Code de Sécurité Diaspo'Actif) du compte à relier. Vous le trouvez dans les paramètres de confidentialité de ce compte.</p>
      <input type="text" id="cl-lier-input" maxlength="10" autocomplete="off" placeholder="Ex. A1B2C3D4E5" style="width:100%;box-sizing:border-box;padding:10px 12px;border:1px solid #d1d5db;border-radius:8px;font-size:15px;letter-spacing:1px;text-transform:uppercase;color:#111;background:#fff;">
      <div id="cl-lier-err" style="color:#b91c1c;font-size:12.5px;min-height:18px;margin-top:6px;"></div>
      <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:8px;">
        <button type="button" id="cl-lier-annuler" style="padding:9px 14px;border-radius:8px;border:1px solid #d1d5db;background:#fff;color:#111;cursor:pointer;font-size:13px;">Annuler</button>
        <button type="button" id="cl-lier-ok" style="padding:9px 14px;border-radius:8px;border:none;background:linear-gradient(135deg,#c8960c,#f2c94c);color:#2a1e00;font-weight:700;cursor:pointer;font-size:13px;">Relier ce compte</button>
      </div></div>`;
    document.body.appendChild(ov);
    const input = ov.querySelector('#cl-lier-input'), err = ov.querySelector('#cl-lier-err'), ok = ov.querySelector('#cl-lier-ok');
    const fermer = () => ov.remove();
    ov.addEventListener('click', e => { if (e.target === ov) fermer(); });
    ov.querySelector('#cl-lier-annuler').addEventListener('click', fermer);
    input.addEventListener('keydown', e => { if (e.key === 'Enter') ok.click(); if (e.key === 'Escape') fermer(); });
    ok.addEventListener('click', async () => {
      const dsId = input.value.trim();
      err.textContent = '';
      if (!dsId) { err.textContent = 'Veuillez saisir un DS-ID.'; return; }
      ok.disabled = true; ok.textContent = 'Vérification…';
      try {
        const r = await api('POST', '/comptes-lies/lier', { ds_id: dsId });
        comptes = r.comptes || comptes;
        rendreMenu();
        btn.title = 'Changer de compte';
        fermer();
        if (typeof showToast === 'function') showToast('Compte relié avec succès.', 'success');
      } catch (e) {
        err.textContent = (e && e.message) ? e.message : 'Impossible de relier ce compte.';
        ok.disabled = false; ok.textContent = 'Relier ce compte';
      }
    });
    setTimeout(() => input.focus(), 50);
  }
  // Logique d'ouverture commune aux deux déclencheurs (▾ topbar desktop, "Comptes" barre du
  // bas mobile) — seules les coordonnées de positionnement changent selon celui qui a été
  // cliqué (position:fixed, voir le commentaire sur .cl-switch-dd plus haut).
  function ouvrirClDd(triggerBtn) {
    const open = dd.classList.contains('open');
    document.querySelectorAll('.cl-switch-dd.open').forEach(x => x.classList.remove('open'));
    if (open) return;
    const r = triggerBtn.getBoundingClientRect();
    dd.style.right = Math.round(window.innerWidth - r.right) + 'px';
    /* Révélé AVANT de mesurer sa hauteur (offsetHeight vaut 0 tant que display:none) — se
       passe dans le même tick JS que la suite, donc sans flash de mauvais positionnement à
       l'écran. */
    dd.classList.add('open');
    const ddHeight = dd.offsetHeight;
    /* Ouvre vers le HAUT plutôt que vers le bas si la place manque en dessous du déclencheur
       (le bouton "Comptes" de la barre du bas mobile est collé au bord de l'écran — ouvrir
       systématiquement vers le bas, comme pour le ▾ de la topbar desktop, poussait le menu
       entièrement sous la ligne visible : la classe .open était bien posée, mais le menu
       restait invisible et inatteignable — signalé « ne fonctionne pas sur téléphone »). */
    if (window.innerHeight - r.bottom < ddHeight + 8 && r.top > ddHeight + 8) {
      dd.style.bottom = Math.round(window.innerHeight - r.top + 8) + 'px';
      dd.style.top = 'auto';
    } else {
      dd.style.top = Math.round(r.bottom + 8) + 'px';
      dd.style.bottom = 'auto';
    }
    /* Activé avec un léger délai plutôt qu'immédiatement : le bouton n'est souvent visible
       qu'après défilement horizontal de son conteneur (topbar-right ou barre du bas sous
       768px), et le navigateur ajuste parfois lui-même ce défilement juste après le clic pour
       garder l'élément mis au point visible — un scroll listener actif dès l'ouverture
       refermait alors le menu à l'instant même où il apparaissait (« le bouton ne fonctionne
       plus », signalé par capture d'écran, desktop et mobile). */
    setTimeout(() => window.addEventListener('scroll', fermerAuScroll, true), 200);
  }
  btn.addEventListener('click', (e) => { e.stopPropagation(); ouvrirClDd(btn); });
  if (btnMobile) btnMobile.addEventListener('click', (e) => { e.stopPropagation(); ouvrirClDd(btnMobile); });
  dd.addEventListener('click', async (e) => {
    if (e.target.closest('.cl-switch-lier')) { dd.classList.remove('open'); ouvrirLiaison(); return; }
    const item = e.target.closest('.cl-switch-item');
    if (!item || item.disabled) return;
    const cibleId = Number(item.dataset.userId);
    item.disabled = true;
    try {
      const { user: nouveauCompte } = await api('POST', '/comptes-lies/basculer', { user_id: cibleId });
      location.href = loginLandingUrl(nouveauCompte);
    } catch (err) {
      item.disabled = false;
    }
  });
}
document.addEventListener('click', e => {
  if (!e.target.closest('.cl-switch-wrap')) {
    document.querySelectorAll('.cl-switch-dd.open').forEach(x => x.classList.remove('open'));
  }
});
/* Le menu est en position:fixed (coordonnées figées à l'ouverture) : un défilement — y compris
   celui, horizontal, de .topbar-right sur mobile — le laisserait visuellement détaché du
   bouton. Capture:true : un scroll sur .topbar-right (ou tout autre conteneur) ne remonte pas
   jusqu'à window via la bulle normale, seule la phase de capture le traverse. Écouteur posé
   puis retiré à chaque ouverture (voir initComptesLiesSwitcher) plutôt que permanent : actif
   en continu, il se déclenchait parfois sur l'ajustement de scroll natif du navigateur juste
   après le clic d'ouverture, refermant le menu avant même qu'il soit visible. */
function fermerAuScroll() {
  document.querySelectorAll('.cl-switch-dd.open').forEach(x => x.classList.remove('open'));
  window.removeEventListener('scroll', fermerAuScroll, true);
}

async function applyAuthState() {
  /* Garde de ré-entrance (2026-09-09, bug réel : bouton "Changer de compte" inutilisable sur
     profil.html) — cette fonction est appelée deux fois sur certaines pages : une fois par
     l'auto-init générique en bas de ce fichier (document.addEventListener("DOMContentLoaded",
     ...) → applyAuthState() inconditionnel), et une seconde fois explicitement par la page
     elle-même (ex: profil-app.html:1087, dashboard-utilisateur.html). Chaque appel refait
     el.innerHTML = ... PUIS appelle initComptesLiesSwitcher(user), qui attache SES PROPRES
     écouteurs 'click' sur #cl-switch-btn/#cl-switch-dd. Si les deux appels retombent sur les
     mêmes nœuds DOM (l'un des deux innerHTML n'a pas eu lieu entre-temps), le bouton se
     retrouve avec deux écouteurs qui appellent tous deux ouvrirClDd() : le premier ouvre le
     menu, le second (même clic, même tick) le referme aussitôt car dd.classList déjà 'open' —
     net effet visible : le clic ne fait rien. Poser le drapeau AVANT tout await, de façon
     synchrone, garantit qu'un second appel concurrent ressort immédiatement, quel que soit
     l'ordre d'exécution entre l'auto-init et l'appel explicite de la page. */
  if (window.__authStateApplied) return;
  window.__authStateApplied = true;
  const el = document.getElementById("auth-area");
  if (!el) return;
  const user = await fetchCurrentUser();
  if (user) {
    injectNotifStyles();
    /* Liens statiques "Mon profil public" / nav mobile "Profil" (sidebars, bottom-nav) — vus
       sur plusieurs dashboards avec href="profil.html" sans ?id=, un raccourci qui ne
       fonctionne QUE pendant que la session est active (profil.html retombe sur son propre
       id si connecté). Une fois cliqué, l'URL affichée dans la barre d'adresse reste sans id
       — copiée et partagée telle quelle (ex. Network Connect, 2026-08-18), elle redirige un
       visiteur non connecté vers la connexion au lieu d'afficher le profil public. Complété
       ici, une seule fois, pour que l'URL présente dans la barre d'adresse soit toujours la
       bonne, partout où ce lien apparaît. */
    if (user.role === 'utilisateur' || user.role === 'initiative') {
      document.querySelectorAll('a[href="profil.html"]').forEach(a => a.setAttribute('href', 'profil.html?id=' + user.id));
    }
    const premiumSousTitres = {
      utilisateur: '1 abonnement · 6 modules accessibles',
      initiative: '1 abonnement · tous les modules Initiative',
    };
    const demoBtnHtml = (user.role === 'administrateur') ? `
      <button type="button" id="demo-test-btn" onclick="openDemoTestModal()" title="Se connecter à un compte de démonstration" style="cursor:pointer;display:flex;align-items:center;gap:5px;background:#0F2A50;color:#fff;font-weight:800;font-size:12.5px;padding:7px 14px;border-radius:14px;white-space:nowrap;border:1px solid rgba(255,255,255,.25);box-shadow:0 1px 4px rgba(0,0,0,.25);">
        <span style="font-size:14px;">🧪</span> Comptes test
      </button>` : '';
    const premiumBtnHtml = (user.role === 'utilisateur' || user.role === 'initiative') ? `
      <a href="premium.html?type=${user.role}" id="premium-topbar-btn" style="text-decoration:none;display:none;flex-direction:column;align-items:center;gap:1px;background:linear-gradient(135deg,#F5D061,#C9971C);color:#000;font-weight:800;font-size:12.5px;padding:6px 14px;border-radius:14px;white-space:nowrap;box-shadow:0 1px 4px rgba(0,0,0,.25);" title="Passer à Premium">
        <span><span style="font-size:14px;">👑</span> Passer à Premium</span>
        <span style="font-size:9.5px;font-weight:700;color:#000;opacity:.85;">${premiumSousTitres[user.role]}</span>
      </a>` : '';
    /* 2026-10-30, demande explicite (« libérer de l'espace sur le grand bandeau ») : retirés du bandeau — le bouton
       « 📱 Aperçu » (l'outil multi-appareils a ensuite été supprimé du site), l'icône orange
       « Découvrir une publication » (fil-actualite.html?decouvrir=1, toujours géré par fil-actualite-app.html) et le
       bouton « Rafraîchir la page ». Le sélecteur de langue est masqué dans le bandeau par styles.v2.css. */
    /* Bouton « Créer une publication » dans le grand bandeau (2026-11-09, demande explicite : « un bouton bien visible et facilement
       identifiable qui crée une publication ») : doré plein comme « Menu des modules », texte noir, sur toutes les pages à bandeau,
       pour tout compte connecté. Même action que sur l'accueil : la fenêtre de création du fil s'ouvre ICI, sans quitter la page
       (module assets/posts.js chargé au premier clic si la page ne l'a pas déjà). Masqué sous 900 px (le téléphone a sa propre création). */
    if (!document.getElementById('tb-creer-pub-css')) {
      const st = document.createElement('style');
      st.id = 'tb-creer-pub-css';
      st.textContent = '.tb-creer-pub{display:inline-flex;align-items:center;gap:7px;flex:0 0 auto;white-space:nowrap;cursor:pointer;font:800 13px Manrope,system-ui,sans-serif;color:#000;background:linear-gradient(135deg,#F6D879,#D9A82E);border:1px solid rgba(255,243,191,.7);border-radius:999px;padding:9px 16px;box-shadow:0 2px 10px rgba(0,0,0,.28)}'
        + '.tb-creer-pub:hover{filter:brightness(1.07)}.tb-creer-pub:focus-visible{outline:2px solid #fff;outline-offset:2px}.tb-creer-pub[disabled]{opacity:.7;cursor:progress}'
        + '.tb-creer-pub .tb-cp-court{display:none}'
        + '@media (max-width:1500px){.tb-creer-pub .tb-cp-long{display:none}.tb-creer-pub .tb-cp-court{display:inline}}'
        + '.tb-actus{display:inline-flex;align-items:center;gap:7px;flex:0 0 auto;white-space:nowrap;cursor:pointer;text-decoration:none;font:800 13px Manrope,system-ui,sans-serif;color:#F6D879;background:rgba(246,216,121,.1);border:1px solid rgba(246,216,121,.65);border-radius:999px;padding:9px 16px}'
        + '.tb-actus:hover{background:rgba(246,216,121,.2)}.tb-actus:focus-visible{outline:2px solid #fff;outline-offset:2px}'
        + '@media (max-width:900px){.tb-creer-pub,.tb-actus{display:none!important}}';
      document.head.appendChild(st);
    }
    window.topbarCreerPublication = async function (btn) {
      if (btn) btn.disabled = true;
      try {
        if (!window.Posts) {
          await new Promise((ok, ko) => {
            const sc = document.createElement('script');
            sc.src = '/assets/posts.js';
            sc.onload = ok; sc.onerror = () => ko(new Error('chargement'));
            document.head.appendChild(sc);
          });
        }
        if (window.Posts._currentUserId == null) window.Posts.init(user.id);
        window.Posts.openModal();
      } catch (e) {
        window.location.href = 'fil-actualite.html';
      } finally {
        if (btn) btn.disabled = false;
      }
    };
    const creerPubBtnHtml = `<button type="button" class="tb-creer-pub" id="tb-creer-pub" onclick="topbarCreerPublication(this)" aria-label="Créer une publication" title="Créer une publication"><span aria-hidden="true">✍️</span><span class="tb-cp-long">Créer une publication</span><span class="tb-cp-court">Publier</span></button>`;
    /* Bouton « Actualités » à côté de « Publier » (2026-11-29, demande explicite) : mène au fil d'actualité (publications, vidéos, articles, comptes-rendus, avec ses filtres). */
    const actusBtnHtml = `<a class="tb-actus" id="tb-actus" href="fil-actualite.html" aria-label="Actualités : publications, vidéos et articles" title="Actualités : publications, vidéos et articles"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 4.5h11.5V19a1.5 1.5 0 0 0 1.5 1.5H6.5A2.5 2.5 0 0 1 4 18V5.5a1 1 0 0 1 1-1z"/><path d="M16.5 8.5H20V18a2 2 0 0 1-2 2.5"/><path d="M7.5 8.5h6M7.5 12h6M7.5 15.5h4"/></svg><span>Actualités</span></a>`;
    el.innerHTML = `
      ${demoBtnHtml}
      ${premiumBtnHtml}
      ${creerPubBtnHtml}
      ${actusBtnHtml}
      <a href="messagerie.html" class="topbar-icon-btn" title="Messagerie">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" style="vertical-align:middle;"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>
        <span id="msg-topbar-badge" style="display:none;position:absolute;top:-6px;right:-8px;background:var(--orange);color:#fff;border-radius:50%;width:16px;height:16px;font-size:10px;font-weight:700;align-items:center;justify-content:center;"></span>
      </a>
      <!-- Panier (2026-10-02, demande explicite : module panier accessible "pour tous les
           comptes") — même construction que l'icône Messagerie juste au-dessus (pastille de
           comptage, même style). -->
      <a href="panier.html" class="topbar-icon-btn" title="Mon panier">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="9" cy="21" r="1"></circle><circle cx="20" cy="21" r="1"></circle><path d="M1 1h4l2.68 13.39a2 2 0 0 0 2 1.61h9.72a2 2 0 0 0 2-1.61L23 6H6"></path></svg>
        <span id="panier-topbar-badge" style="display:none;position:absolute;top:-6px;right:-8px;background:var(--orange);color:#fff;border-radius:50%;width:16px;height:16px;font-size:10px;font-weight:700;align-items:center;justify-content:center;"></span>
      </a>
      <div class="notif-bell-wrap">
        <button class="notif-bell-btn topbar-icon-btn" id="notif-bell-btn" title="Notifications" onclick="openNotifDropdown(this)">
          <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/></svg>
          <span class="notif-badge" id="notif-badge"></span>
        </button>
        <div class="notif-dropdown" id="notif-dropdown"></div>
      </div>
      <a href="mon-associe.html" id="mon-associe-btn" style="text-decoration:none;cursor:pointer;display:flex;align-items:center;gap:5px;background:#0F2A50;color:#fff;font-weight:800;font-size:12.5px;padding:7px 14px;border-radius:14px;white-space:nowrap;border:1px solid rgba(255,255,255,.25);box-shadow:0 1px 4px rgba(0,0,0,.25);" title="Mon Associé">
        <span style="font-size:14px;">💎</span> Mon Associé
      </a>
      <!-- Retour en arrière (2026-11-22, demande explicite, capture à l'appui : « rien n'a
           changé, je veux avoir accès à ces boutons depuis le hero » — le regroupement du
           2026-11-21 réduisait le nombre d'éléments visibles mais au prix d'un clic de plus pour
           tout, ce que l'utilisateur ne veut pas). Tableau de bord / Mon profil public / Ma
           boutique / Paramètres / Mes connexions / Site Diaspo'Actif / Déconnexion redeviennent
           des icônes directement visibles — mais, cette fois, de vraies icônes au trait
           homogènes (mêmes tracés .topbar-icon-btn que Messagerie/Panier/Notifications), jamais
           d'emoji : c'était le vrai défaut du bandeau d'origine (icônes ET emoji ET pastilles
           de styles différents mélangés), pas le fait d'avoir plusieurs icônes visibles. -->
      <a href="${ROLE_DASHBOARD[user.role] || '#'}" id="topbar-dashboard-btn" class="topbar-icon-btn" title="Tableau de bord">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"></path><polyline points="9 22 9 12 15 12 15 22"></polyline></svg>
      </a>
      <a href="${user.role === 'collectivite' ? `profil-collectivite.html?id=${user.id}` : `profil.html?id=${user.id}`}" class="topbar-icon-btn" title="Mon profil public">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"></path><circle cx="12" cy="7" r="4"></circle></svg>
      </a>
      ${user.role === 'initiative' ? `<a href="profil.html?id=${user.id}#vitrine" class="topbar-icon-btn" title="Ma boutique" aria-label="Ma boutique">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 9l1.5-5h15L21 9"></path><path d="M3 9a3 3 0 0 0 6 0 3 3 0 0 0 6 0 3 3 0 0 0 6 0"></path><path d="M5 12.5V21h14v-8.5"></path><path d="M10 21v-5h4v5"></path></svg>
      </a>` : ''}
      <a href="parametres-compte.html" id="topbar-parametres-btn" class="topbar-icon-btn" title="Paramètres du compte">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="4" y1="21" x2="4" y2="14"></line><line x1="4" y1="10" x2="4" y2="3"></line><line x1="12" y1="21" x2="12" y2="12"></line><line x1="12" y1="8" x2="12" y2="3"></line><line x1="20" y1="21" x2="20" y2="16"></line><line x1="20" y1="12" x2="20" y2="3"></line><line x1="1" y1="14" x2="7" y2="14"></line><line x1="9" y1="8" x2="15" y2="8"></line><line x1="17" y1="16" x2="23" y2="16"></line></svg>
      </a>
      <a href="site-vitrine.html" class="topbar-icon-btn" title="Site Diaspo'Actif">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"></circle><path d="M3 12h18M12 3c2.3 2.4 3.5 5.8 3.5 9s-1.2 6.6-3.5 9c-2.3-2.4-3.5-5.8-3.5-9s1.2-6.6 3.5-9z"></path></svg>
      </a>
      <!-- Identité : avatar + nom + rôle, cliquable vers le tableau de bord (comme l'icône
           Tableau de bord juste avant — redondance assumée, déjà le cas avant le 2026-11-21). -->
      <a href="${ROLE_DASHBOARD[user.role] || '#'}" class="acc-chip" title="${escH(user.nom)}">
        <div class="avatar">${user.photo_url ? `<img src="${user.photo_url}" alt="${user.nom}" style="width:30px;height:30px;border-radius:50%;display:block;object-fit:cover;" loading="lazy">` : photoAvatar(user.nom, 30)}</div>
        <span class="acc-chip-text">
          <span class="acc-chip-name">${user.nom}</span>
          <span class="role-tag">${ROLE_LABEL_FR[user.role] || user.role}</span>
        </span>
      </a>
      <span class="cl-switch-wrap" id="cl-switch-wrap" style="display:none;position:relative;">
        <button type="button" id="cl-switch-btn" class="cl-switch-btn" title="Changer de compte ou lier un compte">▾</button>
      </span>
      <!-- Pastille « Mes connexions » (2026-10-05) : nombre d'appareils sur lesquels le compte est
           ouvert, orange dès qu'il y en a plus d'un. Cachée tant que assets/connexions.js n'a pas
           répondu (voir chargerConnexionsUI). Icône au trait (2026-11-22) au lieu de l'émoji 🛡
           d'origine, même principe que les autres icônes de ce bandeau. -->
      <button type="button" id="cx-btn" class="cx-btn" style="display:none;" onclick="window.ouvrirMesConnexions && ouvrirMesConnexions()" aria-label="Mes connexions">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l7 3.5v5c0 4.5-3 7.8-7 9.5-4-1.7-7-5-7-9.5v-5z"></path></svg>
        <span class="cx-n">1</span>
      </button>
      <!-- Sorti de .cl-switch-wrap (2026-09-19, bug réel) : ce menu est en position:fixed et
           partagé par le déclencheur desktop (▾ ci-dessus) ET le bouton "Comptes" de la barre
           du bas mobile (#mobile-nav-comptes-toggle, voir renderMobileBottomNavAuto). Mais
           .cl-switch-wrap est masqué en display:none sous 768px (règle CSS plus haut) — et un
           display:none sur un ancêtre masque tout son sous-arbre quelle que soit la position de
           l'élément, fixed y compris. Le menu restait donc de taille nulle (offsetWidth/Height
           à 0) sur mobile même correctement marqué "open" en JS : le clic fonctionnait, mais
           rien n'était visible ("le bouton ne fonctionne pas sur téléphone", signalé et
           reproduit avec deux comptes liés réels). -->
      <div class="cl-switch-dd" id="cl-switch-dd"></div>
      <!-- Déconnexion : icône au trait (2026-11-22) dans le même rond que les autres —
           neutralise la pastille blanche héritée de html body.nd #logout-link
           (theme-nuit-doree.css) et .topbar #logout-link (design-upgrade.v2.css), pensée pour un
           bouton texte isolé, pas pour une icône ronde parmi d'autres icônes rondes. Sélecteur
           volontairement surchargé pour l'emporter sur ces deux règles !important existantes,
           jamais touchées pour ne pas affecter d'autres pages où #logout-link reste seul. -->
      <a href="#" id="logout-link" class="topbar-icon-btn" title="Déconnexion">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"></path><polyline points="16 17 21 12 16 7"></polyline><line x1="21" y1="12" x2="9" y2="12"></line></svg>
      </a>
      <!-- Menu compact "plus d'options" (2026-09-19, demande explicite, capture à l'appui) —
           voir initCompactMenu() ci-dessous pour le détail de ce qui y est déplacé/dupliqué et pourquoi. -->
      <span class="compact-menu-wrap" id="compact-menu-wrap" style="position:relative;">
        <button type="button" class="compact-menu-toggle topbar-icon-btn" id="compact-menu-toggle" title="Plus d'options" onclick="toggleCompactMenu(this)">
          <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="4" y1="7" x2="20" y2="7"/><line x1="4" y1="12" x2="20" y2="12"/><line x1="4" y1="17" x2="20" y2="17"/></svg>
        </button>
        <div class="compact-menu-dd" id="compact-menu-dd"></div>
      </span>`;
    const logout = document.getElementById("logout-link");
    if (logout) logout.addEventListener("click", async (e) => {
      e.preventDefault();
      try { await api("POST", "/auth/logout"); } catch (err) { /* ignore */ }
      window.location.href = "index.html";
    });
    initComptesLiesSwitcher(user);
    injecterKoffiNavigation();
    injecterBadgeAccesInvite(user);
    initCompactMenu();
    chargerConnexionsUI();
    chargerMultiConnexionUI();
    // Bouton "Passer à Premium" : visible seulement si pas déjà abonné — retiré pour le
    // rôle utilisateur (2026-07-26, voir module "Bientôt disponible"), gardé pour initiative
    if (user.role === 'initiative') {
      const accredType = 'initiative_abonne';
      api("GET", "/accreditations/mes").then(r => {
        const dejaAbonne = (r.accreditations || []).some(a => a.type === accredType && a.statut === 'active');
        const btn = document.getElementById('premium-topbar-btn');
        if (btn && !dejaAbonne) btn.style.display = 'flex';
      }).catch(() => {
        const btn = document.getElementById('premium-topbar-btn');
        if (btn) btn.style.display = 'flex';
      });
    }
    // Démo : vérifier si on doit déclencher le tour guidé — retiré pour le rôle utilisateur
    // uniquement (bouton "Plus tard" signalé cassé), inchangé pour tous les autres rôles.
    if (window.DADemo && user.role !== 'utilisateur') DADemo.checkUser(user);
    // Rappel de vérification d'identité : toutes les 5 connexions, tant que non vérifiée
    checkIdentityReminder(user);
    // Charger le nombre de messages non lus + notifications non lues + articles du panier
    try {
      const [msgs, notifs, panier] = await Promise.all([
        api("GET", "/messages/non-lus").catch(()=>({total:0})),
        api("GET", "/notifications?limit=1").catch(()=>({non_lues:0})),
        api("GET", "/panier").catch(()=>({nb_articles:0}))
      ]);
      updateTopbarBadge(msgs.total);
      updatePanierBadge(panier.nb_articles);
      const nb = document.getElementById("notif-badge");
      if (nb && notifs.non_lues > 0) {
        nb.textContent = notifs.non_lues > 9 ? "9+" : notifs.non_lues;
        nb.classList.add("show");
      }
    } catch (e) { /* silencieux */ }
    showEmailVerifBanner(user);
    showOrigineBanner(user);
    afficherBandeauLegal(user);
    if (!appliquerProfilObligatoire(user)) { afficherRelanceProfil(user); proposerCompteRendu(user); showPremierePublicationBanner(user); proposerPublicationAuto(user); ouvrirAbonnementSiDu(user); proposerNotifications(user); }
    showPwaInstallBanner(user);
  } else {
    el.innerHTML = `
      <a href="login.html" class="btn btn-sm btn-outline">Se connecter</a>
      <a href="inscription.html" class="btn btn-sm btn-orange">S'inscrire</a>`;
  }
}

/* ---------- Système multilingue (démo front-end) ---------- */
function getLang(){ return localStorage.getItem("da_lang") || "fr"; }
function setLang(lang){
  localStorage.setItem("da_lang", lang);
  applyTranslations();
}
function applyTranslations(){
  const lang = getLang();
  const sel = document.getElementById("lang-select");
  if(sel) sel.value = lang;

  if(typeof NAV_LABELS !== "undefined"){
    const map = { "index.html":"accueil", "annuaire.html":"annuaire", "fil-actualite.html":"fil", "actualites.html":"actualites", "evenements.html":"evenements" };
    document.querySelectorAll(".nav a").forEach(a=>{
      const href = (a.getAttribute("href")||"").split("?")[0];
      const key = map[href];
      if(key && NAV_LABELS[lang] && NAV_LABELS[lang][key]) a.textContent = NAV_LABELS[lang][key];
    });
  }
  if(typeof FOOTER_TEXT !== "undefined"){
    const f = document.getElementById("footer-text");
    if(f && FOOTER_TEXT[lang]) f.textContent = FOOTER_TEXT[lang];
  }
}
function initLangSelector(){
  const sel = document.getElementById("lang-select");
  if(!sel || typeof LANGUES === "undefined") return;
  sel.innerHTML = LANGUES.map(l=>`<option value="${l.code}">${l.label}</option>`).join("");
  sel.value = getLang();
  sel.addEventListener("change", ()=> setLang(sel.value));
}

/* ---------- Badge couleur selon le type d'organisation ---------- */
function badgeClass(type){
  const map = { "Association":"badge-asso","ONG":"badge-ong","Entreprise":"badge-ent","Fondation":"badge-fond","Coopérative":"badge-coop" };
  return map[type] || "badge-asso";
}
function initials(nom){
  return (nom || "?").split(" ").filter(w=>w.length>2).slice(0,2).map(w=>w[0]).join("").toUpperCase() || (nom||"?")[0].toUpperCase();
}

/* ---------- Carte-réseau mondiale (SVG abstrait, sans backend de cartographie) ---------- */
function renderNetwork(containerId, items){
  const el = document.getElementById(containerId);
  if(!el) return;
  const w = 1000, h = 400;
  const pts = items.map(it=>{
    const x = ((it.lon + 20) / 60) * w * 0.9 + w*0.05;
    const y = h - (((it.lat + 15) / 75) * h * 0.85 + h*0.08);
    return {...it, x, y};
  });
  let links = "";
  for(let i=0;i<pts.length;i++){
    const a = pts[i], b = pts[(i+2)%pts.length];
    const mx = (a.x+b.x)/2, my = Math.min(a.y,b.y)-40;
    links += `<path class="link" d="M${a.x},${a.y} Q${mx},${my} ${b.x},${b.y}" />`;
  }
  let bgDots = "";
  for(let i=0;i<26;i++){
    const x = 40 + (i*37)%920;
    const y = 30 + ((i*53)%330);
    bgDots += `<circle class="dot dim" cx="${x}" cy="${y}" r="2.2"></circle>`;
  }
  let mainDots = "";
  pts.forEach(p=>{
    mainDots += `<circle class="dot" cx="${p.x}" cy="${p.y}" r="5" data-tip="${p.nom} (${p.pays})"></circle>`;
  });
  el.innerHTML = `<svg viewBox="0 0 ${w} ${h}" preserveAspectRatio="xMidYMid meet">${links}${bgDots}${mainDots}</svg>`;
}

/* ---------- Annuaire : rendu + filtres (branché sur l'API) ---------- */
/* Couleurs par domaine pour les badges cartes */
const DOMAIN_BADGE = {
  'Environnement':  {bg:'#2E7D52', label:'ENVIRONNEMENT'},
  'Agriculture':    {bg:'#558B2F', label:'AGRICULTURE'},
  'Education':      {bg:'#1565C0', label:'EDUCATION'},
  'Sante':          {bg:'#00838F', label:'SANTÉ'},
  'Action Sociale': {bg:'#AD1457', label:'ACTION SOCIALE'},
  'Technologie':    {bg:'#4527A0', label:'INNOVATION'},
  'Culture':        {bg:'#6A1B9A', label:'CULTURE'},
  'Entrepreneuriat':{bg:'#E65100', label:'ENTREPRENEURIAT'},
  'Finance':        {bg:'#1B5E20', label:'FINANCE'},
  'Droit':          {bg:'#37474F', label:'DROIT'},
};

const RAY_ICON = {locale:'📍', régionale:'🗺️', nationale:'🏳️', internationale:'🌐'};
const RAY_LABEL = {locale:'Locale', régionale:'Régionale', nationale:'Nationale', internationale:'Internationale'};

/* ══════════════════════════════════════════════════════════════════════════
   ORIGINE D'UN COMPTE — repère visuel pour la mise en relation entre diasporas

   L'origine était affichée en petit texte sous la carte, quand elle l'était : illisible
   au premier coup d'œil, donc inutile pour repérer un compatriote en parcourant l'annuaire.
   Un drapeau se lit instantanément et survit au coup d'œil rapide.

   La NATIONALITÉ sert de repli quand l'origine n'est pas renseignée — c'est le cas de la
   plupart des comptes — mais elle n'est jamais présentée comme une origine : l'infobulle
   dit toujours d'où vient l'information. Faire passer une nationalité pour une origine
   induirait en erreur précisément là où la précision compte.
   ══════════════════════════════════════════════════════════════════════════ */
const DA_PAYS_ISO = {
  "france":"FR","côte d'ivoire":"CI","cote d'ivoire":"CI","sénégal":"SN","senegal":"SN",
  "cameroun":"CM","mali":"ML","canada":"CA","belgique":"BE","suisse":"CH","maroc":"MA",
  "congo":"CG","royaume-uni":"GB","états-unis":"US","etats-unis":"US","espagne":"ES",
  "allemagne":"DE","italie":"IT","portugal":"PT","bénin":"BJ","benin":"BJ","togo":"TG",
  "guinée":"GN","guinee":"GN","burkina faso":"BF","gabon":"GA","niger":"NE","tchad":"TD",
  "algérie":"DZ","algerie":"DZ","tunisie":"TN","mauritanie":"MR","madagascar":"MG",
  "rdc":"CD","république démocratique du congo":"CD","haïti":"HT","haiti":"HT",
  "nigéria":"NG","nigeria":"NG","ghana":"GH","kenya":"KE","éthiopie":"ET","ethiopie":"ET",
  "comores":"KM","djibouti":"DJ","centrafrique":"CF","burundi":"BI","rwanda":"RW",
};
/* Nationalité → pays. Une gentilée ne se déduit pas d'un nom de pays par règle simple
   (« ivoirienne » n'est pas « Côte d'Ivoire » à une lettre près) : la table est explicite. */
const DA_NAT_PAYS = {
  "française":"France","francaise":"France","ivoirienne":"Côte d'Ivoire","sénégalaise":"Sénégal",
  "senegalaise":"Sénégal","camerounaise":"Cameroun","malienne":"Mali","tchadienne":"Tchad",
  "guinéenne":"Guinée","guineenne":"Guinée","béninoise":"Bénin","beninoise":"Bénin",
  "togolaise":"Togo","burkinabè":"Burkina Faso","burkinabe":"Burkina Faso","gabonaise":"Gabon",
  "nigérienne":"Niger","nigerienne":"Niger","marocaine":"Maroc","algérienne":"Algérie",
  "algerienne":"Algérie","tunisienne":"Tunisie","congolaise":"Congo","haïtienne":"Haïti",
  "haitienne":"Haïti","malgache":"Madagascar","comorienne":"Comores","rwandaise":"Rwanda",
  "belge":"Belgique","suisse":"Suisse","canadienne":"Canada","portugaise":"Portugal",
  "espagnole":"Espagne","italienne":"Italie","allemande":"Allemagne","britannique":"Royaume-Uni",
};
/* Apostrophes typographiques (’ saisie au téléphone) et tirets (« CÔTE-D'IVOIRE ») ramenés à la forme de la table, sinon « Côte d’Ivoire » n'avait pas de drapeau. */
const _daNorm = s => String(s || '').trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[’‘ʼ`´]/g, "'").replace(/[-‐‑–_]+/g, ' ').replace(/\s+/g, ' ');

/* Emoji drapeau construit depuis le code ISO — pas d'image, donc pas de requête réseau
   ni de dépendance à un service extérieur. */
function daDrapeau(pays) {
  const n = _daNorm(pays);
  let iso = DA_PAYS_ISO[n];
  if (!iso) { for (const [k, v] of Object.entries(DA_PAYS_ISO)) { if (_daNorm(k) === n) { iso = v; break; } } }
  if (!iso) return '🌍';
  return String.fromCodePoint(...[...iso.toUpperCase()].map(c => 0x1F1E6 + c.charCodeAt(0) - 65));
}

/* Drapeau en miniature, dans un petit rectangle (2026-10-11, demande explicite) : vraie image (flagcdn) et non l'emoji, que Windows
   n'affiche pas (il rend « FR » en lettres). Renvoie '' si le pays n'est pas reconnu — l'appelant garde alors son icône d'origine. */
function daDrapeauImg(pays) {
  const brut = String(pays || '').replace(/&#39;|&apos;/g, "'").replace(/&amp;/g, '&').trim();
  if (!brut) return '';
  const n = _daNorm(brut);
  let iso = DA_PAYS_ISO[n];
  if (!iso) { for (const [k, v] of Object.entries(DA_PAYS_ISO)) { if (_daNorm(k) === n) { iso = v; break; } } }
  if (!iso || !/^[a-z]{2}$/i.test(iso)) return '';
  iso = iso.toLowerCase();
  const nom = brut.replace(/[<>"&]/g, '');
  return '<img class="da-flag" src="https://flagcdn.com/24x18/' + iso + '.png" srcset="https://flagcdn.com/48x36/' + iso + '.png 2x" width="20" height="15" alt="' + nom + '" title="' + nom + '" loading="lazy" style="width:20px;height:15px;object-fit:cover;border-radius:2px;border:1px solid rgba(120,130,150,.55);display:inline-block;vertical-align:-2px;margin-right:5px;flex:none">';
}
/* Plusieurs pays séparés par « · », « • », « , » ou « / » : un drapeau chacun. */
function daDrapeauListe(txt) {
  return String(txt || '').split(/\s*[·•,\/]\s*/).map(daDrapeauImg).filter(Boolean).join('');
}

/* Renvoie { pays, source } — ou null si rien n'est disponible.

   Le repli sur la nationalité vaut pour TOUS les comptes. L'annuaire les expose déjà à
   tout visiteur, même non connecté : les masquer ici n'aurait rien protégé, cela aurait
   seulement privé le lecteur d'un repère. La mention « information privée » du formulaire,
   qui était contredite par cet affichage, a été corrigée le 2026-07-25.

   Beaucoup de membres saisissent directement un nom de pays dans le champ nationalité
   (« Cameroun » plutôt que « Camerounaise ») : on accepte donc les deux, sans quoi le
   repère manquerait précisément là où l'information existe. */
function daOrigine(o) {
  const dir = [o.origine1, o.origine2].filter(Boolean);
  if (dir.length) return { pays: dir.join(' · '), source: 'origine' };
  if (o.pays_origine) return { pays: o.pays_origine, source: 'origine' };
  /* Les collectivités déclarent leur rattachement dans un champ institutionnel dédié :
     l'ignorer aurait laissé sans origine précisément les comptes pour qui elle est
     obligatoire et validée à l'accréditation. */
  if (o.pays_origine_institution) return { pays: o.pays_origine_institution, source: 'origine' };
  /* Origine du propriétaire : une structure n'a souvent pas d'origine propre en base alors
     que son responsable a déclaré la sienne. C'est bien une origine déclarée — pas une
     déduction — donc elle est traitée comme telle. Sans ce niveau, la cartouche retombait
     sur la nationalité et affichait « France » pour une initiative ivoirienne. */
  const prop = [o.owner_origine1, o.owner_origine2].filter(Boolean);
  if (prop.length) return { pays: prop.join(' · '), source: 'origine' };
  const nat = [o.nationalite1, o.nationalite2].filter(Boolean).map(x => {
    const n = _daNorm(x);
    if (DA_NAT_PAYS[n]) return DA_NAT_PAYS[n];
    for (const k of Object.keys(DA_PAYS_ISO)) if (_daNorm(k) === n) return x;  // déjà un pays
    return null;
  }).filter(Boolean);
  if (nat.length) return { pays: [...new Set(nat)].join(' · '), source: 'nationalite' };
  return null;
}

/* Origine DÉCLARÉE uniquement, sans repli sur la nationalité. Sert à la ligne « Origine »
   des cartouches : y afficher une origine déduite d'une nationalité contredirait la ligne
   « Nationalités » juste en dessous, et ferait passer une déduction pour une déclaration.
   Une seule fonction pour tous les types de comptes — initiative, membre, organisme — afin
   que la règle reste la même partout, aujourd'hui et pour les comptes à venir. */
function daOrigineDeclaree(o) {
  const r = daOrigine(o);
  return r && r.source === 'origine' ? r.pays : '';
}

/* Pastille posée sur l'image de la carte : c'est la zone que l'œil balaie en premier. */
function daBadgeOrigine(o, style) {
  const org = daOrigine(o);
  if (!org) return '';
  const premier = org.pays.split(' · ')[0];
  const titre = org.source === 'origine'
    ? `Origine : ${org.pays}`
    : `Nationalité : ${org.pays} — origine non renseignée par ce compte`;
  const opacite = org.source === 'origine' ? '1' : '.82';
  return `<span class="ann-origine-badge" title="${(titre||'').replace(/"/g,'&quot;')}" style="opacity:${opacite};${style||''}">
    <span style="display:inline-flex;align-items:center;font-size:14px;line-height:1;">${daDrapeauListe(org.pays) || daDrapeau(premier)}</span>${escapeHtml(org.pays)}</span>`;
}

/* ── Abonnement à un compte Initiative/Collectivité/Institutionnel depuis une cartouche
   (Annuaire, fiche) — un même bouton, routé vers le bon endpoint selon le type de compte.
   `type` : 'initiative' (table abonnements) | 'collectivite' (table abonnements_collectivite,
   toggle en un seul appel) | 'user' (table user_follows générique, Institutionnel/Officiel/
   Diaspo'Actif). L'état affiché avant le premier clic n'est pas pré-chargé (l'annuaire ne
   renvoie pas encore ce statut par compte) : un clic sur un compte déjà suivi le réaffirme
   simplement, sans erreur visible, et le bouton devient ensuite correctement désabonnable. */
async function daToggleSuivre(type, id, btn){
  if (typeof CURRENT_USER === 'undefined' || !CURRENT_USER) { window.location.href = 'login.html'; return; }
  const estAbonne = btn.dataset.abonne === '1';
  btn.disabled = true;
  try {
    let abonne;
    if (type === 'initiative') {
      try {
        await api(estAbonne ? 'DELETE' : 'POST', `/initiatives/${id}/suivre`);
        abonne = !estAbonne;
      } catch (e) {
        /* 409 = déjà abonné : l'état visé est de toute façon atteint, pas une vraie erreur.
           Toute autre erreur (403 auto-abonnement, 401, 404…) doit rester visible — la
           confondre avec un succès afficherait "Abonné" alors que rien n'a été enregistré. */
        if (e.status === 409) abonne = true; else throw e;
      }
    } else if (type === 'collectivite') {
      const r = await api('POST', `/collectivites/${id}/abonnement`);
      abonne = !!r.abonne;
    } else {
      await api(estAbonne ? 'DELETE' : 'POST', `/users/${id}/suivre`);
      abonne = !estAbonne;
    }
    btn.dataset.abonne = abonne ? '1' : '0';
    btn.textContent = abonne ? '✓ Abonné' : "🔔 S'abonner";
    btn.classList.toggle('ann-card-btn-abonne', abonne);
  } catch (e) {
    alert(e.message || "Erreur lors de l'abonnement.");
  } finally {
    btn.disabled = false;
  }
}
window.daToggleSuivre = daToggleSuivre;

/* ══════════════════════════════════════════════════════════════════════════
   ACTIONS ADMINISTRATEUR DIRECTES DEPUIS L'ANNUAIRE (2026-09-19)
   ──────────────────────────────────────────────────────────────────────────
   Supprimer / Suspendre / Rendre invisible un compte, sans quitter la fiche.
   Visible uniquement si CURRENT_USER.role === 'administrateur'. Le menu de
   durée (Suspendre/Invisibilité) est en position:fixed, ajouté directement
   sous <body> à l'ouverture — jamais imbriqué dans la carte elle-même : une
   carte d'annuaire est dans un conteneur qui peut défiler/se redécouper,
   exactement le piège qui rendait le bouton "changer de compte" inopérant
   sur mobile (voir commentaire sur initComptesLiesSwitcher un peu plus haut
   dans ce fichier) — même cause, même correctif appliqué ici dès le départ.
   ══════════════════════════════════════════════════════════════════════════ */
function injectAdminAnnuaireStyles() {
  if (document.getElementById('admin-ann-style')) return;
  const st = document.createElement('style');
  st.id = 'admin-ann-style';
  st.textContent = `
.admin-ann-btn{background:#fef2f2;color:#991b1b;border:1px solid #fecaca;font-weight:700;}
.admin-ann-btn:hover{background:#fee2e2;}
.admin-ann-btn.admin-ann-suspendre{background:#fffbeb;color:#92400e;border-color:#fde68a;}
.admin-ann-btn.admin-ann-suspendre:hover{background:#fef3c7;}
.admin-ann-btn.admin-ann-invisible{background:#eff6ff;color:#1e3a8a;border-color:#bfdbfe;}
.admin-ann-btn.admin-ann-invisible:hover{background:#dbeafe;}
.admin-ann-dd{display:none;position:fixed;background:#fff;color:#111;color-scheme:light;border-radius:10px;box-shadow:0 8px 30px rgba(0,0,0,.2);min-width:180px;padding:6px;z-index:2100;}
.admin-ann-dd.open{display:block;}
.admin-ann-dd button{display:block;width:100%;text-align:left;background:none;border:none;padding:8px 10px;border-radius:6px;cursor:pointer;font-size:13px;color:#111;}
.admin-ann-dd button:hover{background:#f3f4f6;}
.admin-ann-btn.admin-ann-rencontre{background:#f0fdf4;color:#166534;border-color:#bbf7d0;}
.admin-ann-btn.admin-ann-rencontre:hover{background:#dcfce7;}
/* Rencontre déjà validée (2026-09-23, demande explicite : "met le en plein pas en transparence
   pour informer l'administrateur") — bouton plein au lieu du pastel/contour habituel, pour que
   l'administrateur repère au premier coup d'oeil qu'il n'y a plus rien à faire sur cette carte. */
.admin-ann-btn.admin-ann-rencontre.rencontre-validee{background:#16A34A;color:#fff;border-color:#16A34A;cursor:default;}
.admin-ann-btn.admin-ann-rencontre.rencontre-validee:hover{background:#16A34A;}
.admin-ann-rencontre-overlay{position:fixed;inset:0;background:rgba(13,27,42,.55);z-index:9999;display:flex;align-items:center;justify-content:center;padding:16px;}
.admin-ann-rencontre-modal{background:#fff;color:#111;color-scheme:light;border-radius:16px;padding:24px;max-width:420px;width:100%;box-shadow:0 20px 60px rgba(0,0,0,.3);}
.admin-ann-rencontre-modal h3{margin:0 0 8px;font-size:16px;}
.admin-ann-rencontre-modal p{margin:0 0 12px;font-size:12.5px;color:#6b7280;line-height:1.5;}
.admin-ann-rencontre-modal textarea{width:100%;border:1.5px solid #e5e7eb;border-radius:8px;padding:9px 12px;font-size:13px;font-family:inherit;resize:vertical;box-sizing:border-box;}
.admin-ann-rencontre-err{color:#dc2626;font-size:12px;margin-top:6px;}
.admin-ann-rencontre-actions{display:flex;justify-content:flex-end;gap:10px;margin-top:16px;}
.admin-ann-rencontre-actions button{padding:9px 16px;border-radius:8px;border:none;font-weight:700;font-size:13px;cursor:pointer;}
.admin-ann-rencontre-annuler{background:#F1F5F9;color:#334155;}
.admin-ann-rencontre-valider{background:#16A34A;color:#fff;}
.admin-ann-rencontre-valider:disabled{opacity:.6;cursor:not-allowed;}`;
  document.head.appendChild(st);
}

/* Administrateur : coup de pouce secret depuis une carte de l'annuaire. */
async function adminAnnuaireCoupDePouce(userId) {
  const paliers = [10, 15, 20, 30, 40, 50, 55];
  const pct = Number(prompt('Coup de pouce (points de pourcentage) — secret, jamais affiché.\nPaliers : ' + paliers.join(', ') + ' (plafond 55 par cycle) :', '10'));
  if (!paliers.includes(pct)) return pct ? alert('Palier invalide.') : undefined;
  const motif = prompt('Motif (obligatoire, gardé dans l\'historique administrateur) :');
  if (!motif || motif.trim().length < 8) return alert('Indiquez un motif de quelques mots au moins.');
  try { await api('POST', '/admin/honneur/coup-de-pouce', { user_id: userId, pct, motif }); alert('Coup de pouce enregistré.'); }
  catch (e) { alert(e.message || 'Erreur.'); }
}

function adminAnnuaireBoutonsHtml(cibleId, estMoi) {
  if (typeof CURRENT_USER === 'undefined' || !CURRENT_USER || CURRENT_USER.role !== 'administrateur' || estMoi || !cibleId) return '';
  return `
    <button type="button" class="ann-card-btn admin-ann-btn admin-ann-rencontre" onclick="event.stopPropagation(); adminAnnuaireOuvrirRencontreTerrain(${cibleId}, this)">🤝 Rencontre D'A</button>
    <button type="button" class="ann-card-btn admin-ann-btn" onclick="event.stopPropagation(); adminAnnuaireSupprimer(${cibleId}, this)">🗑️ Supprimer</button>
    <button type="button" class="ann-card-btn admin-ann-btn admin-ann-suspendre" onclick="event.stopPropagation(); adminAnnuaireOuvrirDuree(this, 'suspendre', ${cibleId})">⛔ Suspendre</button>
    <button type="button" class="ann-card-btn admin-ann-btn admin-ann-invisible" onclick="event.stopPropagation(); adminAnnuaireOuvrirDuree(this, 'invisibilite', ${cibleId})">🙈 Invisibilité</button>
    <button type="button" class="ann-card-btn admin-ann-btn" onclick="event.stopPropagation(); adminAnnuaireDemanderAcces(${cibleId}, this)" title="Envoie une demande — rien ne s'ouvre tant que le compte n'a pas accepté">🔐 Demander l'accès</button>
    <button type="button" class="ann-card-btn admin-ann-btn" onclick="event.stopPropagation(); adminAnnuaireCoupDePouce(${cibleId})" title="Coup de pouce secret pour le programme Comptes à l'honneur (initiatives)">🏆 Coup de pouce</button>`;
}

/* Vue "100% initiative" sur autorisation (2026-09-29, demande explicite) — remplace toute
   bascule de session directe : l'admin envoie une demande, le compte reçoit une notification
   et doit explicitement l'accepter avant que quoi que ce soit ne s'ouvre (voir
   POST /api/admin/acces-demandes, accepterAccesDemande() ci-dessus). */
window.adminAnnuaireDemanderAcces = async function (cibleId, bouton) {
  if (!confirm("Envoyer une demande d'accès à ce compte ? Rien ne s'ouvrira tant qu'il ne l'aura pas acceptée.")) return;
  const motif = prompt("Motif de la demande (optionnel, aide la personne à décider) :") || null;
  const ancien = bouton ? bouton.innerHTML : null;
  if (bouton) { bouton.disabled = true; bouton.innerHTML = '⏳ Envoi…'; }
  try {
    await api('POST', '/admin/acces-demandes', { cible_id: cibleId, motif });
    if (bouton) { bouton.innerHTML = '✅ Demande envoyée'; }
    if (typeof showToast === 'function') showToast("Demande envoyée — en attente de l'accord du compte.", 'success');
  } catch (e) {
    if (bouton) { bouton.disabled = false; bouton.innerHTML = ancien; }
    alert(e.message || "Erreur lors de l'envoi de la demande.");
  }
};

/* Rencontre "sur le terrain" (2026-09-20, demande explicite) : justification obligatoire dans un
   vrai formulaire (jamais un prompt() natif — trop peu fiable pour un texte de plusieurs phrases
   et sans validation de longueur possible). Voir POST /api/admin/rencontres/terrain. */
window.adminAnnuaireOuvrirRencontreTerrain = function (cibleId, bouton) {
  injectAdminAnnuaireStyles();
  document.querySelectorAll('.admin-ann-rencontre-overlay').forEach(o => o.remove());
  const ov = document.createElement('div');
  ov.className = 'admin-ann-rencontre-overlay';
  ov.innerHTML = `
    <div class="admin-ann-rencontre-modal">
      <h3>🤝 Rencontre Diaspo'Actif</h3>
      <p>Vous avez rencontré ce membre sans rendez-vous programmé (salon, événement, visite…). Cette validation accorde directement le point de confiance à l'indice de fiabilité — une justification est obligatoire.</p>
      <textarea id="admin-ann-rencontre-justif" rows="4" placeholder="Où et dans quelles circonstances avez-vous rencontré ce membre ? (10 caractères minimum)" maxlength="500"></textarea>
      <div class="admin-ann-rencontre-err" style="display:none;"></div>
      <div class="admin-ann-rencontre-actions">
        <button type="button" class="admin-ann-rencontre-annuler">Annuler</button>
        <button type="button" class="admin-ann-rencontre-valider">✅ Valider la rencontre</button>
      </div>
    </div>`;
  document.body.appendChild(ov);
  ov.addEventListener('click', e => { if (e.target === ov) ov.remove(); });
  ov.querySelector('.admin-ann-rencontre-annuler').onclick = () => ov.remove();
  ov.querySelector('.admin-ann-rencontre-valider').onclick = async () => {
    const justification = ov.querySelector('#admin-ann-rencontre-justif').value.trim();
    const err = ov.querySelector('.admin-ann-rencontre-err');
    if (justification.length < 10) {
      err.textContent = "Une justification d'au moins 10 caractères est requise.";
      err.style.display = 'block';
      return;
    }
    const btnValider = ov.querySelector('.admin-ann-rencontre-valider');
    btnValider.disabled = true;
    try {
      await api('POST', '/admin/rencontres/terrain', { cible_id: cibleId, justification });
      ov.remove();
      // Bouton plein au lieu du pastel/contour (2026-09-23) — voir .rencontre-validee. Le
      // "bouton" cliqué à l'ouverture de la modale reste la bonne référence DOM même après
      // fermeture de celle-ci : n'importe quel re-rendu de liste (recherche, filtre) recréera
      // de toute façon la carte depuis zéro au prochain chargement de l'annuaire.
      if (bouton) {
        bouton.classList.add('rencontre-validee');
        bouton.textContent = '✅ Rencontre validée';
        bouton.onclick = null;
      }
      alert("✅ Rencontre validée — le point de confiance est accordé.");
    } catch (e) {
      err.textContent = e.message || 'Erreur.';
      err.style.display = 'block';
      btnValider.disabled = false;
    }
  };
};

const ADMIN_ANN_DUREES = [['24h','24 heures'], ['7j','7 jours'], ['30j','30 jours'], ['definitif','Définitif']];

window.adminAnnuaireOuvrirDuree = function (bouton, action, cibleId) {
  injectAdminAnnuaireStyles();
  document.querySelectorAll('.admin-ann-dd').forEach(dd => dd.remove());
  const dd = document.createElement('div');
  dd.className = 'admin-ann-dd';
  dd.innerHTML = ADMIN_ANN_DUREES.map(([val, label]) =>
    `<button type="button" onclick="event.stopPropagation(); adminAnnuaireConfirmerDuree(${cibleId}, '${action}', '${val}', this)">${label}</button>`
  ).join('');
  document.body.appendChild(dd);
  const r = bouton.getBoundingClientRect();
  dd.style.right = Math.round(window.innerWidth - r.right) + 'px';
  dd.classList.add('open');
  const ddHeight = dd.offsetHeight;
  if (window.innerHeight - r.bottom < ddHeight + 8 && r.top > ddHeight + 8) {
    dd.style.bottom = Math.round(window.innerHeight - r.top + 8) + 'px'; dd.style.top = 'auto';
  } else {
    dd.style.top = Math.round(r.bottom + 8) + 'px'; dd.style.bottom = 'auto';
  }
  const fermer = (e) => { if (!dd.contains(e.target) && e.target !== bouton) { dd.remove(); document.removeEventListener('click', fermer, true); } };
  setTimeout(() => document.addEventListener('click', fermer, true), 0);
};

window.adminAnnuaireConfirmerDuree = async function (cibleId, action, duree, item) {
  const dd = item.closest('.admin-ann-dd');
  const libelle = action === 'suspendre' ? 'suspendre' : 'rendre invisible dans l\'annuaire';
  const dureeLabel = ADMIN_ANN_DUREES.find(d => d[0] === duree)?.[1] || duree;
  if (!confirm(`Confirmer : ${libelle} ce compte pour "${dureeLabel}" ?`)) { if (dd) dd.remove(); return; }
  try {
    await api('POST', `/admin/comptes/${cibleId}/${action}`, { duree });
    if (dd) dd.remove();
    alert(action === 'suspendre' ? '✅ Compte suspendu.' : '✅ Compte rendu invisible dans l\'annuaire.');
    /* apply() (la fonction de recherche annuaire) est enfermée dans la closure de
       initAnnuaire() — inaccessible depuis cette fonction globale. Rechargement complet,
       plus simple et fiable qu'exposer apply() juste pour ce cas : le compte disparaît
       de la liste dès le prochain chargement de la page. */
    if (action === 'invisibilite') location.reload();
  } catch (e) {
    if (dd) dd.remove();
    alert(e.message || 'Erreur.');
  }
};

window.adminAnnuaireSupprimer = async function (cibleId, bouton) {
  if (!confirm('Supprimer définitivement ce compte ? Cette action anonymise le compte (RGPD) et est irréversible.')) return;
  const motif = prompt('Motif de la suppression (facultatif) :') || '';
  bouton.disabled = true;
  try {
    await api('DELETE', `/admin/membres/${cibleId}`, { motif });
    alert('✅ Compte supprimé.');
    const carte = bouton.closest('.ann-card');
    if (carte) carte.remove();
  } catch (e) {
    bouton.disabled = false;
    alert(e.message || 'Erreur lors de la suppression.');
  }
};

/* Badge étoiles "Avis" (cahier des charges "Avis + droit de réponse") — alimenté par
   avis_moyenne/avis_total, calculés côté serveur (attachAvisAggregate, server/index.js) sur
   les 3 routes de listing de l'annuaire. Absent (chaîne vide) tant qu'aucun avis n'existe. */
function annAvisBadgeHtml(it) {
  if (!it.avis_total) return '';
  const r = Math.round(Number(it.avis_moyenne) || 0);
  return `<span class="ann-avis-badge" title="${it.avis_total} avis">${'★'.repeat(r)}${'☆'.repeat(5 - r)} ${it.avis_moyenne} · ${it.avis_total} avis</span>`;
}

/* Casse incohérente en base (2026-09-20, bug réel repéré à l'écran : "Toulouse, FRANCE"
   à côté de "Paris, france") — ville/pays sont saisis librement à l'inscription, jamais
   normalisés. Corrige uniquement l'AFFICHAGE des 3 cartouches ci-dessous, jamais les
   données stockées : première lettre de chaque segment (espace/tiret/apostrophe) en
   majuscule, le reste en minuscule — couvre "FRANCE"→"France" et "côte d'ivoire"→
   "Côte D'Ivoire". Utilisée par les 3 cartouches (Initiative/Utilisateur/Organisme) et par
   le widget "Découvrir des initiatives" (evenements.html), toutes alimentées par les mêmes
   champs ville/pays. */
function casseLieu(s) {
  return String(s || '').toLowerCase().replace(/(^|[\s\-'])\p{L}/gu, c => c.toUpperCase());
}

function renderInitiativeCard(it){
  /* Domaine d'activité unifié (2026-09-04) : prime sur l'ancien it.domaine quand renseigné —
     migration "self-service", les deux champs coexistent tant qu'un compte n'a pas rouvert
     Paramètres du compte pour le renseigner. domaineActiviteInfo n'est chargé que sur les pages
     qui en ont besoin (assets/domaines-activite.js) : garde défensive si absent. */
  const domNouveau = (typeof domaineActiviteInfo === 'function') ? domaineActiviteInfo(it.domaine_principal) : null;
  const badge   = domNouveau
    ? { bg: '#1B3A6B', label: `${domNouveau.icone} ${domNouveau.label}`.toUpperCase() }
    : (DOMAIN_BADGE[it.domaine] || {bg:'#1B3A6B', label:(it.domaine||'INITIATIVE').toUpperCase()});
  const sousDomaines = [it.sous_domaine_1, it.sous_domaine_2].filter(Boolean).join(' • ');
  // Ligne "Domaine d'activité" (2026-09-05, renommée depuis "Activité") : le badge coloré
  // ci-dessus reste un repère visuel rapide (domaine seul) ; cette ligne détaille le domaine
  // puis, sur un second segment explicitement étiqueté "Sous domaine", le(s) sous-domaine(s)
  // saisis à l'inscription — même terminologie que les formulaires ("Sous domaine 1/2").
  const domaineLigne = domNouveau ? `${domNouveau.icone} ${domNouveau.label}` : '';
  const sousDomaineLigne = sousDomaines ? `<strong>Sous domaine :</strong> ${sousDomaines}` : '';
  /* Seulement les visuels chargés par le compte lui-même. À défaut, ses initiales sur la
     couleur de son domaine : une photo d'illustration ferait passer une image sans rapport
     pour celle de l'initiative. */
  const photo   = it.vitrine_banniere_url || it.logo_url || '';
  const initiales = String(it.nom || '?').trim().split(/[\s'’-]+/).filter(Boolean)
    .slice(0, 2).map(m => m[0]).join('').toUpperCase() || '?';
  /* Number() des deux côtés : l'API renvoie parfois les id en texte (BIGSERIAL Postgres),
     une comparaison stricte les manque alors silencieusement — bug déjà rencontré sur ce
     projet, cf. mémoire "Bug types BIGSERIAL". */
  const isOwnInit = !!(typeof CURRENT_USER !== 'undefined' && CURRENT_USER && it.owner_user_id && Number(CURRENT_USER.id) === Number(it.owner_user_id));
  const loc     = [it.ville, it.pays].filter(Boolean).map(casseLieu).join(', ') || '—';
  const nats    = [it.nationalite1, it.nationalite2].filter(Boolean).join(' • ') || '—';
  const origs   = daOrigineDeclaree(it);
  const ray     = it.rayonnement || '';
  const rayHtml = ray ? `<span class="ann-ray-badge ann-ray-${ray}">${RAY_ICON[ray]||'🌐'} ${RAY_LABEL[ray]||ray}</span>` : '';
  /* Texte simple : la description saisie dans l'éditeur riche contient des <p>/<strong> qui, dans un bloc à
     troncature de lignes (-webkit-box), se superposaient (cartouche « Perform'Action Trajectoire », 2026-10-20). */
  const desc    = stripRichTags(it.description || it.mission || '');
  const membres = it.membres ? `<span class="ann-membres">👥 ${it.membres}</span>` : '';
  // Le nom de la structure (it.nom) est deja le titre principal ; le responsable du compte
  // n'apparait qu'en information secondaire discrete (meme regle que renderOrganismeCard).
  const responsableNom = [it.prenom_responsable, it.nom_responsable].filter(Boolean).join(' ');

  const certifBadgeHtml = it.certif ? `<div class="ann-certif-wrap">${badgeCertif(it.certif, { small: true })}</div>` : "";
  const partenaireOfficielBadge = it.partenaire_officiel
    ? `<div style="margin-bottom:6px;"><a href="partenaires.html" style="display:inline-flex;align-items:center;gap:4px;background:#eff6ff;color:#1e40af;border:1.5px solid #bfdbfe;border-radius:99px;padding:3px 10px;font-size:10.5px;font-weight:800;text-decoration:none;" onclick="event.stopPropagation()">🏅 Partenaire Officiel Diaspo'Actif</a></div>`
    : '';
  const accredBadges = (it.accreditations||[]).map(a =>
    a === 'mobilisation_active'
      ? '<span style="display:inline-flex;align-items:center;gap:3px;padding:2px 8px;border-radius:99px;font-size:10px;font-weight:700;background:#fef3c7;color:#92400e;border:1px solid #f59e0b;">📢 Mobilisation</span>'
      : '<span style="display:inline-flex;align-items:center;gap:3px;padding:2px 8px;border-radius:99px;font-size:10px;font-weight:700;background:#dbeafe;color:#1e40af;border:1px solid #3b82f6;">💼 Opportunités</span>'
  ).join(' ');

  const initHref = `initiative.html?id=${encodeURIComponent(it.slug || it.id)}`;
  const profilHref = it.owner_user_id ? `profil.html?id=${encodeURIComponent(it.owner_user_id)}` : initHref;
  const vitrineHref = it.owner_user_id ? `profil.html?id=${encodeURIComponent(it.owner_user_id)}&vitrine=1` : null;
  const vitrineBtn = (it.vitrine_active && vitrineHref)
    ? `<a href="${vitrineHref}" class="ann-card-btn ann-card-btn-vitrine" onclick="event.stopPropagation()">🏬 Voir la boutique</a>` : '';

  return `
  <div class="ann-card" onclick="window.location.href='${profilHref}'" style="cursor:pointer;">
    <div class="ann-card-photo" style="position:relative;background:linear-gradient(135deg,${badge.bg},#0D1B2A);">
      <span class="ann-card-initiales">${initiales}</span>
      ${photo ? `<img src="${photo}" alt="${it.nom}" loading="lazy" onerror="this.remove()">` : ''}
      <span class="ann-cat-badge" style="background:${badge.bg};">${badge.label}</span>
      ${it.type ? `<span class="ann-type-badge">${it.type}</span>` : ''}
      ${certifBadgeHtml}
      ${isOwnInit ? `<button type="button" class="ann-card-cover-edit" onclick="event.stopPropagation(); annuaireEditInitiativeCover(${it.id})">📷 Modifier la couverture</button>` : ''}
    </div>
    <div class="ann-card-body">
      <div class="ann-card-title">${it.nom}</div>
      ${badgeVerifications(it, { small: true })}
      ${annAvisBadgeHtml(it)}
      ${(!(it.accreditations||[]).includes('initiative_abonne') && it.decouverte_premium && window.decouvertePremiumBadgeHtml) ? `<div>${window.decouvertePremiumBadgeHtml(it.decouverte_premium.date_expiration, { showDate: true })}</div>` : ''}
      <div class="ann-card-meta-row">
        <span class="ann-card-loc">📍 ${loc}</span>
        ${rayHtml}
        ${membres}
      </div>
      ${origs ? `<div class="ann-card-origs">${daDrapeauListe(origs) || '🌍'} <strong>Origines :</strong> ${origs}</div>` : ''}
      <div class="ann-card-nats">🏛 <strong>Nationalités :</strong> ${nats}</div>
      ${it.owner_email ? `<div class="ann-card-origs" style="color:#0D2B4E;font-weight:700;">✉️ ${it.owner_email}</div>` : ''}
      ${domaineLigne ? `<div class="ann-card-origs">🎯 <strong>Domaine d'activité :</strong> ${domaineLigne}</div>` : ''}
      ${sousDomaineLigne ? `<div class="ann-card-origs">${sousDomaineLigne}</div>` : ''}
      ${responsableNom ? `<div class="ann-card-responsable">👤 Responsable : ${responsableNom}${it.fonction_responsable ? ` — ${it.fonction_responsable}` : ''}</div>` : ''}
      ${partenaireOfficielBadge}
      ${desc ? `<div class="ann-card-desc">${desc}</div>` : ''}
      ${accredBadges ? `<div style="margin-top:4px;display:flex;flex-wrap:wrap;gap:4px;">${accredBadges}</div>` : ''}
      ${it.owner_user_id ? `<div id="ann-donban-${it.id}" onclick="event.stopPropagation()"></div>` : ''}
      <div class="ann-card-foot" onclick="event.stopPropagation()">
        <a href="${profilHref}" class="ann-card-btn ann-card-btn-primary" onclick="event.stopPropagation()">👁 Voir le profil</a>
        <a href="${profilHref}#avis" class="ann-card-btn" onclick="event.stopPropagation()">⭐ Avis</a>
        <button type="button" class="ann-card-btn" onclick="event.stopPropagation(); openShareUrlModal(location.origin + '/' + '${profilHref}', ${JSON.stringify(it.nom || '').replace(/"/g,'&quot;')})">↗ Partager</button>
        ${vitrineBtn}
        ${(!isOwnInit && typeof CURRENT_USER !== 'undefined' && CURRENT_USER) ? `<button type="button" class="ann-card-btn" data-abonne="0" onclick="event.stopPropagation(); daToggleSuivre('initiative', ${it.id}, this)">🔔 S'abonner</button>` : ''}
        ${(!isOwnInit && it.owner_user_id) ? `<span data-relation-user="${it.owner_user_id}" data-relation-nom="${escAttrContact(it.nom)}" data-relation-classe="ann-card-btn"></span>` : ''}
        ${(!isOwnInit && typeof CURRENT_USER !== 'undefined' && CURRENT_USER) ? `<span data-affiliation-initiative="${it.id}" data-affiliation-classe="ann-card-btn ann-card-btn-affilier"></span>` : ''}
        ${(!isOwnInit && it.owner_user_id && typeof CURRENT_USER !== 'undefined' && CURRENT_USER && CURRENT_USER.role === 'initiative') ? `<span data-affiliation-user="${it.owner_user_id}" data-affiliation-nom="${(responsableNom || ('le responsable de ' + (it.nom || ''))).replace(/"/g,'&quot;')}" data-affiliation-libelle="🔗 Affilier ce compte" data-affiliation-sanspuces="1" data-affiliation-classe="ann-card-btn ann-card-btn-affilier"></span>` : ''}
        ${it.owner_user_id ? `<button type="button" class="ann-card-btn" onclick="event.stopPropagation(); openAnnuaireEvents(${it.owner_user_id}, ${JSON.stringify(it.nom||'').replace(/"/g,'&quot;')})">📅 Événements</button>` : ''}
        ${['Association','ONG'].includes(it.type) && it.adhesions_ouvertes !== false ? (
          isOwnInit
            ? `<a href="dashboard-initiative.html#adhesions-init" class="ann-card-btn ann-card-btn-adherer" onclick="event.stopPropagation()">⚙️ Gérer les adhésions</a>`
            : `<button type="button" class="ann-card-btn ann-card-btn-adherer" data-adherer-init="${it.id}" onclick="event.stopPropagation(); demanderAdhesion(${it.id}, this)">🤝 Adhérer à l'initiative</button>`
        ) : ''}
        ${(!isOwnInit && it.owner_user_id && window.Soutenir) ? Soutenir.buttonHtml(it.owner_user_id, { cls: 'ann-card-btn', nom: it.nom }) : ''}
        ${relanceProfilBoutonHtml(it.owner_user_id, isOwnInit, relanceProfilIncomplet(it, 'initiative'))}
        ${adminAnnuaireBoutonsHtml(it.owner_user_id, isOwnInit)}
      </div>
    </div>
  </div>`;
}

/* ══ Inscription à un événement depuis l'annuaire (simulation complète) ══ */
async function openAnnuaireEvents(ownerId, initNom){
  if (typeof CURRENT_USER === 'undefined' || !CURRENT_USER) { window.location.href = 'login.html'; return; }

  // Overlay
  let ov = document.getElementById('ann-evt-overlay');
  if (ov) ov.remove();
  ov = document.createElement('div');
  ov.id = 'ann-evt-overlay';
  ov.style.cssText = 'position:fixed;inset:0;background:rgba(13,27,42,.55);z-index:9999;display:flex;align-items:flex-start;justify-content:center;overflow-y:auto;padding:40px 14px;';
  ov.onclick = e => { if (e.target === ov) ov.remove(); };
  ov.innerHTML = `<div style="background:#fff;border-radius:16px;max-width:560px;width:100%;box-shadow:0 20px 60px rgba(0,0,0,.3);overflow:hidden;">
    <div style="background:#0D1B2A;color:#fff;padding:18px 22px;display:flex;justify-content:space-between;align-items:center;">
      <div><div style="font-size:16px;font-weight:800;">📅 Événements ${initNom ? '· '+initNom : ''}</div>
      <div style="font-size:12px;opacity:.8;margin-top:2px;">Inscrivez-vous en un clic</div></div>
      <button onclick="document.getElementById('ann-evt-overlay').remove()" style="background:none;border:none;color:#fff;font-size:22px;cursor:pointer;line-height:1;">×</button>
    </div>
    <div id="ann-evt-body" style="padding:18px 22px;max-height:60vh;overflow-y:auto;">
      <div style="text-align:center;color:#6B7280;padding:24px;">Chargement des événements…</div>
    </div>
  </div>`;
  document.body.appendChild(ov);

  const body = ov.querySelector('#ann-evt-body');
  try {
    const [evR, mesR] = await Promise.all([ api('GET','/evenements'), api('GET','/mes-evenements').catch(()=>({evenements:[]})) ]);
    const inscrits = new Set((mesR.evenements||[]).map(e=>e.id));
    const evts = (evR.evenements||[]).filter(e => Number(e.owner_user_id) === Number(ownerId) && !e.est_termine);
    if (!evts.length) {
      body.innerHTML = `<div style="text-align:center;color:#6B7280;padding:24px;">Aucun événement à venir pour cette initiative.</div>`;
      return;
    }
    body.innerHTML = evts.map(e => annEvtRow(e, inscrits.has(e.id))).join('');
  } catch (e) {
    body.innerHTML = `<div style="color:#D33;padding:16px;">Erreur : ${e.message}</div>`;
  }
}

function annEvtRow(e, inscrit){
  const dt = e.date_evt ? new Date(e.date_evt).toLocaleDateString('fr',{weekday:'short',day:'2-digit',month:'long',year:'numeric'}) : '';
  const lieu = [e.ville, e.pays].filter(Boolean).join(', ');
  const btn = inscrit
    ? `<button disabled style="background:#DCFCE7;color:#166534;border:none;border-radius:8px;padding:8px 14px;font-size:12.5px;font-weight:700;">✓ Inscrit</button>`
    : `<button onclick="annInscrire(${e.id}, this)" style="background:#FF6B00;color:#fff;border:none;border-radius:8px;padding:8px 14px;font-size:12.5px;font-weight:700;cursor:pointer;">S'inscrire</button>`;
  return `<div id="ann-evt-${e.id}" style="display:flex;justify-content:space-between;align-items:center;gap:12px;padding:12px 0;border-bottom:1px solid #F1F5F9;">
    <div style="min-width:0;">
      <div style="font-size:14px;font-weight:700;color:#0D1B2A;">${(e.titre||'').replace(/</g,'&lt;')}</div>
      <div style="font-size:12px;color:#6B7280;margin-top:3px;">📆 ${dt}${lieu ? ' · 📍 '+lieu.replace(/</g,'&lt;') : ''}${e.heure_debut ? ' · '+e.heure_debut : ''}</div>
    </div>
    <div style="flex-shrink:0;display:flex;gap:8px;align-items:center;">
      <a href="evenements.html#evt-${e.id}" style="background:#F3F4F6;color:#374151;border-radius:8px;padding:8px 12px;font-size:12.5px;font-weight:700;text-decoration:none;white-space:nowrap;">En savoir plus</a>
      ${btn}
    </div>
  </div>`;
}

async function annInscrire(id, btn){
  // Validation par le Code de Sécurité Diaspo'Actif (DS-ID)
  const dsId = prompt("🔐 Pour valider votre inscription, saisissez votre Code de Sécurité Diaspo'Actif (DS-ID).\n(À générer/retrouver dans Confidentialité.)");
  if (dsId === null) return;               // annulé
  if (!dsId.trim()) { alert('Le Code de Sécurité (DS-ID) est requis.'); return; }
  btn.disabled = true; btn.textContent = '…';
  try {
    await api('POST', '/evenements/'+id+'/rejoindre', { ds_id: dsId.trim() });
    const cell = btn.parentElement;
    cell.innerHTML = `<button disabled style="background:#DCFCE7;color:#166534;border:none;border-radius:8px;padding:8px 14px;font-size:12.5px;font-weight:700;">✓ Inscrit</button>`;
    if (typeof showToast === 'function') showToast('✅ Inscription confirmée !');
  } catch (e) {
    btn.disabled = false; btn.textContent = "S'inscrire";
    alert(e.message || 'Erreur lors de l\'inscription.');
  }
}

/* ── Bouton « Adhérer à l'initiative » (Associations/ONG) — annuaire, boutiques, profil, page d'initiative,
   page d'événement. (2026-10-08, demande explicite)
   Il ouvre DIRECTEMENT le formulaire de l'adhésion OFFICIELLE de la structure — celle créée avec
   « ⭐ Créer l'adhésion officielle » (dashboard-initiative.html), paiement compris — et RIEN d'autre : jamais
   la liste des autres formules, jamais une cagnotte (elles vivent dans le bouton « Soutenir »).
   Tant que l'association n'a pas créé son adhésion officielle, le bouton reste affiché mais indique
   « Adhésion bientôt disponible » et n'a aucune action. */
const ADHESION_BIENTOT_TEXTE = 'Adhésion bientôt disponible';
const _adhesionOfficielle = new Map();   // id d'initiative -> id de la formule officielle, ou null (sans officielle)

function appliquerAdhesionBientot(btn) {
  if (!btn) return;
  btn.textContent = ADHESION_BIENTOT_TEXTE;
  btn.disabled = true;
  btn.removeAttribute('onclick');
  btn.classList.add('adh-bientot');
  btn.title = "Cette structure n'a pas encore ouvert son adhésion en ligne.";
  btn.setAttribute('aria-label', ADHESION_BIENTOT_TEXTE);
}

/* Un seul appel pour tous les boutons présents sur la page (serveur : GET /api/adhesions-officielles). */
async function hydraterAdhesions(racine) {
  const boutons = [...(racine || document).querySelectorAll('[data-adherer-init]:not([data-adh-verifie])')];
  if (!boutons.length) return;
  boutons.forEach(b => b.setAttribute('data-adh-verifie', '1'));
  const ids = [...new Set(boutons.map(b => String(b.getAttribute('data-adherer-init'))))];
  const aCharger = ids.filter(id => !_adhesionOfficielle.has(id));
  for (let i = 0; i < aCharger.length; i += 100) {
    const lot = aCharger.slice(i, i + 100);
    try {
      const r = await fetch('/api/adhesions-officielles?initiative_ids=' + lot.join(','), { credentials: 'same-origin' }).then(x => x.json());
      lot.forEach(id => _adhesionOfficielle.set(id, r.officielles && r.officielles[id] != null ? Number(r.officielles[id]) : null));
    } catch (e) { /* indisponible : les boutons restent actifs, le clic revérifiera */ }
  }
  boutons.forEach(b => { if (_adhesionOfficielle.get(String(b.getAttribute('data-adherer-init'))) === null) appliquerAdhesionBientot(b); });
}
window.hydraterAdhesions = hydraterAdhesions;

(function surveillerBoutonsAdhesion() {
  if (typeof document === 'undefined' || window.__adhObserver) return;
  const style = document.createElement('style');
  style.textContent = '.adh-bientot,.adh-bientot:hover{background:#e5e7eb!important;color:#6b7280!important;border-color:#d1d5db!important;cursor:not-allowed!important;box-shadow:none!important;opacity:1!important;}';
  document.head.appendChild(style);
  let t = null;
  const lancer = () => { clearTimeout(t); t = setTimeout(() => hydraterAdhesions(), 150); };
  window.__adhObserver = new MutationObserver(lancer);
  const demarrer = () => { window.__adhObserver.observe(document.body, { childList: true, subtree: true }); lancer(); };
  if (document.body) demarrer(); else document.addEventListener('DOMContentLoaded', demarrer);
})();

async function demanderAdhesion(initiativeId, btn){
  /* Plus de connexion forcée (2026-10-09, demande explicite : « toute personne peut adhérer, avec ou sans compte Diaspo'Actif ») :
     un visiteur arrive directement sur la page d'adhésion, où il saisit nom, prénom et e-mail (voir adhesions.html). */
  const connecte = typeof CURRENT_USER !== 'undefined' && CURRENT_USER;
  /* Garde-fou (2026-08-08) : le propriétaire ne peut pas adhérer à sa propre structure — on le
     redirige vers la gestion de ses formules plutôt que de le laisser buter sur l'erreur serveur. */
  if (connecte) {
    try {
      const init = await api('GET', `/initiatives/${initiativeId}`);
      const initData = init.initiative || init;
      if (initData.owner_user_id && Number(initData.owner_user_id) === Number(CURRENT_USER.id)) {
        window.location.href = 'dashboard-initiative.html#adhesions-init';
        return;
      }
    } catch (e) { /* vérification impossible : on continue normalement */ }
  }
  let officielle = null;
  try {
    const f = await api('GET', `/initiatives/${initiativeId}/adhesion-formules`);
    officielle = (f.formules || []).find(x => x.est_officielle) || null;
  } catch (e) { /* formules inaccessibles : traité comme « pas encore disponible » */ }
  if (!officielle) {
    appliquerAdhesionBientot(btn);
    if (typeof showToast === 'function') showToast("Cette structure n'a pas encore ouvert son adhésion — elle sera bientôt disponible.");
    return;
  }
  window.location.href = `adhesions.html?initiative=${initiativeId}&formule=${officielle.id}`;
}
window.demanderAdhesion = demanderAdhesion;

/* ══════════════════════════════════════════════════════════════════════════
   PROFIL INCOMPLET → BLOCAGE D'UNE ACTION D'AFFILIATION (2026-10-08, demande explicite)
   ──────────────────────────────────────────────────────────────────────────
   Le serveur refuse (403) toute action d'affiliation (envoyer, accepter — dans les deux sens,
   utilisateur et initiative) tant que le profil public de l'auteur de l'action n'est pas rempli
   à au moins 80 % (server/index.js, evaluerProfilPourAffiliation). La réponse porte alors
   `manquants: [{cle,label}]` — PAS un simple message : la demande explicite de suite est de ne
   jamais laisser le compte dans le flou, mais de lister chaque information manquante, cliquable,
   pour l'amener directement sur son profil AVEC le bon éditeur déjà ouvert (mécanisme générique,
   piloté par `cle`, pas un lien codé en dur par item — voir CRITERE_OUVRIR plus bas et le bloc
   `?completer=champ&champ=` dans profil-app.html qui l'exploite à l'arrivée). Chaque lien s'ouvre
   dans un nouvel onglet : la modale reste ouverte dans l'onglet d'origine, pour cocher les points
   un par un sans perdre sa place, puis revenir cliquer l'action d'affiliation une fois réglé. */
function afficherModalProfilIncomplet(e) {
  const manquants = (e && e.data && Array.isArray(e.data.manquants)) ? e.data.manquants : null;
  if (!manquants || !manquants.length) { alert(e.message || "Erreur."); return; }
  document.getElementById('aff-profil-incomplet-overlay')?.remove();
  const overlay = document.createElement('div');
  overlay.id = 'aff-profil-incomplet-overlay';
  overlay.style.cssText = 'position:fixed;inset:0;background:rgba(13,43,78,.55);z-index:2100;display:flex;align-items:center;justify-content:center;padding:20px;';
  const monId = (typeof CURRENT_USER !== 'undefined' && CURRENT_USER) ? CURRENT_USER.id : '';
  /* Où se saisit chaque information (2026-12-06) : un compte Initiative (le serveur renvoie sa référence) est conduit sur la page de
     SON initiative, où l'éditeur du point s'ouvre et où une animation « Notez ici » montre l'endroit. Seuls la galerie photos et les
     réseaux sociaux se saisissent dans la vitrine (profil-app.html). Un compte Utilisateur garde sa page de profil. */
  const refInit = e.data.ref_initiative;
  const lienChamp = m => {
    const q = `completer=champ&champ=${encodeURIComponent(m.cle)}&label=${encodeURIComponent(m.label)}`;
    return (refInit && !['galerie_json', 'reseaux_sociaux'].includes(m.cle))
      ? `initiative.html?id=${encodeURIComponent(refInit)}&${q}`
      : `profil-app.html?id=${monId}&${q}`;
  };
  const ligne = m => `<a id="api-row-${escH(m.cle)}" data-cle="${escH(m.cle)}" data-label="${escH(m.label)}" href="${lienChamp(m)}" target="_blank" rel="noopener" style="display:flex;align-items:center;gap:8px;padding:9px 12px;border:1px solid var(--border);border-radius:8px;text-decoration:none;color:#0D2B4E;font-size:13px;">📝 ${escH(m.label)}</a>`;
  /* Couleurs explicites (2026-12-06) : la carte est blanche mais, sous le thème Nuit dorée, le texte hérité était
     blanc → titre, consigne et lignes illisibles (blanc sur blanc). Même palette que la fenêtre « Affilier ce compte ». */
  overlay.innerHTML = `
    <div class="card" style="width:100%;max-width:440px;background:#fff;color:#0D2B4E;border-radius:12px;padding:20px;">
      <h3 id="api-titre" style="margin:0 0 6px;color:#0D2B4E;">📝 Profil incomplet (${e.data.profil_pct ?? 0} %)</h3>
      <p style="color:#475569;font-size:12.5px;margin:0 0 12px;">${escH(e.message)} Cliquez sur chaque point pour le régler — chacun s'ouvre dans un nouvel onglet. Revenez sur cet onglet une fois réglé : la liste se met à jour toute seule.</p>
      <div id="api-liste" style="display:flex;flex-direction:column;gap:7px;max-height:50vh;overflow-y:auto;">
        ${manquants.map(ligne).join('')}
      </div>
      <div style="display:flex;justify-content:flex-end;margin-top:16px;">
        <button class="btn btn-outline btn-sm" id="api-fermer" style="color:#0D2B4E !important;border-color:#94A3B8 !important;">Fermer</button>
      </div>
    </div>`;
  document.body.appendChild(overlay);
  const fermer = () => { overlay.remove(); window.removeEventListener('focus', rafraichir); };
  overlay.querySelector('#api-fermer').onclick = fermer;
  overlay.addEventListener('click', ev => { if (ev.target === overlay) fermer(); });

  /* Rafraîchit la liste quand on revient sur cet onglet (après avoir réglé un champ dans le
     nouvel onglet ouvert par un lien ci-dessus) — même calcul exact que le blocage serveur
     (server/index.js, evaluerProfilPourAffiliation), pour ne jamais afficher un état différent
     de celui qui compte vraiment. Un point réglé passe en vert et n'est plus cliquable ; une
     fois tout réglé, le bouton "Fermer" invite à relancer l'action. */
  const rafraichir = async () => {
    if (!document.body.contains(overlay)) { window.removeEventListener('focus', rafraichir); return; }
    let r; try { r = await api('GET', '/moi/completude-affiliation'); } catch (err) { return; }
    const restants = new Set((r.manquants || []).map(m => m.cle));
    const titre = document.getElementById('api-titre'); if (titre) titre.textContent = `📝 Profil incomplet (${r.pct ?? 0} %)`;
    manquants.forEach(m => {
      const row = document.getElementById(`api-row-${m.cle}`); if (!row) return;
      if (!restants.has(m.cle)) {
        row.style.cssText = 'display:flex;align-items:center;gap:8px;padding:9px 12px;border:1px solid #16a34a;background:#f0fdf4;border-radius:8px;text-decoration:none;color:#16a34a;font-size:13px;pointer-events:none;';
        row.innerHTML = `✅ ${escH(m.label)}`;
      }
    });
    if (!restants.size) {
      const btnFermer = overlay.querySelector('button.btn-outline');
      if (btnFermer) { btnFermer.textContent = 'Fermer — vous pouvez relancer l\'action'; btnFermer.className = 'btn btn-sm'; }
    }
  };
  window.addEventListener('focus', rafraichir);
}
window.afficherModalProfilIncomplet = afficherModalProfilIncomplet;

/* ── Bouton "Demander une affiliation" — cartouches Annuaire (initiatives). Sens inverse du
   module Affiliation existant (dashboard-initiative.html) : ici c'est le compte qui sollicite
   l'initiative pour être identifié comme membre, pas l'initiative qui invite. Même comportement
   que demanderAdhesion() ci-dessus : le bouton passe en "Demande envoyée" après l'envoi. */
async function demanderAffiliation(initiativeId, btn){
  if (typeof CURRENT_USER === 'undefined' || !CURRENT_USER) { window.location.href = 'login.html'; return; }
  if (btn) { btn.disabled = true; btn.textContent = '…'; }
  try {
    await api('POST', `/initiatives/${initiativeId}/demande-affiliation`);
    if (btn) { btn.textContent = '⏳ Demande envoyée'; btn.style.opacity = '.8'; }
    if (typeof showToast === 'function') showToast("✅ Demande d'affiliation envoyée !");
  } catch (e) {
    if (btn) { btn.disabled = false; btn.textContent = "🔗 Affiliation"; }
    if (e.status === 403 && e.data && e.data.manquants) { afficherModalProfilIncomplet(e); return; }
    alert(e.message || "Erreur lors de l'envoi de la demande.");
  }
}
window.demanderAffiliation = demanderAffiliation;

/* Affiliation d'un utilisateur PAR une Initiative (2026-09-19, sens inverse de demanderAffiliation
   ci-dessus) : depuis une carte "Utilisateur" de l'annuaire, un compte Initiative invite ce
   compte à rejoindre officiellement son organisation. Réutilise la même mécanique que le module
   Affiliation de dashboard-initiative.html (poste + message), simplifiée pour un seul compte
   ciblé — POST /api/annuaire/inviter-affiliation/:userId résout l'initiative de l'appelant
   côté serveur, le front n'a pas besoin de connaître son propre id d'initiative. */
function ouvrirAffiliationUtilisateur(userId, btn) {
  const nom = btn?.dataset?.affilierNom || 'ce compte';
  document.getElementById('aff-user-modal-overlay')?.remove();
  const overlay = document.createElement('div');
  overlay.id = 'aff-user-modal-overlay';
  overlay.style.cssText = 'position:fixed;inset:0;background:rgba(13,43,78,.55);z-index:2000;display:flex;align-items:center;justify-content:center;padding:20px;';
  overlay.innerHTML = `
    <div class="card" style="width:100%;max-width:420px;background:#fff;color:#0D2B4E;border-radius:12px;padding:20px;">
      <h3 style="margin:0 0 6px;color:#0D2B4E;">🔗 Affilier ${nom}</h3>
      <p style="color:var(--muted);font-size:12.5px;margin:0 0 14px;">Invitez ce compte à rejoindre officiellement votre initiative en tant que membre affilié.</p>
      <label style="font-size:12.5px;font-weight:700;color:var(--muted);display:block;margin-bottom:4px;">Poste / fonction (optionnel)</label>
      <select id="aff-user-poste" onchange="document.getElementById('aff-user-poste-autre').style.display=this.value==='__autre'?'':'none';" style="width:100%;box-sizing:border-box;padding:9px;border:1px solid var(--border);border-radius:8px;font-size:13.5px;margin-bottom:10px;">
        <option value="">— Choisir —</option>
        <option>Président</option><option>Vice-président</option><option>Directeur</option>
        <option>Responsable communication</option><option>Responsable financier</option>
        <option>Coordinateur</option><option>Chef de projet</option><option>Consultant</option>
        <option>Développeur</option><option>Membre</option><option>Bénévole</option>
        <option>Partenaire</option><option>Ambassadeur</option><option value="__autre">Autre (préciser)…</option>
      </select>
      <input type="text" id="aff-user-poste-autre" placeholder="Préciser le poste…" style="display:none;width:100%;box-sizing:border-box;padding:9px;border:1px solid var(--border);border-radius:8px;font-size:13.5px;margin-bottom:10px;">
      <label style="font-size:12.5px;font-weight:700;color:var(--muted);display:block;margin-bottom:4px;">Message (optionnel)</label>
      <textarea id="aff-user-message" rows="3" style="width:100%;box-sizing:border-box;padding:9px;border:1px solid var(--border);border-radius:8px;font-size:13.5px;resize:vertical;"></textarea>
      <div id="aff-user-error" style="display:none;color:#EF4444;font-size:12.5px;margin-top:8px;"></div>
      <div style="display:flex;gap:10px;justify-content:flex-end;margin-top:16px;">
        <button class="btn btn-outline btn-sm" style="color:#0D2B4E !important;border-color:#94A3B8 !important;" onclick="document.getElementById('aff-user-modal-overlay').remove()">Annuler</button>
        <button class="btn btn-orange btn-sm" id="aff-user-send" onclick="envoyerAffiliationUtilisateur(${userId})">Envoyer l'invitation</button>
      </div>
    </div>`;
  document.body.appendChild(overlay);
  overlay.addEventListener('click', e => { if (e.target === overlay) overlay.remove(); });
}
window.ouvrirAffiliationUtilisateur = ouvrirAffiliationUtilisateur;

async function envoyerAffiliationUtilisateur(userId) {
  const errEl = document.getElementById('aff-user-error');
  const sendBtn = document.getElementById('aff-user-send');
  errEl.style.display = 'none';
  const posteSel = document.getElementById('aff-user-poste').value;
  const fonction = posteSel === '__autre' ? document.getElementById('aff-user-poste-autre').value.trim() : posteSel;
  const message = document.getElementById('aff-user-message').value.trim();
  sendBtn.disabled = true; sendBtn.textContent = '…';
  try {
    await api('POST', `/annuaire/inviter-affiliation/${userId}`, { fonction: fonction || null, message: message || null });
    document.getElementById('aff-user-modal-overlay')?.remove();
    if (typeof showToast === 'function') showToast('✅ Invitation envoyée !');
  } catch (e) {
    sendBtn.disabled = false; sendBtn.textContent = "Envoyer l'invitation";
    if (e.status === 403 && e.data && e.data.manquants) { document.getElementById('aff-user-modal-overlay')?.remove(); afficherModalProfilIncomplet(e); return; }
    errEl.textContent = e.message || "Erreur lors de l'envoi de l'invitation.";
    errEl.style.display = 'block';
  }
}
window.envoyerAffiliationUtilisateur = envoyerAffiliationUtilisateur;

function populateSelect(id, values){
  const sel = document.getElementById(id);
  if(!sel) return;
  values.forEach(v=>{
    const opt = document.createElement("option");
    opt.value = v; opt.textContent = v;
    sel.appendChild(opt);
  });
}

/* Cartouche membre de l'annuaire : au niveau du fichier (2026-10-08) pour être appelée aussi depuis l'accueil (« Des profils qui inspirent »),
   exactement comme renderInitiativeCard() — jamais une copie qui pourrait diverger. Le compte courant vient d'initAnnuaire() quand on est sur
   la page Annuaire, de CURRENT_USER ailleurs. */
let ANN_COMPTE_COURANT = null;
function annCompteCourant() { return ANN_COMPTE_COURANT || ((typeof CURRENT_USER !== 'undefined' && CURRENT_USER) ? CURRENT_USER : null); }
function annCardCoverHtml(id, name, bannerUrl, photoUrl, badgeHtml, isOwn) {
  const bg = bannerUrl
    ? `background-image:url('${bannerUrl}');background-size:cover;background-position:center;`
    : `background:linear-gradient(135deg,#0D2B4E,#1B3A6B 55%,#F26422);`;
  return `
    <div class="ann-card-banner" style="${bg}">
      ${badgeHtml}
      ${isOwn ? `<button type="button" class="ann-card-cover-edit" onclick="event.stopPropagation(); annuaireEditCover(${id})">📷 Modifier la couverture</button>` : ''}
    </div>
    <div class="ann-card-avatar-wrap">${photoAvatar(name, 88, 'user', photoUrl)}</div>`;
}

function renderPersonCard(u) {
  const loc = [u.ville, u.pays].filter(Boolean).map(casseLieu).join(', ') || '—';
  const profilHref = `profil.html?id=${encodeURIComponent(u.id)}`;
  const nom = [u.prenom, u.nom].filter(Boolean).join(' ') || u.nom;
  const ME = annCompteCourant();
  const isOwn = !!(ME && Number(ME.id) === Number(u.id));
  // Nationalité/origine : renseignees via le module Confidentialite du profil (users.*) —
  // toujours affichees ensemble avec le lieu (meme convention que les cartes initiative) :
  // nationalite avec repli "-", origine seulement si l'information existe reellement.
  const nats  = [u.nationalite1, u.nationalite2].filter(Boolean).join(' • ') || '—';
  const origs = daOrigineDeclaree(u);
  // Domaine d'activité unifié (2026-09-04) : un compte individuel n'affichait aucun domaine
  // jusqu'ici (badge "UTILISATEUR" générique) — remplacé par son domaine s'il l'a renseigné
  // via Paramètres du compte, garde défensive comme pour renderInitiativeCard.
  const domUser = (typeof domaineActiviteInfo === 'function') ? domaineActiviteInfo(u.domaine_principal) : null;
  const badgeUser = domUser
    ? `<span class="ann-cat-badge" style="background:#1B3A6B;">${(`${domUser.icone} ${domUser.label}`).toUpperCase()}</span>`
    : `<span class="ann-cat-badge" style="background:#1B3A6B;">UTILISATEUR</span>`;
  const sousDomainesUser = [u.sous_domaine_1, u.sous_domaine_2].filter(Boolean).join(' • ');
  const domaineLigneUser = domUser ? `${domUser.icone} ${domUser.label}` : '';
  const sousDomaineLigneUser = sousDomainesUser ? `<strong>Sous domaine :</strong> ${sousDomainesUser}` : '';
  return `
  <div class="ann-card ann-card-profile" onclick="window.location.href='${profilHref}'" style="cursor:pointer;">
    ${annCardCoverHtml(u.id, nom, u.banner_url, u.photo_url, badgeUser, isOwn)}
    <div class="ann-card-body ann-card-body-profile">
      <div class="ann-card-title">${nom}</div>
      ${annAvisBadgeHtml(u)}
      <div class="ann-card-meta-row" style="justify-content:center;"><span class="ann-card-loc">📍 ${loc}</span></div>
      ${origs ? `<div class="ann-card-origs">${daDrapeauListe(origs) || '🌍'} <strong>Origines :</strong> ${origs}</div>` : ''}
      <div class="ann-card-nats">🏛 <strong>Nationalités :</strong> ${nats}</div>
      ${u.email ? `<div class="ann-card-origs" style="color:#0D2B4E;font-weight:700;">✉️ ${u.email}</div>` : ''}
      ${domaineLigneUser ? `<div class="ann-card-origs">🎯 <strong>Domaine d'activité :</strong> ${domaineLigneUser}</div>` : ''}
      ${sousDomaineLigneUser ? `<div class="ann-card-origs">${sousDomaineLigneUser}</div>` : ''}
      ${u.titre_pro ? `<div class="ann-card-origs"><strong>${stripRichTags(u.titre_pro)}</strong></div>` : ''}
      ${u.bio ? `<div class="ann-card-desc">${stripRichTags(u.bio)}</div>` : ''}
      <div class="ann-card-foot" onclick="event.stopPropagation()">
        <a href="${profilHref}" class="ann-card-btn ann-card-btn-primary" onclick="event.stopPropagation()">👁 Voir le profil</a>
        <a href="${profilHref}#avis" class="ann-card-btn" onclick="event.stopPropagation()">⭐ Avis</a>
        <button type="button" class="ann-card-btn" title="Envoyer ce profil à quelqu'un : le lien s'ouvre sans compte" onclick="event.stopPropagation(); openShareUrlModal(location.origin + '/' + '${profilHref}', ${JSON.stringify(nom || '').replace(/"/g,'&quot;')})">↗ Partager</button>
        ${!isOwn ? `<span data-relation-user="${u.id}" data-relation-nom="${escAttrContact(nom)}" data-relation-classe="ann-card-btn"></span>` : ''}
        ${!isOwn && typeof CURRENT_USER !== 'undefined' && CURRENT_USER && CURRENT_USER.role === 'initiative' ? `<span data-affiliation-user="${u.id}" data-affiliation-nom="${nom.replace(/"/g,'&quot;')}" data-affiliation-classe="ann-card-btn ann-card-btn-affilier"></span>` : ''}
        ${relanceProfilBoutonHtml(u.id, isOwn, relanceProfilIncomplet(u, 'utilisateur'))}
        ${adminAnnuaireBoutonsHtml(u.id, isOwn)}
      </div>
    </div>
  </div>`;
}
window.annRenderPersonCard = renderPersonCard;

async function initAnnuaire(){
  const list = document.getElementById("init-list");
  if(!list) return;

  const ME = await fetchCurrentUser();
  ANN_COMPTE_COURANT = ME;

  let ALL = [];
  try {
    const r = await api("GET", "/initiatives");
    ALL = r.initiatives;
  } catch (e) {
    list.innerHTML = `<div class="empty">Impossible de contacter le serveur Diaspo'Actif.</div>`;
    return;
  }

  /* État des filtres */
  const state = { typeOrg: "", domaineActivite: "", paysRes: "", paysOrig: "", ville: "", nom: "", prenom: "", motCle: "", forme: "", taille: "", familleFin: "", typeFin: "" };
  let USERS_CACHE = null;

  /* Normalisation */
  const norm = s => (s||"").toLowerCase().trim().normalize("NFD").replace(/[̀-ͯ]/g,"");

  /* Le sélecteur de pays d'origine se rabat parfois en anglais (voir server/index.js,
     ANNUAIRE_ALIAS_PAYS_EN_FR) quand l'API de traduction externe échoue. Ce petit alias,
     miroir de celui du serveur, évite qu'une recherche déclenchée depuis CETTE branche
     (type "Utilisateurs" sans mot-clé, qui ne repasse pas par le serveur) échoue
     silencieusement pour la même raison que le bug d'origine. */
  const ALIAS_PAYS_EN_FR = {
    'ivory coast': "cote d'ivoire", 'cote d ivoire': "cote d'ivoire",
    'democratic republic of the congo': 'congo', 'republic of the congo': 'congo',
    'guinea': 'guinee', 'guinea-bissau': 'guinee-bissau', 'equatorial guinea': 'guinee equatoriale',
    'morocco': 'maroc', 'cameroon': 'cameroun', 'chad': 'tchad', 'benin': 'benin',
    'algeria': 'algerie', 'tunisia': 'tunisie', 'egypt': 'egypte', 'south africa': 'afrique du sud',
  };
  const normOrigine = s => { const n = norm(s); return ALIAS_PAYS_EN_FR[n] || n; };

  function renderOrganismeCard(o) {
    const loc = [o.ville, o.pays].filter(Boolean).map(casseLieu).join(', ') || '—';
    const profilHref = `profil.html?id=${encodeURIComponent(o.id)}`;
    const badge = o.role === 'administrateur' ? "DIASPO'ACTIF" : (o.role === 'institutionnel' || o.role === 'officiel') ? 'INSTITUTION' : 'COLLECTIVITÉ';
    const isOwn = !!(ME && Number(ME.id) === Number(o.id));
    const abonnementType = o.role === 'collectivite' ? 'collectivite' : 'user';
    const abonnerBtn = (!isOwn && typeof CURRENT_USER !== 'undefined' && CURRENT_USER)
      ? `<button type="button" class="ann-card-btn" data-abonne="0" onclick="event.stopPropagation(); daToggleSuivre('${abonnementType}', ${o.id}, this)">🔔 S'abonner</button>` : '';
    // Le nom de l'organisme/institution prime sur le nom personnel du gestionnaire du compte,
    // qui n'apparait qu'en information secondaire discrete (cf. renderVisitorProfile, meme regle).
    const nomAffiche = o.nom_institution || o.nom;
    const responsableNom = [o.prenom_responsable_etatique, o.nom_responsable_etatique].filter(Boolean).join(' ');
    return `
    <div class="ann-card ann-card-profile" onclick="window.location.href='${profilHref}'" style="cursor:pointer;">
      ${annCardCoverHtml(o.id, nomAffiche, o.banner_url, o.photo_url, `<span class="ann-cat-badge" style="background:#0D2B4E;">${badge}</span>`, isOwn)}
      <div class="ann-card-body ann-card-body-profile">
        <div class="ann-card-title">${nomAffiche}</div>
        ${annAvisBadgeHtml(o)}
        <div class="ann-card-meta-row" style="justify-content:center;"><span class="ann-card-loc">📍 ${loc}</span></div>
        ${daOrigineDeclaree(o) ? `<div class="ann-card-origs">${daDrapeauListe(daOrigineDeclaree(o)) || '🌍'} <strong>Origine :</strong> ${daOrigineDeclaree(o)}</div>` : ''}
        ${o.email ? `<div class="ann-card-origs" style="color:#0D2B4E;font-weight:700;">✉️ ${o.email}</div>` : ''}
        ${responsableNom ? `<div class="ann-card-responsable">👤 Responsable : ${responsableNom}${o.fonction_responsable_etatique ? ` — ${o.fonction_responsable_etatique}` : ''}</div>` : ''}
        ${o.bio ? `<div class="ann-card-desc">${stripRichTags(o.bio)}</div>` : ''}
        <div class="ann-card-foot" onclick="event.stopPropagation()">
          <a href="${profilHref}" class="ann-card-btn ann-card-btn-primary" onclick="event.stopPropagation()">👁 Voir le profil</a>
          <a href="${profilHref}#avis" class="ann-card-btn" onclick="event.stopPropagation()">⭐ Avis</a>
          <button type="button" class="ann-card-btn" title="Envoyer ce profil à quelqu'un : le lien s'ouvre sans compte" onclick="event.stopPropagation(); openShareUrlModal(location.origin + '/' + '${profilHref}', ${JSON.stringify(nomAffiche || '').replace(/"/g,'&quot;')})">↗ Partager</button>
          ${abonnerBtn}
          ${!isOwn ? `<span data-relation-user="${o.id}" data-relation-nom="${escAttrContact(nomAffiche)}" data-relation-classe="ann-card-btn"></span>` : ''}
          ${relanceProfilBoutonHtml(o.id, isOwn, relanceProfilIncomplet(o, 'organisme'))}
          ${adminAnnuaireBoutonsHtml(o.id, isOwn)}
        </div>
      </div>
    </div>`;
  }

  /* ── Rendu des chips filtres actifs ── */
  function renderChips() {
    const bar = document.getElementById("active-filters-bar");
    if (!bar) return;
    const labels = {
      typeOrg:  "Type",
      domaineActivite: "Domaine",
      paysRes:  "Résidence",
      paysOrig: "Origine",
      ville:    "Ville",
      nom:      "Nom",
      prenom:   "Prénom",
      motCle:   "Mot-clé",
      forme:    "Forme juridique",
      taille:   "Taille",
      familleFin: "Famille financière",
      typeFin:  "Organisme financier",
    };
    // Le domaine est stocké sous sa clé technique (ex. "medecine_sante") — affiche le libellé
    // lisible sur la chip plutôt que la clé brute, quand la taxonomie est chargée.
    const displayValue = (k, v) => k === "domaineActivite" && typeof domaineActiviteInfo === "function"
      ? (domaineActiviteInfo(v)?.label || v) : v;
    const active = Object.entries(state).filter(([,v]) => v);
    bar.style.display = active.length ? "flex" : "none";
    bar.innerHTML = active.length
      ? active.map(([k, v]) =>
          `<span class="ann-chip">${labels[k]} : ${displayValue(k, v)}
            <button class="ann-chip-remove" onclick="annRemoveFilter('${k}')" title="Retirer ce filtre">✕</button>
          </span>`
        ).join("") +
        `<span style="font-size:12px;color:var(--muted);margin-left:4px;">${filtered_count} résultat${filtered_count!==1?"s":""}</span>`
      : "";
  }

  let filtered_count = ALL.length;

  /* ── Pagination (2026-11-05, demande explicite) : 12 comptes par page (10 jusqu'au 2026-11-09) ; sans recherche comme avec. Les publications à la une sont SOUS la liste.
     Retour à la page 1 dès que la recherche ou un filtre change (signature de l'état) ; changer de page ne rappelle pas le serveur. ── */
  /* 12 comptes par page depuis le 2026-11-09 (demande explicite : « deux comptes supplémentaires pour avoir des pages remplies, pas à moitié ») : 12 = 3 rangées pleines de 4 (grand écran), 4 de 3 (portable) ou 6 de 2 — plus de dernière rangée à moitié vide qu'avec 10. */
  const ANN_PAR_PAGE = 12;
  let annPage = 1, annSignature = "", annRepeindre = () => {};
  function annPageCourante(total) {
    const sig = JSON.stringify(state);
    if (sig !== annSignature) { annSignature = sig; annPage = 1; }
    const pages = Math.max(1, Math.ceil(total / ANN_PAR_PAGE));
    if (annPage > pages) annPage = pages;
    return annPage;
  }
  function annPeindrePager(total) {
    const nav = document.getElementById("ann-pager"); if (!nav) return;
    const pages = Math.ceil(total / ANN_PAR_PAGE);
    if (pages <= 1) { nav.hidden = true; nav.innerHTML = ""; return; }
    const num = new Set([1, pages, annPage - 1, annPage, annPage + 1]);
    if (annPage <= 3) { for (let i = 2; i <= Math.min(5, pages); i++) num.add(i); }
    if (annPage >= pages - 2) { for (let i = Math.max(1, pages - 4); i < pages; i++) num.add(i); }
    const liste = [...num].filter(n => n >= 1 && n <= pages).sort((a, b) => a - b);
    let html = `<button type="button" class="ann-pg" data-pg="${annPage - 1}" ${annPage === 1 ? "disabled" : ""} aria-label="Page précédente">‹ Précédent</button>`;
    let prec = 0;
    liste.forEach(n => {
      if (prec && n - prec > 1) html += `<span class="ann-pg-gap" aria-hidden="true">…</span>`;
      html += `<button type="button" class="ann-pg${n === annPage ? " on" : ""}" data-pg="${n}" ${n === annPage ? 'aria-current="page"' : ""} aria-label="Page ${n}">${n}</button>`;
      prec = n;
    });
    html += `<button type="button" class="ann-pg" data-pg="${annPage + 1}" ${annPage === pages ? "disabled" : ""} aria-label="Page suivante">Suivant ›</button>`;
    html += `<div class="ann-pager-info">Page ${annPage} sur ${pages} · ${total} résultat${total > 1 ? "s" : ""}</div>`;
    nav.innerHTML = html; nav.hidden = false;
    nav.querySelectorAll("[data-pg]").forEach(b => b.onclick = () => {
      if (b.disabled) return;
      annPage = Number(b.dataset.pg);
      annRepeindre();
      const tete = document.querySelector(".ann-section-head");
      if (tete) window.scrollTo({ top: tete.getBoundingClientRect().top + window.scrollY - 90, behavior: "smooth" });
    });
  }

  /* ── Recherche par mots-clés (serveur, pertinence + tolérance fautes/synonymes) ── */
  /* Collectivités « bientôt intégrées » (2026-11-04, demande explicite) : tant qu'elles ne sont pas recensées, chercher une collectivité affiche ce message (même style que la
     maintenance des boutiques) à la place d'une liste trompeuse. Retour arrière : retirer l'appel au début de applyRechercheMotCle(). */
  function afficherCollectivitesBientot() {
    const dis = "font-family:'Bodoni Moda',Didot,Georgia,serif;font-weight:500";
    const bouton = (id, txt) => `<button type="button" id="${id}" style="padding:11px 20px;margin:4px;border-radius:999px;border:1px solid rgba(227,192,110,.5);background:rgba(255,255,255,.04);color:#F3DC9B;font:700 14px 'Manrope',system-ui,sans-serif;cursor:pointer">${txt}</button>`;
    list.innerHTML = `<div style="grid-column:1/-1;text-align:center;padding:44px 18px 52px;border-radius:16px;background:radial-gradient(ellipse 80% 50% at 50% 30%,rgba(63,123,255,.16),transparent 70%),linear-gradient(180deg,#0B1226,#060A14)">
      <div style="width:76px;height:76px;margin:0 auto 22px;border-radius:50%;display:grid;place-items:center;border:1px solid rgba(227,192,110,.28);background:radial-gradient(circle at 50% 35%,rgba(227,192,110,.18),rgba(227,192,110,.03) 70%)" aria-hidden="true"><svg viewBox="0 0 24 24" width="36" height="36" fill="none" stroke="#E3C06E" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M3 21h18M5 21V10m14 11V10M9 21V10m6 11V10M2 10l10-6 10 6z"/></svg></div>
      <div style="margin:0 0 14px;font-size:11.5px;font-weight:700;letter-spacing:.24em;text-transform:uppercase;color:#E3C06E">Collectivités Diaspo&#39;Actif</div>
      <h2 style="margin:0 auto;max-width:640px;${dis};font-size:clamp(26px,4.4vw,38px);line-height:1.14;color:#F4F6FC">Les collectivités seront bientôt <em style="font-style:italic;color:#E3C06E">intégrées</em></h2>
      <div style="width:100px;height:1px;margin:26px auto;background:linear-gradient(90deg,transparent,#E3C06E,transparent)"></div>
      <div style="${dis};font-size:clamp(20px,3vw,26px);color:#E3C06E;margin:0 0 6px">Merci de votre patience !</div>
      <p style="margin:0 auto;max-width:520px;font-size:15.5px;line-height:1.6;color:#A9B4CC">Pour le moment, nous recensons les <b style="color:#E8ECF6">initiatives</b> et les <b style="color:#E8ECF6">utilisateurs</b>.</p>
      <p style="margin:28px auto 0;max-width:560px;padding:16px 20px;border:1px solid rgba(227,192,110,.28);border-radius:14px;background:rgba(255,255,255,.04);font-size:15.5px;line-height:1.6;color:#E8ECF6">Merci aux initiatives et aux membres qui rejoignent Diaspo&#39;Actif : grâce à vous, l&#39;annuaire de <b style="color:#E3C06E">l&#39;Afrique et de la diaspora</b> grandit chaque jour.</p>
      <div style="margin-top:26px">${bouton("coll-bientot-init", "🌱 Voir les initiatives")}${bouton("coll-bientot-util", "👥 Voir les utilisateurs")}</div>
    </div>`;
    const choisir = (type) => { state.typeOrg = type; if (typeEl) typeEl.value = type; syncQuickButtons(); apply(); };
    document.getElementById("coll-bientot-init").onclick = () => choisir("Initiative");
    document.getElementById("coll-bientot-util").onclick = () => choisir("Utilisateurs");
    const compte = document.getElementById("result-count"); if (compte) compte.textContent = "0";
    annPeindrePager(0);
  }
  async function applyRechercheMotCle() {
    if (/^Collectivité/.test(state.typeOrg || "")) { afficherCollectivitesBientot(); return; }
    const params = new URLSearchParams({ q: state.motCle || "" });
    if (state.typeOrg) params.set("type", state.typeOrg);
    if (state.domaineActivite) params.set("domaine_activite", state.domaineActivite);
    if (state.forme) params.set("forme", state.forme);
    if (state.taille) params.set("taille", state.taille);
    if (state.familleFin) params.set("famille_fin", state.familleFin);
    if (state.typeFin) params.set("type_fin", state.typeFin);
    if (state.ville) params.set("ville", state.ville);
    /* Nom / prénom (2026-11-05, signalé : « une recherche qui n'a pas abouti ni par nom ni par prénom ») :
       ces deux champs n'étaient lus que par la branche locale « Utilisateurs sans mot-clé » ; dans tous
       les autres cas (type « Tous les types » par défaut), la requête serveur partait sans eux et la
       liste complète revenait, non filtrée. */
    if (state.nom) params.set("nom", state.nom);
    if (state.prenom) params.set("prenom", state.prenom);
    if (state.paysRes) params.set("pays", state.paysRes);
    /* state.paysOrig n'était jamais transmis : choisir un pays d'origine ne changeait
       strictement rien à la requête envoyée, et la vue par défaut (tout, non filtré)
       s'affichait quel que soit le choix. */
    if (state.paysOrig) params.set("origine", state.paysOrig);
    /* Nom / Prénom : jamais transmis jusqu'ici — taper un nom avec « Tous les types » ne filtrait rien. */
    if (state.nom) params.set("nom", state.nom);
    if (state.prenom) params.set("prenom", state.prenom);
    let r;
    try { r = await api("GET", "/annuaire/recherche?" + params); }
    catch (e) {
      /* 2026-09-19 : panne réelle en production sur cette route (bug côté serveur en cours de
         correction par ailleurs). "Erreur de recherche." laissait croire à un problème de
         saisie côté visiteur plutôt qu'à une panne temporaire du site — remplacé par un vrai
         message de maintenance, purement côté affichage (aucune dépendance au correctif
         serveur : redisparaît de lui-même dès que l'appel réussit à nouveau). */
      list.innerHTML = `<div class="empty" style="grid-column:1/-1;padding:40px;text-align:center;color:var(--muted);">
          <div style="font-size:2rem;margin-bottom:12px;">🔧</div>
          <p style="font-weight:700;margin-bottom:6px;">Annuaire temporairement en maintenance</p>
          <p style="font-size:.88rem;">Nous corrigeons un problème technique. Réessayez dans quelques instants.</p>
        </div>`;
      const resultCountElErr = document.getElementById("result-count");
      if (resultCountElErr) resultCountElErr.textContent = "0";
      annPeindrePager(0);
      return;
    }
    annRepeindre = () => peindreResultats(r);
    peindreResultats(r);
  }
  /* Rendu d'une page de résultats serveur (2026-11-05, demande explicite : 10 comptes par page). Sans nouvel appel réseau quand on change de page. */
  function peindreResultats(r) {
    const entites = [
      ...(r.initiatives || []).map(it => ({ rang: it._rang ?? 0, html: renderInitiativeCard(it), init: it })),
      ...(r.utilisateurs || []).map(u => ({ rang: u._rang ?? 0, html: renderPersonCard(u) })),
      ...(r.organismes || []).map(o => ({ rang: o._rang ?? 0, html: renderOrganismeCard(o) })),
    ].sort((a, b) => a.rang - b.rang);
    filtered_count = r.total || 0;
    const resultCountEl = document.getElementById("result-count");
    if (resultCountEl) resultCountEl.textContent = filtered_count;
    const page = annPageCourante(entites.length);
    const visibles = entites.slice((page - 1) * ANN_PAR_PAGE, page * ANN_PAR_PAGE);
    list.innerHTML = visibles.length ? visibles.map(e => e.html).join("") : `<div class="empty" style="grid-column:1/-1;padding:40px;text-align:center;color:var(--muted);">
        <div style="font-size:2rem;margin-bottom:12px;">🔍</div>
        <p style="font-weight:700;margin-bottom:6px;">Aucun résultat pour « ${state.motCle} »</p>
        <p style="font-size:.88rem;">Essayez un autre mot-clé ou <button onclick="annResetFilters()" style="background:none;border:none;color:var(--orange);cursor:pointer;font-weight:700;text-decoration:underline;">réinitialisez la recherche</button>.</p>
      </div>`;
    annPeindrePager(entites.length);
    renderChips();
    if (typeof initBoutonsRelation === 'function') initBoutonsRelation(list);
    if (typeof initBoutonsAffiliation === 'function') initBoutonsAffiliation(list);
    /* Don récurrent "vedette" affiché sur chaque cartouche d'initiative (2026-09-28, demande
       explicite : "doit apparaître partout... également dans l'annuaire... sur la cartouche de
       l'annuaire") — un seul par organisateur (cagnottes.est_vedette), n'affiche rien si absent
       (voir assets/don-banner.js). renderLot() en UNE requête groupée pour toute la page — un
       render() par carte en boucle a réellement saturé le rate-limit (429) dès 30-50 résultats. */
    if (window.DonBanner) {
      const mapping = {};
      visibles.forEach(e => { const it = e.init; if (it && it.owner_user_id) mapping[it.owner_user_id] = document.getElementById('ann-donban-' + it.id); });
      DonBanner.renderLot(mapping);
    }
    /* Bouton « Soutenir » (2026-10-07) : masqué sur chaque carte, révélé seulement pour les
       comptes qui ont au moins un chemin de soutien — UNE requête groupée pour la page. */
    if (window.Soutenir) Soutenir.hydrate(list);
  }

  /* ── Appliquer les filtres ── */
  async function apply() {
    syncAffiner(); // champs spécialisés (forme, taille, organisme financier) : seulement quand ils ont un sens
    const prenomGroup = document.getElementById("f-prenom-group");
    if (prenomGroup) prenomGroup.style.display = state.typeOrg === "Utilisateurs" ? "" : "none";

    // Recherche serveur (mots-clés OU vue par défaut) — inclut Initiatives + Utilisateurs +
    // Collectivités/Diaspo'Actif dès l'arrivée sur la page, même sans recherche.
    /* Un nom ou un prénom saisi passe aussi par le serveur : la liste « Utilisateurs » mise en cache
       ne contient que les premiers comptes par ordre alphabétique, un membre plus loin y restait introuvable. */
    if (state.motCle || state.nom || state.prenom || state.typeOrg !== "Utilisateurs") { await applyRechercheMotCle(); return; }

    if (state.typeOrg === "Utilisateurs") {
      let enPanne = false;
      if (!USERS_CACHE) {
        try { const r = await api("GET", "/annuaire/utilisateurs"); USERS_CACHE = r.users || []; }
        /* 2026-09-19 : panne réelle en production sur cette route. Avant, l'erreur était
           totalement silencieuse (USERS_CACHE=[] sans distinction) — la liste retombait sur
           le message "Aucun utilisateur trouvé", laissant croire à une recherche infructueuse
           plutôt qu'à une panne du site ("l'annuaire est vide", signalé). Le drapeau enPanne
           permet d'afficher le bon message ci-dessous sans jamais mettre en cache un tableau
           vide comme s'il s'agissait d'un résultat légitime. */
        catch(e) { USERS_CACHE = null; enPanne = true; }
      }
      if (enPanne) {
        list.innerHTML = `<div class="empty" style="grid-column:1/-1;padding:40px;text-align:center;color:var(--muted);">
            <div style="font-size:2rem;margin-bottom:12px;">🔧</div>
            <p style="font-weight:700;margin-bottom:6px;">Annuaire temporairement en maintenance</p>
            <p style="font-size:.88rem;">Nous corrigeons un problème technique. Réessayez dans quelques instants.</p>
          </div>`;
        const resultCountElErr2 = document.getElementById("result-count");
        if (resultCountElErr2) resultCountElErr2.textContent = "0";
        return;
      }
      const filtered = USERS_CACHE.filter(u => {
        if (state.nom && !norm(u.nom||"").includes(norm(state.nom))) return false;
        if (state.prenom && !norm(u.prenom||"").includes(norm(state.prenom))) return false;
        if (state.ville && !norm(u.ville||"").includes(norm(state.ville))) return false;
        if (state.domaineActivite && u.domaine_principal !== state.domaineActivite) return false;
        /* Cette branche (type "Utilisateurs" sans mot-clé) court-circuite la recherche
           serveur qui gère normalement le filtre d'origine — sans ce test, choisir un
           pays d'origine ici n'avait strictement aucun effet, comme pour toutes les
           autres entrées de l'annuaire avant ce correctif. */
        if (state.paysOrig) {
          const cible = normOrigine(state.paysOrig);
          const champs = [u.origine1, u.origine2, u.nationalite1, u.nationalite2];
          if (!champs.some(v => v && normOrigine(v).includes(cible))) return false;
        }
        return true;
      });
      filtered_count = filtered.length;
      const resultCountEl2 = document.getElementById("result-count");
      if (resultCountEl2) resultCountEl2.textContent = filtered.length;
      const peindreUtilisateurs = () => {
        const page = annPageCourante(filtered.length);
        const visibles = filtered.slice((page - 1) * ANN_PAR_PAGE, page * ANN_PAR_PAGE);
        list.innerHTML = visibles.length
          ? visibles.map(renderPersonCard).join("")
          : `<div class="empty" style="grid-column:1/-1;padding:40px;text-align:center;color:var(--muted);">
            <div style="font-size:2rem;margin-bottom:12px;">🔍</div>
            <p style="font-weight:700;margin-bottom:6px;">Aucun utilisateur trouvé</p>
            <p style="font-size:.88rem;">Essayez avec d'autres filtres ou <button onclick="annResetFilters()" style="background:none;border:none;color:var(--orange);cursor:pointer;font-weight:700;text-decoration:underline;">réinitialisez la recherche</button>.</p>
          </div>`;
        annPeindrePager(filtered.length);
        renderChips();
        if (typeof initBoutonsRelation === 'function') initBoutonsRelation(list);
        if (typeof initBoutonsAffiliation === 'function') initBoutonsAffiliation(list);
      };
      annRepeindre = peindreUtilisateurs;
      peindreUtilisateurs();
      return;
    }

    /* Toute autre combinaison de filtres (Initiatives, Collectivités, ou aucun type précis)
       passe systématiquement par applyRechercheMotCle() ci-dessus, qui interroge le serveur
       et lui seul applique désormais les filtres (dont l'origine). Un bloc de filtrage
       purement local existait ici auparavant ; il n'était JAMAIS atteint (la condition de
       tête de fonction intercepte tous les cas avant d'y arriver) et faisait donc croire,
       à la lecture, qu'un filtrage local existait alors qu'il n'avait aucun effet. */
  }

  /* ── Rafraîchit l'affichage courant sans réinitialiser les filtres (ex: après modif de couverture) ── */
  window.annuaireRefresh = apply;

  /* ── Exposer reset et removeFilter globalement ── */
  window.annResetFilters = function() {
    state.typeOrg = state.domaineActivite = state.paysRes = state.paysOrig = state.ville = state.nom = state.prenom = state.motCle = state.forme = state.taille = state.familleFin = state.typeFin = "";
    const typeEl = document.getElementById("f-type-org");
    if (typeEl) typeEl.value = "";
    const domaineEl = document.getElementById("f-domaine-activite");
    if (domaineEl) domaineEl.value = "";
    const villeEl = document.getElementById("f-ville-simple");
    if (villeEl) villeEl.value = "";
    const nomEl = document.getElementById("f-nom-simple");
    if (nomEl) nomEl.value = "";
    const prenomEl = document.getElementById("f-prenom-simple");
    if (prenomEl) prenomEl.value = "";
    const motCleEl = document.getElementById("f-motcle");
    if (motCleEl) motCleEl.value = "";
    const dd = document.getElementById("f-motcle-suggestions");
    if (dd) dd.style.display = "none";
    // Reset GeoAutocomplete (vider le champ input visible)
    ["f-pays-res","f-pays-orig"].forEach(id => {
      const wrap = document.getElementById(id);
      if (wrap) { const inp = wrap.querySelector("input"); if (inp) inp.value = ""; }
    });
    syncQuickButtons();
    apply();
  };

  window.annRemoveFilter = function(key) {
    state[key] = "";
    if (key === "typeOrg") { const el = document.getElementById("f-type-org"); if(el) el.value = ""; syncQuickButtons(); }
    if (key === "domaineActivite") { const el = document.getElementById("f-domaine-activite"); if(el) el.value = ""; }
    if (key === "ville")   { const el = document.getElementById("f-ville-simple"); if(el) el.value = ""; }
    if (key === "nom")     { const el = document.getElementById("f-nom-simple"); if(el) el.value = ""; }
    if (key === "prenom")  { const el = document.getElementById("f-prenom-simple"); if(el) el.value = ""; }
    if (key === "paysRes") {
      const wrap = document.getElementById("f-pays-res");
      if (wrap) { const inp = wrap.querySelector("input"); if(inp) inp.value = ""; }
    }
    if (key === "paysOrig") {
      const wrap = document.getElementById("f-pays-orig");
      if (wrap) { const inp = wrap.querySelector("input"); if(inp) inp.value = ""; }
    }
    apply();
  };

  /* ── Type d'organisme ── */
  const typeEl = document.getElementById("f-type-org");
  const btnQuickInit = document.getElementById("btn-quick-initiatives");
  const btnQuickColl = document.getElementById("btn-quick-collectivites");
  const btnQuickUtil = document.getElementById("btn-quick-utilisateurs");
  /* Reflète l'état courant sur les trois raccourcis, quel que soit le chemin qui a changé
     state.typeOrg (menu déroulant, raccourci lui-même, réinitialisation, retrait de chip). */
  function syncQuickButtons() {
    if (btnQuickInit) btnQuickInit.classList.toggle("active", state.typeOrg === "Initiative");
    if (btnQuickColl) btnQuickColl.classList.toggle("active", state.typeOrg === "Collectivité");
    if (btnQuickUtil) btnQuickUtil.classList.toggle("active", state.typeOrg === "Utilisateurs");
  }
  if (typeEl) typeEl.addEventListener("change", () => { state.typeOrg = typeEl.value; syncQuickButtons(); apply(); });

  /* ── Domaine d'activité (taxonomie unifiée, assets/domaines-activite.js) ── */
  const domaineActiviteEl = document.getElementById("f-domaine-activite");
  if (domaineActiviteEl && Array.isArray(window.DOMAINES_ACTIVITE)) {
    // Groupé par lettre initiale (<optgroup>) — fonction partagée (assets/domaines-activite.js)
    // avec inscription.html et parametres-compte.html, pour que les groupes ne divergent jamais.
    if (typeof domaineActiviteOptionsHTML === "function") {
      domaineActiviteEl.insertAdjacentHTML("beforeend", domaineActiviteOptionsHTML());
    } else {
      window.DOMAINES_ACTIVITE.forEach(([cle, icone, label]) => {
        const o = document.createElement("option");
        o.value = cle;
        o.textContent = `${icone} ${label}`;
        domaineActiviteEl.appendChild(o);
      });
    }
    domaineActiviteEl.addEventListener("change", () => { state.domaineActivite = domaineActiviteEl.value; apply(); });
  }
  /* ── Fiches « Forme juridique », « Taille de l'entreprise » et « Organisme financier » (2026-10-09, demande explicite) ──
     Panneau « Affiner » : les champs n'apparaissent que lorsqu'ils ont un sens (type Entreprise/Startup → forme + taille ;
     domaine financier → organisme financier). Listes : assets/structures-initiative.js. */
  function remplirTypeFin() {
    const t = document.getElementById("f-type-fin"), S = window.STRUCTURES_INITIATIVE;
    if (!t || !S) return;
    t.disabled = !state.familleFin;
    t.innerHTML = '<option value="">' + (state.familleFin ? "Tous les types" : "Choisissez d'abord une famille") + "</option>"
      + (state.familleFin && S.FIN[state.familleFin] ? S.FIN[state.familleFin].map(x => '<option value="' + x.replace(/"/g, "&quot;") + '">' + x + "</option>").join("") : "");
  }
  function syncAffiner() {
    const S = window.STRUCTURES_INITIATIVE;
    if (!S || !document.getElementById("ann-affiner")) return;
    const ent = S.estEntreprise(state.typeOrg), fin = S.estDomaineFinance(state.domaineActivite);
    if (!ent) { state.forme = ""; state.taille = ""; }
    if (!fin) { state.familleFin = ""; state.typeFin = ""; }
    if (!state.familleFin) state.typeFin = "";
    const aff = (id, on) => { const e = document.getElementById(id); if (e) e.style.display = on ? "" : "none"; };
    aff("ann-g-forme", ent); aff("ann-g-taille", ent); aff("ann-g-fam", fin); aff("ann-g-type-fin", fin);
    const aide = document.getElementById("ann-affiner-aide"); if (aide) aide.style.display = (ent || fin) ? "none" : "";
    const val = (id, v) => { const e = document.getElementById(id); if (e && e.value !== v) e.value = v; };
    val("f-forme", state.forme); val("f-taille", state.taille); val("f-fam-fin", state.familleFin);
    remplirTypeFin(); val("f-type-fin", state.typeFin);
  }
  {
    const S = window.STRUCTURES_INITIATIVE, pan = document.getElementById("ann-affiner"), btn = document.getElementById("btn-affiner");
    if (S && pan) {
      const o = (liste, vide) => '<option value="">' + vide + "</option>" + liste.map(x => '<option value="' + x.replace(/"/g, "&quot;") + '">' + x + "</option>").join("");
      pan.innerHTML =
        '<div class="ann-filter-group" id="ann-g-forme" style="display:none;"><label>⚖️ Forme juridique</label><select id="f-forme">' + o(S.FORMES.map(f => f[0]), "Toutes les formes") + "</select></div>"
        + '<div class="ann-filter-group" id="ann-g-taille" style="display:none;"><label>📏 Taille de l\'entreprise</label><select id="f-taille">' + o(S.TAILLES.map(t => t[0]), "Toutes les tailles") + "</select></div>"
        + '<div class="ann-filter-group" id="ann-g-fam" style="display:none;"><label>🏦 Famille d\'organisme financier</label><select id="f-fam-fin">' + o(Object.keys(S.FIN), "Toutes les familles") + "</select></div>"
        + '<div class="ann-filter-group" id="ann-g-type-fin" style="display:none;"><label>🏦 Type d\'organisme financier</label><select id="f-type-fin" disabled><option value="">Choisissez d\'abord une famille</option></select></div>'
        + '<p id="ann-affiner-aide" style="margin:0;font-size:13px;color:var(--muted);flex:1;min-width:260px;">Choisissez le type « Entreprise » pour filtrer par forme juridique et par taille, ou un domaine financier (banque, finance, assurance) pour filtrer par organisme financier.</p>';
      const lier = (id, cle) => { const el = document.getElementById(id); if (el) el.addEventListener("change", () => { state[cle] = el.value; if (cle === "familleFin") state.typeFin = ""; apply(); }); };
      lier("f-forme", "forme"); lier("f-taille", "taille"); lier("f-fam-fin", "familleFin"); lier("f-type-fin", "typeFin");
    }
    if (btn && pan) btn.addEventListener("click", () => {
      const ouvrir = pan.style.display === "none";
      pan.style.display = ouvrir ? "flex" : "none";
      btn.setAttribute("aria-expanded", String(ouvrir));
      btn.textContent = ouvrir ? "Affiner ▴" : "Affiner ▾";
    });
  }
  if (btnQuickInit) btnQuickInit.addEventListener("click", () => {
    state.typeOrg = state.typeOrg === "Initiative" ? "" : "Initiative";
    if (typeEl) typeEl.value = state.typeOrg;
    syncQuickButtons();
    apply();
  });
  if (btnQuickColl) btnQuickColl.addEventListener("click", () => {
    state.typeOrg = state.typeOrg === "Collectivité" ? "" : "Collectivité";
    if (typeEl) typeEl.value = state.typeOrg;
    syncQuickButtons();
    apply();
  });
  if (btnQuickUtil) btnQuickUtil.addEventListener("click", () => {
    state.typeOrg = state.typeOrg === "Utilisateurs" ? "" : "Utilisateurs";
    if (typeEl) typeEl.value = state.typeOrg;
    syncQuickButtons();
    apply();
  });

  /* ── Recherche par mot-clé (texte libre, debounce + suggestions) ── */
  let _motCleTimer, _suggTimer;
  const motCleEl = document.getElementById("f-motcle");
  const suggDd = document.getElementById("f-motcle-suggestions");
  if (motCleEl) {
    motCleEl.addEventListener("input", () => {
      clearTimeout(_motCleTimer);
      _motCleTimer = setTimeout(() => { state.motCle = motCleEl.value.trim(); apply(); }, 350);
      clearTimeout(_suggTimer);
      const v = motCleEl.value.trim();
      if (v.length < 2) { if (suggDd) { suggDd.style.display = "none"; suggDd.innerHTML = ""; } return; }
      _suggTimer = setTimeout(async () => {
        try {
          const r = await api("GET", "/annuaire/suggestions?q=" + encodeURIComponent(v));
          const sugg = r.suggestions || [];
          if (!suggDd) return;
          if (!sugg.length) { suggDd.style.display = "none"; return; }
          suggDd.innerHTML = sugg.map(s => `<div class="ann-sugg-item" onmousedown="document.getElementById('f-motcle').value='${s.replace(/'/g,"\\'")}';document.getElementById('f-motcle').dispatchEvent(new Event('input'));">${s}</div>`).join("");
          suggDd.style.display = "block";
        } catch (e) {}
      }, 200);
    });
    motCleEl.addEventListener("blur", () => { setTimeout(() => { if (suggDd) suggDd.style.display = "none"; }, 150); });
  }

  /* ── Ville (texte libre, debounce) ── */
  let _villeTimer;
  const villeEl = document.getElementById("f-ville-simple");
  if (villeEl) villeEl.addEventListener("input", () => {
    clearTimeout(_villeTimer);
    _villeTimer = setTimeout(() => { state.ville = villeEl.value.trim(); apply(); }, 300);
  });

  /* ── Nom (texte libre, debounce) ── */
  let _nomTimer;
  const nomEl = document.getElementById("f-nom-simple");
  if (nomEl) nomEl.addEventListener("input", () => {
    clearTimeout(_nomTimer);
    _nomTimer = setTimeout(() => { state.nom = nomEl.value.trim(); apply(); }, 300);
  });

  /* ── Prénom (texte libre, debounce, uniquement visible en mode Utilisateurs) ── */
  let _prenomTimer;
  const prenomEl = document.getElementById("f-prenom-simple");
  if (prenomEl) prenomEl.addEventListener("input", () => {
    clearTimeout(_prenomTimer);
    _prenomTimer = setTimeout(() => { state.prenom = prenomEl.value.trim(); apply(); }, 300);
  });

  /* ── Bouton reset ── */
  document.getElementById("btn-reset-filters")?.addEventListener("click", window.annResetFilters);

  /* ── GeoAutocomplete (pays résidence + pays origine) ── */
  if (typeof GeoAutocomplete !== "undefined") {
    const prAnchor = document.getElementById("f-pays-res");
    if (prAnchor) new GeoAutocomplete(prAnchor, {
      id: "f-pays-res",
      placeholder: "Ex : France, Sénégal…",
      getList: () => geoGetCountries(),
      onSelect: v => { state.paysRes = v; apply(); },
    });

    const poAnchor = document.getElementById("f-pays-orig");
    if (poAnchor) new GeoAutocomplete(poAnchor, {
      id: "f-pays-orig",
      placeholder: "Ex : Côte d'Ivoire…",
      getList: () => geoGetCountries(),
      onSelect: v => { state.paysOrig = v; apply(); },
    });
  }

  /* Pré-remplissage depuis l'URL (?type=Initiative) — utilisé par les raccourcis de l'accueil
     (assets/app.js n'a jusqu'ici jamais lu ses propres paramètres d'URL : ces liens ne
     filtraient donc rien silencieusement). Seules les valeurs correspondant à une <option>
     réelle du sélecteur sont appliquées. */
  const urlType = new URLSearchParams(location.search).get("type");
  if (urlType && typeEl && [...typeEl.options].some(o => o.value === urlType)) {
    state.typeOrg = urlType;
    typeEl.value = urlType;
    syncQuickButtons();
  }

  apply();
}

/* ---------- Fiche initiative (branchée sur l'API) ---------- */
/* ---------- Rubrique Vitrines (catalogue public des vitrines d'initiatives) ---------- */
/* Liste élargie (2026-10-13, demande explicite : "ajoute tous les domaines qui te semblent
   pertinents") — même liste que PV_DOMAINES dans dashboard-initiative.html, à garder
   synchronisée. "Autres" reste en dernier : c'est lui qui déclenche le champ libre
   (pvToggleDomaineAutre) permettant à un compte d'écrire son propre domaine si aucune entrée
   ne lui convient — ce texte libre est ensuite stocké tel quel dans domaine/
   domaines_secondaires (colonnes TEXT sans contrainte), donc visible partout où ces champs
   le sont déjà (carte boutique, recherche) sans aucun autre changement. */
const DOMAINES_VITRINE = ["Agriculture","Agroalimentaire","Agropastoral","Alimentation & Épicerie","Artisanat","Assurance","Automobile","Bijouterie & Joaillerie","Commerce","Communication & Médias","Construction & BTP","Consulting & Conseil","Cosmétique & Beauté","Culture & Arts","Décoration & Maison","Éducation","Énergie","Environnement","Événementiel","Finance","Formation","Immobilier","Industrie","Institution","Mode & Accessoires","Numérique & Technologies","Restauration","Santé, Soins & Thérapies","Services","Sport & Bien-être","Tourisme","Transport & Logistique","Autres"];

/* Même palette que PVT_THEMES (profil-app.html) — la boutique choisit l'un de ces 5 thèmes
   pour sa propre page (couleur dominante de sa vitrine) ; dupliquée ici plutôt que partagée en
   module, ce sont 5 couleurs fixes de marque peu susceptibles de diverger. */
const VIT_THEME_COLORS = { bordeaux:'#8E1B2E', ocean:'#1B4F8E', emeraude:'#1F6B4A', prune:'#4A2E6B', or:'#8A5E1A' };

function renderVitrineCard(v) {
  const badge = DOMAIN_BADGE[v.domaine] || {bg:'#1B3A6B', label:(v.domaine||'BOUTIQUE').toUpperCase()};
  /* Couleurs dominantes de la carte (2026-09-29, demande explicite : "inspire-toi des couleurs
     dominantes de la boutique") — reprend le thème déjà choisi par le titulaire pour sa vraie
     page boutique (vitrine_theme, voir PVT_THEMES/ownerSetVitrineTheme dans profil-app.html)
     plutôt que d'extraire une couleur depuis une image (plus lourd, moins fiable) : c'est déjà
     la couleur dominante voulue par le titulaire lui-même. */
  const themeColor = VIT_THEME_COLORS[v.vitrine_theme] || VIT_THEME_COLORS.bordeaux;
  const initiales = String(v.nom || '?').trim().split(/[\s'’-]+/).filter(Boolean)
    .slice(0, 2).map(m => m[0]).join('').toUpperCase() || '?';
  /* Corrigé (2026-09-29, demande explicite, capture à l'appui) : pointait vers initiative.html
     (fiche générale — description, partenaires, publications…), jamais la boutique elle-même,
     malgré le libellé "Voir la boutique". profil.html?...&vitrine=1 est le lien déjà éprouvé
     ailleurs (renderInitiativeCard ci-dessus) pour atterrir directement sur l'onglet Boutique
     de profil-app.html, sans jamais montrer le profil public "brut" en premier. */
  const href = `profil.html?id=${encodeURIComponent(v.owner_user_id)}&vitrine=1`;
  /* Nom/descriptif propres à la carte boutique (2026-09-29, demande explicite, maquette
     "Saveurs d'Afrique" à l'appui) : distincts du nom/description de l'initiative pour
     permettre à chaque propriétaire de nommer sa boutique comme il le souhaite ; à défaut
     de saisie, on reprend le nom/description généraux plutôt que de laisser un vide. */
  const nomBoutique = v.boutique_nom || v.nom;
  /* v.description est du HTML enrichi (RichEditor) — jamais du texte brut comme
     boutique_description ; sans ce nettoyage, le repli affichait les balises
     <p>/<b> telles quelles sur la carte (bug réel constaté en production, 2026-09-29). */
  const descBoutique = v.boutique_description || (v.description ? stripRichTags(v.description) : '');
  /* Origine/Résidence plus visibles (2026-09-29, demande explicite) — simples <span> en texte
     bleu jusqu'ici, faciles à manquer à côté des badges/produits. Chips pleines avec la couleur
     du thème de la boutique, même logique que les pastilles de type/domaine juste au-dessus. */
  const locs = [];
  if (v.origine1) locs.push(`<span class="vit-loc-chip">${daDrapeauImg(v.origine1) || daDrapeau(v.origine1)} Origine : ${escapeHtml(v.origine1)}</span>`);
  if (v.pays) locs.push(`<span class="vit-loc-chip">${daDrapeauImg(v.pays) || daDrapeau(v.pays)} Résidence : ${escapeHtml(v.pays)}</span>`);
  const noteHtml = v.nb_avis > 0 ? `<div class="vit-card-note">⭐ ${v.note_moyenne} (${v.nb_avis} avis)</div>` : '';
  const domainesSecondairesHtml = (v.domaines_secondaires||[]).length
    ? `<div style="display:flex;gap:5px;flex-wrap:wrap;margin:2px 0 6px;">${(v.domaines_secondaires||[]).map(d=>`<span style="font-size:10.5px;font-weight:700;color:var(--muted);background:var(--bg);border-radius:20px;padding:2px 8px;">${escapeHtml(d)}</span>`).join('')}</div>`
    : '';
  const produits = v.produits_vedettes || [];
  const produitsHtml = produits.length ? `<div class="vit-card-products">
      ${produits.map(p => `<div class="vit-prod-mini">
        <div class="vit-prod-mini-photo">${p.photo ? `<img src="${escapeHtml(p.photo)}" alt="${escapeHtml(p.nom)}" loading="lazy" onerror="this.parentElement.textContent='🛍️'">` : '🛍️'}</div>
        <div class="vit-prod-mini-nom">${escapeHtml(p.nom)}</div>
        ${p.prix != null ? `<div class="vit-prod-mini-prix">${Number(p.prix).toFixed(0)} ${escapeHtml(p.devise||'EUR')}</div>` : ''}
      </div>`).join('')}
    </div>` : '';

  /* Descriptif modifiable par le compte (2026-09-29, demande explicite) — visible uniquement
     au titulaire de CETTE boutique dans le listing public (jamais aux autres visiteurs).
     stopPropagation indispensable : toute la carte est cliquable (onclick sur .vit-card). */
  const estProprio = typeof CURRENT_USER !== 'undefined' && CURRENT_USER && Number(CURRENT_USER.id) === Number(v.owner_user_id);
  const descEditBtn = estProprio
    ? `<button type="button" onclick="event.stopPropagation();vitEditDescription(${v.id},this)" title="Modifier le descriptif" style="background:none;border:none;color:${themeColor};cursor:pointer;font-size:12px;padding:0 0 0 4px;flex-shrink:0;">✏️</button>`
    : '';

  return `
  <div class="vit-card" style="border-color:${themeColor}33;" onclick="window.location.href='${href}'">
    <div class="vit-card-top" style="background:linear-gradient(135deg,${themeColor}26,${themeColor}0d);">
      <div class="vit-card-logo" style="${v.logo_url ? '' : `background:linear-gradient(135deg,${themeColor},#0D1B2A);`}">
        ${v.logo_url ? `<img src="${escapeHtml(v.logo_url)}" alt="${escapeHtml(nomBoutique)}" loading="lazy" onerror="this.parentElement.textContent='${initiales}';this.parentElement.style.background='linear-gradient(135deg,${themeColor},#0D1B2A)';">` : initiales}
      </div>
      <div class="vit-card-headline">
        <div class="vit-card-title">${escapeHtml(nomBoutique)}</div>
        <div class="vit-card-pills">
          <span class="vit-type-pill" style="background:${badge.bg};">${badge.label}</span>
          ${v.type ? `<span class="vit-type-pill vit-type-pill-outline">${escapeHtml(v.type)}</span>` : ''}
        </div>
      </div>
    </div>
    <div class="vit-card-body">
      ${badgeVerifications(v, { small: true })}
      ${domainesSecondairesHtml}
      ${produitsHtml}
      ${locs.length ? `<div class="vit-card-locs" style="--vc:${themeColor};">${locs.join('')}</div>` : ''}
      ${(descBoutique || estProprio) ? `<div class="vit-card-desc" style="display:flex;flex-direction:column;gap:2px;-webkit-line-clamp:unset;overflow:visible;">
        <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:4px;">
          <span class="vit-desc-txt" style="display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;">${descBoutique ? escapeHtml(descBoutique) : '<em>Aucun descriptif — cliquez sur ✏️ pour en ajouter un.</em>'}</span>
          ${descEditBtn}
        </div>
        ${descBoutique ? `<button type="button" class="vit-desc-more" hidden onclick="event.stopPropagation();vitToggleDesc(this)" style="background:none;border:none;color:${themeColor};font-weight:700;font-size:11.5px;cursor:pointer;padding:0;align-self:flex-start;">Voir plus ▾</button>` : ''}
      </div>` : ''}
      ${noteHtml}
      <div class="vit-card-foot">
        <a href="${href}" class="vit-card-btn" onclick="event.stopPropagation()">🏬 Découvrir la boutique</a>
        ${['Association','ONG'].includes(v.type) && v.adhesions_ouvertes !== false ? `<button type="button" class="vit-card-btn vit-card-btn-adherer" data-adherer-init="${v.id}" onclick="event.stopPropagation(); demanderAdhesion(${v.id}, this)">🤝 Adhérer à l'initiative</button>` : ''}
      </div>
    </div>
  </div>`;
}

/* Édition du descriptif directement depuis la carte du listing (2026-09-29, demande explicite :
   "rends le descriptif modifiable par le compte") — petite fenêtre autonome (même patron que
   les overlays de profil-app.html), pas de dépendance à editVitrineText() qui vit sur cette
   autre page. Sauvegarde sur la même route que "Présentation de la boutique"
   (PUT /api/initiatives/:id/vitrine, champ boutique_description), puis met à jour uniquement le
   texte de CETTE carte plutôt que de recharger tout le listing. */
/* "Voir plus"/"Voir moins" du descriptif d'une carte boutique (2026-10-13, demande explicite :
   "la description a été coupée... permet plus d'informations... avec un bouton voir plus"). */
function vitToggleDesc(btn) {
  const span = btn.closest(".vit-card-desc")?.querySelector(".vit-desc-txt");
  if (!span) return;
  const open = span.style.webkitLineClamp === "unset";
  if (open) { span.style.webkitLineClamp = "2"; span.style.overflow = "hidden"; btn.textContent = "Voir plus ▾"; }
  else { span.style.webkitLineClamp = "unset"; span.style.overflow = "visible"; btn.textContent = "Voir moins ▴"; }
}

function vitEditDescription(id, btn) {
  const card = btn.closest('.vit-card');
  const span = card?.querySelector('.vit-card-desc span');
  const current = span ? span.textContent.trim() : '';
  const overlay = document.createElement('div');
  overlay.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.5);z-index:9999;display:flex;align-items:center;justify-content:center;padding:16px;';
  overlay.innerHTML = `
    <div style="background:#fff;border-radius:14px;max-width:440px;width:100%;padding:20px;" onclick="event.stopPropagation()">
      <h3 style="margin:0 0 12px;font-size:15px;">✏️ Descriptif de la boutique</h3>
      <textarea id="vit-edit-desc-ta" rows="4" maxlength="500" style="width:100%;box-sizing:border-box;padding:9px 12px;border:1px solid #ddd;border-radius:8px;font:inherit;resize:vertical;"></textarea>
      <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:14px;">
        <button type="button" class="btn btn-outline" onclick="this.closest('div[style*=fixed]').remove()">Annuler</button>
        <button type="button" class="btn btn-orange" id="vit-edit-desc-save">Enregistrer</button>
      </div>
    </div>`;
  overlay.addEventListener('click', () => overlay.remove());
  document.body.appendChild(overlay);
  const ta = overlay.querySelector('#vit-edit-desc-ta');
  ta.value = current === 'Aucun descriptif — cliquez sur ✏️ pour en ajouter un.' ? '' : current;
  ta.focus();
  overlay.querySelector('#vit-edit-desc-save').onclick = async () => {
    const val = ta.value.trim();
    try {
      await api('PUT', `/initiatives/${id}/vitrine`, { boutique_description: val });
      if (span) span.textContent = val || 'Aucun descriptif — cliquez sur ✏️ pour en ajouter un.';
      overlay.remove();
      if (typeof showToast === 'function') showToast('Descriptif mis à jour.', 'success');
    } catch (e) { alert('Erreur : ' + (e.message || '')); }
  };
}

async function initVitrines(){
  const list = document.getElementById("vit-list");
  if (!list) return;

  const domSel = document.getElementById("v-domaine");
  if (domSel) DOMAINES_VITRINE.forEach(d => { const o = document.createElement("option"); o.value = d; o.textContent = d; domSel.appendChild(o); });

  /* Pré-remplissage depuis l'URL — permet à la recherche rapide de la page d'accueil de
     lier directement vers un résultat filtré (ex. vitrines.html?q=...&domaine=...). */
  const urlParams = new URLSearchParams(window.location.search);
  const state = {
    q: urlParams.get("q") || "", type: urlParams.get("type") || "", domaine: urlParams.get("domaine") || "",
    paysRes: "", paysOrig: "", tri: "recent", livraison: "", noteMin: "", verifiee: false,
  };
  const motCleUrlEl = document.getElementById("v-motcle");
  if (state.q && motCleUrlEl) motCleUrlEl.value = state.q;
  if (state.type) { const el = document.getElementById("v-type"); if (el) el.value = state.type; }
  if (state.domaine) { const el = document.getElementById("v-domaine"); if (el) el.value = state.domaine; }

  async function apply() {
    list.innerHTML = `<div style="grid-column:1/-1;text-align:center;padding:40px;color:var(--muted);">Chargement…</div>`;
    const qs = new URLSearchParams();
    if (state.q) qs.set("q", state.q);
    if (state.type) qs.set("type", state.type);
    if (state.domaine) qs.set("domaine", state.domaine);
    if (state.paysRes) qs.set("pays", state.paysRes);
    if (state.paysOrig) qs.set("origine", state.paysOrig);
    if (state.tri) qs.set("tri", state.tri);
    if (state.livraison) qs.set("livraison", state.livraison);
    if (state.noteMin) qs.set("note_min", state.noteMin);
    if (state.verifiee) qs.set("verifiee", "1");
    let rows = [];
    try {
      const r = await api("GET", "/vitrines?" + qs.toString());
      rows = r.vitrines || [];
    } catch (e) {
      list.innerHTML = `<div class="empty">Impossible de contacter le serveur Diaspo'Actif.</div>`;
      return;
    }
    const countEl = document.getElementById("v-result-count");
    if (countEl) countEl.textContent = rows.length;
    list.innerHTML = rows.length
      ? rows.map(renderVitrineCard).join("")
      : `<div style="grid-column:1/-1;text-align:center;padding:40px;color:var(--muted);">Aucune boutique ne correspond à ces critères.</div>`;
    /* "Voir plus" n'apparaît que si le descriptif dépasse réellement 2 lignes (même règle que
       la version téléphone, assets/m.js paintBoutiques()). */
    list.querySelectorAll(".vit-desc-txt").forEach(span => {
      const btn = span.closest(".vit-card-desc")?.querySelector(".vit-desc-more");
      if (btn && span.scrollHeight > span.clientHeight + 2) btn.hidden = false;
    });
  }

  /* Recherche temps réel — même pattern que l'Annuaire (debounce 350ms). */
  let _motCleTimer;
  const motCleEl = document.getElementById("v-motcle");
  if (motCleEl) motCleEl.addEventListener("input", () => {
    clearTimeout(_motCleTimer);
    _motCleTimer = setTimeout(() => { state.q = motCleEl.value.trim(); apply(); }, 350);
  });

  ["v-type", "v-domaine", "v-tri", "v-livraison", "v-note-min"].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.addEventListener("change", () => {
      state.type = document.getElementById("v-type").value;
      state.domaine = document.getElementById("v-domaine").value;
      state.tri = document.getElementById("v-tri").value;
      state.livraison = document.getElementById("v-livraison").value;
      state.noteMin = document.getElementById("v-note-min").value;
      apply();
    });
  });

  document.getElementById("v-verifiee")?.addEventListener("change", (e) => {
    state.verifiee = e.target.checked;
    apply();
  });

  document.getElementById("v-btn-reset")?.addEventListener("click", () => {
    state.q = ""; state.type = ""; state.domaine = ""; state.paysRes = ""; state.paysOrig = ""; state.tri = "recent";
    state.livraison = ""; state.noteMin = ""; state.verifiee = false;
    if (motCleEl) motCleEl.value = "";
    document.getElementById("v-type").value = "";
    document.getElementById("v-domaine").value = "";
    document.getElementById("v-tri").value = "recent";
    document.getElementById("v-livraison").value = "";
    document.getElementById("v-note-min").value = "";
    document.getElementById("v-verifiee").checked = false;
    apply();
  });

  if (typeof GeoAutocomplete !== "undefined") {
    const prAnchor = document.getElementById("v-pays-res");
    if (prAnchor) new GeoAutocomplete(prAnchor, {
      id: "v-pays-res", placeholder: "Ex : France, Sénégal…",
      getList: () => geoGetCountries(), onSelect: v => { state.paysRes = v; apply(); },
    });
    const poAnchor = document.getElementById("v-pays-orig");
    if (poAnchor) new GeoAutocomplete(poAnchor, {
      id: "v-pays-orig", placeholder: "Ex : Côte d'Ivoire…",
      getList: () => geoGetCountries(), onSelect: v => { state.paysOrig = v; apply(); },
    });
  }

  /* Pré-remplissage depuis l'URL (?tri=populaire) — même raccourci que initAnnuaire(), pour
     les liens rapides de l'accueil. Seules les valeurs correspondant à une <option> réelle
     du sélecteur sont appliquées. */
  const urlTri = new URLSearchParams(location.search).get("tri");
  const triEl = document.getElementById("v-tri");
  if (urlTri && triEl && [...triEl.options].some(o => o.value === urlTri)) {
    state.tri = urlTri;
    triEl.value = urlTri;
  }

  apply();
}

async function initFicheInitiative(){
  const box = document.getElementById("fiche-initiative");
  if(!box) return;
  const params = new URLSearchParams(window.location.search);
  const idParam = params.get("id");
  let it;
  try {
    const r = await api("GET", "/initiatives/" + encodeURIComponent(idParam));
    it = r.initiative;
  } catch (e) {
    box.innerHTML = `<div class="empty">Initiative introuvable.</div>`;
    return;
  }

  box.innerHTML = `
    <div class="profile-card">
      <div class="profile-cover"></div>
      <div class="profile-head">
        <div class="init-logo" style="width:64px;height:64px;">${photoAvatar(it.nom, 64, 'initiative', it.logo_url)}</div>
        <div style="flex:1;">
          <div class="flex-between">
            <div>
              <h2 style="margin:0;">${it.nom}</h2>
              <p style="color:var(--muted);margin:2px 0 0;">${it.ville || ""} · ${it.region || ""} · ${it.zone || ""}</p>
            </div>
            <div style="display:flex;gap:10px;">
              ${it.owner_user_id
                ? `<a class="btn btn-orange" href="messagerie.html?with=${it.owner_user_id}">Contacter via la plateforme</a>`
                : `<button class="btn btn-orange" disabled title="Aucun responsable assigné pour cette initiative démo">Contacter via la plateforme</button>`}
              <button class="btn btn-outline" data-abonne="0" onclick="daToggleSuivre('initiative', ${it.id}, this)">S'abonner</button>
            </div>
          </div>
        </div>
      </div>
      <div style="padding:0 22px 22px;">
        <div class="tags" style="margin-bottom:14px;">
          <span class="tag">🌍 Nationalité 1 : ${it.nationalite1 || "—"}</span>
          <span class="tag">🌍 Nationalité 2 : ${it.nationalite2 || "—"}</span>
          <span class="tag">${it.domaine || ""}</span>
          <span class="badge ${badgeClass(it.type)}">${it.type || ""}</span>
          ${it.nationalite_unique ? `<span class="badge badge-unique">Réservée à une nationalité unique</span>` : ``}
        </div>
        <div class="tags" style="margin-bottom:14px;">
          ${(it.nationalites_concernees||[]).map(n=>`<span class="tag">👥 ${n}</span>`).join("")}
        </div>
        <div style="white-space:pre-line;line-height:1.6;">${richToText(it.description || "")}</div>
        <div class="stat-row" style="margin-top:18px;">
          <div class="stat-card"><div class="num">${it.membres || 0}</div><div class="label">Membres du réseau</div></div>
          <div class="stat-card"><div class="num">${it.abonnes || 0}</div><div class="label">Abonnés</div></div>
          <div class="stat-card"><div class="num">${it.vues || 0}</div><div class="label">Vues du profil</div></div>
        </div>
      </div>
    </div>
    <div class="notice">🔒 Échange sécurisé sur Diaspo'Actif. Les numéros de téléphone ne sont jamais publics ; toute interaction doit transiter par la messagerie interne.</div>
  `;
}

/* ---------- Messagerie — widget compact pour les dashboards ---------- */
async function initMessagerie(){
  // Panneau compact dans dashboard-utilisateur (aperçu conversations)
  const cv = document.getElementById("dv-conversations");
  if(cv){
    try {
      const me = await fetchCurrentUser();
      if(!me){
        cv.innerHTML = `<div class="notice" style="margin:0;">Connectez-vous pour voir vos conversations.</div>`;
        return;
      }
      const r = await api("GET", "/conversations?filtre=tous");
      const convs = r.conversations || [];
      if(!convs.length){
        cv.innerHTML = `<div style="color:var(--muted);font-size:13px;padding:8px 0;">Aucune conversation pour le moment. <a href="messagerie.html" style="color:var(--orange);">Démarrer</a></div>`;
        return;
      }
      cv.innerHTML = convs.slice(0,4).map(c=>`
        <a href="messagerie.html" style="text-decoration:none;display:flex;gap:10px;padding:10px 0;border-bottom:1px solid var(--border);align-items:center;">
          <div class="avatar" style="flex-shrink:0;width:36px;height:36px;">${photoAvatar(c.avec_nom||'?', 36, 'user', c.avec_photo)}</div>
          <div style="flex:1;min-width:0;">
            <div style="font-weight:700;font-size:13px;${c.non_lus>0?'color:var(--orange);':''}">${c.avec_nom||"Utilisateur"} ${c.non_lus>0?`<span style="background:var(--orange);color:#fff;border-radius:10px;padding:1px 6px;font-size:10px;">${c.non_lus}</span>`:''}</div>
            <div style="font-size:12px;color:var(--muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${c.derniere||"Nouvelle conversation"}</div>
          </div>
        </a>`).join("") +
        `<div style="margin-top:10px;"><a href="messagerie.html" class="btn btn-sm btn-outline" style="width:100%;text-align:center;">Voir toutes les conversations →</a></div>`;
    } catch(e) {
      cv.innerHTML = `<div class="notice" style="margin:0;">Impossible de charger les messages.</div>`;
    }
    return;
  }

  // Ancienne page messagerie (chat-list), redirige vers la nouvelle
  const list = document.getElementById("chat-list");
  if(list){
    list.closest(".chat-wrap")?.closest("main")?.insertAdjacentHTML("afterbegin",
      `<div class="notice">La messagerie a été mise à jour. <a href="messagerie.html${window.location.search}">Accéder à la messagerie →</a></div>`
    );
  }
}

/* Fonction globale pour ouvrir une conversation depuis n'importe quelle page */
function ouvrirMessagerie(userId) {
  window.location.href = `messagerie.html?with=${userId}`;
}

/* ---------- Tableau de bord utilisateur ---------- */
function _renderLoc(el, l){
  if(!el) return;
  el.innerHTML = `
    <div class="tags" style="margin-bottom:10px;">
      <span class="tag">📍 Pays : ${l.pays||'—'}</span>
      <span class="tag">📍 Région : ${l.region||'—'}</span>
      <span class="tag">📍 Ville : ${l.ville||'—'}</span>
      <span class="tag">📍 Code postal : ${l.code_postal||'—'}</span>
    </div>
    <p style="color:var(--muted);font-size:12.5px;">🔒 Confidentialité : ${l.visibilite||'Non définie'}. Vous contrôlez la visibilité dans vos paramètres.</p>`;
}
function _renderNats(el, nats){
  if(!el) return;
  if(!nats||!nats.length){ el.innerHTML='<p style="color:var(--muted);font-size:13px;">Aucune nationalité déclarée.</p>'; return; }
  el.innerHTML = nats.map(n=>`
    <div class="nat-card">
      <div class="nat-flag">🌍</div>
      <div class="meta"><h4>${n.pays}</h4><p>Justificatif : ${n.document}</p></div>
      <span class="statut-pill ${n.statut&&n.statut.includes('Vérifiée')?'statut-verifiee':'statut-attente'}">${n.statut}</span>
    </div>`).join("");
}
async function initDashboardUtilisateur(){
  /* — Chargement des données réelles via l'API — */
  let locData = (typeof UTILISATEUR_PROFIL!=="undefined") ? UTILISATEUR_PROFIL.localisation : {};
  let natsData = (typeof UTILISATEUR_PROFIL!=="undefined") ? UTILISATEUR_PROFIL.nationalites : [];
  try {
    const me = await fetchCurrentUser();
    if(me){
      // Le message de bienvenue ("Bonjour, {nom}") est désormais posé par la page elle-même,
      // au-dessus de la Carte Diaspo'Actif — ne plus l'écraser ici.
      const profilR = await api("GET", `/profil/${me.id}`);
      if(profilR.profil?.profil?.localisation) locData = profilR.profil.profil.localisation;
      if(profilR.profil?.profil?.nationalites) natsData = profilR.profil.profil.nationalites;
    }
  } catch(e){}

  /* — Localisation — */
  const locEl = document.getElementById("dv-localisation");
  _renderLoc(locEl, locData);
  const btnLoc = document.getElementById("btn-edit-loc");
  if(btnLoc){
    btnLoc.onclick = ()=>{
      if(btnLoc.dataset.open==="1"){ _renderLoc(locEl, locData); btnLoc.textContent="Modifier ma localisation"; btnLoc.dataset.open=""; return; }
      btnLoc.dataset.open="1"; btnLoc.textContent="✕ Fermer";
      const inp = (id,label,val,ph)=>`<div><label style="font-size:12px;font-weight:600;display:block;margin-bottom:4px;">${label}</label><input id="${id}" type="text" value="${val||''}" placeholder="${ph}" style="width:100%;height:36px;border:1px solid var(--border);border-radius:6px;padding:0 10px;font-family:inherit;font-size:13px;box-sizing:border-box;"></div>`;
      locEl.innerHTML=`<div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-top:10px;">
        ${inp("loc-ville","Ville",locData.ville,"Toulouse")}
        ${inp("loc-region","Région",locData.region,"Occitanie")}
        ${inp("loc-pays","Pays",locData.pays,"France")}
        ${inp("loc-cp","Code postal",locData.code_postal,"31000")}
      </div>
      <div style="margin-top:10px;"><label style="font-size:12px;font-weight:600;display:block;margin-bottom:4px;">Visibilité</label>
        <select id="loc-vis" style="width:100%;height:36px;border:1px solid var(--border);border-radius:6px;padding:0 10px;font-family:inherit;font-size:13px;">
          <option ${(locData.visibilite||"").includes("institutions")?"selected":""}>Visible par les institutions et les initiatives suivies</option>
          <option ${(locData.visibilite||"").includes("Publi")?"selected":""}>Publique</option>
          <option ${(locData.visibilite||"").includes("Privée")?"selected":""}>Privée (uniquement moi)</option>
        </select>
      </div>
      <div style="display:flex;gap:8px;margin-top:10px;">
        <button id="loc-save" class="btn btn-sm" style="background:var(--orange);color:#fff;">Enregistrer</button>
        <button id="loc-cancel" class="btn btn-outline btn-sm">Annuler</button>
      </div>
      <p id="loc-msg" style="display:none;margin-top:8px;font-size:13px;"></p>`;
      document.getElementById("loc-save").onclick=async()=>{
        const msg=document.getElementById("loc-msg");
        const nl={ville:document.getElementById("loc-ville").value.trim(),region:document.getElementById("loc-region").value.trim(),pays:document.getElementById("loc-pays").value.trim(),code_postal:document.getElementById("loc-cp").value.trim(),visibilite:document.getElementById("loc-vis").value};
        try{ await api("PUT","/profil",{ville:nl.ville,pays:nl.pays,profil:{localisation:nl}}); Object.assign(locData,nl); _renderLoc(locEl,locData); btnLoc.textContent="Modifier ma localisation"; btnLoc.dataset.open=""; }
        catch(e){ msg.style.cssText="display:block;color:red;"; msg.textContent="Erreur lors de la sauvegarde."; }
      };
      document.getElementById("loc-cancel").onclick=()=>{ _renderLoc(locEl,locData); btnLoc.textContent="Modifier ma localisation"; btnLoc.dataset.open=""; };
    };
  }

  /* — Nationalités — */
  const natEl = document.getElementById("dv-nationalites");
  _renderNats(natEl, natsData);
  const btnNat = document.getElementById("btn-add-nat");
  if(btnNat){
    btnNat.onclick=()=>{
      const existing=document.getElementById("nat-form-inline");
      if(existing){ existing.remove(); btnNat.textContent="+ Ajouter un justificatif"; return; }
      btnNat.textContent="✕ Fermer";
      const form=document.createElement("div"); form.id="nat-form-inline";
      form.style.cssText="margin-top:12px;padding:14px;background:#f8faff;border:1px solid var(--border);border-radius:8px;";
      form.innerHTML=`<div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-bottom:10px;">
        <div><label style="font-size:12px;font-weight:600;display:block;margin-bottom:4px;">Pays de nationalité</label><input id="nat-pays" type="text" placeholder="ex : Sénégal" style="width:100%;height:36px;border:1px solid var(--border);border-radius:6px;padding:0 10px;font-family:inherit;font-size:13px;box-sizing:border-box;"></div>
        <div><label style="font-size:12px;font-weight:600;display:block;margin-bottom:4px;">Type de justificatif</label>
          <select id="nat-doc" style="width:100%;height:36px;border:1px solid var(--border);border-radius:6px;padding:0 10px;font-family:inherit;font-size:13px;">
            <option>Carte Nationale d'Identité</option><option>Passeport</option><option>Certificat de nationalité</option>
          </select></div>
      </div>
      <p style="font-size:12px;color:var(--muted);margin:0 0 10px;">📎 Déclaration simulée — en production un justificatif numérique serait requis.</p>
      <div style="display:flex;gap:8px;"><button id="nat-save" class="btn btn-sm" style="background:var(--orange);color:#fff;">Déclarer</button><button id="nat-cancel" class="btn btn-outline btn-sm">Annuler</button></div>
      <p id="nat-msg" style="display:none;margin-top:8px;font-size:13px;"></p>`;
      btnNat.after(form);
      document.getElementById("nat-save").onclick=async()=>{
        const pays=document.getElementById("nat-pays").value.trim();
        const msg=document.getElementById("nat-msg");
        if(!pays){ msg.style.cssText="display:block;color:red;"; msg.textContent="Veuillez saisir un pays."; return; }
        const newNat={pays,document:document.getElementById("nat-doc").value,statut:"En attente de vérification"};
        const updated=[...natsData,newNat];
        try{ await api("PUT","/profil",{profil:{nationalites:updated}}); natsData.push(newNat); _renderNats(natEl,natsData); form.remove(); btnNat.textContent="+ Ajouter un justificatif"; }
        catch(e){ msg.style.cssText="display:block;color:red;"; msg.textContent="Erreur lors de la sauvegarde."; }
      };
      document.getElementById("nat-cancel").onclick=()=>{ form.remove(); btnNat.textContent="+ Ajouter un justificatif"; };
    };
  }

  /* Financements, collaborations et recherches : alimentés par les vraies données du compte (dashboard-utilisateur.html).
     Plus de données de démonstration ici (2026-10-12) : elles s'affichaient quelques secondes avant d'être remplacées. */

  /* — Conversations (API) — */
  const cv = document.getElementById("dv-conversations");
  if(cv){
    try {
      const me = await fetchCurrentUser();
      if(!me){
        cv.innerHTML = `<div class="notice" style="margin:0;">Connectez-vous pour voir vos conversations.</div>`;
      } else {
        const r = await api("GET", "/conversations");
        cv.innerHTML = r.conversations.length ? r.conversations.map(c=>`
          <a class="init-card" href="messagerie.html?conv=${c.id}" style="margin-bottom:10px;">
            <div class="init-logo">${photoAvatar(c.avec_nom||'?', 48, 'user', c.avec_photo)}</div>
            <div class="meta"><h4>${c.avec_nom || "Utilisateur"}</h4><p>${c.derniere || "Nouvelle conversation"}</p></div>
          </a>`).join("") : `<div class="empty">Aucune conversation pour le moment.</div>`;
      }
    } catch(e){ /* serveur indisponible */ }
  }
}

/* ---------- Actualités / Événements ---------- */
/* Branché sur la vraie route /api/actualites (2026-09-10, demande explicite : "ces informations
   sont fictives, retire-les") — remplace l'ancien tableau statique ACTUALITES (assets/data.js),
   qui n'avait jamais de lien avec la base et affichait toujours les mêmes exemples de démo,
   même en production. Aucune route de création n'existe encore pour cette table : l'état vide
   est donc le cas normal aujourd'hui, pas une erreur. */
async function initActualites(){
  const el = document.getElementById("actu-list");
  if(!el) return;
  try{
    const { actualites } = await api("GET", "/actualites");
    el.innerHTML = actualites.length ? actualites.map(a=>`
      <div class="card" style="margin-bottom:14px;">
        <div class="flex-between">
          <h3>${escH(a.titre)}</h3>
          <span style="color:var(--muted);font-size:12px;">${escH(a.date_pub||"")}</span>
        </div>
        <p>${escH(a.resume||"")}</p>
        <p style="margin-top:8px;color:var(--orange);font-weight:700;font-size:12.5px;">${escH(a.source||"")}</p>
      </div>`).join("") : EMPTY_ACTUALITES_HTML;
  } catch(e){ el.innerHTML = EMPTY_ACTUALITES_HTML; }
}
/* Message d'attente (2026-09-20, demande explicite) : un simple "Aucun projet publié" laissait
   penser à un vide définitif plutôt qu'à une fonctionnalité pas encore alimentée — voir le
   commentaire au-dessus d'initActualites() sur l'absence actuelle de route de création. */
const EMPTY_ACTUALITES_HTML = `<div class="empty">
  <p style="font-weight:700;color:var(--text);margin:0;">Aucun projet publié pour l'instant</p>
  <p style="margin:0;max-width:420px;">Très bientôt, les réussites, annonces et appels à projets portés par les initiatives de la diaspora seront mis en avant ici. Revenez bientôt !</p>
</div>`;
/* Événements (2026-10-12, signalé par l'utilisateur) : cette fonction remplissait #evt-list avec les événements FICTIFS de
   assets/data.js (Forum de Toulouse, Gala A.I.T.O, Sommet Tech Dakar…) dès l'ouverture de la page, quelques secondes avant que la
   vraie liste (API, evenements-app.html → renderEvts) ne les remplace. La liste réelle se charge elle-même : rien à faire ici. */
function initEvenements(){}

/* ---------- Fil d'actualité global (branché sur l'API) ---------- */
/* ================================================================
   SYSTÈME @MENTIONS — Autocomplete universel + rendu cliquable
   ================================================================ */

/* Styles injectés une seule fois */
(function injectMentionStyles(){
  if(document.getElementById("mention-style")) return;
  const s = document.createElement("style");
  s.id = "mention-style";
  s.textContent = `
.mention-dropdown {
  position:fixed; z-index:99999;
  background:#fff; border:1px solid #E5E7EB; border-radius:12px;
  box-shadow:0 8px 30px rgba(0,0,0,.14);
  min-width:300px; max-height:260px; overflow-y:auto;
  animation:mentionIn .12s ease;
}
@keyframes mentionIn { from{opacity:0;transform:translateY(-6px)} to{opacity:1;transform:none} }
.mention-item {
  display:flex; align-items:center; gap:12px;
  padding:10px 14px; cursor:pointer; transition:background .12s;
}
.mention-item:hover, .mention-item.active { background:#EEF2FF; }
.mention-item:not(:last-child) { border-bottom:1px solid #F3F4F6; }
.mi-av { width:38px; height:38px; border-radius:50%; flex-shrink:0; overflow:hidden; }
.mi-av.initiative { border-radius:8px; }
.mi-nom { font-size:13px; font-weight:700; color:#0D1B2A; }
.mi-sub { font-size:11px; color:#9CA3AF; margin-top:2px; }
.mi-badge {
  margin-left:auto; font-size:10px; font-weight:800; padding:2px 8px;
  border-radius:99px; white-space:nowrap;
}
.mi-badge.user { background:#EEF2FF; color:#4338CA; }
.mi-badge.initiative { background:#ECFDF5; color:#059669; }
a.mention-link {
  color:#4338CA; font-weight:700; text-decoration:none;
  border-radius:3px; padding:0 1px;
}
a.mention-link:hover { text-decoration:underline; }
  `;
  document.head.appendChild(s);
})();

class MentionPicker {
  constructor(textarea) {
    this.ta        = textarea;
    this.dropdown  = null;
    this.results   = [];
    this.activeIdx = 0;
    this.triggerPos = -1;
    this._debounce  = null;
    this._bind();
  }

  _bind() {
    this.ta.addEventListener("input",   () => this._onInput());
    this.ta.addEventListener("keydown", e  => this._onKey(e));
    this.ta.addEventListener("blur",    () => setTimeout(() => this._close(), 150));
  }

  _onInput() {
    const val  = this.ta.value;
    const pos  = this.ta.selectionStart;
    const before = val.slice(0, pos);
    // Capture @ + word chars (lettres, chiffres, accents, tirets)
    const m = before.match(/@([\wÀ-ž-]{1,40})$/);
    if (m) {
      this.triggerPos = before.lastIndexOf("@");
      clearTimeout(this._debounce);
      this._debounce = setTimeout(() => this._search(m[1]), 200);
    } else {
      this._close();
    }
  }

  async _search(q) {
    try {
      const r = await api("GET", `/mentions?q=${encodeURIComponent(q)}`);
      this.results   = r.results || [];
      this.activeIdx = 0;
      if (this.results.length) this._show();
      else this._close();
    } catch { this._close(); }
  }

  _show() {
    this._close();
    const rect = this.ta.getBoundingClientRect();
    const div  = document.createElement("div");
    div.className = "mention-dropdown";
    // Position sous le textarea (fixed = relatif au viewport, pas au document)
    const top  = rect.bottom + 4;
    const left = rect.left;
    div.style.top  = top  + "px";
    div.style.left = left + "px";
    // Corrige si dépasse à droite
    div.style.maxWidth = Math.min(360, window.innerWidth - left - 12) + "px";

    this.results.forEach((r, i) => {
      const item = document.createElement("div");
      item.className = "mention-item" + (i === 0 ? " active" : "");
      const avHtml = r.photo_url
        ? `<img src="${r.photo_url}" alt="${r.nom}" style="width:38px;height:38px;object-fit:cover;border-radius:${r.type==="initiative"?"8px":"50%"};">`
        : photoAvatar(r.nom, 38, r.type === "initiative" ? "initiative" : "user");
      item.innerHTML = `
        <div class="mi-av ${r.type === "initiative" ? "initiative" : ""}">${avHtml}</div>
        <div style="flex:1;min-width:0;">
          <div class="mi-nom">${_escM(r.nom)}</div>
          <div class="mi-sub">📍 ${_escM(r.pays || "—")}</div>
        </div>
        <span class="mi-badge ${r.type}">${r.type === "initiative" ? "Initiative" : _escM(r.type_label)}</span>`;
      item.addEventListener("mouseenter", () => { this.activeIdx = i; this._highlight(); });
      item.addEventListener("mousedown",  e => { e.preventDefault(); this._select(i); });
      div.appendChild(item);
    });

    document.body.appendChild(div);
    this.dropdown = div;
  }

  _highlight() {
    if (!this.dropdown) return;
    [...this.dropdown.children].forEach((el, i) => {
      el.classList.toggle("active", i === this.activeIdx);
    });
  }

  _onKey(e) {
    if (!this.dropdown) return;
    if (e.key === "ArrowDown")  { e.preventDefault(); this.activeIdx = Math.min(this.activeIdx + 1, this.results.length - 1); this._highlight(); }
    else if (e.key === "ArrowUp") { e.preventDefault(); this.activeIdx = Math.max(this.activeIdx - 1, 0); this._highlight(); }
    else if (e.key === "Enter" || e.key === "Tab") { if (this.results.length) { e.preventDefault(); this._select(this.activeIdx); } }
    else if (e.key === "Escape") { this._close(); }
  }

  _select(idx) {
    const r = this.results[idx];
    if (!r) return;
    const val    = this.ta.value;
    const pos    = this.ta.selectionStart;
    const before = val.slice(0, this.triggerPos);
    const after  = val.slice(pos);
    const token  = `@[${r.nom}](${r.type === "initiative" ? "i" : "u"}:${r.id}) `;
    this.ta.value = before + token + after;
    const newPos  = before.length + token.length;
    this.ta.setSelectionRange(newPos, newPos);
    this.ta.dispatchEvent(new Event("input", { bubbles: true }));
    this._close();
  }

  _close() {
    if (this.dropdown) { this.dropdown.remove(); this.dropdown = null; }
    // Ne pas vider this.results ici — _show() lit results juste après _close()
  }

  destroy() { this._close(); }
}

/* Mini-escape pour le HTML des items du dropdown (pas XSS-critique mais propre) */
function _escM(s) { return String(s||"").replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;"); }

/* Transforme @[Nom](u:1) ou @[Nom](i:5) en <a> cliquable */
function renderMentions(rawText) {
  const parts = [];
  let last = 0;
  const re  = /@\[([^\]]+)\]\(([ui]):(\d+)\)/g;
  let m;
  while ((m = re.exec(rawText)) !== null) {
    // Échappe le texte avant la mention
    if (m.index > last) parts.push(_escTxt(rawText.slice(last, m.index)));
    const nom  = m[1], type = m[2], id = m[3];
    const href = type === "i" ? `initiative.html?id=${id}` : `profil.html?id=${id}`;
    parts.push(`<a href="${href}" class="mention-link">@${_escM(nom)}</a>`);
    last = m.index + m[0].length;
  }
  if (last < rawText.length) parts.push(_escTxt(rawText.slice(last)));
  return parts.join("");
}

/* Échappe le texte ordinaire (préserve les sauts de ligne → <br>) */
function _escTxt(s) {
  return String(s||"")
    .replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;")
    .replace(/\n/g,"<br>");
}

/* ================================================================
   FIL D'ACTUALITÉ — Compositeur riche + rendu enrichi
   ================================================================ */
/* ==============================================================
   INTERACTIONS SOCIALES — J'aime / Commenter / Partager / Republier
   ============================================================== */

window.toggleLike = async function(btn){
  const postId = btn.dataset.id;
  if(!postId){ alert("Connectez-vous pour réagir."); return; }
  const wasLiked = btn.classList.contains("liked");
  btn.classList.toggle("liked");
  const countEl = btn.querySelector(".like-count");
  const statEl  = document.getElementById("fp-likes-"+postId);
  const cur = parseInt(countEl?.textContent)||0;
  const next = wasLiked ? Math.max(0, cur-1) : cur+1;
  if(countEl) countEl.textContent = next;
  if(statEl)  statEl.textContent  = `❤️ ${next} J'aime`;
  btn.firstChild.textContent = wasLiked ? "🤍" : "❤️";
  btn.dataset.likes = next;
  try { await api("POST", `/fil/${postId}/react`, { type:"like" }); } catch{}
};

window.toggleComments = async function(postId, triggerBtn){
  const section = document.getElementById("cmt-section-"+postId);
  if(!section) return;
  if(section.style.display !== "none"){
    section.style.display = "none";
    return;
  }
  section.style.display = "block";
  section.innerHTML = `<div style="padding:12px;color:#9CA3AF;font-size:13px;">Chargement…</div>`;
  try {
    const data = await api("GET", `/fil/${postId}/commentaires`);
    renderCommentsSection(postId, data.commentaires || []);
  } catch(e){
    section.innerHTML = `<div style="padding:12px;color:#EF4444;">Erreur de chargement.</div>`;
  }
};

function renderCommentsSection(postId, commentaires){
  const section = document.getElementById("cmt-section-"+postId);
  if(!section) return;
  const cmtsHtml = commentaires.map(c => {
    const av = c.photo_url
      ? `<img src="${escH(c.photo_url)}" style="width:32px;height:32px;border-radius:50%;object-fit:cover;">`
      : photoAvatar(c.auteur_nom||"?", 32);
    return `<div class="cmt-item">
      <div class="cmt-av">${av}</div>
      <div class="cmt-bubble">
        <strong class="cmt-nom">${escH(c.auteur_nom||"Anonyme")}</strong>${c.certif ? " " + badgeCertif(c.certif, { small: true }) : ""}
        <span class="cmt-date">${fmtDateGlobal(c.created_at)}</span>
        <div class="cmt-text">${escH(c.contenu)}</div>
      </div>
    </div>`;
  }).join("");

  section.innerHTML = `
    <div class="cmt-list">${cmtsHtml || '<div class="cmt-empty">Soyez le premier à commenter…</div>'}</div>
    <div class="cmt-form">
      <textarea class="cmt-input" id="cmt-inp-${postId}" placeholder="Écrire un commentaire…" rows="2"></textarea>
      <button class="cmt-send" onclick="submitComment(${postId})">Publier</button>
    </div>`;

  // Autofocus
  const inp = document.getElementById("cmt-inp-"+postId);
  if(inp) setTimeout(()=>inp.focus(), 50);
}

window.submitComment = async function(postId){
  const inp = document.getElementById("cmt-inp-"+postId);
  if(!inp) return;
  const text = inp.value.trim();
  if(!text) return;
  inp.disabled = true;
  try {
    const data = await api("POST", `/fil/${postId}/commentaires`, { contenu: text });
    inp.value = "";
    // Met à jour le compteur
    const countEl = document.getElementById("cmt-count-"+postId);
    if(countEl) countEl.textContent = parseInt(countEl.textContent||"0")+1;
    // Recharge la section
    const fresh = await api("GET", `/fil/${postId}/commentaires`);
    renderCommentsSection(postId, fresh.commentaires||[]);
  } catch(e){
    alert("Erreur lors de la publication du commentaire.");
  } finally {
    if(inp) inp.disabled = false;
  }
};

window.openShareModal = function(postId){
  const existing = document.getElementById("share-modal");
  if(existing) existing.remove();
  const url = `${location.origin}/fil-actualite.html#fp-${postId}`;
  const modal = document.createElement("div");
  modal.id = "share-modal";
  modal.className = "social-modal-overlay";
  modal.innerHTML = `
    <div class="social-modal">
      <button class="social-modal-close" onclick="document.getElementById('share-modal').remove()">✕</button>
      <h3>Partager cette publication</h3>
      <div class="share-url-box">
        <input type="text" id="share-url-inp" value="${escH(url)}" readonly>
        <button onclick="navigator.clipboard.writeText('${escH(url)}').then(()=>{document.getElementById('share-copied').style.display='inline'})">Copier</button>
      </div>
      <span id="share-copied" style="display:none;color:#10B981;font-size:13px;">✓ Lien copié !</span>
      <div class="share-btns">
        <a class="share-btn share-wa" href="https://wa.me/?text=${encodeURIComponent('Découvrez cette publication Diaspo\'Actif : '+url)}" target="_blank" rel="noopener">
          WhatsApp
        </a>
        <a class="share-btn share-li" href="https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(url)}" target="_blank" rel="noopener">
          LinkedIn
        </a>
        <a class="share-btn share-tw" href="https://twitter.com/intent/tweet?url=${encodeURIComponent(url)}&text=${encodeURIComponent('Publication sur Diaspo\'Actif')}" target="_blank" rel="noopener">
          Twitter / X
        </a>
      </div>
    </div>`;
  document.body.appendChild(modal);
  modal.addEventListener("click", e => { if(e.target===modal) modal.remove(); });
};

/* Partage générique par e-mail / message / WhatsApp (2026-09-29, demande explicite : "un bouton
   de partage qui permettra de transférer un compte intéressant à une personne par mail ou
   message ou whatsapp") — distinct d'openShareModal() ci-dessus (spécifique aux publications du
   fil, WhatsApp/LinkedIn/Twitter) : ici les 3 canaux explicitement demandés plutôt que les
   réseaux sociaux. Générique (url + titre en paramètres) pour être réutilisable ailleurs qu'à
   l'annuaire si besoin, pas câblé en dur sur une initiative. */
window.openShareUrlModal = function(url, titre){
  document.getElementById("share-url-modal")?.remove();
  const message = titre ? `${titre} — ${url}` : url;
  const modal = document.createElement("div");
  modal.id = "share-url-modal";
  modal.className = "social-modal-overlay";
  modal.innerHTML = `
    <div class="social-modal">
      <button class="social-modal-close" onclick="document.getElementById('share-url-modal').remove()">✕</button>
      <h3>↗ Partager${titre ? " « " + escH(titre) + " »" : ""}</h3>
      <div class="share-url-box">
        <input type="text" id="share-url-modal-inp" value="${escH(url)}" readonly>
        <button onclick="navigator.clipboard.writeText('${escH(url)}').then(()=>{const s=document.getElementById('share-url-modal-copied'); if(s) s.style.display='inline'})">Copier</button>
      </div>
      <span id="share-url-modal-copied" style="display:none;color:#10B981;font-size:13px;">✓ Lien copié !</span>
      <div class="share-btns">
        <a class="share-btn share-wa" href="https://wa.me/?text=${encodeURIComponent(message)}" target="_blank" rel="noopener">💬 WhatsApp</a>
        <a class="share-btn share-email" href="mailto:?subject=${encodeURIComponent(titre || 'À découvrir sur Diaspo\'Actif')}&body=${encodeURIComponent(message)}">✉️ E-mail</a>
        <a class="share-btn share-sms" href="sms:?body=${encodeURIComponent(message)}">💬 Message</a>
      </div>
    </div>`;
  document.body.appendChild(modal);
  modal.addEventListener("click", e => { if(e.target===modal) modal.remove(); });
};

window.openRepostModal = function(postId){
  const existing = document.getElementById("repost-modal");
  if(existing) existing.remove();
  const modal = document.createElement("div");
  modal.id = "repost-modal";
  modal.className = "social-modal-overlay";
  modal.innerHTML = `
    <div class="social-modal">
      <button class="social-modal-close" onclick="document.getElementById('repost-modal').remove()">✕</button>
      <h3>🔁 Republier</h3>
      <p style="font-size:13px;color:#6B7280;margin:0 0 12px;">La publication réapparaîtra dans votre fil avec votre commentaire.</p>
      <textarea id="repost-comment-inp" class="cmt-input" placeholder="Ajouter un commentaire (optionnel)…" rows="3" style="width:100%;"></textarea>
      <div style="display:flex;gap:10px;margin-top:12px;">
        <button class="cmt-send" style="flex:1;" onclick="submitRepost(${postId})">Republier</button>
        <button class="fp-btn" style="flex:0 0 auto;padding:8px 16px;" onclick="document.getElementById('repost-modal').remove()">Annuler</button>
      </div>
      <div id="repost-feedback" style="margin-top:8px;font-size:13px;"></div>
    </div>`;
  document.body.appendChild(modal);
  modal.addEventListener("click", e => { if(e.target===modal) modal.remove(); });
  setTimeout(()=>{ const t=document.getElementById("repost-comment-inp"); if(t) t.focus(); }, 50);
};

window.submitRepost = async function(postId){
  const inp = document.getElementById("repost-comment-inp");
  const fb  = document.getElementById("repost-feedback");
  const commentaire = inp ? inp.value.trim() : "";
  if(fb) fb.innerHTML = `<span style="color:#6B7280;">Publication en cours…</span>`;
  try {
    await api("POST", `/fil/${postId}/republier`, { commentaire });
    if(fb) fb.innerHTML = `<span style="color:#10B981;">✓ Republié ! La publication apparaît maintenant dans votre fil.</span>`;
    setTimeout(()=>{ document.getElementById("repost-modal")?.remove(); }, 1500);
  } catch(e){
    if(fb) fb.innerHTML = `<span style="color:#EF4444;">Erreur lors de la republication.</span>`;
  }
};

async function initFilActualite(){
  const el = document.getElementById("feed-list");
  if(!el) return;
  // Si posts.js est chargé, il gère le fil — on cède la place
  if(window.Posts) return;

  const CATS = ["Diaspora","Entrepreneuriat","Investissement","Culture","Initiatives citoyennes","Formation","Santé","Technologie","Agriculture","Autre"];
  const TYPE_ICONS = { texte:"📝", article:"📰", photo:"📷", video:"🎥", article_video:"🎬" };
  let posts = [];
  let currentFilter = "Tous";
  let me = null;

  // --- CHARGEMENT INITIAL ---
  let filMeta = { suivis_users: [], suivis_initiatives: [] };
  try {
    [{ posts }, me, filMeta] = await Promise.all([
      api("GET","/fil?mode=tous"),
      fetchCurrentUser().catch(()=>null),
      api("GET","/fil/meta").catch(()=>({ suivis_users:[], suivis_initiatives:[] }))
    ]);
  } catch(e) {
    el.innerHTML = `<div class="empty">Impossible de contacter le serveur.</div>`;
    return;
  }
  let suivis_users = new Set(filMeta.suivis_users||[]);
  let suivis_initiatives = new Set(filMeta.suivis_initiatives||[]);

  // ============================================================
  // COMPOSITEUR RICHE
  // ============================================================
  const pubBox = document.getElementById("fil-publish");
  if(pubBox){
    if(!me){
      pubBox.innerHTML = `<div class="notice" style="margin:0;">
        <a href="login.html">Connectez-vous</a> pour publier sur le fil.
      </div>`;
    } else {
      // Inject composer styles once
      if(!document.getElementById("composer-style")){
        const st = document.createElement("style");
        st.id = "composer-style";
        st.textContent = `
.composer { background:#fff; border-radius:14px; overflow:hidden; }
.composer-trigger {
  display:flex; align-items:center; gap:12px;
  padding:14px 16px; cursor:pointer;
}
.composer-trigger .ct-av {
  width:42px; height:42px; border-radius:50%; flex-shrink:0; overflow:hidden;
}
.composer-trigger .ct-ph {
  flex:1; background:#F3F4F6; border-radius:99px; padding:10px 16px;
  font-size:14px; color:#9CA3AF; border:1px solid #E5E7EB;
  cursor:pointer; text-align:left; transition:border-color .2s;
}
.composer-trigger .ct-ph:hover { border-color:#6B7280; }
.composer-type-bar {
  display:flex; border-top:1px solid #F3F4F6; padding:4px 8px;
}
.ctype-btn {
  flex:1; display:flex; align-items:center; justify-content:center; gap:5px;
  padding:9px 4px; border:none; background:none; cursor:pointer;
  font-size:12px; font-weight:700; color:#6B7280; border-radius:8px;
  transition:all .18s;
}
.ctype-btn:hover, .ctype-btn.active { background:#EEF2FF; color:#4338CA; }

/* Formulaire plein */
.composer-form {
  padding:16px; border-top:1px solid #F3F4F6; display:none;
}
.composer-form.open { display:block; }
.composer-head {
  display:flex; align-items:center; gap:10px; margin-bottom:12px;
}
.composer-head .ch-av { width:40px; height:40px; border-radius:50%; flex-shrink:0; overflow:hidden; }
.composer-head .ch-name { font-weight:700; font-size:14px; }
.composer-head .ch-cat select {
  margin-left:8px; font-size:12px; border:1px solid #E5E7EB;
  border-radius:6px; padding:4px 8px; background:#F9FAFB;
}
.comp-ta {
  width:100%; box-sizing:border-box; border:none; font-size:15px;
  font-family:inherit; line-height:1.6; resize:none; outline:none;
  min-height:80px; color:#111827; background:transparent;
}
.article-titre-inp {
  width:100%; box-sizing:border-box; font-size:18px; font-weight:700;
  border:none; border-bottom:2px solid #E5E7EB; outline:none; padding:4px 0;
  margin-bottom:12px; font-family:inherit; color:#111827; background:transparent;
}
.article-titre-inp::placeholder { color:#D1D5DB; }
.comp-media-zone {
  border:2px dashed #E5E7EB; border-radius:10px; padding:28px;
  text-align:center; cursor:pointer; transition:all .2s; margin-bottom:12px;
  position:relative;
}
.comp-media-zone:hover { border-color:#4338CA; background:#EEF2FF; }
.comp-media-zone input[type=file] {
  position:absolute; inset:0; opacity:0; cursor:pointer; width:100%; height:100%;
}
.comp-media-zone .mz-icon { font-size:32px; margin-bottom:8px; display:block; }
.comp-media-zone .mz-label { font-size:13px; color:#6B7280; }
.comp-preview { margin-bottom:12px; position:relative; }
.comp-preview img, .comp-preview video {
  width:100%; max-height:360px; object-fit:cover; border-radius:10px; display:block;
}
.comp-preview .prev-del {
  position:absolute; top:8px; right:8px; background:rgba(0,0,0,.5); color:#fff;
  border:none; border-radius:50%; width:28px; height:28px; cursor:pointer;
  font-size:14px; display:flex; align-items:center; justify-content:center;
}
.comp-video-info {
  background:#F0FDF4; border:1px solid #BBF7D0; border-radius:8px;
  padding:10px 14px; margin-bottom:12px; font-size:13px; color:#15803D;
}
.comp-video-err {
  background:#FEF2F2; border:1px solid #FECACA; border-radius:8px;
  padding:10px 14px; margin-bottom:12px; font-size:13px; color:#DC2626;
}
.composer-actions {
  display:flex; align-items:center; justify-content:space-between;
  padding-top:12px; border-top:1px solid #F3F4F6; margin-top:12px;
}
.comp-charcount { font-size:12px; color:#9CA3AF; }
.comp-charcount.warn { color:#F59E0B; }
.comp-charcount.over { color:#EF4444; }
.btn-publish {
  background:#4338CA; color:#fff; border:none; border-radius:8px;
  padding:9px 24px; font-size:14px; font-weight:700; cursor:pointer;
  transition:background .18s;
}
.btn-publish:hover { background:#3730A3; }
.btn-publish:disabled { background:#C7D2FE; cursor:not-allowed; }
.comp-cancel {
  background:none; border:1px solid #E5E7EB; border-radius:8px;
  padding:9px 14px; font-size:13px; cursor:pointer; color:#6B7280;
}
/* POST CARDS RICHES */
.feed-post { background:#fff; border-radius:14px; margin-bottom:14px; overflow:hidden; border:1px solid #E5E7EB; }
.fp-head { display:flex; align-items:flex-start; gap:12px; padding:14px 16px 10px; }
.fp-av { width:44px; height:44px; border-radius:50%; flex-shrink:0; overflow:hidden; }
.fp-meta { flex:1; min-width:0; }
.fp-nom { font-weight:700; font-size:14px; color:#0D1B2A; }
.fp-sub { font-size:12px; color:#9CA3AF; margin-top:2px; }
.fp-cat { background:#EEF2FF; color:#4338CA; border-radius:99px; padding:3px 10px; font-size:11px; font-weight:700; white-space:nowrap; }
.fp-body { padding:0 16px 12px; }
.fp-text { font-size:14px; color:#374151; line-height:1.65; white-space:pre-wrap; margin:0 0 10px; }
.fp-img { width:100%; max-height:420px; object-fit:cover; display:block; margin-bottom:2px; }
.fp-video { width:100%; max-height:420px; border-radius:0; display:block; background:#000; }
.fp-article-titre { font-size:18px; font-weight:800; color:#0D1B2A; margin:0 0 8px; line-height:1.3; }
.fp-article-body { font-size:14px; color:#374151; line-height:1.7; white-space:pre-wrap; }
.fp-article-more { color:#4338CA; font-size:13px; font-weight:700; cursor:pointer; margin-top:6px; display:inline-block; }
.fp-stats { padding:6px 16px; font-size:12px; color:#9CA3AF; display:flex; gap:14px; border-top:1px solid #F3F4F6; }
.fp-actions { display:flex; border-top:1px solid #F3F4F6; }
.fp-btn {
  flex:1; display:flex; align-items:center; justify-content:center; gap:5px;
  padding:10px 4px; font-size:13px; font-weight:600; color:#6B7280;
  background:none; border:none; cursor:pointer; border-radius:0; transition:all .18s;
}
.fp-btn:hover { background:#F9FAFB; color:#4338CA; }
.fp-btn.liked { color:#EF4444; }
.fp-btn.saved  { color:#F59E0B; }
/* Commentaires */
.fp-comments-section { border-top:1px solid #F3F4F6; }
.cmt-list { padding:12px 16px 4px; display:flex; flex-direction:column; gap:10px; }
.cmt-empty { font-size:13px; color:#9CA3AF; font-style:italic; }
.cmt-item { display:flex; gap:10px; align-items:flex-start; }
.cmt-av { flex-shrink:0; }
.cmt-bubble { background:#F9FAFB; border-radius:12px; padding:8px 12px; flex:1; }
.cmt-nom { font-size:13px; color:#111827; }
.cmt-date { font-size:11px; color:#9CA3AF; margin-left:8px; }
.cmt-text { font-size:13px; color:#374151; margin-top:3px; white-space:pre-wrap; }
.cmt-form { display:flex; gap:8px; align-items:flex-end; padding:8px 16px 12px; }
.cmt-input { flex:1; border:1px solid #E5E7EB; border-radius:10px; padding:8px 12px; font-size:13px; resize:none; font-family:inherit; }
.cmt-input:focus { outline:none; border-color:#4338CA; }
.cmt-send { background:#4338CA; color:#fff; border:none; border-radius:10px; padding:8px 16px; font-size:13px; font-weight:600; cursor:pointer; white-space:nowrap; }
.cmt-send:hover { background:#3730A3; }
/* Modals Partager / Republier */
.social-modal-overlay { position:fixed; inset:0; background:rgba(0,0,0,.45); z-index:9000; display:flex; align-items:center; justify-content:center; padding:16px; }
.social-modal { background:#fff; border-radius:16px; padding:24px; width:100%; max-width:420px; position:relative; box-shadow:0 20px 60px rgba(0,0,0,.2); }
.social-modal h3 { margin:0 0 12px; font-size:17px; color:#111827; }
.social-modal-close { position:absolute; top:14px; right:14px; background:none; border:none; font-size:18px; cursor:pointer; color:#6B7280; line-height:1; }
.share-url-box { display:flex; gap:8px; margin-bottom:6px; }
.share-url-box input { flex:1; border:1px solid #E5E7EB; border-radius:8px; padding:7px 10px; font-size:12px; color:#374151; }
.share-url-box button { background:#4338CA; color:#fff; border:none; border-radius:8px; padding:7px 14px; font-size:13px; font-weight:600; cursor:pointer; }
.share-btns { display:flex; gap:10px; margin-top:14px; }
.share-btn { flex:1; text-align:center; padding:10px 6px; border-radius:10px; font-size:13px; font-weight:600; text-decoration:none; }
.share-wa { background:#25D366; color:#fff; }
.share-li { background:#0077B5; color:#fff; }
.share-tw { background:#1DA1F2; color:#fff; }
/* Badges source */
.fp-source-badge { font-size:10.5px; font-weight:700; border-radius:20px; padding:2px 8px; display:inline-flex; align-items:center; gap:3px; }
.fp-src-suivi   { background:#EEF2FF; color:#4338CA; }
.fp-src-pop     { background:#FEF3C7; color:#D97706; }
.fp-src-art     { background:#F0FDF4; color:#059669; }
.fp-author-banner { position:relative; }
.fp-author-banner .fp-source-badge { position:absolute; top:8px; right:12px; }
/* Bouton Suivre */
.fp-follow-btn {
  font-size:12px; font-weight:700; padding:4px 12px; border-radius:99px; cursor:pointer;
  border:1.5px solid #4338CA; background:transparent; color:#4338CA; transition:all .18s;
  white-space:nowrap;
}
.fp-follow-btn:hover { background:#4338CA; color:#fff; }
.fp-follow-btn.following { background:#F3F4F6; border-color:#D1D5DB; color:#6B7280; }
.fp-follow-btn.following:hover { background:#FEE2E2; border-color:#EF4444; color:#EF4444; }
.fp-head-right { display:flex; flex-direction:column; align-items:flex-end; gap:6px; flex-shrink:0; }
.fp-repost-header { display:flex; align-items:center; flex-wrap:wrap; gap:6px; }
/* Conseil fil vide */
.fil-conseil { background:#EEF2FF; border-radius:12px; padding:20px 24px; font-size:14px; color:#4338CA; text-align:center; margin:16px 0; }
/* Repost */
.fp-repost { border-left:3px solid #4338CA; }
.fp-repost-header { padding:10px 16px 4px; font-size:13px; color:#6B7280; display:flex; align-items:center; gap:8px; }
.fp-repost-comment { padding:6px 16px 10px; font-size:14px; color:#111827; white-space:pre-wrap; }
.fp-repost-card { margin:0 12px 12px; border:1px solid #E5E7EB; border-radius:12px; overflow:hidden; }
.fp-stats-orig { border-top:none; padding:4px 12px 8px; font-size:12px; }
.fp-stat-cmts { cursor:pointer; }
.fp-stat-cmts:hover { color:#4338CA; }
/* Bannière auteur + localisation */
.fp-author-banner {
  height:72px; width:100%; position:relative; flex-shrink:0;
}
.fp-type-badge {
  position:absolute; bottom:8px; left:14px;
  background:rgba(0,0,0,.38); color:#fff; border-radius:20px;
  padding:2px 10px; font-size:11px; font-weight:700; backdrop-filter:blur(4px);
}
.fp-av-link { display:block; flex-shrink:0; }
.fp-nom-link { color:#0D1B2A; text-decoration:none; }
.fp-nom-link:hover { text-decoration:underline; }
.fp-titre-pro { font-size:12px; color:#6B7280; margin-top:1px; }
.fp-sub-row { display:flex; flex-wrap:wrap; gap:8px; align-items:center; margin-top:4px; }
.fp-loc, .fp-orig, .fp-date { font-size:11.5px; color:#9CA3AF; }
.fp-loc { color:#374151; font-weight:500; }
.fp-orig { color:#059669; font-weight:500; }
.fp-author-bio { font-size:12.5px; color:#6B7280; padding:0 16px 8px; font-style:italic; line-height:1.5; }
.fp-bio-snippet { /* inline within fp-author-bio */ }
/* Widget Profils à découvrir */
.pdc-wrapper { background:#fff; border-radius:14px; border:1px solid #E5E7EB; margin-bottom:16px; overflow:hidden; }
.pdc-header { display:flex; align-items:baseline; justify-content:space-between; padding:14px 16px 10px; border-bottom:1px solid #F3F4F6; }
.pdc-title { font-size:14px; font-weight:800; color:#0D1B2A; }
.pdc-sub { font-size:11.5px; color:#9CA3AF; }
.pdc-scroll { display:flex; gap:12px; overflow-x:auto; padding:14px 14px 16px; scroll-snap-type:x mandatory; scrollbar-width:thin; }
.pdc-scroll::-webkit-scrollbar { height:4px; }
.pdc-scroll::-webkit-scrollbar-thumb { background:#E5E7EB; border-radius:4px; }
.pdc-card { flex:0 0 200px; scroll-snap-align:start; border:1px solid #F3F4F6; border-radius:12px; overflow:hidden; background:#FAFAFA; transition:box-shadow .18s; }
.pdc-card:hover { box-shadow:0 4px 16px rgba(0,0,0,.1); }
.pdc-banner { height:80px; width:100%; }
.pdc-av { margin:-28px auto 0; width:56px; height:56px; border-radius:50%; overflow:hidden; border:3px solid #fff; display:flex; align-items:center; justify-content:center; background:#E5E7EB; position:relative; z-index:1; }
.pdc-av img { width:100%; height:100%; object-fit:cover; }
.pdc-body { padding:10px 12px 14px; text-align:center; }
.pdc-nom { display:block; font-weight:700; font-size:13.5px; color:#0D1B2A; text-decoration:none; margin-bottom:2px; }
.pdc-nom:hover { text-decoration:underline; }
.pdc-titre { font-size:11.5px; color:#6B7280; margin-bottom:4px; }
.pdc-loc { font-size:11px; color:#374151; font-weight:500; margin-bottom:2px; }
.pdc-orig { font-size:11px; color:#059669; font-weight:600; margin-bottom:6px; }
.pdc-bio { font-size:11.5px; color:#6B7280; line-height:1.45; margin-bottom:8px; text-align:left; }
.pdc-btn { display:block; background:#4338CA; color:#fff; border-radius:8px; padding:6px 0; font-size:12px; font-weight:700; text-align:center; text-decoration:none; transition:background .18s; }
.pdc-btn:hover { background:#3730A3; }
        `;
        document.head.appendChild(st);
      }

      let currentType = "texte";
      let mediaDataUrl = null;
      let mediaFile    = null;
      let videoDuree   = null;
      let videoErreur  = false;
      const MAX_CHARS  = 3000;
      let _mentionPicker = null;

      pubBox.innerHTML = `
<div class="composer card">
  <div class="composer-trigger">
    <div class="ct-av">${photoAvatar(me.nom, 42, 'user', me.photo_url)}</div>
    <button class="ct-ph" id="comp-open-btn">Que souhaitez-vous partager ?</button>
  </div>
  <div class="composer-type-bar">
    <button class="ctype-btn active" data-t="texte">📝 Texte</button>
    <button class="ctype-btn" data-t="article">📰 Article</button>
    <button class="ctype-btn" data-t="photo">📷 Photo</button>
    <button class="ctype-btn" data-t="video">🎥 Vidéo</button>
  </div>
  <div class="composer-form" id="comp-form">
    <div class="composer-head">
      <div class="ch-av">${photoAvatar(me.nom, 40, 'user', me.photo_url)}</div>
      <div>
        <div class="ch-name">${me.nom}</div>
        <div class="ch-cat">
          Catégorie :
          <select id="comp-cat">
            ${CATS.map(c=>`<option value="${c}">${c}</option>`).join("")}
          </select>
        </div>
      </div>
    </div>
    <div id="comp-article-titre-wrap" style="display:none">
      <input class="article-titre-inp" id="comp-article-titre" placeholder="Titre de votre article…" maxlength="200">
    </div>
    <textarea class="comp-ta" id="comp-ta" placeholder="Exprimez-vous…" maxlength="${MAX_CHARS}"></textarea>
    <div id="comp-media-wrap"></div>
    <div class="composer-actions">
      <div class="comp-charcount" id="comp-cc">0 / ${MAX_CHARS}</div>
      <div style="display:flex;gap:8px;">
        <button class="comp-cancel" id="comp-cancel">Annuler</button>
        <button class="btn-publish" id="comp-submit" disabled>Publier</button>
      </div>
    </div>
  </div>
</div>`;

      function attachMentionPicker() {
        if (_mentionPicker) _mentionPicker.destroy();
        const ta = document.getElementById("comp-ta");
        if (ta) _mentionPicker = new MentionPicker(ta);
      }

      function switchType(t) {
        currentType  = t;
        mediaDataUrl = null; mediaFile = null; videoDuree = null; videoErreur = false;
        pubBox.querySelectorAll(".ctype-btn").forEach(b=>b.classList.toggle("active", b.dataset.t===t));
        document.getElementById("comp-form").classList.add("open");
        const articleWrap = document.getElementById("comp-article-titre-wrap");
        articleWrap.style.display = t==="article" ? "block" : "none";
        document.getElementById("comp-ta").placeholder =
          t==="texte"   ? "Partagez une idée… Tapez @ pour mentionner quelqu'un (max 3 000 car.)" :
          t==="article" ? "Rédigez le corps de votre article ici… Tapez @ pour mentionner" :
          t==="photo"   ? "Décrivez votre photo… Tapez @ pour mentionner (facultatif)" :
                          "Décrivez votre vidéo… Tapez @ pour mentionner (facultatif)";
        renderMediaZone();
        checkSubmit();
        attachMentionPicker();
      }

      function renderMediaZone() {
        const wrap = document.getElementById("comp-media-wrap");
        if(currentType === "texte" || currentType === "article") { wrap.innerHTML=""; return; }
        if(mediaDataUrl) {
          wrap.innerHTML = `<div class="comp-preview">
            ${currentType==="photo"
              ? `<img src="${mediaDataUrl}" alt="Aperçu">`
              : `<video src="${mediaDataUrl}" controls class="fp-video" style="border-radius:10px;"></video>`}
            <button class="prev-del" onclick="clearMedia()">✕</button>
          </div>
          ${videoDuree ? `<div class="comp-video-info">✅ Durée : ${Math.floor(videoDuree/60)}min ${Math.round(videoDuree%60)}s — dans la limite autorisée (2 min)</div>` : ""}
          ${videoErreur ? `<div class="comp-video-err">⛔ Vidéo trop longue — maximum 2 minutes autorisé</div>` : ""}`;
        } else {
          const accept = currentType==="photo" ? "image/*" : "video/*";
          const icon   = currentType==="photo" ? "📷" : "🎥";
          const label  = currentType==="photo" ? "Cliquez ou glissez une photo (JPG, PNG, GIF, WebP)" : "Cliquez ou glissez une vidéo (MP4, WebM — max 2 min)";
          wrap.innerHTML = `<div class="comp-media-zone" id="comp-dropzone">
            <input type="file" accept="${accept}" id="comp-file-inp">
            <span class="mz-icon">${icon}</span>
            <div class="mz-label">${label}</div>
          </div>`;
          document.getElementById("comp-file-inp").addEventListener("change", handleFileSelect);
        }
      }

      window.clearMedia = function() {
        mediaDataUrl=null; mediaFile=null; videoDuree=null; videoErreur=false;
        renderMediaZone(); checkSubmit();
      };

      function handleFileSelect(e) {
        const file = e.target.files[0];
        if(!file) return;
        mediaFile = file;
        const reader = new FileReader();
        reader.onload = ev => {
          mediaDataUrl = ev.target.result;
          if(currentType==="video") {
            const vid = document.createElement("video");
            vid.src = mediaDataUrl;
            vid.addEventListener("loadedmetadata", () => {
              videoDuree = vid.duration;
              videoErreur = vid.duration > 120;
              renderMediaZone(); checkSubmit();
            });
          } else {
            renderMediaZone(); checkSubmit();
          }
        };
        reader.readAsDataURL(file);
      }

      function checkSubmit() {
        const ta    = document.getElementById("comp-ta");
        const titre = document.getElementById("comp-article-titre");
        const btn   = document.getElementById("comp-submit");
        const cc    = document.getElementById("comp-cc");
        const len   = (ta?.value||"").length;
        if(cc){ cc.textContent=`${len} / ${MAX_CHARS}`; cc.className="comp-charcount"+(len>MAX_CHARS*0.9?" warn":"")+(len>MAX_CHARS?" over":""); }
        let ok = false;
        if(currentType==="texte")   ok = len > 0 && len <= MAX_CHARS;
        if(currentType==="article") ok = (titre?.value||"").trim().length > 0;
        if(currentType==="photo")   ok = !!mediaDataUrl;
        if(currentType==="video")   ok = !!mediaDataUrl && !videoErreur;
        if(btn) btn.disabled = !ok;
      }

      document.getElementById("comp-ta")?.addEventListener("input", checkSubmit);
      document.getElementById("comp-article-titre")?.addEventListener("input", checkSubmit);

      document.getElementById("comp-open-btn")?.addEventListener("click", ()=>{
        document.getElementById("comp-form").classList.add("open");
        const ta = document.getElementById("comp-ta");
        ta.focus();
        attachMentionPicker();
      });

      pubBox.querySelectorAll(".ctype-btn").forEach(b=>{
        b.addEventListener("click", ()=>switchType(b.dataset.t));
      });

      document.getElementById("comp-cancel")?.addEventListener("click", ()=>{
        document.getElementById("comp-form").classList.remove("open");
        document.getElementById("comp-ta").value="";
        if(document.getElementById("comp-article-titre")) document.getElementById("comp-article-titre").value="";
        mediaDataUrl=null; mediaFile=null; videoDuree=null; videoErreur=false;
        renderMediaZone(); checkSubmit();
      });

      document.getElementById("comp-submit")?.addEventListener("click", async ()=>{
        const btn  = document.getElementById("comp-submit");
        const ta   = document.getElementById("comp-ta");
        const cat  = document.getElementById("comp-cat").value;
        const titre = (document.getElementById("comp-article-titre")?.value||"").trim();
        btn.disabled=true; btn.textContent="Publication…";

        const payload = {
          pub_type: currentType,
          categorie: cat,
          contenu: ta.value.trim(),
        };
        if(currentType==="article"){ payload.article_titre=titre; payload.article_contenu=ta.value.trim(); }
        try {
          if((currentType==="photo"||currentType==="video") && mediaDataUrl) {
            const ext = mediaFile?.name?.split(".").pop() || (currentType==="video"?"mp4":"jpg");
            const up = await api("POST","/upload",{ data: mediaDataUrl, nom: mediaFile?.name || `media.${ext}` });
            payload.media_url = up.url;
            if(currentType==="video") payload.video_duree = Math.round(videoDuree);
          }
        } catch(upErr) { /* si upload échoue, on envoie sans media */ }

        try {
          const res = await api("POST","/fil", payload);
          // Prépend le nouveau post
          if(res.post){
            const np = { ...res.post, reactions:{} };
            posts.unshift(np);
          }
          // Reset
          ta.value="";
          if(document.getElementById("comp-article-titre")) document.getElementById("comp-article-titre").value="";
          mediaDataUrl=null; mediaFile=null; videoDuree=null; videoErreur=false;
          document.getElementById("comp-form").classList.remove("open");
          renderMediaZone();
          render(currentFilter);
        } catch(err){
          alert(err.message||"Erreur lors de la publication.");
        } finally {
          btn.disabled=false; btn.textContent="Publier";
        }
      });
    }
  }

  // ============================================================
  // RENDU DES POSTS
  // ============================================================
  function fmtDate(str){
    try{ return new Date(str.replace(" ","T")+"Z").toLocaleDateString("fr-FR",{day:"numeric",month:"short",year:"numeric"}); }
    catch{ return str||""; }
  }

  // Palettes banner par thème (ou fallback selon nom)
  const THEME_BANNERS = {
    ocean:  "linear-gradient(135deg,#1a6985 0%,#2ab7ca 100%)",
    foret:  "linear-gradient(135deg,#2d6a4f 0%,#74c69d 100%)",
    soleil: "linear-gradient(135deg,#e07b00 0%,#ffd166 100%)",
    violet: "linear-gradient(135deg,#5a2d82 0%,#c77dff 100%)",
    terre:  "linear-gradient(135deg,#7b3f00 0%,#c8903f 100%)",
    nuit:   "linear-gradient(135deg,#1a1a2e 0%,#4a4e8c 100%)",
  };
  function themeGradient(theme, nom){
    if(THEME_BANNERS[theme]) return THEME_BANNERS[theme];
    // Fallback déterministe basé sur initiale
    const idx = (nom||"?").charCodeAt(0) % Object.keys(THEME_BANNERS).length;
    return Object.values(THEME_BANNERS)[idx];
  }

  function buildAuthorHeader(p, opts = {}){
    const { compact = false } = opts;
    const prof   = p.auteur_profil || {};
    const nom    = p.auteur_nom || "Anonyme";
    const banner = prof.banner_url
      ? `url('${escH(prof.banner_url)}') center/cover no-repeat`
      : themeGradient(prof.theme_couleur, nom);
    const sz     = compact ? 38 : 52;
    const avHtml = prof.photo_url
      ? `<img src="${escH(prof.photo_url)}" alt="${escH(nom)}" style="width:${sz}px;height:${sz}px;border-radius:50%;object-fit:cover;border:3px solid #fff;">`
      : photoAvatar(nom, sz);
    const locParts  = [prof.ville, prof.pays].filter(Boolean);
    const locHtml   = locParts.length ? `<span class="fp-loc">📍 ${escH(locParts.join(", "))}</span>` : "";
    const origHtml  = prof.nationalite1 ? `<span class="fp-orig">🌍 ${escH(prof.nationalite1)}</span>` : "";
    const titreHtml = !compact && (prof.titre_pro || prof.situation_pro)
      ? `<div class="fp-titre-pro">${escH(prof.titre_pro || prof.situation_pro)}</div>` : "";
    const bioHtml   = !compact && prof.bio
      ? `<div class="fp-bio-snippet">${escH(prof.bio.slice(0,100))}${prof.bio.length>100?"…":""}</div>` : "";
    const typeIcon  = TYPE_ICONS[p.pub_type||p.type] || "📝";
    const typeLabel = escH((p.pub_type||p.type||"Publication") === "article_video" ? "article vidéo" : (p.pub_type||p.type||"Publication"));

    return { banner, avHtml, locHtml, origHtml, titreHtml, bioHtml, nom, typeIcon, typeLabel };
  }

  function buildPostBody(p){
    let mediaHtml = "";
    if(p.media_type==="image" && p.media_url)
      mediaHtml = `<img class="fp-img" src="${escH(p.media_url)}" alt="Photo" loading="lazy">`;
    else if(p.media_type==="video" && p.media_url)
      mediaHtml = `<video class="fp-video" src="${escH(p.media_url)}" controls preload="metadata"></video>`;

    let bodyHtml = "";
    if((p.pub_type==="article"||p.type==="article") && p.article_titre){
      const txt     = p.article_contenu || p.contenu || "";
      const preview = txt.length > 300 ? txt.slice(0,300)+"…" : txt;
      bodyHtml = `<h3 class="fp-article-titre">${escH(p.article_titre)}</h3>
        <div class="fp-article-body" id="art-body-${p.id}">${renderMentions(preview)}</div>
        ${txt.length>300?`<span class="fp-article-more" onclick="expandArticleMention(${p.id},this,${JSON.stringify(txt)})">Lire la suite →</span>`:""}`;
    } else {
      const text    = p.contenu || "";
      const preview = text.length > 400 ? text.slice(0,400)+"…" : text;
      bodyHtml = `<div class="fp-text">${renderMentions(preview)}${text.length>400?`<span class="fp-article-more" onclick="expandTextMention(${p.id},this,${JSON.stringify(text)})"> Lire la suite →</span>`:""}</div>`;
    }
    return { mediaHtml, bodyHtml };
  }

  function sourceBadge(source){
    if(source==="suivi")     return `<span class="fp-source-badge fp-src-suivi">👥 Suivi</span>`;
    if(source==="populaire") return `<span class="fp-source-badge fp-src-pop">🔥 Populaire</span>`;
    if(source==="article")   return `<span class="fp-source-badge fp-src-art">📰 À la une</span>`;
    return "";
  }

  function followBtn(auteurId, opts){
    if(!opts?.me || auteurId === opts?.me?.id || !auteurId) return "";
    const isSuivi = opts?.suivis_users?.has(auteurId);
    return `<button class="fp-follow-btn${isSuivi?" following":""}" data-user-id="${auteurId}">${isSuivi?"✓ Suivi":"+ Suivre"}</button>`;
  }

  function renderPost(p, opts){
    const isRepost = (p.pub_type === "repost" || p.type === "repost");

    // --- Repost : affichage dédié ---
    if(isRepost && p.original_post){
      const nom    = p.auteur_nom || "Anonyme";
      const av     = (p.auteur_profil||{}).photo_url
        ? `<img src="${escH(p.auteur_profil.photo_url)}" style="width:28px;height:28px;border-radius:50%;object-fit:cover;vertical-align:middle;">`
        : photoAvatar(nom, 28);
      const { banner, avHtml, locHtml, origHtml, titreHtml, typeIcon, typeLabel, bioHtml } = buildAuthorHeader(p.original_post);
      const orig = p.original_post;
      const { mediaHtml, bodyHtml } = buildPostBody(orig);
      const origNom    = orig.auteur_nom || "Anonyme";
      const origLikes  = (orig.reactions&&orig.reactions.like)||0;

      return `<div class="feed-post fp-repost" id="fp-${p.id}">
        <div class="fp-repost-header">
          ${sourceBadge(p.source)}
          ${av} <strong>${escH(nom)}</strong> a republié · <span class="fp-date">${fmtDate(p.created_at)}</span>
          ${followBtn(p.auteur_id, opts)}
        </div>
        ${p.repost_commentaire ? `<div class="fp-repost-comment">${escH(p.repost_commentaire)}</div>` : ""}
        <div class="fp-repost-card">
          <div class="fp-author-banner" style="background:${banner};">
            <span class="fp-type-badge">${typeIcon} ${typeLabel}</span>
          </div>
          <div class="fp-head">
            <a href="profil.html?id=${orig.auteur_id||''}" class="fp-av-link">${avHtml}</a>
            <div class="fp-meta">
              <div class="fp-nom"><a href="profil.html?id=${orig.auteur_id||''}" class="fp-nom-link">${escH(origNom)}</a></div>
              ${titreHtml}
              <div class="fp-sub-row">${locHtml}${origHtml}<span class="fp-date">🕐 ${fmtDate(orig.created_at)}</span></div>
            </div>
            <span class="fp-cat">${escH(orig.categorie||"")}</span>
          </div>
          ${bioHtml ? `<div class="fp-author-bio">${bioHtml}</div>` : ""}
          ${mediaHtml ? `<div>${mediaHtml}</div>` : ""}
          <div class="fp-body">${bodyHtml}</div>
          <div class="fp-stats fp-stats-orig">
            <span>❤️ ${origLikes} J'aime</span>
          </div>
        </div>
        <div class="fp-actions">
          <button class="fp-btn feed-react${p.user_a_aime?" liked":""}" data-id="${p.id}" data-likes="${(p.reactions&&p.reactions.like)||0}" onclick="toggleLike(this)">
            ${p.user_a_aime?"❤️":"🤍"} <span class="like-count">${(p.reactions&&p.reactions.like)||0}</span>
          </button>
          <button class="fp-btn" onclick="toggleComments(${p.id},this)">💬 <span id="cmt-count-${p.id}">${p.nb_commentaires||0}</span></button>
          <button class="fp-btn" onclick="openShareModal(${p.id})">↗️ Partager</button>
          <button class="fp-btn" onclick="openRepostModal(${p.id})">🔁 Republier</button>
        </div>
        <div class="fp-comments-section" id="cmt-section-${p.id}" style="display:none;"></div>
      </div>`;
    }

    // --- Post normal ---
    const likes  = (p.reactions&&p.reactions.like)||0;
    const nbCmts = p.nb_commentaires || 0;
    const { banner, avHtml, locHtml, origHtml, titreHtml, bioHtml, nom, typeIcon, typeLabel } = buildAuthorHeader(p);
    const { mediaHtml, bodyHtml } = buildPostBody(p);
    const postCertifBadge = p.auteur_certif ? badgeCertif(p.auteur_certif, { small: true }) : "";
    const postAccredBadges = (p.auteur_accreditations||[]).map(a =>
      a === 'mobilisation_active'
        ? `<span style="display:inline-flex;align-items:center;gap:2px;padding:1px 6px;border-radius:99px;font-size:10px;font-weight:700;background:#fef3c7;color:#92400e;border:1px solid #f59e0b;">📢</span>`
        : `<span style="display:inline-flex;align-items:center;gap:2px;padding:1px 6px;border-radius:99px;font-size:10px;font-weight:700;background:#dbeafe;color:#1e40af;border:1px solid #3b82f6;">💼</span>`
    ).join(" ");

    return `<div class="feed-post" id="fp-${p.id}">
      <div class="fp-author-banner" style="background:${banner};">
        <span class="fp-type-badge">${typeIcon} ${typeLabel}</span>
        ${sourceBadge(p.source)}
      </div>
      <div class="fp-head">
        <a href="profil.html?id=${p.auteur_id||''}" class="fp-av-link">${avHtml}</a>
        <div class="fp-meta">
          <div class="fp-nom"><a href="profil.html?id=${p.auteur_id||''}" class="fp-nom-link">${escH(nom)}</a>${postCertifBadge ? " " + postCertifBadge : ""}${postAccredBadges ? " " + postAccredBadges : ""}</div>
          ${titreHtml}
          <div class="fp-sub-row">${locHtml}${origHtml}<span class="fp-date">🕐 ${fmtDate(p.created_at)}</span></div>
        </div>
        <div class="fp-head-right">
          <span class="fp-cat">${escH(p.categorie||"")}</span>
          ${followBtn(p.auteur_id, opts)}
        </div>
      </div>
      ${bioHtml ? `<div class="fp-author-bio">${bioHtml}</div>` : ""}
      ${mediaHtml ? `<div>${mediaHtml}</div>` : ""}
      <div class="fp-body">${bodyHtml}</div>
      <div class="fp-stats">
        <span id="fp-likes-${p.id}">❤️ ${likes} J'aime</span>
        <span class="fp-stat-cmts" onclick="toggleComments(${p.id},null)" style="cursor:pointer;">💬 <span id="cmt-count-${p.id}">${nbCmts}</span> commentaire${nbCmts!==1?"s":""}</span>
      </div>
      <div class="fp-actions">
        <button class="fp-btn feed-react${p.user_a_aime?" liked":""}" data-id="${p.id}" data-likes="${likes}" onclick="toggleLike(this)">
          ${p.user_a_aime?"❤️":"🤍"} <span class="like-count">${likes}</span>
        </button>
        <button class="fp-btn" onclick="toggleComments(${p.id},this)">💬 Commenter</button>
        <button class="fp-btn" onclick="openShareModal(${p.id})">↗️ Partager</button>
        <button class="fp-btn" onclick="openRepostModal(${p.id})">🔁 Republier</button>
      </div>
      <div class="fp-comments-section" id="cmt-section-${p.id}" style="display:none;"></div>
    </div>`;
  }

  window.expandArticleMention = function(id,btn,raw){
    const el2=document.getElementById("art-body-"+id);
    if(el2){ el2.innerHTML=renderMentions(raw); btn.remove(); }
  };
  window.expandTextMention = function(id,btn,raw){
    const p=btn.closest(".fp-text");
    if(p){ p.innerHTML=renderMentions(raw); }
  };

  // Profils fictifs riches pour remplir le widget même sur DB vide
  const DEMO_PROFILES = [
    { id:null, nom:"Amara Diallo", titre_pro:"Entrepreneur · Fintech", ville:"Paris", pays:"France",
      nationalite1:"Guinéenne", bio:"Fondateur de PayDiaspo, solution de transfert d'argent dédiée aux diasporas africaines.",
      theme_couleur:"ocean", banner_url:"https://picsum.photos/seed/amara2026/400/120", photo_url:null },
    { id:null, nom:"Fatou Sène", titre_pro:"Médecin · Santé publique", ville:"Lyon", pays:"France",
      nationalite1:"Sénégalaise", bio:"Coordinatrice du programme Santé Diaspora — accès aux soins pour les migrants.",
      theme_couleur:"foret", banner_url:"https://picsum.photos/seed/fatou2026/400/120", photo_url:null },
    { id:null, nom:"Kofi Mensah", titre_pro:"Ingénieur logiciel · Tech4Africa", ville:"Londres", pays:"Royaume-Uni",
      nationalite1:"Ghanéenne", bio:"Développe des outils numériques pour connecter la diaspora ghanéenne aux opportunités locales.",
      theme_couleur:"violet", banner_url:"https://picsum.photos/seed/kofi2026/400/120", photo_url:null },
    { id:null, nom:"Marie-Claire Nkosi", titre_pro:"Enseignante · Éducation", ville:"Bruxelles", pays:"Belgique",
      nationalite1:"Congolaise (RDC)", bio:"Militante pour l'accès à l'éducation bilingue et la valorisation des cultures africaines en Europe.",
      theme_couleur:"soleil", banner_url:"https://picsum.photos/seed/marie2026/400/120", photo_url:null },
    { id:null, nom:"Ibrahim Touré", titre_pro:"Agriculteur · Agri-Tech", ville:"Marseille", pays:"France",
      nationalite1:"Malienne", bio:"Développe des coopératives agricoles reliant les producteurs maliens à la diaspora européenne.",
      theme_couleur:"terre", banner_url:"https://picsum.photos/seed/ibrahim2026/400/120", photo_url:null },
    { id:null, nom:"Awa Camara", titre_pro:"Juriste · Droits des migrants", ville:"Berlin", pays:"Allemagne",
      nationalite1:"Burkinabè", bio:"Avocate spécialisée en droit de l'immigration et accès aux droits pour les diasporas africaines.",
      theme_couleur:"nuit", banner_url:"https://picsum.photos/seed/awa2026/400/120", photo_url:null },
  ];

  function renderProfileCard(u){
    const nom    = u.nom || "Profil";
    const banner = u.banner_url
      ? `url('${u.banner_url}') center/cover no-repeat`
      : themeGradient(u.theme_couleur, nom);
    const avHtml = u.photo_url
      ? `<img src="${escH(u.photo_url)}" style="width:64px;height:64px;border-radius:50%;object-fit:cover;border:3px solid #fff;" alt="${escH(nom)}">`
      : photoAvatar(nom, 64);
    const profUrl = u.id ? `profil.html?id=${u.id}` : "#";
    return `<div class="pdc-card">
      <div class="pdc-banner" style="background:${banner};"></div>
      <div class="pdc-av">${avHtml}</div>
      <div class="pdc-body">
        <a href="${profUrl}" class="pdc-nom">${escH(nom)}</a>
        ${u.titre_pro ? `<div class="pdc-titre">${escH(u.titre_pro)}</div>` : ""}
        ${u.ville||u.pays ? `<div class="pdc-loc">📍 ${escH([u.ville,u.pays].filter(Boolean).join(", "))}</div>` : ""}
        ${u.nationalite1 ? `<div class="pdc-orig">🌍 ${escH(u.nationalite1)}</div>` : ""}
        ${u.bio ? `<div class="pdc-bio">${escH(u.bio.slice(0,90))}${u.bio.length>90?"…":""}</div>` : ""}
        <a href="${profUrl}" class="pdc-btn">Voir le profil</a>
      </div>
    </div>`;
  }

  async function buildProfilesWidget(){
    let profiles = DEMO_PROFILES;
    try {
      const data = await api("GET", "/fil/profiles");
      if(data.profiles && data.profiles.length) {
        // Fusionner: vrais profils d'abord, puis compléter avec DEMO_PROFILES
        const real = data.profiles.filter(u => u.ville || u.pays || u.nationalite1 || u.bio);
        profiles = [...real, ...DEMO_PROFILES].slice(0, 6);
      }
    } catch{}
    return `<div class="pdc-wrapper">
      <div class="pdc-header">
        <span class="pdc-title">👥 Profils à découvrir</span>
        <span class="pdc-sub">Membres actifs de la diaspora</span>
      </div>
      <div class="pdc-scroll">${profiles.map(renderProfileCard).join("")}</div>
    </div>`;
  }

  // Modes du fil → boutons filtres
  const MODE_MAP = {
    "Tous":       "tous",
    "Suivis":     "suivis",
    "Populaires": "populaires",
    "Articles":   "articles",
    "Texte":      "texte",
    "Photos":     "photos",
    "Vidéos":     "videos",
  };

  async function loadMode(mode){
    el.innerHTML = `<div class="empty" style="padding:32px;text-align:center;">Chargement…</div>`;
    try {
      // Modes filtrés côté serveur
      if(["suivis","populaires","articles"].includes(mode)){
        const data = await api("GET", `/fil?mode=${mode}`);
        posts = data.posts || [];
        if(data.conseil){
          el.innerHTML = `<div class="fil-conseil">${escH(data.conseil)}</div>`;
          return;
        }
      } else if(mode !== "tous"){
        // Filtres locaux sur les posts déjà chargés (texte/photos/videos)
        const typeMap = { texte:"texte", photos:"photo", videos:"video" };
        const t = typeMap[mode]||mode;
        posts = posts.filter(p => (p.pub_type||p.type||"").toLowerCase() === t);
      }
      render();
    } catch(e){
      el.innerHTML = `<div class="empty">Erreur de chargement.</div>`;
    }
  }

  // Cache des partenaires pour le fil
  let _poFeedCache = null;
  async function getPoFeed() {
    if (_poFeedCache !== null) return _poFeedCache;
    try {
      const d = await fetch('/api/partenaires/carousel?limit=6', { credentials:'include' }).then(r=>r.json());
      _poFeedCache = d.partenaires || [];
    } catch(e) { _poFeedCache = []; }
    return _poFeedCache;
  }

  function renderPoSponsoredPost(p) {
    const nom = [p.prenom, p.nom].filter(Boolean).join(' ') || p.nom || '—';
    const domaines = (p.domaines_expertise || []).slice(0,2).join(' · ');
    const desc = stripRichTags(p.slogan || p.description_complete || p.bio || '');
    return `<div class="po-feed-card" onclick="window.location.href='profil.html?id=${p.user_id}';fetch('/api/partenaires/${p.id}/impression',{method:'POST',credentials:'include',headers:{'Content-Type':'application/json'},body:JSON.stringify({event_type:'profile_visit',source:'feed'})})">
      <div class="po-feed-header">
        <div class="po-feed-avatar">${p.photo_url?`<img src="${p.photo_url}" alt="${nom}">`:(nom.charAt(0)||'?').toUpperCase()}</div>
        <div class="po-feed-meta">
          <div class="po-feed-nom">${nom} <span class="po-feed-badge">🏅 Partenaire Officiel Diaspo'Actif</span></div>
          ${domaines?`<div class="po-feed-dom">${domaines}</div>`:''}
        </div>
        <span class="po-feed-sponsored">Recommandé</span>
      </div>
      ${p.banner_url?`<div style="height:140px;overflow:hidden;border-radius:8px;margin:10px 0;"><img src="${p.banner_url}" style="width:100%;height:100%;object-fit:cover;" alt=""></div>`:''}
      ${desc?`<div class="po-feed-desc">${desc.slice(0,200)}${desc.length>200?'…':''}</div>`:''}
      <div class="po-feed-actions" onclick="event.stopPropagation()">
        <a href="profil.html?id=${p.user_id}" class="po-feed-btn-primary" onclick="fetch('/api/partenaires/${p.id}/impression',{method:'POST',credentials:'include',headers:{'Content-Type':'application/json'},body:JSON.stringify({event_type:'click',source:'feed'})})">Découvrir →</a>
        <a href="messagerie.html?user=${p.user_id}" class="po-feed-btn-secondary" onclick="fetch('/api/partenaires/${p.id}/impression',{method:'POST',credentials:'include',headers:{'Content-Type':'application/json'},body:JSON.stringify({event_type:'contact',source:'feed'})})">💬 Contacter</a>
      </div>
    </div>`;
  }

  function render(){
    if(!posts.length){
      el.innerHTML = `<div class="empty">Aucune publication pour ce fil.</div>`;
      return;
    }
    const INSERT_AT = 3;
    const PO_EVERY  = 8; // injecter 1 post sponsorisé toutes les 8 publications
    let html = "";
    let poIdx = 0;
    posts.forEach((p, i) => {
      html += renderPost(p, { suivis_users, me });
      if(i === INSERT_AT - 1) html += `<div id="profiles-widget-slot"></div>`;
      // Injection post sponsorisé
      if(i > 0 && (i + 1) % PO_EVERY === 0) html += `<div class="po-feed-slot" data-po-idx="${poIdx++}"></div>`;
    });
    if(posts.length < INSERT_AT) html += `<div id="profiles-widget-slot"></div>`;
    el.innerHTML = html;

    const slot = document.getElementById("profiles-widget-slot");
    if(slot) buildProfilesWidget().then(html => { slot.outerHTML = html; });

    // Remplir les slots partenaires
    getPoFeed().then(partners => {
      if (!partners.length) return;
      document.querySelectorAll('.po-feed-slot').forEach(slot => {
        const idx = parseInt(slot.dataset.poIdx || 0);
        const p = partners[idx % partners.length];
        if (p) { slot.outerHTML = renderPoSponsoredPost(p); }
      });
    });
  }

  const bar = document.getElementById("feed-filter-bar");
  if(bar){
    bar.querySelectorAll("button").forEach(b=>{
      b.addEventListener("click", async ()=>{
        bar.querySelectorAll("button").forEach(x=>x.classList.remove("active"));
        b.classList.add("active");
        const mode = MODE_MAP[b.dataset.type] || b.dataset.type || "tous";
        currentFilter = mode;
        // Recharger depuis serveur si nécessaire
        if(["suivis","populaires","articles"].includes(mode)){
          await loadMode(mode);
        } else if(mode === "tous"){
          const data = await api("GET", "/fil?mode=tous").catch(()=>({ posts:[] }));
          posts = data.posts || [];
          render();
        } else {
          // filtre local sur pub_type
          const typeMap = { texte:"texte", photos:"photo", videos:"video" };
          const t = typeMap[mode]||mode;
          const data = await api("GET", "/fil?mode=tous").catch(()=>({ posts:[] }));
          posts = (data.posts||[]).filter(p => (p.pub_type||p.type||"").toLowerCase() === t);
          render();
        }
      });
    });
  }

  // Bouton Suivre/Ne plus suivre sur les posts (délégation d'événement)
  el.addEventListener("click", async e => {
    const btn = e.target.closest(".fp-follow-btn");
    if(!btn) return;
    if(!me){ alert("Connectez-vous pour suivre."); return; }
    const userId = Number(btn.dataset.userId);
    const isFollowing = suivis_users.has(userId);
    try {
      if(isFollowing){
        await api("DELETE", `/follow/${userId}`);
        suivis_users.delete(userId);
        btn.textContent = "+ Suivre";
        btn.classList.remove("following");
      } else {
        await api("POST", `/follow/${userId}`);
        suivis_users.add(userId);
        btn.textContent = "✓ Suivi";
        btn.classList.add("following");
      }
    } catch(e){ console.error(e); }
  });

  render();
}

/* ---------- Financements participatifs en cours ---------- */
function initCampagnes(){
  const el = document.getElementById("campagnes-list");
  if(!el || typeof CAMPAGNES_FINANCEMENT === "undefined") return;
  el.innerHTML = CAMPAGNES_FINANCEMENT.map(c=>{
    const pct = Math.min(100, Math.round((c.collecte / c.recherche) * 100));
    return `
    <div class="card" style="margin-bottom:14px;">
      <div class="flex-between">
        <h3 style="margin:0;">${c.projet}</h3>
        <span class="tag">${c.jours_restants} j restants</span>
      </div>
      <p style="margin:4px 0 10px;">Porté par ${c.porteur}</p>
      <div style="background:var(--bg);border-radius:20px;height:10px;overflow:hidden;margin-bottom:8px;">
        <div style="background:var(--orange);height:100%;width:${pct}%;"></div>
      </div>
      <div class="flex-between" style="font-size:12.5px;color:var(--muted);margin-bottom:10px;">
        <span><strong style="color:var(--navy);">${c.collecte.toLocaleString('fr-FR')} €</strong> collectés sur ${c.recherche.toLocaleString('fr-FR')} € (${pct}%)</span>
        <span>${c.contributeurs} contributeurs</span>
      </div>
      <button class="btn btn-orange btn-block">Contribuer</button>
    </div>`;
  }).join("");
}

/* ---------- Projets Diaspo'Actif en cours ---------- */
function initProjetsDiaspoActif(){
  const el = document.getElementById("projets-list");
  if(!el || typeof PROJETS_DIASPOACTIF === "undefined") return;
  el.innerHTML = PROJETS_DIASPOACTIF.map(p=>`
    <div class="card" style="margin-bottom:14px;">
      <div class="flex-between">
        <h3 style="margin:0;">${p.nom}</h3>
        <span class="feed-cat">${p.categorie}</span>
      </div>
      <div style="background:var(--bg);border-radius:20px;height:10px;overflow:hidden;margin:10px 0 6px;">
        <div style="background:var(--green);height:100%;width:${p.avancement}%;"></div>
      </div>
      <p style="margin:0 0 8px;font-size:12.5px;color:var(--muted);">Avancement : ${p.avancement}%</p>
      <p style="margin:0 0 8px;"><strong>Partenaires :</strong> ${p.partenaires.join(", ")}</p>
      <p style="margin:0;color:var(--muted);">${p.besoins}</p>
    </div>`).join("");
}

/* ---------- Régie publicitaire : diffusion d'une publicité approuvée sur un emplacement ---------- */
function trackAdClic(id){ fetch(`/api/ads/${id}/clic`, { method:"POST" }).catch(()=>{}); }

/* Relais publications en l'absence de publicité (2026-10-21, demande explicite : "en l'absence
   de publicité, affiche les publications et fais-les tourner") — remplace l'ancien mécanisme
   opt-in opts.fallbackHtml/data-ad-fallback (texte statique "Pourquoi Diaspo'Actif ?", dupliqué
   sur seulement 2 des 11 emplacements, les 9 autres se masquaient simplement). TOUT emplacement
   publicitaire vide affiche désormais un aperçu de publication réelle du fil, qui tourne toute
   seule. Les publications sont chargées UNE SEULE FOIS par page (cache module) et partagées par
   tous les emplacements vides, pour ne jamais multiplier les appels à /api/fil. */
let _daPubRelaisCache = null;
async function _daPubRelaisCharger(){
  if (_daPubRelaisCache) return _daPubRelaisCache;
  try {
    const r = await fetch('/api/fil?mode=tous&page=1&limit=20').then(x => x.json());
    /* id numérique uniquement : le mode "tous" peut aussi renvoyer des cartes de vitrine
       (ex. id "vc-vitrine-13-aff") qui n'ont pas de page fil-actualite.html?post=... dédiée. */
    _daPubRelaisCache = (r.posts || []).filter(p => p && /^\d+$/.test(String(p.id)) && (p.contenu || p.corps || p.medias));
  } catch (e) { _daPubRelaisCache = []; }
  return _daPubRelaisCache;
}
function _daPubRelaisTexte(s, n){
  s = String(s || '').replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\*\*/g, '').replace(/\s+/g, ' ').trim(); // ** = gras du fil, illisible tel quel
  return s.length > n ? s.slice(0, n - 1) + '…' : s;
}
async function afficherPublicationsRelais(el){
  if (el._pubRelaisActif) return; // déjà en rotation sur cet emplacement, pas de 2e minuteur
  const posts = await _daPubRelaisCharger();
  if (!posts.length) { el.style.display = "none"; return; }
  el._pubRelaisActif = true;
  let idx = Math.floor(Math.random() * posts.length);
  const rendre = () => {
    const p = posts[idx % posts.length]; idx++;
    el.innerHTML = _daPubRelaisCarte(p);
    el.style.display = "";
  };
  rendre();
  el._pubRelaisTimer = setInterval(rendre, 60000); // une publication par minute (demande explicite 2026-10-24 : 7 s était trop rapide)
}
/* Carte d'une publication du fil (relais en l'absence de publicité). Couleurs FIXES (2026-10-24, bug constaté sur l'annuaire) : la carte reprenait var(--surface) de la page — blanche sur l'annuaire — avec le texte clair hérité,
   d'où un nom d'auteur et un texte presque invisibles. Fond marine + texte clair explicites : lisible sur n'importe quelle page.
   Agrandie (2026-10-24, demande explicite : « agrandis les cartouches sans toucher à l'espace de l'annuaire, rends plus visible
   le contenu des publications ») — image/texte/auteur plus grands, pour mieux remplir la largeur de colonne existante (.ann-ad-col
   reste à 280-360px, inchangée : c'est la carte qui grandit EN HAUTEUR dedans, pas la colonne elle-même). */
function _daPubRelaisCarte(p){
  let media = null;
  try { const m0 = JSON.parse(p.medias || '[]')[0] || {}; media = (m0.type === 'video' || /\.(mp4|webm|mov|m3u8)(\?|$)/i.test(m0.url || '')) ? (m0.poster || null) : (m0.url || null); } catch (e) {}
  const texte = _daPubRelaisTexte(p.contenu || p.corps, 220);
  const photo = (p.auteur_profil && p.auteur_profil.photo_url) || '/assets/logo.png';
  /* Classes distinctes sur les DEUX <img> de cette carte (2026-10-28, bug réel : une règle CSS
     externe ciblant ".da-pub-rel img" — pensée pour l'image principale — s'appliquait aussi au
     petit avatar rond, l'étirant en ovale puisque seule la hauteur était forcée, jamais la
     largeur). "da-pub-rel-media" = l'image principale, "da-pub-rel-avatar" = l'avatar de
     l'auteur : toute règle externe doit viser l'une des deux, jamais un <img> générique. */
  return `<a class="da-pub-rel" href="fil-actualite.html?post=${p.id}" style="display:block;text-decoration:none;color:#E8ECF6;background:#101B33;border:1px solid rgba(227,192,110,.28);border-radius:14px;overflow:hidden;">
      ${media ? `<img class="da-pub-rel-media" src="${media}" onerror="this.remove()" style="width:100%;height:190px;object-fit:cover;display:block;">` : ""}
      <div style="padding:18px;">
        <div style="display:flex;align-items:center;gap:10px;margin-bottom:10px;">
          <img class="da-pub-rel-avatar" src="${photo}" style="width:34px;height:34px;border-radius:50%;object-fit:cover;flex-shrink:0;">
          <span style="font-size:14px;font-weight:700;color:#F3DC9B;">${escH(p.auteur_nom || "Diaspo'Actif")}</span>
        </div>
        <div style="font-size:15px;color:#DCE3F2;line-height:1.55;">${escH(texte)}</div>
      </div>
    </a>`;
}

/* Carte d'une publicité servie par /api/ads/servir. `visible` (colonnes à deux publicités) ajoute un liseré doré pour la détacher du fond. */
function _daAdCarteHtml(ad, visible){
  const clic = `onclick="trackAdClic(${ad.id})"`;
  return `<div style="display:flex;align-items:center;gap:14px;background:var(--surface);border:1px solid var(--border);border-radius:12px;padding:12px 16px;${visible ? 'box-shadow:0 0 0 1px rgba(227,192,110,.45);' : ''}">
      ${ad.media_type === "video"
        ? `<video src="${ad.media_url}" style="width:88px;height:64px;object-fit:cover;border-radius:8px;flex-shrink:0;" muted autoplay loop playsinline></video>`
        : `<img src="${ad.media_url}" alt="" style="width:88px;height:64px;object-fit:cover;border-radius:8px;flex-shrink:0;">`}
      <div style="flex:1;min-width:0;">
        <div style="font-size:10px;color:var(--muted);letter-spacing:.4px;text-transform:uppercase;margin-bottom:3px;">Sponsorisé</div>
        <div style="font-weight:700;font-size:14px;margin-bottom:2px;">${ad.titre}</div>
        ${ad.description ? `<div style="font-size:12px;color:var(--muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${ad.description}</div>` : ""}
      </div>
      ${ad.lien_url ? `<a href="${ad.lien_url}" target="_blank" rel="noopener sponsored" class="btn btn-orange" style="flex-shrink:0;font-size:13px;" ${clic}>${ad.cta}</a>` : ""}
    </div>`;
}

/* Colonnes à PLUSIEURS publicités (2026-10-24, demande explicite : « dans la colonne d'espace publicitaire affiche deux publicités, une en dessous
   de l'autre et bien visible, tu rafraîchiras chaque minute ») : data-ad-count="2" sur l'emplacement. Un seul appel serveur (?n=2) rend jusqu'à
   n publicités DISTINCTES ; s'il en manque, on complète avec des publications du fil (jamais de case vide). Le renouvellement chaque minute vient
   de data-ad-rotate (renderAllAdSlots) — pas de minuteur propre ici, donc rien qui écrase une publicité arrivée entre deux tours. */
let _daRelaisDepart = null;
async function renderAdSlotMulti(el, emplacement, n){
  /* data-ad-format="bandes" (2026-10-24, demande explicite : « trois bandes de cette même taille, les unes au-dessus des autres, remplacées chaque heure ») : n bannières
     empilées (la même carte que « banniere »). data-ad-fenetre = durée du lot : le serveur donne le MÊME lot à tous les visiteurs pendant toute la fenêtre
     (?fenetre=&n=), puis le suivant. Sans ce format : colonnes à plusieurs publicités (cartes étroites). */
  const bandes = el.dataset.adFormat === 'bandes';
  const fenetreMs = parseInt(el.dataset.adFenetre, 10) || 0;
  let ads = [];
  try {
    const r = await fetch(`/api/ads/servir?emplacement=${encodeURIComponent(emplacement)}&n=${n}${fenetreMs ? '&fenetre=' + fenetreMs : ''}`).then(x => x.json());
    ads = Array.isArray(r.ads) ? r.ads : (r.ad ? [r.ad] : []);
  } catch (e) { ads = []; }
  const cartes = ads.slice(0, n).map(a => bandes ? _daAdBanniereHtml(a) : _daAdCarteHtml(a, true));
  if (cartes.length < n) {
    const posts = await _daPubRelaisCharger();
    if (posts.length) {
      if (_daRelaisDepart === null) _daRelaisDepart = Math.floor(Math.random() * posts.length);
      const manque = Math.min(n - cartes.length, posts.length);
      for (let i = 0; i < manque; i++) cartes.push(_daPubRelaisCarte(posts[(_daRelaisDepart + i) % posts.length]));
      _daRelaisDepart = (_daRelaisDepart + manque) % posts.length;
    }
  }
  if (!cartes.length) { el.style.display = "none"; return; }
  el.innerHTML = cartes.join("");
  el.style.display = "flex"; el.style.flexDirection = "column"; el.style.gap = bandes ? "16px" : "12px";
}
/* Bannière « bien visible » (2026-10-24, demande explicite : « l'espace publicitaire en haut de l'annuaire, une publicité chaque heure, bien visible ») :
   data-ad-format="banniere" sur l'emplacement. Grande carte horizontale à fond marine fixe et liseré doré (lisible sur n'importe quelle page, comme la
   carte « publication » du même espace) : visuel large, mention « Sponsorisé », titre, description, bouton. Empilée sur téléphone. */
function _daAdBanniereCss(){
  if (document.getElementById('da-ad-ban-css')) return;
  const st = document.createElement('style'); st.id = 'da-ad-ban-css';
  st.textContent = `.da-ad-ban{display:flex;align-items:stretch;height:230px;background:#101B33;border:1.5px solid rgba(227,192,110,.6);border-radius:16px;overflow:hidden;box-shadow:0 0 0 4px rgba(227,192,110,.09),0 12px 32px rgba(0,0,0,.35);color:#E8ECF6;text-decoration:none}
.da-ad-ban-media{flex:0 0 42%;max-width:42%;align-self:stretch;height:100%;background:#0b1326;position:relative;overflow:hidden}
.da-ad-ban-media img,.da-ad-ban-media video{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;display:block}
.da-ad-ban-txt{flex:1;min-width:0;padding:22px 28px;display:flex;flex-direction:column;justify-content:center;gap:10px}
.da-ad-ban-tag{align-self:flex-start;background:#E3C06E;color:#101B33;font-size:11px;font-weight:800;letter-spacing:.08em;text-transform:uppercase;padding:3px 10px;border-radius:999px}
.da-ad-ban-titre{font-size:24px;font-weight:700;line-height:1.2;color:#fff;overflow-wrap:anywhere}
.da-ad-ban-desc{font-size:14.5px;line-height:1.5;color:#C5CFE2;display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden}
.da-ad-ban-cta{align-self:flex-start;margin-top:4px;background:#F26422;color:#fff;font-weight:700;font-size:15px;padding:11px 22px;border-radius:10px}
@media(max-width:680px){.da-ad-ban{flex-direction:column;height:auto}.da-ad-ban-media{flex:none;max-width:none;width:100%;height:190px}.da-ad-ban-txt{padding:16px 18px}.da-ad-ban-titre{font-size:20px}}`;
  document.head.appendChild(st);
}
function _daAdBanniereHtml(ad){
  _daAdBanniereCss();
  const a = s => escH(s).replace(/"/g, '&quot;');
  const lien = /^https?:\/\//i.test(String(ad.lien_url || '')) ? ad.lien_url : '';
  const media = ad.media_type === 'video'
    ? `<video src="${a(ad.media_url)}" muted autoplay loop playsinline></video>`
    : `<img src="${a(ad.media_url)}" alt="" onerror="this.remove()">`;
  const corps = `<div class="da-ad-ban-media">${media}</div>
    <div class="da-ad-ban-txt">
      <span class="da-ad-ban-tag">Sponsorisé</span>
      <div class="da-ad-ban-titre">${escH(ad.titre)}</div>
      ${ad.description ? `<div class="da-ad-ban-desc">${escH(ad.description)}</div>` : ''}
      ${lien ? `<span class="da-ad-ban-cta">${escH(ad.cta || 'Découvrir')} →</span>` : ''}
    </div>`;
  return lien
    ? `<a class="da-ad-ban" href="${a(lien)}" target="_blank" rel="noopener sponsored" onclick="trackAdClic(${Number(ad.id)})">${corps}</a>`
    : `<div class="da-ad-ban">${corps}</div>`;
}
async function renderAdSlot(containerId, emplacement, opts = {}){
  const el = document.getElementById(containerId);
  if (!el) return;
  /* Nombre de publicités selon la largeur (2026-10-24) : data-ad-count-large publicités à partir de data-ad-large-min px d'écran, data-ad-count en dessous. */
  const nbBase = parseInt(el.dataset.adCount, 10) || 1, nbGrand = parseInt(el.dataset.adCountLarge, 10) || 0;
  const nbAds = (nbGrand && window.innerWidth >= (parseInt(el.dataset.adLargeMin, 10) || 1700)) ? nbGrand : nbBase;
  if (nbAds > 1) return renderAdSlotMulti(el, emplacement, nbAds);
  /* data-ad-fenetre="<ms>" : une seule publicité pendant toute la fenêtre (ex. 3600000 = une heure), la même pour tous les visiteurs, puis la suivante
     (voir /api/ads/servir?fenetre=). Le renouvellement ne recharge QUE cet emplacement (renderAllAdSlots). */
  const fenetreMs = parseInt(el.dataset.adFenetre, 10) || 0;
  try {
    const r = await fetch(`/api/ads/servir?emplacement=${emplacement}${fenetreMs ? '&fenetre=' + fenetreMs : ''}`).then(x => x.json());
    if (!r.ad) { afficherPublicationsRelais(el); return; }
    const ad = r.ad;
    /* Une publicité arrive : le relais de publications de cet emplacement s'arrête, sinon son minuteur la recouvrirait dans la minute. */
    if (el._pubRelaisTimer) { clearInterval(el._pubRelaisTimer); el._pubRelaisTimer = null; el._pubRelaisActif = false; }
    el.innerHTML = el.dataset.adFormat === 'banniere' ? _daAdBanniereHtml(ad) : _daAdCarteHtml(ad);
    el.style.display = "";
  } catch(e) {
    afficherPublicationsRelais(el);
  }
}

/* data-ad-rotate="<ms>" (2026-09-29, demande explicite : "chaque minute, il y a une nouvelle
   publicité qui va s'afficher") — optionnel, sans effet sur les emplacements qui ne le déclarent
   pas. Le nouvel appel de /api/ads/servir à chaque tick choisit déjà une publicité au hasard
   parmi les actives (ORDER BY RANDOM() côté serveur) : un simple re-fetch périodique suffit à
   obtenir "une nouvelle" publicité sans logique de rotation dédiée. Si l'emplacement reste vide,
   afficherPublicationsRelais() tourne déjà de son côté (son propre minuteur, voir plus haut) —
   ce re-fetch ne fait alors que confirmer qu'il n'y a toujours pas de publicité, sans effet
   visible grâce au garde-fou _pubRelaisActif. */
function renderAllAdSlots(){
  /* Un emplacement à nombre variable est repeint une fois quand l'écran franchit son seuil (agrandissement, rotation d'une tablette…), pas à chaque pixel. */
  document.querySelectorAll("[data-ad-count-large]").forEach(el=>{
    if (!el.id) return;
    const seuil = parseInt(el.dataset.adLargeMin, 10) || 1700;
    let grand = window.innerWidth >= seuil, t = null;
    window.addEventListener("resize", () => { clearTimeout(t); t = setTimeout(() => { const g = window.innerWidth >= seuil; if (g !== grand) { grand = g; renderAdSlot(el.id, el.dataset.adEmplacement); } }, 250); });
  });
  document.querySelectorAll("[data-ad-emplacement]").forEach(el=>{
    if (!el.id) return;
    renderAdSlot(el.id, el.dataset.adEmplacement);
    const rotateMs = parseInt(el.dataset.adRotate, 10);
    if (rotateMs > 0) setInterval(() => renderAdSlot(el.id, el.dataset.adEmplacement), rotateMs);
    /* Fenêtre alignée sur l'horloge (2026-10-24) : la publicité change à l'heure PILE (pas une heure après l'arrivée du visiteur), et seul cet
       emplacement est repeint — jamais la page. Un onglet resté en arrière-plan (minuteurs ralentis) se remet à jour dès qu'on y revient. */
    const fenetreMs = parseInt(el.dataset.adFenetre, 10);
    if (fenetreMs > 0) {
      el._adFenetreNum = Math.floor(Date.now() / fenetreMs);
      const tour = () => { el._adFenetreNum = Math.floor(Date.now() / fenetreMs); renderAdSlot(el.id, el.dataset.adEmplacement); };
      setTimeout(() => { tour(); setInterval(tour, fenetreMs); }, fenetreMs - (Date.now() % fenetreMs) + 1500);
      document.addEventListener('visibilitychange', () => { if (!document.hidden && Math.floor(Date.now() / fenetreMs) !== el._adFenetreNum) tour(); });
    }
  });
}

/* ---------- Niveaux de confidentialité des données ---------- */
function initConfidentialite(){
  const el = document.getElementById("conf-list");
  if(!el || typeof CONFIDENTIALITE_NIVEAUX === "undefined") return;
  el.innerHTML = CONFIDENTIALITE_NIVEAUX.map(n => `
    <div class="conf-card ${n.classe}">
      <div class="conf-icon">${n.icone}</div>
      <h3>${n.niveau}</h3>
      <p>${n.description}</p>
      <ul>${n.champs.map(c => `<li>${c}</li>`).join("")}</ul>
    </div>`).join("");
}

/* ---------- Observatoire statistique de la diaspora (institutions) ---------- */
function initObservatoire(){
  const el = document.getElementById("observatoire-pays");
  if(!el || typeof OBSERVATOIRE_DIASPORA === "undefined") return;
  const seuil = SEUIL_CONFIDENTIALITE_OBSERVATOIRE;
  const maskOrShow = (n) => n < seuil ? `&lt; ${seuil} (masqué pour confidentialité)` : n.toLocaleString('fr-FR');

  const o = OBSERVATOIRE_DIASPORA;
  document.getElementById("observatoire-total").textContent = o.total.toLocaleString('fr-FR');
  document.getElementById("observatoire-porteurs").textContent = o.porteurs_projets.toLocaleString('fr-FR');
  document.getElementById("observatoire-entrepreneurs").textContent = o.entrepreneurs.toLocaleString('fr-FR');
  document.getElementById("observatoire-investisseurs").textContent = o.investisseurs.toLocaleString('fr-FR');
  document.getElementById("observatoire-etudiants").textContent = o.etudiants.toLocaleString('fr-FR');

  el.innerHTML = o.par_pays.map(p => `
    <div class="flex-between" style="padding:8px 0;border-bottom:1px solid var(--border);">
      <strong>${p.pays}</strong>
      <span>${maskOrShow(p.membres)} membres</span>
    </div>
    ${p.villes.map(v => `
      <div class="flex-between" style="padding:4px 0 4px 18px;color:var(--muted);font-size:12.5px;">
        <span>↳ ${v.ville}</span>
        <span>${maskOrShow(v.membres)}</span>
      </div>`).join("")}
  `).join("");

  function renderBars(containerId, items, labelKey){
    const c = document.getElementById(containerId);
    if(!c) return;
    const max = Math.max(...items.map(i=>i.membres));
    c.innerHTML = items.map(i => `
      <div style="margin-bottom:8px;">
        <div class="flex-between" style="font-size:12.5px;margin-bottom:3px;"><span>${i[labelKey]}</span><span>${maskOrShow(i.membres)}</span></div>
        <div style="background:var(--bg);border-radius:20px;height:8px;overflow:hidden;">
          <div style="background:var(--orange);height:100%;width:${Math.round((i.membres/max)*100)}%;"></div>
        </div>
      </div>`).join("");
  }
  renderBars("observatoire-secteur", o.par_secteur, "secteur");
  renderBars("observatoire-age", o.par_age, "tranche");
  renderBars("observatoire-etudes", o.par_niveau_etudes, "niveau");
}

/* ---------- Aperçu agrégé d'un envoi ciblé (institutions, démo) ---------- */
function initApercuCiblage(){
  const el = document.getElementById("apercu-ciblage");
  if(!el || typeof ENVOI_CIBLE_EXEMPLE === "undefined") return;
  const e = ENVOI_CIBLE_EXEMPLE;
  el.innerHTML = `
    <div class="stat-card"><div class="num">${e.destinataires}</div><div class="label">Destinataires correspondant aux critères</div></div>
    <div class="stat-card"><div class="num">${e.taux_ouverture}%</div><div class="label">Taux d'ouverture</div></div>
    <div class="stat-card"><div class="num">${e.taux_participation}%</div><div class="label">Taux de participation</div></div>
    <div class="stat-card"><div class="num">${e.reponses}</div><div class="label">Réponses obtenues</div></div>
  `;
}

/* ---------- Profil Utilisateur consolidé (rendu générique, sections optionnelles) ---------- */
function renderProfilUtilisateur(vm){
  const el = document.getElementById("profil-page");
  if(!el || !vm) return;

  const tagList = (arr) => (arr||[]).map(x => `<span class="tag">${x}</span>`).join("");
  const champList = (arr) => `<ul style="margin:8px 0 0;padding-left:18px;color:var(--muted);font-size:13px;">${(arr||[]).map(x=>`<li>${x}</li>`).join("")}</ul>`;

  const sections = [];

  sections.push(`
    <div class="card" style="margin-bottom:20px;">
      <div class="flex-between" style="align-items:flex-start;flex-wrap:wrap;gap:14px;">
        <div style="display:flex;gap:14px;align-items:center;">
          <div class="avatar" style="width:64px;height:64px;font-size:22px;">${photoAvatar(vm.nom, 64, 'user', vm.photo_url)}</div>
          <div>
            <h2 style="margin:0 0 4px;">${vm.nom} ${vm.verifie ? '<span class="tag" style="background:#E7F4EE;color:var(--green);border-color:#cdeede;">✅ Profil vérifié</span>' : ''}</h2>
            <p style="margin:0;color:var(--muted);">${vm.statut_professionnel || ""}${vm.ville ? " · "+vm.ville : ""}</p>
          </div>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          <button class="btn btn-sm btn-outline">Envoyer un message</button>
          <button class="btn btn-sm btn-outline">Collaborer</button>
          <button class="btn btn-sm btn-outline">Suivre</button>
        </div>
      </div>
      <div class="notice" style="margin-top:14px;">⚠️ Les nationalités déclarées ne sont pas affichées publiquement.</div>
    </div>`);

  if(vm.profession){
    const pr = vm.profession;
    sections.push(`
    <div class="card" style="margin-bottom:20px;">
      <h3>Profil professionnel</h3>
      <div class="grid grid-2" style="margin-top:10px;">
        ${pr.situation ? `<p><strong>Situation :</strong> ${pr.situation}</p>` : ""}
        ${pr.niveau_etudes ? `<p><strong>Niveau d'études :</strong> ${pr.niveau_etudes}</p>` : ""}
        ${pr.secteur ? `<p><strong>Secteur d'activité :</strong> ${pr.secteur}</p>` : ""}
        ${pr.linkedin ? `<p><strong>LinkedIn :</strong> ${pr.linkedin}</p>` : ""}
        ${pr.entreprise ? `<p><strong>Entreprise :</strong> ${pr.entreprise}</p>` : ""}
        ${pr.pays_siege ? `<p><strong>Pays du siège social :</strong> ${pr.pays_siege}</p>` : ""}
        ${pr.activite_pays_origine ? `<p><strong>Activité dans le pays d'origine :</strong> ${pr.activite_pays_origine}</p>` : ""}
      </div>
      ${pr.recherche ? `<p style="margin-top:10px;"><strong>Recherche actuellement :</strong></p><div style="margin-top:6px;">${tagList(pr.recherche)}</div>` : ""}
    </div>`);
  }

  if(vm.projet){
    const pj = vm.projet;
    sections.push(`
    <div class="card" style="margin-bottom:20px;">
      <h3>Projets & initiatives</h3>
      ${pj.presentation ? `<p style="margin-top:8px;">${pj.presentation}</p>` : ""}
      <div class="grid grid-2" style="margin-top:10px;">
        ${pj.secteurs ? `<p><strong>Secteurs concernés :</strong> ${pj.secteurs.join(", ")}</p>` : ""}
        ${pj.localisation ? `<p><strong>Localisation de l'initiative :</strong> ${pj.localisation}</p>` : ""}
        ${pj.nationalite_unique !== undefined ? `<p><strong>Option Nationalité Unique :</strong> ${pj.nationalite_unique ? "☑ Oui" : "☐ Non"}</p>` : ""}
        ${pj.nationalite_ciblee ? `<p><strong>Nationalité ciblée :</strong> ${pj.nationalite_ciblee} <span style="color:var(--muted);font-size:11.5px;">(non visible publiquement, sert au ciblage)</span></p>` : ""}
        ${pj.emplois_envisages ? `<p><strong>Emplois envisagés :</strong> ${pj.emplois_envisages}</p>` : ""}
        ${pj.investissement_previsionnel ? `<p><strong>Investissement prévisionnel :</strong> ${pj.investissement_previsionnel}</p>` : ""}
        ${pj.financement_recherche ? `<p><strong>Financement recherché :</strong> ${pj.financement_recherche}</p>` : ""}
      </div>
      ${pj.stade ? `<p style="margin-top:10px;"><strong>Stade d'avancement :</strong></p><div style="margin-top:6px;">${tagList(pj.stade)}</div>` : ""}
      ${pj.moyens_paiement ? `<p style="margin-top:10px;"><strong>Moyens de paiement acceptés :</strong></p><div style="margin-top:6px;">${tagList(pj.moyens_paiement)}</div>` : ""}
      ${pj.impact ? `
      <div class="stat-row" style="margin-top:16px;">
        <div class="stat-card"><div class="num">${pj.impact.emplois_prevus}</div><div class="label">Emplois prévus</div></div>
        <div class="stat-card"><div class="num">${pj.impact.pays_cible}</div><div class="label">Pays ciblé</div></div>
        <div class="stat-card"><div class="num">${pj.impact.investissement_estime}</div><div class="label">Investissement estimé</div></div>
      </div>` : ""}
    </div>`);
  }

  if(vm.motivations || vm.attentes){
    sections.push(`
    <div class="card" style="margin-bottom:20px;">
      <h3>Motivations & attentes</h3>
      <div class="grid grid-2" style="margin-top:10px;">
        <div><p style="font-weight:700;font-size:13px;">Motivations</p>${champList(vm.motivations)}</div>
        <div><p style="font-weight:700;font-size:13px;">Attentes</p>${champList(vm.attentes)}</div>
      </div>
    </div>`);
  }

  if(vm.nationalites || vm.localisation){
    sections.push(`
    <div class="card" style="margin-bottom:20px;">
      <h3>Localisation & nationalités déclarées</h3>
      ${vm.localisation ? `<div class="tags" style="margin:10px 0;">
        <span class="tag">📍 ${vm.localisation.ville || ""}</span>
        <span class="tag">📍 ${vm.localisation.region || ""}</span>
        <span class="tag">📍 ${vm.localisation.pays || ""}</span>
      </div>` : ""}
      ${vm.nationalites ? vm.nationalites.map(n=>`
        <div class="nat-card">
          <div class="nat-flag">🌍</div>
          <div class="meta"><h4>${n.pays}</h4><p>Justificatif : ${n.document}</p></div>
          <span class="statut-pill ${n.statut.includes('Vérifiée') ? 'statut-verifiee' : 'statut-attente'}">${n.statut}</span>
        </div>`).join("") : ""}
    </div>`);
  }

  if(vm.activite){
    const ac = vm.activite;
    const badgeInfo = (typeof BADGES_ENGAGEMENT !== "undefined" && BADGES_ENGAGEMENT.find(b => b.niveau === ac.badge)) || { icone: "🥉", label: "Contributeur Bronze" };
    sections.push(`
    <div class="card" style="margin-bottom:20px;">
      <h3>Activité Diaspo'Actif</h3>
      <div class="stat-row" style="margin-top:10px;">
        <div class="stat-card"><div class="num">${ac.finance_projets ?? 0}</div><div class="label">Projets financés</div></div>
        <div class="stat-card"><div class="num">${ac.finance_montant ?? "0 €"}</div><div class="label">Total investi</div></div>
        <div class="stat-card"><div class="num">${ac.collaborations_cours ?? 0}</div><div class="label">Collaborations en cours</div></div>
        <div class="stat-card"><div class="num">${ac.reseau_contacts ?? 0}</div><div class="label">Contacts dans le réseau</div></div>
      </div>
      ${ac.evenements ? `<p style="margin-top:14px;"><strong>Événements suivis :</strong></p><div style="margin-top:6px;">${tagList(ac.evenements)}</div>` : ""}
      <div class="flex-between" style="margin-top:16px;background:var(--bg);border-radius:12px;padding:12px 16px;">
        <span style="font-weight:700;">Badge d'engagement</span>
        <span class="badge badge-instit" style="font-size:13px;">${badgeInfo.icone} ${badgeInfo.label}</span>
      </div>
    </div>`);
  }

  sections.push(`
    <div class="card" style="margin-bottom:20px;">
      <h3>Fil d'actualité personnalisé</h3>
      <p>Le fil affiche les publications publiques de la plateforme, celles des membres suivis et des collaborations en cours, les opportunités liées aux centres d'intérêt, les projets financés ou suivis, ainsi que les événements géolocalisés.</p>
      <p style="margin-top:10px;"><strong>Personnalisation progressive :</strong> l'algorithme prend en compte la ville de résidence, les centres d'intérêt, les secteurs d'activité, les projets suivis et les interactions réalisées.</p>
      <div class="notice" style="margin-top:12px;">⚠️ Les publications institutionnelles ciblées selon une nationalité sont distribuées automatiquement aux membres concernés mais n'indiquent jamais les nationalités détenues par les utilisateurs.</div>
    </div>`);

  sections.push(`<div class="card" style="margin-bottom:20px;" id="profil-confidentialite"></div>`);

  sections.push(`
    <div class="card">
      <h3>📊 Observatoire de la diaspora (institutionnel)</h3>
      <p>Les comptes institutionnels disposent d'un tableau de bord statistique exclusivement agrégé et anonymisé — aucune identité individuelle n'est communiquée.</p>
      <div id="profil-observatoire-resume" style="margin-top:12px;"></div>
      <a href="dashboard-institutionnel.html#observatoire" class="btn btn-sm btn-outline" style="margin-top:14px;">Voir le tableau complet →</a>
    </div>`);

  el.innerHTML = sections.join("");

  if(typeof CONFIDENTIALITE_NIVEAUX !== "undefined"){
    document.getElementById("profil-confidentialite").innerHTML = `
      <h3>Vérifications & confidentialité</h3>
      <div class="grid grid-3" style="margin-top:10px;">
        ${CONFIDENTIALITE_NIVEAUX.map(n => `
          <div class="conf-card ${n.classe}">
            <div class="conf-icon">${n.icone}</div>
            <h3>${n.niveau}</h3>
            <p>${n.description}</p>
            <ul>${n.champs.map(c => `<li>${c}</li>`).join("")}</ul>
          </div>`).join("")}
      </div>`;
  }

  if(typeof OBSERVATOIRE_DIASPORA !== "undefined"){
    const o = OBSERVATOIRE_DIASPORA;
    const top = o.par_pays.slice(0,3);
    document.getElementById("profil-observatoire-resume").innerHTML = `
      <div class="stat-row">
        ${top.map(t => `<div class="stat-card"><div class="num">${t.membres.toLocaleString('fr-FR')}</div><div class="label">${o.nationalite} en ${t.pays}</div></div>`).join("")}
      </div>`;
  }
}

function buildProfilViewModel(u){
  const pr = u.profil || {};
  return {
    nom: pr.nom || u.nom,
    photo_url: u.photo_url || null,
    statut_professionnel: pr.statut_professionnel || (pr.profession && pr.profession.situation) || ROLE_LABEL_FR[u.role] || u.role,
    ville: pr.ville || u.ville || "",
    verifie: pr.verifie !== undefined ? pr.verifie : true,
    profession: pr.profession || null,
    projet: pr.projet || null,
    motivations: pr.motivations || null,
    attentes: pr.attentes || null,
    activite: pr.activite || null,
    nationalites: pr.nationalites || null,
    localisation: pr.localisation || null
  };
}

async function initProfilUtilisateur(){
  const el = document.getElementById("profil-page");
  if(!el) return;

  const params = new URLSearchParams(window.location.search);
  let targetId = params.get("id");

  try {
    if(!targetId){
      const me = await fetchCurrentUser();
      if(!me){
        el.innerHTML = `<div class="notice">Vous devez être <a href="login.html">connecté</a> pour voir votre profil. Vous pouvez aussi consulter un profil existant via <code>?id=&lt;identifiant&gt;</code>.</div>`;
        return;
      }
      targetId = me.id;
    }
    const r = await api("GET", "/profil/" + targetId);
    renderProfilUtilisateur(buildProfilViewModel(r.profil));
  } catch (e) {
    el.innerHTML = `<div class="empty">Profil introuvable ou serveur indisponible.</div>`;
  }
}

/* ---------- Formations (catalogue, branché API) ----------
   Lot E (2026-10-30) : catalogue refait d'après la maquette « Formation Diaspora » — pastilles de catégories (liste tenue par l'administration),
   tri, cartes (image, titre, description, modules, durée, « Par … », prix ou Gratuit, prix promotionnel, badge Populaire, bouton « Accéder à la formation »). */
async function initFormations() {
  const grid = document.getElementById("formations-grid");
  const count = document.getElementById("formations-count");
  if (!grid) return;

  let all = [], categories = [];
  try {
    const [r, c] = await Promise.all([api("GET", "/formations"), api("GET", "/formation-categories").catch(() => ({ categories: [] }))]);
    all = r.formations || [];
    categories = c.categories || [];
  } catch (e) {
    grid.innerHTML = `<div class="empty">Impossible de charger les formations.</div>`;
    return;
  }

  const BADGES = { nouveau: "⭐ Nouveau", tres_demande: "🔥 Très demandé", certification: "🏆 Certification", professionnel: "💼 Professionnel", debutant: "🎓 Débutant", intensif: "🚀 Intensif" };
  const E = esc2Rp;
  const etat = { domaine: "" };
  const devise = f => { const d = String(f.devise || "").trim().toUpperCase(); return !d || d === "EUR" || d === "€" ? "€" : d === "USD" ? "$" : d; };
  const prix = (n, f) => `${Number(n).toLocaleString("fr-FR", { minimumFractionDigits: Number(n) % 1 ? 2 : 0, maximumFractionDigits: 2 })} ${devise(f)}`;
  const duree = f => f.duree || (f.duree_heures ? `${f.duree_heures} h` : "");

  function renderCard(f) {
    const desc = stripRichTags(f.description_courte || f.sous_titre || f.description || "").slice(0, 150);
    const lien = `formation-fiche.html?id=${f.id}`;
    let media;
    const image = f.image_url || f.banniere_url;
    /* Couverture entière (jamais rognée) : l'image est posée en « contain » sur son propre flou. */
    if (image) media = `<div class="cat-media cat-media-photo" style="--cat-img:url('${E(image)}');"><img src="${E(image)}" alt="Couverture de la formation : ${E(f.titre)}" loading="lazy"></div>`;
    else if (f.video_intro) media = `<div class="cat-media cat-media-video"><video src="${E(f.video_intro)}" muted loop playsinline preload="metadata" onmouseover="this.play().catch(()=>{})" onmouseout="this.pause()"></video></div>`;
    else media = `<div class="cat-media cat-media-vide"><span>${E((f.domaine || f.type_formation || "F").charAt(0))}</span></div>`;
    const gratuitBadge = f.gratuit || f.mode_acces === "gratuit" || !(Number(f.prix_final ?? f.prix) > 0);
    const enBrouillon = f.statut && f.statut !== "publiee";
    const badges = [enBrouillon ? `<span class="cat-badge" style="background:#111827;color:#fde68a;">🔒 Brouillon · visible par vous seul</span>` : "", gratuitBadge ? `<span class="cat-badge cat-badge-gratuit">🎁 Gratuit</span>` : "", f.populaire ? `<span class="cat-badge cat-badge-pop">★ Populaire</span>` : "", BADGES[f.badge] ? `<span class="cat-badge">${BADGES[f.badge]}</span>` : ""].join("");
    const gratuit = f.gratuit || f.mode_acces === "gratuit" || !(Number(f.prix_final ?? f.prix) > 0);
    let blocPrix;
    if (gratuit) blocPrix = `<span class="cat-prix cat-prix-gratuit">Gratuit</span>`;
    else if (f.promo_pct) blocPrix = `<span class="cat-prix-barre">${prix(f.prix_catalogue, f)}</span><span class="cat-prix">${prix(f.prix_final, f)}</span><span class="cat-promo">−${f.promo_pct} %</span>`;
    else blocPrix = `<span class="cat-prix">${prix(f.prix_final ?? f.prix, f)}</span>`;
    const infos = [
      f.nb_modules ? `<li>📚 ${f.nb_modules} module${f.nb_modules > 1 ? "s" : ""}</li>` : "",
      duree(f) ? `<li>⏱ ${E(duree(f))}</li>` : "",
      f.nb_inscrits ? `<li>👥 ${f.nb_inscrits}</li>` : "",
      f.note_moyenne ? `<li>★ ${String(f.note_moyenne).replace(".", ",")}</li>` : ""
    ].join("");
    return `
    <article class="cat-carte" data-id="${f.id}">
      <a class="cat-img" href="${lien}" tabindex="-1" aria-hidden="true">${media}<div class="cat-badges">${badges}</div></a>
      <button type="button" class="cat-fav btn-favori-formation" data-id="${f.id}" title="Ajouter aux favoris" aria-label="Ajouter aux favoris">☆</button>
      <div class="cat-corps">
        <div class="cat-ligne">
          <span class="cat-type">${E(f.type_formation || "Formation")}</span>
          ${f.niveau ? `<span class="cat-niveau">${E(f.niveau)}</span>` : ""}
        </div>
        <h3 class="cat-titre"><a href="${lien}">${E(f.titre)}</a></h3>
        ${f.formateur_affiche ? `<div class="cat-par">Par <strong>${E(f.formateur_affiche)}</strong></div>` : ""}
        ${desc ? `<p class="cat-desc">${E(desc)}</p>` : ""}
        ${infos ? `<ul class="cat-infos">${infos}</ul>` : ""}
        ${(f.mentions_membres && f.mentions_membres.length) ? `<div class="cat-membres">🤝 ${E(f.mentions_membres[0].texte)}${f.mentions_membres.length > 1 ? ` <small>+${f.mentions_membres.length - 1} autre${f.mentions_membres.length > 2 ? "s" : ""}</small>` : ""}</div>` : ""}
        <div class="cat-pied">
          <div class="cat-prixbloc">${blocPrix}</div>
          <a class="cat-btn" href="${lien}">Accéder à la formation</a>
        </div>
        ${f.nb_apercu > 0 && !enBrouillon ? `<a class="cat-apercu" href="suivre-formation.html?id=${f.id}&decouverte=1">🎁 Aperçu gratuit (${f.nb_apercu} leçon${f.nb_apercu > 1 ? "s" : ""})</a>` : ""}
      </div>
    </article>`;
  }

  async function refreshFavoriButtons() {
    try {
      const me = await fetchCurrentUser();
      if (!me) return;
      const { favoris } = await api("GET", "/formation-favoris");
      const ids = new Set((favoris || []).map(f => f.id));
      grid.querySelectorAll(".btn-favori-formation").forEach(btn => {
        const isFav = ids.has(+btn.dataset.id);
        btn.textContent = isFav ? "★" : "☆";
        btn.dataset.fav = isFav ? "1" : "0";
        btn.title = isFav ? "Retirer des favoris" : "Ajouter aux favoris";
        btn.setAttribute("aria-label", btn.title);
        btn.classList.toggle("on", isFav);
      });
    } catch (_) {}
  }

  const norm = s => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  const TRIS = {
    recent: (a, b) => String(b.created_at || "").localeCompare(String(a.created_at || "")) || b.id - a.id,
    populaire: (a, b) => (b.nb_inscrits || 0) - (a.nb_inscrits || 0) || (b.populaire || 0) - (a.populaire || 0) || b.id - a.id,
    note: (a, b) => (b.note_moyenne || 0) - (a.note_moyenne || 0) || (b.nb_avis || 0) - (a.nb_avis || 0),
    prix_asc: (a, b) => (a.prix_final || 0) - (b.prix_final || 0) || a.id - b.id,
    prix_desc: (a, b) => (b.prix_final || 0) - (a.prix_final || 0) || a.id - b.id,
    titre: (a, b) => String(a.titre || "").localeCompare(String(b.titre || ""), "fr")
  };

  function pastilles() {
    const el = document.getElementById("cat-pastilles");
    if (!el) return;
    const compte = new Map();
    all.forEach(f => { if (f.domaine) compte.set(f.domaine, (compte.get(f.domaine) || 0) + 1); });
    const liste = categories.filter(c => compte.has(c.nom)).map(c => ({ nom: c.nom, icone: c.icone || "📚", n: compte.get(c.nom) }));
    /* Une catégorie retirée de la liste de choix reste visible tant que des formations l'utilisent. */
    compte.forEach((n, nom) => { if (!liste.some(c => c.nom === nom)) liste.push({ nom, icone: "📚", n }); });
    el.innerHTML = [{ nom: "", icone: "✨", n: all.length, label: "Toutes" }].concat(liste).map(c =>
      `<button type="button" class="cat-pastille${c.nom === etat.domaine ? " on" : ""}" data-domaine="${E(c.nom)}" aria-pressed="${c.nom === etat.domaine}"><span class="cat-pi">${E(c.icone)}</span>${E(c.label || c.nom)}<span class="cat-pn">${c.n}</span></button>`).join("");
    el.querySelectorAll(".cat-pastille").forEach(b => b.addEventListener("click", () => { etat.domaine = b.dataset.domaine; pastilles(); apply(); }));
  }

  function apply() {
    const q = norm(document.getElementById("f-form-q")?.value);
    const type = document.getElementById("f-form-type")?.value || "";
    const niv = document.getElementById("f-form-niveau")?.value || "";
    const gratOnly = document.getElementById("f-form-gratuit")?.checked || false;
    const tri = document.getElementById("f-form-tri")?.value || "recent";

    const filtered = all.filter(f => {
      if (q && !norm([f.titre, f.sous_titre, f.description, f.organisme, f.mots_cles, f.domaine, f.sous_categorie, f.formateur_affiche].join(" ")).includes(q)) return false;
      if (etat.domaine && f.domaine !== etat.domaine) return false;
      if (type && f.type_formation !== type) return false;
      if (niv && f.niveau !== niv) return false;
      if (gratOnly && !(f.gratuit || f.mode_acces === "gratuit")) return false;
      return true;
    }).sort(TRIS[tri] || TRIS.recent);

    if (count) count.textContent = filtered.length;
    const badgeEl = document.getElementById("formations-count-badge");
    if (badgeEl) badgeEl.textContent = `${filtered.length} formation${filtered.length > 1 ? "s" : ""}`;
    grid.innerHTML = filtered.length
      ? filtered.map(renderCard).join("")
      : `<div class="empty cat-vide">Aucune formation ne correspond à ces critères. <button type="button" class="cat-btn cat-btn-sec" id="cat-reinit">Tout afficher</button></div>`;
    document.getElementById("cat-reinit")?.addEventListener("click", () => {
      etat.domaine = "";
      ["f-form-q", "f-form-type", "f-form-niveau"].forEach(id => { const e = document.getElementById(id); if (e) e.value = ""; });
      const g = document.getElementById("f-form-gratuit"); if (g) g.checked = false;
      pastilles(); apply();
    });

    grid.querySelectorAll(".btn-favori-formation").forEach(btn => {
      btn.addEventListener("click", async () => {
        const me = await fetchCurrentUser();
        if (!me) { showMsg("Connectez-vous pour ajouter une formation en favori.", "warning"); return; }
        const isFav = btn.dataset.fav === "1";
        try {
          if (isFav) await api("DELETE", `/formation-favoris/${btn.dataset.id}`);
          else await api("POST", `/formation-favoris/${btn.dataset.id}`, {});
          btn.textContent = isFav ? "☆" : "★";
          btn.dataset.fav = isFav ? "0" : "1";
          btn.title = isFav ? "Ajouter aux favoris" : "Retirer des favoris";
          btn.setAttribute("aria-label", btn.title);
          btn.classList.toggle("on", !isFav);
        } catch (e) { showMsg(e.message || "Erreur.", "danger"); }
      });
    });
    refreshFavoriButtons();
  }

  // Peupler filtres (type, niveau) à partir des formations réellement publiées
  const typesSet = [...new Set(all.map(f => f.type_formation).filter(Boolean))].sort();
  const niveauxSet = [...new Set(all.map(f => f.niveau).filter(Boolean))];
  const selType = document.getElementById("f-form-type");
  const selNiv = document.getElementById("f-form-niveau");
  if (selType) typesSet.forEach(t => { const o = document.createElement("option"); o.value = t; o.textContent = t; selType.appendChild(o); });
  if (selNiv) niveauxSet.forEach(n => { const o = document.createElement("option"); o.value = n; o.textContent = n; selNiv.appendChild(o); });

  /* Lien direct : formations.html?categorie=Santé&q=… */
  try {
    const p = new URLSearchParams(location.search);
    const cat = p.get("categorie");
    if (cat && all.some(f => f.domaine === cat)) etat.domaine = cat;
    const qq = p.get("q"); const champ = document.getElementById("f-form-q"); if (qq && champ) champ.value = qq;
  } catch (_) {}

  ["f-form-q", "f-form-type", "f-form-niveau", "f-form-tri"].forEach(id => {
    const el = document.getElementById(id);
    if (el) { el.addEventListener("input", apply); el.addEventListener("change", apply); }
  });
  const gratEl = document.getElementById("f-form-gratuit");
  if (gratEl) gratEl.addEventListener("change", apply);
  const btnSearch = document.getElementById("btn-form-search");
  if (btnSearch) btnSearch.addEventListener("click", apply);

  pastilles();
  apply();
}

/* ---------- Barre de navigation mobile basse — source UNIQUE ----------
   Avant le 2026-08-24 : chaque page portait sa propre barre codée en dur dans son HTML,
   avec des jeux d'items différents selon qui l'avait construite (constaté sur le terrain :
   index.html affichait Accueil/Annuaire/Vitrines/Profil/Alertes, d'autres pages
   Accueil/Annuaire/Vitrines/Fil/Messages/Compte, d'autres encore un sous-ensemble
   différent) — l'exact inverse du principe demandé ("un menu unique qui alimente le
   rendu ordinateur ET le rendu téléphonique"). Remplacé par cette fonction unique,
   génération identique partout, alignée sur le prototype de référence
   (Diaspo'Actif Mobile.dc.html, tabDefs ligne ~2654) : 9 items en connecté (Menu,
   Tableau de bord, Accueil, Annuaire, Profil, Événements, Fil, Mon Associé, Vitrines),
   5 en visiteur (Accueil, Annuaire, Vitrines, Fil, Profil). "Messages" n'apparaît PAS
   dans cette barre côté prototype (accessible via Menu → section Communication) —
   volontairement omis ici pour rester fidèle à la référence, pas un oubli. */
async function renderMobileBottomNavAuto() {
  const user = await fetchCurrentUser();
  // Réutilisé par assets/responsive.v2.css pour ne réafficher le logo sur mobile (masqué
  // depuis styles.v2.css:480) que côté visiteur déconnecté — la référence fournie montrait
  // précisément cet état. Connecté, le bandeau porte déjà bien plus de contenu (badges
  // messages/notifs, pastille compte, Déconnexion...) : y ajouter aussi le logo repousserait
  // Déconnexion hors du viewport (récupérable par défilement horizontal existant, mais pas
  // souhaitable pour un bouton aussi central) — testé et volontairement écarté.
  document.body.classList.toggle("da-logged-out", !user);

  // Retire toute barre déjà présente en dur dans le HTML de la page — transition pendant
  // laquelle certaines pages peuvent encore contenir l'ancien bloc statique ; à terme,
  // plus aucune page n'en aura et ce .remove() sera un no-op partout.
  document.querySelectorAll(".mobile-bottom-nav").forEach(el => el.remove());

  const page = (location.pathname.split("/").pop() || "index.html").toLowerCase();
  const on = (...names) => names.includes(page);

  let items;
  if (user) {
    const profilHref = user.role === "collectivite" ? `profil-collectivite.html?id=${user.id}` : `profil.html?id=${user.id}`;
    items = [
      { icon: "☰", label: "Menu", toggleId: "mobile-nav-menu-toggle" },
      { icon: "📊", label: "Tableau de bord", href: ROLE_DASHBOARD[user.role] || "index.html", active: page.startsWith("dashboard-") },
      { icon: "🏠", label: "Accueil", href: "index.html", active: on("index.html", "") },
      { icon: "🔍", label: "Annuaire", href: "annuaire.html", active: on("annuaire.html") },
      { icon: "👤", label: "Profil", href: profilHref, active: on("profil.html", "profil-app.html", "profil-collectivite.html") },
      { icon: "📅", label: "Événements", href: "evenements.html", active: on("evenements.html") },
      { icon: "📰", label: "Fil", href: "fil-actualite.html", active: on("fil-actualite.html") },
      { icon: "💎", label: "Mon Associé", href: "mon-associe.html", active: on("mon-associe.html") },
      { icon: "🏪", label: "Boutiques", href: "vitrines.html", active: on("vitrines.html") },
      /* Bascule entre comptes liés (2026-09-08, demande explicite) : déplacé ici depuis le
         bouton ▾ de la topbar, dont le défilement horizontal sous 768px (voir .cl-switch-wrap,
         masqué en CSS sur mobile) causait plusieurs bugs difficiles à atteindre au doigt.
         Cette entrée reste cachée par défaut : initComptesLiesSwitcher() (plus bas dans ce
         fichier) la révèle uniquement si le compte a au moins un autre compte lié, exactement
         comme pour le bouton ▾ qu'elle remplace sur mobile. */
      { icon: "🔄", label: "Comptes", toggleId: "mobile-nav-comptes-toggle", hidden: true },
    ];
  } else {
    items = [
      // "Accueil" remplacé par "Menu" ici (2026-08-24, demande explicite) : le retour à
      // l'accueil reste possible via le logo du bandeau haut, rendu cliquable ci-dessous
      // dans cette même fonction pour cette raison précise.
      { icon: "☰", label: "Menu", toggleId: "mobile-nav-menu-toggle" },
      { icon: "🔍", label: "Annuaire", href: "annuaire.html", active: on("annuaire.html") },
      { icon: "🏪", label: "Boutiques", href: "vitrines.html", active: on("vitrines.html") },
      { icon: "📰", label: "Fil", href: "fil-actualite.html", active: on("fil-actualite.html") },
      // Pas de profil public sans compte — mène à la connexion plutôt que de dupliquer
      // la modale de connexion du prototype (celui-ci est une SPA, pas ce site).
      { icon: "👤", label: "Profil", href: "login.html", active: false },
    ];
  }

  // Le logo du bandeau haut n'a jamais été un lien (simple texte) — sans incidence tant que
  // "Accueil" restait dans la barre basse ; devenu le seul chemin de retour à l'accueil pour
  // un visiteur déconnecté maintenant que "Menu" a pris sa place ci-dessus.
  document.querySelectorAll(".topbar .logo").forEach(el => {
    if (el.dataset.daClickable) return; // évite de re-attacher à chaque appel de cette fonction
    el.dataset.daClickable = "1";
    el.style.cursor = "pointer";
    el.addEventListener("click", () => { window.location.href = "index.html"; });
  });

  const nav = document.createElement("nav");
  nav.className = "mobile-bottom-nav";
  nav.setAttribute("aria-label", "Navigation mobile");
  const itemsHtml = items.map(it => {
    const cls = "mobile-bottom-nav__item" + (it.active ? " active" : "");
    const hiddenAttr = it.hidden ? " hidden" : "";
    if (it.toggleId) return `<button type="button" class="${cls}" id="${it.toggleId}"${hiddenAttr}><span class="nav-icon">${it.icon}</span><span>${it.label}</span></button>`;
    return `<a class="${cls}" href="${it.href}"${hiddenAttr}><span class="nav-icon">${it.icon}</span><span>${it.label}</span></a>`;
  }).join("");
  // Boutons ‹ › pour faire défiler explicitement la barre (2026-08-24, demande explicite —
  // capture utilisateur montrant la barre à 9 items avec sa barre de défilement native,
  // jugée insuffisante à elle seule). .mobile-bottom-nav__scroll porte le défilement
  // horizontal ; les flèches, en dehors de cette zone, restent fixes à chaque extrémité.
  nav.innerHTML = `
    <button type="button" class="mobile-bottom-nav__arrow mobile-bottom-nav__arrow--left" aria-label="Voir les boutons précédents" hidden>‹</button>
    <div class="mobile-bottom-nav__scroll">${itemsHtml}</div>
    <button type="button" class="mobile-bottom-nav__arrow mobile-bottom-nav__arrow--right" aria-label="Voir les boutons suivants" hidden>›</button>
  `;
  document.body.appendChild(nav);

  const scrollEl = nav.querySelector(".mobile-bottom-nav__scroll");
  const arrowLeft = nav.querySelector(".mobile-bottom-nav__arrow--left");
  const arrowRight = nav.querySelector(".mobile-bottom-nav__arrow--right");
  function majFleches() {
    const debordement = scrollEl.scrollWidth > scrollEl.clientWidth + 1;
    arrowLeft.hidden = !debordement || scrollEl.scrollLeft <= 4;
    arrowRight.hidden = !debordement || scrollEl.scrollLeft >= scrollEl.scrollWidth - scrollEl.clientWidth - 4;
  }
  arrowLeft.addEventListener("click", () => scrollEl.scrollBy({ left: -scrollEl.clientWidth * 0.7, behavior: "smooth" }));
  arrowRight.addEventListener("click", () => scrollEl.scrollBy({ left: scrollEl.clientWidth * 0.7, behavior: "smooth" }));
  scrollEl.addEventListener("scroll", majFleches, { passive: true });
  window.addEventListener("resize", majFleches);
  // Exposé pour initComptesLiesSwitcher() : révéler l'item "Comptes" (masqué par défaut,
  // voir items ci-dessus) change la largeur totale du contenu défilable, les flèches doivent
  // être recalculées à ce moment précis plutôt qu'attendre le prochain resize.
  window.__majFlechesBottomNav = majFleches;
  // Layout pas encore calculé au moment de ce return (juste après l'insertion dans le DOM) —
  // scrollWidth/clientWidth ne sont fiables qu'après le prochain repaint. Un seul
  // requestAnimationFrame s'est avéré parfois trop tôt en pratique (testé : scrollWidth
  // encore égal à clientWidth à ce moment précis, flèches restées cachées à tort) — un
  // deuxième passage après un court délai rattrape les cas où la mise en page se stabilise
  // après coup (polices, images).
  requestAnimationFrame(majFleches);
  setTimeout(majFleches, 300);
}

/* ---------- Widget témoignage — proposition périodique, site-wide (2026-08-26) ----------
   Anciennement câblé seulement dans index.html (modal + déclenchement) : un compte qui ne
   repassait jamais par l'accueil après connexion ne voyait donc jamais cette proposition —
   demande explicite de l'utilisateur : "propose de temps en temps d'écrire un commentaire".
   Centralisé ici pour tourner sur TOUTE page connectée (app.js y est déjà chargé partout),
   avec exactement la même règle d'arrêt définitif une fois le témoignage envoyé OU
   explicitement refusé (temoignage_statut) — "une fois fait, ne le propose plus". Le
   carrousel public des témoignages ("Ils ont rejoint Diaspo'Actif") reste propre à
   index.html : simple affichage de contenu déjà validé, sans rapport avec cette
   proposition personnelle, volontairement laissé où il est. */
function initTemoignageWidget(user) {
  if (!user) return;
  // Ouverture forcée : bouton "Partager mon témoignage" de l'indice de fiabilité
  // (dashboard-*.html), qui pointe vers index.html#temoignage — un clic délibéré doit
  // ignorer les règles de la proposition passive (nb de connexions, délai de 7 jours),
  // mais pas rouvrir un témoignage déjà envoyé (le bouton n'existe alors même plus).
  const forcerOuverture = location.hash === "#temoignage";
  if (forcerOuverture) {
    if (user.temoignage_statut === "fourni") return;
  } else {
    if (user.temoignage_statut === "fourni" || user.temoignage_statut === "refuse") return;
    if ((user.nb_connexions || 0) < 5) return;
    if (user.temoignage_derniere_demande) {
      const diffJours = (Date.now() - new Date(user.temoignage_derniere_demande).getTime()) / 86400000;
      if (diffJours < 7) return;
    }
  }
  if (document.getElementById("temoignage-modal-overlay")) return; // déjà injecté sur cette page

  const style = document.createElement("style");
  style.textContent = `
    .tm-chip { display:inline-flex;align-items:center;gap:5px;background:#f1f5f9;border:1.5px solid #e2e8f0;border-radius:99px;padding:5px 12px;font-size:12px;font-weight:600;color:#475569;cursor:pointer;transition:all .15s; }
    .tm-chip:has(input:checked) { background:#eff6ff;border-color:#3b82f6;color:#1d4ed8; }
    .tm-chip input { display:none; }
  `;
  document.head.appendChild(style);

  document.body.insertAdjacentHTML("beforeend", `
    <div id="temoignage-modal-overlay" style="display:none;position:fixed;inset:0;background:rgba(0,0,0,.55);z-index:9000;align-items:center;justify-content:center;padding:16px;">
      <div style="background:#fff;border-radius:20px;max-width:540px;width:100%;max-height:90vh;overflow-y:auto;box-shadow:0 24px 80px rgba(0,0,0,.2);">
        <div style="background:linear-gradient(135deg,#1e3a8a,#3b82f6);padding:28px 28px 20px;border-radius:20px 20px 0 0;">
          <div style="font-size:32px;margin-bottom:8px;">💬</div>
          <h2 style="margin:0 0 6px;font-size:20px;font-weight:900;color:#fff;">Partagez votre expérience</h2>
          <p style="margin:0;font-size:13px;color:rgba(255,255,255,.85);">Votre avis aide la communauté à grandir. 2 minutes suffisent !</p>
        </div>
        <div style="padding:24px 28px;">
          <form id="temoignage-form">
            <div style="margin-bottom:18px;">
              <label style="font-size:13px;font-weight:700;color:#374151;display:block;margin-bottom:8px;">Note globale (optionnelle)</label>
              <div id="star-rating" style="display:flex;gap:6px;">
                <button type="button" class="star-btn" data-v="1" style="font-size:28px;background:none;border:none;cursor:pointer;padding:0;opacity:.4;">★</button>
                <button type="button" class="star-btn" data-v="2" style="font-size:28px;background:none;border:none;cursor:pointer;padding:0;opacity:.4;">★</button>
                <button type="button" class="star-btn" data-v="3" style="font-size:28px;background:none;border:none;cursor:pointer;padding:0;opacity:.4;">★</button>
                <button type="button" class="star-btn" data-v="4" style="font-size:28px;background:none;border:none;cursor:pointer;padding:0;opacity:.4;">★</button>
                <button type="button" class="star-btn" data-v="5" style="font-size:28px;background:none;border:none;cursor:pointer;padding:0;opacity:.4;">★</button>
              </div>
            </div>
            <div style="margin-bottom:16px;">
              <label style="font-size:13px;font-weight:700;color:#374151;display:block;margin-bottom:6px;">Décrivez votre utilisation <span style="color:#ef4444;">*</span></label>
              <textarea id="tm-description" rows="3" maxlength="500" required placeholder="Comment utilisez-vous Diaspo'Actif ? Qu'est-ce que ça vous a apporté ?" style="width:100%;border:1.5px solid #e2e8f0;border-radius:10px;padding:10px 12px;font-size:13px;resize:vertical;box-sizing:border-box;font-family:inherit;"></textarea>
              <div style="text-align:right;font-size:11px;color:#94a3b8;margin-top:3px;"><span id="tm-desc-count">0</span>/500</div>
            </div>
            <div style="margin-bottom:16px;">
              <label style="font-size:13px;font-weight:700;color:#374151;display:block;margin-bottom:8px;">Fonctionnalités les plus utilisées</label>
              <div style="display:flex;flex-wrap:wrap;gap:8px;" id="fonct-chips">
                <label class="tm-chip"><input type="checkbox" value="Annuaire"> Annuaire</label>
                <label class="tm-chip"><input type="checkbox" value="Deals"> Deals</label>
                <label class="tm-chip"><input type="checkbox" value="Messagerie"> Messagerie</label>
                <label class="tm-chip"><input type="checkbox" value="Événements"> Événements</label>
                <label class="tm-chip"><input type="checkbox" value="Formations"> Formations</label>
                <label class="tm-chip"><input type="checkbox" value="Fil d'actualité"> Fil d'actualité</label>
                <label class="tm-chip"><input type="checkbox" value="Initiatives"> Initiatives</label>
                <label class="tm-chip"><input type="checkbox" value="O-Z (assistant)"> O-Z (assistant)</label>
              </div>
            </div>
            <div style="margin-bottom:16px;">
              <label style="font-size:13px;font-weight:700;color:#374151;display:block;margin-bottom:6px;">Points positifs</label>
              <textarea id="tm-positifs" rows="2" maxlength="300" placeholder="Ce que vous appréciez le plus..." style="width:100%;border:1.5px solid #e2e8f0;border-radius:10px;padding:10px 12px;font-size:13px;resize:vertical;box-sizing:border-box;font-family:inherit;"></textarea>
            </div>
            <div style="margin-bottom:16px;">
              <label style="font-size:13px;font-weight:700;color:#374151;display:block;margin-bottom:6px;">Suggestions d'amélioration</label>
              <textarea id="tm-suggestions" rows="2" maxlength="300" placeholder="Ce que vous aimeriez voir évoluer..." style="width:100%;border:1.5px solid #e2e8f0;border-radius:10px;padding:10px 12px;font-size:13px;resize:vertical;box-sizing:border-box;font-family:inherit;"></textarea>
            </div>
            <div style="margin-bottom:16px;">
              <label style="font-size:13px;font-weight:700;color:#374151;display:block;margin-bottom:8px;">Mon usage est plutôt</label>
              <div style="display:flex;flex-wrap:wrap;gap:8px;">
                <label class="tm-chip"><input type="radio" name="type_usage" value="personnel" checked> Personnel</label>
                <label class="tm-chip"><input type="radio" name="type_usage" value="professionnel"> Professionnel</label>
                <label class="tm-chip"><input type="radio" name="type_usage" value="organisation"> Organisation/Association</label>
                <label class="tm-chip"><input type="radio" name="type_usage" value="collectivite"> Collectivité</label>
              </div>
            </div>
            <div style="margin-bottom:20px;padding:12px;background:#f8fafc;border-radius:10px;">
              <label style="display:flex;align-items:flex-start;gap:10px;cursor:pointer;">
                <input type="checkbox" id="tm-consent" style="margin-top:3px;flex-shrink:0;">
                <div>
                  <span style="font-size:13px;font-weight:600;color:#374151;">J'accepte que mon témoignage soit affiché publiquement</span>
                  <div style="font-size:11px;color:#64748b;margin-top:2px;">Votre nom sera affiché tel que défini ci-dessous. Vous pouvez retirer ce consentement à tout moment.</div>
                </div>
              </label>
              <div id="tm-nom-block" style="margin-top:10px;display:none;">
                <input type="text" id="tm-nom" maxlength="50" placeholder="Nom affiché (ex: Jean K., Association AITO…)" style="width:100%;border:1.5px solid #e2e8f0;border-radius:8px;padding:8px 12px;font-size:13px;box-sizing:border-box;">
              </div>
            </div>
            <div id="tm-error" style="color:#ef4444;font-size:12px;margin-bottom:12px;display:none;"></div>
            <div style="display:flex;gap:10px;">
              <button type="submit" id="tm-submit" style="flex:1;background:#1e3a8a;color:#fff;border:none;border-radius:10px;padding:13px;font-size:14px;font-weight:700;cursor:pointer;">Envoyer mon témoignage</button>
              <button type="button" id="tm-later" style="background:#f1f5f9;color:#64748b;border:none;border-radius:10px;padding:13px 18px;font-size:13px;font-weight:600;cursor:pointer;">Plus tard</button>
              <button type="button" id="tm-never" style="background:none;color:#94a3b8;border:none;font-size:12px;cursor:pointer;white-space:nowrap;text-decoration:underline;">Ne plus demander</button>
            </div>
          </form>
          <div id="tm-success" style="display:none;text-align:center;padding:20px 0;">
            <div style="font-size:48px;margin-bottom:12px;">🎉</div>
            <h3 style="font-size:18px;font-weight:800;color:#15803d;margin:0 0 8px;">Merci pour votre témoignage !</h3>
            <p style="font-size:14px;color:#64748b;">Il sera affiché sur la plateforme après validation par notre équipe.</p>
            <button onclick="closeTemoignageModal()" style="margin-top:16px;background:#1e3a8a;color:#fff;border:none;border-radius:10px;padding:11px 28px;font-size:14px;font-weight:700;cursor:pointer;">Fermer</button>
          </div>
        </div>
      </div>
    </div>
  `);

  let _starNote = 0;
  const overlay = document.getElementById("temoignage-modal-overlay");
  // Référencée par l'attribut onclick="" inline du bouton "Fermer" ci-dessus — doit donc
  // rester globale, comme dans l'ancienne version portée par index.html.
  window.closeTemoignageModal = function closeTemoignageModal() { overlay.style.display = "none"; };

  document.querySelectorAll(".star-btn").forEach(btn => {
    btn.addEventListener("click", () => {
      _starNote = parseInt(btn.dataset.v);
      document.querySelectorAll(".star-btn").forEach((b, i) => {
        b.style.opacity = i < _starNote ? "1" : ".3";
        b.style.color = i < _starNote ? "#f59e0b" : "#94a3b8";
      });
    });
  });

  document.getElementById("tm-description").addEventListener("input", function () {
    document.getElementById("tm-desc-count").textContent = this.value.length;
  });

  document.getElementById("tm-consent").addEventListener("change", function () {
    document.getElementById("tm-nom-block").style.display = this.checked ? "block" : "none";
  });

  document.getElementById("temoignage-form").addEventListener("submit", async function (e) {
    e.preventDefault();
    const btn = document.getElementById("tm-submit");
    const err = document.getElementById("tm-error");
    err.style.display = "none";
    const foncts = [...document.querySelectorAll("#fonct-chips input:checked")].map(c => c.value);
    const payload = {
      note: _starNote || null,
      description: document.getElementById("tm-description").value.trim(),
      fonctionnalites: foncts,
      points_positifs: document.getElementById("tm-positifs").value.trim() || null,
      suggestions: document.getElementById("tm-suggestions").value.trim() || null,
      type_usage: document.querySelector('input[name="type_usage"]:checked')?.value || "personnel",
      consentement_affichage: document.getElementById("tm-consent").checked ? 1 : 0,
      nom_affichage: document.getElementById("tm-nom").value.trim() || null,
    };
    btn.disabled = true; btn.textContent = "Envoi…";
    try {
      await api("POST", "/temoignage", payload);
      document.getElementById("temoignage-form").style.display = "none";
      document.getElementById("tm-success").style.display = "block";
    } catch (e2) {
      err.textContent = e2?.data?.error || e2.message || "Erreur.";
      err.style.display = "block";
      btn.disabled = false; btn.textContent = "Envoyer mon témoignage";
    }
  });

  document.getElementById("tm-later").addEventListener("click", async () => {
    try { await api("POST", "/temoignage/ignorer", { refus_definitif: false }); } catch (e3) {}
    window.closeTemoignageModal();
  });

  document.getElementById("tm-never").addEventListener("click", async () => {
    try { await api("POST", "/temoignage/ignorer", { refus_definitif: true }); } catch (e3) {}
    window.closeTemoignageModal();
  });

  // Délai de 3 secondes avant affichage — identique au comportement d'origine (index.html),
  // pour ne pas interrompre le chargement de la page ; quasi immédiat pour une ouverture
  // forcée (clic explicite), où l'attente n'a plus lieu d'être.
  setTimeout(() => {
    overlay.style.display = "flex";
    const nomInput = document.getElementById("tm-nom");
    if (nomInput) nomInput.placeholder = user.nom || "";
    // Nettoie le hash pour ne pas rouvrir le modal à un simple rechargement de page.
    if (forcerOuverture) history.replaceState(null, "", location.pathname + location.search);
  }, forcerOuverture ? 300 : 3000);
}

document.addEventListener("DOMContentLoaded", async ()=>{
  // Doit être construite AVANT initSidebarMobile() juste en dessous : ce dernier cherche
  // #mobile-nav-menu-toggle dans le DOM pour y attacher son écouteur de clic — s'il
  // s'exécutait avant que cette barre existe, le bouton "Menu" resterait inerte.
  await renderMobileBottomNavAuto();

  // CURRENT_USER vient d'être renseigné par renderMobileBottomNavAuto() ci-dessus (via
  // fetchCurrentUser()) — pas de second appel réseau nécessaire pour ce widget.
  try { initTemoignageWidget(CURRENT_USER); } catch (e) { console.error("widget témoignage", e); }

  // ── Sidebar repliable (tous formats) : bouton rond fixe + préférence mémorisée ──
  // Placé EN PREMIER et isolé : c'est le seul moyen de naviguer sur certaines pages
  // (ex. dashboard-administrateur.html, sans barre du bas). Une exception non interceptée
  // dans n'importe lequel des init* ci-dessous ne doit jamais pouvoir désactiver ce bouton.
  (function initSidebarMobile() {
    const toggle = document.getElementById("sidebar-toggle"); // absent sur certaines pages bespoke (ex. agenda.html, mon-associe.html)
    // #mobile-nav-menu-toggle est désormais posé par renderMobileBottomNavAuto() sur
    // (quasi) toute page connectée, y compris celles sans #sidebar-toggle — ce qui n'était
    // pas le cas quand ce bouton "Menu" était ajouté à la main page par page. Sans ce
    // deuxième point d'entrée, un retour anticipé ici pour cause de #sidebar-toggle manquant
    // laissait ce bouton "Menu" sans AUCUN gestionnaire de clic, silencieusement inerte
    // (constaté sur agenda.html/mon-associe.html après le passage à la barre unique).
    const navToggle = document.getElementById("mobile-nav-menu-toggle");
    if (!toggle && !navToggle) return;
    const navToggleIcon = navToggle ? navToggle.querySelector(".nav-icon") : null;
    // Une page qui a son propre bouton menu dans la barre du bas (mobile) n'a pas besoin
    // du bouton rond flottant en plus — doublon évité via cette classe (voir responsive.v2.css).
    // Posé ICI, avant le branchement sidebar/pas-sidebar ci-dessous, pour s'appliquer dans
    // les 3 cas (avec tiroir, avec nav de topbar, avec ni l'un ni l'autre) — un bug distinct
    // (corrigé le même jour) ne l'appliquait qu'au cas "avec tiroir", laissant le bouton
    // rond visible en double sur les pages sans tiroir malgré "Menu" déjà dans la barre
    // basse (constaté sur profil-app.html, capture utilisateur à l'appui).
    if (navToggle && toggle) toggle.classList.add("sidebar-toggle--has-mobile-nav-alt");
    // "Menu" mène désormais toujours au même menu complet, pied de liste "Déconnexion"
    // compris (redirection vers le tableau de bord si la page courante n'a pas de .sidebar
    // propre — voir plus bas) : la déconnexion du bandeau haut peut donc être masquée sur
    // mobile sur TOUTE page connectée, plus seulement celles qui ont déjà un tiroir. Posé
    // ici (avant le branchement sidebar/pas-sidebar) pour s'appliquer aux deux cas — demande
    // explicite (2026-08-24) : prenait trop de place dans le bandeau, ex. profil-app.html.
    document.body.classList.add("da-has-menu-logout");
    // Repli sur la classe .sidebar quand l'id manque (plusieurs pages ont le tiroir sans
    // id="sidebar" — voir dashboard-utilisateur.html) : évite de dupliquer ce module en
    // script inline par page, comme c'était fait jusqu'ici sur 6 pages différentes.
    const sidebar = document.getElementById("sidebar") || document.querySelector(".sidebar");
    // Distingue le vrai tiroir des ~30 modules (tableaux de bord, marqué data-full-menu) du
    // petit tiroir local minimal que certaines pages publiques posent encore (ex. Accueil,
    // Événements — quelques liens dupliquant le bandeau du haut). Sert uniquement au bouton
    // desktop juste plus bas (#sidebar-toggle) : demande explicite (2026-09-21) de limiter au
    // PC le renvoi systématique vers le vrai menu, sans changer le comportement mobile
    // (barre basse, navToggle ci-dessus/dessous) qui doit continuer à ouvrir ce petit tiroir
    // local tel quel, comme avant cette demande.
    const richMenu = !!(sidebar && sidebar.hasAttribute("data-full-menu"));

    // ── Menu complet « sur place » (2026-10-28, demande explicite : « peu importe où je me
    // trouve, le bouton menu ne doit envoyer nulle part, il doit simplement ouvrir la
    // visibilité sur les modules »). Depuis les pages sans le vrai tiroir des ~30 modules
    // (fiches d'inscription, profil, agenda…), ce bouton redirigeait jusqu'ici vers le tableau
    // de bord (#da-menu) : on perdait la page en cours (et un formulaire à moitié rempli). Le
    // menu s'ouvre désormais PAR-DESSUS la page courante : on lit le menu du tableau de bord du
    // rôle (fichier statique, même origine), on en tire une copie dans un tiroir temporaire, et
    // ce n'est qu'un clic sur un module qui change de page. Les modules « à section » du
    // tableau de bord (data-section / data-usection) pointent vers dest#da-go=attr:valeur ;
    // le tableau de bord, une fois chargé, clique alors lui-même le bon lien (voir plus bas).
    let menuIci = null, menuIciFond = null, menuIciHistoire = false;
    const menuIciCache = {};
    function destMenuIci() { return (CURRENT_USER && ROLE_DASHBOARD[CURRENT_USER.role]) || null; }
    /* Modules Premium du menu ouvert sur place (2026-10-30, signalé : « tous les modules premium dans le menu sont censés être dans un ensemble de cartouches
       dorées, et ce n'est plus le cas »). Cause : depuis le 2026-10-28 (de420ea) le bouton ☰ n'envoie plus au tableau de bord mais en fabrique ICI une copie
       à partir de son HTML brut. Or ce qui rend le groupe doré n'est pas dans ce HTML : la cartouche à couronne est dessinée par
       assets/sidebar-premium-cadre.js, et le doré des liens vient du CSS propre au tableau de bord (.sb-premium) ou d'une classe posée par son script
       (Initiative). On rejoue donc ici les deux : liens du groupe en doré + cartouche. */
    function habillerPremiumMenuIci(zone) {
      if (!document.getElementById("menu-ici-premium-css")) {
        const st = document.createElement("style");
        st.id = "menu-ici-premium-css";
        st.textContent = 'aside[aria-label="Menu des modules"] a.sb-premium{background:linear-gradient(135deg,#FFD166,#B8860B)!important;color:#3D2B00!important;font-weight:800!important}'
          + 'aside[aria-label="Menu des modules"] a.sb-premium:hover{background:linear-gradient(135deg,#FFDE85,#946f08)!important}';
        document.head.appendChild(st);
      }
      const titre = Array.from(zone.querySelectorAll(".sb-group-lbl")).find(e => /MODULES PREMIUM/i.test(e.textContent));
      if (titre) {
        for (let el = titre.nextElementSibling; el && !(el.classList && el.classList.contains("sb-group-lbl")); el = el.nextElementSibling) {
          if (el.tagName === "A") el.classList.add("sb-premium");
        }
      }
      const monter = () => { if (menuIci && window.sidebarPremiumCadre) window.sidebarPremiumCadre(menuIci); };
      if (window.sidebarPremiumCadre) { monter(); return; }
      if (document.getElementById("sbp-js")) return; // chargement déjà en cours : le script se monte seul à son arrivée
      const s = document.createElement("script");
      s.id = "sbp-js"; s.src = "assets/sidebar-premium-cadre.js?v=7"; s.onload = monter;
      document.head.appendChild(s);
    }
    async function remplirMenuIci(zone, dest) {
      let source = null;
      if (dest) {
        try {
          if (!menuIciCache[dest]) {
            const r = await fetch(dest, { credentials: "same-origin" });
            if (!r.ok) throw new Error("HTTP " + r.status);
            const doc = new DOMParser().parseFromString(await r.text(), "text/html");
            const aside = doc.querySelector("aside[data-full-menu]");
            if (!aside) throw new Error("menu introuvable dans " + dest);
            menuIciCache[dest] = aside;
          }
          source = menuIciCache[dest];
        } catch (err) { console.error("menu des modules (sur place)", err); }
      }
      if (!menuIci) return; // refermé pendant le chargement
      zone.textContent = "";
      if (source) {
        const copie = document.importNode(source, true);
        copie.querySelectorAll("script,.sidebar-close,.brand,input,select,textarea,form").forEach(n => n.remove());
        copie.querySelectorAll("a,button").forEach(n => { if (/déconnexion/i.test(n.textContent || "")) n.remove(); });
        // Plus aucun id ni gestionnaire inline : les ids existent déjà dans la page courante
        // (doublons) et les onclick visaient des éléments du tableau de bord, absents ici.
        copie.querySelectorAll("*").forEach(n => {
          Array.from(n.attributes).forEach(at => { if (at.name === "id" || /^on/i.test(at.name)) n.removeAttribute(at.name); });
        });
        copie.querySelectorAll("a").forEach(a => {
          const cle = Array.from(a.attributes).find(at => /^data-[a-z]*section$/.test(at.name));
          if (cle) {
            a.setAttribute("href", dest + (cle.name === "data-section" ? "#" + cle.value : "#da-go=" + cle.name + ":" + encodeURIComponent(cle.value)));
            a.removeAttribute(cle.name);
          } else {
            const h = a.getAttribute("href") || "";
            if (h === "" || h === "#") a.setAttribute("href", dest);
            else if (h.charAt(0) === "#") a.setAttribute("href", dest + h);
          }
          a.classList.remove("active");
        });
        while (copie.firstChild) zone.appendChild(copie.firstChild);
      } else {
        // Menu du tableau de bord illisible (réseau, rôle sans tableau de bord…) : accès de secours.
        [["index.html", "🏠 Accueil"], [dest || "login.html", dest ? "📊 Mon tableau de bord" : "🔑 Se connecter"]].forEach(([href, txt]) => {
          const a = document.createElement("a"); a.href = href; a.textContent = txt; zone.appendChild(a);
        });
      }
      const pageCourante = location.pathname.split("/").pop() || "index.html";
      zone.querySelectorAll("a").forEach(a => { if ((a.getAttribute("href") || "").split(/[?#]/)[0] === pageCourante) a.classList.add("active"); });
      const sortie = document.createElement("a");
      sortie.href = "#"; sortie.textContent = "🚪 Déconnexion";
      sortie.addEventListener("click", async (e) => {
        e.preventDefault();
        try { await api("POST", "/auth/logout"); } catch (err) { /* ignore */ }
        window.location.href = "index.html";
      });
      zone.appendChild(sortie);
      habillerPremiumMenuIci(zone);
      // Barre de recherche des modules, comme dans le vrai tiroir (elle est fabriquée par app.js, pas copiée avec le menu).
      if (menuIci && window.daRechercheMenu) window.daRechercheMenu(menuIci);
      // Boutons « Partager » et « Télécharger Diaspo'Actif » du vrai tiroir, eux aussi fabriqués par app.js.
      if (menuIci && window.daPartageMenu) window.daPartageMenu(menuIci);
      // Mise en cartes du menu (2026-11-06, maquette fournie) : icônes SVG, descriptions, onglets Standard / Premium / Tous.
      /* Compte Administrateur (2026-11-11, signalé : « le menu a régressé » sur business-plan.html) : le tiroir copié d'ici n'a pas les catégories
         (Analyse / Réponses aux demandes / Création / Modération / Simulation), posées sur le tableau de bord par assets/menu-admin-categories.js —
         script qui n'est pas dans la copie. On le charge donc ici et on l'applique AVANT la mise en cartes. */
      const adminCat = /dashboard-administrateur\.html/.test(dest || "");
      const cartes = () => {
        if (!menuIci || !window.menuModulesCartes) return;
        if (adminCat && window.adminCategoriesAppliquer) window.adminCategoriesAppliquer(menuIci);
        window.menuModulesCartes(menuIci);
      };
      const lancerCartes = () => {
        if (window.menuModulesCartes) cartes();
        else if (!document.getElementById("mmc-js")) {
          const s = document.createElement("script");
          s.id = "mmc-js"; s.src = "assets/menu-modules-cartes.js?v=1"; s.onload = cartes;
          document.head.appendChild(s);
        }
      };
      if (adminCat && !window.adminCategoriesAppliquer) {
        const sa = document.createElement("script");
        sa.src = "assets/menu-admin-categories.js?v=3"; sa.onload = lancerCartes; sa.onerror = lancerCartes;
        document.head.appendChild(sa);
      } else lancerCartes();
    }
    function fermerMenuIci(viaNavigation) {
      if (!menuIci) return;
      menuIci.remove(); menuIciFond.remove();
      menuIci = menuIciFond = null;
      document.body.style.overflow = "";
      if (toggle) toggle.textContent = "☰";
      if (navToggleIcon) navToggleIcon.textContent = "☰";
      if (navToggle) navToggle.classList.remove("active");
      // Même logique que closeSidebar() : "retour" du téléphone ferme le menu sans quitter la
      // page ; lors d'une vraie navigation (clic sur un module) on ne dépile rien.
      if (menuIciHistoire && !viaNavigation) { menuIciHistoire = false; history.back(); }
      else if (viaNavigation) menuIciHistoire = false;
    }
    function ouvrirMenuIci() {
      if (menuIci) return;
      menuIciFond = document.createElement("div");
      menuIciFond.className = "sidebar-backdrop open";
      menuIciFond.addEventListener("click", () => fermerMenuIci());
      menuIci = document.createElement("aside");
      menuIci.className = "sidebar";
      menuIci.setAttribute("aria-label", "Menu des modules");
      const croix = document.createElement("button");
      croix.className = "sidebar-close"; croix.setAttribute("aria-label", "Fermer"); croix.textContent = "×";
      croix.addEventListener("click", () => fermerMenuIci());
      const marque = document.createElement("div");
      marque.className = "brand"; marque.textContent = "Menu des Modules";
      const zone = document.createElement("div");
      zone.style.cssText = "color:#aeb3c2;font-size:13px;padding:6px 8px;";
      zone.textContent = "Chargement des modules…";
      zone.addEventListener("click", (e) => { if (e.target.closest("a[href]") && e.target.closest("a").getAttribute("href") !== "#") fermerMenuIci(true); });
      menuIci.append(croix, marque, zone);
      document.body.append(menuIciFond, menuIci);
      void menuIci.offsetWidth; // fige l'état « hors écran » avant la classe .open, pour que le tiroir glisse
      menuIci.classList.add("open");
      document.body.style.overflow = "hidden";
      if (toggle) toggle.textContent = "✕";
      if (navToggleIcon) navToggleIcon.textContent = "✕";
      if (navToggle) navToggle.classList.add("active");
      history.pushState({ daMenuOpen: true }, "", location.href);
      menuIciHistoire = true;
      remplirMenuIci(zone, destMenuIci()).then(() => { if (menuIci) zone.style.cssText = ""; });
    }
    function basculerMenuIci(e) {
      if (e) e.preventDefault();
      if (menuIci) fermerMenuIci(); else ouvrirMenuIci();
    }
    window.addEventListener("popstate", () => { if (menuIci) { menuIciHistoire = false; fermerMenuIci(); } });
    document.addEventListener("keydown", (e) => { if (e.key === "Escape") fermerMenuIci(); });

    // Aucun tiroir dédié sur cette page : on bascule alors l'affichage mobile de la nav
    // existante du topbar plutôt que d'exiger un tiroir dupliqué par page — la nav contient
    // déjà les bons liens pour cette page précise.
    // "Menu" (barre basse) doit ouvrir le MÊME menu complet — tous les modules — partout,
    // pas seulement sur les pages tableau de bord qui portent le vrai .sidebar riche (ex.
    // dashboard-initiative.html). Signalé par l'utilisateur en conditions réelles : depuis
    // profil-app.html (aucun .sidebar, seulement une petite nav de secours à 5 liens),
    // "Menu" affichait cette nav limitée au lieu des ~30 modules attendus — incohérence
    // laissée passer. Plutôt que de dupliquer ces ~30 items (avec leurs gestionnaires JS
    // spécifiques, certains en navigation par data-section) sur chaque page dépourvue de
    // tiroir, "Menu" navigue désormais vers le tableau de bord du rôle connecté avec un
    // repère dans l'URL (#da-menu) que ce dernier détecte à son chargement pour ouvrir son
    // propre menu automatiquement (voir plus bas, juste après la définition d'openSidebar) —
    // même contenu réel, un aller-retour de page en plus depuis les pages qui n'ont pas ce
    // contenu nativement, plutôt qu'un contenu tronqué ou dupliqué à l'identique ailleurs.
    // (2026-10-28) Ce « Menu » ne redirige plus : il ouvre le menu complet SUR PLACE (voir
    // ouvrirMenuIci ci-dessus). Une page avec tiroir (riche ou non) gère son propre clic plus bas.
    if (navToggle) navToggle.addEventListener("click", (e) => {
      if (sidebar) return;
      basculerMenuIci(e);
    });

    if (!sidebar) {
      // Sur une page sans tiroir (ex. profil.html) : #sidebar-toggle basculait une petite
      // nav déroulante (5 liens du topbar public), et restait masqué au bureau — inutile
      // pour retrouver rapidement un module en cours de session. Remplacé (2026-08-26,
      // demande explicite : "ajoute le menu depuis le profil public dans le bandeau du haut
      // pour permettre au compte de choisir rapidement un module") par EXACTEMENT le même
      // comportement que navToggle ci-dessus : redirige vers le tableau de bord du rôle
      // connecté avec #da-menu, qui l'ouvre automatiquement — les ~30 modules réels, pas
      // les 5 liens publics. Sur mobile ce bouton reste masqué (sidebar-toggle--has-mobile-
      // nav-alt, la barre basse fait déjà le même travail) ; au bureau, où il restait
      // invisible jusqu'ici (voir l'ancienne classe sidebar-toggle--no-sidebar, retirée), il
      // apparaît désormais comme un accès rapide au menu complet depuis n'importe quelle
      // page qui n'a pas son propre tiroir.
      if (toggle) toggle.addEventListener("click", basculerMenuIci);
      // Arrivée par un ancien lien « …#da-menu » : on ouvre le menu sur place, sans rien déplacer.
      if (location.hash === "#da-menu") {
        history.replaceState(null, "", location.pathname + location.search);
        ouvrirMenuIci();
      }
      return;
    }
    // Une page qui a son propre bouton menu dans la barre du bas (mobile) n'a pas besoin
    // du bouton rond flottant en plus — doublon évité via cette classe (voir responsive.v2.css).
    // "toggle" gardé (pas encore rencontré en pratique une page avec .sidebar mais sans
    // #sidebar-toggle, mais renderMobileBottomNavAuto() pose désormais navToggle sur des
    // pages jamais prévues pour ça à l'origine — mieux vaut ce garde-fou que de le supposer).
    if (navToggle && toggle) toggle.classList.add("sidebar-toggle--has-mobile-nav-alt");
    const close    = document.getElementById("sidebar-close");
    const backdrop = document.getElementById("sidebar-backdrop");
    const LS_KEY = "da_sidebar_collapsed";
    // Bouton "retour" du téléphone (2026-09-14, demande explicite) : sans ceci, "retour"
    // sur mobile navigue dans l'historique du navigateur (page précédente, voire hors du
    // site) au lieu de simplement refermer ce menu plein écran — aucune gestion de
    // popstate n'existait avant. Technique standard : on pousse une entrée d'historique
    // factice (même URL) à l'ouverture ; "retour" la dépile, déclenche popstate, on se
    // contente alors de refermer le menu sans rien recharger.
    let sidebarHistoryPushed = false;

    // Recherche dans le menu : une seule barre "Rechercher un module…" désormais, celle avec
    // suggestions (initSidebarSearch, insérée juste après .brand). Une première version plus
    // simple (filtrage inline, insérée en tête de .sidebar, au-dessus du logo) faisait doublon
    // à l'écran avec elle — retirée le 2026-09-05 sur signalement explicite ("retire l'onglet
    // de recherche du haut, garde celui en dessous").

    // "Déconnexion" en pied de menu (2026-08-24, demande explicite — présent en bas du menu
    // plein écran du prototype). Retirée du bandeau haut sur mobile juste après (seul ce menu
    // y donne accès une fois cette page rendue), pour ne pas la dupliquer. Réutilise l'API de
    // déconnexion déjà en place (POST /auth/logout) plutôt que de dupliquer cette logique.
    if (!document.getElementById("da-sidebar-logout")) {
      // Doublon réel signalé le 2026-09-10 : certaines pages (ex. index.html, via
      // #hb-account-section) posent DÉJÀ leur propre lien "Déconnexion" en dur dans ce même
      // tiroir, avant que ce bloc partagé ne pose le sien — deux liens "Déconnexion" visibles
      // à l'écran malgré le commentaire ci-dessus qui affirmait l'inverse. On retire donc ici
      // tout lien "Déconnexion" préexistant (quelle que soit son origine) avant de poser
      // celui-ci, désormais le seul et unique de ce tiroir.
      sidebar.querySelectorAll("a, button").forEach(el => {
        if (/déconnexion/i.test(el.textContent || "")) el.remove();
      });
      const logoutItem = document.createElement("a");
      logoutItem.id = "da-sidebar-logout";
      logoutItem.href = "#";
      logoutItem.textContent = "🚪 Déconnexion";
      logoutItem.addEventListener("click", async (e) => {
        e.preventDefault();
        try { await api("POST", "/auth/logout"); } catch (err) { /* ignore */ }
        window.location.href = "index.html";
      });
      sidebar.appendChild(logoutItem);
      // body.da-has-menu-logout est désormais posée plus haut dans cette même fonction,
      // inconditionnellement (toute page connectée redirige vers ce menu) — plus besoin de
      // la reposer ici spécifiquement.
    }

    function openSidebar(persist) {
      sidebar.classList.add("open");
      if (backdrop) backdrop.classList.add("open");
      document.body.style.overflow = "hidden";
      if (toggle) toggle.textContent = "✕";
      if (navToggleIcon) navToggleIcon.textContent = "✕";
      if (navToggle) navToggle.classList.add("active");
      if (persist) localStorage.setItem(LS_KEY, "0");
      if (!sidebarHistoryPushed) {
        history.pushState({ daMenuOpen: true }, "", location.href);
        sidebarHistoryPushed = true;
      }
    }
    // viaNavigation: fermeture parce qu'un lien du menu vient d'être cliqué — une vraie
    // navigation de page est sur le point de se produire, donc on NE dépile PAS l'entrée
    // factice ici (un history.back() en concurrence avec la navigation du lien casserait
    // ou annulerait cette dernière) ; elle sera simplement remplacée par la nouvelle page.
    function closeSidebar(persist, viaNavigation) {
      sidebar.classList.remove("open");
      if (backdrop) backdrop.classList.remove("open");
      document.body.style.overflow = "";
      if (toggle) toggle.textContent = "☰";
      if (navToggleIcon) navToggleIcon.textContent = "☰";
      if (navToggle) navToggle.classList.remove("active");
      if (persist) localStorage.setItem(LS_KEY, "1");
      if (sidebarHistoryPushed && !viaNavigation) {
        sidebarHistoryPushed = false;
        history.back();
      } else if (viaNavigation) {
        sidebarHistoryPushed = false;
      }
    }
    // "Retour" du téléphone pendant que le menu est ouvert : dépile l'entrée factice
    // ci-dessus sans rien recharger (même URL) — on se contente de refermer le menu.
    // sidebarHistoryPushed est remis à false AVANT closeSidebar() pour que celle-ci ne
    // déclenche pas un second history.back() (l'entrée vient déjà d'être consommée).
    window.addEventListener("popstate", () => {
      if (sidebar.classList.contains("open")) {
        sidebarHistoryPushed = false;
        closeSidebar(true);
      }
    });

    // Le bouton bascule : ouvre si repliée, replie si ouverte.
    function toggleSidebar() {
      if (sidebar.classList.contains("open")) closeSidebar(true);
      else openSidebar(true);
    }
    // PC uniquement (2026-09-21, demande explicite) : si ce tiroir n'est pas le vrai menu des
    // modules (richMenu), #sidebar-toggle (desktop) renvoie vers le tableau de bord du rôle
    // connecté au lieu d'ouvrir ce petit tiroir local — même redirection que navToggle
    // ci-dessus quand aucun tiroir n'existe du tout. navToggle (mobile) n'est PAS concerné :
    // il garde toggleSidebar() dans tous les cas, comportement mobile inchangé.
    if (toggle) {
      if (richMenu) {
        toggle.addEventListener("click", toggleSidebar);
      } else {
        toggle.addEventListener("click", basculerMenuIci);
      }
    }
    // Petit tiroir local (pas le vrai menu des modules) : mobile aussi ouvre le menu complet sur
    // place, pour montrer les mêmes modules partout (2026-10-28).
    if (navToggle) navToggle.addEventListener("click", richMenu ? toggleSidebar : basculerMenuIci);
    if (close)    close.addEventListener("click", () => closeSidebar(true));
    if (backdrop) backdrop.addEventListener("click", () => closeSidebar(true));

    // Se replie automatiquement dès qu'un module est sélectionné, sur tous les formats
    sidebar.querySelectorAll("a").forEach(a => {
      a.addEventListener("click", () => closeSidebar(true, true));
    });

    // Fermer avec Échap
    document.addEventListener("keydown", e => {
      if (e.key === "Escape") closeSidebar(true);
    });

    // Préférence mémorisée : ne rouvre au chargement que si l'utilisateur avait
    // explicitement laissé la sidebar ouverte lors de sa dernière visite.
    // Réservé au vrai menu des modules : le petit tiroir local n'est plus jamais ouvert par le
    // bouton menu (2026-10-28) — il se rouvrirait seul ici avec une préférence venue d'un
    // tableau de bord.
    if (richMenu && localStorage.getItem(LS_KEY) === "0") openSidebar(false);

    // Ouverture automatique du menu à l'arrivée par un ancien lien « …#da-menu » — repère
    // retiré de l'URL aussitôt utilisé pour ne pas rouvrir le menu à chaque rechargement.
    if (location.hash === "#da-menu") {
      history.replaceState(null, "", location.pathname + location.search);
      if (richMenu) openSidebar(false); else ouvrirMenuIci();
    }

    // Arrivée depuis le menu ouvert « sur place » (voir ouvrirMenuIci) : un module à section du
    // tableau de bord est visé par #da-go=data-section:valeur. On clique le vrai lien de ce
    // tiroir une fois que le tableau de bord a branché ses gestionnaires (variable selon la
    // page : souvent après un appel réseau).
    // Les tableaux de bord qui lisent déjà le hash (initiative, collectivité, administrateur)
    // reçoivent #valeur tout court ; les autres #da-go=attribut:valeur. Dans les deux cas on
    // double d'un clic sur le vrai lien tant qu'il n'est pas actif (6 essais au plus, arrêt au
    // premier geste de l'utilisateur), et le repère n'est retiré de l'URL qu'à la fin.
    let aller = /^#da-go=(data-[a-z]*section):(.+)$/.exec(location.hash);
    if (!aller) {
      const brut = /^#([a-z0-9_-]+)$/i.exec(location.hash);
      if (brut && sidebar.querySelector('a[data-section="' + brut[1] + '"]')) aller = [brut[0], "data-section", brut[1]];
    }
    if (aller && richMenu) {
      let valeur = aller[2];
      try { valeur = decodeURIComponent(valeur); } catch (e) { /* valeur brute */ }
      valeur = valeur.replace(/["\\]/g, "");
      const hashOrigine = location.hash;
      let ticks = 0, clics = 0, geste = false;
      const stopGeste = () => { geste = true; };
      ["pointerdown", "keydown"].forEach(ev => document.addEventListener(ev, stopGeste, { once: true, capture: true }));
      const cherche = setInterval(() => {
        const lien = sidebar.querySelector("a[" + aller[1] + '="' + valeur + '"]');
        if (lien && !geste && clics < 6 && ticks >= 2 && !lien.classList.contains("active")) { clics++; lien.click(); }
        if (++ticks > 24 || geste) {
          clearInterval(cherche);
          if (location.hash === hashOrigine) history.replaceState(null, "", location.pathname + location.search);
        }
      }, 250);
    }
  })();

  applyAuthState();
  initLangSelector();
  initAnnuaire();
  initVitrines();
  initFicheInitiative();
  initMessagerie();
  initDashboardUtilisateur();
  initActualites();
  initEvenements();
  initFilActualite();
  initCampagnes();
  initProjetsDiaspoActif();
  initConfidentialite();
  initObservatoire();
  initApercuCiblage();
  initProfilUtilisateur();
  initFormations();
  renderAllAdSlots();
  applyTranslations();

  // ── Barre de recherche des modules (sidebar) : suggestions floues au fil de la frappe
  // Réutilisable : le menu des modules ouvert « sur place » (initSidebarMobile) l'appelle sur son propre tiroir une fois ses modules chargés.
  window.daRechercheMenu = function initSidebarSearch(sidebar) {
    const brand = sidebar && sidebar.querySelector(".brand");
    if (!sidebar || !brand || sidebar.querySelector(".sb-search-wrap")) return;

    function sbNormalize(s) {
      return (s || "").normalize("NFD").replace(new RegExp("[\\u0300-\\u036f]", "g"), "").replace(/[^\p{L}\p{N}\s]/gu, "").toLowerCase().trim();
    }
    function sbEsc(s) { return (s || "").replace(/[&<>"']/g, c => ({ "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;" }[c])); }
    function sbScore(text, query) {
      if (!query) return 0;
      if (text === query) return 100;
      if (text.startsWith(query)) return 90;
      if (text.includes(query)) return 70;
      const words = text.split(/\s+/);
      if (words.some(w => w.startsWith(query))) return 60;
      if (words.some(w => w.includes(query))) return 45;
      // Correspondance approximative : les lettres de la recherche apparaissent dans l'ordre
      let ti = 0;
      for (let qi = 0; qi < query.length; qi++) {
        const idx = text.indexOf(query[qi], ti);
        if (idx === -1) return 0;
        ti = idx + 1;
      }
      return 20;
    }

    const links = Array.from(sidebar.querySelectorAll("a")).filter(a => a.id !== "sidebar-close");
    const items = links.map(a => {
      const clone = a.cloneNode(true);
      // "button" en plus de "span" (2026-09-20, bug réel constaté, capture à l'appui) : le
      // bouton d'aide "?" posé par assets/module-aide-ui.js (.module-aide-btn) est un
      // <button>, pas un <span> — il survivait donc à ce nettoyage et son texte "?" se
      // retrouvait collé au nom du module dans les résultats de recherche ("Paramètres
      // Boutique?"). Un <a> de sidebar ne porte jamais d'autre bouton que ce type de
      // contrôle auxiliaire, jamais une partie du libellé lui-même.
      /* Menu en cartes (assets/menu-modules-cartes.js) : le titre est dans un <span class="mmc-titre"> — le retrait des <span> ci-dessous le viderait. */
      const titreCarte = a.querySelector(".mmc-titre");
      clone.querySelectorAll("span, button").forEach(s => s.remove());
      const label = titreCarte ? titreCarte.textContent.trim() : (clone.textContent || "").trim();
      return { el: a, label, norm: sbNormalize(label) };
    }).filter(it => it.label);
    if (!items.length) return;

    const wrap = document.createElement("div");
    wrap.className = "sb-search-wrap";
    wrap.style.cssText = "position:relative;padding:0 0 14px;";
    wrap.innerHTML = `
      <input type="text" id="sb-search-input" placeholder="Rechercher un module..." autocomplete="off"
        style="width:100%;box-sizing:border-box;padding:11px 13px;border-radius:10px;border:none;background:#fff;color:#0D2B4E;font-size:14px;font-weight:600;outline:none;">
      <div class="sb-search-results" style="display:none;position:absolute;left:0;right:0;top:calc(100% - 10px);background:#fff;border-radius:10px;box-shadow:0 14px 30px rgba(0,0,0,.35);z-index:60;max-height:320px;overflow-y:auto;"></div>
    `;
    brand.insertAdjacentElement("afterend", wrap);

    const input = wrap.querySelector("#sb-search-input");
    const results = wrap.querySelector(".sb-search-results");

    /* Résultat « en carte » (2026-11-14, demande explicite) : une recherche garde les repères du menu — icône, description, niveau
       (Premium = carte dorée, Standard = carte bleue, mêmes styles que les cartes du menu) et DOSSIER où se trouve le module
       (titre de groupe, ou catégorie dans le tiroir Administrateur). Seulement quand le menu est en cartes (assets/menu-modules-cartes.js) ;
       sinon le résultat reste la ligne blanche d'avant. */
    function dossierDe(a) {
      const cats = sidebar.dataset.mmcCats;
      if (cats && a.dataset.mmcCat) {
        try { const c = JSON.parse(cats).find(x => x[0] === a.dataset.mmcCat); if (c && c[1]) return c[1]; } catch (e) { /* catégories illisibles : on retombe sur le titre de groupe */ }
      }
      let groupe = "";
      for (const el of sidebar.querySelectorAll(".sb-group-lbl, a")) {
        if (el === a) break;
        if (el.classList.contains("sb-group-lbl") && !el.closest(".sb-bandeau-group,.sb-install-group")) groupe = (el.textContent || "").replace(/^[\s\p{Extended_Pictographic}\p{Emoji_Modifier}‍️⃣]+/u, "").replace(/\s+/g, " ").trim();
      }
      return groupe;
    }
    function ligneCarte(m, i) {
      const a = m.el, txt = a.querySelector(":scope > .mmc-txt");
      if (!txt || !a.dataset.mmcNiv) return null;
      const premium = a.dataset.mmcNiv === "premium" && !a.classList.contains("accred-lien");
      const desc = a.querySelector(".mmc-desc"), ico = a.querySelector(":scope > .mmc-ico .mmc-svg"), dossier = dossierDe(a);
      const niveau = premium ? "Premium" : "Standard";
      return `<div class="sb-search-item mmc-res" data-idx="${i}" data-niv="${premium ? "premium" : "standard"}" role="button" tabindex="0">`
        + `<span class="mmc-res-ico">${ico ? ico.outerHTML : ""}</span>`
        + `<span class="mmc-res-txt"><span class="mmc-res-titre">${sbEsc(m.label)}</span>`
        + (desc ? `<span class="mmc-res-desc">${sbEsc(desc.textContent.trim())}</span>` : "")
        + `<span class="mmc-res-lieu"><span class="mmc-res-niv">${niveau}${a.classList.contains("mmc-verrou") ? " · verrouillé" : ""}</span>`
        + (dossier ? `<span class="mmc-res-dossier">Dossier : ${sbEsc(dossier)}</span>` : "") + `</span></span></div>`;
    }
    function renderResults(matches) {
      if (!matches.length) {
        results.innerHTML = `<div style="padding:12px 14px;font-size:13px;color:#8a8f9c;">Aucun module trouvé.</div>`;
      } else {
        results.innerHTML = matches.map((m, i) => ligneCarte(m, i) || `<div class="sb-search-item" data-idx="${i}" style="padding:10px 14px;font-size:13.5px;font-weight:600;color:#0D2B4E;cursor:pointer;border-bottom:1px solid #eef0f4;">${sbEsc(m.label)}</div>`).join("");
        results.querySelectorAll(".sb-search-item").forEach((row, i) => {
          if (!row.classList.contains("mmc-res")) {
            row.addEventListener("mouseenter", () => row.style.background = "#f3f4f7");
            row.addEventListener("mouseleave", () => row.style.background = "");
          } else {
            row.addEventListener("keydown", e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); row.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true })); } });
          }
          row.addEventListener("mousedown", e => {
            e.preventDefault();
            matches[i].el.click();
            input.value = "";
            results.style.display = "none";
            results.innerHTML = "";
          });
        });
      }
      results.style.display = "block";
    }

    input.addEventListener("input", () => {
      const q = sbNormalize(input.value);
      if (!q) { results.style.display = "none"; results.innerHTML = ""; return; }
      /* Libellé relu à la frappe : le menu en cartes (assets/menu-modules-cartes.js) retire les émojis des libellés APRÈS la fabrication de cette liste. */
      const libelleActuel = a => { const t = a.querySelector(".mmc-titre"); return t ? t.textContent.trim() : null; };
      const matches = items.map(it => { const l = libelleActuel(it.el); return l ? { ...it, label: l, score: sbScore(sbNormalize(l), q) } : { ...it, score: sbScore(it.norm, q) }; })
        .filter(it => it.score > 0)
        .sort((a, b) => b.score - a.score)
        .slice(0, 8);
      renderResults(matches);
    });
    input.addEventListener("focus", () => { if (input.value.trim()) results.style.display = "block"; });
    input.addEventListener("keydown", e => {
      if (e.key === "Escape") { input.value = ""; results.style.display = "none"; results.innerHTML = ""; input.blur(); }
    });
    document.addEventListener("click", e => { if (!wrap.contains(e.target)) results.style.display = "none"; });
  };
  window.daRechercheMenu(document.querySelector(".sidebar"));

  // ── Groupe "Bandeau" dans la sidebar : reprend sur mobile les actions du bandeau du haut
  // qui n'ont plus de place à cet endroit (nav masquée, sélecteur de langue masqué, etc.)
  /* « Télécharger Diaspo'Actif » (2026-10-13, demande explicite) : bouton en tête du menu des modules qui installe l'application (raccourci sur
     l'écran du téléphone ou de l'ordinateur) — installation native en un clic quand le navigateur l'offre, sinon guide adapté + fichier
     raccourci (assets/telecharger-app.js, chargé seulement au clic). Absent une fois l'application installée. */
  window.daPartageMenu = function initSidebarTelecharger(sidebar) {
    if (!sidebar || sidebar.querySelector(".sb-install-group")) return;
    let installee = false;
    try { installee = matchMedia("(display-mode: standalone)").matches || navigator.standalone === true; } catch (e) { /* détection impossible : on affiche le bouton */ }
    /* Doré scintillant (2026-10-30, demande explicite) : même feuille que sur téléphone (assets/m.js) — dégradé d'or qui glisse + éclat qui balaie. */
    if (!document.getElementById("da-or-css")) {
      const st = document.createElement("style"); st.id = "da-or-css";
      st.textContent = '.da-or{position:relative;overflow:hidden;background:linear-gradient(110deg,#A97A12 0%,#E8B923 22%,#FFF1A8 40%,#F2C94C 52%,#B8860B 78%,#E8B923 100%) !important;background-size:240% 100% !important;animation:da-or-glisse 4s ease-in-out infinite alternate;box-shadow:0 0 0 1px rgba(255,236,160,.55),0 4px 16px rgba(232,185,35,.45) !important;font-weight:800;}'
        + '.da-or::after{content:"";position:absolute;top:0;bottom:0;left:-60%;width:40%;background:linear-gradient(100deg,transparent,rgba(255,250,220,.5),transparent);transform:skewX(-20deg);mix-blend-mode:soft-light;animation:da-or-eclat 2.8s ease-in-out infinite;pointer-events:none;}'
        + '@keyframes da-or-glisse{0%{background-position:0% 50%}100%{background-position:100% 50%}}@keyframes da-or-eclat{0%{left:-60%}55%,100%{left:130%}}'
        + '@media (prefers-reduced-motion:reduce){.da-or,.da-or::after{animation:none}}';
      document.head.appendChild(st);
    }
    const wrap = document.createElement("div");
    wrap.className = "sb-install-group";
    /* « Partager Diaspo'Actif » (2026-10-30, demande explicite : bouton « Télécharger » SOUS le bouton « Partager », comme sur téléphone) :
       invite quelqu'un à découvrir la plateforme (lien d'accueil, &via= = compte qui partage). Partage natif si disponible, sinon copie du lien. */
    const partageHtml = `<a href="#" id="sb-partage" role="button" style="display:flex!important;align-items:center;gap:8px;margin:8px 8px 0!important;padding:10px 12px!important;border-radius:10px;border:1px solid rgba(255,255,255,.35);background:rgba(255,255,255,.1)!important;color:#fff!important;font-weight:700;font-size:13px;text-decoration:none;">🔗 Partager Diaspo'Actif</a>`;
    wrap.innerHTML = partageHtml + (installee ? "" : `<a href="#" id="sb-install" class="da-or" role="button" style="display:flex!important;align-items:center;gap:8px;margin:8px 8px 6px!important;padding:10px 12px!important;border-radius:10px;background:linear-gradient(110deg,#A97A12 0%,#E8B923 22%,#FFF1A8 40%,#F2C94C 52%,#B8860B 78%,#E8B923 100%)!important;background-size:240% 100%!important;color:#1A2332!important;font-size:13px;text-decoration:none;">📲 Télécharger Diaspo'Actif</a>`);
    const anchor = sidebar.querySelector(".sb-search-wrap") || sidebar.querySelector(".brand");
    if (anchor) anchor.insertAdjacentElement("afterend", wrap); else sidebar.insertBefore(wrap, sidebar.firstChild);
    document.getElementById("sb-partage").addEventListener("click", async e => {
      e.preventDefault();
      let uid = ""; try { const u = await fetchCurrentUser(); if (u && u.id) uid = "via=" + u.id + "&"; } catch (er) { /* partage sans parrain */ }
      const url = location.origin + "/?" + uid + "r=" + Date.now().toString(36);
      try { if (navigator.share) { await navigator.share({ title: "Diaspo'Actif", text: "Diaspo'Actif — la plateforme mondiale de la diaspora engagée", url }); return; } }
      catch (er) { if (er && er.name === "AbortError") return; }
      try { await navigator.clipboard.writeText(url); alert("Lien copié ✓ — collez-le dans un message pour inviter vos proches."); }
      catch (er) { window.prompt("Copiez ce lien pour inviter vos proches :", url); }
    });
    if (installee) return;
    let promesse = null;
    document.getElementById("sb-install").addEventListener("click", e => {
      e.preventDefault();
      if (!promesse) promesse = window.DAInstall ? Promise.resolve() : new Promise((ok, ko) => {
        const sc = document.createElement("script");
        sc.src = "/assets/telecharger-app.js?v=2"; sc.onload = ok; sc.onerror = () => { promesse = null; ko(new Error("chargement")); };
        document.head.appendChild(sc);
      });
      promesse.then(() => window.DAInstall.ouvrir()).catch(() => alert("Installation indisponible pour le moment. Réessayez dans un instant."));
    });
  };
  window.daPartageMenu(document.querySelector(".sidebar"));

  (async function initSidebarBandeau() {
    const sidebar = document.querySelector(".sidebar");
    if (!sidebar || sidebar.querySelector(".sb-bandeau-group")) return;
    const anchor = sidebar.querySelector(".sb-search-wrap") || sidebar.querySelector(".brand");
    if (!anchor) return;

    const user = await fetchCurrentUser();
    const isAdmin = user?.role === "administrateur";

    // Accueil / Annuaire / Fil d'actualité RETIRÉS d'ici (doublon réel signalé le 2026-09-10) :
    // ces 3 liens de navigation sont déjà présents dans le vrai tiroir de chaque page qui en
    // a un (ex. index.html) — ce groupe ne doit reprendre QUE ce qui n'a effectivement plus
    // de place ailleurs sur mobile (recherche/langue/notifications/messages), comme le dit le
    // commentaire de initSidebarBandeau() ci-dessus, pas des liens de page déjà présents.
    const wrap = document.createElement("div");
    wrap.className = "sb-bandeau-group";
    wrap.innerHTML = `
      <span class="sb-group-lbl" style="display:block;font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:.8px;color:rgba(255,255,255,.4);padding:4px 8px 4px;">📱 Bandeau</span>
      <a href="messagerie.html">💬 Messages</a>
      <a href="#" id="sb-bandeau-notifs">🔔 Notifications</a>
      <div id="sb-bandeau-lang-wrap" style="margin-bottom:4px;"></div>
      ${isAdmin ? `<a href="#" id="sb-bandeau-comptes-test">🧪 Comptes test</a>` : ""}
    `;
    anchor.insertAdjacentElement("afterend", wrap);

    // Notifications : délègue au vrai bouton de la topbar (garde le dropdown correctement
    // rattaché à .notif-bell-wrap pour la logique "fermer au clic extérieur" existante).
    document.getElementById("sb-bandeau-notifs")?.addEventListener("click", e => {
      e.preventDefault();
      e.stopPropagation(); // sinon ce clic continue de remonter jusqu'à document APRÈS le clic
      document.getElementById("notif-bell-btn")?.click(); // délégué, qui referme aussitôt le dropdown
    });

    if (isAdmin) {
      document.getElementById("sb-bandeau-comptes-test")?.addEventListener("click", e => {
        e.preventDefault();
        if (window.openDemoTestModal) window.openDemoTestModal();
      });
    }

    // Langue : clone du vrai sélecteur (déjà peuplé par initLangSelector) pour rester synchronisé
    // sans dupliquer la logique de traduction — change réellement la langue via setLang().
    const realSel = document.getElementById("lang-select");
    if (realSel && realSel.options.length) {
      const clone = document.createElement("select");
      clone.id = "sb-bandeau-lang";
      clone.style.cssText = "width:100%;padding:11px 13px;border-radius:10px;border:none;background:#fff;color:#0D2B4E;font-size:14px;font-weight:600;";
      clone.innerHTML = realSel.innerHTML;
      clone.value = realSel.value;
      clone.addEventListener("change", () => { if (window.setLang) window.setLang(clone.value); });
      document.getElementById("sb-bandeau-lang-wrap").appendChild(clone);
    }
  })();

  // Barre de recherche globale dans la topbar (si présente)
  const searchInput = document.getElementById("global-search");
  if(searchInput) {
    searchInput.addEventListener("keydown", e => {
      if(e.key === "Enter" && searchInput.value.trim().length >= 2) {
        window.location.href = "recherche.html?q=" + encodeURIComponent(searchInput.value.trim());
      }
    });
  }

  // PWA Service Worker
  if("serviceWorker" in navigator) {
    navigator.serviceWorker.register("/sw.js").catch(()=>{});
  }

  // ── Heartbeat session : envoie 30s toutes les 30s si connecté
  (function startHeartbeat() {
    const beat = () => document.hidden ? null : fetch("/api/session/heartbeat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ secs: 30 })
    }).catch(() => {});
    // Premier battement après 10s pour laisser la page se charger
    setTimeout(beat, 10000);
    setInterval(beat, 30000);
  })();

  // ── O-Z : chargement automatique sur toutes les pages
  if (!window.__OZ_LOADED && !document.getElementById('oz-root')) {
    const _ozS = document.createElement('script');
    _ozS.src = '/assets/oz.js?v=76';
    _ozS.defer = true;
    document.head.appendChild(_ozS);
  }

  // ── Intégrer OZ + Chatbot dans la topbar (même ligne que le sélecteur de langue)
  function _insertIaSlots() {
    if (document.getElementById('ia-slots')) return;
    var tbr = document.querySelector('.topbar-right');
    if (!tbr) return;
    var slots = document.createElement('div');
    slots.id = 'ia-slots';
    slots.style.cssText = 'display:flex;align-items:center;gap:8px;flex-shrink:0;';
    var auth = document.getElementById('auth-area');
    tbr.insertBefore(slots, auth || null);
  }

  function _moveToSlots() {
    _insertIaSlots();
    var slots = document.getElementById('ia-slots');
    if (!slots) return;
    // Chatbot FAB
    var fab = document.getElementById('cb-fab');
    if (fab && fab.parentElement !== slots) {
      fab.style.cssText = 'position:relative;';
      slots.appendChild(fab);
    }
    // OZ root
    var ozRoot = document.getElementById('oz-root');
    if (ozRoot && ozRoot.parentElement !== slots) {
      ozRoot.style.position = 'relative';
      ozRoot.style.top = ''; ozRoot.style.left = '';
      slots.appendChild(ozRoot);
    }
  }

  // Attendre que OZ et chatbot soient chargés
  _insertIaSlots();
  setTimeout(_moveToSlots, 900);
  setTimeout(_moveToSlots, 1800);
});

/* ── Support technique : bouton flottant present partout ou app.js est charge ──
   Injecte dynamiquement assets/support-technique.js une seule fois, evitant
   d'editer chaque page HTML individuellement (cf. module Support technique). ── */
(function loadSupportTechnique(){
  if (document.querySelector('script[src*="support-technique.js"]')) return;
  var s = document.createElement('script');
  s.src = 'assets/support-technique.js';
  document.body.appendChild(s);
})();

/* ── Support Pilote : veille des notifications d'assistance sur TOUTES les pages ──
   Un membre peut être notifié qu'un administrateur a accepté sa demande pendant qu'il
   navigue n'importe où sur le site (pas seulement sur support-pilote.html) : ce script doit
   donc tourner partout, comme O-Z/support-technique ci-dessus. */
(function loadAssistance(){
  if (document.querySelector('script[src*="assistance.js"]')) return;
  var s = document.createElement('script');
  s.src = 'assets/assistance.js';
  document.body.appendChild(s);
})();

/* ── Koffi, guide de navigation (2026-11-01) : « dans chaque onglet, Koffi peut aider à naviguer ».
   Déclencheur masqué #kn-fab, repris par le concentrateur d'assistance ci-dessous (entrée « Koffi — où aller ? »). Le script de la fenêtre n'est chargé qu'au premier clic :
   aucune requête, aucun appel à l'IA tant que la personne n'a pas ouvert Koffi. Compte connecté uniquement (appelé depuis l'en-tête connecté). ── */
function injecterKoffiNavigation() {
  if (document.getElementById('kn-fab')) return;
  var b = document.createElement('button');
  b.type = 'button'; b.id = 'kn-fab'; b.style.display = 'none'; b.setAttribute('aria-label', "Koffi, guide de navigation");
  b.addEventListener('click', function () {
    var ouvrir = function () { if (window.KoffiNavigation) window.KoffiNavigation.ouvrir({ telephone: false }); };
    if (window.KoffiNavigation) return ouvrir();
    var s = document.createElement('script'); s.src = '/assets/koffi-navigation.js?v=4'; s.onload = ouvrir; document.body.appendChild(s);
  });
  document.body.appendChild(b);
}

/* ── Concentrateur d'assistance : fusionne Support technique + Chatbot + O-Z
   en un seul bouton flottant (badge = nombre d'assistants disponibles),
   pour ne pas encombrer l'écran de 3 icônes séparées sur mobile. Les 3
   déclencheurs d'origine sont masqués (pas supprimés) et simplement
   "cliqués" par code au choix dans le menu — aucune de leurs logiques
   internes n'est dupliquée. ── */
(function buildAssistantHub(){
  var ASSISTANTS = [
    {key:'koffi', label:'Koffi — où aller ?', icon:'', sel:'#kn-fab'},
    {key:'support', label:'Signaler un problème', icon:'🛠️', sel:'#st-fab, #st-sidebar-link'},
    {key:'chatbot', label:"Chatbot Diaspo'Actif", icon:'💬', sel:'#cb-fab'},
    {key:'oz', label:'Assistant O-Z', icon:'🌍', sel:'#oz-bubble'}
  ];
  var found = {};
  var hubBtn = null, hubMenu = null;

  /* Bouton Koffi déplaçable (souris ou doigt) : fonction commune assets/koffi-deplacable.js, chargée à la demande. */
  function rendreDeplacable(el, cle){
    var go = function(){ if (window.KoffiDeplacable) window.KoffiDeplacable(el, cle); };
    if (window.KoffiDeplacable) return go();
    var sc = document.createElement('script'); sc.src = '/assets/koffi-deplacable.js?v=1'; sc.onload = go; document.body.appendChild(sc);
  }

  function buildHub(){
    if (document.getElementById('assist-hub-fab')) return;
    hubBtn = document.createElement('button');
    hubBtn.id = 'assist-hub-fab';
    hubBtn.type = 'button';
    hubBtn.setAttribute('aria-label', "Assistance Diaspo'Actif");
    hubBtn.innerHTML = '💬<span id="assist-hub-badge">0</span>';
    hubBtn.addEventListener('click', function(e){
      e.stopPropagation();
      /* Compte connecté : Koffi est l'assistant unique, le bouton l'ouvre directement. */
      if (found.koffi) { var k = document.querySelector('#kn-fab'); if (k) k.click(); return; }
      hubMenu.classList.toggle('open');
    });
    document.body.appendChild(hubBtn);

    hubMenu = document.createElement('div');
    hubMenu.id = 'assist-hub-menu';
    document.body.appendChild(hubMenu);

    var style = document.createElement('style');
    style.textContent =
      '#assist-hub-fab{position:fixed;bottom:20px;right:20px;z-index:1097;width:52px;height:52px;border-radius:50%;border:none;'+
      'background:linear-gradient(135deg,#2563EB,#1d4ed8);color:#fff;font-size:22px;cursor:pointer;'+
      'box-shadow:0 6px 18px rgba(37,99,235,.4);display:flex;align-items:center;justify-content:center;}'+
      '#assist-hub-badge{position:absolute;top:-4px;right:-4px;background:#ef4444;color:#fff;font-size:11px;font-weight:800;'+
      'border-radius:50%;width:19px;height:19px;display:flex;align-items:center;justify-content:center;border:2px solid #fff;}'+
      '#assist-hub-menu{display:none;position:fixed;bottom:82px;right:20px;z-index:1097;background:#fff;border-radius:14px;'+
      'box-shadow:0 8px 30px rgba(0,0,0,.22);overflow:hidden;min-width:230px;}'+
      '#assist-hub-menu.open{display:block;}'+
      '#assist-hub-menu button{width:100%;display:flex;align-items:center;gap:10px;padding:13px 16px;border:none;background:#fff;'+
      'font-size:13.5px;font-weight:600;color:#0D2B4E;cursor:pointer;text-align:left;border-bottom:1px solid #eef2f8;}'+
      '#assist-hub-menu button:last-child{border-bottom:none;}'+
      '#assist-hub-menu button:hover{background:#f5f8fc;}'+
      '#assist-hub-menu .ic{font-size:19px;}'+
      '@media(max-width:600px){#assist-hub-fab{bottom:88px;right:14px;width:48px;height:48px;font-size:19px;}'+
      '#assist-hub-menu{bottom:146px;right:14px;}}'+
      '#assist-hub-fab.koffi{background:#0D2B4E;padding:0;box-shadow:0 6px 18px rgba(13,43,78,.4),0 0 0 2px #F26422;}'+
      '#assist-hub-fab.koffi img{width:100%;height:100%;border-radius:50%;display:block;background:#fff;}'+
      /* Un seul Koffi par écran : sur l'Annuaire (conseiller) et les Événements (guide), la page a déjà son propre Koffi, donc le visage global s'efface.
         En CSS pur (:has) pour ne pas dépendre de l'ordre de chargement des scripts ; si le Koffi de la page est absent (compte non éligible), le global reste. */
      /* 2026-11-21 (signalement de Mme Agnelé, Moov To Learn : « elle voit deux Koffi, un petit et un grand ») : la règle ne couvrait que
         l'Annuaire, les Événements et les Sondages ; la page Formations (Koffi de création, gros bouton), l'inscription, le Business Plan,
         l'administration et le tuteur de formation affichaient EN PLUS le petit visage global. Désormais TOUT Koffi de page l'efface.
         .kb-root.kb-sansbtn = Business Plan ouvert depuis un autre bouton (pas de pastille propre) : le global reste. Le Koffi de création
         (.kc-btn) se montre/se cache en JS : il pose body.koffi-page-actif tant qu'il est disponible (voir assets/koffi-createur.js). */
      'body:has(.ka-root, .ke-root, .ks-root, .ki-root, .kad-root, .kf-root, .kr-root, .kb-root:not(.kb-sansbtn)) #assist-hub-fab,body.koffi-page-actif #assist-hub-fab,'+
      'body:has(.ka-root, .ke-root, .ks-root, .ki-root, .kad-root, .kf-root, .kr-root, .kb-root:not(.kb-sansbtn)) #assist-hub-menu,body.koffi-page-actif #assist-hub-menu{display:none !important;}'+
      '.assist-hub-hidden{display:none !important;}';
    document.head.appendChild(style);

    document.addEventListener('click', function(e){
      if (hubMenu.classList.contains('open') && !hubMenu.contains(e.target) && e.target !== hubBtn) {
        hubMenu.classList.remove('open');
      }
    });
  }

  function renderMenu(){
    var keys = Object.keys(found);
    hubMenu.innerHTML = ASSISTANTS.filter(function(a){ return found[a.key]; }).map(function(a){
      return '<button type="button" data-key="'+a.key+'"><span class="ic">'+a.icon+'</span>'+a.label+'</button>';
    }).join('');
    hubMenu.querySelectorAll('button').forEach(function(btn){
      btn.addEventListener('click', function(){
        hubMenu.classList.remove('open');
        var a = ASSISTANTS.filter(function(x){ return x.key === btn.dataset.key; })[0];
        var trigger = document.querySelector(a.sel);
        if (trigger) setTimeout(function(){ trigger.click(); }, 0);
      });
    });
    var badge = document.getElementById('assist-hub-badge');
    if (badge) badge.textContent = keys.length;
    /* Koffi disponible (compte connecté) : plus de pastille bleue ni de menu, le visage de Koffi à la place.
       Les anciens assistants restent masqués (jamais supprimés). Visiteur sans Koffi : l'ancien concentrateur. */
    if (found.koffi && hubBtn && !hubBtn.classList.contains('koffi')) {
      hubBtn.classList.add('koffi');
      hubBtn.innerHTML = '<img src="/assets/koffi-avatar-96.webp" alt="" width="52" height="52">';
      hubBtn.setAttribute('aria-label', 'Koffi, votre assistant');
      hubBtn.title = 'Koffi, votre assistant (glissez pour le déplacer)';
      hubMenu.classList.remove('open');
      rendreDeplacable(hubBtn, 'da_koffi_pos_pc');
    }
  }

  var attempts = 0;
  var poll = setInterval(function(){
    attempts++;
    var changed = false;
    ASSISTANTS.forEach(function(a){
      if (found[a.key]) return;
      var el = document.querySelector(a.sel);
      if (el) {
        found[a.key] = true; changed = true;
      }
    });
    // Réaffirmer la classe de masquage à chaque tour : _moveToSlots() peut
    // réécrire style.cssText sur #cb-fab après coup et effacerait un simple
    // style inline — une classe survit à ce remplacement.
    ASSISTANTS.forEach(function(a){
      if (!found[a.key]) return;
      document.querySelectorAll(a.sel).forEach(function(x){ x.classList.add('assist-hub-hidden'); });
    });
    if (changed) {
      buildHub();
      renderMenu();
    }
    if (attempts > 60) clearInterval(poll);   /* 15 s : l'en-tête connecté (qui pose #kn-fab) peut arriver après les autres assistants */
  }, 250);
})();

/* ══════════════════════════════════════════════════════════════════════════
   CYCLE DE VIE PREMIUM — INTERFACE
   ──────────────────────────────────────────────────────────────────────────
   Deux éléments prévus au cahier des charges « fin d'abonnement Premium » :

   1. Fenêtre d'alerte à partir de J-60 : date d'expiration, jours restants,
      rappel des avantages, invitation au renouvellement.
   2. Message de blocage des modules privés une fois l'abonnement expiré.

   Le statut vient d'une source unique (/api/premium/statut), jamais recalculé
   ici : c'est la dispersion des règles qui avait laissé certains modules
   protégés seulement côté navigateur.
   ══════════════════════════════════════════════════════════════════════════ */

let __premiumStatut = null;

async function premiumStatut(forcer) {
  if (__premiumStatut && !forcer) return __premiumStatut;
  try {
    const r = await fetch('/api/premium/statut', { credentials: 'include' });
    if (!r.ok) return null;
    __premiumStatut = await r.json();
    return __premiumStatut;
  } catch (_) { return null; }
}

/* La fenêtre ne doit pas réapparaître à chaque page : une fois par jour suffit
   pour informer sans harceler. Le rappel devient quotidien dans la dernière
   semaine, où l'urgence est réelle. */
function premiumAlerteDejaVue(st) {
  const cle = 'da_premium_alerte_' + (st.date_expiration || '') ;
  const dernier = localStorage.getItem(cle);
  if (!dernier) return false;
  const heures = (Date.now() - Number(dernier)) / 3600000;
  return heures < 24;
}
function premiumMarquerAlerteVue(st) {
  try { localStorage.setItem('da_premium_alerte_' + (st.date_expiration || ''), String(Date.now())); } catch (_) {}
}

const PREMIUM_AVANTAGES = [
  '📣 Campagnes publicitaires',
  '📅 Événements et billetterie',
  '🎓 Création de formations',
  '🎫 Cotisations et adhésions',
  '🗳️ Votes sécurisés',
  '⭐ Boutique publique personnalisable',
];

window.fermerAlertePremium = function () {
  const o = document.getElementById('premium-alerte-modal');
  if (o) o.remove();
};

/* Fenêtre d'alerte — à partir de 60 jours avant l'échéance. */
function afficherAlertePremium(st) {
  if (document.getElementById('premium-alerte-modal')) return;
  const j = st.jours_restants;
  const dateFr = st.date_expiration ? new Date(st.date_expiration).toLocaleDateString('fr-FR') : '—';
  const urgent = j !== null && j <= 7;

  const o = document.createElement('div');
  o.id = 'premium-alerte-modal';
  o.style.cssText = 'position:fixed;inset:0;background:rgba(13,27,42,.7);z-index:2500;display:flex;align-items:center;justify-content:center;padding:18px;';
  o.innerHTML =
    '<div style="background:#fff;border-radius:16px;max-width:440px;width:100%;overflow:hidden;box-shadow:0 20px 60px rgba(0,0,0,.3);">'
    + '<div style="background:linear-gradient(135deg,' + (urgent ? '#c2410c,#f97316' : '#c8960c,#f2c94c') + ');padding:20px 24px;position:relative;">'
    +   '<button onclick="fermerAlertePremium()" aria-label="Fermer" style="position:absolute;top:12px;right:14px;background:rgba(255,255,255,.35);border:none;border-radius:50%;width:28px;height:28px;font-size:15px;cursor:pointer;line-height:1;">×</button>'
    +   '<div style="font-size:12px;font-weight:800;letter-spacing:.06em;text-transform:uppercase;opacity:.9;">👑 Abonnement Premium</div>'
    +   '<h2 style="margin:6px 0 0;font-size:19px;color:#2a1e00;">Votre abonnement arrive bientôt à expiration</h2>'
    + '</div>'
    + '<div style="padding:20px 24px;">'
    +   '<div style="display:flex;gap:14px;margin-bottom:16px;">'
    +     '<div style="flex:1;background:#F8FAFD;border-radius:10px;padding:12px;text-align:center;">'
    +       '<div style="font-size:22px;font-weight:800;color:' + (urgent ? '#c2410c' : '#0D2B4E') + ';">' + (j !== null ? j : '—') + '</div>'
    +       '<div style="font-size:11px;color:#6C757D;">jour' + (j > 1 ? 's' : '') + ' restant' + (j > 1 ? 's' : '') + '</div>'
    +     '</div>'
    +     '<div style="flex:1;background:#F8FAFD;border-radius:10px;padding:12px;text-align:center;">'
    +       '<div style="font-size:14.5px;font-weight:800;color:#0D2B4E;margin-top:4px;">' + dateFr + '</div>'
    +       '<div style="font-size:11px;color:#6C757D;">date d\'expiration</div>'
    +     '</div>'
    +   '</div>'
    +   '<div style="font-size:11.5px;font-weight:800;color:#6C757D;text-transform:uppercase;letter-spacing:.04em;margin-bottom:7px;">Ce que vous conservez en renouvelant</div>'
    +   '<ul style="margin:0 0 14px;padding-left:18px;font-size:13px;line-height:1.8;color:#374151;">'
    +     PREMIUM_AVANTAGES.map(function (a) { return '<li>' + a + '</li>'; }).join('')
    +   '</ul>'
    /* Point rassurant essentiel : l'expiration ne détruit rien. Sans cette phrase,
       l'alerte se lit comme une menace sur les données. */
    +   '<div style="background:#F0FDF4;border:1px solid #86EFAC;border-radius:9px;padding:10px 12px;font-size:12.5px;color:#166534;line-height:1.55;margin-bottom:16px;">'
    +     '✓ <strong>Aucune donnée n\'est supprimée</strong> à l\'expiration. Vos contenus sont conservés et redeviennent accessibles dès le renouvellement.'
    +   '</div>'
    +   '<a href="premium.html" style="display:block;text-align:center;background:linear-gradient(135deg,#c8960c,#f2c94c);color:#2a1e00;font-weight:800;padding:13px;border-radius:10px;text-decoration:none;">Renouveler mon abonnement</a>'
    +   '<button onclick="fermerAlertePremium()" style="display:block;width:100%;margin-top:8px;background:none;border:none;color:#6C757D;font-size:12.5px;cursor:pointer;padding:6px;">Plus tard</button>'
    + '</div>'
    + '</div>';
  document.body.appendChild(o);
  o.addEventListener('click', function (e) { if (e.target === o) window.fermerAlertePremium(); });
  premiumMarquerAlerteVue(st);
}

/* Bandeau permanent une fois l'abonnement expiré — modules privés bloqués.
   Bandeau et non fenêtre : à ce stade le message doit rester visible en
   permanence, sans qu'on puisse le refermer et l'oublier. */
function afficherBandeauPremiumExpire(st) {
  if (document.getElementById('premium-expire-bandeau')) return;
  const cible = document.querySelector('.content') || document.querySelector('main') || document.body;
  const b = document.createElement('div');
  b.id = 'premium-expire-bandeau';
  b.style.cssText = 'margin:0 0 18px;padding:14px 16px;background:#FEF2F2;border:1.5px solid #FCA5A5;border-radius:12px;display:flex;gap:12px;align-items:flex-start;flex-wrap:wrap;';
  b.innerHTML =
    '<div style="flex:1;min-width:200px;">'
    + '<div style="font-weight:800;color:#991b1b;font-size:13.5px;">🔒 Votre abonnement Premium est arrivé à expiration</div>'
    + '<div style="font-size:12.5px;color:#991b1b;margin-top:4px;line-height:1.6;">'
    +   'Renouvelez votre abonnement pour retrouver l\'accès à vos fonctionnalités Premium. '
    +   '<strong>Vos données, configurations et contenus sont conservés</strong> — rien n\'a été supprimé.'
    + '</div>'
    + '</div>'
    + '<a href="premium.html" style="flex:none;background:linear-gradient(135deg,#c8960c,#f2c94c);color:#2a1e00;font-weight:800;font-size:12.5px;padding:9px 16px;border-radius:9px;text-decoration:none;white-space:nowrap;">Renouveler</a>';
  cible.insertBefore(b, cible.firstChild);
}

/* Bandeau permanent pendant le délai de grâce après un prélèvement échoué (7 jours) —
   l'accès Premium reste actif le temps de régulariser, contrairement à l'expiration. */
function afficherBandeauPremiumImpaye(st) {
  if (document.getElementById('premium-impaye-bandeau')) return;
  const cible = document.querySelector('.content') || document.querySelector('main') || document.body;
  const j = st.jours_restants;
  const b = document.createElement('div');
  b.id = 'premium-impaye-bandeau';
  b.style.cssText = 'margin:0 0 18px;padding:14px 16px;background:#FFFBEB;border:1.5px solid #FCD34D;border-radius:12px;display:flex;gap:12px;align-items:flex-start;flex-wrap:wrap;';
  b.innerHTML =
    '<div style="flex:1;min-width:200px;">'
    + '<div style="font-weight:800;color:#92400E;font-size:13.5px;">⚠️ Le paiement de votre abonnement Premium a échoué</div>'
    + '<div style="font-size:12.5px;color:#92400E;margin-top:4px;line-height:1.6;">'
    +   'Régularisez sous <strong>' + (j !== null ? j : '7') + ' jour' + (j > 1 ? 's' : '') + '</strong> pour conserver votre accès Premium. '
    +   'Vérifiez votre moyen de paiement.'
    + '</div>'
    + '</div>'
    + '<a href="mes-paiements.html" style="flex:none;background:linear-gradient(135deg,#c8960c,#f2c94c);color:#2a1e00;font-weight:800;font-size:12.5px;padding:9px 16px;border-radius:9px;text-decoration:none;white-space:nowrap;">Régulariser</a>';
  cible.insertBefore(b, cible.firstChild);
}

/* Bandeaux de rappel de fin de Premium gratuit (2026-10-09, demande explicite) : blanc (J-21), vert (J-15), jaune (J-1).
   Ton d'invitation, toujours rattaché à la date d'échéance. Fermable ; revient au niveau suivant. Jamais pour un abonnement payant. */
function afficherBandeauPremiumRappel(st) {
  if (document.getElementById('premium-rappel-bandeau')) return;
  const j = st.jours_restants; if (j === null || j > 21) return;
  const niv = j > 15 ? 'blanc' : (j > 1 ? 'vert' : 'jaune');
  const cle = 'da_prem_rappel_' + niv + '_' + (st.date_expiration || '');
  try { if (localStorage.getItem(cle)) return; } catch (_) {}
  const date = st.date_expiration ? new Date(st.date_expiration).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' }) : '';
  const C = { blanc: ['#FFFFFF', '#CBD6E6', '#0D2B4E', '#E6EDF8', '#0D2B4E', '#FFFFFF', '👑'],
              vert:  ['#E3F5E8', '#5FBF7C', '#11492A', '#C4EBCF', '#15803D', '#FFFFFF', '🌱'],
              jaune: ['#FFF1B8', '#E8B923', '#4D3800', '#FFE07A', '#2A1E00', '#FFE27A', '⏰'] }[niv];
  const titre = niv === 'blanc' ? 'Si vous avez apprécié le statut Premium, nous vous invitons à y souscrire avant le ' + date + '.'
    : niv === 'vert' ? 'Si le statut Premium vous a plu, nous vous invitons à y souscrire avant le ' + date + '.'
    : 'Si vous avez apprécié le statut Premium, nous vous invitons à y souscrire avant demain, ' + date + '.';
  const detail = niv === 'blanc' ? 'Merci d\u2019avoir testé Premium avec nous. Quoi que vous décidiez, vos contenus sont conservés. Le statut Premium est pris en compte pour les Comptes à l\u2019honneur.'
    : niv === 'vert' ? 'Il reste ' + j + ' jours. En souscrivant, vous poursuivez sans interruption, et rien ne change pour vos adhérents.'
    : 'Votre période gratuite s\u2019achève demain. Aucune donnée n\u2019est supprimée, dans tous les cas.';
  const cible = document.querySelector('.content') || document.querySelector('main') || document.body;
  const b = document.createElement('div');
  b.id = 'premium-rappel-bandeau'; b.setAttribute('role', 'status');
  b.style.cssText = 'margin:0 0 18px;padding:12px 16px;background:' + C[0] + ';border:1.5px solid ' + C[1] + ';border-radius:12px;color:' + C[2] + ';display:flex;gap:12px;align-items:center;flex-wrap:wrap;';
  b.innerHTML =
    '<span aria-hidden="true" style="flex:none;width:34px;height:34px;border-radius:50%;background:' + C[3] + ';display:grid;place-items:center;font-size:17px;">' + C[6] + '</span>'
    + '<div style="flex:1;min-width:200px;"><div style="font-weight:800;font-size:13.5px;line-height:1.4;">' + titre + '</div>'
    + '<div style="font-size:12.5px;margin-top:3px;opacity:.88;line-height:1.5;">' + detail + '</div></div>'
    + '<a href="premium.html" style="flex:none;background:' + C[4] + ';color:' + C[5] + ';font-weight:800;font-size:12.5px;padding:9px 16px;border-radius:9px;text-decoration:none;white-space:nowrap;">' + (niv === 'blanc' ? 'Découvrir Premium' : 'Souscrire à Premium') + '</a>'
    + '<button type="button" aria-label="Fermer" style="flex:none;background:none;border:0;font-size:20px;line-height:1;color:inherit;opacity:.6;cursor:pointer;padding:4px 6px;">×</button>';
  b.querySelector('button').onclick = function () { try { localStorage.setItem(cle, '1'); } catch (_) {} b.remove(); };
  cible.insertBefore(b, cible.firstChild);
}

/* Point d'entrée : appelé au chargement des espaces personnels. */
window.initCyclePremium = async function () {
  const st = await premiumStatut();
  if (!st || !st.concerne) return;
  if (st.statut === 'expire') { afficherBandeauPremiumExpire(st); return; }
  if (st.statut === 'impaye') { afficherBandeauPremiumImpaye(st); return; }
  if (st.statut === 'bientot_expire') {
    /* Gratuité (aucun montant payé) : bandeaux doux à partir de J-21, plus de fenêtre. Abonnement payant : fenêtre de renouvellement habituelle. */
    if (!(Number(st.montant_paye || 0) > 0)) afficherBandeauPremiumRappel(st);
    else if (!premiumAlerteDejaVue(st)) afficherAlertePremium(st);
  }
};

/* Affiche le message du serveur lorsqu'une action est refusée faute d'abonnement.
   Le texte vient de la réponse 402 : une seule formulation, côté serveur. */
window.gererRefusPremium = function (reponse, donnees) {
  if (!reponse || reponse.status !== 402) return false;
  const msg = (donnees && donnees.error) || "Votre abonnement Premium est arrivé à expiration.";
  alert(msg);
  premiumStatut(true).then(function (st) { if (st && st.statut === 'expire') afficherBandeauPremiumExpire(st); });
  return true;
};

document.addEventListener('DOMContentLoaded', function () {
  /* Uniquement sur les espaces personnels : inutile d'alerter un visiteur. */
  if (/dashboard|profil|premium/i.test(location.pathname)) {
    setTimeout(function () { window.initCyclePremium(); }, 1200);
  }
});

/* ══════════════════════════════════════════════════════════════════════════
   BOUTON DE CONTACT — composant partagé
   ──────────────────────────────────────────────────────────────────────────
   Affiche la SEULE action possible, au lieu de proposer « Message » puis d'opposer un
   refus au clic : « Établir contact » tant que le lien n'existe pas, « Demande en
   attente » si elle est déjà partie, « Message » une fois le contact établi.

   La décision vient toujours du serveur (/api/relation-statut) : l'interface la reflète,
   elle ne la rejoue pas. Deux implémentations de la même règle finiraient par diverger,
   et c'est l'interface qui aurait tort.

   Usage : <span data-relation-user="123"></span>
   puis window.initBoutonsRelation() après insertion dans le DOM.
   ══════════════════════════════════════════════════════════════════════════ */

window.etablirContact = async function (userId, messagePredefini, bouton) {
  const texte = messagePredefini ? `\n\nMessage transmis :\n« ${messagePredefini} »` : '';
  if (!confirm(`Envoyer une demande de contact ?${texte}`)) return;
  const ancien = bouton ? bouton.innerHTML : null;
  if (bouton) { bouton.disabled = true; bouton.innerHTML = '⏳ Envoi…'; }
  try {
    await api('POST', '/demandes-contact', { destinataire_id: Number(userId) });
    if (bouton) { bouton.innerHTML = '⏳ Demande en attente'; bouton.disabled = true; marquerPriseContact(bouton, true); }
    else alert('Demande envoyée.');
  } catch (e) {
    if (bouton) { bouton.innerHTML = ancien; bouton.disabled = false; }
    alert(e.message);
  }
};

/* Rend un bouton de relation à partir du statut déjà connu (factorisé, 2026-09-29) — utilisé
   par le lot ci-dessous, même logique d'affichage qu'avant, juste séparée de l'appel réseau. */
/* Badge « Prise de contact en cours » (2026-11-09, demande explicite) : sur la cartouche d'un profil auquel le membre connecté a déjà
   envoyé une demande « Établir contact » restée sans réponse, un repère doré posé juste SOUS LE NOM. (Un repère dans l'angle de la couverture
   était masqué par le cercle de la photo sur les cartouches Utilisateur et Collectivité : constaté en test, elementFromPoint renvoyait l'avatar.)
   Il suit exactement l'état renvoyé par le serveur : dès que la demande est acceptée, refusée ou bloquée, il disparaît.
   Utilisé par les trois cartouches (Utilisateur, Initiative, Collectivité). */
function marquerPriseContact(el, actif) {
  const carte = el && el.closest ? el.closest('.ann-card') : null;
  if (!carte) return;
  const existant = carte.querySelector('.ann-contact-badge');
  if (!actif) { if (existant) existant.remove(); return; }
  if (existant) return;
  const titre = carte.querySelector('.ann-card-title');
  if (!titre) return;
  const b = document.createElement('span');
  b.className = 'ann-contact-badge';
  b.title = 'Vous avez déjà envoyé une demande de contact à ce profil : elle attend sa réponse.';
  b.textContent = '⏳ Prise de contact en cours';
  titre.insertAdjacentElement('afterend', b);
}
function appliquerStatutRelation(el, userId, classe, st) {
  marquerPriseContact(el, st.action === 'en_attente');
  if (st.action === 'message') {
    el.innerHTML = `<a href="messagerie.html?with=${userId}" class="${classe}">✉️ Message</a>`;
  } else if (st.action === 'en_attente') {
    /* Bouton inerte : renvoyer une demande déjà en attente serait refusé par le serveur,
       autant l'annoncer plutôt que de laisser cliquer dans le vide. */
    el.innerHTML = `<button class="${classe}" disabled style="opacity:.65;cursor:default;">⏳ Demande en attente</button>`;
  } else if (st.action === 'a_repondre') {
    el.innerHTML = `<a href="messagerie.html" class="${classe}">🤝 Répondre à sa demande</a>`;
  } else if (st.action === 'bloque') {
    el.innerHTML = '';   // rien à proposer : l'échange est fermé des deux côtés
  } else {
    const msg = (st.message_predefini || '').replace(/'/g, "\\'");
    el.innerHTML = `<button class="${classe}" onclick="etablirContact('${userId}', '${msg}', this)">🤝 Établir contact</button>`;
  }
}
/* Une requête groupée pour TOUTE la liste (2026-09-29, bug réel trouvé en testant l'annuaire :
   un appel /relation-statut par cartouche affichée, en plus d'invocations concurrentes qui ne
   s'attendaient jamais l'une l'autre — une recherche à 30-50 résultats déclenchait des dizaines
   de requêtes simultanées et provoquait des 429 Too Many Requests). Voir
   GET /api/relation-statut-lot, même correctif déjà appliqué au don récurrent vedette
   (GET /api/cagnottes/vedette-lot). */
/* Les routes « …-lot » du serveur ne répondent qu'aux 100 PREMIERS identifiants (garde-fou
   volontaire, voir .slice(0, 100) dans server/index.js). Envoyer toute la liste d'un coup laissait
   les cartouches au-delà de la 100e sans réponse, donc SANS bouton : 34 cartouches de l'annuaire
   (134 affichées) n'offraient aucun moyen de contacter le compte (2026-10-31, signalé : un membre
   n'arrivait pas à joindre quelqu'un). On découpe donc en tranches de 100 et on fusionne. Seule
   l'erreur de la PREMIÈRE tranche est propagée (ex. non connecté) ; une tranche suivante en échec
   n'efface pas les boutons déjà obtenus. */
async function statutsParTranches(chemin, param, ids) {
  const statuts = {};
  for (let i = 0; i < ids.length; i += 100) {
    try {
      const r = await api('GET', `${chemin}?${param}=${ids.slice(i, i + 100).join(',')}`);
      Object.assign(statuts, r.statuts || {});
    } catch (e) {
      if (i === 0) throw e;
    }
  }
  return statuts;
}
window.statutsParTranches = statutsParTranches;

/* Contact pour les personnes SANS compte (2026-11-09, demande explicite) : le module de la fenêtre n'est chargé qu'au premier clic. */
function escAttrContact(v) { return String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
window.ouvrirContactExterne = function (userId, nom) {
  const go = () => window.ContactExterne && window.ContactExterne.ouvrir(userId, nom);
  if (window.ContactExterne) return go();
  const sc = document.createElement('script');
  sc.src = '/assets/contact-externe.js';
  sc.onload = go;
  sc.onerror = () => { window.location.href = 'login.html?redirect=' + encodeURIComponent(location.pathname + location.search); };
  document.head.appendChild(sc);
};
function contactExterneBoutonHtml(userId, classe, nom) {
  const n = escAttrContact(nom);
  return `<button type="button" class="${escAttrContact(classe)}" data-contact-externe="${Number(userId)}" onclick="event.stopPropagation(); ouvrirContactExterne(${Number(userId)}, this.getAttribute('data-nom'))" data-nom="${n}">✉️ Contact</button>`;
}

window.initBoutonsRelation = async function (racine) {
  const cibles = [...(racine || document).querySelectorAll('[data-relation-user]:not([data-relation-prete])')];
  if (!cibles.length) return;
  cibles.forEach(el => el.setAttribute('data-relation-prete', '1'));
  const aTraiter = [];
  for (const el of cibles) {
    const userId = el.getAttribute('data-relation-user');
    /* Garde-fou centralisé : le serveur refuse déjà une relation avec soi-même (400), mais
       ne pas même tenter l'appel si un appelant a oublié son propre filtre "isOwn" —
       Number() des deux côtés car l'id peut arriver en texte (BIGSERIAL Postgres). */
    if (typeof CURRENT_USER !== 'undefined' && CURRENT_USER && Number(CURRENT_USER.id) === Number(userId)) {
      el.innerHTML = '';
    } else {
      aTraiter.push(el);
    }
  }
  if (!aTraiter.length) return;
  const ids = [...new Set(aTraiter.map(el => el.getAttribute('data-relation-user')))];
  let statuts = {};
  try {
    statuts = await statutsParTranches('/relation-statut-lot', 'user_ids', ids);
  } catch (e) {
    /* Non connecté : un bouton « Contact » (formulaire sans compte, assets/contact-externe.js) au lieu d'un repère vide — 2026-11-09, demande explicite. */
    const connecte = typeof CURRENT_USER !== 'undefined' && CURRENT_USER;
    aTraiter.forEach(el => {
      el.innerHTML = connecte ? '' : contactExterneBoutonHtml(el.getAttribute('data-relation-user'), el.getAttribute('data-relation-classe') || 'pvz-btn', el.getAttribute('data-relation-nom') || '');
    });
    return;
  }
  aTraiter.forEach(el => {
    const userId = el.getAttribute('data-relation-user');
    const classe = el.getAttribute('data-relation-classe') || 'pvz-btn';
    const st = statuts[userId];
    if (!st) { el.innerHTML = ''; return; }
    appliquerStatutRelation(el, userId, classe, st);
  });
};

document.addEventListener('DOMContentLoaded', function () {
  setTimeout(function () { window.initBoutonsRelation(); }, 400);
  setTimeout(function () { if (window.initBoutonsAffiliation) window.initBoutonsAffiliation(); }, 400);
});

/* ══════════════════════════════════════════════════════════════════════════
   BOUTON "🔗 Affiliation" DES CARTOUCHES ANNUAIRE — reflète le statut réel
   ──────────────────────────────────────────────────────────────────────────
   Bug réel (2026-10-08, signalé par capture d'écran) : le bouton "🔗 Affiliation"
   restait affiché tel quel même après que l'affiliation avait été acceptée —
   son rendu ne vérifiait jamais initiative_membres, juste "suis-je connecté et
   n'est-ce pas mon propre compte ?". Même patron que initBoutonsRelation
   ci-dessus : un placeholder <span> rempli après coup par un appel groupé
   (GET .../affiliation-statut-lot ou .../affiliation-statut-initiatives-lot),
   jamais une requête par cartouche (voir le commentaire au-dessus
   d'initBoutonsRelation sur les 429 déjà rencontrés sur l'annuaire).

   Usage : <span data-affiliation-user="123" data-affiliation-nom="..."></span>
        (carte "Utilisateur", l'Initiative connectée affilie ce compte)
        <span data-affiliation-initiative="45"></span>
        (carte "Initiative", le compte connecté sollicite cette initiative)
   puis window.initBoutonsAffiliation() après insertion dans le DOM.
   ══════════════════════════════════════════════════════════════════════════ */
function affiliationStatutHtml(classe, st, boutonActifHtml) {
  if (!st) return boutonActifHtml;
  if (st.statut === 'accepte') return `<span class="${classe}" style="opacity:.75;cursor:default;">✅ Affilié</span>`;
  if (st.statut === 'refuse') return `<span class="${classe}" style="opacity:.6;cursor:default;">❌ Affiliation refusée</span>`;
  // 'en_attente' : le libellé dépend de qui a lancé la demande (origine), même sens que
  // les notifications côté serveur (server/index.js, routes /membres et /demande-affiliation).
  const libelle = st.origine === 'demande' ? '⏳ Demande en attente' : '⏳ Invitation envoyée';
  return `<span class="${classe}" style="opacity:.75;cursor:default;">${libelle}</span>`;
}
/* Puce dorée "Membre de X" (2026-10-08, demande explicite : afficher le NOM de l'organisation
   affiliée plutôt qu'un badge générique "Affilié", une par affiliation puisqu'un compte peut en
   avoir plusieurs à la fois, cliquable pour voir la fonction). Même dégradé doré que
   .sidebar-toggle/.pvz-premium-badge (assets/styles.v2.css) — langage visuel déjà établi pour
   "doré", repris tel quel plutôt qu'une nouvelle couleur inventée pour l'occasion. */
function affiliationPuceDoreeHtml(a) {
  const nom = escH(a.nom || '');
  const fonction = escH(a.fonction || '');
  const titre = a.fonction ? `${nom} — ${fonction}` : nom;
  return `<button type="button" class="ann-card-btn" style="background:linear-gradient(135deg,#F5D061,#C9971C);border:1px solid rgba(0,0,0,.08);color:#3A2600;font-weight:700;" data-aff-nom="${nom}" data-aff-fonction="${fonction}" onclick="event.stopPropagation(); voirFonctionAffiliation(this)" title="${titre}">${a.est_officielle ? '⭐' : '🏅'} ${nom}</button>`;
}
window.voirFonctionAffiliation = function (btn) {
  const nom = btn.dataset.affNom || '';
  const fonction = btn.dataset.affFonction || '';
  if (typeof showToast === 'function') showToast(fonction ? `🏅 ${nom} — ${fonction}` : `🏅 Affilié à ${nom} (fonction non précisée)`, 'info', 4000);
};
window.initBoutonsAffiliation = async function (racine) {
  const elsUser = [...(racine || document).querySelectorAll('[data-affiliation-user]:not([data-affiliation-prete])')];
  const elsInit = [...(racine || document).querySelectorAll('[data-affiliation-initiative]:not([data-affiliation-prete])')];
  [...elsUser, ...elsInit].forEach(el => el.setAttribute('data-affiliation-prete', '1'));

  if (elsUser.length) {
    const ids = [...new Set(elsUser.map(el => el.getAttribute('data-affiliation-user')))];
    let statuts = {};
    try { statuts = await statutsParTranches('/affiliation-statut-lot', 'user_ids', ids); } catch (e) {}
    elsUser.forEach(el => {
      const userId = el.getAttribute('data-affiliation-user');
      const classe = el.getAttribute('data-affiliation-classe') || 'ann-card-btn';
      const nomAttr = el.getAttribute('data-affiliation-nom') || '';
      const st = statuts[userId] || {};
      /* Cartouche « Initiative » vue par un compte Initiative (2026-11-05, demande explicite) : même
         bouton que sur une carte « Utilisateur », appliqué au RESPONSABLE de l'initiative affichée.
         Libellé distinct (le bouton « Affiliation » voisin, lui, demande à rejoindre cette initiative),
         et pas de puces dorées — elles décrivent la personne, pas la structure de la carte. */
      const sansPuces = el.getAttribute('data-affiliation-sanspuces') === '1';
      const libelle = el.getAttribute('data-affiliation-libelle') || '🔗 Affiliation';
      const puces = sansPuces ? '' : (st.affiliations || []).map(affiliationPuceDoreeHtml).join('');
      const bouton = `<button type="button" class="${classe}" data-affilier-nom="${nomAttr}" onclick="event.stopPropagation(); ouvrirAffiliationUtilisateur(${userId}, this)">${libelle}</button>`;
      // Demande explicite (2026-10-08) : le bouton "Affiliation" (vert) reste disponible pour en
      // proposer une AUTRE même quand une ou plusieurs affiliations existent déjà — celles-ci
      // s'affichent à part, en puces dorées, pas en remplacement du bouton. Seul un statut
      // 'en_attente'/'refuse' le transforme en badge d'état (relancer serait de toute façon
      // rejeté par le serveur, UNIQUE sur initiative_membres) ; 'accepte' n'a plus de badge
      // dédié ici — déjà représenté par la puce dorée correspondante.
      const monStatutPourBouton = st.mon_statut && (sansPuces || st.mon_statut.statut !== 'accepte') ? st.mon_statut : null;
      el.style.display = 'inline-flex'; el.style.flexWrap = 'wrap'; el.style.gap = '6px';
      el.innerHTML = puces + affiliationStatutHtml(classe, monStatutPourBouton, bouton);
    });
  }
  if (elsInit.length) {
    const ids = [...new Set(elsInit.map(el => el.getAttribute('data-affiliation-initiative')))];
    let statuts = {};
    try { statuts = await statutsParTranches('/affiliation-statut-initiatives-lot', 'initiative_ids', ids); } catch (e) {}
    elsInit.forEach(el => {
      const initiativeId = el.getAttribute('data-affiliation-initiative');
      const classe = el.getAttribute('data-affiliation-classe') || 'ann-card-btn';
      const bouton = `<button type="button" class="${classe}" onclick="event.stopPropagation(); demanderAffiliation(${initiativeId}, this)">🔗 Affiliation</button>`;
      el.outerHTML = affiliationStatutHtml(classe, statuts[initiativeId], bouton);
    });
  }
};

/* ---------- Analytics maison — compteur de pages vues (2026-09-17, demande explicite) ----------
   Sans dépendance externe (pas de Google Analytics/Plausible/Umami), sans cookie : une seule
   requête fire-and-forget par chargement de page vers /api/analytics/vue (voir server/index.js,
   qui calcule un hachage journalier de l'IP côté serveur — jamais stocké en clair). Respecte
   Do Not Track quand le navigateur l'annonce : le visiteur qui l'a explicitement demandé n'est
   pas compté, même de façon anonyme. */
(function () {
  try {
    if (navigator.doNotTrack === '1' || window.doNotTrack === '1') return;
    fetch(API_BASE + '/analytics/vue', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ page: location.pathname, referrer: document.referrer || null }),
    }).catch(function () {});
  } catch (e) {}
})();

/* Lazy-load : bascule la classe .loaded sur les <img loading="lazy"> une fois chargées
   (2026-10-01, bug réel trouvé en creusant une demande de fond noir sur les cartouches
   d'événements — assets/responsive.v2.css définit bien un shimmer de chargement et sa sortie
   via "img[loading="lazy"].loaded { background:none }", mais rien nulle part dans le code
   n'ajoutait jamais cette classe : le shimmer tournait donc indéfiniment, même des années après
   le chargement réel de l'image, visible dans tout espace vide (object-fit:contain, image plus
   petite que son cadre, etc.) sur TOUTE la plateforme, pas seulement sur evenements.html.
   Écouteur global en phase de capture sur `document` : l'événement "load" d'une <img> ne
   remonte pas (pas de bubbling), seule la capture permet de l'intercepter sans poser un
   listener sur chaque image individuellement, y compris celles ajoutées plus tard via
   innerHTML. */
document.addEventListener('load', function (e) {
  if (e.target && e.target.tagName === 'IMG' && e.target.loading === 'lazy') {
    e.target.classList.add('loaded');
  }
}, true);

/* ── Barre des accès rapides (.nav du bandeau) : la remplir tant qu'il reste de la place ──
   (2026-10-30, demande explicite : « sur toutes les pages, là où il y a de l'espace, afficher plus
   d'outils — là on n'en voit que 3 »). Chaque page écrit sa propre liste en dur (de 2 à 7 liens),
   si bien que sur un grand écran certaines pages laissaient un grand vide à côté de 3 liens seulement.
   Ici on complète la liste avec les accès de base manquants, puis on retire — par la fin — ceux qui ne
   tiennent pas, pour que la barre ne défile que si même la liste d'origine déborde. Jamais de lien
   retiré à une page : seuls les liens ajoutés ici peuvent disparaître. Une page qui veut sa barre
   telle quelle pose data-nav-fixe sur <nav class="nav">. Les pages à barre vide ou à un seul lien
   (connexion, pilote…) ne sont pas touchées. */
(function () {
  var ACCES = [
    { href: 'index.html', label: 'Accueil' },
    { href: 'annuaire.html', label: 'Annuaire' },
    { href: 'evenements.html', label: 'Autres événements' },
    { href: 'vitrines.html', label: 'Boutiques' },
    { href: 'fil-actualite.html', label: "Fil d'actualité" },
    { href: 'formations.html', label: 'Formations', fixe: true },
    /* Good Deal (2026-11-29, demande explicite) : petites annonces solidaires, juste après Accueil et en vert ;
       `fixe` = jamais retiré faute de place. */
    { href: 'good-deal.html', label: 'Good Deal', apres: 'index.html', fixe: true, vert: true, titre: 'Marché solidaire de la diaspora' }
  ];
  /* Bouton vert « Good Deal » : sélecteur renforcé pour passer devant les styles des thèmes (fond transparent des liens du bandeau). */
  function styleVert() {
    if (document.getElementById('nav-gooddeal-style')) return;
    var s = document.createElement('style');
    s.id = 'nav-gooddeal-style';
    s.textContent =
      'html body .nav a.nav-gooddeal.nav-gooddeal{background:linear-gradient(135deg,#1FA45A,#0B6B36)!important;color:#fff!important;' +
      'font-weight:700!important;border:1px solid rgba(255,255,255,.28)!important;box-shadow:0 2px 10px rgba(31,164,90,.35)!important}' +
      'html body .nav a.nav-gooddeal.nav-gooddeal:hover,html body .nav a.nav-gooddeal.nav-gooddeal:focus-visible{background:linear-gradient(135deg,#27B868,#0E7A3E)!important;color:#fff!important}' +
      'html body .nav a.nav-gooddeal.nav-gooddeal.active{box-shadow:0 0 0 2px #fff,0 2px 10px rgba(31,164,90,.45)!important}';
    document.head.appendChild(s);
  }
  /* Bouton doré « Formations » : posé sur le lien déjà présent dans la page (ou ajouté ci-dessus), même sélecteur renforcé. */
  function styleFormations() {
    if (document.getElementById('nav-formations-style')) return;
    var s = document.createElement('style');
    s.id = 'nav-formations-style';
    s.textContent =
      'html body .nav a.nav-formations.nav-formations{background:linear-gradient(135deg,#E8C879,#B98A2E)!important;color:#1A1204!important;' +
      'font-weight:700!important;border:1px solid rgba(255,235,180,.55)!important;box-shadow:0 2px 10px rgba(227,192,110,.30)!important}' +
      'html body .nav a.nav-formations.nav-formations:hover,html body .nav a.nav-formations.nav-formations:focus-visible{background:linear-gradient(135deg,#F0D48C,#C6963A)!important;color:#1A1204!important}' +
      'html body .nav a.nav-formations.nav-formations.active{box-shadow:0 0 0 2px #fff,0 2px 10px rgba(227,192,110,.45)!important}';
    document.head.appendChild(s);
  }
  function marquerFormations(nav) {
    nav.querySelectorAll('a').forEach(function (l) {
      if (nomPage(l.getAttribute('href')) === 'formations.html') { l.classList.add('nav-formations'); styleFormations(); }
    });
  }
  function nomPage(h) { return String(h || '').split('#')[0].split('?')[0]; }

  /* Ordre des accès (2026-11-14, demande explicite : « Accueil, Annuaire, puis Événements, Boutiques ensuite et tous
     les autres ainsi de suite — il faut que l'événement et l'annuaire soient vite visibles »). Chaque page écrit sa
     liste en dur (une soixantaine de pages) : on réordonne ici, une seule fois pour toutes, la barre du haut et le
     tiroir latéral. Les quatre accès prioritaires passent devant ; tous les autres gardent l'ordre voulu par leur page.
     Aucun lien n'est ajouté, retiré ni renommé ; seul l'ordre change (les liens sont déplacés, pas recréés). */
  /* Good Deal (2026-11-29, demande explicite) : juste après Accueil. */
  /* Formations (2026-12-01, demande explicite : « un accès plus facile aux formations sur ordinateur, en plus des modules ») :
     juste après les Boutiques, en bouton doré, et jamais retirée faute de place. */
  var PRIORITE = ['index.html', 'good-deal.html', 'annuaire.html', 'evenements.html', 'vitrines.html', 'formations.html'];
  function rangPriorite(a) {
    var brut = a.getAttribute('href') || '';
    if (!brut || brut.charAt(0) === '#' || /^javascript:/i.test(brut)) return PRIORITE.length;
    var page = nomPage(brut).split('/').pop() || 'index.html';
    var r = PRIORITE.indexOf(page);
    return r < 0 ? PRIORITE.length : r;
  }
  function ordonnerLiens(conteneur) {
    if (!conteneur) return;
    var liens = [];
    for (var n = conteneur.firstElementChild; n; n = n.nextElementSibling) if (n.tagName === 'A') liens.push(n);
    if (liens.length < 2) return;
    var tries = liens.map(function (a, i) { return { a: a, k: rangPriorite(a) * 1000 + i }; })
      .sort(function (x, y) { return x.k - y.k; })
      .map(function (o) { return o.a; });
    if (tries.every(function (a, i) { return a === liens[i]; })) return;
    /* un repère par place : les liens retombent exactement aux places occupées, autres éléments intacts */
    var reperes = liens.map(function (a) { var m = document.createComment(''); conteneur.insertBefore(m, a); return m; });
    tries.forEach(function (a, i) { conteneur.insertBefore(a, reperes[i]); });
    reperes.forEach(function (m) { conteneur.removeChild(m); });
  }
  function ordonnerTiroir() { ordonnerLiens(document.querySelector('#sidebar, .sidebar')); }

  function completer() {
    var nav = document.querySelector('.topbar .nav, header .nav');
    if (!nav || nav.hasAttribute('data-nav-fixe')) return;
    var liens = nav.querySelectorAll('a');
    if (liens.length < 2) return;
    var presents = {};
    liens.forEach(function (a) { presents[nomPage(a.getAttribute('href'))] = true; });
    var ajoutes = [];
    ACCES.forEach(function (it) {
      if (presents[it.href]) return;
      var a = document.createElement('a');
      a.href = it.href;
      a.textContent = it.label;
      a.setAttribute('data-nav-ajout', '1');
      if (it.titre) a.title = it.titre;
      if (it.vert) { a.classList.add('nav-gooddeal'); styleVert(); }
      var pivot = null;
      if (it.apres) liens.forEach(function (l) { if (nomPage(l.getAttribute('href')) === it.apres) pivot = l; });
      if (pivot && pivot.parentNode === nav) nav.insertBefore(a, pivot.nextSibling);
      else nav.appendChild(a);
      /* `fixe` : jamais retiré faute de place (la barre défile plutôt) — les autres accès ajoutés cèdent d'abord. */
      if (!it.fixe) ajoutes.push(a);
    });
    ordonnerLiens(nav);
    marquerFormations(nav);
    if (!ajoutes.length) return;
    try { if (typeof applyTranslations === 'function') applyTranslations(); } catch (e) { /* libellés en français */ }

    /* Ajuste : trop étroit → on retire les ajouts par la fin ; assez large → on les remet. */
    function ajuster() {
      var i;
      for (i = 0; i < ajoutes.length; i++) ajoutes[i].style.display = '';
      for (i = ajoutes.length - 1; i >= 0 && nav.scrollWidth > nav.clientWidth + 1; i--) ajoutes[i].style.display = 'none';
    }
    ajuster();
    var t = null;
    window.addEventListener('resize', function () { clearTimeout(t); t = setTimeout(ajuster, 120); });
    /* le bloc compte (connexion, pastilles, bascule de compte) se remplit après coup et change la largeur dispo */
    var zone = document.querySelector('.topbar-right');
    if (zone && window.MutationObserver) {
      new MutationObserver(function () { clearTimeout(t); t = setTimeout(ajuster, 120); })
        .observe(zone, { childList: true, subtree: true });
    }
    setTimeout(ajuster, 1200);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', completer);
  else completer();
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', ordonnerTiroir);
  else ordonnerTiroir();
  setTimeout(ordonnerTiroir, 1500); /* tiroirs remplis après coup : l'appel est sans effet si l'ordre est déjà bon */

  /* Rubrique vidéo « Influenceur Diaspo'Actif » (IDA, 2026-11-02, demande explicite) : entre le Fil d'actualité et les Formations.
     Phase de test : le lien n'apparaît que pour le compte Diaspo'Actif officiel (drapeau `influenceur_disponible` de /api/auth/me,
     voir server/acces-reserve.js). Pour tous les autres comptes et les visiteurs, rien n'est ajouté à la barre. */
  function ajouterInfluenceur() {
    if (typeof fetchCurrentUser !== 'function') return;
    fetchCurrentUser().then(function (u) {
      if (!u || !u.influenceur_disponible) return;
      var nav = document.querySelector('.topbar .nav, header .nav');
      if (!nav || nav.hasAttribute('data-nav-fixe')) return;
      var liens = nav.querySelectorAll('a');
      if (liens.length < 2) return;
      var deja = false, pivot = null;
      liens.forEach(function (l) { var p = nomPage(l.getAttribute('href')); if (p === 'influenceur.html') deja = true; if (p === 'fil-actualite.html') pivot = l; });
      if (deja) return;
      var a = document.createElement('a');
      a.href = 'influenceur.html'; a.textContent = 'Influenceur IDA'; a.title = "Influenceur Diaspo'Actif";
      a.setAttribute('data-nav-ajout', '1');
      if (nomPage(location.pathname.split('/').pop()) === 'influenceur.html') a.className = 'active';
      if (pivot && pivot.parentNode === nav) nav.insertBefore(a, pivot.nextSibling); else nav.appendChild(a);
    }).catch(function () { /* sans compte connu : aucun lien */ });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', ajouterInfluenceur);
  else ajouterInfluenceur();
})();

/* ── Bandeau en DEUX BANDES sur ordinateur (2026-11-21, demande explicite : « plutôt que de ne voir qu'une partie des
   propositions du héros, créer en dessous un espace où tous ces boutons sont bien visibles — sur toutes les pages ») ──
   La barre des accès (.nav : Accueil, Annuaire, Événements…) défilait horizontalement dans la bande du haut et cachait
   une partie de ses liens. Sur écran ≥ 769 px, on DÉPLACE (jamais recréé : tous les scripts, classes « active » et liens
   ajoutés par completer()/ajouterInfluenceur() continuent de marcher) cette barre dans une 2e bande posée juste sous le
   bandeau ; elle passe à la ligne au lieu de défiler. La 2e bande n'est PAS collante : de nombreuses pages ont des menus
   « sticky » calés sur la hauteur de la bande du haut (top:70-80px) — seule la bande du haut (logo, menu, compte) reste
   fixée, donc rien ne se décale. Sous 769 px la barre retourne à sa place (menu mobile inchangé).
   Retour arrière : supprimer ce bloc et assets/nav-deux-bandes.css. Une page qui veut l'ancien rail pose data-nav-fixe
   (déjà respecté par completer()) ou data-nav-une-bande sur <body>. */
(function () {
  if (document.body && document.body.hasAttribute('data-nav-une-bande')) return;
  var mq = window.matchMedia ? window.matchMedia('(min-width:769px)') : null;
  if (!mq) return;
  var header, nav, band, inner, repere;

  function trouver() {
    header = document.querySelector('header.topbar, .topbar');
    nav = header && header.querySelector('.nav');
    if (!header || !nav || nav.hasAttribute('data-nav-fixe')) return false;
    if (nav.querySelectorAll('a').length < 2) return false; /* pages à barre vide ou à lien unique : intactes */
    return true;
  }
  function vers2eBande() {
    if (!nav || nav.parentNode === (inner || null)) return;
    if (!band) {
      band = document.createElement('div');
      band.className = 'topbar topbar-bande2';
      band.setAttribute('data-nav-bande', '2');
      inner = document.createElement('div');
      inner.className = 'topbar-inner';
      band.appendChild(inner);
    }
    if (!repere) { repere = document.createComment('nav-origine'); nav.parentNode.insertBefore(repere, nav); }
    inner.appendChild(nav);
    if (!band.parentNode) header.parentNode.insertBefore(band, header.nextSibling);
    /* completer() mesure le rail pour retirer les accès ajoutés qui « ne tiennent pas » : le rail passe maintenant à la ligne,
       on lui fait remesurer pour qu'il remette tous les accès. */
    setTimeout(function () { try { window.dispatchEvent(new Event('resize')); } catch (e) { /* sans effet */ } }, 60);
  }
  function versBandeHaut() {
    if (!nav || !repere || !repere.parentNode) return;
    if (nav.parentNode !== repere.parentNode) repere.parentNode.insertBefore(nav, repere);
    if (band && band.parentNode) band.parentNode.removeChild(band);
  }
  function appliquer() { if (mq.matches) vers2eBande(); else versBandeHaut(); }

  function demarrer() {
    if (!trouver()) return;
    if (!document.getElementById('nav-deux-bandes-css')) {
      var l = document.createElement('link');
      l.id = 'nav-deux-bandes-css'; l.rel = 'stylesheet'; l.href = '/assets/nav-deux-bandes.css?v=1';
      document.head.appendChild(l);
    }
    appliquer();
    if (mq.addEventListener) mq.addEventListener('change', appliquer); else if (mq.addListener) mq.addListener(appliquer);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', demarrer);
  else demarrer();
})();
