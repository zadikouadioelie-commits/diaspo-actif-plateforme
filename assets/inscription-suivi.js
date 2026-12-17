/* Suivi des abandons de création de compte (2026-12-14, demande explicite de l'administrateur :
   « combien d'abandons, et à combien de pourcent du formulaire, par type de compte »).

   Ce que ce script envoie, et rien d'autre : un identifiant de tentative tiré au hasard (propre à cet
   onglet, jamais relié à une personne), le type de compte choisi, et le POURCENTAGE de champs
   obligatoires déjà remplis. Jamais le contenu d'un champ, jamais d'e-mail ni de nom ni d'IP.
   Le serveur ne garde que le plus haut pourcentage atteint par tentative.

   Champs obligatoires = champs dont le libellé porte l'astérisque bleue « * » du formulaire
   (même convention que le formulaire lui-même). Une tentative est « terminée » quand l'écran
   de succès s'affiche ; sinon, après 30 minutes sans activité, elle compte comme abandonnée. */
(function () {
  "use strict";
  var URL_API = "/api/analytics/inscription";
  var sid = null;
  try { sid = sessionStorage.getItem("insc_sid"); } catch (e) {}
  if (!sid) {
    sid = (window.crypto && crypto.randomUUID) ? crypto.randomUUID()
      : String(Date.now()) + Math.random().toString(36).slice(2, 12);
    try { sessionStorage.setItem("insc_sid", sid); } catch (e) {}
  }
  var dernier = null;      // dernier état envoyé (évite les envois identiques)
  var minuteur = null;
  var termine = false;

  function paneActif() { return document.querySelector(".insc-pane.active"); }

  function roleActif() {
    var p = paneActif();
    var m = p && /^pane-(utilisateur|initiative|collectivite)$/.exec(p.id || "");
    return m ? m[1] : null;
  }

  /* Pourcentage de champs obligatoires remplis dans le formulaire affiché. */
  function pourcentage() {
    var p = paneActif();
    if (!p || !roleActif()) return 0;
    var total = 0, remplis = 0;
    p.querySelectorAll("label").forEach(function (lab) {
      var etoile = Array.prototype.some.call(lab.querySelectorAll("span"), function (s) { return s.textContent.trim() === "*"; });
      if (!etoile) return;
      var champ = lab.control || (lab.parentElement && lab.parentElement.querySelector("input,select,textarea"));
      if (!champ || champ.type === "hidden" || champ.type === "checkbox" || champ.type === "radio") return;
      if (champ.offsetParent === null) return;           // champ masqué : ne compte pas
      total++;
      if (String(champ.value || "").trim() !== "") remplis++;
    });
    return total ? Math.round(100 * remplis / total) : 0;
  }

  function envoyer(etat, immediat) {
    var cle = etat.role + "|" + etat.pct + "|" + (etat.termine ? 1 : 0);
    if (cle === dernier) return;
    dernier = cle;
    try {
      fetch(URL_API, {
        method: "POST", headers: { "Content-Type": "application/json" }, credentials: "same-origin",
        keepalive: !!immediat,
        body: JSON.stringify({ sid: sid, role: etat.role, pct: etat.pct, termine: etat.termine ? 1 : 0 })
      }).catch(function () {});
    } catch (e) {}
  }

  function planifier(immediat) {
    if (termine) return;
    clearTimeout(minuteur);
    var f = function () { envoyer({ role: roleActif(), pct: pourcentage(), termine: false }, immediat); };
    if (immediat) f(); else minuteur = setTimeout(f, 1500);
  }

  document.addEventListener("input", function () { planifier(false); }, true);
  document.addEventListener("change", function () { planifier(false); }, true);
  document.addEventListener("click", function (e) {
    if (e.target.closest && e.target.closest(".type-card, [id^='back-']")) setTimeout(function () { planifier(false); }, 80);
  }, true);
  document.addEventListener("visibilitychange", function () { if (document.visibilityState === "hidden") planifier(true); });
  window.addEventListener("pagehide", function () { planifier(true); });

  /* Fin de parcours : l'écran de succès devient actif. */
  var succes = document.getElementById("pane-success");
  if (succes && window.MutationObserver) {
    new MutationObserver(function () {
      if (termine || !succes.classList.contains("active")) return;
      termine = true;
      clearTimeout(minuteur);
      envoyer({ role: dernier ? (dernier.split("|")[0] === "null" ? null : dernier.split("|")[0]) : null, pct: 100, termine: true }, true);
      try { sessionStorage.removeItem("insc_sid"); } catch (e) {}
    }).observe(succes, { attributes: true, attributeFilter: ["class"] });
  }

  /* Arrivée sur la page = tentative commencée (type pas encore choisi). */
  planifier(false);
})();
