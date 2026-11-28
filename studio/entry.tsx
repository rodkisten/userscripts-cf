/** @jsxImportSource react */
import { memo, useEffect, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import domInspector from "../src/userscripts/dom-inspector/index";
import { CodeEditor } from "../src/runtime/react-ui/uai/code-editor";
import { RodMenu, RodMenuHost } from "../src/runtime/react-ui/index";
import { ObjectInspector } from "../src/runtime/react-ui/src/ObjectInspector";
import type { FieldDefinition, MenuSchema, SurfaceType } from "../src/runtime/react-ui/types";
import studioCss from "./studio.css?inline";
import uaiTheme from "../src/runtime/react-ui/theme.css?inline";

const STYLE_ATTR = "data-rod-studio-style";
let studioStyle = document.querySelector<HTMLStyleElement>(`style[${STYLE_ATTR}]`);
if (!studioStyle) {
  studioStyle = document.createElement("style");
  studioStyle.setAttribute(STYLE_ATTR, "");
  document.head.append(studioStyle);
}
studioStyle.textContent = uaiTheme + "\n" + studioCss;
document.documentElement.classList.add("rod-theme", "dark");

type Demo = {
  id: string;
  title: string;
  group: "Formulários" | "Controles" | "Receitas";
  description: string;
  fields: FieldDefinition[];
};

const GROUPS: Demo["group"][] = ["Formulários", "Controles", "Receitas"];

const demos: Demo[] = [
  {
    id: "text",
    title: "Inputs",
    group: "Formulários",
    description: "Texto, email, senha, busca, URL e telefone",
    fields: (["text", "email", "password", "search", "url", "tel"] as const).map((type) => ({
      id: type,
      type,
      label: type,
      placeholder: "Digite aqui",
    })),
  },
  {
    id: "numbers",
    title: "Números e range",
    group: "Formulários",
    description: "Valores numéricos e sliders com limites",
    fields: [
      { id: "number", type: "number", label: "Quantidade", min: 0, max: 100, defaultValue: 42 },
      { id: "range", type: "range", label: "Intensidade", min: 0, max: 100, step: 5, defaultValue: 35 },
    ],
  },
  {
    id: "textarea",
    title: "Textarea",
    group: "Formulários",
    description: "Conteúdo longo e multilinha",
    fields: [{ id: "notes", type: "textarea", label: "Anotações", defaultValue: "Escreva suas ideias…" }],
  },
  {
    id: "selection",
    title: "Seleção",
    group: "Controles",
    description: "Select, checkbox e switch",
    fields: [
      {
        id: "quality",
        type: "select",
        label: "Qualidade",
        defaultValue: "auto",
        options: [
          { value: "auto", label: "Automática" },
          { value: "high", label: "Alta" },
          { value: "low", label: "Econômica" },
        ],
      },
      { id: "enabled", type: "switch", label: "Ativado", defaultValue: true },
      { id: "remember", type: "checkbox", label: "Lembrar escolha" },
    ],
  },
  {
    id: "account",
    title: "Formulário completo",
    group: "Receitas",
    description: "Combina campos, persistência e ações",
    fields: [
      { id: "name", type: "text", label: "Nome", defaultValue: "Rod" },
      { id: "email", type: "email", label: "Email", placeholder: "nome@exemplo.com" },
      { id: "bio", type: "textarea", label: "Bio" },
      { id: "public", type: "switch", label: "Perfil público", defaultValue: true },
    ],
  },
];

const surfaces: SurfaceType[] = ["bottom-sheet", "modal", "drawer", "popover"];

function serialize(value: unknown): string {
  const seen = new WeakSet<object>();
  return (
    JSON.stringify(
      value,
      (_key, item: unknown) => {
        if (typeof item === "bigint" || typeof item === "symbol" || typeof item === "function") {
          return String(item);
        }
        if (item instanceof Error) {
          return { name: item.name, message: item.message, stack: item.stack };
        }
        if (item instanceof Map) return { type: "Map", entries: [...item] };
        if (item instanceof Set) return { type: "Set", values: [...item] };
        if (typeof item === "object" && item !== null) {
          if (seen.has(item)) return "[Circular]";
          seen.add(item);
        }
        return item;
      },
      2,
    ) ?? "undefined"
  );
}

const ignoreSourceChange = () => {};
function CodeMirrorSource({ code }: { code: string }) {
  return (
    <div className="studio-code">
      <CodeEditor
        value={code}
        onChange={ignoreSourceChange}
        disabled
        script
        language="typescript"
        ariaLabel="Código de exemplo no CodeMirror 6"
      />
    </div>
  );
}

const MemoizedRodMenuHost = memo(RodMenuHost);

function InspectorLab() {
  const hostRef = useRef<HTMLDivElement>(null);
  const [items, setItems] = useState<number[]>([]);
  const [selector, setSelector] = useState(".studio-panel");
  const [result, setResult] = useState("");
  useEffect(() => {
    const host = hostRef.current!;
    const shadow = host.shadowRoot ?? host.attachShadow({ mode: "open" });
    const controller = new AbortController();
    const disposers: (() => void)[] = [];
    const mount = document.createElement("div");
    shadow.append(mount);
    const root = createRoot(mount);
    domInspector.init({
      signal: controller.signal,
      onDispose: (fn: () => void) => disposers.push(fn),
      ui: {
        registerStyles(css: string) {
          const style = document.createElement("style");
          style.textContent = css;
          shadow.append(style);
          disposers.push(() => style.remove());
        },
        mountReact(node: React.ReactNode) {
          root.render(node);
          return () => root.unmount();
        },
      },
    } as Parameters<typeof domInspector.init>[0]);
    return () => {
      controller.abort();
      queueMicrotask(() => {
        for (const dispose of disposers.reverse()) dispose();
        mount.remove();
      });
    };
  }, []);
  return (
    <section className="studio-panel" id="dom-inspector">
      <h2>DOM Inspector</h2>
      <p>Inspecione elementos, CSS e requisições reais do Studio.</p>
      <div ref={hostRef} data-userscripts-cf-shadow="" />
      <div className="studio-segments">
        <button onClick={() => setItems(old => [...old, Date.now()])}>Adicionar elemento</button>
        <button onClick={() => setItems(old => old.slice(0, -1))}>Remover elemento</button>
        <button onClick={() => void fetch("/manifest.json").then(r => r.json()).then(console.log).catch(console.error)}>Fetch JSON</button>
        <button onClick={() => { const xhr = new XMLHttpRequest(); xhr.open("GET", "/manifest.json"); xhr.send(); }}>XHR</button>
      </div>
      <label>Seletor CSS <input value={selector} onChange={e => setSelector(e.target.value)} /></label>
      <button onClick={() => { try { setResult(String(document.querySelectorAll(selector).length) + " elementos"); } catch (error) { setResult(String(error)); } }}>Consultar</button>
      <output>{result}</output>
      {items.map((item, i) => <div key={item + "-" + i} data-inspector-test={i}>Elemento {i + 1}</div>)}
    </section>
  );
}

function Studio() {
  const [query, setQuery] = useState("");
  const [inspectorActive, setInspectorActive] = useState(() => location.hash === "#dom-inspector");
  const [selected, setSelected] = useState("account");
  const [surface, setSurface] = useState<SurfaceType>("bottom-sheet");
  const [device, setDevice] = useState<"phone" | "desktop">("phone");
  const [persist, setPersist] = useState(false);
  const [title, setTitle] = useState("Rod UI");
  const [tab, setTab] = useState<"code" | "inspector">("code");
  const [depth, setDepth] = useState(2);
  const [lastAction, setLastAction] = useState<Record<string, unknown>>({ status: "Pronto para testar" });
  const [copied, setCopied] = useState(false);
  const [events, setEvents] = useState<{ time: string; event: string; details?: string }[]>([]);
  const [openCount, setOpenCount] = useState(0);
  const [lastValues, setLastValues] = useState<Record<string, unknown> | null>(null);
  const [showValues, setShowValues] = useState(true);
  const record = (event: string, details?: string) => {
    setEvents((previous) =>
      [{ time: new Date().toLocaleTimeString("pt-BR"), event, details }, ...previous].slice(0, 30),
    );
  };
  const copyTimerRef = useRef<number | undefined>(undefined);

  const demo = demos.find((item) => item.id === selected) ?? demos[0]!;

  const schema: MenuSchema = useMemo(
    () => ({
      id: "studio-" + demo.id,
      title,
      description: demo.description,
      presentation: surface,
      persistKey: persist ? "studio-" + demo.id : undefined,
      fields: demo.fields,
      actions: [
        { id: "cancel", label: "Cancelar", role: "cancel", variant: "secondary" },
        {
          id: "reset",
          label: "Limpar",
          variant: "secondary",
          onClick: ({ reset }) => {
            reset();
            record("reset", demo.title);
          },
        },
        {
          id: "save",
          label: "Salvar",
          role: "submit",
          onClick: ({ values, close }) => {
            setLastAction({ action: "save", demo: demo.id, values });
            setLastValues({ ...values });
            record("submit", demo.title);
            close();
          },
        },
      ],
    }),
    [demo, title, surface, persist],
  );

  const code = useMemo(
    () =>
      'import { RodMenu } from "@rod/runtime/react-ui";\n\nRodMenu.open(' +
      serialize({ ...schema, actions: schema.actions?.map(({ onClick, ...action }) => action) }) +
      ");",
    [schema],
  );

  // Reseta o indicador "Copiado" sempre que o código gerado mudar
  useEffect(() => {
    setCopied(false);
  }, [code]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== undefined) window.clearTimeout(copyTimerRef.current);
    };
  }, []);

  const normalizedQuery = query.trim().toLowerCase();
  const filtered = useMemo(
    () =>
      normalizedQuery
        ? demos.filter((item) =>
            `${item.title} ${item.group} ${item.description}`.toLowerCase().includes(normalizedQuery),
          )
        : demos,
    [normalizedQuery],
  );

  const traceMenu = (phase: string, details: Record<string, unknown>) => {
    const diagnostics = (
      window as Window & {
        __rodPlaygroundCaptureV1?: {
          capture: (level: string, args: unknown[], source: string) => void;
        };
      }
    ).__rodPlaygroundCaptureV1;
    diagnostics?.capture("info", [phase, details], "studio.menu");
  };
  const openMenu = (nextSchema: MenuSchema) => {
    traceMenu("open requested", {
      id: nextSchema.id,
      surface: nextSchema.presentation,
      fields: nextSchema.fields?.length,
    });
    try {
      RodMenu.open(nextSchema);
      traceMenu("store updated", { active: Boolean(RodMenu.active) });
      window.requestAnimationFrame(() => {
        const dialogs = [...document.querySelectorAll('[role="dialog"]')];
        traceMenu("portal inspection", {
          count: dialogs.length,
          dialogs: dialogs.map((element) => {
            const rect = element.getBoundingClientRect();
            const css = getComputedStyle(element);
            return {
              x: rect.x,
              y: rect.y,
              width: rect.width,
              height: rect.height,
              position: css.position,
              display: css.display,
              visibility: css.visibility,
              opacity: css.opacity,
              zIndex: css.zIndex,
              className: element.className,
              scopedStyles: Boolean(document.getElementById("rod-react-menu-styles")),
            };
          }),
        });
      });
    } catch (error) {
      traceMenu("open failed", { error: serialize(error) });
      throw error;
    }
  };
  const open = () => {
    record("open", `${demo.title} · ${surface}`);
    setOpenCount((count) => count + 1);
    openMenu(schema);
  };
  const close = () => {
    RodMenu.close();
    record("close", "Fechamento programático");
  };
  const selectDemo = (id: string) => {
    setSelected(id);
    record("select", id);
  };

  const copy = () => {
    if (!navigator.clipboard) return;
    void navigator.clipboard
      .writeText(code)
      .then(() => {
        setCopied(true);
        if (copyTimerRef.current !== undefined) window.clearTimeout(copyTimerRef.current);
        copyTimerRef.current = window.setTimeout(() => setCopied(false), 2000);
      })
      .catch(() => setCopied(false));
  };

  return (
    <div className="studio-shell">
      <aside className="studio-side">
        <div className="studio-brand">
          <span>✳</span> Rod UI <small>React Studio</small>
        </div>
        <label className="studio-label" htmlFor="studio-search">
          Buscar componentes
        </label>
        <input
          id="studio-search"
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Buscar…"
        />
        {GROUPS.map((group) => {
          const items = filtered.filter((item) => item.group === group);
          if (items.length === 0) return null;
          return (
            <section key={group}>
              <h3>{group}</h3>
              {items.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  aria-current={selected === item.id ? "true" : undefined}
                  className={selected === item.id ? "studio-active" : ""}
                  onClick={() => selectDemo(item.id)}
                >
                  {item.title}
                  <small>{item.description}</small>
                </button>
              ))}
            </section>
          );
        })}
        {filtered.length === 0 && <p className="studio-hint">Nenhum componente encontrado.</p>}
        <button type="button" onClick={() => { setInspectorActive(true); location.hash = "dom-inspector"; }}>🔬 DOM Inspector</button>
        <div className="studio-side-note">React 19 · Radix · CodeMirror 6</div>
      </aside>

      <main className="studio-main">
        {inspectorActive && <InspectorLab />}
        <header className="studio-top">
          <div>
            <span className="studio-eyebrow">COMPONENT PLAYGROUND</span>
            <h1>{demo.title}</h1>
            <p>{demo.description}</p>
          </div>
          <div className="studio-toolbar">
            <button type="button" className="studio-primary" onClick={open}>
              Abrir componente ↗
            </button>
            <button type="button" onClick={close}>
              Fechar menu
            </button>
          </div>
        </header>

        <div className="studio-grid">
          <section className="studio-panel">
            <h2>Propriedades</h2>
            <label>
              Título
              <input type="text" value={title} onChange={(event) => setTitle(event.target.value)} />
            </label>
            <label>
              Apresentação
              <select value={surface} onChange={(event) => setSurface(event.target.value as SurfaceType)}>
                {surfaces.map((item) => (
                  <option key={item} value={item}>
                    {item}
                  </option>
                ))}
              </select>
            </label>
            <label className="studio-check">
              <input
                type="checkbox"
                checked={persist}
                onChange={(event) => setPersist(event.target.checked)}
              />{" "}
              Persistir valores
            </label>

            <h2>Experimentos</h2>
            <div className="studio-segments">
              <button
                type="button"
                onClick={() => {
                  setSurface("bottom-sheet");
                  openMenu({ ...schema, presentation: "bottom-sheet" });
                  record("open", "Bottom-sheet");
                  setOpenCount((count) => count + 1);
                }}
              >
                Abrir sheet
              </button>
              <button
                type="button"
                onClick={() => {
                  openMenu({ ...schema, presentation: "modal" });
                  record("open", "Modal");
                  setOpenCount((count) => count + 1);
                }}
              >
                Modal
              </button>
              <button
                type="button"
                onClick={() => {
                  openMenu({ ...schema, presentation: "drawer" });
                  record("open", "Drawer");
                  setOpenCount((count) => count + 1);
                }}
              >
                Drawer
              </button>
              <button
                type="button"
                onClick={() => {
                  openMenu({ ...schema, presentation: "popover" });
                  record("open", "Popover");
                  setOpenCount((count) => count + 1);
                }}
              >
                Popover
              </button>
            </div>
            <h2>Viewport</h2>
            <div className="studio-segments">
              <button type="button" aria-pressed={device === "phone"} onClick={() => setDevice("phone")}>
                📱 Mobile
              </button>
              <button type="button" aria-pressed={device === "desktop"} onClick={() => setDevice("desktop")}>
                ▣ Desktop
              </button>
            </div>
            <p className="studio-hint">
              O menu é aberto como portal React real. O viewport é uma prévia das dimensões, não um iframe
              simulado.
            </p>
          </section>

          <section className="studio-panel studio-preview">
            <div className="studio-panel-head">
              <h2>Preview</h2>
              <span>{device === "phone" ? "390 × 720" : "Desktop"}</span>
            </div>
            <div className={"studio-device " + device}>
              <div className="studio-device-bar">
                <span>9:41</span>
                <span>●●●</span>
              </div>
              <div className="studio-device-content">
                <span className="studio-eyebrow">LIVE COMPONENT</span>
                <h3>{title}</h3>
                <p>{demo.description}</p>
                <button type="button" className="studio-primary" onClick={open}>
                  Testar {surface}
                </button>
                <small>
                  {demo.fields.length} campos · {schema.actions?.length ?? 0} ações
                </small>
              </div>
            </div>
          </section>
        </div>

        <section className="studio-panel studio-output studio-diagnostics">
          <div className="studio-panel-head">
            <h2>Laboratório de eventos</h2>
            <button type="button" onClick={() => setEvents([])}>
              Limpar histórico
            </button>
          </div>
          <div className="studio-metrics">
            <div>
              <strong>{openCount}</strong>
              <span>Aberturas</span>
            </div>
            <div>
              <strong>{events.length}</strong>
              <span>Eventos recentes</span>
            </div>
            <div>
              <strong>{RodMenu.active ? "Aberto" : "Fechado"}</strong>
              <span>Estado do menu</span>
            </div>
          </div>
          <label className="studio-check">
            <input
              type="checkbox"
              checked={showValues}
              onChange={(event) => setShowValues(event.target.checked)}
            />{" "}
            Mostrar valores enviados
          </label>
          {showValues && (
            <pre className="studio-json">
              {lastValues ? serialize(lastValues) : "Nenhum formulário enviado ainda."}
            </pre>
          )}
          <div className="studio-event-log" role="log" aria-live="polite">
            {events.length ? (
              events.map((event, index) => (
                <div key={`${event.time}-${index}`}>
                  <time>{event.time}</time>
                  <strong>{event.event}</strong>
                  <span>{event.details}</span>
                </div>
              ))
            ) : (
              <p className="studio-hint">Abra um componente para acompanhar as interações.</p>
            )}
          </div>
        </section>

        <section className="studio-panel studio-output">
          <div className="studio-panel-head">
            <div className="studio-segments">
              <button type="button" aria-pressed={tab === "code"} onClick={() => setTab("code")}>
                Código
              </button>
              <button type="button" aria-pressed={tab === "inspector"} onClick={() => setTab("inspector")}>
                Inspector
              </button>
            </div>
            <button type="button" onClick={copy}>
              {copied ? "✓ Copiado" : "Copiar código"}
            </button>
          </div>
          {tab === "code" ? (
            <CodeMirrorSource code={code} />
          ) : (
            <>
              <div className="studio-segments">
                <button type="button" onClick={() => setDepth(20)}>
                  Expandir
                </button>
                <button type="button" onClick={() => setDepth(0)}>
                  Recolher
                </button>
              </div>
              <ObjectInspector
                key={depth}
                data={{ schema, lastAction, lastValues, events, openCount }}
                options={{ expandDepth: depth, inspectDepth: 12, inspectItems: 1000, theme: "dark" }}
              />
            </>
          )}
        </section>

        <footer>Rod UI Studio · React-only · Componentes reais, sem legado Solid</footer>
      </main>
      <MemoizedRodMenuHost />
    </div>
  );
}

const mount = document.getElementById("studio-root");
if (!mount) throw new Error("[Rod UI Studio] Missing #studio-root");
createRoot(mount).render(<Studio />);
