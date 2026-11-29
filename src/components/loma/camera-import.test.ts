import { describe, expect, it } from "vitest";
import { pickForImport, type ImportCandidate } from "./camera-import";

const items: ImportCandidate[] = [
  { key: "a", name: "a.cr3", locked: true, rating: 0 },
  { key: "b", name: "b.cr3", locked: false, rating: 3 },
  { key: "c", name: "c.cr3", locked: false, rating: 0 },
  { key: "d", name: "d.cr3", locked: false, rating: 1 },
];

describe("pickForImport", () => {
  it("Solo lucchettate selects only locked photos", () => {
    expect([...pickForImport(items, "locked")]).toEqual(["a"]);
  });
  it("Lucchettate o con stelle selects locked or rated photos", () => {
    expect([...pickForImport(items, "lockedOrStars")]).toEqual(["a", "b", "d"]);
  });
  it("Lucchettate o con stelle respects the minimum stars", () => {
    expect([...pickForImport(items, "lockedOrStars", 3)]).toEqual(["a", "b"]);
  });
  it("Cartella intera selects everything", () => {
    expect(pickForImport(items, "all").size).toBe(4);
  });
});

import { importId, pickNew } from "./camera-import";
describe("pickNew (già importate)", () => {
  const list = [
    { key: "1", name: "A.CR2", size: 10, locked: true, rating: 0, slot: 1 },
    { key: "2", name: "B.CR2", size: 10, locked: true, rating: 0, slot: 1 },
    { key: "3", name: "A.CR2", size: 10, locked: true, rating: 0, slot: 2 },
  ];
  const done = new Set([importId("7D", list[0]!)]);
  it("skips photos already imported from the same card", () => {
    expect([...pickNew(list, "locked", 1, "7D", done, true)]).toEqual(["2", "3"]);
  });
  it("re-selects them when the switch is off", () => {
    expect(pickNew(list, "locked", 1, "7D", done, false).size).toBe(3);
  });
  it("a different camera is not considered imported", () => {
    expect(pickNew(list, "locked", 1, "R6", done, true).size).toBe(3);
  });
});
