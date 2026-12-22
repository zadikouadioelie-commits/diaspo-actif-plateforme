/* ══════════════════════════════════════════════════════════════════
   CARTE DIASPO'ACTIF — profil condensé du rôle « utilisateur »
   Remplace l'ancien profil public pour ce rôle (2026-07-27) : une seule
   carte, affichée à la fois sur le tableau de bord du propriétaire
   (mode éditable) et sur le profil consulté depuis l'annuaire (lecture
   seule). Tout est modifiable directement depuis la carte côté
   propriétaire : photo, bannière, pays/ville/origines, biographie,
   domaine, statut professionnel, affiliations.
   ══════════════════════════════════════════════════════════════════ */
(function () {
  const STATUTS = [
    { v: 'en_poste',    label: 'En poste',                    couleur: '#16A34A' },
    { v: 'en_recherche', label: 'En recherche',                couleur: '#F59E0B' },
    { v: 'disponible',  label: 'Disponible pour opportunités', couleur: '#2563EB' },
    { v: 'autre',       label: 'Autre statut',                 couleur: '#6B7280' },
  ];

  /* Styles de bannière au choix — définis dans assets/banner-presets.js (source unique,
     chargé avant ce script), réutilisés tels quels par tout autre point d'édition de
     bannière. L'un d'eux devient la valeur de banner_url au même titre qu'une photo
     personnelle uploadée : aucun champ ni route serveur supplémentaire nécessaire. */
  const BANNIERES_PRESET = window.BANNIERES_PRESET || [];

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c])); }
  function drapeau(pays) { try { return window.daDrapeau ? window.daDrapeau(pays) : '🌍'; } catch (e) { return '🌍'; } }

  /* Windows n'affiche pas les emoji drapeaux (regional indicator symbols) : Chrome/Edge y
     rendent "FR" en texte brut au lieu du vrai drapeau bleu-blanc-rouge, contrairement à
     mac/Android. daDrapeau() (assets/app.js) construit cet emoji à partir de l'ISO du pays —
     on récupère cet ISO en décodant l'emoji, pour charger une vraie image de drapeau plutôt
     que de compter sur la police système. Pas de drapeau reconnu → pas d'icône du tout
     (plus de globe 🌍 générique en repli, qui n'apportait rien). */
  function drapeauImgHtml(pays) {
    if (!pays) return '';
    const emoji = drapeau(pays);
    const points = [...emoji];
    if (points.length !== 2) return '';
    const iso = points.map(c => String.fromCharCode(c.codePointAt(0) - 0x1F1E6 + 65)).join('').toLowerCase();
    if (!/^[a-z]{2}$/.test(iso)) return '';
    return `<img class="cda-flag-icon" src="https://flagcdn.com/24x18/${iso}.png" alt="${esc(pays)}" loading="lazy">`;
  }

  /* Toujours affichée, même sans valeur (placeholder « Non renseigné ») : sans ça, un champ
     jamais rempli disparaissait purement et simplement de la carte, sans inviter le membre
     à le compléter — au propriétaire de voir que le champ existe et cliquer ✏️. */
  function chipInfo(icone, label, valeur) {
    const val = valeur ? esc(valeur) : '<span class="cda-muted">Non renseigné</span>';
    return `<div class="cda-info-chip"><span class="cda-info-icon">${icone}</span><div><div class="cda-info-label">${label}</div><div class="cda-info-val">${val}</div></div></div>`;
  }

  /* Variante pays : icône = vraie image de drapeau (voir drapeauImgHtml), jamais l'emoji direct. */
  function chipPays(pays, label, valeur) {
    const icone = valeur ? drapeauImgHtml(pays) : '';
    const val = valeur ? esc(valeur) : '<span class="cda-muted">Non renseigné</span>';
    return `<div class="cda-info-chip"><span class="cda-info-icon">${icone}</span><div><div class="cda-info-label">${label}</div><div class="cda-info-val">${val}</div></div></div>`;
  }

  let stylesInjected = false;
  function injectStyles() {
    if (stylesInjected) return;
    stylesInjected = true;
    const s = document.createElement('style');
    s.textContent = `
      .cda-card{background:#fff;border:1px solid #E5E9F0;border-radius:18px;overflow:hidden;box-shadow:0 1px 6px rgba(0,0,0,.05);}
      .cda-banner{height:200px;background-image:url('assets/banner-default.svg');background-size:cover;background-position:center;position:relative;}
      .cda-banner-brand{position:absolute;top:18px;right:22px;display:flex;align-items:center;gap:10px;color:#fff;}
      .cda-banner-brand img{width:38px;height:38px;border-radius:50%;background:#fff;padding:3px;}
      .cda-banner-brand span{font-weight:800;font-size:19px;display:block;}
      .cda-banner-brand small{display:block;font-size:11px;opacity:.85;margin-top:1px;}
      .cda-banner-edit{position:absolute;top:18px;left:22px;z-index:2;background:rgba(0,0,0,.5);color:#fff;border:none;border-radius:8px;padding:7px 14px;font-size:12px;font-weight:700;cursor:pointer;display:flex;align-items:center;gap:6px;}
      .cda-head{display:flex;align-items:flex-start;gap:16px;padding:0 24px 16px;margin-top:-56px;flex-wrap:wrap;}
      .cda-avatar-wrap{position:relative;flex-shrink:0;}
      .cda-avatar{width:120px;height:120px;border-radius:50%;border:4px solid #fff;background:linear-gradient(135deg,#2E74E0,#1B4B8C);color:#fff;font-weight:800;font-size:38px;display:flex;align-items:center;justify-content:center;overflow:hidden;box-shadow:0 4px 14px rgba(0,0,0,.15);}
      .cda-avatar img{width:100%;height:100%;object-fit:cover;}
      .cda-online-dot{position:absolute;bottom:10px;right:8px;width:18px;height:18px;border-radius:50%;background:#22C55E;border:3px solid #fff;}
      .cda-avatar-edit{position:absolute;inset:0 8px 10px 0;border-radius:50%;display:flex;align-items:center;justify-content:center;background:rgba(0,0,0,0);color:#fff;font-size:20px;opacity:0;transition:opacity .15s,background .15s;cursor:pointer;border:none;}
      .cda-avatar-wrap:hover .cda-avatar-edit{opacity:1;background:rgba(0,0,0,.4);}
      .cda-headtext{padding-top:62px;flex:1;min-width:220px;}
      .cda-name{font-size:20px;font-weight:800;color:#0D1B2A;display:flex;align-items:center;gap:7px;}
      .cda-verified{display:inline-flex;align-items:center;justify-content:center;width:19px;height:19px;border-radius:50%;background:#2563EB;color:#fff;font-size:11px;}
      .cda-officiel-badge{display:inline-flex;align-items:center;gap:5px;background:#0D2B4E;color:#fff;font-size:11px;font-weight:800;padding:4px 10px 4px 6px;border-radius:99px;white-space:nowrap;}
      .cda-officiel-badge img{width:16px;height:16px;border-radius:50%;background:#fff;object-fit:cover;}
      .cda-officiel-badge img.cda-macaron{width:26px;height:26px;background:transparent;object-fit:contain;margin:-4px 0;}
      .cda-name-badges{display:inline-flex;flex-wrap:wrap;gap:6px;vertical-align:middle;}
      .cda-affil-badge{background:#EEF2FF;color:#3730A3;border:1px solid #C7D2FE;}
      .cda-affil-badge span.cda-affil-badge-emoji{font-size:12px;}
      .cda-partenaire-badge{background:#FFF4EC;color:#B8460E;border:1px solid #F9C6A3;}
      .cda-affil-item.cda-affil-officiel .cda-affil-logo{width:64px;height:64px;border:0;background:transparent;box-shadow:none;overflow:visible;}
      .cda-affil-item.cda-affil-officiel .cda-affil-logo img{object-fit:contain;filter:drop-shadow(0 2px 4px rgba(0,0,0,.35));}
      .cda-affil-item.cda-affil-officiel .cda-affil-nom{color:#0D2B4E;font-weight:800;}
      .cda-affil-officiel-tag{display:block;font-size:9px;color:#F26422;font-weight:800;text-transform:uppercase;margin-top:1px;}
      .cda-actions{padding-top:62px;margin-left:auto;display:flex;gap:8px;flex-wrap:wrap;}
      .cda-btn{text-decoration:none;display:inline-flex;align-items:center;gap:6px;padding:9px 16px;border-radius:12px;font-weight:700;font-size:13px;white-space:nowrap;}
      .cda-info-row{display:flex;flex-wrap:wrap;gap:18px;margin-top:10px;position:relative;padding-right:26px;}
      .cda-info-chip{display:flex;align-items:center;gap:7px;}
      .cda-info-icon{font-size:15px;display:inline-flex;align-items:center;}
      .cda-flag-icon{width:20px;height:15px;object-fit:cover;border-radius:2px;box-shadow:0 0 0 1px rgba(0,0,0,.08);}
      .cda-info-label{font-size:10.5px;color:#94A3B8;font-weight:700;text-transform:uppercase;}
      .cda-info-val{font-size:12.5px;font-weight:700;color:#0D1B2A;}
      .cda-grid{display:grid;grid-template-columns:1fr 1fr;gap:14px;padding:16px 20px 0;}
      @media (max-width:640px){.cda-grid{grid-template-columns:1fr;}}
      .cda-col-right{display:flex;flex-direction:column;gap:14px;}
      .cda-box{background:#F8FAFC;border:1px solid #EEF2F7;border-radius:14px;padding:14px 16px;margin:0 20px;}
      .cda-grid .cda-box{margin:0;}
      .cda-box-head{display:flex;align-items:center;gap:6px;font-weight:800;font-size:13px;color:#0D1B2A;margin-bottom:8px;}
      .cda-box-head small{color:#94A3B8;font-weight:600;font-size:11px;margin-left:auto;}
      .cda-bio-text{font-size:12.5px;line-height:1.6;color:#475569;margin:0;white-space:pre-line;}
      .cda-statut-row{display:flex;flex-wrap:wrap;gap:6px;}
      .cda-statut-chip{border:1.5px solid #E2E8F0;background:#fff;color:#475569;font-size:11.5px;font-weight:700;padding:6px 12px;border-radius:99px;cursor:pointer;}
      .cda-statut-chip:disabled{cursor:default;}
      .cda-tags{display:flex;flex-wrap:wrap;gap:8px;}
      .cda-tag{background:#EEF2FF;color:#3730A3;font-size:11.5px;font-weight:700;padding:5px 12px;border-radius:99px;}
      .cda-muted{color:#94A3B8;font-size:12px;}
      .cda-pp{border:1.5px dashed #F26422;background:rgba(242,100,34,.06);border-radius:14px;padding:14px 16px;margin:0 0 14px;}
      .cda-pp-t{font-weight:800;font-size:14px;color:var(--tp,#0D1B2A);margin-bottom:4px;}
      .cda-pp-s{margin:0 0 10px;font-size:12px;line-height:1.5;color:var(--ts,#64748B);}
      .cda-pp-txt{white-space:pre-line;font-size:12.5px;line-height:1.6;color:var(--tp,#334155);background:var(--card,#fff);border:1px solid var(--border,#E5E9F0);border-radius:10px;padding:12px 14px;max-height:14em;overflow:auto;}
      .cda-pp-btns{display:flex;flex-wrap:wrap;gap:8px;margin-top:10px;}
      .cda-pp-go{background:#F26422;color:#fff;border:none;border-radius:10px;font-weight:800;font-size:12.5px;padding:9px 16px;cursor:pointer;}
      .cda-pp-go:hover{filter:brightness(1.06);}
      .cda-pp-later{background:none;border:1.5px solid var(--border,#CBD5E1);color:var(--ts,#64748B);border-radius:10px;font-weight:700;font-size:12.5px;padding:9px 14px;cursor:pointer;}
      /* Centres d'intérêt (2026-10-09, demande explicite) : une petite cartouche bien distincte par centre d'intérêt */
      .cda-ci{display:flex;flex-wrap:wrap;gap:8px;}
      .cda-ci-item{display:inline-flex;align-items:center;gap:6px;background:#fff;border:1.5px solid #C7D2FE;border-left:4px solid #4F46E5;color:#1E1B4B;font-size:12px;font-weight:700;padding:6px 12px;border-radius:10px;box-shadow:0 1px 2px rgba(79,70,229,.12);}
      .cda-ci-item .cda-ci-n{font-size:10px;font-weight:800;color:#4F46E5;background:#EEF2FF;border-radius:6px;padding:1px 6px;}
      .cda-ci-edit{display:flex;gap:8px;margin:0 0 10px;}
      .cda-ci-edit input{flex:1;min-width:0;}
      .cda-ci-add{flex:none;background:#4F46E5;color:#fff;border:none;border-radius:8px;padding:0 14px;font-weight:700;font-size:13px;cursor:pointer;}
      .cda-ci-x{background:none;border:none;color:#6366F1;font-size:15px;line-height:1;cursor:pointer;padding:0 0 0 2px;}
      .cda-ci-x:hover{color:#DC2626;}
      .cda-ci-sug{display:flex;flex-wrap:wrap;gap:6px;margin-top:6px;}
      .cda-ci-sug button{background:#F1F5F9;border:1px dashed #94A3B8;color:#475569;font-size:11.5px;font-weight:600;border-radius:99px;padding:4px 10px;cursor:pointer;}
      .cda-ci-sug button:hover{background:#EEF2FF;border-color:#4F46E5;color:#3730A3;}
      .cda-affiliations{display:flex;flex-wrap:wrap;gap:14px;}
      .cda-affil-item{position:relative;width:88px;text-align:center;text-decoration:none;color:inherit;display:block;}
      .cda-affil-item:hover .cda-affil-nom{color:#2563EB;}
      .cda-affil-poste{font-size:10px;color:#94A3B8;line-height:1.3;margin-top:1px;}
      .cda-affil-logo{width:56px;height:56px;border-radius:50%;background:#fff;border:1px solid #E2E8F0;display:flex;align-items:center;justify-content:center;margin:0 auto 6px;overflow:hidden;font-size:22px;}
      .cda-affil-logo img{width:100%;height:100%;object-fit:cover;}
      .cda-affil-nom{font-size:10.5px;color:#475569;font-weight:600;line-height:1.3;}
      .cda-affil-remove{position:absolute;top:-4px;right:6px;width:18px;height:18px;border-radius:50%;background:#EF4444;color:#fff;border:none;font-size:10px;cursor:pointer;line-height:1;}
      .cda-affil-add{width:76px;text-align:center;cursor:pointer;}
      .cda-affil-add span{display:flex;align-items:center;justify-content:center;width:56px;height:56px;border-radius:50%;border:2px dashed #CBD5E1;color:#94A3B8;font-size:22px;margin:0 auto 6px;}
      .cda-affil-add div{font-size:10px;color:#94A3B8;font-weight:600;}
      /* Présentation en 3 colonnes (profil public) : mêmes cartes latérales que celles des initiatives (.pp-side-card) */
      .cda-card-3col{margin-bottom:14px;}
      .cda-box.cda-side{background:#fff;border:1px solid var(--border,#E5E9F0);border-radius:14px;padding:16px;margin:0 0 14px;box-shadow:0 1px 4px rgba(0,0,0,.05);}
      .cda-side .cda-box-head{justify-content:space-between;color:var(--tp,#0D1B2A);margin-bottom:10px;}
      .cda-side .cda-box-head small{margin-left:0;}
      .cda-side .cda-info-row{flex-direction:column;gap:12px;margin-top:0;padding-right:0;}
      .cda-bio-text.cda-collapsed{max-height:9.6em;overflow:hidden;-webkit-mask-image:linear-gradient(#000 65%,transparent);mask-image:linear-gradient(#000 65%,transparent);}
      .cda-bio-more{background:none;border:none;color:var(--tp,#2563EB);font-size:12px;font-weight:700;cursor:pointer;padding:6px 0 0;}
      .cda-edit-btn{background:none;border:none;color:#94A3B8;font-size:13px;cursor:pointer;padding:2px 4px;border-radius:6px;line-height:1;}
      .cda-edit-btn:hover{background:#EEF2F7;color:#2563EB;}
      .cda-theme-btn{display:inline-flex;align-items:center;gap:7px;background:linear-gradient(135deg,#2E74E0,#1B4B8C);color:#fff;border:none;border-radius:10px;padding:9px 18px;font-size:13px;font-weight:700;cursor:pointer;box-shadow:0 3px 10px rgba(27,75,140,.3);}
      .cda-theme-btn:hover{box-shadow:0 4px 14px rgba(27,75,140,.42);transform:translateY(-1px);}
      .cda-info-row .cda-edit-btn{position:absolute;top:0;right:0;}
      .cda-modal-bg{position:fixed;inset:0;background:rgba(13,27,42,.55);z-index:9999;display:flex;align-items:center;justify-content:center;padding:16px;}
      .cda-modal{background:#fff;border-radius:14px;max-width:480px;width:100%;max-height:88vh;overflow-y:auto;padding:22px;}
      .cda-modal h3{margin:0 0 14px;font-size:16px;color:#0D1B2A;}
      .cda-modal label{display:block;font-size:12px;font-weight:700;color:#334155;margin:10px 0 4px;}
      .cda-modal input, .cda-modal textarea{width:100%;padding:9px 12px;border:1.5px solid #E2E8F0;border-radius:8px;font-size:13px;font-family:inherit;box-sizing:border-box;}
      .cda-modal textarea{resize:vertical;}
      .cda-modal-actions{display:flex;justify-content:flex-end;gap:10px;margin-top:18px;}
      .cda-modal-actions button{padding:9px 16px;border-radius:8px;border:none;font-weight:700;font-size:13px;cursor:pointer;}
      .cda-modal-cancel{background:#F1F5F9;color:#334155;}
      .cda-modal-save{background:#2563EB;color:#fff;}
      .cda-modal-err{color:#dc2626;font-size:12px;margin-top:8px;display:none;}
      .cda-style-grid{display:grid;grid-template-columns:1fr 1fr;gap:10px;}
      .cda-style-swatch{position:relative;height:70px;border-radius:10px;border:2.5px solid transparent;background-size:cover;background-position:center;cursor:pointer;overflow:hidden;padding:0;}
      .cda-style-swatch.active{border-color:#2563EB;}
      .cda-style-swatch span{position:absolute;left:0;right:0;bottom:0;background:rgba(0,0,0,.55);color:#fff;font-size:10.5px;font-weight:700;padding:3px 6px;text-align:center;}
    `;
    document.head.appendChild(s);
  }

  function render(container, profil, opts) {
    injectStyles();
    opts = opts || {};
    const isOwner = !!opts.isOwner;
    if (!container || !profil) return;

    const nom = [profil.prenom, profil.nom].filter(Boolean).join(' ') || profil.nom || 'Membre';
    const verified = !!profil.identite_verifiee;
    const competences = Array.isArray(profil.competences) ? profil.competences : [];
    const centres = ciListe(profil.centres_interet);
    const affiliations = Array.isArray(profil.affiliations) ? profil.affiliations : [];
    /* Badges d'affiliation automatiques (2026-09-09, demande explicite) : un badge par
       affiliation acceptée, affiché près du nom — pas seulement celle à Diaspo'Actif. L'image
       du badge est celle de l'organisation affiliée (badge_image, calculé côté serveur avec le
       même repli que partout ailleurs sur la plateforme). L'affiliation à l'initiative
       officielle D'A (est_officielle, voir server/index.js) reste visuellement distinguée —
       triée en tête par le serveur, elle apparaît donc toujours en premier ici. */
    function badgeAffiliation(a) {
      const officiel = !!a.est_officielle;
      const label = officiel ? "Membre de Diaspo'Actif" : `Membre de ${esc(a.nom)}`;
      const titreInfobulle = officiel
        ? "Adhérent officiel de l'association Diaspo'Actif"
        : `Affilié à ${esc(a.nom)}${a.fonction ? ' — ' + esc(a.fonction) : ''}`;
      /* Macaron « Membre de Diaspo'Actif » (2026-12-18) : remplace le logo pour toute affiliation officielle. */
      const icone = officiel
        ? `<img class="cda-macaron" src="assets/profil-macaron-membre-diaspoactif.webp" alt="" onerror="this.remove()">`
        : a.badge_image
        ? `<img src="${esc(a.badge_image)}" alt="" onerror="this.remove()">`
        : `<span class="cda-affil-badge-emoji">🏢</span>`;
      return `<span class="cda-officiel-badge${officiel ? '' : ' cda-affil-badge'}" title="${titreInfobulle}">${icone}${label}</span>`;
    }
    const badgesAffiliations = affiliations.map(badgeAffiliation).join('');
    /* Badges "Partenaire de X" (2026-09-09, demande explicite) : réciproques et automatiques,
       dérivés du module "liste des partenaires" (partenaires_officiels) — voir
       server/index.js /api/profil/:id, tableau `partenariats`. Distincts sémantiquement des
       badges d'affiliation ("membre" vs "partenaire") donc couleur propre (cda-partenaire-badge),
       même principe de badge sinon (image de l'organisation + libellé). */
    const partenariats = Array.isArray(profil.partenariats) ? profil.partenariats : [];
    function badgePartenariat(p) {
      const icone = p.badge_image
        ? `<img src="${esc(p.badge_image)}" alt="" onerror="this.remove()">`
        : `<span class="cda-affil-badge-emoji">🤝</span>`;
      return `<span class="cda-officiel-badge cda-partenaire-badge" title="Partenariat officiel avec ${esc(p.nom)}">${icone}Partenaire de ${esc(p.nom)}</span>`;
    }
    const badgesPartenariats = partenariats.map(badgePartenariat).join('');
    const statutActuel = profil.situation_pro || '';
    const bio = profil.bio || '';
    /* Bannière personnalisée : remplace le visuel par défaut (assets/banner-default.svg,
       ville + globe vectoriel aux couleurs de la marque, net à toute résolution). */
    const bannerStyle = profil.banner_url ? `background-image:url('${esc(profil.banner_url)}');` : '';

    /* Présentation en 3 colonnes (2026-10-09, demande explicite : « affiche les profils publics des
       utilisateurs de la même façon que ceux des initiatives… on n'ajoute pas de rubrique, juste
       présente de la même façon »). Si la page hôte fournit ses deux colonnes latérales
       (opts.colGauche / opts.colDroite, voir profil-app.html), les MÊMES rubriques sont réparties :
       gauche = identité et repères (origine/résidence, domaine, statut, compétences), centre = carte
       d'identité + publications + avis, droite = présentation (biographie), centres d'intérêt,
       affiliations. Sans colonnes (tableau de bord), la carte reste en un seul bloc comme avant. */
    const colG = opts.colGauche || null, colD = opts.colDroite || null;
    const troisCol = !!(colG && colD);
    const zones = troisCol ? [container, colG, colD] : [container];
    const q = sel => { for (const z of zones) { const el = z.querySelector(sel); if (el) return el; } return null; };
    const qa = sel => zones.reduce((acc, z) => acc.concat([...z.querySelectorAll(sel)]), []);
    const boite = (id, inner, styleAncien) => `<div class="cda-box${troisCol ? ' cda-side' : ''}"${id ? ` id="${id}"` : ''}${!troisCol && styleAncien ? ` style="${styleAncien}"` : ''}>${inner}</div>`;
    const editInfoBtn = isOwner ? `<button type="button" class="cda-edit-btn" id="cda-info-edit" title="Modifier">✏️</button>` : '';
    const domaineLibelle = profil.domaine_principal ? `${esc(window.domaineActiviteLabel ? window.domaineActiviteLabel(profil.domaine_principal) : profil.domaine_principal)}${profil.sous_domaine_1 ? ' — ' + esc(profil.sous_domaine_1) : ''}${profil.sous_domaine_2 ? ' · ' + esc(profil.sous_domaine_2) : ''}` : '';
    const infosChips = `${chipPays(profil.pays, 'Pays de résidence', profil.pays)}${chipInfo('📍', 'Ville de résidence', profil.ville)}${chipPays(profil.origine1, 'Origine 1', profil.origine1)}${chipPays(profil.origine2, 'Origine 2 (optionnel)', profil.origine2)}`;
    const bioPlain = window.stripRichTags ? window.stripRichTags(bio) : bio;
    const bioLongue = troisCol && bioPlain.length > 260;

    const hBio = boite('', `
            <div class="cda-box-head"><span>📝 Biographie</span>${isOwner ? `<button type="button" class="cda-edit-btn" id="cda-bio-edit" title="Modifier">✏️</button>` : ''}<small>${bioPlain.length}/800</small></div>
            <div class="cda-bio-text rich-content${bioLongue ? ' cda-collapsed' : ''}" id="cda-bio-text">${bio ? (window.renderRichText ? window.renderRichText(bio) : esc(bio)) : '<span class="cda-muted">Ce membre n\'a pas encore ajouté de présentation.</span>'}</div>
            ${bioLongue ? `<button type="button" class="cda-bio-more" id="cda-bio-more">Lire la suite ▾</button>` : ''}`);
    const hStatut = boite('', `
              <div class="cda-box-head"><span>💼 Statut professionnel</span></div>
              <div class="cda-statut-row" id="cda-statut-row">
                ${STATUTS.map(s => `<button type="button" class="cda-statut-chip${s.v===statutActuel?' active':''}" data-statut="${s.v}" style="${s.v===statutActuel?`background:${s.couleur};border-color:${s.couleur};color:#fff;`:''}" ${isOwner?'':'disabled'}>${esc(s.label)}</button>`).join('')}
              </div>`);
    const hCi = boite('cda-box-ci', `
              <div class="cda-box-head"><span>🎯 Centres d'intérêt</span>${isOwner ? `<button type="button" class="cda-edit-btn" id="cda-ci-edit" title="Modifier mes centres d'intérêt">✏️</button>` : ''}</div>
              <div class="cda-ci">
                ${centres.length ? centres.map((c, i) => `<span class="cda-ci-item"><span class="cda-ci-n">${i + 1}</span>${esc(ciMaj(c))}</span>`).join('') : `<span class="cda-muted">${isOwner ? 'Ajoutez vos centres d\'intérêt (bâtiment, investissement…).' : 'Aucun centre d\'intérêt renseigné.'}</span>`}
              </div>`);
    const hComp = (competences.length || isOwner) ? boite('', `
              <div class="cda-box-head"><span>🧰 Compétences</span>${isOwner ? `<button type="button" class="cda-edit-btn" id="cda-domaine-edit" title="Modifier">✏️</button>` : ''}</div>
              <div class="cda-tags">
                ${competences.length ? competences.map(c => `<span class="cda-tag">${esc(c)}</span>`).join('') : '<span class="cda-muted">Aucune compétence renseignée.</span>'}
              </div>`) : '';
    const hPubs = boite('cda-pubs-box', `
          <div class="cda-box-head"><span>📰 Publications</span>${isOwner ? `<button type="button" class="cda-edit-btn" id="cda-publier-btn" title="Créer une publication">✍️ Créer une publication</button>` : ''}</div>
          ${isOwner ? '<div id="cda-premier-post"></div>' : ''}
          <div id="cda-publications-list"></div>`, 'margin:14px 20px 20px;');
    /* Reels du compte (2026-10-14) : leurs vidéos + « Créer un Reel » sur son propre profil ; la boîte se masque seule s'il n'y en a aucune (assets/reels-profil.js). */
    const hReels = boite('cda-reels-box', `
          <div class="cda-box-head"><span>🎬 Reels</span></div>
          <div id="cda-reels-mount"></div>`, 'margin:14px 20px 0;display:none;');
    const hAffil = boite('', `
          <div class="cda-box-head"><span>🤝 Affiliations</span></div>
          <div class="cda-affiliations" id="cda-affiliations">
            ${affiliations.length ? affiliations.map(a => `
              <a class="cda-affil-item${a.est_officielle ? ' cda-affil-officiel' : ''}" href="initiative.html?id=${esc(a.slug || a.initiative_id)}" data-initiative-id="${a.initiative_id}" title="${esc(a.nom)}${a.fonction ? ' — ' + esc(a.fonction) : ''}">
                ${isOwner ? `<button type="button" class="cda-affil-remove" data-remove-aff="${a.initiative_id}" title="Mettre fin à cette affiliation">✕</button>` : ''}
                <div class="cda-affil-logo">${a.badge_image ? `<img src="${esc(a.badge_image)}" alt="${esc(a.nom)}">` : '🏢'}</div>
                <div class="cda-affil-nom">${esc(a.nom)}</div>
                ${a.fonction ? `<div class="cda-affil-poste">${esc(a.fonction)}</div>` : ''}
                ${a.est_officielle ? '<span class="cda-affil-officiel-tag">Officiel</span>' : ''}
              </a>`).join('') : '<span class="cda-muted">Aucune affiliation officielle pour l\'instant — une organisation enregistrée sur Diaspo\'Actif peut vous en proposer une.</span>'}
          </div>`, 'margin:14px 20px 20px;');
    const hAvis = boite('cda-avis-mount', '', 'margin:14px 20px 20px;');
    const hInfosCarte = boite('', `
              <div class="cda-box-head"><span>🌍 Origine et résidence</span>${editInfoBtn}</div>
              <div class="cda-info-row">${infosChips}</div>`);
    const hDomaine = (isOwner || profil.domaine_principal) ? boite('', `
              <div class="cda-box-head"><span>🏷️ Domaine d'activité</span></div>
              ${profil.domaine_principal ? `<div class="cda-tags"><span class="cda-tag">${domaineLibelle}</span></div>` : '<span class="cda-muted">Domaine non renseigné.</span>'}
              ${isOwner ? `<button type="button" class="cda-theme-btn" id="cda-domaine-activite-edit" style="margin-top:10px;">🏷️ ${profil.domaine_principal ? 'Modifier mon domaine' : 'Renseigner mon domaine'}</button>` : ''}`) : '';

    const tete = `
        <div class="cda-banner" style="${bannerStyle}">
        </div>
        <div class="cda-head">
          <div class="cda-avatar-wrap">
            <div class="cda-avatar">${profil.photo_url ? `<img src="${esc(profil.photo_url)}" alt="${esc(nom)}">` : esc((nom[0]||'?').toUpperCase())}</div>
            <span class="cda-online-dot" title="En ligne"></span>
            ${isOwner ? `<button type="button" class="cda-avatar-edit" id="cda-avatar-edit" title="Changer la photo">📷</button>` : ''}
          </div>
          <div class="cda-headtext">
            <div class="cda-name">${esc(nom)}${isOwner ? ` <button type="button" class="cda-edit-btn" id="cda-nom-edit" title="Corriger mon prénom / mon nom" aria-label="Modifier mon nom">✏️</button>` : ''} ${verified ? '<span class="cda-verified" title="Identité vérifiée">✔</span>' : ''}${(badgesAffiliations || badgesPartenariats) ? `<span class="cda-name-badges">${badgesAffiliations}${badgesPartenariats}</span>` : ''}</div>
            ${troisCol ? '' : `<div class="cda-info-row">
              ${infosChips}
              ${editInfoBtn}
            </div>`}
          </div>
          <div class="cda-actions" id="cda-actions"></div>
        </div>`;

    /* 2026-11-02, demande explicite (profil « à la Facebook ») — page de profil seulement (3 colonnes) :
       • SON profil : bande de Reels de la communauté AU-DESSUS du profil, puis au milieu les actualités de toute la plateforme (filtres, « Mes actualités », créer) — assets/profil-accueil.js ;
         ses propres Reels n'ont donc plus de boîte à part.
       • Profil d'UNE AUTRE personne : seulement ses actualités (publiées ou republiées par elle), qui se poursuivent par « Afficher plus » ; pas de bande de Reels.
       Le tableau de bord (une colonne) garde l'ancienne présentation. */
    const modeAccueil = troisCol && isOwner && !!window.ProfilAccueil;
    if (troisCol) {
      container.innerHTML = `
        <div class="cda-card cda-card-3col">${tete}
          ${isOwner ? `<div style="padding:0 20px 18px;display:flex;gap:8px;flex-wrap:wrap;align-items:center;">
            <button type="button" class="cda-theme-btn" id="cda-banner-style">🎨 Thème de bandeaux</button>
          </div>` : '<div style="height:8px;"></div>'}
        </div>
        ${modeAccueil ? '<div id="cda-premier-post"></div><div id="cda-accueil-hub"></div>' : hPubs}
        ${hAvis}`;
      colG.innerHTML = hInfosCarte + hDomaine + hStatut + hComp;
      colD.innerHTML = hBio + hCi + hAffil;
    } else {
      container.innerHTML = `
      <div class="cda-card">${tete}
        ${isOwner || profil.domaine_principal ? `<div style="padding:0 20px 4px;display:flex;gap:8px;flex-wrap:wrap;align-items:center;">
          ${isOwner ? `<button type="button" class="cda-theme-btn" id="cda-banner-style">🎨 Thème de bandeaux</button>` : ''}
          ${profil.domaine_principal ? `<span class="cda-theme-btn" style="cursor:default;">${domaineLibelle}</span>` : ''}
          ${isOwner ? `<button type="button" class="cda-theme-btn" id="cda-domaine-activite-edit">🏷️ ${profil.domaine_principal ? 'Modifier mon domaine' : 'Renseigner mon domaine'}</button>` : ''}
        </div>` : ''}

        <div class="cda-grid">
          ${hBio}
          <div class="cda-col-right">
            ${hStatut}
            ${hCi}
            ${hComp}
          </div>
        </div>

        ${hReels}

        ${hPubs}

        ${hAffil}

        ${hAvis}
      </div>`;
    }

    const plusBio = q('#cda-bio-more');
    if (plusBio) plusBio.addEventListener('click', () => {
      const t = q('#cda-bio-text'); const ouvert = t.classList.toggle('cda-collapsed') === false;
      plusBio.textContent = ouvert ? 'Réduire ▴' : 'Lire la suite ▾';
    });

    if (isOwner) {
      qa('#cda-statut-row .cda-statut-chip').forEach(btn => {
        btn.addEventListener('click', async () => {
          const statut = btn.dataset.statut;
          try {
            await window.api('PATCH', '/profil/statut-professionnel', { statut });
            profil.situation_pro = statut;
            render(container, profil, opts);
          } catch (e) { alert(e.message || 'Erreur.'); }
        });
      });
      qa('[data-remove-aff]').forEach(btn => {
        btn.addEventListener('click', async (ev) => {
          ev.preventDefault(); ev.stopPropagation();
          if (!confirm('Mettre fin à cette affiliation ?')) return;
          const initiativeId = btn.dataset.removeAff;
          try {
            await window.api('DELETE', `/initiatives/${initiativeId}/membres/${profil.id}`);
            profil.affiliations = (profil.affiliations || []).filter(a => String(a.initiative_id) !== initiativeId);
            render(container, profil, opts);
          } catch (e) { alert(e.message || 'Erreur.'); }
        });
      });

      const avatarBtn = q('#cda-avatar-edit');
      if (avatarBtn) avatarBtn.addEventListener('click', async () => {
        const url = await window.pickAndUpload('avatar', { maxW: 500, maxH: 500 });
        if (!url) return;
        profil.photo_url = url;
        render(container, profil, opts);
      });

      const styleBtn = q('#cda-banner-style');
      if (styleBtn) styleBtn.addEventListener('click', () => editBannerStyle(container, profil, opts));

      const domaineActiviteBtn = q('#cda-domaine-activite-edit');
      if (domaineActiviteBtn) domaineActiviteBtn.addEventListener('click', () => editDomaineActivite(container, profil, opts));

      const infoBtn = q('#cda-info-edit');
      if (infoBtn) infoBtn.addEventListener('click', () => editInfos(container, profil, opts));

      const nomBtn = q('#cda-nom-edit');
      if (nomBtn) nomBtn.addEventListener('click', () => editNom(container, profil, opts));

      const bioBtn = q('#cda-bio-edit');
      if (bioBtn) bioBtn.addEventListener('click', () => editBio(container, profil, opts));

      const ciBtn = q('#cda-ci-edit');
      if (ciBtn) ciBtn.addEventListener('click', () => editCentresInteret(container, profil, opts));

      const domaineBtn = q('#cda-domaine-edit');
      if (domaineBtn) domaineBtn.addEventListener('click', () => editDomaine(container, profil, opts));

      const publierBtn = q('#cda-publier-btn');
      if (publierBtn) publierBtn.addEventListener('click', () => window.Posts?.openModal());
    } else {
      // Boutons Demande / Message — widget partagé du site, uniquement pour un visiteur
      const zone = q('#cda-actions');
      if (zone && profil.id) {
        zone.innerHTML = `<span data-relation-user="${profil.id}" data-relation-nom="${esc([profil.prenom, profil.nom].filter(Boolean).join(' '))}" data-relation-origine="carte_diaspoactif" data-relation-classe="cda-btn"></span>`;
        if (window.initBoutonsRelation) window.initBoutonsRelation();
      }
    }

    // Publications (2026-09-23, demande explicite : "met le bouton créer une publication sur le
    // profil public") — même composant Posts (assets/posts.js) que le Fil d'actualité, publie
    // donc automatiquement aux deux endroits à la fois (une seule table fil_posts). Le tableau
    // profil.publications est déjà renvoyé par GET /api/profil/:id (utilisé ailleurs sur la
    // plateforme, voir profil-app.html) — pas de nouvelle route nécessaire pour l'affichage
    // initial ; window.CdaPublicationsRefresh() ne réinterroge que pour rafraîchir après un post.
    if (window.ReelsProfil && !troisCol) {
      const rb = document.getElementById('cda-reels-box');
      if (rb) { rb.style.display = 'none'; ReelsProfil.monter(document.getElementById('cda-reels-mount'), { auteurId: profil.id, estMoi: isOwner }).then(v => { if (v) rb.style.display = ''; }); }
    }
    /* Première publication proposée : seulement sur son propre profil, tant que le compte n'a rien publié et n'a pas écarté la proposition. */
    const cleMasque = 'da_premier_post_masque_' + profil.id;
    const lireMasque = () => { try { return localStorage.getItem(cleMasque) === '1'; } catch (e) { return false; } };
    function montrerPremierPost() {
      const zone = q('#cda-premier-post');
      if (!zone) return;
      if (!isOwner || (profil.publications || []).length || lireMasque() || !window.Posts) { zone.innerHTML = ''; return; }
      const texte = premierPostTexte(profil);
      zone.innerHTML = `<div class="cda-pp">
          <div class="cda-pp-t">✨ Votre première publication est prête</div>
          <p class="cda-pp-s">Construite à partir de votre profil. Relisez-la, modifiez-la comme vous voulez (texte, photo, titre…) puis publiez-la.</p>
          <div class="cda-pp-txt">${esc(texte)}</div>
          <div class="cda-pp-btns"><button type="button" class="cda-pp-go" id="cda-pp-go">✍️ Modifier et publier</button><button type="button" class="cda-pp-later" id="cda-pp-later">Plus tard</button></div>
        </div>`;
      zone.querySelector('#cda-pp-go').addEventListener('click', () => window.Posts.openModal(null, { contenu: texte, visibilite: 'public' }));
      zone.querySelector('#cda-pp-later').addEventListener('click', () => { try { localStorage.setItem(cleMasque, '1'); } catch (e) { /* sans stockage, la proposition revient au prochain affichage */ } zone.innerHTML = ''; });
    }
    if (window.Posts) {
      const peindreListe = () => {
        if (!document.getElementById('cda-publications-list')) return;
        const bio = window.Posts.bioCard ? window.Posts.bioCard(profil) : null;
        window.Posts.renderFeed(bio ? [bio, ...(profil.publications || [])] : (profil.publications || []), 'cda-publications-list');
      };
      peindreListe();
      montrerPremierPost();
      /* Profil d'une autre personne : « Afficher plus d'actualités » poursuit la liste de cette personne (page suivante de /profil/:id/publications). */
      let pagePub = 1;
      const bilanPlus = (pages) => {
        const ancien = document.getElementById('cda-pubs-plus'); if (ancien) ancien.remove();
        const liste = document.getElementById('cda-publications-list');
        if (!liste || !troisCol || isOwner || pagePub >= (pages || 1)) return;
        const b = document.createElement('button');
        b.id = 'cda-pubs-plus'; b.type = 'button'; b.className = 'cda-theme-btn'; b.textContent = 'Afficher plus d’actualités';
        b.style.cssText = 'display:block;width:100%;min-height:44px;margin-top:12px;justify-content:center;';
        b.onclick = async () => {
          b.disabled = true; b.textContent = 'Chargement…';
          try {
            const r = await window.api('GET', `/profil/${profil.id}/publications?page=${pagePub + 1}`);
            pagePub = r.page || (pagePub + 1);
            const vus = new Set((profil.publications || []).map(p => p.id));
            profil.publications = (profil.publications || []).concat((r.publications || []).filter(p => !vus.has(p.id)));
            peindreListe(); bilanPlus(r.pages);
          } catch (e) { b.disabled = false; b.textContent = 'Réessayer'; }
        };
        liste.insertAdjacentElement('afterend', b);
      };
      /* La liste de départ (profil.publications) est plus courte qu'une page : on repart de la page 1 complète pour que « Afficher plus » ne saute aucune publication. */
      if (troisCol && !isOwner) window.api('GET', `/profil/${profil.id}/publications?page=1`).then(r => { pagePub = r.page || 1; profil.publications = r.publications || profil.publications || []; peindreListe(); bilanPlus(r.pages); }).catch(() => { });
      window.CdaPublicationsRefresh = async () => {
        try {
          const r = await window.api('GET', `/profil/${profil.id}/publications`);
          profil.publications = r.publications || [];
          peindreListe();
          montrerPremierPost();
        } catch (e) { /* liste non rafraîchie, pas bloquant */ }
      };
    }
    if (modeAccueil) {
      const moi = Object.assign({}, opts.cu || {}, { id: profil.id });
      /* La bande de Reels occupe toute la largeur, AU-DESSUS des trois colonnes du profil (créée une seule fois, la carte se redessine à chaque modification). */
      let mReels = document.getElementById('cda-accueil-reels');
      if (!mReels) {
        const grille = container.closest('.pp-3col');
        if (grille && grille.parentElement) { mReels = document.createElement('div'); mReels.id = 'cda-accueil-reels'; grille.parentElement.insertBefore(mReels, grille); }
      }
      /* Boutons « Publier » et « Actualités » tout en haut (2026-11-30, demande explicite), au-dessus de la bande de Reels. */
      let mBtn = document.getElementById('cda-accueil-boutons');
      if (!mBtn && mReels && mReels.parentElement) { mBtn = document.createElement('div'); mBtn.id = 'cda-accueil-boutons'; mReels.parentElement.insertBefore(mBtn, mReels); }
      if (window.ProfilAccueil.monterBoutons) window.ProfilAccueil.monterBoutons(mBtn, { moi });
      window.ProfilAccueil.monterReels(mReels, { moi });
      window.ProfilAccueil.monterFil(document.getElementById('cda-accueil-hub'), { moi });
    }

    // Avis + droit de réponse (cahier des charges "Avis + droit de réponse") — même composant
    // que sur les profils Initiative/Organisme (profil-app.html), monté ici pour le rôle
    // utilisateur puisque ces profils contournent renderVisitorProfile().
    const avisMount = q('#cda-avis-mount');
    if (avisMount && window.AvisSection) {
      window.AvisSection.mount(avisMount, { profilId: profil.id, profilNom: nom, isOwner, isAdmin: !!opts.isAdmin, cu: opts.cu || null });
    }

    /* Point d'accroche (2026-10-09) : la carte se redessine à chaque modification ; la page hôte peut ainsi remettre en place, sur le NOUVEAU bandeau,
       les commandes qu'elle y a déplacées (voir pvzDeplacerCommandesBandeau, profil-app.html). */
    if (opts && typeof opts.apresRendu === 'function') { try { opts.apresRendu(container); } catch (e) { console.warn('[carte] apresRendu', e); } }
  }

  /* ── Modal d'édition générique, propre à la carte ── */
  function openCdaModal(titre, bodyHtml, onSave) {
    const ov = document.createElement('div');
    ov.className = 'cda-modal-bg';
    ov.innerHTML = `
      <div class="cda-modal">
        <h3>${titre}</h3>
        ${bodyHtml}
        <div class="cda-modal-err"></div>
        <div class="cda-modal-actions">
          <button type="button" class="cda-modal-cancel">Annuler</button>
          <button type="button" class="cda-modal-save">Enregistrer</button>
        </div>
      </div>`;
    document.body.appendChild(ov);
    ov.querySelector('.cda-modal-cancel').onclick = () => ov.remove();
    ov.querySelector('.cda-modal-save').onclick = async () => {
      const err = ov.querySelector('.cda-modal-err');
      err.style.display = 'none';
      try {
        await onSave(ov);
        ov.remove();
        /* Parcours « relance profil public » (assets/app.js) : la liste des points restants revient. */
        if (window.relanceProfilApresSauvegarde) window.relanceProfilApresSauvegarde();
      } catch (e) {
        err.textContent = e.message || 'Erreur.';
        err.style.display = 'block';
      }
    };
    return ov;
  }

  function editBannerStyle(container, profil, opts) {
    const actuel = profil.banner_url || BANNIERES_PRESET[0].id;
    const vignettes = BANNIERES_PRESET.map(b => `
      <button type="button" class="cda-style-swatch${b.id === actuel ? ' active' : ''}" data-style="${b.id}"
        style="background-image:url('${b.id}');" title="${esc(b.label)}">
        <span>${esc(b.label)}</span>
      </button>`).join('');
    const ov = openCdaModal('🎨 Thème de bandeaux',
      `<p style="font-size:12px;color:#64748b;margin:0 0 10px;">Choisissez le style de votre bandeau.</p>
       <div class="cda-style-grid">${vignettes}</div>`,
      async () => { /* la sélection sauvegarde et ferme elle-même, voir ci-dessous */ });
    // Le bouton « Enregistrer » du modal générique ne sert à rien ici : chaque vignette agit
    // seule au clic. « Annuler » reste en revanche nécessaire : c'était auparavant le seul
    // moyen de fermer la fenêtre qui disparaissait (aucun clic sur le fond n'était prévu),
    // obligeant à choisir un thème pour la refermer — bug réel signalé par un utilisateur.
    ov.querySelector('.cda-modal-save').style.display = 'none';
    ov.querySelectorAll('.cda-style-swatch').forEach(btn => {
      btn.addEventListener('click', async () => {
        try {
          await window.api('PUT', '/profil', { banner_url: btn.dataset.style });
          profil.banner_url = btn.dataset.style;
          ov.remove();
          render(container, profil, opts);
        } catch (e) { alert(e.message || 'Erreur.'); }
      });
    });
  }

  /* Corriger son prénom / nom (2026-10-08, demande explicite) — le mot de passe est exigé pour qu'on ne puisse pas
     modifier l'identité d'une autre personne depuis une session ouverte ; le titulaire reçoit une alerte
     (notification + e-mail). Voir POST /api/profil/nom (server/index.js). */
  function editNom(container, profil, opts) {
    openCdaModal('✏️ Corriger mon nom',
      `<p style="margin:0 0 10px;font-size:12.5px;color:#64748B;line-height:1.5;">Ce nom s'affiche sur votre profil, vos publications et vos messages. Pour protéger votre identité, votre mot de passe est demandé et vous recevrez une alerte par e-mail.</p>
       <label>Prénom</label><input id="cda-e-prenom" maxlength="60" autocomplete="given-name" value="${esc(profil.prenom||'')}">
       <label>Nom <span style="color:#2563EB">*</span></label><input id="cda-e-nom" maxlength="80" autocomplete="family-name" value="${esc(profil.nom||'')}">
       <label>Votre mot de passe <span style="color:#2563EB">*</span></label><input id="cda-e-mdp" type="password" autocomplete="current-password">
       <p style="margin:8px 0 0;font-size:11.5px;color:#94A3B8;">⚠️ 2 modifications maximum par période de 30 jours. Une identité vérifiée ne peut plus être modifiée en ligne.</p>`,
      async ov => {
        const nom = ov.querySelector('#cda-e-nom').value.trim();
        const mdp = ov.querySelector('#cda-e-mdp').value;
        if (!nom) throw new Error('Le nom est obligatoire.');
        if (!mdp) throw new Error('Saisissez votre mot de passe pour confirmer.');
        const r = await window.api('POST', '/profil/nom', { prenom: ov.querySelector('#cda-e-prenom').value, nom, mot_de_passe: mdp });
        profil.prenom = r.prenom; profil.nom = r.nom;
        render(container, profil, opts);
        if (typeof window.showToast === 'function') window.showToast('✅ Nom modifié — une alerte vous a été envoyée par e-mail.');
      });
  }

  function editInfos(container, profil, opts) {
    openCdaModal('🌍 Origine et résidence',
      `<label>Pays de résidence <span style="color:#2563EB">*</span></label><input id="cda-e-pays" value="${esc(profil.pays||'')}" placeholder="Ex : France">
       <label>Ville de résidence</label><input id="cda-e-ville" value="${esc(profil.ville||'')}" placeholder="Ex : Lyon">
       <label>Origine 1 <span style="color:#2563EB">*</span></label><input id="cda-e-o1" value="${esc(profil.origine1||'')}" placeholder="Ex : Côte d'Ivoire">
       <label>Origine 2 (facultatif)</label><input id="cda-e-o2" value="${esc(profil.origine2||'')}" placeholder="Ex : Sénégal">`,
      async ov => {
        const pays = ov.querySelector('#cda-e-pays').value.trim();
        const ville = ov.querySelector('#cda-e-ville').value.trim();
        const origine1 = ov.querySelector('#cda-e-o1').value.trim();
        const origine2 = ov.querySelector('#cda-e-o2').value.trim();
        if (!pays) throw new Error('Le pays de résidence est obligatoire.');
        if (!origine1) throw new Error("L'origine est obligatoire.");
        const r = await window.api('PUT', '/profil', { pays, ville, origine1, origine2 });
        Object.assign(profil, r.profil);
        render(container, profil, opts);
      });
  }

  function editBio(container, profil, opts) {
    const ov = openCdaModal('📝 Biographie',
      `<textarea id="cda-e-bio" rows="7" maxlength="800" placeholder="Parlez de vous en quelques lignes…">${esc(profil.bio||'')}</textarea>`,
      async ov => {
        const bio = ov.querySelector('#cda-e-bio').value.trim();
        const r = await window.api('PUT', '/profil', { bio });
        Object.assign(profil, r.profil);
        render(container, profil, opts);
      });
    if (window.RichEditor) RichEditor.attach('cda-e-bio', { placeholder: 'Parlez de vous en quelques lignes…', avance: true });
  }

  /* Centres d'intérêt : liste propre (sans doublon ni vide), 12 au plus, 40 caractères chacun. */
  const CI_MAX = 12;
  const CI_SUGGESTIONS = ['entrepreneuriat', 'investissement', 'emploi', 'formation', 'agriculture', 'santé', 'éducation', 'technologie', 'culture', 'sport', 'tourisme', 'bâtiment'];
  function ciListe(v) {
    const vus = new Set(), out = [];
    (Array.isArray(v) ? v : []).forEach(x => {
      const t = String(x == null ? '' : x).replace(/\s+/g, ' ').trim().slice(0, 40);
      const k = t.toLowerCase();
      if (t && !vus.has(k)) { vus.add(k); out.push(t); }
    });
    return out.slice(0, CI_MAX);
  }
  function ciMaj(t) { t = String(t || ''); return t.charAt(0).toUpperCase() + t.slice(1); }

  /* Première publication proposée (2026-10-18, demande explicite) : un compte qui n'a encore rien publié reçoit un brouillon bâti sur sa biographie,
     ses centres d'intérêt, ses compétences et son statut — il met le compte en valeur, dit l'envie de voir la suite de Diaspo'Actif et de s'y associer,
     et la disponibilité pour toute prise de contact. Aucune IA : un modèle de texte, 100 % modifiable dans l'éditeur de publication avant d'être publié.
     Formulations neutres (pas d'accord en genre : le profil n'a pas de champ sexe). */
  function listeFr(a) { return a.length <= 1 ? (a[0] || '') : a.slice(0, -1).join(', ') + ' et ' + a[a.length - 1]; }
  function premierPostTexte(profil) {
    const prenom = String(profil.prenom || '').trim();
    const plain = String(window.stripRichTags ? window.stripRichTags(profil.bio || '') : (profil.bio || '')).replace(/\s+/g, ' ').trim();
    /* Une phrase de la biographie, reprise telle quelle, uniquement si elle est écrite à la première personne et reste courte. */
    const phrase = (plain.match(/^.{20,200}?[.!?…](?=\s|$)/) || [''])[0].trim();
    const bioPhrase = /^(je|j['’]|mon|ma|mes)\b/i.test(phrase) ? phrase : '';
    const interets = ciListe(profil.centres_interet).filter(c => c.toLowerCase() !== 'autres').slice(0, 4).map(c => c.toLowerCase());
    const comps = (Array.isArray(profil.competences) ? profil.competences : []).map(c => String(c || '').replace(/\s+/g, ' ').trim()).filter(c => c && c.length <= 32).slice(0, 3);
    const parts = [];
    parts.push(prenom ? `Bonjour à toutes et à tous, je suis ${prenom} et je rejoins la dynamique Diaspo'Actif.` : `Bonjour à toutes et à tous, je rejoins la dynamique Diaspo'Actif.`);
    if (bioPhrase) parts.push(bioPhrase);
    const lignes = [];
    if (interets.length) lignes.push(`Mes centres d'intérêt : ${listeFr(interets)}.`);
    if (comps.length) lignes.push(`Mes compétences : ${listeFr(comps)}.`);
    if (profil.situation_pro === 'disponible' || profil.situation_pro === 'en_recherche') lignes.push(`Je suis actuellement disponible pour de nouvelles opportunités.`);
    if (lignes.length) parts.push(lignes.join(' '));
    parts.push(`J'ai hâte de découvrir la suite de ce qui se construit sur Diaspo'Actif et je souhaite prendre part à cette dynamique collective.`);
    parts.push(`Je reste disponible pour toute prise de contact : n'hésitez pas à m'écrire !`);
    parts.push(`#DiaspoActif #Diaspora`);
    return parts.join('\n\n');
  }

  function editCentresInteret(container, profil, opts) {
    let liste = ciListe(profil.centres_interet);
    const ov = openCdaModal('🎯 Centres d\'intérêt',
      `<p style="font-size:12px;color:#64748b;margin:0 0 10px;">Ajoutez-les un par un (jusqu'à ${CI_MAX}) : chacun apparaît dans sa propre cartouche. Ex : bâtiment / construction, nurserie, investissement.</p>
       <div class="cda-ci-edit"><input type="text" id="cda-ci-input" maxlength="40" placeholder="Un centre d'intérêt…" autocomplete="off"><button type="button" class="cda-ci-add" id="cda-ci-add">Ajouter</button></div>
       <div class="cda-ci" id="cda-ci-liste"></div>
       <div class="cda-muted" style="margin-top:12px;">Suggestions (un clic pour ajouter)</div>
       <div class="cda-ci-sug" id="cda-ci-sug"></div>`,
      async () => {
        const r = await window.api('PUT', '/profil', { centres_interet: liste });
        if (r && r.profil) Object.assign(profil, r.profil); else profil.centres_interet = liste;
        render(container, profil, opts);
      });
    const input = ov.querySelector('#cda-ci-input'), box = ov.querySelector('#cda-ci-liste'), sug = ov.querySelector('#cda-ci-sug');
    const dessiner = () => {
      box.innerHTML = liste.length
        ? liste.map((c, i) => `<span class="cda-ci-item"><span class="cda-ci-n">${i + 1}</span>${esc(ciMaj(c))}<button type="button" class="cda-ci-x" data-i="${i}" aria-label="Retirer ${esc(c)}">×</button></span>`).join('')
        : '<span class="cda-muted">Aucun centre d\'intérêt pour l\'instant.</span>';
      box.querySelectorAll('.cda-ci-x').forEach(b => b.onclick = () => { liste.splice(Number(b.dataset.i), 1); dessiner(); });
      const pris = new Set(liste.map(x => x.toLowerCase()));
      sug.innerHTML = CI_SUGGESTIONS.filter(x => !pris.has(x)).map(x => `<button type="button" data-s="${esc(x)}">+ ${esc(ciMaj(x))}</button>`).join('');
      sug.querySelectorAll('button').forEach(b => b.onclick = () => ajouter(b.dataset.s));
    };
    const ajouter = txt => {
      /* une virgule colle plusieurs centres d'intérêt d'un coup : on les sépare */
      const avant = liste.length;
      liste = ciListe(liste.concat(String(txt).split(',')));
      if (liste.length === avant && String(txt).trim() && avant >= CI_MAX) alert('Vous pouvez indiquer ' + CI_MAX + ' centres d\'intérêt au plus.');
      input.value = ''; dessiner(); input.focus();
    };
    ov.querySelector('#cda-ci-add').onclick = () => { if (input.value.trim()) ajouter(input.value); };
    input.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); if (input.value.trim()) ajouter(input.value); } });
    dessiner(); input.focus();
  }

  function editDomaine(container, profil, opts) {
    openCdaModal('🧰 Compétences',
      `<p style="font-size:12px;color:#64748b;margin:0;">Séparez chaque compétence par une virgule.</p>
       <textarea id="cda-e-comp" rows="3" placeholder="Ex : Entrepreneuriat, Innovation, Développement durable">${esc((Array.isArray(profil.competences)?profil.competences:[]).join(', '))}</textarea>`,
      async ov => {
        const competences = ov.querySelector('#cda-e-comp').value.split(',').map(s => s.trim()).filter(Boolean);
        const r = await window.api('PUT', '/profil', { competences });
        Object.assign(profil, r.profil);
        render(container, profil, opts);
      });
  }

  /* Domaine d'activité (2026-09-22, demande explicite, capture à l'appui) — réutilise
     intégralement le champ déjà existant côté serveur (PUT /api/profil, domaine_principal/
     sous_domaine_1/sous_domaine_2, "Paramètres du compte" du 2026-09-04) et la taxonomie
     partagée assets/domaines-activite.js (inscription.html, parametres-compte.html, annuaire) —
     seul un raccourci manquait directement sur la carte de profil. */
  function editDomaineActivite(container, profil, opts) {
    const options = window.domaineActiviteOptionsHTML ? window.domaineActiviteOptionsHTML(profil.domaine_principal) : '';
    const ov = openCdaModal('🏷️ Domaine d\'activité',
      `<div style="margin-bottom:12px;">
         <label style="font-size:12.5px;font-weight:700;display:block;margin-bottom:4px;">Domaine principal</label>
         <select id="cda-e-domaine-principal" style="width:100%;box-sizing:border-box;">
           <option value="">— Aucun —</option>
           ${options}
         </select>
       </div>
       <div style="margin-bottom:10px;">
         <label style="font-size:12.5px;font-weight:700;display:block;margin-bottom:4px;">Sous-domaine 1</label>
         <input type="text" id="cda-e-sous-domaine-1" style="width:100%;box-sizing:border-box;" placeholder="Ex : Transit France – Côte d'Ivoire" value="${esc(profil.sous_domaine_1 || '')}">
       </div>
       <div>
         <label style="font-size:12.5px;font-weight:700;display:block;margin-bottom:4px;">Sous-domaine 2 <span style="font-weight:400;color:#64748b;">(facultatif)</span></label>
         <input type="text" id="cda-e-sous-domaine-2" style="width:100%;box-sizing:border-box;" placeholder="Facultatif" value="${esc(profil.sous_domaine_2 || '')}">
       </div>`,
      async ov2 => {
        const domaine_principal = ov2.querySelector('#cda-e-domaine-principal').value;
        const sous_domaine_1 = ov2.querySelector('#cda-e-sous-domaine-1').value.trim();
        const sous_domaine_2 = ov2.querySelector('#cda-e-sous-domaine-2').value.trim();
        const r = await window.api('PUT', '/profil', { domaine_principal, sous_domaine_1, sous_domaine_2 });
        Object.assign(profil, r.profil);
        render(container, profil, opts);
      });
    if (window.wireSousDomaineSuggestions) {
      window.wireSousDomaineSuggestions(
        ov.querySelector('#cda-e-domaine-principal'),
        [ov.querySelector('#cda-e-sous-domaine-1'), ov.querySelector('#cda-e-sous-domaine-2')]
      );
    }
  }

  /* Ouvre directement le formulaire demandé par l'affiche « Remplissez votre profil public »
     (?completer=residence|origine|domaine), étendu (2026-10-08, blocage des affiliations tant que
     le profil n'est pas assez rempli) aux clés du système de complétude (server/completude.js,
     CRITERES.utilisateur) qui ont un éditeur sur cette carte : 'bio' et 'competences'. Les autres
     clés de ce même système (titre_pro, experiences, centres_interet, publics_json, besoins_json,
     realisations_json, services_perso, reseaux_json, annee_debut) n'ont aujourd'hui aucun
     formulaire sur cette carte — appelant retombe alors sur un simple défilement + le libellé du
     champ manquant plutôt que d'appeler une fonction inexistante (voir profil-app.html, le bloc
     ?completer=champ qui pilote cet appel). */
  function completer(container, profil, opts, cle, label) {
    if (cle === 'photo') {
      /* Le sélecteur de fichier d'un navigateur ne s'ouvre que sur un clic RÉEL de la personne :
         on ne peut pas l'ouvrir tout seul à l'arrivée. Petite fenêtre avec un vrai bouton. */
      const ov = openCdaModal('📷 Votre photo de profil',
        `<p style="font-size:13.5px;line-height:1.5;margin:0 0 12px;">Une photo de vous rend votre profil bien plus humain et facilite la mise en relation.</p>
         <button type="button" class="cda-modal-save" id="cda-choisir-photo" style="width:100%;">📷 Choisir ma photo</button>`,
        async () => {});
      const actions = ov.querySelector('.cda-modal-actions');
      if (actions) actions.style.display = 'none';
      ov.querySelector('#cda-choisir-photo').addEventListener('click', async () => {
        const url = await window.pickAndUpload('avatar', { maxW: 500, maxH: 500 });
        if (!url) return;
        profil.photo_url = url;
        ov.remove();
        render(container, profil, opts);
      });
      return;
    }
    if (cle === 'domaine') editDomaineActivite(container, profil, opts);
    else if (cle === 'bio') editBio(container, profil, opts);
    else if (cle === 'competences') editDomaine(container, profil, opts);
    else if (cle === 'centres_interet') editCentresInteret(container, profil, opts);
    else if (cle === 'titre_pro') editTitrePro(container, profil, opts);
    else if (cle === 'experiences') editExperience(container, profil, opts);
    else if (cle === 'reseaux_json') editReseaux(container, profil, opts);
    else if (cle === 'publics_json') editPublics(container, profil, opts);
    else if (cle === 'besoins_json') editBesoins(container, profil, opts);
    else if (cle === 'realisations_json') editRealisations(container, profil, opts);
    else if (cle === 'services_perso') editServices(container, profil, opts);
    else if (cle === 'annee_debut') editAnneeDebut(container, profil, opts);
    else if (cle === 'residence' || cle === 'origine') editInfos(container, profil, opts);
    else signalerAFaire(label);
  }

  /* ── Formulaires « liste de contrôle du profil public » (2026-10-12, demande explicite : « quand je clique sur Remplir, ça me renvoie sur la
     page de mon profil mais pas sur l'endroit où je dois remplir précisément »). Chaque ligne de la liste ouvre maintenant SON formulaire. ── */
  function signalerAFaire(label) { if (label && typeof window.showToast === 'function') window.showToast('📝 À compléter : ' + label, 'info', 5000); }

  function editTitrePro(container, profil, opts) {
    openCdaModal('💼 Titre professionnel',
      `<p style="font-size:12px;color:#64748b;margin:0 0 8px;">Votre métier ou votre fonction, en quelques mots.</p>
       <input type="text" id="cda-e-titre" maxlength="80" placeholder="Ex : Ingénieure agronome · Consultant en export" value="${esc(profil.titre_pro || '')}">`,
      async ov => {
        const titre_pro = ov.querySelector('#cda-e-titre').value.trim();
        if (!titre_pro) throw new Error('Indiquez votre titre professionnel.');
        const r = await window.api('PUT', '/profil', { titre_pro });
        if (r && r.profil) Object.assign(profil, r.profil); else profil.titre_pro = titre_pro;
        render(container, profil, opts);
      });
    setTimeout(() => { const i = document.getElementById('cda-e-titre'); if (i) i.focus(); }, 60);
  }

  /* Ajoute UNE expérience à la liste existante (la route PUT /api/profil remplace tout le tableau : on repart de l'existant). */
  function editExperience(container, profil, opts) {
    openCdaModal('💼 Ajouter une expérience',
      `<label>Titre du poste *</label><input type="text" id="cda-x-titre" placeholder="Ex : Responsable commercial">
       <label>Entreprise / organisation *</label><input type="text" id="cda-x-ent" placeholder="Ex : Association Diaspora Plus">
       <label>Lieu</label><input type="text" id="cda-x-lieu" placeholder="Ex : Lyon, France">
       <div style="display:flex;gap:10px;"><div style="flex:1"><label>Début (AAAA-MM)</label><input type="text" id="cda-x-deb" placeholder="2022-01"></div>
       <div style="flex:1"><label>Fin (AAAA-MM)</label><input type="text" id="cda-x-fin" placeholder="2024-06"></div></div>
       <label style="display:flex;align-items:center;gap:8px;font-weight:600;margin-top:10px;"><input type="checkbox" id="cda-x-act" style="width:auto" onchange="document.getElementById('cda-x-fin').disabled=this.checked"> Poste actuel</label>
       <label>Description</label><textarea id="cda-x-desc" rows="3"></textarea>`,
      async ov => {
        const v = s => ov.querySelector(s).value.trim();
        const titre = v('#cda-x-titre'), entreprise = v('#cda-x-ent');
        if (!titre || !entreprise) throw new Error('Le titre du poste et l\'organisation sont obligatoires.');
        const actuel = ov.querySelector('#cda-x-act').checked;
        const nouvelle = { titre, entreprise, lieu: v('#cda-x-lieu'), debut: v('#cda-x-deb'), fin: actuel ? '' : v('#cda-x-fin'), actuel, description: v('#cda-x-desc') };
        const experiences = (Array.isArray(profil.experiences) ? profil.experiences : []).concat([nouvelle]);
        const r = await window.api('PUT', '/profil', { experiences });
        if (r && r.profil) Object.assign(profil, r.profil); else profil.experiences = experiences;
        render(container, profil, opts);
      });
    setTimeout(() => { const i = document.getElementById('cda-x-titre'); if (i) i.focus(); }, 60);
  }

  function editReseaux(container, profil, opts) {
    const r0 = profil.reseaux_sociaux || {};
    const champs = [['site_web', 'Site web'], ['linkedin', 'LinkedIn'], ['instagram', 'Instagram'], ['facebook', 'Facebook'], ['x', 'X / Twitter'], ['youtube', 'YouTube']];
    openCdaModal('🌐 Réseaux & liens',
      `<p style="font-size:12px;color:#64748b;margin:0 0 4px;">Renseignez au moins un lien (adresse complète).</p>` +
      champs.map(([k, l]) => `<label>${l}</label><input type="text" id="cda-r-${k}" placeholder="https://…" value="${esc(r0[k] || '')}">`).join(''),
      async ov => {
        const reseaux = {};
        champs.forEach(([k]) => { const v = ov.querySelector('#cda-r-' + k).value.trim(); if (v) reseaux[k] = v; });
        if (!Object.keys(reseaux).length) throw new Error('Indiquez au moins un lien.');
        /* Deux colonnes coexistent : users.reseaux_sociaux (affichée sur le profil, route /reseaux-sociaux) et users.reseaux_json (celle que
           compte la liste de contrôle et le pourcentage du profil, route /profil-public). On écrit les deux pour que l'élément soit coché ET affiché. */
        await window.api('PUT', '/profil/reseaux-sociaux', { reseaux });
        await window.api('PUT', '/profil/profil-public', { reseaux });
        profil.reseaux_sociaux = reseaux;
        render(container, profil, opts);
      });
    setTimeout(() => { const i = document.getElementById('cda-r-linkedin'); if (i) i.focus(); }, 60);
  }

  /* Publics visés, besoins, réalisations, services, année de début : leurs éditeurs n'existent que dans la vue « initiative » de la page
     (window.ppEditSection n'est pas chargé pour un compte utilisateur) → formulaires propres à cette carte. Enregistrement : PUT /api/profil/profil-public. */
  const PUBLICS_PRESETS = ['Diaspora', 'Entrepreneurs', 'Étudiants', 'Associations', 'Collectivités', 'Jeunes', 'Femmes', 'Agriculteurs', 'Professionnels', 'Familles'];
  const BESOINS_PRESETS = ['un emploi', 'des partenaires', 'des investisseurs', 'des clients', 'une mission', 'du mentorat', 'des collaborateurs', 'un stage'];

  function editListePills(container, profil, opts, cfg) {
    const actuels = Array.isArray(profil[cfg.champ]) ? profil[cfg.champ] : [];
    const pill = p => `<label style="display:inline-flex;align-items:center;gap:6px;margin:0 6px 8px 0;padding:6px 12px;border:1.5px solid ${actuels.includes(p) ? '#4F46E5' : '#CBD5E1'};border-radius:99px;font-size:12.5px;font-weight:600;cursor:pointer;">
        <input type="checkbox" class="cda-pl" value="${esc(p)}" style="width:auto;margin:0" ${actuels.includes(p) ? 'checked' : ''}> ${esc(p)}</label>`;
    openCdaModal(cfg.titre,
      `<p style="font-size:12px;color:#64748b;margin:0 0 10px;">${cfg.aide}</p>
       <div>${cfg.presets.map(pill).join('')}</div>
       <label>Autres (séparés par des virgules)</label>
       <input type="text" id="cda-pl-autre" value="${esc(actuels.filter(a => !cfg.presets.includes(a)).join(', '))}">`,
      async ov => {
        const cochees = [...ov.querySelectorAll('.cda-pl:checked')].map(c => c.value);
        const autres = ov.querySelector('#cda-pl-autre').value.split(',').map(s => s.trim()).filter(Boolean);
        const liste = [...new Set(cochees.concat(autres))];
        if (!liste.length) throw new Error('Choisissez ou saisissez au moins un élément.');
        await window.api('PUT', '/profil/profil-public', { [cfg.cle]: liste });
        profil[cfg.champ] = liste;
        render(container, profil, opts);
      });
  }
  function editPublics(container, profil, opts) {
    editListePills(container, profil, opts, { titre: '🎯 Les publics que vous visez', aide: 'Les personnes ou structures que vous accompagnez ou auxquelles vous vous adressez.', presets: PUBLICS_PRESETS, champ: 'publics', cle: 'publics' });
  }
  function editBesoins(container, profil, opts) {
    editListePills(container, profil, opts, { titre: '🤝 Ce que vous recherchez', aide: 'Partenaires, financement, compétences, emploi…', presets: BESOINS_PRESETS, champ: 'besoins', cle: 'besoins' });
  }
  function editRealisations(container, profil, opts) {
    const reals = Array.isArray(profil.realisations) ? profil.realisations : [];
    openCdaModal('📂 Vos réalisations',
      `<p style="font-size:12px;color:#64748b;margin:0 0 8px;">Une par ligne, au format : <em>Titre | Année</em> (l'année est facultative).</p>
       <textarea id="cda-real" rows="6" placeholder="Ex : Ouverture d'une école à Bouaké | 2023">${esc(reals.map(r => r.titre + (r.annee ? ' | ' + r.annee : '')).join('\n'))}</textarea>`,
      async ov => {
        const realisations = ov.querySelector('#cda-real').value.split('\n').map(l => l.trim()).filter(Boolean).map(l => { const [titre, annee] = l.split('|').map(s => s.trim()); return annee ? { titre, annee } : { titre }; });
        if (!realisations.length) throw new Error('Indiquez au moins une réalisation.');
        await window.api('PUT', '/profil/profil-public', { realisations });
        profil.realisations = realisations;
        render(container, profil, opts);
      });
  }
  function editServices(container, profil, opts) {
    openCdaModal('💼 Les services que vous proposez',
      `<p style="font-size:12px;color:#64748b;margin:0 0 8px;">Conseil, formation, accompagnement… quelques lignes suffisent.</p>
       <textarea id="cda-serv" rows="5">${esc(String(profil.services_perso || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim())}</textarea>`,
      async ov => {
        const services_perso = ov.querySelector('#cda-serv').value.trim();
        if (!services_perso) throw new Error('Décrivez au moins un service.');
        await window.api('PUT', '/profil/profil-public', { services_perso });
        profil.services_perso = services_perso;
        render(container, profil, opts);
      });
  }
  function editAnneeDebut(container, profil, opts) {
    openCdaModal('📅 Année de début d\'activité',
      `<p style="font-size:12px;color:#64748b;margin:0 0 8px;">L'année où vous avez commencé votre activité.</p>
       <input type="number" id="cda-annee" min="1950" max="2100" placeholder="Ex : 2018" value="${esc(profil.annee_debut || '')}">`,
      async ov => {
        const annee = parseInt(ov.querySelector('#cda-annee').value, 10);
        if (!annee || annee < 1950 || annee > 2100) throw new Error('Indiquez une année valide (entre 1950 et 2100).');
        await window.api('PUT', '/profil/profil-public', { annee_debut: annee });
        profil.annee_debut = annee;
        render(container, profil, opts);
      });
    setTimeout(() => { const i = document.getElementById('cda-annee'); if (i) i.focus(); }, 60);
  }

  window.CarteDiaspoActif = { render, completer };
})();
