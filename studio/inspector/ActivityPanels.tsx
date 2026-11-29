import { VirtualActivityList } from "./VirtualActivityList";
import { EventsPanel } from "./EventsPanel";
import { ObjectInspector } from "../../src/runtime/react-ui/uai/object-inspector";
import React from 'react';
export function ActivityPanels({ inspectorTab, networkEvents, consoleEvents, diagnosticsData, transportMetrics, connection, runtimeEvents = [], eventsPaused, onToggleEvents, onClearEvents }) {
return <>
              {inspectorTab === 'network' && (
                <div id="inspector-network">
                  <VirtualActivityList entries={networkEvents} renderSummary={entry => `${entry.method || "GET"} ${entry.status ?? "…"} ${entry.url || ""}`} renderDetails={entry => <ObjectInspector data={entry} options={{ expandDepth: 1 }} />} />
                </div>
              )}

              {inspectorTab === 'console' && (
                <div id="inspector-console">
                  <VirtualActivityList entries={consoleEvents} renderSummary={entry => `${entry.level || "log"} · ${entry.time || ""}`} renderDetails={entry => <ObjectInspector data={entry} options={{ expandDepth: 1 }} />} />
                </div>
              )}

              {inspectorTab === 'events' && <EventsPanel entries={runtimeEvents} paused={eventsPaused} onToggle={onToggleEvents} onClear={onClearEvents} />}
              {inspectorTab === 'diagnostics' && (
                <div id="inspector-diagnostics" className="p-3"><section className="mb-3"><strong>Transport · {connection}</strong>{transportMetrics && <dl className="grid grid-cols-2 gap-2 font-mono text-xs">{Object.entries(transportMetrics).filter(([key]) => key !== "sentAt").map(([key, value]) => <div key={key}><dt>{key}</dt><dd>{String(value)}</dd></div>)}</dl>}</section>{diagnosticsData ? <ObjectInspector data={diagnosticsData} options={{ expandDepth: 1 }} /> : "Aguardando snapshot do Rod Inspector…"}</div>
              )}
</>;
}
