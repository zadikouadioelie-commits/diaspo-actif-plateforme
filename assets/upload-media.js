/* ── Upload Media vers Bunny.net — Diaspo'Actif ── */

/**
 * Upload un fichier image vers Bunny via l'API serveur
 * @param {File} file — fichier sélectionné par l'utilisateur
 * @param {'avatar'|'banner'|'logo'|'post'} type — type de média
 * @returns {Promise<string>} URL CDN de l'image uploadée
 */
async function uploadMedia(file, type = 'avatar') {
  const endpoint = {
    avatar:      '/api/upload/avatar',
    banner:      '/api/upload/banner',
    /* Distinct de 'banner' (2026-08-30) : n'écrit aucune colonne côté serveur, contrairement à
       'banner' qui écrase toujours users.banner_url — la bannière de vitrine doit pouvoir
       différer de celle du profil personnel (voir editVitrineBanner, profil-app.html). */
    'vitrine-banner': '/api/upload/vitrine-banniere',
    logo:        '/api/upload/logo',
    post:        '/api/upload/post',
    produit:     '/api/upload/produit',
    cagnotte:    '/api/upload/cagnotte',
    evenement:   '/api/upload/evenement',
    publication: '/api/upload/post',
    document:    '/api/upload/document',
    /* Documents de cours (PDF, Word, Excel, PowerPoint) : stockage privé, adresse jamais livrée aux apprenants (lot F, 2026-10-30). */
    'document-cours': '/api/formateur/document-cours',
    /* Audio de cours (MP3, M4A, OGG, WAV ; 4 Mo au plus). */
    'audio-cours': '/api/formateur/audio-cours',
    'video-tutoriel': '/api/upload/video-tutoriel',
    invitation:  '/api/upload/invitation'
  }[type] || '/api/upload/avatar';

  const formData = new FormData();
  // file peut être un File (avec .name) ou un Blob brut (ex: sortie du recadreur) — on force un nom dans ce dernier cas.
  formData.append(type, file, file.name || `${type}.jpg`);

  const res = await fetch(endpoint, {
    method: 'POST',
    body: formData,
    credentials: 'include'
  });

  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || `Erreur upload (${res.status})`);
  }

  const data = await res.json();
  return data.url;
}

/**
 * Compresse une image avant upload via canvas
 * @param {File} file
 * @param {number} maxW — largeur max en px
 * @param {number} maxH — hauteur max en px
 * @param {number} quality — qualité JPEG (0-1)
 * @returns {Promise<File>}
 */
