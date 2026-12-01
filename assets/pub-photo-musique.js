/* ===========================================================
   assets/pub-photo-musique.js — photo et musique MP3 dans le composeur de publication du tableau de bord (2026-12-01)
   ===========================================================
   Demande explicite : « Ajoute une photo sur le dashboard dans publication. Permets d'ajouter aussi une musique MP3 en fond : 30 secondes
   au plus, tu la coupes toi-même, peu importe la taille et la longueur, pour que ce ne soit pas du texte mort ou des images figées. »

   - Photo : réduite dans le navigateur (reduirePourEnvoi, assets/upload-media.js) puis envoyée par /api/upload/post.
   - Musique : le MP3 est coupé à 30 s DANS le navigateur (assets/mp3-couper.js, aucun ré-encodage) avant l'envoi par /api/upload/musique :
     un morceau de 10 Mo ne dépasse ainsi jamais la limite de l'hébergeur (4,5 Mo). Le serveur recoupe de son côté.
   - Le fil affiche déjà ces médias : une photo (type « image ») et un lecteur audio (type « audio »), voir renderMedias dans assets/posts.js.

   API :  PubMedias.monter(element)   construit le bloc dans l'élément
          PubMedias.lire()            → { medias: [...], enCours: bool } à joindre à POST /api/fil
          PubMedias.vider()           après une publication
   =========================================================== */
