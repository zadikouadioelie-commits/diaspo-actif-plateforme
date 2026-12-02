/* ═══════════════════════════════════════════════════════
   assets/sondage-partage.js — Partager un sondage (2026-12-02, demande explicite)
   « Ajoute un bouton de partage : WhatsApp, e-mail, copie de lien et QR code » (+ possibilité de commenter, côté page).
   SondagePartage.ouvrir({ url, titre, description }) : fenêtre « Nuit dorée » avec
   · WhatsApp (wa.me) · e-mail (mailto:) · copie du lien · QR code (qrcodejs, chargé à la demande, téléchargeable en image)
   · « Autres applications » = feuille de partage native du téléphone, quand elle existe.
   Générique : marche pour un sondage (…/sondage.html?id=N) comme pour un portefeuille. Aucune dépendance, aucun appel serveur :
   le lien est celui de la page publique du sondage (on peut y répondre sans compte).
   Chargé à la demande (sondages.html, version téléphone) : aucune page n'a besoin de l'inclure d'avance.
   ═══════════════════════════════════════════════════════ */
(function () {
  'use strict';
  if (window.SondagePartage) return;
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const QR_CDN = 'https://cdnjs.cloudflare.com/ajax/libs/qrcodejs/1.0.0/qrcode.min.js';
  let qrLib = null, precedentFocus = null, courant = null;

  const chargerQR = () => qrLib || (qrLib = new Promise((ok, ko) => {
    if (window.QRCode) return ok();
    const s = document.createElement('script'); s.src = QR_CDN; s.onload = ok;
    s.onerror = () => { qrLib = null; ko(new Error('qr')); };
    document.head.appendChild(s);
  }));

  /* ── Textes de partage ── */
  const absolu = u => { try { return new URL(u, location.origin).href; } catch (e) { return String(u || ''); } };
  /* type : « sondage » (par défaut) ou « portefeuille » (un ensemble de sondages) */
  /* « compte_rendu » (2026-12-02) : compte-rendu d'événement (comptes-rendus.html, version téléphone) ; lien = …/compte-rendu.html?evt=N */
  const NOMS = {
    sondage: { le: 'ce sondage', un: 'Sondage', du: 'du sondage', art: 'le sondage', pic: '📊', appel: 'donnez votre avis en quelques minutes', invite: 'donner votre avis sur ce sondage', fichier: 'sondage' },
    portefeuille: { le: 'ce portefeuille de sondages', un: 'Portefeuille de sondages', du: 'du portefeuille', art: 'le portefeuille', pic: '📊', appel: 'donnez votre avis en quelques minutes', invite: 'donner votre avis sur ce portefeuille de sondages', fichier: 'sondage' },
    compte_rendu: { le: 'ce compte-rendu', un: 'Compte-rendu', du: 'du compte-rendu', art: 'le compte-rendu', pic: '📄', appel: 'lisez-le en quelques minutes', invite: 'lire ce compte-rendu', fichier: 'compte-rendu' },
  };
  const nom = type => NOMS[type] || NOMS.sondage;
  const texte = (titre, url, type) => nom(type).pic + ' ' + nom(type).un + ' Diaspo\'Actif :« ' + titre + ' » — ' + nom(type).appel + ' : ' + url;
  const lienWhatsApp = (titre, url, type) => 'https://wa.me/?text=' + encodeURIComponent(texte(titre, url, type));
  const lienMail = (titre, url, type) => 'mailto:?subject=' + encodeURIComponent(nom(type).un + ' Diaspo\'Actif : ' + titre) +
    '&body=' + encodeURIComponent('Bonjour,\n\nJe vous invite à ' + nom(type).invite + ' Diaspo\'Actif :\n« ' + titre + ' »\n\n' + url + '\n\nMerci !');

  /* ── Styles : Nuit dorée (la fenêtre est sombre sur toutes les pages) ── */
  function css() {
    if (document.getElementById('sp-css')) return;
    const s = document.createElement('style'); s.id = 'sp-css';
    s.textContent = `
      #sp-voile{position:fixed;inset:0;z-index:10070;display:flex;align-items:center;justify-content:center;padding:16px;background:rgba(3,6,14,.8);backdrop-filter:blur(7px);font-family:'Manrope','Segoe UI',system-ui,sans-serif}
      #sp-voile .sp-box{width:100%;max-width:440px;max-height:92vh;overflow:auto;border-radius:26px;color:#E8ECF6;border:1px solid rgba(227,192,110,.3);
        background:radial-gradient(ellipse 420px 260px at 100% 0%,rgba(227,192,110,.14),transparent 62%),radial-gradient(ellipse 380px 280px at 0% 100%,rgba(63,123,255,.13),transparent 62%),#0B1226;
        box-shadow:0 50px 110px -34px rgba(0,0,0,.95),0 0 0 1px rgba(227,192,110,.08);scrollbar-width:thin;scrollbar-color:rgba(227,192,110,.4) transparent}
      #sp-voile .sp-tete{display:flex;align-items:flex-start;justify-content:space-between;gap:10px;padding:20px 22px 12px}
      #sp-voile .sp-tete h2{margin:0;font-family:'Bodoni Moda','Didot',Georgia,serif;font-weight:500;font-size:24px;line-height:1.15;color:#fff}
      #sp-voile .sp-sous{margin:4px 0 0;font-size:13px;line-height:1.4;color:#A9B4CC;word-break:break-word}
      #sp-voile .sp-x{flex:none;width:38px;height:38px;border-radius:999px;border:1px solid rgba(255,255,255,.1);background:rgba(255,255,255,.06);color:#AEB8D0;font-size:16px;line-height:1;cursor:pointer}
      #sp-voile .sp-x:hover{background:rgba(255,255,255,.12);color:#fff}
      #sp-voile .sp-corps{padding:4px 22px 22px}
      #sp-voile .sp-grille{display:grid;grid-template-columns:repeat(2,1fr);gap:10px;margin:8px 0 14px}
      #sp-voile .sp-canal{display:flex;align-items:center;gap:10px;min-height:56px;padding:10px 12px;border-radius:16px;border:1px solid rgba(255,255,255,.12);background:rgba(255,255,255,.06);color:#fff;font:inherit;font-size:14px;font-weight:700;text-align:left;text-decoration:none;cursor:pointer;transition:border-color .2s,background .2s}
      #sp-voile .sp-canal:hover{border-color:#E3C06E;background:rgba(227,192,110,.1)}
      #sp-voile .sp-canal[aria-expanded="true"]{border-color:#E3C06E;background:rgba(227,192,110,.14)}
      #sp-voile .sp-canal:focus-visible,#sp-voile .sp-x:focus-visible,#sp-voile .sp-btn:focus-visible,#sp-voile .sp-lien input:focus-visible{outline:3px solid #7FA6E0;outline-offset:2px}
      #sp-voile .sp-ico{flex:none;width:36px;height:36px;border-radius:11px;display:flex;align-items:center;justify-content:center}
      #sp-voile .sp-ico svg{width:20px;height:20px;fill:none;stroke:#fff;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}
      #sp-voile .sp-ico.sp-i-wa{background:#25D366}#sp-voile .sp-ico.sp-i-ml{background:#3F7BFF}#sp-voile .sp-ico.sp-i-cp{background:#B9893A}#sp-voile .sp-ico.sp-i-qr{background:#6D5BD0}#sp-voile .sp-ico.sp-i-ap{background:#475569}
      #sp-voile .sp-lien{display:flex;gap:8px;margin:0 0 12px}
      html body #sp-voile .sp-lien input{flex:1;min-width:0;height:44px;padding:0 12px;border-radius:12px;border:1px solid rgba(255,255,255,.14)!important;background:rgba(255,255,255,.07)!important;color:#E8ECF6!important;-webkit-text-fill-color:#E8ECF6;font:inherit;font-size:13px;box-shadow:none}
      #sp-voile .sp-btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;min-height:44px;padding:0 16px;border-radius:999px;border:1px solid rgba(227,192,110,.4);background:rgba(255,255,255,.06);color:#E3C06E;font:inherit;font-size:13.5px;font-weight:800;cursor:pointer}
      #sp-voile .sp-btn:hover{background:rgba(227,192,110,.14)}
      #sp-voile .sp-btn.or{background:linear-gradient(135deg,#F3DC9B 0%,#E3C06E 38%,#B9893A 100%);border-color:transparent;color:#1a1202}
      #sp-voile .sp-qr{display:none;text-align:center;margin:2px 0 6px}
      #sp-voile .sp-qr.ouvert{display:block}
      #sp-voile .sp-qr-cadre{display:inline-flex;align-items:center;justify-content:center;min-width:216px;min-height:216px;padding:10px;border-radius:16px;background:#fff;color:#334155;font-size:13px}
      #sp-voile .sp-qr-cadre img,#sp-voile .sp-qr-cadre canvas{display:block;width:196px;height:196px}
      #sp-voile .sp-note{margin:8px 0 10px;font-size:12.5px;line-height:1.45;color:#A9B4CC}
      #sp-voile .sp-msg{min-height:22px;margin:6px 0 0;font-size:13px;font-weight:700;color:#7ee2a8}
      #sp-voile .sp-msg.err{color:#ffb4a8}
      @media (max-width:380px){#sp-voile .sp-grille{grid-template-columns:1fr}}
      @media (prefers-reduced-motion:no-preference){#sp-voile .sp-box{animation:sp-in .18s ease-out}@keyframes sp-in{from{transform:translateY(12px);opacity:0}to{opacity:1}}}`;
    document.head.appendChild(s);
  }

  /* ── Icônes (traits, une seule famille) ── */
  const IC = {
    wa: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3.5 20.5l1.3-4.2A8.5 8.5 0 1 1 8 19.3z"/><path d="M9 8.6c.2 2.6 3.2 5.6 5.8 5.8l1.3-1.3-2-1-.9.8c-.9-.4-1.8-1.3-2.2-2.2l.8-.9-1-2z"/></svg>',
    ml: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2.5"/><path d="M3.5 7l8.5 6 8.5-6"/></svg>',
    cp: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10 14a4.2 4.2 0 0 0 6 0l3-3a4.2 4.2 0 0 0-6-6l-1 1"/><path d="M14 10a4.2 4.2 0 0 0-6 0l-3 3a4.2 4.2 0 0 0 6 6l1-1"/></svg>',
    qr: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="4" width="6" height="6" rx="1"/><rect x="14" y="4" width="6" height="6" rx="1"/><rect x="4" y="14" width="6" height="6" rx="1"/><path d="M14 14h2v2h-2zM18 14h2v2M14 18h2v2M18 18h2v2"/></svg>',
    ap: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="6" cy="12" r="2.5"/><circle cx="18" cy="6" r="2.5"/><circle cx="18" cy="18" r="2.5"/><path d="M8.2 10.8l7.6-3.6M8.2 13.2l7.6 3.6"/></svg>',
  };

  function fermer() {
    const v = document.getElementById('sp-voile'); if (v) v.remove();
    document.removeEventListener('keydown', surTouche, true);
    document.body.style.overflow = document.body.dataset.spOverflow || '';
    courant = null;
    if (precedentFocus && precedentFocus.focus) { try { precedentFocus.focus(); } catch (e) { /* élément disparu */ } }
  }
  function surTouche(e) {
    if (e.key === 'Escape') { e.stopPropagation(); fermer(); return; }
    if (e.key !== 'Tab') return;
    const f = [...document.querySelectorAll('#sp-voile button, #sp-voile a[href], #sp-voile input')].filter(x => !x.disabled && x.offsetParent !== null);
    if (!f.length) return;
    const premier = f[0], dernier = f[f.length - 1];
    if (e.shiftKey && document.activeElement === premier) { e.preventDefault(); dernier.focus(); }
    else if (!e.shiftKey && document.activeElement === dernier) { e.preventDefault(); premier.focus(); }
  }

  function message(txt, erreur) {
    const m = document.getElementById('sp-msg'); if (!m) return;
    m.className = 'sp-msg' + (erreur ? ' err' : ''); m.textContent = txt;
  }

  async function copier(url) {
    try { await navigator.clipboard.writeText(url); message('Lien copié : collez-le où vous voulez.'); return; } catch (e) { /* repli ci-dessous */ }
    const champ = document.getElementById('sp-lien');
    try { champ.focus(); champ.select(); champ.setSelectionRange(0, 9999); if (document.execCommand('copy')) { message('Lien copié : collez-le où vous voulez.'); return; } } catch (e) { /* pas de copie auto */ }
    message('Copie automatique impossible : sélectionnez le lien ci-dessus et copiez-le.', true);
  }

  async function basculerQR(url, titre, bouton) {
    const zone = document.getElementById('sp-qr');
    const ouvrir = !zone.classList.contains('ouvert');
    zone.classList.toggle('ouvert', ouvrir); bouton.setAttribute('aria-expanded', String(ouvrir));
    if (!ouvrir || zone.dataset.pret === '1') return;
    const cadre = document.getElementById('sp-qr-cadre'); cadre.textContent = 'Création du QR code…';
    try {
      await chargerQR();
      cadre.textContent = '';
      new window.QRCode(cadre, { text: url, width: 196, height: 196, colorDark: '#0B1226', colorLight: '#ffffff', correctLevel: window.QRCode.CorrectLevel.M });
      zone.dataset.pret = '1';
      cadre.setAttribute('role', 'img'); cadre.setAttribute('aria-label', 'QR code : ' + titre);
    } catch (e) {
      cadre.textContent = 'QR code indisponible pour le moment (connexion ?). Utilisez le lien.';
    }
  }

  function telechargerQR(titre, type) {
    const cadre = document.getElementById('sp-qr-cadre');
    const cv = cadre && cadre.querySelector('canvas'), im = cadre && cadre.querySelector('img');
    const src = cv ? cv.toDataURL('image/png') : (im && im.src);
    if (!src) { message('Le QR code n\'est pas encore prêt.', true); return; }
    const a = document.createElement('a'); a.href = src;
    a.download = 'QR-' + nom(type).fichier + '-' + (String(titre).normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'diaspoactif') + '.png';
    document.body.appendChild(a); a.click(); a.remove();
    message('Image du QR code téléchargée.');
  }

  function ouvrir(opts) {
    opts = opts || {};
    const type = opts.type === 'portefeuille' || opts.type === 'compte_rendu' ? opts.type : 'sondage';
    const url = absolu(opts.url), titre = String(opts.titre || nom(type).un + ' Diaspo\'Actif');
    css(); fermer();
    courant = { url, titre };
    precedentFocus = document.activeElement;
    document.body.dataset.spOverflow = document.body.style.overflow || '';
    document.body.style.overflow = 'hidden';
    const natif = typeof navigator.share === 'function';
    const voile = document.createElement('div');
    voile.id = 'sp-voile';
    voile.innerHTML = `<div class="sp-box" role="dialog" aria-modal="true" aria-labelledby="sp-titre">
      <div class="sp-tete"><div><h2 id="sp-titre">Partager ${esc(nom(type).le)}</h2><p class="sp-sous">${esc(titre)}</p></div><button type="button" class="sp-x" id="sp-x" aria-label="Fermer">✕</button></div>
      <div class="sp-corps">
        <div class="sp-grille">
          <a class="sp-canal" id="sp-wa" href="${esc(lienWhatsApp(titre, url, type))}" target="_blank" rel="noopener"><span class="sp-ico sp-i-wa">${IC.wa}</span>WhatsApp</a>
          <a class="sp-canal" id="sp-mail" href="${esc(lienMail(titre, url, type))}"><span class="sp-ico sp-i-ml">${IC.ml}</span>E-mail</a>
          <button type="button" class="sp-canal" id="sp-copier"><span class="sp-ico sp-i-cp">${IC.cp}</span>Copier le lien</button>
          <button type="button" class="sp-canal" id="sp-qr-btn" aria-expanded="false" aria-controls="sp-qr"><span class="sp-ico sp-i-qr">${IC.qr}</span>QR code</button>
          ${natif ? `<button type="button" class="sp-canal" id="sp-natif" style="grid-column:1/-1"><span class="sp-ico sp-i-ap">${IC.ap}</span>Autres applications…</button>` : ''}
        </div>
        <div class="sp-qr" id="sp-qr">
          <div class="sp-qr-cadre" id="sp-qr-cadre"></div>
          <p class="sp-note">Faites scanner ce code avec l'appareil photo d'un téléphone : ${esc(nom(type).art)} s'ouvre directement. Utile sur une affiche, un écran ou un flyer.</p>
          <button type="button" class="sp-btn or" id="sp-qr-dl">⬇ Télécharger l'image</button>
        </div>
        <label class="sp-note" for="sp-lien" style="display:block;margin:4px 0 6px">Lien ${esc(nom(type).du)}</label>
        <div class="sp-lien"><input type="text" id="sp-lien" readonly value="${esc(url)}"><button type="button" class="sp-btn" id="sp-copier2">Copier</button></div>
        <div class="sp-msg" id="sp-msg" role="status" aria-live="polite"></div>
      </div></div>`;
    document.body.appendChild(voile);
    voile.addEventListener('mousedown', e => { if (e.target === voile) fermer(); });
    document.getElementById('sp-x').onclick = fermer;
    document.getElementById('sp-copier').onclick = () => copier(url);
    document.getElementById('sp-copier2').onclick = () => copier(url);
    document.getElementById('sp-lien').onclick = e => e.target.select();
    document.getElementById('sp-qr-btn').onclick = e => basculerQR(url, titre, e.currentTarget);
    document.getElementById('sp-qr-dl').onclick = () => telechargerQR(titre, type);
    const n = document.getElementById('sp-natif');
    if (n) n.onclick = () => { navigator.share({ title: titre, text: texte(titre, '', type), url }).catch(() => { /* fermé par l'utilisateur */ }); };
    document.addEventListener('keydown', surTouche, true);
    document.getElementById('sp-wa').focus();
  }

  window.SondagePartage = { ouvrir, fermer, lienWhatsApp, lienMail, texte };
})();
