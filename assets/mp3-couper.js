/* ===========================================================
   assets/mp3-couper.js — coupe un MP3 à 30 secondes (2026-12-01, demande explicite)
   ===========================================================
   « Sur les publications, je mets une musique d'une durée maximale de 30 secondes en MP3. Tu la coupes toi-même,
   peu importe la taille, la longueur. »

   Un MP3 est une suite de petites « trames » indépendantes (environ 26 ms chacune). On garde donc les trames du
   début jusqu'à 30 s et on jette le reste : AUCUN ré-encodage, aucune perte de qualité, aucun outil externe.
   Les étiquettes ID3 (titre, pochette…) sont retirées : elles pèsent parfois plus que 30 s de son. Une trame
   « Xing/Info » neuve est écrite en tête pour que le lecteur affiche la bonne durée, même pour un MP3 à débit variable.

   Le même fichier sert au navigateur (coupe AVANT l'envoi : l'hébergeur refuse au-delà de 4,5 Mo) et au serveur
   (qui recoupe, par sécurité : on ne fait jamais confiance au navigateur).

   Navigateur :  Mp3Couper.couper(new Uint8Array(await fichier.arrayBuffer()))
   Node :        require('./assets/mp3-couper.js').couper(buffer)
   Résultat :    { octets, duree, dureeOrigine, coupe }  — ou une Error au message lisible par la personne.
   =========================================================== */
