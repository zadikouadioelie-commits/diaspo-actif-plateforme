/* ═════════════════════════════════════════════════
   assets/koffi-comptes-rendus.js — KOFFI RÉDIGE LE COMPTE-RENDU D'UN ÉVÉNEMENT (2026-12-02)
   ═════════════════════════════════════════════════
   Autonome (CSS injecté, préfixe .kcrr-). Site (comptes-rendus.html) ET téléphone (écran « Comptes-rendus » de m.html).

   KoffiCR.monter(element, { telephone, apres })   → met dans `element` le bouton « Koffi rédige votre compte-rendu » + les cartouches ROUGES « Brouillon de Koffi »
                                                        (Modifier / Publier / Supprimer). Ouvre aussitôt la fenêtre si l'adresse contient ?koffi=1 (lien proposé par Koffi de navigation).
   KoffiCR.ouvrir({ telephone, apres })              → la fenêtre : 1) choisir l'événement terminé ; 2) joindre 1 à 5 PDF/photos et/ou coller du texte ; 3) Koffi rédige un BROUILLON.
   KoffiCR.cartouches(element, { apres })            → seulement les cartouches rouges.

   Toutes les règles (majorité, pays, crédit, droits, formats, poids, événement terminé, compte-rendu déjà existant) sont décidées par le SERVEUR (/api/kofi/comptes-rendus/*) :
   ici on n'affiche que ce qu'il renvoie. Rien n'est publié par Koffi : publier est un geste du propriétaire (bouton « Publier » de la cartouche, ou l'éditeur).
   ═════════════════════════════════════════════════ */
