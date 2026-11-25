/* ═════════════════════════════════════════════════
   assets/koffi-reseaupro.js — KOFFI, ASSISTANT DU RÉSEAU PRO : fenêtre de discussion (2026-11-25)
   ═════════════════════════════════════════════════
   Autonome (CSS injecté, préfixe .kr-) : KoffiReseauPro.monter({ telephone, ouvrirListe(id) })
   Une personne demande, avec ses mots, de naviguer entre ses listes (« mes listes », « ouvre la liste Partenaires ») ou de sortir de ses listes la bonne personne pour une
   compétence (« qui est comptable dans mon réseau ? »). Koffi la traduit en critères ; le SERVEUR cherche UNIQUEMENT dans les listes de la personne, calcule le pourcentage et
   renvoie des cartes (personnes et listes). Un clic sur une personne ouvre son profil ; un clic sur une liste l'ouvre dans « Mes listes ».
   Toutes les règles (abonnement, majorité, pays, crédit) sont décidées par le serveur (/api/kofi/reseaupro/*) : ici on n'affiche que ce qu'il renvoie.
   Le crédit (pastille, recharge) vient de assets/koffi-credit.js : un seul portefeuille pour tout Koffi.
   États serveur : utilisable | recharge | majorite | mineur | pays | desactive | indisponible (401 / 402 : le bouton n'est pas monté).
   ═════════════════════════════════════════════════ */
