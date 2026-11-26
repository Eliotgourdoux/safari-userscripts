// ==UserScript==
// @name         YouTube Speed
// @description  Vitesse de lecture qui survit à la navigation YouTube (plus besoin de recharger)
// @match        *://*.youtube.com/*
// @run-at       document-start
// @inject-into  content
// @grant        none
// @version      1.0
// ==/UserScript==

(function () {
  "use strict";

  // ---- Réglages ----
  const STEP = 0.25;   // pas des raccourcis
  const MIN = 0.25;
  const MAX = 4;
  const FAVORI = 2;    // vitesse du raccourci "A"
  // Raccourcis : D = plus vite, S = moins vite, R = 1×, A = bascule 1× / favori
  // ------------------

  const K = "ytspeed:rate";
  let voulue = parseFloat(localStorage.getItem(K)) || 1;
  // Fenêtre pendant laquelle on impose la vitesse : YouTube remet 1× lui-même,
  // parfois plusieurs fois, dans les secondes qui suivent le chargement.
  let jusqua = 0;

  const videos = () => Array.from(document.querySelectorAll("video"));

  function appliquer() {
    for (const v of videos()) {
      if (v.playbackRate !== voulue) v.playbackRate = voulue;
    }
  }

  function definir(r, montrer = true) {
    voulue = Math.min(MAX, Math.max(MIN, Math.round(r * 100) / 100));
    localStorage.setItem(K, voulue);
    jusqua = Date.now() + 1500;
    appliquer();
    if (montrer) toast(voulue.toFixed(2).replace(/\.?0+$/, "") + "×");
  }

  // ---- Réapplication ----
  // C'est le cœur du problème : en changeant de vidéo, YouTube ne recharge pas la
  // page et ne remplace pas la balise <video>, il réutilise la même. Une extension
  // qui n'agit qu'à l'insertion d'un nouveau <video> ne se réveille donc jamais —
  // d'où l'obligation de recharger à la main. Ici on écoute la navigation elle-même.
  function relancer() {
    jusqua = Date.now() + 5000;
    appliquer();
  }

  document.addEventListener("yt-navigate-finish", relancer, true);
  document.addEventListener("yt-player-updated", relancer, true);
  window.addEventListener("popstate", relancer, true);
  // Ces événements-là partent de la balise vidéo : capture obligatoire, ils ne
  // remontent pas jusqu'au document.
  for (const ev of ["loadstart", "loadedmetadata", "playing", "durationchange"]) {
    document.addEventListener(ev, relancer, true);
  }

  // YouTube peut remettre 1× après coup. Tant qu'on est dans la fenêtre
  // d'imposition on corrige ; en dehors, un changement vient de toi (menu natif
  // de YouTube) et devient la nouvelle vitesse de référence.
  document.addEventListener(
    "ratechange",
    (e) => {
      const v = e.target;
      if (!(v instanceof HTMLMediaElement)) return;
      if (Date.now() < jusqua) {
        if (v.playbackRate !== voulue) v.playbackRate = voulue;
      } else if (v.playbackRate !== voulue) {
        voulue = v.playbackRate;
        localStorage.setItem(K, voulue);
      }
    },
    true
  );

  // Filet de sécurité : une vidéo qui apparaît sans qu'aucun des événements
  // ci-dessus ne passe (Shorts, lecteur intégré) est rattrapée ici.
  setInterval(() => {
    if (Date.now() < jusqua || videos().some((v) => v.playbackRate !== voulue)) appliquer();
  }, 1000);

  // ---- Raccourcis ----
  function saisieEnCours(el) {
    if (!el) return false;
    if (el.isContentEditable) return true;
    const t = (el.tagName || "").toLowerCase();
    return t === "input" || t === "textarea" || t === "select";
  }

  document.addEventListener(
    "keydown",
    (e) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (saisieEnCours(e.target) || saisieEnCours(document.activeElement)) return;
      if (!videos().length) return;
      const k = e.key.toLowerCase();
      if (k === "d") definir(voulue + STEP);
      else if (k === "s") definir(voulue - STEP);
      else if (k === "r") definir(1);
      else if (k === "a") definir(voulue === 1 ? FAVORI : 1);
      else return;
      e.preventDefault();
      e.stopPropagation();
    },
    true
  );

  // ---- Petit affichage ----
  let bulle, effacer;
  function toast(txt) {
    if (!document.body) return;
    if (!bulle) {
      bulle = document.createElement("div");
      bulle.style.cssText =
        "position:fixed;z-index:99999;left:50%;top:14%;transform:translateX(-50%);" +
        "background:rgba(0,0,0,.82);color:#fff;font:600 28px/1 system-ui,sans-serif;" +
        "padding:14px 22px;border-radius:12px;pointer-events:none;transition:opacity .25s";
      document.body.appendChild(bulle);
    }
    bulle.textContent = txt;
    bulle.style.opacity = "1";
    clearTimeout(effacer);
    effacer = setTimeout(() => (bulle.style.opacity = "0"), 900);
  }

  relancer();
  console.log("[YT Speed] chargé — vitesse mémorisée :", voulue + "×");
})();
