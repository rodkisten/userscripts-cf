import { store } from "@/runtime/broto/store.js";

export interface X2List {
  id: string;
  name: string;
}
interface State extends Record<string, unknown> {
  lists: X2List[];
  listSource: "loading" | "api" | "dom";
  listError: string;
  activeUser: string;
  open: boolean;
  busy: boolean;
  message: string;
  error: string;
}

export function createX2State() {
  const data = store<State>(
    {
      lists: [],
      listSource: "loading",
      listError: "",
      activeUser: "",
      open: false,
      busy: false,
      message: "",
      error: "",
    },
    { name: "x2.lists" },
  );
  let version = 0;
  const listeners = new Set<() => void>();
  const disposeStore = data.subscribe(() => {
    version++;
    for (const listener of [...listeners]) {
      listener();
    }
  });
  return {
    data,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    snapshot: () => version,
    get: () => data.snapshot(),
    patch: data.patch,
    dispose() {
      disposeStore();
      listeners.clear();
    },
  };
}
export type X2State = ReturnType<typeof createX2State>;