(function () {
  'use strict';

  var PHOTO_MAX_BRUT = 30 * 1024 * 1024;     /* comme les autres composeurs : le brut peut être lourd, seul le résultat compte */
  var PHOTO_MAX_ENVOI = 4 * 1024 * 1024;
  var racine = null;
  var etat = { photo: null, musique: null, enCours: 0, erreur: '' };

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function mmss(s) { s = Math.round(s); return Math.floor(s / 60) + ' min ' + String(s % 60).padStart(2, '0') + ' s'; }
  function duree(s) { return s >= 60 ? mmss(s) : Math.round(s) + ' s'; }

  function css() {
    if (document.getElementById('pm-css')) return;
    var st = document.createElement('style'); st.id = 'pm-css';
    st.textContent =
      '.pm{margin-top:10px;display:flex;flex-direction:column;gap:10px;}' +
      '.pm-rang{display:flex;gap:8px;flex-wrap:wrap;align-items:center;}' +
      '.pm-bouton{display:inline-flex;align-items:center;min-height:40px;padding:0 14px;border:1px solid var(--border);border-radius:8px;background:var(--card);color:inherit;font:inherit;font-size:13px;font-weight:700;cursor:pointer;}' +
      '.pm-bouton:hover{border-color:var(--orange,#ea580c);}' +
      '.pm-bouton:focus-visible{outline:3px solid #2563EB;outline-offset:2px;}' +
      '.pm-bouton[disabled]{opacity:.55;cursor:not-allowed;}' +
      '.pm-aide{font-size:11.5px;color:var(--muted);margin:0;}' +
      '.pm-carte{display:flex;gap:12px;align-items:center;padding:10px;border:1px solid var(--border);border-radius:10px;background:var(--card);flex-wrap:wrap;}' +
      '.pm-carte img{width:84px;height:84px;object-fit:cover;border-radius:8px;display:block;background:#e5e7eb;}' +
      '.pm-corps{flex:1;min-width:180px;display:flex;flex-direction:column;gap:6px;}' +
      '.pm-titre{font-size:13px;font-weight:700;overflow-wrap:anywhere;}' +
      '.pm-note{font-size:12px;color:var(--muted);}' +
      '.pm-corps audio{width:100%;max-width:360px;height:36px;}' +
      '.pm-retirer{min-height:36px;padding:0 12px;border:1px solid var(--border);border-radius:8px;background:transparent;color:inherit;font:inherit;font-size:12.5px;cursor:pointer;}' +
      '.pm-retirer:hover{border-color:#dc2626;color:#dc2626;}' +
      '.pm-retirer:focus-visible{outline:3px solid #2563EB;outline-offset:2px;}' +
      '.pm-erreur{font-size:12.5px;color:#b91c1c;margin:0;}' +
      '.pm-barre{height:6px;background:#e5e7eb;border-radius:99px;overflow:hidden;width:100%;}' +
      '.pm-barre i{display:block;height:100%;width:40%;background:var(--orange,#ea580c);border-radius:99px;animation:pm-va 1.1s ease-in-out infinite;}' +
      '@keyframes pm-va{0%{margin-left:-40%}100%{margin-left:100%}}' +
      '@media (prefers-reduced-motion:reduce){.pm-barre i{animation:none;width:100%;}}';
    document.head.appendChild(st);
  }

  function dessiner() {
    if (!racine) return;
    var h = '<div class="pm-rang">' +
      '<button type="button" class="pm-bouton" data-pm="photo"' + (etat.enCours ? ' disabled' : '') + '>' + (etat.photo ? 'Changer la photo' : 'Ajouter une photo') + '</button>' +
      '<button type="button" class="pm-bouton" data-pm="musique"' + (etat.enCours ? ' disabled' : '') + '>' + (etat.musique ? 'Changer la musique' : 'Ajouter une musique (MP3)') + '</button>' +
      '</div>' +
      '<p class="pm-aide">La musique est coupée automatiquement à 30 secondes, quelle que soit la longueur du fichier. Utilisez une musique dont vous détenez les droits.</p>';
    if (etat.enCours) h += '<div class="pm-barre" role="status" aria-label="Envoi en cours"><i></i></div>';
    if (etat.photo) {
      h += '<div class="pm-carte"><img src="' + esc(etat.photo.url) + '" alt="Photo de la publication">' +
        '<div class="pm-corps"><div class="pm-titre">' + esc(etat.photo.name) + '</div><div class="pm-note">Photo jointe à la publication</div></div>' +
        '<button type="button" class="pm-retirer" data-pm="retirer-photo">Retirer la photo</button></div>';
    }
    if (etat.musique) {
      var m = etat.musique;
      h += '<div class="pm-carte"><div class="pm-corps"><div class="pm-titre">' + esc(m.name) + '</div>' +
        '<div class="pm-note">' + (m.coupe ? 'Coupée à ' + duree(m.duree) + ' sur ' + mmss(m.dureeOrigine) : 'Durée : ' + duree(m.duree)) + '</div>' +
        '<audio controls preload="metadata" src="' + esc(m.url) + '"></audio></div>' +
        '<button type="button" class="pm-retirer" data-pm="retirer-musique">Retirer la musique</button></div>';
    }
    if (etat.erreur) h += '<p class="pm-erreur" role="alert">' + esc(etat.erreur) + '</p>';
    racine.innerHTML = h;
  }

  function choisir(accept, quandChoisi) {
    var i = document.createElement('input'); i.type = 'file'; i.accept = accept;
    i.onchange = function () { var f = i.files && i.files[0]; if (f) quandChoisi(f); };
    i.click();
  }

  function repondre(r) {
    return r.json().catch(function () { return null; }).then(function (d) {
      if (!d && (r.status === 413 || r.status === 504)) throw new Error('Le fichier n’a pas pu être envoyé (trop lourd). Choisissez-en un plus léger.');
      if (!r.ok || !d || d.error || !d.url) throw new Error((d && d.error) || 'Envoi impossible. Réessayez.');
      return d;
    });
  }

  function ajouterPhoto(f) {
    etat.erreur = '';
    if (!/^image\//.test(f.type)) { etat.erreur = 'Choisissez une image (JPEG, PNG, WebP ou GIF).'; return dessiner(); }
    if (f.size > PHOTO_MAX_BRUT) { etat.erreur = 'Cette photo dépasse 30 Mo. Choisissez-en une plus légère.'; return dessiner(); }
    etat.enCours++; dessiner();
    var reduite = typeof window.reduirePourEnvoi === 'function' ? window.reduirePourEnvoi(f) : Promise.resolve(f);
    reduite.then(function (fic) {
      if (fic.size > PHOTO_MAX_ENVOI) throw new Error('Cette photo est trop lourde pour être envoyée. Choisissez-en une plus légère ou recadrée.');
      var fd = new FormData(); fd.append('file', fic);
      return fetch('/api/upload/post', { method: 'POST', body: fd, credentials: 'same-origin' });
    }).then(repondre).then(function (d) {
      etat.photo = { url: d.url, name: f.name };
    }).catch(function (e) { etat.erreur = e.message || 'Envoi de la photo impossible.'; })
      .then(function () { etat.enCours--; dessiner(); });
  }

  function ajouterMusique(f) {
    etat.erreur = '';
    if (!/\.mp3$/i.test(f.name) && !/^audio\/(mpeg|mp3)$/.test(f.type)) { etat.erreur = 'Choisissez un fichier MP3.'; return dessiner(); }
    if (!window.Mp3Couper) { etat.erreur = 'Le module de découpe n’est pas chargé. Rechargez la page.'; return dessiner(); }
    etat.enCours++; dessiner();
    var coupe;
    f.arrayBuffer().then(function (buf) {
      coupe = window.Mp3Couper.couper(new Uint8Array(buf));            /* ≤ 30 s, quelle que soit la longueur d'origine */
      var fd = new FormData();
      fd.append('musique', new Blob([coupe.octets], { type: 'audio/mpeg' }), f.name.replace(/[^\w.\- ]+/g, '_'));
      return fetch('/api/upload/musique', { method: 'POST', body: fd, credentials: 'same-origin' });
    }).then(repondre).then(function (d) {
      etat.musique = { url: d.url, name: f.name, duree: d.duree, coupe: !!coupe.coupe, dureeOrigine: coupe.dureeOrigine };
    }).catch(function (e) { etat.erreur = e.message || 'Envoi de la musique impossible.'; })
      .then(function () { etat.enCours--; dessiner(); });
  }

  function monter(el) {
    if (!el) return;
    css();
    racine = el; racine.classList.add('pm');
    racine.addEventListener('click', function (ev) {
      var b = ev.target.closest('[data-pm]'); if (!b || b.disabled) return;
      var a = b.getAttribute('data-pm');
      if (a === 'photo') choisir('image/*', ajouterPhoto);
      else if (a === 'musique') choisir('audio/mpeg,.mp3', ajouterMusique);
      else if (a === 'retirer-photo') { etat.photo = null; etat.erreur = ''; dessiner(); }
      else if (a === 'retirer-musique') { etat.musique = null; etat.erreur = ''; dessiner(); }
    });
    dessiner();
  }

  function lire() {
    var medias = [];
    if (etat.photo) medias.push({ type: 'image', url: etat.photo.url, name: etat.photo.name });
    if (etat.musique) medias.push({ type: 'audio', url: etat.musique.url, name: etat.musique.name, duree: etat.musique.duree, musique: true });
    return { medias: medias, enCours: etat.enCours > 0 };
  }

  function vider() { etat = { photo: null, musique: null, enCours: 0, erreur: '' }; dessiner(); }

  window.PubMedias = { monter: monter, lire: lire, vider: vider };
}());
