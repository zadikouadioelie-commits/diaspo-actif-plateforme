/* ============================================================
   Diaspo'Actif — Version téléphone : bouton « Publier » de l'accueil (2026-11-29, demande explicite :
   « un bouton sur l'accueil du téléphone pour publier rapidement des vidéos, des articles, des photos,
   des réels — couleur bordeaux »).
   Un seul bouton bordeaux en tête de l'accueil ouvre une feuille à quatre choix :
     Photo   → photo (prise ou choisie) + légende            → POST /api/fil  (pub_type photo)
     Vidéo   → vidéo MP4/MOV de 2 min au plus + légende      → envoi direct à Bunny Stream puis POST /api/fil { video_direct }
     Article vidéo → titre + texte + vidéo de 2 min au plus   → idem, pub_type 'article_video' : dans le fil, JAMAIS dans les Reels (pas de marqueur reel)
     Article → titre + texte (+ image de couverture)         → POST /api/fil  (pub_type article)
     Réel    → petite vidéo verticale                        → module existant assets/reels-creer.js (aucune duplication)
   Mêmes routes et mêmes règles que le site ; le serveur reste maître (un compte Utilisateur ne peut pas ajouter de vidéo
   à une publication ordinaire : la tuile le dit et propose le Réel, ouvert à tous).
   Chargé APRÈS m.js : s'appuie uniquement sur window.MApp. m.js pose <div id="home-pubrapide"> en tête de l'accueil
   et appelle MMods.publierRapide.monter(hôte) ; si ce module arrive après le premier affichage, il monte lui-même le bouton.
   ============================================================ */
