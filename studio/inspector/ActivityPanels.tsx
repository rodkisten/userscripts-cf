import { ObjectInspector } from "../../src/runtime/react-ui/uai/object-inspector";
import React from 'react';
export function ActivityPanels({ inspectorTab, networkEvents, consoleEvents, diagnosticsData, runtimeEvents = [] }) {
return <>
              {inspectorTab === 'network' && (
                <div id="inspector-network">
                  {networkEvents.map((entry, idx) => (
                    <details key={idx}>
                      <summary>
                        {`${entry.method || 'GET'} ${entry.status ?? '…'} ${entry.url || ''}`}
                      </summary>
                      <ObjectInspector data={entry} options={{ expandDepth: 1 }} />
                    </details>
                  ))}
                </div>
              )}

              {inspectorTab === 'console' && (
                <div id="inspector-console">
                  {consoleEvents.map((entry, idx) => (
                    <details key={idx}>
                      <summary>{`${entry.level || 'log'} · ${entry.time || ''}`}</summary>
                      <ObjectInspector data={entry} options={{ expandDepth: 1 }} />
                    </details>
                  ))}
                </div>
              )}

              {inspectorTab === 'events' && <div id="inspector-events">{runtimeEvents.map((entry, idx) => <details key={idx}><summary>{entry.scope} · {entry.name}</summary><ObjectInspector data={entry} options={{ expandDepth: 1 }} /></details>)}</div>}
              {inspectorTab === 'diagnostics' && (
                <div id="inspector-diagnostics" className="p-3">{diagnosticsData ? <ObjectInspector data={diagnosticsData} options={{ expandDepth: 1 }} /> : "Aguardando snapshot do Rod Inspector…"}</div>
              )}
</>;
}
