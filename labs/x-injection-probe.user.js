// ==UserScript==
// @name         X Injection Probe
// @namespace    https://migos.club
// @version      1.0.0
// @match        https://x.com/*
// @run-at       document-start
// @grant        none
// @sandbox      raw
// @noframes
// ==/UserScript==
(() => {
  "use strict";
  const ms = Math.round(performance.now());
  const state = document.readyState;
  const prior = performance.getEntriesByType("resource");
  const graphql = prior.filter(entry => entry.name.includes("/i/api/graphql/")).length;
  const show = () => {
    if (!document.body || document.getElementById("x-injection-probe")) return;
    const badge = document.createElement("div");
    badge.id = "x-injection-probe";
    badge.style.cssText = "position:fixed;top:90px;left:8px;right:8px;z-index:2147483647;background:#172033;color:white;padding:10px;border-radius:8px;font:12px monospace;pointer-events:none";
    badge.textContent = "X Probe | " + ms + "ms | " + state + " | prior resources: " + prior.length + " | GraphQL: " + graphql;
    document.body.appendChild(badge);
  };
  if (document.body) show();
  else document.addEventListener("DOMContentLoaded", show, { once: true });
})();