function compressImageFile(file, maxW = 800, maxH = 800, quality = 0.85) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (ev) => {
      const img = new Image();
      img.onload = () => {
        let w = img.width, h = img.height;
        if (w > maxW) { h = Math.round(h * maxW / w); w = maxW; }
        if (h > maxH) { w = Math.round(w * maxH / h); h = maxH; }
        const canvas = document.createElement('canvas');
        canvas.width = w; canvas.height = h;
        canvas.getContext('2d').drawImage(img, 0, 0, w, h);
        canvas.toBlob(blob => {
          resolve(new File([blob], file.name.replace(/\.[^.]+$/, '.jpg'), { type: 'image/jpeg' }));
        }, 'image/jpeg', quality);
      };
      img.onerror = reject;
      img.src = ev.target.result;
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

/**
 * Compresse un fichier SEULEMENT s'il s'agit d'une image matricielle (jpeg/png/webp/gif) —
 * laisse strictement inchangé tout le reste : PDF, Word/Excel/PowerPoint, et le SVG (vectoriel,
 * une compression par canvas le rasteriserait et le déformerait). Pensé pour les endroits qui
 * uploadent le fichier BRUT aujourd'hui sans jamais appeler compressImageFile() (logo de
 * partenaire, documents/pièces jointes qui acceptent aussi une photo) — mêmes plaintes
 * possibles que pickAndUpload() pour tout fichier réellement compressible, voir son commentaire
 * ci-dessus. Ne modifie rien pour un type non compressible : comportement déjà en place
 * inchangé, jamais de risque de corrompre un document.
 * @param {File} file
 * @param {number} maxW
 * @param {number} maxH
 * @param {number} quality
 * @returns {Promise<File>} le fichier compressé, ou le fichier original tel quel si non compressible
 */
async function compressIfImage(file, maxW = 1600, maxH = 1600, quality = 0.85) {
  if (!file || !file.type || !file.type.startsWith('image/') || file.type === 'image/svg+xml') return file;
  try { return await compressImageFile(file, maxW, maxH, quality); }
  catch (e) { console.error('[compressIfImage]', e); return file; }
}

/**
 * Réduit une photo jusqu'à ce qu'elle tienne dans l'envoi (4 Mo par défaut : l'hébergeur refuse au-delà de 4,5 Mo, code 413).
 * Essaie des réductions de plus en plus fortes ; un GIF léger reste tel quel (animation conservée) ; PDF/SVG inchangés.
 * Le fichier d'origine peut être aussi lourd qu'il veut (jusqu'à ~30 Mo) : seul le résultat compte.
 * @returns {Promise<File>} le fichier réduit, ou le plus petit obtenu (l'appelant refuse s'il dépasse encore).
 */
async function reduirePourEnvoi(file, maxOctets = 4 * 1024 * 1024) {
  if (!file || !file.type || !file.type.startsWith('image/') || file.type === 'image/svg+xml') return file;
  if (file.type === 'image/gif' && file.size <= maxOctets) return file;
  let f = file;
  for (const [cote, qualite] of [[1600, 0.85], [1400, 0.75], [1200, 0.65], [1000, 0.55]]) {
    f = await compressIfImage(file, cote, cote, qualite);
    if (f.size <= maxOctets) return f;
  }
  return f;
}
window.reduirePourEnvoi = reduirePourEnvoi;

/**
 * Ouvre un sélecteur de fichier image et retourne l'URL uploadée
 * @param {'avatar'|'banner'|'logo'|'post'} type
 * @param {{ maxW, maxH, quality, maxMo }} options
 * @returns {Promise<string|null>} URL ou null si annulé
 */
function pickAndUpload(type = 'avatar', options = {}) {
  const { maxW = 800, maxH = 800, quality = 0.85, maxMo = 5 } = options;
  /* Garde-fou brut (2026-09-25, bug réel signalé : "plusieurs personnes ont été embêtées parce
     que les photos qu'ils ont essayé de mettre n'ont pas passé") — une photo de téléphone
     récente pèse très souvent 8 à 20 Mo au format d'origine, largement au-dessus de maxMo
     (5 Mo par défaut). Ce n'est jamais un problème en soi : compressImageFile() ci-dessous la
     redimensionne et la recompresse, la faisant systématiquement retomber à quelques centaines
     de Ko. Avant ce correctif, la taille du fichier D'ORIGINE était comparée à maxMo AVANT
     toute compression, rejetant donc en boucle des photos parfaitement normales que la
     compression aurait sans problème fait passer — jamais un cas limite, le cas le plus
     fréquent pour une photo prise directement avec un smartphone. Seul ce plafond très large
     (jamais la vraie limite : juste pour éviter de tenter de décoder un fichier aberrant dans
     le canvas) s'applique désormais au fichier BRUT ; maxMo s'applique au résultat COMPRESSÉ. */
  const RAW_SANITY_CAP_MO = 30;

  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/jpeg,image/png,image/webp,image/gif';
    input.style.display = 'none';
    document.body.appendChild(input);

    input.onchange = async () => {
      const file = input.files[0];
      document.body.removeChild(input);
      if (!file) return resolve(null);

      if (file.size > RAW_SANITY_CAP_MO * 1024 * 1024) {
        alert(`Fichier trop volumineux pour être traité (max ${RAW_SANITY_CAP_MO} Mo avant compression).`);
        return resolve(null);
      }

      try {
        const compressed = await compressImageFile(file, maxW, maxH, quality);
        if (compressed.size > maxMo * 1024 * 1024) {
          alert(`Image encore trop volumineuse après compression (max ${maxMo} Mo). Essayez une photo moins détaillée.`);
          return resolve(null);
        }
        const url = await uploadMedia(compressed, type);
        if (url && window.profilObligatoireRafraichir) window.profilObligatoireRafraichir();
        resolve(url);
      } catch (err) {
        console.error('[uploadMedia]', err);
        alert('Erreur lors du chargement de l\'image : ' + err.message);
        resolve(null);
      }
    };

    input.oncancel = () => { document.body.removeChild(input); resolve(null); };
    input.click();
  });
}

window.uploadMedia    = uploadMedia;
window.pickAndUpload  = pickAndUpload;
window.compressImageFile = compressImageFile;
window.compressIfImage = compressIfImage;
