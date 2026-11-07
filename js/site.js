/* Àtagbà — comportements de la vitrine.
   Le site reste utilisable sans ce fichier : il ajoute seulement le bouton
   clair/sombre, le message WhatsApp pré-rempli et l'envoi du devis. */

// Numéro WhatsApp de l'entreprise, format international sans « + » ni espaces.
var WHATSAPP = "2290165669494";
var EMAIL = "contact@atagba.com";

(function () {
  var root = document.documentElement;

  // ---------- thème clair / sombre ----------
  function lire() { try { return localStorage.getItem("theme"); } catch (e) { return null; } }
  function ecrire(v) { try { localStorage.setItem("theme", v); } catch (e) {} }
  function actuel() {
    var t = root.getAttribute("data-theme");
    if (t) return t;
    return window.matchMedia && matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  }
  document.querySelectorAll(".theme-btn").forEach(function (b) {
    b.hidden = false;
    b.addEventListener("click", function () {
      var suivant = actuel() === "dark" ? "light" : "dark";
      root.setAttribute("data-theme", suivant);
      ecrire(suivant);
      b.setAttribute("aria-label", suivant === "dark" ? "Passer en thème clair" : "Passer en thème sombre");
    });
  });
  if (!lire()) root.removeAttribute("data-theme");

  // ---------- menu mobile : se referme après un choix ----------
  document.querySelectorAll(".mobile-nav").forEach(function (d) {
    d.addEventListener("click", function (ev) { if (ev.target.closest("a")) d.removeAttribute("open"); });
    document.addEventListener("click", function (ev) { if (!d.contains(ev.target)) d.removeAttribute("open"); });
  });

  // ---------- panneau « Services » : se referme au clic ailleurs ou avec Échap ----------
  document.querySelectorAll(".mega").forEach(function (d) {
    document.addEventListener("click", function (ev) { if (!d.contains(ev.target) || ev.target.closest(".mega-panel a")) d.removeAttribute("open"); });
    document.addEventListener("keydown", function (ev) {
      if (ev.key === "Escape" && d.open) { d.removeAttribute("open"); d.querySelector("summary").focus(); }
    });
  });

  // ---------- liens WhatsApp ----------
  // <a data-wa="message"> : ouvre WhatsApp avec ce message déjà écrit.
  document.querySelectorAll("[data-wa]").forEach(function (a) {
    var msg = a.getAttribute("data-wa") || "Bonjour Àtagbà, ";
    a.href = "https://wa.me/" + WHATSAPP + "?text=" + encodeURIComponent(msg);
    a.target = "_blank";
    a.rel = "noopener";
  });

  // ---------- formulaire de devis ----------
  // En attendant un service d'envoi (tâche 77), la demande part par WhatsApp
  // ou par e-mail, mise en forme automatiquement.
  var form = document.getElementById("form-devis");
  if (form) {
    function resume() {
      var d = new FormData(form);
      var lignes = ["Demande de devis — Àtagbà", ""];
      [["nom", "Nom"], ["telephone", "Téléphone"], ["email", "E-mail"], ["activite", "Activité"],
       ["ville", "Ville"], ["besoin", "Besoin principal"], ["budget", "Budget"], ["delai", "Délai"],
       ["diagnostic", "Diagnostic gratuit souhaité"], ["message", "Description"]].forEach(function (c) {
        var v = d.get(c[0]);
        if (v) lignes.push(c[1] + " : " + v);
      });
      return lignes.join("\n");
    }
    form.addEventListener("submit", function (e) {
      e.preventDefault();
      if (!form.reportValidity()) return;
      var canal = (e.submitter && e.submitter.value) || "whatsapp";
      var texte = resume();
      if (canal === "email") {
        location.href = "mailto:" + EMAIL + "?subject=" + encodeURIComponent("Demande de devis") + "&body=" + encodeURIComponent(texte);
      } else {
        window.open("https://wa.me/" + WHATSAPP + "?text=" + encodeURIComponent(texte), "_blank", "noopener");
      }
      var merci = document.getElementById("form-merci");
      if (merci) { merci.classList.add("visible"); merci.focus(); }
    });
  }
})();
