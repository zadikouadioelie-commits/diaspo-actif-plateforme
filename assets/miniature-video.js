/* ============================================================
   Diaspo'Actif — Miniature d'une publication vidéo (2026-11-29, demande explicite : « pour toutes les publications vidéo, Reels ou autre,
   une miniature automatique — une partie de la vidéo — pour que l'aperçu du lien partagé donne envie de cliquer ; un espace pour que la
   personne choisisse elle-même son image ; si elle manque, en créer une automatiquement en prenant un passage de la vidéo »).

   MiniatureVideo.monter(hote, fichierVideo) → { obtenir() , detruire() }
     • affiche une miniature PRISE AUTOMATIQUEMENT dans la vidéo (la plus parlante parmi 5 images prises à 10, 25, 40, 55 et 70 % de la durée), un curseur pour choisir un autre passage,
       et un bouton pour envoyer SA propre image (photo, affiche…) ;
     • obtenir() envoie l'image retenue (si besoin) et renvoie son adresse, ou null : la publication part alors sans miniature perso et
       l'hébergeur vidéo fournit la sienne (il en génère une pour chaque vidéo) — la miniature ne bloque donc jamais la publication.
   Aucun émoji ; couleurs héritées de la page (fonctionne sur fond sombre comme clair).
   ============================================================ */
