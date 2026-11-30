import { describe, it, expect } from "vitest";
import { filterEvents } from "./eventFilters";
describe("event filters", () => {
 const events = [{name:"rod:change",scope:"local",namespace:"rod"},{name:"relay:send",scope:"shared",namespace:"relay"}];
 it("filters by scope", () => expect(filterEvents(events,"","local","all")).toEqual([events[0]]));
 it("matches multiple search terms", () => expect(filterEvents(events,"RELAY send","all","all")).toEqual([events[1]]));
 it("filters namespace", () => expect(filterEvents(events,"","all","rod")).toEqual([events[0]]));
});
