/* ============================================================================
   Business Plan — Photos du Business Model Canvas (2026-12-02)
   Demande : illustrer le Canvas comme sur la maquette — une photo dans « Proposition de valeur »,
   une vignette par « Segment de clientèle », et un bandeau « Chaîne de valeur » sous la grille.
   Logique pure (aucun accès réseau). Les photos sont facultatives : sans photo, le Canvas s'affiche
   exactement comme avant. Les trois pages (éditeur, dossier imprimable, lecture) partagent ce module.

   Données lues dans sections.business_model :
     photo_proposition : adresse d'une image                         (1 photo)
     segments_visuels  : [{ url, nom, detail }]                      (6 au plus)
     chaine_valeur     : [{ url, titre, detail }]                    (8 au plus, dans l'ordre de la chaîne)
   Espace de noms : BPCanvas (window.BPCanvas et module.exports).
   ============================================================================ */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.BPCanvas = api;
})(typeof window !== 'undefined' ? window : this, function () {
  const MAX_SEGMENTS = 6, MAX_CHAINE = 8;
  const has = v => v !== undefined && v !== null && String(v).trim() !== '';
  const txt = (v, max) => (has(v) ? String(v).trim().slice(0, max) : '');
  const esc = s => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

  /* Adresse d'image acceptée : https://… ou chemin du site (/assets/…). Jamais javascript:, data: ni //hôte. */
  function urlImage(u) {
    if (!has(u)) return '';
    const s = String(u).trim();
    if (/^https:\/\/[^\s"'<>]+$/i.test(s)) return s;
    if (/^\/(?!\/)[^\s"'<>:]+$/.test(s)) return s;
    return '';
  }

  /* Données normalisées : une entrée est gardée si elle a une photo valide ou un nom. */
  function visuels(bm) {
    const b = bm || {};
    const seg = (Array.isArray(b.segments_visuels) ? b.segments_visuels : [])
      .map(x => ({ url: urlImage(x && x.url), nom: txt(x && x.nom, 80), detail: txt(x && x.detail, 120) }))
      .filter(x => x.url || x.nom).slice(0, MAX_SEGMENTS);
    const chaine = (Array.isArray(b.chaine_valeur) ? b.chaine_valeur : [])
      .map(x => ({ url: urlImage(x && x.url), titre: txt(x && x.titre, 60), detail: txt(x && x.detail, 80) }))
      .filter(x => x.url || x.titre).slice(0, MAX_CHAINE);
    return { proposition: urlImage(b.photo_proposition), segments: seg, chaine };
  }
  const aDesVisuels = bm => { const v = visuels(bm); return !!(v.proposition || v.segments.length || v.chaine.length); };

  /* ---- Fragments HTML (mêmes classes partout : bpc-*) ---- */
  function propositionHtml(bm) {
    const u = visuels(bm).proposition;
    return u ? '<figure class="bpc-prop"><img src="' + esc(u) + '" alt="Illustration de la proposition de valeur" decoding="async"></figure>' : '';
  }
  function segmentsHtml(bm) {
    const l = visuels(bm).segments;
    if (!l.length) return '';
    return '<ul class="bpc-seg">' + l.map(x =>
      '<li>' + (x.url ? '<img src="' + esc(x.url) + '" alt="" decoding="async">' : '<span class="bpc-vide" aria-hidden="true"></span>')
      + '<span class="bpc-seg-t"><b>' + esc(x.nom || 'Segment') + '</b>' + (x.detail ? '<small>' + esc(x.detail) + '</small>' : '') + '</span></li>').join('') + '</ul>';
  }
  function chaineHtml(bm) {
    const l = visuels(bm).chaine;
    if (!l.length) return '';
    return '<section class="bpc-chaine" aria-label="Chaîne de valeur"><h4 class="bpc-chaine-t">Chaîne de valeur</h4><ol class="bpc-etapes">' + l.map(x =>
      '<li class="bpc-etape">' + (x.url ? '<img src="' + esc(x.url) + '" alt="' + esc(x.titre) + '" decoding="async">' : '<span class="bpc-vide" aria-hidden="true"></span>')
      + '<b>' + esc(x.titre || 'Étape') + '</b>' + (x.detail ? '<small>' + esc(x.detail) + '</small>' : '') + '</li>').join('') + '</ol></section>';
  }

  /* Style commun ; chaque page ajuste la taille par les variables --bpc-* (hauteurs, polices). */
  const CSS = [
    '.bpc-prop{margin:0 0 8px;border-radius:8px;overflow:hidden;line-height:0}',
    '.bpc-prop img{display:block;width:100%;height:var(--bpc-prop-h,120px);object-fit:cover}',
    '.bpc-seg{list-style:none;margin:0 0 6px;padding:0;display:flex;flex-direction:column;gap:var(--bpc-gap,6px)}',
    '.bpc-seg li{display:flex;align-items:center;gap:8px;min-width:0}',
    '.bpc-seg img,.bpc-seg .bpc-vide{flex:0 0 var(--bpc-seg-w,60px);width:var(--bpc-seg-w,60px);height:var(--bpc-seg-h,36px);object-fit:cover;border-radius:5px;background:rgba(128,128,128,.18)}',
    '.bpc-seg-t{min-width:0;display:flex;flex-direction:column;line-height:1.3}',
    '.bpc-seg-t b,.bpc-etape b{font-size:var(--bpc-t,11px);font-weight:700}',
    '.bpc-seg-t small,.bpc-etape small{font-size:var(--bpc-s,10px);opacity:.75;font-weight:400}',
    '.bpc-chaine{margin-top:var(--bpc-chaine-mt,10px);break-inside:avoid}',
    '.bpc-chaine-t{margin:0 0 6px;font-size:var(--bpc-t,11px);font-weight:800;text-transform:uppercase;letter-spacing:.05em}',
    '.bpc-etapes{list-style:none;margin:0;padding:0;display:flex;gap:var(--bpc-gap-e,14px);align-items:stretch}',
    '.bpc-etape{position:relative;flex:1 1 0;min-width:0;display:flex;flex-direction:column;align-items:center;text-align:center;gap:3px;line-height:1.25}',
    '.bpc-etape img,.bpc-etape .bpc-vide{display:block;width:100%;height:var(--bpc-etape-h,56px);object-fit:cover;border-radius:6px;background:rgba(128,128,128,.18)}',
    '.bpc-etape:not(:last-child)::after{content:"\\203A";position:absolute;right:calc(var(--bpc-gap-e,14px) / -2 - 4px);top:calc(var(--bpc-etape-h,56px) / 2 - 11px);font-size:18px;line-height:1;font-weight:700;color:#C99A2E}',
    '@media(max-width:640px){.bpc-etapes{flex-wrap:wrap}.bpc-etape{flex:1 1 30%}.bpc-etape:not(:last-child)::after{display:none}}'
  ].join('\n');

  /* Édition : liste vide/ajout/retrait sans état partagé (l'éditeur remplace simplement le tableau). */
  const nouveauSegment = () => ({ url: '', nom: '', detail: '' });
  const nouvelleEtape = () => ({ url: '', titre: '', detail: '' });

  return { MAX_SEGMENTS, MAX_CHAINE, urlImage, visuels, aDesVisuels, propositionHtml, segmentsHtml, chaineHtml, CSS, nouveauSegment, nouvelleEtape, esc };
});
