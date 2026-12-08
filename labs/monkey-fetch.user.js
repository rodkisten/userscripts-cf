// ==UserScript==
// @name         Network Inspector Pro (v7.0 - Full cURL & Fetch + Cookies/CSRF)
// @namespace    http://tampermonkey.net/
// @version      7.2
// @description  Intercepta fetch, XHR, Web Workers, sendBeacon e WebSocket com exportação completa de cURL e fetch() incluindo cookies e headers
// @match        *://*/*
// @run-at       document-start
// @grant        none
// @inject-into  page
// @sandbox      raw
// ==/UserScript==

(function () {
  'use strict';

  if (window.__netInspectorInitialized) return;
  window.__netInspectorInitialized = true;

  const MAX_LOGS = 400;
  const logs = [];
  let selectedLogId = null;
  let isPanelOpen = false;
  let isPaused = false;
  let filterText = 'graphql';
  let filterType = 'ALL';
  let hookStatus = 'Inicializando...';

  let shadowRoot = null;
  let badgeEl = null;
  let panelEl = null;
  let listContainer = null;
  let detailContainer = null;
  const injectionMs = Math.round(performance.now());
  const injectionState = document.readyState;
  const genId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

  // ============================================================================
  // 1. UTILITÁRIOS DE COOKIES, HEADERS E GERADORES DE cURL / FETCH
  // ============================================================================
  function getCookieValue(name) {
    try {
      const match = document.cookie.match(new RegExp('(?:^|;\\s*)' + name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '=([^;]*)'));
      return match ? decodeURIComponent(match[1]) : null;
    } catch {
      return null;
    }
  }

  /**
   * Monta o conjunto completo de headers combinando:
   * - Headers capturados na requisição original
   * - Headers de contexto do navegador (User-Agent, Referer, Origin, Accept, Content-Type)
   * - Tokens CSRF / Auth derivados de cookies quando ausentes (ex: ct0 -> x-csrf-token)
   */
  function buildCompleteHeaders(item) {
    const merged = {};
    const lowerMap = new Set();

    const setIfMissing = (key, val) => {
      if (!val) return;
      const lk = key.toLowerCase();
      if (!lowerMap.has(lk)) {
        merged[key] = String(val);
        lowerMap.add(lk);
      }
    };

    // 1. Copia headers capturados originalmente
    Object.entries(item.reqHeaders || {}).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== '') {
        merged[k] = String(v);
        lowerMap.add(k.toLowerCase());
      }
    });

    // 2. Injeta headers essenciais caso a requisição tenha vindo de PERF ou sem headers explícitos
    setIfMissing('accept', '*/*');
    setIfMissing('accept-language', navigator.language || 'pt-BR,pt;q=0.9,en-US;q=0.8,en;q=0.7');
    setIfMissing('referer', location.href);

    try {
      const targetOrigin = new URL(item.url, location.origin).origin;
      if (targetOrigin !== location.origin || !['GET', 'HEAD'].includes(item.method)) {
        setIfMissing('origin', location.origin);
      }
    } catch {}

    // Content-Type automático se houver body JSON
    if (item.reqBody && !item.reqBody.startsWith('[') && !['GET', 'HEAD'].includes(item.method)) {
      const trimmed = item.reqBody.trim();
      if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
        setIfMissing('content-type', 'application/json');
      }
    }

    // Suporte automático para CSRF tokens comuns em cookies (ex: X/Twitter ct0, XSRF-TOKEN, csrftoken)
    const ct0 = getCookieValue('ct0');
    if (ct0) {
      setIfMissing('x-csrf-token', ct0);
      setIfMissing('x-twitter-active-user', 'yes');
      setIfMissing('x-twitter-auth-type', 'OAuth2Session');
      setIfMissing('x-twitter-client-language', document.documentElement.lang || 'en');
    }

    const xsrf = getCookieValue('XSRF-TOKEN') || getCookieValue('csrftoken') || getCookieValue('csrf_token');
    if (xsrf) {
      setIfMissing('x-xsrf-token', xsrf);
    }

    return merged;
  }

  function escapeShellSingleQuote(str) {
    return String(str).replace(/'/g, "'\\''");
  }

  function buildCurl(item) {
    const method = ['GET', 'HEAD'].includes(item.method) ? 'GET' : item.method;
    const headers = buildCompleteHeaders(item);
    const cookieStr = document.cookie || '';

    const parts = [`curl -X ${method} '${escapeShellSingleQuote(item.url)}'`];

    // User-Agent explícito para cURL fora do navegador
    if (!Object.keys(headers).some((k) => k.toLowerCase() === 'user-agent')) {
      parts.push(`  -H 'user-agent: ${escapeShellSingleQuote(navigator.userAgent)}'`);
    }

    Object.entries(headers).forEach(([k, v]) => {
      if (k.toLowerCase() === 'cookie') return; // Tratado via -b / -H cookie abaixo
      parts.push(`  -H '${escapeShellSingleQuote(k)}: ${escapeShellSingleQuote(v)}'`);
    });

    // Inclui todos os cookies da sessão atual (necessário para auth no cURL)
    const existingCookieHeader = Object.entries(headers).find(([k]) => k.toLowerCase() === 'cookie')?.[1];
    const finalCookies = existingCookieHeader || cookieStr;
    if (finalCookies) {
      parts.push(`  -H 'cookie: ${escapeShellSingleQuote(finalCookies)}'`);
    }

    // Body (apenas para métodos com payload, nunca para query params decodificados de GET)
    if (!['GET', 'HEAD'].includes(method) && item.reqBody && !item.reqBody.startsWith('[')) {
      parts.push(`  --data-raw '${escapeShellSingleQuote(item.reqBody)}'`);
    }

    return parts.join(' \\\n');
  }

  function buildFetch(item) {
    const method = ['GET', 'HEAD'].includes(item.method) ? 'GET' : item.method;
    const headers = buildCompleteHeaders(item);
    const cookieStr = document.cookie || '';

    // No fetch() rodando fora do navegador (Node.js/Undici), o header 'cookie' é necessário;
    // no console do navegador, 'credentials: "include"' envia os cookies automaticamente e o navegador ignora o header 'cookie' proibido.
    const existingCookieHeader = Object.entries(headers).find(([k]) => k.toLowerCase() === 'cookie')?.[1];
    const finalCookies = existingCookieHeader || cookieStr;
    if (finalCookies && !Object.keys(headers).some((k) => k.toLowerCase() === 'cookie')) {
      headers['cookie'] = finalCookies;
    }

    const fetchOptions = {
      method,
      headers,
      referrer: location.href,
      mode: 'cors',
      credentials: 'include',
    };

    if (!['GET', 'HEAD'].includes(method) && item.reqBody && !item.reqBody.startsWith('[')) {
      fetchOptions.body = item.reqBody;
    }

    return `fetch(${JSON.stringify(item.url)}, ${JSON.stringify(fetchOptions, null, 2)});`;
  }

  // ============================================================================
  // 2. PARSERS GRAPHQL (OPERATION NAME + QUERY PARAMS)
  // ============================================================================
  function extractGraphQLOperationName(rawUrl, reqBody) {
    try {
      const u = new URL(rawUrl, location.origin);
      const match = u.pathname.match(/\/graphql\/[^/]+\/([^/?#]+)/i);
      if (match && match[1]) {
        return decodeURIComponent(match[1]);
      }
      const queryOp = u.searchParams.get('operationName');
      if (queryOp) return queryOp;
    } catch {}

    if (typeof reqBody === 'string' && reqBody.trim().startsWith('{')) {
      try {
        const parsed = JSON.parse(reqBody);
        if (parsed && typeof parsed.operationName === 'string') {
          return parsed.operationName;
        }
      } catch {}
    } else if (typeof reqBody === 'string' && reqBody.trim().startsWith('[')) {
      try {
        const arr = JSON.parse(reqBody);
        if (Array.isArray(arr) && arr[0]?.operationName) {
          return `${arr[0].operationName} (+${arr.length - 1})`;
        }
      } catch {}
    }

    return null;
  }

  function extractGraphQLParamsFromUrl(rawUrl) {
    try {
      const u = new URL(rawUrl, location.origin);
      const parsed = {};
      let found = false;

      u.searchParams.forEach((value, key) => {
        found = true;
        try {
          parsed[key] = JSON.parse(value);
        } catch {
          parsed[key] = value;
        }
      });

      return found ? JSON.stringify(parsed, null, 2) : null;
    } catch {
      return null;
    }
  }

  // ============================================================================
  // 3. SERIALIZADOR UNIVERSAL DE BODY
  // ============================================================================
  async function serializeBody(body) {
    if (body === null || body === undefined) return null;
    try {
      if (typeof body === 'string') return body;
      if (body instanceof URLSearchParams) return body.toString();
      if (body instanceof FormData) {
        const obj = {};
        body.forEach((v, k) => {
          obj[k] = v instanceof File ? `[File: ${v.name} (${v.size}B)]` : v;
        });
        return JSON.stringify(obj, null, 2);
      }
      if (body instanceof Blob) {
        if (body.size > 1024 * 512) return `[Blob: ${body.type}, ${body.size} bytes]`;
        return await body.text();
      }
      if (body instanceof ArrayBuffer || ArrayBuffer.isView(body)) {
        const bytes = body.byteLength || 0;
        if (bytes > 1024 * 512) return `[Binary: ${bytes} bytes]`;
        return new TextDecoder('utf-8', { fatal: false }).decode(body);
      }
      if (typeof body === 'object') {
        return JSON.stringify(body, null, 2);
      }
      return String(body);
    } catch (err) {
      return `[Não serializável: ${err?.message || 'erro'}]`;
    }
  }

  function addLog(entry) {
    if (isPaused) return;

    if (!entry.reqBody || entry.reqBody.startsWith('[Não capturado')) {
      const decodedQuery = extractGraphQLParamsFromUrl(entry.url);
      if (decodedQuery) {
        entry.reqBody = decodedQuery;
      }
    }

    entry.gqlOp = extractGraphQLOperationName(entry.url, entry.reqBody);

    logs.unshift(entry);
    if (logs.length > MAX_LOGS) logs.pop();
    updateBadge();
    if (isPanelOpen) renderList();
  }

  function updateLog(id, patch) {
    const item = logs.find((l) => l.id === id);
    if (!item) return;
    Object.assign(item, patch);
    if (!item.gqlOp) {
      item.gqlOp = extractGraphQLOperationName(item.url, item.reqBody);
    }
    if (isPanelOpen) {
      renderList();
      if (selectedLogId === item.id) renderDetail(item);
    }
  }

  // ============================================================================
  // 4. HOOK DE WEB WORKERS (CAPTURA HEADERS + FETCH/XHR DE DENTRO DE WORKERS)
  // ============================================================================
  function installWorkerHook(win) {
    if (typeof win.Worker !== 'function' || win.Worker.__niPatched) return;
    const OrigWorker = win.Worker;

    const workerBootstrap = `
      (function() {
        const send = (msg) => {
          try { self.postMessage({ __niWorkerEvent: true, payload: msg }); } catch (e) {}
        };
        const gid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

        if (typeof self.fetch === 'function') {
          const origF = self.fetch;
          self.fetch = async function(...args) {
            const id = gid();
            const start = performance.now();
            const [res, cfg] = args;
            const isReq = typeof Request !== 'undefined' && res instanceof Request;
            const url = isReq ? res.url : String(res);
            const method = ((cfg && cfg.method) || (isReq && res.method) || 'GET').toUpperCase();

            const reqHeaders = {};
            try {
              const rawH = (cfg && cfg.headers) || (isReq && res.headers);
              if (rawH) {
                if (rawH instanceof Headers) rawH.forEach((v, k) => { reqHeaders[k] = v; });
                else if (Array.isArray(rawH)) rawH.forEach(([k, v]) => { reqHeaders[k] = v; });
                else Object.assign(reqHeaders, rawH);
              }
            } catch (e) {}

            let reqBody = null;
            if (cfg && cfg.body) reqBody = typeof cfg.body === 'string' ? cfg.body : '[Body binário/objeto]';
            else if (isReq && res.body) { try { reqBody = await res.clone().text(); } catch (e) {} }

            send({ type: 'START', id, kind: 'FETCH', frame: 'worker', method, url, reqHeaders, reqBody, timestamp: Date.now() });
            try {
              const response = await origF.apply(this, args);
              const duration = Math.round(performance.now() - start);
              const resHeaders = {};
              try { response.headers.forEach((v, k) => { resHeaders[k] = v; }); } catch (e) {}
              response.clone().text().then((txt) => {
                send({ type: 'END', id, status: response.status, statusText: response.statusText, duration, resHeaders, resBody: txt || '[Corpo vazio]' });
              }).catch(() => {});
              return response;
            } catch (err) {
              send({ type: 'END', id, status: 'ERR', statusText: err.message, duration: Math.round(performance.now() - start), resHeaders: {}, resBody: String(err) });
              throw err;
            }
          };
        }

        if (typeof self.XMLHttpRequest !== 'undefined') {
          const oOpen = self.XMLHttpRequest.prototype.open;
          const oSend = self.XMLHttpRequest.prototype.send;
          const oSetH = self.XMLHttpRequest.prototype.setRequestHeader;
          self.XMLHttpRequest.prototype.open = function(m, u, ...r) {
            this.__ni = { id: gid(), method: String(m).toUpperCase(), url: String(u), reqHeaders: {}, start: 0 };
            return oOpen.apply(this, [m, u, ...r]);
          };
          self.XMLHttpRequest.prototype.setRequestHeader = function(k, v) {
            if (this.__ni) this.__ni.reqHeaders[k] = v;
            return oSetH.apply(this, arguments);
          };
          self.XMLHttpRequest.prototype.send = function(body) {
            const meta = this.__ni;
            if (meta) {
              meta.start = performance.now();
              const reqBody = typeof body === 'string' ? body : (body ? '[Body não-string]' : null);
              send({ type: 'START', id: meta.id, kind: 'XHR', frame: 'worker', method: meta.method, url: meta.url, reqHeaders: meta.reqHeaders, reqBody, timestamp: Date.now() });
              this.addEventListener('loadend', () => {
                let resBody = '';
                try { resBody = !this.responseType || this.responseType === 'text' ? this.responseText : JSON.stringify(this.response); } catch (e) {}
                send({ type: 'END', id: meta.id, status: this.status || 'ERR', statusText: this.statusText || '', duration: Math.round(performance.now() - meta.start), resHeaders: {}, resBody: resBody || '[Corpo vazio]' });
              });
            }
            return oSend.apply(this, arguments);
          };
        }
      })();
    `;

    win.Worker = function (scriptURL, options) {
      let workerInstance;
      try {
        const absUrl = new URL(String(scriptURL), location.href).href;
        const isModule = options && options.type === 'module';
        const wrapperCode = isModule
          ? `${workerBootstrap}\nimport ${JSON.stringify(absUrl)};`
          : `${workerBootstrap}\nimportScripts(${JSON.stringify(absUrl)});`;
        const blob = new Blob([wrapperCode], { type: 'application/javascript' });
        const blobUrl = URL.createObjectURL(blob);
        workerInstance = new OrigWorker(blobUrl, options);
      } catch (e) {
        workerInstance = new OrigWorker(scriptURL, options);
      }

      workerInstance.addEventListener('message', (ev) => {
        if (ev.data && ev.data.__niWorkerEvent && ev.data.payload) {
          ev.stopImmediatePropagation();
          const d = ev.data.payload;
          if (d.type === 'START') {
            addLog({
              ...d,
              resHeaders: {},
              resBody: 'Aguardando resposta...',
              status: '...',
              statusText: 'Pending',
              duration: null,
            });
          } else if (d.type === 'END') {
            updateLog(d.id, d);
          }
        }
      }, true);

      return workerInstance;
    };
    win.Worker.prototype = OrigWorker.prototype;
    win.Worker.__niPatched = true;
  }

  // ============================================================================
  // 5. INSTALADOR DE HOOKS PARA QUALQUER WINDOW (PRINCIPAL + IFRAMES)
  // ============================================================================
  function installHooksOnWindow(win, label = 'main') {
    if (!win || win.__netHookInstalled) return true;
    try {
      void win.document;
    } catch (e) {
      return false;
    }

    win.__netHookInstalled = true;
    let patchedCount = 0;

    // Install the primary transport hooks before optional worker instrumentation.

    // FETCH
    if (typeof win.fetch === 'function') {
      const origFetch = win.fetch;
      const wrappedFetch = async function (...args) {
        const id = genId();
        const startTime = performance.now();
        const [resource, config] = args;

        const isReq = typeof win.Request !== 'undefined' && resource instanceof win.Request;
        const url = isReq ? resource.url : String(resource);
        const method = ((config && config.method) || (isReq && resource.method) || 'GET').toUpperCase();

        const reqHeaders = {};
        try {
          const rawHeaders = (config && config.headers) || (isReq && resource.headers);
          if (rawHeaders) {
            if (rawHeaders instanceof win.Headers) {
              rawHeaders.forEach((v, k) => { reqHeaders[k] = v; });
            } else if (Array.isArray(rawHeaders)) {
              rawHeaders.forEach(([k, v]) => { reqHeaders[k] = v; });
            } else {
              Object.assign(reqHeaders, rawHeaders);
            }
          }
        } catch (e) {}

        let reqBodyStr = null;
        if (config && config.body !== undefined) {
          reqBodyStr = await serializeBody(config.body);
        } else if (isReq && resource.body) {
          try {
            reqBodyStr = await resource.clone().text();
          } catch (e) {
            reqBodyStr = '[Stream já consumido]';
          }
        }

        addLog({
          id,
          kind: 'FETCH',
          frame: label,
          method,
          url,
          reqHeaders,
          reqBody: reqBodyStr,
          resHeaders: {},
          resBody: 'Aguardando resposta...',
          status: '...',
          statusText: 'Pending',
          duration: null,
          timestamp: Date.now(),
        });

        try {
          const response = await origFetch.apply(this, args);
          const duration = Math.round(performance.now() - startTime);

          const resHeaders = {};
          try {
            response.headers.forEach((v, k) => { resHeaders[k] = v; });
          } catch (e) {}

          try {
            const cloned = response.clone();
            cloned
              .text()
              .then((resText) => {
                updateLog(id, {
                  status: response.status,
                  statusText: response.statusText,
                  duration,
                  resHeaders,
                  resBody: resText || '[Corpo vazio]',
                });
              })
              .catch((err) => {
                updateLog(id, {
                  status: response.status,
                  statusText: response.statusText,
                  duration,
                  resHeaders,
                  resBody: `[Erro ao ler stream: ${err.message}]`,
                });
              });
          } catch (cloneErr) {
            updateLog(id, {
              status: response.status,
              statusText: response.statusText,
              duration,
              resHeaders,
              resBody: '[Resposta opaca / CORS não permite leitura]',
            });
          }

          return response;
        } catch (networkErr) {
          updateLog(id, {
            status: 'ERR',
            statusText: networkErr.message || 'Network Error',
            duration: Math.round(performance.now() - startTime),
            resBody: String(networkErr),
          });
          throw networkErr;
        }
      };

      try {
        win.fetch = wrappedFetch;
      } catch (e) {
        Object.defineProperty(win, 'fetch', { value: wrappedFetch, configurable: true, writable: true });
      }
      patchedCount++;
    }

    // XMLHttpRequest
    if (typeof win.XMLHttpRequest !== 'undefined') {
      const origOpen = win.XMLHttpRequest.prototype.open;
      const origSend = win.XMLHttpRequest.prototype.send;
      const origSetHeader = win.XMLHttpRequest.prototype.setRequestHeader;

      win.XMLHttpRequest.prototype.open = function (method, url, ...rest) {
        this.__ni = {
          id: genId(),
          method: String(method).toUpperCase(),
          url: String(url),
          reqHeaders: {},
          startTime: 0,
        };
        return origOpen.apply(this, [method, url, ...rest]);
      };

      win.XMLHttpRequest.prototype.setRequestHeader = function (header, value) {
        if (this.__ni) {
          this.__ni.reqHeaders[header] = value;
        }
        return origSetHeader.apply(this, arguments);
      };

      win.XMLHttpRequest.prototype.send = function (body) {
        const meta = this.__ni;
        if (meta) {
          meta.startTime = performance.now();
          serializeBody(body).then((reqBodyStr) => {
            addLog({
              id: meta.id,
              kind: 'XHR',
              frame: label,
              method: meta.method,
              url: meta.url,
              reqHeaders: meta.reqHeaders,
              reqBody: reqBodyStr,
              resHeaders: {},
              resBody: 'Aguardando resposta...',
              status: '...',
              statusText: 'Pending',
              duration: null,
              timestamp: Date.now(),
            });
          });

          const finalize = async (isError) => {
            if (meta.done) return;
            meta.done = true;
            const duration = Math.round(performance.now() - meta.startTime);

            const resHeaders = {};
            try {
              const raw = this.getAllResponseHeaders() || '';
              raw.trim().split(/[\r\n]+/).forEach((line) => {
                const idx = line.indexOf(':');
                if (idx > 0) {
                  resHeaders[line.slice(0, idx).trim()] = line.slice(idx + 1).trim();
                }
              });
            } catch (e) {}

            let resBody = '';
            try {
              if (!this.responseType || this.responseType === 'text') {
                resBody = this.responseText;
              } else if (this.responseType === 'json') {
                resBody = JSON.stringify(this.response, null, 2);
              } else {
                resBody = await serializeBody(this.response);
              }
            } catch (e) {
              resBody = `[Erro ao ler XHR response: ${e.message}]`;
            }

            updateLog(meta.id, {
              status: isError && this.status === 0 ? 'ERR' : this.status,
              statusText: this.statusText || (isError ? 'Network Error' : 'OK'),
              duration,
              resHeaders,
              resBody: resBody || '[Corpo vazio]',
            });
          };

          this.addEventListener('load', () => finalize(false));
          this.addEventListener('error', () => finalize(true));
          this.addEventListener('abort', () => finalize(true));
          this.addEventListener('timeout', () => finalize(true));
        }

        return origSend.apply(this, arguments);
      };
      patchedCount++;
    }

    // sendBeacon
    if (win.navigator && typeof win.navigator.sendBeacon === 'function') {
      const origBeacon = win.navigator.sendBeacon.bind(win.navigator);
      win.navigator.sendBeacon = function (url, data) {
        const id = genId();
        serializeBody(data).then((reqBodyStr) => {
          addLog({
            id,
            kind: 'BEACON',
            frame: label,
            method: 'BEACON',
            url: String(url),
            reqHeaders: {},
            reqBody: reqBodyStr,
            resHeaders: {},
            resBody: '[sendBeacon não possui response]',
            status: 'SENT',
            statusText: 'Dispatched',
            duration: 0,
            timestamp: Date.now(),
          });
        });
        return origBeacon(url, data);
      };
      patchedCount++;
    }

    // WebSocket
    if (typeof win.WebSocket === 'function') {
      const OrigWS = win.WebSocket;
      win.WebSocket = function (url, protocols) {
        const ws = protocols !== undefined ? new OrigWS(url, protocols) : new OrigWS(url);
        const wsUrl = String(url);

        const origWsSend = ws.send;
        ws.send = function (data) {
          const id = genId();
          serializeBody(data).then((bodyStr) => {
            addLog({
              id,
              kind: 'WS',
              frame: label,
              method: 'WS ↑',
              url: wsUrl,
              reqHeaders: {},
              reqBody: bodyStr,
              resHeaders: {},
              resBody: '[Frame enviado]',
              status: 'OUT',
              statusText: 'Sent',
              duration: 0,
              timestamp: Date.now(),
            });
          });
          return origWsSend.apply(this, arguments);
        };

        ws.addEventListener('message', (event) => {
          const id = genId();
          serializeBody(event.data).then((bodyStr) => {
            addLog({
              id,
              kind: 'WS',
              frame: label,
              method: 'WS ↓',
              url: wsUrl,
              reqHeaders: {},
              reqBody: '[Frame recebido]',
              resHeaders: {},
              resBody: bodyStr,
              status: 'IN',
              statusText: 'Received',
              duration: 0,
              timestamp: Date.now(),
            });
          });
        });

        return ws;
      };
      win.WebSocket.prototype = OrigWS.prototype;
      patchedCount++;
    }

    try { installWorkerHook(win); } catch (error) { console.warn('[NetInspector] Worker hook unavailable', error); }
    if (label === 'main') {
      hookStatus = patchedCount > 0 ? `ATIVO (${patchedCount}) · ${injectionMs}ms · ${injectionState}` : 'FALHOU';
    }
    return true;
  }

  installHooksOnWindow(window, 'main');

  // ============================================================================
  // 6. IFRAMES + PERFORMANCE OBSERVER FALLBACK
  // ============================================================================
  function patchAllIframes() {
    document.querySelectorAll('iframe').forEach((iframe, idx) => {
      try {
        if (iframe.contentWindow) installHooksOnWindow(iframe.contentWindow, `iframe#${idx}`);
      } catch (e) {}
    });
  }

  const iframeObserver = new MutationObserver((mutations) => {
    for (const m of mutations) {
      for (const node of m.addedNodes) {
        if (node.nodeName === 'IFRAME') {
          try { if (node.contentWindow) installHooksOnWindow(node.contentWindow, 'iframe'); } catch (e) {}
          node.addEventListener('load', () => {
            try { if (node.contentWindow) installHooksOnWindow(node.contentWindow, 'iframe'); } catch (e) {}
          });
        }
      }
    }
  });
  iframeObserver.observe(document, { childList: true, subtree: true });

  if (typeof PerformanceObserver !== 'undefined') {
    try {
      const seenUrls = new Set();
      const obs = new PerformanceObserver((list) => {
        list.getEntries().forEach((entry) => {
          if (entry.initiatorType === 'fetch' || entry.initiatorType === 'xmlhttprequest') {
            const key = entry.name + '|' + Math.round(entry.startTime);
            if (seenUrls.has(key)) return;
            seenUrls.add(key);

            setTimeout(() => {
              const alreadyCaptured = logs.some(
                (l) => l.kind !== 'PERF' && l.url === entry.name && Math.abs(l.timestamp - Date.now()) < 3000
              );
              if (!alreadyCaptured) {
                addLog({
                  id: genId(),
                  kind: 'PERF',
                  frame: 'timing-only',
                  method: 'GET',
                  url: entry.name,
                  reqHeaders: {},
                  reqBody: null,
                  resHeaders: {},
                  resBody: '[Performance Timing não disponibiliza o corpo da resposta]',
                  status: entry.responseStatus || 'UNKNOWN',
                  statusText: 'Performance Timing',
                  duration: Math.round(entry.duration),
                  timestamp: Date.now(),
                });
              }
            }, 250);
          }
        });
      });
      obs.observe({ type: 'resource', buffered: true });
    } catch (e) {}
  }

  // ============================================================================
  // 7. INTERFACE FLUTUANTE (v7.0 - cURL + fetch() COM COOKIES & HEADERS)
  // ============================================================================


  function formatPretty(str) {
    if (!str) return '';
    if (typeof str !== 'string') return JSON.stringify(str, null, 2);
    const trimmed = str.trim();
    if ((trimmed.startsWith('{') && trimmed.endsWith('}')) || (trimmed.startsWith('[') && trimmed.endsWith(']'))) {
      try {
        return JSON.stringify(JSON.parse(trimmed), null, 2);
      } catch (e) {}
    }
    return str;
  }

  function escapeHtml(str) {
    return String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  function copyText(text, btn) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).catch(() => fallbackCopy(text));
    } else {
      fallbackCopy(text);
    }
    if (btn) {
      const orig = btn.textContent;
      btn.textContent = 'Copiado!';
      setTimeout(() => (btn.textContent = orig), 1200);
    }
  }

  function fallbackCopy(text) {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    ta.remove();
  }

  async function replayRequest(item, btn) {
    if (btn) btn.textContent = 'Enviando...';
    const method = ['GET', 'HEAD'].includes(item.method) ? 'GET' : item.method;
    const headers = buildCompleteHeaders(item);
    delete headers['cookie']; // No browser, credentials: 'include' envia os cookies automaticamente

    const init = {
      method,
      headers,
      credentials: 'include',
    };
    if (!['GET', 'HEAD'].includes(method) && item.reqBody && !item.reqBody.startsWith('[')) {
      init.body = item.reqBody;
    }
    try {
      const response = await window.fetch(item.url, init);
      if (btn) {
        btn.textContent = response.ok ? `HTTP ${response.status}` : `Falhou: HTTP ${response.status}`;
        setTimeout(() => (btn.textContent = 'Reenviar'), 1200);
      }
    } catch {
      if (btn) {
        btn.textContent = 'Falhou';
        setTimeout(() => (btn.textContent = 'Reenviar'), 1200);
      }
    }
  }

  function getFilteredLogs() {
    return logs.filter((item) => {
      if (filterType !== 'ALL' && item.kind !== filterType) return false;
      if (filterText) {
        const q = filterText.toLowerCase();
        return (
          (item.gqlOp || '').toLowerCase().includes(q) ||
          item.url.toLowerCase().includes(q) ||
          (item.reqBody || '').toLowerCase().includes(q) ||
          (item.resBody || '').toLowerCase().includes(q)
        );
      }
      return true;
    });
  }

  function updateBadge() {
    if (!badgeEl) return;
    const countSpan = badgeEl.querySelector('.ni-count');
    if (countSpan) countSpan.textContent = getFilteredLogs().length;
  }

  function getStatusClass(status) {
    if (status === '...' || status === 'OUT' || status === 'IN' || status === 'SENT') return 'st-info';
    if (status === 'ERR' || Number(status) >= 400) return 'st-err';
    if (Number(status) >= 200 && Number(status) < 300) return 'st-ok';
    return 'st-warn';
  }

  function renderList() {
    if (!listContainer) return;
    const filtered = getFilteredLogs();
    updateBadge();

    if (filtered.length === 0) {
      listContainer.innerHTML = `<div class="ni-empty">Nenhuma requisição para "${escapeHtml(filterText || 'ALL')}".</div>`;
      return;
    }

    listContainer.innerHTML = filtered
      .map((item) => {
        let labelText = item.gqlOp || '';
        if (!labelText) {
          try {
            const u = new URL(item.url, location.origin);
            labelText = u.pathname;
          } catch {
            labelText = item.url;
          }
        }

        const active = item.id === selectedLogId ? 'active' : '';
        const opClass = item.gqlOp ? 'ni-gql-op' : '';
        return `
          <div class="ni-row ${active}" data-id="${item.id}">
            <span class="ni-badge-kind kind-${item.kind}">${item.kind}</span>
            <span class="ni-status ${getStatusClass(item.status)}">${escapeHtml(item.status)}</span>
            <span class="ni-url ${opClass}" title="${escapeHtml(item.url)}">${escapeHtml(labelText)}</span>
            <span class="ni-time">${item.duration !== null ? item.duration + 'ms' : '...'}</span>
          </div>
        `;
      })
      .join('');

    listContainer.querySelectorAll('.ni-row').forEach((row) => {
      row.addEventListener('click', () => {
        selectedLogId = row.getAttribute('data-id');
        const item = logs.find((l) => l.id === selectedLogId);
        renderList();
        if (item) renderDetail(item);
      });
    });
  }

  function renderDetail(item) {
    if (!detailContainer) return;

    const effectiveHeaders = buildCompleteHeaders(item);
    if (document.cookie && !Object.keys(effectiveHeaders).some((k) => k.toLowerCase() === 'cookie')) {
      effectiveHeaders['cookie'] = document.cookie;
    }

    const reqHeadersStr = Object.keys(effectiveHeaders).length
      ? JSON.stringify(effectiveHeaders, null, 2)
      : '(Nenhum header capturado)';
    const resHeadersStr = Object.keys(item.resHeaders).length
      ? JSON.stringify(item.resHeaders, null, 2)
      : '(Nenhum header capturado)';

    const opBadge = item.gqlOp
      ? `<span class="ni-op-pill">GraphQL: ${escapeHtml(item.gqlOp)}</span>`
      : '';

    detailContainer.innerHTML = `
      <div class="ni-detail-header">
        <div class="ni-detail-meta">
          ${opBadge}
          <span class="ni-meta-tag">[${escapeHtml(item.frame)}] ${escapeHtml(item.method)}</span>
        </div>
        <div class="ni-detail-url-box">${escapeHtml(item.url)}</div>
        <div class="ni-detail-actions">
          <button class="ni-btn ni-btn-primary" id="ni-replay">Reenviar</button>
          <button class="ni-btn ni-btn-accent" id="ni-copy-curl">Copiar cURL</button>
          <button class="ni-btn ni-btn-accent" id="ni-copy-fetch">Copiar fetch()</button>
          <button class="ni-btn" id="ni-copy-req">Req/Query</button>
          <button class="ni-btn" id="ni-copy-res" ${item.kind === "PERF" ? "disabled" : ""}>Response</button>
          ${item.kind === "PERF" ? '<span class="ni-meta-tag">Captura parcial: headers e response indisponíveis; replay pode falhar.</span>' : ""}
        </div>
      </div>
      <div class="ni-detail-body">
        <details open>
          <summary>Request Body / Query Params Decodificados</summary>
          <pre>${escapeHtml(formatPretty(item.reqBody) || '(Vazio)')}</pre>
        </details>
        <details open>
          <summary>Response Body (${escapeHtml(item.status)} ${escapeHtml(item.statusText)})</summary>
          <pre>${escapeHtml(formatPretty(item.resBody))}</pre>
        </details>
        <details>
          <summary>Request Headers + Cookies + CSRF (Usados no cURL/fetch)</summary>
          <pre>${escapeHtml(reqHeadersStr)}</pre>
        </details>
        <details>
          <summary>Response Headers</summary>
          <pre>${escapeHtml(resHeadersStr)}</pre>
        </details>
      </div>
    `;

    detailContainer.querySelector('#ni-replay').onclick = (e) => replayRequest(item, e.target);
    detailContainer.querySelector('#ni-copy-curl').onclick = (e) => copyText(buildCurl(item), e.target);
    detailContainer.querySelector('#ni-copy-fetch').onclick = (e) => copyText(buildFetch(item), e.target);
    detailContainer.querySelector('#ni-copy-req').onclick = (e) => copyText(formatPretty(item.reqBody) || '', e.target);
    detailContainer.querySelector('#ni-copy-res').onclick = (e) => copyText(formatPretty(item.resBody) || '', e.target);
  }

  function mountUI() {
    if (document.getElementById('__ni-host')) return;
    const host = document.createElement('div');
    host.id = '__ni-host';
    host.style.cssText = 'all: initial; position: fixed; z-index: 2147483647; top: 0; left: 0; pointer-events: none;';
    (document.body || document.documentElement).appendChild(host);

    shadowRoot = host.attachShadow({ mode: 'open' });

    shadowRoot.innerHTML = `
      <style>
        * { box-sizing: border-box; font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", monospace; }
        .ni-fab {
          pointer-events: auto;
          position: fixed;
          right: 0;
          top: 45%;
          background: #111827;
          color: #f9fafb;
          border: 1px solid #374151;
          border-right: none;
          border-radius: 10px 0 0 10px;
          padding: 10px 12px;
          cursor: grab;
          user-select: none;
          -webkit-user-select: none;
          touch-action: none;
          box-shadow: -2px 4px 14px rgba(0,0,0,0.35);
          display: flex;
          flex-direction: column;
          align-items: center;
          gap: 4px;
          font-size: 11px;
          font-weight: 700;
        }
        .ni-fab .ni-icon { font-size: 15px; }
        .ni-fab .ni-count {
          background: #2563eb;
          color: #fff;
          border-radius: 999px;
          padding: 1px 6px;
          font-size: 10px;
          min-width: 20px;
          text-align: center;
        }
        .ni-panel {
          pointer-events: auto;
          position: fixed;
          bottom: 12px;
          right: 12px;
          width: min(980px, calc(100vw - 24px));
          height: min(620px, calc(100vh - 36px));
          background: #0f172a;
          color: #e2e8f0;
          border: 1px solid #334155;
          border-radius: 12px;
          box-shadow: 0 20px 50px rgba(0,0,0,0.6);
          display: none;
          flex-direction: column;
          overflow: hidden;
          font-size: 12px;
        }
        .ni-panel.open { display: flex; }
        .ni-toolbar {
          flex-shrink: 0;
          display: flex;
          flex-wrap: wrap;
          align-items: center;
          gap: 6px;
          padding: 8px 10px;
          background: #1e293b;
          border-bottom: 1px solid #334155;
        }
        .ni-title { font-weight: 700; color: #38bdf8; }
        .ni-hook-status {
          font-size: 10px;
          padding: 2px 6px;
          border-radius: 4px;
          background: #065f46;
          color: #6ee7b7;
          font-weight: 700;
        }
        .ni-input {
          flex: 1;
          min-width: 110px;
          background: #0f172a;
          border: 1px solid #475569;
          color: #f8fafc;
          padding: 5px 8px;
          border-radius: 6px;
          font-size: 12px;
          outline: none;
        }
        .ni-select, .ni-btn {
          background: #334155;
          color: #f1f5f9;
          border: 1px solid #475569;
          padding: 5px 8px;
          border-radius: 6px;
          font-size: 11px;
          cursor: pointer;
        }
        .ni-btn-primary { background: #1d4ed8; border-color: #2563eb; }
        .ni-btn-accent { background: #0f766e; border-color: #14b8a6; }
        .ni-btn-warn { background: #92400e; border-color: #b45309; }
        .ni-btn-danger { background: #7f1d1d; border-color: #991b1b; }

        .ni-body {
          display: flex;
          flex: 1;
          min-height: 0;
          overflow: hidden;
        }
        .ni-list {
          width: 44%;
          min-height: 0;
          border-right: 1px solid #334155;
          overflow-y: auto;
          overscroll-behavior: contain;
          -webkit-overflow-scrolling: touch;
        }
        .ni-detail {
          width: 56%;
          min-height: 0;
          display: flex;
          flex-direction: column;
          overflow: hidden;
          background: #0b1120;
        }
        @media (max-width: 680px) {
          .ni-body { flex-direction: column; }
          .ni-list { width: 100%; height: 42%; border-right: none; border-bottom: 1px solid #334155; }
          .ni-detail { width: 100%; height: 58%; }
        }

        .ni-row {
          display: flex;
          align-items: center;
          gap: 6px;
          padding: 7px 10px;
          border-bottom: 1px solid #1e293b;
          cursor: pointer;
        }
        .ni-row:hover { background: #1e293b; }
        .ni-row.active { background: #1d4ed833; border-left: 3px solid #3b82f6; }
        .ni-badge-kind { font-size: 9px; padding: 1px 4px; border-radius: 4px; font-weight: 700; background: #334155; flex-shrink: 0; }
        .kind-FETCH { background: #0369a1; color: #e0f2fe; }
        .kind-XHR { background: #6d28d9; color: #ede9fe; }
        .kind-WS { background: #047857; color: #d1fae5; }
        .kind-BEACON { background: #b45309; color: #fef3c7; }
        .kind-PERF { background: #475569; color: #f1f5f9; }
        .ni-status { font-weight: 700; min-width: 32px; flex-shrink: 0; }
        .st-ok { color: #4ade80; }
        .st-err { color: #f87171; }
        .st-warn { color: #facc15; }
        .st-info { color: #38bdf8; }
        .ni-url { flex: 1; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; color: #e2e8f0; }
        .ni-gql-op { color: #7dd3fc; font-weight: 600; }
        .ni-time { color: #94a3b8; font-size: 10px; flex-shrink: 0; }
        .ni-empty { padding: 20px; text-align: center; color: #64748b; }

        .ni-detail-header {
          flex-shrink: 0;
          padding: 8px 10px;
          background: #1e293b;
          border-bottom: 1px solid #334155;
          display: flex;
          flex-direction: column;
          gap: 6px;
        }
        .ni-detail-meta { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
        .ni-op-pill {
          background: #0369a1;
          color: #e0f2fe;
          padding: 2px 7px;
          border-radius: 4px;
          font-weight: 700;
          font-size: 11px;
        }
        .ni-meta-tag { color: #94a3b8; font-size: 11px; font-weight: 600; }
        .ni-detail-url-box {
          max-height: 76px;
          overflow-y: auto;
          overscroll-behavior: contain;
          -webkit-overflow-scrolling: touch;
          background: #0f172a;
          border: 1px solid #334155;
          border-radius: 6px;
          padding: 5px 7px;
          word-break: break-all;
          font-size: 11px;
          line-height: 1.35;
          color: #93c5fd;
        }
        .ni-detail-actions { display: flex; gap: 6px; flex-wrap: wrap; }

        .ni-detail-body {
          flex: 1;
          min-height: 0;
          overflow-y: auto;
          overscroll-behavior: contain;
          -webkit-overflow-scrolling: touch;
          padding: 8px 10px;
        }
        details {
          margin-bottom: 8px;
          border: 1px solid #1e293b;
          border-radius: 6px;
          background: #0f172a;
        }
        summary {
          padding: 6px 8px;
          cursor: pointer;
          font-weight: 600;
          color: #cbd5e1;
          background: #1e293b88;
        }
        pre {
          margin: 0;
          padding: 8px;
          white-space: pre-wrap;
          word-break: break-word;
          font-size: 11px;
          line-height: 1.4;
          color: #a7f3d0;
          max-height: 360px;
          overflow-y: auto;
          overscroll-behavior: contain;
          -webkit-overflow-scrolling: touch;
        }
      </style>

      <div class="ni-fab" id="ni-fab">
        <span class="ni-icon">📡</span>
        <span>NET</span>
        <span class="ni-count">0</span>
      </div>

      <div class="ni-panel" id="ni-panel">
        <div class="ni-toolbar">
          <span class="ni-title">📡 NetInspector v7.2</span>
          <span class="ni-hook-status" id="ni-hook-status">${escapeHtml(hookStatus)}</span>
          <input type="text" class="ni-input" id="ni-search" value="graphql" placeholder="Filtrar operação, URL ou body..." />
          <select class="ni-select" id="ni-type">
            <option value="ALL">Todos</option>
            <option value="FETCH">Fetch</option>
            <option value="XHR">XHR</option>
            <option value="WS">WebSocket</option>
            <option value="BEACON">Beacon</option>
            <option value="PERF">Perf/SW</option>
          </select>
          <button class="ni-btn" id="ni-pause">Pausar</button>
          <button class="ni-btn" id="ni-export">Exportar</button>
          <button class="ni-btn ni-btn-danger" id="ni-clear">Limpar</button>
          <button class="ni-btn" id="ni-close">✕</button>
        </div>
        <div class="ni-body">
          <div class="ni-list" id="ni-list"></div>
          <div class="ni-detail" id="ni-detail">
            <div class="ni-empty">Selecione uma requisição à esquerda para ver headers, query/request e response.</div>
          </div>
        </div>
      </div>
    `;

    badgeEl = shadowRoot.getElementById('ni-fab');
    panelEl = shadowRoot.getElementById('ni-panel');
    listContainer = shadowRoot.getElementById('ni-list');
    detailContainer = shadowRoot.getElementById('ni-detail');

    let isDragging = false;
    let hasMoved = false;
    let startY = 0;
    let startTop = 0;

    const onDragStart = (clientY) => {
      isDragging = true;
      hasMoved = false;
      startY = clientY;
      startTop = badgeEl.getBoundingClientRect().top;
    };

    const onDragMove = (clientY) => {
      if (!isDragging) return;
      const deltaY = clientY - startY;
      if (Math.abs(deltaY) > 4) hasMoved = true;
      if (!hasMoved) return;
      const maxTop = window.innerHeight - badgeEl.offsetHeight - 8;
      badgeEl.style.top = Math.max(8, Math.min(maxTop, startTop + deltaY)) + 'px';
    };

    const onDragEnd = () => {
      if (!isDragging) return;
      isDragging = false;
      if (!hasMoved) togglePanel();
    };

    badgeEl.addEventListener('pointerdown', (e) => {
      badgeEl.setPointerCapture(e.pointerId);
      onDragStart(e.clientY);
    });
    badgeEl.addEventListener('pointermove', (e) => onDragMove(e.clientY));
    badgeEl.addEventListener('pointerup', onDragEnd);
    badgeEl.addEventListener('pointercancel', () => { isDragging = false; });

    badgeEl.addEventListener('touchstart', (e) => {
      if (e.touches.length === 1) onDragStart(e.touches[0].clientY);
    }, { passive: true });
    badgeEl.addEventListener('touchmove', (e) => {
      if (e.touches.length === 1) onDragMove(e.touches[0].clientY);
    }, { passive: true });
    badgeEl.addEventListener('touchend', onDragEnd);

    function togglePanel(forceState) {
      isPanelOpen = typeof forceState === 'boolean' ? forceState : !isPanelOpen;
      panelEl.classList.toggle('open', isPanelOpen);
      if (isPanelOpen) {
        patchAllIframes();
        renderList();
      }
    }

    const pauseBtn = shadowRoot.getElementById('ni-pause');
    pauseBtn.onclick = () => {
      isPaused = !isPaused;
      pauseBtn.textContent = isPaused ? 'Retomar' : 'Pausar';
      pauseBtn.classList.toggle('ni-btn-warn', isPaused);
    };

    shadowRoot.getElementById('ni-export').onclick = (e) => {
      const exported = JSON.stringify(getFilteredLogs(), null, 2);
      copyText(exported, e.target);
    };

    shadowRoot.getElementById('ni-close').onclick = () => togglePanel(false);
    shadowRoot.getElementById('ni-clear').onclick = () => {
      logs.length = 0;
      selectedLogId = null;
      updateBadge();
      renderList();
      detailContainer.innerHTML = `<div class="ni-empty">Logs limpos.</div>`;
    };
    shadowRoot.getElementById('ni-search').addEventListener('input', (e) => {
      filterText = e.target.value;
      renderList();
    });
    shadowRoot.getElementById('ni-type').addEventListener('change', (e) => {
      filterType = e.target.value;
      renderList();
    });

    updateBadge();
    renderList();
  }

  if (document.body) mountUI();
  window.addEventListener('DOMContentLoaded', () => {
    mountUI();
    patchAllIframes();
  });

  const bodyObserver = new MutationObserver(() => {
    if (!document.getElementById('__ni-host') && document.body) {
      mountUI();
    }
  });
  bodyObserver.observe(document, { childList: true, subtree: true });
})();
