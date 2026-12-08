export type PatchedDomMethod =
  | 'document.querySelector'
  | 'document.querySelectorAll'
  | 'document.getElementById'
  | 'document.getElementsByClassName'
  | 'document.getElementsByTagName'
  | 'document.getElementsByName'
  | 'Element.querySelector'
  | 'Element.querySelectorAll'
  | 'Element.getElementsByClassName'
  | 'Element.getElementsByTagName'
  | 'Element.closest'
  | 'ShadowRoot.querySelector'
  | 'ShadowRoot.querySelectorAll';

export interface ElementNotFoundDetail {
  method: PatchedDomMethod;
  selector: string;
  context?: Element | ShadowRoot;
  caller?: string;
  /** Preenchido caso o seletor tenha lançado uma exceção (ex: DOMException SyntaxError) */
  error?: unknown;
  /** Quantas vezes essa mesma combinação (método + seletor) falhou na sessão */
  occurrences: number;
  timestamp: number;
}

export interface PatchDomQueriesOptions {
  /** Nome do evento disparado no window. Padrão: 'dom:element-not-found' */
  eventName?: string;
  /** Lista de seletores (string exata ou RegExp) ou função que retorna true para ignorar */
  ignoreSelectors?: Array<string | RegExp> | ((selector: string, method: PatchedDomMethod) => boolean);
  /** Ignora chamadas originadas em node_modules, CDNs ou extensões. Padrão: true */
  ignoreThirdParty?: boolean;
  /** Padrões adicionais de arquivos/paths na stack trace para ignorar */
  ignoreStackPatterns?: Array<string | RegExp>;
  /** Filtro final customizado antes de disparar o evento */
  shouldReport?: (detail: Omit<ElementNotFoundDetail, 'timestamp'>) => boolean;
  /** Janela de tempo (ms) para deduplicar eventos idênticos (método + seletor). Padrão: 5000 (0 desativa) */
  dedupeWindowMs?: number;
  /** Máximo de eventos disparados por segundo para evitar tempestade de eventos. Padrão: 20 */
  maxEventsPerSecond?: number;
  /** Se true, captura SyntaxError em seletores inválidos, dispara o evento e relança o erro. Padrão: true */
  captureSyntaxErrors?: boolean;
}

export interface DomPatchController {
  /** Restaura todos os métodos nativos do DOM */
  restore: () => void;
  /** Pausa temporariamente o disparo de eventos */
  pause: () => void;
  /** Retoma o disparo de eventos */
  resume: () => void;
  /** Retorna um mapa com a contagem acumulada de falhas por "método::seletor" */
  getStats: () => ReadonlyMap<string, number>;
  /** Limpa o histórico de deduplicação e estatísticas */
  clearStats: () => void;
}

declare global {
  interface WindowEventMap {
    'dom:element-not-found': CustomEvent<ElementNotFoundDetail>;
  }
}

const DEFAULT_THIRD_PARTY_PATTERNS = [
  /node_modules/,
  /chrome-extension:\/\//,
  /moz-extension:\/\//,
  /safari-extension:\/\//,
  /unpkg\.com/,
  /jsdelivr\.net/,
  /cdnjs\.cloudflare\.com/,
];

function inspectCaller(
  ignoreThirdParty: boolean,
  customPatterns: Array<string | RegExp>
): { ignored: boolean; caller?: string } {
  const stack = new Error().stack;
  if (!stack) return { ignored: false };

  const frames = stack
    .split('\n')
    .slice(1)
    .map((line) => line.trim())
    .filter(
      (line) =>
        !line.includes('inspectCaller') &&
        !line.includes('dispatchNotFound') &&
        !line.includes('patchDomQueries')
    );

  const caller = frames[0];
  if (!caller) return { ignored: false };

  const patternsToCheck = [
    ...(ignoreThirdParty ? DEFAULT_THIRD_PARTY_PATTERNS : []),
    ...customPatterns,
  ];

  const relevantFrames = frames.slice(0, 3).join('\n');
  const isIgnored = patternsToCheck.some((pattern) =>
    typeof pattern === 'string' ? relevantFrames.includes(pattern) : pattern.test(relevantFrames)
  );

  return { ignored: isIgnored, caller };
}

function isSelectorIgnored(
  selector: string,
  method: PatchedDomMethod,
  ignoreSelectors?: PatchDomQueriesOptions['ignoreSelectors']
): boolean {
  if (!ignoreSelectors) return false;
  if (typeof ignoreSelectors === 'function') {
    return ignoreSelectors(selector, method);
  }
  return ignoreSelectors.some((rule) =>
    typeof rule === 'string' ? selector === rule : rule.test(selector)
  );
}

/**
 * Aplica monkey patch resiliente nos métodos de busca do DOM.
 * Inclui proteção contra recursão, deduplicação, rate limiting e captura de seletores inválidos.
 */
