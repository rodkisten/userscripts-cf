type Listener = () => void;
const observers = new WeakMap<Window, { listeners: Set<Listener>; dispose: Listener }>();

export function observeNavigation(win: Window, listener: Listener): Listener {
  let observer = observers.get(win);
  if (!observer) {
    const listeners = new Set<Listener>();
    const history = win.history;
    const push = history.pushState;
    const replace = history.replaceState;
    let href = win.location.href;
    const changed = () => {
      if (href === win.location.href) return;
      href = win.location.href;
      for (const notify of [...listeners]) {
        try {
          notify();
        } catch (error) {
          console.error("[Broto navigation]", error);
        }
      }
    };
    const wrappedPush: History["pushState"] = function (this: History, ...args) {
      push.apply(this, args);
      changed();
    };
    const wrappedReplace: History["replaceState"] = function (this: History, ...args) {
      replace.apply(this, args);
      changed();
    };
    history.pushState = wrappedPush;
    history.replaceState = wrappedReplace;
    win.addEventListener("popstate", changed);
    win.addEventListener("hashchange", changed);
    win.addEventListener("pageshow", changed);
    observer = {
      listeners,
      dispose: () => {
        if (history.pushState === wrappedPush) history.pushState = push;
        if (history.replaceState === wrappedReplace) history.replaceState = replace;
        win.removeEventListener("popstate", changed);
        win.removeEventListener("hashchange", changed);
        win.removeEventListener("pageshow", changed);
        observers.delete(win);
      },
    };
    observers.set(win, observer);
  }
  const current = observer;
  current.listeners.add(listener);
  return () => {
    if (!current.listeners.delete(listener)) return;
    if (!current.listeners.size) current.dispose();
  };
}
