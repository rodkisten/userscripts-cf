import { useRuntime } from "@/core/runtime-context-react.js";
import { ListPlus, List } from "lucide-react";
import type { X2State } from "@/userscripts/x2/lists/store.js";
import styles from "@/userscripts/x2/lists/styles.module.css";
import { Button } from "@/userscripts/x2/lists/primitives.js";

export function X2Trigger({ state, profile = false }: { state: X2State; profile?: boolean }) {
  useRuntime("x2");
  return (
    <Button
      className={styles.trigger}
      variant="ghost"
      type="button"
      onClick={() => state.patch({ open: true })}
      aria-label={profile ? "Adicionar usuário a uma lista" : "Abrir listas X2"}
    >
      {profile ? <ListPlus size={17} /> : <List size={17} />}
      {profile ? "Adicionar à lista" : "Listas X2"}
    </Button>
  );
}
