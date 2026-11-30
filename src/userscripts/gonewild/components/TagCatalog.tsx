import { useState, useSyncExternalStore } from "react";
import type { TagCatalog } from "../tag-catalog.ts";
import styles from "../Feed.module.css";

interface Props {
  catalog: TagCatalog;
  onSelect: (tag: string) => void;
}

export function TagCatalogPanel({ catalog, onSelect }: Props) {
  const [query, setQuery] = useState("");
  const [showExcluded, setShowExcluded] = useState(false);

  useSyncExternalStore(catalog.subscribe, catalog.getSnapshot, catalog.getSnapshot);

  const entries = showExcluded ? catalog.all().filter((entry) => entry.excluded) : catalog.search(query, 20);

  return (
    <section className={styles["gws-catalog"]}>
      <div className={styles["gws-catalog-header"]}>
        <strong>Tags descobertas</strong>

        <button type="button" onClick={() => setShowExcluded(!showExcluded)}>
          {showExcluded ? "Ver sugestões" : "Ver excluídas"}
        </button>
      </div>

      <input
        type="search"
        value={query}
        placeholder="Encontrar tags..."
        autoComplete="off"
        autoCapitalize="none"
        spellCheck={false}
        onChange={(event) => setQuery(event.target.value)}
        className={styles["gws-search-input"]}
      />

      <div className={styles["gws-catalog-list"]}>
        {entries.map((entry) => (
          <div key={entry.id} className={styles["gws-catalog-item"]} data-favorite={entry.favorite}>
            <button type="button" disabled={entry.excluded} onClick={() => onSelect(entry.label)}>
              {entry.label}
              <small>{entry.count}</small>
            </button>

            <button
              type="button"
              aria-label={entry.favorite ? "Remover dos favoritos" : "Adicionar aos favoritos"}
              aria-pressed={entry.favorite}
              onClick={() => void catalog.toggleFavorite(entry.label)}
            >
              {entry.favorite ? "★" : "☆"}
            </button>

            <button
              type="button"
              aria-label={entry.excluded ? "Restaurar tag" : "Excluir tag"}
              onClick={() => void catalog.toggleExcluded(entry.label)}
            >
              {entry.excluded ? "↶" : "×"}
            </button>
          </div>
        ))}

        {!entries.length && <small>Nenhuma tag encontrada.</small>}
      </div>
    </section>
  );
}
