/* ═══════════════════════════════════════════════════════
   assets/telecharger-app.js — « Télécharger Diaspo'Actif » (2026-10-13, demande explicite)
   « Dans le menu des modules, un bouton télécharger Diaspo'Actif qui permet d'avoir un raccourci sur l'écran du téléphone ou de l'ordinateur. »

   Le raccourci est l'installation de l'application web (PWA : manifest.json / manifest-m.json) :
   · navigateur qui propose l'installation (Chrome, Edge, Android) → un clic, la fenêtre native du navigateur s'ouvre ;
   · sinon → un guide adapté à l'appareil (iPhone/iPad Safari, Android, Chrome/Edge/Safari/Firefox sur ordinateur) ;
   · ordinateur → en plus, un petit fichier raccourci à télécharger (Windows .url, Mac .webloc, Linux .desktop) qui ouvre Diaspo'Actif d'un double-clic.
   Chargé à la demande par les boutons (assets/app.js pour le menu du site, assets/m.js pour la version téléphone) : aucune page n'a besoin de l'inclure.
   L'événement « beforeinstallprompt » arrive très tôt : il est capturé par app.js (_pwaDeferredPrompt) ou m.js (window.__daInvite) et repris ici.
   ═══════════════════════════════════════════════════════ */
(function () {
  'use strict';
  if (window.DAInstall) return;
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  let invite = window.__daInvite || null;
  try { if (!invite && typeof _pwaDeferredPrompt !== 'undefined' && _pwaDeferredPrompt) invite = _pwaDeferredPrompt; } catch (e) { /* variable absente */ }
  window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); invite = e; window.__daInvite = e; });
  window.addEventListener('appinstalled', () => { invite = null; window.__daInvite = null; });
  let precedentFocus = null;

  const estInstallee = () => { try { return matchMedia('(display-mode: standalone)').matches || navigator.standalone === true; } catch (e) { return false; } };

  function plateforme() {
    const ua = navigator.userAgent || '';
    const ios = /iPad|iPhone|iPod/.test(ua) || (/Macintosh/.test(ua) && (navigator.maxTouchPoints || 0) > 1);
    const android = /Android/i.test(ua);
    const edge = /Edg\//.test(ua), firefox = /Firefox|FxiOS/.test(ua), samsung = /SamsungBrowser/.test(ua);
    const chrome = /Chrome|CriOS/.test(ua) && !edge && !samsung;
    const safari = /Safari/.test(ua) && !/Chrome|CriOS|Edg|FxiOS|OPR|Firefox|SamsungBrowser/.test(ua);
    const os = ios ? 'ios' : android ? 'android' : /Windows/.test(ua) ? 'windows' : /Macintosh/.test(ua) ? 'mac' : /Linux|X11|CrOS/.test(ua) ? 'linux' : 'autre';
    const nav = firefox ? 'firefox' : edge ? 'edge' : samsung ? 'samsung' : chrome ? 'chrome' : safari ? 'safari' : 'autre';
    return { os, nav, mobile: ios || android };
  }

  /* ─── Petites illustrations iPhone (2026-12-02) : « montrer où toucher » ───
     Dessins SVG intégrés (aucune image à charger, nets sur tous les écrans) : un iPhone simplifié, la zone à toucher
     entourée d'un rond doré qui pulse. Les textes des étapes disent la même chose : l'illustration ne remplace rien,
     elle aide à retrouver le bon bouton (role="img" + description pour les lecteurs d'écran). */
  const DORE = '#F59E0B', MARINE = '#102A43';
  /* Adresse du site écrite dans les dessins : raccourcie si elle est longue (elle ne doit jamais déborder du cadre). */
  const hote = () => { const h = location.host || 'diaspoactif'; return esc(h.length > 22 ? h.slice(0, 21) + '…' : h); };
  /* Icône « Partager » d'iOS : un carré ouvert en haut, une flèche qui en sort. (cx, cy) = centre, t = taille (1 = 22 px). */
  const iconePartager = (cx, cy, couleur, t) => `<g transform="translate(${cx} ${cy}) scale(${t || 1})" fill="none" stroke="${couleur}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M-6.5 -1.5H-8.5V9.5Q-8.5 11 -7 11H7Q8.5 11 8.5 9.5V-1.5H6.5"/><path d="M0 6V-10.5M-4.6 -6 0 -10.5 4.6 -6"/></g>`;
  /* Rond doré qui pulse autour de l'élément à toucher (statique si l'utilisateur limite les animations). */
  const cible = (cx, cy, r) => `<circle class="dai-pouls" cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="${DORE}" stroke-width="3"/><circle cx="${cx}" cy="${cy}" r="${r}" fill="${DORE}" fill-opacity=".24" stroke="${DORE}" stroke-width="3"/>`;
  /* Flèche dorée cernée de blanc : lisible sur n'importe quel fond. */
  const fleche = (x, y1, y2) => `<path d="M${x} ${y1}V${y2 - 6}M${x - 7} ${y2 - 13}L${x} ${y2 - 5}L${x + 7} ${y2 - 13}" fill="none" stroke="#fff" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/><path d="M${x} ${y1}V${y2 - 6}M${x - 7} ${y2 - 13}L${x} ${y2 - 5}L${x + 7} ${y2 - 13}" fill="none" stroke="${DORE}" stroke-width="3.6" stroke-linecap="round" stroke-linejoin="round"/>`;
  const bulle = (x, y, w, texte) => `<rect x="${x}" y="${y}" width="${w}" height="22" rx="11" fill="${DORE}"/><text x="${x + w / 2}" y="${y + 15}" text-anchor="middle" font-size="12" font-weight="800" fill="#1A2332">${texte}</text>`;
  /* Cadre d'iPhone : on ne montre que la partie utile (le haut du cadre est coupé). */
  const iphone = (id, contenu, h) => `<svg viewBox="0 0 300 ${h}" role="img" aria-label="" xmlns="http://www.w3.org/2000/svg" font-family="-apple-system,'SF Pro Text','Segoe UI',Roboto,Arial,sans-serif">
      <defs><clipPath id="dai-e-${id}"><rect x="22" y="-30" width="256" height="${h - 6 + 30}" rx="28"/></clipPath></defs>
      <rect x="14" y="-38" width="272" height="${h + 24}" rx="34" fill="#111827"/>
      <g clip-path="url(#dai-e-${id})">${contenu}</g></svg>`;
  const barreAccueil = y => `<rect x="110" y="${y}" width="80" height="4" rx="2" fill="#111827" fill-opacity=".85"/>`;
  const entetePage = `<rect x="22" y="-30" width="256" height="58" fill="${MARINE}"/><image href="/assets/logo.png" x="34" y="4" width="20" height="20" preserveAspectRatio="xMidYMid meet"/><rect x="62" y="10" width="74" height="6" rx="3" fill="#fff" fill-opacity=".8"/><rect x="62" y="19" width="46" height="4" rx="2" fill="#fff" fill-opacity=".4"/>`;
  const adresse = () => `<rect x="40" y="114" width="220" height="28" rx="14" fill="#e5e7eb"/><text x="54" y="132.5" font-size="10" font-weight="700" fill="#64748b">AA</text><text x="150" y="132.5" text-anchor="middle" font-size="12" fill="#334155">${hote()}</text>`;

  const ILLUS = {
    /* 1 — Safari : le bouton Partager, au milieu de la barre du bas */
    partager: () => ({ alt: 'Dessin de la barre du bas de Safari sur iPhone : le bouton Partager, au centre, est entouré d\'un rond doré.', svg: iphone('p', `
      <rect x="22" y="-30" width="256" height="240" fill="#fff"/>${entetePage}
      <rect x="34" y="40" width="232" height="20" rx="7" fill="#eef2f7"/><rect x="34" y="66" width="160" height="9" rx="4.5" fill="#e2e8f0"/>
      <rect x="22" y="104" width="256" height="100" fill="#f3f4f6"/>${adresse()}
      <g fill="none" stroke="#475569" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M52 163 44 172 52 181"/><path d="M95 163 103 172 95 181" stroke="#cbd5e1"/><path d="M193 164.5H208Q210 164.5 210 166.5V181.5H196Q193 181.5 193 179ZM201.5 167V181"/><rect x="241" y="167" width="14" height="12" rx="2.5"/><path d="M245 163H259Q261 163 261 165V175" /></g>
      ${barreAccueil(192)}${cible(150, 172, 21)}${iconePartager(150, 172, '#1A2332', 1)}
      ${fleche(150, 104, 148)}${bulle(96, 76, 108, 'Touchez ici')}`, 214) }),

    /* 1 bis — autre navigateur d'iPhone : Partager est près de la barre d'adresse (en haut à droite) */
    partagerHaut: () => ({ alt: 'Dessin d\'un navigateur sur iPhone : le bouton Partager, en haut à droite près de l\'adresse, est entouré d\'un rond doré.', svg: iphone('h', `
      <rect x="22" y="-30" width="256" height="240" fill="#fff"/>
      <rect x="22" y="-30" width="256" height="70" fill="#f3f4f6"/>
      <rect x="34" y="6" width="190" height="26" rx="13" fill="#e5e7eb"/><text x="129" y="23.5" text-anchor="middle" font-size="12" fill="#334155">${hote()}</text>
      ${cible(250, 19, 19)}${iconePartager(250, 19, '#1A2332', .95)}
      <rect x="34" y="58" width="232" height="20" rx="7" fill="#eef2f7"/><rect x="34" y="86" width="160" height="9" rx="4.5" fill="#e2e8f0"/><rect x="34" y="102" width="190" height="9" rx="4.5" fill="#e2e8f0"/>
      ${bulle(104, 124, 108, 'Touchez ici')}<path d="M196 124 C 222 124 240 90 248 50" fill="none" stroke="#fff" stroke-width="7" stroke-linecap="round"/><path d="M196 124 C 222 124 240 90 248 50" fill="none" stroke="${DORE}" stroke-width="3.6" stroke-linecap="round"/><path d="M240 58 248 46 254 60" fill="none" stroke="${DORE}" stroke-width="3.6" stroke-linecap="round" stroke-linejoin="round"/>
      ${barreAccueil(192)}`, 214) }),

    /* 2 — Le menu qui s'ouvre : la ligne « Sur l'écran d'accueil » */
    accueil: () => ({ alt: 'Dessin du menu Partager de l\'iPhone : la ligne « Sur l\'écran d\'accueil » est entourée d\'un rond doré.', svg: iphone('a', `
      <rect x="22" y="-30" width="256" height="240" fill="#e2e8f0"/>${entetePage}<rect x="22" y="-30" width="256" height="64" fill="#0f172a" fill-opacity=".5"/>
      <rect x="22" y="34" width="256" height="170" rx="18" fill="#f3f4f6"/>
      <image href="/assets/logo.png" x="34" y="44" width="30" height="30" preserveAspectRatio="xMidYMid meet"/><text x="74" y="56" font-size="12" font-weight="700" fill="#111827">Diaspo'Actif</text><text x="74" y="69" font-size="10" fill="#64748b">${hote()}</text>
      <circle cx="254" cy="58" r="10" fill="#d1d5db"/><path d="M250 54 258 62M258 54 250 62" stroke="#475569" stroke-width="2" stroke-linecap="round"/>
      <rect x="34" y="86" width="232" height="120" rx="12" fill="#fff"/>
      <text x="48" y="105" font-size="12" fill="#111827">Copier</text><rect x="48" y="113" width="218" height="1" fill="#e5e7eb"/>
      <text x="48" y="131" font-size="12" fill="#111827">Ajouter aux favoris</text><rect x="48" y="139" width="218" height="1" fill="#e5e7eb"/>
      <rect x="34" y="140" width="232" height="28" fill="${DORE}" fill-opacity=".22"/>
      <text x="48" y="158" font-size="12.5" font-weight="800" fill="#111827">Sur l'écran d'accueil</text>
      <g transform="translate(246 154)" fill="none" stroke="#111827" stroke-width="1.9" stroke-linecap="round"><rect x="-8" y="-8" width="16" height="16" rx="4"/><path d="M0 -4V4M-4 0H4"/></g>
      <rect x="48" y="168" width="218" height="1" fill="#e5e7eb"/><text x="48" y="186" font-size="12" fill="#111827">Rechercher dans la page</text>
      <rect x="34" y="140" width="232" height="28" rx="6" fill="none" stroke="${DORE}" stroke-width="3"/><rect class="dai-pouls dai-pouls-ligne" x="34" y="140" width="232" height="28" rx="6" fill="none" stroke="${DORE}" stroke-width="3"/>
      ${bulle(166, 113, 96, 'Touchez ici')}<path d="M206 135 214 141 222 135Z" fill="${DORE}"/>`, 214) }),

    /* 3 — La fenêtre « Ajouter » : le bouton en haut à droite */
    ajouter: () => ({ alt: 'Dessin de la fenêtre qui confirme l\'ajout : le bouton « Ajouter », en haut à droite, est entouré d\'un rond doré.', svg: iphone('j', `
      <rect x="22" y="-30" width="256" height="240" fill="#f2f2f7"/>
      <text x="38" y="22" font-size="12" fill="#0A84FF">Annuler</text><text x="136" y="22" text-anchor="middle" font-size="10" font-weight="700" fill="#111827">Sur l'écran d'accueil</text>
      <rect class="dai-pouls dai-pouls-bouton" x="206" y="4" width="64" height="28" rx="14" fill="none" stroke="${DORE}" stroke-width="3"/><rect x="206" y="4" width="64" height="28" rx="14" fill="${DORE}" fill-opacity=".24" stroke="${DORE}" stroke-width="3"/><text x="238" y="23" text-anchor="middle" font-size="12.5" font-weight="800" fill="#0A84FF">Ajouter</text>
      <rect x="34" y="48" width="232" height="70" rx="12" fill="#fff"/>
      <image href="/assets/logo.png" x="46" y="60" width="44" height="44" preserveAspectRatio="xMidYMid meet"/>
      <text x="102" y="78" font-size="13" font-weight="700" fill="#111827">Diaspo'Actif</text><rect x="102" y="85" width="150" height="1" fill="#e5e7eb"/><text x="102" y="101" font-size="10" fill="#64748b">${hote()}</text>
      <rect x="34" y="128" width="232" height="36" rx="12" fill="#fff"/><text x="48" y="150" font-size="12" fill="#111827">Ouvrir comme app web</text>
      <rect x="216" y="136" width="38" height="22" rx="11" fill="#34C759"/><circle cx="243" cy="147" r="9" fill="#fff"/>
      <text x="150" y="184" text-anchor="middle" font-size="10" fill="#64748b">Une icône va apparaître sur votre écran</text>`, 214) }),

    /* 4 — Le résultat : l'icône sur l'écran d'accueil */
    resultat: () => ({ alt: 'Dessin de l\'écran d\'accueil de l\'iPhone : l\'icône Diaspo\'Actif est apparue parmi les applications.', svg: iphone('r', `
      <defs><linearGradient id="dai-fond" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#1e3a5f"/><stop offset="1" stop-color="#0b1220"/></linearGradient></defs>
      <rect x="22" y="-30" width="256" height="240" fill="url(#dai-fond)"/>
      ${[0, 1, 2, 3].map(i => `<rect x="${40 + i * 58}" y="8" width="42" height="42" rx="10" fill="#fff" fill-opacity="${[.28, .2, .24, .18][i]}"/>`).join('')}
      ${[0, 1, 3].map(i => `<rect x="${40 + i * 58}" y="70" width="42" height="42" rx="10" fill="#fff" fill-opacity="${[.2, .26, .22][[0, 1, 3].indexOf(i)]}"/>`).join('')}
      <rect x="156" y="70" width="42" height="42" rx="10" fill="#fff"/><image href="/assets/logo.png" x="156" y="70" width="42" height="42" preserveAspectRatio="xMidYMid meet"/>
      <rect class="dai-pouls" x="152" y="66" width="50" height="50" rx="13" fill="none" stroke="${DORE}" stroke-width="3"/><rect x="152" y="66" width="50" height="50" rx="13" fill="none" stroke="${DORE}" stroke-width="3"/>
      <text x="177" y="128" text-anchor="middle" font-size="10" font-weight="700" fill="#fff">Diaspo'Actif</text>
      <circle cx="200" cy="68" r="9" fill="#16a34a" stroke="#fff" stroke-width="2"/><path d="M196 68l3 3 5-6" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>
      <rect x="34" y="154" width="232" height="44" rx="16" fill="#fff" fill-opacity=".18"/>
      ${[0, 1, 2, 3].map(i => `<rect x="${48 + i * 56}" y="160" width="32" height="32" rx="8" fill="#fff" fill-opacity=".3"/>`).join('')}`, 214) }),
  };
  const illustration = nom => {
    const f = ILLUS[nom]; if (!f) return '';
    const d = f();
    return `<figure class="dai-fig">${d.svg.replace('aria-label=""', 'aria-label="' + esc(d.alt) + '"')}</figure>`;
  };

  /* Étapes d'installation selon l'appareil — texte simple, l'utilisateur n'a rien à deviner. */
  function guide(p) {
    if (p.os === 'ios') {
      return {
        titre: 'Sur votre iPhone ou iPad',
        etapes: p.nav === 'safari'
          ? ['Touchez le bouton <b>Partager</b> : le carré avec une flèche vers le haut, au milieu de la barre du bas. <span class="dai-astuce">Vous ne le voyez pas ? Touchez d\'abord les trois petits points <b>•••</b>, puis <b>Partager</b>.</span>', 'Dans le menu qui s\'ouvre, faites défiler vers le haut puis touchez <b>« Sur l\'écran d\'accueil »</b>.', 'Touchez <b>« Ajouter »</b>, en haut à droite.', 'C\'est fait : l\'icône <b>Diaspo\'Actif</b> est sur votre écran d\'accueil. Touchez-la pour ouvrir l\'application.']
          : ['Touchez le bouton <b>Partager</b> de votre navigateur (le carré avec une flèche, près de la barre d\'adresse ou dans le menu <b>•••</b>).', 'Dans le menu, touchez <b>« Sur l\'écran d\'accueil »</b>.', 'Touchez <b>« Ajouter »</b>, en haut à droite.', 'L\'icône <b>Diaspo\'Actif</b> apparaît sur votre écran d\'accueil. <span class="dai-astuce">Si l\'option « Sur l\'écran d\'accueil » n\'apparaît pas, ouvrez cette page dans <b>Safari</b> et recommencez.</span>'],
        images: p.nav === 'safari' ? ['partager', 'accueil', 'ajouter', 'resultat'] : ['partagerHaut', 'accueil', 'ajouter', 'resultat'],
      };
    }
    if (p.os === 'android') {
      return {
        titre: 'Sur votre téléphone Android',
        etapes: p.nav === 'firefox'
          ? ['Touchez le menu <b>⋮</b> de Firefox.', 'Touchez <b>« Installer »</b> (ou « Ajouter à l\'écran d\'accueil »).', 'Confirmez : l\'icône Diaspo\'Actif apparaît sur votre écran.']
          : ['Touchez le menu <b>⋮</b> de votre navigateur (en haut à droite).', 'Touchez <b>« Installer l\'application »</b> (ou « Ajouter à l\'écran d\'accueil »).', 'Confirmez : l\'icône Diaspo\'Actif apparaît sur votre écran.'],
      };
    }
    if (p.nav === 'chrome' || p.nav === 'edge') {
      return { titre: 'Sur votre ordinateur', etapes: ['Cliquez sur l\'icône <b>d\'installation</b> (un écran avec une flèche) à droite de la barre d\'adresse.', 'Ou ouvrez le menu <b>⋮</b> → <b>« ' + (p.nav === 'edge' ? 'Applications → Installer ce site comme application' : 'Enregistrer et partager → Installer Diaspo\'Actif') + ' »</b>.', 'Confirmez : Diaspo\'Actif s\'ouvre dans sa propre fenêtre et reçoit une icône sur votre bureau ou dans votre menu.'] };
    }
    if (p.nav === 'safari') {
      return { titre: 'Sur votre Mac', etapes: ['Dans la barre de menus de Safari, ouvrez <b>Fichier</b>.', 'Choisissez <b>« Ajouter au Dock »</b>.', 'Diaspo\'Actif apparaît dans votre Dock comme une application.'] };
    }
    return { titre: 'Sur votre ordinateur', etapes: ['Votre navigateur ne propose pas l\'installation automatique.', 'Téléchargez le <b>raccourci</b> ci-dessous, puis placez-le sur votre bureau : un double-clic ouvre Diaspo\'Actif.', 'Vous pouvez aussi utiliser Chrome ou Edge pour installer l\'application en un clic.'] };
  }

  /* Petit fichier raccourci (ordinateur) : double-clic → ouvre Diaspo'Actif dans le navigateur par défaut. */
  function fichierRaccourci(os) {
    const url = location.origin + '/';
    if (os === 'mac') return { nom: "Diaspo'Actif.webloc", mime: 'application/octet-stream', texte: '<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n<plist version="1.0"><dict><key>URL</key><string>' + url + '</string></dict></plist>\n' };
    if (os === 'linux') return { nom: 'DiaspoActif.desktop', mime: 'application/x-desktop', texte: '[Desktop Entry]\nVersion=1.0\nType=Link\nName=Diaspo\'Actif\nComment=La plateforme de la diaspora\nURL=' + url + '\nIcon=text-html\n' };
    return { nom: "Diaspo'Actif.url", mime: 'application/octet-stream', texte: '[InternetShortcut]\r\nURL=' + url + '\r\n' };
  }
  function telechargerRaccourci(os) {
    const f = fichierRaccourci(os);
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([f.texte], { type: f.mime }));
    a.download = f.nom; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  }

  function css() {
    if (document.getElementById('dai-css')) return;
    const s = document.createElement('style'); s.id = 'dai-css';
    s.textContent = `
      .dai-voile{position:fixed;inset:0;background:rgba(10,20,40,.62);z-index:10060;display:flex;align-items:center;justify-content:center;padding:16px}
      .dai-box{background:#fff;color:#1f2937;border-radius:16px;width:100%;max-width:440px;max-height:92vh;overflow:auto;box-shadow:0 24px 70px rgba(0,0,0,.4);font-family:inherit}
      .dai-tete{display:flex;align-items:center;justify-content:space-between;padding:14px 18px;border-bottom:1px solid #eef0f4}
      .dai-box .dai-tete h2{margin:0;font-size:17px;color:#102A43}
      .dai-x{background:none;border:0;font-size:20px;line-height:1;cursor:pointer;color:#6b7280;padding:6px;border-radius:8px;min-width:36px;min-height:36px}
      .dai-x:hover{background:#f3f4f6}
      .dai-corps{padding:16px 18px 18px}
      .dai-logo{display:flex;align-items:center;gap:12px;margin-bottom:12px}
      .dai-logo img{width:56px;height:56px;border-radius:14px;box-shadow:0 2px 8px rgba(0,0,0,.18);background:#fff}
      .dai-logo p{margin:0;font-size:14px;line-height:1.4;color:#374151}
      .dai-h{margin:14px 0 6px;font-size:13px;font-weight:800;text-transform:uppercase;letter-spacing:.4px;color:#6b7280}
      .dai-etapes{margin:0 0 4px;padding-left:20px;font-size:14.5px;line-height:1.5;color:#1f2937}.dai-etapes li{margin-bottom:6px}
      .dai-btn{display:flex;align-items:center;justify-content:center;gap:8px;width:100%;min-height:46px;margin-top:10px;padding:10px 14px;border-radius:12px;border:1.5px solid #d1d5db;background:#fff;color:#1f2937;font:inherit;font-size:14.5px;font-weight:700;cursor:pointer;text-decoration:none;text-align:center}
      .dai-btn:hover{background:#f9fafb}.dai-btn:focus-visible,.dai-x:focus-visible{outline:3px solid #2563EB;outline-offset:2px}
      .dai-btn.pri{background:linear-gradient(135deg,#F59E0B,#E2A929);border-color:transparent;color:#1A2332}.dai-btn.pri:hover{filter:brightness(1.06)}
      .dai-etapes li::marker{font-weight:800;color:#B45309}
      .dai-astuce{display:block;margin-top:4px;font-size:13px;color:#6b7280}
      .dai-fig{margin:10px 0 6px;padding:0;text-align:center}
      .dai-fig svg{display:block;width:100%;max-width:300px;height:auto;margin:0 auto;border-radius:14px;background:#eef2f7;border:1px solid #e5e7eb;overflow:hidden}
      .dai-pouls{transform-box:fill-box;transform-origin:center}
      @media (prefers-reduced-motion:no-preference){.dai-pouls{animation:dai-pouls 1.6s ease-out infinite}@keyframes dai-pouls{0%{transform:scale(.9);opacity:.95}100%{transform:scale(1.55);opacity:0}}.dai-pouls-ligne{animation-name:dai-pouls-l}@keyframes dai-pouls-l{0%{transform:scale(1);opacity:.95}100%{transform:scale(1.06,1.5);opacity:0}}}
      @media (prefers-reduced-motion:reduce){.dai-pouls{display:none}}
      .dai-note{font-size:12.5px;color:#6b7280;margin:8px 0 0}
      .dai-alerte{background:#fff7ed;border:1px solid #fdba74;color:#9a3412;border-radius:12px;padding:10px 14px;font-size:13.5px;line-height:1.45;margin:0 0 12px}
      .dai-ok{background:#ecfdf5;border:1px solid #6ee7b7;color:#065f46;border-radius:12px;padding:10px 14px;font-size:14px;margin-top:10px}
      @media (prefers-reduced-motion:no-preference){.dai-box{animation:dai-in .18s ease-out}@keyframes dai-in{from{transform:translateY(12px);opacity:0}to{opacity:1}}}`;
    document.head.appendChild(s);
  }

  function fermer() {
    const v = document.getElementById('dai-voile'); if (v) v.remove();
    document.removeEventListener('keydown', surTouche, true);
    document.body.style.overflow = document.body.dataset.daiOverflow || '';
    if (precedentFocus && precedentFocus.focus) { try { precedentFocus.focus(); } catch (e) { /* élément disparu */ } }
  }
  function surTouche(e) {
    if (e.key === 'Escape') { e.stopPropagation(); fermer(); return; }
    if (e.key !== 'Tab') return;
    const f = [...document.querySelectorAll('#dai-voile button, #dai-voile a[href]')].filter(x => !x.disabled && x.offsetParent !== null);
    if (!f.length) return;
    const premier = f[0], dernier = f[f.length - 1];
    if (e.shiftKey && document.activeElement === premier) { e.preventDefault(); dernier.focus(); }
    else if (!e.shiftKey && document.activeElement === dernier) { e.preventDefault(); premier.focus(); }
  }

  /* Enregistre le service worker « réseau uniquement » (sw.js, déjà utilisé par le site) : certains navigateurs n'ouvrent l'installation en un clic qu'avec lui. */
  function preparer() { try { if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {}); } catch (e) { /* pas de service worker */ } }

  async function installerDirect() {
    const e = invite; invite = null; window.__daInvite = null;
    try {
      await e.prompt();
      const c = await e.userChoice;
      return !!(c && c.outcome);   // « accepted » ou « dismissed » : l'utilisateur a répondu dans la fenêtre du navigateur
    } catch (err) { return false; }
  }

  /* Navigateur intégré d'une application (WhatsApp, Facebook, Instagram, TikTok…) : il ne sait pas installer ; il faut ouvrir le site dans le vrai navigateur. */
  const navigateurIntegre = () => /FBAN|FBAV|FB_IAB|Instagram|TikTok|Snapchat|MicroMessenger|Line\/|; wv\)|GSA\//.test(navigator.userAgent || '');

  function ouvrirGuide() {
    css(); fermer();
    precedentFocus = document.activeElement;
    document.body.dataset.daiOverflow = document.body.style.overflow || '';
    document.body.style.overflow = 'hidden';
    const p = plateforme(), g = guide(p);
    const voile = document.createElement('div');
    voile.id = 'dai-voile'; voile.className = 'dai-voile';
    voile.innerHTML = `<div class="dai-box" role="dialog" aria-modal="true" aria-labelledby="dai-titre">
      <div class="dai-tete"><h2 id="dai-titre">Télécharger Diaspo'Actif</h2><button type="button" class="dai-x" id="dai-x" aria-label="Fermer">✕</button></div>
      <div class="dai-corps">
        <div class="dai-logo"><img src="/assets/logo.png" alt=""><p>Ajoutez Diaspo'Actif à l'écran d'accueil de votre téléphone ou au bureau de votre ordinateur : l'application s'ouvre en un geste, en plein écran.</p></div>
        ${navigateurIntegre() ? `<div class="dai-alerte">⚠️ Vous êtes dans le navigateur intégré d'une application (WhatsApp, Facebook…). Il ne peut pas installer Diaspo'Actif : touchez le menu <b>⋮</b> puis <b>« Ouvrir dans le navigateur »</b> (ou « Ouvrir avec Chrome »), puis recommencez.</div>` : ''}
        ${invite ? `<button type="button" class="dai-btn pri" id="dai-direct">📲 Installer maintenant</button><p class="dai-note">Votre navigateur va vous demander de confirmer : touchez « Installer ».</p>` : ''}
        <div class="dai-h">${invite ? 'Ou à la main' : esc(g.titre)}</div>
        ${invite ? `<div class="dai-h" style="margin-top:0;text-transform:none;letter-spacing:0;font-size:13px">${esc(g.titre)}</div>` : ''}
        <ol class="dai-etapes">${g.etapes.map((e, i) => `<li>${e}${g.images && g.images[i] ? illustration(g.images[i]) : ''}</li>`).join('')}</ol>
        ${p.mobile ? '' : `<div class="dai-h">Ou un raccourci à poser sur le bureau</div><button type="button" class="dai-btn pri" id="dai-fichier">⬇️ Télécharger le raccourci</button><p class="dai-note">Un petit fichier « ${esc(fichierRaccourci(p.os).nom)} » : placez-le sur votre bureau, un double-clic ouvre Diaspo'Actif.</p>`}
        <div id="dai-msg" role="status"></div>
        <button type="button" class="dai-btn" id="dai-fermer">Fermer</button>
      </div></div>`;
    document.body.appendChild(voile);
    voile.addEventListener('mousedown', e => { if (e.target === voile) fermer(); });
    document.getElementById('dai-x').onclick = fermer;
    document.getElementById('dai-fermer').onclick = fermer;
    const f = document.getElementById('dai-fichier');
    if (f) f.onclick = () => { telechargerRaccourci(p.os); document.getElementById('dai-msg').innerHTML = '<div class="dai-ok">✅ Raccourci téléchargé : retrouvez-le dans vos téléchargements et déposez-le sur votre bureau.</div>'; };
    const direct = document.getElementById('dai-direct');
    if (direct) direct.onclick = async () => {
      direct.disabled = true; direct.textContent = 'Ouverture de la fenêtre du navigateur…';
      const e = invite; invite = null; window.__daInvite = null;   // une invite ne sert qu'une fois
      const m = document.getElementById('dai-msg');
      try {
        await e.prompt();
        const c = await e.userChoice;
        if (c && c.outcome === 'accepted') { direct.style.display = 'none'; m.innerHTML = '<div class="dai-ok">✅ Installation lancée : l\'icône Diaspo\'Actif arrive sur votre écran d\'accueil dans un instant.</div>'; }
        else { direct.style.display = 'none'; m.innerHTML = '<div class="dai-ok" style="background:#fff7ed;border-color:#fdba74;color:#9a3412">Vous avez fermé la fenêtre d\'installation. Pour recommencer, suivez les étapes ci-dessous.</div>'; }
      } catch (err) { direct.style.display = 'none'; m.innerHTML = '<div class="dai-ok" style="background:#fff7ed;border-color:#fdba74;color:#9a3412">L\'installation en un geste n\'est pas disponible ici. Suivez les étapes ci-dessous.</div>'; }
    };
    document.addEventListener('keydown', surTouche, true);
    (direct || f || document.getElementById('dai-fermer')).focus();
  }

  /* Point d'entrée des boutons : installation native en un clic si le navigateur l'offre, sinon le guide. */
  async function ouvrir() {
    preparer();
    if (estInstallee()) { css(); ouvrirGuide(); document.getElementById('dai-msg').innerHTML = '<div class="dai-ok">Diaspo\'Actif est déjà installée sur cet appareil.</div>'; return; }
    ouvrirGuide();   // toujours une fenêtre visible (l'installation en un geste s'y déclenche par un bouton : jamais de toucher « sans effet »)
  }

  window.DAInstall = { ouvrir, estInstallee, plateforme };
})();