export function patchDomQueries(options: PatchDomQueriesOptions = {}): DomPatchController {
  const noopController: DomPatchController = {
    restore: () => {},
    pause: () => {},
    resume: () => {},
    getStats: () => new Map(),
    clearStats: () => {},
  };

  if (typeof window === 'undefined' || (window as any).__domQueriesController) {
    return (window as any).__domQueriesController ?? noopController;
  }

  const {
    eventName = 'dom:element-not-found',
    ignoreSelectors,
    ignoreThirdParty = true,
    ignoreStackPatterns = [],
    shouldReport,
    dedupeWindowMs = 5000,
    maxEventsPerSecond = 20,
    captureSyntaxErrors = true,
  } = options;

  let isPaused = false;
  let isDispatching = false; // Guard contra recursão infinita
  const occurrencesMap = new Map<string, number>();
  const lastDispatchedMap = new Map<string, number>();
  const recentTimestamps: number[] = [];

  // Referências originais
  const originals = {
    docQuerySelector: Document.prototype.querySelector,
    docQuerySelectorAll: Document.prototype.querySelectorAll,
    docGetElementById: Document.prototype.getElementById,
    docGetElementsByClassName: Document.prototype.getElementsByClassName,
    docGetElementsByTagName: Document.prototype.getElementsByTagName,
    docGetElementsByName: Document.prototype.getElementsByName,
    elQuerySelector: Element.prototype.querySelector,
    elQuerySelectorAll: Element.prototype.querySelectorAll,
    elGetElementsByClassName: Element.prototype.getElementsByClassName,
    elGetElementsByTagName: Element.prototype.getElementsByTagName,
    elClosest: Element.prototype.closest,
    shadowQuerySelector: typeof ShadowRoot !== 'undefined' ? ShadowRoot.prototype.querySelector : undefined,
    shadowQuerySelectorAll: typeof ShadowRoot !== 'undefined' ? ShadowRoot.prototype.querySelectorAll : undefined,
  };

  const dispatchNotFound = (
    baseDetail: Omit<ElementNotFoundDetail, 'timestamp' | 'caller' | 'occurrences'>
  ) => {
    if (isPaused || isDispatching) return;

    const now = Date.now();
    const key = `${baseDetail.method}::${baseDetail.selector}`;
    const occurrences = (occurrencesMap.get(key) ?? 0) + 1;
    occurrencesMap.set(key, occurrences);

    // 1. Deduplicação por janela de tempo (ignora se for erro de sintaxe, pois são críticos)
    if (!baseDetail.error && dedupeWindowMs > 0) {
      const lastTime = lastDispatchedMap.get(key);
      if (lastTime && now - lastTime < dedupeWindowMs) {
        return;
      }
    }

    // 2. Rate limiting global por segundo
    while (recentTimestamps.length > 0 && now - recentTimestamps[0] > 1000) {
      recentTimestamps.shift();
    }
    if (recentTimestamps.length >= maxEventsPerSecond) {
      return;
    }

    // 3. Filtro rápido por seletor
    if (isSelectorIgnored(baseDetail.selector, baseDetail.method, ignoreSelectors)) {
      return;
    }

    // 4. Filtro de stack trace (terceiros / extensões)
    const { ignored, caller } = inspectCaller(ignoreThirdParty, ignoreStackPatterns);
    if (ignored) {
      return;
    }

    isDispatching = true;
    try {
      const detailWithoutTimestamp: Omit<ElementNotFoundDetail, 'timestamp'> = {
        ...baseDetail,
        caller,
        occurrences,
      };

      // 5. Filtro final customizado
      if (shouldReport && !shouldReport(detailWithoutTimestamp)) {
        return;
      }

      lastDispatchedMap.set(key, now);
      recentTimestamps.push(now);

      window.dispatchEvent(
        new CustomEvent<ElementNotFoundDetail>(eventName, {
          detail: {
            ...detailWithoutTimestamp,
            timestamp: now,
          },
          bubbles: true,
        })
      );
    } finally {
      isDispatching = false;
    }
  };

  // Helper genérico para encapsular execução, checagem de vazio e SyntaxError
  function wrapQuery<TArgs extends [string, ...unknown[]], TReturn>(
    method: PatchedDomMethod,
    originalFn: (...args: TArgs) => TReturn,
    isEmpty: (res: NoInfer<TReturn>) => boolean,
    includeContext: boolean
  ) {
    return function (this: any, ...args: TArgs): TReturn {
      const selector = String(args[0]);
      const context = includeContext ? (this as Element | ShadowRoot) : undefined;

      try {
        const result = originalFn.apply(this, args);
        if (isEmpty(result)) {
          dispatchNotFound({ method, selector, context });
        }
        return result;
      } catch (error) {
        if (captureSyntaxErrors) {
          dispatchNotFound({ method, selector, context, error });
        }
        throw error;
      }
    };
  }

  const isNullish = (res: unknown) => !res;
  const isEmptyCollection = (res: { length: number }) => res.length === 0;

  // --- Aplicação dos Patches ---

  Document.prototype.querySelector = wrapQuery(
    'document.querySelector',
    originals.docQuerySelector,
    isNullish,
    false
  ) as typeof Document.prototype.querySelector;

  Document.prototype.querySelectorAll = wrapQuery(
    'document.querySelectorAll',
    originals.docQuerySelectorAll,
    isEmptyCollection,
    false
  ) as typeof Document.prototype.querySelectorAll;

  Document.prototype.getElementById = wrapQuery(
    'document.getElementById',
    originals.docGetElementById,
    isNullish,
    false
  );

  Document.prototype.getElementsByClassName = wrapQuery(
    'document.getElementsByClassName',
    originals.docGetElementsByClassName,
    isEmptyCollection,
    false
  );

  Document.prototype.getElementsByTagName = wrapQuery(
    'document.getElementsByTagName',
    originals.docGetElementsByTagName,
    isEmptyCollection,
    false
  ) as typeof Document.prototype.getElementsByTagName;

  Document.prototype.getElementsByName = wrapQuery(
    'document.getElementsByName',
    originals.docGetElementsByName,
    isEmptyCollection,
    false
  );

  Element.prototype.querySelector = wrapQuery(
    'Element.querySelector',
    originals.elQuerySelector,
    isNullish,
    true
  ) as typeof Element.prototype.querySelector;

  Element.prototype.querySelectorAll = wrapQuery(
    'Element.querySelectorAll',
    originals.elQuerySelectorAll,
    isEmptyCollection,
    true
  ) as typeof Element.prototype.querySelectorAll;

  Element.prototype.getElementsByClassName = wrapQuery(
    'Element.getElementsByClassName',
    originals.elGetElementsByClassName,
    isEmptyCollection,
    true
  );

  Element.prototype.getElementsByTagName = wrapQuery(
    'Element.getElementsByTagName',
    originals.elGetElementsByTagName,
    isEmptyCollection,
    true
  ) as typeof Element.prototype.getElementsByTagName;

  Element.prototype.closest = wrapQuery(
    'Element.closest',
    originals.elClosest,
    isNullish,
    true
  ) as typeof Element.prototype.closest;

  if (typeof ShadowRoot !== 'undefined' && originals.shadowQuerySelector && originals.shadowQuerySelectorAll) {
    ShadowRoot.prototype.querySelector = wrapQuery(
      'ShadowRoot.querySelector',
      originals.shadowQuerySelector,
      isNullish,
      true
    ) as typeof ShadowRoot.prototype.querySelector;

    ShadowRoot.prototype.querySelectorAll = wrapQuery(
      'ShadowRoot.querySelectorAll',
      originals.shadowQuerySelectorAll,
      isEmptyCollection,
      true
    ) as typeof ShadowRoot.prototype.querySelectorAll;
  }

  const controller: DomPatchController = {
    restore: () => {
      Document.prototype.querySelector = originals.docQuerySelector;
      Document.prototype.querySelectorAll = originals.docQuerySelectorAll;
      Document.prototype.getElementById = originals.docGetElementById;
      Document.prototype.getElementsByClassName = originals.docGetElementsByClassName;
      Document.prototype.getElementsByTagName = originals.docGetElementsByTagName;
      Document.prototype.getElementsByName = originals.docGetElementsByName;
      Element.prototype.querySelector = originals.elQuerySelector;
      Element.prototype.querySelectorAll = originals.elQuerySelectorAll;
      Element.prototype.getElementsByClassName = originals.elGetElementsByClassName;
      Element.prototype.getElementsByTagName = originals.elGetElementsByTagName;
      Element.prototype.closest = originals.elClosest;

      if (typeof ShadowRoot !== 'undefined' && originals.shadowQuerySelector && originals.shadowQuerySelectorAll) {
        ShadowRoot.prototype.querySelector = originals.shadowQuerySelector;
        ShadowRoot.prototype.querySelectorAll = originals.shadowQuerySelectorAll;
      }

      delete (window as any).__domQueriesController;
    },
    pause: () => {
      isPaused = true;
    },
    resume: () => {
      isPaused = false;
    },
    getStats: () => new Map(occurrencesMap),
    clearStats: () => {
      occurrencesMap.clear();
      lastDispatchedMap.clear();
    },
  };

  (window as any).__domQueriesController = controller;
  return controller;
}


////// INIT

const domMonitor = patchDomQueries({
  dedupeWindowMs: 10_000, // Agrupa falhas repetidas do mesmo seletor a cada 10s
  maxEventsPerSecond: 15,
  ignoreSelectors: [/^\[data-optional/],
});

window.addEventListener('dom:element-not-found', ({ detail }) => {
  if (detail.error) {
    console.error(`[DOM SyntaxError] Seletor inválido "${detail.selector}" em ${detail.method}`, detail.error);
    return;
  }

  console.warn(
    `[DOM Miss #${detail.occurrences}] ${detail.method}("${detail.selector}")`,
    detail.caller
  );
});

// Durante operações ruidosas conhecidas (ex: hidratação inicial ou teardown):
//domMonitor.pause();
// ...
//domMonitor.resume();

// Inspeção sob demanda no console ou antes de descarregar a página:
//console.table(Array.from(domMonitor.getStats().entries()));

