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
  it("the star filter is exact: 1 star does not include 3 stars", () => {
    expect([...pickForImport(items, "lockedOrStars", 1)]).toEqual(["a", "d"]);
    expect([...pickForImport(items, "lockedOrStars", 3)]).toEqual(["a", "b"]);
  });
  it("Solo con stelle shows only photos with exactly the chosen stars", () => {
    expect([...pickForImport(items, "stars", 3)]).toEqual(["b"]);
    expect([...pickForImport(items, "stars", 2)]).toEqual([]);
    expect([...pickForImport(items, "stars", 0)]).toEqual(["b", "d"]);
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
  it("photos already in the chosen catalog are not offered again", () => {
    const inCat = (i: { name: string }) => i.name === "B.CR2";
    expect([...pickNew(list, "locked", 0, "R6", new Set(), true, inCat)]).toEqual(["1", "3"]);
    expect(pickNew(list, "locked", 0, "R6", new Set(), false, inCat).size).toBe(3);
  });
  it("a different camera is not considered imported", () => {
    expect(pickNew(list, "locked", 1, "R6", done, true).size).toBe(3);
  });
});
