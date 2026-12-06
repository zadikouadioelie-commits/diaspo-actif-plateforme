/* ===========================================================
   assets/guide-champ.js — « Notez ici » : anime l'endroit exact où la personne doit renseigner une information (2026-12-06)
   Demande explicite : depuis la fenêtre « Profil incomplet » (blocage d'une affiliation), chaque point cliqué ouvre la bonne page
   ET montre, par une animation, où écrire.

   GuideChamp.montrer(cible, libelle[, options])
     cible    : élément, ou sélecteur CSS (on attend jusqu'à 6 s qu'il apparaisse : fenêtre qui s'ouvre, section qui se dessine…).
                Si l'élément est masqué (ex. zone de texte remplacée par un éditeur riche), on guide son premier parent visible.
     libelle  : ce qui est à renseigner (« Notre histoire », « l'adresse »…).
     options  : { intro: 'Notez ici', duree: 30000 }
   GuideChamp.arreter()
   Un seul guide à la fois. Il s'arrête dès qu'on clique ou écrit dans la zone, avec Échap, avec la croix, au bout de 30 s,
   ou quand la zone disparaît (fenêtre fermée). Sans animation si la personne a demandé de réduire les mouvements.
   =========================================================== */
(function () {
  if (window.GuideChamp) return;

  var CSS = [
    '.gc-halo{outline:3px solid #E3C06E!important;outline-offset:4px;border-radius:10px;animation:gc-pulse 1.5s ease-in-out infinite;}',
    '@keyframes gc-pulse{0%{box-shadow:0 0 0 0 rgba(227,192,110,.75)}70%{box-shadow:0 0 0 18px rgba(227,192,110,0)}100%{box-shadow:0 0 0 0 rgba(227,192,110,0)}}',
    '.gc-bulle{position:fixed;z-index:2147483000;display:flex;align-items:center;gap:8px;max-width:min(310px,88vw);box-sizing:border-box;padding:9px 8px 9px 14px;',
    'background:#0B1226;color:#fff;border:1.5px solid #E3C06E;border-radius:12px;box-shadow:0 14px 34px rgba(0,0,0,.45);',
    'font:600 13px/1.35 system-ui,-apple-system,"Segoe UI",sans-serif;animation:gc-rebond 1.1s ease-in-out infinite;}',
    '.gc-bulle b{color:#E3C06E;font-weight:800;}',
    '.gc-bulle button{flex:none;width:24px;height:24px;border:0;border-radius:50%;background:rgba(255,255,255,.12);color:#fff;font-size:15px;line-height:1;cursor:pointer;}',
    '.gc-bulle button:hover{background:rgba(255,255,255,.25);}',
    '.gc-bulle::after{content:"";position:absolute;left:var(--gc-fleche,28px);width:12px;height:12px;background:#0B1226;transform:rotate(45deg);}',
    '.gc-bulle.gc-dessus::after{bottom:-7px;border-right:1.5px solid #E3C06E;border-bottom:1.5px solid #E3C06E;}',
    '.gc-bulle.gc-dessous::after{top:-7px;border-left:1.5px solid #E3C06E;border-top:1.5px solid #E3C06E;}',
    '@keyframes gc-rebond{0%,100%{margin-top:0}50%{margin-top:-6px}}',
    '@media (prefers-reduced-motion:reduce){.gc-halo,.gc-bulle{animation:none!important;}}'
  ].join('');

  var courant = null;

  function injecterStyle() {
    if (document.getElementById('gc-style')) return;
    var s = document.createElement('style');
    s.id = 'gc-style';
    s.textContent = CSS;
    document.head.appendChild(s);
  }

  function visible(el) { return !!(el && el.getClientRects().length); }

  function premierVisible(el) {
    var e = el;
    while (e && e !== document.body && !visible(e)) e = e.parentElement;
    return e && visible(e) ? e : null;
  }

  function attendre(cible, ms) {
    return new Promise(function (resolve) {
      var debut = Date.now();
      (function essai() {
        var el = typeof cible === 'string' ? document.querySelector(cible) : cible;
        var ok = el && premierVisible(el);
        if (ok) return resolve(ok);
        if (Date.now() - debut > ms) return resolve(null);
        setTimeout(essai, 150);
      })();
    });
  }

  function arreter() {
    if (!courant) return;
    var c = courant;
    courant = null;
    if (!c.el) return;   /* jeton d'attente : le guide n'était pas encore affiché */
    clearInterval(c.minuteur); clearTimeout(c.fin);
    window.removeEventListener('scroll', c.place, true);
    window.removeEventListener('resize', c.place);
    document.removeEventListener('keydown', c.touche, true);
    ['pointerdown', 'focusin', 'input'].forEach(function (t) { c.el.removeEventListener(t, c.arret, true); });
    c.el.classList.remove('gc-halo');
    if (c.bulle.parentNode) c.bulle.parentNode.removeChild(c.bulle);
  }

  function montrer(cible, libelle, options) {
    options = options || {};
    arreter();
    injecterStyle();
    var jeton = {};
    courant = jeton;
    return attendre(cible, 6000).then(function (el) {
      if (courant !== jeton || !el) { if (courant === jeton) courant = null; return null; }

      var bulle = document.createElement('div');
      bulle.className = 'gc-bulle';
      bulle.setAttribute('role', 'status');
      bulle.setAttribute('aria-live', 'polite');
      var txt = document.createElement('span');
      txt.appendChild(document.createTextNode('👉 '));
      var b = document.createElement('b');
      b.textContent = options.intro || 'Notez ici';
      txt.appendChild(b);
      if (libelle) txt.appendChild(document.createTextNode(' : ' + libelle));
      var croix = document.createElement('button');
      croix.type = 'button'; croix.setAttribute('aria-label', 'Fermer le guide'); croix.textContent = '×';
      bulle.appendChild(txt); bulle.appendChild(croix);
      document.body.appendChild(bulle);

      el.classList.add('gc-halo');
      try { el.scrollIntoView({ behavior: 'smooth', block: 'center' }); } catch (e) { el.scrollIntoView(); }

      function place() {
        if (courant !== c) return;
        if (!document.body.contains(el)) return arreter();
        var r = el.getBoundingClientRect();
        var h = bulle.offsetHeight || 40, l = bulle.offsetWidth || 220;
        var dessus = r.top > h + 24;
        bulle.classList.toggle('gc-dessus', dessus);
        bulle.classList.toggle('gc-dessous', !dessus);
        var top = dessus ? r.top - h - 14 : Math.min(r.bottom + 14, window.innerHeight - h - 8);
        var left = Math.max(8, Math.min(r.left + 8, window.innerWidth - l - 8));
        bulle.style.top = Math.max(8, top) + 'px';
        bulle.style.left = left + 'px';
        bulle.style.setProperty('--gc-fleche', Math.max(14, Math.min(r.left + 24 - left, l - 30)) + 'px');
      }

      var c = {
        el: el, bulle: bulle, place: place,
        arret: function () { arreter(); },
        touche: function (ev) { if (ev.key === 'Escape') arreter(); }
      };
      courant = c;
      c.minuteur = setInterval(place, 300);          /* la zone peut bouger (défilement doux, fenêtre qui s'ouvre) */
      c.fin = setTimeout(arreter, options.duree || 30000);
      window.addEventListener('scroll', place, true);
      window.addEventListener('resize', place);
      document.addEventListener('keydown', c.touche, true);
      ['pointerdown', 'focusin', 'input'].forEach(function (t) { el.addEventListener(t, c.arret, true); });
      croix.addEventListener('click', arreter);
      place();
      return el;
    });
  }

  window.GuideChamp = { montrer: montrer, arreter: arreter };
})();
