import { describe, expect, it } from "vitest";
import { addToCatalog, catalogFolder, ensureCatalog, inCatalog, syncCatalogTags, type Catalog } from "./catalogs";

const photo = (orig: string, size: number, rating = 0) => ({ name: orig, orig, size, rating, locked: false, flagged: false });

describe("catalogs", () => {
  it("keeps two shoots in two separate catalogs", () => {
    const a = ensureCatalog([], "Oasi Racconigi", 1);
    const b = ensureCatalog(a.list, "Oasi Crava", 2);
    expect(b.list.map((c) => c.name)).toEqual(["Oasi Racconigi", "Oasi Crava"]);
    expect(b.catalog.folder).not.toBe(a.catalog.folder);
  });
  it("choosing the same name again reuses the same catalog", () => {
    const a = ensureCatalog([], "Oasi Racconigi", 1);
    const again = ensureCatalog(a.list, "oasi racconigi ", 5);
    expect(again.list).toHaveLength(1);
    expect(again.catalog.id).toBe(a.catalog.id);
  });
  it("a later import into the same catalog adds only the new photos", () => {
    let c: Catalog = ensureCatalog([], "Oasi", 1).catalog;
    c = addToCatalog(c, [photo("A.CR2", 10), photo("B.CR2", 20)], 2);
    c = addToCatalog(c, [photo("B.CR2", 20), photo("C.CR2", 30)], 3);
    expect(c.photos.map((p) => p.orig)).toEqual(["A.CR2", "B.CR2", "C.CR2"]);
  });
  it("recognises a photo already in the catalog by original name and size", () => {
    const c = addToCatalog(ensureCatalog([], "Oasi", 1).catalog, [photo("A.CR2", 10)], 2);
    expect(inCatalog(c, { name: "a.cr2", size: 10 })).toBe(true);
    expect(inCatalog(c, { name: "A.CR2", size: 11 })).toBe(false);
    expect(inCatalog(null, { name: "A.CR2", size: 10 })).toBe(false);
  });
  it("stores stars changed in the grid", () => {
    const c = addToCatalog(ensureCatalog([], "Oasi", 1).catalog, [photo("A.CR2", 10, 2)], 2);
    const next = syncCatalogTags(c, [{ name: "A.CR2", rating: 4, locked: true, flagged: false }]);
    expect(next.photos[0]).toMatchObject({ rating: 4, locked: true });
    expect(syncCatalogTags(next, [{ name: "A.CR2", rating: 4, locked: true, flagged: false }])).toBe(next);
  });
  it("makes a folder-safe name", () => {
    expect(catalogFolder(' Oasi: 1/2 "sera". ')).toBe("Oasi_ 1_2 _sera_");
    expect(catalogFolder("///")).toBe("___");
    expect(catalogFolder(" . ")).toBe("Catalogo");
  });
});
