import { VirtualActivityList } from "./VirtualActivityList";
import { EventsPanel } from "./EventsPanel";
import { ObjectInspector } from "../../src/runtime/react-ui/uai/object-inspector";
import React from 'react';
export function ActivityPanels({ inspectorTab, networkEvents, consoleEvents, diagnosticsData, runtimeEvents = [], eventsPaused, onToggleEvents, onClearEvents }) {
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
                <div id="inspector-diagnostics" className="p-3">{diagnosticsData ? <ObjectInspector data={diagnosticsData} options={{ expandDepth: 1 }} /> : "Aguardando snapshot do Rod Inspector…"}</div>
              )}
</>;
}
