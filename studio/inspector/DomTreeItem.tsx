import { WorkspaceButton } from "./WorkspaceButton";
import React, { useMemo } from 'react';
export function DomTreeItem({
  node,
  selectedNode,
  expandedSet,
  onToggle,
  onSelect,
}) {
  const children = useMemo(() => {
    if (!node.childNodes) return [];
    return Array.from(node.childNodes).filter(
      (n) => n.nodeType === 1 || n.nodeType === 8 || (n.nodeType === 3 && n.textContent.trim())
    );
  }, [node]);

  const hasChildren = children.length > 0;
  const isExpanded = expandedSet.has(node);
  const isSelected = selectedNode === node;

  const handleClick = () => {
    onSelect(node);
    if (hasChildren) {
      onToggle(node);
    }
  };

  return (
    <div role="treeitem" aria-expanded={hasChildren ? isExpanded : undefined}>
      <WorkspaceButton
        type="button"
        className="dom-row"
        data-selected={String(isSelected)}
        onClick={handleClick}
      >
        <span className="dom-caret">{hasChildren ? (isExpanded ? '▾' : '▸') : ' '}</span>
        {node.nodeType === 1 ? (
          <>
            <span className="dom-punc">&lt;</span>
            <span className="dom-tag">{node.localName}</span>
            {Array.from(node.attributes)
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
          <span className="dom-string">{(node.textContent || '').trim().slice(0, 200)}</span>
        ) : (
          <span className="dom-comment">&lt;!-- {(node.textContent || '').slice(0, 160)} --&gt;</span>
        )}
      </WorkspaceButton>

      {hasChildren && isExpanded && (
        <div className="dom-children" role="group">
          {children.slice(0, 600).map((child, idx) => (
            <DomTreeItem expandedSet={expandedSet} key={idx} node={child} onSelect={onSelect} onToggle={onToggle} selectedNode={selectedNode}/>
          ))}
          {children.length > 600 && <span className="dom-comment">… mais nós omitidos</span>}
        </div>
      )}
    </div>
  );
}

