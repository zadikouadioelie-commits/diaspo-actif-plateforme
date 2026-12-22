/* ═══════════════════════════════════════════════════════════════════════════════════════
   assets/auth-google.js — bouton « Continuer avec Google », côté navigateur

   POSE DU BOUTON. Mettre dans la page, à l'endroit voulu :

       <div data-google-auth></div>

   et charger ce fichier. Rien d'autre. S'il n'y a pas de conteneur, ou si la connexion Google
   n'est pas configurée côté serveur (GOOGLE_AUTH_CLIENT_ID absente), le script ne fait RIEN et
   n'affiche rien : la page reste utilisable avec le mot de passe, sans trou ni message d'erreur.

   DEUX ISSUES, décidées par le serveur (POST /api/auth/google) :
     • { user }                → la personne avait déjà un compte : les cookies de session sont
                                 posés, on recharge la page d'accueil. Rien à stocker ici, la
                                 session est entièrement en cookies HttpOnly.
     • { inscription_requise } → aucun compte : le serveur rend un scellé de 15 min. On le range
                                 dans sessionStorage et on part vers le formulaire court, qui
                                 réclame le socle obligatoire et les documents légaux. AUCUN
                                 compte n'existe tant que ce formulaire n'est pas validé.

   Pourquoi sessionStorage et pas l'URL : un scellé dans l'adresse se retrouve dans l'historique,
   dans les journaux du serveur et dans l'en-tête Referer envoyé aux tiers. sessionStorage meurt
   avec l'onglet et ne voyage nulle part.
   ═══════════════════════════════════════════════════════════════════════════════════════ */
(function () {
  "use strict";

  var CLE_SCELLE = "da_google_pre";
  var SCRIPT_GIS = "https://accounts.google.com/gsi/client";
  var charge = null; // promesse de chargement du script Google, une seule fois par page

  function conteneurs() {
    return Array.prototype.slice.call(document.querySelectorAll("[data-google-auth]"));
  }

  function message(el, texte) {
    var p = el.querySelector("[data-google-msg]");
    if (!p) {
      p = document.createElement("p");
      p.setAttribute("data-google-msg", "");
      p.style.cssText = "margin:8px 0 0;font-size:13px;color:#b91c1c;text-align:center";
      el.appendChild(p);
    }
    p.textContent = texte || "";
  }

  function chargerGis() {
    if (charge) return charge;
    charge = new Promise(function (resolve, reject) {
      var s = document.createElement("script");
      s.src = SCRIPT_GIS;
      s.async = true;
      s.defer = true;
      s.onload = resolve;
      /* Échec de chargement = extension de blocage, réseau coupé, ou politique de sécurité du
         contenu trop stricte (voir la directive script-src dans server/security.js). */
      s.onerror = function () { reject(new Error("Le service Google n'a pas pu être chargé.")); };
      document.head.appendChild(s);
    });
    return charge;
  }

  async function envoyerAuServeur(credential, el) {
    message(el, "");
    var boutons = el.querySelectorAll("div[role=button]");
    for (var i = 0; i < boutons.length; i++) boutons[i].style.pointerEvents = "none";

    var r, data;
    try {
      r = await fetch("/api/auth/google", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ credential: credential }),
      });
      data = await r.json();
    } catch (e) {
      for (var j = 0; j < boutons.length; j++) boutons[j].style.pointerEvents = "";
      return message(el, "Connexion impossible. Vérifiez votre réseau et réessayez.");
    }

    if (!r.ok) {
      for (var k = 0; k < boutons.length; k++) boutons[k].style.pointerEvents = "";
      return message(el, (data && data.error) || "La connexion avec Google a échoué.");
    }

    if (data.inscription_requise) {
      try {
        sessionStorage.setItem(CLE_SCELLE, JSON.stringify({
          pre_inscription: data.pre_inscription,
          email: data.email,
          prenom: data.prenom,
          nom: data.nom,
          /* Horodatage de pose : le formulaire s'en sert pour prévenir avant que le scellé
             n'expire, plutôt que de laisser découvrir l'expiration au moment de valider. */
          pose_a: Date.now(),
          expire_dans: data.expire_dans,
        }));
      } catch (e) {
        /* Navigation privée stricte : sessionStorage peut lever. On le dit plutôt que de
           rediriger vers un formulaire qui ne trouvera rien. */
        return message(el, "Votre navigateur bloque le stockage de session. Utilisez l'inscription par mot de passe.");
      }
      var cible = el.getAttribute("data-google-inscription") || "inscription.html";
      window.location.href = cible + (cible.indexOf("?") >= 0 ? "&" : "?") + "google=1";
      return;
    }

    if (data.user) {
      var apres = el.getAttribute("data-google-apres") || "accueil.html";
      window.location.href = apres;
      return;
    }

    for (var m = 0; m < boutons.length; m++) boutons[m].style.pointerEvents = "";
    message(el, "Réponse inattendue du serveur. Réessayez.");
  }

  async function demarrer() {
    var cibles = conteneurs();
    if (!cibles.length) return;

    var config;
    try {
      var r = await fetch("/api/auth/google/config", { credentials: "include" });
      config = await r.json();
    } catch (e) { return; }                 // serveur injoignable : on n'affiche simplement rien
    if (!config || !config.actif || !config.client_id) return;

    try { await chargerGis(); }
    catch (e) {
      cibles.forEach(function (el) { message(el, e.message); });
      return;
    }
    if (!window.google || !window.google.accounts || !window.google.accounts.id) return;

    /* Un seul initialize() par page : la bibliothèque Google est un singleton. Le rappel reçoit
       le jeton, quel que soit le bouton cliqué — d'où `actif`, qui retient lequel a servi, pour
       afficher un éventuel message d'erreur au bon endroit. */
    var actif = cibles[0];
    window.google.accounts.id.initialize({
      client_id: config.client_id,
      callback: function (reponse) { envoyerAuServeur(reponse && reponse.credential, actif); },
      /* Pas de connexion automatique : on ne connecte jamais quelqu'un sans un clic explicite. */
      auto_select: false,
      cancel_on_tap_outside: true,
    });

    cibles.forEach(function (el) {
      el.addEventListener("click", function () { actif = el; }, true);
      var hote = document.createElement("div");
      el.appendChild(hote);
      window.google.accounts.id.renderButton(hote, {
        type: "standard",
        theme: "outline",
        size: "large",
        shape: "pill",
        text: el.getAttribute("data-google-texte") || "continue_with",
        locale: "fr",
        logo_alignment: "left",
        width: Math.min(el.clientWidth || 320, 400) || 320,
      });
    });
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", demarrer);
  else demarrer();

  /* Exposé pour le formulaire d'inscription : il doit savoir si l'on arrive de Google, et
     récupérer le scellé à joindre à la création du compte. */
  window.DaGoogle = {
    CLE_SCELLE: CLE_SCELLE,
    lireScelle: function () {
      try { return JSON.parse(sessionStorage.getItem(CLE_SCELLE) || "null"); }
      catch (e) { return null; }
    },
    oublierScelle: function () {
      try { sessionStorage.removeItem(CLE_SCELLE); } catch (e) {}
    },
  };
})();
