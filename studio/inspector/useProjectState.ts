import { useState } from 'react';
export function useProjectState(defaultBaseUrl: string, rootId: string) {
  // Project & File State
  const [filesMap, setFilesMap] = useState(() => new Map());
  const [openTabs, setOpenTabs] = useState([rootId]);
  const [activeId, setActiveId] = useState(rootId);
  const [explicitBase, setExplicitBase] = useState('');
  const [fileFilter, setFileFilter] = useState('');
  const [baseUrlInput, setBaseUrlInput] = useState(defaultBaseUrl);
  const [openUrlInput, setOpenUrlInput] = useState('');

  return { filesMap, setFilesMap, openTabs, setOpenTabs, activeId, setActiveId, explicitBase, setExplicitBase, fileFilter, setFileFilter, baseUrlInput, setBaseUrlInput, openUrlInput, setOpenUrlInput };
}
