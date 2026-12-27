/* ============================================================
   Diaspo'Actif — Version téléphone (m.html)
   Application à page unique : 5 onglets (Fil · Événements · Messages · Boutiques · Moi),
   toutes les données viennent de la vraie API de la plateforme (mêmes routes que le site).
   ============================================================ */
(function () {
  'use strict';

  /* ---------- utilitaires ---------- */
  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
  const esc = v => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  /* Texte brut lisible : le serveur stocke certains titres déjà échappés (« Diaspo&#39;Actif ») et les mentions sous forme @[Nom](u:12) ;
     strip() les ramène à « Diaspo'Actif » / « Nom ». Tout reste ré-échappé par esc() avant d'être affiché, donc aucun risque d'injection. */
  const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
  const deent = s => { for (let i = 0; i < 6 && /&(?:#\d+|#x[0-9a-f]+|amp|lt|gt|quot|apos|nbsp);/i.test(s); i++) s = s.replace(/&(#\d+|#x[0-9a-f]+|amp|lt|gt|quot|apos|nbsp);/gi, (m, e) => { if (e[0] !== '#') return ENT[e.toLowerCase()]; try { return String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)); } catch (x) { return m; } }); return s; };
  const strip = v => deent(String(v == null ? '' : v).replace(/@\[([^\]]+)\]\([uic]:\d+\)/g, '$1').replace(/<[^>]*>/g, ' ')).replace(/[ \t]+/g, ' ').replace(/ ?\n ?/g, '\n').trim();
  /* Tronque à max caractères SANS couper un mot en plein milieu (ex. notifications de complétude de
     profil : la liste des champs manquants ne doit jamais s'arrêter sur un mot coupé). */
  const tronqMot = (s, max) => s.length <= max ? s : s.slice(0, max).replace(/\s+\S*$/, '') + '…';
  const md = v => String(v == null ? '' : v).replace(/\*\*([^*]+)\*\*/g, '$1');
  const linkify = t => esc(t).replace(/((?:https?:\/\/)?(?:[a-z0-9-]+\.)+(?:com|fr|org|net|io|app)(?:\/[^\s<]*)?)/gi, u => { const h = /^https?:/i.test(u) ? u : 'https://' + u; return '<a href="' + h + '" target="_blank" rel="noopener" style="color:var(--navy2);text-decoration:underline;word-break:break-all">' + u + '</a>'; });
  const initials = n => (String(n || '?').trim().split(/\s+/).slice(0, 2).map(w => w[0] || '').join('') || '?').toUpperCase();
  const safeUrl = u => /^(https?:|data:image\/|\/|blob:)/i.test(String(u || '')) ? String(u) : '';
  const attrUrl = u => esc(safeUrl(u));

  /* ---------- Publicités sur téléphone (2026-10-09, demande explicite) ----------
     La version téléphone n'affichait AUCUNE publicité alors que les visiteurs mobiles y sont redirigés : les annonceurs ne touchaient que
     l'ordinateur. Chaque emplacement vendu a désormais son équivalent ici (mêmes clés que le site : /api/ads/servir?emplacement=…) :
       homepage_top, homepage_feed, between_videos, vitrine_section → Accueil · between_posts, fil_sidebar, vue_publication_restreinte → Fil/Actualités
       evenements_sidebar → Événements · annuaire_sidebar → Annuaire · vitrine_section → Boutiques.
     (inscription_sidebar_gauche/droite : la page d'inscription est une page à part, pas un écran de cette appli.)
     Une case n'appelle le serveur — donc ne compte une impression — que lorsqu'elle approche de l'écran ; sans publicité active elle disparaît. */
  const PUB_VUES = [];
  const pubSlot = slot => `<div class="mpub" data-slot="${slot}"></div>`;
  /* Relais publications en l'absence de publicité (2026-10-21, demande explicite : "en l'absence
     de publicité, affiche les publications et fais-les tourner") — même mécanisme que la version
     ordinateur (assets/app.js, afficherPublicationsRelais) : remplace le el.remove() d'avant par
     un aperçu de publication réelle du fil, qui tourne toute seule. Chargées une seule fois par
     page, partagées par toutes les cases vides. */
  let _mPubRelaisCache = null;
  async function mPubRelaisCharger() {
    if (_mPubRelaisCache) return _mPubRelaisCache;
    try {
      const r = await fetch('/api/fil?mode=tous&page=1&limit=20', { credentials: 'include' }).then(x => x.json());
      /* id numérique uniquement : le mode "tous" peut aussi renvoyer des cartes de vitrine
         (ex. id "vc-vitrine-13-aff") qui n'ont pas de page fil-actualite.html?post=... dédiée. */
      _mPubRelaisCache = (r.posts || []).filter(p => p && /^\d+$/.test(String(p.id)) && (p.contenu || p.corps || p.medias));
    } catch (e) { _mPubRelaisCache = []; }
    return _mPubRelaisCache;
  }
  async function mPubRelaisAfficher(el) {
    if (el._pubRelaisActif) return; // déjà en rotation sur cette case, pas de 2e minuteur
    const posts = await mPubRelaisCharger();
    if (!posts.length) { el.remove(); return; }
    el._pubRelaisActif = true;
    let idx = Math.floor(Math.random() * posts.length);
    const rendre = () => {
      const p = posts[idx % posts.length]; idx++;
      let media = null;
      try { const m0 = JSON.parse(p.medias || '[]')[0] || {}; media = (m0.type === 'video' || /\.(mp4|webm|mov|m3u8)(\?|$)/i.test(m0.url || '')) ? (m0.poster || null) : (m0.url || null); } catch (e) {}
      const texte = strip(p.contenu || p.corps || '').slice(0, 110);
      const photo = (p.auteur_profil && p.auteur_profil.photo_url) || '/assets/logo.png';
      el.innerHTML = `<a class="card pub-card" href="fil-actualite.html?post=${Number(p.id)}" style="display:block;text-decoration:none;color:inherit">
        ${media ? `<img src="${attrUrl(media)}" loading="lazy" onerror="this.remove()" style="width:100%;max-height:220px;object-fit:cover;display:block">` : ''}
        <div class="pad">
          <div style="display:flex;align-items:center;gap:8px;margin-bottom:6px;">
            <img src="${attrUrl(photo)}" style="width:22px;height:22px;border-radius:50%;object-fit:cover;flex-shrink:0;">
            <span class="small" style="font-weight:700;">${esc(p.auteur_nom || "Diaspo'Actif")}</span>
          </div>
          <div class="small muted">${esc(texte)}</div>
        </div>
      </a>`;
    };
    rendre();
    setInterval(rendre, 60000); // une publication par minute (demande explicite 2026-10-24 : 7 s était trop rapide)
  }
  async function pubRemplir(el) {
    el.dataset.ok = '1';
    try {
      const excl = PUB_VUES.slice(-6).join(',');
      const r = await fetch('/api/ads/servir?emplacement=' + encodeURIComponent(el.dataset.slot) + (excl ? '&exclude=' + excl : ''), { credentials: 'include' }).then(x => x.json());
      const ad = r && r.ad;
      if (!ad) { mPubRelaisAfficher(el); return; }
      PUB_VUES.push(ad.id);
      const media = ad.media_url
        ? (ad.media_type === 'video'
          ? `<video src="${attrUrl(ad.media_url)}" muted autoplay loop playsinline style="width:100%;max-height:220px;object-fit:cover;display:block;background:#000"></video>`
          : `<img src="${attrUrl(ad.media_url)}" alt="${esc(ad.titre)}" loading="lazy" style="width:100%;max-height:220px;object-fit:cover;display:block" onerror="this.remove()">`)
        : '';
      const lien = safeUrl(ad.lien_url);
      el.innerHTML = `<div class="card pub-card">${media}<div class="pad"><span class="badge pub-badge">📣 Sponsorisé</span>
        <div class="pub-t">${esc(ad.titre)}</div>${ad.description ? `<div class="small muted pub-d">${esc(ad.description)}</div>` : ''}
        ${lien ? `<a class="btn sm" href="${esc(lien)}" target="_blank" rel="noopener sponsored" data-pub-clic="${Number(ad.id)}">${esc(ad.cta || 'En savoir plus')}</a>` : ''}</div></div>`;
    } catch (e) { mPubRelaisAfficher(el); }
  }
  const pubObs = 'IntersectionObserver' in window
    ? new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { pubObs.unobserve(e.target); pubRemplir(e.target); } }), { rootMargin: '300px 0px' })
    : null;
  function pubScan() {
    $$('.mpub:not([data-ok]):not([data-obs])').forEach(el => { el.dataset.obs = '1'; if (pubObs) pubObs.observe(el); else pubRemplir(el); });
  }
  new MutationObserver(pubScan).observe(document.body, { childList: true, subtree: true });
  document.addEventListener('click', e => {
    const a = e.target.closest('[data-pub-clic]');
    if (a) fetch('/api/ads/' + encodeURIComponent(a.dataset.pubClic) + '/clic', { method: 'POST', keepalive: true }).catch(() => { });
  });
  /* Intercale des cases pub dans une liste de cartes déjà rendues en HTML : `apres` = positions (1-based) → emplacement, `chaque` = toutes les N cartes. */
  function pubIntercaler(cartes, depart, apres, chaque, slotChaque) {
    const out = [];
    cartes.forEach((h, k) => {
      out.push(h);
      const pos = depart + k + 1;
      if (apres[pos]) out.push(pubSlot(apres[pos]));
      else if (chaque && pos % chaque === 0) out.push(pubSlot(slotChaque));
    });
    return out;
  }

  const ICONS = {
    fil: '<path d="M4 4h13v16H6a2 2 0 0 1-2-2V4z"/><path d="M17 9h3v9a2 2 0 0 1-2 2"/><path d="M8 8h5M8 12h5M8 16h3"/>',
    down: '<path d="M12 3v12"/><path d="M7 11l5 5 5-5"/><path d="M5 20h14"/>',
    cal: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
    chat: '<path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z"/>',
    shop: '<path d="M4 9l1.5-5h13L20 9"/><path d="M4 9v11h16V9"/><path d="M4 9a2.7 2.7 0 0 0 5.3 0 2.7 2.7 0 0 0 5.4 0A2.7 2.7 0 0 0 20 9"/><path d="M10 20v-6h4v6"/>',
    cart: '<circle cx="9" cy="20" r="1.4"/><circle cx="18" cy="20" r="1.4"/><path d="M3 4h2l2.2 11.1a2 2 0 0 0 2 1.6h7.7a2 2 0 0 0 2-1.6L21 8H6"/>',
    user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
    bell: '<path d="M6 10a6 6 0 0 1 12 0c0 5 2 6 2 7H4c0-1 2-2 2-7z"/><path d="M10 20.5a2 2 0 0 0 4 0"/>',
    heart: '<path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z"/>',
    comment: '<path d="M4 5h16v11H9l-5 4z"/>',
    share: '<circle cx="6" cy="12" r="2.5"/><circle cx="18" cy="6" r="2.5"/><circle cx="18" cy="18" r="2.5"/><path d="M8.2 11l7.6-4M8.2 13l7.6 4"/>',
    back: '<path d="M15 5l-7 7 7 7"/>',
    send: '<path d="M4 12l16-8-6 16-3-7z"/>',
    ticket: '<path d="M3 7h18v3a2 2 0 0 0 0 4v3H3v-3a2 2 0 0 0 0-4z"/><path d="M14 7v10" stroke-dasharray="2 2"/>',
    pin: '<path d="M12 21s-6-5.5-6-11a6 6 0 0 1 12 0c0 5.5-6 11-6 11z"/><circle cx="12" cy="10" r="2"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    chev: '<path d="M9 5l7 7-7 7"/>',
    close: '<path d="M6 6l12 12M18 6L6 18"/>',
    search: '<circle cx="11" cy="11" r="6"/><path d="M20 20l-4-4"/>',
    book: '<path d="M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2z"/><path d="M4 19V5"/>',
    brief: '<rect x="3" y="7" width="18" height="13" rx="2"/><path d="M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2M3 13h18"/>',
    card: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 10h18M7 15h4"/>',
    file: '<path d="M6 3h8l5 5v13H6z"/><path d="M14 3v5h5M9 13h6M9 17h6"/>',
    star: '<path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z"/>',
    lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
    gift: '<rect x="3" y="9" width="18" height="12" rx="1"/><path d="M3 13h18M12 9v12M12 9c-2-4-6-3-5 0 .5 1.3 5 0 5 0zm0 0c2-4 6-3 5 0-.5 1.3-5 0-5 0z"/>',
    out: '<path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>',
    logout: '<path d="M10 4H5a1 1 0 0 0-1 1v14a1 1 0 0 0 1 1h5M16 8l4 4-4 4M20 12H9"/>',
    desk: '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/>',
    people: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><circle cx="17" cy="9" r="2.6"/><path d="M17 14a5 5 0 0 1 4.5 5"/>',
    check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
    more: '<circle cx="5" cy="12" r="1.7"/><circle cx="12" cy="12" r="1.7"/><circle cx="19" cy="12" r="1.7"/>',
    folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
    trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3"/>',
    play: '<path d="M8 5l11 7-11 7z"/>',
    home: '<path d="M3 11l9-8 9 8"/><path d="M5 10v10h14V10"/><path d="M10 20v-6h4v6"/>',
    swap: '<path d="M7 7h12l-3-3M17 17H5l3 3"/>',
    dir: '<circle cx="9" cy="8" r="3.4"/><path d="M2.8 20a6.2 6.2 0 0 1 12.4 0"/><path d="M17 5h4M17 9h4M17 13h4"/>',
    doc: '<path d="M6 3h9l4 4v14H6z"/><path d="M15 3v4h4M9 12h7M9 16h7"/>',
    eye: '<path d="M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12z"/><circle cx="12" cy="12" r="2.8"/>'
  };
  const ic = (n, cls) => `<svg class="i ${cls || ''}" viewBox="0 0 24 24" aria-hidden="true">${ICONS[n] || ''}</svg>`;

  /* ---------- Temps de connexion (2026-10-14, demande explicite) ----------
     L'application téléphone n'envoyait aucun battement (seul le site le faisait) : son temps de connexion n'était jamais compté dans le score.
     Un battement de 30 s toutes les 30 s, seulement compte connecté ET page visible (jamais en arrière-plan). */
  setInterval(() => {
    try {
      if (!S.me || document.hidden) return;
      fetch('/api/session/heartbeat', { method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'same-origin', body: JSON.stringify({ secs: 30 }), keepalive: true }).catch(() => { });
    } catch (e) { /* jamais bloquant */ }
  }, 30000);

  /* ---------- Télécharger Diaspo'Actif (2026-10-13, demande explicite) ----------
     Bouton en tête du menu des modules : installe l'application (raccourci sur l'écran du téléphone). L'invite d'installation du navigateur
     arrive très tôt : on la garde ici (window.__daInvite) pour assets/telecharger-app.js, chargé seulement au toucher ; sans invite
     (iPhone, navigateur qui ne la propose pas), il affiche le guide adapté. Le bouton disparaît une fois l'application installée. */
  window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); window.__daInvite = e; });
  /* Doré scintillant (2026-10-30, demande explicite : « la véritable couleur, c'est doré scintillant ») : dégradé d'or qui glisse + éclat blanc qui balaie le bouton.
     Même feuille que le bouton du menu de bureau (assets/app.js, classe .da-or) ; mouvement coupé si l'appareil demande moins d'animations. */
  if (!document.getElementById('da-or-css')) {
    const st = document.createElement('style'); st.id = 'da-or-css';
    st.textContent = '.da-or{position:relative;overflow:hidden;background:linear-gradient(110deg,#A97A12 0%,#E8B923 22%,#FFF1A8 40%,#F2C94C 52%,#B8860B 78%,#E8B923 100%) !important;background-size:240% 100% !important;animation:da-or-glisse 4s ease-in-out infinite alternate;box-shadow:0 0 0 1px rgba(255,236,160,.55),0 4px 16px rgba(232,185,35,.45) !important;font-weight:800;}'
      + '.da-or::after{content:"";position:absolute;top:0;bottom:0;left:-60%;width:40%;background:linear-gradient(100deg,transparent,rgba(255,250,220,.5),transparent);transform:skewX(-20deg);mix-blend-mode:soft-light;animation:da-or-eclat 2.8s ease-in-out infinite;pointer-events:none;}'
      + '@keyframes da-or-glisse{0%{background-position:0% 50%}100%{background-position:100% 50%}}@keyframes da-or-eclat{0%{left:-60%}55%,100%{left:130%}}'
      + '@media (prefers-reduced-motion:reduce){.da-or,.da-or::after{animation:none}}';
    document.head.appendChild(st);
  }
  window.addEventListener('appinstalled', () => { window.__daInvite = null; document.querySelectorAll('[data-da-install]').forEach(b => b.remove()); });
  const daInstallee = () => { try { return matchMedia('(display-mode: standalone)').matches || navigator.standalone === true; } catch (e) { return false; } };
  const daBouton = () => daInstallee() ? '' : `<button type="button" class="btn block da-or" data-da-install data-nd-skip style="margin:0 0 12px;color:#1A2332;border-color:transparent">${ic('down', 's')} Télécharger Diaspo’Actif</button>`;
  let daPromesse = null;
  const daCharger = () => daPromesse || (daPromesse = window.DAInstall ? Promise.resolve() : new Promise((ok, ko) => { const sc = document.createElement('script'); sc.src = 'assets/telecharger-app.js?v=2'; sc.onload = ok; sc.onerror = () => { daPromesse = null; ko(new Error('chargement')); }; document.head.appendChild(sc); }));
  /* Préchargé peu après l'ouverture : le toucher n'attend plus le réseau (sinon, sur une connexion lente, rien ne s'affichait pendant plusieurs secondes). */
  window.addEventListener('load', () => setTimeout(() => { daCharger().catch(() => {}); }, 2500));
  document.addEventListener('click', e => {
    const b = e.target.closest && e.target.closest('[data-da-install]'); if (!b) return;
    e.preventDefault();
    daCharger().then(() => window.DAInstall.ouvrir()).catch(() => toast('Installation indisponible pour le moment.', true));
  });

  /* ---------- Partager Diaspo'Actif (2026-10-17, demande explicite) ----------
     Bouton dans le menu des modules, juste AU-DESSUS de "Télécharger" (ordre demandé le 2026-10-30) : invite quelqu'un à découvrir
     la plateforme (lien d'accueil, pas un profil précis). Même mécanique de partage que le
     reste de l'application (partagerLien, &r= jetonPartage) et même &via= que les autres liens
     d'invitation de ce fichier, pour que ce partage profite du même suivi si un jour il existe. */
  const partageBouton = () => `<button type="button" class="btn out block" data-da-partage style="margin:8px 0 8px">${ic('share', 's')} Partager Diaspo’Actif</button>`;
  document.addEventListener('click', e => {
    const b = e.target.closest && e.target.closest('[data-da-partage]'); if (!b) return;
    e.preventDefault();
    partagerLien(location.origin + '/?' + (S.me ? 'via=' + S.me.id + '&' : '') + 'r=' + jetonPartage(), 'Diaspo’Actif — la plateforme mondiale de la diaspora engagée');
  });

  function ago(d) {
    if (!d) return '';
    const t = new Date(String(d).replace(' ', 'T') + (/[zZ]|[+-]\d\d:?\d\d$/.test(String(d)) ? '' : 'Z'));
    if (isNaN(t)) return '';
    const s = Math.max(0, (Date.now() - t.getTime()) / 1000);
    if (s < 60) return "à l'instant";
    if (s < 3600) return Math.floor(s / 60) + ' min';
    if (s < 86400) return Math.floor(s / 3600) + ' h';
    if (s < 7 * 86400) return Math.floor(s / 86400) + ' j';
    return t.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });
  }
  function hhmm(d) {
    const t = new Date(String(d).replace(' ', 'T') + (/[zZ]|[+-]\d\d:?\d\d$/.test(String(d)) ? '' : 'Z'));
    return isNaN(t) ? '' : t.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
  }
  function dayLabel(d) {
    const t = new Date(String(d).replace(' ', 'T') + (/[zZ]|[+-]\d\d:?\d\d$/.test(String(d)) ? '' : 'Z'));
    if (isNaN(t)) return '';
    const n = new Date(), y = new Date(Date.now() - 864e5);
    if (t.toDateString() === n.toDateString()) return "Aujourd'hui";
    if (t.toDateString() === y.toDateString()) return 'Hier';
    return t.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
  }
  const MOIS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
  function parseDay(s) { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(s || '')); return m ? { y: +m[1], m: +m[2], d: +m[3] } : null; }
  function dateLong(s) {
    const p = parseDay(s); if (!p) return '';
    return new Date(p.y, p.m - 1, p.d).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  }

  async function api(path, opts) {
    opts = opts || {};
    const init = { credentials: 'same-origin', method: opts.method || 'GET', headers: {} };
    if (opts.body !== undefined) { init.headers['Content-Type'] = 'application/json'; init.body = JSON.stringify(opts.body); }
    let r;
    try { r = await fetch(path, init); } catch (e) { const er = new Error('Connexion impossible. Vérifiez votre réseau.'); er.network = true; throw er; }
    let j = null; try { j = await r.json(); } catch (e) { /* réponse vide */ }
    if (!r.ok) { const er = new Error((j && (j.error || j.message)) || 'Une erreur est survenue.'); er.status = r.status; er.data = j; throw er; }
    return j || {};
  }

  let toastT;
  function toast(msg, err) {
    const t = $('#toast'); t.textContent = msg; t.className = 'show' + (err ? ' err' : '');
    clearTimeout(toastT); toastT = setTimeout(() => { t.className = ''; }, 2600);
  }

  /* ---------- média avec fond flou de sa propre image ---------- */
  function mediaBlock(url, extra) {
    const u = attrUrl(url); if (!u) return '';
    return `<div class="media"><img class="bg" src="${u}" alt="" aria-hidden="true"><img class="fg" loading="lazy" src="${u}" alt="${esc((extra && extra.alt) || '')}" data-zoom="${u}">${extra && extra.more ? `<span class="more">+${extra.more}</span>` : ''}</div>`;
  }
  /* fin : seconde où un Reel plus long à l'origine s'arrête (33 s) ; l'arrêt est géré par cet écouteur « timeupdate ». */
  document.addEventListener('timeupdate', e => { const v = e.target; if (v && v.tagName === 'VIDEO' && v.dataset && v.dataset.fin && v.currentTime >= Number(v.dataset.fin)) { v.pause(); v.currentTime = 0; } }, true);
  function videoBlock(url, poster, fin) {
    const u = attrUrl(url); if (!u) return '';
    const p = poster ? attrUrl(poster) : '';
    return `<div class="media"><video controls playsinline preload="metadata" ${p ? `poster="${p}"` : ''} ${Number(fin) > 0 ? `data-fin="${Number(fin)}"` : ''} src="${u}"></video></div>`;
  }
  const MV_OPTS = { onOpenPost: id => { location.hash = '#/post/' + id; }, onOpenProfile: id => { location.hash = '#/profil/' + id; } };
  function zoom(src) {
    const v = document.createElement('div'); v.className = 'viewer';
    v.innerHTML = `<img src="${esc(src)}" alt=""><button aria-label="Fermer">${ic('close', 'l')}</button>`;
    v.onclick = () => v.remove(); document.body.appendChild(v);
  }

  /* ---------- état ---------- */
  const S = {
    me: null, tab: null, unreadMsg: 0, unreadNotif: 0,
    fil: { mode: 'tous', page: 1, pages: 1, posts: [], loaded: false },
    ev: { items: [], filtre: 'avenir', q: '', loaded: false },
    boutiques: { items: [], q: '', loaded: false, open: {} },
    ann: { type: '', q: '', pays: '', ville: '', domaine: '', origine: '', items: [], page: 1, sig: '', loaded: false, opts: null, open: {} },
    myInsc: new Set(), pane: null, chatTimer: null, convNames: {}
  };
  const TABS = ['accueil', 'evenements', 'annuaire', 'messages', 'boutiques', 'moi'];
  const TITLES = { accueil: 'Accueil', evenements: 'Événements', annuaire: 'Annuaire', messages: 'Messages', boutiques: 'Boutiques', moi: 'Mon espace' };
  const scrollMem = {};

  /* ---------- connexion ---------- */
  async function loadMe() {
    try { const r = await api('/api/auth/me'); S.me = r.user || null; } catch (e) { S.me = null; }
    /* Profil public obligatoire (2026-10-09) : l'appli n'a pas les formulaires de saisie (photo, biographie, compétences…).
       Le compte concerné est envoyé sur sa fiche complète (profil.html, qui reste ouverte sur téléphone) où l'écran
       « Merci de bien vouloir renseigner vos informations » le guide point par point. */
    if (S.me && S.me.profil_obligatoire && S.me.profil_obligatoire.actif) {
      location.replace(S.me.role === 'collectivite' ? '/profil-collectivite.html?id=' + encodeURIComponent(S.me.id) : '/profil.html?obligatoire=1');
      return;
    }
    /* Profil public rempli (2026-10-12) : une seule fois, le compte voit les prix de son abonnement Premium et peut souscrire (page premium.html, bouton « Reporter à plus tard »). */
    if (S.me && S.me.ouverture_abonnement) {
      try { if (sessionStorage.getItem('da_abo_ouvert') !== '1') { sessionStorage.setItem('da_abo_ouvert', '1'); location.replace('/premium.html?type=' + (S.me.role === 'initiative' ? 'initiative' : 'utilisateur') + '&bienvenue=1'); return; } } catch (e) { /* stockage indisponible : rien ne s'ouvre */ }
    }
    if (S.me) { refreshBadges(); loadMyInsc(); loadPremium(); }
    /* Invitation à activer les notifications à la connexion (2026-10-13, demande explicite) : assets/notif-invite.js. */
    if (S.me && window.DaNotifInvite) window.DaNotifInvite.proposer(S.me);
    /* Publication préparée automatiquement (2026-11-12) : fenêtre « Votre publication est prête » (2 propositions au plus, comptes sans publication) — assets/m-mod-proposition-publication.js. */
    if (S.me && window.MPropPub) window.MPropPub.proposer(S.me);
    /* Cartouche « Faites le compte-rendu de votre événement » (2026-11-21, demande explicite) : créateur d'un événement terminé sans compte-rendu publié — assets/cr-rappel-carte.js, règles dans server/cr-rappel.js. */
    if (S.me && window.DACrRappel) window.DACrRappel.demarrer();
    renderTop();
  }
  async function loadMyInsc() {
    try {
      const r = await api('/api/evenements/participants/mine');
      S.myInsc = new Set((r.inscriptions || []).map(i => Number(i.evenement_id)));
    } catch (e) { /* facultatif */ }
  }
  async function refreshBadges() {
    if (!S.me) { S.unreadMsg = 0; S.unreadNotif = 0; S.panierCount = 0; paintBadges(); return; }
    try { const r = await api('/api/messages/non-lus'); S.unreadMsg = Number(r.total != null ? r.total : r.non_lus) || 0; } catch (e) { }
    try { const r = await api('/api/notifications?limit=1'); S.unreadNotif = Number(r.non_lues) || 0; } catch (e) { }
    /* Panier (2026-10-13, demande explicite : « le bouton panier doit aussi être disponible sur
       le téléphone portable ») — même route et même pastille de comptage que sur ordinateur
       (updatePanierBadge dans assets/app.js), voir ajouterPanier()/viewProduit() dans
       assets/m-mod-boutique.js qui doit aussi la rafraîchir après un ajout. */
    try { const r = await api('/api/panier'); S.panierCount = Number(r.nb_articles) || 0; } catch (e) { }
    paintBadges();
  }
  function paintBadges() {
    const b = $('#tab-badge-messages'); if (b) { b.hidden = !S.unreadMsg; b.textContent = S.unreadMsg > 99 ? '99+' : S.unreadMsg; }
    const n = $('#notif-badge'); if (n) { n.hidden = !S.unreadNotif; n.textContent = S.unreadNotif > 99 ? '99+' : S.unreadNotif; }
    const p = $('#panier-badge'); if (p) { p.hidden = !S.panierCount; p.textContent = S.panierCount > 99 ? '99+' : S.panierCount; }
  }

  /* Environnement de test privé (tout sauf diaspoactif.com) : deux comptes de démonstration accessibles en un appui, sans saisie ni code. */
  const isTestEnv = () => /^(localhost|127\.|\[::1\]|192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)|\.local$/i.test(location.hostname);
  /* Comptes de démonstration : définis dans assets/m-test.js (fichier privé, absent du site public) ; sans lui, aucun bouton de test. */
  const testCfg = () => window.MTEST || { mdp: '', comptes: [] };
  function testComptesHtml() {
    if (!testCfg().comptes.length) return '';
    return `<div class="h2" style="margin-top:0">COMPTES DE TEST · SANS CODE</div><div class="lst" style="margin-bottom:10px">${testCfg().comptes.map(c => {
      const actif = S.me && String(S.me.email).toLowerCase() === c.email;
      return `<button type="button" class="li" data-testacc="${esc(c.email)}"><span class="ic">${ic(c.i)}</span><span class="sp"><span class="t">${esc(c.t)}</span><br><span class="d">${esc(c.d)}</span></span>${actif ? '<span class="badge g">Actif</span>' : '<span class="ch">' + ic('chev', 's') + '</span>'}</button>`;
    }).join('')}</div>`;
  }
  function bindTestComptes(root, done) {
    $$('[data-testacc]', root).forEach(b => b.onclick = async () => {
      b.disabled = true; const old = b.innerHTML; b.querySelector('.d').textContent = 'Connexion…';
      try {
        try { await api('/api/auth/logout', { method: 'POST', body: {} }); } catch (e) { /* pas de session à fermer */ }
        const r = await api('/api/auth/login', { method: 'POST', body: { email: b.dataset.testacc, password: testCfg().mdp } });
        if (!r.user) throw new Error('Connexion de test impossible.');
        S.me = r.user; S.premium = null; if (done) done(true);
        toast('Connecté : ' + (testCfg().comptes.find(c => c.email === b.dataset.testacc) || {}).t); await afterAuthChange(); location.hash = '#/accueil';
      } catch (e) { toast(e.message, true); b.disabled = false; b.innerHTML = old; }
    });
  }
  /* Connexion par code provisoire (même règle et mêmes routes que connexionParCodeEmail dans assets/confirmation-appareil.js sur le site) :
     la personne n'a pas son mot de passe → elle saisit l'adresse e-mail DU COMPTE voulu (compte lié compris), reçoit un code à 4 chiffres
     (10 minutes, 3 essais) qui la connecte. Affichée dans la fenêtre de connexion. Renvoie la réponse de connexion ({ user }) ou null si la personne annule. */
  function connexionParCode(sh, emailInitial) {
    return new Promise(resolve => {
      sh.hidden = false;
      sh.innerHTML = `<div class="sh" role="dialog" aria-modal="true" aria-label="Connexion par code"><div class="grip"></div><div class="sb">
        <h2 style="margin:4px 0 2px;font-size:20px">Recevoir un code par e-mail</h2>
        <div id="cc-1">
          <p class="muted small" style="margin:0 0 14px">Vous n’avez pas votre mot de passe ? Saisissez l’adresse e-mail de votre compte : nous y envoyons un code provisoire à 4 chiffres qui vous connecte, sans mot de passe.</p>
          <label class="small muted" for="cc-email">Adresse e-mail du compte</label>
          <div class="search" style="border-radius:12px;margin:4px 0 8px"><input id="cc-email" type="email" autocomplete="username" inputmode="email" autocapitalize="off" placeholder="vous@exemple.com" value="${esc(emailInitial || '')}"></div>
          <p class="muted small" style="margin:0 0 8px">Vos comptes sont liés (par exemple Initiative et Utilisateur) ? Saisissez l’adresse du compte auquel vous voulez accéder : le code vous ouvre celui-là.</p>
        </div>
        <div id="cc-2" hidden>
          <p id="cc-info" class="small" style="color:var(--green);margin:0 0 10px"></p>
          <label class="small muted" for="cc-code">Code à 4 chiffres</label>
          <div class="search" style="border-radius:12px;margin:4px 0 8px"><input id="cc-code" type="text" inputmode="numeric" maxlength="4" autocomplete="one-time-code" placeholder="0000" style="letter-spacing:.3em;font-size:20px"></div>
          <button type="button" class="btn out block" id="cc-renvoyer" style="margin-top:4px">Renvoyer le code</button>
          <button type="button" class="btn out block" id="cc-autre" style="margin-top:8px">Changer d’adresse e-mail</button>
        </div>
        <p id="cc-err" class="small" style="color:var(--red);min-height:20px;margin:8px 2px" role="alert"></p>
        <button type="button" class="btn block" id="cc-ok">Envoyer le code</button>
        <button type="button" class="btn out block" id="cc-non" style="margin-top:10px">Annuler</button>
      </div></div>`;
      let etape = 1, email = '';
      const err = m => { $('#cc-err').textContent = m || ''; };
      const montrer = n => { etape = n; err(''); $('#cc-1').hidden = n !== 1; $('#cc-2').hidden = n !== 2; $('#cc-ok').textContent = n === 1 ? 'Envoyer le code' : 'Me connecter'; const f = $(n === 1 ? '#cc-email' : '#cc-code'); if (f) f.focus(); };
      const envoyer = async () => {
        err(''); email = ($('#cc-email').value || '').trim().toLowerCase();
        if (!email) { err('Saisissez l’adresse e-mail de votre compte.'); return false; }
        const btn = $('#cc-ok'), re = $('#cc-renvoyer'); btn.disabled = true; re.disabled = true;
        try {
          const r = await api('/api/auth/code-email/demander', { method: 'POST', body: { email } });
          montrer(2); $('#cc-info').textContent = (r.message || 'Un code à 4 chiffres vient d’être envoyé (valable 10 minutes).') + ' Adresse : ' + email;
          setTimeout(() => { re.disabled = false; }, 30000); return true;
        } catch (e) { err(e.message || 'Envoi impossible.'); re.disabled = false; return false; }
        finally { btn.disabled = false; }
      };
      $('#cc-renvoyer').onclick = envoyer;
      $('#cc-autre').onclick = () => montrer(1);
      $('#cc-non').onclick = () => resolve(null);
      sh.onclick = e => { if (e.target === sh) resolve(null); };
      $('#cc-ok').onclick = async () => {
        if (etape === 1) { await envoyer(); return; }
        const code = ($('#cc-code').value || '').trim();
        if (!/^\d{4}$/.test(code)) { err('Saisissez le code à 4 chiffres reçu par e-mail.'); return; }
        const btn = $('#cc-ok'); btn.disabled = true; btn.textContent = 'Vérification…';
        try {
          const r = await api('/api/auth/code-email/verifier', { method: 'POST', body: { email, code } });
          resolve(r);
        } catch (e) {
          const d = e.data || {};
          err(e.message + (typeof d.essais_restants === 'number' ? ` (${d.essais_restants} essai${d.essais_restants > 1 ? 's' : ''} restant${d.essais_restants > 1 ? 's' : ''})` : ''));
          if (d.bloque || e.status === 429 || e.status === 403) { btn.textContent = 'Demandez un nouveau code'; btn.disabled = true; $('#cc-renvoyer').disabled = false; return; }
          btn.disabled = false; btn.textContent = 'Me connecter';
        }
      };
      montrer(1);
    });
  }
  function openLogin(reason) {
    return new Promise(resolve => {
      const sh = $('#sheet'); sh.hidden = false;
      sh.innerHTML = `<div class="sh" role="dialog" aria-modal="true" aria-label="Connexion"><div class="grip"></div><div class="sb">
        <h2 style="margin:4px 0 2px;font-size:20px">Connexion</h2>
        <p class="muted small" style="margin:0 0 14px">${esc(reason || 'Connectez-vous avec votre compte Diaspo’Actif.')}</p>
        <form id="lf" novalidate>
          <label class="small muted" for="le">Adresse e-mail</label>
          <div class="search" style="border-radius:12px;margin:4px 0 10px"><input id="le" type="email" autocomplete="username" inputmode="email" autocapitalize="off" placeholder="vous@exemple.com"></div>
          <label class="small muted" for="lp">Mot de passe</label>
          <div class="search" style="border-radius:12px;margin:4px 0 6px"><input id="lp" type="password" autocomplete="current-password" placeholder="••••••••"></div>
          <p id="lerr" class="small" style="color:var(--red);min-height:20px;margin:4px 2px 8px" role="alert"></p>
          <button class="btn block" type="submit" id="lgo">Se connecter</button>
          <button class="btn out block" type="button" id="lcode" style="margin-top:10px">Recevoir un code par e-mail</button>
          <button class="btn out block" type="button" id="lno" style="margin-top:10px">Plus tard</button>
        </form></div></div>`;
      const close = ok => { sh.hidden = true; sh.innerHTML = ''; resolve(ok); };
      if (isTestEnv()) { const box = document.createElement('div'); box.innerHTML = testComptesHtml(); sh.querySelector('.sb').insertBefore(box, sh.querySelector('#lf')); bindTestComptes(box, close); }
      sh.onclick = e => { if (e.target === sh) close(false); };
      $('#lno').onclick = () => close(false);
      /* Sans mot de passe : code provisoire à 4 chiffres envoyé à l'adresse e-mail du compte (fenêtre remplacée, puis connexion comme d'habitude). */
      $('#lcode').onclick = async () => {
        const r = await connexionParCode(sh, ($('#le').value || '').trim());
        if (!r || !r.user) { close(false); return; }
        S.me = r.user; toast('Bienvenue' + (r.user.role === 'utilisateur' && r.user.prenom ? ' ' + r.user.prenom : '') + ' !'); close(true);
        await afterAuthChange();
      };
      $('#lf').onsubmit = async ev => {
        ev.preventDefault();
        const email = $('#le').value.trim(), password = $('#lp').value;
        const err = $('#lerr'); err.textContent = '';
        if (!email || !password) { err.textContent = 'Saisissez votre e-mail et votre mot de passe.'; return; }
        const go = $('#lgo'); go.disabled = true; go.textContent = 'Connexion…';
        try {
          const r = await api('/api/auth/login', { method: 'POST', body: { email, password } });
          if (r.user) {
            S.me = r.user; toast('Bienvenue' + (r.user.role === 'utilisateur' && r.user.prenom ? ' ' + r.user.prenom : '') + ' !'); close(true);
            await afterAuthChange();
          } else {
            err.innerHTML = esc(r.message || r.error || 'Connexion impossible.') + ` <a href="login.html?redirect=${encodeURIComponent('/m.html')}" style="color:var(--navy2);font-weight:700;text-decoration:underline">Continuer sur la page de connexion</a>`;
            go.disabled = false; go.textContent = 'Se connecter';
          }
        } catch (e) {
          err.textContent = e.message; go.disabled = false; go.textContent = 'Se connecter';
        }
      };
      setTimeout(() => { const f = $('#le'); if (f) f.focus(); }, 60);
    });
  }
  async function needLogin(reason) { if (S.me) return true; return openLogin(reason); }
  async function afterAuthChange() {
    S.fil = { mode: 'tous', page: 1, pages: 1, posts: [], loaded: false }; S.home.loaded = false;
    S.ev.loaded = false; S.boutiques.loaded = false; S.ann.loaded = false;
    await loadMe(); route(true);
  }
  async function logout() {
    try { await api('/api/auth/logout', { method: 'POST', body: {} }); } catch (e) { }
    S.me = null; S.unreadMsg = 0; S.unreadNotif = 0; S.myInsc = new Set(); paintBadges();
    toast('Vous êtes déconnecté.'); await afterAuthChange(); location.hash = '#/fil';
  }

  /* Bouton « Ma boutique » de la barre du haut (2026-11-15, demande explicite : « fais-le aussi sur le téléphone », après l'icône du site).
     Comptes Initiative seulement. Ouvre la page DÉDIÉE du nouveau système selon le type de la boutique (même correspondance que
     versPageBoutiqueDediee() dans profil-app.html), jamais l'ancienne vue. Une boutique pas encore ouverte, ou un type sans page dédiée,
     renvoie vers l'écran « Moi » avec un message, au lieu de rester muet. */
  const PAGES_BOUTIQUE = { commercial: 'boutique.html', ecom: 'boutique.html', portfolio: 'portfolio.html', video: 'boutique-video.html',
    events: 'boutique-evenements.html', evenement: 'boutique-evenements.html', impact: 'boutique-impact.html', projet: 'boutique-impact.html',
    finance: 'boutique-finance.html' };
  async function ouvrirMaBoutique(btn) {
    if (!S.me || btn.disabled) return;
    btn.disabled = true;
    try {
      let page = '', iid = '';
      for (let essai = 0; essai < 2 && !page; essai++) {
        try {
          const rp = await api('/api/profil/' + encodeURIComponent(S.me.id));
          iid = (rp.profil && rp.profil.initiative_id) || iid;
          if (!iid) break;
          const ib = (await api('/api/initiatives/' + encodeURIComponent(iid))).initiative || {};
          page = PAGES_BOUTIQUE[ib.vitrine_type || (ib.vitrine_active ? 'ecom' : '')] || '';
          break;
        } catch (e) { if (essai) throw e; }
      }
      if (page) { location.href = page + '?id=' + encodeURIComponent(iid); return; }
      toast('Ta boutique n’est pas encore ouverte : ouvre-la depuis « Profil ».');
      location.hash = '#/moi';
    } catch (e) {
      toast(e.network ? e.message : 'Impossible d’ouvrir ta boutique pour le moment.', true);
    } finally { btn.disabled = false; }
  }

  /* ---------- barre du haut + onglets ---------- */
  function renderTop() {
    const top = $('#top');
    /* Bouton « Actualités » déplacé dans la barre d'onglets du bas (2026-10-13, demande
       explicite : "mets-le en bas après le bouton moi") — voir renderTabs(), toujours
       accessible connecté ou non puisque les onglets sont toujours affichés. */
    const right = S.me
      ? `<button class="ibtn" id="top-switch" aria-label="Changer de compte">${ic('swap')}</button><a class="ibtn" href="panier.html" aria-label="Mon panier" title="Mon panier">${ic('cart')}<span class="dot" id="panier-badge" hidden></span></a>${S.me.role === 'initiative' ? `<button type="button" class="ibtn" id="top-boutique" aria-label="Ma boutique" title="Ma boutique">${ic('shop')}</button>` : ''}<a class="ibtn" href="#/notifs" aria-label="Notifications">${ic('bell')}<span class="dot" id="notif-badge" hidden></span></a>`
      /* Bouton « Créer un compte » restauré dans le bandeau (2026-10-08, demande explicite) : avait
         disparu de la nouvelle interface téléphone, seule « Connexion » y figurait — à la différence
         du bandeau du site (assets/app.js) qui a toujours les deux côte à côte. */
      : `<div class="top-auth"><a class="pill-cta ghost" href="inscription.html">Créer un compte</a><button class="pill-cta" id="top-login">Connexion</button></div>`;
    /* 2026-11-21 (demande explicite, proposition A choisie) : plus de bouton « Menu » dans la barre du haut ; les deux menus (« Menu de la plateforme » et « Menu des modules ») ont chacun leur bouton dans la bande #menu-duo juste dessous (renderDuo). */
    top.innerHTML = `<img class="logo" src="assets/logo-roundel.webp" alt="" onerror="this.src='assets/logo.svg'">
      <h1 class="sr-only"><span class="brand-s">Diaspo’Actif</span><span id="top-title">${esc(TITLES[S.tab] || '')}</span></h1><span style="flex:1"></span><button class="ibtn reels-top" id="top-reels" type="button" aria-label="Reels, les petites vidéos" title="Reels">${(window.MediaViewer && MediaViewer.iconeReels) ? MediaViewer.iconeReels() : ''}</button>${right}`;
    const l = $('#top-login'); if (l) l.onclick = () => openLogin();
    const sw = $('#top-switch'); if (sw) sw.onclick = openSwitcher;
    const bq = $('#top-boutique'); if (bq) bq.onclick = () => ouvrirMaBoutique(bq);
    renderDuo();
    /* Bouton Reels de la barre du haut (2026-10-14, demande explicite : « à côté du logo ») : ouvre l'univers des petites vidéos depuis n'importe quel écran, connecté ou non. */
    const rl = $('#top-reels'); if (rl) rl.onclick = () => { if (window.MediaViewer && MediaViewer.openReels) MediaViewer.openReels(MV_OPTS); };
    paintBadges();
  }
  function renderTabs() {
    const items = [['accueil', 'Accueil', 'home'], ['evenements', 'Événements', 'cal'], ['annuaire', 'Annuaire', 'dir'], ['messages', 'Messages', 'chat'], ['boutiques', 'Boutiques', 'shop'], ['moi', 'Profil', 'user'], ['actualites', 'Actualités', 'fil']];
    $('#tabs').innerHTML = items.map(([k, l, i]) => `<button data-tab="${k}" aria-label="${l}" ${S.tab === k ? 'aria-current="page"' : ''} class="${S.tab === k ? 'on' : ''}">${ic(i)}<span>${l}</span>${k === 'messages' ? '<span class="dot" id="tab-badge-messages" hidden></span>' : ''}</button>`).join('');
    $$('#tabs button').forEach(b => b.onclick = () => {
      if (S.tab === b.dataset.tab && !S.pane) { window.scrollTo({ top: 0, behavior: 'smooth' }); refreshTab(b.dataset.tab); }
      else location.hash = '#/' + b.dataset.tab;
    });
    paintBadges();
  }

  /* ---------- routage ---------- */
  function route(force) {
    const h = location.hash.replace(/^#\/?/, '').replace(/\?.*$/, '') || 'accueil'; /* « ?koffi=1 » (lien de Koffi) ne fait pas partie de l'écran */
    let [a, b, c] = h.split('/');
    if (a === 'fil') a = 'accueil';
    if (TABS.includes(a)) {
      closePane(true);
      if (S.tab && S.tab !== a) scrollMem[S.tab] = window.scrollY;
      const changed = S.tab !== a || force;
      S.tab = a;
      $$('#view > section').forEach(s => s.hidden = s.id !== 't-' + a);
      renderTop(); renderTabs();
      if (changed) renderTab(a);
      window.scrollTo(0, scrollMem[a] || 0);
    } else {
      openPane(a, b, c);
    }
  }
  function renderTab(t) {
    ({ accueil: viewAccueil, evenements: viewEvents, annuaire: viewAnnuaire, messages: viewMessages, boutiques: viewBoutiques, moi: viewMoi })[t]();
  }
  function refreshTab(t) {
    if (t === 'accueil') { S.fil = { mode: S.fil.mode, page: 1, pages: 1, posts: [], loaded: false }; S.home.loaded = false; }
    if (t === 'evenements') S.ev.loaded = false;
    if (t === 'boutiques') S.boutiques.loaded = false;
    if (t === 'annuaire') S.ann.loaded = false;
    renderTab(t);
  }

  /* ============================================================
     FIL
     ============================================================ */
  /* 2026-11-02 (demande explicite, même règle que le site) : toute la plateforme, filtrable ; « Mes actualités » = ce que j'ai publié ou republié.
     Données : GET /api/fil/accueil?filtre=… (curseur « avant »). Les Reels sont en bande au-dessus (GET /api/fil/medias). */
  const FIL_MODES = [['tous', 'Tout'], ['mes', 'Mes actualités'], ['textes', 'Textes'], ['photos', 'Photos'], ['videos', 'Vidéos'], ['articles', 'Articles'], ['evenements', 'Événements'], ['suivis', 'Abonnements']];
  const FIL_FILTRE = { tous: 'tout', suivis: 'abonnements' };
  /* Brassage horaire de la bande de Reels (2026-11-02) : les 2 plus récents d'abord, le reste tiré par hachage (identifiant, heure) — même rang que le serveur. */
  function brasserReels(items) {
    const h = Math.floor(Date.now() / 3600000);
    const rang = id => { let x = (Math.imul(Number(id) | 0, 374761393) + Math.imul(h | 0, 668265263)) | 0; x = Math.imul(x ^ (x >>> 13), 1274126177); x ^= x >>> 16; return x >>> 0; };
    return items.slice(0, 2).concat(items.slice(2).sort((a, b) => rang(a.post_id) - rang(b.post_id)));
  }
  async function filReels(idEl) {
    idEl = idEl || 'fil-reels';
    const el = $('#' + idEl); if (!el) return;
    let items = [];
    try { items = brasserReels((await api('/api/fil/medias?type=video&reels=1&limit=30')).items || []).slice(0, 12); } catch (e) { }
    if (!$('#' + idEl)) return;
    const carte = it => {
      const m = (it.medias && it.medias[0]) || {};
      /* Miniature (2026-11-15) : l'adresse enregistrée, sinon celle que l'hébergeur vidéo range à côté du fichier (…/<id>/play_720p.mp4 → …/<id>/thumbnail.jpg) pour les anciens Reels publiés sans miniature ; sinon la vidéo (première image, quand le téléphone veut bien la charger). Sous la vignette, un fond avec ▶ reste visible si rien ne charge. */
      const guid = String(m.url || '').match(/^(https:\/\/[^\/]+\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\/play_\d+p\.mp4/i);
      const poster = m.poster || (guid ? guid[1] + '/thumbnail.jpg' : '');
      const vignette = '<span class="fr-fond" aria-hidden="true">▶</span>' + (poster ? `<img src="${attrUrl(poster)}" alt="" loading="lazy" onerror="this.remove()">` : (m.url ? `<video src="${attrUrl(m.url)}#t=0.5" muted playsinline preload="metadata" onerror="this.remove()"></video>` : ''));
      return `<button type="button" class="fr-reel" data-reel="${esc(it.post_id)}" aria-label="Voir le Reel de ${esc(it.auteur_nom || 'la communauté')}">${vignette}<span class="fr-ombre"></span><span class="fr-nom">${esc(it.auteur_nom || '')}</span></button>`;
    };
    el.innerHTML = `<div class="fr-tete"><b>Reels</b><button type="button" class="fr-tout" id="fr-tout">Tout voir</button></div><div class="fr-rail">${items.length ? items.map(carte).join('') : `<button type="button" class="fr-reel fr-nouveau" id="fr-nouveau"><span>Soyez le premier à partager un Reel</span></button>`}</div>`;
    const voir = id => { if (window.MediaViewer && MediaViewer.openReels) MediaViewer.openReels(Object.assign({}, MV_OPTS, id ? { postId: Number(id) } : {})); };
    $$('.fr-reel[data-reel]', el).forEach(b => b.onclick = () => voir(b.dataset.reel));
    const t = $('#fr-tout', el); if (t) t.onclick = () => voir();
    const n = $('#fr-nouveau', el); if (n) n.onclick = () => ouvrirChoixCreation();
  }
  /* moi = true : le fil est monté dans l'onglet « Moi » (profil public du connecté, 2026-11-02) ; la bande de Reels est alors posée tout en haut de l'onglet par viewMoi. */
  function viewFil(moi) {
    /* Deux hôtes possibles (écran Actualités / onglet Moi), un seul état : on repart de « Tout » quand on change d'hôte. */
    if (S.filHote !== undefined && S.filHote !== !!moi) S.fil = { mode: 'tous', page: 1, pages: 1, suivant: null, posts: [], loaded: false };
    S.filHote = !!moi; S.filMoi = !!moi;
    const el = $(moi ? '#moi-fil' : '#home-feed'); if (!el) return;
    /* Bouton « Reels » (2026-10-13, demande explicite) : une petite caméra stylisée, qui apparaît toute seule dès qu'il existe au moins une vidéo
       publique ; il ouvre l'univers des petites vidéos de la plateforme (visionneur plein écran, mode Reels). */
    const reelsBtn = `<button type="button" class="chip reels" id="reels-open" aria-label="Reels, les petites vidéos">${(window.MediaViewer && MediaViewer.iconeReels) ? MediaViewer.iconeReels() : ''}<span>Reels</span></button>`;
    /* Bouton « Créer » (2026-10-21, demande explicite : « donne la possibilité de créer des
       actualités depuis le téléphone et des reels également ») — la création de Reels existait
       déjà (visionneur Reels → ＋ Créer) mais seulement depuis l'intérieur du visionneur ; ce
       point d'entrée unique sur l'onglet Fil propose maintenant les deux, pour que ce soit
       découvrable sans avoir à d'abord ouvrir les Reels. Voir ouvrirChoixCreation() plus bas. */
    const creerBtn = `<button type="button" class="chip creer" id="fil-creer" aria-label="Créer une publication ou un Reel">✍️<span>Créer</span></button>`;
    el.innerHTML = `${moi ? '' : '<div id="fil-reels" class="fil-reels-box"></div>'}<div class="chips" role="tablist">${creerBtn}${FIL_MODES.map(([k, l]) => `<button class="chip ${k === 'mes' ? 'mes' : ''} ${S.fil.mode === k ? 'on' : ''}" data-mode="${k}" role="tab" aria-selected="${S.fil.mode === k}">${l}</button>`).join('')}</div>${pubSlot('between_posts')}<div id="${moi ? 'moi-list' : 'fil-list'}"></div><div id="${moi ? 'moi-more' : 'fil-more'}"></div>`;
    if (!moi) filReels();
    const rb = $('#reels-open', el);
    if (rb) {
      rb.onclick = () => { if (window.MediaViewer && MediaViewer.openReels) MediaViewer.openReels(MV_OPTS); };
    }
    const cb = $('#fil-creer', el);
    if (cb) cb.onclick = () => ouvrirChoixCreation();
    $$('.chip[data-mode]', el).forEach(c => c.onclick = async () => {
      if (c.dataset.mode === 'suivis' && !(await needLogin('Connectez-vous pour voir les publications de vos abonnements.'))) return;
      if (c.dataset.mode === 'mes' && !(await needLogin('Connectez-vous pour voir vos actualités.'))) return;
      /* Un second appui sur le filtre actif revient à « Tout ». */
      const mode = (c.dataset.mode === S.fil.mode && c.dataset.mode !== 'tous') ? 'tous' : c.dataset.mode;
      S.fil = { mode, page: 1, pages: 1, suivant: null, posts: [], loaded: false }; viewFil(moi);
    });
    if (!S.fil.loaded) loadFil(true); else paintFil();
  }
  const filSel = () => S.filMoi ? ['#moi-list', '#moi-more'] : ['#fil-list', '#fil-more'];
  async function loadFil(first) {
    const list = $(filSel()[0]);
    if (first && list) list.innerHTML = '<div class="sk skc"></div><div class="sk skc"></div>';
    try {
      const r = await api(`/api/fil/accueil?filtre=${FIL_FILTRE[S.fil.mode] || S.fil.mode}&limit=10${first || !S.fil.suivant ? '' : '&avant=' + S.fil.suivant}`);
      const vus = new Set(S.fil.posts.map(p => p.id));
      S.fil.posts = S.fil.posts.concat((r.posts || []).filter(p => !vus.has(p.id))); S.fil.suivant = r.suivant || null; S.fil.loaded = true; S.fil.conseil = r.conseil;
      paintFil();
    } catch (e) {
      if (list) list.innerHTML = `<div class="empty"><b>Impossible de charger le fil</b>${esc(e.message)}<br><br><button class="btn sm" id="retry">Réessayer</button></div>`;
      const b = $('#retry', list); if (b) b.onclick = () => loadFil(true);
    }
  }
  function postHtml(p) {
    if (p.sous_type === 'vitrine' || p.type === 'carte_vitrine') {
      return `<a class="card pad row" href="#/boutique/u/${encodeURIComponent(p.owner_user_id)}" style="gap:12px"><div class="shop"><div class="lg" style="width:48px;height:48px">${esc(initials(p.initiative_nom || p.titre))}</div></div><div class="sp"><div class="small muted">Boutique à découvrir</div><div class="nm" style="font-weight:700">${esc(p.initiative_nom || p.titre)}</div><div class="small muted">${esc([p.ville, p.pays].filter(Boolean).join(', '))}</div></div>${ic('chev')}</a>`;
    }
    if (p.sous_type && !p.auteur_nom && !p.corps) return '';
    const orig = p.original_post;
    const src = orig || p;
    const name = p.auteur_nom || 'Membre';
    const photo = p.auteur_profil && p.auteur_profil.photo_url;
    const titre = md(strip(src.titre || src.article_titre || ''));
    let corps = md(strip(src.corps != null ? src.corps : (src.contenu || '')));
    if (titre && corps.indexOf(titre) === 0) corps = corps.slice(titre.length).trim();
    let items = [];
    try { items = JSON.parse(src.medias || '[]'); } catch (e) { items = []; }
    if (src.media_url) items.unshift({ type: src.media_type || 'image', url: src.media_url });
    const imgs = items.filter(m => m.type === 'image' || (!m.type && /\.(jpe?g|png|gif|webp)/i.test(m.url || '')));
    const vid = items.find(m => m.type === 'video' || /\.(mp4|webm)/i.test(m.url || ''));
    let media = '';
    if (vid) media = '<div class="mv-wrap">' + videoBlock(vid.url, null, vid.fin_lecture) + '<button type="button" class="mv-expand" data-mv-video aria-label="Voir en plein écran et parcourir les vidéos">⤢ Plein écran</button></div>';
    else if (imgs.length) media = mediaBlock(imgs[0].url, { more: imgs.length > 1 ? imgs.length - 1 : 0 });
    const promo = p.evenement_promo || null;
    const cr = src.compte_rendu || p.compte_rendu;
    let extra = '';
    if (promo && promo.id) extra = `<a class="promo row" href="#/evenement/${promo.id}"><div class="sp"><div class="small muted">Événement</div><b>${esc(promo.titre || '')}</b><div class="small muted">${esc(dateLong(promo.date_evt) || '')}</div></div>${ic('chev')}</a>`;
    else if (cr && cr.titre && cr.evenement_id) {
      /* Compte-rendu publié dans le fil (2026-10-08) : l'affiche de l'événement en tête (si la publication n'a pas de média) et une carte
         qui ouvre le compte-rendu complet — avant, simple titre sans lien : impossible de le lire depuis le fil sur téléphone. */
      if (!media && cr.image) media = mediaBlock(cr.image, { alt: cr.evenement_titre || cr.titre });
      extra = `<a class="promo row" href="#/cr/${esc(cr.evenement_id)}"><div class="sp"><div class="small muted">Compte-rendu${cr.evenement_titre ? ' · ' + esc(cr.evenement_titre) : ''}</div><b>${esc(cr.titre)}</b><div class="small muted">Lire le compte-rendu complet</div></div>${ic('chev')}</a>`;
    }
    else if (cr && cr.titre) extra = `<div class="promo"><div class="small muted">Compte-rendu</div><b>${esc(cr.titre)}</b></div>`;
    /* Tuto partagé (2026-10-12) : l'affiche est le média de la publication ; la carte ouvre le tuto dans l'application. */
    if (!extra && p.tuto && p.tuto.id) extra = `<a class="promo row" href="#/video/${esc(p.tuto.id)}"><div class="sp"><div class="small muted">Tuto${p.tuto.categorie ? ' · ' + esc(p.tuto.categorie) : ''}</div><b>${esc(p.tuto.titre || '')}</b></div>${ic('play', 's')} Voir</a>`;
    const liked = !!p.user_a_aime, nLike = (p.reactions && p.reactions.like) || 0;
    return `<article class="card post" data-id="${p.id}">
      <div class="head" ${p.auteur_id ? `data-prof="${esc(p.auteur_id)}" role="link" tabindex="0"` : ''}><div class="av">${photo ? `<img src="${attrUrl(photo)}" alt="" loading="lazy" onerror="this.remove()">` : esc(initials(name))}</div>
        <div class="sp"><div class="who ell">${esc(name)}</div><div class="when">${esc(ago(p.created_at))}${p.categorie ? ' · ' + esc(p.categorie) : ''}</div></div></div>
      ${orig ? `<div class="txt small muted" style="padding-bottom:0">${ic('share', 's')} A republié ${esc(orig.auteur_nom || '')}</div>` : ''}
      ${p.repost_commentaire ? `<div class="txt">${esc(strip(p.repost_commentaire))}</div>` : ''}
      <div class="txt">${titre ? `<p class="ttl">${esc(titre)}</p>` : ''}${corps ? `<div class="clamp" data-clamp>${linkify(corps)}</div><button class="lnk" data-more hidden>Voir la suite</button>` : ''}</div>
      ${media}${extra}
      <div class="acts">
        <button data-act="like" class="${liked ? 'liked' : ''}" aria-pressed="${liked}" aria-label="J’aime">${ic('heart')}<span>${nLike || ''}</span></button>
        <button data-act="comment" aria-label="Commentaires">${ic('comment')}<span>${p.nb_commentaires || ''}</span></button>
        <button data-act="share" aria-label="Partager">${ic('share')}</button>
      </div></article>`;
  }
  function paintFil() {
    const list = $(filSel()[0]), more = $(filSel()[1]); if (!list) return;
    /* 2026-12-02 (demande explicite) : le compte-rendu est une actualité comme les autres — même fil, même ordre (publication la plus récente en haut) ; il garde sa cartouche bleue. */
    const cartesFil = S.fil.posts.map(p => carteActu(p)).filter(Boolean);
    const html = pubIntercaler(cartesFil, 0, { 3: 'fil_sidebar' }, 6, 'vue_publication_restreinte').join('');
    if (!cartesFil.length) {
      list.innerHTML = `<div class="empty"><div class="ei">${ic('fil', 'l')}</div><b>${S.fil.mode === 'suivis' ? 'Rien à afficher pour l’instant' : S.fil.mode === 'mes' ? 'Vous n’avez encore rien publié' : 'Aucune publication'}</b>${esc(S.fil.conseil || (S.fil.mode === 'mes' ? 'Touchez « Créer » pour partager une actualité, une photo ou une vidéo.' : 'Revenez bientôt : la communauté publie chaque jour.'))}</div>`;
      more.innerHTML = ''; return;
    }
    list.innerHTML = html;
    more.innerHTML = S.fil.suivant ? `<button class="btn out block" id="fil-next">Voir plus de publications</button>` : '';
    const n = $('#fil-next', more), moiFil = S.filMoi; if (n) n.onclick = async () => { if (S.filHote !== moiFil) { viewFil(moiFil); return; } S.filMoi = moiFil; n.disabled = true; n.textContent = 'Chargement…'; await loadFil(false); };
    $$('[data-clamp]', list).forEach(c => { if (c.scrollHeight > c.clientHeight + 2) { const b = c.parentNode.querySelector('[data-more]'); if (b) b.hidden = false; } });
  }
  document.addEventListener('click', async e => {
    const more = e.target.closest('[data-more]');
    if (more) {
      /* « Voir la suite » ⇄ « Replier » (2026-10-08, demande explicite) : une fois dépliée, l'actualité se replie d'un appui et la page remonte en haut de la carte,
         pour ne pas avoir à faire défiler pour redescendre. */
      const c = more.parentNode.querySelector('[data-clamp]'), carte = more.closest('.post');
      if (c.dataset.ouvert !== '1') { c.dataset.ouvert = '1'; c.style.webkitLineClamp = 'unset'; c.style.display = 'block'; more.textContent = 'Replier ▲'; more.setAttribute('aria-expanded', 'true'); }
      else {
        c.dataset.ouvert = ''; c.style.webkitLineClamp = ''; c.style.display = ''; more.textContent = 'Voir la suite'; more.setAttribute('aria-expanded', 'false');
        if (carte && carte.getBoundingClientRect().top < 64) carte.scrollIntoView({ block: 'start', behavior: 'smooth' });
      }
      return;
    }
    /* Visionneur plein écran (2026-10-08) : la photo ou la vidéo d'une actualité s'ouvre dans le visionneur, où l'on balaie vers les autres. */
    const mvv = e.target.closest('[data-mv-video]');
    if (mvv && window.MediaViewer) { const c = mvv.closest('article.post'); if (c) { MediaViewer.open({ kind: 'video', post_id: c.dataset.id }, MV_OPTS); return; } }
    const z = e.target.closest('[data-zoom]');
    if (z) { const c = z.closest('article.post'); if (c && window.MediaViewer) { MediaViewer.open({ kind: 'photo', post_id: c.dataset.id, url: z.dataset.zoom }, MV_OPTS); return; } zoom(z.dataset.zoom); return; }
    /* Appui sur le corps d'une actualité (hors liens, boutons, photo, vidéo, auteur) : ouvre le visionneur à balayage (2026-10-09). */
    const ac = e.target.closest(AV_SEL);
    if (ac && !ac.closest('#avz') && !e.target.closest('a, button, input, textarea, video, [data-prof], [data-zoom], .mv-wrap, .acts')) { avOuvrir(ac); return; }
    const a = e.target.closest('.post [data-act]'); if (!a) return;
    const card = a.closest('.post'), id = card.dataset.id, post = S.fil.posts.find(p => String(p.id) === String(id)) || postCache[id];
    if (a.dataset.act === 'like') {
      if (!(await needLogin('Connectez-vous pour aimer une publication.'))) return;
      if (a.classList.contains('liked')) return; // l'API ne propose que l'ajout
      try {
        const r = await api(`/api/fil/${id}/react`, { method: 'POST', body: { type: 'like' } });
        a.classList.add('liked'); a.setAttribute('aria-pressed', 'true');
        const n = (r.reactions && r.reactions.like) || 1; a.querySelector('span').textContent = n;
        if (post) { post.user_a_aime = true; post.reactions = r.reactions; }
      } catch (er) { toast(er.message, true); }
    } else if (a.dataset.act === 'comment') {
      openComments(id, post, a);
    } else if (a.dataset.act === 'share') {
      if (post && post.visibilite && post.visibilite !== 'public') return toast('Cette publication n’est pas publique : elle ne peut pas être partagée.', true);
      partagerLien(location.origin + '/fil-actualite.html?post=' + encodeURIComponent(id) + '&r=' + jetonPartage(), strip((post && (post.titre || post.corps)) || 'Publication sur Diaspo’Actif').slice(0, 80));
    }
  });

  async function openComments(id, post, btn) {
    const sh = $('#sheet'); sh.hidden = false;
    sh.innerHTML = `<div class="sh" role="dialog" aria-modal="true" aria-label="Commentaires"><div class="grip"></div>
      <h2 style="margin:0 0 6px;font-size:17px">Commentaires</h2><div class="sb" id="cmlist"><div class="sk" style="height:60px"></div></div>
      <form class="composer" id="cmf" style="padding:10px 0 0;border:none;background:none"><textarea id="cmt" rows="1" placeholder="Écrire un commentaire…" aria-label="Votre commentaire"></textarea><button class="send" aria-label="Envoyer" disabled>${ic('send')}</button></form></div>`;
    const close = () => { sh.hidden = true; sh.innerHTML = ''; };
    sh.onclick = e => { if (e.target === sh) close(); };
    const load = async (mine) => {
      try {
        const r = await api(`/api/fil/${id}/commentaires`);
        const l = r.commentaires || [];
        /* Les comptes de démonstration sont masqués des listes publiques par la plateforme : on affiche quand même le commentaire qu'on vient d'écrire. */
        if (mine && !l.some(c => c.contenu === mine)) l.push({ auteur_nom: S.me.nom_affichage || [S.me.prenom, S.me.nom].filter(Boolean).join(' '), photo_url: S.me.photo_url, contenu: mine, created_at: new Date().toISOString() });
        $('#cmlist').innerHTML = l.length ? l.map(c => `<div class="cm"><div class="av">${c.photo_url ? `<img src="${attrUrl(c.photo_url)}" alt="" onerror="this.remove()">` : esc(initials(c.auteur_nom))}</div><div class="sp"><div class="nm">${esc(c.auteur_nom)} <span class="muted small" style="font-weight:400">· ${esc(ago(c.created_at))}</span></div><p>${esc(c.contenu)}</p></div></div>`).join('')
          : '<div class="empty" style="padding:22px"><b>Aucun commentaire</b>Soyez le premier à réagir.</div>';
        if (btn) btn.querySelector('span').textContent = l.length || '';
        if (post) post.nb_commentaires = l.length;
      } catch (e) { $('#cmlist').innerHTML = `<div class="empty">${esc(e.message)}</div>`; }
    };
    load();
    const ta = $('#cmt'), send = $('#cmf .send');
    ta.oninput = () => { send.disabled = !ta.value.trim(); ta.style.height = 'auto'; ta.style.height = Math.min(120, ta.scrollHeight) + 'px'; };
    $('#cmf').onsubmit = async ev => {
      ev.preventDefault(); const txt = ta.value.trim(); if (!txt) return;
      if (!S.me) { close(); if (await needLogin('Connectez-vous pour commenter.')) openComments(id, post, btn); return; }
      send.disabled = true;
      try { await api(`/api/fil/${id}/commentaires`, { method: 'POST', body: { contenu: txt } }); ta.value = ''; ta.style.height = 'auto'; await load(txt); const l = $('#cmlist'); l.scrollTop = l.scrollHeight; }
      catch (e) { toast(e.message, true); send.disabled = false; }
    };
  }

  /* ============================================================
     CRÉER (publication / Reel) — 2026-10-21, demande explicite : « donne la possibilité de
     créer des actualités depuis le téléphone et des reels également ». Publication : nouveau
     compose (texte + photo facultative), mêmes champs/route que le site (POST /api/fil, voir
     assets/posts.js submitPost() sur ordinateur). Reel : réutilise tel quel le module déjà
     construit assets/reels-creer.js (window.ReelsCreer.ouvrir), chargé à la demande — même
     mécanique que assets/media-viewer.js:creer(), pas de duplication.
     ============================================================ */
  async function ouvrirChoixCreation() {
    if (!(await needLogin('Connectez-vous pour publier sur Diaspo’Actif.'))) return;
    const close = openSheet(`<h2 style="margin:2px 0 10px;font-size:19px">Créer</h2>
      <div class="cr-choix">
        <button type="button" class="btn out block" id="creer-pub" style="text-align:left;flex-direction:column;align-items:flex-start;gap:2px;padding:14px 16px">📝 Publication<small style="margin:0">Texte, avec une photo si vous voulez</small></button>
        <button type="button" class="btn out block" id="creer-reel" style="text-align:left;flex-direction:column;align-items:flex-start;gap:2px;padding:14px 16px">🎬 Reel<small style="margin:0">Petite vidéo verticale</small></button>
      </div>`);
    $('#creer-pub').onclick = () => { close(); ouvrirComposerPublication(); };
    $('#creer-reel').onclick = () => { close(); ouvrirCreerReel(); };
  }
  function ouvrirCreerReel() {
    const lancer = () => window.ReelsCreer.ouvrir({ onPublie: () => refreshTab('accueil') });
    if (window.ReelsCreer) { lancer(); return; }
    const sc = document.createElement('script'); sc.src = '/assets/reels-creer.js?v=20261129a'; sc.onload = lancer;
    sc.onerror = () => toast('Impossible d’ouvrir la création pour le moment.', true);
    document.head.appendChild(sc);
  }
  function ouvrirComposerPublication() {
    let photoFile = null;
    const close = openSheet(`<h2 style="margin:2px 0 10px;font-size:19px">Nouvelle publication</h2>
      <textarea id="comp-texte" rows="5" maxlength="3000" placeholder="Qu’avez-vous envie de partager ?" style="width:100%;border:1px solid var(--border);border-radius:12px;padding:10px 12px;font-size:16px;background:var(--card);resize:vertical"></textarea>
      <div id="comp-apercu"></div>
      <label class="btn out block" style="margin-top:10px;justify-content:center;cursor:pointer">📷 Ajouter une photo<input type="file" id="comp-photo" accept="image/jpeg,image/png,image/webp,image/gif" style="display:none"></label>
      <button type="button" class="btn block" id="comp-go" style="margin-top:12px">Publier</button>`);
    const photoInput = $('#comp-photo'), apercu = $('#comp-apercu');
    photoInput.onchange = () => {
      const f = photoInput.files[0]; if (!f) return;
      if (f.size > 30 * 1024 * 1024) { toast('Photo trop lourde (max 30 Mo).', true); photoInput.value = ''; return; }
      photoFile = f;
      const reader = new FileReader();
      reader.onload = () => { apercu.innerHTML = `<img src="${reader.result}" style="width:100%;border-radius:10px;max-height:260px;object-fit:cover;display:block;margin-top:10px">`; };
      reader.readAsDataURL(f);
    };
    $('#comp-go').onclick = async () => {
      const texte = $('#comp-texte').value.trim();
      if (!texte && !photoFile) { toast('Écrivez quelque chose ou ajoutez une photo.', true); return; }
      /* Le serveur refuse une publication sans texte (« Le contenu ne peut pas être vide ») : une photo seule échouait en 400. */
      if (!texte) { toast('Ajoutez une courte légende à votre photo.', true); return; }
      const go = $('#comp-go'); go.disabled = true; go.textContent = 'Publication…';
      try {
        let mediaUrl = null;
        if (photoFile) {
          if (typeof uploadMedia !== 'function') throw new Error('Envoi de photo indisponible pour le moment.');
          /* Une photo de téléphone pèse souvent 4 à 12 Mo : au-delà de 4,5 Mo l'hébergeur refuse l'envoi avant même d'atteindre le serveur
             (la photo s'affichait pourtant dans l'aperçu). On la réduit donc ici (1600 px, JPEG) comme les autres envois du téléphone ; un GIF léger reste tel quel. */
          let aEnvoyer = photoFile;
          if (typeof reduirePourEnvoi === 'function') aEnvoyer = await reduirePourEnvoi(photoFile);
          else if (!(photoFile.type === 'image/gif' && photoFile.size <= 4 * 1024 * 1024) && typeof compressIfImage === 'function') aEnvoyer = await compressIfImage(photoFile, 1600, 1600, 0.85);
          if (aEnvoyer.size > 4 * 1024 * 1024) throw new Error('Cette photo est trop lourde pour être envoyée. Choisissez-en une plus légère ou recadrée.');
          mediaUrl = await uploadMedia(aEnvoyer, 'post');
        }
        await api('/api/fil', { method: 'POST', body: {
          contenu: texte, pub_type: mediaUrl ? 'photo' : 'texte', media_url: mediaUrl,
          medias: mediaUrl ? [{ type: 'image', url: mediaUrl }] : [], visibilite: 'public',
        } });
        close(); toast('Publié ✓'); refreshTab('accueil');
      } catch (e) {
        /* « Erreur upload (413) » = photo refusée pour sa taille : un texte clair plutôt qu'un code. */
        toast(/((413|504))/.test(e.message || '') ? 'La photo n’a pas pu être envoyée (trop lourde). Réessayez avec une photo plus légère.' : e.message, true);
        go.disabled = false; go.textContent = 'Publier';
      }
    };
  }

  /* ============================================================
     ÉVÉNEMENTS
     ============================================================ */
  function isTermine(e) {
    if (!e) return false; if (e.est_termine != null) return !!e.est_termine;
    const d = String(e.date_fin || e.date_evt || '').slice(0, 10); return !!d && d < new Date().toISOString().slice(0, 10);
  }
  function evtCover(e) { return e.image_couverture || e.image_url || ''; }
  /* ---------- filtres communs (événements, boutiques) : même fenêtre « Filtres » que l'annuaire ---------- */
  const uniqCap = arr => { const m = new Map(); arr.forEach(v => { const k = normTxt(v); if (k && !m.has(k)) { const s = String(v).trim(); m.set(k, s.charAt(0).toUpperCase() + s.slice(1)); } }); return [...m.values()].sort((a, b) => a.localeCompare(b, 'fr')); };
  const selOpts = arr => uniqCap(arr).map(v => [v, v]);
  function filterPills(defs, st) {
    return defs.filter(d => st[d.k]).map(d => { const lab = d.fmt ? d.fmt(st[d.k]) : st[d.k]; return `<button class="chip on" data-fclear="${d.k}" aria-label="Retirer le filtre ${esc(d.label)}">${esc(d.court || d.label)} : ${esc(lab)} ✕</button>`; }).join('');
  }
  function filterBar(defs, st, id) {
    const n = defs.filter(d => st[d.k]).length;
    return `<div class="ann-bar"><button class="btn out sm" id="${id}-fl">${ic('search', 's')} Filtres${n ? ' (' + n + ')' : ''}</button><div class="chips">${filterPills(defs, st)}</div></div>`;
  }
  function bindFilterBar(root, defs, st, id, redraw) {
    $('#' + id + '-fl', root).onclick = () => openFilterSheet(defs, st, redraw);
    $$('[data-fclear]', root).forEach(c => c.onclick = () => { st[c.dataset.fclear] = ''; redraw(); });
  }
  function openFilterSheet(defs, st, redraw) {
    const close = openSheet('<div class="sk" style="height:60px"></div>'); const sh = $('#sheet');
    const field = d => d.type === 'text'
      ? `<label class="fl" for="fx-${d.k}">${esc(d.label)}</label><input class="fi" id="fx-${d.k}" placeholder="${esc(d.ph || '')}" value="${esc(st[d.k] || '')}" ${d.list ? `list="fxl-${d.k}"` : ''} autocomplete="off">${d.list ? `<datalist id="fxl-${d.k}">${d.list.slice(0, 400).map(v => `<option value="${esc(v)}">`).join('')}</datalist>` : ''}`
      : d.type === 'date'
        ? `<label class="fl" for="fx-${d.k}">${esc(d.label)}</label><input class="fi" type="date" id="fx-${d.k}" value="${esc(st[d.k] || '')}">`
        : `<label class="fl" for="fx-${d.k}">${esc(d.label)}</label><select class="fi" id="fx-${d.k}"><option value="">${esc(d.tous || 'Tous')}</option>${d.opts.map(([v, t]) => `<option value="${esc(v)}" ${normTxt(v) === normTxt(st[d.k]) ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select>`;
    sh.querySelector('.sb').innerHTML = `<h2 style="margin:2px 0 4px;font-size:19px">Filtres</h2><form id="fx-form" novalidate>${defs.map(field).join('')}<div class="row" style="gap:10px;margin-top:16px"><button type="button" class="btn out sp" id="fx-reset">Réinitialiser</button><button type="submit" class="btn sp">Appliquer</button></div></form>`;
    $('#fx-reset').onclick = () => { defs.forEach(d => { st[d.k] = ''; }); close(); redraw(); };
    $('#fx-form').onsubmit = ev => { ev.preventDefault(); defs.forEach(d => { st[d.k] = ($('#fx-' + d.k).value || '').trim(); }); close(); redraw(); };
  }

  /* ---------- filtres des événements (ceux de la page Événements du site) ---------- */
  const EV_FORMES = [['evenement', 'Événement'], ['forum', 'Forum'], ['atelier', 'Atelier'], ['webinaire', 'Webinaire'], ['conference', 'Conférence'], ['gala', 'Gala'], ['marche', 'Marché / Foire'], ['networking', 'Networking'], ['debat', 'Débat'], ['concours', 'Concours'], ['trophee_diaspora', 'Trophée diaspora'], ['autre', 'Autre']];
  const EV_DOMAINES = [['Entrepreneuriat', 'Entrepreneuriat'], ['Formation', 'Formation'], ['Culture', 'Culture'], ['Sante', 'Santé'], ['Agriculture', 'Agriculture'], ['Technologie', 'Technologie'], ['Sport', 'Sport'], ['Action Sociale', 'Action sociale'], ['Business', 'Business'], ['Diaspora', 'Diaspora'], ['Gastronomie', 'Gastronomie'], ['Economique', 'Économique'], ['Politique', 'Politique'], ['Panafricanisme', 'Panafricanisme'], ['Autre', 'Autre']];
  const EV_PART = [['1', 'Gratuit'], ['partiel', 'Partiellement payant'], ['0', 'Payant'], ['chacun', 'Consommation individuelle']];
  const evPart = e => e.type_participation === 'chacun_paye' ? 'chacun' : e.type_participation === 'partiellement_payant' ? 'partiel' : ((e.prix_min > 0 || e.type_participation === 'payant') ? '0' : '1');
  function evFilterDefs() {
    const it = S.ev.items, lab = (liste, v) => (liste.find(x => normTxt(x[0]) === normTxt(v)) || [0, v])[1];
    const extra = (liste, vals) => [...liste, ...uniqCap(vals).filter(v => !liste.some(x => normTxt(x[0]) === normTxt(v))).map(v => [v, v])];
    const origines = selOpts(it.flatMap(e => [e.origine, e.origine2]));
    const defs = [
      { k: 'pays', label: 'Pays', type: 'select', tous: 'Tous les pays', opts: selOpts(it.flatMap(e => [e.pays, e.origine, e.origine2])) },
      { k: 'ville', label: 'Ville', type: 'text', ph: 'Ex : Paris, Abidjan…', list: uniqCap(it.map(e => e.ville)) },
      { k: 'date', label: 'À partir du', court: 'Dès le', type: 'date', fmt: v => { const p = parseDay(v); return p ? p.d + ' ' + MOIS[p.m - 1] : v; } },
      { k: 'domaine', label: 'Domaine de l’événement', court: 'Domaine', type: 'select', tous: 'Tous les domaines', opts: extra(EV_DOMAINES, it.map(e => e.domaine)), fmt: v => lab(EV_DOMAINES, v) },
      { k: 'type', label: 'Forme de l’événement', court: 'Forme', type: 'select', tous: 'Toutes les formes', opts: extra(EV_FORMES, it.map(e => e.type_evt)), fmt: v => lab(EV_FORMES, v) },
      { k: 'part', label: 'Gratuit ou payant', court: 'Participation', type: 'select', tous: 'Gratuit ou payant', opts: EV_PART, fmt: v => lab(EV_PART, v) }
    ];
    if (origines.length) defs.push({ k: 'origine', label: 'Origine (diaspora ciblée)', court: 'Origine', type: 'select', tous: 'Toutes les origines', opts: origines });
    return defs;
  }
  function evMatch(e) {
    const F = S.ev.f, same = (a, b) => a && normTxt(a) === normTxt(b);
    if (F.pays && ![e.pays, e.origine, e.origine2].some(v => same(v, F.pays))) return false;
    if (F.ville && !normTxt(e.ville).includes(normTxt(F.ville))) return false;
    if (F.date && !(e.date_evt && String(e.date_fin || e.date_evt).slice(0, 10) >= F.date)) return false;
    if (F.domaine && !same(e.domaine, F.domaine)) return false;
    if (F.type && !same(e.type_evt, F.type)) return false;
    if (F.part && evPart(e) !== F.part) return false;
    if (F.origine && ![e.origine, e.origine2].some(v => same(v, F.origine))) return false;
    return true;
  }

  /* ---------- filtres des boutiques (mêmes critères que l'annuaire) ---------- */
  function btFilterDefs() {
    const it = S.boutiques.items, orig = selOpts(it.flatMap(v => [v.origine1, v.origine2]));
    const defs = [
      { k: 'pays', label: 'Pays', type: 'select', tous: 'Tous les pays', opts: selOpts(it.flatMap(v => [v.pays, v.vitrine_pays])) },
      { k: 'ville', label: 'Ville', type: 'text', ph: 'Ex : Lyon, Dakar…', list: uniqCap(it.flatMap(v => [v.ville, v.vitrine_ville])) },
      { k: 'type', label: 'Type d’initiative', court: 'Type', type: 'select', tous: 'Tous les types', opts: selOpts(it.map(v => v.type)) },
      { k: 'domaine', label: 'Domaine d’activité', court: 'Domaine', type: 'select', tous: 'Tous les domaines', opts: selOpts(it.map(v => v.domaine)) }
    ];
    if (orig.length) defs.push({ k: 'origine', label: 'Pays d’origine', court: 'Origine', type: 'select', tous: 'Tous les pays d’origine', opts: orig });
    return defs;
  }
  function btMatch(v) {
    const F = S.boutiques.f, same = (a, b) => a && normTxt(a) === normTxt(b);
    if (F.pays && ![v.pays, v.vitrine_pays].some(x => same(x, F.pays))) return false;
    if (F.ville && ![v.ville, v.vitrine_ville].some(x => normTxt(x).includes(normTxt(F.ville)))) return false;
    if (F.type && !same(v.type, F.type)) return false;
    if (F.domaine && !same(v.domaine, F.domaine)) return false;
    if (F.origine && ![v.origine1, v.origine2].some(x => same(x, F.origine))) return false;
    return true;
  }

  function viewEvents() {
    const el = $('#t-evenements');
    /* Entrée « ⚡ Événement flash » + « ? » (comptes Initiative seulement) — fournie par le module Mes événements, vide sinon. */
    el.innerHTML = `${(window.MMods && window.MMods.flashCarte) ? window.MMods.flashCarte() : ''}<div id="ev-brouillon-slot"></div><div class="ev-top"><div class="search">${ic('search', 's')}<input id="evq" type="search" placeholder="Rechercher un événement…" aria-label="Rechercher un événement" value="${esc(S.ev.q)}"></div><button type="button" id="ev-cloche" aria-label="Être informé des événements" title="Être informé des événements"></button></div>
      <a class="cr-bleu" href="#/comptesrendus" style="margin:12px 0 4px;min-height:62px;font-size:17px" aria-label="Comptes-rendus d’événements : lire tous les comptes-rendus">${ic('doc', 'l')}<span style="display:flex;flex-direction:column;align-items:flex-start;text-align:left;gap:2px">Comptes-rendus d’événements<small style="font-weight:600;font-size:12.5px;opacity:.92">Lire tous les comptes-rendus</small></span><i aria-hidden="true">→</i></a>
      <a class="btn out block" href="#/calendrier" style="margin:8px 0 2px">${ic('cal', 's')} Calendrier — voir par mois et ajouter à mon agenda</a>
      <div class="chips">${[['avenir', 'À venir'], ['passes', 'Terminés'], ['gratuit', 'Gratuits'], ['mes', 'Mes inscriptions']].map(([k, l]) => `<button class="chip ${S.ev.filtre === k ? 'on' : ''}" data-f="${k}">${l}</button>`).join('')}</div>
      ${pubSlot('evenements_sidebar')}<div id="ev-bar"></div><div class="small muted" id="ev-count" style="margin:0 4px 10px"></div><div id="ev-list"></div>`;
    $$('.chip[data-f]', el).forEach(c => c.onclick = async () => {
      if (c.dataset.f === 'mes' && !(await needLogin('Connectez-vous pour retrouver vos inscriptions.'))) return;
      S.ev.filtre = c.dataset.f; viewEvents();
    });
    /* Cloche des événements (2026-10-13) : choisir les événements pour lesquels on veut être notifié. Module chargé à la demande. */
    poserClocheEvenements($('#ev-cloche', el));
    /* Bouton « Brouillon » (comptes organisateurs ayant un brouillon) — fourni par le module Mes événements. */
    if (window.MMods && window.MMods.brouillonBouton) window.MMods.brouillonBouton($('#ev-brouillon-slot', el));
    let t; $('#evq').oninput = e => { clearTimeout(t); t = setTimeout(() => { S.ev.q = e.target.value.trim(); paintEvents(); }, 200); };
    if (!S.ev.loaded) loadEvents(); else paintEvents();
  }
  function poserClocheEvenements(b) {
    if (!b) return;
    const pret = () => window.AlertesEvt.poser(b, { connexion: () => { needLogin('Connectez-vous pour être informé des événements qui vous intéressent.'); } });
    if (window.AlertesEvt) return pret();
    const s = document.createElement('script'); s.src = 'assets/alertes-evenements.js?v=20261013a'; s.onload = pret; document.head.appendChild(s);
  }
  function drawEvBar() {
    const bar = $('#ev-bar'); if (!bar) return; S.ev.f = S.ev.f || {}; const defs = evFilterDefs();
    bar.innerHTML = filterBar(defs, S.ev.f, 'ev'); bindFilterBar(bar, defs, S.ev.f, 'ev', () => { drawEvBar(); paintEvents(); });
  }
  async function loadEvents() {
    const l = $('#ev-list'); l.innerHTML = '<div class="sk skc"></div><div class="sk skc"></div>';
    try {
      const r = await api('/api/evenements'); S.ev.items = r.evenements || []; S.ev.loaded = true;
      if (S.me) await loadMyInsc();
      paintEvents();
    } catch (e) { l.innerHTML = `<div class="empty"><b>Impossible de charger les événements</b>${esc(e.message)}<br><br><button class="btn sm" id="retry">Réessayer</button></div>`; $('#retry').onclick = loadEvents; }
  }
  function paintEvents() {
    const l = $('#ev-list'); if (!l) return;
    S.ev.f = S.ev.f || {}; drawEvBar();
    const q = S.ev.q.toLowerCase();
    let a = S.ev.items.filter(e => evMatch(e) && (!q || [e.titre, e.ville, e.pays, e.lieu, e.organisateur_nom].join(' ').toLowerCase().includes(q)));
    const f = S.ev.filtre;
    if (f === 'avenir') a = a.filter(e => !e.est_termine);
    else if (f === 'passes') a = a.filter(e => e.est_termine).reverse();
    else if (f === 'gratuit') a = a.filter(e => !e.est_termine && (e.type_participation || 'gratuit') === 'gratuit' && !(e.prix_min > 0));
    else if (f === 'mes') a = a.filter(e => S.myInsc.has(Number(e.id)));
    $('#ev-count').textContent = a.length ? `${a.length} événement${a.length > 1 ? 's' : ''}` : '';
    if (!a.length) { l.innerHTML = `<div class="empty"><div class="ei">${ic('cal', 'l')}</div><b>Aucun événement</b>${f === 'mes' ? 'Vous n’êtes inscrit à aucun événement pour le moment.' : 'Essayez un autre filtre ou une autre recherche.'}</div>`; return; }
    l.innerHTML = a.map(evtCard).join('');
  }
  /* Cartouche de l'événement épinglé « 3 mois de Premium offerts » (2026-10-13, demande explicite : « inspire-toi du rendu sur l'ordinateur,
     là je le trouve très banal »). Même langage que la cartouche .evt-epingle du site : nuit, halo doré, badge or, titre en Bodoni, boutons
     en pilule. Bodoni n'est chargé qu'à la première apparition de la cartouche (le reste de l'application reste en police système). */
  /* Compte à rebours de la cartouche (2026-11-06, demande explicite) : jusqu'à la fin de la gratuité Premium. L'échéance vient du serveur
     (GET /api/premium/fin-gratuite), jamais recopiée ici ; si la route échoue, le bloc reste caché. Un seul minuteur pour toutes les
     cartouches présentes dans la page : il (re)remplit les blocs .ep-cd à chaque seconde, donc un nouveau rendu de la liste suffit,
     et il s'arrête tout seul quand plus aucun bloc n'est affiché. */
  let epFin = null, epFinEssai = false, epTimer = null;
  function epCdDemarrer() {
    if (!epFinEssai) { epFinEssai = true; api('/api/premium/fin-gratuite').then(r => { const t = new Date(r.fin).getTime(); if (isFinite(t)) { epFin = t; epCdTic(); } }).catch(() => { epFinEssai = false; }); }
    if (!epTimer) epTimer = setInterval(epCdTic, 1000);
  }
  function epCdTic() {
    const blocs = document.querySelectorAll('.ep-cd');
    if (!blocs.length) { clearInterval(epTimer); epTimer = null; return; }
    if (epFin == null) return;
    const reste = Math.max(0, Math.floor((epFin - Date.now()) / 1000));
    const j = Math.floor(reste / 86400), h = Math.floor(reste % 86400 / 3600), m = Math.floor(reste % 3600 / 60), s = reste % 60;
    const p2 = n => String(n).padStart(2, '0');
    const dateTxt = new Date(epFin).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/Paris' });
    blocs.forEach(el => {
      if (!reste) { if (el.dataset.fini !== '1') { el.dataset.fini = '1'; el.hidden = false; el.innerHTML = `<div class="ep-cd-titre">La gratuité Premium est terminée</div><div class="ep-cd-date">Échéance : ${dateTxt}</div>`; } return; }
      if (!el.firstChild || el.dataset.fini === '1') {
        el.dataset.fini = '';
        const t = (k, l) => `<div class="ep-cd-t"><b data-k="${k}">00</b><span>${l}</span></div>`;
        el.innerHTML = `<div class="ep-cd-titre">Fin de la gratuité Premium dans</div><div class="ep-cd-g" aria-hidden="true">${t('j', 'jours')}${t('h', 'h')}${t('m', 'min')}${t('s', 's')}</div><div class="ep-cd-date">Échéance : ${dateTxt}</div><span class="ep-cd-sr"></span>`;
        el.hidden = false;
      }
      const set = (k, v) => { const n = el.querySelector(`[data-k="${k}"]`); if (n && n.textContent !== v) n.textContent = v; };
      set('j', j < 10 ? p2(j) : String(j)); set('h', p2(h)); set('m', p2(m)); set('s', p2(s));
      const sr = el.querySelector('.ep-cd-sr');
      if (sr && (s === 0 || !sr.textContent)) sr.textContent = `Fin de la gratuité Premium dans ${j} jours, ${h} heures et ${m} minutes.`;
    });
  }
  function evtPromo(e) {
    epCdDemarrer();
    if (!document.getElementById('ep-font')) { const l = document.createElement('link'); l.id = 'ep-font'; l.rel = 'stylesheet'; l.href = 'https://fonts.googleapis.com/css2?family=Bodoni+Moda:opsz,wght@6..96,500&display=swap'; document.head.appendChild(l); }
    const court = s => { const p = parseDay(s); return p ? `${p.d} ${MOIS[p.m - 1]}` : ''; };
    const dFin = parseDay(e.date_fin);
    const periode = e.date_evt ? (e.date_fin && e.date_fin !== e.date_evt ? `Du ${court(e.date_evt)} au ${court(e.date_fin)}${dFin ? ' ' + dFin.y : ''}` : court(e.date_evt)) : '';
    const resume = String(e.description || '').replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 170);
    return `<div class="ev-promo" role="group" aria-label="Événement spécial Diaspo’Actif">
      <span class="ep-ring" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M12 2.5l2.7 6.3 6.8.6-5.2 4.5 1.6 6.7L12 16.9 6.1 20.6l1.6-6.7L2.5 9.4l6.8-.6z"/></svg></span>
      <span class="ep-badge">Événement spécial Diaspo’Actif</span>
      <h3 class="ep-titre">${esc(e.titre)}</h3>
      ${resume ? `<p class="ep-texte">${esc(resume)}${String(e.description || '').length > 170 ? '…' : ''}</p>` : ''}
      ${periode ? `<span class="ep-periode">${ic('cal', 's')}${esc(periode)}</span>` : ''}
      <div class="ep-cd" role="timer" hidden></div>
      <div class="ep-cta">
        <a class="ep-voir" href="#/evenement/${e.id}">Voir l’événement</a>
        <button type="button" class="ep-part" data-share-ev="${e.id}" data-share-titre="${esc(e.titre)}" data-promo="1">${ic('share', 's')}Partager · gagnez 3 points</button>
      </div>
    </div>`;
  }
  /* Nombre d'inscrits (2026-11-02, demande explicite) : le serveur n'envoie le nombre au public que si l'organisateur ne l'a pas masqué ;
     l'organisateur (est_gerant) le voit toujours, avec un interrupteur directement sur la cartouche pour le masquer / le réafficher au public. */
  function evtInscritsBadge(e) {
    return e.nb_participants ? `<span class="badge">${e.nb_participants} inscrit${e.nb_participants > 1 ? 's' : ''}</span>` : '';
  }
  function evtMasqueChip(e) {
    if (!Number(e.est_gerant)) return '';
    const m = Number(e.inscrits_masques) === 1;
    return `<button type="button" class="badge ev-mask${m ? ' on' : ''}" data-mask-ev="${e.id}" data-masque="${m ? 1 : 0}" aria-pressed="${m}" title="${m ? 'Le nombre d’inscrits est caché au public — toucher pour le réafficher' : 'Le nombre d’inscrits est visible par le public — toucher pour le masquer'}">${ic('eye', 's')} ${m ? 'Masqué au public · Afficher' : 'Visible au public · Masquer'}</button>`;
  }
  async function basculerInscritsMasques(btn) {
    const id = btn.dataset.maskEv, masquer = btn.dataset.masque !== '1';
    btn.disabled = true;
    try {
      await api('/api/evenements/' + encodeURIComponent(id) + '/masquer-inscrits', { method: 'POST', body: { masquer } });
      const it = (S.ev.items || []).find(x => String(x.id) === String(id));
      if (it) it.inscrits_masques = masquer ? 1 : 0;
      btn.outerHTML = evtMasqueChip({ id, est_gerant: 1, inscrits_masques: masquer ? 1 : 0 });
      toast(masquer ? 'Le nombre d’inscrits est maintenant caché au public (vous le voyez toujours).' : 'Le nombre d’inscrits est de nouveau visible par le public.');
    } catch (er) { btn.disabled = false; toast(er.message, true); }
  }
  /* Organisateur relayé (2026-11-04, demande explicite : "l'onglet organisateur... une image
     plus un nom... visible... même avant de cliquer sur la cartouche... directement sur la
     cartouche") — même garde que organisateurExterneChip/Bandeau côté site (evenements-app.html) :
     réservé aux événements flash (inscription_ouverte===0), facultatif. */
  function evtOrganisateurInitiale(e) { return esc((e.organisateur_externe_nom || '?').trim().charAt(0).toUpperCase() || '?'); }
  function evtOrganisateurChip(e) {
    if (Number(e.inscription_ouverte) !== 0 || !e.organisateur_externe_nom) return '';
    const av = e.organisateur_externe_logo_url ? `<img src="${esc(e.organisateur_externe_logo_url)}" alt="">` : `<span class="ini">${evtOrganisateurInitiale(e)}</span>`;
    return `<div class="org-chip">${av}<span>${esc(e.organisateur_externe_nom)}</span></div>`;
  }
  function evtOrganisateurBandeau(e) {
    if (Number(e.inscription_ouverte) !== 0 || !e.organisateur_externe_nom) return '';
    const av = e.organisateur_externe_logo_url
      ? `<img src="${esc(e.organisateur_externe_logo_url)}" alt="" style="width:32px;height:32px;border-radius:50%;object-fit:cover;flex-shrink:0">`
      : `<span style="width:32px;height:32px;border-radius:50%;background:var(--navy);color:#fff;display:flex;align-items:center;justify-content:center;font-size:13px;font-weight:800;flex-shrink:0">${evtOrganisateurInitiale(e)}</span>`;
    return `<div class="card" style="margin:0 0 10px"><div class="pad" style="display:flex;align-items:center;gap:10px;padding:10px 12px">${av}<div style="font-size:12.5px;line-height:1.35"><span class="muted">Événement relayé pour le compte de</span><br><strong style="font-size:13.5px">${esc(e.organisateur_externe_nom)}</strong></div></div></div>`;
  }
  function evtCard(e) {
    if (Number(e.epingle_permanent) === 1) return evtPromo(e);
    const p = parseDay(e.date_evt); const cov = evtCover(e);
    const paid = e.prix_min > 0 || e.type_participation === 'payant';
    const part = e.type_participation === 'chacun_paye' ? 'Consommation individuelle' : e.type_participation === 'partiellement_payant' ? 'Partiellement payant' : paid ? 'Payant' : 'Gratuit';
    const inscrit = S.myInsc.has(Number(e.id));
    return `<a class="card ev${e.est_termine ? ' ev-fini' : ''}" href="#/evenement/${e.id}" style="display:block">
      <div class="cov">${(e.visibilite || 'public') === 'public' ? `<button type="button" class="ev-share" data-share-ev="${e.id}" data-share-titre="${esc(e.titre)}" aria-label="Partager cet événement">${ic('share', 's')}</button>` : ''}${p ? `<div class="dt"><b>${p.d}</b><span>${MOIS[p.m - 1]}</span></div>` : ''}${cov ? mediaBlock(cov, { alt: e.titre }) : `<div class="media" style="min-height:78px;background:linear-gradient(135deg,var(--navy),var(--navy2))"></div>`}${evtOrganisateurChip(e)}</div>
      <div class="bd"><h3 class="tt">${esc(e.titre)}</h3>
        <div class="meta">${ic('clock', 's')}<span>${esc(dateLong(e.date_evt))}${e.heure_debut ? ' · ' + esc(String(e.heure_debut).slice(0, 5)) : ''}</span></div>
        <div class="meta">${ic('pin', 's')}<span class="ell">${esc([e.ville, e.pays].filter(Boolean).join(', ') || e.lieu || 'En ligne')}</span></div>
        <div class="tags"><span class="badge ${paid ? 'o' : 'g'}">${part}</span>${e.est_termine ? '<span class="badge">Terminé</span>' : ''}${e.cr_statut === 'publie' ? `<span class="badge o">${ic('doc', 's')} Compte-rendu</span>` : ''}${inscrit ? `<span class="badge g">${ic('check', 's')} Inscrit</span>` : ''}${evtInscritsBadge(e)}${evtMasqueChip(e)}</div></div></a>`;
  }

  async function paneEvent(id) {
    setPane('Événement', '<div class="sk skc"></div>');
    let r;
    try { r = await api('/api/evenements/' + encodeURIComponent(id)); } catch (e) { return setPane('Événement', `<div class="empty"><b>Événement introuvable</b>${esc(e.message)}</div>`); }
    const e = r.evenement || r;
    const cov = evtCover(e);
    const ev = S.ev.items.find(x => String(x.id) === String(id)) || e;
    const closed = ev.est_termine || !e.inscription_ouverte;
    const inscrit = S.myInsc.has(Number(e.id));
    const paid = ev.prix_min > 0 || e.type_participation === 'payant';
    const desc = strip(e.description || '');
    const hasFiche = ev.fiche_id && ev.fiche_slug;
    const termine = isTermine(ev) || isTermine(e);
    let crDispo = ev.cr_statut === 'publie';
    if (termine && !crDispo) { try { const c = await api(`/api/evenements/${encodeURIComponent(id)}/compte-rendu`); crDispo = !!c.a_compte_rendu; } catch (er) { /* pas de compte-rendu */ } }
    let cta;
    if (termine) cta = crDispo ? `<a class="btn block" href="#/cr/${esc(id)}">${ic('doc', 's')} Lire le compte-rendu</a>` : `<button class="btn block" disabled>Événement terminé · pas de compte-rendu</button>`;
    else if (hasFiche) cta = `<a class="btn block" href="inscription-publique.html?slug=${encodeURIComponent(ev.fiche_slug)}">S’inscrire à l’événement</a>`;
    else if (e.lien_inscription && !inscrit) cta = `<a class="btn block" href="${attrUrl(e.lien_inscription)}" target="_blank" rel="noopener">S’inscrire ${ic('out', 's')}</a>`;
    else if (inscrit) cta = `<button class="btn out block" id="ev-quit">${ic('check', 's')} Je suis inscrit · Annuler</button>`;
    else if (!e.inscription_ouverte) cta = `<button class="btn block" disabled>Inscriptions fermées</button>`;
    else cta = `<button class="btn block" id="ev-join">Je m’inscris</button>`;
    /* Programme (journées + étapes) et inscription rapide (2026-10-14, demande explicite) —
       réservés à l'Événement flash (voir server/index.js ensureEvenementsFlashExtras), affichage
       en lecture seule ici : la saisie se fait côté organisateur (assets/m-mod-mesevenements.js). */
    let programme = null;
    try { programme = e.programme_json ? JSON.parse(e.programme_json) : null; } catch (_) { /* JSON invalide : pas d'affichage plutôt qu'une erreur */ }
    const programmeHtml = (Array.isArray(programme) && programme.length) ? `<div class="card"><div class="pad"><b>${ic('cal', 's')} Programme</b>${programme.map((jour, i) => `
        <div style="margin-top:10px;${i ? 'border-top:1px solid var(--border);padding-top:10px;' : ''}">
          <div style="font-weight:700;font-size:13px">Journée ${i + 1}${jour.date_debut ? ' — ' + esc(dateLong(jour.date_debut)) : ''}${jour.date_fin && jour.date_fin !== jour.date_debut ? ' au ' + esc(dateLong(jour.date_fin)) : ''}</div>
          ${(jour.etapes || []).length ? jour.etapes.map(et => `<div style="display:flex;justify-content:space-between;gap:10px;font-size:13px;margin-top:6px"><span>${esc(et.titre || '')}</span><span class="muted">${esc(et.heure_debut || '')}${et.heure_fin ? ' – ' + esc(et.heure_fin) : ''}</span></div>`).join('') : `<p class="small muted" style="margin:4px 0 0">Aucune étape renseignée.</p>`}
        </div>`).join('')}</div></div>` : '';
    const inField = (id, ph, type) => `<input class="in-rapide" id="${id}" ${type ? `type="${type}"` : ''} placeholder="${ph}" style="width:100%;box-sizing:border-box;padding:11px 14px;font-size:16px;border:1px solid var(--border);border-radius:12px;background:var(--card);color:var(--text);margin-top:8px">`;
    const inscriptionRapideHtml = e.inscription_rapide_active ? `<div class="card"><div class="pad">
        <b>${ic('check', 's')} Inscription rapide</b>
        <p class="small muted" style="margin:6px 0 10px">${S.me ? 'Confirmez votre venue — ajoutée automatiquement à votre agenda.' : 'Indiquez vos coordonnées pour confirmer votre venue.'}</p>
        ${S.me ? '' : inField('ir-nom', 'Nom') + inField('ir-prenom', 'Prénom') + inField('ir-email', 'E-mail', 'email') + inField('ir-tel', 'Téléphone (facultatif)', 'tel') + inField('ir-ville', 'Ville')}
        <button class="btn block" id="ev-insc-rapide" type="button" style="margin-top:10px">Je m’inscris</button>
        <p class="small muted" id="ev-insc-rapide-msg" style="margin-top:8px"></p>
      </div></div>` : '';
    const html = `${cov ? mediaBlock(cov, { alt: e.titre }) : ''}
      <div class="card" style="margin-top:12px"><div class="pad"><h2 style="margin:0 0 8px;font-size:21px;line-height:1.25">${esc(e.titre)}</h2>
        <div class="meta">${ic('cal', 's')}<span>${esc(dateLong(e.date_evt))}${e.date_fin && e.date_fin !== e.date_evt ? ' → ' + esc(dateLong(e.date_fin)) : ''}</span></div>
        ${e.heure_debut ? `<div class="meta">${ic('clock', 's')}<span>${esc(String(e.heure_debut).slice(0, 5))}${e.heure_fin ? ' – ' + esc(String(e.heure_fin).slice(0, 5)) : ''}</span></div>` : ''}
        <div class="meta">${ic('pin', 's')}<span>${esc([e.lieu, e.ville, e.pays].filter(Boolean).join(', ') || 'En ligne')}</span></div>
        <div class="tags"><span class="badge ${paid ? 'o' : 'g'}">${paid ? (ev.prix_min > 0 ? 'Dès ' + esc(ev.prix_min) + ' €' : 'Payant') : 'Gratuit'}</span>${e.type_evt ? `<span class="badge">${esc(e.type_evt)}</span>` : ''}${e.domaine ? `<span class="badge">${esc(e.domaine)}</span>` : ''}${evtInscritsBadge(e)}${evtMasqueChip(e)}</div>
        ${e.organisateur_nom || ev.organisateur_nom ? `<p class="small muted" style="margin:12px 0 0">Organisé par <b style="color:var(--text)" ${e.owner_user_id ? `data-prof="${esc(e.owner_user_id)}" role="link"` : ''}>${esc(ev.organisateur_nom || e.organisateur_nom)}</b></p>` : ''}</div></div>
      ${evtOrganisateurBandeau(e)}
      ${(e.visibilite || 'public') === 'public' ? `<div class="card"><div class="pad" style="text-align:center"><b>${ic('ticket', 's')} QR code de l’événement</b><p class="small muted" style="margin:4px 0 0">Scannez-le pour ouvrir l’événement, ou montrez-le pour le partager.</p><div class="qr" id="ev-qr" role="img" aria-label="QR code de l’événement"></div><div class="row" style="gap:8px"><button type="button" class="btn out sm sp" id="ev-qr-big">${ic('search', 's')} Agrandir</button><button type="button" class="btn out sm sp" id="ev-qr-share">${ic('share', 's')} Partager le lien</button></div></div></div>` : ''}
      ${desc ? `<div class="card"><div class="pad rich" style="white-space:pre-line">${esc(desc)}</div></div>` : ''}
      ${programmeHtml}
      ${inscriptionRapideHtml}
      ${e.lien_plus_info ? `<a class="btn out block" style="margin-bottom:12px" href="${attrUrl(e.lien_plus_info)}" target="_blank" rel="noopener noreferrer">${ic('out', 's')} Plus d’informations</a>` : ''}
      ${e.lien_visio ? `<a class="btn out block" style="margin-bottom:12px" href="${attrUrl(e.lien_visio)}" target="_blank" rel="noopener">Rejoindre en visio ${ic('out', 's')}</a>` : ''}
      <button class="btn out block" id="ev-agenda" type="button" style="margin-bottom:12px">${ic('cal', 's')} Ajouter à mon agenda</button>`;
    setPane(e.titre, html, cta);
    /* Bloc « Sondage en cours » (2026-11-05) : sondages liés à cet événement par son organisateur ; facultatif, sans compte, jamais dans le parcours d'inscription. */
    if (window.MMods && window.MMods.sondagesEnCours) window.MMods.sondagesEnCours({ evenement: e.id, apres: $('#ev-agenda') });
    /* « Ajouter à mon agenda » (2026-10-13) : copie l'événement dans l'agenda personnel ; déjà ajouté → ouvre l'agenda. */
    const ag = $('#ev-agenda');
    if (ag) {
      const dedans = () => { ag.innerHTML = `${ic('check', 's')} Dans mon agenda`; ag.dataset.ok = '1'; };
      if (S.me) api('/api/agenda/evenements-ajoutes').then(x => { if ((x.ids || []).map(Number).includes(Number(id))) dedans(); }).catch(() => { });
      ag.onclick = async () => {
        if (ag.dataset.ok) { location.hash = '#/agenda'; return; }
        if (!(await needLogin('Connectez-vous pour ajouter cet événement à votre agenda.'))) return paneEvent(id);
        ag.disabled = true;
        try { const r2 = await api(`/api/evenements/${id}/ajouter-agenda`, { method: 'POST', body: {} }); dedans(); toast(r2.deja ? 'Déjà dans votre agenda' : 'Ajouté à votre agenda ✓'); }
        catch (er) { toast(er.message, true); }
        ag.disabled = false;
      };
    }
    /* Lien public (lisible sans compte) : seulement pour un événement public ; &via = qui partage (aperçu « X vous invite »). */
    if ((e.visibilite || 'public') === 'public') paneShare(location.origin + '/evenements.html?evt=' + encodeURIComponent(id) + (S.me ? '&via=' + S.me.id : '') + '&r=' + jetonPartage(), e.titre);
    /* QR code de l'événement (2026-10-11, demande explicite) : l'adresse publique, identique pour tous (sans jeton de partage) pour que le code reste valable. */
    const evUrl = location.origin + '/evenements.html?evt=' + encodeURIComponent(id);
    const dessinerQR = (el, taille) => { if (!el) return; if (!window.QRCode) { setTimeout(() => dessinerQR(el, taille), 300); return; } el.innerHTML = ''; new QRCode(el, { text: evUrl, width: taille, height: taille, colorDark: '#0D2B4E', colorLight: '#ffffff', correctLevel: QRCode.CorrectLevel.M }); };
    dessinerQR($('#ev-qr'), 190);
    const qrBig = $('#ev-qr-big'); if (qrBig) qrBig.onclick = () => {
      openSheet(`<h3 style="margin:0 0 6px;text-align:center">${esc(e.titre)}</h3><p class="small muted" style="text-align:center;margin:0">Scannez pour ouvrir l’événement</p><div class="qr" id="ev-qr-l" role="img" aria-label="QR code de l’événement" style="margin-top:12px"></div><button type="button" class="btn out block" id="ev-qr-copy">Copier le lien</button>`);
      dessinerQR($('#ev-qr-l'), 260);
      $('#ev-qr-copy').onclick = async () => { try { await navigator.clipboard.writeText(evUrl); toast('Lien copié ✓'); } catch (er) { toast(evUrl); } };
    };
    const qrShare = $('#ev-qr-share'); if (qrShare) qrShare.onclick = () => partagerEvt(evUrl + (S.me ? '&via=' + S.me.id : '') + '&r=' + jetonPartage(), e.titre, e.id);
    const j = $('#ev-join'); if (j) j.onclick = async () => {
      if (!(await needLogin('Connectez-vous pour vous inscrire à cet événement.'))) return paneEvent(id);
      j.disabled = true; j.textContent = 'Inscription…';
      try { await api(`/api/evenements/${id}/rejoindre`, { method: 'POST', body: { nb_personnes: 1 } }); S.myInsc.add(Number(id)); toast('Inscription confirmée ✓'); S.ev.loaded = false; paneEvent(id); }
      catch (er) { toast(er.message, true); j.disabled = false; j.textContent = 'Je m’inscris'; }
    };
    const q = $('#ev-quit'); if (q) q.onclick = async () => {
      if (!confirm('Annuler votre inscription à cet événement ?')) return;
      try { await api(`/api/evenements/${id}/quitter`, { method: 'DELETE' }); S.myInsc.delete(Number(id)); toast('Inscription annulée'); S.ev.loaded = false; paneEvent(id); }
      catch (er) { toast(er.message, true); }
    };
    /* Inscription rapide (2026-10-14) : un tap pour un compte connecté (coordonnées du profil,
       ajout automatique à l'agenda côté serveur) ; formulaire à 5 champs pour un invité, sans
       aucune prise en charge particulière au-delà du comptage pour l'organisateur. */
    const ir = $('#ev-insc-rapide');
    if (ir) ir.onclick = async () => {
      const msg = $('#ev-insc-rapide-msg');
      let payload;
      if (S.me) {
        payload = { nom: S.me.nom || '', prenom: S.me.prenom || '', email: S.me.email || '' };
      } else {
        const v = id2 => { const el = $('#' + id2); return el ? el.value.trim() : ''; };
        payload = { nom: v('ir-nom'), prenom: v('ir-prenom'), email: v('ir-email'), telephone: v('ir-tel'), ville: v('ir-ville') };
        if (!payload.nom || !payload.prenom) { if (msg) msg.textContent = 'Nom et prénom sont requis.'; return; }
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(payload.email)) { if (msg) msg.textContent = 'Adresse e-mail invalide.'; return; }
      }
      ir.disabled = true;
      try {
        const rr = await api(`/api/evenements/${id}/inscription-rapide`, { method: 'POST', body: payload });
        ir.innerHTML = `${ic('check', 's')} Inscription confirmée`;
        if (msg) msg.textContent = rr.deja ? 'Vous étiez déjà inscrit.' : (rr.ajoute_agenda ? 'Ajoutée à votre agenda ✓' : 'Merci, c’est noté !');
        toast('Inscription confirmée ✓');
      } catch (er) { if (msg) msg.textContent = er.message; ir.disabled = false; }
    };
  }

  /* ============================================================
     ANNUAIRE — initiatives, membres, collectivités (route /api/annuaire/recherche)
     ============================================================ */
  const ANN_TYPES = [['', 'Tous'], ['Initiative', 'Initiatives'], ['Utilisateurs', 'Utilisateurs'], ['Collectivité', 'Collectivités']];
  /* Mêmes types que le filtre « Type d'organisme » de l'annuaire du site. */
  const ANN_TYPE_OPTS = [['', 'Tous les types'], ['Utilisateurs', 'Utilisateurs'], ['Initiative', 'Initiatives (tous types)'], ['Association', 'Association'], ['Entreprise', 'Entreprise'], ['Institution', 'Institution'], ['Collectivité', 'Collectivité'], ['ONG', 'ONG'], ['Coopérative', 'Coopérative'], ['Média', 'Média'], ['Fondation', 'Fondation'], ['Startup', 'Startup'], ['Projet collectif', 'Projet collectif'], ['Mutuelle', 'Mutuelle'], ['Organisme de formation', 'Organisme de formation'], ['Établissement public', 'Établissement public'], ['Collectivité territoriale', 'Collectivité territoriale'], ['Organisation professionnelle', 'Organisation professionnelle'], ['Groupement d’entrepreneurs', 'Groupement d’entrepreneurs'], ['Particulier', 'Particulier'], ['Autre', 'Autre']];
  const normTxt = s => String(s == null ? '' : s).toLowerCase().trim().normalize('NFD').replace(/[̀-ͯ]/g, '');
  const annAll = r => [
    ...(r.initiatives || []).map(x => ({ k: 'i', rang: x._rang || 0, x })),
    ...(r.utilisateurs || []).map(x => ({ k: 'u', rang: x._rang || 0, x })),
    ...(r.organismes || []).map(x => ({ k: 'o', rang: x._rang || 0, x }))
  ].sort((a, b) => a.rang - b.rang);
  const domLabel = cle => { const d = (window.DOMAINES_ACTIVITE || []).find(z => z[0] === cle); return d ? d[2] : String(cle || '').replace(/_/g, ' '); };
  const annOrigines = x => [x.origine1, x.origine2, x.pays_origine, x.owner_origine1, x.owner_origine2, x.nationalite1, x.nationalite2, x.pays_origine_institution].filter(Boolean);
  /* Pays, ville, domaine et origine se filtrent ici (insensibles à la casse et aux accents) : le serveur compare à l'identique, « France » ≠ « france ». */
  function annMatch(it) {
    const x = it.x, A = S.ann;
    if (A.pays && normTxt(x.pays) !== normTxt(A.pays)) return false;
    if (A.ville && !normTxt(x.ville).includes(normTxt(A.ville))) return false;
    if (A.domaine && x.domaine_principal !== A.domaine) return false;
    if (A.origine && !annOrigines(x).some(v => normTxt(v).includes(normTxt(A.origine)))) return false;
    /* Fiches de structure (2026-10-09) : forme juridique, taille, organisme financier — propres aux initiatives. */
    const SI = window.STRUCTURES_INITIATIVE;
    if (A.forme && !(SI && SI.formeCorrespond(x.forme_juridique, A.forme))) return false;
    if (A.taille && x.taille_entreprise !== A.taille) return false;
    if (A.famille && x.finance_famille !== A.famille) return false;
    if (A.typeFin && x.finance_type !== A.typeFin) return false;
    return true;
  }
  const annNbFiltres = () => ['pays', 'ville', 'domaine', 'origine', 'forme', 'taille', 'famille', 'typeFin'].filter(k => S.ann[k]).length + (S.ann.type && !ANN_TYPES.some(t => t[0] === S.ann.type) ? 1 : 0);
  function annPills() {
    const A = S.ann, p = [];
    if (A.type && !ANN_TYPES.some(t => t[0] === A.type)) p.push(['type', 'Type : ' + ((ANN_TYPE_OPTS.find(o => o[0] === A.type) || [])[1] || A.type)]);
    if (A.pays) p.push(['pays', 'Pays : ' + A.pays]);
    if (A.ville) p.push(['ville', 'Ville : ' + A.ville]);
    if (A.domaine) p.push(['domaine', domLabel(A.domaine)]);
    if (A.origine) p.push(['origine', 'Origine : ' + A.origine]);
    if (A.forme) p.push(['forme', 'Forme : ' + A.forme]);
    if (A.taille) p.push(['taille', 'Taille : ' + A.taille]);
    if (A.famille) p.push(['famille', A.famille]);
    if (A.typeFin) p.push(['typeFin', A.typeFin]);
    return p.map(([k, l]) => `<button class="chip on" data-clear="${k}" aria-label="Retirer le filtre ${esc(l)}">${esc(l)} ✕</button>`).join('');
  }
  function viewAnnuaire() {
    const el = $('#t-annuaire');
    el.innerHTML = `<div class="search">${ic('search', 's')}<input id="aq" type="search" placeholder="Nom, métier, ville, mot-clé…" aria-label="Rechercher dans l’annuaire" value="${esc(S.ann.q)}"></div>
      <div class="chips">${ANN_TYPES.map(([k, l]) => `<button class="chip ${S.ann.type === k ? 'on' : ''}" data-t="${esc(k)}">${l}</button>`).join('')}</div>
      <div class="ann-bar"><button class="btn out sm" id="ann-fl">${ic('search', 's')} Filtres${annNbFiltres() ? ' (' + annNbFiltres() + ')' : ''}</button><div class="chips" id="ann-pills">${annPills()}</div></div>
      <div class="small muted" id="ann-count" style="margin:0 4px 10px"></div><div id="ann-list"></div><div id="ann-more"></div>${pubSlot('annuaire_sidebar')}`;
    $$('.chip[data-t]', el).forEach(c => c.onclick = () => { S.ann.type = c.dataset.t; S.ann.loaded = false; viewAnnuaire(); });
    $$('[data-clear]', el).forEach(c => c.onclick = () => { S.ann[c.dataset.clear] = ''; if (c.dataset.clear === 'type') S.ann.loaded = false; viewAnnuaire(); });
    $('#ann-fl').onclick = openAnnFilters;
    let t; $('#aq').oninput = e => { clearTimeout(t); t = setTimeout(() => { S.ann.q = e.target.value.trim(); S.ann.loaded = false; loadAnnuaire(); }, 350); };
    if (!S.ann.loaded) loadAnnuaire(); else paintAnnuaire();
  }
  async function annFetch(q, type) {
    const key = q + '|' + type; S.ann.cache = S.ann.cache || {};
    if (S.ann.cache[key]) return S.ann.cache[key];
    const p = new URLSearchParams({ q }); if (type) p.set('type', type);
    const r = await api('/api/annuaire/recherche?' + p); S.ann.cache[key] = annAll(r); return S.ann.cache[key];
  }
  /* Options des filtres (pays, domaines, origines, villes) tirées de l'annuaire complet, chargé une seule fois. */
  async function annOptions() {
    if (S.ann.opts) return S.ann.opts;
    const all = await annFetch('', ''); const uniq = (arr, f) => { const m = new Map(); arr.forEach(v => { const k = normTxt(v); if (k && !m.has(k)) m.set(k, f ? f(v) : v); }); return [...m.values()].sort((a, b) => String(a).localeCompare(String(b), 'fr')); };
    const cap = s => { s = String(s).trim(); return s.charAt(0).toUpperCase() + s.slice(1); };
    S.ann.opts = {
      pays: uniq(all.map(i => i.x.pays), cap), villes: uniq(all.map(i => i.x.ville), cap),
      origines: uniq(all.flatMap(i => annOrigines(i.x)), cap),
      domaines: [...new Set(all.map(i => i.x.domaine_principal).filter(Boolean))].map(k => [k, domLabel(k)]).sort((a, b) => a[1].localeCompare(b[1], 'fr'))
    };
    return S.ann.opts;
  }
  async function loadAnnuaire() {
    const l = $('#ann-list'); if (!l) return; l.innerHTML = '<div class="sk skc" style="height:96px"></div><div class="sk skc" style="height:96px"></div><div class="sk skc" style="height:96px"></div>';
    try { S.ann.items = await annFetch(S.ann.q, S.ann.type); S.ann.loaded = true; paintAnnuaire(); }
    catch (e) { l.innerHTML = `<div class="empty"><b>Annuaire indisponible</b>${esc(e.message)}<br><br><button class="btn sm" id="retry">Réessayer</button></div>`; $('#retry').onclick = loadAnnuaire; }
  }
  async function openAnnFilters() {
    const close = openSheet('<div class="sk" style="height:120px"></div>'); const sh = $('#sheet');
    let o; try { o = await annOptions(); } catch (e) { close(); toast(e.message, true); return; }
    const A = S.ann, sel = (id, lab, opts, val) => `<label class="fl" for="${id}">${lab}</label><select class="fi" id="${id}">${opts.map(([v, t]) => `<option value="${esc(v)}" ${(v === '' ? !val : normTxt(v) === normTxt(val)) ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select>`;
    const SI = window.STRUCTURES_INITIATIVE || { FORMES: [], TAILLES: [], FIN: {}, estEntreprise: () => false, estDomaineFinance: () => false };
    sh.querySelector('.sb').innerHTML = `<h2 style="margin:2px 0 4px;font-size:19px">Filtres de l’annuaire</h2>
      <form id="ann-ff" novalidate>
        ${sel('ff-type', 'Type d’initiative / d’organisme', ANN_TYPE_OPTS, A.type)}
        ${sel('ff-pays', 'Pays de résidence', [['', 'Tous les pays'], ...o.pays.map(p => [p, p])], A.pays)}
        <label class="fl" for="ff-ville">Ville</label><input class="fi" id="ff-ville" list="ff-villes" placeholder="Ex : Paris, Abidjan…" value="${esc(A.ville)}" autocomplete="off"><datalist id="ff-villes">${o.villes.slice(0, 400).map(v => `<option value="${esc(v)}">`).join('')}</datalist>
        ${sel('ff-dom', 'Domaine d’activité', [['', 'Tous les domaines'], ...o.domaines], A.domaine)}
        <div id="ff-grp-ent" style="display:none">${sel('ff-forme', 'Forme juridique', [['', 'Toutes les formes'], ...SI.FORMES.map(f => [f[0], f[0]])], A.forme)}${sel('ff-taille', 'Taille de l’entreprise', [['', 'Toutes les tailles'], ...SI.TAILLES.map(t => [t[0], t[0]])], A.taille)}</div>
        <div id="ff-grp-fin" style="display:none">${sel('ff-fam', 'Famille d’organisme financier', [['', 'Toutes les familles'], ...Object.keys(SI.FIN).map(f => [f, f])], A.famille)}${sel('ff-tfin', 'Type d’organisme financier', [['', 'Tous les types'], ...((A.famille && SI.FIN[A.famille]) || []).map(t => [t, t])], A.typeFin)}</div>
        ${sel('ff-orig', 'Pays d’origine', [['', 'Tous les pays d’origine'], ...o.origines.map(p => [p, p])], A.origine)}
        <div class="row" style="gap:10px;margin-top:16px"><button type="button" class="btn out sp" id="ff-reset">Réinitialiser</button><button type="submit" class="btn sp">Appliquer</button></div>
      </form>`;
    /* Les champs spécialisés n'apparaissent que lorsqu'ils ont un sens (type Entreprise/Startup ; domaine financier). */
    const majGroupes = () => { $('#ff-grp-ent').style.display = SI.estEntreprise($('#ff-type').value) ? '' : 'none'; $('#ff-grp-fin').style.display = SI.estDomaineFinance($('#ff-dom').value) ? '' : 'none'; };
    $('#ff-type').onchange = majGroupes; $('#ff-dom').onchange = majGroupes;
    $('#ff-fam').onchange = () => { $('#ff-tfin').innerHTML = '<option value="">Tous les types</option>' + (SI.FIN[$('#ff-fam').value] || []).map(t => `<option value="${esc(t)}">${esc(t)}</option>`).join(''); };
    majGroupes();
    $('#ff-reset').onclick = () => { ['pays', 'ville', 'domaine', 'origine', 'forme', 'taille', 'famille', 'typeFin'].forEach(k => { A[k] = ''; }); const had = A.type && !ANN_TYPES.some(t => t[0] === A.type); if (had) { A.type = ''; A.loaded = false; } close(); viewAnnuaire(); };
    $('#ann-ff').onsubmit = ev => {
      ev.preventDefault(); const nt = $('#ff-type').value; if (nt !== A.type) { A.type = nt; A.loaded = false; }
      A.pays = $('#ff-pays').value; A.ville = $('#ff-ville').value.trim(); A.domaine = $('#ff-dom').value; A.origine = $('#ff-orig').value;
      const ent = SI.estEntreprise(nt), fin = SI.estDomaineFinance(A.domaine);
      A.forme = ent ? $('#ff-forme').value : ''; A.taille = ent ? $('#ff-taille').value : '';
      A.famille = fin ? $('#ff-fam').value : ''; A.typeFin = fin && A.famille ? $('#ff-tfin').value : '';
      close(); viewAnnuaire();
    };
  }
  const descPlain = v => strip(v).replace(/\n{3,}/g, '\n\n');
  /* Origines affichées sur la cartouche : sans les nationalités, sans doublon (insensible à la casse et aux accents). */
  const annOriginesAff = x => { const vu = new Set(), out = []; [x.origine1, x.origine2, x.owner_origine1, x.owner_origine2, x.pays_origine, x.pays_origine_institution].forEach(v => { const k = normTxt(v); if (k && !vu.has(k)) { vu.add(k); out.push(String(v).trim()); } }); return out; };
  const STATUT_PRO = { en_poste: 'En poste', en_recherche: 'En recherche', disponible: 'Disponible pour opportunités', autre: 'Autre statut', etudiant: 'Étudiant·e', salarie: 'Salarié·e', entrepreneur: 'Entrepreneur·e', liberal: 'Profession libérale', fonctionnaire: 'Fonctionnaire', retraite: 'Retraité·e', sans_emploi: 'Sans emploi' };
  function annCard(it) {
    const x = it.x; let nm, desc, badge, href, photo, uid, loc, kind, fid, key = it.k + x.id;
    loc = [x.ville, x.pays].filter(Boolean).join(', ');
    if (it.k === 'i') {
      nm = x.nom; badge = x.type || 'Initiative'; photo = x.logo_url; uid = x.owner_user_id; kind = 'initiative'; fid = x.id;
      desc = descPlain(x.description || x.mission || x.slogan || ''); href = '#/profil/i/' + encodeURIComponent(x.slug || x.id);
    } else if (it.k === 'u') {
      nm = [x.prenom, x.nom].filter(Boolean).join(' ') || x.nom; badge = 'Utilisateur'; photo = x.photo_url; uid = x.id; kind = 'user'; fid = x.id;
      desc = descPlain(x.bio || x.titre_pro || ''); href = '#/profil/' + encodeURIComponent(x.id);
    } else {
      nm = x.nom_institution || x.nom; badge = x.role === 'administrateur' ? 'Diaspo’Actif' : (x.role === 'collectivite' ? 'Collectivité' : 'Institution'); photo = x.photo_url; uid = x.id;
      kind = x.role === 'collectivite' ? 'collectivite' : 'user'; fid = x.id; desc = descPlain(x.bio || ''); href = '#/profil/' + encodeURIComponent(x.id);
    }
    S.annNames = S.annNames || {}; if (uid) S.annNames[uid] = nm;
    /* Partage (2026-10-07) : adresse PUBLIQUE du profil, lisible sans compte (même adresse que le bouton « Partager » du site : le profil du compte, ou la fiche de l'initiative sans propriétaire). */
    S.annShare = S.annShare || {};
    S.annShare[key] = { nm, path: '/partage-compte.html?t=' + (it.k === 'i' ? 'i&id=' + encodeURIComponent(x.slug || x.id) : 'u&id=' + encodeURIComponent(x.id)) };
    const dom = it.k === 'i' && x.domaine ? `<span class="badge">${esc(x.domaine)}</span>` : (it.k === 'u' && x.domaine_principal ? `<span class="badge g">${esc(domLabel(x.domaine_principal))}</span>` : '');
    /* Statut professionnel d’un compte utilisateur (même liste que la cartouche du site) ; plusieurs valeurs possibles, séparées par une virgule à l’inscription. */
    const statutPro = it.k === 'u' ? String(x.situation_pro || '').split(/[,;]/).map(v => STATUT_PRO[v.trim()]).filter(Boolean).map(l => `<span class="badge o">${esc(l)}</span>`).join('') : '';
    const note = x.avis_total ? `<span class="badge o">★ ${esc(Number(x.avis_moyenne || 0).toFixed(1))} (${x.avis_total})</span>` : '';
    const open = !!(S.ann.open && S.ann.open[key]);
    const peutAdherer = it.k === 'i' && ['Association', 'ONG'].includes(x.type) && x.adhesions_ouvertes !== false && x.adhesions_ouvertes !== 0 && !(S.me && uid && Number(S.me.id) === Number(uid));
    return `<article class="card ann" data-key="${esc(key)}"><a class="ann-top" href="${href}"><div class="av big" style="border-radius:${it.k === 'u' ? '50%' : '16px'}">${photo ? `<img src="${attrUrl(photo)}" alt="" loading="lazy" onerror="this.remove()">` : esc(initials(nm))}</div>
      <div class="sp"><div class="nm" style="font-weight:700;font-size:16px;line-height:1.2">${esc(nm)}</div>
      <div class="tags" style="margin:4px 0 0"><span class="badge ${it.k === 'u' ? '' : 'g'}">${esc(badge)}</span>${dom}${statutPro}${note}</div></div></a>
      <div class="ann-info"><div><span>Origine</span><b>${esc(annOriginesAff(x).join(' · ') || '—')}</b></div><div><span>Pays de résidence</span><b>${esc(x.pays || '—')}</b></div><div><span>Ville de résidence</span><b>${esc(x.ville || '—')}</b></div></div>
      ${desc ? `<div class="ann-desc${open ? ' open' : ''}" data-desc>${esc(desc)}</div>` : ''}
      ${desc ? `<div class="ann-links"><button type="button" class="lnk" data-more hidden aria-expanded="${open}">${open ? 'Voir moins ▴' : 'Voir plus ▾'}</button></div>` : ''}
      ${it.k === 'i' && Number(x.vitrine_active) === 1 ? `<div class="ann-act2"><a class="btn sm block" href="#/boutique/${encodeURIComponent(x.id)}">${ic('shop', 's')} Voir la boutique</a></div>` : ''}
      <div class="ann-act2"><a class="btn sm out" href="${href}">${ic('user', 's')} Profil public</a><button type="button" class="btn sm out" data-share-ann="${esc(key)}" aria-label="Partager ce profil">${ic('share', 's')} Partager</button>${peutAdherer ? `<button type="button" class="btn sm navy" data-adh="${x.id}" data-nom="${esc(nm)}">${ic('people', 's')} Adhérer</button>` : ''}</div>
      ${peutAffilier(it, x, uid) ? `<div class="ann-act2" data-aff-zone="${it.k === 'i' ? 'i' : 'u'}:${it.k === 'i' ? x.id : x.id}" data-nom="${esc(nm)}"></div>` : ''}
      ${peutAffilierResponsable(it, x, uid) ? `<div class="ann-act2" data-aff-zone="u:${esc(uid)}" data-aff-resp="1" data-nom="${esc([x.prenom_responsable, x.nom_responsable].filter(Boolean).join(' ') || ('le responsable de ' + nm))}"></div>` : ''}
      <div class="ann-act3">${uid ? `<button type="button" class="btn sm" data-sup="${uid}" hidden>${ic('heart', 's')} Soutenir</button><button type="button" class="btn sm out" data-write="${uid}">${ic('chat', 's')} Contacter</button>` : ''}<button type="button" class="btn sm out" data-follow="${fid}" data-kind="${kind}" data-on="0">${ic('bell', 's')} S’abonner</button></div></article>`;
  }
  /* « Liaison » = bouton Affiliation des cartouches du site : un compte demande à rejoindre une initiative, ou une initiative invite un membre. */
  function peutAffilier(it, x, uid) {
    if (!S.me) return false;
    if (it.k === 'i') return !(uid && Number(S.me.id) === Number(uid));
    if (it.k === 'u') return S.me.role === 'initiative' && Number(S.me.id) !== Number(x.id);
    return false;
  }
  /* Cartouche « Initiative » vue par un compte Initiative (2026-11-05, demande explicite) : même bouton qu'une carte « Utilisateur », appliqué au RESPONSABLE de l'initiative affichée. Le bouton « Affiliation » voisin, lui, demande à rejoindre cette initiative. */
  function peutAffilierResponsable(it, x, uid) {
    return !!(S.me && it.k === 'i' && uid && S.me.role === 'initiative' && Number(S.me.id) !== Number(uid));
  }
  const affEtat = (txt, cls) => `<span class="btn sm out aff-etat ${cls || ''}" style="flex:1;cursor:default">${txt}</span>`;
  const affBtn = (kind, id, nom, libelle) => `<button type="button" class="btn sm out" data-aff-go="${kind}:${esc(id)}" data-nom="${esc(nom)}" style="flex:1">${ic('people', 's')} ${libelle || 'Affiliation'}</button>`;
  const affStatutHtml = (st, bouton) => {
    if (!st) return bouton;
    if (st.statut === 'accepte') return affEtat('✅ Affilié', 'sub');
    if (st.statut === 'refuse') return affEtat('❌ Affiliation refusée');
    return affEtat(st.origine === 'demande' ? '⏳ Demande en attente' : '⏳ Invitation envoyée');
  };
  async function hydraterAffiliationsM(racine) {
    const zones = [...(racine || document).querySelectorAll('[data-aff-zone]:not([data-aff-pret])')];
    if (!zones.length || !S.me) return;
    zones.forEach(z => z.setAttribute('data-aff-pret', '1'));
    const parType = k => zones.filter(z => z.dataset.affZone.startsWith(k + ':'));
    const ids = k => [...new Set(parType(k).map(z => z.dataset.affZone.split(':')[1]))];
    const iZ = parType('i'), uZ = parType('u');
    if (iZ.length) {
      let st = {}; try { st = (await api('/api/affiliation-statut-initiatives-lot?initiative_ids=' + ids('i').slice(0, 100).join(','))).statuts || {}; } catch (e) { /* le clic vérifiera */ }
      iZ.forEach(z => { const id = z.dataset.affZone.split(':')[1]; z.innerHTML = affStatutHtml(st[id], affBtn('i', id, z.dataset.nom)); });
    }
    if (uZ.length) {
      let st = {}; try { st = (await api('/api/affiliation-statut-lot?user_ids=' + ids('u').slice(0, 100).join(','))).statuts || {}; } catch (e) { /* le clic vérifiera */ }
      uZ.forEach(z => {
        const id = z.dataset.affZone.split(':')[1], s1 = st[id] || {}, ms = s1.mon_statut && s1.mon_statut.statut !== 'accepte' ? s1.mon_statut : null;
        const resp = z.dataset.affResp === '1';   // responsable d'une initiative : ni puces, et « Affilié » reste visible (pas de puce pour le dire)
        const aff = resp ? '' : (s1.affiliations || []).map(a => `<span class="badge o" style="align-self:center" title="${esc(a.fonction || '')}">🏅 ${esc(a.nom)}</span>`).join('');
        const msr = resp ? (s1.mon_statut || null) : ms;
        z.style.flexWrap = 'wrap'; z.innerHTML = aff + affStatutHtml(msr, affBtn('u', id, z.dataset.nom, resp ? 'Affilier ce compte' : ''));
      });
    }
  }
  /* Profil public incomplet : le serveur refuse l'affiliation et liste ce qui manque (même règle que sur le site). */
  function affProfilIncomplet(er) {
    const m = er && er.data && Array.isArray(er.data.manquants) ? er.data.manquants : null;
    if (!m || !m.length) { toast((er && er.message) || 'Action impossible.', true); return; }
    openSheet(`<h2 style="margin:2px 0 6px;font-size:19px">Complétez votre profil public</h2><p style="margin:0 0 10px">Pour vous affilier, votre profil public doit être mieux rempli. Il manque :</p><div class="lst">${m.map(x => `<a class="li" href="profil.html?id=${encodeURIComponent(S.me.id)}&completer=champ&champ=${encodeURIComponent(x.cle)}&label=${encodeURIComponent(x.label || '')}"><span class="sp"><span class="t">${esc(x.label || x.cle)}</span></span><span class="ch">${ic('chev', 's')}</span></a>`).join('')}</div>`);
  }
  const POSTES = ['Président', 'Vice-président', 'Directeur', 'Responsable communication', 'Responsable financier', 'Coordinateur', 'Chef de projet', 'Consultant', 'Développeur', 'Membre', 'Bénévole', 'Partenaire', 'Ambassadeur'];
  async function affilier(kind, id, nom, btn) {
    if (!(await needLogin('Connectez-vous pour demander une affiliation.'))) return;
    if (kind === 'i') {
      if (btn) btn.disabled = true;
      try { await api(`/api/initiatives/${encodeURIComponent(id)}/demande-affiliation`, { method: 'POST' }); toast('Demande d’affiliation envoyée ✓'); if (btn && btn.parentNode) btn.parentNode.innerHTML = affEtat('⏳ Demande en attente'); }
      catch (er) { if (btn) btn.disabled = false; if (er.status === 403 && er.data && er.data.manquants) affProfilIncomplet(er); else toast(er.message, true); }
      return;
    }
    const close = openSheet(`<h2 style="margin:2px 0 4px;font-size:19px">Affilier ${esc(nom)}</h2><p class="small muted" style="margin:0 0 8px">Invitez ce compte à rejoindre officiellement votre initiative en tant que membre affilié.</p>
      <label class="fl" for="af-poste">Poste / fonction (facultatif)</label><select class="fi" id="af-poste"><option value="">— Choisir —</option>${POSTES.map(p => `<option>${esc(p)}</option>`).join('')}<option value="__autre">Autre (préciser)…</option></select>
      <input class="fi" id="af-autre" placeholder="Préciser le poste…" style="display:none;margin-top:8px">
      <label class="fl" for="af-msg">Message (facultatif)</label><textarea class="fi" id="af-msg" rows="3"></textarea>
      <button type="button" class="btn block" id="af-go" style="margin-top:14px">Envoyer l’invitation</button>`);
    $('#af-poste').onchange = () => { $('#af-autre').style.display = $('#af-poste').value === '__autre' ? '' : 'none'; };
    $('#af-go').onclick = async () => {
      const go = $('#af-go'); go.disabled = true; go.textContent = 'Envoi…';
      const ps = $('#af-poste').value, fonction = ps === '__autre' ? $('#af-autre').value.trim() : ps, message = $('#af-msg').value.trim();
      try { await api(`/api/annuaire/inviter-affiliation/${encodeURIComponent(id)}`, { method: 'POST', body: { fonction: fonction || null, message: message || null } }); close(); toast('Invitation envoyée ✓'); if (btn && btn.parentNode) btn.parentNode.innerHTML = affEtat('⏳ Invitation envoyée'); }
      catch (er) { go.disabled = false; go.textContent = 'Envoyer l’invitation'; if (er.status === 403 && er.data && er.data.manquants) { close(); affProfilIncomplet(er); } else toast(er.message, true); }
    };
  }
  /* Collectivités « bientôt intégrées » (2026-11-04, demande explicite) : même message et même style que la maintenance des boutiques, à la place d'une liste trompeuse. */
  function annCollectivitesBientot(l) {
    const dis = "font-family:'Bodoni Moda',Didot,Georgia,serif;font-weight:500";
    const bouton = (t, txt) => `<button type="button" data-coll-t="${t}" style="padding:11px 18px;margin:4px;border-radius:999px;border:1px solid rgba(227,192,110,.5);background:rgba(255,255,255,.04);color:#F3DC9B;font-weight:700;font-size:14px;cursor:pointer">${txt}</button>`;
    l.innerHTML = `<div style="text-align:center;padding:36px 16px 44px;border-radius:16px;background:radial-gradient(ellipse 80% 50% at 50% 30%,rgba(63,123,255,.16),transparent 70%),linear-gradient(180deg,#0B1226,#060A14)">
      <div style="width:76px;height:76px;margin:0 auto 22px;border-radius:50%;display:grid;place-items:center;border:1px solid rgba(227,192,110,.28);background:radial-gradient(circle at 50% 35%,rgba(227,192,110,.18),rgba(227,192,110,.03) 70%)" aria-hidden="true"><svg viewBox="0 0 24 24" width="36" height="36" fill="none" stroke="#E3C06E" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M3 21h18M5 21V10m14 11V10M9 21V10m6 11V10M2 10l10-6 10 6z"/></svg></div>
      <div style="margin:0 0 14px;font-size:11.5px;font-weight:700;letter-spacing:.24em;text-transform:uppercase;color:#E3C06E">Collectivités Diaspo&#39;Actif</div>
      <h1 style="margin:0;${dis};font-size:29px;line-height:1.14;color:#F4F6FC">Les collectivités seront bientôt <em style="font-style:italic;color:#E3C06E">intégrées</em></h1>
      <div style="width:100px;height:1px;margin:26px auto;background:linear-gradient(90deg,transparent,#E3C06E,transparent)"></div>
      <div style="${dis};font-size:23px;color:#E3C06E;margin:0 0 6px">Merci de votre patience !</div>
      <p style="margin:0;font-size:15px;line-height:1.6;color:#A9B4CC">Pour le moment, nous recensons les <b style="color:#E8ECF6">initiatives</b> et les <b style="color:#E8ECF6">utilisateurs</b>.</p>
      <p style="margin:26px 0 0;padding:16px;border:1px solid rgba(227,192,110,.28);border-radius:14px;background:rgba(255,255,255,.04);font-size:15px;line-height:1.6;color:#E8ECF6">Merci aux initiatives et aux membres qui rejoignent Diaspo&#39;Actif : grâce à vous, l&#39;annuaire de <b style="color:#E3C06E">l&#39;Afrique et de la diaspora</b> grandit chaque jour.</p>
      <div style="margin-top:24px">${bouton('Initiative', '🌱 Voir les initiatives')}${bouton('Utilisateurs', '👥 Voir les utilisateurs')}</div>
    </div>`;
    $$('[data-coll-t]', l).forEach(b => b.onclick = () => { S.ann.type = b.dataset.collT; S.ann.loaded = false; viewAnnuaire(); });
  }
  function paintAnnuaire() {
    const l = $('#ann-list'); if (!l) return;
    if (/^Collectivité/.test(S.ann.type || '')) { $('#ann-count').textContent = ''; $('#ann-more').innerHTML = ''; annCollectivitesBientot(l); return; }
    const a = S.ann.items.filter(annMatch);
    $('#ann-count').textContent = a.length ? `${a.length} résultat${a.length > 1 ? 's' : ''}` : '';
    if (!a.length) { l.innerHTML = `<div class="empty"><div class="ei">${ic('dir', 'l')}</div><b>Aucun résultat</b>Essayez un autre mot-clé ou retirez un filtre.</div>`; $('#ann-more').innerHTML = ''; return; }
    /* Pagination (2026-11-05, demande explicite) : 10 comptes par page ; retour à la page 1 dès que la recherche ou un filtre change ; les publicités passent SOUS la liste. */
    const A = S.ann, PAR = 10, pages = Math.ceil(a.length / PAR);
    const sig = [A.type, A.q, A.pays, A.ville, A.domaine, A.origine, A.forme, A.taille, A.famille, A.typeFin].join('|');
    if (sig !== A.sig) { A.sig = sig; A.page = 1; }
    if (A.page > pages) A.page = pages;
    l.innerHTML = a.slice((A.page - 1) * PAR, A.page * PAR).map(annCard).join('');
    if (pages > 1) {
      const nums = new Set([1, pages, A.page - 1, A.page, A.page + 1]);
      if (A.page <= 3) for (let i = 2; i <= Math.min(5, pages); i++) nums.add(i);
      if (A.page >= pages - 2) for (let i = Math.max(1, pages - 4); i < pages; i++) nums.add(i);
      const liste = [...nums].filter(n => n >= 1 && n <= pages).sort((x, y) => x - y);
      let h = `<button type="button" class="chip" style="min-width:36px;padding:0 6px;justify-content:center" data-pg="${A.page - 1}" ${A.page === 1 ? 'disabled' : ''} aria-label="Page précédente">‹</button>`, prec = 0;
      liste.forEach(n => { if (prec && n - prec > 1) h += '<span class="muted" aria-hidden="true">…</span>'; h += `<button type="button" class="chip ${n === A.page ? 'on' : ''}" style="min-width:36px;padding:0 6px;justify-content:center" data-pg="${n}" ${n === A.page ? 'aria-current="page"' : ''} aria-label="Page ${n}">${n}</button>`; prec = n; });
      h += `<button type="button" class="chip" style="min-width:36px;padding:0 6px;justify-content:center" data-pg="${A.page + 1}" ${A.page === pages ? 'disabled' : ''} aria-label="Page suivante">›</button>`;
      $('#ann-more').innerHTML = `<div class="chips" style="justify-content:center;flex-wrap:wrap;align-items:center;gap:5px;margin:14px 0 6px">${h}</div><div class="small muted" style="text-align:center;margin-bottom:12px">Page ${A.page} sur ${pages}</div>`;
      $$('[data-pg]', $('#ann-more')).forEach(b => b.onclick = () => { if (b.disabled) return; A.page = Number(b.dataset.pg); paintAnnuaire(); const c = $('#ann-count'); if (c) c.scrollIntoView({ block: 'start' }); });
    } else $('#ann-more').innerHTML = '';
    /* « Voir plus » n'apparaît que si la description dépasse 3 lignes. */
    $$('[data-desc]', l).forEach(d => { const b = d.parentNode.querySelector('[data-more]'); if (b && (d.classList.contains('open') || d.scrollHeight > d.clientHeight + 2)) b.hidden = false; });
    hydraterAdhesionsM(l); hydraterAffiliationsM(l); hydraterSoutienM(l); hydraterContactsM(l);
  }
  /* « Prise de contact en cours » (2026-11-09, demande explicite) : même repère que sur les cartouches du site. Quand le membre a déjà envoyé une
     demande « Établir contact » restée sans réponse, la cartouche porte une pastille dorée et « Contacter » devient « Demande en attente »
     (inutile de recliquer : le serveur refuserait une seconde demande). La décision vient du serveur (GET /api/relation-statut-lot, tranches de 100). */
  function marquerContactEnCoursM(btn) {
    const carte = btn && btn.closest ? btn.closest('.card.ann') : null; if (!carte) return;
    const tags = carte.querySelector('.ann-top .tags');
    if (tags && !tags.querySelector('.badge.contact')) tags.insertAdjacentHTML('beforeend', '<span class="badge contact" title="Votre demande de contact attend sa réponse">⏳ Prise de contact en cours</span>');
    btn.disabled = true; btn.innerHTML = `${ic('clock', 's')} Demande en attente`;
  }
  async function hydraterContactsM(racine) {
    if (!S.me) return;
    const bs = [...(racine || document).querySelectorAll('.card.ann [data-write]:not([data-contact-verifie])')];
    if (!bs.length) return;
    bs.forEach(b => b.setAttribute('data-contact-verifie', '1'));
    const ids = [...new Set(bs.map(b => b.dataset.write).filter(id => Number(id) !== Number(S.me.id)))];
    const statuts = {};
    for (let i = 0; i < ids.length; i += 100) {
      try { Object.assign(statuts, (await api('/api/relation-statut-lot?user_ids=' + ids.slice(i, i + 100).join(','))).statuts || {}); }
      catch (e) { if (i === 0) return; /* le clic vérifiera */ }
    }
    bs.forEach(b => { const st = statuts[b.dataset.write]; if (st && st.action === 'en_attente' && b.isConnected) marquerContactEnCoursM(b); });
  }
  /* « Soutenir » (2026-10-13, demande explicite) : réservé aux associations et aux ONG ; une entreprise ne l'a que si elle a créé une cagnotte
     ouverte. Même règle que le site : c'est le serveur qui décide (GET /api/soutenir-lot, une requête pour toute la page) ; le bouton reste
     masqué tant qu'il ne confirme pas — jamais de faux bouton si le service est indisponible. */
  async function hydraterSoutienM(racine) {
    const bs = [...(racine || document).querySelectorAll('[data-sup]:not([data-sup-verifie])')];
    if (!bs.length) return;
    bs.forEach(b => b.setAttribute('data-sup-verifie', '1'));
    const ids = [...new Set(bs.map(b => b.dataset.sup))];
    for (let i = 0; i < ids.length; i += 100) {
      const lot = ids.slice(i, i + 100);
      try {
        const ok = (await api('/api/soutenir-lot?owner_user_ids=' + lot.join(','))).soutiens || {};
        bs.filter(b => lot.includes(b.dataset.sup) && ok[b.dataset.sup]).forEach(b => { b.hidden = false; });
      } catch (e) { /* indisponible : le bouton reste masqué */ }
    }
  }
  /* Adhérer : comme le site — formules de cotisation configurées => choix de la formule puis page d'adhésion (paiement) ; sinon simple demande à la structure. */
  const PERIODE = { cotisation_mensuelle: 'par mois', cotisation_trimestrielle: 'par trimestre', cotisation_semestrielle: 'par semestre', cotisation_annuelle: 'par an' };
  /* Prix affiché d'une formule : montant fixe, libre ou minimum (champs réels de la formule d'adhésion). */
  function prixFormule(f) {
    const per = PERIODE[f.type_contribution] ? ' ' + PERIODE[f.type_contribution] : '', dev = f.devise || 'EUR';
    if (f.montant_type === 'libre') return 'Montant libre';
    if (f.montant_type === 'minimum' || f.montant_type === 'min') return f.montant_min > 0 ? 'Dès ' + money(f.montant_min, dev) + per : 'Montant libre';
    return Number(f.montant_fixe) > 0 ? money(f.montant_fixe, dev) + per : 'Gratuit';
  }
  function feuilleFormules(id, nom, liste) {
    const close = openSheet(`<h2 style="margin:2px 0 4px;font-size:19px">Adhérer à ${esc(nom)}</h2><p class="muted small" style="margin:0 0 12px">Choisissez votre formule. Le paiement et la carte de membre se font sur la page d’adhésion sécurisée.</p>
      ${liste.map(f => `<div class="card" style="margin-bottom:10px"><div class="pad"><div class="row"><b class="sp" style="font-size:16px">${esc(f.nom || 'Adhésion')}</b><span class="badge o">${esc(prixFormule(f))}</span></div>${f.description ? `<p class="small muted" style="margin:6px 0 10px">${esc(strip(f.description))}</p>` : ''}<a class="btn block sm" href="adhesions.html?initiative=${encodeURIComponent(id)}&formule=${encodeURIComponent(f.id)}">Continuer l’adhésion</a></div></div>`).join('')}
      <button type="button" class="btn out block" id="adh-x" style="margin-top:4px">Plus tard</button>`);
    $('#adh-x').onclick = close;
  }
  /* « Adhérer » = l'adhésion OFFICIELLE de la structure, et rien d'autre (2026-10-08, demande explicite) ;
     sans adhésion officielle, le bouton reste affiché « Adhésion bientôt disponible », sans action. */
  function adhesionBientot(btn) {
    if (!btn) return;
    btn.textContent = 'Adhésion bientôt disponible'; btn.disabled = true; btn.classList.add('adh-bientot');
    btn.style.background = '#e5e7eb'; btn.style.color = '#6b7280'; btn.style.borderColor = '#d1d5db'; btn.style.cursor = 'not-allowed';
    btn.title = 'Cette structure n’a pas encore ouvert son adhésion en ligne.';
  }
  async function hydraterAdhesionsM(racine) {
    const bs = [...(racine || document).querySelectorAll('[data-adh]:not([data-adh-verifie])')];
    if (!bs.length) return;
    bs.forEach(b => b.setAttribute('data-adh-verifie', '1'));
    const ids = [...new Set(bs.map(b => b.dataset.adh))];
    for (let i = 0; i < ids.length; i += 100) {
      const lot = ids.slice(i, i + 100);
      try {
        const r = await api('/api/adhesions-officielles?initiative_ids=' + lot.join(','));
        const off = r.officielles || {};
        bs.filter(b => lot.includes(b.dataset.adh) && off[b.dataset.adh] == null).forEach(adhesionBientot);
      } catch (e) { /* indisponible : le clic revérifiera */ }
    }
  }
  async function adherer(id, nom, btn) {
    /* Pas de connexion exigée (2026-10-09, demande explicite) : avec ou sans compte, la personne arrive sur la page d'adhésion (nom, prénom, e-mail). */
    if (btn) btn.disabled = true;
    try {
      let formules = []; try { formules = (await api(`/api/initiatives/${encodeURIComponent(id)}/adhesion-formules`)).formules || []; } catch (e) { /* formules inaccessibles : « bientôt disponible » */ }
      const off = formules.find(f => f.est_officielle);
      if (!off) { adhesionBientot(btn); toast('Cette structure n’a pas encore ouvert son adhésion — bientôt disponible.'); return; }
      if (btn) btn.disabled = false;
      return feuilleFormules(id, nom, [off]);
    } catch (er) { toast(er.message, true); if (btn) btn.disabled = false; }
  }
  document.addEventListener('click', async e => {
    /* Partager un profil de l'annuaire ou un événement de la liste : le lien s'ouvre sans compte, un jeton rend chaque envoi unique (aperçu WhatsApp). */
    const shA = e.target.closest('[data-share-ann]');
    if (shA) { e.preventDefault(); const s = (S.annShare || {})[shA.dataset.shareAnn]; if (s) partagerLien(location.origin + s.path + (S.me ? '&via=' + S.me.id : '') + '&r=' + jetonPartage(), s.nm); return; }
    const mkE = e.target.closest('[data-mask-ev]');
    if (mkE) { e.preventDefault(); e.stopPropagation(); basculerInscritsMasques(mkE); return; }
    const shE = e.target.closest('[data-share-ev]');
    if (shE) { e.preventDefault(); e.stopPropagation(); if (shE.dataset.promo && S.me) api('/api/evenements/' + encodeURIComponent(shE.dataset.shareEv) + '/partage-promo', { method: 'POST', body: {} }).then(r => { if (r && r.points) toast('+3 points d’indice de fiabilité ✓'); }).catch(() => { /* le partage lui-même ne doit jamais dépendre du bonus */ }); partagerEvt(location.origin + '/evenements.html?evt=' + encodeURIComponent(shE.dataset.shareEv) + (S.me ? '&via=' + S.me.id : '') + '&r=' + jetonPartage(), shE.dataset.shareTitre || 'Événement Diaspo’Actif', shE.dataset.shareEv); return; }
    const af = e.target.closest('[data-aff-go]');
    if (af) { const [k, i] = af.dataset.affGo.split(':'); affilier(k, i, af.dataset.nom || 'ce compte', af); return; }
    const ad = e.target.closest('[data-adh]');
    if (ad) { adherer(ad.dataset.adh, ad.dataset.nom || 'cette structure', ad); return; }
    const more = e.target.closest('.ann [data-more]');
    if (more) {
      const card = more.closest('.ann'), d = card.querySelector('[data-desc]'), on = d.classList.toggle('open');
      S.ann.open = S.ann.open || {}; S.ann.open[card.dataset.key] = on; more.textContent = on ? 'Voir moins ▴' : 'Voir plus ▾'; more.setAttribute('aria-expanded', String(on)); return;
    }
    const moreBt = e.target.closest('.shop [data-more]');
    if (moreBt) {
      const d = moreBt.closest('.shop').querySelector('[data-desc]'), on = d.classList.toggle('open');
      S.boutiques.open = S.boutiques.open || {}; S.boutiques.open[moreBt.dataset.shop] = on; moreBt.textContent = on ? 'Voir moins ▴' : 'Voir plus ▾'; moreBt.setAttribute('aria-expanded', String(on)); return;
    }
    const sup = e.target.closest('[data-sup]');
    if (sup) { location.hash = '#/cagnottes/' + sup.dataset.sup; return; }
    const fo = e.target.closest('[data-follow]');
    if (fo) {
      if (!(await needLogin('Connectez-vous pour vous abonner.'))) return;
      const kind = fo.dataset.kind, id = fo.dataset.follow, on = fo.dataset.on === '1'; fo.disabled = true;
      try {
        let abonne;
        if (kind === 'initiative') {
          try { await api(`/api/initiatives/${id}/suivre`, { method: on ? 'DELETE' : 'POST' }); abonne = !on; }
          catch (er) { if (er.status === 409) abonne = true; else throw er; }
        } else if (kind === 'collectivite') { abonne = !!(await api(`/api/collectivites/${id}/abonnement`, { method: 'POST' })).abonne; }
        else { await api(`/api/users/${id}/suivre`, { method: on ? 'DELETE' : 'POST' }); abonne = !on; }
        fo.dataset.on = abonne ? '1' : '0'; fo.classList.toggle('sub', abonne);
        fo.innerHTML = abonne ? `${ic('check', 's')} Abonné` : `${ic('bell', 's')} S’abonner`; toast(abonne ? 'Abonnement enregistré ✓' : 'Abonnement retiré');
      } catch (er) { toast(er.message, true); }
      fo.disabled = false; return;
    }
    const pf = e.target.closest('[data-prof]'); if (pf && !e.target.closest('a,button')) { location.hash = '#/profil/' + pf.dataset.prof; return; }
    const w = e.target.closest('[data-write]'); if (!w) return;
    if (w.tagName === 'A') e.preventDefault();
    if (!S.me && !(await contactVisiteur(w))) return; /* visiteur sans compte : choix « me connecter » / « écrire un message » */
    w.disabled = true;
    try { const r = await api('/api/conversations', { method: 'POST', body: { user_id: Number(w.dataset.write) } }); location.hash = '#/conv/' + r.conversation_id; }
    catch (er) { if (er.status === 403 && er.data && er.data.code === 'contact_requis') demandeContact(er.data, w); else toast(er.message, true); }
    w.disabled = false;
  });
  /* Visiteur déconnecté qui touche « Contacter » (2026-11-09, demande explicite) : même choix que sur le site — se connecter, ou laisser un message
     (formulaire assets/contact-externe.js, POST /api/contact-externe) pour une personne qui n'a pas de compte. Résout true si la connexion réussit
     (le clic reprend alors son cours), false sinon. */
  function chargerContactExterne() {
    return new Promise((ok, ko) => {
      if (window.ContactExterne) return ok();
      const s = document.createElement('script'); s.src = 'assets/contact-externe.js?v=20261109b';
      s.onload = () => ok(); s.onerror = () => ko(new Error('Formulaire indisponible')); document.head.appendChild(s);
    });
  }
  function contactVisiteur(btn) {
    return new Promise(resolve => {
      const uid = Number(btn.dataset.write);
      const carte = btn.closest ? btn.closest('.card, article') : null, elNom = carte ? carte.querySelector('.nm') : null;
      const nom = ((S.annNames && S.annNames[uid]) || (elNom && elNom.textContent.trim()) || '').trim();
      const close = openSheet(`<h2 style="margin:2px 0 6px;font-size:19px">Contacter ${esc(nom || 'cette personne')}</h2>
        <p style="margin:0 0 12px">Connectez-vous si vous avez un compte Diaspo’Actif. Sinon, laissez-lui un message : elle vous répondra directement par e-mail ou par téléphone.</p>
        <button type="button" class="btn block" id="cv-login">${ic('user', 's')} J’ai un compte : me connecter</button>
        <button type="button" class="btn out block" id="cv-msg" style="margin-top:10px">${ic('chat', 's')} Pas de compte : écrire un message</button>
        <button type="button" class="btn out block" id="cv-x" style="margin-top:10px">Plus tard</button>`);
      $('#cv-x').onclick = () => { close(); resolve(false); };
      $('#cv-login').onclick = async () => { close(); resolve(!!(await needLogin('Connectez-vous pour écrire à ce compte.'))); };
      $('#cv-msg').onclick = async () => {
        close(); resolve(false);
        try { await chargerContactExterne(); window.ContactExterne.formulaire(uid, nom); } catch (e) { toast(e.message, true); }
      };
    });
  }
  /* Le site n'autorise une conversation qu'entre comptes en contact : on propose d'envoyer la demande de contact, puis la discussion s'ouvre dès qu'elle est acceptée. */
  function demandeContact(d, btn) {
    const nom = (S.annNames && S.annNames[d.destinataire_id]) || d.destinataire_nom || 'ce compte';
    const close = openSheet(`<h2 style="margin:2px 0 6px;font-size:19px">Établir le contact</h2>
      <p style="margin:0 0 10px">Pour écrire à <b>${esc(nom)}</b>, vous devez d’abord être en contact. Votre demande lui sera envoyée ; vous pourrez échanger dès qu’elle sera acceptée.</p>
      <div class="card" style="margin-bottom:12px"><div class="pad small muted" style="font-style:italic">${esc(d.message_predefini || 'Bonjour, j’aimerais vous ajouter à mes contacts afin de pouvoir échanger avec vous sur Diaspo’Actif.')}</div></div>
      <button type="button" class="btn block" id="dc-go">Envoyer la demande de contact</button><button type="button" class="btn out block" id="dc-x" style="margin-top:10px">Plus tard</button>`);
    $('#dc-x').onclick = close;
    $('#dc-go').onclick = async () => {
      const go = $('#dc-go'); go.disabled = true; go.textContent = 'Envoi…';
      try { await api('/api/demandes-contact', { method: 'POST', body: { destinataire_id: Number(d.destinataire_id) } }); close(); toast('Demande de contact envoyée ✓'); if (btn) { btn.innerHTML = `${ic('clock', 's')} Demande envoyée`; btn.disabled = true; marquerContactEnCoursM(btn); } }
      catch (er) {
        if (er.status === 409 && er.data && er.data.code === 'deja_en_attente') { close(); toast('Votre demande est déjà en attente de réponse.'); }
        else if (er.status === 409 && er.data && er.data.code === 'deja_contacts') { close(); toast('Vous êtes déjà en contact : ouvrez la discussion.'); if (btn) btn.click(); }
        else { toast(er.message, true); go.disabled = false; go.textContent = 'Envoyer la demande de contact'; }
      }
    };
  }

  /* ============================================================
     COMPTE-RENDU D'ÉVÉNEMENT
     ============================================================ */
  const CR_OK = { P: 1, BR: 1, STRONG: 1, B: 1, EM: 1, I: 1, U: 1, UL: 1, OL: 1, LI: 1, A: 1, H1: 1, H2: 1, H3: 1, H4: 1, BLOCKQUOTE: 1 };
  function richHtml(s) {
    s = String(s == null ? '' : s).replace(/@\[([^\]]+)\]\([uic]:\d+\)/g, '@$1');
    if (!/<(p|h[1-6]|ul|ol|li|blockquote|br|strong|em|b|i|u|a)[\s>\/]/i.test(s)) return linkify(md(s)).replace(/\n/g, '<br>');
    const doc = new DOMParser().parseFromString('<div>' + s + '</div>', 'text/html');
    (function walk(n) {
      Array.from(n.childNodes).forEach(c => {
        if (c.nodeType === 3) return;
        if (c.nodeType !== 1 || !CR_OK[c.tagName]) { if (c.nodeType === 1 && /^(SCRIPT|STYLE|IFRAME|OBJECT)$/.test(c.tagName)) c.remove(); else { walk(c); while (c.firstChild) n.insertBefore(c.firstChild, c); c.remove(); } return; }
        Array.from(c.attributes).forEach(a => { if (!(c.tagName === 'A' && a.name === 'href')) c.removeAttribute(a.name); });
        if (c.tagName === 'A') { const h = c.getAttribute('href') || ''; if (!/^https?:/i.test(h)) c.removeAttribute('href'); else { c.setAttribute('target', '_blank'); c.setAttribute('rel', 'noopener'); } }
        walk(c);
      });
    })(doc.body.firstChild);
    return doc.body.firstChild.innerHTML;
  }
  /* Actualité autre qu'un compte-rendu : même publication, habillée VERT scintillant (le compte-rendu est BLEU scintillant) pour que les deux ne se confondent
     jamais dans le bloc « Actualités ». Seules les publications (article) reçoivent le bandeau ; les cartes spéciales restent telles quelles. */
  function actuVerte(html) {
    if (!html || html.indexOf('<article class="card post"') !== 0) return html;
    return html.replace('<article class="card post"', '<article class="card post actu"').replace(/^(<article[^>]*>)/, '$1<div class="actu-band"><span aria-hidden="true">📰</span><b>ACTUALITÉ</b><small>de la communauté</small></div>');
  }
  /* Carte d'une publication du fil : cartouche bleue pour un compte-rendu, verte pour toute autre actualité — rangées ensemble, par date (2026-12-02). */
  function carteActu(p) {
    if (p.type === 'compte_rendu' && p.compte_rendu && p.compte_rendu.evenement_id) return crCarte(p.compte_rendu);
    return actuVerte(postHtml(p));
  }
  /* Cartouche d'un compte-rendu dans les actualités : affiche, titre, date, ville, organisateur, aperçu du résumé, « Voir plus » et « Compte-rendu ». */
  /* Partager un compte-rendu (2026-12-02) : même panneau que les sondages (assets/sondage-partage.js, chargé au toucher) ; lien = page publique du compte-rendu. */
  const CR_TITRES = {};
  let crPartagePromesse = null;
  document.addEventListener('click', async e => {
    const b = e.target.closest && e.target.closest('[data-cr-partage]'); if (!b) return;
    e.preventDefault(); e.stopPropagation();
    const id = b.getAttribute('data-cr-partage'), titre = CR_TITRES[id] || 'Compte-rendu';
    const url = location.origin + '/compte-rendu.html?evt=' + encodeURIComponent(id);
    try {
      if (!window.SondagePartage) await (crPartagePromesse || (crPartagePromesse = new Promise((ok, ko) => { const sc = document.createElement('script'); sc.src = '/assets/sondage-partage.js?v=2'; sc.onload = ok; sc.onerror = () => { crPartagePromesse = null; ko(new Error('chargement')); }; document.head.appendChild(sc); })));
      window.SondagePartage.ouvrir({ url, titre, type: 'compte_rendu' });
    } catch (err) {
      if (navigator.share) navigator.share({ title: titre, url }).catch(() => { });
      else if (navigator.clipboard) navigator.clipboard.writeText(url).then(() => toast('Lien copié'), () => { });
    }
  }, true);
  function crCarte(c) {
    CR_TITRES[c.evenement_id] = c.titre;
    const lien = '#/cr/' + encodeURIComponent(c.evenement_id);
    const ap = strip(c.resume || '').replace(/\s+/g, ' ');
    const coupe = ap.length > 260 ? (ap.lastIndexOf(' ', 260) > 180 ? ap.lastIndexOf(' ', 260) : 260) : -1;
    const court = coupe > 0 ? ap.slice(0, coupe) + '…' : ap;
    const meta = [dateLong(c.date_evt), c.ville].filter(Boolean).map(esc).join(' · ');
    return `<article class="card crn">
      <div class="crn-band"><span aria-hidden="true">📝</span><b>COMPTE-RENDU</b><small>de l’événement</small></div>
      ${c.image ? `<a class="crn-img" href="${lien}" aria-label="Ouvrir le compte-rendu"><img src="${attrUrl(c.image)}" alt="${esc(c.evenement_titre || c.titre)}" loading="lazy" onerror="this.parentNode.remove()"></a>` : ''}
      <div class="pad">
        <h3 class="crn-t"><a href="${lien}">${esc(c.titre)}</a></h3>
        ${c.evenement_titre && c.evenement_titre !== c.titre ? `<div class="small muted">Événement : ${esc(c.evenement_titre)}</div>` : ''}
        ${meta ? `<div class="meta">${ic('cal', 's')}<span>${meta}</span></div>` : ''}
        ${c.organisateur ? `<div class="meta">${ic('user', 's')}<span>Par <b style="color:var(--text)">${esc(c.organisateur)}</b></span></div>` : ''}
        ${court ? `<p class="crn-ap">${esc(court)}</p><a class="crn-plus" href="${lien}">Voir plus ›</a>` : ''}
        <div class="crn-btns"><a class="cr-bleu" href="${lien}">📝<span>Lire le compte-rendu</span><i aria-hidden="true">→</i></a><a class="cr-synth" href="${lien}/synthese"><span aria-hidden="true">📋</span> Synthèse</a><button type="button" class="cr-synth cr-partage" data-cr-partage="${esc(c.evenement_id)}" aria-label="Partager le compte-rendu"><span aria-hidden="true">📤</span> Partager</button></div></div></article>`;
  }
  /* Espace « Compte-rendu d'événement » (2026-11-02, demande explicite) : tous les comptes-rendus publiés, recherche + « Voir plus » par lots de 10. */
  function paneCRListe() {
    const PAS = 10, E = { q: '', decalage: 0, total: 0, jeton: 0 };
    setPane('Comptes-rendus', `<div id="kcrr" aria-label="Koffi et vos brouillons de compte-rendu"></div><div class="ev-top"><div class="search">${ic('search', 's')}<input id="crl-q" type="search" placeholder="Titre, événement ou ville…" aria-label="Rechercher un compte-rendu" autocomplete="off"></div></div>
      <div class="small muted" id="crl-n" style="margin:8px 4px 10px"></div><div id="crl-l"></div><div id="crl-more"></div>`);
    const charger = async debut => {
      const l = $('#crl-l'), more = $('#crl-more'), n = $('#crl-n'); if (!l) return;
      const jeton = ++E.jeton;
      if (debut) { E.decalage = 0; E.total = 0; l.innerHTML = '<div class="sk skc"></div><div class="sk skc"></div>'; more.innerHTML = ''; n.textContent = ''; }
      try {
        const r = await api('/api/comptes-rendus/publies?limit=' + PAS + '&offset=' + E.decalage + (E.q ? '&q=' + encodeURIComponent(E.q) : ''));
        if (jeton !== E.jeton || !$('#crl-l')) return;
        const cartes = r.comptes_rendus || [];
        if (debut) l.innerHTML = '';
        l.insertAdjacentHTML('beforeend', cartes.map(crCarte).join(''));
        E.decalage += cartes.length; E.total += cartes.length;
        if (!E.total) l.innerHTML = `<div class="empty"><div class="ei">${ic('doc', 'l')}</div><b>${E.q ? 'Aucun résultat' : 'Aucun compte-rendu pour le moment'}</b>${E.q ? 'Essayez un autre mot.' : 'Les comptes-rendus publiés par les organisateurs apparaîtront ici.'}</div>`;
        n.textContent = E.total ? `${E.total} compte${E.total > 1 ? 's' : ''}-rendu${E.total > 1 ? 's' : ''}${r.suite ? ' affichés' : ''}` : '';
        more.innerHTML = r.suite ? '<button class="btn out block" id="crl-next">Voir plus de comptes-rendus</button>' : '';
        const b = $('#crl-next'); if (b) b.onclick = () => { b.disabled = true; b.textContent = 'Chargement…'; charger(false); };
      } catch (e) {
        if (jeton !== E.jeton || !$('#crl-l')) return;
        if (debut) l.innerHTML = `<div class="empty"><b>Impossible de charger les comptes-rendus</b>${esc(e.message || '')}<br><br><button class="btn sm" id="crl-retry">Réessayer</button></div>`;
        const b = $('#crl-retry') || $('#crl-next'); if (b) { b.disabled = false; b.textContent = debut ? 'Réessayer' : 'Voir plus de comptes-rendus'; b.onclick = () => charger(debut); }
      }
    };
    let t = null;
    $('#crl-q').addEventListener('input', e => { clearTimeout(t); t = setTimeout(() => { E.q = e.target.value.trim(); charger(true); }, 300); });
    charger(true);
    /* Koffi rédige un brouillon de compte-rendu (2026-12-02) : bouton + cartouches rouges « Brouillon de Koffi » (Modifier / Publier / Supprimer).
       Scripts chargés à la demande ; réservé aux comptes connectés. #/comptesrendus?koffi=1 (lien de Koffi de navigation) ouvre aussitôt la fenêtre. */
    if (S.me) {
      const lire = (src, test) => test() ? Promise.resolve() : new Promise(ok => { const sc = document.createElement('script'); sc.src = src; sc.onload = ok; sc.onerror = ok; document.head.appendChild(sc); });
      Promise.all([lire('/assets/koffi-credit.js?v=3', () => !!window.KoffiCredit), lire('/assets/koffi-comptes-rendus.js?v=1', () => !!window.KoffiCR)]).then(() => {
        const zone = $('#kcrr'); if (!zone || !window.KoffiCR) return;
        window.KoffiCR.monter(zone, { telephone: true, apres: x => { if (x === 'publie') charger(true); } });
      });
    }
  }
  /* « Toutes les actualités » : tous les comptes-rendus publiés (même ceux sans publication dans le fil), puis le fil complet. */
  async function paneActus() {
    /* 2026-12-02 (demande explicite) : plus de bloc « Comptes-rendus » placé avant les publications — ils sont dans le fil, à leur date, comme toute actualité. */
    setPane('Actualités', `<div id="home-feed"></div>`);
    viewFil();
  }
  /* ---------- Actualités de l'accueil : défilement par lots + visionneur à balayage (2026-10-09, demande explicite) ----------
     Avant : 5 actualités maximum, les autres invisibles. Maintenant : par lots de 5 au fil du défilement, jusqu'à ACTU_MAX sur l'accueil (au-delà, un bouton mène à
     « Toutes les actualités », sans limite) — sinon le défilement infini ferait disparaître les sections situées plus bas (initiatives, boutiques…).
     Couleurs inchangées : compte-rendu = bleu scintillant, toute autre actualité = vert scintillant. */
  const ACTU_PAS = 5, ACTU_MAX = 20;
  const ACTU = { liste: [], affiche: 0, page: 0, pages: 1, busy: false, obs: null, crs: [] };
  /* Range un lot de publications du fil (comptes-rendus compris) par date, la plus récente en haut. */
  function actusFusion(posts) {
    /* 2026-12-02 : comptes-rendus et autres publications arrivent ensemble du fil et suivent la même règle (la plus récente en haut). */
    return posts.slice().sort((a, b) => tsDe(b.created_at) - tsDe(a.created_at)).map(p => ({ h: carteActu(p) }));
  }
  const tsDe = x => { const t = Date.parse(x); return isNaN(t) ? 0 : t; };
  async function actusPosts() {
    ACTU.page++;
    const r = await api('/api/fil?mode=tous&page=' + ACTU.page + '&limit=10').catch(() => null);
    if (!r) { ACTU.page--; ACTU.pages = ACTU.page; return []; }
    ACTU.pages = r.pages || 1;
    const l = (r.posts || []).filter(p => carteActu(p));
    l.forEach(p => { postCache[p.id] = p; });
    return l;
  }
  function actusAfficher(n) {
    const el = $('#actu-liste'); if (!el) return 0;
    const lot = ACTU.liste.slice(ACTU.affiche, ACTU.affiche + n);
    if (!lot.length) return 0;
    const depart = ACTU.affiche;
    ACTU.affiche += lot.length;
    /* Publicités : « homepage_feed » mêlée aux actualités (après la 2ᵉ, comme sur le site), puis « vue_publication_restreinte » toutes les 6 cartes. */
    el.insertAdjacentHTML('beforeend', pubIntercaler(lot.map(x => x.h), depart, { 2: 'homepage_feed' }, 6, 'vue_publication_restreinte').join(''));
    $$('[data-clamp]', el).forEach(c => { if (c.scrollHeight > c.clientHeight + 2) { const b = c.parentNode.querySelector('[data-more]'); if (b) b.hidden = false; } });
    return lot.length;
  }
  function actusFinal() {
    const f = $('#actu-fin'); if (!f) return;
    const reste = ACTU.affiche < ACTU.liste.length || ACTU.page < ACTU.pages;
    if (reste && ACTU.affiche >= ACTU_MAX) f.innerHTML = '<a class="btn out block" href="#/actualites" style="margin-top:6px">Voir toutes les actualités</a>';
    else if (!reste) f.innerHTML = '<p class="small muted" style="text-align:center;margin:6px 0 0">Vous avez vu toutes les actualités.</p>';
    else { f.innerHTML = ''; return; }
    if (ACTU.obs) { ACTU.obs.disconnect(); ACTU.obs = null; }
  }
  /* force = true : appelé par le visionneur (l'utilisateur parcourt volontairement) — ignore le plafond de l'accueil. */
  async function actusPlus(force) {
    if (ACTU.busy) return 0;
    ACTU.busy = true;
    try {
      if (!force && ACTU.affiche >= ACTU_MAX) { actusFinal(); return 0; }
      if (ACTU.liste.length - ACTU.affiche < ACTU_PAS && ACTU.page < ACTU.pages) {
        const posts = await actusPosts();
        ACTU.liste = ACTU.liste.concat(actusFusion(posts));
      }
      const n = actusAfficher(ACTU_PAS);
      actusFinal();
      return n;
    } finally { ACTU.busy = false; }
  }
  async function actusInit() {
    if (ACTU.obs) { ACTU.obs.disconnect(); ACTU.obs = null; }
    Object.assign(ACTU, { liste: [], affiche: 0, page: 0, pages: 1, busy: false, crs: [] });
    /* Le compte-rendu n'est plus à part (2026-11-02, puis 2026-12-02) : c'est une publication du fil comme les autres, il garde sa cartouche bleue
       et prend sa place par date de publication, avec la même pagination et la même règle que toute actualité. */
    const posts = await actusPosts();
    ACTU.liste = actusFusion(posts);
    if (!ACTU.liste.length) return;
    homeBlock('home-actus', 'Actualités', '<div id="actu-liste"></div><div id="actu-fin" style="min-height:2px"></div>', '<a href="#/actualites" class="sec-more">Toutes les actualités ›</a>', 'Les derniers comptes-rendus et publications. Touchez une actualité pour parcourir les suivantes.');
    actusAfficher(ACTU_PAS);
    const f = $('#actu-fin');
    if (!f) return;
    if (!('IntersectionObserver' in window)) { while (ACTU.affiche < ACTU_MAX && await actusPlus(false)); return; }
    ACTU.obs = new IntersectionObserver(async es => {
      if (!es.some(e => e.isIntersecting)) return;
      await actusPlus(false);
      /* Un lot ajouté peut laisser la sentinelle encore visible : sans événement de franchissement, il faut la ré-observer. */
      if (ACTU.obs) { ACTU.obs.unobserve(f); ACTU.obs.observe(f); }
    }, { rootMargin: '500px 0px' });
    ACTU.obs.observe(f);
  }
  /* Visionneur : un appui sur une actualité l'ouvre en plein écran ; on balaie à gauche/droite (ou flèches ‹ ›) pour passer aux autres. Les diapositives sont
     des copies des cartes déjà affichées (même rendu, mêmes couleurs, mêmes boutons J'aime/Commenter/Partager). Retour du téléphone = fermeture. */
  let AV = null;
  const AV_SEL = 'article.crn, article.post.actu';
  function avOuvrir(card) {
    const root = card.closest('#home-actus') || card.closest('#pane-body') || card.parentElement;
    const cartes = $$(AV_SEL, root), i = cartes.indexOf(card);
    if (i < 0 || AV) return;
    const ov = document.createElement('div');
    ov.id = 'avz'; ov.className = 'avz'; ov.setAttribute('role', 'dialog'); ov.setAttribute('aria-modal', 'true'); ov.setAttribute('aria-label', 'Actualités');
    ov.innerHTML = '<div class="avz-top"><button type="button" class="avz-x" aria-label="Fermer">✕</button><span class="avz-n" aria-live="polite"></span><span class="avz-aide">Balayez ↔</span></div>'
      + '<div class="avz-track"></div><button type="button" class="avz-fl avz-prev" aria-label="Actualité précédente">‹</button><button type="button" class="avz-fl avz-next" aria-label="Actualité suivante">›</button>';
    document.body.appendChild(ov);
    const dansAccueil = root.id === 'home-actus';
    AV = {
      el: ov, track: $('.avz-track', ov), root, n: 0, i, fini: false, charge: false, histo: false, apres: null,
      retour: document.activeElement, overflow: document.documentElement.style.overflow,
      plus: dansAccueil ? () => actusPlus(true) : async () => {
        const b = $('#fil-next'); if (!b || b.disabled) return 0;
        const avant = $$(AV_SEL, root).length; b.click();
        for (let k = 0; k < 40; k++) { await new Promise(r => setTimeout(r, 150)); if ($$(AV_SEL, root).length > avant) return 1; }
        return 0;
      },
    };
    AV.fini = dansAccueil ? (ACTU.affiche >= ACTU.liste.length && ACTU.page >= ACTU.pages) : !$('#fil-next');
    document.documentElement.style.overflow = 'hidden';
    avAjouter();
    AV.track.scrollLeft = i * AV.track.clientWidth;
    avMaj();
    try { history.pushState({ av: 1 }, ''); AV.histo = true; } catch (e) { /* rien */ }
    document.addEventListener('keydown', avTouches, true); window.addEventListener('popstate', avPop); window.addEventListener('hashchange', avHash);
    let raf = 0; AV.track.addEventListener('scroll', () => { if (raf) return; raf = requestAnimationFrame(() => { raf = 0; avMaj(); }); }, { passive: true });
    ov.addEventListener('click', e => {
      if (e.target.closest('.avz-x')) return avFermer();
      if (e.target.closest('.avz-prev')) return avAller(-1);
      if (e.target.closest('.avz-next')) return avAller(1);
      const a = e.target.closest('a[href^="#/"]');
      if (a) { e.preventDefault(); const h = a.getAttribute('href'); avFermer(() => { location.hash = h; }); }
    });
    ov.tabIndex = -1; ov.focus({ preventScroll: true });
  }
  function avAjouter() {
    const cartes = $$(AV_SEL, AV.root);
    for (let k = AV.n; k < cartes.length; k++) {
      const s = document.createElement('div'); s.className = 'avz-slide'; s.innerHTML = cartes[k].outerHTML; AV.track.appendChild(s);
    }
    const ajoute = cartes.length - AV.n; AV.n = cartes.length; return ajoute;
  }
  function avMaj() {
    const v = AV; if (!v) return;
    const w = v.track.clientWidth || 1;
    v.i = Math.max(0, Math.min(v.n - 1, Math.round(v.track.scrollLeft / w)));
    const lab = $('.avz-n', v.el); if (lab) lab.textContent = (v.i + 1) + ' / ' + v.n + (v.fini ? '' : '+');
    if (!v.fini && !v.charge && v.i >= v.n - 2) {
      v.charge = true;
      v.plus().then(n => { if (AV !== v) return; if (!n || !avAjouter()) v.fini = true; avMaj(); }).catch(() => { v.fini = true; }).finally(() => { v.charge = false; });
    }
  }
  function avAller(d) {
    const v = AV; if (!v) return;
    const cible = Math.max(0, Math.min(v.n - 1, v.i + d));
    const reduit = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
    v.track.scrollTo({ left: cible * v.track.clientWidth, behavior: reduit ? 'auto' : 'smooth' });
  }
  function avTouches(e) {
    if (!AV || e.target.closest('input, textarea')) return;
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); avFermer(); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); avAller(1); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); avAller(-1); }
  }
  function avFermer(apres) {
    const v = AV; if (!v) return;
    if (v.histo) { v.apres = apres || null; try { history.back(); return; } catch (e) { /* repli ci-dessous */ } }
    avNettoyer(apres);
  }
  function avNettoyer(apres) {
    const v = AV; if (!v) return; AV = null;
    document.removeEventListener('keydown', avTouches, true); window.removeEventListener('popstate', avPop); window.removeEventListener('hashchange', avHash);
    v.el.remove(); document.documentElement.style.overflow = v.overflow || '';
    if (v.retour && v.retour.isConnected && v.retour.focus) { try { v.retour.focus({ preventScroll: true }); } catch (e) { /* rien */ } }
    if (apres) apres();
  }
  function avPop() { if (AV) { AV.histo = false; avNettoyer(AV.apres); } }
  function avHash() { if (AV) avNettoyer(); }
  /* ---------- Compte-rendu : bloc d'action, barre « Synthèse / Agir » et synthèse (2026-10-07) ----------
     Mêmes règles que compte-rendu.html : actions choisies par l'auteur (liens http/https) + « Laisser un message à l'organisateur » toujours
     proposé en dernier ; la synthèse est composée automatiquement de ce que l'auteur a déjà saisi. */
  const CR_TYPES = { eco: 'Économique', fes: 'Festif', pol: 'Politique', forum: 'Forum', edu: 'Éducatif', spi: 'Spirituel', san: 'Santé', ing: 'Ingénierie', blanc: 'Page blanche' };
  const CR_SOUS = { fiche: 'Quelques secondes, sans créer de compte.', don: 'Chaque geste compte.', message: 'Nom, prénom, e-mail et un petit mot : l’organisateur vous répond.', lien: '' };
  function crActions(c) {
    const l = Array.isArray(c.actions) && c.actions.length ? c.actions : (c.etape_bouton && c.etape_lien ? [{ bouton: c.etape_bouton, lien: c.etape_lien }] : []);
    return [...l.filter(a => a && a.bouton && /^https?:\/\//i.test(a.lien || '')), { bouton: 'Laisser un message à l’organisateur', message: true }];
  }
  const crKind = a => a.message ? 'message' : /inscription-publique\.html\?slug=/.test(a.lien) ? 'fiche' : /cagnotte\.html\?slug=/.test(a.lien) ? 'don' : 'lien';
  const crIcon = a => ic(crKind(a) === 'message' ? 'chat' : crKind(a) === 'don' ? 'heart' : 'star');
  function crBtnBleu(a) {
    const s = CR_SOUS[crKind(a)];
    return (a.message ? '<button type="button" class="cr-bleu" data-cr-msg>' : `<a class="cr-bleu" href="${attrUrl(a.lien)}" target="_blank" rel="noopener">`)
      + `${crIcon(a)}<span>${esc(a.bouton)}</span><i aria-hidden="true">→</i>` + (a.message ? '</button>' : '</a>') + (s ? `<small>${esc(s)}</small>` : '');
  }
  /* Bloc d'action : l'élément clé du compte-rendu (décider et agir), juste sous l'affiche, nettement séparé du récit. */
  function crAgirBloc(c) {
    return `<section class="cr-agir" aria-labelledby="cr-agir-t"><div class="cr-agir-t" id="cr-agir-t">★ Passez à l’action</div><p class="cr-agir-d">Vous avez lu : à vous de décider. Choisissez comment vous engager.</p>${crActions(c).map(crBtnBleu).join('')}</section>`;
  }
  function crBarHtml(c) {
    const solo = crActions(c).length === 1;
    return `<button type="button" class="cr-synth" id="cr-synth"><span aria-hidden="true">📋</span> Synthèse</button><button type="button" class="cr-qm" id="cr-qm" aria-label="À quoi sert la synthèse ?" aria-expanded="false">?</button><button type="button" class="cr-agir-btn" id="cr-agir">★ ${solo ? 'Laisser un message' : 'Agir'}</button>
      <div class="cr-bulle" id="cr-bulle" hidden role="tooltip"><b>La synthèse</b> met l’essentiel du compte-rendu sur un seul écran : résumé, chiffres clés, temps forts, personnes à l’honneur, partenaires et étape suivante. Vous pouvez la partager.</div>`;
  }
  function crMessage(id, ev) {
    const u = S.me || {};
    const fld = (i, ph, v, t) => `<div class="search" style="border-radius:12px;margin:0 0 8px"><input id="${i}" ${t ? `type="${t}" ` : ''}maxlength="160" placeholder="${ph}" value="${esc(v || '')}"></div>`;
    const close = openSheet(`<h2 style="margin:4px 0 2px;font-size:20px">💬 Laisser un message</h2><p class="muted small" style="margin:0 0 12px">Votre message est transmis à ${esc(ev.organisateur_nom || 'l’organisateur')}, qui pourra vous répondre par e-mail. Aucun compte n’est nécessaire.</p>
      <div class="row" style="gap:8px"><div class="sp">${fld('crm-p', 'Prénom', u.prenom)}</div><div class="sp">${fld('crm-n', 'Nom', u.nom)}</div></div>${fld('crm-e', 'Adresse e-mail', u.email, 'email')}
      <textarea id="crm-m" maxlength="1500" rows="5" placeholder="Votre message (ex. Je suis très intéressé(e), pouvez-vous me recontacter ?)" style="width:100%;border:1px solid var(--border);border-radius:12px;padding:10px 12px;font-size:16px;background:var(--card)"></textarea>
      <input id="crm-x" tabindex="-1" autocomplete="off" aria-hidden="true" style="position:absolute;left:-9999px;opacity:0">
      <p id="crm-err" class="small" style="color:var(--red);min-height:20px;margin:6px 2px" role="alert"></p>
      <button type="button" class="btn block" id="crm-ok">Envoyer</button><button type="button" class="btn out block" id="crm-non" style="margin-top:10px">Annuler</button>`);
    $('#crm-non').onclick = close;
    $('#crm-ok').onclick = async () => {
      const prenom = $('#crm-p').value.trim(), nom = $('#crm-n').value.trim(), email = $('#crm-e').value.trim(), message = $('#crm-m').value.trim(), err = $('#crm-err');
      if (!prenom || !nom) { err.textContent = 'Indiquez votre prénom et votre nom.'; return; }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) { err.textContent = 'Indiquez une adresse e-mail valide.'; return; }
      if (message.length < 3) { err.textContent = 'Écrivez un petit message.'; return; }
      err.textContent = ''; const b = $('#crm-ok'); b.disabled = true; b.textContent = 'Envoi…';
      try {
        await api(`/api/evenements/${encodeURIComponent(id)}/compte-rendu/messages`, { method: 'POST', body: { prenom, nom, email, message, site_perso: $('#crm-x').value } });
        $('#sheet .sb').innerHTML = `<div class="empty"><div class="ei">${ic('chat', 'l')}</div><b>Message envoyé ✓</b>Merci ! ${esc(ev.organisateur_nom || 'L’organisateur')} a bien reçu votre message et pourra vous répondre à l’adresse indiquée.<br><br><button class="btn" id="crm-fin">Fermer</button></div>`;
        $('#crm-fin').onclick = close;
      } catch (e) { err.textContent = e.message || 'Envoi impossible, réessayez.'; b.disabled = false; b.textContent = 'Envoyer'; }
    };
  }
  function crAgir(r, id) {
    const c = r.compte_rendu, ev = r.evenement || {}, l = crActions(c);
    if (l.length === 1) { crMessage(id, ev); return; }
    const close = openSheet(`<h2 style="margin:4px 0 10px;font-size:20px">★ Choisissez comment agir</h2><div class="cr-choix">${l.map(crBtnBleu).join('')}</div><button type="button" class="btn out block" id="cra-non" style="margin-top:12px">Fermer</button>`);
    $('#cra-non').onclick = close;
    $$('#sheet [data-cr-msg]').forEach(b => b.onclick = () => { close(); crMessage(id, ev); });
  }
  function crSyntheseHtml(r) {
    const c = r.compte_rendu, ev = r.evenement || {};
    const parties = (c.details || []).filter(d => d.texte), profils = c.profils || [], forts = c.forts || [], parts = c.partenaires || [];
    const comms = [...new Set(profils.map(p => (p.communaute || '').trim()).filter(Boolean))];
    const kpis = [[parties.length, parties.length > 1 ? 'parties détaillées' : 'partie détaillée']];
    if (profils.length) kpis.push([profils.length, profils.length > 1 ? 'personnes et organisations à l’honneur' : 'personne ou organisation à l’honneur']);
    if (comms.length) kpis.push([comms.length, comms.length > 1 ? 'communautés représentées' : 'communauté représentée']);
    if (forts.length) kpis.push([forts.length, forts.length > 1 ? 'temps forts' : 'temps fort']);
    const cats = new Map(); profils.forEach(p => { const k = (p.categorie || '').trim() || 'Autres'; if (!cats.has(k)) cats.set(k, []); cats.get(k).push(p); });
    const nomP = p => /^https?:\/\//i.test(p.lien || '') ? `<a href="${attrUrl(p.lien)}" target="_blank" rel="noopener">${esc(p.nom)}</a>` : esc(p.nom);
    const type = c.type_cr === 'autre' && c.type_libre ? c.type_libre : (CR_TYPES[c.type_cr] || '');
    const logo = c.logo_url || (ev.organisateur_officiel ? 'assets/logo.png' : '');
    const etape = (c.etape_texte || c.etape_date) ? `<div class="cr-s-etape"><b>➡️ L’étape suivante</b>${c.etape_date ? `<div class="small">📅 ${esc(dateLong(c.etape_date))}</div>` : ''}${c.etape_texte ? `<p style="margin:4px 0 0">${esc(c.etape_texte)}</p>` : ''}</div>` : '';
    return `<div class="cr-s-head">${logo ? `<img src="${attrUrl(logo)}" alt="" onerror="this.remove()">` : ''}<div><div class="small muted">Synthèse du compte-rendu</div><h2>${esc(c.titre || ev.titre)}</h2>
        <div class="tags" style="margin:4px 0 0"><span class="badge">${esc(dateLong(ev.date_evt))}</span>${ev.ville ? `<span class="badge">${esc(ev.ville)}</span>` : ''}${type ? `<span class="badge">${esc(type)}</span>` : ''}</div></div></div>
      ${c.resume ? `<div class="cr-s-resume"><b>RÉSUMÉ</b><div class="rich">${richHtml(c.resume)}</div></div>` : ''}
      <div class="cr-s-kpis">${kpis.map(k => `<div><span>${esc(k[0])}</span>${esc(k[1])}</div>`).join('')}</div>
      ${forts.length ? `<h3 class="cr-s-h">Les temps forts</h3><ul class="cr-s-forts">${forts.map(f => `<li>${esc(f)}</li>`).join('')}</ul>` : ''}
      ${cats.size ? `<h3 class="cr-s-h">Personnes et organisations à l’honneur</h3>${[...cats.entries()].map(([k, l]) => `<div class="cr-s-cat"><b>${esc(k)}</b><span>${l.map(nomP).join(' · ')}</span></div>`).join('')}` : ''}
      ${parts.length ? `<h3 class="cr-s-h">Partenaires</h3><div class="cr-s-parts">${parts.map(p => `<div>${p.logo_url ? `<img src="${attrUrl(p.logo_url)}" alt="" onerror="this.remove()">` : `<span class="ini">${esc(initials(p.nom))}</span>`}<span>${p.lien && /^https?:\/\//i.test(p.lien) ? `<a href="${attrUrl(p.lien)}" target="_blank" rel="noopener">${esc(p.nom)}</a>` : esc(p.nom)}</span></div>`).join('')}</div>` : ''}
      <h3 class="cr-s-h">Et maintenant ?</h3>${etape}<div class="cr-choix">${crActions(c).map(crBtnBleu).join('')}</div>`;
  }
  function crSynthese(r, id) {
    const ev = r.evenement || {}, lien = `${location.origin}/compte-rendu.html?evt=${encodeURIComponent(id)}&synthese=1`;
    const close = openSheet(`<div class="cr-s">${crSyntheseHtml(r)}</div><div class="cr-s-pied"><button type="button" class="btn out" id="crs-copie">Copier le lien</button><button type="button" class="btn out" id="crs-part">Partager</button></div><button type="button" class="btn block" id="crs-plein" style="margin-top:10px">📖 Lire le compte-rendu complet</button>`);
    $('#crs-plein').onclick = close;
    $('#crs-copie').onclick = async () => { try { await navigator.clipboard.writeText(lien); toast('Lien copié'); } catch (e) { window.prompt('Copiez ce lien :', lien); } };
    $('#crs-part').onclick = async () => { try { if (navigator.share) await navigator.share({ title: (r.compte_rendu && r.compte_rendu.titre) || ev.titre, url: lien }); else { await navigator.clipboard.writeText(lien); toast('Lien copié'); } } catch (e) { /* partage annulé */ } };
    $$('#sheet [data-cr-msg]').forEach(b => b.onclick = () => { close(); crMessage(id, ev); });
  }
  async function paneCR(id, sous) {
    setPane('Compte-rendu', '<div class="sk skc"></div><div class="sk skc" style="height:120px"></div>');
    let r; try { r = await api(`/api/evenements/${encodeURIComponent(id)}/compte-rendu`); } catch (e) { return setPane('Compte-rendu', `<div class="empty"><b>Compte-rendu indisponible</b>${esc(e.message)}</div>`); }
    const ev = r.evenement || {}, c = r.compte_rendu;
    if (!c) return setPane('Compte-rendu', `<div class="empty"><div class="ei">${ic('doc', 'l')}</div><b>Pas encore de compte-rendu</b>L’organisateur ne l’a pas encore publié.<br><br><a class="btn" href="#/evenement/${esc(id)}">Voir l’événement</a></div>`);
    const medias = (c.medias || []).map(m => typeof m === 'string' ? m : (m && m.url)).filter(Boolean);
    const html = `${ev.image ? mediaBlock(ev.image, { alt: ev.titre }) : ''}
      ${crAgirBloc(c)}
      <div class="card" style="margin-top:12px"><div class="pad"><div class="small muted" style="margin-bottom:4px">${ic('doc', 's')} Compte-rendu${c.published_at ? ' · ' + esc(ago(c.published_at)) : ''}</div>
        <h2 style="margin:0 0 8px;font-size:21px;line-height:1.25">${esc(c.titre || ev.titre)}</h2>
        <div class="meta">${ic('cal', 's')}<span>${esc(ev.titre || '')} · ${esc(dateLong(ev.date_evt))}</span></div>
        ${ev.ville || ev.lieu ? `<div class="meta">${ic('pin', 's')}<span>${esc([ev.lieu, ev.ville, ev.pays].filter(Boolean).join(', '))}</span></div>` : ''}
        ${ev.organisateur_nom ? `<div class="meta">${ic('user', 's')}<span>Par <b style="color:var(--text)">${esc(ev.organisateur_nom)}</b></span></div>` : ''}</div></div>
      ${c.resume ? `<div class="card"><div class="pad rich">${richHtml(c.resume)}</div></div>` : ''}
      ${(c.forts || []).length ? `<div class="h2">POINTS FORTS</div><div class="card"><div class="pad"><div class="tags" style="margin:0">${c.forts.map(f => `<span class="badge g">${esc(f)}</span>`).join('')}</div></div></div>` : ''}
      ${(c.details || []).map(d => `<div class="card"><div class="pad">${d.titre ? `<h3 style="margin:0 0 6px;font-size:17px">${esc(d.titre)}</h3>` : ''}<div class="rich">${richHtml(d.texte)}</div></div></div>`).join('')}
      ${c.video_url ? (/\.(mp4|webm)(\?|$)/i.test(c.video_url) ? videoBlock(c.video_url) : `<a class="btn out block" style="margin-bottom:12px" href="${attrUrl(c.video_url)}" target="_blank" rel="noopener">▶ Voir la vidéo ${ic('out', 's')}</a>`) : ''}
      ${medias.length ? `<div class="h2">PHOTOS</div>${medias.map(u => `<div style="margin-bottom:10px;border-radius:14px;overflow:hidden">${mediaBlock(u)}</div>`).join('')}` : ''}
      ${(c.partenaires || []).length ? `<div class="h2">PARTENAIRES</div><div class="lst">${c.partenaires.map(p => `<a class="li" ${p.lien ? `href="${attrUrl(p.lien)}" target="_blank" rel="noopener"` : ''}><span class="ic">${p.logo_url ? `<img src="${attrUrl(p.logo_url)}" alt="" style="width:100%;height:100%;object-fit:contain;border-radius:10px">` : ic('people')}</span><span class="sp"><span class="t">${esc(p.nom)}</span>${p.description ? `<br><span class="d">${esc(p.description)}</span>` : ''}</span></a>`).join('')}</div>` : ''}
      ${(r.identifies || []).length ? `<div class="h2">IDENTIFIÉS</div><div class="card"><div class="pad"><div class="tags" style="margin:0">${r.identifies.map(p => `<a class="badge" href="profil.html?id=${esc(p.user_id)}">${esc(p.nom)}</a>`).join('')}</div></div></div>` : ''}
      ${c.etape_texte ? `<div class="card"><div class="pad"><div class="small muted">Prochaine étape${c.etape_date ? ' · ' + esc(dateLong(c.etape_date)) : ''}</div><p style="margin:4px 0 0">${esc(c.etape_texte)}</p></div></div>` : ''}
      <button type="button" class="btn block" id="crmsg" style="margin-bottom:10px">💬 Laisser un message à l’organisateur</button>
      ${r.peut_editer ? '<button type="button" class="btn out block" id="crrecus" style="margin-bottom:10px">📨 Messages reçus</button>' : ''}
      <a class="btn out block" href="compte-rendu.html?evt=${esc(id)}">Ouvrir la version complète ${ic('out', 's')}</a>`;
    setPane(c.titre || 'Compte-rendu', html, crBarHtml(c));
    if (c.statut === 'publie') paneShare(location.origin + '/compte-rendu.html?evt=' + encodeURIComponent(id) + '&r=' + jetonPartage(), c.titre || ev.titre);
    /* barre du bas, toujours visible : « Synthèse » (+ « ? » qui l'explique) et « Agir » ; bloc d'action du haut : message à l'organisateur */
    const bulle = $('#cr-bulle'), qm = $('#cr-qm');
    $('#cr-synth').onclick = () => { bulle.hidden = true; qm.setAttribute('aria-expanded', 'false'); crSynthese(r, id); };
    qm.onclick = () => { bulle.hidden = !bulle.hidden; qm.setAttribute('aria-expanded', String(!bulle.hidden)); };
    $('#cr-agir').onclick = () => { bulle.hidden = true; crAgir(r, id); };
    $$('#pane-body [data-cr-msg]').forEach(b => b.onclick = () => crMessage(id, ev));
    if (sous === 'synthese') crSynthese(r, id);
    const bm = $('#crmsg'); if (bm) bm.onclick = () => crMessageSheet(id, ev);
    const br = $('#crrecus'); if (br) br.onclick = () => crMessagesRecus(id, c.titre || ev.titre);
  }
  /* Une publication ouverte par son lien de partage (#/post/ID), lisible sans compte si elle est publique (2026-10-07). */
  const postCache = {};
  async function panePost(id) {
    setPane('Publication', '<div class="sk skc"></div><div class="sk skc" style="height:120px"></div>');
    let r;
    try { r = await api('/api/fil/' + encodeURIComponent(id)); }
    catch (e) { return setPane('Publication', `<div class="empty"><div class="ei">${ic('doc', 'l')}</div><b>Publication introuvable</b>Elle a peut-être été supprimée, ou elle n’est plus publique.<br><br><a class="btn" href="#/accueil">Voir le fil d’actualité</a></div>`); }
    const p = r.post; if (!p) return setPane('Publication', '<div class="empty"><b>Publication introuvable</b></div>');
    postCache[p.id] = p;
    /* Porte d'entrée (2026-12-03, demande explicite) : le lien partagé laisse voir les autres publications du compte
       et propose « Créer un compte » / « Se connecter » ; le retour après inscription/connexion ramène sur cette publication. */
    const retour = encodeURIComponent('fil-actualite.html?post=' + p.id);
    const invite = S.me ? '' : '<div class="card" style="margin-top:12px"><div class="pad"><b>Rejoignez Diaspo’Actif</b><p class="small muted" style="margin:4px 0 10px">Suivez ' + esc(p.auteur_nom || 'ce compte') + ', réagissez et commentez.</p><div style="display:flex;gap:8px;flex-wrap:wrap"><a class="btn sm" href="inscription.html?redirect=' + retour + '">Créer un compte</a><button type="button" class="btn sm out" id="pp-login">Se connecter</button></div></div></div>';
    const autres = p.auteur_id ? '<div id="pp-autres"></div>' : '';
    /* Barre du bas des liens partagés (2026-12-14, demande explicite) : trois boutons alignés — Accueil · Créer mon compte · Reels — pour la personne
       sans compte ; elle ne reste pas enfermée sur ce seul contenu (les autres actualités suivent plus bas, au défilement). */
    const btnPied = g => 'flex:' + g + ' 1 0;min-width:0;white-space:nowrap;padding-left:4px;padding-right:4px;font-size:13px';
    const pied = S.me ? '' : '<a class="btn sm out" style="' + btnPied(1) + '" href="#/accueil">🏠 Accueil</a><a class="btn sm" style="' + btnPied(1.7) + '" href="inscription.html?redirect=' + retour + '">Créer mon compte</a><button type="button" class="btn sm out" style="' + btnPied(1) + '" id="pp-reels">🎬 Reels</button>';
    setPane('Publication', '<div style="padding-top:12px">' + postHtml(p) + '</div>' + invite + autres + '<div id="pp-fil"></div>', pied);
    const bReels = $('#pp-reels'); if (bReels) bReels.onclick = () => { if (window.MediaViewer && MediaViewer.openReels) MediaViewer.openReels(MV_OPTS); else location.hash = '#/accueil'; };
    /* Autres actualités du fil général, sous celles du compte (2026-12-14) : on y arrive en faisant défiler vers le haut. */
    api('/api/fil?mode=tous&page=1&limit=14').then(rf => {
      const zf = $('#pp-fil');
      const lf = ((rf && rf.posts) || []).filter(x => String(x.id) !== String(p.id) && String(x.auteur_id) !== String(p.auteur_id) && x.type !== 'carte_vitrine' && x.type !== 'bio').slice(0, 8);
      if (!zf || !lf.length) return;
      zf.innerHTML = '<div class="h2" style="margin-top:14px">AUTRES ACTUALITÉS</div><div class="lst">'
        + lf.map(x => '<a class="li" href="#/post/' + encodeURIComponent(x.id) + '"><span class="sp"><span class="t">' + esc(strip(x.titre || x.corps || x.contenu || 'Publication').slice(0, 90)) + '</span><br><span class="d">' + esc((x.auteur_nom ? x.auteur_nom + ' · ' : '') + ago(x.created_at)) + '</span></span></a>').join('')
        + '</div>';
    }).catch(() => { /* facultatif : la publication reste lisible sans la suite */ });
    const bl = $('#pp-login'); if (bl) bl.onclick = () => openLogin('Connectez-vous pour réagir et commenter.');
    if (p.auteur_id) api('/api/profil/' + encodeURIComponent(p.auteur_id) + '/publications').then(rr => {
      const zone = $('#pp-autres');
      const l = ((rr && rr.publications) || []).filter(x => String(x.id) !== String(p.id) && x.type !== 'carte_vitrine' && x.type !== 'bio').slice(0, 6);
      if (!zone || !l.length) return;
      zone.innerHTML = '<div class="h2" style="margin-top:14px">AUTRES PUBLICATIONS DE ' + esc(String(p.auteur_nom || 'CE COMPTE').toUpperCase()) + '</div><div class="lst">'
        + l.map(x => '<a class="li" href="#/post/' + encodeURIComponent(x.id) + '"><span class="sp"><span class="t">' + esc(strip(x.titre || x.corps || x.contenu || 'Publication').slice(0, 90)) + '</span><br><span class="d">' + esc(ago(x.created_at)) + '</span></span></a>').join('')
        + '</div><a class="btn sm out" style="margin-top:10px" href="#/profil/' + encodeURIComponent(p.auteur_id) + '">Voir le profil et toutes ses publications</a>';
    }).catch(() => { /* facultatif : la publication reste lisible sans la liste */ });
    $$('#pane-body [data-clamp]').forEach(c => { if (c.scrollHeight > c.clientHeight + 2) { const b = c.parentNode.querySelector('[data-more]'); if (b) b.hidden = false; } });
    if ((p.visibilite || 'public') === 'public') paneShare(location.origin + '/fil-actualite.html?post=' + encodeURIComponent(p.id) + '&r=' + jetonPartage(), strip(p.titre || p.corps || 'Publication sur Diaspo’Actif').slice(0, 80));
  }
  /* Action par défaut de tous les comptes-rendus (2026-10-07) : nom, prénom, e-mail, petit message — sans compte. */
  function crMessageSheet(id, ev) {
    const me = S.me || {};
    const close = openSheet('<h3 style="margin:0 0 4px">💬 Laisser un message</h3><p class="small muted" style="margin:0 0 10px">Transmis à ' + esc(ev.organisateur_nom || 'l’organisateur') + ', qui pourra vous répondre par e-mail. Aucun compte nécessaire.</p>'
      + '<label class="fl" for="crm-p">Prénom</label><input class="fi" id="crm-p" maxlength="80" autocomplete="given-name" value="' + esc(me.prenom || '') + '">'
      + '<label class="fl" for="crm-n">Nom</label><input class="fi" id="crm-n" maxlength="80" autocomplete="family-name" value="' + esc(me.nom || '') + '">'
      + '<label class="fl" for="crm-e">Adresse e-mail</label><input class="fi" id="crm-e" type="email" maxlength="160" autocomplete="email" value="' + esc(me.email || '') + '">'
      + '<label class="fl" for="crm-m">Votre message</label><textarea class="fi" id="crm-m" rows="4" maxlength="1500" placeholder="Ex. Je suis très intéressé(e), pouvez-vous me recontacter ?"></textarea>'
      + '<input id="crm-t" tabindex="-1" autocomplete="off" aria-hidden="true" style="position:absolute;left:-9999px;opacity:0">'
      + '<button type="button" class="btn block" id="crm-ok" style="margin-top:12px">Envoyer</button>');
    $('#crm-ok').onclick = async () => {
      const prenom = $('#crm-p').value.trim(), nom = $('#crm-n').value.trim(), email = $('#crm-e').value.trim(), message = $('#crm-m').value.trim();
      if (!prenom || !nom) return toast('Indiquez votre prénom et votre nom.', true);
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return toast('Indiquez une adresse e-mail valide.', true);
      if (message.length < 3) return toast('Écrivez un petit message.', true);
      const b = $('#crm-ok'); b.disabled = true;
      try { await api('/api/evenements/' + encodeURIComponent(id) + '/compte-rendu/messages', { method: 'POST', body: { prenom, nom, email, message, site_perso: $('#crm-t').value } }); close(); toast('Message envoyé ✅'); }
      catch (e) { toast(e.message || 'Envoi impossible.', true); b.disabled = false; }
    };
  }
  async function crMessagesRecus(id, titre) {
    let r; try { r = await api('/api/evenements/' + encodeURIComponent(id) + '/compte-rendu/messages'); } catch (e) { return toast(e.message || 'Erreur', true); }
    const l = r.messages || [];
    openSheet('<h3 style="margin:0 0 10px">📨 Messages reçus (' + l.length + ')</h3>' + (l.length ? l.map(m => '<div class="card" style="margin-bottom:8px"><div class="pad"><b>' + esc(m.prenom) + ' ' + esc(m.nom) + '</b> <span class="small muted">· ' + esc(ago(m.created_at)) + '</span><div style="margin:4px 0;white-space:pre-wrap">' + esc(m.message) + '</div><a href="mailto:' + esc(m.email) + '?subject=' + encodeURIComponent('Votre message sur « ' + titre + ' »') + '">✉️ ' + esc(m.email) + '</a></div></div>').join('') : '<p class="small muted">Aucun message pour le moment.</p>'));
    if (r.non_lus) { try { await api('/api/evenements/' + encodeURIComponent(id) + '/compte-rendu/messages/lus', { method: 'POST', body: {} }); } catch (_) {} }
  }

  /* ============================================================
     MESSAGES
     ============================================================ */
  function loginCard(txt) {
    return `<div class="empty"><div class="ei">${ic('lock', 'l')}</div><b>Connexion requise</b>${esc(txt)}<br><br><button class="btn" id="go-login">Se connecter</button></div>`;
  }
  async function viewMessages() {
    const el = $('#t-messages');
    if (!S.me) { el.innerHTML = loginCard('Connectez-vous pour lire et envoyer vos messages.'); $('#go-login').onclick = () => openLogin(); return; }
    el.innerHTML = '<div class="sk skc" style="height:70px"></div><div class="sk skc" style="height:70px"></div>';
    try {
      const r = await api('/api/conversations' + (S.msgArch ? '?filtre=archives' : S.msgFormation ? '?formation=1' : '')); const tout = r.conversations || []; tout.forEach(x => { S.convNames[x.id] = x.avec_nom; });
      if (!S.msgArch && !S.msgFormation) { S.unreadMsg = tout.reduce((n, x) => n + (Number(x.non_lus) || 0), 0) + (Number(r.formation && r.formation.non_lus) || 0); paintBadges(); }
      /* Onglets Classiques / Automatiques (2026-10-08) — uniquement pour le compte Diaspo'Actif Officiel (le serveur ne les active que pour lui) :
         les messages de bienvenue envoyés aux nouveaux comptes sont rangés à part. Le badge de non-lus ci-dessus compte tout. */
      const onglets = r.onglets && r.onglets.actifs ? r.onglets : null;
      const mode = onglets && S.msgOnglet === 'automatique' ? 'automatique' : 'classique';
      const c0 = onglets && !S.msgArch && !S.msgFormation ? tout.filter(x => !!x.automatique === (mode === 'automatique')) : tout;
      /* Archivage par thème (2026-10-08) : « Messages » / « Archivés », puis un bouton par thème créé (le thème est un nom libre propre à chaque personne). */
      const themes = [...new Set(tout.map(x => x.archive_dossier).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'fr'));
      if (S.msgArch && S.msgTheme && S.msgTheme !== '__sans' && !themes.includes(S.msgTheme)) S.msgTheme = '';
      const c = S.msgArch && S.msgTheme ? c0.filter(x => (x.archive_dossier || '') === (S.msgTheme === '__sans' ? '' : S.msgTheme)) : c0;
      const filtres = '<div class="chips" role="tablist"><button class="chip ' + (!S.msgArch ? 'on' : '') + '" data-msg-arch="0">💬 Messages</button><button class="chip ' + (S.msgArch ? 'on' : '') + '" data-msg-arch="1">' + ic('folder', 's') + ' Archivés</button></div>'
        + (S.msgArch && (themes.length || tout.some(x => !x.archive_dossier)) ? '<div class="chips"><button class="chip ' + (!S.msgTheme ? 'on' : '') + '" data-msg-theme="">Tous les thèmes</button>' + themes.map(t => '<button class="chip ' + (S.msgTheme === t ? 'on' : '') + '" data-msg-theme="' + esc(t) + '">📁 ' + esc(t) + '</button>').join('') + (themes.length && tout.some(x => !x.archive_dossier) ? '<button class="chip ' + (S.msgTheme === '__sans' ? 'on' : '') + '" data-msg-theme="__sans">Sans thème</button>' : '') + '</div>' : '');
      const barre = onglets ? `<div class="chips" role="tablist"><button class="chip ${mode === 'classique' ? 'on' : ''}" data-msg-onglet="classique" role="tab" aria-selected="${mode === 'classique'}">💬 Classiques <span class="n">${onglets.classiques || 0}</span></button><button class="chip ${mode === 'automatique' ? 'on' : ''}" data-msg-onglet="automatique" role="tab" aria-selected="${mode === 'automatique'}">🤖 Automatiques <span class="n">${onglets.automatiques || 0}</span></button>${onglets.modeles ? '<button class="chip" data-msg-modeles type="button">⚙️ Mes messages automatiques</button>' : ''}</div>` : '';
      el.innerHTML = (r.formation && r.formation.actif && !S.msgArch ? '<div class="chips" role="tablist"><button class="chip ' + (!S.msgFormation ? 'on' : '') + '" data-msg-fq="0" role="tab">💬 Messages</button><button class="chip ' + (S.msgFormation ? 'on' : '') + '" data-msg-fq="1" role="tab">🎓 Messages de formation' + (r.formation.a_traiter ? ' <span class="n">' + r.formation.a_traiter + '</span>' : '') + '</button></div>' : '') + (S.msgFormation ? '' : filtres + (S.msgArch ? '' : barre)) + (c.length ? `<div class="lst">${c.map(x => `<div class="convw"><a class="conv ${x.non_lus > 0 ? 'unread' : ''}" href="#/conv/${x.id}"><div class="av">${x.avec_photo ? `<img src="${attrUrl(x.avec_photo)}" alt="" onerror="this.remove()">` : esc(initials(x.avec_nom))}</div>
        <div class="sp"><div class="row"><span class="nm ell sp">${esc(x.avec_nom)}</span><span class="tm">${esc(ago(x.derniere_date))}</span></div><div class="pv ell">${esc(x.derniere_type && x.derniere_type !== 'text' ? '📎 Pièce jointe' : strip(x.derniere || x.sujet || 'Nouvelle conversation'))}</div></div>${x.non_lus > 0 ? `<span class="unr">${x.non_lus}</span>` : ''}</a><button type="button" class="conv-more" data-cmore="${x.id}" aria-label="Actions sur cette conversation">${ic('more')}</button></div>`).join('')}</div>`
        : `<div class="empty"><div class="ei">${ic('chat', 'l')}</div><b>${S.msgArch ? 'Aucune conversation archivée' : mode === 'automatique' ? 'Aucun message automatique' : 'Aucune conversation'}</b>${mode === 'automatique' ? 'Les messages de bienvenue sans réponse apparaissent ici.' : 'Contactez une boutique ou un membre depuis son profil pour démarrer un échange.'}</div>`);
      /* Demandes de contact ENVOYÉES et sans réponse (2026-11-09, demande explicite) : le demandeur voit dans ses messages qu'il a déjà fait la démarche. */
      if (!S.msgArch && !S.msgFormation && !(onglets && mode === 'automatique')) {
        api('/api/demandes-contact?direction=envoyees&statut=en_attente').then(rd => {
          const env = (rd && rd.demandes) || []; const ancre = el.querySelector('.lst, .empty');
          if (!env.length || !ancre || !el.isConnected || el.querySelector('#msg-env')) return;
          ancre.insertAdjacentHTML('beforebegin', `<div id="msg-env"><div class="h2" style="margin-top:6px">DEMANDES DE CONTACT ENVOYÉES (${env.length})</div><div class="lst">${env.map(d => { const nm = [d.autre_prenom, d.autre_nom].filter(Boolean).join(' ') || 'Compte'; return `<a class="li" href="#/profil/${encodeURIComponent(d.autre_id)}"><div class="av">${d.autre_photo ? `<img src="${attrUrl(d.autre_photo)}" alt="" onerror="this.remove()">` : esc(initials(nm))}</div><span class="sp"><span class="t">${esc(nm)}</span><br><span class="d">⏳ Prise de contact en cours · envoyée ${esc(ago(d.created_at))}</span></span></a>`; }).join('')}</div></div>`);
        }).catch(() => { /* facultatif : la liste des conversations reste intacte */ });
      }
      /* Messages de formation (2026-10-30) : questions privées des élèves aux formateurs — mêmes règles que messagerie.html. */
      el.querySelectorAll('[data-msg-fq]').forEach(b => { b.onclick = () => { S.msgFormation = b.dataset.msgFq === '1'; S.msgArch = false; viewMessages(); }; });
      el.querySelectorAll('a.conv').forEach(a => { const x = tout.find(y => String(y.id) === String(a.getAttribute('href').split('/').pop())); const nm = a.querySelector('.nm'); if (x && Number(x.formation_ouvertes) > 0 && nm) nm.insertAdjacentHTML('afterend', '<span class="badge o" style="margin-left:6px;flex:none">🎓 À traiter</span>'); });
      el.querySelectorAll('[data-msg-onglet]').forEach(b => { b.onclick = () => { S.msgOnglet = b.dataset.msgOnglet; viewMessages(); }; });
      el.querySelectorAll('[data-msg-modeles]').forEach(b => { b.onclick = () => { if (window.MessagesAuto) MessagesAuto.ouvrir(); }; });
      el.querySelectorAll('[data-msg-arch]').forEach(b => { b.onclick = () => { S.msgArch = b.dataset.msgArch === '1'; S.msgTheme = ''; S.msgFormation = false; viewMessages(); }; });
      el.querySelectorAll('[data-msg-theme]').forEach(b => { b.onclick = () => { S.msgTheme = b.dataset.msgTheme; viewMessages(); }; });
      el.querySelectorAll('[data-cmore]').forEach(b => { b.onclick = e => { e.preventDefault(); e.stopPropagation(); const x = tout.find(y => String(y.id) === b.dataset.cmore); if (x) convActions({ id: x.id, avec_nom: x.avec_nom, archive: !!x.archive, theme: x.archive_dossier || '' }, viewMessages); }; });
    } catch (e) { el.innerHTML = `<div class="empty"><b>Messagerie indisponible</b>${esc(e.message)}</div>`; }
  }
  /* ---------- archivage par thème et suppression d'une conversation (2026-10-08, demande explicite) ----------
     Mêmes routes que messagerie.html : PATCH /api/conversations/:id/archive (désarchive si déjà archivée), GET …/archive-dossiers (thèmes déjà
     créés), DELETE /api/conversations/:id (suppression de CÔTÉ UTILISATEUR : l'autre personne garde la conversation). Un « thème » est un nom
     libre, propre à chaque personne, créé en archivant. */
  function paneMore(fn) { const b = $('#pane-more'); if (!b) return; b.hidden = false; b.onclick = fn; }
  function convActions(c, apres) {
    const close = openSheet(`<h3 style="margin:0 0 2px">${esc(c.avec_nom || 'Conversation')}</h3>${c.archive && c.theme ? `<p class="small muted" style="margin:0 0 6px">${ic('folder', 's')} Thème : ${esc(c.theme)}</p>` : ''}
      <div class="lst" style="margin-top:8px">
        ${c.archive
          ? `<button type="button" class="li" id="ca-un"><span class="ic">${ic('folder')}</span><span class="sp"><span class="t">Sortir des archives</span></span></button><button type="button" class="li" id="ca-theme"><span class="ic">${ic('swap')}</span><span class="sp"><span class="t">Changer de thème</span></span></button>`
          : `<button type="button" class="li" id="ca-arch"><span class="ic">${ic('folder')}</span><span class="sp"><span class="t">Archiver dans un thème</span><br><span class="d">Rangez-la dans un thème que vous créez</span></span></button>`}
        <button type="button" class="li" id="ca-del" style="color:#b91c1c"><span class="ic" style="color:#b91c1c">${ic('trash')}</span><span class="sp"><span class="t">Supprimer la conversation</span><br><span class="d">Elle disparaît de votre messagerie</span></span></button>
      </div>`);
    const un = $('#ca-un'), th = $('#ca-theme'), ar = $('#ca-arch');
    if (un) un.onclick = async () => { try { await api(`/api/conversations/${c.id}/archive`, { method: 'PATCH', body: {} }); close(); toast('Conversation sortie des archives'); apres && apres(); } catch (e) { toast(e.message, true); } };
    const choisir = () => { close(); choisirTheme(c, apres); };
    if (th) th.onclick = choisir; if (ar) ar.onclick = choisir;
    $('#ca-del').onclick = async () => {
      if (!confirm('Supprimer cette conversation ? Elle disparaît de votre messagerie ; l’autre personne la conserve.')) return;
      try { await api(`/api/conversations/${c.id}`, { method: 'DELETE' }); close(); toast('Conversation supprimée'); apres && apres(); } catch (e) { toast(e.message, true); }
    };
  }
  async function choisirTheme(c, apres) {
    let themes = []; try { themes = (await api('/api/conversations/archive-dossiers')).dossiers || []; } catch (e) { /* pas de thème existant */ }
    const close = openSheet(`<h3 style="margin:0 0 4px">${ic('folder', 's')} Archiver dans un thème</h3><p class="small muted" style="margin:0 0 8px">Choisissez un thème existant ou créez-en un. Seul vous le voyez.</p>
      ${themes.length ? `<div class="lst">${themes.map(t => `<button type="button" class="li" data-th="${esc(t)}"><span class="ic">${ic('folder')}</span><span class="sp"><span class="t">${esc(t)}</span></span></button>`).join('')}</div>` : ''}
      <label class="fl" for="th-new">Nouveau thème</label><input class="fi" id="th-new" maxlength="60" placeholder="Ex : Anciens partenaires, À suivre…" autocomplete="off">
      <button type="button" class="btn block" id="th-create" style="margin-top:10px" disabled>Créer le thème et archiver</button>
      <button type="button" class="btn out block" id="th-none" style="margin-top:8px">Archiver sans thème</button>`);
    const faire = async theme => {
      try {
        /* Changer de thème : la route bascule archivé/désarchivé, on sort d'abord de l'archive avant de ré-archiver dans le nouveau thème. */
        if (c.archive) await api(`/api/conversations/${c.id}/archive`, { method: 'PATCH', body: {} });
        const r = await api(`/api/conversations/${c.id}/archive`, { method: 'PATCH', body: { dossier: theme || '' } });
        close(); toast(r.dossier ? `Archivée dans « ${r.dossier} »` : 'Conversation archivée'); apres && apres();
      } catch (e) { toast(e.message, true); }
    };
    $$('[data-th]', $('#sheet')).forEach(b => { b.onclick = () => faire(b.dataset.th); });
    const inp = $('#th-new'), cr = $('#th-create');
    inp.oninput = () => { cr.disabled = !inp.value.trim(); };
    cr.onclick = () => faire(inp.value.trim()); $('#th-none').onclick = () => faire('');
  }
  /* Questions de formation liées à la conversation : le formateur les clôt ou les rouvre ; l'élève voit leur état. */
  function fqBarHtml(list) {
    const l = (list || []).slice(0, 3), plus = (list || []).length - l.length;
    return l.map(q => `<div style="padding:8px 14px;background:#eff6ff;border-bottom:1px solid #bfdbfe;font-size:12.5px;color:#1e3a5f;line-height:1.35"><b>🎓 ${[q.formation, q.module, q.lecon].filter(Boolean).map(esc).join(' › ')}</b>${q.extrait ? `<div style="font-style:italic;color:#475569">« ${esc(q.extrait)}${q.extrait.length >= 80 ? '…' : ''} »</div>` : ''}<div style="margin-top:4px;display:flex;gap:8px;align-items:center;flex-wrap:wrap"><span>${q.statut === 'ouverte' ? '🟠 À traiter' : '✅ Traitée'}</span>${q.en_tant_que === 'formateur' ? `<button type="button" class="btn out sm" data-fqs="${q.id}:${q.statut === 'ouverte' ? 'traitee' : 'ouverte'}" style="min-height:40px">${q.statut === 'ouverte' ? 'Marquer comme traitée' : 'Rouvrir'}</button>` : ''}</div></div>`).join('') + (plus > 0 ? `<div style="padding:6px 14px;font-size:12px;color:#475569;background:#eff6ff">+ ${plus} autre${plus > 1 ? 's' : ''} question${plus > 1 ? 's' : ''} de formation</div>` : '');
  }
  async function paneConv(id) {
    if (!S.me) { location.hash = '#/messages'; return; }
    setPane('Conversation', '<div class="sk skc" style="height:80px"></div>');
    /* module des cartouches de CV, chargé à la demande (aucune modification de m.html) */
    if (!window.CvCarte) await new Promise(res => { const sc = document.createElement('script'); sc.src = 'assets/cv-carte.js?v=20261012a'; sc.onload = sc.onerror = res; document.head.appendChild(sc); });
    /* Message sécurisé (2026-11-01) : module chargé à la demande, comme celui des cartouches de CV. */
    if (!window.MessageSecurise) await new Promise(res => { const sc = document.createElement('script'); sc.src = 'assets/message-securise.js?v=20261101c'; sc.onload = sc.onerror = res; document.head.appendChild(sc); });
    const render = async (scroll) => {
      let r; try { r = await api(`/api/conversations/${encodeURIComponent(id)}/messages`); } catch (e) { return setPane('Conversation', `<div class="empty"><b>Conversation inaccessible</b>${esc(e.message)}</div>`); }
      const autre = r.autre || {}; const msgs = r.messages || [];
      let last = '', html = '';
      msgs.forEach(m => {
        const d = dayLabel(m.created_at); if (d !== last) { html += `<div class="day">${esc(d)}</div>`; last = d; }
        const mine = Number(m.sender_id) === Number(S.me.id);
        if (m.type === 'securise' && window.MessageSecurise) { html += window.MessageSecurise.ligneTel(m, mine, S.convNames[id] || autre.nom || '', hhmm(m.created_at)); return; }
        let body;
        if (m.deleted) body = '<i style="opacity:.75">Message supprimé</i>';
        else {
          /* Pièce jointe (cliquable quand son adresse est connue) ET texte du message : avant, un fichier accompagné d'un texte n'affichait que son nom.
             CV partagé (2026-10-12) : le lien du CV devient une cartouche (aperçu, titre, « Ouvrir le CV ») avec un petit mot d'accompagnement. */
          let fj = null; try { fj = m.fichier_json ? JSON.parse(m.fichier_json) : null; } catch (e) { fj = null; }
          const cvc = window.CvCarte && m.contenu ? window.CvCarte.extraire(m.contenu) : null;
          const txt = cvc ? window.CvCarte.sansLien(m.contenu, cvc.url) : (m.contenu || '');
          const fichier = m.type && m.type !== 'text' ? (fj && fj.url ? `<a href="${attrUrl(fj.url)}" target="_blank" rel="noopener" style="display:block;font-weight:700;margin-bottom:4px">📎 ${esc(fj.nom || m.fichier_nom || 'Fichier')}</a>` : `<div style="margin-bottom:4px">📎 ${esc(m.fichier_nom || m.type)}</div>`) : '';
          body = fichier + (txt ? `<div>${esc(txt)}</div>` : '') + (cvc ? window.CvCarte.html(cvc, { expediteur: S.convNames[id] || autre.nom || '', moi: mine }) : '');
        }
        html += `<div class="b ${mine ? 'out' : 'in'}">${body}<time>${esc(hhmm(m.created_at))}</time></div>`;
      });
      const list = $('#chat'); const atBottom = !list || (list.parentNode.scrollHeight - list.parentNode.scrollTop - list.parentNode.clientHeight < 120);
      if (!list) {
        setPane(S.convNames[id] || autre.nom || 'Conversation', `<div id="fqbar"></div><div class="chat" id="chat">${html || '<div class="empty"><b>Aucun message</b>Écrivez le premier message.</div>'}</div>`, null, true);
        mountComposer(id, render);
        const cv = r.conversation || {}, moi1 = Number(cv.user1_id) === Number(S.me.id);
        paneMore(() => convActions({ id, avec_nom: S.convNames[id] || autre.nom || '', archive: !!(moi1 ? cv.archive_u1 : cv.archive_u2), theme: (moi1 ? cv.archive_dossier_u1 : cv.archive_dossier_u2) || '' }, () => { location.hash = '#/messages'; }));
      } else { list.innerHTML = html; }
      const fqb = $('#fqbar');
      if (fqb) {
        fqb.innerHTML = fqBarHtml(r.questions_formation);
        fqb.querySelectorAll('[data-fqs]').forEach(b => { b.onclick = async () => { const [qid, st] = b.dataset.fqs.split(':'); b.disabled = true; try { await api('/api/formation-questions/' + qid, { method: 'PATCH', body: { statut: st } }); toast(st === 'traitee' ? 'Question marquée comme traitée' : 'Question rouverte'); render(false); } catch (e) { toast(e.message, true); b.disabled = false; } }; });
      }
      if (window.CvCarte && $('#chat')) window.CvCarte.hydrater($('#chat'));
      if (window.MessageSecurise && $('#chat')) window.MessageSecurise.lier($('#chat'), () => render(false), { lienDsId: 'm.html#/confidentialite' });
      const body = $('.pbody'); if (body && (scroll || atBottom)) body.scrollTop = body.scrollHeight;
    };
    await render(true);
    clearInterval(S.chatTimer); S.chatTimer = setInterval(() => { if (S.pane && S.pane.k === 'conv') render(false); else clearInterval(S.chatTimer); }, 8000);
  }
  function mountComposer(id, rerender) {
    const ms = !!window.MessageSecurise;   // cadenas « message sécurisé » (2026-11-01) : absent si le module n'a pas pu se charger
    const f = $('#pane-foot'); f.innerHTML = `<div class="ms-tel" style="width:100%">${ms ? '<div id="ms-bandeau" hidden style="margin:8px 10px 0"></div>' : ''}<form class="composer" style="width:100%;border:none;background:none">${ms ? '<button type="button" id="ms-lock"></button>' : ''}<textarea id="msg" rows="1" placeholder="Votre message…" aria-label="Votre message"></textarea><button class="send" aria-label="Envoyer" disabled>${ic('send')}</button></form></div>`;
    const ta = $('#msg'), btn = $('.send', f);
    const secu = ms ? window.MessageSecurise.brancherComposeur({ bouton: $('#ms-lock', f), bandeau: $('#ms-bandeau', f), champ: ta, envoi: null }) : null;
    ta.oninput = () => { btn.disabled = !ta.value.trim(); ta.style.height = 'auto'; ta.style.height = Math.min(120, ta.scrollHeight) + 'px'; };
    $('form', f).onsubmit = async ev => {
      ev.preventDefault(); const t = ta.value.trim(); if (!t) return; btn.disabled = true;
      try {
        if (secu && secu.actif()) { await window.MessageSecurise.envoyer(id, t); secu.reinitialiser(); toast('Message sécurisé envoyé'); }
        else await api(`/api/conversations/${encodeURIComponent(id)}/messages`, { method: 'POST', body: { contenu: t } });
        ta.value = ''; ta.style.height = 'auto'; await rerender(true); if (window.DaNotifInvite) window.DaNotifInvite.proposer(S.me, { contexte: 'message' });
      }
      catch (e) { toast(e.message, true); btn.disabled = false; }
    };
  }

  /* ============================================================
     BOUTIQUES
     ============================================================ */
  function viewBoutiques() {
    const el = $('#t-boutiques');
    el.innerHTML = `<div class="search">${ic('search', 's')}<input id="bq" type="search" placeholder="Rechercher une boutique…" aria-label="Rechercher une boutique" value="${esc(S.boutiques.q)}"></div><div id="bt-bar"></div><div class="small muted" id="bt-count" style="margin:0 4px 10px"></div>${pubSlot('vitrine_section')}<div id="bt-list"></div>`;
    let t; $('#bq').oninput = e => { clearTimeout(t); t = setTimeout(() => { S.boutiques.q = e.target.value.trim(); paintBoutiques(); }, 200); };
    if (!S.boutiques.loaded) loadBoutiques(); else paintBoutiques();
  }
  function drawBtBar() {
    const bar = $('#bt-bar'); if (!bar) return; S.boutiques.f = S.boutiques.f || {}; const defs = btFilterDefs();
    bar.innerHTML = filterBar(defs, S.boutiques.f, 'bt'); bindFilterBar(bar, defs, S.boutiques.f, 'bt', () => { drawBtBar(); paintBoutiques(); });
  }
  async function loadBoutiques() {
    const l = $('#bt-list'); l.innerHTML = '<div class="sk skc"></div><div class="sk skc"></div>';
    try { const r = await api('/api/vitrines'); S.boutiques.items = r.vitrines || []; S.boutiques.maintenance = !!r.en_maintenance; S.boutiques.loaded = true; paintBoutiques(); }
    catch (e) { l.innerHTML = `<div class="empty"><b>Impossible de charger les boutiques</b>${esc(e.message)}<br><br><button class="btn sm" id="retry">Réessayer</button></div>`; $('#retry').onclick = loadBoutiques; }
  }
  /* Aperçu des prix d'une boutique (2026-10-13) : « 12 articles · de 5 € à 60 € ». Pas de lien vers le profil ici : en Boutiques, on regarde la boutique ; le profil se consulte depuis l'Annuaire. */
  function prixBoutique(n, devise) {
    if (n == null || !(Number(n) > 0)) return 'Sur demande';
    try { return new Intl.NumberFormat('fr-FR', { style: 'currency', currency: (devise || 'EUR').toUpperCase(), maximumFractionDigits: Number(n) % 1 ? 2 : 0 }).format(Number(n)); }
    catch (e) { return Number(n) + ' ' + (devise || '€'); }
  }
  function apercuPrixBoutique(v) {
    const a = v.apercu_prix; if (!a || !a.nb_articles) return '';
    const fourchette = a.prix_min == null ? 'Prix sur demande' : (a.prix_min === a.prix_max ? prixBoutique(a.prix_min, a.devise) : 'de ' + prixBoutique(a.prix_min, a.devise) + ' à ' + prixBoutique(a.prix_max, a.devise));
    return `<div class="small" style="padding:0 14px 8px"><b>${a.nb_articles} article${a.nb_articles > 1 ? 's' : ''}</b> <span class="muted">· ${esc(fourchette)}</span></div>`;
  }
  /* Maintenance générale des boutiques (2026-11-02, demande explicite) : l'affiche remplace recherche, filtres et liste. */
  function afficherMaintenanceBoutiques(l) {
    ['.search', '#bt-bar', '#bt-count'].forEach(sel => { const e = $(sel, $('#t-boutiques')); if (e) e.style.display = 'none'; });
    const dis = "font-family:'Bodoni Moda',Didot,Georgia,serif;font-weight:500";
    l.innerHTML = `<div style="text-align:center;padding:36px 16px 44px;border-radius:16px;background:radial-gradient(ellipse 80% 50% at 50% 30%,rgba(63,123,255,.16),transparent 70%),linear-gradient(180deg,#0B1226,#060A14)">
      <div style="width:76px;height:76px;margin:0 auto 22px;border-radius:50%;display:grid;place-items:center;border:1px solid rgba(227,192,110,.28);background:radial-gradient(circle at 50% 35%,rgba(227,192,110,.18),rgba(227,192,110,.03) 70%)"><svg viewBox="0 0 24 24" width="36" height="36" fill="none" stroke="#E3C06E" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14.7 6.3a4 4 0 0 0-5.4 5.4L3.5 17.5a1.8 1.8 0 0 0 2.5 2.5l5.8-5.8a4 4 0 0 0 5.4-5.4l-2.6 2.6-2.4-.6-.6-2.4 2.6-2.6z"/></svg></div>
      <div style="margin:0 0 14px;font-size:11.5px;font-weight:700;letter-spacing:.24em;text-transform:uppercase;color:#E3C06E">Boutiques Diaspo&#39;Actif</div>
      <h1 style="margin:0;${dis};font-size:31px;line-height:1.14;color:#F4F6FC">Nos boutiques sont actuellement en <em style="font-style:italic;color:#E3C06E">maintenance</em></h1>
      <div style="width:100px;height:1px;margin:26px auto;background:linear-gradient(90deg,transparent,#E3C06E,transparent)"></div>
      <div style="${dis};font-size:23px;color:#E3C06E;margin:0 0 6px">Revenez très vite !</div>
      <p style="margin:0;font-size:15px;line-height:1.6;color:#A9B4CC">Nous vous tenons informés de la réouverture.</p>
      <p style="margin:28px 0 0;padding:16px;border:1px solid rgba(227,192,110,.28);border-radius:14px;background:rgba(255,255,255,.04);font-size:15px;line-height:1.6;color:#E8ECF6">Nous vous préparons le meilleur de ce que <b style="color:#E3C06E">l&#39;Afrique et la diaspora</b> peuvent offrir.</p>
      <p style="margin:28px 0 10px;font-size:13px;color:#A9B4CC">Vous pouvez nous contacter à :</p>
      <a href="mailto:contact@diaspoactif.com" style="display:inline-block;padding:13px 22px;border-radius:999px;background:linear-gradient(135deg,#F3DC9B,#E3C06E 40%,#B9893A);color:#1A1305!important;font-weight:700;font-size:15px;text-decoration:none">contact@diaspoactif.com</a>
    </div>`;
  }
  function paintBoutiques() {
    const l = $('#bt-list'); if (!l) return;
    if (S.boutiques.maintenance) return afficherMaintenanceBoutiques(l);
    S.boutiques.f = S.boutiques.f || {}; drawBtBar();
    const q = S.boutiques.q.toLowerCase();
    const a = S.boutiques.items.filter(v => btMatch(v) && (!q || [v.boutique_nom, v.nom, v.domaine, v.ville, v.pays, v.slogan].join(' ').toLowerCase().includes(q)));
    $('#bt-count').textContent = a.length ? `${a.length} boutique${a.length > 1 ? 's' : ''}` : '';
    if (!a.length) { l.innerHTML = `<div class="empty"><div class="ei">${ic('shop', 'l')}</div><b>Aucune boutique</b>Modifiez votre recherche ou retirez un filtre.</div>`; return; }
    l.innerHTML = a.map(v => {
      const nm = v.boutique_nom || v.nom; const prods = (v.produits_vedettes || []).slice(0, 3);
      const desc = strip(v.boutique_description || v.description || v.slogan || '');
      /* Catégories visibles (2026-10-13, demande explicite : "il n'y a rien qui me permettrait
         de savoir dans quelle catégorie est cette boutique") — type + jusqu'à 3 domaines, en
         badges distincts de la ligne ville/pays (jusqu'ici le domaine était noyé en texte brut,
         collé à la localisation). Même parité que la carte ordinateur (renderVitrineCard). */
      const cats = [v.domaine, ...(v.domaines_secondaires || [])].filter(Boolean).slice(0, 3);
      const tagsHtml = (v.type || cats.length) ? `<div class="tags" style="margin:4px 0 0">${v.type ? `<span class="badge">${esc(v.type)}</span>` : ''}${cats.map(c => `<span class="badge o">${esc(c)}</span>`).join('')}</div>` : '';
      const open = !!(S.boutiques.open && S.boutiques.open[v.id]);
      return `<article class="card shop"><div class="top"><div class="lg">${v.logo_url ? `<img src="${attrUrl(v.logo_url)}" alt="" onerror="this.remove()">` : esc(initials(nm))}</div>
        <div class="sp"><div class="nm">${esc(nm)}</div><div class="small muted ell">${esc([v.ville, v.pays].filter(Boolean).join(', '))}</div>${tagsHtml}${v.certif || v.organisation_verifiee ? `<span class="badge g" style="margin-top:4px">${ic('check', 's')} Vérifiée</span>` : ''}</div></div>
        ${desc ? `<div class="txt small${open ? ' open' : ''}" data-desc style="padding:0 14px 4px">${esc(desc)}</div><div class="shop-links"><button type="button" class="lnk" data-more data-shop="${esc(v.id)}" hidden aria-expanded="${open}">${open ? 'Voir moins ▴' : 'Voir plus ▾'}</button></div>` : ''}
        ${apercuPrixBoutique(v)}
        ${prods.length ? `<div class="prods">${prods.map(p => `<a class="p" href="${p.id ? '#/produit/' + encodeURIComponent(p.id) : '#/boutique/' + encodeURIComponent(v.id)}" style="color:inherit;text-decoration:none"><div class="ph">${p.photo ? `<img src="${attrUrl(p.photo)}" alt="" loading="lazy" onerror="this.remove()">` : ic('shop')}</div><div class="pn ell">${esc(p.nom)}</div><div class="pp">${esc(prixBoutique(p.prix, p.devise))}</div></a>`).join('')}</div>` : ''}
        <div class="ft row"><a class="btn block sm sp" href="#/boutique/${encodeURIComponent(v.id)}">Voir la boutique</a></div></article>`;
    }).join('');
    /* « Voir plus » n'apparaît que si la description dépasse 2 lignes (même règle que l'Annuaire, ligne ~1036). */
    $$('[data-desc]', l).forEach(d => { const b = d.parentNode.querySelector('[data-more]'); if (b && (d.classList.contains('open') || d.scrollHeight > d.clientHeight + 2)) b.hidden = false; });
  }

  /* ============================================================
     MOI — menu réduit pour téléphone
     ============================================================ */
  /* ============================================================
     ACCUEIL — reprend l'accueil général du site, version téléphone
     ============================================================ */
  S.home = { loaded: false };
  const ytId = u => { const m = /(?:youtu\.be\/|v=|embed\/|shorts\/)([\w-]{11})/.exec(String(u || '')); return m ? m[1] : null; };
  const fmtDuree = s => { s = Number(s) || 0; if (!s) return ''; return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
  function money(n, dev) {
    try { return new Intl.NumberFormat('fr-FR', { style: 'currency', currency: dev || 'EUR', maximumFractionDigits: 0 }).format(Number(n) || 0); }
    catch (e) { return (Number(n) || 0) + ' ' + (dev || '€'); }
  }
  function videoThumb(v) {
    if (v.miniature_url) return `<img src="${attrUrl(v.miniature_url)}" alt="" loading="lazy">`;
    const y = v.type_source === 'youtube' ? ytId(v.url) : null;
    if (y) return `<img src="https://img.youtube.com/vi/${y}/mqdefault.jpg" alt="" loading="lazy">`;
    if (v.type_source === 'bientot') return '<img src="assets/videos-bientot-disponible.jpg" alt="Bientôt disponible" loading="lazy" style="object-fit:contain;background:#EEF2F8">';
    return `<span style="font-size:34px">${esc(v.icone || '🎬')}</span>`;
  }
  function videoCard(v, wide) {
    const bientot = v.type_source === 'bientot';
    return `<a class="vcard${wide ? ' wide' : ''}" href="#/video/${v.id}"><div class="vth">${videoThumb(v)}${bientot ? '<span class="vd" style="background:var(--orange-d)">Bientôt</span>' : (v.duree_secondes ? `<span class="vd">${fmtDuree(v.duree_secondes)}</span>` : '')}${bientot ? '' : '<span class="vp">▶</span>'}${bientot ? '' : `<button type="button" class="vsh" data-share-tuto="${esc(v.id)}" aria-label="Partager ce tuto">${ic('share', 's')}</button>`}</div><div class="vt">${esc(v.titre)}</div>${v.categorie ? `<div class="small muted">${esc(v.categorie)}</div>` : ''}</a>`;
  }
  /* Films animés de la plateforme (2026-10-10) : ce sont désormais de vraies vidéos de la rubrique (type_source 'film', gérées comme les autres) —
     leur carte vient de l'API. Seul le lecteur diffère : le film (voix, musique, sous-titres) s'ouvre dans une fenêtre, chargé seulement au toucher. */
  /* Lecture automatique + écran de fin « Accueil / Créer mon compte » (2026-10-14) : voir assets/tuto-lecture.js. */
  const optsLecture = () => ({ accueil: '#/accueil', inscription: 'inscription.html', autres: '#/videos', connecte: () => !!S.me });
  let filmPromesse = null;
  document.addEventListener('click', e => {
    const a = e.target.closest && e.target.closest('[data-film-inscription]'); if (!a) return;
    e.preventDefault();
    if (window.TutoLecture) { window.TutoLecture.ouvrirFilm(a.dataset.filmInscription === 'court' ? 'court' : a.dataset.filmInscription === 'flash' ? 'flash' : a.dataset.filmInscription === 'telephone' ? 'telephone' : a.dataset.filmInscription === 'businessplan' ? 'businessplan' : a.dataset.filmInscription === 'fiche' ? 'fiche' : 'long', optsLecture()); return; }
    if (!filmPromesse) filmPromesse = window.InscriptionFilm ? Promise.resolve() : new Promise((ok, ko) => { const sc = document.createElement('script'); sc.src = 'assets/inscription-film.js?v=19'; sc.onload = ok; sc.onerror = () => { filmPromesse = null; ko(new Error('film')); }; document.head.appendChild(sc); });
    filmPromesse.then(() => window.InscriptionFilm.ouvrir(a.dataset.filmInscription === 'court' ? { version: 'court' } : a.dataset.filmInscription === 'flash' ? { version: 'flash' } : a.dataset.filmInscription === 'telephone' ? { version: 'telephone' } : a.dataset.filmInscription === 'businessplan' ? { version: 'businessplan' } : a.dataset.filmInscription === 'fiche' ? { version: 'fiche' } : undefined)).catch(() => { location.href = a.getAttribute('href') || 'inscription.html'; });
  });
  const miniCard = (href, photo, nom, sub, round) => `<a class="mc" href="${href}"><div class="av big" style="border-radius:${round ? '50%' : '16px'};margin:0 auto 8px">${photo ? `<img src="${attrUrl(photo)}" alt="" loading="lazy" onerror="this.remove()">` : esc(initials(nom))}</div><div class="mn">${esc(nom)}</div>${sub ? `<div class="small muted ell">${esc(sub)}</div>` : ''}</a>`;
  const SEC_ICONS = { 'home-actus': 'fil', 'home-honneur': 'star', 'home-troph': 'star', 'home-videos': 'play', 'home-init': 'heart', 'home-shops': 'shop', 'home-temo': 'comment', 'home-part': 'people' };
  const secHead = (titre, icone, more) => `<div class="sec"><h2 class="sec-t"><span class="sic">${ic(icone || 'star')}</span><span>${esc(titre)}</span></h2>${more || ''}</div>`;
  const homeBlock = (id, titre, html, more, sub) => { const el = $('#' + id); if (!el || !html) return; el.innerHTML = secHead(titre, SEC_ICONS[id], more) + (sub ? `<p class="sec-sub">${esc(sub)}</p>` : '') + html; };

  function viewAccueil() {
    const el = $('#t-accueil');
    if (S.home.loaded && $('#home-actus', el)) return;
    S.home.loaded = true;
    el.innerHTML = `<div id="home-pubrapide"></div>${pubSlot('homepage_top')}<div id="home-legal"></div><div id="home-prem-rappel"></div><div id="home-annonce"></div><div id="home-honneur"></div><div id="home-videos"></div>${pubSlot('between_videos')}
      <div class="card hero"><div class="pad"><div class="small" style="font-weight:700;color:var(--orange-d)">🌍 Réseau diaspora mondial</div>
        <h2 style="margin:6px 0 8px;font-size:20px;line-height:1.25">Connecter les diasporas, valoriser les talents, accélérer le développement des territoires.</h2>
        <p class="muted small" style="margin:0 0 12px">Des passerelles entre pays d’origine et pays d’accueil, grâce aux compétences, projets, organisations et initiatives portés par les diasporas du monde entier.</p>
        <div class="row" style="flex-wrap:wrap;gap:8px">${S.me ? '' : '<a class="btn sm" href="inscription.html">Créer un compte</a>'}<a class="btn sm out" href="#/annuaire">Explorer l’annuaire</a></div></div></div>
      <div class="card promo-or"><div class="pad">
        <span class="badge po-badge">⭐ Offre exceptionnelle</span>
        <h3 style="margin:8px 0 6px;font-size:18px">3 mois de Premium offerts à toute la diaspora</h3>
        <p class="muted small" style="margin:0 0 10px">Diaspo’Actif vous invite à découvrir la plateforme : créez votre boutique en ligne, mettez en avant votre activité, partagez votre expérience, gérez votre association.</p>
        <div class="tags" style="margin:0 0 10px"><span class="badge">📅 Du 3 oct. 2026 au 3 janv. 2027</span></div>
        <div class="small po-note">Pour les nouveaux inscrits après le <b>13 décembre 2026</b>, l’offre passe à 3 semaines de Premium : profitez-en tant que c’est encore 3 mois pour tous.</div>
        <div class="row" style="flex-wrap:wrap;gap:8px">${S.me ? '' : '<a class="btn sm navy" href="inscription.html">Créer un compte</a>'}<a class="btn sm out" href="#/annuaire">Visiter la plateforme</a><button class="btn sm out" id="promo-prem-share">📤 Partager</button></div>
        <div class="small muted" style="margin-top:10px">🛡️ Partager cette offre fait progresser votre indice de fiabilité.</div>
      </div></div>
      <div class="mapcard"><canvas id="home-map" role="img" aria-label="Carte animée des déplacements des diasporas dans le monde"></canvas><div class="maplegend"><span><i style="background:#F59E0B;box-shadow:0 0 6px #F59E0B"></i>Pays d’origine</span><span><i style="background:#4A90D9;box-shadow:0 0 6px #4A90D9"></i>Pays de résidence</span></div></div>
      <div class="card"><div class="pad"><h2 class="sec-t sec-in"><span class="sic">${ic('star')}</span><span>Pourquoi Diaspo’Actif ?</span></h2>
        <p style="margin:0 0 10px">La diaspora africaine est un levier de développement majeur, mais ses initiatives restent dispersées, invisibles, sans réseau. Diaspo’Actif change ça.</p>
        <div class="tags" style="margin:0"><span class="badge">👥 Rassembler les talents</span><span class="badge">🗂️ Organiser les initiatives</span><span class="badge">🚀 Mobiliser pour un impact durable</span></div></div></div>
      <div id="home-actus"></div><div id="home-troph"></div><div id="home-shops"></div>${pubSlot('vitrine_section')}<div id="home-temo"></div><div id="home-part"></div>`;
    loadHome(); legalRappelAccueil(); premiumRappelAccueil();
    /* Bouton bordeaux « Publier » (2026-11-29) : photo, vidéo, article, Réel — assets/m-publier-rapide.js (chargé après ; il se monte lui-même s'il arrive plus tard). */
    if (window.MMods && window.MMods.publierRapide) window.MMods.publierRapide.monter($('#home-pubrapide'));
    const promoShareBtn = $('#promo-prem-share');
    if (promoShareBtn) promoShareBtn.onclick = () => partagerLien(location.origin + '/', 'Diaspo’Actif — 3 mois de Premium offerts à toute la diaspora');
    if (window.MMap) { if (S.home.stopMap) S.home.stopMap(); S.home.stopMap = window.MMap.mount($('#home-map')); }
  }
  function loadHome() {
    const safe = fn => fn().catch(() => { });
    safe(actusInit);
    safe(async () => {
      const a = ((await api('/api/annonces-officielles/actives')).annonces || [])[0]; if (!a) return;
      $('#home-annonce').innerHTML = `<div class="card">${a.image_url ? mediaBlock(a.image_url, { alt: a.titre }) : ''}<div class="pad"><span class="badge o">Annonce officielle</span><h3 style="margin:8px 0 4px;font-size:18px">${esc(a.titre)}</h3>${a.accroche ? `<p class="muted" style="margin:0 0 8px">${esc(strip(a.accroche))}</p>` : ''}${a.evenement_id ? `<a class="btn sm" href="#/evenement/${a.evenement_id}">Voir l’événement</a>` : ''}</div></div>`;
    });
    safe(async () => {
      const l = (await api('/api/honneur/laureats')).laureats || []; if (!l.length) return;
      /* Cartes riches (2026-10-14, demande explicite) : type, domaines, description et actions S'abonner / Adhérer / Soutenir — mêmes boutons et mêmes règles
         que les cartes de l'annuaire (gestionnaires data-follow, data-adh, data-sup plus bas ; le serveur décide de « Soutenir » via hydraterSoutienM). */
      const honneurCarte = x => {
        const ini = x.categorie === 'initiative' && x.initiative_id;
        const href = ini ? '#/profil/i/' + x.initiative_id : '#/profil/' + x.user_id;
        const fid = ini ? x.initiative_id : x.user_id, kind = ini ? 'initiative' : 'user';
        const propre = !!(S.me && Number(S.me.id) === Number(x.user_id));
        const doms = (x.domaines || []).slice(0, 2).map(domLabel);
        const tags = (x.type ? `<span class="badge">${esc(x.type)}</span>` : '') + doms.map(d => `<span class="badge g">${esc(d)}</span>`).join('');
        const acts = propre ? '' : `<button type="button" class="btn sm out" style="flex:0 0 auto;max-width:100%;white-space:normal" data-follow="${fid}" data-kind="${kind}" data-on="0">${ic('bell', 's')} S’abonner</button>`
          + (ini && x.adhesions_ouvertes ? `<button type="button" class="btn sm navy" style="flex:0 0 auto;max-width:100%;white-space:normal" data-adh="${x.initiative_id}" data-nom="${esc(x.nom)}">${ic('people', 's')} Adhérer</button>` : '')
          + (ini ? `<button type="button" class="btn sm" style="flex:0 0 auto;max-width:100%;white-space:normal" data-sup="${x.user_id}" hidden>${ic('heart', 's')} Soutenir</button>` : '');
        return `<article class="card" style="width:272px;padding:14px;text-align:center;position:relative"><a href="${esc(href)}" style="display:block;color:inherit;text-decoration:none"><div class="av big" style="border-radius:${ini ? '16px' : '50%'};margin:0 auto 8px">${x.photo_url ? `<img src="${attrUrl(x.photo_url)}" alt="" loading="lazy" onerror="this.remove()">` : esc(initials(x.nom))}</div>
          <div class="nm" style="font-weight:700;font-size:16px;line-height:1.2">${esc(x.nom)}</div><div class="muted small" style="margin-top:2px">${ini ? 'Initiative' : 'Membre'}${x.ville ? ' · ' + esc(x.ville) : ''}</div></a>
          ${tags ? `<div class="tags" style="justify-content:center;margin:8px 0 0">${tags}</div>` : ''}
          ${x.description ? `<p class="muted small" style="margin:8px 2px 0;display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden">${esc(x.description)}</p>` : ''}
          <div class="ann-act2" style="margin-top:10px"><a class="btn sm block" href="${esc(href)}">${ic('user', 's')} Voir le profil</a></div>
          ${acts ? `<div class="ann-act3" style="display:flex;flex-wrap:wrap;gap:6px;margin-top:8px;justify-content:center;overflow:visible">${acts}</div>` : ''}</article>`;
      };
      homeBlock('home-honneur', 'Comptes à l’honneur', `<div class="hs" style="align-items:stretch">${l.map(honneurCarte).join('')}</div>`);
      const zone = $('#home-honneur'); if (zone) { hydraterAdhesionsM(zone); hydraterSoutienM(zone); }
    });
    safe(async () => {
      let v = []; try { v = (await api('/api/videos-tutoriels?limit=20')).videos || []; } catch (e) { /* le film d'inscription reste affiché */ }
      homeBlock('home-videos', 'Tutoriels vidéo', `<div class="hs">${v.map(x => videoCard(x)).join('')}</div>`, '<a href="#/videos" class="sec-more">Tout voir ›</a>', 'Apprenez à utiliser Diaspo’Actif en quelques minutes.');
    });
    /* Trophée de la Diaspora — « Prochainement » (2026-10-09) : occupe l'emplacement de l'ancien bloc « Initiatives à découvrir »
       (même place que sur l'accueil ordinateur, index.html). À remplacer par les comptes mis à l'honneur une fois le premier cycle clos. */
    homeBlock('home-troph', 'Trophée de la Diaspora', `<div class="card" style="box-shadow:0 0 0 2px #E7B93C,0 8px 22px rgba(231,185,60,.28)"><img src="assets/trophee-diaspora-affiche.webp" alt="Trophée de la Diaspora — les comptes les plus actifs sont récompensés" loading="lazy" style="width:100%;height:auto;display:block;border-radius:14px 14px 0 0"><div class="pad">
        <h3 style="margin:0 0 6px;font-size:17px">Les comptes les plus actifs seront mis à l’honneur</h3>
        <p style="margin:0 0 10px">Prochainement, ici seront affichés les comptes les plus actifs de notre plateforme. Publiez, échangez, participez : votre compte pourrait être le prochain.</p>
        <div class="small" style="font-weight:700;margin:0 0 4px">Pour en faire partie</div>
        <ul style="margin:0 0 10px;padding-left:18px"><li>Être actif régulièrement : publications, échanges avec la communauté, événements et comptes-rendus, réseau.</li><li>Avoir un profil soigné et une activité fiable.</li></ul>
        <div class="small" style="background:#FFF8E1;border:1.5px solid #E3B84A;border-radius:12px;padding:10px 12px;color:#5c4200"><b>Premium :</b> pendant la période de gratuité de Premium (jusqu’au 13 décembre 2026), le statut Premium n’est pas pris en compte. Passé ce délai, il le sera à nouveau.</div></div></div>`, '', 'Prochainement');
    safe(async () => {
      const l = ((await api('/api/vitrines')).vitrines || []).slice(0, 10); if (!l.length) return;
      homeBlock('home-shops', 'Boutiques de la diaspora', `<div class="hs">${l.map(v => miniCard('#/boutique/' + encodeURIComponent(v.id), v.logo_url, v.boutique_nom || v.nom, [v.ville, v.pays].filter(Boolean).join(', '))).join('')}</div>`, '<a href="#/boutiques" class="sec-more">Toutes ›</a>');
    });
    safe(async () => {
      const l = (await api('/api/temoignages/public?limit=8')).temoignages || []; if (!l.length) return;
      homeBlock('home-temo', 'Ils ont rejoint Diaspo’Actif', `<div class="hs">${l.map(t => `<div class="card tm"><div class="pad">${t.note ? `<div style="color:#f59e0b;letter-spacing:2px">${'★'.repeat(t.note)}${'☆'.repeat(5 - t.note)}</div>` : ''}<p style="margin:6px 0 8px">« ${esc(String(t.description || '').slice(0, 200))}${String(t.description || '').length > 200 ? '…' : ''} »</p><div class="small"><b>${esc(t.nom_affichage || 'Membre')}</b>${t.pays_utilisateur ? ' · ' + esc(t.pays_utilisateur) : ''}</div></div></div>`).join('')}</div>`);
    });
    safe(async () => {
      const l = (await api('/api/partenaires/carousel?limit=12')).partenaires || []; if (!l.length) return;
      homeBlock('home-part', 'Partenaires officiels', `<div class="hs">${l.map(p => miniCard('#/profil/' + encodeURIComponent(p.user_id), p.photo_url, [p.prenom, p.nom].filter(Boolean).join(' ') || p.nom, (p.domaines_expertise || []).slice(0, 2).join(' · '), true)).join('')}</div>`);
    });
  }

  /* ---------- tutoriels vidéo ---------- */
  async function paneVideos() {
    setPane('Tutoriels vidéo', '<div class="sk skc"></div>');
    let r; try { r = await api('/api/videos-tutoriels'); } catch (e) { return setPane('Tutoriels vidéo', `<div class="empty"><b>Indisponible</b>${esc(e.message)}</div>`); }
    const vids = r.videos || [], cats = [...new Set(vids.map(v => v.categorie).filter(Boolean))]; let cat = '';
    const draw = () => {
      const l = vids.filter(v => !cat || v.categorie === cat);
      setPane('Tutoriels vidéo', `${cats.length ? `<div class="chips"><button class="chip ${cat ? '' : 'on'}" data-c="">Toutes</button>${cats.map(c => `<button class="chip ${cat === c ? 'on' : ''}" data-c="${esc(c)}">${esc(c)}</button>`).join('')}</div>` : ''}
        ${l.length ? `<div class="vgrid">${l.map(v => videoCard(v, true)).join('')}</div>` : `<div class="empty"><div class="ei">${ic('fil', 'l')}</div><b>Aucune vidéo</b>Les tutoriels arrivent bientôt.</div>`}`);
      $$('#pane-body .chip').forEach(b => b.onclick = () => { cat = b.dataset.c; draw(); });
    };
    draw();
  }
  /* Partager un tuto (2026-10-12, demande explicite) : aperçu de la cartouche (affiche + « <nom du compte> vous invite à voir le tuto … »),
     publication sur le fil (compte connecté) puis partage du lien de la publication (aperçu image + texte sur WhatsApp). */
  async function partagerTuto(id) {
    let d;
    try { d = await api('/api/videos-tutoriels/' + encodeURIComponent(id) + '/partager'); }
    catch (e) { return toast(e.message || 'Ce tuto n’est pas disponible.', true); }
    const c = d.carte;
    let lien = location.origin + '/videos-tutoriels.html?v=' + encodeURIComponent(c.id);
    const texte = d.texte || `Découvrez le tuto « ${c.titre} » sur Diaspo’Actif`;
    const close = openSheet(`<h3 style="margin:0 0 10px">Partager ce tuto</h3>
      <div class="card" style="margin-bottom:12px;overflow:hidden">${c.image ? mediaBlock(c.image, { alt: c.titre }) : ''}<div class="pad"><b>${esc(texte)}</b></div></div>
      <div id="tp-info" class="small muted" style="margin:0 0 8px" role="status"></div>
      ${d.connecte ? `<button type="button" class="btn block" id="tp-fil">Publier sur mon fil</button>`
        : `<a class="btn block" href="login.html?redirect=${encodeURIComponent('/m.html')}">Se connecter pour publier sur mon fil</a>`}
      <button type="button" class="btn out block" id="tp-lien" style="margin-top:8px">${ic('share', 's')} Envoyer le lien (WhatsApp…)</button>
      ${d.connecte ? `<button type="button" class="btn out block" id="tp-mail" style="margin-top:8px">✉️ Envoyer par e-mail (titre, affiche, durée)</button>
      <div id="tp-mailbox" hidden style="margin-top:8px"><input type="text" id="tp-mailin" inputmode="email" autocomplete="email" placeholder="adresse@exemple.com (jusqu’à 5, séparées par une virgule)" style="width:100%;box-sizing:border-box;padding:12px;border:1.5px solid var(--line,#d1d5db);border-radius:12px;font:inherit;font-size:15px"><button type="button" class="btn block" id="tp-mailgo" style="margin-top:8px">Envoyer l’e-mail</button></div>` : ''}`);
    const mail = $('#tp-mail');
    if (mail) {
      mail.onclick = () => { $('#tp-mailbox').hidden = false; mail.hidden = true; $('#tp-mailin').focus(); };
      $('#tp-mailgo').onclick = async () => {
        const go = $('#tp-mailgo'); go.disabled = true; go.textContent = 'Envoi…';
        try {
          const j = await api('/api/videos-tutoriels/' + encodeURIComponent(c.id) + '/envoyer-email', { method: 'POST', body: { emails: $('#tp-mailin').value } });
          $('#tp-info').textContent = j.envoyes > 1 ? `✅ E-mail envoyé à ${j.envoyes} personnes.` : '✅ E-mail envoyé.'; go.textContent = '✓ Envoyé';
        } catch (e) { go.disabled = false; go.textContent = 'Envoyer l’e-mail'; $('#tp-info').textContent = e.message || 'Envoi impossible.'; }
      };
    }
    const fil = $('#tp-fil');
    if (fil) fil.onclick = async () => {
      fil.disabled = true; fil.textContent = 'Publication…';
      try {
        const j = await api('/api/videos-tutoriels/' + encodeURIComponent(c.id) + '/partager', { method: 'POST', body: {} });
        lien = location.origin + '/fil-actualite.html?post=' + encodeURIComponent(j.post_id) + '&r=' + jetonPartage();
        fil.textContent = '✓ Publié sur mon fil';
        $('#tp-info').innerHTML = `${j.deja ? 'Vous aviez déjà partagé ce tuto aujourd’hui. ' : 'Tuto publié sur votre fil. '}<a href="#/post/${esc(j.post_id)}" id="tp-voir" style="font-weight:700">Voir la publication</a>`;
        $('#tp-voir').onclick = () => close();
      } catch (e) { fil.disabled = false; fil.textContent = 'Publier sur mon fil'; $('#tp-info').textContent = e.message || 'Publication impossible.'; }
    };
    $('#tp-lien').onclick = () => partagerLien(lien, texte);
  }
  document.addEventListener('click', e => {
    const b = e.target.closest && e.target.closest('[data-share-tuto]'); if (!b) return;
    e.preventDefault(); e.stopPropagation(); partagerTuto(b.dataset.shareTuto);
  }, true);

  async function paneVideo(id) {
    setPane('Tutoriel vidéo', '<div class="sk skc"></div>');
    let v, autres = [];
    try { v = (await api('/api/videos-tutoriels/' + encodeURIComponent(id))).video; } catch (e) { return setPane('Tutoriel vidéo', `<div class="empty"><b>Vidéo introuvable</b>${esc(e.message)}</div>`); }
    try { autres = ((await api('/api/videos-tutoriels')).videos || []).filter(x => String(x.id) !== String(v.id)); } catch (e) { /* la suite est facultative */ }
    const y = v.type_source === 'youtube' ? ytId(v.url) : null;
    const lecteurAuto = !!window.TutoLecture && (!!y || v.type_source === 'mp4' || v.type_source === 'film');
    const player = lecteurAuto ? '<div class="vwrap" id="tl-zone"></div>' : y ? `<div class="vwrap"><iframe src="https://www.youtube-nocookie.com/embed/${y}?rel=0&playsinline=1" title="${esc(v.titre)}" allow="accelerometer; encrypted-media; picture-in-picture; fullscreen" allowfullscreen></iframe></div>`
      : v.type_source === 'mp4' ? videoBlock(v.url, v.miniature_url)
        : v.type_source === 'film' ? `<a href="${v.url === 'evenement-flash' ? 'evenements.html' : v.url === 'telephone-initiative' ? 'm.html' : v.url === 'business-plan' ? 'm.html#/businessplan' : 'inscription.html'}" data-film-inscription="${v.url === 'inscription-court' ? 'court' : v.url === 'evenement-flash' ? 'flash' : v.url === 'telephone-initiative' ? 'telephone' : v.url === 'business-plan' ? 'businessplan' : v.url === 'fiche-inscription' ? 'fiche' : 'long'}" aria-label="Lancer le film : ${esc(v.titre)}" style="position:relative;display:block;aspect-ratio:16/9;border-radius:14px;overflow:hidden;background:#0B2A5B"><img src="${attrUrl(v.miniature_url || 'assets/media/film-inscription-poster.jpg')}" alt="" style="position:absolute;inset:0;width:100%;height:100%;object-fit:cover"><span style="position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);width:64px;height:64px;border-radius:50%;background:rgba(242,100,34,.95);color:#fff;font-size:26px;display:flex;align-items:center;justify-content:center;box-shadow:0 8px 24px rgba(0,0,0,.4)">▶</span></a>`
        : `<div class="vsoon"><div class="vth">${videoThumb(v)}</div><div class="vsoon-b"><span class="badge o">${ic('clock', 's')} Bientôt disponible</span><span class="small">Cette vidéo sera publiée prochainement.</span></div></div>`;
    const suite = autres.length ? `<div class="sec" style="margin-top:22px"><h2 class="sec-t"><span class="sic">${ic('play')}</span><span>À suivre</span></h2></div>
      <div class="lst">${autres.slice(0, 8).map(x => `<a class="vrow" href="#/video/${x.id}"><div class="vth">${videoThumb(x)}${x.type_source === 'bientot' ? '<span class="vd" style="background:var(--orange-d)">Bientôt</span>' : (x.duree_secondes ? `<span class="vd">${fmtDuree(x.duree_secondes)}</span>` : '')}</div><div class="sp"><div class="vt" style="margin-top:0">${esc(x.titre)}</div>${x.categorie ? `<div class="small muted">${esc(x.categorie)}</div>` : ''}</div></a>`).join('')}</div>` : '';
    setPane(v.titre, `${player}<div class="card" style="margin-top:12px"><div class="pad"><h2 style="margin:0 0 6px;font-size:19px">${esc(v.titre)}</h2><div class="tags" style="margin:0 0 8px">${v.categorie ? `<span class="badge">${esc(v.categorie)}</span>` : ''}${v.duree_secondes ? `<span class="badge">${fmtDuree(v.duree_secondes)}</span>` : ''}${v.vues ? `<span class="badge">${v.vues} vues</span>` : ''}</div>${v.description ? `<div class="rich" style="white-space:pre-line">${esc(strip(v.description))}</div>` : ''}</div></div>
      ${v.type_source !== 'bientot' ? `<button type="button" class="btn block" style="margin-top:14px" data-share-tuto="${esc(v.id)}">${ic('share', 's')} Partager ce tuto</button>` : ''}
      ${suite}<a class="btn out block" style="margin-top:14px" href="#/videos">Toutes les vidéos</a>`);
    if (lecteurAuto) { const zl = $('#tl-zone'); if (zl) window.TutoLecture.monter(zl, v, optsLecture()); }
    if (v.type_source !== 'bientot') { const sb = $('#pane-share'); if (sb) { sb.hidden = false; sb.onclick = () => partagerTuto(v.id); } }
  }

  /* ---------- cagnottes et dons ---------- */
  function cagnotteCard(c) {
    const obj = Number(c.objectif_montant) || 0, got = Number(c.montant_collecte) || 0, pct = obj ? Math.min(100, Math.round(got * 100 / obj)) : null;
    const montants = c.afficher_montants !== 0;
    return `<article class="card cg">${c.image_url ? mediaBlock(c.image_url, { alt: c.titre }) : ''}<div class="pad">
      <div class="tags" style="margin:0 0 6px">${c.categorie ? `<span class="badge">${esc(c.categorie)}</span>` : ''}${c.type_don === 'recurrent' ? '<span class="badge o">Don récurrent</span>' : ''}</div>
      <h3 style="margin:0 0 4px;font-size:17px;line-height:1.25">${esc(md(strip(c.titre)))}</h3>
      ${c.description ? `<p class="muted small" style="margin:0 0 10px;display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden">${esc(strip(c.description))}</p>` : ''}
      ${pct !== null && montants ? `<div class="bar" role="progressbar" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100"><i style="width:${pct}%"></i></div>` : ''}
      <div class="row small" style="margin:6px 0 12px">${montants ? `<span><b>${esc(money(got, c.devise))}</b>${obj ? ' sur ' + esc(money(obj, c.devise)) : ' collectés'}</span>` : '<span></span>'}<span class="sp"></span>${c.nb_contributeurs ? `<span class="muted">${c.nb_contributeurs} donateur${c.nb_contributeurs > 1 ? 's' : ''}</span>` : ''}</div>
      <a class="btn block sm" href="cagnotte.html?slug=${encodeURIComponent(c.slug)}">${ic('heart', 's')} Donner</a></div></article>`;
  }
  async function paneCagnottes(owner) {
    const nomOwner = owner && S.annNames && S.annNames[owner];
    setPane(owner ? 'Soutenir' : 'Cagnottes et dons', '<div class="sk skc"></div><div class="sk skc"></div>');
    let pub = [], mes = null;
    try { pub = (await api('/api/cagnottes/publiques' + (owner ? '?owner_user_id=' + encodeURIComponent(owner) : ''))).cagnottes || []; } catch (e) { return setPane('Cagnottes et dons', `<div class="empty"><b>Indisponible</b>${esc(e.message)}</div>`); }
    if (!owner && S.me && S.me.role === 'initiative') { try { mes = (await api('/api/cagnottes/mes')).cagnottes || []; } catch (e) { mes = []; } }
    let html = '';
    if (mes) {
      const total = mes.reduce((n, c) => n + (Number(c.montant_collecte) || 0), 0);
      const lock = premiumLocked(2);
      html += `<div class="h2" style="margin-top:2px">MES CAGNOTTES</div><div class="card"><div class="pad">
        <div class="row"><div class="sp"><b style="font-size:20px">${mes.length}</b> <span class="muted small">cagnotte${mes.length > 1 ? 's' : ''}</span></div><div><b>${esc(money(total))}</b> <span class="muted small">collectés</span></div></div>
        ${mes.slice(0, 5).map(c => `<div class="kv"><span class="ell" style="max-width:62%">${esc(md(strip(c.titre)))}</span><span>${esc(money(c.montant_collecte, c.devise))}</span></div>`).join('')}
        <a class="btn block sm ${lock ? 'out' : ''}" style="margin-top:12px" ${lock ? 'data-lock="1" href="#"' : 'href="#/mescagnottes"'}>${lock ? ic('lock', 's') + ' ' : ''}Créer et gérer mes cagnottes ${lock ? '👑' : ''}</a></div></div>`;
    }
    html += `<div class="h2" ${mes ? '' : 'style="margin-top:2px"'}>${owner ? 'CAGNOTTES DE ' + esc(String(nomOwner || 'CE COMPTE').toUpperCase()) : 'CAGNOTTES OUVERTES'}</div>` + (pub.length ? pub.map(cagnotteCard).join('') : (owner ? `<div class="empty"><div class="ei">${ic('heart', 'l')}</div><b>Aucune cagnotte ouverte pour ${esc(nomOwner || 'ce compte')}</b>Ce compte n’a pas de cagnotte en cours pour le moment.<br><br><a class="btn out" href="#/cagnottes">Voir toutes les cagnottes</a></div>` : `<div class="empty"><div class="ei">${ic('heart', 'l')}</div><b>Aucune cagnotte ouverte</b>Revenez bientôt.</div>`));
    setPane(owner ? 'Soutenir' + (nomOwner ? ' · ' + nomOwner : '') : 'Cagnottes et dons', html);
  }

  /* ---------- changement de compte (Liaison de comptes) ---------- */
  const ROLE_LABEL = { utilisateur: 'Utilisateur', initiative: 'Initiative', collectivite: 'Collectivité', administrateur: 'Administrateur', institutionnel: 'Institution', officiel: 'Officiel' };
  async function openSwitcher() {
    if (!(await needLogin('Connectez-vous pour gérer vos comptes.'))) return;
    const sh = $('#sheet'); sh.hidden = false;
    const close = () => { sh.hidden = true; sh.innerHTML = ''; };
    sh.onclick = e => { if (e.target === sh) close(); };
    sh.innerHTML = '<div class="sh" role="dialog" aria-modal="true" aria-label="Changer de compte"><div class="grip"></div><div class="sb"><div class="sk" style="height:70px"></div></div></div>';
    let list = [];
    try { list = (await api('/api/comptes-lies')).comptes || []; } catch (e) { toast(e.message, true); }
    const body = list.length ? list.map(c => {
      const resp = [c.prenom, c.nom].filter(Boolean).join(' ') || c.nom; const nm = c.nom_affichage || resp; const actif = Number(c.id) === Number(S.me.id);
      return `<div class="li" style="cursor:default"><div class="av">${c.photo_url ? `<img src="${attrUrl(c.photo_url)}" alt="" onerror="this.remove()">` : esc(initials(nm))}</div><span class="sp"><span class="t">${esc(nm)}</span><br><span class="d">${esc(ROLE_LABEL[c.role] || c.role)}${c.statut === 'suspendu' ? ' · suspendu' : ''}</span>${c.role !== 'utilisateur' && resp && resp !== nm ? `<br><span class="d" style="font-size:10.5px;opacity:.75">resp. ${esc(resp)}</span>` : ''}</span>${actif ? '<span class="badge g">Actif</span>' : (c.statut === 'suspendu' ? '' : `<button class="btn sm" data-sw="${c.id}">Basculer</button>`)}</div>`;
    }).join('') : `<div class="empty" style="padding:22px"><div class="ei">${ic('people', 'l')}</div><b>Aucun compte lié</b>Reliez vos comptes (personnel, initiative…) pour passer de l’un à l’autre sans vous reconnecter.</div>`;
    sh.innerHTML = `<div class="sh" role="dialog" aria-modal="true" aria-label="Changer de compte"><div class="grip"></div><h2 style="margin:0 0 8px;font-size:18px">Changer de compte</h2><div class="sb"><div class="lst">${list.length ? body : ''}</div>${list.length ? '' : body}</div>
      <a class="btn out block" style="margin-top:12px" href="comptes-lies.html">${ic('plus', 's')} ${list.length ? 'Gérer / lier un compte' : 'Lier un compte'}</a></div>`;
    if (isTestEnv()) { const box = document.createElement('div'); box.innerHTML = testComptesHtml(); sh.querySelector('.sb').prepend(box); bindTestComptes(box, close); }
    $$('[data-sw]', sh).forEach(b => b.onclick = async () => {
      b.disabled = true; b.textContent = '…';
      try { const r = await api('/api/comptes-lies/basculer', { method: 'POST', body: { user_id: Number(b.dataset.sw) } }); S.me = r.user || S.me; close(); toast('Compte changé ✓'); S.premium = null; await afterAuthChange(); location.hash = '#/accueil'; }
      catch (e) { toast(e.message, true); b.disabled = false; b.textContent = 'Basculer'; }
    });
  }
  function premiumSheet(nom) {
    const sh = $('#sheet'); sh.hidden = false; const close = () => { sh.hidden = true; sh.innerHTML = ''; };
    sh.onclick = e => { if (e.target === sh) close(); };
    sh.innerHTML = `<div class="sh" role="dialog" aria-modal="true" aria-label="Module Premium"><div class="grip"></div><div class="sb" style="text-align:center;padding:6px 4px 12px"><div class="ei" style="width:64px;height:64px;border-radius:50%;background:var(--orange-l);color:var(--orange-d);display:flex;align-items:center;justify-content:center;margin:4px auto 10px">${ic('lock', 'l')}</div>
      <h2 style="margin:0 0 6px;font-size:19px">Module Premium 👑</h2><p class="muted" style="margin:0 0 14px">${esc(nom || 'Ce module')} fait partie de l’abonnement Premium. Votre abonnement est arrivé à expiration : renouvelez-le pour retrouver l’accès.</p>
      <a class="btn block" href="mon-abonnement.html">Voir mon abonnement</a><button class="btn out block" id="ps-close" style="margin-top:10px">Plus tard</button></div></div>`;
    $('#ps-close').onclick = close;
  }
  document.addEventListener('click', e => {
    const lk = e.target.closest('[data-lock]'); if (lk) { e.preventDefault(); premiumSheet(lk.dataset.name || ''); return; }
    if (e.target.closest('[data-act=switch]')) { e.preventDefault(); openSwitcher(); }
  });

  /* ============================================================
     MOI — menu des modules selon le type de compte et le Premium
     r[rôle] : 0 absent · 1 libre · 2 Premium (verrouillé si expiré) · 3 libre, une partie est Premium · 4 rangé parmi les modules Premium (doré) mais jamais verrouillé (ex. Sondages : répondre ouvert à tous, créer = Premium)
     ============================================================ */
  const MODS = [
    { t: 'Sondages', i: 'doc', h: '#/sondages', d: 'Sondages en cours, vos propres sondages, en créer un', r: { utilisateur: 4, initiative: 4, collectivite: 1, administrateur: 1 } },
    { t: 'Mes événements', i: 'cal', h: '#/mesevenements', d: 'Créer et gérer vos événements', r: { initiative: 2, collectivite: 1, administrateur: 1 } },
    { t: 'Fiche d’inscription', i: 'ticket', h: '#/inscriptions', d: 'Inscriptions à vos événements, billets, QR codes', r: { initiative: 2, collectivite: 1, administrateur: 1 } },
    { t: 'Cotisations et adhésions', i: 'people', h: '#/cotisations', d: 'Formules, adhérents, paiements', r: { initiative: 2 } },
    { t: 'Création de formation', i: 'book', h: '#/creationformation', d: 'Créer et vendre vos formations (avec l’autorisation de Diaspo’Actif)', r: { initiative: 2 }, formateur: 1 },
    { t: 'Centre Financier', i: 'card', h: '#/centrefinancier', d: 'Revenus, retraits, comptes de réception', r: { initiative: 1 } },
    { t: 'Messages de la boutique', i: 'shop', h: '#/msgboutique', d: 'Demandes reçues via votre boutique', r: { initiative: 2 } },
    { t: 'Messagerie', i: 'chat', h: '#/messages', d: 'Vos conversations', r: { utilisateur: 1, initiative: 1 } },
    { t: 'Mes billets', i: 'ticket', h: '#/billets', d: 'Inscriptions et QR codes d’entrée', r: { utilisateur: 1, initiative: 1, collectivite: 1, administrateur: 1 } },
    { t: 'Mon agenda', i: 'cal', h: '#/agenda', d: 'Vos événements personnels et ceux ajoutés', r: { utilisateur: 1, initiative: 1 } },
    { t: 'Cagnottes et dons', i: 'heart', h: '#/cagnottes', d: { utilisateur: 'Soutenir les cagnottes ouvertes', initiative: 'Vos cagnottes et les dons reçus' }, r: { initiative: 2 } },
    { t: 'Mon Associé', i: 'people', h: '#/associe', d: { utilisateur: 'Consulter les annonces, candidater', initiative: 'Annonces d’associés · publier = Premium' }, r: { utilisateur: 1, initiative: 3 } },
    { t: 'Mon Réseau Pro', i: 'brief', h: '#/reseaupro', d: 'Contacts et réseau professionnel', r: { utilisateur: 2, initiative: 1 } },
    { t: 'Business Plans', i: 'file', h: '#/businessplan', d: 'Construire et défendre vos projets', r: { utilisateur: 2, initiative: 2 } },
    { t: 'Formations', i: 'book', h: '#/formations', d: 'Catalogue et formations suivies', r: { utilisateur: 1, initiative: 1 } },
    { t: 'CV, lettres, candidatures', i: 'doc', h: '#/cvlettres', d: 'Vos documents de candidature', r: { utilisateur: 1 } },
    { t: 'Parrainage', i: 'gift', h: '#/parrainage', d: 'Invitez vos proches', r: { utilisateur: 1, initiative: 1 } },
    { t: 'Maracana Tracker', i: 'star', h: '#/tracker', d: 'Matchs, présences, notes et prix', r: { initiative: 1 }, tracker: 1 }
  ];
  const MODS_COMPTE = [
    { t: 'Confidentialité', i: 'lock', h: '#/confidentialite', d: 'Vos données et votre visibilité', r: { utilisateur: 1, initiative: 1 } },
    { t: 'Mes données et mes droits', i: 'lock', h: '#/droits', d: 'Documents acceptés, demandes sur vos données', r: { utilisateur: 1, initiative: 1 } },
    { t: 'Mon abonnement', i: 'star', h: '#/abonnement', d: 'Premium et échéances', r: { utilisateur: 1, initiative: 1 } },
    { t: 'Structure et organisation', i: 'people', h: '#/structure', d: 'Type, forme juridique, taille, organisme financier', r: { initiative: 1 } },
    { t: 'Liaison de comptes', i: 'people', h: '#', act: 'switch', d: 'Passer d’un compte à un autre', r: { utilisateur: 1, initiative: 1 } }
  ];
  const MENU_DESK = ['Soumettre à Diaspo’Actif', 'Mes projets', 'Évaluation de projet', 'CRM partagé', 'Emploi et stages', 'Paiements', 'Mes demandes de devis', 'Ma localisation', 'Programmation', 'Support pilote', 'Apparence', 'Mes statistiques'];
  /* Nouvelle version d’un document légal à accepter (2026-10-12) : bandeau d’accueil renvoyant vers « Mes données et mes droits ». */
  function legalRappelAccueil() {
    const el = $('#home-legal'); if (!el || !S.me) return;
    const l = S.me.legal_a_accepter || []; if (!l.length) return;
    el.innerHTML = `<a class="card pad" href="#/droits" style="display:block;margin:0 0 12px;background:#FEF3C7;color:#78350F;text-decoration:none"><b>Documents mis à jour</b><br><span class="small">${esc(l.map(d => d.titre).join(', '))} : merci de prendre connaissance de la nouvelle version.</span></a>`;
  }
  /* Bandeau de rappel de fin de Premium gratuit (2026-10-09) : blanc (J-21), vert (J-15), jaune (J-1) — ton d'invitation. */
  async function premiumRappelAccueil() {
    const el = $('#home-prem-rappel'); if (!el || !S.me) return;
    if (!S.premium) { try { S.premium = await api('/api/premium/statut'); } catch (e) { return; } }
    const st = S.premium; if (!st || !st.concerne || st.statut !== 'bientot_expire' || Number(st.montant_paye || 0) > 0) return;
    const j = st.jours_restants; if (j === null || j > 21) return;
    const niv = j > 15 ? 'blanc' : (j > 1 ? 'vert' : 'jaune'), cle = 'da_prem_rappel_' + niv + '_' + (st.date_expiration || '');
    try { if (localStorage.getItem(cle)) return; } catch (e) {}
    const date = st.date_expiration ? new Date(st.date_expiration).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' }) : '';
    const C = { blanc: ['#FFFFFF', '#CBD6E6', '#0D2B4E', '#0D2B4E', '#FFFFFF'], vert: ['#E3F5E8', '#5FBF7C', '#11492A', '#15803D', '#FFFFFF'], jaune: ['#FFF1B8', '#E8B923', '#4D3800', '#2A1E00', '#FFE27A'] }[niv];
    const titre = niv === 'blanc' ? `Si vous avez apprécié le statut Premium, nous vous invitons à y souscrire avant le ${date}.`
      : niv === 'vert' ? `Si le statut Premium vous a plu, nous vous invitons à y souscrire avant le ${date}.`
      : `Si vous avez apprécié le statut Premium, nous vous invitons à y souscrire avant demain, ${date}.`;
    const detail = niv === 'blanc' ? 'Merci d’avoir testé Premium avec nous. Quoi que vous décidiez, vos contenus sont conservés. Le statut Premium est pris en compte pour les Comptes à l’honneur.'
      : niv === 'vert' ? `Il reste ${j} jours. En souscrivant, vous poursuivez sans interruption.` : 'Votre période gratuite s’achève demain. Aucune donnée n’est supprimée, dans tous les cas.';
    el.innerHTML = `<div role="status" style="position:relative;margin:0 0 12px;padding:12px 34px 12px 14px;border:1.5px solid ${C[1]};border-radius:14px;background:${C[0]};color:${C[2]}"><div style="font-weight:800;font-size:14px;line-height:1.35">${esc(titre)}</div><div class="small" style="margin-top:3px;opacity:.9">${esc(detail)}</div><a href="#/abonnement" style="display:block;margin-top:10px;text-align:center;font-weight:800;font-size:13px;padding:10px;border-radius:10px;text-decoration:none;background:${C[3]};color:${C[4]}">${niv === 'blanc' ? 'Découvrir Premium' : 'Souscrire à Premium'}</a><button type="button" aria-label="Fermer" data-x style="position:absolute;top:4px;right:6px;background:none;border:0;font-size:20px;line-height:1;color:inherit;opacity:.6;cursor:pointer">×</button></div>`;
    const x = el.querySelector('[data-x]'); if (x) x.onclick = () => { try { localStorage.setItem(cle, '1'); } catch (e) {} el.innerHTML = ''; };
  }
  async function loadPremium() {
    try { S.premium = await api('/api/premium/statut'); } catch (e) { S.premium = null; }
    /* Un formateur invité par Diaspo'Actif crée des formations sans Premium (règle du serveur) : son module n'est pas verrouillé. */
    S.formateurInvite = false;
    if (S.me && S.me.role === 'initiative') { try { S.formateurInvite = (await api('/api/formateur/demande')).source === 'invite'; } catch (e) { /* inconnu : verrou standard */ } }
    if (S.tab === 'moi') viewMoi();
    const boiteOutils = S.pane && S.pane.k === 'outils' && $('#outils-box'); /* « Mes outils » déjà ouvert : les cadenas arrivent avec le statut */
    if (boiteOutils && S.me) renderOutils(boiteOutils);
  }
  function premiumLocked(level) { return level === 2 && !!S.premium && S.premium.concerne && !S.premium.actif; }
  /* Lignes des modules visibles pour ce compte (type de compte + Premium) — partagées par l'onglet « Moi » et le menu rapide du haut. */
  function modulesHtml(m) {
    const role = ['utilisateur', 'initiative', 'collectivite', 'administrateur'].includes(m.role) ? m.role : null;
    const ouvertATous = x => x.r.utilisateur === 1 && x.r.initiative === 1 ? 1 : 0;
    const lvl = x => role ? (x.r[role] || (role === 'collectivite' || role === 'administrateur' ? ouvertATous(x) : 0)) : ouvertATous(x);
    const li = x => {
      const l = lvl(x); if (!l) return '';
      if (x.tracker && !m.tracker_disponible) return ''; /* Maracana Tracker : phase de test, réservé au compte officiel */
      const locked = premiumLocked(l) && !(x.formateur && S.formateurInvite), d = typeof x.d === 'object' ? (x.d[role] || x.d.utilisateur) : x.d;
      const tag = (l === 2 || l === 4) ? `<span class="prem">Premium${locked ? ' · verrouillé' : ''}</span>` : (l === 3 && S.premium && S.premium.concerne && !S.premium.actif ? '<span class="prem">Premium · publier</span>' : '');
      const inner = `<span class="ic">${ic(locked ? 'lock' : x.i)}</span><span class="sp"><span class="t">${esc(x.t)}</span> ${tag}<br><span class="d">${esc(d)}</span></span><span class="ch">${ic('chev', 's')}</span>`;
      if (locked) return `<a class="li gold locked" href="#" data-lock="1" data-name="${esc(x.t)}">${inner}</a>`;
      return `<a class="li${(l === 2 || l === 4) ? ' gold' : ''}" href="${esc(x.h)}" ${x.act ? `data-act="${x.act}"` : ''}>${inner}</a>`;
    };
    /* Comme le menu du site : les modules Premium (dorés) d'abord, puis les autres (blancs). */
    /* Compte administrateur (2026-10-10, demande explicite) : les modules d'administration, définis par assets/m-mod-admin.js. */
    const admin = m.role === 'administrateur' && window.MAdminModules ? window.MAdminModules.map(x => `<a class="li" href="${esc(x.h)}"><span class="ic">${ic(x.i)}</span><span class="sp"><span class="t">${esc(x.t)}</span><br><span class="d">${esc(x.d)}</span></span><span class="ch">${ic('chev', 's')}</span></a>`).join('') : '';
    return { role, admin, premium: MODS.filter(x => lvl(x) === 2 || lvl(x) === 4).map(li).join(''), mods: MODS.filter(x => lvl(x) !== 2 && lvl(x) !== 4).map(li).join(''), compte: MODS_COMPTE.map(li).join('') };
  }
  /* ============================================================
     MENU — deux menus distincts (2026-11-21, demande explicite : « Menu de la plateforme » et « Menu des modules »).
     - Menu de la plateforme : ouvert à tous, connectés ou non ; il remplace le héros de l'accueil du bureau (boutons rapides : Rejoindre, Initiatives,
       Annuaire, puis Formations, Projets diasporas, Sondages, Site internet, Premium…). Bleu nuit, bouton bleu (jamais doré).
     - Menu des modules : les outils de la personne connectée (doré, comme avant). Un visiteur qui le touche est invité à se connecter.
     Deux portes d'entrée : les boutons de la bande #menu-duo sous l'en-tête (renderDuo), un par menu ; chacun ouvre sa propre feuille.
     Chaque entrée mène au même écran dans les deux vues (aucune copie).
     ============================================================ */
  const LIENS_PLATEFORME = [
    ['home', 'Accueil', 'Actualités, tutoriels vidéo, comptes à l’honneur, carte du monde', '#/accueil'],
    /* Good Deal (2026-11-29, demande explicite) : juste après Accueil, en vert pour se distinguer des autres entrées. */
    ['gift', 'Good Deal', 'Petites annonces solidaires : ventes, dons, échanges, bénévoles', 'good-deal.html', { vert: true }],
    ['dir', 'Annuaire', 'Trouvez et connectez-vous aux acteurs de la diaspora', '#/annuaire', { ann: '' }],
    ['people', 'Initiatives', 'Découvrez et soutenez des projets porteurs', '#/annuaire', { ann: 'Initiative' }],
    ['shop', 'Boutiques', 'Accédez aux boutiques et produits des initiatives', '#/boutiques'],
    ['fil', 'Fil d’actualité', 'Publications, Reels et comptes-rendus de la communauté', '#/actualites'],
    ['book', 'Formations', 'Développez vos compétences et saisissez des opportunités', '#/formations'],
    ['brief', 'Projets diasporas', 'La diaspora crée, la diaspora innove', 'actualites.html'],
    ['cal', 'Événements', 'Ne manquez plus les rendez-vous importants', '#/evenements'],
    ['desk', 'Site internet Diaspo’Actif', 'Présentation de la plateforme', 'site-vitrine.html'],
    ['doc', 'Sondages', 'Répondre aux sondages en cours', '#/sondages'],
    ['star', 'Passer Premium', 'Boutique en ligne, mise en avant, gestion d’association', 'premium.html', { or: true }]
  ];
  function menuPlateformeHtml() {
    const li = ([i, t, d, h, o]) => `<a class="li${o && o.or ? ' gold' : ''}${o && o.vert ? ' vert' : ''}" href="${esc(h)}"${o && o.ann !== undefined ? ` data-ann="${esc(o.ann)}"` : ''}><span class="ic">${ic(i)}</span><span class="sp"><span class="t">${esc(t)}</span><br><span class="d">${esc(d)}</span></span><span class="ch">${ic('chev', 's')}</span></a>`;
    return `<div class="mp-cta">${S.me ? '' : '<a class="btn block mp-b mp-b1" href="inscription.html">Rejoindre la communauté</a>'}<a class="btn block mp-b" href="#/annuaire" data-ann="Initiative">Découvrir les initiatives</a><a class="btn block mp-b" href="#/annuaire" data-ann="">Explorer l’annuaire</a></div>
      <div class="h2">ACCÈS RAPIDE</div><div class="lst">${LIENS_PLATEFORME.map(li).join('')}</div>`;
  }
  function menuModulesHtml() {
    const m = S.me, { premium: modsPrem, mods, compte, admin: modsAdmin } = modulesHtml(m);
    return `${partageBouton()}${daBouton()}
      <div class="lst"><a class="li" href="#/accueil"><span class="ic">${ic('home')}</span><span class="sp"><span class="t">Accueil</span><br><span class="d">Tutoriels vidéo, actualités, initiatives</span></span><span class="ch">${ic('chev', 's')}</span></a></div>
      ${modsAdmin ? `<div class="h2">🛡 ADMINISTRATION</div><div class="lst">${modsAdmin}</div>` : ''}
      ${modsPrem ? `<div class="h2">MODULES PREMIUM</div><div class="lst">${modsPrem}</div>` : ''}
      <div class="h2">OUTILS</div><div class="lst">${mods}</div>
      <div class="h2">MON COMPTE</div><div class="lst">${compte}<a class="li" href="#/moi"><span class="ic">${ic('user')}</span><span class="sp"><span class="t">Mon espace</span><br><span class="d">Profil, tout le menu et les outils sur ordinateur</span></span><span class="ch">${ic('chev', 's')}</span></a></div>
      <button class="btn out block" id="menu-switch" style="margin-top:14px">${ic('people', 's')} Changer de compte</button>
      <button class="btn out block" id="menu-logout" style="margin-top:10px">${ic('logout', 's')} Se déconnecter</button>`;
  }
  /* Deux boutons séparés sous l'en-tête (2026-11-21, proposition A choisie), chacun ouvre sa propre feuille : bleu = plateforme, doré = modules. */
  function renderDuo() {
    let d = $('#menu-duo');
    if (!d) { d = document.createElement('div'); d.id = 'menu-duo'; $('#top').after(d); }
    d.innerHTML = `<button type="button" class="duo-b duo-plat" data-v="plateforme">${ic('desk', 's')} Menu de la plateforme</button><button type="button" class="duo-b duo-mod" data-v="modules">${ic('menu', 's')} Menu des modules</button>`;
    $$('.duo-b', d).forEach(b => b.onclick = () => { if (b.dataset.v === 'modules' && !S.me) { openLogin(); return; } openMenu(b.dataset.v); });
  }
  function openMenu(vue) {
    const m = S.me;
    const v = vue === 'modules' ? 'modules' : 'plateforme';
    let tete = '';
    if (m) {
      const resp = [m.prenom, m.nom].filter(Boolean).join(' ') || m.email, nm = m.nom_affichage || resp;
      const prem = S.premium && S.premium.concerne ? (S.premium.actif ? '👑 Premium actif' : '🔒 Premium expiré') : '';
      tete = `<div class="row" style="margin:0 0 6px"><div class="av big" style="width:48px;height:48px">${m.photo_url ? `<img src="${attrUrl(m.photo_url)}" alt="" onerror="this.remove()">` : esc(initials(nm))}</div><div class="sp"><div style="font-weight:700;font-size:17px;line-height:1.2">${esc(nm)}</div><div class="small muted">${esc(ROLE_LABEL[m.role] || m.role)}${prem ? ' · ' + prem : ''}</div></div></div>`;
    }
    const close = openSheet(`${tete}<div id="menu-corps"></div>`);
    const sh = $('#sheet'), boite = sh.querySelector('.sh'); boite.classList.add('dark');
    const peindre = () => {
      boite.classList.toggle('plat', v === 'plateforme');
      $('#menu-corps').innerHTML = v === 'plateforme' ? menuPlateformeHtml() : menuModulesHtml();
      /* un lien du menu referme la feuille ; les verrous Premium et le changement de compte ouvrent leur propre feuille */
      $$('#menu-corps a.li, #menu-corps a.btn', sh).forEach(a => a.addEventListener('click', () => { if (!a.dataset.lock && !a.dataset.act && a.dataset.ann === undefined) close(); }));
      /* « Initiatives » / « Annuaire » : l'onglet Annuaire s'ouvre avec le bon filtre (le même que ses pastilles). */
      $$('#menu-corps [data-ann]', sh).forEach(a => a.addEventListener('click', e => {
        e.preventDefault(); close();
        S.ann.type = a.dataset.ann; S.ann.loaded = false;
        location.hash = '#/annuaire';
        setTimeout(() => { if (S.tab === 'annuaire') viewAnnuaire(); }, 80);
      }));
      const sw = $('#menu-switch'); if (sw) sw.onclick = () => { close(); openSwitcher(); };
      const lo = $('#menu-logout'); if (lo) lo.onclick = () => { close(); logout(); };
    };
    peindre();
  }
  function viewMoi() {
    const el = $('#t-moi');
    if (!S.me) {
      el.innerHTML = `${loginCard('Connectez-vous pour accéder à vos modules, vos billets et vos paramètres.')}<div class="lst" style="margin-top:6px"><a class="li" href="index.html?version=ordinateur"><span class="ic">${ic('desk')}</span><span class="sp"><span class="t">Découvrir Diaspo’Actif</span><br><span class="d">Présentation de la plateforme</span></span><span class="ch">${ic('chev', 's')}</span></a></div>`;
      $('#go-login').onclick = () => openLogin(); return;
    }
    /* Le bouton « Moi » ouvre le PROFIL PUBLIC du compte (2026-10-08, demande explicite), tel que les autres le voient, dans l'habillage
       de l'appli (assets/m-mod-profil.js). Les modules, le changement de compte et la déconnexion restent à un toucher : « Mes outils ». */
    const m0 = S.me, nom0 = m0.nom_affichage || [m0.prenom, m0.nom].filter(Boolean).join(' ') || m0.email;
    /* 2026-11-15 (demande explicite) : plus de bouton « Mes outils et modules » (déjà dans « Menu ») ni « Changer de compte » (déjà en haut, bouton de bascule) : seul « Partager mon profil » reste sous l'en-tête. */
    const avecFil = m0.role !== 'collectivite' && !m0.relais_invite_fiche_id;
    el.innerHTML = `${avecFil ? '<div id="moi-reels" class="fil-reels-box"></div>' : ''}<div id="moi-pubrapide"></div><div class="moi-bar"><button type="button" class="btn out sm block" id="moi-part">${ic('share', 's')} Partager mon profil</button></div>
      <div id="moi-profil"><div class="sk" style="height:140px;margin-bottom:12px"></div><div class="sk skc"></div></div>`;
    $('#moi-part').onclick = () => partagerLien(location.origin + '/profil.html?id=' + encodeURIComponent(m0.id) + '&r=' + jetonPartage(), nom0);
    if (avecFil) filReels('moi-reels');
    /* Boutons « Publier » et « Actualités » aussi sur le profil public (2026-11-30, demande explicite) : c'est là qu'arrive la personne déjà connectée. Posés sous l'en-tête avec la barre « Partager ». */
    if (window.MMods && window.MMods.publierRapide) window.MMods.publierRapide.monter($('#moi-pubrapide', el));
    if (window.MMods && MMods.profilTab) {
      /* 2026-11-15 (demande explicite) : d'abord la visibilité du profil (en-tête : photo, nom, statistiques), PUIS les outils, les Reels et le fil des
         actualités en dessous — avant, l'onglet s'ouvrait sur les Reels et les boutons d'outils, et la personne ne savait plus où elle se trouvait. */
      /* Les éléments de CET affichage sont retenus tout de suite : si l'écran est redessiné entre-temps (deuxième appel), le déplacement de l'ancien appel est ignoré au lieu de perdre la barre et les Reels du nouveau. */
      const profilEl = $('#moi-profil'), barre = $('.moi-bar', el), reels = $('#moi-reels', el), pub = $('#moi-pubrapide', el);
      Promise.resolve(MMods.profilTab(profilEl, m0)).then(() => {
        if (!profilEl.isConnected || !el.contains(profilEl)) return;
        const tete = $('.pf-hero', profilEl); if (!tete) return;
        let ancre = tete;
        [pub, barre, reels].forEach(n => { if (n && el.contains(n)) { ancre.after(n); ancre = n; } });
      }).catch(() => { });
    } else $('#moi-profil').innerHTML = `<a class="btn out block" href="#/profil/${encodeURIComponent(m0.id)}">Voir mon profil public</a>`;
  }
  /* Ancien contenu de l'onglet « Moi » : le menu complet des modules, désormais un écran à part (#/outils). */
  function paneOutils() {
    if (!S.me) { location.hash = '#/moi'; return; }
    setPane('Mes outils', '<div id="outils-box"></div>');
    renderOutils($('#outils-box'));
  }
  function renderOutils(el) {
    const m = S.me, role = (m.role === 'utilisateur' || m.role === 'initiative') ? m.role : null;
    const resp = [m.prenom, m.nom].filter(Boolean).join(' ') || m.email; const nm = m.nom_affichage || resp;
    const prem = S.premium && S.premium.concerne ? (S.premium.actif ? '👑 Premium actif' : '🔒 Premium expiré') : '';
    const { premium: modsPrem, mods, compte, admin: modsAdmin } = modulesHtml(m);
    el.innerHTML = `<a class="me" href="#/moi"><div class="av big">${m.photo_url ? `<img src="${attrUrl(m.photo_url)}" alt="" onerror="this.remove()">` : esc(initials(nm))}</div><div class="sp"><div class="nm ell">${esc(nm)}</div><div class="sub">${esc(ROLE_LABEL[m.role] || m.role)}${prem ? ' · ' + prem : ''}</div><div class="sub" style="margin-top:2px">Voir mon profil ›</div>${m.role !== 'utilisateur' && resp && resp !== nm ? `<div class="sub" style="font-size:10.5px;opacity:.7;margin-top:2px">Responsable : ${esc(resp)}</div>` : ''}</div></a>
      <button class="btn out block" id="me-switch" style="margin:10px 0 0">${ic('people', 's')} Changer de compte</button>
      <div class="mdark"><div class="h2" style="margin-top:0">MENU DES MODULES</div>${partageBouton()}${daBouton()}
        ${modsAdmin ? `<div class="h2">🛡 ADMINISTRATION</div><div class="lst">${modsAdmin}</div>` : ''}
        ${modsPrem ? `<div class="h2">MODULES PREMIUM</div><div class="lst">${modsPrem}</div>` : ''}
        <div class="h2">OUTILS</div><div class="lst">${mods}</div>
        <div class="h2">MON COMPTE</div><div class="lst">${compte}</div></div>
      ${role ? '' : '<p class="small muted" style="margin:12px 4px 0">Ce type de compte retrouve ses outils complets sur le site : <a href="dashboard-' + esc(m.role === 'administrateur' ? 'administrateur' : 'collectivite') + '.html" style="text-decoration:underline">ouvrir mon tableau de bord</a>.</p>'}
      <button class="toggle" id="desk-toggle" aria-expanded="false">${ic('desk', 's')} Disponible sur ordinateur (${MENU_DESK.length})</button>
      <div id="desk-list" hidden><p class="small muted" style="margin:10px 4px">Ces outils sont plus confortables sur grand écran. Ouvrez Diaspo’Actif depuis votre ordinateur pour les utiliser.</p><div class="lst">${MENU_DESK.map(t => `<div class="li dim"><span class="ic">${ic('desk')}</span><span class="sp"><span class="t">${esc(t)}</span></span></div>`).join('')}</div></div>
      <button class="btn out block" id="logout" style="margin-top:18px">${ic('logout', 's')} Se déconnecter</button>
      <p class="small muted" style="text-align:center;margin:14px 0 0">Version téléphone · <a href="index.html?version=ordinateur" style="text-decoration:underline">Version ordinateur</a> · <a href="dashboard-${esc(m.role === 'initiative' ? 'initiative' : (m.role === 'utilisateur' ? 'utilisateur' : 'collectivite'))}.html?version=ordinateur" style="text-decoration:underline">Ouvrir le site complet</a></p>`;
    $('#desk-toggle').onclick = e => { const l = $('#desk-list'); l.hidden = !l.hidden; e.currentTarget.setAttribute('aria-expanded', String(!l.hidden)); };
    $('#logout').onclick = logout; $('#me-switch').onclick = openSwitcher;
  }

  /* ---------- billets ---------- */
  async function paneBillets() {
    if (!(await needLogin('Connectez-vous pour voir vos billets.'))) { location.hash = '#/moi'; return; }
    setPane('Mes billets', '<div class="sk skc" style="height:90px"></div><div class="sk skc" style="height:90px"></div>');
    let paid = [], free = [];
    try { paid = (await api('/api/tickets/mes')).tickets || []; } catch (e) { }
    try { free = (await api('/api/evenements/participants/mine')).inscriptions || []; } catch (e) { }
    const items = [
      ...paid.map(t => ({ k: 't', id: t.id, titre: t.event_titre, date: t.date_debut, fin: t.date_fin, lieu: [t.ville, t.pays].filter(Boolean).join(', '), lib: t.type_nom || 'Billet', col: t.type_couleur || '#1E4F8A', statut: t.statut, paiement: t.payment_status, validation: t.validation_manuelle_statut })),
      ...free.map(i => ({ k: 'p', id: i.id, titre: i.event_titre, date: i.date_evt, fin: i.date_fin, lieu: [i.ville, i.pays].filter(Boolean).join(', '), lib: 'Inscription gratuite', col: '#1A7A52', statut: 'valide', paiement: 'paid', validation: null }))
    ];
    /* Même classement actif/historique que mes-billets.html (2026-10-28, demande explicite : un
       billet rejoint l'historique une fois utilisé, l'événement passé, ou son statut définitif). */
    const estHistorique = i => {
      if (i.statut === 'used' || i.statut === 'cancelled') return true;
      if (i.paiement === 'refunded' || i.paiement === 'failed') return true;
      if (i.validation === 'refuse') return true;
      const fin = i.fin ? new Date(i.fin) : (i.date ? new Date(new Date(i.date).getTime() + 86400000) : null);
      return !!(fin && fin < new Date());
    };
    const actifs = items.filter(i => !estHistorique(i)).sort((a, b) => new Date(a.date) - new Date(b.date));
    const historique = items.filter(estHistorique).sort((a, b) => new Date(b.date) - new Date(a.date));
    const carte = i => `<a class="tk" href="#/billet/${i.k}/${i.id}"><div class="h" style="background:${esc(/^#[0-9a-f]{3,8}$/i.test(i.col) ? i.col : '#1E4F8A')}"><b>${esc(i.titre)}</b><span>${esc(i.lib)}</span></div><div class="b2"><span>${esc(dateLong(i.date) || '')}</span><span class="ell">${esc(i.lieu)}</span></div></a>`;
    const html = items.length ? `
      ${actifs.length ? actifs.map(carte).join('') : `<div class="empty"><div class="ei">${ic('ticket', 'l')}</div><b>Aucun billet actif</b>Inscrivez-vous à un événement : votre billet et son QR code apparaîtront ici.<br><br><a class="btn" href="#/evenements">Voir les événements</a></div>`}
      ${historique.length ? `<div class="h2" style="margin-top:14px">HISTORIQUE</div><button type="button" class="btn out sm" id="mb-hist-toggle" style="margin:4px 0 10px">Afficher l’historique (${historique.length})</button><div id="mb-hist-zone" style="display:none">${historique.map(carte).join('')}</div>` : ''}`
      : `<div class="empty"><div class="ei">${ic('ticket', 'l')}</div><b>Aucun billet pour le moment</b>Inscrivez-vous à un événement : votre billet et son QR code apparaîtront ici.<br><br><a class="btn" href="#/evenements">Voir les événements</a></div>`;
    setPane('Mes billets', html);
    const tgl = $('#mb-hist-toggle');
    if (tgl) tgl.onclick = () => {
      const z = $('#mb-hist-zone');
      const show = z.style.display === 'none';
      z.style.display = show ? '' : 'none';
      tgl.textContent = (show ? 'Masquer' : 'Afficher') + ' l’historique (' + historique.length + ')';
    };
  }
  async function paneBillet(kind, id) {
    if (!S.me) { location.hash = '#/billets'; return; }
    setPane('Mon billet', '<div class="sk skc"></div>');
    try {
      const r = await api(kind === 't' ? `/api/tickets/${encodeURIComponent(id)}` : `/api/evenements/participants/${encodeURIComponent(id)}`);
      const t = r.ticket || r.inscription; const titre = t.event_titre;
      const date = t.date_debut || t.date_evt; const lieu = [t.adresse, t.ville, t.pays].filter(Boolean).join(', ');
      const rows = [['Événement', titre], ['Date', dateLong(date)], ['Lieu', lieu], ['Titulaire', t.user_nom || t.nom_complet || [S.me.prenom, S.me.nom].join(' ')], ['Catégorie', t.type_nom || 'Inscription gratuite'], t.nb_personnes > 1 ? ['Personnes', t.nb_personnes] : null, ['Organisateur', t.organisateur_nom]].filter(x => x && x[1]);
      setPane('Mon billet', `<div class="card"><div class="pad"><div class="qr" id="qr" role="img" aria-label="QR code d’entrée"></div><p class="small muted" style="text-align:center;margin:0 0 6px">Présentez ce code à l’entrée</p>${rows.map(([k, v]) => `<div class="kv"><span>${esc(k)}</span><span>${esc(v)}</span></div>`).join('')}</div></div>`);
      const draw = () => { const q = $('#qr'); if (q && r.qr_payload && window.QRCode) { q.innerHTML = ''; new QRCode(q, { text: r.qr_payload, width: 220, height: 220, colorDark: '#0D2B4E', colorLight: '#ffffff', correctLevel: QRCode.CorrectLevel.M }); } else if (q && !window.QRCode) setTimeout(draw, 300); };
      draw();
    } catch (e) { setPane('Mon billet', `<div class="empty"><b>Billet inaccessible</b>${esc(e.message)}</div>`); }
  }

  /* ---------- notifications ---------- */
  async function paneNotifs() {
    if (!(await needLogin('Connectez-vous pour voir vos notifications.'))) { location.hash = '#/fil'; return; }
    setPane('Notifications', '<div class="sk skc" style="height:80px"></div>');
    try {
      const r = await api('/api/notifications?limit=30'); const l = r.notifications || [];
      const href = n => {
        const d = n.data || {};
        if (d.lien_m) return d.lien_m;
        if (d.lien) {
          const L = String(d.lien), ev = /evenements-app\.html\?gerer_evenement=(\d+)/.exec(L), cr = /compte-rendu\.html\?evt=(\d+)/.exec(L);
          return ev ? '#/mesevenements/' + ev[1] + '/inscrits' : cr ? '#/cr/' + cr[1] : L;
        }
        if (d.demande_id) return '#/reseaupro/contacts';
        if (d.conversation_id) return '#/conv/' + d.conversation_id;
        if (d.evenement_id || d.event_id) return '#/evenement/' + (d.evenement_id || d.event_id);
        if (d.follower_id) return '#/profil/' + d.follower_id;
        if (d.initiative_id) return '#/profil/i/' + d.initiative_id;
        if (d.formation_id) return '#/formations/' + d.formation_id;
        if (d.cta === 'passer_premium') return '#/abonnement';
        return '#/accueil';
      };
      const html = l.length ? `<div class="lst">${l.map(n => `<a class="li" ${n.data && n.data.with_user_id ? `href="#" data-write="${esc(n.data.with_user_id)}"` : `href="${esc(href(n))}"`} style="${n.lue ? '' : 'background:var(--orange-l)'}"><span class="ic">${ic('bell')}</span><span class="sp"><span class="t">${esc(n.titre)}</span><br><span class="d">${esc(tronqMot(strip(n.contenu || ''), 160))} · ${esc(ago(n.created_at))}</span></span></a>`).join('')}</div>` : `<div class="empty"><div class="ei">${ic('bell', 'l')}</div><b>Aucune notification</b>Vous êtes à jour.</div>`;
      setPane('Notifications', html);
      /* Activation en douceur (2026-10-13) : si cet appareil n'a pas encore les notifications, un bandeau propose de les activer ici. */
      if (window.DaNotifInvite) window.DaNotifInvite.proposable(S.me).then(ok => {
        const b = $('#pane-body'); if (!ok || !b || $('#notif-act')) return;
        b.insertAdjacentHTML('afterbegin', '<div class="card pad" id="notif-act" style="background:var(--navy);color:#fff;border:0;display:flex;flex-direction:column;gap:8px"><b>🔔 Recevez-les directement sur votre téléphone</b><span class="small" style="color:rgba(255,255,255,.85)">Activez les notifications pour ne plus rien rater, même application fermée.</span><button type="button" class="btn sm" id="notif-act-b" style="background:#F5D061;border-color:#F5D061;color:var(--navy)">Activer les notifications</button></div>');
        const bt = $('#notif-act-b');
        bt.onclick = async () => { bt.disabled = true; try { const r = await window.DaNotifInvite.activerMaintenant(); if (r.ok) { toast('Notifications activées ✓'); $('#notif-act').remove(); } else { toast('Autorisation non accordée.', true); bt.disabled = false; } } catch (e) { toast('Impossible d’activer. ' + e.message, true); bt.disabled = false; } };
      }).catch(() => { });
      if (r.non_lues) { api('/api/notifications/lire-tout', { method: 'POST', body: {} }).then(() => { S.unreadNotif = 0; paintBadges(); }).catch(() => { }); }
    } catch (e) { setPane('Notifications', `<div class="empty"><b>Indisponible</b>${esc(e.message)}</div>`); }
  }

  /* ---------- panneau plein écran ---------- */
  /* Partage d'un lien public (2026-10-07, demande explicite) : événements, publications, comptes-rendus. Le destinataire ouvre le
     lien SANS compte Diaspo'Actif (pages publiques, voir m-redirect.js pour l'arrivée sur téléphone). Pas de « text » : WhatsApp
     collerait ce texte avant le lien au lieu de déplier l'aperçu (même constat que le partage d'événement du site). */
  async function partagerLien(url, titre) {
    try { if (navigator.share) { await navigator.share({ title: titre || 'Diaspo’Actif', url }); return; } }
    catch (er) { if (er && er.name === 'AbortError') return; }
    try { await navigator.clipboard.writeText(url); toast('Lien copié ✓'); return; } catch (er) { /* presse-papiers refusé */ }
    openSheet('<h3 style="margin:0 0 8px">Partager</h3><p class="small muted" style="margin:0 0 8px">Copiez ce lien : il s’ouvre sans compte.</p><input class="fi" id="sh-url" readonly value="' + esc(url) + '">');
    const i = $('#sh-url'); if (i) { i.focus(); i.select(); }
  }
  /* Partager un événement (2026-10-13, demande explicite : « quand on envoie un événement à une personne, la cartouche apparaît avec les informations »).
     Connecté : une fenêtre propose le lien (WhatsApp… : l'aperçu du lien porte déjà image, titre, date et lieu) OU l'e-mail avec la carte complète ;
     non connecté : partage du lien directement, comme avant. */
  function partagerEvt(url, titre, id) {
    if (!S.me || !id) return partagerLien(url, titre);
    const close = openSheet(`<h3 style="margin:0 0 10px">Partager cet événement</h3>
      <p class="small muted" style="margin:0 0 10px">${esc(titre)}</p>
      <div id="pe-info" class="small muted" style="margin:0 0 8px" role="status"></div>
      <button type="button" class="btn block" id="pe-lien">${ic('share', 's')} Envoyer le lien (WhatsApp…)</button>
      <button type="button" class="btn out block" id="pe-mail" style="margin-top:8px">✉️ Envoyer par e-mail (affiche, date, lieu)</button>
      <div id="pe-mailbox" hidden style="margin-top:8px"><input type="text" id="pe-mailin" inputmode="email" autocomplete="email" placeholder="adresse@exemple.com (jusqu’à 5, séparées par une virgule)" style="width:100%;box-sizing:border-box;padding:12px;border:1.5px solid var(--line,#d1d5db);border-radius:12px;font:inherit;font-size:15px"><button type="button" class="btn block" id="pe-mailgo" style="margin-top:8px">Envoyer l’e-mail</button></div>`);
    $('#pe-lien').onclick = () => { close(); partagerLien(url, titre); };
    $('#pe-mail').onclick = () => { $('#pe-mailbox').hidden = false; $('#pe-mail').hidden = true; $('#pe-mailin').focus(); };
    $('#pe-mailgo').onclick = async () => {
      const go = $('#pe-mailgo'); go.disabled = true; go.textContent = 'Envoi…';
      try {
        const j = await api('/api/evenements/' + encodeURIComponent(id) + '/envoyer-email', { method: 'POST', body: { emails: $('#pe-mailin').value } });
        $('#pe-info').textContent = j.envoyes > 1 ? `✅ E-mail envoyé à ${j.envoyes} personnes.` : '✅ E-mail envoyé.'; go.textContent = '✓ Envoyé';
      } catch (er) { go.disabled = false; go.textContent = 'Envoyer l’e-mail'; $('#pe-info').textContent = er.message || 'Envoi impossible.'; }
    };
  }
  /* Lien unique à chaque partage (&r=) : WhatsApp garde un aperçu raté pour toujours par adresse exacte (voir partagerEvenement du site). */
  const jetonPartage = () => Date.now().toString(36);
  function paneShare(url, titre) {
    const b = $('#pane-share'); if (!b) return;
    b.hidden = false; b.onclick = () => partagerLien(url, titre);
  }
  function setPane(title, html, foot, keepFoot) {
    const p = $('#pane'); p.hidden = false; document.body.style.overflow = 'hidden';
    if (!p.dataset.built) {
      p.innerHTML = `<div class="phead"><button class="ibtn" id="pane-back" aria-label="Retour">${ic('back')}</button><h2 id="pane-title"></h2><button class="ibtn" id="pane-share" aria-label="Partager" hidden>${ic('share')}</button><button class="ibtn" id="pane-more" aria-label="Actions" hidden>${ic('more')}</button></div><div class="pbody" id="pane-body"></div><div class="pfoot" id="pane-foot" hidden></div>`;
      p.dataset.built = '1'; $('#pane-back').onclick = () => { if (history.length > 1) history.back(); else location.hash = '#/' + (S.tab || 'fil'); };
    }
    $('#pane-title').textContent = title || '';
    const psh = $('#pane-share'); if (psh) { psh.hidden = true; psh.onclick = null; }
    const pmo = $('#pane-more'); if (pmo) { pmo.hidden = true; pmo.onclick = null; }
    const b = $('#pane-body'); b.innerHTML = html; if (!keepFoot || true) b.scrollTop = 0;
    const f = $('#pane-foot');
    if (keepFoot) { f.hidden = false; f.style.padding = '0'; }
    else { f.style.padding = ''; f.hidden = !foot; f.innerHTML = foot || ''; }
  }
  function closePane() {
    const p = $('#pane'); if (!p || p.hidden) { S.pane = null; return; }
    p.hidden = true; document.body.style.overflow = ''; clearInterval(S.chatTimer); S.pane = null;
    const f = $('#pane-foot'); if (f) { f.innerHTML = ''; f.hidden = true; }
  }
  const SITE_PAGES = { inscriptions: 'inscriptions-admin.html', boutique: 'vitrines.html', produit: 'vitrines.html', tracker: 'dashboard-initiative.html#tracker', mesevenements: 'dashboard-initiative.html#evenements', cotisations: 'dashboard-initiative.html#adhesions-init', mescagnottes: 'dashboard-initiative.html#cagnottes', msgboutique: 'dashboard-initiative.html#messages-vitrine', associe: 'mon-associe.html', reseaupro: 'reseau.html', businessplan: 'business-plan.html', formations: 'formations.html', creationformation: 'dashboard-initiative.html#formations-gestion', cvlettres: 'dashboard-utilisateur.html', parrainage: 'parrainage.html', confidentialite: 'confidentialite.html', abonnement: 'mon-abonnement.html', centrefinancier: 'centre-financier.html', sondages: 'sondages.html' };
  function openSheet(inner) {
    const sh = $('#sheet'); sh.hidden = false; const close = () => { sh.hidden = true; sh.innerHTML = ''; };
    sh.innerHTML = '<div class="sh" role="dialog" aria-modal="true"><div class="grip"></div><div class="sb">' + inner + '</div></div>';
    sh.onclick = e => { if (e.target === sh) close(); }; return close;
  }
  function openPane(a, b, c) {
    S.pane = { k: a === 'conv' ? 'conv' : a };
    const done = () => { renderTop(); };
    if (a === 'evenement') paneEvent(b);
    else if (a === 'conv') paneConv(b);
    else if (a === 'billets') paneBillets();
    else if (a === 'billet') paneBillet(b, c);
    else if (a === 'notifs') paneNotifs();
    else if (a === 'post') panePost(b);
    else if (a === 'outils') paneOutils();
    else if (a === 'cr') paneCR(b, c);
    else if (a === 'actualites') paneActus();
    else if (a === 'comptesrendus') paneCRListe();
    else if (a === 'cagnottes') paneCagnottes(b);
    else if (a === 'videos') paneVideos();
    else if (a === 'video') paneVideo(b);
    else if (window.MMods && typeof window.MMods[a] === 'function') window.MMods[a](b, c);
    else if (SITE_PAGES[a]) { attendreModule(a, b, c); return; }
    else { location.hash = '#/accueil'; return; }
    done();
  }
  /* Un écran « m-mod-*.js » pas encore chargé (réseau mobile lent, fichier en échec) ne renvoie JAMAIS vers l'ancienne page du site
     (2026-10-08, signalé : le compte initiative « revenait par moment à l'ancienne interface » — Mes événements, Cotisations et Messages boutique
     pointaient vers l'ancien tableau de bord dès que leur fichier n'était pas encore arrivé). On attend la fin du chargement ; si l'écran manque
     vraiment, un message propose de réessayer. L'ancienne page n'est proposée que sur demande explicite, en petit. */
  function attendreModule(a, b, c) {
    setPane('Chargement…', '<div class="sk skc"></div><div class="sk skc" style="height:120px"></div>');
    const verifie = () => {
      if (window.MMods && typeof window.MMods[a] === 'function') { window.MMods[a](b, c); renderTop(); return; }
      setPane('Chargement impossible', `<div class="empty"><div class="ei">${ic('doc', 'l')}</div><b>Cet écran n’a pas pu se charger</b>Vérifiez votre connexion puis réessayez.<br><br><button class="btn" id="mod-retry">Réessayer</button><br><br><a class="small" style="text-decoration:underline" href="${attrUrl(SITE_PAGES[a])}">Ouvrir la page de l’ancien site</a></div>`);
      $('#mod-retry').onclick = () => location.reload();
    };
    if (document.readyState === 'complete') verifie(); else window.addEventListener('load', verifie, { once: true });
  }

  /* ---------- démarrage ---------- */
  /* Un téléphone dont le navigateur est réglé sur « Version pour ordinateur » (réglage mémorisé par site) affiche la page sur ~980 px de large :
     tout paraît minuscule. On le détecte (écran tactile étroit, mais zone d'affichage large) et on explique comment corriger. */
  function checkDesktopMode() {
    try {
      const touch = window.matchMedia && matchMedia('(any-pointer:coarse)').matches;
      const sw = Math.min(screen.width, screen.height);
      if (!touch || sw > 600 || window.innerWidth < 700) return;
      if (sessionStorage.getItem('m-desk-off')) return;
    } catch (e) { return; }
    const b = document.createElement('div'); b.id = 'desk-banner'; b.setAttribute('role', 'alert');
    b.innerHTML = '<b>Affichage réduit :</b> votre navigateur est en « version pour ordinateur ». Ouvrez le menu ⋮ du navigateur puis décochez <b>Version pour ordinateur</b> pour un affichage adapté au téléphone. <button type="button" aria-label="Fermer">OK</button>';
    b.querySelector('button').onclick = () => { b.remove(); try { sessionStorage.setItem('m-desk-off', '1'); } catch (e) { } };
    document.body.insertBefore(b, document.body.firstChild);
  }
  /* Bandeau « TEST PRIVÉ » : visible partout hors du vrai site, pour ne jamais confondre la version de test et la version publique. */
  function marquerTestPrive() {
    if (!isTestEnv()) return;
    const t = document.createElement('div'); t.id = 'test-ribbon'; t.setAttribute('aria-hidden', 'true'); t.textContent = 'TEST PRIVÉ · données fictives';
    document.body.appendChild(t); document.title = 'TEST · ' + document.title;
  }
  /* Une page restée ouverte pendant une mise à jour garde l'ancien code en mémoire : on compare sa version à celle de m.html et on propose d'actualiser. */
  function versionPage() { const s = Array.from(document.scripts).find(x => /assets\/m\.js/.test(x.src)); const m = s && /[?&]v=([^&]+)/.exec(s.src); return m ? m[1] : ''; }
  async function verifierVersion() {
    if (document.getElementById('maj-banner')) return;
    try {
      const t = await (await fetch('m.html', { cache: 'no-store' })).text(); const m = /assets\/m\.js\?v=([A-Za-z0-9._-]+)/.exec(t); const cur = versionPage();
      if (m && cur && m[1] !== cur) {
        const b = document.createElement('div'); b.id = 'maj-banner'; b.setAttribute('role', 'alert');
        b.innerHTML = 'Une nouvelle version est disponible. <button type="button">Actualiser</button>';
        b.querySelector('button').onclick = () => { location.reload(); };
        document.body.appendChild(b);
      }
    } catch (e) { /* hors connexion : on réessaiera plus tard */ }
  }
  async function init() {
    marquerTestPrive();
    if (isTestEnv()) await new Promise(r => { const s = document.createElement('script'); s.src = 'assets/m-test.js'; s.onload = s.onerror = r; document.head.appendChild(s); });
    checkDesktopMode();
    $('#view').innerHTML = TABS.map(t => `<section id="t-${t}" hidden></section>`).join('');
    window.addEventListener('hashchange', () => route());
    document.addEventListener('keydown', e => { if (e.key === 'Escape') { const v = $('.viewer'); if (v) v.remove(); } });
    /* Les modules « m-mod-*.js » sont chargés en différé après ce fichier : on attend qu'ils soient tous exécutés (DOMContentLoaded) avant de router, sinon une route de module arrivait avant son enregistrement et renvoyait vers la page du site. */
    /* readyState vaut déjà « interactive » pendant l'exécution des scripts différés : on attend l'événement, avec un délai de secours si jamais il est déjà passé. */
    if (document.readyState !== 'complete') await Promise.race([new Promise(r => document.addEventListener('DOMContentLoaded', r, { once: true })), new Promise(r => setTimeout(r, 1500))]);
    await loadMe();
    /* 2026-11-02 (demande explicite) : une personne déjà connectée qui revient sur l'appli arrive sur son profil public (onglet « Moi » : Reels en haut, puis fil filtrable avec créer et « Mes actualités »).
       Une seule fois par session, et seulement quand aucune destination précise n'est demandée (lien partagé, notification…). */
    try {
      if (S.me && (!location.hash || /^#\/?(accueil)?$/.test(location.hash)) && !sessionStorage.getItem('da_atterrissage_m')) {
        sessionStorage.setItem('da_atterrissage_m', '1');
        if (!S.me.relais_invite_fiche_id) location.hash = '#/moi';
      }
    } catch (e) { }
    route(true);
    setInterval(() => { if (!document.hidden) { refreshBadges(); verifierVersion(); } }, 45000); setTimeout(verifierVersion, 4000);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) { refreshBadges(); verifierVersion(); } });
    if ('serviceWorker' in navigator) { /* le site est « réseau uniquement » : rien à enregistrer */ }
  }
  window.MMods = window.MMods || {};
  window.MApp = { S, viewFilMoi: () => viewFil(true), refreshTab, api, esc, strip, md, linkify, richHtml, ic, ICONS, setPane, paneShare, partagerLien, jetonPartage, closePane, openSheet, toast, needLogin, openLogin, loginCard, mediaBlock, videoBlock, money, dateLong, parseDay, ago, hhmm, dayLabel, initials, attrUrl, safeUrl, premiumLocked, premiumSheet, loadPremium, afterAuthChange, ROLE_LABEL, paintBadges };
  init();
})();