(function () {
  'use strict';
  if (window.MiniatureVideo) return;

  var LARGEUR_MAX = 1280, QUALITE = 0.82, POIDS_MAX = 10 * 1024 * 1024;

  function css() {
    if (document.getElementById('mv-min-css')) return;
    var s = document.createElement('style'); s.id = 'mv-min-css';
    s.textContent = '.mv-min{margin:14px 0 4px;padding:12px;border:1px solid rgba(128,128,128,.4);border-radius:14px;color:inherit}'
      + '.mv-min-t{font-weight:700;font-size:15px;margin:0 0 4px}'
      + '.mv-min-aide{margin:0 0 10px;font-size:13px;line-height:1.45;opacity:.85}'
      + '.mv-min-img{position:relative;aspect-ratio:16/9;max-height:220px;border-radius:12px;overflow:hidden;background:rgba(128,128,128,.2);display:grid;place-items:center}'
      + '.mv-min-img img{width:100%;height:100%;object-fit:cover;display:block}'
      + '.mv-min-etat{font-size:13px;opacity:.8;padding:8px;text-align:center}'
      + '.mv-min-lab{display:block;margin:10px 0 4px;font-size:13px;font-weight:600}'
      + '.mv-min input[type=range]{width:100%;min-height:44px;accent-color:#9B2347}'
      + '.mv-min-btn{display:flex;align-items:center;justify-content:center;min-height:48px;margin-top:6px;border-radius:12px;border:1px dashed rgba(227,192,110,.7);cursor:pointer;font-size:14px;font-weight:600;touch-action:manipulation}'
      + '.mv-min-btn:focus-within{outline:3px solid #E3C06E;outline-offset:2px}'
      + '.mv-min-src{margin:8px 0 0;font-size:12.5px;opacity:.8}';
    document.head.appendChild(s);
  }

  /* Image JPEG prise dans la vidéo. Avec t (secondes) : l'image exacte à cet instant. Sans t : plusieurs images candidates (10, 25, 40, 55, 70 % de la durée)
     et on garde la plus « parlante » — ni noire ni uniforme (2026-11-29 : une capture à un instant fixe tombait souvent sur un écran noir ou un titre).
     null si l'appareil ne sait pas décoder la vidéo. */
  function note(c) {
    try {
      var p = document.createElement('canvas'); p.width = 48; p.height = 48;
      var x = p.getContext('2d'); x.drawImage(c, 0, 0, 48, 48);
      var d = x.getImageData(0, 0, 48, 48).data, n = d.length / 4, m = 0, i, l;
      for (i = 0; i < d.length; i += 4) m += 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
      m /= n;
      var v = 0; for (i = 0; i < d.length; i += 4) { l = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]; v += (l - m) * (l - m); }
      var ecart = Math.sqrt(v / n);
      return ecart * (m < 25 ? 0.25 : (m > 235 ? 0.4 : 1));   /* écran presque noir ou blanc : fortement pénalisé */
    } catch (e) { return 0; }
  }
  function capturer(fichier, t) {
    return new Promise(function (resolve) {
      var url = null, v = document.createElement('video'), fini = false, minuteur = null, cibles = [], k = 0, meilleur = null, meilleurNote = -1;
      function fin(blob) { if (fini) return; fini = true; clearTimeout(minuteur); try { if (url) URL.revokeObjectURL(url); } catch (e) { /* ignoré */ } v.removeAttribute('src'); try { v.load(); } catch (e) { /* ignoré */ } resolve(blob || null); }
      try { url = URL.createObjectURL(fichier); } catch (e) { return resolve(null); }
      v.muted = true; v.playsInline = true; v.preload = 'auto'; v.setAttribute('playsinline', ''); v.crossOrigin = 'anonymous';
      minuteur = setTimeout(function () { fin(meilleur); }, 15000);
      v.onerror = function () { fin(meilleur); };
      function aller() { try { v.currentTime = cibles[k]; } catch (e) { fin(meilleur); } }
      v.onloadedmetadata = function () {
        var d = v.duration, ok = isFinite(d) && d > 0;
        if (typeof t === 'number') cibles = [ok ? Math.min(Math.max(t, 0), Math.max(d - 0.1, 0)) : Math.max(t, 0)];
        else if (ok) cibles = [0.1, 0.25, 0.4, 0.55, 0.7].map(function (f) { return Math.min(d * f, Math.max(d - 0.1, 0)); });
        else cibles = [0.5];
        aller();
      };
      v.onseeked = function () {
        try {
          var w = v.videoWidth, h = v.videoHeight; if (!w || !h) return fin(meilleur);
          var q = Math.min(1, LARGEUR_MAX / w), c = document.createElement('canvas');
          c.width = Math.round(w * q); c.height = Math.round(h * q);
          c.getContext('2d').drawImage(v, 0, 0, c.width, c.height);
          var sc = cibles.length > 1 ? note(c) : 1, suite = ++k < cibles.length;
          if (sc > meilleurNote) {
            meilleurNote = sc;
            c.toBlob(function (b) { if (b) meilleur = b; if (suite) aller(); else fin(meilleur); }, 'image/jpeg', QUALITE);
          } else if (suite) aller(); else fin(meilleur);
        } catch (e) { fin(meilleur); }
      };
      v.src = url;
    });
  }

  function chargerEnvoi() {
    if (typeof window.uploadMedia === 'function') return Promise.resolve();
    return new Promise(function (resolve, reject) {
      var s = document.createElement('script'); s.src = '/assets/upload-media.js'; s.onload = resolve; s.onerror = reject; document.head.appendChild(s);
    });
  }

  function monter(hote, fichier) {
    css();
    var E = { blob: null, perso: null, url: null, apercu: null, fermee: false };
    hote.innerHTML = '<div class="mv-min"><p class="mv-min-t">Miniature</p>'
      + '<p class="mv-min-aide">C’est l’image qui s’affiche quand quelqu’un partage le lien de votre vidéo. Elle est prise automatiquement dans la vidéo : changez de passage, ou choisissez votre propre image.</p>'
      + '<div class="mv-min-img"><span class="mv-min-etat" role="status">Création de la miniature…</span></div>'
      + '<label class="mv-min-lab" for="mv-min-t">Choisir un passage de la vidéo</label><input type="range" id="mv-min-t" min="0" max="100" value="20">'
      + '<label class="mv-min-btn">Choisir ma propre image<input type="file" id="mv-min-f" accept="image/jpeg,image/png,image/webp" hidden></label>'
      + '<p class="mv-min-src" id="mv-min-src" hidden></p></div>';
    var zone = hote.querySelector('.mv-min-img'), curseur = hote.querySelector('#mv-min-t'), choix = hote.querySelector('#mv-min-f'), src = hote.querySelector('#mv-min-src'), dureeVideo = null;

    function montrer(blobOuFichier, libelle) {
      if (E.apercu) { try { URL.revokeObjectURL(E.apercu); } catch (e) { /* ignoré */ } }
      E.apercu = URL.createObjectURL(blobOuFichier);
      zone.innerHTML = '<img alt="Aperçu de la miniature" src="' + E.apercu + '">';
      src.hidden = !libelle; src.textContent = libelle || '';
    }
    function auto(t) {
      return capturer(fichier, t).then(function (b) {
        if (E.fermee) return;
        if (!b) { if (!E.blob && !E.perso) zone.innerHTML = '<span class="mv-min-etat">Aperçu impossible sur cet appareil : l’hébergeur choisira un passage de la vidéo. Vous pouvez aussi choisir votre image.</span>'; return; }
        E.blob = b; E.url = null;
        if (!E.perso) montrer(b, 'Passage pris dans la vidéo.');
      });
    }
    /* La durée sert à convertir la position du curseur (0–100) en secondes. */
    (function lireDuree() {
      var v = document.createElement('video'), u = null;
      try { u = URL.createObjectURL(fichier); } catch (e) { return; }
      v.preload = 'metadata'; v.muted = true;
      v.onloadedmetadata = function () { dureeVideo = isFinite(v.duration) ? v.duration : null; try { URL.revokeObjectURL(u); } catch (e) { /* ignoré */ } };
      v.src = u;
    })();
    auto();
    curseur.onchange = function () {
      E.perso = null; choix.value = '';
      var t = dureeVideo ? dureeVideo * Number(curseur.value) / 100 : undefined;
      zone.innerHTML = '<span class="mv-min-etat" role="status">Création de la miniature…</span>';
      auto(t);
    };
    choix.onchange = function () {
      var f = choix.files && choix.files[0]; if (!f) return;
      if (f.size > POIDS_MAX) { src.hidden = false; src.textContent = 'Image trop lourde (10 Mo au plus).'; choix.value = ''; return; }
      E.perso = f; E.url = null; montrer(f, 'Votre image.');
    };

    /* Envoie l'image retenue ; renvoie son adresse ou null (jamais d'erreur : la publication ne dépend pas de la miniature). */
    function obtenir() {
      if (E.url) return Promise.resolve(E.url);
      var aEnvoyer = E.perso || (E.blob ? new File([E.blob], 'miniature.jpg', { type: 'image/jpeg' }) : null);
      if (!aEnvoyer) return Promise.resolve(null);
      return chargerEnvoi().then(function () { return window.uploadMedia(aEnvoyer, 'post'); }).then(function (u) { E.url = u || null; return E.url; }, function () { return null; });
    }
    function detruire() { E.fermee = true; if (E.apercu) { try { URL.revokeObjectURL(E.apercu); } catch (e) { /* ignoré */ } } hote.innerHTML = ''; }
    return { obtenir: obtenir, detruire: detruire };
  }

  window.MiniatureVideo = { monter: monter, capturer: capturer };
})();
