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
