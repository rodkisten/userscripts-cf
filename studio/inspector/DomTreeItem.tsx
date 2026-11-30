import { ChevronDown, ChevronRight } from "lucide-react";
import React from "react";

export function DomTreeItem({
  node,
  selectedNode,
  expandedSet,
  onToggle,
  onSelect,
  depth = 0,
  hasChildren,
}) {
  const isExpanded = expandedSet.has(node);
  const isSelected = selectedNode === node;
  const attributes =
    node.nodeType === 1
      ? Array.from((node as Element).attributes).filter((attr) => attr.name !== "data-rod-node-id")
      : [];

  return (
    <div
      role="treeitem"
      aria-level={depth + 1}
      aria-selected={isSelected}
      aria-expanded={hasChildren ? isExpanded : undefined}
    >
      <div
        className="dom-row"
        style={{ paddingInlineStart: 8 + depth * 16, backgroundSize: `${depth * 16}px 100%` }}
        data-selected={String(isSelected)}
        onClick={() => onSelect(node)}
      >
        <button
          type="button"
          className="dom-caret"
          disabled={!hasChildren}
          aria-label={isExpanded ? "Recolher nó" : "Expandir nó"}
          onClick={(event) => {
            event.stopPropagation();
            onToggle(node);
          }}
        >
          {hasChildren ? isExpanded ? <ChevronDown size={13} /> : <ChevronRight size={13} /> : null}
        </button>
        <button type="button" className="dom-node-label" onClick={() => onSelect(node)}>
          {node.nodeType === 1 ? (
            <>
              <span className="dom-punc">&lt;</span>
              <span className="dom-tag">{node.localName}</span>
              {Array.from<Attr>(node.attributes)
                .slice(0, 16)
                .map((attr) => (
                  <React.Fragment key={attr.name}>
                    <span className="dom-attr"> {attr.name}</span>
                    <span className="dom-punc">=&quot;</span>
                    <span className="dom-string">{attr.value.slice(0, 180)}</span>
                    <span className="dom-punc">&quot;</span>
                  </React.Fragment>
                ))}
              {node.attributes.length > 16 && <span className="dom-comment"> …</span>}
              <span className="dom-punc">&gt;</span>
            </>
          ) : node.nodeType === 3 ? (
            <span className="dom-string">{(node.textContent || "").trim().slice(0, 200)}</span>
          ) : (
            <span className="dom-comment">&lt;!-- {(node.textContent || "").slice(0, 160)} --&gt;</span>
          )}
        </button>
      </div>
    </div>
  );
}
