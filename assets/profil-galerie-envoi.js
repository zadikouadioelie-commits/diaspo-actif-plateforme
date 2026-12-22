/* ═══════════════════════════════════════════════════════════════════════════
   assets/profil-galerie-envoi.js — Ajouter des photos et des vidéos à la galerie d'un profil
   (2026-12-19, demande explicite : « une option de téléchargement de fichiers directement depuis l'ordinateur,
   des images et des vidéos pour constituer la galerie, avec titre et légende »).

   Remplace l'ancienne boîte « URL de la photo (image) » : on choisit (ou glisse) un ou plusieurs fichiers de son
   ordinateur ; chacun reçoit son titre et sa légende ; l'envoi se fait fichier par fichier avec une barre d'avancement.
     • Photos  : réduites dans le navigateur (l'hébergeur refuse tout envoi > 4,5 Mo) puis envoyées par uploadMedia(…, 'post')
                 (assets/upload-media.js) → hébergement d'images Bunny.
     • Vidéos  : MP4 / MOV, envoi DIRECT du navigateur vers Bunny Stream (assets/reels-upload.js, usage « galerie » : règles
                 de durée, de poids et de définition fixées par le serveur, server/reels-upload.js).
     • Un lien d'image reste possible (champ en bas) pour ne rien retirer à ce qui existait.
   Aucun contenu n'est enregistré ici : à la fin, onTerminer(items) reçoit les éléments réussis
   ({ id, url, titre, caption, type: 'image' | 'video', miniature? }) et la page les enregistre dans le profil.

   Utilisation : GalerieEnvoi.ouvrir({ maxRestant: 60, onTerminer: async items => { … } })
   ═══════════════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';
  const MAX_FICHIERS = 20;                       // par ouverture de la fenêtre
  const MAX_PHOTO_BRUTE = 40 * 1024 * 1024;      // photo d'origine : très large, seul le résultat réduit compte
  const MAX_PHOTO_ENVOI = 4.4 * 1024 * 1024;     // plafond de l'hébergeur (4,5 Mo) avec une marge
  const TYPES_PHOTO = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
  const TYPES_VIDEO = ['video/mp4', 'video/quicktime'];
  const ACCEPT = 'image/jpeg,image/png,image/webp,image/gif,video/mp4,video/quicktime,.mp4,.mov,.jpg,.jpeg,.png,.webp,.gif';

  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const mo = o => o < 1048576 ? Math.max(1, Math.round(o / 1024)) + ' Ko' : (o / 1048576 >= 10 ? Math.round(o / 1048576) : Math.round(o / 104857.6) / 10) + ' Mo';

  function styles() {
    if (document.getElementById('pge-styles')) return;
    const st = document.createElement('style'); st.id = 'pge-styles';
    st.textContent = `
      .pge-fond{position:fixed;inset:0;background:rgba(5,8,20,.72);z-index:2147483000;display:flex;align-items:center;justify-content:center;padding:16px;}
      .pge-boite{background:#0F1730;color:#F4EFE2;border:1px solid rgba(227,192,110,.28);border-radius:16px;width:100%;max-width:640px;max-height:92vh;display:flex;flex-direction:column;box-shadow:0 24px 60px rgba(0,0,0,.5);font-family:inherit;}
      .pge-tete{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:16px 18px 10px;}
      .pge-tete h3{margin:0;font-size:17px;font-weight:800;color:#E3C06E;}
      .pge-x{background:transparent;border:0;color:#F4EFE2;font-size:22px;line-height:1;cursor:pointer;padding:6px 10px;border-radius:8px;}
      .pge-x:hover{background:rgba(255,255,255,.08);}
      .pge-corps{padding:4px 18px 8px;overflow-y:auto;}
      .pge-zone{border:2px dashed rgba(227,192,110,.45);border-radius:12px;padding:18px 14px;text-align:center;cursor:pointer;background:rgba(227,192,110,.05);transition:background .15s,border-color .15s;}
      .pge-zone:hover,.pge-zone.survol{background:rgba(227,192,110,.12);border-color:#E3C06E;}
      .pge-zone b{display:block;font-size:14px;margin-bottom:4px;}
      .pge-zone span{font-size:12px;color:#B9B3A3;}
      .pge-liste{display:flex;flex-direction:column;gap:10px;margin-top:12px;}
      .pge-ligne{display:grid;grid-template-columns:84px 1fr auto;gap:10px;align-items:start;background:rgba(255,255,255,.04);border:1px solid rgba(255,255,255,.1);border-radius:12px;padding:10px;}
      .pge-ligne.ko{border-color:#E5646A;}
      .pge-ligne.ok{border-color:#3DB27A;}
      .pge-vig{width:84px;height:84px;border-radius:9px;overflow:hidden;background:#1B2547;position:relative;display:flex;align-items:center;justify-content:center;font-size:26px;}
      .pge-vig img,.pge-vig video{width:100%;height:100%;object-fit:cover;display:block;}
      .pge-vig i{position:absolute;right:4px;bottom:4px;background:rgba(0,0,0,.65);color:#fff;font-style:normal;font-size:10px;padding:1px 6px;border-radius:9px;}
      .pge-champs{display:flex;flex-direction:column;gap:6px;min-width:0;}
      .pge-champs input{width:100%;box-sizing:border-box;background:#0B1226;color:#F4EFE2;border:1px solid rgba(255,255,255,.18);border-radius:8px;padding:7px 9px;font-size:13px;font-family:inherit;}
      .pge-fond .pge-champs input,.pge-fond .pge-lien input{background:#0B1226 !important;color:#F4EFE2 !important;-webkit-text-fill-color:#F4EFE2 !important;border:1px solid rgba(255,255,255,.22) !important;box-shadow:none !important;}
      .pge-fond .pge-champs input::placeholder,.pge-fond .pge-lien input::placeholder{color:#8F89A0 !important;-webkit-text-fill-color:#8F89A0 !important;opacity:1;}
      .pge-champs input:focus{outline:2px solid #E3C06E;outline-offset:1px;}
      .pge-nom{font-size:11.5px;color:#B9B3A3;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
      .pge-etat{font-size:12px;color:#B9B3A3;min-height:16px;}
      .pge-ligne.ko .pge-etat{color:#FF9A9F;font-weight:600;}
      .pge-ligne.ok .pge-etat{color:#6FD6A0;font-weight:600;}
      .pge-barre{height:5px;border-radius:5px;background:rgba(255,255,255,.12);overflow:hidden;display:none;}
      .pge-barre div{height:100%;width:0;background:#E3C06E;transition:width .2s;}
      .pge-ret{background:transparent;border:0;color:#B9B3A3;cursor:pointer;font-size:17px;padding:4px 8px;border-radius:8px;}
      .pge-ret:hover{background:rgba(255,255,255,.1);color:#fff;}
      .pge-lien{display:flex;gap:8px;margin-top:14px;}
      .pge-lien input{flex:1;min-width:0;background:#0B1226;color:#F4EFE2;border:1px solid rgba(255,255,255,.18);border-radius:8px;padding:8px 10px;font-size:13px;font-family:inherit;}
      .pge-btn{border:0;border-radius:10px;padding:9px 16px;font-size:13.5px;font-weight:800;cursor:pointer;font-family:inherit;}
      .pge-btn.second{background:rgba(255,255,255,.1);color:#F4EFE2;}
      .pge-btn.prim{background:linear-gradient(135deg,#F5D061,#C9971C);color:#2A1C00;}
      .pge-btn:disabled{opacity:.5;cursor:not-allowed;}
      .pge-pied{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:12px 18px 16px;border-top:1px solid rgba(255,255,255,.08);flex-wrap:wrap;}
      .pge-bilan{font-size:12.5px;color:#B9B3A3;flex:1;min-width:140px;}
      @media (max-width:520px){.pge-ligne{grid-template-columns:64px 1fr auto;}.pge-vig{width:64px;height:64px;}}
      @media (prefers-reduced-motion:reduce){.pge-barre div,.pge-zone{transition:none;}}
    `;
    document.head.appendChild(st);
  }

  /* Réduit une photo pour passer sous le plafond de l'hébergeur ; renvoie un File ou lève une erreur claire. */
  async function preparerPhoto(file) {
    if (file.size > MAX_PHOTO_BRUTE) throw new Error('Photo trop lourde (' + mo(file.size) + ', maximum 40 Mo).');
    let f = file;
    if (typeof reduirePourEnvoi === 'function') f = await reduirePourEnvoi(file, MAX_PHOTO_ENVOI);
    else if (typeof compressIfImage === 'function') f = await compressIfImage(file, 1600, 1600, 0.85);
    if (f.size > MAX_PHOTO_ENVOI) throw new Error('Photo encore trop lourde après réduction (' + mo(f.size) + '). Choisissez une photo plus légère.');
    return f;
  }

  function ouvrir(opts) {
    opts = opts || {};
    styles();
    const maxRestant = Number.isFinite(opts.maxRestant) ? opts.maxRestant : 60;
    const lignes = [];            // { id, file|null, lien|null, type, titre, caption, el, etat }
    let envoiEnCours = false, serial = 0;

    const fond = document.createElement('div'); fond.className = 'pge-fond';
    fond.innerHTML = `
      <div class="pge-boite" role="dialog" aria-modal="true" aria-labelledby="pge-titre">
        <div class="pge-tete"><h3 id="pge-titre">🖼 Ajouter à ma galerie</h3><button type="button" class="pge-x" aria-label="Fermer">×</button></div>
        <div class="pge-corps">
          <div class="pge-zone" tabindex="0" role="button" aria-label="Choisir des photos ou des vidéos sur cet appareil">
            <b>📁 Choisir des photos ou des vidéos sur cet appareil</b>
            <span>ou glissez-les ici · photos JPG, PNG, WebP, GIF · vidéos MP4 ou MOV (5 min et 500 Mo au plus)</span>
          </div>
          <input type="file" id="pge-fichiers" multiple accept="${ACCEPT}" hidden>
          <div class="pge-liste" id="pge-liste"></div>
          <div class="pge-lien"><input id="pge-lien" type="url" placeholder="Ou collez l'adresse d'une image (https://…)" aria-label="Adresse d'une image"><button type="button" class="pge-btn second" id="pge-lien-ok">Ajouter le lien</button></div>
        </div>
        <div class="pge-pied"><div class="pge-bilan" id="pge-bilan" aria-live="polite">Aucun fichier choisi.</div>
          <button type="button" class="pge-btn second" id="pge-annuler">Annuler</button>
          <button type="button" class="pge-btn prim" id="pge-valider" disabled>Ajouter à la galerie</button></div>
      </div>`;
    document.body.appendChild(fond);
    const $ = s => fond.querySelector(s);
    const liste = $('#pge-liste'), input = $('#pge-fichiers'), btnOk = $('#pge-valider'), bilan = $('#pge-bilan');

    function fermer() { if (envoiEnCours && !confirm('Un envoi est en cours. Fermer quand même ?')) return; lignes.forEach(l => l.apercuUrl && URL.revokeObjectURL(l.apercuUrl)); document.removeEventListener('keydown', surTouche, true); fond.remove(); }
    function surTouche(e) { if (e.key === 'Escape') { e.stopPropagation(); fermer(); } }
    document.addEventListener('keydown', surTouche, true);
    fond.addEventListener('mousedown', e => { if (e.target === fond) fermer(); });
    $('.pge-x').onclick = fermer; $('#pge-annuler').onclick = fermer;

    function maj() {
      const aEnvoyer = lignes.filter(l => l.etat !== 'ok' && l.etat !== 'refuse').length;
      btnOk.disabled = envoiEnCours || !aEnvoyer;
      btnOk.textContent = aEnvoyer > 1 ? 'Ajouter ' + aEnvoyer + ' éléments' : 'Ajouter à la galerie';
      const faits = lignes.filter(l => l.etat === 'ok').length;
      bilan.textContent = !lignes.length ? 'Aucun fichier choisi.' : (faits ? faits + ' ajouté(s) · ' : '') + aEnvoyer + ' à envoyer';
    }
    function etat(l, texte, classe, pct) {
      const e = l.el.querySelector('.pge-etat'), b = l.el.querySelector('.pge-barre');
      e.textContent = texte || ''; l.el.classList.remove('ko', 'ok'); if (classe) l.el.classList.add(classe);
      b.style.display = pct == null ? 'none' : 'block'; if (pct != null) b.firstElementChild.style.width = Math.max(0, Math.min(100, pct)) + '%';
    }

    function ajouterLigne(l) {
      l.id = 'g' + Date.now().toString(36) + (++serial);
      const vid = l.type === 'video';
      if (l.file && l.type !== 'autre') l.apercuUrl = URL.createObjectURL(l.file);
      const el = document.createElement('div'); el.className = 'pge-ligne';
      el.innerHTML = `
        <div class="pge-vig">${l.file
          ? (vid ? `<video src="${l.apercuUrl}#t=0.5" preload="metadata" muted playsinline></video><i>▶ vidéo</i>` : (l.type === 'autre' ? '📄' : `<img src="${l.apercuUrl}" alt="">`))
          : `<img src="${esc(l.lien)}" alt="" onerror="this.replaceWith(document.createTextNode('🖼'))">`}</div>
        <div class="pge-champs">
          <div class="pge-nom">${esc(l.file ? l.file.name + ' · ' + mo(l.file.size) : l.lien)}</div>
          <input class="pge-titre" maxlength="120" placeholder="Titre (facultatif)" aria-label="Titre">
          <input class="pge-legende" maxlength="500" placeholder="Légende (facultatif)" aria-label="Légende">
          <div class="pge-barre"><div></div></div>
          <div class="pge-etat"></div>
        </div>
        <button type="button" class="pge-ret" aria-label="Retirer" title="Retirer">✕</button>`;
      l.el = el; liste.appendChild(el); lignes.push(l);
      el.querySelector('.pge-ret').onclick = () => { if (envoiEnCours) return; l.apercuUrl && URL.revokeObjectURL(l.apercuUrl); lignes.splice(lignes.indexOf(l), 1); el.remove(); maj(); };
      maj();
    }

    async function ajouterFichiers(fichiers) {
      for (const f of Array.from(fichiers)) {
        if (lignes.length >= MAX_FICHIERS) { alert('Vous pouvez choisir ' + MAX_FICHIERS + ' fichiers à la fois au maximum.'); break; }
        if (lignes.filter(l => l.etat !== 'refuse').length >= maxRestant) { alert('Votre galerie est pleine (' + (maxRestant) + ' éléments de plus au maximum).'); break; }
        const ext = (String(f.name).split('.').pop() || '').toLowerCase();
        const t = String(f.type || '').toLowerCase();
        const photo = TYPES_PHOTO.includes(t) || (!t && ['jpg', 'jpeg', 'png', 'webp', 'gif'].includes(ext));
        const video = TYPES_VIDEO.includes(t) || (!t && ['mp4', 'mov'].includes(ext));
        const l = { file: f, lien: null, type: video ? 'video' : (photo ? 'image' : 'autre'), etat: 'attente' };
        ajouterLigne(l);
        if (!photo && !video) { l.etat = 'refuse'; etat(l, 'Format non pris en charge (photo JPG/PNG/WebP/GIF ou vidéo MP4/MOV).', 'ko'); maj(); continue; }
        if (video) {                    // contrôle immédiat (durée, poids, définition) — le serveur recontrôle après l'envoi
          if (!window.ReelsUpload) { l.etat = 'refuse'; etat(l, 'L’envoi de vidéos n’est pas disponible sur cette page.', 'ko'); maj(); continue; }
          etat(l, 'Vérification de la vidéo…');
          try {
            const cfg = await window.ReelsUpload.config('galerie');
            if (cfg && cfg.actif === false) { l.etat = 'refuse'; etat(l, 'L’envoi de vidéos n’est pas encore activé sur la plateforme.', 'ko'); maj(); continue; }
            const d = await window.ReelsUpload.inspecter(f, 'galerie');
            if (!d.ok) { l.etat = 'refuse'; etat(l, d.erreur, 'ko'); maj(); continue; }
          } catch (e) { /* contrôle impossible ici : le serveur tranchera à l'envoi */ }
          etat(l, 'Prête à envoyer');
        } else if (f.size > MAX_PHOTO_BRUTE) { l.etat = 'refuse'; etat(l, 'Photo trop lourde (' + mo(f.size) + ', maximum 40 Mo).', 'ko'); }
        else etat(l, 'Prête à envoyer');
        maj();
      }
    }

    const zone = $('.pge-zone');
    zone.onclick = () => input.click();
    zone.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); input.click(); } };
    input.onchange = () => { const fs = input.files; ajouterFichiers(fs).then(() => { input.value = ''; }); };
    ['dragenter', 'dragover'].forEach(n => zone.addEventListener(n, e => { e.preventDefault(); zone.classList.add('survol'); }));
    ['dragleave', 'drop'].forEach(n => zone.addEventListener(n, e => { e.preventDefault(); zone.classList.remove('survol'); }));
    zone.addEventListener('drop', e => { if (e.dataTransfer && e.dataTransfer.files) ajouterFichiers(e.dataTransfer.files); });

    $('#pge-lien-ok').onclick = () => {
      const v = $('#pge-lien').value.trim();
      if (!/^https?:\/\/[^\s<>"']{3,1500}$/i.test(v)) { alert('Collez une adresse commençant par https://'); return; }
      ajouterLigne({ file: null, lien: v, type: 'image', etat: 'attente' }); etat(lignes[lignes.length - 1], 'Prête à ajouter');
      $('#pge-lien').value = '';
    };

    async function envoyerLigne(l) {
      const titre = l.el.querySelector('.pge-titre').value.trim(), caption = l.el.querySelector('.pge-legende').value.trim();
      const item = { id: l.id, url: '', titre, caption, type: l.type };
      if (!l.file) { item.url = l.lien; return item; }
      if (l.type === 'image') {
        etat(l, 'Préparation de la photo…', null, 0);
        const f = await preparerPhoto(l.file);
        etat(l, 'Envoi de la photo…', null, 40);
        item.url = await uploadMedia(f, 'post');
        return item;
      }
      etat(l, 'Envoi de la vidéo… 0 %', null, 0);
      const env = await window.ReelsUpload.envoyer(l.file, { usage: 'galerie', titre: titre || 'Galerie', onProgress: p => etat(l, 'Envoi de la vidéo… ' + p + ' %', null, p * 0.9) });
      etat(l, 'Préparation de la vidéo…', null, 92);
      const pret = await window.ReelsUpload.attendrePret(env.guid, env.jeton, { usage: 'galerie', delaiMax: 20 * 60 * 1000, onEtat: e => { if (e.etat === 'traitement') etat(l, 'Préparation de la vidéo… ' + Math.round(e.progression || 0) + ' %', null, 92 + Math.min(7, (e.progression || 0) * 0.07)); } });
      item.url = pret.urls.mp4; item.miniature = pret.urls.miniature;
      return item;
    }

    btnOk.onclick = async () => {
      if (envoiEnCours) return;
      envoiEnCours = true; maj();
      const reussis = [];
      for (const l of lignes.filter(x => x.etat !== 'ok' && x.etat !== 'refuse')) {
        try { const it = await envoyerLigne(l); l.etat = 'ok'; l.item = it; reussis.push(it); etat(l, '✓ Envoyé', 'ok', 100); }
        catch (e) { l.etat = 'echec'; etat(l, (e && e.message) || 'Échec de l’envoi.', 'ko'); }
        await sleep(0);
      }
      envoiEnCours = false;
      if (reussis.length && typeof opts.onTerminer === 'function') {
        try { await opts.onTerminer(reussis); }
        catch (e) { alert((e && e.message) || 'Les éléments sont envoyés mais n’ont pas pu être ajoutés à la galerie. Réessayez.'); maj(); return; }
      }
      const restants = lignes.filter(l => l.etat === 'echec').length;
      if (!restants) { lignes.forEach(l => l.apercuUrl && URL.revokeObjectURL(l.apercuUrl)); document.removeEventListener('keydown', surTouche, true); fond.remove(); return; }
      lignes.filter(l => l.etat === 'ok').forEach(l => { l.etat = 'refuse'; });   // déjà ajoutés : ne plus renvoyer
      maj();
    };

    setTimeout(() => zone.focus(), 30);
    return { fermer };
  }

  window.GalerieEnvoi = { ouvrir };
})();