(function () {
  'use strict';
  if (window.KoffiCR) return;

  var T = {
    bouton: 'Koffi rédige votre compte-rendu', boutonSous: 'Choisissez l\'événement, donnez 1 à 5 PDF ou du texte : Koffi prépare un brouillon.',
    titre: 'Koffi rédige votre compte-rendu', fermer: 'Fermer',
    etape1: '1. Quel événement ?', etape2: '2. Vos documents ou votre texte',
    aucunEvt: 'Aucun de vos événements terminés n\'est disponible. Le compte-rendu s\'écrit une fois l\'événement terminé, et seulement pour vos propres événements.',
    joindre: 'Joindre des PDF ou des photos', joindreAide: '1 à 5 fichiers (PDF, photos JPEG ou PNG), 3 Mo au total. Glissez-les ici ou touchez le bouton.',
    texteLabel: 'Ou collez ici votre texte (notes, programme, bilan…)', textePlace: 'Collez vos notes, le programme, un bilan, la liste des intervenants…',
    retirer: 'Retirer', rediger: 'Rédiger avec Koffi', lit: 'Koffi lit vos documents et rédige le brouillon… Cela peut prendre une minute.',
    info: 'Les fichiers ne sont envoyés qu\'une fois, à notre prestataire d\'intelligence artificielle (Anthropic), et ne sont pas conservés. Koffi n\'écrit que ce que disent vos documents : relisez-le. Rien n\'est publié sans vous.',
    credit: 'Une rédaction compte pour un crédit Koffi, quel que soit le nombre de documents. Un échec ne coûte rien.',
    pret: 'Le brouillon est prêt', pretSous: 'Il est enregistré dans vos comptes-rendus. Relisez-le, corrigez-le, puis publiez-le quand vous êtes d\'accord.',
    modifier: 'Lire et modifier', plusTard: 'Plus tard', sections: 'Sections', sources: 'Documents lus',
    erreur: 'Une erreur est survenue. Réessayez.', reseau: 'Impossible de joindre le serveur. Vérifiez votre connexion.',
    lourd: '« {nom} » ({taille}) est trop lourd : les fichiers joints ne peuvent pas dépasser 3 Mo au total.',
    format: '« {nom} » n\'est pas pris en compte : je ne sais lire que les PDF et les photos JPEG ou PNG.', trop: 'Cinq fichiers au plus : « {nom} » n\'a pas été ajouté.',
    majTitre: 'Koffi est réservé aux personnes majeures', majCase: 'Je confirme avoir 18 ans ou plus', majBtn: 'Continuer',
    mineur: 'Koffi est réservé aux personnes de 18 ans ou plus. Vous pouvez rédiger le compte-rendu vous-même.',
    pays: 'Koffi n\'est pas disponible dans votre pays pour le moment. Vous pouvez rédiger le compte-rendu vous-même.',
    desactive: 'Koffi est désactivé pour le moment.', indisponible: 'Koffi est épuisé pour le moment : l\'équipe le recharge. Réessayez un peu plus tard.',
    recharge: 'Votre crédit Koffi est épuisé. Rechargez-le pour continuer.', recharger: 'Recharger Koffi', ecrireMoi: 'Écrire le compte-rendu moi-même',
    rouge: 'Brouillon de Koffi', rougeSous: 'Rédigé par Koffi à partir de vos documents — à relire avant de publier.',
    mod: 'Modifier', pub: 'Publier', sup: 'Supprimer',
    confPub: 'Publier ce compte-rendu ? Il sera visible de tous et publié dans le fil d\'actualité.', confSup: 'Supprimer ce brouillon de Koffi ? Cette action est définitive.',
    publie: 'Compte-rendu publié.', supprime: 'Brouillon supprimé.', publication: 'Publication…', suppression: 'Suppression…', charge: 'Chargement…'
  };
  var OCTETS_MAX = 3 * 1000 * 1000, FICHIERS_MAX = 5;
  var S = { opts: {}, etat: null, evt: 0, fichiers: [], occupe: false, voile: null, opener: null };

  var CSS = [
    '.kcrr-act,.kcrr-act *,.kcrr-voile,.kcrr-voile *,.kcrr-rouges,.kcrr-rouges *{box-sizing:border-box}',
    '.kcrr-act{margin:0 0 14px}',
    '.kcrr-go{display:flex;align-items:center;gap:12px;width:100%;border:1px solid rgba(227,192,110,.55);cursor:pointer;background:linear-gradient(135deg,#0B1226,#14305A);color:#fff;border-radius:14px;padding:12px 14px;text-align:left;font-family:inherit;box-shadow:0 6px 20px rgba(2,12,27,.35)}',
    '.kcrr-go:hover{border-color:#E3C06E}.kcrr-go:focus-visible{outline:3px solid #E3C06E;outline-offset:2px}',
    '.kcrr-go img{width:46px;height:46px;border-radius:50%;background:#fff;flex:none}',
    '.kcrr-go b{display:block;font-size:15.5px;color:#E3C06E}.kcrr-go span{display:block;font-size:12.5px;line-height:1.4;color:#dbe4f3;margin-top:2px}',
    '.kcrr-rouges{display:flex;flex-direction:column;gap:12px;margin:0 0 14px}',
    '.kcrr-rouge{background:linear-gradient(160deg,#8f1d1d,#b3261e 60%,#7f1d1d);color:#fff;border-radius:16px;padding:14px 16px;box-shadow:0 8px 24px rgba(127,29,29,.45);border:1px solid rgba(255,255,255,.22)}',
    '.kcrr-rouge .kcrr-tag{display:inline-flex;align-items:center;gap:8px;font-weight:800;font-size:11.5px;letter-spacing:.09em;text-transform:uppercase;color:#FFE9A8}',
    '.kcrr-rouge .kcrr-tag img{width:24px;height:24px;border-radius:50%;background:#fff}',
    '.kcrr-rouge h3{margin:8px 0 2px;font-size:18px;line-height:1.25;color:#fff;font-family:inherit}',
    '.kcrr-rouge .kcrr-m{font-size:12.5px;color:#ffe3e0;margin:0 0 6px}',
    '.kcrr-rouge .kcrr-x{font-size:13.5px;line-height:1.5;color:#fff;margin:6px 0 8px;overflow-wrap:anywhere}',
    '.kcrr-rouge .kcrr-s{font-size:11.5px;color:#ffd9d4;margin:0 0 10px;overflow-wrap:anywhere}',
    '.kcrr-bts{display:flex;flex-wrap:wrap;gap:8px}',
    '.kcrr-b{border:0;cursor:pointer;border-radius:10px;min-height:44px;padding:0 16px;font:800 14px inherit;font-family:inherit;text-decoration:none;display:inline-flex;align-items:center;justify-content:center;gap:6px}',
    '.kcrr-b:focus-visible{outline:3px solid #fff;outline-offset:2px}.kcrr-b:disabled{opacity:.55;cursor:not-allowed}',
    '.kcrr-b.or{background:#E3C06E;color:#2a1a00}.kcrr-b.bl{background:#fff;color:#8f1d1d}.kcrr-b.vide{background:transparent;color:#fff;border:1.5px solid rgba(255,255,255,.75)}',
    '.kcrr-b.vide:hover{background:rgba(255,255,255,.14)}',
    '.kcrr-msg{margin:8px 0 0;font-size:12.5px;font-weight:700;color:#fff}.kcrr-msg.bad{color:#ffe3e0;background:rgba(0,0,0,.28);border-radius:8px;padding:6px 9px}',
    /* Fenêtre */
    '.kcrr-voile{position:fixed;inset:0;z-index:10060;background:rgba(2,8,20,.74);display:flex;align-items:flex-start;justify-content:center;padding:18px 12px;overflow-y:auto;font-family:inherit}',
    '.kcrr-box{position:relative;width:100%;max-width:640px;background:#0F1B33;color:#EAF0FA;border:1px solid rgba(227,192,110,.5);border-radius:18px;box-shadow:0 24px 70px rgba(0,0,0,.6);margin:auto 0}',
    '.kcrr-hd{display:flex;align-items:center;gap:10px;padding:14px 16px;border-bottom:1px solid rgba(255,255,255,.12)}',
    '.kcrr-hd img{width:44px;height:44px;border-radius:50%;background:#fff;flex:none}.kcrr-hd h2{flex:1;margin:0;font-size:18px;color:#E3C06E;font-family:inherit}',
    '.kcrr-x2{border:0;background:rgba(255,255,255,.12);color:#fff;width:40px;height:40px;border-radius:10px;font-size:20px;cursor:pointer}.kcrr-x2:hover{background:rgba(255,255,255,.24)}',
    '.kcrr-x2:focus-visible,.kcrr-box :is(button,a,input,textarea):focus-visible{outline:3px solid #E3C06E;outline-offset:2px}',
    '.kcrr-bd{padding:14px 16px 18px}',
    '.kcrr-bd h3{margin:14px 0 8px;font-size:15px;color:#fff;font-family:inherit}.kcrr-bd h3:first-child{margin-top:0}',
    '.kcrr-bd p{margin:0 0 10px;font-size:13.5px;line-height:1.55;color:#dbe4f3}',
    '.kcrr-evts{display:flex;flex-direction:column;gap:8px;max-height:260px;overflow-y:auto;padding:2px}',
    '.kcrr-evt{display:flex;gap:10px;align-items:flex-start;border:1.5px solid rgba(255,255,255,.22);border-radius:12px;padding:10px 12px;cursor:pointer;background:rgba(255,255,255,.04);min-height:48px}',
    '.kcrr-evt input{margin-top:3px;width:18px;height:18px;accent-color:#E3C06E;flex:none}',
    '.kcrr-evt.on{border-color:#E3C06E;background:rgba(227,192,110,.14)}.kcrr-evt.off{opacity:.62;cursor:not-allowed}',
    '.kcrr-evt b{display:block;font-size:14px;color:#fff;overflow-wrap:anywhere}.kcrr-evt small{display:block;font-size:12px;color:#c4d0e6;margin-top:2px;line-height:1.4}',
    '.kcrr-evt .kcrr-pas{color:#ffd2cc}',
    '.kcrr-drop{border:2px dashed rgba(227,192,110,.65);border-radius:14px;padding:14px;text-align:center;background:rgba(255,255,255,.04)}.kcrr-drop.sur{background:rgba(227,192,110,.16)}',
    '.kcrr-drop small{display:block;font-size:12px;color:#c4d0e6;margin-top:8px;line-height:1.45}',
    '.kcrr-fich{list-style:none;margin:10px 0 0;padding:0;display:flex;flex-direction:column;gap:6px;text-align:left}',
    '.kcrr-fich li{display:flex;align-items:center;gap:8px;background:rgba(255,255,255,.08);border-radius:10px;padding:6px 6px 6px 10px;font-size:13px;color:#fff}',
    '.kcrr-fich li span{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.kcrr-fich li em{font-style:normal;color:#c4d0e6;font-size:11.5px;flex:none}',
    '.kcrr-fich button{border:0;background:rgba(255,255,255,.14);color:#fff;border-radius:8px;min-width:44px;height:36px;cursor:pointer;font:700 12.5px inherit;font-family:inherit}',
    '.kcrr-bd textarea{width:100%;min-height:110px;resize:vertical;border:1px solid rgba(255,255,255,.3);border-radius:12px;padding:10px 12px;font:14px/1.45 inherit;font-family:inherit}',
    'html body .kcrr-box textarea{color:#000!important;-webkit-text-fill-color:#000!important;caret-color:#000;background:#fff!important;color-scheme:light}html body .kcrr-box textarea::placeholder{color:#475569!important;-webkit-text-fill-color:#475569!important;opacity:1}',
    '.kcrr-bd label.kcrr-l{display:block;font-size:13px;font-weight:700;color:#fff;margin:12px 0 6px}',
    '.kcrr-note{font-size:11.5px;line-height:1.5;color:#b9c6df;margin:10px 0 0}',
    '.kcrr-err{margin:10px 0 0;padding:9px 12px;border-radius:10px;background:#5b1414;color:#ffe3e0;font-size:13px;font-weight:700;border:1px solid #b3261e;white-space:pre-wrap}',
    '.kcrr-bd .kcrr-b.or{width:100%;margin-top:12px;min-height:48px;font-size:15px}.kcrr-bd .kcrr-b.vide{color:#fff;border-color:rgba(255,255,255,.6)}',
    '.kcrr-att{display:flex;flex-direction:column;align-items:center;gap:12px;padding:26px 8px;text-align:center}',
    '.kcrr-spin{width:40px;height:40px;border-radius:50%;border:4px solid rgba(255,255,255,.2);border-top-color:#E3C06E;animation:kcrr-t 1s linear infinite}@keyframes kcrr-t{to{transform:rotate(360deg)}}',
    '@media (prefers-reduced-motion:reduce){.kcrr-spin{animation-duration:3s}}',
    '.kcrr-res{background:rgba(255,255,255,.06);border:1px solid rgba(227,192,110,.4);border-radius:14px;padding:12px 14px;margin:10px 0}',
    '.kcrr-res b{color:#E3C06E}.kcrr-res ul{margin:6px 0 0;padding-left:18px;font-size:13px;color:#fff}.kcrr-res li{margin:3px 0}',
    '@media (max-width:480px){.kcrr-voile{padding:0}.kcrr-box{border-radius:0;min-height:100vh;border-left:0;border-right:0}.kcrr-go{padding:10px 12px}}'
  ].join('\n');

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function api(method, url, body) {
    return fetch(url, { method: method, credentials: 'same-origin', headers: body ? { 'Content-Type': 'application/json' } : undefined, body: body ? JSON.stringify(body) : undefined })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (d) { return { status: r.status, ok: r.ok, data: d }; }); });
  }
  function css() { if (document.getElementById('kcrr-css')) return; var s = document.createElement('style'); s.id = 'kcrr-css'; s.textContent = CSS; document.head.appendChild(s); }
  function el(tag, cls, html) { var e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; }
  function dateFr(ymd) { var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(ymd || '')); if (!m) return ''; var mois = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre']; return Number(m[3]) + ' ' + mois[Number(m[2]) - 1] + ' ' + m[1]; }
  function taille(n) { return n >= 1e6 ? (n / 1e6).toFixed(1).replace('.', ',') + ' Mo' : Math.max(1, Math.round(n / 1000)) + ' Ko'; }
  function fmt(t, o) { return String(t).replace(/\{(\w+)\}/g, function (_, k) { return o[k] == null ? '' : o[k]; }); }
  /* Seuls les liens relatifs vers une page du site sont suivis (l'adresse vient du serveur, mais on ne suit rien d'autre). */
  function lienSur(l) { return /^[\w\-]+\.html(\?[\w=&%\-]*)?$/.test(String(l || '')) ? l : '#'; }
  function logo() { return '<img src="/assets/logo.png" alt="" width="46" height="46">'; }

  /* ── Cartouches rouges « Brouillon de Koffi » ── */
  function cartouches(conteneur, opts) {
    css(); opts = opts || {};
    if (!conteneur) return Promise.resolve();
    return api('GET', '/api/kofi/comptes-rendus/brouillons').then(function (r) {
      conteneur.innerHTML = '';
      var liste = r.ok && r.data && r.data.brouillons ? r.data.brouillons : [];
      if (!liste.length) { conteneur.style.display = 'none'; return; }
      conteneur.style.display = '';
      var tout = el('div', 'kcrr-rouges'); tout.setAttribute('role', 'list');
      liste.forEach(function (b) {
        var c = el('article', 'kcrr-rouge'); c.setAttribute('role', 'listitem');
        c.innerHTML = '<span class="kcrr-tag"><img src="/assets/logo.png" alt="" width="24" height="24">' + esc(T.rouge) + '</span>'
          + '<h3>' + esc(b.titre) + '</h3>'
          + '<p class="kcrr-m">' + esc(T.rougeSous) + (b.date_evt ? ' · Événement du ' + esc(dateFr(b.date_evt)) : '') + (b.ville ? ' · ' + esc(b.ville) : '') + '</p>'
          + (b.extrait ? '<p class="kcrr-x">' + esc(b.extrait) + (b.extrait.length >= 220 ? '…' : '') + '</p>' : '')
          + (b.sources ? '<p class="kcrr-s">' + esc(T.sources) + ' : ' + esc(b.sources) + '</p>' : '')
          + '<div class="kcrr-bts"><a class="kcrr-b or" href="' + esc(lienSur(b.lien)) + '">✏️ ' + esc(T.mod) + '</a><button type="button" class="kcrr-b bl" data-a="pub">📣 ' + esc(T.pub) + '</button><button type="button" class="kcrr-b vide" data-a="sup">🗑️ ' + esc(T.sup) + '</button></div>'
          + '<p class="kcrr-msg" role="status" aria-live="polite" hidden></p>';
        var msg = c.querySelector('.kcrr-msg'), bts = c.querySelectorAll('button');
        function dire(t, mauvais) { msg.hidden = !t; msg.textContent = t || ''; msg.className = 'kcrr-msg' + (mauvais ? ' bad' : ''); }
        function bloquer(v) { for (var i = 0; i < bts.length; i++) bts[i].disabled = v; }
        c.querySelector('[data-a="pub"]').onclick = function () {
          if (!window.confirm(T.confPub)) return;
          bloquer(true); dire(T.publication);
          api('POST', '/api/evenements/' + encodeURIComponent(b.evenement_id) + '/compte-rendu/publier', {}).then(function (x) {
            if (!x.ok) { bloquer(false); dire((x.data && x.data.error) || T.erreur, true); return; }
            dire(T.publie); setTimeout(function () { cartouches(conteneur, opts); if (opts.apres) opts.apres('publie'); }, 700);
          }).catch(function () { bloquer(false); dire(T.reseau, true); });
        };
        c.querySelector('[data-a="sup"]').onclick = function () {
          if (!window.confirm(T.confSup)) return;
          bloquer(true); dire(T.suppression);
          api('DELETE', '/api/kofi/comptes-rendus/brouillons/' + encodeURIComponent(b.evenement_id)).then(function (x) {
            if (!x.ok) { bloquer(false); dire((x.data && x.data.error) || T.erreur, true); return; }
            cartouches(conteneur, opts); if (opts.apres) opts.apres('supprime');
          }).catch(function () { bloquer(false); dire(T.reseau, true); });
        };
        tout.appendChild(c);
      });
      conteneur.appendChild(tout);
    }).catch(function () { conteneur.innerHTML = ''; conteneur.style.display = 'none'; });
  }

  /* ── Fenêtre de rédaction ── */
  function fermer() {
    if (S.occupe) return;
    document.removeEventListener('keydown', touche, true);
    if (S.voile) { S.voile.remove(); S.voile = null; }
    document.body.style.overflow = S.overflow || '';
    if (S.opener && S.opener.focus) { try { S.opener.focus(); } catch (e) { /* sans importance */ } }
  }
  function touche(e) {
    if (!S.voile) return;
    if (e.key === 'Escape') { e.preventDefault(); fermer(); return; }
    if (e.key !== 'Tab') return;
    var f = S.voile.querySelectorAll('button:not([disabled]),a[href],input:not([disabled]),textarea'); if (!f.length) return;
    var p = f[0], d = f[f.length - 1];
    if (e.shiftKey && document.activeElement === p) { e.preventDefault(); d.focus(); } else if (!e.shiftKey && document.activeElement === d) { e.preventDefault(); p.focus(); }
  }
  function corps() { return S.voile ? S.voile.querySelector('.kcrr-bd') : null; }
  function erreur(msg) { var b = corps(); if (!b) return; var e = b.querySelector('.kcrr-err'); if (!e) { e = el('div', 'kcrr-err'); e.setAttribute('role', 'alert'); b.appendChild(e); } e.textContent = msg; try { e.scrollIntoView({ block: 'nearest' }); } catch (x) { /* sans importance */ } }

  function ouvrir(opts) {
    css(); S.opts = opts || {}; S.evt = 0; S.fichiers = []; S.etat = null; S.occupe = false;
    if (S.voile) S.voile.remove();
    S.opener = document.activeElement;
    var v = el('div', 'kcrr-voile'); v.setAttribute('role', 'dialog'); v.setAttribute('aria-modal', 'true'); v.setAttribute('aria-labelledby', 'kcrr-ti');
    v.innerHTML = '<div class="kcrr-box"><div class="kcrr-hd">' + logo() + '<h2 id="kcrr-ti">' + esc(T.titre) + '</h2><button type="button" class="kcrr-x2" aria-label="' + esc(T.fermer) + '">✕</button></div><div class="kcrr-bd" aria-live="polite"><p>' + esc(T.charge) + '</p></div></div>';
    v.addEventListener('mousedown', function (e) { if (e.target === v) fermer(); });
    v.querySelector('.kcrr-x2').onclick = fermer;
    document.body.appendChild(v); S.voile = v; S.overflow = document.body.style.overflow; document.body.style.overflow = 'hidden';
    document.addEventListener('keydown', touche, true);
    v.querySelector('.kcrr-x2').focus();
    api('GET', '/api/kofi/comptes-rendus/etat').then(function (r) {
      if (r.status === 401) { corps().innerHTML = '<p>Connectez-vous pour demander à Koffi de rédiger un compte-rendu.</p><a class="kcrr-b or" href="login.html">Se connecter</a>'; return; }
      if (!r.ok) { corps().innerHTML = '<p>' + esc((r.data && r.data.error) || T.erreur) + '</p>'; return; }
      S.etat = r.data; formulaire();
    }).catch(function () { if (corps()) corps().innerHTML = '<p>' + esc(T.reseau) + '</p>'; });
  }

  function formulaire() {
    var b = corps(), e = S.etat; if (!b) return;
    var st = e.etat;
    if (st === 'majorite') {
      b.innerHTML = '<h3>' + esc(T.majTitre) + '</h3><p>' + esc((e.majorite && e.majorite.texte) || '') + '</p><label class="kcrr-l"><input type="checkbox" id="kcrr-maj"> ' + esc(T.majCase) + '</label><button type="button" class="kcrr-b or" id="kcrr-majb" disabled>' + esc(T.majBtn) + '</button>';
      var c = b.querySelector('#kcrr-maj'), bt = b.querySelector('#kcrr-majb');
      c.onchange = function () { bt.disabled = !c.checked; };
      bt.onclick = function () { bt.disabled = true; api('POST', '/api/kofi/majorite', { confirme: true }).then(function () { return api('GET', '/api/kofi/comptes-rendus/etat'); }).then(function (r) { S.etat = r.data; formulaire(); }).catch(function () { erreur(T.reseau); }); };
      return;
    }
    var bloc = { mineur: T.mineur, pays: T.pays, desactive: T.desactive, indisponible: T.indisponible }[st];
    if (bloc) { b.innerHTML = '<p>' + esc(bloc) + '</p><a class="kcrr-b or" href="compte-rendu.html">' + esc(T.ecrireMoi) + '</a>'; return; }
    if (st === 'recharge') {
      b.innerHTML = '<p>' + esc(T.recharge) + '</p><button type="button" class="kcrr-b or" id="kcrr-rec">' + esc(T.recharger) + '</button>';
      b.querySelector('#kcrr-rec').onclick = function () { if (window.KoffiCredit) window.KoffiCredit.ouvrir({ lg: 'fr', page: S.opts.telephone ? 'telephone' : 'comptesrendus', pf: e.portefeuille }); };
      return;
    }
    var evts = e.evenements || [];
    var h = '<h3>' + esc(T.etape1) + '</h3>';
    if (!evts.length) h += '<p>' + esc(T.aucunEvt) + '</p><a class="kcrr-b or" href="compte-rendu.html">' + esc(T.ecrireMoi) + '</a>';
    else {
      h += '<div class="kcrr-evts" role="radiogroup" aria-label="' + esc(T.etape1) + '">' + evts.map(function (x) {
        var pas = !x.choisissable;
        return '<label class="kcrr-evt' + (pas ? ' off' : '') + '"><input type="radio" name="kcrr-evt" value="' + x.id + '"' + (pas ? ' disabled' : '') + '><span><b>' + esc(x.titre) + '</b><small>' + esc(dateFr(x.date)) + (x.ville ? ' · ' + esc(x.ville) : '') + (x.etat === 'koffi' ? ' · brouillon de Koffi (il sera remplacé)' : '') + '</small>' + (pas && x.raison ? '<small class="kcrr-pas">' + esc(x.raison) + '</small>' : '') + '</span></label>';
      }).join('') + '</div>';
      h += '<h3>' + esc(T.etape2) + '</h3><div class="kcrr-drop" id="kcrr-drop"><button type="button" class="kcrr-b or" id="kcrr-j" style="width:auto;margin:0">📎 ' + esc(T.joindre) + '</button><input type="file" id="kcrr-f" accept="application/pdf,image/jpeg,image/png,.pdf,.jpg,.jpeg,.png" multiple hidden><small>' + esc(T.joindreAide) + '</small><ul class="kcrr-fich" id="kcrr-l"></ul></div>';
      h += '<label class="kcrr-l" for="kcrr-t">' + esc(T.texteLabel) + '</label><textarea id="kcrr-t" maxlength="' + ((e.fichiers && e.fichiers.notes_max) || 12000) + '" placeholder="' + esc(T.textePlace) + '"></textarea>';
      h += '<button type="button" class="kcrr-b or" id="kcrr-go" disabled>✨ ' + esc(T.rediger) + '</button>';
      h += '<p class="kcrr-note">' + esc(T.credit) + '</p><p class="kcrr-note">' + esc(T.info) + '</p>';
    }
    b.innerHTML = h;
    if (!evts.length) return;
    var go = b.querySelector('#kcrr-go'), txt = b.querySelector('#kcrr-t'), inp = b.querySelector('#kcrr-f'), drop = b.querySelector('#kcrr-drop');
    function maj() { go.disabled = !(S.evt && (S.fichiers.length || txt.value.trim().length >= 40)); }
    [].forEach.call(b.querySelectorAll('input[name="kcrr-evt"]'), function (r) {
      r.onchange = function () { S.evt = Number(r.value); [].forEach.call(b.querySelectorAll('.kcrr-evt'), function (l) { l.classList.toggle('on', l.contains(r) && r.checked); }); maj(); };
    });
    txt.oninput = maj;
    b.querySelector('#kcrr-j').onclick = function () { inp.click(); };
    inp.onchange = function () { ajouter([].slice.call(inp.files)); inp.value = ''; };
    ['dragenter', 'dragover'].forEach(function (n) { drop.addEventListener(n, function (ev) { ev.preventDefault(); drop.classList.add('sur'); }); });
    ['dragleave', 'drop'].forEach(function (n) { drop.addEventListener(n, function (ev) { ev.preventDefault(); drop.classList.remove('sur'); }); });
    drop.addEventListener('drop', function (ev) { ajouter([].slice.call((ev.dataTransfer && ev.dataTransfer.files) || [])); });
    function ajouter(l) {
      var e0 = b.querySelector('.kcrr-err'); if (e0) e0.remove();
      l.forEach(function (f) {
        var ext = /\.(pdf|jpe?g|png)$/i.test(f.name), type = /^(application\/pdf|image\/jpeg|image\/png)$/.test(f.type);
        if (!ext && !type) return erreur(fmt(T.format, { nom: f.name }));
        if (S.fichiers.length >= FICHIERS_MAX) return erreur(fmt(T.trop, { nom: f.name }));
        var total = S.fichiers.reduce(function (a, x) { return a + x.file.size; }, 0) + f.size;
        if (total > OCTETS_MAX) return erreur(fmt(T.lourd, { nom: f.name, taille: taille(f.size) }));
        S.fichiers.push({ file: f });
      });
      liste(); maj();
    }
    function liste() {
      var ul = b.querySelector('#kcrr-l'); ul.innerHTML = '';
      S.fichiers.forEach(function (x, i) {
        var li = el('li', '', '<span>📄 ' + esc(x.file.name) + '</span><em>' + esc(taille(x.file.size)) + '</em><button type="button" aria-label="' + esc(T.retirer + ' ' + x.file.name) + '">✕</button>');
        li.querySelector('button').onclick = function () { S.fichiers.splice(i, 1); liste(); maj(); };
        ul.appendChild(li);
      });
    }
    go.onclick = function () { lancer(txt.value); };
  }

  function lire(file) { return new Promise(function (ok, ko) { var r = new FileReader(); r.onload = function () { ok({ nom: file.name, data: String(r.result) }); }; r.onerror = ko; r.readAsDataURL(file); }); }
  function lancer(texte) {
    if (S.occupe || !S.evt) return;
    S.occupe = true;
    var b = corps(); var memo = b.innerHTML;
    b.innerHTML = '<div class="kcrr-att"><div class="kcrr-spin" aria-hidden="true"></div><p>' + esc(T.lit) + '</p></div>';
    Promise.all(S.fichiers.map(function (x) { return lire(x.file); })).then(function (fichiers) {
      var ctrl = typeof AbortController === 'function' ? new AbortController() : null, t = setTimeout(function () { if (ctrl) ctrl.abort(); }, 150000);
      return fetch('/api/kofi/comptes-rendus/rediger', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ evenement_id: S.evt, texte: texte || '', fichiers: fichiers }), signal: ctrl ? ctrl.signal : undefined })
        .then(function (r) { clearTimeout(t); return r.json().catch(function () { return {}; }).then(function (d) { return { status: r.status, ok: r.ok, data: d }; }); });
    }).then(function (r) {
      S.occupe = false;
      if (r.ok && r.data && r.data.ok) return reussite(r.data);
      var cb = corps(); if (!cb) return;
      if (r.status === 402) { S.etat.etat = 'recharge'; if (r.data && r.data.portefeuille) S.etat.portefeuille = r.data.portefeuille; return formulaire(); }
      cb.innerHTML = memo; formulaire(); erreur((r.data && r.data.error) || T.erreur);
    }).catch(function (e) {
      S.occupe = false; var cb = corps(); if (!cb) return;
      cb.innerHTML = memo; formulaire(); erreur(e && e.name === 'AbortError' ? 'Koffi met trop de temps à répondre. Essayez avec moins de pages ou moins de documents. Votre crédit n\'a pas été décompté si le brouillon n\'apparaît pas dans la page Comptes-rendus.' : T.reseau);
    });
  }
  function reussite(d) {
    var b = corps(); if (!b) return;
    var br = d.brouillon || {};
    b.innerHTML = '<h3>✅ ' + esc(T.pret) + '</h3><p>' + esc(d.message || T.pretSous) + '</p>'
      + '<div class="kcrr-res"><b>' + esc(br.titre || '') + '</b>' + (br.extrait ? '<p style="margin:6px 0 0">' + esc(br.extrait) + (String(br.extrait).length >= 300 ? '…' : '') + '</p>' : '')
      + (br.sections && br.sections.length ? '<p style="margin:8px 0 0"><b>' + esc(T.sections) + '</b></p><ul>' + br.sections.map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('') + '</ul>' : '')
      + (br.sources ? '<p class="kcrr-note" style="margin-top:8px">' + esc(T.sources) + ' : ' + esc(br.sources) + '</p>' : '') + '</div>'
      + (d.notes && d.notes.length ? '<p class="kcrr-note">' + d.notes.map(esc).join(' ') + '</p>' : '')
      + '<p>' + esc(T.pretSous) + '</p>'
      + '<div class="kcrr-bts" style="margin-top:12px"><a class="kcrr-b or" style="flex:1" href="' + esc(lienSur(d.lien)) + '">✏️ ' + esc(T.modifier) + '</a><button type="button" class="kcrr-b vide" id="kcrr-plus">' + esc(T.plusTard) + '</button></div>';
    b.querySelector('#kcrr-plus').onclick = function () { fermer(); };
    if (S.opts.apres) S.opts.apres('cree');
    var a = b.querySelector('a.kcrr-b'); if (a) a.focus();
  }

  /* ── Montage dans une page : bouton + cartouches rouges ── */
  function monter(conteneur, opts) {
    css(); opts = opts || {};
    if (!conteneur) return;
    conteneur.innerHTML = '';
    var act = el('div', 'kcrr-act');
    var go = el('button', 'kcrr-go', logo() + '<span><b>✨ ' + esc(T.bouton) + '</b><span>' + esc(T.boutonSous) + '</span></span>'); go.type = 'button';
    var rouges = el('div'); rouges.style.display = 'none';
    act.appendChild(go); conteneur.appendChild(act); conteneur.appendChild(rouges);
    var rafraichir = function () { return cartouches(rouges, { apres: opts.apres }); };
    go.onclick = function () { ouvrir({ telephone: opts.telephone, apres: function (x) { if (x === 'cree') rafraichir(); if (opts.apres) opts.apres(x); } }); };
    rafraichir();
    var q = new URLSearchParams(location.search); var h = String(location.hash || '');
    if (q.get('koffi') === '1' || /[?&]koffi=1(&|$)/.test(h)) { go.click(); }
  }

  window.KoffiCR = { monter: monter, ouvrir: ouvrir, cartouches: cartouches };
})();