(function () {
  'use strict';
  const A = window.MApp;
  if (!A) return;
  const { S, api, toast, needLogin, openSheet, refreshTab } = A;
  window.MMods = window.MMods || {};

  const $ = (s, r) => (r || document).querySelector(s);
  const VERSION_REELS = '20261129a';   /* reels-creer.js (miniature) ; reels-upload.js inchangé mais même clé */
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  /* Pictogrammes (traits, jamais d'émoji — charte « Nuit dorée »). */
  const SVG = d => `<svg class="pr-i" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
  const IC = {
    plus: SVG('<path d="M12 5v14M5 12h14"/>'),
    photo: SVG('<path d="M4 8h3l1.6-2.4h6.8L17 8h3v11H4z"/><circle cx="12" cy="13.2" r="3.4"/>'),
    video: SVG('<rect x="3" y="6" width="13" height="12" rx="2.2"/><path d="M16 10.5l5-3v9l-5-3"/>'),
    article: SVG('<path d="M6 3.5h9l3.5 3.5v13.5H6z"/><path d="M14.5 3.5V7.5h4M9 12h6.5M9 15.5h6.5M9 9h2.5"/>'),
    articlevideo: SVG('<path d="M5 3.5h8.5l3 3V12"/><path d="M5 3.5v17h6.5M8 8h4M8 11.5h3"/><rect x="12.5" y="14" width="8" height="6.5" rx="1.4"/><path d="M20.5 16.2l2-1.2v5l-2-1.2" transform="translate(-1 0)"/>'),
    reel: SVG('<rect x="6.5" y="2.8" width="11" height="18.4" rx="2.6"/><path d="M10.6 9.2l4 2.8-4 2.8z"/>'),
    actus: SVG('<path d="M5 4.5h11.5V19a1.5 1.5 0 0 0 1.5 1.5H6.5A2.5 2.5 0 0 1 4 18V5.5a1 1 0 0 1 1-1z"/><path d="M16.5 8.5H20V18a2 2 0 0 1-2 2.5"/><path d="M7.5 8.5h6M7.5 12h6M7.5 15.5h4"/>'),
    retour: SVG('<path d="M15 5l-7 7 7 7"/>'),
    chevron: SVG('<path d="M9 5l7 7-7 7"/>'),
  };

  /* Petite plume dorée + étincelle qui scintille : attire l'œil sans alourdir le bouton (traits, jamais d'émoji). */
  const PLUME = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20.5 3.5c-6.5.2-11.6 4-13 10.4L6 19.6l1.6-.5c6.2-1.4 11.6-6.2 12.9-15.6z"/><path d="M6 19.6l7.4-7.4"/><g class="pr-etincelle"><path d="M4.6 2.2v3.6M2.8 4h3.6"/></g></svg>';

  const ROLES_SANS_VIDEO = ['utilisateur'];

  /* ---------- le bouton de l'accueil ---------- */
  function monter(hote) {
    if (!hote) return;
    /* « Actualités » à côté de « Publier » (2026-11-29, demande explicite) : mène à l'écran Actualités (#/actualites), où l'on parcourt tout le fil
       — publications, vidéos, articles, comptes-rendus — avec ses filtres (Tout, Photos, Vidéos, Articles, Événements, Abonnements). */
    /* Deux emplacements possibles (accueil et profil « Moi »), tous deux dans la page : les identifiants du second portent un suffixe pour rester uniques. */
    const sfx = hote.id === 'moi-pubrapide' ? '-moi' : '';
    hote.innerHTML = `<div class="pr-rangee"><button type="button" class="pr-bouton" id="pr-ouvrir${sfx}" aria-haspopup="dialog" aria-label="Publier : photo, vidéo, article ou Reel">
      <span class="pr-plume">${PLUME}</span><b>Publier</b></button>
      <a class="pr-bouton pr-actu" id="pr-actu${sfx}" href="#/actualites" aria-label="Actualités : parcourir les publications, vidéos et articles"><span class="pr-plume">${IC.actus}</span><b>Actualités</b></a></div>`;
    $('#pr-ouvrir' + sfx, hote).onclick = ouvrir;
  }

  /* ---------- la feuille ---------- */
  let fermer = null;
  const corps = () => $('#sheet .sb');
  const entete = (titre, retour) => `<div class="pr-tete">${retour ? `<button type="button" class="pr-retour" id="pr-retour" aria-label="Retour">${IC.retour}</button>` : ''}<h2 class="pr-h">${esc(titre)}</h2></div>`;
  /* Une photo d'appareil pèse 4 à 12 Mo ; au-delà de 4,5 Mo l'hébergeur répond 413 avant même d'atteindre le serveur (la photo
     s'affichait dans l'aperçu mais la publication échouait). On la réduit donc ici (1600 px, JPEG), un petit GIF reste tel quel. */
  async function alleger(fichier) {
    let f = fichier;
    if (typeof reduirePourEnvoi === 'function') f = await reduirePourEnvoi(f);
    else if (!(f.type === 'image/gif' && f.size <= 4 * 1024 * 1024) && typeof compressIfImage === 'function') f = await compressIfImage(f, 1600, 1600, 0.85);
    if (f.size > 4 * 1024 * 1024) throw new Error('Cette photo est trop lourde pour être envoyée. Choisissez-en une plus légère ou recadrée.');
    return f;
  }
  const messageEnvoi = e => (/\((413|504)\)/.test((e && e.message) || '') ? 'La photo n’a pas pu être envoyée (trop lourde). Réessayez avec une photo plus légère.' : ((e && e.message) || 'Publication impossible.'));
  const erreur = msg => { const e = $('#pr-err'); if (e) { e.textContent = msg || ''; e.hidden = !msg; } };

  async function ouvrir() {
    if (!(await needLogin('Connectez-vous pour publier sur Diaspo’Actif.'))) return;
    fermer = openSheet('');
    menu();
  }
  function menu() {
    const role = S.me && S.me.role;
    const sansVideo = ROLES_SANS_VIDEO.includes(role);
    corps().innerHTML = `${entete('Que voulez-vous publier ?')}
      <div class="pr-grille">
        <button type="button" class="pr-tuile" data-k="photo">${IC.photo}<b>Photo</b><small>Prenez-la ou choisissez-la</small></button>
        <button type="button" class="pr-tuile ${sansVideo ? 'pr-off' : ''}" data-k="video" ${sansVideo ? 'aria-disabled="true"' : ''}>${IC.video}<b>Vidéo</b><small>${sansVideo ? 'Pas pour ce compte — publiez un Réel' : 'MP4 ou MOV, 2 min au plus'}</small></button>
        <button type="button" class="pr-tuile" data-k="article">${IC.article}<b>Article</b><small>Un titre, votre texte, une image</small></button>
        <button type="button" class="pr-tuile" data-k="reel">${IC.reel}<b>Réel</b><small>Petite vidéo verticale</small></button>
        <button type="button" class="pr-tuile pr-large ${sansVideo ? 'pr-off' : ''}" data-k="articlevideo" ${sansVideo ? 'aria-disabled="true"' : ''}>${IC.articlevideo}<b>Article vidéo</b><small>${sansVideo ? 'Pas pour ce compte — publiez un Réel' : 'Un titre, votre texte et une vidéo de 2 min au plus — dans le fil, pas dans les Reels'}</small></button>
      </div>
      <p class="pr-note" id="pr-note" role="status" hidden></p>`;
    corps().querySelectorAll('.pr-tuile').forEach(b => b.onclick = () => {
      const k = b.dataset.k;
      if ((k === 'video' || k === 'articlevideo') && sansVideo) { const n = $('#pr-note'); n.textContent = 'Les comptes Utilisateur ne peuvent pas ajouter de vidéo à une publication : choisissez « Réel », ouvert à tous les comptes.'; n.hidden = false; return; }
      ({ photo: etapePhoto, video: () => etapeVideo(false), article: etapeArticle, articlevideo: () => etapeVideo(true), reel: lancerReel })[k]();
    });
  }

  /* Bas de feuille commun : message d'erreur + bouton bordeaux. */
  const pied = (libelle) => `<p class="pr-err" id="pr-err" role="alert" hidden></p><button type="button" class="pr-go" id="pr-go" disabled>${esc(libelle)}</button>`;
  const brancherRetour = () => { const r = $('#pr-retour'); if (r) r.onclick = menu; };
  function occupe(on, texte) { const g = $('#pr-go'); if (!g) return; g.disabled = !!on; if (texte) g.dataset.txt = g.dataset.txt || g.textContent; g.textContent = on ? texte : (g.dataset.txt || g.textContent); }

  async function publierFil(charge) {
    const r = await api('/api/fil', { method: 'POST', body: charge });
    return r;
  }
  /* Après une publication : l'accueil est rafraîchi, et le profil « Moi » aussi si c'est là que la personne se trouve (son fil montre sa nouvelle publication). */
  const apresPublication = () => { refreshTab('accueil'); if (S.tab === 'moi') refreshTab('moi'); };
  function succes(msg) { if (fermer) fermer(); toast(msg || 'Publié ✓'); apresPublication(); }

  /* ---------- PHOTO ---------- */
  function etapePhoto() {
    let fichier = null;
    corps().innerHTML = `${entete('Publier une photo', true)}
      <label class="pr-choix" for="pr-fichier">${IC.photo}<span>Prendre ou choisir une photo</span></label>
      <input type="file" id="pr-fichier" accept="image/jpeg,image/png,image/webp,image/gif" hidden>
      <div id="pr-apercu" class="pr-apercu" hidden></div>
      <label class="pr-lab" for="pr-leg">Légende</label>
      <textarea id="pr-leg" class="pr-champ" rows="3" maxlength="600" placeholder="Dites-en un mot…"></textarea>
      ${pied('Publier la photo')}`;
    brancherRetour();
    /* Le bouton ne doit exiger QUE la photo : s'il fallait aussi la légende pour l'activer, taper
       « Publier » juste après avoir choisi la photo (sans légende) ne faisait RIEN de visible — le
       bouton désactivé ne déclenche jamais son onclick, qui est pourtant le seul endroit où
       « Ajoutez une courte légende » s'affiche (bug réel signalé : « sur téléphone il ne se passe
       rien quand elle essaie de publier », 2026-12-10). La légende reste obligatoire côté serveur ;
       seul le message d'erreur doit rester atteignable. */
    const maj = () => { $('#pr-go').disabled = !fichier; };
    $('#pr-leg').oninput = maj;
    $('#pr-fichier').onchange = e => {
      const f = e.target.files[0]; if (!f) return;
      if (f.size > 30 * 1024 * 1024) { erreur('Photo trop lourde (30 Mo au plus).'); e.target.value = ''; return; }
      erreur(''); fichier = f;
      const url = URL.createObjectURL(f); const ap = $('#pr-apercu');
      ap.hidden = false; ap.innerHTML = `<img src="${url}" alt="Aperçu de la photo choisie">`;
      maj();
    };
    $('#pr-go').onclick = async () => {
      const legende = $('#pr-leg').value.trim();
      if (!fichier) { erreur('Choisissez une photo.'); return; }
      if (!legende) { erreur('Ajoutez une courte légende.'); return; }
      occupe(true, 'Publication…'); erreur('');
      try {
        if (typeof uploadMedia !== 'function') throw new Error('Envoi de photo indisponible pour le moment.');
        const url = await uploadMedia(await alleger(fichier), 'post');
        if (!url) throw new Error('La photo n’a pas pu être envoyée. Réessayez.');
        await publierFil({ contenu: legende, pub_type: 'photo', media_url: url, medias: [{ type: 'image', url }], visibilite: 'public', categorie: 'Publication' });
        succes('Photo publiée ✓');
      } catch (e) { erreur(messageEnvoi(e)); occupe(false); maj(); }
    };
  }

  /* ---------- ARTICLE ---------- */
  function etapeArticle() {
    let couverture = null;
    corps().innerHTML = `${entete('Publier un article', true)}
      <label class="pr-lab" for="pr-titre">Titre</label>
      <input type="text" id="pr-titre" class="pr-champ" maxlength="150" placeholder="Le titre de votre article" autocomplete="off">
      <label class="pr-lab" for="pr-texte">Texte</label>
      <textarea id="pr-texte" class="pr-champ" rows="8" maxlength="6000" placeholder="Écrivez votre article…"></textarea>
      <label class="pr-choix pr-choix-s" for="pr-couv">${IC.photo}<span>Ajouter une image de couverture (facultatif)</span></label>
      <input type="file" id="pr-couv" accept="image/jpeg,image/png,image/webp,image/gif" hidden>
      <div id="pr-apercu" class="pr-apercu" hidden></div>
      ${pied('Publier l’article')}`;
    brancherRetour();
    const maj = () => { $('#pr-go').disabled = !($('#pr-titre').value.trim().length >= 3 && $('#pr-texte').value.trim().length >= 30); };
    $('#pr-titre').oninput = maj; $('#pr-texte').oninput = maj;
    $('#pr-couv').onchange = e => {
      const f = e.target.files[0]; if (!f) return;
      if (f.size > 30 * 1024 * 1024) { erreur('Image trop lourde (30 Mo au plus).'); e.target.value = ''; return; }
      erreur(''); couverture = f; const ap = $('#pr-apercu'); ap.hidden = false; ap.innerHTML = `<img src="${URL.createObjectURL(f)}" alt="Aperçu de la couverture">`;
    };
    $('#pr-go').onclick = async () => {
      const titre = $('#pr-titre').value.trim(), texte = $('#pr-texte').value.trim();
      if (titre.length < 3) { erreur('Ajoutez un titre.'); return; }
      if (texte.length < 30) { erreur('Votre texte est un peu court (30 caractères au moins).'); return; }
      occupe(true, 'Publication…'); erreur('');
      try {
        let url = null;
        if (couverture) { if (typeof uploadMedia !== 'function') throw new Error('Envoi d’image indisponible pour le moment.'); url = await uploadMedia(await alleger(couverture), 'post'); if (!url) throw new Error('L’image n’a pas pu être envoyée. Réessayez.'); }
        await publierFil({ pub_type: 'article', article_titre: titre, article_contenu: texte, contenu: texte.slice(0, 300), media_url: url, medias: url ? [{ type: 'image', url }] : [], visibilite: 'public', categorie: 'Article' });
        succes('Article publié ✓');
      } catch (e) { erreur(messageEnvoi(e)); occupe(false); maj(); }
    };
  }

  /* ---------- VIDÉO (envoi direct à Bunny Stream : la limite de 4,5 Mo des fonctions Vercel interdit de passer par le serveur) ---------- */
  function chargerScript(src, testeur) {
    if (testeur()) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const s = document.createElement('script'); s.src = src; s.onload = resolve;
      s.onerror = () => reject(new Error('Le module d’envoi des vidéos ne s’est pas chargé. Vérifiez votre connexion et réessayez.'));
      document.head.appendChild(s);
    });
  }
  /* Vidéo ordinaire (légende) ou ARTICLE VIDÉO (titre + texte) : même envoi direct, même vérification serveur. Si l'envoi a réussi mais
     que la publication est refusée (texte trop court…), la vidéo reste prête : « Publier » repart sans renvoyer le fichier. */
  function etapeVideo(article) {
    let fichier = null, diag = null, envPret = null, mini = null;
    const champs = article
      ? `<label class="pr-lab" for="pr-titre">Titre</label>
      <input type="text" id="pr-titre" class="pr-champ" maxlength="150" placeholder="Le titre de votre article vidéo" autocomplete="off">
      <label class="pr-lab" for="pr-texte">Texte</label>
      <textarea id="pr-texte" class="pr-champ" rows="6" maxlength="6000" placeholder="Écrivez votre article…"></textarea>`
      : `<label class="pr-lab" for="pr-leg">Légende</label>
      <textarea id="pr-leg" class="pr-champ" rows="3" maxlength="600" placeholder="Présentez votre vidéo…"></textarea>`;
    corps().innerHTML = `${entete(article ? 'Publier un article vidéo' : 'Publier une vidéo', true)}
      <label class="pr-choix" for="pr-fichier">${IC.video}<span>Choisir une vidéo (MP4 ou MOV, 2 min au plus)</span></label>
      <input type="file" id="pr-fichier" accept="video/mp4,video/quicktime,.mp4,.mov" hidden>
      <div id="pr-apercu" class="pr-apercu" hidden></div>
      <p class="pr-info" id="pr-info" hidden></p>
      <div id="pr-miniature"></div>
      ${champs}
      <div class="pr-prog" id="pr-prog" hidden><div class="pr-prog-b"><i id="pr-prog-i"></i></div><span id="pr-prog-t" role="status"></span></div>
      ${pied(article ? 'Publier l’article vidéo' : 'Publier la vidéo')}`;
    brancherRetour();
    const texteOk = () => article
      ? ($('#pr-titre').value.trim().length >= 3 && $('#pr-texte').value.trim().length >= 30)
      : !!$('#pr-leg').value.trim();
    /* Vidéo simple : la légende ne doit pas conditionner l'activation du bouton, sinon taper
       « Publier » juste après avoir choisi le fichier (sans légende) ne fait RIEN de visible — même
       bug que la photo ci-dessus. L'article vidéo garde son exigence (titre + texte = le contenu
       même de l'article, pas un à-côté qu'on oublie). */
    const maj = () => { $('#pr-go').disabled = !(fichier && diag && diag.ok && (!article || texteOk())); };
    (article ? ['#pr-titre', '#pr-texte'] : ['#pr-leg']).forEach(s => { $(s).oninput = maj; });
    const progres = (pct, txt) => { $('#pr-prog').hidden = false; $('#pr-prog-i').style.width = Math.max(0, Math.min(100, pct)) + '%'; $('#pr-prog-t').textContent = txt; };
    $('#pr-fichier').onchange = async e => {
      const f = e.target.files[0]; if (!f) return;
      erreur(''); fichier = null; diag = null; envPret = null; if (mini) { mini.detruire(); mini = null; } maj();
      try {
        await chargerScript('/assets/reels-upload.js?v=' + VERSION_REELS, () => !!window.ReelsUpload);
        const d = await ReelsUpload.inspecter(f, 'evenement');
        if (!d.ok) { erreur(d.erreur || 'Cette vidéo ne peut pas être publiée.'); e.target.value = ''; return; }
        fichier = f; diag = d;
        const ap = $('#pr-apercu'); ap.hidden = false; ap.innerHTML = `<video src="${URL.createObjectURL(f)}#t=0.3" controls playsinline preload="metadata"></video>`;
        const inf = $('#pr-info'); const lignes = [d.duree ? Math.round(d.duree) + ' s' : ''].concat(d.avertissements || []).filter(Boolean);
        inf.hidden = !lignes.length; inf.textContent = lignes.join(' · ');
        /* Miniature (2026-11-29) : prise automatiquement dans la vidéo, au choix de la personne — c'est l'image de l'aperçu quand le lien est partagé. */
        chargerScript('/assets/miniature-video.js?v=20261129a', () => !!window.MiniatureVideo).then(() => { mini = MiniatureVideo.monter($('#pr-miniature'), f); }).catch(() => { /* sans miniature perso : celle de l'hébergeur */ });
        maj();
      } catch (err) { erreur(err.message || 'Impossible de lire cette vidéo.'); }
    };
    $('#pr-go').onclick = async () => {
      if (!fichier) { erreur('Choisissez une vidéo.'); return; }
      if (!texteOk()) { erreur(article ? 'Ajoutez un titre et un texte (30 caractères au moins).' : 'Ajoutez une courte légende.'); return; }
      occupe(true, envPret ? 'Publication…' : 'Envoi…'); erreur('');
      try {
        if (!envPret) {
          const nom = (article ? $('#pr-titre').value : $('#pr-leg').value).trim().slice(0, 80);
          const env = await ReelsUpload.envoyer(fichier, { usage: 'evenement', titre: nom, onProgress: p => progres(p * 0.9, 'Envoi de la vidéo… ' + p + ' %') });
          progres(92, 'Préparation de la vidéo…');
          await ReelsUpload.attendrePret(env.guid, env.jeton, { usage: 'evenement', onEtat: s => progres(92 + Math.min(7, (s.progression || 0) * 0.07), 'Préparation de la vidéo…') });
          envPret = env;
        }
        progres(100, 'Publication…');
        const miniatureUrl = mini ? await mini.obtenir() : null;   /* null = pas de miniature perso : l'hébergeur fournit la sienne */
        const preuve = { guid: envPret.guid, jeton: envPret.jeton };
        await publierFil(article
          ? { video_direct: preuve, pub_type: 'article_video', article_titre: $('#pr-titre').value.trim(), article_contenu: $('#pr-texte').value.trim(), visibilite: 'public', miniature_url: miniatureUrl }
          : { video_direct: preuve, contenu: $('#pr-leg').value.trim(), pub_type: 'video', visibilite: 'public', miniature_url: miniatureUrl });
        succes(article ? 'Article vidéo publié ✓' : 'Vidéo publiée ✓');
      } catch (e) {
        erreur(e.message || 'Publication impossible.');
        $('#pr-prog').hidden = true; occupe(false); maj();
      }
    };
  }

  /* ---------- RÉEL : le module existant ---------- */
  function lancerReel() {
    const go = () => { if (fermer) fermer(); window.ReelsCreer.ouvrir({ onPublie: apresPublication }); };
    chargerScript('/assets/reels-creer.js?v=' + VERSION_REELS, () => !!window.ReelsCreer).then(go).catch(e => toast(e.message || 'Impossible d’ouvrir la création pour le moment.', true));
  }

  window.MMods.publierRapide = { monter, ouvrir };
  const hote = document.getElementById('home-pubrapide');
  if (hote && !hote.firstChild) monter(hote);
  const hoteMoi = document.getElementById('moi-pubrapide');
  if (hoteMoi && !hoteMoi.firstChild) monter(hoteMoi);
})();
