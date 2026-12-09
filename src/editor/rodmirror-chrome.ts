import type { HeadlessCodeEditorInstance } from "./rodmirror-engine";

/** Non-editable gutter and active-line background; never changes editor text. */
export function attachEditorChrome(
  root: HTMLElement,
  editor: HTMLElement,
  engine: HeadlessCodeEditorInstance,
  numbers: boolean,
  active: boolean,
) {
  const doc = editor.ownerDocument;
  const win = doc.defaultView!;
  const gutter = doc.createElement("div");

  gutter.setAttribute("aria-hidden", "true");
  Object.assign(gutter.style, {
    position: "absolute",
    left: "0",
    top: "0",
    pointerEvents: "none",
    textAlign: "right",
    color: "#64748b",
    width: "3.5em",
    zIndex: "1",
  });
  if (numbers) root.prepend(gutter);
  const rootDisplay = root.style.display;
  const rootColumns = root.style.gridTemplateColumns;
  if (numbers) {
    root.style.display = "grid";
    root.style.gridTemplateColumns = "auto minmax(0, 1fr)";
    Object.assign(gutter.style, { position: "relative", width: "calc(3.5em + 8px)", boxSizing: "border-box", paddingInline: "4px", overflow: "hidden", background: "linear-gradient(to right, var(--rm-gutter-bg, #0f1117) 80%, var(--rm-editor-bg, #101217))", flexShrink: "0" });
  }

  const original = {
    paddingLeft: editor.style.paddingLeft,
    minWidth: editor.style.minWidth,
    overflowX: editor.style.overflowX,
    whiteSpace: editor.style.whiteSpace,
    backgroundImage: editor.style.backgroundImage,
    backgroundAttachment: editor.style.backgroundAttachment,
  };

  editor.style.whiteSpace = "pre";

  editor.style.minWidth = "0";
  editor.style.overflowX = "auto";

  let frame = 0;
  let lastCode: string | undefined;
  let lastLine = -1;
  let lineCount = 0;

  function draw() {
    frame = 0;

    const css = win.getComputedStyle(editor);
    const height = parseFloat(css.lineHeight) || parseFloat(css.fontSize) * 1.5;
    const top = parseFloat(css.paddingTop) || 0;
    const code = engine.getSnapshot();

    let line = -1;

    const selection = (editor.getRootNode() as Document).getSelection?.();

    if (selection?.focusNode && editor.contains(selection.focusNode)) {
      const pos = engine.save();

      line = code.slice(0, pos.end).split("\n").length - 1;
    }

    gutter.style.font = css.font;
    gutter.style.paddingRight = "4px";
    gutter.style.paddingLeft = "4px";
    gutter.style.lineHeight = height + "px";
    gutter.style.paddingTop = top + "px";
    gutter.style.maxHeight = editor.clientHeight + "px";
    gutter.scrollTop = editor.scrollTop;
    gutter.scrollLeft = 0;

    const nextCount = code === lastCode ? lineCount : code.split("\n").length;

    if (numbers && nextCount !== lineCount) {
      while (gutter.children.length > nextCount)
        gutter.lastElementChild?.remove();

      const fragment = doc.createDocumentFragment();

      for (let i = gutter.children.length; i < nextCount; i++) {
        const row = doc.createElement("div");

        row.textContent = String(i + 1);
        fragment.append(row);
      }

      gutter.append(fragment);
    }

    if (numbers && (code !== lastCode || line !== lastLine)) {
      const previous = gutter.children.item(lastLine) as HTMLElement | null;
      const current = gutter.children.item(line) as HTMLElement | null;

      if (previous) previous.style.color = "";

      if (current) current.style.color = "#c4b5fd";
    }

    if (active) {
      const y = top + line * height - editor.scrollTop;

      editor.style.backgroundImage =
        line < 0
          ? "none"
          : "linear-gradient(to bottom, transparent " +
            y +
            "px, rgba(148, 163, 184, .10) " +
            y +
            "px, rgba(148, 163, 184, .10) " +
            (y + height) +
            "px, transparent " +
            (y + height) +
            "px)";
      editor.style.backgroundAttachment = "scroll";
    }

    lineCount = nextCount;
    lastCode = code;
    lastLine = line;
  }
  function schedule() {
    if (!frame) frame = win.requestAnimationFrame(draw);
  }

  const unsubscribe = engine.subscribe(schedule);

  doc.addEventListener("selectionchange", schedule);
  editor.addEventListener("scroll", schedule, { passive: true });
  editor.addEventListener("keyup", schedule);
  editor.addEventListener("input", schedule);
  win.addEventListener("resize", schedule);
  schedule();

  return () => {
    unsubscribe();
    win.cancelAnimationFrame(frame);
    doc.removeEventListener("selectionchange", schedule);
    editor.removeEventListener("scroll", schedule);
    editor.removeEventListener("keyup", schedule);
    editor.removeEventListener("input", schedule);
    win.removeEventListener("resize", schedule);
    gutter.remove();
    root.style.display = rootDisplay;
    root.style.gridTemplateColumns = rootColumns;
    Object.assign(editor.style, original);
  };
}
