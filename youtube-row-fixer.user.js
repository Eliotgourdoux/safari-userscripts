// ==UserScript==
// @name         YouTube Row Fixer
// @description  Contrôle le nombre de vidéos / posts / Shorts par ligne sur YouTube
// @match        *://*.youtube.com/*
// @run-at       document-start
// @inject-into  page
// @grant        none
// @version      5.0
// ==/UserScript==

(function () {
  "use strict";

  // ---- Réglages : change juste ces chiffres ----
  const CFG = {
    videos: 4,   // vidéos par ligne
    posts: 4,    // posts communauté par ligne
    shelf: 8,    // Shorts / étagères par ligne
    channel: 4,  // vidéos par ligne sur une page de chaîne
  };
  // ----------------------------------------------

  console.log("[RowFixer] v5.0 chargé —", CFG.videos, "vidéos/ligne");

  // ============ 1. Couche CSS (marche sans API interne) ============
  const css = `
    ytd-rich-grid-renderer {
      --ytd-rich-grid-items-per-row: ${CFG.videos} !important;
      --ytd-rich-grid-mini-game-cards-per-row: ${CFG.videos} !important;
      --ytd-rich-grid-posts-per-row: ${CFG.posts} !important;
      --ytd-rich-grid-slim-items-per-row: ${CFG.shelf} !important;
      --ytd-rich-grid-game-cards-per-row: ${CFG.shelf} !important;
    }
    /* aplatit les lignes pré-calculées par YouTube */
    ytd-rich-grid-row,
    ytd-rich-grid-row > #contents {
      display: contents !important;
    }
    ytd-rich-item-renderer {
      width: calc(100% / ${CFG.videos} - var(--ytd-rich-grid-item-margin, 16px) - 0.01px) !important;
      max-width: none !important;
    }
    ytd-rich-item-renderer[is-post] {
      width: calc(100% / ${CFG.posts} - var(--ytd-rich-grid-item-margin, 16px) - 0.01px) !important;
    }
    ytd-rich-item-renderer[is-slim-media],
    ytm-shorts-lockup-view-model {
      width: calc(100% / ${CFG.shelf} - var(--ytd-rich-grid-item-margin, 16px) - 0.01px) !important;
    }

    /* ---- Pleine largeur ---- */
    ytd-rich-grid-renderer {
      --ytd-rich-grid-content-max-width: 100% !important;
      --ytd-rich-grid-gutter-margin: 16px !important;
    }
    #contents.ytd-rich-grid-renderer,
    ytd-rich-grid-renderer > #contents {
      max-width: 100% !important;
      width: 100% !important;
    }
    ytd-two-column-browse-results-renderer,
    ytd-two-column-browse-results-renderer #primary,
    ytd-two-column-browse-results-renderer.grid-6-columns,
    ytd-browse[page-subtype="home"] #primary,
    ytd-browse[page-subtype="subscriptions"] #primary,
    ytd-browse[page-subtype="channels"] #primary {
      max-width: 100% !important;
      width: 100% !important;
    }
    ytd-rich-section-renderer,
    ytd-rich-section-renderer > #content {
      max-width: 100% !important;
    }

    /* ---- Shorts masqués ---- */
    ytd-rich-shelf-renderer[is-shorts],
    ytd-reel-shelf-renderer,
    grid-shelf-view-model,
    ytd-rich-section-renderer:has(ytd-rich-shelf-renderer[is-shorts]),
    ytd-rich-section-renderer:has(ytm-shorts-lockup-view-model),
    ytd-rich-item-renderer:has(ytm-shorts-lockup-view-model),
    ytd-video-renderer:has(a[href^="/shorts/"]),
    ytd-guide-entry-renderer:has(a[title="Shorts"]),
    ytd-mini-guide-entry-renderer[aria-label="Shorts"],
    ytd-guide-entry-renderer:has(a[href="/shorts"]) {
      display: none !important;
    }


    /* ---- Jeux / Playables masqués ---- */
    mini-game-card-view-model,
    game-card-view-model,
    ytd-game-card-renderer,
    ytd-rich-section-renderer:has(mini-game-card-view-model),
    ytd-rich-section-renderer:has(game-card-view-model),
    ytd-rich-item-renderer:has(mini-game-card-view-model),
    ytd-rich-item-renderer:has(game-card-view-model),
    ytd-guide-entry-renderer:has(a[href^="/playables"]),
    ytd-mini-guide-entry-renderer:has(a[href^="/playables"]),
    ytd-guide-entry-renderer:has(a[title="Playables"]),
    ytd-guide-entry-renderer:has(a[title="Jeux"]) {
      display: none !important;
    }


    /* ---- Encarts promo / nudges ---- */
    ytd-feed-nudge-renderer,
    ytd-statement-banner-renderer,
    ytd-brand-video-shelf-renderer,
    ytd-brand-video-singleton-renderer,
    ytd-inline-survey-renderer,
    ytd-rich-section-renderer:has(ytd-feed-nudge-renderer),
    ytd-rich-section-renderer:has(ytd-statement-banner-renderer),
    ytd-rich-section-renderer:has(ytd-inline-survey-renderer) {
      display: none !important;
    }

    /* titres complets */
    #video-title.ytd-rich-grid-media {
      max-height: none !important;
      -webkit-line-clamp: unset !important;
    }
  `;
  const injectCss = () => {
    if (document.getElementById("row-fixer-css")) return;
    const s = document.createElement("style");
    s.id = "row-fixer-css";
    s.textContent = css;
    (document.head || document.documentElement).appendChild(s);
  };
  injectCss();
  new MutationObserver(injectCss).observe(document.documentElement, {
    childList: true,
    subtree: false,
  });

  // ============ 2. Couche JS (patch Polymer, si dispo) ============
  const insp = (o) => (o ? o.polymerController || o.inst || o : o);

  const applyVars = (ctrl) => {
    const host = (ctrl && ctrl.hostElement) || ctrl;
    if (!host || !host.style) return;
    const isChan = !!(ctrl && ctrl.isChannelPage);
    host.style.setProperty("--ytd-rich-grid-items-per-row", isChan ? CFG.channel : CFG.videos);
    host.style.setProperty("--ytd-rich-grid-mini-game-cards-per-row", CFG.videos);
    host.style.setProperty("--ytd-rich-grid-posts-per-row", CFG.posts);
    host.style.setProperty("--ytd-rich-grid-slim-items-per-row", CFG.shelf);
    host.style.setProperty("--ytd-rich-grid-game-cards-per-row", CFG.shelf);
  };

  const patchProto = (proto) => {
    if (!proto || proto.__rowFixerPatched) return;
    proto.__rowFixerPatched = true;

    const found = [];
    if (typeof proto.calcElementsPerRow === "function") {
      found.push("calcElementsPerRow");
      proto.calcElementsPerRow = function (a) {
        if (a === 194) return CFG.shelf;
        if (a === 310) return CFG.videos;
        return this.isChannelPage ? CFG.channel : CFG.videos;
      };
    }
    if (typeof proto.calcMaxSlimElementsPerRow === "function") {
      found.push("calcMaxSlimElementsPerRow");
      proto.calcMaxSlimElementsPerRow = function () {
        return CFG.shelf;
      };
    }
    if (typeof proto.refreshGridLayout === "function") {
      found.push("refreshGridLayout");
      const orig = proto.refreshGridLayout;
      proto.refreshGridLayout = function () {
        const vals = {
          elementsPerRow: this.isChannelPage ? CFG.channel : CFG.videos,
          postsPerRow: CFG.posts,
          slimItemsPerRow: CFG.shelf,
          gameCardsPerRow: CFG.shelf,
        };
        for (const prop in vals) {
          try {
            Object.defineProperty(this, prop, {
              configurable: true,
              get: () => vals[prop],
              set: () => {},
            });
          } catch (e) {}
        }
        let r;
        try { r = orig.apply(this, arguments); } catch (e) {}
        applyVars(this);
        return r;
      };
    }
    console.log("[RowFixer] méthodes patchées :", found.length ? found.join(", ") : "AUCUNE (API YouTube changée)");
  };

  const boot = async () => {
    try {
      await customElements.whenDefined("ytd-rich-grid-renderer");
      const proto = insp(document.createElement("ytd-rich-grid-renderer")).constructor.prototype;
      patchProto(proto);
    } catch (e) {
      console.log("[RowFixer] patch Polymer impossible :", e.message);
    }

    const refreshAll = () => {
      document.querySelectorAll("ytd-rich-grid-renderer").forEach((el) => {
        const c = insp(el);
        try { c && c.refreshGridLayout && c.refreshGridLayout(); } catch (e) {}
        applyVars(c);
      });
    };
    refreshAll();
    document.addEventListener("yt-navigate-finish", () => setTimeout(refreshAll, 150));
    window.addEventListener("resize", refreshAll);
  };


  // ============ 3. Étagères promo filtrées par intitulé ============
  // Ajoute ici un bout de texte (sans accent, en minuscules) pour virer une étagère.
  const SHELF_BLOCKLIST = [
    "profitez encore plus des souscriptions",
    "profitez encore plus des abonnements",
    "get more out of",
    "essayez youtube premium",
    "try youtube premium",
    "playables",
    "shorts",
  ];

  const norm = (t) =>
    (t || "")
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      .trim();

  const SHELF_TAGS =
    "ytd-rich-section-renderer, ytd-rich-shelf-renderer, ytd-shelf-renderer, ytd-reel-shelf-renderer";

  const hideBlockedShelves = () => {
    document.querySelectorAll(SHELF_TAGS).forEach((el) => {
      if (el.dataset.rowFixerChecked === "1") return;
      const titleEl = el.querySelector(
        "#title, #title-text, .ytd-shelf-renderer #title, yt-formatted-string#title"
      );
      const title = norm(titleEl && titleEl.textContent);
      if (!title) return;
      el.dataset.rowFixerChecked = "1";
      if (SHELF_BLOCKLIST.some((b) => title.includes(b))) {
        el.style.setProperty("display", "none", "important");
      }
    });
  };

  const shelfObserver = new MutationObserver(() => hideBlockedShelves());
  const startShelfObserver = () => {
    hideBlockedShelves();
    shelfObserver.observe(document.body || document.documentElement, {
      childList: true,
      subtree: true,
    });
  };
  if (document.body) startShelfObserver();
  else document.addEventListener("DOMContentLoaded", startShelfObserver);

  boot();
})();
