/* ============================================================
   DIASPO'ACTIF — Système de Publications (Posts)
   Module global : création, affichage, interactions
   ============================================================ */

(function() {
'use strict';

/* ── Constantes ── */
const CATEGORIES = [
  'Actualité','Projet','Investissement',
  'Emploi','Formation','Événement','Succès','Témoignage','Appel à bénévoles',
  'Culture','Diaspora','Innovation','Autre'
];
const VISIBILITES = [
  { val:'public', label:'🌍 Public' },
  { val:'membres', label:'👥 Membres Diaspo\'Actif' },
  { val:'abonnes', label:'🔔 Mes abonnés' },
  { val:'prive', label:'🔒 Privé' }
];
const REACTIONS = [
  { type:'like',       emoji:'❤️',  label:'J\'aime' },
  { type:'applause',   emoji:'👏',  label:'Applaudir' },
  { type:'utile',      emoji:'💡',  label:'Utile' },
  { type:'soutien',    emoji:'🤝',  label:'Soutenir' },
  { type:'feliciter',  emoji:'🎉',  label:'Féliciter' },
  { type:'inspirant',  emoji:'🔥',  label:'Inspirant' },
];
/* Troncature "Voir plus" (2026-09-20, demande explicite) : un texte long noyait les boutons
   d'interaction (réactions/commentaires/partage) très loin sous le pli — ils existaient déjà
   mais paraissaient absents. Coupe sur le texte BRUT (avant processContent()) puis retraite
   chaque version séparément, jamais l'inverse : trancher du HTML déjà généré (liens de mention,
   <br>, gras) risquerait de couper une balise au milieu et de casser le rendu. */
const POST_TRUNC_LEN = 300;
function tronquerTexteBrut(texte, max) {
  if (!texte || texte.length <= max) return null;
  let coupe = texte.slice(0, max);
  const dernierEspace = coupe.lastIndexOf(' ');
  if (dernierEspace > max * 0.6) coupe = coupe.slice(0, dernierEspace);
  return coupe;
}

/* Titre d'une publication (2026-10-05, demande explicite) : HTML en ligne (gras/italique/souligné)
   déjà nettoyé par le serveur ; filtré une seconde fois ici, par principe, avant injection. */
function titreSur(html) {
  /* ramène les titres sur-échappés (« &amp;#39; ») à une seule couche d'entité : l'apostrophe s'affiche au lieu de « &#39; » */
  let h = String(html || '');
  for (let i = 0; i < 6 && /&amp;(?:#\d+|#x[0-9a-f]+|amp|lt|gt|quot|apos);/i.test(h); i++) h = h.replace(/&amp;(#\d+|#x[0-9a-f]+|amp|lt|gt|quot|apos);/gi, '&$1;');
  return h
    .replace(/<(?!\/?(strong|b|em|i|u)\b)[^>]*>/gi, '')
    .replace(/<(strong|b|em|i|u)\b[^>]*>/gi, '<$1>');
}
function titrePostHtml(post) {
  const t = titreSur(post.titre).trim();
  return t ? `<h3 class="post-titre">${t}</h3>` : '';
}
/* Texte enrichi des publications (2026-11-09) : le serveur a déjà nettoyé le HTML (corps_html) ; on le filtre une seconde fois ici avant
   injection (liste de balises et de styles fermée), puis les #hashtags et les mentions @[Nom](u:5) y deviennent des liens, dans le texte seulement. */
const CORPS_BALISES = { P:1, BR:1, STRONG:1, B:1, EM:1, I:1, U:1, S:1, STRIKE:1, SUB:1, SUP:1, SPAN:1, UL:1, OL:1, LI:1, H2:1, H3:1, H4:1, BLOCKQUOTE:1, A:1 };
const CORPS_STYLES = { 'color':1, 'background-color':1, 'text-align':1, 'font-family':1, 'font-size':1, 'line-height':1 };
function styleSur(st) {
  return String(st || '').split(';').map(d => d.trim()).filter(d => {
    const i = d.indexOf(':'); if (i < 1) return false;
    const prop = d.slice(0, i).trim().toLowerCase(), val = d.slice(i + 1).trim();
    return CORPS_STYLES[prop] && /^[#\w\s,.()%'"-]+$/.test(val) && !/url\s*\(|expression|javascript/i.test(val);
  }).join(';');
}
function rendreCorpsHtml(html) {
  if (!html) return '';
  const doc = new DOMParser().parseFromString('<div>' + String(html) + '</div>', 'text/html');
  const racine = doc.body.firstChild;
  (function nettoyer(n) {
    Array.from(n.childNodes).forEach(c => {
      if (c.nodeType === 3) return;
      if (c.nodeType !== 1) { c.remove(); return; }
      if (/^(SCRIPT|STYLE|IFRAME|OBJECT|EMBED|LINK|META)$/.test(c.tagName)) { c.remove(); return; }
      if (!CORPS_BALISES[c.tagName]) { nettoyer(c); while (c.firstChild) n.insertBefore(c.firstChild, c); c.remove(); return; }
      Array.from(c.attributes).forEach(a => {
        if (a.name === 'style') { const st = styleSur(a.value); if (st) c.setAttribute('style', st); else c.removeAttribute('style'); }
        else if (!(c.tagName === 'A' && a.name === 'href')) c.removeAttribute(a.name);
      });
      if (c.tagName === 'A') {
        const h = c.getAttribute('href') || '';
        if (!/^(https?:|mailto:)/i.test(h)) c.removeAttribute('href'); else { c.setAttribute('target', '_blank'); c.setAttribute('rel', 'noopener noreferrer'); }
      }
      nettoyer(c);
    });
  })(racine);
  /* #hashtags et mentions : seulement dans les passages de texte (jamais dans un lien existant). */
  const textes = [];
  (function chercher(n, dansLien) {
    n.childNodes.forEach(c => {
      if (c.nodeType === 3) { if (!dansLien) textes.push(c); }
      else if (c.nodeType === 1) chercher(c, dansLien || c.tagName === 'A');
    });
  })(racine, false);
  textes.forEach(t => {
    const brut = t.nodeValue;
    if (!/[#@*]/.test(brut)) return;
    let h = escHtml(brut).replace(/#([\wÀ-ÿ]+)/g, '<a href="fil-actualite.html?hashtag=$1" class="post-hashtag">#$1</a>');
    h = h.replace(/[@*]\[([^\]]+)\]\(([uic]):(\d+)\)/g, (m, nom, type, id) => `<a href="${MENTION_LINK[type] || MENTION_LINK.u}${id}" class="post-mention">@${nom}</a>`);
    if (h === escHtml(brut)) return;
    const tpl = document.createElement('template'); tpl.innerHTML = h;
    t.replaceWith(tpl.content);
  });
  return racine.innerHTML;
}
/* Texte simple d'un HTML d'éditeur (retours à la ligne entre blocs) — sert au compteur et à la vérification « rien d'écrit ». */
function htmlEnTexteBrut(html) {
  const d = new DOMParser().parseFromString(String(html || '').replace(/<br\s*\/?>/gi, '\n').replace(/<\/(p|h[1-6]|li|blockquote)>/gi, '\n'), 'text/html');
  return (d.body.textContent || '').replace(/\n{3,}/g, '\n\n').trim();
}
/* Texte simple (publication ancienne, brouillon) -> HTML pour l'éditeur : un paragraphe par ligne. */
function texteVersHtmlEditeur(txt) {
  const t = String(txt || '').replace(/\r/g, '');
  if (!t.trim()) return '';
  return t.split('\n').map(l => '<p>' + (escHtml(l) || '<br>') + '</p>').join('');
}

/* L'éditeur de texte enrichi n'est pas chargé sur toutes les pages qui utilisent ce module :
   chargement à la demande, une seule fois. */
let _richEditorPromesse = null;
function ensureRichEditor() {
  if (window.RichEditor) return Promise.resolve(true);
  if (!_richEditorPromesse) {
    _richEditorPromesse = new Promise(resolve => {
      const s = document.createElement('script');
      s.src = 'assets/rich-editor.js';
      s.onload = () => resolve(!!window.RichEditor);
      s.onerror = () => resolve(false);
      document.head.appendChild(s);
    });
  }
  return _richEditorPromesse;
}

const CONTRIBUTIONS = [
  'Je souhaite devenir partenaire',
  'Je souhaite investir',
  'Je peux apporter mon expertise',
  'Je souhaite rejoindre ce projet',
  'Je souhaite participer à cet événement',
  'Je souhaite être contacté',
  'Je souhaite soutenir cette initiative',
];

/* ── Utilitaires ── */
function apiRequest(method, url, data) {
  return fetch(url, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: data ? JSON.stringify(data) : undefined,
    credentials: 'include'
  }).then(r => r.json());
}

function timeAgo(dateStr) {
  // Le serveur stocke les dates en UTC sans indicateur de fuseau ("YYYY-MM-DD HH:MM:SS") — sans
  // le 'Z', le moteur JS les interprète comme une heure LOCALE, ce qui gonflait systématiquement
  // l'âge affiché de l'écart UTC↔local (ex. +2h l'été à Paris) sur toute publication/commentaire
  // tout juste créé (bug découvert et corrigé le 2026-09-30, en vérifiant "à l'instant" affiché "2h").
  const iso = /^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2}$/.test(dateStr) ? dateStr.replace(' ', 'T') + 'Z' : dateStr;
  const d = new Date(iso);
  const diff = (Date.now() - d.getTime()) / 1000;
  if (diff < 60) return 'à l\'instant';
  if (diff < 3600) return Math.floor(diff/60) + ' min';
  if (diff < 86400) return Math.floor(diff/3600) + 'h';
  if (diff < 2592000) return Math.floor(diff/86400) + 'j';
  return d.toLocaleDateString('fr-FR', { day:'numeric', month:'short', year:'numeric' });
}

function escHtml(s) {
  if (!s) return '';
  return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}

function renderHashtags(text) {
  if (!text) return '';
  return escHtml(text).replace(/#([\wÀ-ÿ]+)/g, '<a href="fil-actualite.html?hashtag=$1" class="post-hashtag">#$1</a>');
}

function renderMentions(text) {
  if (!text) return text;
  return text.replace(/@\[([^\]]+)\]\([ui]:\d+\)/g, '<strong>@$1</strong>');
}

/* Identification de compte dans le texte (description ou commentaire), déclenchée
   au choix par @ ou * : format stocké uniforme @[Nom](type:id) où type = u (utilisateur),
   i (initiative) ou c (collectivité). Rendu en lien cliquable vers le bon profil. */
const MENTION_LINK = { u: 'profil.html?id=', i: 'initiative.html?id=', c: 'profil-collectivite.html?id=' };
function processContent(text) {
  if (!text) return '';
  let t = escHtml(text);
  t = t.replace(/#([\wÀ-ÿ]+)/g, '<a href="fil-actualite.html?hashtag=$1" class="post-hashtag">#$1</a>');
  t = t.replace(/[@*]\[([^\]]+)\]\(([uic]):(\d+)\)/g, (m, nom, type, id) =>
    `<a href="${MENTION_LINK[type]||MENTION_LINK.u}${id}" class="post-mention">@${nom}</a>`);
  /* Après la résolution des mentions (qui consomme le * de "*[Nom](i:5)"), tout astérisque
     restant est de la mise en forme volontaire — *texte* et **texte** deviennent du gras. */
  if (typeof mdBold === 'function') t = mdBold(t);
  t = t.replace(/\n/g, '<br>');
  return t;
}

/* ── Sélecteur de mention (@ ou *) : attache un autocomplete à un champ texte ── */
function attachMentionPicker(el) {
  if (!el || el.dataset.mentionBound) return;
  el.dataset.mentionBound = '1';
  let box = null, items = [], activeIdx = -1, triggerPos = -1;

  function closeBox() { if (box) { box.remove(); box = null; } items = []; activeIdx = -1; triggerPos = -1; }

  /* Zone modifiable (éditeur de texte enrichi) : le curseur vit dans un passage de texte, pas dans une valeur de champ. */
  const riche = !!el.isContentEditable;
  let trigNode = null;
  function insertMention(u) {
    const type = u.role === 'initiative' ? 'i' : u.role === 'collectivite' ? 'c' : 'u';
    const label = u.role === 'utilisateur' ? [u.prenom, u.nom].filter(Boolean).join(' ') : u.nom;
    if (riche) {
      const node = trigNode;
      if (!node || !node.parentNode) { closeBox(); return; }
      const sel = window.getSelection();
      const fin = (sel && sel.anchorNode === node) ? sel.anchorOffset : node.nodeValue.length;
      const ins = `@[${label}](${type}:${u.id}) `;
      node.nodeValue = node.nodeValue.slice(0, triggerPos) + ins + node.nodeValue.slice(fin);
      const r = document.createRange(); r.setStart(node, triggerPos + ins.length); r.collapse(true);
      sel.removeAllRanges(); sel.addRange(r);
      el.dispatchEvent(new Event('input', { bubbles: true }));
      closeBox();
      return;
    }
    const val = el.value;
    const before = val.slice(0, triggerPos);
    const after = val.slice(el.selectionStart);
    const insertion = `@[${label}](${type}:${u.id}) `;
    el.value = before + insertion + after;
    const pos = (before + insertion).length;
    el.setSelectionRange(pos, pos);
    el.focus();
    closeBox();
  }

  async function updateBox(query) {
    if (query.length < 2) { closeBox(); return; }
    try {
      const r = await apiRequest('GET', `/api/users/search?q=${encodeURIComponent(query)}`);
      items = r.users || [];
    } catch (e) { items = []; }
    if (!items.length) { closeBox(); return; }
    if (!box) {
      box = document.createElement('div');
      box.className = 'post-mention-box';
      document.body.appendChild(box);
    }
    const rect = el.getBoundingClientRect();
    box.style.cssText = `position:fixed;left:${rect.left}px;top:${rect.bottom+4}px;width:${Math.min(rect.width,280)}px;max-height:200px;overflow-y:auto;background:#fff;border:1px solid #e5e7eb;border-radius:10px;box-shadow:0 8px 24px rgba(0,0,0,.15);z-index:9999;`;
    activeIdx = 0;
    box.innerHTML = items.map((u,i) => {
      const label = u.role === 'utilisateur' ? [u.prenom, u.nom].filter(Boolean).join(' ') : u.nom;
      const roleLabel = { utilisateur:'Membre', initiative:'Organisation', collectivite:'Collectivité', administrateur:'Admin' }[u.role] || u.role;
      return `<div class="post-mention-item" data-idx="${i}" style="padding:8px 12px;cursor:pointer;font-size:13px;${i===0?'background:#F3F4F6;':''}"><strong>${escHtml(label)}</strong> <span style="color:#9ca3af;font-size:11px;">${escHtml(roleLabel)}</span></div>`;
    }).join('');
    box.querySelectorAll('.post-mention-item').forEach(it => {
      it.addEventListener('mousedown', (e) => { e.preventDefault(); insertMention(items[Number(it.dataset.idx)]); });
    });
  }

  el.addEventListener('input', () => {
    if (riche) {
      const sel = window.getSelection();
      const nd = sel && sel.anchorNode;
      if (!nd || nd.nodeType !== 3 || !el.contains(nd)) { closeBox(); return; }
      const pos = sel.anchorOffset, val = nd.nodeValue.slice(0, pos);
      const m = val.match(/(?:^|\s)([@*])([\wÀ-ÿ' -]{0,30})$/);
      if (m) { trigNode = nd; triggerPos = pos - m[2].length - 1; updateBox(m[2]); } else closeBox();
      return;
    }
    const pos = el.selectionStart;
    const val = el.value.slice(0, pos);
    const m = val.match(/(?:^|\s)([@*])([\wÀ-ÿ' -]{0,30})$/);
    if (m) { triggerPos = pos - m[2].length - 1; updateBox(m[2]); }
    else closeBox();
  });
  el.addEventListener('keydown', (e) => {
    if (!box || !items.length) return;
    if (e.key === 'ArrowDown') { e.preventDefault(); activeIdx = Math.min(activeIdx+1, items.length-1); box.querySelectorAll('.post-mention-item').forEach((it,i)=>it.style.background = i===activeIdx?'#F3F4F6':''); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); activeIdx = Math.max(activeIdx-1, 0); box.querySelectorAll('.post-mention-item').forEach((it,i)=>it.style.background = i===activeIdx?'#F3F4F6':''); }
    else if (e.key === 'Enter' && activeIdx >= 0) { e.preventDefault(); insertMention(items[activeIdx]); }
    else if (e.key === 'Escape') closeBox();
  });
  el.addEventListener('blur', () => setTimeout(closeBox, 150));
}
window.attachMentionPicker = attachMentionPicker;

function getInitiales(nom) {
  if (!nom) return '?';
  const parts = nom.trim().split(' ');
  return (parts[0][0] + (parts[1] ? parts[1][0] : '')).toUpperCase();
}

function getAvatarColor(nom) {
  const colors = ['#ff6b00','#0284c7','#16a34a','#7c3aed','#dc2626','#d97706','#0891b2','#be185d'];
  let hash = 0;
  for (const c of (nom||'')) hash = c.charCodeAt(0) + ((hash << 5) - hash);
  return colors[Math.abs(hash) % colors.length];
}

/* ── Avatar HTML ── */
function avatarHTML(post, size=40) {
  const profil = post.auteur_profil || {};
  const photo = profil.photo_url;
  if (photo && photo.length < 5000) {
    return `<img src="${escHtml(photo)}" alt="${escHtml(post.auteur_nom)}" class="post-avatar" style="width:${size}px;height:${size}px;border-radius:50%;object-fit:cover;">`;
  }
  const initiales = getInitiales(post.auteur_nom);
  const color = getAvatarColor(post.auteur_nom);
  return `<div class="post-avatar" style="width:${size}px;height:${size}px;border-radius:50%;background:${color};display:flex;align-items:center;justify-content:center;color:#fff;font-weight:700;font-size:${Math.floor(size*0.36)}px;flex-shrink:0;">${initiales}</div>`;
}

/* ── Rendu médias ── */
/* Charge une seule fois le visionneur plein écran (assets/media-viewer.js + .css) la première fois qu'une publication à média s'ouvre. */
let _visionneurPromesse = null;
function chargerVisionneur() {
  if (window.MediaViewer) return Promise.resolve();
  if (!_visionneurPromesse) _visionneurPromesse = new Promise(resolve => {
    const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = '/assets/media-viewer.css?v=20261014a'; document.head.appendChild(l);
    const s = document.createElement('script'); s.src = '/assets/media-viewer.js?v=20261102i'; s.onload = () => resolve(); s.onerror = () => resolve(); document.head.appendChild(s);
  });
  return _visionneurPromesse;
}
function renderMedias(post) {
  const medias = (() => { try { return JSON.parse(post.medias || '[]'); } catch(e) { return []; } })();
  const items = [];
  if (post.media_url) items.push({ type: post.media_type || 'image', url: post.media_url });
  items.push(...medias);
  if (!items.length) return '';

  const imgs = items.filter(m => m.type === 'image' || (!m.type && /\.(jpg|jpeg|png|gif|webp)/i.test(m.url||'')));
  const vids = items.filter(m => m.type === 'video' || /\.(mp4|webm|ogg)/i.test(m.url||''));
  const auds = items.filter(m => m.type === 'audio' || /\.(mp3|wav|ogg)/i.test(m.url||''));
  const docs = items.filter(m => m.type === 'document' || /\.(pdf|doc|docx|xls|xlsx|ppt|pptx)/i.test(m.url||''));
  const links = items.filter(m => m.type === 'link');

  let html = '';

  if (imgs.length) {
    const cols = imgs.length === 1 ? 1 : imgs.length === 2 ? 2 : 3;
    // "post-media-grid--single" vs "--multi" (2026-09-16, demande explicite : "les photos
    // entierres" comme sur LinkedIn) : une seule image s'affiche désormais à sa taille
    // naturelle, jamais recadrée (voir la CSS) — avant, height:200px + object-fit:cover
    // coupait systématiquement le haut/bas de toute image qui n'était pas déjà au format
    // 100%/200px, ce qui tronquait par exemple le texte visible sur une bannière.
    html += `<div class="post-media-grid post-media-grid--${cols === 1 ? 'single' : 'multi'}" style="grid-template-columns:repeat(${cols},1fr);">`;
    imgs.forEach(m => {
      // Fond flouté généré depuis l'image elle-même (2026-09-30, demande explicite : un fond
      // adapté à la couleur dominante de la photo pour combler l'espace vide autour d'elle,
      // jamais un fond neutre fixe) — l'image de premier plan (.post-media-fg) reste, elle,
      // toujours entière et jamais recadrée. Clic → vue détaillée façon Facebook.
      html += `<div class="post-media-item">
        <img class="post-media-bg" src="${escHtml(m.url)}" aria-hidden="true" loading="lazy">
        <img class="post-media-fg" src="${escHtml(m.url)}" alt="Média" loading="lazy" onclick="Posts.openDetail(${post.id})">
      </div>`;
    });
    html += `</div>`;
  }
  if (vids.length) {
    // Fond noir explicite + object-fit:contain (2026-09-30, demande explicite : "pour les
    // vidéos et les photos... dès qu'il y a un espace vide") — sans object-fit, une vidéo
    // dont le ratio ne remplit pas exactement 100%×300px pouvait être légèrement étirée ;
    // "contain" garde toujours la vidéo entière et non déformée, fond noir en letterbox
    // (l'extraction de couleur dominante n'a pas de sens ici sans décoder une image de la
    // vidéo — le noir reste le repli attendu, déjà validé pour les photos sans fond choisi).
    vids.forEach(m => {
      html += `<div class="post-media-video"><video controls preload="metadata"${Number(m.fin_lecture) > 0 ? ' data-fin="' + Number(m.fin_lecture) + '"' : ''} style="width:100%;height:auto;max-height:300px;border-radius:8px;object-fit:contain;background:#111;display:block;"><source src="${escHtml(m.url)}">Votre navigateur ne supporte pas la vidéo.</video></div>`;
    });
  }
  if (auds.length) {
    auds.forEach(m => {
      /* Musique d'une publication (2026-12-01) : MP3 de 30 s au plus, ajouté depuis le tableau de bord (assets/pub-photo-musique.js). */
      const etiquetteMusique = m.musique ? `<div style="font-size:12px;font-weight:700;color:var(--muted,#6b7280);margin-bottom:4px;">Musique${Number(m.duree) > 0 ? ' · ' + Math.round(Number(m.duree)) + ' s' : ''}${m.name ? ' · ' + escHtml(m.name) : ''}</div>` : '';
      html += `<div class="post-media-audio" style="margin:8px 0;">${etiquetteMusique}<audio controls preload="none"${m.musique ? ' data-musique="1"' : ''} style="width:100%;"><source src="${escHtml(m.url)}" type="audio/mpeg"></audio></div>`;
    });
  }
  if (docs.length) {
    html += `<div class="post-media-docs">`;
    docs.forEach(m => {
      const ext = (m.url||'').split('.').pop().toUpperCase();
      const name = m.name || m.url.split('/').pop() || 'Document';
      const icons = { PDF:'📄', DOC:'📝', DOCX:'📝', XLS:'📊', XLSX:'📊', PPT:'📋', PPTX:'📋' };
      html += `<a href="${escHtml(m.url)}" target="_blank" class="post-doc-chip">${icons[ext]||'📎'} ${escHtml(name)}</a>`;
    });
    html += `</div>`;
  }
  if (links.length) {
    links.forEach(m => {
      html += `<a href="${escHtml(m.url)}" target="_blank" rel="noopener" class="post-link-preview">🔗 ${escHtml(m.label||m.url)}</a>`;
    });
  }
  return html;
}

/* Vue détaillée : la publication a-t-elle une image ou une vidéo à montrer à gauche ? */
function aImageOuVideo(post) {
  let medias = [];
  try { medias = JSON.parse(post.medias || '[]'); } catch (e) { medias = []; }
  const items = [];
  if (post.media_url) items.push({ type: post.media_type || 'image', url: post.media_url });
  items.push(...medias);
  return items.some(m => m && m.url && (m.type === 'image' || m.type === 'video'
    || (!m.type && /\.(jpg|jpeg|png|gif|webp)/i.test(m.url)) || /\.(mp4|webm|ogg)/i.test(m.url)));
}
const COULEURS_PANNEAU = ['#ff6b00', '#0284c7', '#16a34a', '#7c3aed', '#dc2626', '#d97706', '#0891b2', '#be185d'];
/* Panneau de texte de la vue détaillée : même couleur que la vignette de la grille (fil-grille.js),
   titre puis texte complet (défilant s'il est long), documents/audios/liens en dessous. */
function renderPanneauTexte(post) {
  let h = 0;
  for (const c of (post.auteur_nom || '')) h = c.charCodeAt(0) + ((h << 5) - h);
  const c = COULEURS_PANNEAU[Math.abs(h) % COULEURS_PANNEAU.length];
  const estArticle = post.pub_type === 'article';
  const repost = (post.pub_type === 'repost' || post.type === 'repost') && post.original_post;
  let texte = estArticle ? (post.article_contenu || '') : (post.corps != null ? post.corps : (post.contenu || ''));
  if (!texte && repost) texte = post.original_post.contenu || '';
  const titre = titreSur(post.titre).trim();
  const pieces = renderMedias(post);
  return `<div class="pd-texte" style="background:linear-gradient(135deg,${c},${c}bb)"><div class="pd-texte-inner">
    ${titre ? `<h3 class="pd-texte-titre">${titre}</h3>` : ''}
    ${texte ? `<div class="pd-texte-corps">${(!estArticle && post.corps_html) ? `<div class="post-riche">${rendreCorpsHtml(post.corps_html)}</div>` : processContent(texte)}</div>` : ''}
    ${pieces}
  </div></div>`;
}

/* ── Carte de post ── */
const VITRINE_CARD_BADGES = {
  vitrine:         { emoji: '🛍️', label: 'Boutique' },
  catalogue:       { emoji: '📢', label: 'Nouveau catalogue' },
  promotion:       { emoji: '🎉', label: 'Promotion' },
  meilleure_vente: { emoji: '🔥', label: 'Meilleure vente' },
};

function renderVitrineCard(card) {
  const badge = VITRINE_CARD_BADGES[card.sous_type] || VITRINE_CARD_BADGES.vitrine;
  const loc = [card.ville, card.pays].filter(Boolean).join(', ');
  const prixHtml = card.sous_type === 'promotion'
    ? `<span style="text-decoration:line-through;color:#94a3b8;font-size:12.5px;">${card.prix_initial!=null?Number(card.prix_initial).toFixed(2)+' €':''}</span> <strong style="color:#dc2626;">${card.prix_promo!=null?Number(card.prix_promo).toFixed(2)+' €':''}</strong>`
    : card.sous_type === 'meilleure_vente'
      ? `<strong>${card.prix!=null?Number(card.prix).toFixed(2)+' '+(card.devise||'EUR'):''}</strong>${card.nb_ventes?` · ${card.nb_ventes} vente${card.nb_ventes>1?'s':''}`:''}`
      : '';
  return `
  <div class="post-card vitrine-card" data-initiative="${card.initiative_id}">
    <div class="post-header" style="display:flex;align-items:center;gap:8px;">
      <span class="post-badge" style="background:#FEF3C7;color:#92400E;">${badge.emoji} ${escHtml(badge.label)}</span>
      ${loc ? `<span class="post-badge post-badge-loc">📍 ${escHtml(loc)}</span>` : ''}
    </div>
    <div style="display:flex;gap:14px;padding:10px 0;">
      ${card.image_url ? `<img loading="lazy" src="${escHtml(card.image_url)}" style="width:96px;height:96px;object-fit:cover;border-radius:10px;flex:none;">` : `<div style="width:96px;height:96px;border-radius:10px;background:#f1f5f9;display:flex;align-items:center;justify-content:center;font-size:28px;flex:none;">${badge.emoji}</div>`}
      <div style="flex:1;min-width:0;">
        <div style="font-weight:700;font-size:14.5px;">${escHtml(card.titre||card.initiative_nom||'')}</div>
        <div style="font-size:12.5px;color:#6B7686;margin:2px 0 4px;">${escHtml(card.initiative_nom||'')}</div>
        ${card.description ? `<div style="font-size:12.5px;color:#374151;margin-bottom:4px;">${escHtml((card.description||'').slice(0,90))}${(card.description||'').length>90?'…':''}</div>` : ''}
        ${prixHtml ? `<div style="font-size:13px;margin-bottom:6px;">${prixHtml}</div>` : ''}
        <button class="btn btn-sm btn-outline" onclick="voirVitrineDepuisFil(${card.initiative_id}, '${card.sous_type}', ${card.owner_user_id})">Voir la boutique →</button>
      </div>
    </div>
  </div>`;
}

/* Post de promotion J-7 d'un événement (2026-10-05, demande explicite) — mise en avant de
   l'événement EXISTANT, pas un contenu séparé : mêmes données que sa cartouche, image choisie
   par le propriétaire conservée, et « S'inscrire » ouvre exactement le même chemin que la
   cartouche (évenement.inscription, calculé par le serveur avec la même règle). Rien n'est
   affiché une fois l'événement terminé (promo_active faux). */
function ensurePromoCss() {
  if (document.getElementById('evenement-promo-css')) return;
  const l = document.createElement('link');
  l.id = 'evenement-promo-css'; l.rel = 'stylesheet'; l.href = 'assets/evenement-promo.css?v=1';
  document.head.appendChild(l);
}
function renderEvenementPromoCard(post) {
  const e = post.evenement_promo;
  if (!e || !e.promo_active) return '';
  ensurePromoCss();
  const j = e.jours_restants;
  const compte = j === null || j === undefined ? '' : (j <= 0 ? "Aujourd'hui !" : j === 1 ? 'Demain !' : `Plus que ${j} jours`);
  const dateTxt = e.date_evt ? new Date(String(e.date_evt).slice(0,10) + 'T12:00:00').toLocaleDateString('fr-FR', { weekday:'long', day:'numeric', month:'long' }) : '';
  const lieu = [e.lieu, e.ville].filter((v, i, a) => v && a.indexOf(v) === i).join(', ');
  const prix = e.inscription && e.inscription.type === 'info' ? '' : (e.prix_min ? `💶 À partir de ${escHtml(String(e.prix_min))} €` : '🟢 Gratuit');
  const insc = e.inscription || { type: 'evenement', href: 'evenements.html?evt=' + e.id };
  const cta = insc.type === 'info'
    ? `<div class="promo-info">ℹ️ Événement informatif — aucune inscription</div>`
    : `<a class="promo-cta" href="${escHtml(insc.href)}"${insc.type === 'externe' ? ' target="_blank" rel="noopener"' : ''}>🎟️ S'inscrire</a>`;
  const hero = e.image
    ? `<div class="promo-hero-bg" style="background-image:url('${escHtml(e.image).replace(/'/g, '%27')}')"></div><img class="promo-hero-img" src="${escHtml(e.image)}" alt="${escHtml(e.titre)}" loading="lazy">`
    : `<div class="promo-hero-vide">📅</div>`;
  return `
<article class="post-card post-promo" id="post-${post.id}" data-post-id="${post.id}">
  <div class="promo-tete">
    ${avatarHTML(post)}
    <span>Organisé par <strong>${escHtml(e.organisateur || post.auteur_nom || '')}</strong></span>
    <span class="promo-tag">🔥 J-${Math.max(0, j ?? 0)}</span>
  </div>
  <div class="promo-hero">
    ${hero}
    ${compte ? `<div class="promo-band">⏳ ${escHtml(compte)}</div>` : ''}
  </div>
  <div class="promo-corps">
    <h3 class="promo-titre">${escHtml(e.titre)}</h3>
    <div class="promo-puces">
      ${dateTxt ? `<span class="promo-puce">📅 ${escHtml(dateTxt)}${e.heure_debut ? ' · ' + escHtml(e.heure_debut) : ''}</span>` : ''}
      ${lieu ? `<span class="promo-puce">📍 ${escHtml(lieu)}</span>` : ''}
      ${prix ? `<span class="promo-puce promo-puce-prix">${prix}</span>` : ''}
    </div>
    ${e.description ? `<p class="promo-desc">${escHtml(e.description)}</p>` : ''}
  </div>
  <div class="promo-actions">
    ${cta}
    <a class="promo-sec" href="evenements.html?evt=${e.id}">Voir l'événement</a>
    <button type="button" class="promo-sec" onclick="Posts.share(${post.id})">📤 Partager</button>
  </div>
</article>`;
}

/* Compte-rendu d'événement (2026-10-05, demande explicite) — publié dans le fil comme une
   publication ordinaire (mêmes réactions, commentaires, partage, menu) ; seul le CORPS change :
   image de l'événement, aperçu du résumé (« Lire la suite »), vidéo, étape suivante, personnes
   identifiées, puis « Lire le compte-rendu complet » et « En savoir plus » sur l'événement. */
function ensureCrCss() {
  if (document.getElementById('compte-rendu-css')) return;
  const l = document.createElement('link');
  l.id = 'compte-rendu-css'; l.rel = 'stylesheet'; l.href = 'assets/compte-rendu.css?v=1';
  document.head.appendChild(l);
}
/* Cartouches scintillantes du fil (2026-10-08) : bleue = compte-rendu, verte = toute autre publication. */
function ensureFilCartouchesCss() {
  if (document.getElementById('fil-cartouches-css')) return;
  const l = document.createElement('link');
  l.id = 'fil-cartouches-css'; l.rel = 'stylesheet'; l.href = 'assets/fil-cartouches.css?v=1';
  document.head.appendChild(l);
}
function filBandeauHtml(post) {
  const cr = post.type === 'compte_rendu' || !!post.compte_rendu;
  return cr
    ? { cls: 'fc-carte fc-cr', band: '<div class="fc-band"><span aria-hidden="true">📄</span><b>COMPTE-RENDU</b><small>d’événement</small></div>' }
    : { cls: 'fc-carte fc-actu', band: '<div class="fc-band"><span aria-hidden="true">📰</span><b>ACTUALITÉ</b><small>de la communauté</small></div>' };
}
function renderCompteRenduBloc(post) {
  const c = post.compte_rendu;
  if (!c) return '';
  ensureCrCss();
  const dateTxt = c.date_evt ? new Date(String(c.date_evt).slice(0,10) + 'T12:00:00').toLocaleDateString('fr-FR', { day:'numeric', month:'long', year:'numeric' }) : '';
  const etapeDate = c.etape_date ? new Date(c.etape_date + 'T12:00:00').toLocaleDateString('fr-FR', { day:'numeric', month:'long', year:'numeric' }) : '';
  const paras = String(c.resume || '').split(/\n\s*\n/).filter(Boolean).map(p => `<p>${processContent(p)}</p>`).join('');
  const long = String(c.resume || '').length > 380;
  const isFile = /\.(mp4|webm|ogg)(\?|$)/i.test(c.video_url || '');
  const video = c.video_url
    ? `<div class="cr-video">${isFile ? `<video controls preload="metadata"><source src="${escHtml(c.video_url)}"></video>` : `<a href="${escHtml(c.video_url)}" target="_blank" rel="noopener">▶ Voir la vidéo de l'événement</a>`}</div>` : '';
  const etape = (c.etape_texte || c.etape_date)
    ? `<div class="cr-etape"><div class="cr-etape-lbl">➡️ L'étape suivante</div>${etapeDate ? `<div class="cr-etape-date">📅 ${escHtml(etapeDate)}</div>` : ''}${c.etape_texte ? `<div class="cr-etape-txt">${processContent(c.etape_texte)}</div>` : ''}${c.etape_bouton && c.etape_lien ? `<div class="cr-btns"><a class="cr-btn pri" href="${escHtml(c.etape_lien)}" target="_blank" rel="noopener">${escHtml(c.etape_bouton)}</a></div>` : ''}</div>` : '';
  const avec = (c.identifies || []).length
    ? `<div class="cr-avec">Avec : ${c.identifies.map(i => `<a class="cr-chip" href="profil.html?id=${i.user_id}">@${escHtml(i.nom)}</a>`).join('')}</div>` : '';
  return `
  <div class="cr-cover">
    <span class="cr-tag">📄 Compte-rendu${dateTxt ? ' · ' + escHtml(dateTxt) : ''}</span>
    ${c.image ? `<img src="${escHtml(c.image)}" alt="" loading="lazy">` : ''}
    ${c.ville ? `<span class="cr-lieu">📍 ${escHtml(c.ville)}</span>` : ''}
  </div>
  <div class="cr-resume${long ? ' cr-clamp' : ''}" id="cr-resume-${post.id}">${paras}</div>
  ${long ? `<button type="button" class="cr-link" onclick="var e=document.getElementById('cr-resume-${post.id}');var o=e.classList.toggle('cr-clamp');this.textContent=o?'Lire la suite…':'Réduire';">Lire la suite…</button>` : ''}
  ${etape}
  ${video}
  ${avec}
  <div class="cr-btns">
    <a class="cr-btn pri" href="compte-rendu.html?evt=${c.evenement_id}">📄 Lire le compte-rendu complet</a>
    <a class="cr-btn sec" href="evenements.html?evt=${c.evenement_id}">ℹ️ En savoir plus sur l'événement</a>
  </div>`;
}

/* Annonce officielle Diaspo'Actif (2026-10-05) : publication épinglée en tête du fil de tous. Le bloc (affiche,
   décompte, « Découvrir », « Voir plus ») vient de assets/annonce-officielle.js, partagé avec l'accueil ; réactions,
   commentaires et partage sont ceux de toute publication. */
function renderAnnonceOfficielleBloc(post) {
  const a = post.annonce;
  if (!a) return '';
  if (window.AnnonceOff) { AnnonceOff.css(); setTimeout(() => AnnonceOff.demarrerTick(), 0); return '<div class="ao-post">' + AnnonceOff.bloc(a, { compact: true, h: 'h3' }) + '</div>'; }
  return '<div style="padding:12px 0"><strong>' + escHtml(a.titre) + '</strong><p>' + escHtml(a.accroche || '') + '</p><a class="btn" href="' + (a.evenement_id ? 'evenements.html?evt=' + a.evenement_id : 'fil-actualite.html') + '">Découvrir le programme</a></div>';
}

/* Tuto partagé (2026-10-12) : la publication montre l'affiche du tuto (c'est son média) ; ce bouton ouvre le tuto lui-même.
   post.tuto vient de GET /api/fil (carte du tuto : titre, affiche, durée, lien, type_source, url) — absent si le tuto n'est plus publié.
   Lecture DIRECTEMENT dans le fil depuis le 2026-10-13 (demande explicite : "rester dans le fil, pas besoin d'aller sur la page de
   la vidéo") — ce n'est plus un lien de navigation, voir _ouvrirTutoInline() juste en dessous. */
const _tutoCache = {};
function renderTutoCta(post) {
  const t = post.tuto;
  if (!t || !t.lien) return '';
  _tutoCache[t.id] = t;
  const d = t.duree_secondes ? ` · ${Math.floor(t.duree_secondes / 60)}:${String(t.duree_secondes % 60).padStart(2, '0')}` : '';
  return `<button type="button" class="tuto-cta" onclick="_ouvrirTutoInline(${t.id})"><span class="tuto-cta-play" aria-hidden="true">▶</span><span>Voir le tuto${d}</span></button>`;
}
/* Lecture inline d'un tuto partagé — même aiguillage par type_source que dvtLecteurHtml()
   (assets/videos-tutoriels-public.js), mais sans jamais quitter le fil :
   - film  : assets/inscription-film.js, overlay autonome, lecture automatique dès l'ouverture.
   - mp4   : assets/media-viewer.js (déjà utilisé pour les médias des publications), même lecture
             centrée + automatique ; son post_id ne correspond à aucune publication réelle, le
             visionneur bascule alors sur son repli documenté (lire directement cfg.url).
   - youtube : petite fenêtre dédiée (lecture automatique via le paramètre d'URL).
   - bientot : aucune vidéo réelle, un simple message suffit. */
let _tutoFilmPromesse = null;
function _chargerFilmTuto() {
  if (window.InscriptionFilm) return Promise.resolve();
  if (!_tutoFilmPromesse) _tutoFilmPromesse = new Promise(resolve => {
    const s = document.createElement('script'); s.src = '/assets/inscription-film.js?v=19'; s.onload = () => resolve(); s.onerror = () => resolve(); document.head.appendChild(s);
  });
  return _tutoFilmPromesse;
}
function _ouvrirTutoYoutube(t) {
  const m = String(t.url || '').match(/(?:youtu\.be\/|youtube\.com\/(?:watch\?v=|embed\/|shorts\/))([A-Za-z0-9_-]{11})/);
  const overlay = document.createElement('div');
  overlay.className = 'posts-modal-overlay';
  overlay.innerHTML = `<div style="width:100%;max-width:900px;aspect-ratio:16/9;position:relative;background:#000;border-radius:10px;overflow:hidden;">
    <button type="button" aria-label="Fermer" style="position:absolute;top:8px;right:8px;z-index:1;width:34px;height:34px;border-radius:50%;border:none;background:rgba(0,0,0,.55);color:#fff;font-size:16px;cursor:pointer;">✕</button>
    ${m ? `<iframe src="https://www.youtube.com/embed/${m[1]}?autoplay=1" style="width:100%;height:100%;border:0;" allow="autoplay; encrypted-media" allowfullscreen></iframe>` : `<div style="color:#fff;display:flex;align-items:center;justify-content:center;height:100%;">Vidéo indisponible.</div>`}
  </div>`;
  overlay.addEventListener('click', e => { if (e.target === overlay || e.target.closest('button')) overlay.remove(); });
  document.body.appendChild(overlay);
}
async function _ouvrirTutoInline(id) {
  const t = _tutoCache[id];
  if (!t) { if (typeof showToast === 'function') showToast('Ce tuto n\'est plus disponible.', 'error'); return; }
  if (t.type_source === 'bientot') { if (typeof showToast === 'function') showToast('Cette vidéo est en préparation — revenez bientôt !', 'info'); return; }
  if (t.type_source === 'film') {
    const version = t.url === 'inscription-court' ? 'court' : (t.url === 'evenement-flash' || t.url === 'flash') ? 'flash' : t.url === 'telephone-initiative' ? 'telephone' : t.url === 'business-plan' ? 'businessplan' : t.url === 'fiche-inscription' ? 'fiche' : undefined;
    await _chargerFilmTuto();
    if (window.InscriptionFilm) window.InscriptionFilm.ouvrir(version ? { version } : undefined);
    else window.location.href = t.lien;
    return;
  }
  if (t.type_source === 'youtube') { _ouvrirTutoYoutube(t); return; }
  // mp4 (ou tout autre fichier vidéo direct) : même visionneur que les médias des publications.
  await chargerVisionneur();
  if (window.MediaViewer) window.MediaViewer.open({ kind: 'video', post_id: t.id, url: t.url });
  else window.location.href = t.lien;
}
// Exposé globalement (2026-10-13) : posts.js tourne dans une IIFE (voir l'ouverture du fichier),
// ses fonctions ne sont donc PAS visibles depuis un attribut onclick="" (exécuté en portée globale)
// sans cet export explicite — même raison que `window.Posts = Posts;` plus bas dans ce fichier.
window._ouvrirTutoInline = _ouvrirTutoInline;

/* Carte « Biographie » (2026-11-25, demande explicite : « traite la bio comme une publication, affiche-la
   à l'endroit des publications également ») — prépendue côté client par Posts.bioCard() (plus bas) à
   chaque rendu du fil d'un profil, jamais une ligne réelle de fil_posts : lecture seule, sans
   réactions/commentaires/menu (même logique d'exclusion que carte_vitrine ci-dessus). */
function renderBioCard(post) {
  const profil = post.auteur_profil || {};
  const titrePro = profil.titre_pro ? `<span class="post-auteur-titre">${escHtml(profil.titre_pro)}</span>` : '';
  const villeInfo = profil.ville ? ` · ${escHtml(profil.ville)}` : '';
  return `
<article class="post-card post-card-bio" id="post-${post.id}">
  <div class="post-header">
    <a href="profil.html?id=${post.auteur_id||''}" class="post-auteur-link">
      ${avatarHTML(post)}
      <div class="post-auteur-info">
        <div class="post-auteur-name">${escHtml(post.auteur_nom)}</div>
        ${titrePro}
        <div class="post-meta">📝 Biographie${villeInfo}</div>
      </div>
    </a>
  </div>
  <div class="post-body" data-expanded="true">
    <div class="post-body-full post-riche">${rendreCorpsHtml(post.corps_html || '')}</div>
  </div>
</article>`;
}

function renderPostCard(post, options = {}) {
  if (post.type === 'carte_vitrine') return renderVitrineCard(post);
  if (post.type === 'evenement_promo') return renderEvenementPromoCard(post);
  if (post.type === 'bio') return renderBioCard(post);
  const { currentUserId, showStats } = options;
  const isAuteur = currentUserId && post.auteur_id === currentUserId;
  const reactions = post.reactions || {};
  const totalReactions = Object.values(reactions).reduce((s, n) => s + n, 0);
  const nb_commentaires = post.nb_commentaires || 0;
  const nb_reposts = reactions.repost || 0;
  const hashtags = (() => { try { return JSON.parse(post.hashtags||'[]'); } catch(e){ return []; } })();

  const categorieBadge = post.categorie && post.categorie !== 'Publication'
    ? `<span class="post-badge">${escHtml(post.categorie)}</span>` : '';

  const locBadge = (post.localisation_pays || post.localisation_ville)
    ? `<span class="post-badge post-badge-loc">📍 ${escHtml([post.localisation_ville, post.localisation_pays].filter(Boolean).join(', '))}</span>` : '';

  const SOCIAL_SRC_LABELS = { linkedin:'LinkedIn', facebook:'Facebook', instagram:'Instagram', x:'X', youtube:'YouTube', tiktok:'TikTok', threads:'Threads' };
  const sourceImportBadge = post.source_import
    ? `<span class="post-badge" style="opacity:.7;" title="Synchronisée depuis un réseau social">🔄 Importée depuis ${escHtml(SOCIAL_SRC_LABELS[post.source_import]||post.source_import)}</span>` : '';

  const certifBadge = post.auteur_certif
    ? `<span class="post-certif" title="${escHtml(post.auteur_certif.label||'Vérifié')}">✓</span>` : '';

  const accreBadges = (post.auteur_accreditations||[]).map(t =>
    `<span class="post-accre-badge" title="${escHtml(t)}">${t==='deal'?'🎖':t==='officiel'?'🏛':'⭐'}</span>`
  ).join('');

  const profil = post.auteur_profil || {};
  const titrePro = profil.titre_pro ? `<span class="post-auteur-titre">${escHtml(profil.titre_pro)}</span>` : '';
  const villeInfo = profil.ville ? `· ${escHtml(profil.ville)}` : '';

  const estArticle = post.pub_type === 'article';
  /* Titre (2026-10-05) : toute publication en a un (saisi, ou généré par le serveur à partir du
     contenu). Affiché au-dessus du média ; champ à part du texte, jamais retiré ni modifié par lui. */
  const titreHtml = titrePostHtml(post);
  const texteBrut = estArticle ? (post.article_contenu || '') : (post.corps != null ? post.corps : (post.contenu || ''));
  /* Texte enrichi (corps_html) : affiché avec sa mise en forme ; « Voir plus » replie la hauteur au lieu de couper le HTML. */
  const corpsRiche = (!estArticle && post.corps_html) ? rendreCorpsHtml(post.corps_html) : '';
  const contenuHTML = corpsRiche ? `<div class="post-riche">${corpsRiche}</div>` : processContent(texteBrut);
  const texteTronque = tronquerTexteBrut(texteBrut, POST_TRUNC_LEN) || (corpsRiche && String(post.corps_html).length > 700 ? ' ' : null);
  const contenuApercuHTML = texteTronque ? (corpsRiche ? `<div class="post-riche post-riche-replie">${corpsRiche}</div>` : processContent(texteTronque) + '…') : '';

  const repostBanner = (post.pub_type === 'repost' || post.type === 'repost') && post.original_post
    ? `<div class="post-repost-banner">
        <span>🔁 Republié par ${escHtml(post.auteur_nom)}</span>
        <div class="post-repost-original">
          <strong>${escHtml(post.original_post.auteur_nom)}</strong>
          ${post.original_post.compte_rendu
            ? `<div class="post-repost-cr">
                ${post.original_post.compte_rendu.image ? `<img src="${escHtml(post.original_post.compte_rendu.image)}" alt="" loading="lazy">` : ''}
                <div>
                  <div class="post-repost-cr-t">📄 ${escHtml(post.original_post.compte_rendu.titre || '')}</div>
                  <p>${escHtml((post.original_post.compte_rendu.resume||'').slice(0,240))}${(post.original_post.compte_rendu.resume||'').length>240?'…':''}</p>
                  <a class="cr-btn pri" href="compte-rendu.html?evt=${Number(post.original_post.compte_rendu.evenement_id)}">📄 Lire le compte-rendu complet</a>
                </div>
              </div>`
            : `<p>${escHtml((post.original_post.contenu||'').slice(0,150))}${(post.original_post.contenu||'').length>150?'…':''}</p>`}
        </div>
       </div>` : '';

  const crBloc = (post.type === 'compte_rendu' && post.compte_rendu) ? renderCompteRenduBloc(post)
    : ((post.type === 'annonce_officielle' && post.annonce) ? renderAnnonceOfficielleBloc(post) : '');
  const menuItems = (isAuteur && crBloc && post.type === 'compte_rendu')
    ? `<a class="post-menu-item" style="text-decoration:none;display:block;" href="compte-rendu.html?evt=${post.compte_rendu.evenement_id}&edition=1">✏️ Modifier le compte-rendu</a>`
    : isAuteur
    ? `<button class="post-menu-item" onclick="Posts.editPost(${post.id})">✏️ Modifier</button>
       <button class="post-menu-item" onclick="Posts.archivePost(${post.id})">📁 Archiver</button>
       ${showStats ? `<button class="post-menu-item" onclick="Posts.showStats(${post.id})">📊 Statistiques</button>` : ''}`
    : `<button class="post-menu-item" onclick="Posts.reportPost(${post.id})">🚩 Signaler</button>
       <button class="post-menu-item" onclick="Posts.copyLink(${post.id})">📎 Copier le lien</button>`;

  const mainReaction = totalReactions > 0
    ? `${REACTIONS.find(r => (reactions[r.type]||0) === Math.max(...Object.values(reactions)))?.emoji||'❤️'} ${totalReactions}`
    : '';

  ensureFilCartouchesCss();
  const fc = filBandeauHtml(post);
  return `
<article class="post-card ${fc.cls}" id="post-${post.id}" data-post-id="${post.id}">
  ${fc.band}
  <div class="post-header">
    <a href="profil.html?id=${post.auteur_id||''}" class="post-auteur-link">
      ${avatarHTML(post)}
      <div class="post-auteur-info">
        <div class="post-auteur-name">
          ${escHtml(post.auteur_nom)}${certifBadge}${accreBadges}
        </div>
        ${titrePro}
        <div class="post-meta">${timeAgo(post.created_at)} ${villeInfo}</div>
      </div>
    </a>
    <div class="post-header-right">
      ${categorieBadge}${locBadge}${sourceImportBadge}
      <div class="post-menu-wrap">
        <button class="post-menu-btn" onclick="this.nextElementSibling.classList.toggle('open')" title="Plus d'options">⋯</button>
        <div class="post-menu-dropdown">
          ${menuItems}
        </div>
      </div>
    </div>
  </div>

  ${repostBanner}

  ${titreHtml}

  ${crBloc || renderMedias(post)}

  <div class="post-body" data-expanded="${texteTronque ? 'false' : 'true'}"${(texteBrut && !crBloc) ? '' : ' style="display:none"'}>
    <div class="post-body-preview"${texteTronque ? '' : ' style="display:none"'}>${contenuApercuHTML}</div>
    <div class="post-body-full"${texteTronque ? ' style="display:none"' : ''}>${contenuHTML}</div>
    ${texteTronque ? `<button type="button" class="post-voir-plus" onclick="Posts.toggleExpand(${post.id}, this)">Voir plus</button>` : ''}
  </div>

  ${renderTutoCta(post)}

  ${hashtags.length ? `<div class="post-hashtags">${hashtags.map(h=>`<a href="fil-actualite.html?hashtag=${encodeURIComponent(h.replace('#',''))}" class="post-hashtag">${escHtml(h.startsWith('#')?h:'#'+h)}</a>`).join(' ')}</div>` : ''}

  <div class="post-stats-bar">
    ${mainReaction ? `<span class="post-stats-item">${mainReaction}</span>` : ''}
    ${nb_commentaires ? `<span class="post-stats-item">${nb_commentaires} commentaire${nb_commentaires>1?'s':''}</span>` : ''}
    ${nb_reposts ? `<span class="post-stats-item">${nb_reposts} republication${nb_reposts>1?'s':''}</span>` : ''}
  </div>

  <div class="post-actions">
    <div class="post-reactions-wrap">
      <button class="post-action-btn ${post.user_a_aime?'active':''}" onclick="Posts.toggleReactionMenu(${post.id}, this)" title="Réagir">
        ❤️ <span class="post-action-count">${totalReactions||''}</span>
      </button>
      <div class="post-reaction-menu" id="react-menu-${post.id}">
        ${REACTIONS.map(r=>`<button class="post-react-btn" onclick="Posts.react(${post.id},'${r.type}')" title="${r.label}">${r.emoji}</button>`).join('')}
      </div>
    </div>
    <button class="post-action-btn" onclick="Posts.toggleComments(${post.id})" title="Commenter">
      💬 <span class="post-action-count">${nb_commentaires||''}</span>
    </button>
    <button class="post-action-btn" onclick="Posts.repost(${post.id})" title="Republier">
      🔁 <span class="post-action-count">${nb_reposts||''}</span>
    </button>
    <button class="post-action-btn" onclick="Posts.bookmark(${post.id}, this)" title="Enregistrer" data-bookmarked="${post.user_bookmarked||false}">
      ${post.user_bookmarked ? '🔖' : '📌'}
    </button>
    <button class="post-action-btn post-contribute-btn" onclick="Posts.openContribute(${post.id})" title="Je souhaite contribuer">
      🤝 Contribuer
    </button>
    <button class="post-action-btn" onclick="Posts.share(${post.id})" title="Partager">
      📤
    </button>
    ${(isAuteur && !crBloc) ? `<button class="post-action-btn post-action-btn-danger" onclick="Posts.deletePost(${post.id})" title="Supprimer la publication">
      🗑️
    </button>` : ''}
  </div>

  <div class="post-comments-section" id="comments-${post.id}" style="display:none;">
    <div class="post-comments-list" id="comments-list-${post.id}"></div>
    <div class="post-comment-form">
      <textarea id="comment-input-${post.id}" class="post-comment-input" placeholder="Écrire un commentaire…" rows="2"></textarea>
      <div class="post-comment-actions">
        <button class="btn-primary btn-sm" onclick="Posts.submitComment(${post.id})">Publier</button>
      </div>
    </div>
  </div>
</article>`;
}

/* ── Modal de création ── */
function buildCreateModal() {
  if (document.getElementById('posts-create-modal')) return;

  const modal = document.createElement('div');
  modal.id = 'posts-create-modal';
  modal.className = 'posts-modal-overlay';
  modal.style.display = 'none';
  modal.innerHTML = `
<div class="posts-modal-box" id="posts-modal-content">
  <div class="posts-modal-header">
    <h2 class="posts-modal-title">✍️ Créer une publication</h2>
    <div class="posts-modal-hd-actions">
      <button type="button" class="posts-brl-btn" id="posts-brl-btn" aria-expanded="false" aria-controls="posts-brl-panel" onclick="Posts.toggleBrouillons()">📝 Mes brouillons <span class="posts-brl-n" id="posts-brl-n" hidden></span></button>
      <button class="posts-modal-close" onclick="Posts.closeModal()" aria-label="Fermer">✕</button>
    </div>
  </div>

  <!-- Mes brouillons (2026-12-19, demande explicite : « je n'ai pas accès aux brouillons ») : le bouton « 💾 Brouillon » enregistrait, mais aucun écran du site ne les rouvrait. -->
  <div class="posts-brl-panel" id="posts-brl-panel" style="display:none;" role="region" aria-label="Mes brouillons">
    <p class="posts-brl-info">Vos publications enregistrées sans être publiées — visibles par vous seul.</p>
    <div id="posts-brl-liste" aria-live="polite"></div>
    <button type="button" class="posts-btn-secondary" onclick="Posts.toggleBrouillons(false)">← Retour à la publication</button>
  </div>

  <div class="posts-modal-body">
    <!-- Titre (2026-10-05) : facultatif, mis en forme librement ; généré automatiquement (en gras) si laissé vide -->
    <div class="posts-field">
      <label for="post-titre" style="display:block;font-size:12px;font-weight:700;color:var(--muted,#6b7280);margin-bottom:5px;">Titre <span style="font-weight:500;">(facultatif — indépendant du texte ci-dessous ; si vous le laissez vide, la première ligne de votre texte devient le titre, en gras)</span></label>
      <textarea id="post-titre" rows="1" class="posts-textarea" style="min-height:0;" placeholder="Titre de la publication"></textarea>
    </div>

    <!-- Zone de texte -->
    <div class="posts-field">
      <textarea id="post-contenu" class="posts-textarea" placeholder="Partagez une actualité, un projet, une opportunité… Utilisez #hashtag et @ ou * pour identifier un compte" rows="5" oninput="Posts.updateCounter()"></textarea>
      <div class="posts-aide-corps">Utilisez #hashtag, et @ ou * pour identifier un compte.</div>
      <div class="posts-counter"><span id="post-counter">0</span> caractères</div>
    </div>

    <!-- Médias -->
    <div class="posts-field">
      <div class="posts-media-toolbar">
        <button type="button" class="posts-media-btn" onclick="Posts.pickMediaFile('image')" title="Ajouter une photo">🖼️ Photo</button>
        ${typeof CURRENT_USER !== 'undefined' && CURRENT_USER?.role === 'utilisateur' ? '' : `<button type="button" class="posts-media-btn" onclick="Posts.pickMediaFile('video')" title="Ajouter une vidéo (2 min max)">🎥 Vidéo</button>`}
        <button type="button" class="posts-media-btn" onclick="Posts.pickMediaFile('document')" title="Ajouter un document">📄 Document</button>
        <button type="button" class="posts-media-btn" onclick="Posts.addMediaUrl('audio')" title="Ajouter un audio (lien)">🎵 Audio</button>
        <button type="button" class="posts-media-btn" onclick="Posts.addMediaUrl('link')" title="Ajouter un lien">🔗 Lien</button>
      </div>
      <div id="post-medias-list" class="posts-medias-list"></div>
      <input type="file" id="post-media-file-input" style="display:none;">
      <div style="font-size:11px;color:var(--muted,#6b7280);margin-top:4px;">Vidéos : 2 minutes maximum, 60 Mo max.</div>
    </div>

    <!-- Options (catégorie, visibilité, localisation) -->
    <div class="posts-options-grid">
      <div class="posts-field-sm">
        <label class="posts-label">📂 Catégorie</label>
        <select id="post-categorie" class="posts-select">
          <option value="">Choisir…</option>
          ${CATEGORIES.map(c=>`<option value="${c}">${c}</option>`).join('')}
        </select>
      </div>
      <div class="posts-field-sm">
        <label class="posts-label">👁 Visibilité</label>
        <select id="post-visibilite" class="posts-select">
          ${VISIBILITES.map(v=>`<option value="${v.val}">${v.label}</option>`).join('')}
        </select>
      </div>
      <div class="posts-field-sm">
        <label class="posts-label">📍 Pays (optionnel)</label>
        <input type="text" id="post-pays" class="posts-input" placeholder="France, Sénégal…">
      </div>
      <div class="posts-field-sm">
        <label class="posts-label">🏙 Ville (optionnel)</label>
        <input type="text" id="post-ville" class="posts-input" placeholder="Paris, Dakar…">
      </div>
    </div>

    <!-- Brouillon ID caché pour édition -->
    <input type="hidden" id="post-edit-id" value="">
  </div>

  <div class="posts-modal-footer">
    <button type="button" class="posts-btn-secondary" onclick="Posts.saveDraft()">💾 Brouillon</button>
    <button type="button" class="posts-btn-secondary" onclick="Posts.openSchedule()">🕐 Programmer</button>
    <button type="button" class="posts-btn-primary" onclick="Posts.submitPost()">📢 Publier</button>
  </div>

  <!-- Programmer -->
  <div id="posts-schedule-panel" style="display:none;padding:12px 24px;border-top:1px solid var(--border,#e5e7eb);">
    <label class="posts-label">📅 Date et heure de publication</label>
    <input type="datetime-local" id="post-programmed-at" class="posts-input" style="max-width:260px;">
    <button type="button" class="posts-btn-primary" style="margin-top:8px;" onclick="Posts.submitPost('programme')">Programmer</button>
  </div>
</div>`;

  modal.addEventListener('click', e => { if (e.target === modal) Posts.closeModal(); });
  document.body.appendChild(modal);

  // Liste des médias en mémoire
  window._postMedias = [];
}

/* ── Modal de contribution ── */
function buildContributeModal() {
  if (document.getElementById('posts-contribute-modal')) return;
  const modal = document.createElement('div');
  modal.id = 'posts-contribute-modal';
  modal.className = 'posts-modal-overlay';
  modal.style.display = 'none';
  modal.innerHTML = `
<div class="posts-modal-box" style="max-width:480px;">
  <div class="posts-modal-header">
    <h2 class="posts-modal-title">🤝 Je souhaite contribuer</h2>
    <button class="posts-modal-close" onclick="Posts.closeContributeModal()">✕</button>
  </div>
  <div class="posts-modal-body">
    <p style="color:var(--text-secondary,#6b7280);margin-bottom:16px;">Choisissez comment vous souhaitez contribuer à cette publication :</p>
    <div id="contrib-options" class="contrib-options-list">
      ${CONTRIBUTIONS.map(c=>`
        <label class="contrib-option">
          <input type="radio" name="contrib-type" value="${c}">
          <span>${c}</span>
        </label>`).join('')}
      <label class="contrib-option">
        <input type="radio" name="contrib-type" value="Autre">
        <span>Autre</span>
      </label>
    </div>
    <textarea id="contrib-message" class="posts-textarea" rows="3" placeholder="Message complémentaire (optionnel)…" style="margin-top:12px;"></textarea>
    <input type="hidden" id="contrib-post-id" value="">
  </div>
  <div class="posts-modal-footer">
    <button class="posts-btn-secondary" onclick="Posts.closeContributeModal()">Annuler</button>
    <button class="posts-btn-primary" onclick="Posts.submitContribution()">Envoyer</button>
  </div>
</div>`;
  modal.addEventListener('click', e => { if (e.target === modal) Posts.closeContributeModal(); });
  document.body.appendChild(modal);
}

/* ── Modal de vue détaillée (façon Facebook) ── */
function buildDetailModal() {
  ensureFilCartouchesCss();
  if (document.getElementById('posts-detail-modal')) return;
  const modal = document.createElement('div');
  modal.id = 'posts-detail-modal';
  modal.className = 'posts-modal-overlay pd-overlay';
  modal.style.display = 'none';
  modal.innerHTML = `
<div class="pd-box">
  <button class="pd-close" onclick="Posts.closeDetail()" title="Fermer">✕</button>
  <button class="pd-nav pd-nav-prev" id="pd-nav-prev" onclick="Posts.detailPrev()" title="Publication précédente (↑)" aria-label="Publication précédente">︿</button>
  <button class="pd-nav pd-nav-next" id="pd-nav-next" onclick="Posts.detailNext()" title="Publication suivante (↓)" aria-label="Publication suivante">﹀</button>
  <button class="pd-side-zone pd-side-prev" id="pd-side-prev" onclick="Posts.detailPrev()" title="Publication précédente (←)" aria-label="Publication précédente">‹</button>
  <button class="pd-side-zone pd-side-next" id="pd-side-next" onclick="Posts.detailNext()" title="Publication suivante (→)" aria-label="Publication suivante">›</button>
  <div class="pd-hint" id="pd-hint" aria-hidden="true">↕ Faites défiler ou balayez pour changer de publication</div>
  <div class="pd-media" id="pd-media"></div>
  <div class="pd-side">
    <div class="pd-header" id="pd-header"></div>
    <div class="pd-caption" id="pd-caption"></div>
    <div class="pd-statsbar" id="pd-statsbar"></div>
    <div class="pd-actions" id="pd-actions"></div>
    <div class="pd-comments" id="pd-comments"></div>
    <div class="pd-invite" id="pd-invite" style="display:none"></div>
    <div class="pd-comment-form">
      <textarea id="pd-comment-input" class="post-comment-input" placeholder="Écrire un commentaire…" rows="1"></textarea>
      <button class="btn-primary btn-sm" onclick="Posts.detailSubmitComment()">Publier</button>
    </div>
  </div>
</div>`;
  modal.addEventListener('click', e => { if (e.target === modal) Posts.closeDetail(); });
  document.body.appendChild(modal);
  bindDetailGestures(modal.querySelector('.pd-media'));
}

/* Balayage vertical (tactile) et molette/pavé tactile sur la zone média de la vue détaillée :
   passer à la publication suivante/précédente sans viser un bouton (2026-10-05, demande
   explicite : « un bouton, ou un balayage du haut vers le bas »). Limité à la zone média : la
   colonne de droite (commentaires) garde son propre défilement, jamais détourné. */
function bindDetailGestures(zone) {
  if (!zone) return;
  let startY = 0, startX = 0, suivi = false;
  zone.addEventListener('touchstart', e => {
    if (e.touches.length !== 1) { suivi = false; return; }
    suivi = true; startY = e.touches[0].clientY; startX = e.touches[0].clientX;
  }, { passive: true });
  zone.addEventListener('touchend', e => {
    if (!suivi) return; suivi = false;
    const t = e.changedTouches[0];
    const dy = startY - t.clientY, dx = startX - t.clientX;
    if (Math.abs(dy) < 60 || Math.abs(dy) < Math.abs(dx) * 1.5) return;
    if (dy > 0) Posts.detailNext(); else Posts.detailPrev();
  }, { passive: true });
  let verrouMolette = false;
  zone.addEventListener('wheel', e => {
    if (Math.abs(e.deltaY) < 30 || Math.abs(e.deltaY) < Math.abs(e.deltaX)) return;
    e.preventDefault();
    if (verrouMolette) return;
    verrouMolette = true;
    setTimeout(() => { verrouMolette = false; }, 650);
    if (e.deltaY > 0) Posts.detailNext(); else Posts.detailPrev();
  }, { passive: false });
}

/* ── Styles CSS injectés ── */
function injectStyles() {
  if (document.getElementById('posts-styles')) return;
  const s = document.createElement('style');
  s.id = 'posts-styles';
  s.textContent = `
/* ── Post Card ── */
.post-card{background:#fff;border-radius:12px;border:1px solid #e5e7eb;margin-bottom:16px;overflow:hidden;transition:box-shadow .2s;}
.post-card:hover{box-shadow:0 2px 12px rgba(0,0,0,.08);}
.post-header{display:flex;align-items:flex-start;justify-content:space-between;padding:16px 16px 8px;}
.post-auteur-link{display:flex;gap:10px;text-decoration:none;color:inherit;flex:1;min-width:0;}
.post-auteur-info{display:flex;flex-direction:column;gap:2px;min-width:0;}
.post-auteur-name{font-weight:700;font-size:.95rem;color:#111;display:flex;align-items:center;gap:4px;flex-wrap:wrap;}
.post-auteur-titre{font-size:.8rem;color:#6b7280;}
.post-meta{font-size:.78rem;color:#9ca3af;}
.post-certif{background:#0284c7;color:#fff;border-radius:50%;width:16px;height:16px;display:inline-flex;align-items:center;justify-content:center;font-size:.6rem;flex-shrink:0;}
.post-accre-badge{font-size:.85rem;}
.post-header-right{display:flex;align-items:center;gap:6px;flex-shrink:0;}
.post-badge{background:#fff7ed;color:#c2410c;border:1px solid #fed7aa;border-radius:20px;padding:2px 10px;font-size:.75rem;font-weight:600;white-space:nowrap;}
.post-badge-loc{background:#f0fdf4;color:#15803d;border-color:#bbf7d0;}
/* Body */
.post-body{padding:4px 16px 12px;font-size:.95rem;line-height:1.6;color:#1f2937;white-space:pre-wrap;word-break:break-word;}
.post-voir-plus{display:inline-block;margin-top:4px;background:none;border:none;padding:0;color:#ff6b00;font-weight:700;font-size:.9rem;cursor:pointer;}
.post-voir-plus:hover{text-decoration:underline;}
.post-riche{line-height:1.55;word-break:break-word;}
.post-riche p{margin:0 0 .6em;}
.post-riche h2,.post-riche h3,.post-riche h4{margin:.5em 0 .3em;line-height:1.25;}
.post-riche h2{font-size:1.25em;}.post-riche h3{font-size:1.12em;}.post-riche h4{font-size:1em;}
.post-riche ul,.post-riche ol{margin:.2em 0 .7em;padding-left:1.4em;}
.post-riche blockquote{margin:.4em 0 .7em;padding:.2em 0 .2em .9em;border-left:3px solid #c9971c;opacity:.92;}
.post-riche a{color:#c9971c;}
.posts-aide-corps{font-size:12px;color:var(--muted,#6b7280);margin:6px 2px 0;}
.post-riche-replie{max-height:9.5em;overflow:hidden;-webkit-mask-image:linear-gradient(#000 70%,transparent);mask-image:linear-gradient(#000 70%,transparent);}
.post-article-titre{font-size:1.1rem;font-weight:700;color:#111;margin-bottom:8px;}
.post-titre{margin:0;padding:4px 16px 10px;font-size:1.2rem;line-height:1.35;font-weight:400;color:#0f172a;word-break:break-word;}
.post-titre strong,.post-titre b{font-weight:800;}
.post-hashtag{color:#ff6b00;text-decoration:none;font-weight:500;}
.post-hashtag:hover{text-decoration:underline;}
.post-mention{color:#0284c7;}
.post-hashtags{padding:4px 16px 8px;display:flex;flex-wrap:wrap;gap:6px;}
/* Médias (2026-09-16, demande explicite : photos affichées entières, jamais coupées,
   à l'image de LinkedIn) */
.post-media-grid{display:grid;gap:4px;padding:0 16px 12px;}
.post-media-item{position:relative;background:#111;border-radius:8px;overflow:hidden;cursor:zoom-in;}
/* Fond flouté généré depuis l'image affichée elle-même (2026-09-30, demande explicite) :
   comble l'espace vide autour d'une image qui ne remplit pas son cadre par un fond "adapté
   à sa couleur dominante", au lieu d'un gris neutre fixe. Purement décoratif → aria-hidden. */
.post-media-bg{position:absolute;inset:-12px;width:calc(100% + 24px);height:calc(100% + 24px);object-fit:cover;filter:blur(26px) saturate(1.35) brightness(.82);transform:scale(1.08);z-index:0;pointer-events:none;}
.post-media-fg{position:relative;z-index:1;width:100%;display:block;}
/* Une seule image : hauteur naturelle (aucun recadrage) — juste plafonnée pour qu'une image
   très haute n'envahisse pas tout le fil ; au-delà du plafond elle est "contenue" (image
   entière rétrécie, jamais tronquée) plutôt que recadrée. */
.post-media-grid--single .post-media-item img.post-media-fg{height:auto;max-height:520px;object-fit:contain;}
/* Plusieurs images : grille carrée pour un alignement propre, mais chaque image reste
   entièrement visible dedans (object-fit:contain sur fond neutre) au lieu d'être recadrée
   pour remplir la case (cover) comme c'était le cas avant. */
.post-media-grid--multi .post-media-item{aspect-ratio:1/1;}
.post-media-grid--multi .post-media-item img.post-media-fg{height:100%;object-fit:contain;}
.post-media-video{padding:0 16px 12px;}
.post-media-audio{padding:0 16px;}
.post-media-docs{display:flex;flex-wrap:wrap;gap:8px;padding:8px 16px;}
.post-doc-chip{display:inline-flex;align-items:center;gap:4px;background:#f3f4f6;border:1px solid #e5e7eb;border-radius:8px;padding:6px 12px;font-size:.82rem;color:#374151;text-decoration:none;}
.post-doc-chip:hover{background:#e5e7eb;}
.post-link-preview{display:block;margin:0 16px 12px;padding:10px 14px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;color:#0284c7;text-decoration:none;font-size:.88rem;}
.post-link-preview:hover{background:#e0f2fe;}
/* Repost */
.post-repost-banner{margin:0 16px 12px;padding:10px;background:#f9fafb;border-left:3px solid #ff6b00;border-radius:0 8px 8px 0;}
.post-repost-banner>span{font-size:.8rem;color:#6b7280;display:block;margin-bottom:6px;}
.post-repost-original{background:#fff;border:1px solid #e5e7eb;border-radius:8px;padding:10px;font-size:.88rem;}
.post-repost-original strong{display:block;margin-bottom:4px;}
.post-repost-original p{color:#4b5563;margin:0;}
.post-repost-cr{display:flex;gap:12px;align-items:flex-start;flex-wrap:wrap;}
.post-repost-cr img{width:110px;height:82px;object-fit:cover;border-radius:8px;flex:none;}
.post-repost-cr>div{flex:1;min-width:200px;}
.post-repost-cr-t{font-weight:800;font-size:1rem;color:#0D2B4E;margin-bottom:4px;}
.post-repost-cr .cr-btn{display:inline-block;margin-top:8px;}
/* Stats bar */
.post-stats-bar{display:flex;gap:16px;padding:4px 16px;font-size:.8rem;color:#6b7280;border-top:1px solid #f3f4f6;border-bottom:1px solid #f3f4f6;}
.post-stats-item{cursor:default;}
/* Actions */
.post-actions{display:flex;align-items:center;padding:4px 8px;gap:2px;flex-wrap:wrap;}
.post-action-btn{display:inline-flex;align-items:center;gap:4px;background:none;border:none;color:#6b7280;cursor:pointer;padding:6px 10px;border-radius:8px;font-size:.85rem;transition:background .15s,color .15s;}
.post-action-btn:hover,.post-action-btn.active{background:#fff7ed;color:#ff6b00;}
.post-action-count{font-size:.8rem;}
.post-contribute-btn{color:#0284c7;font-weight:600;}
.post-contribute-btn:hover{background:#e0f2fe!important;color:#0284c7!important;}
.post-action-btn-danger:hover{background:#fef2f2!important;color:#dc2626!important;}
/* Reaction menu */
.post-reactions-wrap{position:relative;}
.post-reaction-menu{display:none;position:absolute;bottom:110%;left:0;background:#fff;border:1px solid #e5e7eb;border-radius:30px;padding:6px 10px;box-shadow:0 4px 20px rgba(0,0,0,.12);flex-direction:row;gap:4px;z-index:200;white-space:nowrap;}
.post-reaction-menu.open{display:flex;}
.post-react-btn{background:none;border:none;cursor:pointer;font-size:1.4rem;padding:2px 4px;border-radius:6px;transition:transform .15s;}
.post-react-btn:hover{transform:scale(1.3);}
/* Menu dropdown */
.post-menu-wrap{position:relative;}
.post-menu-btn{background:none;border:none;cursor:pointer;color:#9ca3af;font-size:1.2rem;padding:4px 8px;border-radius:6px;line-height:1;}
.post-menu-btn:hover{background:#f3f4f6;}
.post-menu-dropdown{display:none;position:absolute;right:0;top:110%;background:#fff;border:1px solid #e5e7eb;border-radius:8px;box-shadow:0 4px 20px rgba(0,0,0,.12);min-width:180px;z-index:200;overflow:hidden;}
.post-menu-dropdown.open{display:block;}
.post-menu-item{display:block;width:100%;text-align:left;background:none;border:none;padding:10px 16px;cursor:pointer;font-size:.88rem;color:#374151;}
.post-menu-item:hover{background:#f9fafb;}
.post-menu-danger{color:#dc2626!important;}
.post-menu-danger:hover{background:#fef2f2!important;}
/* Comments */
.post-comments-section{border-top:1px solid #f3f4f6;padding:12px 16px;}
.post-comments-list{display:flex;flex-direction:column;gap:10px;margin-bottom:12px;}
.post-comment{display:flex;gap:8px;align-items:flex-start;}
.post-comment-bubble{background:#f9fafb;border-radius:12px;padding:8px 12px;flex:1;}
.post-comment-author{font-weight:600;font-size:.83rem;color:#374151;margin-bottom:2px;}
.post-comment-text{font-size:.88rem;color:#1f2937;line-height:1.5;}
.post-comment-time{font-size:.75rem;color:#9ca3af;margin-top:4px;}
.post-comment-form{display:flex;flex-direction:column;gap:8px;}
.post-comment-input{width:100%;border:1px solid #e5e7eb;border-radius:8px;padding:8px 12px;font-size:.88rem;resize:vertical;font-family:inherit;}
.post-comment-input:focus{outline:none;border-color:#ff6b00;}
.post-comment-actions{display:flex;justify-content:flex-end;}
/* ── Vue détaillée d'une publication, façon Facebook (2026-09-30, demande explicite) :
   clic sur une image → publication à gauche, réactions + commentaires TOUJOURS ouverts
   (jamais de bouton pour les replier) à droite. ── */
.pd-overlay{padding:0;}
/* z-index (2026-10-12) : .posts-modal-overlay{z-index:1000}, déclarée plus bas avec le même poids, écrasait l'ancien .pd-overlay{z-index:1200} —
   la bulle flottante des assistants (#assist-hub-fab, z-index 1097) passait alors AU-DESSUS de la fenêtre et recouvrait le bouton « Publier »
   des commentaires : un clic ouvrait la messagerie au lieu d'envoyer. Sélecteur plus précis : la fenêtre repasse au-dessus de la bulle. */
.posts-modal-overlay.pd-overlay{z-index:1200;}
.tuto-cta{display:inline-flex;align-items:center;gap:9px;margin:4px 16px 12px;padding:9px 16px;border:none;border-radius:99px;background:linear-gradient(135deg,#F26422,#e0501a);color:#fff;font-family:inherit;font-weight:800;font-size:.9rem;text-decoration:none;min-height:40px;cursor:pointer;}
.tuto-cta:hover{filter:brightness(1.07);}
.tuto-cta:focus-visible{outline:3px solid #2563EB;outline-offset:2px;}
.tuto-cta-play{display:inline-flex;align-items:center;justify-content:center;width:22px;height:22px;border-radius:50%;background:rgba(255,255,255,.25);font-size:.7rem;padding-left:2px;}
.pd-caption .tuto-cta{margin:12px 0 0;}
/* Le bandeau cookies (z-index 9999, fixé en bas) recouvrait le champ et le bouton « Publier » tant qu'il n'était pas accepté : il se
   met en retrait pendant que la fenêtre de publication est AFFICHÉE (elle reste dans la page, masquée, une fois fermée), et revient dès sa fermeture (le choix reste à faire). */
body:has(.pd-overlay:not([style*="display: none"])) #da-cookie-banner{display:none !important;}
.pd-box{position:relative;background:#000;width:100%;height:100%;max-width:1280px;max-height:900px;display:flex;border-radius:12px;overflow:hidden;}
.pd-close{position:absolute;top:14px;right:14px;width:36px;height:36px;border-radius:50%;background:rgba(255,255,255,.15);border:none;color:#fff;font-size:16px;cursor:pointer;z-index:5;}
.pd-close:hover{background:rgba(255,255,255,.28);}
/* Navigation "publication précédente / suivante" (2026-09-30, demande explicite) : parcourt
   la liste des posts actuellement chargés (Posts._feedIds), sans fermer la vue détaillée.
   Passée à la verticale le 2026-10-05 (demande explicite : ↑ ↓ / balayage haut-bas), boutons
   empilés sur le bord droit de la zone média, juste à gauche de la colonne de commentaires. */
.pd-nav{position:absolute;width:44px;height:44px;border-radius:50%;background:rgba(0,0,0,.45);border:1px solid rgba(255,255,255,.18);color:#fff;font-size:20px;line-height:1;cursor:pointer;z-index:5;display:flex;align-items:center;justify-content:center;transition:background .15s,opacity .15s;}
.pd-nav:hover{background:rgba(0,0,0,.7);}
.pd-nav:focus-visible{outline:2px solid #ff6b00;outline-offset:2px;}
.pd-nav:disabled{opacity:0;pointer-events:none;}
.pd-nav-prev{right:414px;top:calc(50% - 52px);}
.pd-nav-next{right:414px;top:calc(50% + 8px);}
@media(max-width:760px){.pd-nav-prev{right:12px;top:calc(21vh - 52px);}.pd-nav-next{right:12px;top:calc(21vh + 8px);}}
.pd-hint{position:absolute;left:50%;bottom:16px;transform:translateX(-50%);z-index:4;background:rgba(0,0,0,.6);color:#fff;font-size:12px;padding:6px 14px;border-radius:99px;pointer-events:none;opacity:0;transition:opacity .4s;white-space:nowrap;max-width:90%;overflow:hidden;text-overflow:ellipsis;}
.pd-hint.show{opacity:1;}
@media(min-width:761px){.pd-hint{left:calc((100% - 400px)/2);}}
@media(max-width:760px){.pd-hint{bottom:auto;top:calc(42vh - 40px);}}
.pd-profil-btn{display:inline-flex;align-items:center;gap:6px;margin-top:10px;padding:7px 14px;border:1.5px solid var(--orange,#ff6b00);color:var(--orange,#ff6b00);border-radius:99px;font-size:12.5px;font-weight:700;text-decoration:none;background:#fff;}
.pd-profil-btn:hover{background:var(--orange,#ff6b00);color:#fff;}
@keyframes pdSlideNext{from{opacity:.25;transform:translateY(34px);}to{opacity:1;transform:none;}}
@keyframes pdSlidePrev{from{opacity:.25;transform:translateY(-34px);}to{opacity:1;transform:none;}}
.pd-box.pd-anim-next .pd-media,.pd-box.pd-anim-next .pd-side{animation:pdSlideNext .24s ease-out;}
.pd-box.pd-anim-prev .pd-media,.pd-box.pd-anim-prev .pd-side{animation:pdSlidePrev .24s ease-out;}
@media(prefers-reduced-motion:reduce){.pd-box.pd-anim-next .pd-media,.pd-box.pd-anim-next .pd-side,.pd-box.pd-anim-prev .pd-media,.pd-box.pd-anim-prev .pd-side{animation:none;}}
/* Case publicitaire dans la navigation (emplacement « Vue publication restreinte ») : pas de
   statistiques, de réactions ni de commentaires — rien à commenter sur une publicité. */
.pd-overlay.pd-ad-mode .pd-statsbar,.pd-overlay.pd-ad-mode .pd-comments,.pd-overlay.pd-ad-mode .pd-comment-form,.pd-overlay.pd-ad-mode .pd-invite{display:none;}
.pd-ad-media{width:100%;height:100%;display:flex;align-items:center;justify-content:center;position:relative;background:#0b0b0c;}
.pd-ad-media img,.pd-ad-media video{max-width:100%;max-height:100%;object-fit:contain;display:block;}
.pd-ad-badge{position:absolute;top:14px;left:14px;background:#B84C1A;color:#fff;font-size:11px;font-weight:800;padding:4px 12px;border-radius:99px;letter-spacing:.03em;}
.pd-ad-cta{display:inline-block;margin:6px 16px 12px;padding:10px 20px;background:var(--orange,#ff6b00);color:#fff;border-radius:10px;font-weight:700;text-decoration:none;font-size:14px;}
.pd-media{flex:1;min-width:0;background:#0b0b0c;display:flex;align-items:center;justify-content:center;overflow:hidden;position:relative;touch-action:none;}
.pd-media .post-media-grid{width:100%;height:100%;padding:0!important;margin:0;}
.pd-media .post-media-item{border-radius:0;height:100%;}
.pd-media .post-media-fg{max-height:none!important;height:100%!important;width:100%!important;object-fit:contain!important;}
.pd-side{width:400px;flex:none;background:#fff;display:flex;flex-direction:column;max-height:100%;}
.pd-header{padding:14px 16px;border-bottom:1px solid #f0f1f3;flex:none;}
.pd-caption{padding:12px 16px;font-size:13.5px;line-height:1.55;color:#1f2937;border-bottom:1px solid #f0f1f3;flex:none;max-height:min(46vh,420px);overflow-y:auto;white-space:pre-wrap;word-break:break-word;}
.pd-caption .post-titre{padding:0 0 8px;}
.pd-texte{width:100%;height:100%;overflow-y:auto;display:flex;box-sizing:border-box;padding:48px 44px;color:#fff;}
.pd-texte-inner{margin:auto;width:100%;max-width:580px;}
.pd-texte-titre{margin:0 0 18px;font-size:1.7rem;line-height:1.25;font-weight:400;color:#fff;word-break:break-word;}
.pd-texte-titre strong,.pd-texte-titre b{font-weight:800;}
.pd-texte-corps{font-size:1.08rem;line-height:1.65;white-space:pre-wrap;word-break:break-word;}
.pd-texte a{color:#fff!important;text-decoration:underline;}
.pd-texte .post-media-docs,.pd-texte .post-media-audio,.pd-texte .post-link-preview{margin-top:20px;}
/* Vidéo seule dans la fenêtre de lecture : elle occupe toute la zone (2026-10-28, signalé : toutes les vidéos étaient minuscules face à l'espace).
   « :only-child » ne marchait plus depuis que le bouton « Plein écran » (media-viewer.js) est ajouté À CÔTÉ de la vidéo : la règle ne s'appliquait plus
   et le style en ligne (hauteur max. 300 px) reprenait la main. « :only-of-type » ne compte que les <div> : le bouton ne gêne plus. */
.pd-media > .post-media-video:only-of-type{width:100%;height:100%;}
.pd-media > .post-media-video:only-of-type video{width:100%!important;height:100%!important;max-height:none!important;border-radius:0!important;}
@media(max-width:760px){.pd-texte{padding:28px 20px;}.pd-texte-titre{font-size:1.35rem;}}
.pd-statsbar{display:flex;gap:14px;padding:8px 16px;font-size:.8rem;color:#6b7280;border-bottom:1px solid #f0f1f3;flex:none;}
.pd-actions{display:flex;align-items:center;padding:4px 10px;gap:2px;border-bottom:1px solid #f0f1f3;flex:none;flex-wrap:wrap;}
.pd-comments{flex:1;overflow-y:auto;padding:14px 16px;display:flex;flex-direction:column;gap:12px;}
.pd-invite{flex:none;padding:14px 16px;background:#1A1204;color:#F3E6C0;border-top:1px solid #3a2c0e;}
.pd-invite-txt{font-size:13.5px;line-height:1.45;margin-bottom:10px;}
.pd-invite-txt strong{color:#E8C879;}
.pd-invite-btns{display:flex;gap:8px;flex-wrap:wrap;}
.pd-invite-cta,.pd-invite-alt{flex:1 1 130px;text-align:center;font-weight:700;font-size:14px;padding:11px 14px;border-radius:10px;text-decoration:none;min-height:44px;box-sizing:border-box;display:flex;align-items:center;justify-content:center;}
.pd-invite-cta{background:linear-gradient(135deg,#E8C879,#B98A2E);color:#1A1204;}
.pd-invite-alt{background:transparent;color:#E8C879;border:1px solid #B98A2E;}
.pd-invite a:focus-visible{outline:2px solid #fff;outline-offset:2px;}
.pd-comment-form{flex:none;display:flex;align-items:flex-end;gap:8px;padding:10px 16px;border-top:1px solid #f0f1f3;}
.pd-comment-form textarea{flex:1;}
@media(max-width:760px){
  .pd-box{flex-direction:column;max-height:100vh;border-radius:0;}
  .pd-media{flex:none;height:42vh;}
  .pd-side{width:100%;flex:1;}
}
/* Bouton créer post */
.posts-create-trigger{display:flex;align-items:center;gap:10px;background:#fff;border:1px solid #e5e7eb;border-radius:12px;padding:12px 16px;cursor:pointer;width:100%;text-align:left;color:#9ca3af;font-size:.95rem;transition:border-color .2s,box-shadow .2s;margin-bottom:16px;}
.posts-create-trigger:hover{border-color:#ff6b00;box-shadow:0 0 0 3px rgba(255,107,0,.08);}
.posts-create-trigger .pct-avatar{width:40px;height:40px;border-radius:50%;background:#f3f4f6;display:flex;align-items:center;justify-content:center;font-size:1.2rem;flex-shrink:0;}
.posts-create-trigger-text{flex:1;}
.posts-create-trigger-actions{display:flex;gap:8px;flex-wrap:wrap;}
.pct-action-btn{display:inline-flex;align-items:center;gap:4px;background:none;border:none;color:#6b7280;cursor:pointer;padding:6px 10px;border-radius:8px;font-size:.82rem;}
.pct-action-btn:hover{background:#f3f4f6;color:#374151;}
/* Modal */
.posts-modal-overlay{position:fixed;inset:0;background:rgba(0,0,0,.5);z-index:1000;display:flex;align-items:center;justify-content:center;padding:16px;}
.posts-modal-box{background:#fff;border-radius:16px;width:100%;max-width:580px;max-height:90vh;overflow-y:auto;box-shadow:0 20px 60px rgba(0,0,0,.2);}
.posts-modal-header{display:flex;align-items:center;justify-content:space-between;padding:16px 20px;border-bottom:1px solid #e5e7eb;position:sticky;top:0;background:#fff;z-index:1;}
.posts-modal-title{font-size:1.1rem;font-weight:700;color:#111;margin:0;}
.posts-modal-close{background:none;border:none;cursor:pointer;font-size:1.2rem;color:#6b7280;width:32px;height:32px;border-radius:50%;display:flex;align-items:center;justify-content:center;}
.posts-modal-close:hover{background:#f3f4f6;}
.posts-modal-body{padding:16px 20px;}
.posts-modal-footer{padding:12px 20px;border-top:1px solid #e5e7eb;display:flex;justify-content:flex-end;gap:8px;sticky:bottom 0;}
.posts-modal-hd-actions{display:flex;align-items:center;gap:8px;flex:0 0 auto;}
.posts-brl-btn{display:inline-flex;align-items:center;gap:6px;background:#f3f4f6;color:#374151;border:1px solid #e5e7eb;border-radius:999px;padding:7px 14px;font-size:.82rem;font-weight:700;cursor:pointer;white-space:nowrap;}
.posts-brl-btn:hover,.posts-brl-btn[aria-expanded="true"]{background:#fff7ed;border-color:#ff6b00;color:#9a3412;}
.posts-brl-n{background:#ff6b00;color:#fff;border-radius:999px;min-width:20px;padding:1px 6px;font-size:.72rem;font-weight:800;text-align:center;}
.posts-brl-panel{padding:16px 20px;}
.posts-brl-info{margin:0 0 12px;font-size:.88rem;color:#4b5563;}
.posts-brl-item{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;border:1px solid #e5e7eb;border-radius:12px;padding:12px 14px;margin-bottom:10px;}
.posts-brl-txt{min-width:0;flex:1 1 220px;}
.posts-brl-txt b{display:block;font-size:.92rem;color:#111827;overflow-wrap:anywhere;}
.posts-brl-txt small{display:block;margin-top:2px;font-size:.78rem;color:#6b7280;}
.posts-brl-act{display:flex;align-items:center;gap:6px;flex-wrap:wrap;}
.posts-brl-act button{border:1px solid #d1d5db;background:#fff;color:#374151;border-radius:999px;padding:6px 13px;font-size:.8rem;font-weight:700;cursor:pointer;}
.posts-brl-act button.posts-brl-pub{background:#ff6b00;border-color:#ff6b00;color:#fff;}
.posts-brl-act button.posts-brl-sup{color:#b91c1c;border-color:#fecaca;}
.posts-brl-act button:disabled{opacity:.55;cursor:progress;}
.posts-brl-conf{font-size:.8rem;font-weight:700;color:#b91c1c;}
.posts-brl-vide{padding:18px 4px;color:#6b7280;font-size:.9rem;}
.posts-field{margin-bottom:14px;}
.posts-field-sm{display:flex;flex-direction:column;gap:4px;}
.posts-label{font-size:.82rem;font-weight:600;color:#374151;margin-bottom:4px;display:block;}
.posts-textarea{width:100%;border:1px solid #e5e7eb;border-radius:8px;padding:10px 12px;font-size:.95rem;resize:vertical;font-family:inherit;min-height:100px;box-sizing:border-box;}
.posts-textarea:focus{outline:none;border-color:#ff6b00;}
.posts-input{border:1px solid #e5e7eb;border-radius:8px;padding:8px 12px;font-size:.88rem;font-family:inherit;width:100%;box-sizing:border-box;}
.posts-input:focus{outline:none;border-color:#ff6b00;}
.posts-select{border:1px solid #e5e7eb;border-radius:8px;padding:8px 12px;font-size:.88rem;background:#fff;width:100%;box-sizing:border-box;}
.posts-select:focus{outline:none;border-color:#ff6b00;}
.posts-counter{text-align:right;font-size:.75rem;color:#9ca3af;margin-top:4px;}
.posts-options-grid{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-bottom:14px;}
.posts-media-toolbar{display:flex;gap:6px;flex-wrap:wrap;margin-bottom:8px;}
.posts-media-btn{background:#f9fafb;border:1px solid #e5e7eb;border-radius:8px;padding:6px 12px;cursor:pointer;font-size:.82rem;display:inline-flex;align-items:center;gap:4px;}
.posts-media-btn:hover{border-color:#ff6b00;color:#ff6b00;}
.posts-medias-list{display:flex;flex-direction:column;gap:6px;}
.posts-media-item{display:flex;align-items:center;gap:8px;background:#f9fafb;border:1px solid #e5e7eb;border-radius:8px;padding:6px 10px;font-size:.82rem;}
.posts-media-item input{flex:1;border:none;background:none;font-size:.82rem;outline:none;font-family:inherit;}
.posts-media-remove{background:none;border:none;cursor:pointer;color:#dc2626;font-size:1rem;padding:0 4px;}
.posts-btn-primary{background:#ff6b00;color:#fff;border:none;border-radius:8px;padding:8px 18px;font-size:.9rem;font-weight:600;cursor:pointer;}
.posts-btn-primary:hover{background:#e05e00;}
.posts-btn-secondary{background:#f3f4f6;color:#374151;border:none;border-radius:8px;padding:8px 18px;font-size:.9rem;font-weight:600;cursor:pointer;}
.posts-btn-secondary:hover{background:#e5e7eb;}
/* Contribution */
.contrib-options-list{display:flex;flex-direction:column;gap:8px;}
.contrib-option{display:flex;align-items:center;gap:10px;padding:10px;border:1px solid #e5e7eb;border-radius:8px;cursor:pointer;transition:border-color .15s;}
.contrib-option:hover{border-color:#0284c7;}
.contrib-option input[type=radio]{accent-color:#0284c7;}
/* Feed filter */
.posts-feed-filters{display:flex;gap:6px;flex-wrap:wrap;margin-bottom:16px;overflow-x:auto;padding-bottom:4px;}
.posts-feed-filter{background:#f3f4f6;border:none;border-radius:20px;padding:6px 14px;font-size:.82rem;cursor:pointer;white-space:nowrap;color:#374151;}
.posts-feed-filter.active{background:#ff6b00;color:#fff;}
/* Bouton flottant */
.posts-fab{position:fixed;bottom:80px;right:20px;width:52px;height:52px;background:#ff6b00;color:#fff;border:none;border-radius:50%;font-size:1.5rem;box-shadow:0 4px 16px rgba(255,107,0,.4);cursor:pointer;z-index:100;display:flex;align-items:center;justify-content:center;transition:transform .2s;}
.posts-fab:hover{transform:scale(1.1);}
@media(max-width:600px){
  .posts-options-grid{grid-template-columns:1fr;}
  .post-actions{gap:0;}
  .post-action-btn{padding:6px 7px;font-size:.8rem;}
  .post-contribute-btn{font-size:.75rem;}
}`;
  document.head.appendChild(s);
  /* Fenêtres de création / contribution en Nuit dorée sur TOUTES les pages (2026-11-10) : feuille partagée,
     indépendante de `body.nd` (avant, seules quelques pages avaient le style sombre → fenêtre blanche, titre invisible). */
  if (!document.getElementById('posts-modal-nd-css')) {
    const l = document.createElement('link');
    l.id = 'posts-modal-nd-css';
    l.rel = 'stylesheet';
    l.href = 'assets/posts-modal-nuit-doree.css?v=1';
    document.head.appendChild(l);
  }
}

/* ══════════════════════════════════════════════
   API Publique : window.Posts
══════════════════════════════════════════════ */
const Posts = {
  _currentUserId: null,
  _editingId: null,

  init(userId) {
    this._currentUserId = userId;
    injectStyles();
    buildCreateModal();
    buildContributeModal();
    buildDetailModal();
    // Fermer menus sur clic extérieur
    document.addEventListener('click', e => {
      if (!e.target.closest('.post-menu-wrap')) document.querySelectorAll('.post-menu-dropdown.open').forEach(d => d.classList.remove('open'));
      if (!e.target.closest('.post-reactions-wrap')) document.querySelectorAll('.post-reaction-menu.open').forEach(d => d.classList.remove('open'));
    });
    // Échap ferme la vue détaillée ; ↓ / ↑ (ou ← →, J / K) passent à la publication suivante /
    // précédente (sauf si le focus est dans un champ de saisie, ex. le commentaire)
    document.addEventListener('keydown', e => {
      const dm = document.getElementById('posts-detail-modal');
      if (!dm || dm.style.display === 'none') return;
      if (e.key === 'Escape') { Posts.closeDetail(); return; }
      if (['INPUT', 'TEXTAREA'].includes(document.activeElement?.tagName) || document.activeElement?.isContentEditable) return;
      if (e.key === 'ArrowDown' || e.key === 'ArrowRight' || e.key === 'j' || e.key === 'J') { e.preventDefault(); Posts.detailNext(); }
      else if (e.key === 'ArrowUp' || e.key === 'ArrowLeft' || e.key === 'k' || e.key === 'K') { e.preventDefault(); Posts.detailPrev(); }
    });
  },

  /* ── Bouton déclencheur ── */
  renderTrigger(containerId) {
    const el = document.getElementById(containerId);
    if (!el) return;
    el.innerHTML = `
      <div class="posts-create-trigger" onclick="Posts.openModal()">
        <div class="pct-avatar">✍️</div>
        <div class="posts-create-trigger-text">Quoi de neuf ? Partagez avec la communauté…</div>
      </div>
      <div class="posts-create-trigger-actions">
        <button class="pct-action-btn" onclick="event.stopPropagation();Posts.openModal('photo')">🖼️ Photo</button>
        <button class="pct-action-btn" onclick="event.stopPropagation();Posts.openModal('video')">🎥 Vidéo</button>
        <button class="pct-action-btn" onclick="event.stopPropagation();Posts.openModal('article')">📰 Article</button>
        <button class="pct-action-btn" onclick="event.stopPropagation();Posts.openModal()">📝 Texte</button>
      </div>`;
  },

  /* ── Ouvrir modal ── */
  openModal(type, draftPost) {
    if (!this._currentUserId) {
      if (typeof showToast === 'function') showToast('Connectez-vous pour publier.', 'error');
      else alert('Connectez-vous pour publier.');
      return;
    }
    buildCreateModal();
    const modal = document.getElementById('posts-create-modal');
    modal.style.display = 'flex';
    document.body.style.overflow = 'hidden';
    window._postMedias = [];
    this._editingId = null;

    // Réinitialiser
    document.getElementById('post-categorie').value = '';
    document.getElementById('post-visibilite').value = 'public';
    document.getElementById('post-pays').value = '';
    document.getElementById('post-ville').value = '';
    document.getElementById('post-edit-id').value = '';
    document.getElementById('posts-schedule-panel').style.display = 'none';
    this._montrerBrouillons(false);
    this._compterBrouillons();
    document.getElementById('post-medias-list').innerHTML = '';
    this._preparerCorps(draftPost ? (draftPost.corps_html || texteVersHtmlEditeur(draftPost.corps != null ? draftPost.corps : draftPost.contenu)) : '', draftPost ? ((draftPost.corps != null ? draftPost.corps : draftPost.contenu) || '') : '');
    this._preparerTitre(draftPost ? (draftPost.titre || '') : '');

    if (draftPost) {
      document.getElementById('post-categorie').value = draftPost.categorie || '';
      document.getElementById('post-visibilite').value = draftPost.visibilite || 'public';
      document.getElementById('post-pays').value = draftPost.localisation_pays || '';
      document.getElementById('post-ville').value = draftPost.localisation_ville || '';
      document.getElementById('post-edit-id').value = draftPost.id || '';
      this._editingId = draftPost.id;
      try { window._postMedias = JSON.parse(draftPost.medias||'[]'); this.renderMediasList(); } catch(e){}
    }
  },

  /* Champ titre du composeur : éditeur compact (gras/italique/souligné) ; sans l'éditeur, retombe
     sur un simple champ texte. Le titre généré d'une publication existante est prérempli et
     reste modifiable — s'il n'est pas touché, le serveur le régénère à partir du contenu. */
  async _preparerTitre(valeur) {
    const ta = document.getElementById('post-titre');
    if (!ta) return;
    ta.value = '';
    const ok = await ensureRichEditor();
    if (ok && !ta._richEditorInstance) window.RichEditor.attach(ta, { compact: true, defaultBold: true, placeholder: 'Titre de la publication' });
    const ed = ta._richEditorInstance;
    if (ed) ed.setHTML(valeur || '');
    else ta.value = String(valeur || '').replace(/<[^>]+>/g, '');
  },

  /* Zone de texte du composeur : éditeur de texte enrichi complet (police, taille, couleur, surlignage, titres, listes, alignements, lien…) ;
     sans l'éditeur, retombe sur le champ texte simple. Les @/* (comptes) et #hashtags restent reconnus. */
  async _preparerCorps(html, texteSimple) {
    const ta = document.getElementById('post-contenu');
    if (!ta) return;
    ta.value = '';
    const ok = await ensureRichEditor();
    if (ok && !ta._richEditorInstance) {
      const ed = window.RichEditor.attach(ta, { avance: true, placeholder: 'Partagez une actualité, un projet, une opportunité… Utilisez #hashtag et @ ou * pour identifier un compte' });
      if (ed && ed.area) attachMentionPicker(ed.area);
    }
    const ed = ta._richEditorInstance;
    if (ed) ed.setHTML(html || '');
    else { ta.value = texteSimple || ''; attachMentionPicker(ta); }
    this.updateCounter();
  },
  /* Contenu saisi : html (vide si rien d'écrit) et texte simple correspondant. */
  _lireCorps() {
    const ta = document.getElementById('post-contenu');
    const ed = ta && ta._richEditorInstance;
    if (ed) { const html = ed.isEmpty() ? '' : ed.getHTML(); return { html, texte: htmlEnTexteBrut(html) }; }
    return { html: '', texte: (ta && ta.value || '').trim() };
  },

  closeModal() {
    const modal = document.getElementById('posts-create-modal');
    if (modal) modal.style.display = 'none';
    document.body.style.overflow = '';
  },

  updateCounter() {
    const v = this._lireCorps().texte;
    const el = document.getElementById('post-counter');
    if (el) el.textContent = v.length;
  },

  /* ── Médias ── */
  addMediaUrl(type) {
    window._postMedias.push({ type, url: '', label: '', _id: Date.now() });
    this.renderMediasList();
  },

  /* Sélection d'un vrai fichier (photo/vidéo/document) et upload vers le serveur */
  pickMediaFile(type) {
    /* Limite Utilisateur (2026-09-23, demande explicite) — le bouton Vidéo est déjà masqué pour
       ce rôle dans buildCreateModal(), ce garde-fou couvre le cas où CURRENT_USER n'était pas
       encore chargé à ce moment-là. La vraie limite (jamais contournable) reste server-side,
       voir validerMediasUtilisateur() dans server/index.js. */
    const estUtilisateur = typeof CURRENT_USER !== 'undefined' && CURRENT_USER?.role === 'utilisateur';
    if (estUtilisateur && type === 'video') {
      if (typeof showToast === 'function') showToast('Les vidéos ne sont pas disponibles pour ce type de compte.', 'error');
      return;
    }
    if (estUtilisateur && type === 'image' && (window._postMedias||[]).some(m => m.type === 'image')) {
      if (typeof showToast === 'function') showToast('Une seule photo par publication pour ce type de compte.', 'error');
      return;
    }
    const input = document.getElementById('post-media-file-input');
    if (!input) return;
    const accepts = { image: 'image/*', video: 'video/*', document: '.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx' };
    input.accept = accepts[type] || '*';
    input.onchange = () => {
      const file = input.files[0];
      input.value = '';
      if (file) this.uploadMediaFile(file, type);
    };
    input.click();
  },

  /* Durée d'une vidéo (en secondes) via ses métadonnées, sans upload */
  _getVideoDuration(file) {
    return new Promise((resolve) => {
      const url = URL.createObjectURL(file);
      const v = document.createElement('video');
      v.preload = 'metadata';
      v.onloadedmetadata = () => { URL.revokeObjectURL(url); resolve(v.duration || 0); };
      v.onerror = () => { URL.revokeObjectURL(url); resolve(0); };
      v.src = url;
    });
  },

  async uploadMediaFile(file, type) {
    if (type === 'video') {
      const duration = await this._getVideoDuration(file);
      if (duration > 120) {
        if (typeof showToast === 'function') showToast('Vidéo trop longue : 2 minutes maximum.', 'error');
        else alert('Vidéo trop longue : 2 minutes maximum.');
        return;
      }
    }
    const item = { type, url: '', label: file.name, name: file.name, _id: Date.now(), _uploading: true };
    window._postMedias.push(item);
    this.renderMediasList();
    const routes = { image: '/api/upload/post', video: '/api/upload/video', document: '/api/upload/document' };
    const fieldNames = { image: 'image', video: 'video', document: 'document' };
    try {
      /* Une photo d'appareil pèse souvent 4 à 12 Mo : au-delà de 4,5 Mo l'hébergeur refuse l'envoi (413) avant même
         d'atteindre le serveur. On la réduit donc ici (1600 px, JPEG) ; un GIF léger reste tel quel pour garder son animation. */
      let aEnvoyer = file;
      if (type === 'image' && typeof reduirePourEnvoi === 'function') aEnvoyer = await reduirePourEnvoi(file);
      else if (type === 'image' && !(file.type === 'image/gif' && file.size <= 4 * 1024 * 1024) && typeof compressIfImage === 'function') aEnvoyer = await compressIfImage(file, 1600, 1600, 0.85);
      if (type === 'image' && aEnvoyer.size > 4 * 1024 * 1024) throw new Error('Cette photo est trop lourde pour être envoyée. Choisissez-en une plus légère ou recadrée.');
      const fd = new FormData();
      fd.append(fieldNames[type] || 'file', aEnvoyer);
      const resp = await fetch(routes[type], { method: 'POST', credentials: 'include', body: fd });
      /* Un refus de l'hébergeur (413/504) répond en texte brut, pas en JSON : on l'explique au lieu d'un « Unexpected token ». */
      let data = null;
      try { data = await resp.json(); } catch (_) { data = null; }
      if (!data && (resp.status === 413 || resp.status === 504)) throw new Error(type === 'image' ? 'La photo n’a pas pu être envoyée (trop lourde). Réessayez avec une photo plus légère.' : 'Le fichier n’a pas pu être envoyé (trop lourd). Réessayez avec un fichier plus léger.');
      if (!data) throw new Error('Échec de l\'envoi.');
      if (!resp.ok || data.error) throw new Error(data.error || 'Échec de l\'envoi.');
      item.url = data.url;
      item._uploading = false;
    } catch (e) {
      window._postMedias.splice(window._postMedias.indexOf(item), 1);
      if (typeof showToast === 'function') showToast(e.message || 'Échec de l\'envoi du fichier.', 'error');
      else alert(e.message || 'Échec de l\'envoi du fichier.');
    }
    this.renderMediasList();
  },

  renderMediasList() {
    const container = document.getElementById('post-medias-list');
    if (!container) return;
    container.innerHTML = (window._postMedias||[]).map((m, i) => {
      const icons = { image:'🖼️', video:'🎥', document:'📄', audio:'🎵', link:'🔗' };
      if (m._uploading) {
        return `<div class="posts-media-item"><span>${icons[m.type]||'📎'}</span><span style="flex:1;color:var(--muted,#6b7280);">Envoi de « ${escHtml(m.name||'')} »…</span></div>`;
      }
      if (m.type === 'image' || m.type === 'video' || m.type === 'document') {
        return `
          <div class="posts-media-item">
            <span>${icons[m.type]}</span>
            <span style="flex:1;">${escHtml(m.name || m.url)}</span>
            <button class="posts-media-remove" onclick="Posts.removeMedia(${i})">✕</button>
          </div>`;
      }
      return `
        <div class="posts-media-item">
          <span>${icons[m.type]||'📎'}</span>
          <input type="text" value="${escHtml(m.url)}" placeholder="URL du ${m.type}…"
            oninput="window._postMedias[${i}].url=this.value" style="flex:1;">
          ${m.type==='link' ? `<input type="text" value="${escHtml(m.label||'')}" placeholder="Texte du lien…"
            oninput="window._postMedias[${i}].label=this.value" style="width:120px;">` : ''}
          <button class="posts-media-remove" onclick="Posts.removeMedia(${i})">✕</button>
        </div>`;
    }).join('');
  },

  removeMedia(idx) {
    window._postMedias.splice(idx, 1);
    this.renderMediasList();
  },

  /* ── Programme ── */
  openSchedule() {
    const panel = document.getElementById('posts-schedule-panel');
    if (panel) panel.style.display = panel.style.display === 'none' ? 'block' : 'none';
  },

  /* ── Brouillon ── */
  async saveDraft() {
    const { html: contenuHtml, texte: contenu } = this._lireCorps();
    const editId = document.getElementById('post-edit-id')?.value;
    const payload = {
      contenu, contenu_html: contenuHtml, statut: 'brouillon', titre: document.getElementById('post-titre')?.value || '',
      categorie: document.getElementById('post-categorie')?.value || '',
      visibilite: document.getElementById('post-visibilite')?.value || 'public',
      localisation_pays: document.getElementById('post-pays')?.value || '',
      localisation_ville: document.getElementById('post-ville')?.value || '',
      medias: JSON.stringify((window._postMedias||[]).filter(m => m.url))
    };
    try {
      let r;
      if (editId) r = await apiRequest('PUT', `/api/fil/${editId}`, payload);
      else r = await apiRequest('POST', '/api/fil', payload);
      if (r && r.error) { if (typeof showToast === 'function') showToast(r.error, 'error'); return; }
      this.closeModal();
      if (typeof showToast === 'function') showToast('Brouillon enregistré — retrouvez-le dans « 📝 Mes brouillons ».', 'success');
    } catch(e) { if (typeof showToast === 'function') showToast('Erreur lors de l\'enregistrement.', 'error'); }
  },

  /* ── Mes brouillons : liste, reprise, publication directe, suppression (GET /api/fil/brouillons, PUT/DELETE /api/fil/:id) ── */
  _brouillons: [],
  _montrerBrouillons(visible) {
    const panneau = document.getElementById('posts-brl-panel');
    if (!panneau) return;
    panneau.style.display = visible ? 'block' : 'none';
    const cacher = visible ? 'none' : '';
    const corps = document.querySelector('#posts-modal-content .posts-modal-body');
    const pied = document.querySelector('#posts-modal-content .posts-modal-footer');
    if (corps) corps.style.display = cacher;
    if (pied) pied.style.display = cacher;
    const prog = document.getElementById('posts-schedule-panel');
    if (prog && visible) prog.style.display = 'none';
    const btn = document.getElementById('posts-brl-btn');
    if (btn) btn.setAttribute('aria-expanded', visible ? 'true' : 'false');
  },
  toggleBrouillons(forcer) {
    const panneau = document.getElementById('posts-brl-panel');
    if (!panneau) return;
    const ouvrir = typeof forcer === 'boolean' ? forcer : panneau.style.display === 'none';
    this._montrerBrouillons(ouvrir);
    if (ouvrir) this._chargerBrouillons();
  },
  async _compterBrouillons() {
    try {
      const r = await apiRequest('GET', '/api/fil/brouillons');
      this._brouillons = (r && r.brouillons) || [];
    } catch (e) { return; }
    const n = document.getElementById('posts-brl-n');
    if (n) { n.textContent = String(this._brouillons.length); n.hidden = !this._brouillons.length; }
  },
  async _chargerBrouillons() {
    const zone = document.getElementById('posts-brl-liste');
    if (!zone) return;
    zone.innerHTML = '<p class="posts-brl-vide">Chargement…</p>';
    try {
      const r = await apiRequest('GET', '/api/fil/brouillons');
      if (r && r.error) throw new Error(r.error);
      this._brouillons = (r && r.brouillons) || [];
    } catch (e) {
      zone.innerHTML = '<p class="posts-brl-vide" role="alert">Impossible de charger vos brouillons pour le moment.</p>';
      return;
    }
    const n = document.getElementById('posts-brl-n');
    if (n) { n.textContent = String(this._brouillons.length); n.hidden = !this._brouillons.length; }
    this._afficherBrouillons();
  },
  _apercuBrouillon(p) {
    const brut = String((p && (p.titre || p.corps || p.contenu)) || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    return brut ? (brut.length > 90 ? brut.slice(0, 90) + '…' : brut) : 'Sans titre';
  },
  _afficherBrouillons() {
    const zone = document.getElementById('posts-brl-liste');
    if (!zone) return;
    if (!this._brouillons.length) { zone.innerHTML = '<p class="posts-brl-vide">Aucun brouillon pour le moment. Utilisez « 💾 Brouillon » pour enregistrer une publication sans la publier.</p>'; return; }
    zone.innerHTML = this._brouillons.map(p => {
      const id = Number(p.id) || 0;
      const quand = p.created_at ? ' · ' + escHtml(timeAgo(p.created_at)) : '';
      return '<div class="posts-brl-item" data-id="' + id + '">'
        + '<div class="posts-brl-txt"><b>' + escHtml(this._apercuBrouillon(p)) + '</b><small>' + escHtml(p.categorie || 'Publication') + quand + '</small></div>'
        + '<div class="posts-brl-act">'
        + '<button type="button" onclick="Posts.reprendreBrouillon(' + id + ')">✏️ Reprendre</button>'
        + '<button type="button" class="posts-brl-pub" onclick="Posts.publierBrouillon(' + id + ', this)">📢 Publier</button>'
        + '<button type="button" class="posts-brl-sup" onclick="Posts.demanderSuppressionBrouillon(' + id + ')" aria-label="Supprimer ce brouillon">🗑</button>'
        + '</div></div>';
    }).join('');
  },
  reprendreBrouillon(id) {
    const p = this._brouillons.find(x => Number(x.id) === Number(id));
    if (!p) return;
    const reprise = Object.assign({}, p, { medias: Array.isArray(p.medias) ? JSON.stringify(p.medias) : (p.medias || '[]') });
    this.openModal(undefined, reprise);
  },
  async publierBrouillon(id, btn) {
    if (btn) btn.disabled = true;
    try {
      const r = await apiRequest('PUT', '/api/fil/' + id, { statut: 'publie' });
      if (r && r.error) throw new Error(r.error);
      if (typeof showToast === 'function') showToast('Publication publiée !', 'success');
      if (typeof loadFeed === 'function') loadFeed();
      else if (window.PostsFeed) window.PostsFeed.refresh();
      else if (typeof window.CdaPublicationsRefresh === 'function') window.CdaPublicationsRefresh();
      this._chargerBrouillons();
    } catch (e) {
      if (typeof showToast === 'function') showToast(e.message || 'Publication impossible.', 'error');
      if (btn) btn.disabled = false;
    }
  },
  /* Confirmation dans la ligne même (pas de boîte supplémentaire par-dessus la fenêtre). */
  demanderSuppressionBrouillon(id) {
    const ligne = document.querySelector('#posts-brl-liste .posts-brl-item[data-id="' + Number(id) + '"] .posts-brl-act');
    if (!ligne) return;
    ligne.innerHTML = '<span class="posts-brl-conf">Supprimer ce brouillon ?</span>'
      + '<button type="button" class="posts-brl-sup" onclick="Posts.supprimerBrouillon(' + Number(id) + ')">Oui, supprimer</button>'
      + '<button type="button" onclick="Posts._afficherBrouillons()">Non</button>';
  },
  async supprimerBrouillon(id) {
    try {
      const r = await apiRequest('DELETE', '/api/fil/' + Number(id));
      if (r && r.error) throw new Error(r.error);
      if (typeof showToast === 'function') showToast('Brouillon supprimé.', 'success');
    } catch (e) {
      if (typeof showToast === 'function') showToast(e.message || 'Suppression impossible.', 'error');
    }
    this._chargerBrouillons();
  },

  /* ── Publier ── */
  async submitPost(mode) {
    const { html: contenuHtml, texte: contenu } = this._lireCorps();
    const editId = document.getElementById('post-edit-id')?.value;
    const programmedAt = mode === 'programme' ? document.getElementById('post-programmed-at')?.value : null;

    if ((window._postMedias||[]).some(m => m._uploading)) {
      if (typeof showToast === 'function') showToast('Envoi du fichier en cours, patientez…', 'error');
      else alert('Envoi du fichier en cours, patientez…');
      return;
    }
    const titreTexte = (document.getElementById('post-titre')?.value || '').replace(/<[^>]+>/g, '').trim();
    if (!contenu && !titreTexte && !(window._postMedias||[]).some(m=>m.url)) {
      if (typeof showToast === 'function') showToast('Veuillez écrire quelque chose.', 'error');
      else alert('Veuillez écrire quelque chose.');
      return;
    }

    const payload = {
      contenu, contenu_html: contenuHtml,
      titre: document.getElementById('post-titre')?.value || '',
      statut: programmedAt ? 'programme' : 'publie',
      categorie: document.getElementById('post-categorie')?.value || 'Publication',
      visibilite: document.getElementById('post-visibilite')?.value || 'public',
      localisation_pays: document.getElementById('post-pays')?.value || '',
      localisation_ville: document.getElementById('post-ville')?.value || '',
      medias: JSON.stringify((window._postMedias||[]).filter(m=>m.url)),
      programmed_at: programmedAt ? new Date(programmedAt).toISOString() : null,   /* heure du navigateur -> UTC (ISO) */
    };

    try {
      let r;
      if (editId) r = await apiRequest('PUT', `/api/fil/${editId}`, { ...payload, statut:'publie' });
      else r = await apiRequest('POST', '/api/fil', payload);

      if (r.error) { if (typeof showToast === 'function') showToast(r.error, 'error'); return; }

      this.closeModal();
      if (typeof showToast === 'function') showToast(programmedAt ? 'Publication programmée !' : 'Publication publiée !', 'success');

      // Recharger le fil si disponible (même convention pour toute page qui affiche ses
      // propres publications ailleurs que le fil général — voir carte-diaspoactif.js, 2026-09-23).
      if (typeof loadFeed === 'function') loadFeed();
      else if (window.PostsFeed) window.PostsFeed.refresh();
      else if (typeof window.CdaPublicationsRefresh === 'function') window.CdaPublicationsRefresh();

    } catch(e) {
      if (typeof showToast === 'function') showToast('Erreur lors de la publication.', 'error');
    }
  },

  /* ── Réactions ── */
  toggleReactionMenu(postId, btn) {
    const menu = document.getElementById(`react-menu-${postId}`);
    if (menu) menu.classList.toggle('open');
  },

  /* "Voir plus" / "Voir moins" (2026-09-20, demande explicite) : bascule entre les deux blocs
     déjà présents dans le DOM (post-body-preview / post-body-full), jamais un nouvel appel
     réseau — le contenu complet est déjà rendu, juste masqué. */
  toggleExpand(postId, btn) {
    const carte = document.getElementById(`post-${postId}`);
    if (!carte) return;
    const apercu = carte.querySelector('.post-body-preview');
    const complet = carte.querySelector('.post-body-full');
    if (!apercu || !complet) return;
    const estDeplie = complet.style.display !== 'none';
    complet.style.display = estDeplie ? 'none' : '';
    apercu.style.display = estDeplie ? '' : 'none';
    btn.textContent = estDeplie ? 'Voir plus' : 'Voir moins';
  },

  async react(postId, type) {
    try {
      const r = await apiRequest('POST', `/api/fil/${postId}/react`, { type });
      const menu = document.getElementById(`react-menu-${postId}`);
      if (menu) menu.classList.remove('open');
      // Mettre à jour le bouton réaction
      const card = document.getElementById(`post-${postId}`);
      if (card) {
        const total = Object.values(r.reactions||{}).reduce((s,n)=>s+n,0);
        const btn = card.querySelector('.post-reactions-wrap .post-action-btn');
        if (btn) { btn.querySelector('.post-action-count').textContent = total || ''; btn.classList.add('active'); }
        const statsBar = card.querySelector('.post-stats-bar');
        if (statsBar) {
          const topType = Object.entries(r.reactions||{}).sort((a,b)=>b[1]-a[1])[0]?.[0];
          const topEmoji = REACTIONS.find(re=>re.type===topType)?.emoji||'❤️';
          statsBar.innerHTML = total ? `<span class="post-stats-item">${topEmoji} ${total}</span>` : '';
        }
      }
    } catch(e) {}
  },

  /* ── Commentaires ── */
  async toggleComments(postId) {
    const section = document.getElementById(`comments-${postId}`);
    if (!section) return;
    if (section.style.display === 'none') {
      section.style.display = 'block';
      await this.loadComments(postId);
      attachMentionPicker(document.getElementById(`comment-input-${postId}`));
    } else {
      section.style.display = 'none';
    }
  },

  async loadComments(postId) {
    const list = document.getElementById(`comments-list-${postId}`);
    if (!list) return;
    try {
      const r = await apiRequest('GET', `/api/fil/${postId}/commentaires`);
      const comms = r.commentaires || [];
      if (!comms.length) { list.innerHTML = '<p style="color:#9ca3af;font-size:.85rem;text-align:center;padding:8px 0;">Aucun commentaire. Soyez le premier !</p>'; return; }
      list.innerHTML = comms.map(c => {
        const initiales = getInitiales(c.auteur_nom);
        const color = getAvatarColor(c.auteur_nom);
        const avatarEl = c.photo_url
          ? `<img src="${escHtml(c.photo_url)}" style="width:32px;height:32px;border-radius:50%;object-fit:cover;" alt="">`
          : `<div style="width:32px;height:32px;border-radius:50%;background:${color};display:flex;align-items:center;justify-content:center;color:#fff;font-weight:700;font-size:.75rem;flex-shrink:0;">${initiales}</div>`;
        return `
          <div class="post-comment">
            ${avatarEl}
            <div class="post-comment-bubble">
              <div class="post-comment-author">${escHtml(c.auteur_nom)}</div>
              <div class="post-comment-text">${processContent(c.contenu)}</div>
              <div class="post-comment-time">${timeAgo(c.created_at)}</div>
            </div>
          </div>`;
      }).join('');
    } catch(e) { list.innerHTML = '<p style="color:#dc2626;">Erreur de chargement.</p>'; }
  },

  async submitComment(postId) {
    const input = document.getElementById(`comment-input-${postId}`);
    const contenu = input?.value?.trim() || '';
    if (!contenu) return;
    try {
      await apiRequest('POST', `/api/fil/${postId}/commentaires`, { contenu });
      input.value = '';
      await this.loadComments(postId);
      // Mettre à jour le compteur
      const card = document.getElementById(`post-${postId}`);
      if (card) {
        const btn = card.querySelector('.post-action-btn[onclick*="toggleComments"]');
        if (btn) {
          const list = document.getElementById(`comments-list-${postId}`);
          const n = list ? list.querySelectorAll('.post-comment').length : 0;
          btn.querySelector('.post-action-count').textContent = n || '';
        }
      }
    } catch(e) { if (typeof showToast === 'function') showToast('Erreur.', 'error'); }
  },

  /* ── Vue détaillée (façon Facebook) : publication à gauche, réactions + commentaires
     TOUJOURS ouverts à droite (2026-09-30, demande explicite, maquette validée) ── */
  _detailPostId: null,
  _feedIds: [],

  /* Séquence de navigation de la vue détaillée (2026-10-05, demande explicite : naviguer de
     publication en publication sans revenir au fil, façon grandes plateformes).
     - Par défaut : les posts de la dernière liste affichée par renderFeed() (_feedIds).
     - Une page peut fournir sa propre séquence (setDetailSequence) : posts ET cases publicitaires
       mêlés, avec un rappel qui charge la suite quand on approche de la fin (assets/fil-grille.js).
     Une entrée est { kind:'post', id } ou { kind:'ad' } (publicité, chargée à la demande). */
  _navItems: null,
  _navNeedMore: null,
  _navHasMore: false,
  _navLoading: false,
  _detailSeqIdx: -1,
  _detailToken: 0,
  _hintVu: false,

  setDetailSequence(items, needMore, hasMore) {
    this._navItems = items || null;
    this._navNeedMore = needMore || null;
    this._navHasMore = !!hasMore;
  },
  appendDetailItems(items, hasMore) {
    if (!this._navItems) this._navItems = [];
    this._navItems.push(...items);
    this._navHasMore = !!hasMore;
    this._updateDetailNav();
  },
  _seq() {
    return this._navItems || (this._feedIds || []).map(id => ({ kind: 'post', id }));
  },
  async _requestMore() {
    if (!this._navHasMore || this._navLoading || !this._navNeedMore) return;
    this._navLoading = true;
    try { await this._navNeedMore(); } catch (_) { /* la suite reste simplement indisponible */ }
    this._navLoading = false;
    this._updateDetailNav();
  },

  /* Temps passé sur une publication ouverte en vue détaillée : alimente la même mesure que les
     cartes du fil (_flushDwell, envoyée si >= 2 s) — sinon ouvrir depuis la grille ferait
     disparaître ce signal de l'algorithme du fil. */
  _suivreTemps(nouvelId) {
    if (this._detailPostId != null) _flushDwell(String(this._detailPostId));
    if (nouvelId != null) _postDwellStart.set(String(nouvelId), Date.now());
  },

  async openDetail(postId) {
    buildDetailModal();
    this._suivreTemps(postId);
    const seq = this._seq();
    const idx = seq.findIndex(e => e.kind === 'post' && String(e.id) === String(postId));
    this._detailSeqIdx = idx;
    this._detailPostId = postId;
    const token = ++this._detailToken;
    const modal = document.getElementById('posts-detail-modal');
    modal.classList.remove('pd-ad-mode');
    modal.style.display = 'flex';
    document.body.style.overflow = 'hidden';
    document.getElementById('pd-media').innerHTML = `<div style="color:#fff;padding:40px;">Chargement…</div>`;
    document.getElementById('pd-comments').innerHTML = '';
    this._updateDetailNav();
    this._montrerIndice();
    if (idx >= 0 && idx >= seq.length - 4) this._requestMore();
    try {
      const r = await apiRequest('GET', `/api/fil/${postId}`);
      if (token !== this._detailToken) return; // l'utilisateur est déjà passé à une autre publication
      if (!r.post) { this.closeDetail(); return; }
      this._renderDetailPost(r.post);
      this._majInvitation(r.post);
      this._loadDetailComments(postId);
      attachMentionPicker(document.getElementById('pd-comment-input'));
    } catch (e) { if (token === this._detailToken) this.closeDetail(); }
  },

  /* Porte d'entrée (2026-12-03, demande explicite : le lien d'une publication partagée doit laisser voir les autres
     publications du compte et proposer « Créer un compte » / « Se connecter »). Visiteur non connecté seulement ;
     le retour après connexion ramène sur CETTE publication. */
  _majInvitation(post) {
    const el = document.getElementById('pd-invite');
    if (!el) return;
    if (this._currentUserId || !post) { el.style.display = 'none'; el.innerHTML = ''; return; }
    const nom = post.auteur_nom || "ce compte";
    const retour = encodeURIComponent('fil-actualite.html?post=' + post.id);
    el.innerHTML = `
      <div class="pd-invite-txt">Rejoignez Diaspo'Actif pour suivre <strong>${escHtml(nom)}</strong>, réagir et commenter.</div>
      <div class="pd-invite-btns">
        <a class="pd-invite-cta" href="inscription.html?redirect=${retour}">Créer un compte</a>
        <a class="pd-invite-alt" href="login.html?redirect=${retour}">Se connecter</a>
      </div>`;
    el.style.display = '';
  },

  closeDetail() {
    this._suivreTemps(null);
    const modal = document.getElementById('posts-detail-modal');
    if (modal) { modal.style.display = 'none'; modal.classList.remove('pd-ad-mode'); }
    document.querySelectorAll('#pd-media audio').forEach(a => { try { a.pause(); } catch (e) {} });   /* la musique s'arrête avec la fenêtre */
    document.body.style.overflow = '';
    this._detailPostId = null;
    this._detailSeqIdx = -1;
    this._detailToken++;
  },

  /* Boutons ︿ ﹀ : n'affiche que ce qui existe réellement — pas de flèche vers nulle part ;
     « suivant » reste actif tant qu'une suite peut encore être chargée. */
  _updateDetailNav() {
    const seq = this._seq();
    const idx = this._detailSeqIdx;
    const prevBtn = document.getElementById('pd-nav-prev');
    const nextBtn = document.getElementById('pd-nav-next');
    if (prevBtn) prevBtn.disabled = idx <= 0;
    if (nextBtn) nextBtn.disabled = idx === -1 || (idx >= seq.length - 1 && !this._navHasMore);
    const sp = document.getElementById('pd-side-prev'), sn = document.getElementById('pd-side-next');
    if (sp) sp.disabled = !!prevBtn && prevBtn.disabled;
    if (sn) sn.disabled = !!nextBtn && nextBtn.disabled;
  },

  /* Petit rappel « faites défiler ou balayez », une seule fois par visite de la page. */
  _montrerIndice() {
    if (this._hintVu) return;
    this._hintVu = true;
    const h = document.getElementById('pd-hint');
    if (!h || this._seq().length < 2) return;
    h.classList.add('show');
    setTimeout(() => h.classList.remove('show'), 3200);
  },

  detailPrev() { this._detailStep(-1); },
  detailNext() { this._detailStep(1); },
  _detailStep(dir) {
    const seq = this._seq();
    const idx = this._detailSeqIdx;
    if (idx === -1) return;
    const n = idx + dir;
    if (n < 0) return;
    if (n >= seq.length) {
      // Fin de la liste chargée : on va chercher la suite, puis on avance si elle est arrivée.
      if (dir > 0 && this._navHasMore) {
        const avant = seq.length;
        this._requestMore().then(() => { if (this._seq().length > avant) this._detailStep(1); });
      }
      return;
    }
    this._allerA(n, dir);
  },
  async _allerA(n, dir) {
    const seq = this._seq();
    const entree = seq[n];
    if (!entree) return;
    const box = document.querySelector('#posts-detail-modal .pd-box');
    if (box) {
      box.classList.remove('pd-anim-next', 'pd-anim-prev');
      void box.offsetWidth; // relance l'animation même sur deux pas consécutifs
      box.classList.add(dir > 0 ? 'pd-anim-next' : 'pd-anim-prev');
    }
    if (entree.kind === 'post') { this.openDetail(entree.id); return; }
    const token = ++this._detailToken;
    const ok = await this._montrerPubDetail(entree, token);
    if (token !== this._detailToken) return;
    if (ok) { this._detailSeqIdx = n; this._detailPostId = null; this._updateDetailNav(); if (n >= seq.length - 4) this._requestMore(); return; }
    // Aucune publicité à servir : on retire la case et on poursuit dans le même sens, sans trou.
    seq.splice(n, 1);
    if (this._detailSeqIdx > n) this._detailSeqIdx--;
    const m = dir > 0 ? n : n - 1;
    if (m < 0 || m >= seq.length) { this._updateDetailNav(); return; }
    this._allerA(m, dir);
  },

  /* Affiche une publicité (emplacement « vue_publication_restreinte ») dans la vue détaillée. */
  async _montrerPubDetail(entree, token) {
    if (!entree.ad) {
      const dejaVues = this._seq().filter(e => e.kind === 'ad' && e.ad).map(e => e.ad.id).join(',');
      try {
        const r = await apiRequest('GET', `/api/ads/servir?emplacement=vue_publication_restreinte${dejaVues ? '&exclude=' + dejaVues : ''}`);
        if (!r.ad) return false;
        entree.ad = r.ad;
      } catch (_) { return false; }
    }
    if (token !== this._detailToken) return true;
    const ad = entree.ad;
    const modal = document.getElementById('posts-detail-modal');
    modal.classList.add('pd-ad-mode');
    this._suivreTemps(null);
    this._detailPostId = null;
    const media = ad.media_url
      ? (ad.media_type === 'video'
          ? `<video src="${escHtml(ad.media_url)}" controls autoplay muted loop playsinline></video>`
          : `<img src="${escHtml(ad.media_url)}" alt="${escHtml(ad.titre)}">`)
      : `<div style="color:#fff;font-size:42px;">📣</div>`;
    document.getElementById('pd-media').innerHTML = `<div class="pd-ad-media"><span class="pd-ad-badge">📣 PUBLICITÉ</span>${media}</div>`;
    document.getElementById('pd-header').innerHTML = `<div style="font-weight:700;font-size:15px;">${escHtml(ad.titre)}</div><div style="font-size:12px;color:#6b7280;margin-top:2px;">Contenu sponsorisé</div>`;
    document.getElementById('pd-caption').style.display = '';
    document.getElementById('pd-caption').innerHTML = ad.description ? escHtml(ad.description) : '';
    document.getElementById('pd-actions').innerHTML = ad.lien_url
      ? `<a class="pd-ad-cta" href="${escHtml(ad.lien_url)}" target="_blank" rel="noopener sponsored" onclick="fetch('/api/ads/${Number(ad.id)}/clic',{method:'POST'}).catch(function(){})">${escHtml(ad.cta || 'En savoir plus')}</a>`
      : '';
    return true;
  },

  _renderDetailPost(post) {
    const promoEvt = post.type === 'evenement_promo' && post.evenement_promo && post.evenement_promo.promo_active ? post.evenement_promo : null;
    const crDetail = post.type === 'compte_rendu' && post.compte_rendu ? post.compte_rendu : null;
    const annonceDetail = post.type === 'annonce_officielle' && post.annonce ? post.annonce : null;
    /* Panneau de gauche (2026-10-06, demande explicite : « si c'est du texte, afficher le texte ; si
       c'est une image, afficher l'image » — la vignette montrait le texte mais l'ouvrir n'affichait
       plus que le nom de l'auteur) : image/vidéo si la publication en a, sinon son titre et son
       texte (les documents, audios et liens éventuels en dessous). Le texte étant alors déjà à
       gauche, la légende de droite est masquée pour ne pas le répéter. */
    let mediaHtml, texteSurMedia = false;
    if (annonceDetail) {
      mediaHtml = annonceDetail.image_url
        ? `<img src="${escHtml(annonceDetail.image_url)}" alt="${escHtml(annonceDetail.titre)}" style="max-width:100%;max-height:100%;object-fit:contain;">`
        : `<div style="color:#fff;padding:60px;text-align:center;font-weight:800;font-size:20px;">🏆 ${escHtml(annonceDetail.titre)}</div>`;
    } else if (crDetail) {
      mediaHtml = crDetail.image
        ? `<img src="${escHtml(crDetail.image)}" alt="${escHtml(crDetail.titre)}" style="max-width:100%;max-height:100%;object-fit:contain;">`
        : `<div style="color:#fff;padding:60px;text-align:center;font-weight:800;font-size:20px;">📄 ${escHtml(crDetail.titre)}</div>`;
    } else if (promoEvt) {
      mediaHtml = renderMedias(post) || (promoEvt.image
        ? `<img src="${escHtml(promoEvt.image)}" alt="${escHtml(promoEvt.titre)}" style="max-width:100%;max-height:100%;object-fit:contain;">`
        : `<div style="color:#fff;padding:60px;text-align:center;">${escHtml(promoEvt.titre)}</div>`);
    } else if (aImageOuVideo(post)) {
      mediaHtml = renderMedias(post);
    } else {
      mediaHtml = renderPanneauTexte(post);
      texteSurMedia = true;
    }
    document.getElementById('pd-media').innerHTML = mediaHtml;
    /* Musique de la publication (2026-12-01, demande explicite : « une musique en fond ») : lancée à l'ouverture, en boucle (elle dure 30 s au plus),
       arrêtée à la fermeture (closeDetail) et au changement de publication (la zone est vidée). Un navigateur qui refuse le départ automatique laisse le lecteur. */
    { const musique = document.querySelector('#pd-media audio[data-musique]'); if (musique) { musique.loop = true; const p = musique.play(); if (p && p.catch) p.catch(() => {}); } }
    /* Visionneur plein écran (2026-10-08) : un clic sur la photo / le bouton « Plein écran » ouvre assets/media-viewer.js, qui permet
       de balayer vers les autres photos ou vidéos (de la personne ou de toute la plateforme). Chargé à la demande : aucune page à modifier. */
    if (!annonceDetail && !crDetail && aImageOuVideo(post)) {
      const zoneMedia = document.getElementById('pd-media');
      chargerVisionneur().then(() => { if (window.MediaViewer && document.getElementById('pd-media') === zoneMedia) MediaViewer.attachDetail(zoneMedia, post); });
    }
    document.getElementById('pd-caption').style.display = texteSurMedia ? 'none' : '';

    const profil = post.auteur_profil || {};
    const titrePro = profil.titre_pro ? `<span class="post-auteur-titre">${escHtml(profil.titre_pro)}</span>` : '';
    const certifBadge = post.auteur_certif ? `<span class="post-certif" title="${escHtml(post.auteur_certif.label||'Vérifié')}">✓</span>` : '';
    document.getElementById('pd-header').innerHTML = `
      <a href="profil.html?id=${post.auteur_id||''}" class="post-auteur-link">
        ${avatarHTML(post)}
        <div class="post-auteur-info">
          <div class="post-auteur-name">${escHtml(post.auteur_nom)}${certifBadge}</div>
          ${titrePro}
          <div class="post-meta">${timeAgo(post.created_at)}</div>
        </div>
      </a>
      <a class="pd-profil-btn" href="profil.html?id=${post.auteur_id||''}#tab-publications">👤 Voir le profil · toutes ses publications</a>`;

    const estArticle = post.pub_type === 'article';
    const texteBrut = estArticle ? (post.article_contenu || '') : (post.corps != null ? post.corps : (post.contenu || ''));
    document.getElementById('pd-caption').innerHTML = annonceDetail
      ? (window.AnnonceOff ? (AnnonceOff.css(), setTimeout(() => AnnonceOff.demarrerTick(), 0), '<div class="ao-post">' + AnnonceOff.bloc({ ...annonceDetail, image_url: null }, { compact: true, h: 'h3' }) + '</div>') : escHtml(annonceDetail.titre))
      : crDetail
      ? titrePostHtml(post) + renderCompteRenduBloc(post).replace(/<div class="cr-cover">[\s\S]*?<\/div>\s*(?=<div class="cr-resume)/, '')
      : promoEvt
      ? `<h3 class="post-titre">${escHtml(promoEvt.titre)}</h3><a href="evenements.html?evt=${promoEvt.id}" style="color:var(--orange,#ff6b00);font-weight:700;">Voir l'événement →</a>`
      : titrePostHtml(post) + ((!estArticle && post.corps_html) ? `<div class="post-riche">${rendreCorpsHtml(post.corps_html)}</div>` : processContent(texteBrut)) + renderTutoCta(post);

    document.getElementById('pd-actions').innerHTML = `
      <div class="post-reactions-wrap">
        <button class="post-action-btn ${post.user_a_aime?'active':''}" onclick="Posts.toggleReactionMenu('detail', this)" title="Réagir">
          ❤️ <span class="post-action-count">${(Object.values(post.reactions||{}).reduce((s,n)=>s+n,0))||''}</span>
        </button>
        <div class="post-reaction-menu" id="react-menu-detail">
          ${REACTIONS.map(r=>`<button class="post-react-btn" onclick="Posts.detailReact('${r.type}')" title="${r.label}">${r.emoji}</button>`).join('')}
        </div>
      </div>
      <button class="post-action-btn" onclick="Posts.repost(${post.id})" title="Republier">🔁 <span class="post-action-count">${(post.reactions&&post.reactions.repost)||''}</span></button>
      <button class="post-action-btn" id="pd-bookmark-btn" onclick="Posts.bookmark(${post.id}, this)" title="Enregistrer" data-bookmarked="${post.user_bookmarked||false}">${post.user_bookmarked ? '🔖' : '📌'}</button>
      <button class="post-action-btn post-contribute-btn" onclick="Posts.openContribute(${post.id})" title="Je souhaite contribuer">🤝 Contribuer</button>
      <button class="post-action-btn" onclick="Posts.share(${post.id})" title="Partager">📤</button>`;

    this._updateDetailStats(post);
  },

  _updateDetailStats(post) {
    const reactions = post.reactions || {};
    const totalReactions = Object.values(reactions).reduce((s, n) => s + n, 0);
    const nb_commentaires = post.nb_commentaires || 0;
    const nb_reposts = reactions.repost || 0;
    const mainReaction = totalReactions > 0
      ? `${REACTIONS.find(r => (reactions[r.type]||0) === Math.max(...Object.values(reactions)))?.emoji||'❤️'} ${totalReactions}`
      : '';
    const statsbar = document.getElementById('pd-statsbar');
    if (statsbar) statsbar.innerHTML = `
      ${mainReaction ? `<span class="post-stats-item">${mainReaction}</span>` : ''}
      ${nb_commentaires ? `<span class="post-stats-item">${nb_commentaires} commentaire${nb_commentaires>1?'s':''}</span>` : ''}
      ${nb_reposts ? `<span class="post-stats-item">${nb_reposts} republication${nb_reposts>1?'s':''}</span>` : ''}`;
    const reactBtn = document.querySelector('#pd-actions .post-reactions-wrap .post-action-btn');
    if (reactBtn) {
      reactBtn.querySelector('.post-action-count').textContent = totalReactions || '';
      if (post.user_a_aime) reactBtn.classList.add('active');
    }
  },

  async detailReact(type) {
    const id = this._detailPostId; if (!id) return;
    try {
      await apiRequest('POST', `/api/fil/${id}/react`, { type });
      document.getElementById('react-menu-detail')?.classList.remove('open');
      const r2 = await apiRequest('GET', `/api/fil/${id}`);
      if (r2.post) this._updateDetailStats(r2.post);
      const card = document.getElementById(`post-${id}`);
      if (card && r2.post) {
        const cbtn = card.querySelector('.post-reactions-wrap .post-action-btn');
        const total = Object.values(r2.post.reactions||{}).reduce((s,n)=>s+n,0);
        if (cbtn) { cbtn.querySelector('.post-action-count').textContent = total || ''; cbtn.classList.add('active'); }
      }
    } catch (e) {}
  },

  async _loadDetailComments(postId) {
    const list = document.getElementById('pd-comments');
    if (!list) return;
    try {
      const r = await apiRequest('GET', `/api/fil/${postId}/commentaires`);
      const comms = r.commentaires || [];
      if (!comms.length) { list.innerHTML = '<p style="color:#9ca3af;font-size:.85rem;text-align:center;padding:16px 0;">Aucun commentaire. Soyez le premier !</p>'; return; }
      list.innerHTML = comms.map(c => {
        const initiales = getInitiales(c.auteur_nom);
        const color = getAvatarColor(c.auteur_nom);
        const avatarEl = c.photo_url
          ? `<img src="${escHtml(c.photo_url)}" style="width:32px;height:32px;border-radius:50%;object-fit:cover;" alt="">`
          : `<div style="width:32px;height:32px;border-radius:50%;background:${color};display:flex;align-items:center;justify-content:center;color:#fff;font-weight:700;font-size:.75rem;flex-shrink:0;">${initiales}</div>`;
        return `
          <div class="post-comment">
            ${avatarEl}
            <div class="post-comment-bubble">
              <div class="post-comment-author">${escHtml(c.auteur_nom)}</div>
              <div class="post-comment-text">${processContent(c.contenu)}</div>
              <div class="post-comment-time">${timeAgo(c.created_at)}</div>
            </div>
          </div>`;
      }).join('');
    } catch (e) { list.innerHTML = '<p style="color:#dc2626;">Erreur de chargement.</p>'; }
  },

  async detailSubmitComment() {
    const id = this._detailPostId; if (!id) return;
    const input = document.getElementById('pd-comment-input');
    const contenu = input?.value?.trim() || '';
    if (!contenu) return;
    try {
      await apiRequest('POST', `/api/fil/${id}/commentaires`, { contenu });
      input.value = '';
      await this._loadDetailComments(id);
      const r2 = await apiRequest('GET', `/api/fil/${id}`);
      if (r2.post) this._updateDetailStats(r2.post);
      const card = document.getElementById(`post-${id}`);
      if (card) {
        const btn = card.querySelector('.post-action-btn[onclick*="toggleComments"]');
        const n = document.querySelectorAll('#pd-comments .post-comment').length;
        if (btn) btn.querySelector('.post-action-count').textContent = n || '';
      }
    } catch (e) { if (typeof showToast === 'function') showToast('Erreur.', 'error'); }
  },

  /* ── Repost ── */
  async repost(postId) {
    const commentaire = prompt('Ajouter un commentaire au repost (optionnel) :') ?? null;
    if (commentaire === null) return;
    try {
      await apiRequest('POST', `/api/fil/${postId}/republier`, { commentaire });
      if (typeof showToast === 'function') showToast('Publication republiée !', 'success');
      if (typeof loadFeed === 'function') loadFeed();
      else if (window.PostsFeed) window.PostsFeed.refresh();
    } catch(e) {}
  },

  /* ── Bookmark ── */
  async bookmark(postId, btn) {
    try {
      const r = await apiRequest('POST', `/api/fil/${postId}/bookmark`);
      if (btn) {
        btn.textContent = r.bookmarked ? '🔖' : '📌';
        btn.dataset.bookmarked = r.bookmarked;
        btn.title = r.bookmarked ? 'Enregistré' : 'Enregistrer';
      }
      if (typeof showToast === 'function') showToast(r.bookmarked ? 'Publication enregistrée.' : 'Enregistrement retiré.', 'success');
    } catch(e) {}
  },

  /* ── Contribuer ── */
  openContribute(postId) {
    if (!this._currentUserId) {
      if (typeof showToast === 'function') showToast('Connectez-vous pour contribuer.', 'error');
      return;
    }
    buildContributeModal();
    document.getElementById('contrib-post-id').value = postId;
    document.getElementById('contrib-message').value = '';
    document.querySelectorAll('input[name="contrib-type"]').forEach(r => r.checked = false);
    const modal = document.getElementById('posts-contribute-modal');
    modal.style.display = 'flex';
    document.body.style.overflow = 'hidden';
  },

  closeContributeModal() {
    const modal = document.getElementById('posts-contribute-modal');
    if (modal) modal.style.display = 'none';
    document.body.style.overflow = '';
  },

  async submitContribution() {
    const postId = document.getElementById('contrib-post-id')?.value;
    const type_contribution = document.querySelector('input[name="contrib-type"]:checked')?.value;
    const message = document.getElementById('contrib-message')?.value?.trim() || '';
    if (!type_contribution) { if (typeof showToast === 'function') showToast('Choisissez un type de contribution.', 'error'); return; }
    try {
      const r = await apiRequest('POST', `/api/fil/${postId}/contribuer`, { type_contribution, message });
      this.closeContributeModal();
      if (typeof showToast === 'function') showToast('Votre demande a été envoyée à l\'auteur !', 'success');
    } catch(e) { if (typeof showToast === 'function') showToast('Erreur.', 'error'); }
  },

  /* ── Partager ── */
  /* Partager (2026-12-01, demande explicite : « propose WhatsApp ici directement »). Téléphone/tablette : feuille de partage native (WhatsApp y figure).
     Ordinateur : petite fenêtre avec le lien, « Copier » et « Envoyer sur WhatsApp » (wa.me, lien SEUL : du texte devant empêcherait WhatsApp de déplier la
     carte d'aperçu). &r= rend le lien unique à chaque partage : WhatsApp garde pour toujours un aperçu raté par adresse exacte. */
  share(postId) {
    const url = `${location.origin}/fil-actualite.html?post=${postId}&r=${Date.now().toString(36)}`;
    if (navigator.share && window.matchMedia && matchMedia('(pointer:coarse)').matches) {
      navigator.share({ title: 'Diaspo\'Actif', url }).catch(()=>{});
      return;
    }
    this.openShareModal(url);
  },

  openShareModal(url) {
    const ancien = document.getElementById('posts-share-modal'); if (ancien) ancien.remove();
    const modal = document.createElement('div');
    modal.id = 'posts-share-modal';
    modal.className = 'posts-modal-overlay';
    modal.style.display = 'flex';
    modal.innerHTML = `
<div class="posts-modal-box" style="max-width:380px;">
  <div class="posts-modal-header">
    <h2 class="posts-modal-title">📤 Partager cette publication</h2>
    <button type="button" class="posts-modal-close" aria-label="Fermer" id="posts-share-close">✕</button>
  </div>
  <div class="posts-modal-body">
    <div style="display:flex;gap:8px;">
      <input type="text" class="posts-input" id="posts-share-url" readonly style="flex:1;min-width:0;">
      <button type="button" class="posts-btn-secondary" id="posts-share-copy" style="white-space:nowrap;">🔗 Copier</button>
    </div>
    <button type="button" id="posts-share-wa" style="width:100%;margin-top:12px;height:42px;border:0;border-radius:12px;background:#25D366;color:#fff;font-size:14px;font-weight:700;cursor:pointer;">💬 Envoyer sur WhatsApp</button>
  </div>
</div>`;
    const fermer = () => { modal.remove(); document.body.style.overflow = ''; };
    modal.addEventListener('click', e => { if (e.target === modal) fermer(); });
    document.body.appendChild(modal);
    const champ = modal.querySelector('#posts-share-url'); champ.value = url;
    modal.querySelector('#posts-share-close').addEventListener('click', fermer);
    champ.addEventListener('click', () => champ.select());
    modal.querySelector('#posts-share-copy').addEventListener('click', function () {
      const ok = () => { this.textContent = '✅ Copié'; setTimeout(() => { this.textContent = '🔗 Copier'; }, 2000); };
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(url).then(ok, () => champ.select());
      else champ.select();
    });
    modal.querySelector('#posts-share-wa').addEventListener('click', () => { window.open('https://wa.me/?text=' + encodeURIComponent(url), '_blank', 'noopener'); });
  },

  copyLink(postId) {
    const url = `${location.origin}/fil-actualite.html?post=${postId}`;
    navigator.clipboard.writeText(url).then(() => {
      if (typeof showToast === 'function') showToast('Lien copié dans le presse-papier !', 'success');
    });
  },

  /* ── Modifier post ── */
  async editPost(postId) {
    try {
      const r = await apiRequest('GET', `/api/fil/${postId}`);
      if (r.post) this.openModal(null, r.post);
    } catch(e) {}
  },

  /* ── Supprimer post ── */
  async deletePost(postId) {
    if (!confirm('Supprimer définitivement cette publication ?')) return;
    try {
      await apiRequest('DELETE', `/api/fil/${postId}`);
      const card = document.getElementById(`post-${postId}`);
      if (card) { card.style.opacity='0'; setTimeout(()=>card.remove(), 300); }
      if (typeof showToast === 'function') showToast('Publication supprimée.', 'success');
    } catch(e) { if (typeof showToast === 'function') showToast('Erreur.', 'error'); }
  },

  /* ── Archiver ── */
  async archivePost(postId) {
    try {
      await apiRequest('POST', `/api/fil/${postId}/archiver`);
      const card = document.getElementById(`post-${postId}`);
      if (card) { card.style.opacity='0'; setTimeout(()=>card.remove(), 300); }
      if (typeof showToast === 'function') showToast('Publication archivée.', 'success');
    } catch(e) {}
  },

  /* ── Signaler ── */
  async reportPost(postId) {
    const motif = prompt('Motif du signalement :');
    if (!motif) return;
    try {
      await apiRequest('POST', `/api/fil/${postId}/signaler`, { motif });
      if (typeof showToast === 'function') showToast('Signalement envoyé aux modérateurs.', 'success');
    } catch(e) {}
  },

  /* ── Stats ── */
  async showStats(postId) {
    try {
      const r = await apiRequest('GET', `/api/fil/${postId}/stats`);
      const s = r.stats || {};
      alert(`📊 Statistiques\n\n👁 Vues : ${s.nb_vues||0}\n❤️ Réactions : ${s.nb_reactions||0}\n💬 Commentaires : ${s.nb_commentaires||0}\n🔁 Reposts : ${s.nb_reposts||0}\n📌 Enregistrements : ${s.nb_bookmarks||0}\n🤝 Demandes de contribution : ${s.nb_contributions||0}`);
    } catch(e) {}
  },

  /* Carte « Biographie » à prépendre (jamais stockée) au fil des publications d'un profil, quand
     son « À propos » est rempli (2026-11-25, demande explicite). Construite depuis l'objet `profil`
     déjà en mémoire côté page (jamais via une requête réseau ni une entrée persistée dans
     `profil.publications`, pour ne jamais fausser les compteurs « X publications » ailleurs sur la
     page) : null si pas de bio, sinon un objet au type 'bio' que renderPostCard rend en carte
     non interactive (voir plus bas). À appeler à chaque rendu du fil d'un profil, jamais mémorisé. */
  bioCard(profil) {
    if (!profil || !profil.bio || !String(profil.bio).trim()) return null;
    const nom = profil.nom_structure || [profil.prenom, profil.nom].filter(Boolean).join(' ') || profil.nom || 'Membre';
    return {
      id: `bio-${profil.id}`, type: 'bio', auteur_id: profil.id, auteur_nom: nom,
      auteur_profil: { photo_url: profil.photo_url, titre_pro: profil.titre_pro, ville: profil.ville, pays: profil.pays },
      corps_html: profil.bio, created_at: profil.created_at,
    };
  },

  /* ── Rendu d'un fil ── */
  renderFeed(posts, containerId, options = {}) {
    const container = document.getElementById(containerId);
    if (!container) return;
    // Mémorise l'ordre des posts affichés pour la navigation ‹ › de la vue détaillée
    // (Posts.detailNext/detailPrev) — ignore les cartes vitrine, qui n'ont pas de vue détaillée.
    this._feedIds = posts.filter(p => p.type !== 'carte_vitrine' && p.type !== 'bio').map(p => p.id);
    // Un fil classique reprend la main sur toute séquence fournie par une vue en grille.
    this._navItems = null; this._navNeedMore = null; this._navHasMore = false;
    if (!posts.length) {
      container.innerHTML = `<div style="text-align:center;padding:40px;color:#9ca3af;">
        <div style="font-size:2.5rem;margin-bottom:12px;">📭</div>
        <p>Aucune publication pour l'instant.</p>
        <p style="font-size:.88rem;">Soyez le premier à partager quelque chose !</p>
      </div>`;
      return;
    }
    container.innerHTML = posts.map(p => renderPostCard(p, { currentUserId: this._currentUserId })).join('');
    trackPostDwell(container);
  },

  renderPostCard,
};

/* ── Priorité 3 (loi de priorité fil) : temps passé sur chaque publication ──
   Un post visible à l'écran cumule du temps ; dès qu'il quitte l'écran (ou que
   l'onglet/la page change), la durée cumulée est envoyée au serveur si >= 2s. */
const _postDwellStart = new Map(); // post_id -> timestamp d'entrée dans le viewport
let _postDwellObserver = null;

function _flushDwell(postId) {
  const start = _postDwellStart.get(postId);
  if (!start) return;
  _postDwellStart.delete(postId);
  const duree_sec = Math.round((Date.now() - start) / 1000);
  if (duree_sec < 2) return;
  try { apiRequest('POST', `/api/fil/${postId}/dwell`, { duree_sec }); } catch (_) {}
}

function trackPostDwell(container) {
  if (!('IntersectionObserver' in window)) return;
  if (!_postDwellObserver) {
    _postDwellObserver = new IntersectionObserver((entries) => {
      entries.forEach(entry => {
        const postId = entry.target.dataset.postId;
        if (!postId) return;
        if (entry.isIntersecting && entry.intersectionRatio >= 0.6) {
          if (!_postDwellStart.has(postId)) _postDwellStart.set(postId, Date.now());
        } else {
          _flushDwell(postId);
        }
      });
    }, { threshold: [0, 0.6] });
    window.addEventListener('beforeunload', () => { _postDwellStart.forEach((_, id) => _flushDwell(id)); });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) _postDwellStart.forEach((_, id) => _flushDwell(id));
    });
  }
  container.querySelectorAll('.post-card[data-post-id]').forEach(card => _postDwellObserver.observe(card));
}

window.Posts = Posts;

/* Clic "Voir la vitrine" depuis une carte du fil : trace le clic (best-effort) puis redirige */
window.voirVitrineDepuisFil = function(initiativeId, sousType, ownerUserId) {
  apiRequest('POST', '/api/fil/vitrine-clic', { initiative_id: initiativeId, type_carte: sousType }).catch(() => {});
  window.location.href = `profil.html?id=${ownerUserId}#vitrine`;
};

})();

/* ── Aperçu d'une vidéo au survol, AVEC le son (2026-10-18, demande explicite : « quand on passe au-dessus d'une vidéo et qu'elle commence à
   se lire pour attirer l'attention, il faut aussi joindre le son »). Vignettes du fil et vidéos des publications.
   Les navigateurs n'autorisent le son sans clic que si la personne a déjà touché la page : sinon la lecture repart sans le son. */
(function () {
  if (window.__apercuSurvolVideo) return;
  window.__apercuSurvolVideo = true;
  if (!window.matchMedia || !window.matchMedia('(hover: hover)').matches) return;
  var SEL = '.fg-thumb, .post-media-video';
  var courant = null, minuteur = null;
  function arreter(v) {
    clearTimeout(minuteur);
    if (!v || !v._survol) return;
    v._survol = false;
    try { v.pause(); } catch (e) {}
    if (!v.controls) { v.muted = true; try { v.currentTime = 0.1; } catch (e) {} }
    if (courant === v) courant = null;
  }
  function demarrer(v) {
    if (courant && courant !== v) arreter(courant);
    v._survol = true; courant = v;
    v.muted = false; v.volume = 1;
    var p = v.play();
    if (p && p.catch) p.catch(function () { v.muted = true; v.play().catch(function () { v._survol = false; }); });
  }
  document.addEventListener('mouseover', function (e) {
    var t = e.target && e.target.closest ? e.target.closest(SEL) : null;
    if (!t || t.contains(e.relatedTarget)) return;
    var v = t.querySelector('video');
    if (!v || (!v.paused && !v._survol)) return;
    clearTimeout(minuteur);
    minuteur = setTimeout(function () { demarrer(v); }, 250);
  });
  document.addEventListener('mouseout', function (e) {
    var t = e.target && e.target.closest ? e.target.closest(SEL) : null;
    if (!t || t.contains(e.relatedTarget)) return;
    arreter(t.querySelector('video'));
  });
  /* Un clic : sur une vignette il ouvre la visionneuse (qui joue sa propre vidéo → on coupe l'aperçu) ; sur une vidéo à commandes la personne reprend la main. */
  document.addEventListener('pointerdown', function (e) {
    var t = e.target && e.target.closest ? e.target.closest(SEL) : null;
    var v = t && t.querySelector('video');
    if (!v || !v._survol) return;
    if (v.controls) { v._survol = false; } else { arreter(v); }
  }, true);
})();

/* Reels coupés à 33 s (2026-11-02) : une vidéo marquée data-fin s'arrête à cette seconde, où qu'elle soit affichée (fil, profil, publication). */
if (!window.__coupeReel) {
  window.__coupeReel = true;
  document.addEventListener('timeupdate', function (e) {
    var v = e.target; if (!v || v.tagName !== 'VIDEO' || !v.dataset || !v.dataset.fin) return;
    if (v.currentTime >= Number(v.dataset.fin)) { v.pause(); v.currentTime = 0; }
  }, true);
}
