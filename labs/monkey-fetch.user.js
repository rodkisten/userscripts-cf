// ==UserScript==
// @name         Network Inspector Pro (Safari + Tampermonkey All-In-One)
// @namespace    http://tampermonkey.net/
// @version      3.0
// @description  Intercepta fetch, XHR, sendBeacon, WebSocket e Resource Timing com painel flutuante arrastável
// @match        *://*/*
// @run-at       document-start
// @grant        unsafeWindow
// @grant        GM_setClipboard
// ==/UserScript==

(function () {
  'use strict';

  // Evita rodar duplicado no mesmo frame
  if (window.__netInspectorInitialized) return;
  window.__netInspectorInitialized = true;

  const EVENT_CHANNEL = '__NET_INSPECTOR_EVENT_' + Math.random().toString(36).slice(2);
  const MAX_LOGS = 300;
  const logs = [];
  let selectedLogId = null;
  let isPanelOpen = false;
  let filterText = '';
  let filterType = 'ALL'; // ALL | FETCH | XHR | WS | BEACON | PERF

  // ============================================================================
  // 1. CÓDIGO QUE RODA NO CONTEXTO REAL DA PÁGINA (BYPASS DE SANDBOX / SAFARI)
  // ============================================================================
  const pageHookCode = `
    (function(CHANNEL) {
      if (window.__netHookInstalled) return;
      window.__netHookInstalled = true;

      const emit = (payload) => {
        try {
          window.dispatchEvent(new CustomEvent(CHANNEL, { detail: payload }));
        } catch (e) {}
      };

      const genId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

      // Serializador universal para qualquer tipo de Body (JSON, FormData, Blob, ArrayBuffer, etc.)
      async function serializeBody(body) {
        if (body === null || body === undefined) return null;
        try {
          if (typeof body === 'string') return body;
          if (body instanceof URLSearchParams) return body.toString();
          if (body instanceof FormData) {
            const obj = {};
            body.forEach((v, k) => {
              obj[k] = v instanceof File ? '[File: ' + v.name + ' (' + v.size + 'B)]' : v;
            });
            return JSON.stringify(obj, null, 2);
          }
          if (body instanceof Blob) {
            if (body.size > 1024 * 512) return '[Blob: ' + body.type + ', ' + body.size + ' bytes]';
            return await body.text();
          }
          if (body instanceof ArrayBuffer || ArrayBuffer.isView(body)) {
            const bytes = body.byteLength || 0;
            if (bytes > 1024 * 512) return '[Binary: ' + bytes + ' bytes]';
            return new TextDecoder('utf-8', { fatal: false }).decode(body);
          }
          if (typeof body === 'object') {
            return JSON.stringify(body, null, 2);
          }
          return String(body);
        } catch (err) {
          return '[Não serializável: ' + (err && err.message ? err.message : 'erro') + ']';
        }
      }

      // ------------------------------------------------------------------------
      // VETOR 1: window.fetch
      // ------------------------------------------------------------------------
      if (typeof window.fetch === 'function') {
        const origFetch = window.fetch;
        window.fetch = async function(...args) {
          const id = genId();
          const startTime = performance.now();
          const [resource, config] = args;

          const isReq = typeof Request !== 'undefined' && resource instanceof Request;
          const url = isReq ? resource.url : String(resource);
          const method = ((config && config.method) || (isReq && resource.method) || 'GET').toUpperCase();

          // Captura Headers da Request
          const reqHeaders = {};
          try {
            const rawHeaders = (config && config.headers) || (isReq && resource.headers);
            if (rawHeaders) {
              if (rawHeaders instanceof Headers) {
                rawHeaders.forEach((v, k) => { reqHeaders[k] = v; });
              } else if (Array.isArray(rawHeaders)) {
                rawHeaders.forEach(([k, v]) => { reqHeaders[k] = v; });
              } else {
                Object.assign(reqHeaders, rawHeaders);
              }
            }
          } catch (e) {}

          // Captura Body da Request
          let reqBodyStr = null;
          if (config && config.body !== undefined) {
            reqBodyStr = await serializeBody(config.body);
          } else if (isReq && resource.body) {
            try {
              reqBodyStr = await resource.clone().text();
            } catch (e) {
              reqBodyStr = '[Stream já consumido ou opaco]';
            }
          }

          emit({
            type: 'START',
            id,
            kind: 'FETCH',
            method,
            url,
            reqHeaders,
            reqBody: reqBodyStr,
            timestamp: Date.now()
          });

          try {
            const response = await origFetch.apply(this, args);
            const duration = Math.round(performance.now() - startTime);

            const resHeaders = {};
            try {
              response.headers.forEach((v, k) => { resHeaders[k] = v; });
            } catch (e) {}

            // Clona resposta para ler sem bloquear a aplicação
            try {
              const cloned = response.clone();
              cloned.text().then((resText) => {
                emit({
                  type: 'END',
                  id,
                  status: response.status,
                  statusText: response.statusText,
                  duration,
                  resHeaders,
                  resBody: resText || '[Corpo vazio]'
                });
              }).catch((err) => {
                emit({
                  type: 'END',
                  id,
                  status: response.status,
                  statusText: response.statusText,
                  duration,
                  resHeaders,
                  resBody: '[Erro ao ler stream: ' + err.message + ']'
                });
              });
            } catch (cloneErr) {
              emit({
                type: 'END',
                id,
                status: response.status,
                statusText: response.statusText,
                duration,
                resHeaders,
                resBody: '[Resposta opaca / CORS não permite leitura]'
              });
            }

            return response;
          } catch (networkErr) {
            emit({
              type: 'END',
              id,
              status: 'ERR',
              statusText: networkErr.message || 'Network Error',
              duration: Math.round(performance.now() - startTime),
              resHeaders: {},
              resBody: String(networkErr)
            });
            throw networkErr;
          }
        };
      }

      // ------------------------------------------------------------------------
      // VETOR 2: XMLHttpRequest (Axios, jQuery, sistemas legados)
      // ------------------------------------------------------------------------
      if (typeof window.XMLHttpRequest !== 'undefined') {
        const origOpen = XMLHttpRequest.prototype.open;
        const origSend = XMLHttpRequest.prototype.send;
        const origSetHeader = XMLHttpRequest.prototype.setRequestHeader;

        XMLHttpRequest.prototype.open = function(method, url, ...rest) {
          this.__ni = {
            id: genId(),
            method: String(method).toUpperCase(),
            url: String(url),
            reqHeaders: {},
            startTime: 0
          };
          return origOpen.apply(this, [method, url, ...rest]);
        };

        XMLHttpRequest.prototype.setRequestHeader = function(header, value) {
          if (this.__ni) {
            this.__ni.reqHeaders[header] = value;
          }
          return origSetHeader.apply(this, arguments);
        };

        XMLHttpRequest.prototype.send = function(body) {
          const meta = this.__ni;
          if (meta) {
            meta.startTime = performance.now();
            serializeBody(body).then((reqBodyStr) => {
              emit({
                type: 'START',
                id: meta.id,
                kind: 'XHR',
                method: meta.method,
                url: meta.url,
                reqHeaders: meta.reqHeaders,
                reqBody: reqBodyStr,
                timestamp: Date.now()
              });
            });

            const finalize = async (isError) => {
              if (meta.done) return;
              meta.done = true;
              const duration = Math.round(performance.now() - meta.startTime);

              const resHeaders = {};
              try {
                const raw = this.getAllResponseHeaders() || '';
                raw.trim().split(/[\\r\\n]+/).forEach((line) => {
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
                resBody = '[Não foi possível ler XHR response: ' + e.message + ']';
              }

              emit({
                type: 'END',
                id: meta.id,
                status: isError && this.status === 0 ? 'ERR' : this.status,
                statusText: this.statusText || (isError ? 'Network Error' : 'OK'),
                duration,
                resHeaders,
                resBody: resBody || '[Corpo vazio]'
              });
            };

            this.addEventListener('load', () => finalize(false));
            this.addEventListener('error', () => finalize(true));
            this.addEventListener('abort', () => finalize(true));
            this.addEventListener('timeout', () => finalize(true));
          }

          return origSend.apply(this, arguments);
        };
      }

      // ------------------------------------------------------------------------
      // VETOR 3: navigator.sendBeacon
      // ------------------------------------------------------------------------
      if (navigator && typeof navigator.sendBeacon === 'function') {
        const origBeacon = navigator.sendBeacon.bind(navigator);
        navigator.sendBeacon = function(url, data) {
          const id = genId();
          serializeBody(data).then((reqBodyStr) => {
            emit({
              type: 'START',
              id,
              kind: 'BEACON',
              method: 'BEACON',
              url: String(url),
              reqHeaders: {},
              reqBody: reqBodyStr,
              timestamp: Date.now()
            });
            emit({
              type: 'END',
              id,
              status: 'SENT',
              statusText: 'Beacon Dispatched',
              duration: 0,
              resHeaders: {},
              resBody: '[sendBeacon não retorna response body]'
            });
          });
          return origBeacon(url, data);
        };
      }

      // ------------------------------------------------------------------------
      // VETOR 4: WebSocket (Mensagens enviadas e recebidas)
      // ------------------------------------------------------------------------
      if (typeof window.WebSocket === 'function') {
        const OrigWS = window.WebSocket;
        window.WebSocket = function(url, protocols) {
          const ws = protocols !== undefined ? new OrigWS(url, protocols) : new OrigWS(url);
          const wsUrl = String(url);

          const origWsSend = ws.send;
          ws.send = function(data) {
            const id = genId();
            serializeBody(data).then((bodyStr) => {
              emit({
                type: 'START',
                id,
                kind: 'WS',
                method: 'WS ↑',
                url: wsUrl,
                reqHeaders: {},
                reqBody: bodyStr,
                timestamp: Date.now()
              });
              emit({
                type: 'END',
                id,
                status: 'OUT',
                statusText: 'Frame Enviado',
                duration: 0,
                resHeaders: {},
                resBody: '[Mensagem enviada ao servidor]'
              });
            });
            return origWsSend.apply(this, arguments);
          };

          ws.addEventListener('message', (event) => {
            const id = genId();
            serializeBody(event.data).then((bodyStr) => {
              emit({
                type: 'START',
                id,
                kind: 'WS',
                method: 'WS ↓',
                url: wsUrl,
                reqHeaders: {},
                reqBody: '[Frame recebido do servidor]',
                timestamp: Date.now()
              });
              emit({
                type: 'END',
                id,
                status: 'IN',
                statusText: 'Frame Recebido',
                duration: 0,
                resHeaders: {},
                resBody: bodyStr
              });
            });
          });

          return ws;
        };
        window.WebSocket.prototype = OrigWS.prototype;
        window.WebSocket.CONNECTING = OrigWS.CONNECTING;
        window.WebSocket.OPEN = OrigWS.OPEN;
        window.WebSocket.CLOSING = OrigWS.CLOSING;
        window.WebSocket.CLOSED = OrigWS.CLOSED;
      }

      // ------------------------------------------------------------------------
      // VETOR 5: PerformanceObserver (Fallback passivo p/ Service Workers e pré-load)
      // ------------------------------------------------------------------------
      if (typeof PerformanceObserver !== 'undefined') {
        try {
          const seenUrls = new Set();
          const obs = new PerformanceObserver((list) => {
            list.getEntries().forEach((entry) => {
              if (entry.initiatorType === 'fetch' || entry.initiatorType === 'xmlhttprequest') {
                const key = entry.name + '|' + Math.round(entry.startTime);
                if (seenUrls.has(key)) return;
                seenUrls.add(key);

                // Só registra como PERF se não foi capturado pelos hooks ativos
                setTimeout(() => {
                  emit({
                    type: 'PERF_FALLBACK',
                    id: genId(),
                    kind: 'PERF',
                    method: entry.initiatorType.toUpperCase(),
                    url: entry.name,
                    duration: Math.round(entry.duration),
                    status: entry.responseStatus || 'SW/CACHE',
                    timestamp: Date.now()
                  });
                }, 150);
              }
            });
          });
          obs.observe({ type: 'resource', buffered: true });
        } catch (e) {}
      }
    })(${JSON.stringify(EVENT_CHANNEL)});
  `;

  // ============================================================================
  // 2. ESTRATÉGIA TRIPLA DE INJEÇÃO (CONTORNA CSP E ISOLAMENTO DO SAFARI)
  // ============================================================================
  function injectHookIntoPage() {
    const parent = document.head || document.documentElement;

    // Tentativa A: Tag <script> inline direta (mais rápida, roda síncrono no document-start)
    if (parent) {
      try {
        const script = document.createElement('script');
        script.textContent = pageHookCode;
        parent.appendChild(script);
        script.remove();
        if ((typeof unsafeWindow !== 'undefined' ? unsafeWindow : window).__netHookInstalled) {
          return;
        }
      } catch (e) {}

      // Tentativa B: Blob URL (contorna CSP que bloqueia 'unsafe-inline' mas permite blob:)
      try {
        const blob = new Blob([pageHookCode], { type: 'application/javascript' });
        const blobUrl = URL.createObjectURL(blob);
        const script = document.createElement('script');
        script.src = blobUrl;
        script.onload = () => URL.revokeObjectURL(blobUrl);
        parent.appendChild(script);
        script.remove();
      } catch (e) {}
    }

    // Tentativa C: Execução direta via unsafeWindow (fallback caso CSP bloqueie <script>)
    try {
      const targetWin = typeof unsafeWindow !== 'undefined' ? unsafeWindow : window;
      if (!targetWin.__netHookInstalled) {
        const fn = new targetWin.Function(pageHookCode);
        fn();
      }
    } catch (e) {}
  }

  // Escuta eventos vindos do contexto da página
  window.addEventListener(EVENT_CHANNEL, (e) => {
    const data = e.detail;
    if (!data) return;

    if (data.type === 'START') {
      logs.unshift({
        id: data.id,
        kind: data.kind,
        method: data.method,
        url: data.url,
        reqHeaders: data.reqHeaders || {},
        reqBody: data.reqBody,
        resHeaders: {},
        resBody: 'Aguardando resposta...',
        status: '...',
        statusText: 'Pending',
        duration: null,
        timestamp: data.timestamp,
      });
      if (logs.length > MAX_LOGS) logs.pop();
      updateBadge();
      if (isPanelOpen) renderList();
    } else if (data.type === 'END') {
      const item = logs.find((l) => l.id === data.id);
      if (item) {
        item.status = data.status;
        item.statusText = data.statusText;
        item.duration = data.duration;
        item.resHeaders = data.resHeaders || {};
        item.resBody = data.resBody;
        if (isPanelOpen) {
          renderList();
          if (selectedLogId === item.id) renderDetail(item);
        }
      }
    } else if (data.type === 'PERF_FALLBACK') {
      // Evita duplicar se já existe um log recente com a mesma URL
      const alreadyCaptured = logs.some(
        (l) => l.url === data.url && Math.abs(l.timestamp - data.timestamp) < 1000
      );
      if (!alreadyCaptured) {
        logs.unshift({
          id: data.id,
          kind: 'PERF',
          method: data.method,
          url: data.url,
          reqHeaders: {},
          reqBody: '[Capturado via PerformanceObserver - corpo indisponível neste modo]',
          resHeaders: {},
          resBody: '[Requisição executada via Service Worker, iframe ou antes do hook]',
          status: data.status,
          statusText: 'Resource Timing',
          duration: data.duration,
          timestamp: data.timestamp,
        });
        if (logs.length > MAX_LOGS) logs.pop();
        updateBadge();
        if (isPanelOpen) renderList();
      }
    }
  });

  // Injeta imediatamente
  injectHookIntoPage();

  // ============================================================================
  // 3. INTERFACE FLUTUANTE ISOLADA COM SHADOW DOM + DRAG (MOUSE E TOUCH/SAFARI)
  // ============================================================================
  let shadowRoot = null;
  let badgeEl = null;
  let panelEl = null;
  let listContainer = null;
  let detailContainer = null;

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
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
  }

  function buildCurl(item) {
    const parts = [`curl -X ${item.method} '${item.url.replace(/'/g, "'\\''")}'`];
    Object.entries(item.reqHeaders || {}).forEach(([k, v]) => {
      parts.push(`  -H '${k}: ${String(v).replace(/'/g, "'\\''")}'`);
    });
    if (item.reqBody && !item.reqBody.startsWith('[')) {
      parts.push(`  --data-raw '${item.reqBody.replace(/'/g, "'\\''")}'`);
    }
    return parts.join(' \\\n');
  }

  function copyText(text, btn) {
    if (typeof GM_setClipboard === 'function') {
      GM_setClipboard(text);
    } else if (navigator.clipboard) {
      navigator.clipboard.writeText(text).catch(() => {});
    }
    if (btn) {
      const orig = btn.textContent;
      btn.textContent = 'Copiado!';
      setTimeout(() => (btn.textContent = orig), 1200);
    }
  }

  function updateBadge() {
    if (!badgeEl) return;
    const countSpan = badgeEl.querySelector('.ni-count');
    if (countSpan) countSpan.textContent = logs.length;
  }

  function getStatusClass(status) {
    if (status === '...' || status === 'OUT' || status === 'IN' || status === 'SENT') return 'st-info';
    if (status === 'ERR' || Number(status) >= 400) return 'st-err';
    if (Number(status) >= 200 && Number(status) < 300) return 'st-ok';
    return 'st-warn';
  }

  function renderList() {
    if (!listContainer) return;
    const filtered = logs.filter((item) => {
      if (filterType !== 'ALL' && item.kind !== filterType) return false;
      if (filterText) {
        const q = filterText.toLowerCase();
        const matchUrl = item.url.toLowerCase().includes(q);
        const matchReq = (item.reqBody || '').toLowerCase().includes(q);
        const matchRes = (item.resBody || '').toLowerCase().includes(q);
        return matchUrl || matchReq || matchRes;
      }
      return true;
    });

    if (filtered.length === 0) {
      listContainer.innerHTML = `<div class="ni-empty">Nenhuma requisição capturada ainda.</div>`;
      return;
    }

    listContainer.innerHTML = filtered
      .map((item) => {
        let shortUrl = item.url;
        try {
          const u = new URL(item.url, location.origin);
          shortUrl = u.pathname + u.search;
        } catch (e) {}

        const active = item.id === selectedLogId ? 'active' : '';
        return `
          <div class="ni-row ${active}" data-id="${item.id}">
            <span class="ni-badge-kind kind-${item.kind}">${item.kind}</span>
            <span class="ni-method">${escapeHtml(item.method)}</span>
            <span class="ni-status ${getStatusClass(item.status)}">${escapeHtml(item.status)}</span>
            <span class="ni-url" title="${escapeHtml(item.url)}">${escapeHtml(shortUrl)}</span>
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
    const reqHeadersStr = Object.keys(item.reqHeaders).length
      ? JSON.stringify(item.reqHeaders, null, 2)
      : '(Nenhum header capturado)';
    const resHeadersStr = Object.keys(item.resHeaders).length
      ? JSON.stringify(item.resHeaders, null, 2)
      : '(Nenhum header capturado)';

    detailContainer.innerHTML = `
      <div class="ni-detail-header">
        <div class="ni-detail-url">${escapeHtml(item.method)} ${escapeHtml(item.url)}</div>
        <div class="ni-detail-actions">
          <button class="ni-btn" id="ni-copy-curl">Copiar cURL</button>
          <button class="ni-btn" id="ni-copy-req">Copiar Req</button>
          <button class="ni-btn" id="ni-copy-res">Copiar Res</button>
        </div>
      </div>
      <div class="ni-detail-body">
        <details open>
          <summary>Response Body (${escapeHtml(item.status)} ${escapeHtml(item.statusText)})</summary>
          <pre>${escapeHtml(formatPretty(item.resBody))}</pre>
        </details>
        <details open>
          <summary>Request Body</summary>
          <pre>${escapeHtml(formatPretty(item.reqBody) || '(Vazio)')}</pre>
        </details>
        <details>
          <summary>Request Headers</summary>
          <pre>${escapeHtml(reqHeadersStr)}</pre>
        </details>
        <details>
          <summary>Response Headers</summary>
          <pre>${escapeHtml(resHeadersStr)}</pre>
        </details>
      </div>
    `;

    detailContainer.querySelector('#ni-copy-curl').onclick = (e) => copyText(buildCurl(item), e.target);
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
        * { box-sizing: border-box; font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", Roboto, monospace; }
        
        /* Botão Flutuante Arrastável Lateral */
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
          transition: background 0.15s;
        }
        .ni-fab:active { cursor: grabbing; background: #1f2937; }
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

        /* Painel Principal */
        .ni-panel {
          pointer-events: auto;
          position: fixed;
          bottom: 12px;
          right: 12px;
          width: min(920px, calc(100vw - 24px));
          height: min(560px, calc(100vh - 40px));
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

        /* Toolbar */
        .ni-toolbar {
          display: flex;
          flex-wrap: wrap;
          align-items: center;
          gap: 8px;
          padding: 8px 12px;
          background: #1e293b;
          border-bottom: 1px solid #334155;
        }
        .ni-title { font-weight: 700; color: #38bdf8; margin-right: 4px; }
        .ni-input {
          flex: 1;
          min-width: 140px;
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
          padding: 5px 9px;
          border-radius: 6px;
          font-size: 11px;
          cursor: pointer;
        }
        .ni-btn:hover { background: #475569; }
        .ni-btn-danger { background: #7f1d1d; border-color: #991b1b; }
        .ni-btn-danger:hover { background: #991b1b; }

        /* Corpo Split */
        .ni-body {
          display: flex;
          flex: 1;
          overflow: hidden;
        }
        .ni-list {
          width: 45%;
          border-right: 1px solid #334155;
          overflow-y: auto;
          -webkit-overflow-scrolling: touch;
        }
        .ni-detail {
          width: 55%;
          display: flex;
          flex-direction: column;
          overflow: hidden;
          background: #0b1120;
        }
        @media (max-width: 680px) {
          .ni-body { flex-direction: column; }
          .ni-list { width: 100%; height: 45%; border-right: none; border-bottom: 1px solid #334155; }
          .ni-detail { width: 100%; height: 55%; }
        }

        /* Linhas da Lista */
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
        .ni-badge-kind {
          font-size: 9px;
          padding: 1px 4px;
          border-radius: 4px;
          font-weight: 700;
          background: #334155;
        }
        .kind-FETCH { background: #0369a1; color: #e0f2fe; }
        .kind-XHR { background: #6d28d9; color: #ede9fe; }
        .kind-WS { background: #047857; color: #d1fae5; }
        .kind-BEACON { background: #b45309; color: #fef3c7; }
        .kind-PERF { background: #475569; color: #f1f5f9; }

        .ni-method { font-weight: 700; min-width: 38px; color: #cbd5e1; }
        .ni-status { font-weight: 700; min-width: 32px; }
        .st-ok { color: #4ade80; }
        .st-err { color: #f87171; }
        .st-warn { color: #facc15; }
        .st-info { color: #38bdf8; }

        .ni-url {
          flex: 1;
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
          color: #e2e8f0;
        }
        .ni-time { color: #94a3b8; font-size: 10px; }
        .ni-empty { padding: 20px; text-align: center; color: #64748b; }

        /* Detalhes */
        .ni-detail-header {
          padding: 8px 10px;
          background: #1e293b;
          border-bottom: 1px solid #334155;
          display: flex;
          flex-direction: column;
          gap: 6px;
        }
        .ni-detail-url {
          word-break: break-all;
          font-weight: 600;
          color: #93c5fd;
          font-size: 11px;
        }
        .ni-detail-actions { display: flex; gap: 6px; flex-wrap: wrap; }
        .ni-detail-body {
          flex: 1;
          overflow-y: auto;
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
          color: #a7f3d0;
          max-height: 240px;
          overflow-y: auto;
        }
      </style>

      <div class="ni-fab" id="ni-fab" title="Arraste verticalmente ou clique para abrir">
        <span class="ni-icon">📡</span>
        <span>NET</span>
        <span class="ni-count">0</span>
      </div>

      <div class="ni-panel" id="ni-panel">
        <div class="ni-toolbar">
          <span class="ni-title">📡 NetInspector</span>
          <input type="text" class="ni-input" id="ni-search" placeholder="Filtrar URL, request ou response..." />
          <select class="ni-select" id="ni-type">
            <option value="ALL">Todos</option>
            <option value="FETCH">Fetch</option>
            <option value="XHR">XHR</option>
            <option value="WS">WebSocket</option>
            <option value="BEACON">Beacon</option>
            <option value="PERF">Perf/SW</option>
          </select>
          <button class="ni-btn ni-btn-danger" id="ni-clear">Limpar</button>
          <button class="ni-btn" id="ni-close">✕</button>
        </div>
        <div class="ni-body">
          <div class="ni-list" id="ni-list"></div>
          <div class="ni-detail" id="ni-detail">
            <div class="ni-empty">Selecione uma requisição à esquerda para ver headers, request e response.</div>
          </div>
        </div>
      </div>
    `;

    badgeEl = shadowRoot.getElementById('ni-fab');
    panelEl = shadowRoot.getElementById('ni-panel');
    listContainer = shadowRoot.getElementById('ni-list');
    detailContainer = shadowRoot.getElementById('ni-detail');

    // ==========================================================================
    // DRAG UNIVERSAL (POINTER + TOUCH + MOUSE) PARA SAFARI MACOS E IOS
    // ==========================================================================
    let isDragging = false;
    let hasMoved = false;
    let startY = 0;
    let startTop = 0;

    const onDragStart = (clientY) => {
      isDragging = true;
      hasMoved = false;
      startY = clientY;
      const rect = badgeEl.getBoundingClientRect();
      startTop = rect.top;
    };

    const onDragMove = (clientY) => {
      if (!isDragging) return;
      const deltaY = clientY - startY;
      if (Math.abs(deltaY) > 4) hasMoved = true;
      if (!hasMoved) return;

      const maxTop = window.innerHeight - badgeEl.offsetHeight - 8;
      const nextTop = Math.max(8, Math.min(maxTop, startTop + deltaY));
      badgeEl.style.top = nextTop + 'px';
    };

    const onDragEnd = () => {
      if (!isDragging) return;
      isDragging = false;
      if (!hasMoved) {
        togglePanel();
      }
    };

    // Suporte Pointer Events (Safari 13+ macOS/iOS e Chrome/Firefox)
    badgeEl.addEventListener('pointerdown', (e) => {
      badgeEl.setPointerCapture(e.pointerId);
      onDragStart(e.clientY);
    });
    badgeEl.addEventListener('pointermove', (e) => onDragMove(e.clientY));
    badgeEl.addEventListener('pointerup', onDragEnd);
    badgeEl.addEventListener('pointercancel', () => { isDragging = false; });

    // Fallback Touch Events para Safari iOS antigo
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
      if (isPanelOpen) renderList();
    }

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

  // Monta a UI assim que o DOM estiver pronto (enquanto os hooks já rodam desde document-start)
  if (document.body || document.documentElement) {
    mountUI();
  }
  window.addEventListener('DOMContentLoaded', mountUI);
  // Garante remontagem caso frameworks SPA (Next.js/React/Vue) substituam o <body>
  const bodyObserver = new MutationObserver(() => {
    if (!document.getElementById('__ni-host') && (document.body || document.documentElement)) {
      mountUI();
    }
  });
  bodyObserver.observe(document.documentElement, { childList: true });
})();
