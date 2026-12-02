import { createRequire } from "node:module";
import { createHash } from "node:crypto";

// Load TypeScript directly in Node instead of bundling its CommonJS export
// through Vite config / Rolldown interop.
const require = createRequire(import.meta.url);
const ts = require("typescript");

// The same module is transformed once per execution world and once per
// target (~24 full builds). Results are deterministic per (id, source), so
// cache them process-wide; plugin instances are recreated per Vite build.
const TRANSFORM_CACHE_KEY = Symbol.for("rod.runtimeHelpers.transformCacheV1");
const TRANSFORM_CACHE_LIMIT = 8192;

function transformCache() {
  let cache = globalThis[TRANSFORM_CACHE_KEY];
  if (!(cache instanceof Map)) {
    cache = new Map();
    globalThis[TRANSFORM_CACHE_KEY] = cache;
  }
  return cache;
}

function cacheKey(id, code) {
  return id + "\0" + createHash("sha1").update(code).digest("hex");
}

/*
================================================================================
SUMÁRIO DO PLUGIN: userscripts-cf:runtime-helpers
================================================================================
Plugin Vite/Rollup (fase "pre") que reescreve a AST via TypeScript para isolar,
virtualizar e instrumentar chamadas de runtime dentro de userscripts:

1. Rastreamento de contexto (ctx / context):
   Identifica funções cujo primeiro parâmetro seja `ctx` ou `context` e propaga
   esse vínculo pelos escopos internos, respeitando sombreamento de variáveis
   (let/const/var/parâmetros/imports) e a diretiva `@keep`.

2. Resolução de helpers em tempo de build:
   - `useContext()` / `useRuntime()` -> `ctx`
   - `useRuntimeWorld()` -> `ctx.events.shared`
   - Lança erro de build se algum desses helpers for chamado fora de um escopo
     com `ctx`/`context` (exceto se marcado com `@keep`).

3. Virtualização de APIs globais, DOM e eventos:
   - `fetch(...)` / `window.fetch(...)` -> `ctx.http.fetch(...)`
   - `document.querySelector` / `querySelectorAll` / `getElementById` -> `ctx.dom.<método>`
   - `el.querySelector` / `querySelectorAll` / `closest` (em variáveis tipadas ou
     inferidas como elementos DOM) -> `ctx.dom.scope(el).<método>`
   - `addEventListener` / `removeEventListener` (em window, document ou elementos
     rastreados) -> `ctx.events.dom.add.bind(null, target)` (ou `.remove.bind(...)`)

4. Reescrita de APIs Greasemonkey / Tampermonkey:
   - `GM` -> `ctx.gm.modern`
   - `GM_*` (ex: `GM_getValue`) -> `ctx.gm.legacy.getValue`

5. Telemetria de DOM residual (`__rodLocalDomProbe`):
   Em `src/userscripts/<owner>/...`, chamadas diretas restantes a
   `document.querySelector`, `querySelectorAll` ou `getElementById` com string
   literal fora de um `ctx` são envolvidas em `__rodLocalDomProbe(...)`, com o
   import injetado no topo do arquivo.

6. Transpilação JSX/TSX e Cache:
   Converte `.jsx`/`.tsx` para JS (React automatic runtime, ES2022) e armazena
   os resultados em cache global em memória indexado por `(id + sha1(code))`.

================================================================================
EXEMPLOS DE INPUT E OUTPUT
================================================================================

--- Exemplo 1: Função com `ctx` (Hooks, fetch, DOM, Eventos e GM_*) ---

Input (src/userscripts/meu-script/main.ts):
  export function init(ctx) {
    const runtime = useRuntime();
    const shared = useRuntimeWorld();

    const btn = document.querySelector("#salvar");
    const icon = btn.querySelector(".icon");

    btn.addEventListener("click", async () => {
      const token = await GM_getValue("token");
      const info = await GM.info;
      await fetch("/api/save", { headers: { Authorization: token } });
    });

    // @keep
    fetch("/api/bypass");
  }

Output:
  export function init(ctx) {
    const runtime = ctx;
    const shared = ctx.events.shared;

    const btn = ctx.dom.querySelector("#salvar");
    const icon = ctx.dom.scope(btn).querySelector(".icon");

    ctx.events.dom.add.bind(null, btn)("click", async () => {
      const token = await ctx.gm.legacy.getValue("token");
      const info = await ctx.gm.modern.info;
      await ctx.http.fetch("/api/save", { headers: { Authorization: token } });
    });

    // @keep
    fetch("/api/bypass");
  }

--- Exemplo 2: Chamada DOM fora de `ctx` (Instrumentação com Probe) ---

Input (src/userscripts/meu-script/fallback.ts):
  export function getHeader() {
    return document.querySelector("header.main");
  }

Output:
  import { probeLocalDom as __rodLocalDomProbe } from "@/runtime/local-dom-probe.js";
  export function getHeader() {
    return __rodLocalDomProbe(() => document.querySelector("header.main"), "querySelector", "header.main", "meu-script", "userscripts/meu-script/fallback.ts:2");
  }

--- Exemplo 3: Arquivo `.tsx` com JSX ---

Input (src/userscripts/meu-script/widget.tsx):
  export function renderBadge(context) {
    return <div className="badge">{useContext().id}</div>;
  }

Output:
  import { jsx as _jsx } from "react/jsx-runtime";
  export function renderBadge(context) {
    return _jsx("div", { className: "badge", children: context.id });
  }

--- Exemplo 4: Erro de build (helper sem contexto) ---

Input (src/shared/helper.ts):
  export function getConfig() {
    return useContext().config;
  }

Output (Build Error):
  Error: Unbound useContext() in src/shared/helper.ts:2:10. Move the call into init(ctx) or pass context explicitly to this module.
================================================================================
*/
export function runtimeHelpers() {
  return {
    name: "userscripts-cf:runtime-helpers",
    enforce: "pre",
    transform(code, id) {
      if (!/\.[cm]?[jt]sx?(?:\?.*)?$/.test(id) || /node_modules|\/vendor\//.test(id)) return null;
      const kind = /\.tsx(?:\?|$)/.test(id)
        ? ts.ScriptKind.TSX
        : /\.jsx(?:\?|$)/.test(id)
          ? ts.ScriptKind.JSX
          : ts.ScriptKind.TS;
      if (id.startsWith("\\0") || id.startsWith("\u0000")) return null;
      const cache = transformCache();
      const key = cacheKey(id, code);
      if (cache.has(key)) return cache.get(key);
      const remember = (value) => {
        cache.set(key, value);
        if (cache.size > TRANSFORM_CACHE_LIMIT) cache.clear();
        return value;
      };
      const source = ts.createSourceFile(id, code, ts.ScriptTarget.Latest, true, kind);
      const edits = [];
      // Scope scans are pure functions of the AST node; memoize them because
      // walk/checkUnresolved query the same nodes repeatedly.
      const bindingsCache = new WeakMap();
      const elementsCache = new WeakMap();
      const keepCache = new WeakMap();
      const computeKeep = (node) => {
        const ranges = ts.getLeadingCommentRanges(code, node.getFullStart()) ?? [];
        if (ranges.some((r) => /@keep\b/.test(code.slice(r.pos, r.end)))) return true;
        const start = node.getStart(source);
        const lineStart = code.lastIndexOf("\n", start - 1) + 1;
        const lineEnd = code.indexOf("\n", node.end);
        const trailing = code.slice(node.end, lineEnd < 0 ? code.length : lineEnd);
        return (
          /\/\/[^\n]*@keep\b/.test(code.slice(lineStart, start)) || /^\s*\/\/[^\n]*@keep\b/.test(trailing)
        );
      };
      const keep = (node) => {
        let value = keepCache.get(node);
        if (value === undefined) {
          value = computeKeep(node);
          keepCache.set(node, value);
        }
        return value;
      };
      // Collect declarations before visiting expressions: let/const/var and function
      // declarations shadow globals even when declared later in the scope.
      function bindings(node) {
        const cachedBindings = bindingsCache.get(node);
        if (cachedBindings !== undefined) return cachedBindings;
        const names = new Set();
        const add = (name) => {
          if (ts.isIdentifier(name)) names.add(name.text);
          else if (ts.isObjectBindingPattern(name) || ts.isArrayBindingPattern(name)) {
            for (const element of name.elements) {
              if (ts.isBindingElement(element)) add(element.name);
            }
          }
        };
        if (ts.isSourceFile(node)) {
          for (const statement of node.statements) {
            if (ts.isImportDeclaration(statement) && statement.importClause) {
              const clause = statement.importClause;
              if (clause.name) names.add(clause.name.text);
              if (clause.namedBindings) {
                if (ts.isNamespaceImport(clause.namedBindings)) names.add(clause.namedBindings.name.text);
                else for (const specifier of clause.namedBindings.elements) names.add(specifier.name.text);
              }
            }
            if (ts.isImportEqualsDeclaration(statement)) names.add(statement.name.text);
          }
        }
        if (ts.isFunctionLike(node)) {
          for (const param of node.parameters) add(param.name);
          if (node.name && ts.isIdentifier(node.name)) names.add(node.name.text);
        }
        const collect = (child) => {
          if (ts.isVariableDeclaration(child)) add(child.name);
          if ((ts.isFunctionDeclaration(child) || ts.isClassDeclaration(child)) && child.name)
            add(child.name);
          // Do not cross lexical scope boundaries.
          if (child !== node && (ts.isFunctionLike(child) || ts.isBlock(child) || ts.isClassLike(child)))
            return;
          ts.forEachChild(child, collect);
        };
        if (ts.isSourceFile(node) || ts.isBlock(node) || ts.isFunctionLike(node)) {
          ts.forEachChild(node, collect);
        }
        bindingsCache.set(node, names);
        return names;
      }
      // Infer only direct DOM element bindings, never arbitrary duck-typed objects.
      function elementBindings(node) {
        const cachedElements = elementsCache.get(node);
        if (cachedElements !== undefined) return cachedElements;
        const names = new Set();
        if (ts.isFunctionLike(node)) {
          for (const parameter of node.parameters) {
            const declared = parameter.type?.getText(source) ?? "";
            if (
              ts.isIdentifier(parameter.name) &&
              /^(?:HTMLElement|Element|SVGElement|HTML\w+Element)(?:\s*\|\s*null)?$/.test(declared)
            ) {
              names.add(parameter.name.text);
            }
          }
        }
        const visit = (child) => {
          if (ts.isVariableDeclaration(child) && ts.isIdentifier(child.name)) {
            const initializer = child.initializer;
            const declared = child.type?.getText(source) ?? "";
            const fromQuery =
              initializer &&
              ts.isCallExpression(initializer) &&
              ts.isPropertyAccessExpression(initializer.expression) &&
              ["querySelector", "getElementById", "createElement"].includes(
                initializer.expression.name.text,
              ) &&
              ts.isIdentifier(initializer.expression.expression) &&
              initializer.expression.expression.text === "document";
            if (
              fromQuery ||
              /^(?:HTMLElement|Element|SVGElement|HTML\w+Element)(?:\s*\|\s*null)?$/.test(declared)
            ) {
              names.add(child.name.text);
            }
          }
          if (child !== node && (ts.isFunctionLike(child) || ts.isBlock(child))) return;
          ts.forEachChild(child, visit);
        };
        ts.forEachChild(node, visit);
        elementsCache.set(node, names);
        return names;
      }
      function walk(node, contextName, shadowed = new Set(), blocked = false, elements = new Set()) {
        if (ts.isFunctionLike(node)) {
          const first = node.parameters?.[0];
          const explicit = first && ts.isIdentifier(first.name) && /^(ctx|context)$/.test(first.name.text);
          const local = bindings(node);
          const next = explicit ? first.name.text : local.has(contextName) ? null : contextName;
          const scope = new Set([...shadowed, ...local]);
          if (explicit) scope.delete(first.name.text);
          ts.forEachChild(node, (child) =>
            walk(child, next, scope, blocked || keep(node), new Set([...elements, ...elementBindings(node)])),
          );
          return;
        }
        if (ts.isBlock(node) || ts.isSourceFile(node)) {
          const scope = new Set([...shadowed, ...bindings(node)]);
          ts.forEachChild(node, (child) =>
            walk(
              child,
              contextName,
              scope,
              blocked || keep(node),
              new Set([...elements, ...elementBindings(node)]),
            ),
          );
          return;
        }
        if (
          contextName &&
          !shadowed.has(contextName) &&
          !blocked &&
          ts.isCallExpression(node) &&
          !keep(node)
        ) {
          const callee = node.expression;
          // Runtime helper calls are resolved at build time against the
          // nearest explicit init(ctx) binding. The call expression itself
          // is replaced, so destructuring, aliases and nested patterns work
          // without additional AST rewrites.
          if (
            ts.isIdentifier(callee) &&
            ["useContext", "useRuntime", "useRuntimeWorld"].includes(callee.text) &&
            !shadowed.has(callee.text) &&
            node.arguments.length === 0
          ) {
            edits.push({
              start: node.getStart(source),
              end: node.end,
              value: callee.text === "useRuntimeWorld" ? contextName + ".events.shared" : contextName,
            });
            return;
          }
          let replacement;
          if (ts.isIdentifier(callee) && callee.text === "fetch" && !shadowed.has("fetch")) {
            replacement = contextName + ".http.fetch";
          }
          // Preserve the native EventTarget operation, while tracking lifecycle
          // only for explicit window/document targets. Unknown receivers remain untouched.
          if (
            ts.isPropertyAccessExpression(callee) &&
            ["addEventListener", "removeEventListener"].includes(callee.name.text) &&
            ts.isIdentifier(callee.expression) &&
            (["window", "document"].includes(callee.expression.text) ||
              elements.has(callee.expression.text)) &&
            (!shadowed.has(callee.expression.text) || elements.has(callee.expression.text))
          ) {
            const operation = callee.name.text === "addEventListener" ? "add" : "remove";
            replacement =
              contextName + ".events.dom." + operation + ".bind(null, " + callee.expression.text + ")";
          }
          if (
            !replacement &&
            ts.isPropertyAccessExpression(callee) &&
            !node.questionDotToken &&
            !callee.questionDotToken &&
            !(callee.flags & ts.NodeFlags.OptionalChain)
          ) {
            const receiver = callee.expression;
            const method = callee.name.text;
            if (ts.isIdentifier(receiver)) {
              if (
                elements.has(receiver.text) &&
                (method === "querySelector" || method === "querySelectorAll" || method === "closest")
              ) {
                replacement = contextName + ".dom.scope(" + receiver.text + ")." + method;
              }
              if (
                !shadowed.has(receiver.text) &&
                receiver.text === "document" &&
                ["querySelector", "getElementById"].includes(method)
              )
                replacement = contextName + ".dom." + method;
              if (
                !shadowed.has(receiver.text) &&
                receiver.text === "document" &&
                method === "querySelectorAll"
              )
                replacement = contextName + ".dom.querySelectorAll";
              if (!shadowed.has(receiver.text) && receiver.text === "window" && method === "fetch")
                replacement = contextName + ".http.fetch";
            }
          }
          if (replacement)
            edits.push({ start: callee.getStart(source), end: callee.end, value: replacement });
        }
        // Rewrite GM references as well as calls, including optional chaining and aliases.
        // Avoid declarations, property keys and shorthand object members.
        if (contextName && !shadowed.has(contextName) && !blocked && !keep(node)) {
          if (
            ts.isIdentifier(node) &&
            !shadowed.has(node.text) &&
            (node.text === "GM" || /^GM_[A-Za-z][A-Za-z0-9_]*$/.test(node.text))
          ) {
            const parent = node.parent;
            const isName =
              (ts.isVariableDeclaration(parent) ||
                ts.isParameter(parent) ||
                ts.isFunctionDeclaration(parent) ||
                ts.isClassDeclaration(parent) ||
                ts.isImportSpecifier(parent) ||
                ts.isPropertyAssignment(parent) ||
                ts.isPropertyAccessExpression(parent) ||
                ts.isMethodDeclaration(parent) ||
                ts.isPropertyDeclaration(parent) ||
                ts.isBindingElement(parent)) &&
              parent.name === node;
            const isShorthand = ts.isShorthandPropertyAssignment(parent);
            const isDeclaration = ts.isImportClause(parent) || ts.isNamespaceImport(parent);
            if (!isName && !isShorthand && !isDeclaration) {
              edits.push({
                start: node.getStart(source),
                end: node.end,
                value:
                  node.text === "GM"
                    ? contextName + ".gm.modern"
                    : contextName + ".gm.legacy." + node.text.slice(3),
              });
            }
          }
        }
        ts.forEachChild(node, (child) => walk(child, contextName, shadowed, blocked || keep(node), elements));
      }
      walk(source, null);
      // Instrument remaining direct DOM calls in owned userscript modules.
      // Wrap the result, not the receiver, preserving native this and optional chains.
      const owner = id.replaceAll("\\", "/").match(/\/src\/userscripts\/([^/]+)\//)?.[1];
      let needsProbe = false;
      if (owner) {
        const scan = (node, shadowed = new Set(), blocked = false) => {
          const scope = new Set([...shadowed, ...bindings(node)]);
          if (blocked || keep(node)) return;
          if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
            const callee = node.expression;
            const method = callee.name.text;
            const receiver = callee.expression;
            if (
              ["querySelector", "querySelectorAll", "getElementById"].includes(method) &&
              ts.isIdentifier(receiver) &&
              receiver.text === "document" &&
              !scope.has("document") &&
              !node.questionDotToken &&
              !callee.questionDotToken &&
              node.arguments.length === 1 &&
              ts.isStringLiteral(node.arguments[0]) &&
              !edits.some((e) => e.start < node.end && e.end > node.getStart(source))
            ) {
              const pos = source.getLineAndCharacterOfPosition(node.getStart(source));
              const selector = node.arguments[0].text;
              edits.push({
                start: node.getStart(source),
                end: node.getStart(source),
                value: "__rodLocalDomProbe(() => ",
              });
              edits.push({
                start: node.end,
                end: node.end,
                value:
                  ", " +
                  JSON.stringify(method) +
                  ", " +
                  JSON.stringify(selector) +
                  ", " +
                  JSON.stringify(owner) +
                  ", " +
                  JSON.stringify(id.replaceAll("\\", "/").split("/src/").pop() + ":" + (pos.line + 1)) +
                  ")",
              });
              needsProbe = true;
            }
          }
          ts.forEachChild(node, (child) => scan(child, scope, false));
        };
        scan(source);
      }
      // Reject unresolved free helper calls. A shared module without an
      // explicit context cannot safely guess which userscript owns it.
      const covered = (node) =>
        edits.some((edit) => edit.start <= node.getStart(source) && edit.end >= node.end);
      const checkUnresolved = (node, shadowed = new Set()) => {
        const scope = new Set([...shadowed, ...bindings(node)]);
        if (
          ts.isCallExpression(node) &&
          ts.isIdentifier(node.expression) &&
          ["useContext", "useRuntime", "useRuntimeWorld"].includes(node.expression.text) &&
          !scope.has(node.expression.text) &&
          !covered(node) &&
          !keep(node)
        ) {
          const pos = source.getLineAndCharacterOfPosition(node.getStart(source));
          const fail =
            typeof this?.error === "function"
              ? this.error.bind(this)
              : (message) => {
                  throw new Error(message);
                };
          fail(
            `Unbound ${node.expression.text}() in ${id}:${pos.line + 1}:${pos.character + 1}. Move the call into init(ctx) or pass context explicitly to this module.`,
          );
        }
        ts.forEachChild(node, (child) => checkUnresolved(child, scope));
      };
      checkUnresolved(source);
      const jsxFile = /\.[jt]sx(?:\?|$)/.test(id);
      if (!edits.length && !jsxFile) return remember(null);
      let output = code;
      for (const edit of edits.sort((a, b) => b.start - a.start)) {
        output = output.slice(0, edit.start) + edit.value + output.slice(edit.end);
      }
      if (needsProbe)
        output =
          'import { probeLocalDom as __rodLocalDomProbe } from "@/runtime/local-dom-probe.js";\n' + output;
      // Vite 8/Rolldown must receive plain JavaScript, not raw TSX.
      // Keep the context-aware AST rewrite and JSX lowering in one pre-transform,
      // with React automatic runtime. Do not add a Solid compiler or a second plugin.
      if (jsxFile) {
        const transformed = ts.transpileModule(output, {
          fileName: id.split("?")[0],
          compilerOptions: {
            target: ts.ScriptTarget.ES2022,
            module: ts.ModuleKind.ESNext,
            jsx: ts.JsxEmit.ReactJSX,
            jsxImportSource: "react",
            sourceMap: false,
          },
          reportDiagnostics: false,
        });
        output = transformed.outputText;
      }
      return remember({ code: output, map: null });
    },
  };
}
