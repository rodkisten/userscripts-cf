import React from 'react';
export function ActivityPanels({ inspectorTab, networkEvents, consoleEvents, diagnosticsData }) {
return <>
              {inspectorTab === 'network' && (
                <div id="inspector-network">
                  {networkEvents.map((entry, idx) => (
                    <details key={idx}>
                      <summary>
                        {`${entry.method || 'GET'} ${entry.status ?? '…'} ${entry.url || ''}`}
                      </summary>
                      <pre>{JSON.stringify(entry, null, 2)}</pre>
                    </details>
                  ))}
                </div>
              )}

              {inspectorTab === 'console' && (
                <div id="inspector-console">
                  {consoleEvents.map((entry, idx) => (
                    <details key={idx}>
                      <summary>{`${entry.level || 'log'} · ${entry.time || ''}`}</summary>
                      <pre>{JSON.stringify(entry, null, 2)}</pre>
                    </details>
                  ))}
                </div>
              )}

              {inspectorTab === 'diagnostics' && (
                <pre id="inspector-diagnostics" style={{ padding: '12px' }}>
                  {diagnosticsData
                    ? JSON.stringify(diagnosticsData, null, 2)
                    : 'Aguardando snapshot do Rod Inspector…'}
                </pre>
              )}
</>;
}