(function () {
  'use strict';
  if (window.KoffiReseauPro) return;

  var T = {
    nom: 'Koffi', sous: 'Assistant du Réseau Pro', ouvrir: 'Demander à Koffi de trouver la bonne personne dans mes listes', fermer: 'Fermer', nouvelle: 'Nouvelle recherche',
    supprimer: 'Supprimer cette conversation', confirmSuppr: 'Supprimer cette conversation ? Cette action est définitive.',
    placeholder: 'Écrivez avec vos mots…', envoyer: 'Envoyer', reflechit: 'Koffi regarde dans vos listes…',
    accueil: 'Bonjour ! Je suis Koffi. Parlez-moi avec vos mots : dites-moi la compétence ou le besoin (« un comptable », « quelqu\'un qui parle portugais »…) et je cherche, parmi les personnes de VOS listes, la bonne personne. Je peux aussi vous faire naviguer entre vos listes.',
    suggestions: ['Que sais-tu faire ?', 'Montre-moi mes listes', 'Qui est comptable dans mon réseau ?', 'Sors-moi toutes les personnes qui savent faire du marketing'],
    gratuitNote: '✓ Gratuit : cette réponse ne compte pas dans votre crédit.',
    info1: 'Koffi ne cherche que dans vos propres listes (« Mes listes »), jamais dans celles d\'un autre compte ni dans tout l\'Annuaire.',
    info2: 'Koffi ne voit aucun contact ni aucun nom de liste : il transforme votre demande en critères de recherche. C\'est le serveur de Diaspo\'Actif qui lit les profils publics, calcule le pourcentage et affiche les personnes.',
    info3: 'Votre message et l\'historique récent de la conversation sont envoyés à notre prestataire d\'intelligence artificielle, Anthropic Ireland (transferts possibles hors de l\'Union européenne), sans votre nom ni votre e-mail. Votre ville n\'est lue par la plateforme que pour répondre à « ma ville » ; elle n\'est jamais transmise à Koffi. Ne saisissez aucune donnée sensible (santé, religion, opinions…).',
    info4: 'Vos conversations sont conservées 60 jours au maximum, puis supprimées. Vous pouvez les supprimer à tout moment. Koffi ne contacte personne à votre place.',
    infoLien: 'En savoir plus : politique de confidentialité', compris: 'J\'ai compris',
    voir: 'Voir le profil', ouvrirListe: 'Ouvrir la liste', correspondance: 'Correspondance', dans: 'Dans :',
    types: { personne: 'Personne', initiative: 'Initiative', collectivite: 'Collectivité' },
    contacts: function (n) { return n + ' contact' + (n > 1 ? 's' : ''); }, dynamique: 'Dynamique',
    manuel: 'Utiliser « Mes listes »',
    majTitre: 'Koffi est réservé aux personnes majeures', majTexte: 'Pour utiliser Koffi, confirmez que vous avez 18 ans ou plus. Vos listes restent entièrement utilisables sans lui.', majCase: 'Je confirme avoir 18 ans ou plus', majBtn: 'Confirmer',
    mineur: 'Koffi est réservé aux personnes de 18 ans ou plus. Vos listes restent entièrement utilisables sans lui.',
    pays: 'Koffi n\'est pas disponible dans votre pays pour le moment. Vos listes restent disponibles.',
    desactive: 'Koffi est désactivé pour le moment.', indisponible: 'Koffi est épuisé pour le moment : l\'équipe le recharge. Réessayez un peu plus tard.',
    rechargeTitre: 'Votre crédit Koffi est épuisé', rechargeTexte: 'Rechargez votre crédit pour continuer : le même crédit sert à tout Koffi (cours, création de formation, Annuaire, événements, Réseau Pro). Naviguer entre vos listes et poser une question sur ce que sait faire Koffi reste gratuit.',
    rechargeTextePremium: 'Votre crédit du mois est utilisé : il est renouvelé le mois prochain. Vous pouvez aussi recharger dès maintenant ; le même crédit sert à tout Koffi.', recharger: 'Recharger Koffi',
    erreur: 'Une erreur est survenue. Réessayez.', trop: 'Doucement : patientez quelques secondes avant le message suivant.'
  };

  var CSS = [
    '.kr-root,.kr-root *{box-sizing:border-box}',
    '.kr-root{position:fixed;right:88px;bottom:22px;z-index:9000;font-family:inherit;color:#0f172a;line-height:1.45}',
    '.kr-btn{display:flex;align-items:center;gap:10px;border:0;cursor:pointer;background:#0D2B4E;color:#fff;border-radius:999px;padding:5px 18px 5px 5px;box-shadow:0 8px 26px rgba(13,43,78,.38),0 0 0 2px #F26422;font:700 14px/1.2 inherit;font-family:inherit}',
    '.kr-btn:hover{transform:translateY(-1px)}.kr-btn:focus-visible{outline:3px solid #F26422;outline-offset:3px}',
    '.kr-btn img{width:46px;height:46px;border-radius:50%;display:block;background:#fff}',
    '.kr-panel{position:fixed;right:18px;bottom:18px;width:400px;max-width:calc(100vw - 24px);height:min(660px,calc(100vh - 36px));background:#fff;border-radius:18px;box-shadow:0 20px 60px rgba(2,12,27,.45),0 0 0 1px rgba(13,43,78,.15);display:none;flex-direction:column;overflow:hidden;color:#0f172a;text-align:left}',
    '.kr-root.open .kr-panel{display:flex}.kr-root.open .kr-btn{display:none}',
    '.kr-head{display:flex;align-items:center;gap:10px;padding:10px 12px;background:#0D2B4E;flex:none}',
    '.kr-head img{width:42px;height:42px;border-radius:50%;background:#fff;flex:none}',
    '.kr-t{flex:1;min-width:0}.kr-t b{display:block;font-size:16px;color:#fff}.kr-t span{display:block;font-size:11.5px;color:#cbd5e1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
    '.kr-t .kr-credit{margin-top:3px;max-width:100%;overflow:hidden;text-overflow:ellipsis}',
    '.kr-ic{border:0;background:rgba(255,255,255,.12);color:#fff;border-radius:9px;min-width:34px;height:34px;cursor:pointer;font:700 14px inherit;font-family:inherit;padding:0 8px}',
    '.kr-ic:hover{background:rgba(255,255,255,.24)}.kr-ic:focus-visible{outline:2px solid #F26422}',
    '.kr-body{flex:1;overflow-y:auto;padding:14px;background:#f1f5f9;display:flex;flex-direction:column;gap:10px}',
    '.kr-msg{max-width:92%;padding:10px 12px;border-radius:14px;font-size:14px;line-height:1.5;white-space:pre-wrap;word-wrap:break-word;overflow-wrap:anywhere}',
    '.kr-msg.u{align-self:flex-end;background:#0D2B4E;color:#fff;border-bottom-right-radius:4px}',
    '.kr-msg.a{align-self:flex-start;background:#fff;color:#0f172a;border:1px solid #e2e8f0;border-bottom-left-radius:4px}',
    '.kr-note{margin-top:6px;font-size:11.5px;color:#166534;background:#f0fdf4;border:1px solid #bbf7d0;border-radius:8px;padding:5px 8px;white-space:normal;font-weight:700}',
    '.kr-typing{align-self:flex-start;color:#475569;font-size:13px;background:#fff;border:1px solid #e2e8f0;border-radius:14px;padding:8px 12px}',
    '.kr-props{align-self:stretch;display:flex;flex-direction:column;gap:8px}',
    '.kr-prop{display:flex;gap:10px;align-items:flex-start;text-decoration:none;color:#0f172a;background:#fff;border:1.5px solid #e2e8f0;border-radius:14px;padding:10px}',
    '.kr-prop:hover{border-color:#F26422;box-shadow:0 4px 14px rgba(242,100,34,.18)}.kr-prop:focus-visible{outline:3px solid #F26422;outline-offset:2px}',
    '.kr-ph{flex:none;width:48px;height:48px;border-radius:50%;object-fit:cover;background:#e2e8f0;display:flex;align-items:center;justify-content:center;font-weight:800;color:#0D2B4E;font-size:18px}',
    '.kr-pi{flex:1;min-width:0}.kr-pi b{display:block;font-size:14px;color:#0D2B4E;overflow-wrap:anywhere}.kr-pi small{display:block;font-size:12px;color:#475569;overflow-wrap:anywhere}',
    '.kr-pi ul{margin:6px 0 0;padding-left:16px;font-size:12px;color:#334155}.kr-pi li{margin:1px 0}',
    '.kr-dans{margin-top:5px;font-size:11.5px;color:#475569}.kr-dans em{font-style:normal;font-weight:700;color:#0D2B4E}',
    '.kr-voir{display:inline-block;margin-top:6px;font-size:12.5px;font-weight:800;color:#b84c1a;text-decoration:underline}',
    '.kr-pct{flex:none;align-self:flex-start;min-width:54px;text-align:center;font-weight:900;font-size:15px;color:#9a3412;background:#fff3e6;border:1.5px solid #fdba74;border-radius:99px;padding:3px 8px}',
    '.kr-type{display:inline-block;font-size:10.5px;font-weight:800;color:#475569;background:#e2e8f0;border-radius:99px;padding:0 7px;margin-bottom:3px}',
    '.kr-listes{align-self:stretch;display:flex;flex-direction:column;gap:6px}',
    '.kr-liste{display:flex;gap:10px;align-items:center;width:100%;text-align:left;cursor:pointer;color:#0f172a;background:#fff;border:1.5px solid #e2e8f0;border-radius:14px;padding:9px 10px;font-family:inherit}',
    '.kr-liste:hover{border-color:#F26422;box-shadow:0 4px 14px rgba(242,100,34,.18)}.kr-liste:focus-visible{outline:3px solid #F26422;outline-offset:2px}',
    '.kr-lic{flex:none;width:40px;height:40px;border-radius:12px;display:flex;align-items:center;justify-content:center;font-size:20px;background:#eff6ff}',
    '.kr-li{flex:1;min-width:0}.kr-li b{display:block;font-size:14px;color:#0D2B4E;overflow-wrap:anywhere}.kr-li small{display:block;font-size:12px;color:#475569}',
    '.kr-ouv{flex:none;font-size:12.5px;font-weight:800;color:#b84c1a;text-decoration:underline}',
    '.kr-sug{display:flex;flex-wrap:wrap;gap:6px}.kr-sug button{background:#fff;border:1px solid #cbd5e1;border-radius:99px;padding:6px 11px;font-size:12.5px;cursor:pointer;color:#0D2B4E;text-align:left;font-family:inherit}',
    '.kr-sug button:hover{background:#fff7ed;border-color:#F26422}',
    '.kr-foot{flex:none;background:#fff;border-top:1px solid #e2e8f0;padding:8px 10px 10px}',
    '.kr-av{margin:0 0 6px;font-size:11px;color:#64748b;line-height:1.35}',
    '.kr-form{display:flex;gap:8px;align-items:flex-end}',
    '.kr-form textarea{flex:1;resize:none;border:1px solid #cbd5e1;border-radius:12px;padding:9px 11px;font:14px/1.4 inherit;font-family:inherit;max-height:110px;min-height:42px;background:#fff;color:#0f172a}',
    '.kr-form textarea:focus{outline:2px solid #F26422;border-color:#F26422}',
    /* Texte saisi toujours NOIR sur fond blanc, même sous le thème sombre du téléphone (règle commune à tous les Koffi). */
    'html body .kr-root .kr-form textarea{color:#000!important;-webkit-text-fill-color:#000!important;caret-color:#000;background:#fff!important;color-scheme:light}', 'html body .kr-root .kr-form textarea::placeholder{color:#64748b!important;-webkit-text-fill-color:#64748b!important;opacity:1}',
    '.kr-send{border:0;background:#F26422;color:#fff;border-radius:12px;height:42px;padding:0 16px;font:800 14px inherit;font-family:inherit;cursor:pointer}.kr-send:disabled{opacity:.5;cursor:not-allowed}',
    '.kr-card{background:#fff;border:1px solid #e2e8f0;border-radius:14px;padding:14px;font-size:13.5px;line-height:1.55;color:#0f172a}',
    '.kr-card h4{margin:0 0 6px;font-size:15px;color:#0D2B4E}.kr-card p{margin:0 0 8px;color:#0f172a}',
    '.kr-card ul{margin:8px 0 12px;padding-left:18px}.kr-card li{margin:4px 0}',
    '.kr-card a.kr-l{color:#b84c1a;font-weight:700}',
    '.kr-cta{display:inline-block;border:0;background:#F26422;color:#fff;font-weight:800;padding:10px 18px;border-radius:10px;text-decoration:none;cursor:pointer;font-family:inherit;font-size:14px;margin:4px 8px 0 0}',
    '.kr-cta.sec{background:#fff;color:#0D2B4E;border:1.5px solid #0D2B4E}.kr-cta[disabled]{opacity:.55;cursor:not-allowed}',
    '.kr-cta:focus-visible{outline:3px solid #0D2B4E;outline-offset:2px}',
    '@media (max-width:560px){.kr-root{right:10px;bottom:calc(10px + env(safe-area-inset-bottom))}.kr-btn span{display:none}.kr-btn{padding:4px}.kr-panel{right:0;bottom:0;left:0;width:100%;max-width:none;height:80vh;height:80dvh;border-radius:16px 16px 0 0}.kr-form textarea{font-size:16px}}',
    /* Appli téléphone (m.html) : bouton compact au-dessus du pied de page, feuille dans la largeur de l'appli. */
    '.kr-tel{right:max(10px,calc((100vw - 560px)/2 + 10px));bottom:calc(78px + env(safe-area-inset-bottom))}.kr-tel .kr-btn span{display:none}.kr-tel .kr-btn{padding:4px}',
    '.kr-tel .kr-panel{right:0;bottom:0;left:0;width:100%;max-width:560px;margin:0 auto;height:80vh;height:80dvh;border-radius:16px 16px 0 0}.kr-tel .kr-form textarea{font-size:16px}',
    '@media (prefers-reduced-motion:no-preference){.kr-btn{transition:transform .15s}}'
  ].join('\n');

  var S = { opts: null, etat: null, conv: null, msgs: [], root: null, occupe: false };
  var ecouteEchap = false;
  var tel = function () { return !!(S.opts && S.opts.telephone); };

  var esc = function (s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); };
  var $ = function (sel) { return S.root.querySelector(sel); };
  function lsGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function lsSet(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* sans importance */ } }
  function api(method, url, body) {
    return fetch(url, { method: method, credentials: 'same-origin', headers: body ? { 'Content-Type': 'application/json' } : undefined, body: body ? JSON.stringify(body) : undefined })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (d) { return { status: r.status, ok: r.ok, data: d }; }); });
  }
  /* Les adresses viennent du serveur, mais on ne suit qu'un lien relatif vers une page du site (ou une fiche dans l'appli téléphone) et on n'affiche qu'une photo https ou du site. */
  function lienSur(u) { u = String(u || ''); return /^[\w\-\/]+\.html(\?[\w=&%\-]*)?$/.test(u) ? u : '#'; }
  function lienPersonne(p) {
    if (tel()) {
      if (p.type === 'initiative') { var cle = String(p.slug || p.id || ''); return /^[\w\-]+$/.test(cle) ? '#/profil/i/' + cle : '#'; }
      return Number(p.compte_id) > 0 ? '#/profil/' + Number(p.compte_id) : '#';
    }
    return lienSur(p.url);
  }
  function photoSure(u) { u = String(u || ''); return /^(https:\/\/|\/(?!\/))/.test(u) ? u : ''; }
  function initiales(nom) { return String(nom || '?').split(/\s+/).map(function (w) { return w.charAt(0); }).join('').slice(0, 2).toUpperCase() || '?'; }

  function chargerScript(src, test) {
    if (test()) return Promise.resolve();
    return new Promise(function (ok) { var sc = document.createElement('script'); sc.src = src; sc.onload = ok; sc.onerror = ok; document.head.appendChild(sc); });
  }
  var chargerCredit = function () { return chargerScript('/assets/koffi-credit.js?v=3', function () { return !!window.KoffiCredit; }); };

  /* ── Le crédit : pastille cliquable dans l'en-tête ── */
  function majMeta() {
    var p = $('.kr-credit'), e = S.etat, pf = e && e.portefeuille;
    if (!p) return;
    p.style.display = pf && window.KoffiCredit ? '' : 'none';
    if (pf && window.KoffiCredit) window.KoffiCredit.appliquer(p, pf, 'fr');
  }
  function ouvrirCredit() { if (window.KoffiCredit) window.KoffiCredit.ouvrir({ lg: 'fr', page: tel() ? 'telephone' : 'reseaupro' }); }

  /* ── Cartes : personnes et listes ── */
  function cartePersonne(p) {
    var a = document.createElement('a'); a.className = 'kr-prop'; a.href = lienPersonne(p);
    if (!tel()) { a.target = '_blank'; a.rel = 'noopener'; }
    var photo = photoSure(p.photo_url);
    var ph = photo ? '<img class="kr-ph" src="' + esc(photo) + '" alt="" loading="lazy" width="48" height="48">' : '<span class="kr-ph" aria-hidden="true">' + esc(initiales(p.nom)) + '</span>';
    var raisons = (p.raisons || []).map(function (r) { return '<li>' + esc(r) + '</li>'; }).join('');
    var dans = (p.listes || []).map(function (l) { return esc(l.nom); }).join(', ');
    a.innerHTML = ph + '<span class="kr-pi"><span class="kr-type">' + esc(T.types[p.type] || '') + '</span><b>' + esc(p.nom) + '</b>' + (p.sous_titre ? '<small>' + esc(p.sous_titre) + '</small>' : '') +
      (raisons ? '<ul>' + raisons + '</ul>' : '') + (dans ? '<span class="kr-dans"><em>' + T.dans + '</em> ' + dans + '</span>' : '') + '<span class="kr-voir">' + T.voir + ' →</span></span>' +
      (p.pourcentage != null ? '<span class="kr-pct" title="' + esc(T.correspondance) + '">' + Number(p.pourcentage) + ' %</span>' : '');
    /* Sur le téléphone la fiche s'ouvre dans l'appli : on referme la fenêtre pour qu'elle ne la masque pas. */
    if (tel()) a.addEventListener('click', function () { fermerPanneau(); });
    return a;
  }
  function allerListe(id) {
    id = Number(id); if (!(id > 0)) return;
    fermerPanneau();
    try {
      if (S.opts && typeof S.opts.ouvrirListe === 'function') return S.opts.ouvrirListe(id);
    } catch (e) { /* on retombe sur le lien */ }
    location.href = tel() ? '#/reseaupro/liste/' + id : 'reseau.html?tab=listes&liste=' + id;
  }
  function carteListe(l) {
    var b = document.createElement('button'); b.type = 'button'; b.className = 'kr-liste'; b.setAttribute('data-liste', String(Number(l.id)));
    var couleur = /^#[0-9a-fA-F]{6}$/.test(String(l.couleur || '')) ? l.couleur : '#1B3A6B';
    b.innerHTML = '<span class="kr-lic" style="background:' + couleur + '22;color:' + couleur + '" aria-hidden="true">' + esc(l.icone || '📋') + '</span><span class="kr-li"><b>' + esc(l.nom) + '</b><small>' +
      esc(T.contacts(Number(l.nb) || 0)) + (l.dynamique ? ' · ' + esc(T.dynamique) : '') + '</small></span><span class="kr-ouv">' + T.ouvrirListe + ' →</span>';
    return b;
  }
  function ajouterMessage(m) {
    var el = document.createElement('div');
    el.className = 'kr-msg ' + (m.role === 'user' ? 'u' : 'a');
    el.textContent = m.contenu;
    if (m.role !== 'user' && m.gratuit) { var n = document.createElement('div'); n.className = 'kr-note'; n.textContent = T.gratuitNote; el.appendChild(n); }
    var corps = $('.kr-body'); corps.appendChild(el);
    if (m.role !== 'user' && m.listes && m.listes.length) {
      var ls = document.createElement('div'); ls.className = 'kr-listes'; m.listes.forEach(function (l) { ls.appendChild(carteListe(l)); }); corps.appendChild(ls);
    }
    if (m.role !== 'user' && m.personnes && m.personnes.length) {
      var l = document.createElement('div'); l.className = 'kr-props'; m.personnes.forEach(function (p) { l.appendChild(cartePersonne(p)); }); corps.appendChild(l);
    }
    corps.scrollTop = corps.scrollHeight;
    return el;
  }

  /* ── Cartes d'état ── */
  function carte(titre, texte, boutons) {
    var d = document.createElement('div'); d.className = 'kr-card';
    d.innerHTML = '<h4>' + esc(titre) + '</h4><p>' + esc(texte) + '</p>';
    (boutons || []).forEach(function (b) { d.appendChild(b); });
    return d;
  }
  function bouton(texte, act, sec) { var b = document.createElement('button'); b.type = 'button'; b.className = 'kr-cta' + (sec ? ' sec' : ''); b.setAttribute('data-a', act); b.textContent = texte; return b; }
  function carteInfo() {
    var d = document.createElement('div'); d.className = 'kr-card';
    d.innerHTML = '<h4>Koffi, assistant du Réseau Pro</h4><ul><li>' + esc(T.info1) + '</li><li>' + esc(T.info2) + '</li><li>' + esc(T.info3) + '</li><li>' + esc(T.info4) + '</li></ul>' +
      '<p><a class="kr-l" href="/politique-confidentialite.html#koffi" target="_blank" rel="noopener">' + esc(T.infoLien) + '</a></p>';
    d.appendChild(bouton(T.compris, 'compris'));
    return d;
  }
  function carteMajorite() {
    var d = carte(T.majTitre, T.majTexte);
    var l = document.createElement('label'); l.style.cssText = 'display:flex;gap:8px;align-items:flex-start;margin:12px 0 0;cursor:pointer';
    l.innerHTML = '<input type="checkbox" data-maj="case" style="margin-top:3px"><span>' + esc(T.majCase) + '</span>';
    var b = bouton(T.majBtn, 'majorite'); b.disabled = true; b.style.marginTop = '12px';
    l.querySelector('input').addEventListener('change', function (ev) { b.disabled = !ev.target.checked; });
    d.appendChild(l); d.appendChild(b); return d;
  }

  function construireCorps() {
    var body = $('.kr-body'); body.innerHTML = '';
    var foot = $('.kr-foot'), e = S.etat, ta = $('.kr-form textarea'), env = $('.kr-send');
    foot.style.display = ''; ta.disabled = false; env.disabled = false; majMeta();
    $('.kr-av').textContent = (e && e.avertissement) || T.info1;
    S.root.querySelectorAll('[data-a="nouvelle"],[data-a="supprimer"]').forEach(function (b) { b.style.display = e && (e.etat === 'utilisable' || e.etat === 'recharge') ? '' : 'none'; });
    if (!e) { body.appendChild(carte('Koffi', T.indisponible)); foot.style.display = 'none'; return; }
    var st = e.etat;
    if (st === 'majorite') { body.appendChild(carteMajorite()); foot.style.display = 'none'; return; }
    if (st === 'mineur' || st === 'pays' || st === 'desactive' || st === 'indisponible') { body.appendChild(carte('Koffi', T[st] || T.indisponible, [bouton(T.manuel, 'manuel', true)])); foot.style.display = 'none'; return; }
    if (!lsGet('koffi_reseaupro_info_v1')) { body.appendChild(carteInfo()); foot.style.display = 'none'; return; }
    S.msgs.forEach(function (m) { ajouterMessage(m); });
    if (!S.msgs.length) {
      ajouterMessage({ role: 'assistant', contenu: T.accueil });
      var s = document.createElement('div'); s.className = 'kr-sug';
      T.suggestions.forEach(function (x) { var b = document.createElement('button'); b.type = 'button'; b.textContent = x; b.addEventListener('click', function () { ta.value = x; envoyer(); }); s.appendChild(b); });
      body.appendChild(s);
    }
    if (st === 'recharge') {
      var pf = e.portefeuille;
      body.appendChild(carte(T.rechargeTitre, pf && pf.premium ? T.rechargeTextePremium : T.rechargeTexte, [bouton(T.recharger, 'credit')]));
      /* La saisie reste ouverte : « Que sais-tu faire ? » et la navigation entre les listes sont toujours gratuits, même à zéro ; le serveur répond 402 à toute autre demande. */
    }
    body.scrollTop = body.scrollHeight;
  }

  function traduireUI() {
    $('.kr-t b').textContent = T.nom; $('.kr-t span').textContent = T.sous;
    $('.kr-btn span').textContent = T.nom; $('.kr-btn').setAttribute('aria-label', T.ouvrir); $('.kr-btn').title = T.ouvrir;
    $('[data-a="fermer"]').setAttribute('aria-label', T.fermer); $('[data-a="fermer"]').title = T.fermer;
    $('[data-a="nouvelle"]').title = T.nouvelle; $('[data-a="nouvelle"]').setAttribute('aria-label', T.nouvelle);
    $('[data-a="supprimer"]').title = T.supprimer; $('[data-a="supprimer"]').setAttribute('aria-label', T.supprimer);
    $('.kr-form textarea').placeholder = T.placeholder; $('.kr-send').textContent = T.envoyer;
  }

  function chargerEtat() {
    return api('GET', '/api/kofi/reseaupro/etat').then(function (r) {
      if (r.ok) { S.etat = r.data; S.conv = r.data.conversation ? r.data.conversation.id : null; S.msgs = r.data.conversation ? r.data.conversation.messages : []; }
      return r;
    });
  }
  function ouvrirPanneau() {
    S.root.classList.add('open');
    chargerEtat().then(function () { construireCorps(); var ta = $('.kr-form textarea'); if (ta && !ta.disabled && $('.kr-foot').style.display !== 'none' && window.innerWidth > 560) ta.focus(); });
  }
  function fermerPanneau() { if (!S.root) return; S.root.classList.remove('open'); var b = $('.kr-btn'); if (b && !tel()) b.focus(); }

  function envoyer() {
    if (S.occupe) return;
    var ta = $('.kr-form textarea'); var texte = ta.value.trim(); if (!texte || ta.disabled) return;
    var max = S.etat && S.etat.max_message; if (max && texte.length > max) { ajouterMessage({ role: 'assistant', contenu: 'Message trop long (' + max + ' caractères au maximum).' }); return; }
    S.occupe = true; $('.kr-send').disabled = true;
    var corps = $('.kr-body');
    if (!S.msgs.length) corps.innerHTML = '';
    var mu = { role: 'user', contenu: texte }; S.msgs.push(mu); ajouterMessage(mu);
    ta.value = ''; ta.style.height = 'auto';
    var att = document.createElement('div'); att.className = 'kr-typing'; att.setAttribute('role', 'status'); att.textContent = T.reflechit; corps.appendChild(att); corps.scrollTop = corps.scrollHeight;
    api('POST', '/api/kofi/reseaupro/messages', { texte: texte, conversation_id: S.conv || undefined }).then(function (r) {
      att.remove();
      if (r.ok) {
        S.conv = r.data.conversation_id; S.msgs.push(r.data.message); ajouterMessage(r.data.message);
        if (S.etat && r.data.portefeuille) S.etat.portefeuille = r.data.portefeuille;
        majMeta();
        if (S.etat && S.etat.etat === 'recharge') construireCorps();   /* la carte de recharge reste sous les derniers messages */
      } else {
        S.msgs.pop();
        var code = r.data && r.data.code;
        if (code === 'credits_epuises') { if (S.etat) { S.etat.etat = 'recharge'; if (r.data.portefeuille) S.etat.portefeuille = r.data.portefeuille; } construireCorps(); }
        else if (code === 'majorite_requise' || code === 'mineur' || code === 'pays_non_pris_en_charge') { chargerEtat().then(construireCorps); }
        else ajouterMessage({ role: 'assistant', contenu: (r.data && r.data.error) || (r.status === 429 ? T.trop : T.erreur) });
      }
    }).catch(function () { att.remove(); S.msgs.pop(); ajouterMessage({ role: 'assistant', contenu: T.erreur }); })
      .then(function () { S.occupe = false; var ok = S.etat && (S.etat.etat === 'utilisable' || S.etat.etat === 'recharge'); $('.kr-send').disabled = !ok; if (ok) ta.focus(); });
  }

  function confirmerMajorite() {
    var c = S.root.querySelector('[data-maj="case"]'); if (!c || !c.checked || S.occupe) return;
    S.occupe = true;
    api('POST', '/api/kofi/majorite', { confirme: true }).then(function () { S.occupe = false; return chargerEtat().then(construireCorps); }).catch(function () { S.occupe = false; });
  }

  /* Retour de Stripe (?kofi=succes|annule) : le crédit arrive par le webhook, quelques secondes plus tard. */
  function retourPaiement() {
    if (!window.KoffiCredit) return;
    window.KoffiCredit.retourPaiement({ lg: 'fr', onFin: function (statut, msg) {
      S.root.classList.add('open');
      var corps = $('.kr-body');
      if (statut === 'attente') { corps.innerHTML = ''; corps.appendChild(carte('Koffi', msg)); $('.kr-foot').style.display = 'none'; return; }
      chargerEtat().then(function () { construireCorps(); ajouterMessage({ role: 'assistant', contenu: msg }); });
    } });
  }

  function construire() {
    if (!document.getElementById('kr-style')) { var st = document.createElement('style'); st.id = 'kr-style'; st.textContent = CSS; document.head.appendChild(st); }
    var root = document.createElement('div'); root.className = 'kr-root' + (tel() ? ' kr-tel' : ''); root.setAttribute('data-koffi-reseaupro', '1');
    root.innerHTML =
      '<button type="button" class="kr-btn" data-a="ouvrir"><img src="/assets/koffi-avatar-96.webp" width="46" height="46" alt=""><span></span></button>' +
      '<section class="kr-panel" role="dialog" aria-label="Koffi, assistant du Réseau Pro" aria-modal="false">' +
        '<div class="kr-head"><img src="/assets/koffi-avatar-96.webp" width="42" height="42" alt=""><div class="kr-t"><b></b><span></span><button type="button" class="kr-credit" data-a="credit" style="display:none"></button></div>' +
          '<button type="button" class="kr-ic" data-a="nouvelle">＋</button><button type="button" class="kr-ic" data-a="supprimer">🗑</button><button type="button" class="kr-ic" data-a="fermer">✕</button></div>' +
        '<div class="kr-body" aria-live="polite"></div>' +
        '<div class="kr-foot"><p class="kr-av"></p><form class="kr-form"><textarea rows="1" maxlength="1500" aria-label="Votre demande à l\'assistant du Réseau Pro"></textarea><button type="submit" class="kr-send"></button></form></div>' +
      '</section>';
    document.body.appendChild(root); S.root = root;
    root.addEventListener('click', function (ev) {
      var li = ev.target.closest ? ev.target.closest('[data-liste]') : null;
      if (li) return allerListe(li.getAttribute('data-liste'));
      var t = ev.target.closest ? ev.target.closest('[data-a]') : null; if (!t) return;
      var act = t.getAttribute('data-a');
      if (act === 'ouvrir') return ouvrirPanneau();
      if (act === 'fermer') return fermerPanneau();
      if (act === 'credit') return ouvrirCredit();
      if (act === 'compris') { lsSet('koffi_reseaupro_info_v1', '1'); return construireCorps(); }
      if (act === 'majorite') return confirmerMajorite();
      if (act === 'manuel') return fermerPanneau();
      if (act === 'nouvelle') { S.conv = null; S.msgs = []; if (S.etat && S.etat.etat !== 'recharge') construireCorps(); return; }
      if (act === 'supprimer') {
        if (!S.conv) return; if (!window.confirm(T.confirmSuppr)) return;
        return api('DELETE', '/api/kofi/reseaupro/conversations/' + S.conv).then(function () { S.conv = null; S.msgs = []; construireCorps(); });
      }
    });
    root.querySelector('.kr-form').addEventListener('submit', function (ev) { ev.preventDefault(); envoyer(); });
    var ta = root.querySelector('.kr-form textarea');
    ta.addEventListener('keydown', function (ev) { if (ev.key === 'Enter' && !ev.shiftKey) { ev.preventDefault(); envoyer(); } });
    ta.addEventListener('input', function () { ta.style.height = 'auto'; ta.style.height = Math.min(ta.scrollHeight, 110) + 'px'; });
    if (!ecouteEchap) { ecouteEchap = true; document.addEventListener('keydown', function (ev) { if (ev.key === 'Escape' && S.root && S.root.classList.contains('open') && !document.querySelector('.kcr-fond')) fermerPanneau(); }); }
  }

  window.KoffiReseauPro = {
    /* Monte le bouton SEULEMENT pour une personne connectée ayant accès au Réseau Pro (le serveur répond 401 / 402 aux autres : rien n'apparaît). */
    monter: function (opts) {
      if (S.root) return;
      S.opts = opts || {};
      return Promise.all([chargerEtat(), chargerCredit()]).then(function (rs) {
        if (!rs[0].ok || S.root) return;
        construire(); traduireUI(); majMeta(); retourPaiement();
      });
    },
    demonter: function () {
      if (S.root && S.root.parentNode) S.root.parentNode.removeChild(S.root);
      S.root = null; S.etat = null; S.conv = null; S.msgs = []; S.occupe = false; S.opts = null;
    },
    estMonte: function () { return !!S.root; }
  };
})();

/* Commande vocale : bouton micro commun à tous les Koffi, voir assets/koffi-voix.js */
(function () { if (window.KoffiVoix) return; var s = document.createElement("script"); s.src = "/assets/koffi-voix.js?v=1"; s.async = true; (document.head || document.documentElement).appendChild(s); })();
