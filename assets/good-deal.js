/* Good Deal — le marché solidaire de la diaspora (page good-deal.html).
   Annonces rapides : vente, don, échange de bons procédés, recherche, recherche de bénévoles (tous pareil). Aucune vente sur la plateforme : on prend contact et on s'arrange.
   Catégories, pays et villes se construisent seuls d'après les annonces (API /api/good-deal, server/good-deal.js).
   Visiteur non connecté : peut lire et écrire à l'annonceur via un petit formulaire ; membre : messagerie ; auteur : « Mes annonces ». */
(function () {
  'use strict';
  var API = '/api/good-deal';
  var S = { q: '', type: '', categorie: '', pays: '', paysAuto: '', villes: [], rayon: 0, photo: false, tri: 'recent', page: 1, user: null, filtres: null, aSuite: false, req: 0, ouvert: null, vue: 'liste' };
  var DEVISES = [['EUR', '€ EUR'], ['XOF', 'FCFA (XOF)'], ['XAF', 'FCFA (XAF)'], ['USD', '$ USD'], ['CAD', '$ CAD'], ['GBP', '£ GBP'], ['CHF', 'CHF'], ['MAD', 'MAD'], ['DZD', 'DZD'], ['TND', 'TND'], ['GNF', 'GNF'], ['CDF', 'CDF']];
  var MOTIFS = [['arnaque', 'Arnaque ou demande de paiement suspecte'], ['interdit', 'Objet ou service interdit'], ['doublon', 'Annonce en double'], ['inapproprie', 'Contenu inapproprié'], ['autre', 'Autre motif']];

  function $(id) { return document.getElementById(id); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function ico(n, cls) { return '<svg class="gd-i' + (cls ? ' ' + cls : '') + '" aria-hidden="true"><use href="#gdi-' + n + '"/></svg>'; }

  /* ── Réseau ── */
  function appel(methode, chemin, corps) {
    var o = { method: methode, headers: {}, credentials: 'same-origin' };
    if (corps !== undefined) { o.headers['Content-Type'] = 'application/json'; o.body = JSON.stringify(corps); }
    return fetch(API + chemin, o).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (d) {
        if (!r.ok) { var e = new Error(d.error || 'Une erreur est survenue. Réessayez.'); e.status = r.status; throw e; }
        return d;
      });
    });
  }
  function qs(o) {
    var p = [];
    Object.keys(o).forEach(function (k) { if (o[k] !== '' && o[k] !== false && o[k] != null) p.push(encodeURIComponent(k) + '=' + encodeURIComponent(o[k] === true ? '1' : o[k])); });
    return p.length ? '?' + p.join('&') : '';
  }

  /* ── Affichage : prix, dates, lieux ── */
  function prixTexte(a) {
    if (a.type === 'don') return 'Don';
    if (a.type === 'echange') return 'Échange';
    if (a.type === 'benevoles') return 'Bénévolat';
    if (a.prix === null || a.prix === undefined) return 'À discuter';
    if (Number(a.prix) === 0) return 'Gratuit';
    var n = Number(a.prix), d = a.devise || 'EUR';
    var txt = n.toLocaleString('fr-FR', { maximumFractionDigits: 2 });
    if (d === 'EUR') return txt + ' €';
    if (d === 'XOF' || d === 'XAF') return txt + ' FCFA';
    if (d === 'USD') return txt + ' $';
    if (d === 'GBP') return txt + ' £';
    return txt + ' ' + d;
  }
  function depuis(iso) {
    var t = new Date(iso).getTime(); if (!isFinite(t)) return '';
    var s = Math.max(0, (Date.now() - t) / 1000);
    if (s < 90) return "à l'instant";
    var m = Math.round(s / 60); if (m < 60) return 'il y a ' + m + ' min';
    var h = Math.round(m / 60); if (h < 24) return 'il y a ' + h + ' h';
    var j = Math.round(h / 24); if (j < 31) return 'il y a ' + j + ' j';
    return 'il y a ' + Math.round(j / 30) + ' mois';
  }
  function lieu(a) { return [a.ville, a.pays].filter(Boolean).join(' · ') + (a.distance_km > 0 ? ' · à ' + a.distance_km + ' km' : ''); }
  function norm(s) { return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim(); }
  /* Pays de résidence du compte (« France », ou un code « FR » écrit comme tel dans un ancien profil) → nom français. */
  function paysCompte(p) {
    p = String(p || '').trim();
    if (/^[A-Za-z]{2}$/.test(p)) { try { var n = new Intl.DisplayNames(['fr'], { type: 'region' }).of(p.toUpperCase()); if (n && n !== p.toUpperCase()) return n; } catch (e) { /* navigateur ancien */ } return ''; }
    return p;
  }
  /* Les cinq types d'annonce : tous fonctionnent pareil (contact, commentaires, 30 jours). Seuls changent les mots, la couleur et le prix (vente et recherche seulement). */
  var TYPES = [
    { k: 'vends', nom: 'Vente', badge: 'Vente', court: 'Vente', prix: true, aide: 'Vous vendez un objet ou un service.', ph: 'Ex. : Lot de chaussettes en coton', fait: 'Vendu', action: 'Marquer comme vendu', msg: 'votre annonce' },
    { k: 'don', nom: 'Don', badge: 'Don', court: 'Dons', prix: false, aide: 'Vous donnez gratuitement un objet ou un service.', ph: 'Ex. : Poussette en bon état à donner', fait: 'Donné', action: 'Marquer comme donné', msg: 'votre don' },
    { k: 'echange', nom: 'Échange de bons procédés', badge: 'Échange', court: 'Échange', prix: false, aide: 'Un service contre un autre : je vous aide, vous m’aidez.', ph: 'Ex. : Garde d’enfants contre des cours d’anglais', fait: 'Échangé', action: 'Marquer comme échangé', msg: 'votre proposition d\'échange' },
    { k: 'recherche', nom: 'Je recherche', badge: 'Je recherche', court: 'Recherche', prix: true, aide: 'Vous cherchez un objet, un service ou une personne.', ph: 'Ex. : Cours de maths niveau lycée', fait: 'Trouvé', action: 'Marquer comme trouvé', msg: 'votre annonce' },
    { k: 'benevoles', nom: 'Recherche de bénévoles', badge: 'Bénévoles', court: 'Bénévoles', prix: false, aide: 'Vous cherchez des personnes pour donner un coup de main.', ph: 'Ex. : Bénévoles pour la fête de quartier', fait: 'Pourvu', action: 'Marquer comme pourvu', msg: 'votre appel à bénévoles' }
  ];
  function infoType(t) { for (var i = 0; i < TYPES.length; i++) if (TYPES[i].k === t) return TYPES[i]; return TYPES[0]; }
  function typeLibelle(t, long) { var i = infoType(t); return long ? i.nom : i.badge; }
  function classeType(t) { return t === 'vends' ? '' : (t === 'recherche' ? ' recherche' : ' t-' + t); }
  function iconeDe(a) {
    var c = (a.categorie || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
    var t = (a.titre || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
    var m = [['shirt', /textile|vetement|pagne|wax|couture|mode|chaussette|tissu/], ['book', /educ|cours|ecole|formation|livre|soutien|langue/], ['car', /transport|voiture|covoit|auto|moto|vehicule/], ['food', /aliment|cuisine|traiteur|repas|gateau|restau|nourriture|beignet/], ['home', /maison|logement|immo|meuble|location|demenag/], ['wrench', /service|bricol|repar|travaux|aide|coiffure|beaute/]];
    for (var i = 0; i < m.length; i++) if (m[i][1].test(c) || m[i][1].test(t)) return m[i][0];
    return 'bag';
  }
  function prenomDe(auteur) {
    if (!auteur) return 'cette personne';
    return auteur.type === 'Particulier' ? String(auteur.nom || '').split(' ')[0] : auteur.nom;
  }
  function initiale(n) { return String(n || '?').trim().charAt(0).toUpperCase(); }
  function avatar(auteur) {
    if (auteur && auteur.photo_url) return '<img class="gd-avatar" src="' + esc(auteur.photo_url) + '" alt="" loading="lazy">';
    return '<span class="gd-avatar" aria-hidden="true">' + esc(initiale(auteur && auteur.nom)) + '</span>';
  }
  function toast(msg) {
    var t = document.createElement('div'); t.className = 'gd-toast-gd'; t.setAttribute('role', 'status'); t.textContent = msg;
    document.body.appendChild(t); setTimeout(function () { t.remove(); }, 3800);
  }
  function versConnexion() {
    var retour = location.pathname.split('/').pop() + location.search + location.hash;
    location.href = 'login.html?redirect=' + encodeURIComponent(retour);
  }

  /* ── Fenêtres ── */
  var pileFenetres = [];
  function ouvrirFenetre(html, classe, apresOuverture) {
    var fond = document.createElement('div'); fond.className = 'gd-fond on'; fond.setAttribute('role', 'dialog'); fond.setAttribute('aria-modal', 'true');
    fond.innerHTML = '<div class="gd-fenetre ' + (classe || '') + '">' + html + '</div>';
    $('gd-modales').appendChild(fond); document.body.style.overflow = 'hidden';
    var precedent = document.activeElement;
    fond.addEventListener('mousedown', function (e) { if (e.target === fond) fermerFenetre(fond); });
    fond.querySelectorAll('[data-fermer]').forEach(function (b) { b.addEventListener('click', function () { fermerFenetre(fond); }); });
    fond._precedent = precedent; pileFenetres.push(fond);
    var premier = fond.querySelector('input:not([type=hidden]):not([type=checkbox]), textarea, select, button.gd-fermer');
    if (premier && window.innerWidth > 640) setTimeout(function () { try { premier.focus(); } catch (e) { /* sans importance */ } }, 30);
    if (apresOuverture) apresOuverture(fond);
    return fond;
  }
  function fermerFenetre(fond) {
    if (!fond || !fond.parentNode) return;
    var idx = pileFenetres.indexOf(fond); if (idx >= 0) pileFenetres.splice(idx, 1);
    fond.remove();
    if (!pileFenetres.length) document.body.style.overflow = '';
    if (fond._surFermeture) fond._surFermeture();
    try { if (fond._precedent && document.body.contains(fond._precedent)) fond._precedent.focus(); } catch (e) { /* sans importance */ }
  }
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && pileFenetres.length) { fermerFenetre(pileFenetres[pileFenetres.length - 1]); }
  });
  function tete(titre) { return '<div class="gd-f-tete"><h2>' + esc(titre) + '</h2><button type="button" class="gd-fermer" data-fermer aria-label="Fermer">' + ico('x') + '</button></div>'; }

  /* ── Lien de partage « Good Deal » (2026-11-29, demande explicite) : le message « Ouvert à toutes et à tous » s'envoie aux personnes qui ont des produits ou des besoins.
     Lien = good-deal.html?invitation=1&via=<mon id>&r=<jeton> : un jeton neuf à chaque partage (WhatsApp garde l'aperçu de chaque adresse exacte) ; aperçu dédié construit par
     le serveur (server/index.js, bloc /good-deal.html). Pas de « text » dans navigator.share : WhatsApp ne ferait plus la carte d'aperçu. ── */
  var TITRES_PARTAGE = { fr: 'Good Deal : vendez, donnez, échangez, cherchez, trouvez des bénévoles', en: 'Good Deal: sell, give, swap favours, look for something, find volunteers' };
  /* lang=en : aperçu du lien (serveur) et message d'accueil en anglais, pour les personnes anglophones de la diaspora. */
  function lienInvitation(lang) {
    return location.origin + location.pathname + '?invitation=1' + (S.user && S.user.id ? '&via=' + S.user.id : '') + (lang === 'en' ? '&lang=en' : '') + '&r=' + Date.now().toString(36);
  }
  function partagerInvitation() { fenetrePartage(); }
  function fenetrePartage() {
    var lang = 'fr', url = lienInvitation(lang);
    var natif = !!(navigator.share && window.matchMedia && matchMedia('(pointer:coarse)').matches);
    var fond = ouvrirFenetre(tete('Partager Good Deal') +
      '<div class="gd-f-corps"><p>Envoyez ce lien aux personnes qui ont des produits, des services ou des besoins : il leur présente Good Deal (ouvert à toutes et à tous, sans commission) et leur permet de publier leur annonce.</p>' +
      '<div class="gd-champ"><span class="gd-label">Langue du lien</span><div class="gd-seg" role="radiogroup" aria-label="Langue du lien">' +
      '<label><input type="radio" name="gd-langue" value="fr" checked><span>Français</span></label><label><input type="radio" name="gd-langue" value="en"><span>English</span></label></div></div>' +
      '<div class="gd-lien-ligne"><input type="text" id="gd-lien-champ" readonly value="' + esc(url) + '" aria-label="Lien de partage"><button type="button" class="gd-btn or" id="gd-copier">Copier</button></div>' +
      '<div class="gd-reseaux">' + (natif ? '<button type="button" class="gd-btn or" id="gd-natif">' + ico('share') + 'Partager…</button>' : '') +
      '<a class="gd-btn" id="gd-wa" target="_blank" rel="noopener">WhatsApp</a><a class="gd-btn" id="gd-fb" target="_blank" rel="noopener">Facebook</a><a class="gd-btn" id="gd-mail">E-mail</a></div>' +
      '<p class="gd-copie" id="gd-copie" role="status"></p></div>', 'petite');
    var champ = fond.querySelector('#gd-lien-champ'), ok = fond.querySelector('#gd-copie');
    function maj() {
      url = lienInvitation(lang); var u = encodeURIComponent(url);
      champ.value = url; ok.textContent = '';
      fond.querySelector('#gd-wa').href = 'https://wa.me/?text=' + u;
      fond.querySelector('#gd-fb').href = 'https://www.facebook.com/sharer/sharer.php?u=' + u;
      fond.querySelector('#gd-mail').href = 'mailto:?subject=' + encodeURIComponent(TITRES_PARTAGE[lang]) + '&body=' + u;
    }
    maj();
    fond.querySelectorAll('input[name=gd-langue]').forEach(function (r) { r.addEventListener('change', function () { lang = r.value; maj(); }); });
    champ.addEventListener('focus', function () { champ.select(); });
    fond.querySelector('#gd-copier').addEventListener('click', function () {
      function fait() { ok.textContent = 'Lien copié. Collez-le dans votre message.'; }
      function repli() { champ.select(); try { if (document.execCommand('copy')) fait(); else ok.textContent = 'Sélectionnez le lien puis copiez-le.'; } catch (e) { ok.textContent = 'Sélectionnez le lien puis copiez-le.'; } }
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(url).then(fait, repli); else repli();
    });
    var bn = fond.querySelector('#gd-natif');
    /* Pas de « text » : WhatsApp ne ferait plus la carte d'aperçu. */
    if (bn) bn.addEventListener('click', function () { navigator.share({ title: TITRES_PARTAGE[lang], url: url }).catch(function () { /* annulé */ }); });
  }
  /* Arrivée par ce lien : message d'accueil (le même que le bandeau) puis « Publier mon annonce » (formulaire si connecté, sinon connexion / création de compte avec retour ici). */
  function accueilInvitation(publier, lang) {
    try { history.replaceState(null, '', location.pathname); } catch (e) { /* sans importance */ }
    var m = document.querySelector('meta[name="gd-invitant"]'), qui = m ? m.getAttribute('content') : '';
    var src = $('gd-accueil').querySelector('.gd-accueil-contenu'), en = lang === 'en';
    var puces = src.querySelector('.gd-puces').outerHTML, prudence = src.querySelector('.gd-prudence').outerHTML, texte = src.querySelector('p').outerHTML;
    if (en) {
      var ic = [].map.call(src.querySelectorAll('.gd-puces .gd-i'), function (x) { return x.outerHTML; });
      puces = '<ul class="gd-puces"><li>' + ic[0] + 'No commission</li><li>' + ic[1] + 'Individuals and professionals</li><li>' + ic[2] + 'Get in touch directly</li></ul>';
      prudence = '<p class="gd-prudence">Stay vigilant: Diaspo\'Actif does not take part in the exchanges. Never pay in advance.</p>';
      texte = '<p>Individuals and professionals alike: sell, give away, swap favours, look for an item or a service, find volunteers… Good Deal showcases the small activities and small needs of the diaspora. Diaspo\'Actif takes no commission: nothing is sold here, people get in touch directly and sort things out between themselves. Sale, gift, swap, request or volunteers: it always works the same way.</p>';
    }
    var corps = '<h3>' + (en ? 'Open to everyone' : 'Ouvert à toutes et à tous') + '</h3>' + texte + puces + prudence;
    var retour = encodeURIComponent('good-deal.html?publier=1');
    var fond = ouvrirFenetre(tete(en ? (qui ? qui + ' invites you to Good Deal' : 'Welcome to Good Deal') : (qui ? qui + ' vous invite sur Good Deal' : 'Bienvenue sur Good Deal')) +
      '<div class="gd-f-corps gd-bienvenue">' + corps + '</div>' +
      '<div class="gd-f-pied"><button type="button" class="gd-btn" data-fermer>' + (en ? 'See the listings' : 'Voir les annonces') + '</button>' +
      (S.user ? '' : '<a class="gd-btn" href="inscription.html?redirect=' + retour + '">' + (en ? 'Create an account' : 'Créer un compte') + '</a>') +
      '<button type="button" class="gd-btn or" id="gd-bienv-publier">' + ico('plus') + (en ? 'Post my listing' : 'Publier mon annonce') + '</button></div>', 'petite');
    fond.querySelector('#gd-bienv-publier').addEventListener('click', function () { fermerFenetre(fond); publier(); });
  }

  /* ── Suggestions pendant la frappe (catégorie, pays, ville) ── */
  function brancherSuggestions(input, champ, extra, apresChoix) {
    var liste = document.createElement('div'); liste.className = 'gd-sugg'; liste.setAttribute('role', 'listbox');
    input.parentNode.appendChild(liste);
    var minuteur = null, actif = -1, items = [], jeton = 0;
    function fermer() { liste.classList.remove('on'); actif = -1; }
    function choisir(i) { if (!items[i]) return; input.value = items[i].libelle; fermer(); if (apresChoix) apresChoix(items[i]); }
    function rendre() {
      if (!items.length) return fermer();
      liste.innerHTML = items.map(function (s, i) {
        return '<button type="button" role="option" data-i="' + i + '" class="' + (i === actif ? 'actif' : '') + '"><span>' + ico(champ === 'categorie' ? 'tag' : 'pin') + ' ' + esc(s.libelle) + '</span><small>' + (s.n ? s.n + (s.n > 1 ? ' annonces' : ' annonce') : (s.detail ? esc(s.detail) : 'nouveau')) + '</small></button>';
      }).join('');
      liste.classList.add('on');
    }
    function chercher() {
      var mon = ++jeton;
      var p = { champ: champ, q: input.value.trim() }; var e = extra ? extra() : {}; Object.keys(e).forEach(function (k) { p[k] = e[k]; });
      appel('GET', '/suggestions' + qs(p)).then(function (r) { if (mon !== jeton) return; items = r.suggestions || []; actif = -1; rendre(); }).catch(function () { fermer(); });
    }
    input.addEventListener('input', function () { clearTimeout(minuteur); minuteur = setTimeout(chercher, 180); });
    input.addEventListener('focus', chercher);
    input.addEventListener('keydown', function (e) {
      if (!liste.classList.contains('on')) return;
      if (e.key === 'ArrowDown') { e.preventDefault(); actif = Math.min(items.length - 1, actif + 1); rendre(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); actif = Math.max(0, actif - 1); rendre(); }
      else if (e.key === 'Enter' && actif >= 0) { e.preventDefault(); choisir(actif); }
      else if (e.key === 'Escape') { e.stopPropagation(); fermer(); }
    });
    liste.addEventListener('mousedown', function (e) { var b = e.target.closest('button[data-i]'); if (b) { e.preventDefault(); choisir(Number(b.getAttribute('data-i'))); } });
    input.addEventListener('blur', function () { setTimeout(fermer, 120); });
  }

  /* ═══════════════ Liste des annonces ═══════════════ */
  function carteHtml(a) {
    var photo = a.photo ? '<img src="' + esc(a.photo) + '" alt="" loading="lazy">' : ico(iconeDe(a));
    return '<button type="button" class="gd-carte" data-id="' + a.id + '" aria-label="' + esc(typeLibelle(a.type, true) + ' : ' + a.titre) + '">' +
      '<span class="gd-photo"><span class="gd-type' + classeType(a.type) + '">' + typeLibelle(a.type) + '</span>' + photo + '<span class="gd-prix">' + esc(prixTexte(a)) + '</span></span>' +
      '<span class="gd-carte-corps"><span class="gd-carte-titre">' + esc(a.titre) + '</span>' +
      (a.categorie ? '<span class="gd-cat">' + esc(a.categorie) + '</span>' : '') +
      '<span class="gd-lieu">' + ico('pin') + esc(lieu(a)) + '</span>' +
      '<span class="gd-qui">' + avatar(a.auteur) + '<b>' + esc(a.auteur.nom) + '</b><time>' + esc(depuis(a.publie_le)) + '</time></span></span></button>';
  }
  function squelettes() { var h = ''; for (var i = 0; i < 8; i++) h += '<div class="gd-skel"></div>'; return h; }

  function charger(ajout) {
    var mon = ++S.req; var grille = $('gd-grille');
    if (!ajout) { S.page = 1; grille.innerHTML = squelettes(); grille.setAttribute('aria-busy', 'true'); }
    var params = { q: S.q, type: S.type, categorie: S.categorie, pays: S.pays, villes: S.villes.join('|'), rayon: S.villes.length ? S.rayon : '', photo: S.photo, tri: S.tri === 'recent' ? '' : S.tri, page: S.page };
    appel('GET', '/annonces' + qs(params)).then(function (r) {
      if (mon !== S.req) return;
      var html = r.annonces.map(carteHtml).join('');
      if (ajout) grille.insertAdjacentHTML('beforeend', html);
      else if (!r.annonces.length) grille.innerHTML = '<div class="gd-vide" style="grid-column:1/-1"><h3>Aucune annonce pour le moment</h3><p>' + (S.q || S.categorie || S.pays || S.villes.length || S.type || S.photo ? 'Essayez avec d\'autres mots, agrandissez le rayon ou réinitialisez les filtres.' : 'Soyez la première personne à publier : un objet, un service, un coup de main…') + '</p>' + (S.pays ? '<button type="button" class="gd-btn" data-act="tous-pays">' + ico('pin') + 'Voir tous les pays</button> ' : '') + '<button type="button" class="gd-btn or" data-act="publier">' + ico('plus') + 'Publier une annonce</button></div>';
      else grille.innerHTML = html;
      grille.setAttribute('aria-busy', 'false');
      if (!ajout) noteZone(r.zone);
      S.aSuite = !!r.a_suite; $('gd-plus').style.display = S.aSuite ? '' : 'none';
    }).catch(function (e) {
      if (mon !== S.req) return;
      grille.innerHTML = '<div class="gd-vide" style="grid-column:1/-1"><h3>Impossible de charger les annonces</h3><p>' + esc(e.message) + '</p><button type="button" class="gd-btn" data-act="recharger">Réessayer</button></div>';
      grille.setAttribute('aria-busy', 'false');
    });
  }

  function chargerFiltres() {
    return appel('GET', '/filtres' + qs({ pays: S.pays })).then(function (f) {
      S.filtres = f; rendreFiltres();
    }).catch(function () { /* la liste reste utilisable sans filtres */ });
  }
  function rendreFiltres() {
    var f = S.filtres; if (!f) return;
    var tot = f.total || 0;
    var onglets = document.querySelectorAll('#gd-tabs .gd-tab');
    onglets.forEach(function (b) {
      var t = b.getAttribute('data-type'); b.setAttribute('aria-selected', String(t === S.type));
      if (t) { var it = infoType(t); b.innerHTML = '<span class="gd-t-long">' + esc(t === 'recherche' ? 'Je recherche' : it.nom + (t === 'don' ? 's' : '')) + '</span><span class="gd-t-court">' + esc(it.court) + '</span> <span>(' + ((f.types || {})[t] || 0) + ')</span>'; }
      if (t === '') b.innerHTML = '<span class="gd-t-long">Toutes les annonces</span><span class="gd-t-court">Toutes</span> <span>(' + tot + ')</span>';
    });
    var chips = '<button type="button" class="gd-chip" aria-pressed="' + (S.categorie === '') + '" data-cat="">Toutes</button>';
    (f.categories || []).slice(0, 14).forEach(function (c) {
      chips += '<button type="button" class="gd-chip" aria-pressed="' + (S.categorie === c.cle) + '" data-cat="' + esc(c.cle) + '">' + esc(c.libelle) + ' (' + c.n + ')</button>';
    });
    $('gd-chips').innerHTML = chips;
    function options(sel, premiere, liste, courant) {
      var h = '<option value="">' + premiere + '</option>';
      var trouve = !courant;
      liste.forEach(function (l) { if (l.libelle === courant) trouve = true; h += '<option value="' + esc(l.libelle) + '"' + (l.libelle === courant ? ' selected' : '') + '>' + esc(l.libelle) + ' (' + l.n + ')</option>'; });
      if (!trouve) h += '<option value="' + esc(courant) + '" selected>' + esc(courant) + '</option>';
      sel.innerHTML = h;
    }
    /* le pays proposé / choisi prend l'orthographe des annonces (« Cote d'Ivoire » → « Côte d'Ivoire ») */
    (f.pays || []).forEach(function (l) { if (S.pays && l.libelle !== S.pays && norm(l.libelle) === norm(S.pays)) { if (S.paysAuto === S.pays) S.paysAuto = l.libelle; S.pays = l.libelle; } });
    options($('gd-pays'), 'Pays', f.pays || [], S.pays);
    options($('gd-pays-haut'), 'Tous les pays', f.pays || [], S.pays);
    options($('gd-ville'), 'Ajouter une ville', f.villes || [], '');
    rendreZone();
  }

  /* ── Villes choisies (sans limite) + rayon (2026-11-29) ── */
  function ajouterVille(nom) {
    nom = String(nom || '').trim(); if (!nom) return false;
    if (S.villes.some(function (v) { return norm(v) === norm(nom); })) return false;
    S.villes.push(nom); return true;
  }
  function libelleRayon(km) { return km > 0 ? km + ' km' : 'ville seule'; }
  function rendreZone() {
    var z = $('gd-zone'); if (!z) return;
    z.hidden = !S.villes.length;
    $('gd-villes').innerHTML = S.villes.map(function (v, i) {
      return '<span class="gd-ville-puce" role="listitem">' + ico('pin') + esc(v) + '<button type="button" data-retirer="' + i + '" aria-label="Retirer ' + esc(v) + '">×</button></span>';
    }).join('');
    $('gd-rayon').value = String(S.rayon); $('gd-rayon').style.setProperty('--p', S.rayon + '%'); $('gd-rayon-val').textContent = libelleRayon(S.rayon); $('gd-rayon').setAttribute('aria-valuetext', libelleRayon(S.rayon));
    var n = $('gd-zone-note');
    if (!n.getAttribute('data-zone') && S.paysAuto && S.pays === S.paysAuto) { n.hidden = false; n.textContent = 'Pays proposé d\'après votre compte : ' + S.paysAuto + '. Vous pouvez le changer, ou choisir « Tous les pays ».'; }
    else if (!n.getAttribute('data-zone')) n.hidden = true;
  }
  /* Message sous la recherche : ville impossible à situer (le rayon ne peut pas s'appliquer à elle). */
  function noteZone(zone) {
    var n = $('gd-zone-note'); if (!n) return;
    var perdues = ((zone && zone.villes) || []).filter(function (v) { return !v.ok; }).map(function (v) { return v.nom; });
    if (perdues.length) { n.setAttribute('data-zone', '1'); n.hidden = false; n.textContent = 'Impossible de situer ' + perdues.map(function (x) { return '« ' + x + ' »'; }).join(', ') + ' sur la carte : le rayon ne s\'applique pas, seules les annonces portant exactement ce nom de ville sont affichées.'; }
    else { n.removeAttribute('data-zone'); rendreZone(); }
  }

  function appliquer() { chargerFiltres(); charger(false); majUrl(); }
  function majUrl() {
    try {
      var p = qs({ q: S.q, type: S.type, categorie: S.categorie, pays: S.pays, villes: S.villes.join('|'), rayon: S.villes.length ? S.rayon : '', photo: S.photo });
      var a = S.ouvert ? (p ? p + '&' : '?') + 'annonce=' + S.ouvert : p;
      history.replaceState(null, '', location.pathname + a);
    } catch (e) { /* sans importance */ }
  }

  /* ═══════════════ Détail d'une annonce ═══════════════ */
  function ouvrirDetail(id) {
    S.ouvert = id; majUrl();
    var fond = ouvrirFenetre('<div class="gd-f-tete"><h2>Annonce</h2><button type="button" class="gd-fermer" data-fermer aria-label="Fermer">' + ico('x') + '</button></div><div class="gd-f-corps" id="gd-det-corps"><div class="gd-skel" style="height:300px"></div></div>', 'large');
    fond._surFermeture = function () { S.ouvert = null; majUrl(); };
    appel('GET', '/annonces/' + id).then(function (r) { rendreDetail(fond, r.annonce, r.moi); }).catch(function (e) {
      fond.querySelector('#gd-det-corps').innerHTML = '<div class="gd-vide"><h3>Annonce introuvable</h3><p>' + esc(e.message) + '</p></div>';
    });
  }

  function rendreDetail(fond, a, moi) {
    var photos = a.photos || []; var idx = 0;
    var gal = '<div class="gd-galerie"><div class="gd-grande" id="gd-grande"></div><div class="gd-miniatures" id="gd-mini"></div></div>';
    var etatTxt = { expiree: 'Expirée', conclue: infoType(a.type).fait, masquee: 'En vérification', retiree: 'Retirée' }[a.etat];
    var droite = '<div class="gd-droite"><span class="gd-type' + classeType(a.type) + '" style="position:static;display:inline-block">' + typeLibelle(a.type, true) + '</span>' +
      (etatTxt ? ' <span class="gd-etat ' + a.etat + '">' + etatTxt + '</span>' : '') +
      '<h2>' + esc(a.titre) + '</h2><div><span class="gd-prixgrand">' + esc(prixTexte(a)) + '</span></div>' +
      '<div class="gd-meta"><span>' + ico('tag') + esc(a.categorie) + '</span><span>' + ico('pin') + esc(lieu(a)) + '</span><span>' + ico('cal') + 'Publiée ' + esc(depuis(a.publie_le)) + '</span></div>' +
      '<p class="gd-desc">' + esc(a.description) + '</p>' +
      '<div class="gd-auteur">' + avatar(a.auteur) + '<div><b>' + esc(a.auteur.nom) + '</b><small>' + esc(a.auteur.type) + '</small></div></div>' +
      '<div id="gd-contact"></div></div>';
    fond.querySelector('#gd-det-corps').innerHTML = '<div class="gd-detail">' + gal + droite + '</div>' +
      '<div class="gd-commentaires" id="gd-comms"><h3>Commentaires</h3><div id="gd-comms-liste"></div><div id="gd-comms-form"></div></div>' +
      '<p class="gd-bas-prudence">' + ico('info') + 'Restez vigilants : Diaspo\'Actif n\'intervient pas dans les échanges. Ne payez jamais à l\'avance.</p>';

    function dessinerGalerie() {
      var g = fond.querySelector('#gd-grande'), m = fond.querySelector('#gd-mini');
      if (!photos.length) { g.innerHTML = ico(iconeDe(a)); m.innerHTML = ''; return; }
      g.innerHTML = '<img src="' + esc(photos[idx]) + '" alt="' + esc('Photo ' + (idx + 1) + ' sur ' + photos.length + ' : ' + a.titre) + '">' +
        (photos.length > 1 ? '<button type="button" class="gd-nav g" aria-label="Photo précédente">' + ico('left') + '</button><button type="button" class="gd-nav d" aria-label="Photo suivante">' + ico('right') + '</button>' : '');
      m.innerHTML = photos.length > 1 ? photos.map(function (p, i) { return '<button type="button" data-i="' + i + '" aria-label="Voir la photo ' + (i + 1) + '"' + (i === idx ? ' aria-current="true"' : '') + '><img src="' + esc(p) + '" alt=""></button>'; }).join('') : '';
      var g1 = g.querySelector('.gd-nav.g'), d1 = g.querySelector('.gd-nav.d');
      if (g1) g1.onclick = function () { idx = (idx + photos.length - 1) % photos.length; dessinerGalerie(); };
      if (d1) d1.onclick = function () { idx = (idx + 1) % photos.length; dessinerGalerie(); };
      m.querySelectorAll('button').forEach(function (b) { b.onclick = function () { idx = Number(b.getAttribute('data-i')); dessinerGalerie(); }; });
    }
    dessinerGalerie();

    var c = fond.querySelector('#gd-contact');
    if (moi.proprietaire) {
      var enLigne = a.etat === 'en_ligne';
      c.innerHTML = '<div class="gd-bloc-contact"><h3>C\'est votre annonce</h3><div class="gd-lignes-actions">' +
        '<button type="button" class="gd-btn sm" data-a="modifier">Modifier</button>' +
        (enLigne ? '<button type="button" class="gd-btn sm" data-a="conclure">' + infoType(a.type).action + '</button>' : '') +
        (a.etat === 'expiree' || enLigne ? '<button type="button" class="gd-btn or sm" data-a="renouveler">Renouveler 30 jours</button>' : '') +
        '<button type="button" class="gd-btn danger sm" data-a="retirer">Retirer</button></div></div>';
      c.onclick = function (e) {
        var b = e.target.closest('button[data-a]'); if (!b) return; var act = b.getAttribute('data-a');
        if (act === 'modifier') { fermerFenetre(fond); ouvrirFormulaire(a); }
        else actionAnnonce(a.id, act, function () { fermerFenetre(fond); rafraichirTout(); });
      };
    } else if (a.etat !== 'en_ligne') {
      c.innerHTML = '<div class="gd-bloc-contact"><p class="gd-info">' + ico('info') + 'Cette annonce n\'est plus disponible.</p></div>';
    } else if (moi.connecte) {
      c.innerHTML = '<div class="gd-bloc-contact"><a class="gd-btn or" style="width:100%;box-sizing:border-box" href="messagerie.html?with=' + a.auteur.id + '&origine=good_deal">' + ico('chat') + 'Écrire à ' + esc(prenomDe(a.auteur)) + '</a>' +
        '<div style="text-align:center;margin-top:10px"><button type="button" class="gd-lien" data-a="signaler"' + (moi.deja_signale ? ' disabled' : '') + '>' + ico('flag') + (moi.deja_signale ? ' Annonce déjà signalée' : ' Signaler cette annonce') + '</button></div></div>';
      c.onclick = function (e) { if (e.target.closest('[data-a=signaler]')) ouvrirSignalement(a); };
    } else {
      c.innerHTML = formulaireVisiteur(a);
      brancherFormulaireVisiteur(c, a);
    }
    chargerCommentaires(fond, a, moi);
  }

  function formulaireVisiteur(a) {
    return '<form class="gd-bloc-contact" id="gd-f-visiteur" novalidate autocomplete="on"><h3>Cette annonce vous intéresse ?</h3>' +
      '<div class="gd-deux"><div class="gd-champ"><label for="gdv-prenom">Prénom</label><input type="text" id="gdv-prenom" name="prenom" autocomplete="given-name" maxlength="60" required></div>' +
      '<div class="gd-champ"><label for="gdv-nom">Nom</label><input type="text" id="gdv-nom" name="nom" autocomplete="family-name" maxlength="60" required></div></div>' +
      '<div class="gd-champ"><label for="gdv-email">Adresse e-mail</label><input type="email" id="gdv-email" name="email" autocomplete="email" maxlength="120" required></div>' +
      '<div class="gd-champ"><label for="gdv-msg">Message</label><textarea id="gdv-msg" name="message" maxlength="1000" required>' + esc(a.type === 'benevoles' ? 'Bonjour, je suis disponible pour vous aider : « ' + a.titre + ' ».' : 'Bonjour, ' + infoType(a.type).msg + ' « ' + a.titre + ' » m\'intéresse.') + '</textarea></div>' +
      '<div style="position:absolute;left:-9999px" aria-hidden="true"><label>Site personnel<input type="text" name="site_perso" tabindex="-1" autocomplete="off"></label></div>' +
      '<p class="gd-erreur" id="gdv-err" role="alert"></p>' +
      '<button type="submit" class="gd-btn or" style="width:100%">' + ico('send') + 'Envoyer ma demande</button>' +
      '<p class="gd-info" style="margin-top:10px">' + ico('lock') + 'Votre message sera transmis dans la messagerie de la personne. Votre adresse e-mail ne sera visible que par elle.</p>' +
      '<p style="text-align:center;margin:8px 0 0;font-size:14px">Déjà membre ? <a href="#" data-a="connexion" style="color:#E3C06E;text-decoration:underline">Connectez-vous</a></p></form>';
  }
  function brancherFormulaireVisiteur(c, a) {
    var form = c.querySelector('#gd-f-visiteur'); var rendu = Date.now();
    c.querySelector('[data-a=connexion]').addEventListener('click', function (e) { e.preventDefault(); versConnexion(); });
    form.addEventListener('submit', function (e) {
      e.preventDefault(); var err = form.querySelector('#gdv-err'); err.textContent = '';
      var d = { prenom: form.prenom.value.trim(), nom: form.nom.value.trim(), email: form.email.value.trim(), message: form.message.value.trim(), site_perso: form.site_perso.value, _form_ts: rendu };
      if (d.prenom.length < 2) { err.textContent = 'Indiquez votre prénom.'; form.prenom.focus(); return; }
      if (!d.nom) { err.textContent = 'Indiquez votre nom.'; form.nom.focus(); return; }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(d.email)) { err.textContent = 'Cette adresse e-mail ne semble pas valide.'; form.email.focus(); return; }
      if (d.message.length < 10) { err.textContent = 'Écrivez un petit message (10 caractères au moins).'; form.message.focus(); return; }
      var btn = form.querySelector('button[type=submit]'); btn.disabled = true; btn.textContent = 'Envoi…';
      appel('POST', '/annonces/' + a.id + '/contact', d).then(function (r) {
        form.innerHTML = '<h3>Message envoyé</h3><p class="gd-info">' + ico('check') + esc(r.message || 'Votre message a été transmis.') + '</p>';
      }).catch(function (e2) { err.textContent = e2.message; btn.disabled = false; btn.innerHTML = ico('send') + 'Envoyer ma demande'; });
    });
  }

  function chargerCommentaires(fond, a, moi) {
    var liste = fond.querySelector('#gd-comms-liste'), form = fond.querySelector('#gd-comms-form');
    function dessiner(cs) {
      liste.innerHTML = cs.length ? cs.map(function (c) {
        return '<div class="gd-comm">' + avatar(c.auteur) + '<div style="flex:1;min-width:0"><b>' + esc(c.auteur.nom) + '</b>' + (c.est_auteur_annonce ? '<span class="gd-badge-aut">Annonceur</span>' : '') + ' <small>' + esc(depuis(c.cree_le)) + '</small><p>' + esc(c.contenu) + '</p></div>' +
          (c.peut_supprimer ? '<button type="button" class="gd-fermer" style="width:36px;height:36px" data-del="' + c.id + '" aria-label="Supprimer ce commentaire">' + ico('trash') + '</button>' : '') + '</div>';
      }).join('') : '<p class="gd-info">' + ico('chat') + 'Pas encore de commentaire. Posez une question publiquement.</p>';
    }
    function recharger() { appel('GET', '/annonces/' + a.id + '/commentaires').then(function (r) { dessiner(r.commentaires || []); }).catch(function () { liste.innerHTML = ''; }); }
    recharger();
    liste.addEventListener('click', function (e) {
      var b = e.target.closest('[data-del]'); if (!b) return;
      appel('DELETE', '/commentaires/' + b.getAttribute('data-del')).then(recharger).catch(function (er) { toast(er.message); });
    });
    if (a.etat !== 'en_ligne' && !moi.proprietaire) { form.innerHTML = ''; return; }
    if (moi.connecte) {
      form.innerHTML = '<form class="gd-comm-form"><input type="text" id="gdc-txt" maxlength="500" placeholder="Poser une question publiquement" aria-label="Votre commentaire"><button type="submit" class="gd-btn or sm">Publier</button></form><p class="gd-erreur" id="gdc-err" role="alert" style="margin-top:8px"></p>';
      form.querySelector('form').addEventListener('submit', function (e) {
        e.preventDefault(); var t = form.querySelector('#gdc-txt'), er = form.querySelector('#gdc-err'); er.textContent = '';
        if (t.value.trim().length < 2) { er.textContent = 'Écrivez votre commentaire.'; return; }
        appel('POST', '/annonces/' + a.id + '/commentaires', { contenu: t.value.trim() }).then(function () { t.value = ''; recharger(); }).catch(function (e2) { er.textContent = e2.message; });
      });
    } else {
      form.innerHTML = '<button type="button" class="gd-btn" style="width:100%;margin-top:12px" data-co>' + ico('lock') + 'Connectez-vous pour commenter</button>';
      form.querySelector('[data-co]').addEventListener('click', versConnexion);
    }
  }

  function ouvrirSignalement(a) {
    var fond = ouvrirFenetre(tete('Signaler cette annonce') + '<form id="gd-f-sig"><div class="gd-f-corps"><div class="gd-champ"><label for="gds-motif">Motif</label><select id="gds-motif">' +
      MOTIFS.map(function (m) { return '<option value="' + m[0] + '">' + esc(m[1]) + '</option>'; }).join('') + '</select></div>' +
      '<div class="gd-champ"><label for="gds-detail">Précisions (facultatif)</label><textarea id="gds-detail" maxlength="300" style="min-height:90px"></textarea></div><p class="gd-erreur" id="gds-err" role="alert"></p></div>' +
      '<div class="gd-f-pied"><button type="button" class="gd-btn" data-fermer>Annuler</button><button type="submit" class="gd-btn or">Envoyer le signalement</button></div></form>', 'petite');
    fond.querySelector('#gd-f-sig').addEventListener('submit', function (e) {
      e.preventDefault();
      appel('POST', '/annonces/' + a.id + '/signaler', { motif: fond.querySelector('#gds-motif').value, detail: fond.querySelector('#gds-detail').value.trim() })
        .then(function (r) { fermerFenetre(fond); toast(r.message || 'Merci, signalement transmis.'); })
        .catch(function (er) { fond.querySelector('#gds-err').textContent = er.message; });
    });
  }

  function confirmer(titre, texte, bouton, danger, ok) {
    var fond = ouvrirFenetre(tete(titre) + '<div class="gd-f-corps"><p style="margin:0;line-height:1.55">' + esc(texte) + '</p></div><div class="gd-f-pied"><button type="button" class="gd-btn" data-fermer>Annuler</button><button type="button" class="gd-btn ' + (danger ? 'danger' : 'or') + '" id="gd-ok">' + esc(bouton) + '</button></div>', 'petite');
    fond.querySelector('#gd-ok').addEventListener('click', function () { fermerFenetre(fond); ok(); });
  }
  function actionAnnonce(id, act, apres) {
    var go = function () { appel('POST', '/annonces/' + id + '/' + act).then(function (r) { toast(r.message || 'Fait.'); if (apres) apres(); }).catch(function (e) { toast(e.message); }); };
    if (act === 'retirer') confirmer('Retirer cette annonce ?', 'Elle ne sera plus visible. Cette action est définitive.', 'Retirer', true, go);
    else go();
  }
  function rafraichirTout() {
    if (S.vue === 'liste') { chargerFiltres(); charger(false); } else if (S.vue === 'mes') montrerMes(); else if (S.vue === 'mod') montrerMod();
  }

  /* ═══════════════ Publier / modifier une annonce ═══════════════ */
  function ouvrirFormulaire(a) {
    if (!S.user) { versConnexion(); return; }
    var edition = !!(a && a.id);
    var v = a || { type: 'vends', titre: '', description: '', categorie: '', prix_mode: 'discuter', prix: null, devise: 'EUR', pays: paysCompte(S.user.pays), ville: S.user.ville || '', photos: [] };
    var mode = v.prix_mode || (v.prix === null || v.prix === undefined ? 'discuter' : (Number(v.prix) === 0 ? 'gratuit' : 'montant'));
    var photos = (v.photos || []).slice();
    var corps = '<form id="gd-f-pub" novalidate><div class="gd-f-corps">' +
      '<div class="gd-champ"><span class="gd-label">Type d\'annonce</span><div class="gd-seg gd-seg-types" role="radiogroup" aria-label="Type d\'annonce">' + TYPES.map(function (t) { return '<label><input type="radio" name="type" value="' + t.k + '"' + (v.type === t.k ? ' checked' : '') + '><span>' + esc(t.nom) + '</span></label>'; }).join('') + '</div><span class="gd-aide" id="gdp-aide" aria-live="polite"></span></div>' +
      '<div class="gd-champ"><label for="gdp-titre">Titre de l\'annonce <span class="gd-etoile">*</span></label><input type="text" id="gdp-titre" maxlength="100" placeholder="Ex. : Lot de chaussettes en coton" value="' + esc(v.titre) + '"></div>' +
      '<div class="gd-champ"><label for="gdp-cat">Catégorie <span class="gd-etoile">*</span></label><span class="gd-aide">Écrivez librement, par exemple « textile ». Nous vous proposerons les catégories déjà utilisées.</span><input type="text" id="gdp-cat" maxlength="40" autocomplete="off" value="' + esc(v.categorie_libre || v.categorie) + '" role="combobox" aria-autocomplete="list"></div>' +
      '<div class="gd-champ"><label for="gdp-desc">Description <span class="gd-etoile">*</span></label><textarea id="gdp-desc" maxlength="2000" placeholder="Décrivez votre annonce" style="min-height:110px">' + esc(v.description) + '</textarea><span class="gd-compteur" id="gdp-cpt">0/2000</span></div>' +
      '<div id="gdp-bloc-prix">' +
      '<div class="gd-champ"><span class="gd-label">Prix</span><div class="gd-seg" role="radiogroup" aria-label="Prix"><label><input type="radio" name="prix_mode" value="discuter"' + (mode === 'discuter' ? ' checked' : '') + '><span>À discuter</span></label><label><input type="radio" name="prix_mode" value="gratuit"' + (mode === 'gratuit' ? ' checked' : '') + '><span>Gratuit</span></label><label><input type="radio" name="prix_mode" value="montant"' + (mode === 'montant' ? ' checked' : '') + '><span>Montant</span></label></div>' +
      '<div class="gd-prixligne" id="gdp-ligne-prix" style="display:' + (mode === 'montant' ? 'grid' : 'none') + '"><input type="number" id="gdp-prix" min="0" step="0.01" inputmode="decimal" aria-label="Montant" placeholder="Montant" value="' + (mode === 'montant' ? esc(v.prix) : '') + '"><select id="gdp-devise" aria-label="Devise">' + DEVISES.map(function (d) { return '<option value="' + d[0] + '"' + ((v.devise || 'EUR') === d[0] ? ' selected' : '') + '>' + esc(d[1]) + '</option>'; }).join('') + '</select></div></div>' +
      '</div>' +
      '<div class="gd-deux"><div class="gd-champ"><label for="gdp-pays">Pays <span class="gd-etoile">*</span></label><input type="text" id="gdp-pays" maxlength="60" autocomplete="off" placeholder="Sélectionnez un pays…" value="' + esc(v.pays) + '"></div>' +
      '<div class="gd-champ"><label for="gdp-ville">Ville <span class="gd-etoile">*</span></label><input type="text" id="gdp-ville" maxlength="60" autocomplete="off" placeholder="Sélectionnez une ville…" value="' + esc(v.ville) + '"></div></div>' +
      '<div class="gd-champ"><span class="gd-label">Photos <small style="font-weight:500;color:#8E9AB8">(jusqu\'à 5)</small></span><div class="gd-photos" id="gdp-photos"></div><input type="file" id="gdp-fichier" accept="image/jpeg,image/png,image/webp,image/gif" multiple hidden></div>' +
      '<p class="gd-info">' + ico('info') + 'Votre annonce reste en ligne 30 jours. Ne demandez jamais de paiement à l\'avance.</p>' +
      '<p class="gd-erreur" id="gdp-err" role="alert" style="margin-top:10px"></p></div>' +
      '<div class="gd-f-pied"><button type="button" class="gd-btn" data-fermer>Annuler</button><button type="submit" class="gd-btn or" id="gdp-ok">' + (edition ? 'Enregistrer' : 'Publier l\'annonce') + '</button></div></form>';
    var fond = ouvrirFenetre(tete(edition ? 'Modifier l\'annonce' : 'Publier une annonce') + corps, '');
    var f = fond.querySelector('#gd-f-pub'), enCours = 0;
    /* Le type change les mots d'aide, l'exemple de titre et la présence du prix (vente et recherche seulement) ; tout le reste est identique. */
    function majType() {
      var t = infoType(f.querySelector('input[name=type]:checked').value);
      f.querySelector('#gdp-aide').textContent = t.aide; f.querySelector('#gdp-titre').placeholder = t.ph;
      f.querySelector('#gdp-bloc-prix').style.display = t.prix ? '' : 'none';
    }
    f.querySelectorAll('input[name=type]').forEach(function (r) { r.addEventListener('change', majType); }); majType();

    function cpt() { fond.querySelector('#gdp-cpt').textContent = f.querySelector('#gdp-desc').value.length + '/2000'; }
    f.querySelector('#gdp-desc').addEventListener('input', cpt); cpt();
    f.querySelectorAll('input[name=prix_mode]').forEach(function (r) { r.addEventListener('change', function () { f.querySelector('#gdp-ligne-prix').style.display = f.querySelector('input[name=prix_mode]:checked').value === 'montant' ? 'grid' : 'none'; }); });
    brancherSuggestions(f.querySelector('#gdp-cat'), 'categorie');
    brancherSuggestions(f.querySelector('#gdp-pays'), 'pays');
    brancherSuggestions(f.querySelector('#gdp-ville'), 'ville', function () { return { pays: f.querySelector('#gdp-pays').value.trim() }; });

    function dessinerPhotos() {
      var h = photos.map(function (u, i) { return '<div class="gd-vignette"><img src="' + esc(u) + '" alt="Photo ' + (i + 1) + '"><button type="button" data-rm="' + i + '" aria-label="Retirer la photo ' + (i + 1) + '">' + ico('x') + '</button></div>'; }).join('');
      if (enCours) h += '<div class="gd-vignette gd-skel" aria-label="Envoi en cours"></div>';
      if (photos.length + enCours < 5) h += '<button type="button" class="gd-ajout" id="gdp-ajout">' + ico('upload') + 'Ajoutez jusqu\'à 5 photos</button>';
      fond.querySelector('#gdp-photos').innerHTML = h;
    }
    dessinerPhotos();
    fond.querySelector('#gdp-photos').addEventListener('click', function (e) {
      var rm = e.target.closest('[data-rm]'); if (rm) { photos.splice(Number(rm.getAttribute('data-rm')), 1); dessinerPhotos(); return; }
      if (e.target.closest('#gdp-ajout')) f.querySelector('#gdp-fichier').click();
    });
    f.querySelector('#gdp-fichier').addEventListener('change', function () {
      var fichiers = Array.prototype.slice.call(this.files || []).slice(0, 5 - photos.length - enCours); this.value = '';
      var err = f.querySelector('#gdp-err'); err.textContent = '';
      fichiers.forEach(function (fi) {
        if (!/^image\//.test(fi.type)) { err.textContent = 'Seules les images sont acceptées.'; return; }
        if (fi.size > 30 * 1024 * 1024) { err.textContent = 'Une photo dépasse 30 Mo.'; return; }
        enCours++; dessinerPhotos();
        /* Une photo d'appareil pèse 4 à 12 Mo : au-delà de 4,5 Mo l'hébergeur refuse l'envoi (413). On la réduit donc avant. */
        var reduite = typeof window.reduirePourEnvoi === 'function' ? window.reduirePourEnvoi(fi) : Promise.resolve(fi);
        reduite.then(function (fic) {
          if (fic.size > 4 * 1024 * 1024) throw new Error('Cette photo est trop lourde pour être envoyée. Choisissez-en une plus légère ou recadrée.');
          var fd = new FormData(); fd.append('file', fic);
          return fetch('/api/upload/post', { method: 'POST', body: fd, credentials: 'same-origin' });
        })
          .then(function (r) { return r.json().catch(function () { return {}; }).then(function (d) { if (!r.ok || !d.url) throw new Error(d.error || (r.status === 413 || r.status === 504 ? 'La photo n’a pas pu être envoyée (trop lourde). Réessayez avec une photo plus légère.' : 'Envoi de la photo impossible.')); return d.url; }); })
          .then(function (u) { photos.push(u); })
          .catch(function (er) { err.textContent = er.message; })
          .then(function () { enCours--; dessinerPhotos(); });
      });
    });

    f.addEventListener('submit', function (e) {
      e.preventDefault(); var err = f.querySelector('#gdp-err'); err.textContent = '';
      if (enCours) { err.textContent = 'Patientez, vos photos sont en cours d\'envoi.'; return; }
      var tp = infoType(f.querySelector('input[name=type]:checked').value);
      var m = tp.prix ? f.querySelector('input[name=prix_mode]:checked').value : 'discuter';
      var d = {
        type: f.querySelector('input[name=type]:checked').value, titre: f.querySelector('#gdp-titre').value.trim(), categorie: f.querySelector('#gdp-cat').value.trim(),
        description: f.querySelector('#gdp-desc').value.trim(), prix_mode: m, prix: m === 'montant' ? f.querySelector('#gdp-prix').value : null, devise: f.querySelector('#gdp-devise').value,
        pays: f.querySelector('#gdp-pays').value.trim(), ville: f.querySelector('#gdp-ville').value.trim(), photos: photos
      };
      if (d.titre.length < 3) { err.textContent = 'Donnez un titre à votre annonce.'; f.querySelector('#gdp-titre').focus(); return; }
      if (d.categorie.length < 2) { err.textContent = 'Indiquez une catégorie (écrivez-la librement, par exemple « textile »).'; f.querySelector('#gdp-cat').focus(); return; }
      if (d.description.length < 10) { err.textContent = 'Décrivez votre annonce en quelques mots (10 caractères au moins).'; f.querySelector('#gdp-desc').focus(); return; }
      if (m === 'montant' && (d.prix === '' || isNaN(Number(d.prix)) || Number(d.prix) < 0)) { err.textContent = 'Indiquez le montant du prix.'; f.querySelector('#gdp-prix').focus(); return; }
      if (!d.pays) { err.textContent = 'Indiquez le pays.'; f.querySelector('#gdp-pays').focus(); return; }
      if (!d.ville) { err.textContent = 'Indiquez la ville.'; f.querySelector('#gdp-ville').focus(); return; }
      var ok = f.querySelector('#gdp-ok'); ok.disabled = true; ok.textContent = 'Enregistrement…';
      appel(edition ? 'PUT' : 'POST', edition ? '/annonces/' + v.id : '/annonces', d).then(function (r) {
        fermerFenetre(fond); toast(r.message || 'Annonce enregistrée.');
        if (S.vue === 'liste') { chargerFiltres(); charger(false); } else rafraichirTout();
        if (!edition && S.vue === 'liste' && r.id) { /* l'annonce est en tête de liste (plus récentes) */ }
      }).catch(function (er) { err.textContent = er.message; ok.disabled = false; ok.textContent = edition ? 'Enregistrer' : 'Publier l\'annonce'; });
    });
  }

  /* ═══════════════ Mes annonces / Messages reçus ═══════════════ */
  function montrerVue(nom) {
    S.vue = nom;
    $('gd-vue-liste').hidden = nom !== 'liste'; $('gd-vue-mes').hidden = nom !== 'mes'; $('gd-vue-mod').hidden = nom !== 'mod';
    window.scrollTo(0, 0);
    try { history.replaceState(null, '', location.pathname + (nom === 'mes' ? (S.ongletMes === 'messages' ? '#mes-messages' : '#mes-annonces') : nom === 'mod' ? '#moderation' : '')); } catch (e) { /* sans importance */ }
  }
  function retourListe() { montrerVue('liste'); chargerFiltres(); charger(false); majUrl(); }

  function etatLigne(a) {
    if (a.etat === 'en_ligne') return '<span class="gd-etat">' + ico('check') + ' En ligne · expire dans ' + a.jours_restants + (a.jours_restants > 1 ? ' jours' : ' jour') + '</span>';
    if (a.etat === 'expiree') return '<span class="gd-etat expiree">Expirée</span>';
    if (a.etat === 'conclue') return '<span class="gd-etat conclue">Conclue</span>';
    if (a.etat === 'masquee') return '<span class="gd-etat masquee">En vérification par l\'administration</span>';
    return '';
  }
  function montrerMes(ongletInitial) {
    if (!S.user) { versConnexion(); return; }
    S.ongletMes = ongletInitial || 'annonces'; montrerVue('mes'); var zone = $('gd-vue-mes'); var onglet = S.ongletMes;
    zone.innerHTML = '<div class="gd-vue-titre"><div><button type="button" class="gd-lien" data-act="retour">' + ico('left') + ' Retour aux annonces</button><h2>Mes annonces</h2></div>' +
      '<div class="gd-actions" style="margin:0">' + (S.user.role === 'administrateur' ? '<button type="button" class="gd-btn" data-act="moderation">' + ico('shield') + 'Modération</button>' : '') + '<button type="button" class="gd-btn or" data-act="publier">' + ico('plus') + 'Publier une annonce</button></div></div>' +
      '<div class="gd-tabs" role="tablist" id="gdm-tabs" style="margin-bottom:18px;display:inline-flex"></div><div id="gdm-corps"><div class="gd-skel" style="height:140px"></div></div>';
    appel('GET', '/mes-annonces').then(function (r) {
      function tabs() {
        $('gdm-tabs').innerHTML = '<button type="button" class="gd-tab" role="tab" aria-selected="' + (onglet === 'annonces') + '" data-o="annonces">Mes annonces</button><button type="button" class="gd-tab" role="tab" aria-selected="' + (onglet === 'messages') + '" data-o="messages">Messages reçus (' + r.messages_non_lus + ')</button>';
      }
      function annonces() {
        var h = r.annonces.length ? r.annonces.map(function (a) {
          var act = '';
          if (a.etat === 'en_ligne' || a.etat === 'expiree') act += '<button type="button" class="gd-btn or sm" data-a="renouveler" data-id="' + a.id + '">Renouveler 30 jours</button>';
          if (a.etat === 'en_ligne') act += '<button type="button" class="gd-btn sm" data-a="conclure" data-id="' + a.id + '">' + infoType(a.type).action + '</button>';
          if (a.etat !== 'conclue' && a.etat !== 'masquee') act += '<button type="button" class="gd-btn sm" data-a="modifier" data-id="' + a.id + '">Modifier</button>';
          act += '<button type="button" class="gd-btn danger sm" data-a="retirer" data-id="' + a.id + '">Retirer</button>';
          return '<div class="gd-ligne"><div class="gd-vign">' + (a.photo ? '<img src="' + esc(a.photo) + '" alt="" loading="lazy">' : ico(iconeDe(a))) + '</div><div><h3><a href="#" data-a="voir" data-id="' + a.id + '" style="color:inherit;text-decoration:none">' + esc(a.titre) + '</a></h3><div class="gd-stats"><b style="color:#E3C06E">' + esc(prixTexte(a)) + '</b>' + etatLigne(a) + '<span>' + a.nb_commentaires + ' commentaire' + (a.nb_commentaires > 1 ? 's' : '') + '</span><span>' + a.nb_messages + ' message' + (a.nb_messages > 1 ? 's' : '') + ' de visiteurs</span></div></div><div class="gd-ligne-actions">' + act + '</div></div>';
        }).join('') : '<div class="gd-vide"><h3>Vous n\'avez pas encore d\'annonce</h3><p>Un objet, un service, un coup de main : publiez en quelques secondes.</p></div>';
        $('gdm-corps').innerHTML = h + '<p class="gd-note">' + ico('info') + 'Vous pouvez avoir jusqu\'à ' + r.max_actives + ' annonces en ligne en même temps.</p>';
      }
      function messages() {
        $('gdm-corps').innerHTML = '<div class="gd-skel" style="height:120px"></div>';
        appel('GET', '/messages').then(function (m) {
          $('gdm-corps').innerHTML = m.messages.length ? m.messages.map(function (x) {
            return '<div class="gd-msg ' + (x.statut === 'nouveau' ? 'nouveau' : '') + '"><h3>' + esc(x.prenom + ' ' + x.nom) + (x.statut === 'nouveau' ? ' <span class="gd-etat">Nouveau</span>' : '') + '</h3><small>À propos de « ' + esc(x.annonce_titre) + ' » · ' + esc(depuis(x.recu_le)) + '</small><p>' + esc(x.message) + '</p>' +
              '<div class="gd-lignes-actions"><a class="gd-btn or sm" href="mailto:' + esc(x.email) + '?subject=' + encodeURIComponent('Votre message sur Good Deal : ' + x.annonce_titre) + '">' + ico('send') + 'Répondre par e-mail</a><button type="button" class="gd-btn danger sm" data-a="supprimer-msg" data-id="' + x.id + '">Supprimer</button></div></div>';
          }).join('') : '<div class="gd-vide"><h3>Aucun message pour le moment</h3><p>Les messages envoyés par les visiteurs depuis vos annonces arriveront ici.</p></div>';
          var nouveaux = m.messages.filter(function (x) { return x.statut === 'nouveau'; });
          nouveaux.forEach(function (x) { appel('POST', '/messages/' + x.id + '/lu').catch(function () { /* sans importance */ }); });
          if (nouveaux.length) { r.messages_non_lus = 0; tabs(); }
        }).catch(function (e) { $('gdm-corps').innerHTML = '<div class="gd-vide"><p>' + esc(e.message) + '</p></div>'; });
      }
      tabs(); if (onglet === 'messages') messages(); else annonces();
      $('gdm-tabs').onclick = function (e) { var b = e.target.closest('[data-o]'); if (!b) return; onglet = b.getAttribute('data-o'); tabs(); if (onglet === 'messages') messages(); else annonces(); };
      $('gdm-corps').onclick = function (e) {
        var b = e.target.closest('[data-a]'); if (!b) return; e.preventDefault(); var act = b.getAttribute('data-a'), id = Number(b.getAttribute('data-id'));
        if (act === 'voir') ouvrirDetail(id);
        else if (act === 'modifier') appel('GET', '/annonces/' + id).then(function (d) { ouvrirFormulaire(d.annonce); }).catch(function (er) { toast(er.message); });
        else if (act === 'supprimer-msg') appel('DELETE', '/messages/' + id).then(function () { messages(); }).catch(function (er) { toast(er.message); });
        else actionAnnonce(id, act, function () { montrerMes(onglet); });
      };
    }).catch(function (e) {
      if (e.status === 401) { versConnexion(); return; }
      $('gdm-corps').innerHTML = '<div class="gd-vide"><p>' + esc(e.message) + '</p></div>';
    });
  }

  /* ═══════════════ Modération (administration) ═══════════════ */
  var MOTIF_TXT = { arnaque: 'Arnaque', interdit: 'Interdit', doublon: 'Doublon', inapproprie: 'Inapproprié', autre: 'Autre' };
  function montrerMod() {
    if (!S.user || S.user.role !== 'administrateur') { retourListe(); return; }
    montrerVue('mod'); var zone = $('gd-vue-mod');
    zone.innerHTML = '<div class="gd-vue-titre"><div><button type="button" class="gd-lien" data-act="retour">' + ico('left') + ' Retour aux annonces</button><h2>Modération Good Deal</h2></div></div><div id="gdx-corps"><div class="gd-skel" style="height:160px"></div></div>';
    Promise.all([appel('GET', '/admin/moderation'), appel('GET', '/admin/categories')]).then(function (res) {
      var m = res[0], cats = res[1].categories || [];
      var h = '<div class="gd-stats-admin"><div><b>' + m.stats.en_ligne + '</b>annonces en ligne</div><div><b>' + m.stats.total + '</b>annonces au total</div><div><b>' + m.stats.messages + '</b>messages de visiteurs</div></div>';
      h += '<h3 style="font-size:24px;margin:10px 0 12px">À traiter (' + m.a_traiter.length + ')</h3>';
      h += m.a_traiter.length ? m.a_traiter.map(function (a) {
        return '<div class="gd-ligne" style="grid-template-columns:1fr auto"><div><h3>' + esc(a.titre) + ' <span class="gd-etat ' + (a.statut === 'masquee' ? 'masquee' : '') + '">' + (a.statut === 'masquee' ? 'Masquée' : 'En ligne') + '</span></h3><div class="gd-stats"><span>' + esc(a.auteur.nom) + '</span><span>' + esc(lieu(a)) + '</span><span>' + esc(a.categorie) + '</span></div><p style="margin:8px 0;white-space:pre-wrap;color:#A9B4CC;overflow-wrap:anywhere">' + esc(a.description) + '</p>' +
          (a.signalements.length ? '<p class="gd-signal">' + a.signalements.length + ' signalement' + (a.signalements.length > 1 ? 's' : '') + ' : ' + a.signalements.map(function (s) { return esc(MOTIF_TXT[s.motif] || s.motif) + (s.detail ? ' (' + esc(s.detail) + ')' : ''); }).join(' · ') + '</p>' : '') + '</div>' +
          '<div class="gd-ligne-actions">' + (a.statut === 'masquee' ? '<button type="button" class="gd-btn or sm" data-d="retablir" data-id="' + a.id + '">Rétablir</button>' : '<button type="button" class="gd-btn sm" data-d="masquer" data-id="' + a.id + '">Masquer</button>') +
          '<button type="button" class="gd-btn sm" data-d="classer" data-id="' + a.id + '">Classer sans suite</button><button type="button" class="gd-btn danger sm" data-d="supprimer" data-id="' + a.id + '">Supprimer</button></div></div>';
      }).join('') : '<div class="gd-vide"><p>Rien à traiter pour le moment.</p></div>';
      h += '<h3 style="font-size:24px;margin:26px 0 12px">Catégories (' + cats.length + ')</h3><p class="gd-note">Les catégories naissent des annonces. Renommez ou fusionnez celles qui se ressemblent.</p><div style="overflow-x:auto"><table class="gd-table"><thead><tr><th>Catégorie</th><th>Annonces</th><th>Fusion</th><th></th></tr></thead><tbody>' +
        cats.map(function (c) { return '<tr><td>' + esc(c.libelle) + '</td><td>' + c.n + '</td><td>' + (c.fusionnee_vers ? '→ ' + esc(c.fusionnee_vers) : '') + '</td><td style="text-align:right;white-space:nowrap"><button type="button" class="gd-btn sm" data-c="renommer" data-cle="' + esc(c.cle) + '" data-lib="' + esc(c.libelle) + '">Renommer</button> <button type="button" class="gd-btn sm" data-c="fusionner" data-cle="' + esc(c.cle) + '" data-lib="' + esc(c.libelle) + '">Fusionner</button>' + (c.fusionnee_vers ? ' <button type="button" class="gd-btn sm" data-c="defusionner" data-cle="' + esc(c.cle) + '">Défusionner</button>' : '') + '</td></tr>'; }).join('') + '</tbody></table></div>';
      $('gdx-corps').innerHTML = h;
      $('gdx-corps').onclick = function (e) {
        var d = e.target.closest('[data-d]'), c = e.target.closest('[data-c]');
        if (d) {
          var act = d.getAttribute('data-d'), id = d.getAttribute('data-id');
          var go = function () { appel('POST', '/admin/annonces/' + id + '/decision', { action: act }).then(function () { toast('Décision enregistrée.'); montrerMod(); }).catch(function (er) { toast(er.message); }); };
          if (act === 'supprimer') confirmer('Supprimer cette annonce ?', 'L\'annonce sera supprimée et son auteur prévenu.', 'Supprimer', true, go); else go();
        } else if (c) {
          var a2 = c.getAttribute('data-c'), cle = c.getAttribute('data-cle');
          if (a2 === 'defusionner') { appel('POST', '/admin/categories', { action: 'defusionner', cle: cle }).then(function () { toast('Fusion annulée.'); montrerMod(); }).catch(function (er) { toast(er.message); }); return; }
          var titre = a2 === 'renommer' ? 'Renommer « ' + c.getAttribute('data-lib') + ' »' : 'Fusionner « ' + c.getAttribute('data-lib') + ' » dans…';
          var fond = ouvrirFenetre(tete(titre) + '<form id="gd-f-cat"><div class="gd-f-corps"><div class="gd-champ"><label for="gdk-nom">' + (a2 === 'renommer' ? 'Nouveau nom' : 'Catégorie cible') + '</label><input type="text" id="gdk-nom" maxlength="40" autocomplete="off"></div><p class="gd-erreur" id="gdk-err" role="alert"></p></div><div class="gd-f-pied"><button type="button" class="gd-btn" data-fermer>Annuler</button><button type="submit" class="gd-btn or">Valider</button></div></form>', 'petite');
          brancherSuggestions(fond.querySelector('#gdk-nom'), 'categorie');
          fond.querySelector('#gd-f-cat').addEventListener('submit', function (ev) {
            ev.preventDefault(); var v = fond.querySelector('#gdk-nom').value.trim();
            var corps = a2 === 'renommer' ? { action: 'renommer', cle: cle, libelle: v } : { action: 'fusionner', source_cle: cle, cible_libelle: v };
            appel('POST', '/admin/categories', corps).then(function () { fermerFenetre(fond); toast('Enregistré.'); montrerMod(); }).catch(function (er) { fond.querySelector('#gdk-err').textContent = er.message; });
          });
        }
      };
    }).catch(function (e) { $('gdx-corps').innerHTML = '<div class="gd-vide"><p>' + esc(e.message) + '</p></div>'; });
  }

  /* ═══════════════ Démarrage ═══════════════ */
  function init() {
    var p = new URLSearchParams(location.search);
    S.q = p.get('q') || ''; S.type = TYPES.some(function (t) { return t.k === p.get('type'); }) ? p.get('type') : ''; S.categorie = p.get('categorie') || ''; S.pays = p.get('pays') || ''; S.photo = p.get('photo') === '1';
    String(p.get('villes') || p.get('ville') || '').split('|').forEach(ajouterVille);
    S.rayon = Math.min(100, Math.max(0, parseInt(p.get('rayon'), 10) || 0));
    $('gd-q').value = S.q; $('gd-photo').checked = S.photo;
    if (window.innerWidth <= 640) { $('gd-q').placeholder = 'Je recherche…'; $('gd-ville-haut').placeholder = 'Ville'; }

    /* Recherche par ville (2026-11-29, demande explicite) : en plus du pays. Texte libre avec suggestions des villes déjà utilisées (dans le pays choisi s'il y en a un) ;
       « Rechercher » prend ce qui est tapé (le serveur accepte un début ou un morceau de nom), un choix dans la liste lance la recherche tout de suite. */
    var vilHaut = $('gd-ville-haut');
    /* Plusieurs villes, sans limite : chaque choix (ou Entrée) ajoute une puce ; la jauge donne un rayon de 0 à 100 km autour de chacune. */
    brancherSuggestions(vilHaut, 'ville', function () { return { pays: $('gd-pays-haut').value }; }, function (s) { S.q = $('gd-q').value.trim(); ajouterVille(s.libelle); vilHaut.value = ''; appliquer(); });
    $('gd-form-recherche').addEventListener('submit', function (e) { e.preventDefault(); S.q = $('gd-q').value.trim(); S.pays = $('gd-pays-haut').value; ajouterVille(vilHaut.value); vilHaut.value = ''; vilHaut.blur(); appliquer(); });
    $('gd-pays-haut').addEventListener('change', function () { S.pays = this.value; S.villes = []; S.rayon = 0; vilHaut.value = ''; appliquer(); });
    $('gd-villes').addEventListener('click', function (e) { var b = e.target.closest('[data-retirer]'); if (!b) return; S.villes.splice(Number(b.getAttribute('data-retirer')), 1); if (!S.villes.length) S.rayon = 0; appliquer(); });
    $('gd-rayon').addEventListener('input', function () { this.style.setProperty('--p', this.value + '%'); $('gd-rayon-val').textContent = libelleRayon(Number(this.value)); });
    $('gd-rayon').addEventListener('change', function () { S.rayon = Number(this.value); appliquer(); });
    $('gd-tabs').addEventListener('click', function (e) { var b = e.target.closest('.gd-tab'); if (!b) return; S.type = b.getAttribute('data-type'); appliquer(); });
    $('gd-chips').addEventListener('click', function (e) { var b = e.target.closest('.gd-chip'); if (!b) return; S.categorie = b.getAttribute('data-cat'); appliquer(); });
    $('gd-tri').addEventListener('change', function () { S.tri = this.value; charger(false); });
    $('gd-pays').addEventListener('change', function () { S.pays = this.value; S.villes = []; S.rayon = 0; appliquer(); });
    $('gd-ville').addEventListener('change', function () { if (this.value) ajouterVille(this.value); this.value = ''; appliquer(); });
    $('gd-photo').addEventListener('change', function () { S.photo = this.checked; appliquer(); });
    $('gd-reinit').addEventListener('click', function () { S.q = ''; S.type = ''; S.categorie = ''; S.pays = S.paysAuto; S.villes = []; S.rayon = 0; S.photo = false; S.tri = 'recent'; $('gd-q').value = ''; $('gd-ville-haut').value = ''; $('gd-photo').checked = false; $('gd-tri').value = 'recent'; appliquer(); });
    $('gd-plus').addEventListener('click', function () { if (!S.aSuite) return; S.page++; charger(true); });
    $('gd-grille').addEventListener('click', function (e) {
      var c = e.target.closest('.gd-carte'); if (c) { ouvrirDetail(Number(c.getAttribute('data-id'))); return; }
      var b = e.target.closest('[data-act]'); if (!b) return;
      if (b.getAttribute('data-act') === 'publier') ouvrirFormulaire(null); else if (b.getAttribute('data-act') === 'recharger') charger(false); else if (b.getAttribute('data-act') === 'tous-pays') { S.pays = ''; S.paysAuto = ''; S.villes = []; S.rayon = 0; appliquer(); }
    });
    function publier() { if (!S.user) { /* pas de session : connexion puis retour sur le formulaire */ var r = location.pathname.split('/').pop() + '?publier=1'; location.href = 'login.html?redirect=' + encodeURIComponent(r); } else ouvrirFormulaire(null); }
    $('gd-publier').addEventListener('click', publier); $('gd-fab').addEventListener('click', publier);
    $('gd-partager').addEventListener('click', partagerInvitation);
    $('gd-mes').addEventListener('click', function () { montrerMes(); });
    $('gd-vue-mes').addEventListener('click', function (e) {
      var b = e.target.closest('[data-act]'); if (!b) return; var a = b.getAttribute('data-act');
      if (a === 'retour') retourListe(); else if (a === 'publier') ouvrirFormulaire(null); else if (a === 'moderation') montrerMod();
    });
    $('gd-vue-mod').addEventListener('click', function (e) { var b = e.target.closest('[data-act=retour]'); if (b) retourListe(); });
    /* bandeau « Ouvert à toutes et à tous » : replié par défaut sur téléphone */
    var ban = $('gd-accueil');
    if (window.innerWidth <= 640) {
      ban.classList.add('replie');
      var t = ban.querySelector('h2'); var bt = document.createElement('button'); bt.type = 'button'; bt.className = 'gd-lien gd-accueil-replier'; bt.setAttribute('aria-expanded', 'false'); bt.textContent = 'Lire le message';
      bt.addEventListener('click', function () { var r = ban.classList.toggle('replie'); bt.setAttribute('aria-expanded', String(!r)); bt.textContent = r ? 'Lire le message' : 'Replier'; });
      ban.querySelector('.gd-accueil-contenu').insertBefore(bt, t.nextSibling);
    }

    var fin = function () {
      fetch('/api/auth/me', { credentials: 'same-origin' }).then(function (r) { return r.json(); }).then(function (r) { S.user = r.user || null; }).catch(function () { S.user = null; }).then(function () {
        /* Le pays de résidence du compte est proposé d'office dans la recherche (modifiable, « Tous les pays » existe) ; une adresse partagée avec son propre pays/ville prime. */
        var pc = S.user ? paysCompte(S.user.pays) : '';
        if (pc) { S.paysAuto = pc; if (!p.has('pays') && !p.has('ville') && !p.has('villes')) S.pays = pc; }
        var h = location.hash;
        if (h === '#mes-annonces') montrerMes(); else if (h === '#mes-messages') montrerMes('messages'); else if (h === '#moderation') montrerMod(); else { chargerFiltres(); charger(false); }
        if (p.get('publier') === '1') { history.replaceState(null, '', location.pathname); if (S.user) ouvrirFormulaire(null); }
        if (p.get('invitation') === '1') accueilInvitation(publier, p.get('lang') === 'en' ? 'en' : 'fr');
        var id = Number(p.get('annonce')); if (id) ouvrirDetail(id);
      });
    };
    fin();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
