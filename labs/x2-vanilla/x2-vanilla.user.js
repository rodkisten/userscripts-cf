// ==UserScript==
// @name         X2 Vanilla
// @namespace    https://migos.club/x2-vanilla
// @version      0.2.1
// @description  X2 Vanilla Playground
// @match        https://x.com/*
// @match        https://twitter.com/*
// @run-at       document-idle
// @noframes
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_xmlhttpRequest
// @connect      abs.twimg.com
// @require      https://unpkg.com/lucide@0.468.0/dist/umd/lucide.js
// @require      https://cdn.jsdelivr.net/npm/@floating-ui/core@1.6.9/dist/floating-ui.core.umd.min.js
// @require      https://cdn.jsdelivr.net/npm/@floating-ui/dom@1.6.13/dist/floating-ui.dom.umd.min.js
// ==/UserScript==

(() => {
  "use strict";

  // #region api/features.js
const ARTICLE_FIELD_TOGGLES = {
  withArticleRichContentState: true,
  withArticlePlainText: false,
  withArticleSummaryText: true,
  withArticleVoiceOver: true,
  withGrokAnalyze: false,
  withDisallowedReplyControls: false,
};

const GQL_FEATURES = {
  articles_preview_enabled: true,
  c9s_tweet_anatomy_moderator_badge_enabled: true,
  communities_web_enable_tweet_community_results_fetch: true,
  creator_subscriptions_quote_tweet_preview_enabled: false,
  creator_subscriptions_tweet_preview_api_enabled: true,
  freedom_of_speech_not_reach_fetch_enabled: true,
  graphql_is_translatable_rweb_tweet_is_translatable_enabled: true,
  longform_notetweets_consumption_enabled: true,
  longform_notetweets_inline_media_enabled: true,
  longform_notetweets_rich_text_read_enabled: true,
  responsive_web_edit_tweet_api_enabled: true,
  responsive_web_enhance_cards_enabled: false,
  responsive_web_graphql_exclude_directive_enabled: true,
  responsive_web_graphql_skip_user_profile_image_extensions_enabled: false,
  responsive_web_grok_community_note_auto_translation_is_enabled: false,
  responsive_web_graphql_timeline_navigation_enabled: true,
  responsive_web_grok_imagine_annotation_enabled: false,
  responsive_web_media_download_video_enabled: false,
  responsive_web_profile_redirect_enabled: true,
  responsive_web_twitter_article_tweet_consumption_enabled: true,
  rweb_tipjar_consumption_enabled: true,
  rweb_video_timestamps_enabled: true,
  standardized_nudges_misinfo: true,
  tweet_awards_web_tipping_enabled: false,
  tweet_with_visibility_results_prefer_gql_limited_actions_policy_enabled: true,
  tweet_with_visibility_results_prefer_gql_media_interstitial_enabled: false,
  tweetypie_unmention_optimization_enabled: true,
  verified_phone_label_enabled: false,
  view_counts_everywhere_api_enabled: true,
  responsive_web_grok_analyze_button_fetch_trends_enabled: false,
  premium_content_api_read_enabled: false,
  profile_label_improvements_pcf_label_in_post_enabled: false,
  responsive_web_grok_share_attachment_enabled: false,
  responsive_web_grok_analyze_post_followups_enabled: false,
  responsive_web_grok_image_annotation_enabled: false,
  responsive_web_grok_analysis_button_from_backend: false,
  responsive_web_jetfuel_frame: false,
  rweb_video_screen_enabled: true,
  responsive_web_grok_show_grok_translated_post: true,
};

/** Feature flags used by the original RodX user lookup. */
const USER_PROFILE_FEATURES = {
  highlights_tweets_tab_ui_enabled: true,
  hidden_profile_likes_enabled: true,
  creator_subscriptions_tweet_preview_api_enabled: true,
  hidden_profile_subscriptions_enabled: true,
  subscriptions_verification_info_verified_since_enabled: true,
  subscriptions_verification_info_is_identity_verified_enabled: false,
  responsive_web_twitter_article_notes_tab_enabled: false,
  subscriptions_feature_can_gift_premium: false,
  profile_label_improvements_pcf_label_in_post_enabled: false,
};
  // #endregion

  // #region config.js

  const VERSION = "0.2.1";
  const PREFIX = "x2-vanilla:";
  const ID = /^\d+$/;
  const HANDLE = /^[a-zA-Z0-9_]{1,15}$/;

  const OPS = {
    ListsManagementPageTimeline: "",
    ListMemberships: "",
    ListMembers: "vgA6FHTOKJQ1rJ7iiHc0xw",
    ListAddMember: "vWPi0CTMoPFsjsL6W4IynQ",
    UserByScreenName: "AMIBMjtxEEATh4z8V9GtRg",
    ListLatestTweetsTimeline: "UMc_lPEeKz_WiKSY8ZT7yw",
  };

  const $ = (selector, root = document) =>
    root.querySelector(selector);

  const $$ = (selector, root = document) =>
    Array.from(root.querySelectorAll(selector));

  // #endregion

  // #region identity.js

  function accountHandle() {
    const link = $(
      '[data-testid="AppTabBar_Profile_Link"]'
    );

    const handle = link
      ?.getAttribute("href")
      ?.split("/")
      .filter(Boolean)[0];

    if (HANDLE.test(handle || "")) return handle;

    const switcher = $(
      '[data-testid="SideNav_AccountSwitcher_Button"]'
    );

    return switcher?.textContent
      ?.match(/@([a-zA-Z0-9_]{1,15})\b/)?.[1] || "";
  }

  function openMyLists() {
    const handle = accountHandle();

    if (!handle) {
      throw new Error("Conta não identificada.");
    }

    location.assign(`/${handle}/lists`);
  }

  function profileHandle() {
    const match = location.pathname.match(
      /^\/([a-zA-Z0-9_]{1,15})\/?$/
    );

    const reserved = [
      "home", "explore", "search", "messages",
      "notifications", "settings", "i", "login",
      "premium", "compose", "signup",
    ];

    return match && !reserved.includes(
      match[1].toLowerCase()
    ) ? match[1] : "";
  }

  // #endregion

  // #region api/normalize.js

  function* walk(root) {
    const queue = [root];
    const seen = new WeakSet();

    for (
      let i = 0;
      i < queue.length && i < 30000;
      i++
    ) {
      const node = queue[i];

      if (
        !node ||
        typeof node !== "object" ||
        seen.has(node)
      ) continue;

      seen.add(node);

      if (!Array.isArray(node)) yield node;

      const children = Array.isArray(node)
        ? node
        : Object.values(node);

      queue.push(
        ...children.slice(
          0,
          Math.max(0, Math.min(250, 30000 - queue.length))
        )
      );
    }
  }

  function cursorFrom(raw) {
    for (const node of walk(raw)) {
      if (
        node.cursorType === "Bottom" &&
        typeof node.value === "string"
      ) return node.value;
    }

    for (const node of walk(raw)) {
      if (typeof node.next_cursor === "string") {
        return node.next_cursor === "0"
          ? null
          : node.next_cursor;
      }
    }

    return null;
  }

  function parseLists(raw) {
    const found = new Map();

    for (const node of walk(raw)) {
      const id = node.rest_id ?? node.id_str;

      if (
        typeof id === "string" &&
        ID.test(id) &&
        typeof node.name === "string" &&
        (
          node.__typename === "List" ||
          "member_count" in node ||
          "subscriber_count" in node
        )
      ) {
        found.set(id, {
          id,
          name: node.name,
          members: node.member_count ?? null,
          description: node.description || "",
        });
      }
    }

    return [...found.values()];
  }

  function parseUsers(raw) {
    const found = new Map();

    for (const node of walk(raw)) {
      const handle =
        node.core?.screen_name ??
        node.legacy?.screen_name;

      const id =
        node.rest_id ?? node.legacy?.id_str;

      if (
        !ID.test(String(id || "")) ||
        !HANDLE.test(handle || "")
      ) continue;

      found.set(String(id), {
        id: String(id),
        handle,
        name:
          node.core?.name ??
          node.legacy?.name ??
          handle,
        avatar:
          node.avatar?.image_url ??
          node.legacy?.profile_image_url_https ??
          "",
      });
    }

    return [...found.values()];
  }

  // #endregion


  // #region api/dom-lists.js

  function readDomLists() {
    const found = new Map();

    const anchors = $$(
      'a[href*="/lists/"]'
    );

    for (const anchor of anchors) {
      const href = anchor.getAttribute("href") || "";

      let url;

      try {
        url = new URL(href, location.origin);
      } catch {
        continue;
      }

      if (url.origin !== location.origin) continue;

      const id = url.pathname.match(
        /\/lists\/(\d+)(?:\/|$)/
      )?.[1];

      if (!id) continue;

      const row =
        anchor.closest('[data-testid="cellInnerDiv"]') ||
        anchor.closest('[data-testid="listCell"]') ||
        anchor;

      const nameNode =
        row.querySelector('[data-testid="listName"]') ||
        anchor.querySelector('span');

      const text = (
        row.innerText ||
        anchor.innerText ||
        anchor.textContent ||
        ""
      ).trim();

      const lines = text
        .split(/\n+/)
        .map(value => value.trim())
        .filter(Boolean);

      const firstLine = (
        nameNode?.textContent ||
        lines[0] ||
        anchor.getAttribute("aria-label") ||
        ""
      ).trim();

      const name = firstLine
        .replace(/\s*·\s*[\d.,]+\s*(?:members?|membros?).*$/i, "")
        .trim();

      if (!name) continue;

      const count = text.match(
        /([\d.,]+)\s*(?:members?|membros?)/i
      )?.[1];

      const members = count
        ? Number(count.replace(/[.,]/g, ""))
        : null;

      const image = row.querySelector("img");

      found.set(id, {
        id,
        name,
        members,
        description: "",
        avatar: image?.src || "",
        source: "dom",
      });
    }

    return [...found.values()];
  }

  function mergeLists(...sources) {
    const found = new Map();

    for (const source of sources) {
      for (const item of source) {
        const previous = found.get(item.id) || {};

        found.set(item.id, {
          ...previous,
          ...item,
          members: item.members ?? previous.members ?? null,
          avatar: item.avatar || previous.avatar || "",
        });
      }
    }

    return [...found.values()];
  }

  // #endregion

  // #region api/client.js


  const x = (() => {
    let bearer = "";
    let pending = null;
    let ids = {};
    let flags = {};
    let blockedUntil = 0;

    function csrf() {
      const value = document.cookie.match(
        /(?:^|;\s*)ct0=([^;]+)/
      )?.[1];

      if (!value) {
        throw new Error("Sessão do X indisponível.");
      }

      return decodeURIComponent(value);
    }

    function headers() {
      return {
        authorization: `Bearer ${bearer}`,
        "x-csrf-token": csrf(),
        "x-twitter-active-user": "yes",
        "x-twitter-auth-type": "OAuth2Session",
      };
    }

    function bundleUrls() {
      const urls = [
        ...Array.from(document.scripts, s => s.src),
        ...performance
          .getEntriesByType("resource")
          .map(entry => entry.name),
      ];

      return [...new Set(urls.filter(value => {
        try {
          const url = new URL(value);

          return (
            url.origin === "https://abs.twimg.com" &&
            /^\/responsive-web\/[\w./-]+\.js$/.test(
              url.pathname
            ) &&
            !url.search &&
            !url.hash
          );
        } catch {
          return false;
        }
      }))]
        .sort((a, b) =>
          Number(/\/main\./.test(b)) -
          Number(/\/main\./.test(a))
        )
        .slice(0, 32);
    }

    function fetchBundle(url) {
      return new Promise((resolve, reject) => {
        GM_xmlhttpRequest({
          method: "GET",
          url,
          anonymous: true,
          timeout: 8000,
          onload(response) {
            if (response.status === 200) {
              resolve(response.responseText);
            } else {
              reject(new Error(
                `Bundle HTTP ${response.status}`
              ));
            }
          },
          onerror: () => reject(
            new Error("Falha ao carregar bundle.")
          ),
          ontimeout: () => reject(
            new Error("Timeout do bundle.")
          ),
        });
      });
    }

    function inspectBundle(source) {
      bearer ||= source.match(
        /AAAA[A-Za-z0-9%_-]{70,250}/
      )?.[0] || "";

      const patterns = [
        /queryId\s*:\s*["']([\w-]{8,64})["']\s*,\s*operationName\s*:\s*["']([\w]+)["']/g,
        /operationName\s*:\s*["']([\w]+)["']\s*,\s*queryId\s*:\s*["']([\w-]{8,64})["']/g,
      ];

      patterns.forEach((pattern, index) => {
        for (const match of source.matchAll(pattern)) {
          const name = match[index === 0 ? 2 : 1];
          const id = match[index === 0 ? 1 : 2];

          if (!Object.hasOwn(OPS, name)) continue;

          ids[name] = id;

          const context = source.slice(
            match.index,
            match.index + 5000
          );

          const switches = context.match(
            /featureSwitches:\s*\[([^\]]*)\]/
          )?.[1] || "";

          flags[name] = Object.fromEntries(
            [...switches.matchAll(
              /["']([^"']+)["']/g
            )].map(item => [item[1], false])
          );
        }
      });
    }


    function discoverFromRequests() {
      for (const entry of performance.getEntriesByType("resource")) {
        try {
          const url = new URL(entry.name);

          if (url.origin !== location.origin) continue;

          const match = url.pathname.match(
            /^\/i\/api\/graphql\/([\w-]{8,64})\/(\w+)$/
          );

          if (!match) continue;

          const [, id, operation] = match;

          if (!Object.hasOwn(OPS, operation)) continue;

          ids[operation] = id;

          const features = url.searchParams.get("features");

          if (features) {
            const parsed = JSON.parse(features);

            if (parsed && typeof parsed === "object") {
              flags[operation] = Object.fromEntries(
                Object.entries(parsed).filter(
                  ([, value]) => typeof value === "boolean"
                )
              );
            }
          }
        } catch {
          // Ignore unrelated resources.
        }
      }

      return { ...ids };
    }

    async function discover(force = false) {
      discoverFromRequests();

      if (pending) return pending;

      if (
        !force &&
        bearer &&
        ids.ListsManagementPageTimeline
      ) return { ...ids };

      pending = (async () => {
        const urls = bundleUrls();

        if (!urls.length) {
          throw new Error("Bundles do X não encontrados.");
        }

        const deadline = Date.now() + 25000;

        for (
          let i = 0;
          i < urls.length && Date.now() < deadline;
          i += 4
        ) {
          const results = await Promise.allSettled(
            urls.slice(i, i + 4).map(fetchBundle)
          );

          for (const result of results) {
            if (result.status === "fulfilled") {
              inspectBundle(result.value);
            }
          }
        }

        if (!bearer) {
          throw new Error(
            "Credencial pública do cliente não encontrada."
          );
        }

        return { ...ids };
      })();

      try {
        return await pending;
      } finally {
        pending = null;
      }
    }

    async function request(path, options = {}) {
      if (Date.now() < blockedUntil) {
        throw new Error(
          "Rate limit ativo até " +
          new Date(blockedUntil).toLocaleTimeString()
        );
      }

      const url = new URL(path, location.origin);

      if (
        url.origin !== location.origin ||
        !url.pathname.startsWith("/i/api/")
      ) {
        throw new Error("Endpoint inválido.");
      }

      await discover();

      const controller = new AbortController();
      const timer = setTimeout(
        () => controller.abort(),
        15000
      );

      try {
        const response = await fetch(url, {
          ...options,
          credentials: "include",
          cache: "no-store",
          redirect: "error",
          signal: controller.signal,
          headers: {
            ...headers(),
            ...options.headers,
          },
        });

        if (response.status === 429) {
          const reset = Number(
            response.headers.get("x-rate-limit-reset")
          ) * 1000;

          const retry = Number(
            response.headers.get("retry-after")
          ) * 1000;

          blockedUntil = Math.max(
            Date.now() + 60000,
            reset || 0,
            Date.now() + (retry || 0)
          );

          throw new Error("Rate limit do X atingido.");
        }

        const raw = await response.json().catch(
          () => null
        );

        if (
          !response.ok ||
          !raw ||
          raw.errors?.length
        ) {
          throw new Error(
            raw?.errors?.[0]?.message ||
            `X HTTP ${response.status}`
          );
        }

        return raw;
      } finally {
        clearTimeout(timer);
      }
    }

    async function query(
      operation,
      variables,
      options = {}
    ) {
      if (!Object.hasOwn(OPS, operation)) {
        throw new Error("Operação desconhecida.");
      }

      await discover();

      if (!ids[operation] && !OPS[operation]) {
        await discover(true);
      }

      const id = ids[operation] || OPS[operation];

      if (!/^[\w-]{8,64}$/.test(id || "")) {
        throw new Error(
          `${operation} indisponível no bundle.`
        );
      }

      const url = new URL(
        `/i/api/graphql/${id}/${operation}`,
        location.origin
      );

      const features =
        operation === "ListsManagementPageTimeline"
          ? flags[operation] || {}
          : {
              ...flags[operation],
              ...GQL_FEATURES,
              ...options.features,
            };

      url.searchParams.set(
        "variables",
        JSON.stringify(variables)
      );

      url.searchParams.set(
        "features",
        JSON.stringify(features)
      );

      if (options.fieldToggles) {
        url.searchParams.set(
          "fieldToggles",
          JSON.stringify(options.fieldToggles)
        );
      }

      const raw = await request(url);

      if (!raw.data) {
        throw new Error("Resposta GraphQL sem data.");
      }

      return raw;
    }

    async function paginate(
      operation,
      variables,
      parse,
      maxPages = 40
    ) {
      const found = new Map();
      const seen = new Set();
      let cursor;

      for (let i = 0; i < maxPages; i++) {
        const raw = await query(operation, {
          ...variables,
          ...(cursor ? { cursor } : {}),
        });

        for (const item of parse(raw)) {
          found.set(item.id, item);
        }

        const next = cursorFrom(raw);

        if (!next) {
          return {
            items: [...found.values()],
            partial: false,
          };
        }

        if (seen.has(next)) break;

        seen.add(next);
        cursor = next;
      }

      return {
        items: [...found.values()],
        partial: true,
      };
    }

    async function user(handle) {
      handle = handle.replace(/^@/, "");

      if (!HANDLE.test(handle)) {
        throw new Error("Usuário inválido.");
      }

      const raw = await query(
        "UserByScreenName",
        {
          screen_name: handle,
          withSafetyModeUserFields: true,
        },
        { features: USER_PROFILE_FEATURES }
      );

      const profile = raw.data?.user?.result;
      const resolved = parseUsers(profile).find(
        item =>
          item.handle.toLowerCase() ===
          handle.toLowerCase()
      );

      if (!resolved) {
        throw new Error("Perfil não encontrado.");
      }

      return resolved;
    }

    async function memberships(handle) {
      const profile = await user(handle);

      return paginate(
        "ListMemberships",
        { userId: profile.id, count: 50 },
        parseLists,
        10
      );
    }

    async function write(action, listId, handle) {
      if (!ID.test(listId) || !HANDLE.test(handle)) {
        throw new Error("Lista ou usuário inválido.");
      }

      const endpoint = {
        add: "lists/members/create.json",
        remove: "lists/members/destroy.json",
      }[action];

      if (!endpoint) {
        throw new Error("Ação inválida.");
      }

      const raw = await request(
        `/i/api/1.1/${endpoint}`,
        {
          method: "POST",
          headers: {
            "content-type":
              "application/x-www-form-urlencoded",
          },
          body: new URLSearchParams({
            list_id: listId,
            screen_name: handle,
          }).toString(),
        }
      );

      if (typeof raw !== "object") {
        throw new Error("Alteração não confirmada.");
      }

      return raw;
    }

    return {
      discover,
      discoverFromRequests,
      query,
      user,
      memberships,

      lists: () => paginate(
        "ListsManagementPageTimeline",
        { count: 100 },
        parseLists
      ),

      members: listId => paginate(
        "ListMembers",
        { listId, count: 20 },
        parseUsers,
        10
      ),

      timeline: (listId, cursor) => query(
        "ListLatestTweetsTimeline",
        {
          listId,
          count: 20,
          ...(cursor ? { cursor } : {}),
        },
        {
          fieldToggles: {
            withArticleRichContentState: false,
          },
        }
      ),

      addMember: (id, handle) =>
        write("add", id, handle),

      removeMember: (id, handle) =>
        write("remove", id, handle),
    };
  })();

  // #endregion

  // #region state.js

  const state = {
    open: false,
    tab: "lists",
    lists: [],
    members: [],
    memberships: [],
    selected: null,
    profile: null,
    search: "",
    busy: false,
    loaded: false,
    message: "",
    error: false,
    account: accountHandle(),
  };

  function favoriteKey() {
    return PREFIX + state.account + ":favorites";
  }

  function favorites() {
    return GM_getValue(favoriteKey(), []);
  }

  function toggleFavorite(id) {
    const values = favorites();

    GM_setValue(
      favoriteKey(),
      values.includes(id)
        ? values.filter(value => value !== id)
        : [...values, id]
    );

    render();
  }

  // #endregion

  // #region ui/dom.js

  function el(tag, props = {}, children = []) {
    const node = document.createElement(tag);

    for (const [key, value] of Object.entries(props)) {
      if (key === "text") {
        node.textContent = value;
      } else if (key === "class") {
        node.className = value;
      } else if (key.startsWith("on")) {
        node.addEventListener(
          key.slice(2).toLowerCase(),
          value
        );
      } else if (value != null) {
        node.setAttribute(key, value);
      }
    }

    for (const child of [children].flat()) {
      if (child != null) node.append(child);
    }

    return node;
  }

  function icon(name) {
    const key = name.split("-").map(
      part => part[0].toUpperCase() + part.slice(1)
    ).join("");

    if (
      typeof lucide !== "undefined" &&
      lucide.icons?.[key] &&
      lucide.createElement
    ) {
      return lucide.createElement(lucide.icons[key]);
    }

    return el("span", { text: "·" });
  }

  function button(label, glyph, action, variant = "outline") {
    const node = el("button", {
      class: `btn-${variant}`,
      type: "button",
      title: label,
      "aria-label": label,
      onclick: action,
    }, [icon(glyph), label]);

    return node;
  }

  // #endregion

  // #region ui/styles.js

  const host = el("div", { id: "x2-vanilla" });

  document.body.append(host);

  const shadow = host.attachShadow({ mode: "open" });

  shadow.append(el("link", {
    rel: "stylesheet",
    href: "https://cdn.jsdelivr.net/npm/basecoat-css@0.3.0/dist/basecoat.cdn.min.css",
  }));

  shadow.append(el("style", {
    text: `
      :host {
        all: initial;
        position: fixed;
        inset: 0;
        z-index: 2147483000;
        pointer-events: none;
        font: 13px system-ui, sans-serif;
        color: #fafafa;
      }

      * { box-sizing: border-box; }

      button, input { font: inherit; }

      button {
        cursor: pointer;
        color: inherit;
      }

      svg {
        width: 16px;
        height: 16px;
        flex-shrink: 0;
      }

      .fab {
        position: fixed;
        bottom: 24px;
        right: 24px;
        width: 48px;
        height: 48px;
        display: grid;
        place-items: center;
        border: 1px solid #3f3f46;
        border-radius: 15px;
        background: #18181b;
        pointer-events: auto;
        box-shadow: 0 8px 30px #0006;
      }

      .panel {
        position: fixed;
        bottom: 84px;
        right: 24px;
        width: min(520px, calc(100vw - 24px));
        max-height: min(700px, 80dvh);
        display: flex;
        flex-direction: column;
        border: 1px solid #303036;
        border-radius: 16px;
        background: #101012;
        color: #fafafa;
        overflow: hidden;
        pointer-events: auto;
        box-shadow: 0 20px 70px #0008;
        color-scheme: dark;
      }

      .panel[hidden] { display: none; }

      .header, .toolbar, .tabs, .row {
        display: flex;
        align-items: center;
        gap: 8px;
      }

      .header {
        padding: 14px;
        justify-content: space-between;
        border-bottom: 1px solid #29292e;
      }

      .brand {
        font-size: 16px;
        font-weight: 650;
      }

      .tabs {
        padding: 8px;
        overflow-x: auto;
        border-bottom: 1px solid #29292e;
      }

      .toolbar {
        padding: 10px;
      }

      .btn-outline, .btn-ghost {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 6px;
        padding: 7px 9px;
        border: 1px solid #35353b;
        border-radius: 7px;
        background: transparent;
        white-space: nowrap;
        font-size: 12px;
      }

      .btn-ghost { border-color: transparent; }

      .btn-outline:hover, .btn-ghost:hover {
        background: #27272a;
      }

      button:disabled {
        opacity: .45;
        cursor: not-allowed;
      }

      .input {
        width: 100%;
        min-width: 0;
        background: #18181b;
        color: white;
        border: 1px solid #35353b;
        border-radius: 8px;
        padding: 9px 10px;
        outline: none;
      }

      .input:focus {
        border-color: #71717a;
      }

      .content {
        padding: 10px;
        overflow: auto;
        min-height: 220px;
      }

      .row {
        padding: 10px;
        border: 1px solid #29292e;
        border-radius: 9px;
        margin-bottom: 6px;
        background: #161618;
      }

      .info {
        flex: 1;
        min-width: 0;
        overflow-wrap: anywhere;
      }

      .name {
        font-weight: 600;
        margin-bottom: 4px;
      }

      .muted {
        font-size: 11px;
        color: #a1a1aa;
      }

      .avatar {
        width: 34px;
        height: 34px;
        border-radius: 50%;
        object-fit: cover;
      }

      .empty {
        text-align: center;
        padding: 32px 12px;
        color: #a1a1aa;
      }

      .status {
        border-top: 1px solid #29292e;
        padding: 10px 14px;
        color: #a1a1aa;
        font-size: 12px;
      }

      .status.error { color: #fca5a5; }

      .tooltip {
        position: fixed;
        z-index: 10;
        background: #27272a;
        color: white;
        padding: 6px 9px;
        border-radius: 6px;
        pointer-events: none;
      }

      @media (max-width: 600px) {
        .panel { right: 12px; }
        .fab { right: 16px; }
        .row { flex-wrap: wrap; }
      }
    `,
  }));

  // #endregion

  // #region ui/floating.js

  let tooltipDispose;

  function tooltip(target, text) {
    target.addEventListener("mouseenter", () => {
      tooltipDispose?.();

      if (typeof FloatingUIDOM === "undefined") {
        return;
      }

      const tip = el("div", {
        class: "tooltip",
        text,
      });

      shadow.append(tip);

      const {
        computePosition,
        autoUpdate,
        offset,
        flip,
        shift,
      } = FloatingUIDOM;

      const stop = autoUpdate(target, tip, () => {
        computePosition(target, tip, {
          strategy: "fixed",
          placement: "top",
          middleware: [
            offset(8),
            flip(),
            shift({ padding: 8 }),
          ],
        }).then(({ x, y }) => {
          tip.style.left = `${x}px`;
          tip.style.top = `${y}px`;
        }).catch(() => {});
      });

      tooltipDispose = () => {
        stop();
        tip.remove();
      };
    });

    target.addEventListener("mouseleave", () => {
      tooltipDispose?.();
      tooltipDispose = null;
    });
  }

  // #endregion

  // #region ui/panel.js

  const panel = el("section", {
    class: "panel dark",
    hidden: "",
  });

  const fab = el("button", {
    class: "fab",
    "aria-label": "X2 Vanilla",
    onclick: () => togglePanel(),
  }, icon("layers"));

  tooltip(fab, "X2 Vanilla");

  const tabs = el("div", { class: "tabs" });
  const toolbar = el("div", { class: "toolbar" });
  const content = el("div", { class: "content" });
  const status = el("div", { class: "status" });

  panel.append(
    el("header", { class: "header" }, [
      el("div", { class: "brand" }, [
        "X2 ",
        el("span", {
          class: "muted",
          text: VERSION,
        }),
      ]),
      button("Fechar", "x", () => togglePanel(false)),
    ]),
    tabs,
    toolbar,
    content,
    status
  );

  shadow.append(panel, fab);

  async function run(task, message = "Carregando...") {
    if (state.busy) return;

    state.busy = true;
    state.message = message;
    state.error = false;

    render();

    const account = state.account;

    try {
      await task();

      if (account !== accountHandle()) {
        throw new Error("A conta ativa mudou.");
      }
    } catch (error) {
      state.message = error.message || String(error);
      state.error = true;
    } finally {
      state.busy = false;
      render();
    }
  }


  function isListsPage() {
    return /^\/[^/]+\/lists\/?$/.test(location.pathname);
  }

  function syncDomLists() {
    if (!isListsPage()) return false;

    const visible = readDomLists();

    if (!visible.length) return false;

    const previous = JSON.stringify(state.lists);

    state.lists = mergeLists(state.lists, visible);
    state.loaded = true;

    const changed = previous !== JSON.stringify(state.lists);

    if (changed && !state.busy) {
      state.error = false;
      state.message = `${state.lists.length} listas · DOM`;

      if (state.open) renderRows();

      status.className = "status";
      status.textContent = state.message;
    }

    return true;
  }

  function loadLists() {
    if (state.busy) return;

    if (syncDomLists()) {
      render();
      return;
    }

    return run(async () => {
      try {
        x.discoverFromRequests();

        const result = await x.lists();

        state.lists = mergeLists(
          state.lists,
          result.items
        );

        state.loaded = true;

        state.message =
          `${state.lists.length} listas · GraphQL` +
          (result.partial ? " · parcial" : "");

      } catch (error) {
        if (syncDomLists() || state.lists.length) {
          state.message =
            `${state.lists.length} listas disponíveis · API indisponível`;

          return;
        }

        throw error;
      }
    }, "Buscando listas via GraphQL...");
  }

  function loadMembers(list) {
    state.selected = list;
    state.tab = "members";
    state.members = [];

    return run(async () => {
      const result = await x.members(list.id);

      state.members = result.items;
      state.message =
        `${result.items.length} membros` +
        (result.partial ? " · resultado parcial" : "");
    });
  }

  function lookupProfile(handle) {
    state.tab = "profile";
    state.profile = null;
    state.memberships = [];

    return run(async () => {
      state.profile = await x.user(handle);

      const result = await x.memberships(handle);

      state.memberships = result.items;
      state.message =
        `${result.items.length} memberships` +
        (result.partial ? " · resultado parcial" : "");
    });
  }

  function addMember(list) {
    const handle = prompt(
      `Adicionar usuário à lista "${list.name}"`,
      profileHandle()
    )?.trim().replace(/^@/, "");

    if (!handle) return;

    if (!confirm(
      `Adicionar @${handle} à lista "${list.name}"?`
    )) return;

    run(async () => {
      await x.addMember(list.id, handle);

      state.message = `Inclusão de @${handle} confirmada.`;

      if (state.selected?.id === list.id) {
        const result = await x.members(list.id);
        state.members = result.items;
      }
    });
  }

  function removeMember(user) {
    const list = state.selected;

    if (!list) return;

    if (!confirm(
      `Remover @${user.handle} de "${list.name}"?`
    )) return;

    run(async () => {
      await x.removeMember(list.id, user.handle);

      state.members = state.members.filter(
        item => item.id !== user.id
      );

      state.message = `@${user.handle} removido.`;
    });
  }

  function listRow(list) {
    const favorite = favorites().includes(list.id);

    return el("div", { class: "row" }, [
      /^https:\/\/pbs\.twimg\.com\//.test(list.avatar || "")
        ? el("img", {
            class: "avatar",
            src: list.avatar,
            loading: "lazy",
            alt: "",
          })
        : icon("list"),
      el("div", { class: "info" }, [
        el("div", {
          class: "name",
          text: list.name,
        }),
        el("div", {
          class: "muted",
          text: list.members == null
            ? list.id
            : `${list.members} membros`,
        }),
      ]),
      button(
        favorite ? "Salvo" : "Salvar",
        "star",
        () => toggleFavorite(list.id),
        "ghost"
      ),
      button("Membros", "users", () => loadMembers(list)),
      button("Adicionar", "user-plus", () => addMember(list)),
      button("Abrir", "arrow-up-right", () => {
        location.assign(`/i/lists/${list.id}`);
      }),
    ]);
  }

  function userRow(user, removable = false) {
    const avatar = /^https:\/\/pbs\.twimg\.com\//.test(
      user.avatar
    ) ? el("img", {
      class: "avatar",
      src: user.avatar,
      loading: "lazy",
      alt: "",
    }) : icon("user");

    return el("div", { class: "row" }, [
      avatar,
      el("div", { class: "info" }, [
        el("div", {
          class: "name",
          text: user.name,
        }),
        el("div", {
          class: "muted",
          text: `@${user.handle}`,
        }),
      ]),
      button("Perfil", "arrow-up-right", () => {
        location.assign(`/${user.handle}`);
      }),
      removable
        ? button("Remover", "user-minus", () => {
            removeMember(user);
          })
        : null,
    ]);
  }

  function renderRows() {
    content.replaceChildren();

    const search = state.search.toLowerCase();

    if (state.tab === "members") {
      content.append(el("p", {
        class: "muted",
        text: state.selected?.name || "",
      }));

      for (const user of state.members.filter(item =>
        `${item.name} ${item.handle}`
          .toLowerCase()
          .includes(search)
      )) {
        content.append(userRow(user, true));
      }
    } else if (state.tab === "profile") {
      if (state.profile) {
        content.append(userRow(state.profile));
      }

      for (const list of state.memberships) {
        content.append(listRow(list));
      }
    } else {
      const source = state.tab === "favorites"
        ? state.lists.filter(
            list => favorites().includes(list.id)
          )
        : state.lists;

      for (const list of source.filter(item =>
        item.name.toLowerCase().includes(search)
      )) {
        content.append(listRow(list));
      }
    }

    if (!content.children.length) {
      content.append(el("div", {
        class: "empty",
        text: state.busy
          ? "Carregando..."
          : "Nenhum resultado.",
      }));
    }
  }

  function render() {
    tooltipDispose?.();

    tabs.replaceChildren(
      ...[
        ["lists", "Listas", "list"],
        ["favorites", "Favoritos", "star"],
        ["members", "Membros", "users"],
        ["profile", "Perfil", "user"],
      ].map(([id, label, glyph]) =>
        button(label, glyph, () => {
          state.tab = id;
          state.search = "";
          render();
        }, state.tab === id ? "outline" : "ghost")
      )
    );

    const search = el("input", {
      class: "input",
      placeholder: state.tab === "profile"
        ? "Digite @usuário"
        : "Buscar...",
      value: state.search,
      oninput: event => {
        state.search = event.target.value;

        if (state.tab !== "profile") {
          renderRows();
        }
      },
      onkeydown: event => {
        if (
          event.key === "Enter" &&
          state.tab === "profile"
        ) {
          lookupProfile(
            state.search.trim().replace(/^@/, "")
          );
        }
      },
    });

    toolbar.replaceChildren(
      search,
      state.tab === "profile"
        ? button("Consultar", "search", () => {
            lookupProfile(
              state.search.trim().replace(/^@/, "") ||
              profileHandle()
            );
          })
        : button("Atualizar", "refresh-cw", () => {
            if (
              state.tab === "members" &&
              state.selected
            ) {
              loadMembers(state.selected);
            } else {
              loadLists();
            }
          }),
      button("Minhas listas", "external-link", () => {
        try {
          openMyLists();
        } catch (error) {
          state.message = error.message;
          state.error = true;
          render();
        }
      })
    );

    renderRows();

    status.className =
      `status${state.error ? " error" : ""}`;

    status.textContent =
      state.message ||
      `@${state.account || "desconhecido"} · X2 ${VERSION}`;

    for (const node of $$("button", content)) {
      node.disabled = state.busy;
    }

    for (const node of $$("button", toolbar)) {
      node.disabled = state.busy;
    }
  }

  function togglePanel(force) {
    state.open = force ?? !state.open;

    panel.hidden = !state.open;

    fab.replaceChildren(
      icon(state.open ? "x" : "layers")
    );

    if (state.open && !state.loaded) {
      loadLists();
    }
  }

  // #endregion

  // #region navigation.js

  let route = location.pathname;
  let scheduled = false;

  function scan() {
    scheduled = false;

    const account = accountHandle();

    if (account && account !== state.account) {
      state.account = account;
      state.loaded = false;
      state.lists = [];
      state.members = [];
      state.memberships = [];
      state.profile = null;
      state.selected = null;
      state.tab = "lists";

      if (state.open && !state.busy) {
        loadLists();
      }
    }

    x.discoverFromRequests();

    if (isListsPage()) {
      syncDomLists();
    }

    if (route !== location.pathname) {
      route = location.pathname;

      if (state.tab === "profile") {
        state.search = profileHandle();
        render();
      }
    }
  }

  const observer = new MutationObserver(() => {
    if (scheduled) return;

    scheduled = true;
    requestAnimationFrame(scan);
  });

  observer.observe(document.body, {
    childList: true,
    subtree: true,
  });

  window.addEventListener("popstate", scan);

  document.addEventListener("keydown", event => {
    if (
      event.altKey &&
      event.shiftKey &&
      event.code === "KeyX"
    ) {
      event.preventDefault();
      togglePanel();
    }

    if (event.key === "Escape" && state.open) {
      togglePanel(false);
    }
  });

  // #endregion

  // #region bootstrap.js

  render();

  console.info(`[X2 Vanilla] ${VERSION} ready`);

  // #endregion
})();
