import type { HistoryRecord } from "./rodmirror-types";

/** Stores snapshots independently of the DOM and keyboard events. */
export function createHistoryStack(maxHistory = 300) {
  const history: HistoryRecord[] = [];

  let at = -1;

  return {
    record(record: HistoryRecord) {
      const last = history[at];

      if (
        last &&
        last.code === record.code &&
        last.pos.start === record.pos.start &&
        last.pos.end === record.pos.end
      )
        return;

      at++;
      history[at] = record;
      history.splice(at + 1);

      if (at > maxHistory) {
        at = maxHistory;
        history.splice(0, 1);
      }
    },
    undo() {
      at--;

      const record = history[at];

      if (at < 0) at = 0;

      return record;
    },
    redo() {
      at++;

      const record = history[at];

      if (at >= history.length) at--;

      return record;
    },
    clear() {
      history.length = 0;
      at = -1;
    },
  };
}