(function (racine, usine) {
  if (typeof module === 'object' && module.exports) module.exports = usine();
  else racine.Mp3Couper = usine();
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var DUREE_MAX = 30;           /* secondes */
  var DUREE_MIN = 1;            /* en dessous, ce n'est pas une musique : fichier tronqué ou faux MP3 */
  var DERIVE_MAX = 4096;        /* octets de bruit tolérés entre deux trames avant de renoncer */

  /* Débits (kbit/s) selon [version][couche] ; indice 0 = « libre », 15 = invalide : refusés. */
  var DEBITS = {
    1: { 1: [0, 32, 64, 96, 128, 160, 192, 224, 256, 288, 320, 352, 384, 416, 448],
         2: [0, 32, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 384],
         3: [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320] },
    2: { 1: [0, 32, 48, 56, 64, 80, 96, 112, 128, 144, 160, 176, 192, 224, 256],
         2: [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160],
         3: [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160] }
  };
  var FREQUENCES = { 1: [44100, 48000, 32000], 2: [22050, 24000, 16000], 25: [11025, 12000, 8000] };

  /* Lit l'en-tête de 4 octets à la position p ; null si ce n'est pas une trame MP3 valide. */
  function entete(d, p) {
    if (p < 0 || p + 4 > d.length) return null;
    var b1 = d[p + 1], b2 = d[p + 2], b3 = d[p + 3];
    if (d[p] !== 0xFF || (b1 & 0xE0) !== 0xE0) return null;
    var vBits = (b1 >> 3) & 3, cBits = (b1 >> 1) & 3;
    if (vBits === 1 || cBits === 0) return null;                    /* version réservée, couche réservée */
    var version = vBits === 3 ? 1 : vBits === 2 ? 2 : 25;           /* 1, 2 ou « 2.5 » */
    var couche = 4 - cBits;                                         /* 1, 2 ou 3 */
    var iDebit = (b2 >> 4) & 15, iFreq = (b2 >> 2) & 3;
    if (iDebit === 0 || iDebit === 15 || iFreq === 3) return null;
    var debit = DEBITS[version === 1 ? 1 : 2][couche][iDebit] * 1000;
    var freq = FREQUENCES[version][iFreq];
    var padding = (b2 >> 1) & 1;
    var echantillons = couche === 1 ? 384 : (couche === 2 || version === 1) ? 1152 : 576;
    var taille = couche === 1
      ? (Math.floor(12 * debit / freq) + padding) * 4
      : Math.floor((couche === 3 && version !== 1 ? 72 : 144) * debit / freq) + padding;
    if (taille < 24) return null;
    return {
      version: version, couche: couche, freq: freq, debit: debit, taille: taille, echantillons: echantillons,
      mono: ((b3 >> 6) & 3) === 3, crc: (b1 & 1) === 0, duree: echantillons / freq
    };
  }

  /* Une trame est jugée vraie si les suivantes le sont aussi (évite de prendre 0xFF 0xFB au hasard dans des données). */
  function trameConfirmee(d, p, ref) {
    var h = entete(d, p);
    if (!h) return null;
    if (ref && (h.version !== ref.version || h.couche !== ref.couche || h.freq !== ref.freq)) return null;
    var q = p + h.taille;
    for (var i = 0; i < 2; i++) {
      if (q >= d.length) return h;                                   /* fin du fichier : on accepte */
      var s = entete(d, q);
      if (!s) return (d.length - q < 256 || (i === 0 && q + 128 === d.length)) ? h : null; /* queue courte ou étiquette ID3v1 */
      if (s.version !== h.version || s.couche !== h.couche || s.freq !== h.freq) return null;
      q += s.taille;
    }
    return h;
  }

  function sauterID3(d) {
    if (d.length >= 10 && d[0] === 0x49 && d[1] === 0x44 && d[2] === 0x33) {   /* « ID3 » */
      var taille = ((d[6] & 0x7F) << 21) | ((d[7] & 0x7F) << 14) | ((d[8] & 0x7F) << 7) | (d[9] & 0x7F);
      return 10 + taille + ((d[5] & 0x10) ? 10 : 0);
    }
    return 0;
  }

  /* Première vraie trame à partir de p (cherche octet par octet, dans la limite de la dérive). */
  function trouverTrame(d, p, ref, limite) {
    var fin = Math.min(d.length - 4, p + limite);
    for (var i = p; i <= fin; i++) {
      if (d[i] === 0xFF && (d[i + 1] & 0xE0) === 0xE0) {
        var h = trameConfirmee(d, i, ref);
        if (h) return { pos: i, h: h };
      }
    }
    return null;
  }

  /* Cette trame est-elle l'en-tête d'information (Xing / Info / VBRI) et non du son ? On l'écarte : on en réécrit une. */
  function estTrameInfo(d, p, h) {
    if (h.couche !== 3) return false;
    var lateral = h.version === 1 ? (h.mono ? 17 : 32) : (h.mono ? 9 : 17);
    var o = p + 4 + (h.crc ? 2 : 0) + lateral;
    var tag = o + 4 <= d.length ? String.fromCharCode(d[o], d[o + 1], d[o + 2], d[o + 3]) : '';
    if (tag === 'Xing' || tag === 'Info') return true;
    var v = p + 4 + 32;
    return v + 4 <= d.length && String.fromCharCode(d[v], d[v + 1], d[v + 2], d[v + 3]) === 'VBRI';
  }

  /* Trame « Xing/Info » neuve : même en-tête que la première trame de son, sans CRC, données à zéro (= silence). */
  function trameXing(premiere, nbTrames, nbOctets, vbr) {
    var h = premiere.h, d = premiere.d, p = premiere.pos;
    var lateral = h.version === 1 ? (h.mono ? 17 : 32) : (h.mono ? 9 : 17);
    var o = 4 + lateral;
    if (h.couche !== 3 || h.taille < o + 16) return null;   /* « Xing » (4) + drapeaux (4) + trames (4) + octets (4) doivent tenir dans la trame */
    var t = new Uint8Array(h.taille);
    t[0] = d[p]; t[1] = d[p + 1] | 1; t[2] = d[p + 2]; t[3] = d[p + 3];  /* bit de protection à 1 = pas de CRC */
    var tag = vbr ? 'Xing' : 'Info';
    for (var i = 0; i < 4; i++) t[o + i] = tag.charCodeAt(i);
    function u32(pos, v) { t[pos] = (v >>> 24) & 255; t[pos + 1] = (v >>> 16) & 255; t[pos + 2] = (v >>> 8) & 255; t[pos + 3] = v & 255; }
    u32(o + 4, 3);                 /* drapeaux : nombre de trames + nombre d'octets */
    u32(o + 8, nbTrames);
    u32(o + 12, nbOctets);
    return t;
  }

  function couper(donnees, dureeMax) {
    var max = dureeMax > 0 ? dureeMax : DUREE_MAX;
    var d = donnees instanceof Uint8Array ? donnees : new Uint8Array(donnees);
    var pos = sauterID3(d);
    var depart = trouverTrame(d, pos, null, 65536);
    if (!depart) throw new Error("Ce fichier n'est pas un MP3 lisible. Choisissez un fichier MP3.");
    var ref = depart.h;

    var trames = [];            /* { pos, taille } de chaque trame de son gardée */
    var gardee = 0;             /* durée gardée, en secondes */
    var totale = 0;             /* durée du fichier entier */
    var debits = {};
    var premiere = null;
    pos = depart.pos;
    var coupe = false;

    while (pos + 4 <= d.length) {
      var h = trameConfirmee(d, pos, ref);
      if (!h) {                                                     /* bruit entre deux trames, ou étiquette de fin */
        if (d[pos] === 0x54 && d[pos + 1] === 0x41 && d[pos + 2] === 0x47) break;   /* « TAG » : ID3v1 */
        var suite = trouverTrame(d, pos + 1, ref, DERIVE_MAX);
        if (!suite) break;
        pos = suite.pos; h = suite.h;
      }
      if (pos + h.taille > d.length) break;                         /* dernière trame tronquée */
      if (trames.length === 0 && !premiere && estTrameInfo(d, pos, h)) { pos += h.taille; continue; }
      totale += h.duree;
      if (gardee + h.duree <= max + 1e-6) {
        if (!premiere) premiere = { d: d, pos: pos, h: h };
        trames.push({ pos: pos, taille: h.taille });
        gardee += h.duree;
        debits[h.debit] = true;
      } else {
        coupe = true;                                               /* le reste est ignoré : on n'a plus besoin de le lire */
        break;
      }
      pos += h.taille;
    }

    if (!premiere || gardee < DUREE_MIN) throw new Error('Ce fichier MP3 est trop court ou abîmé (1 seconde au moins).');

    /* Si on a arrêté de lire, la durée d'origine est estimée à partir de ce qui reste d'octets. */
    var dureeOrigine = totale;
    if (coupe && trames.length) {
      var octetsGardes = 0; for (var k = 0; k < trames.length; k++) octetsGardes += trames[k].taille;
      dureeOrigine = Math.round((d.length - depart.pos) / (octetsGardes / gardee));
    }

    var vbr = Object.keys(debits).length > 1;
    var octetsSon = 0; for (var j = 0; j < trames.length; j++) octetsSon += trames[j].taille;
    var xing = trameXing(premiere, trames.length, octetsSon + (premiere.h.taille), vbr);
    var sortie = new Uint8Array(octetsSon + (xing ? xing.length : 0));
    var w = 0;
    if (xing) { sortie.set(xing, 0); w = xing.length; }
    for (var m = 0; m < trames.length; m++) { sortie.set(d.subarray(trames[m].pos, trames[m].pos + trames[m].taille), w); w += trames[m].taille; }
    return { octets: sortie, duree: Math.round(gardee * 10) / 10, dureeOrigine: Math.round(dureeOrigine * 10) / 10, coupe: coupe };
  }

  return { couper: couper, DUREE_MAX: DUREE_MAX };
}));
