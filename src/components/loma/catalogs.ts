// Catalogs (Lightroom-Classic style): one named, reopenable set of imported photos per shoot.
// The photos live in a sub-folder of the import destination; this file keeps the list and the pure rules.
export type CatalogPhoto = { name: string; orig: string; size: number; rating: number; locked: boolean; flagged: boolean };
export type Catalog = { id: string; name: string; folder: string; created: number; updated: number; photos: CatalogPhoto[] };

export const CATALOGS_KEY = "loma.catalogs.v1";
export const ACTIVE_CATALOG_KEY = "loma.catalogs.active";
export const CATALOG_ROOT_KEY = "loma.catalogs.root";

/** Folder-safe version of a catalog name (also used as the catalog id). */
export const catalogFolder = (name: string) =>
  name.replace(/[\\/<>:"|?*\u0000-\u001f]/g, "_").replace(/\s+/g, " ").replace(/^[.\s]+|[.\s]+$/g, "").slice(0, 80) || "Catalogo";

export const defaultCatalogName = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")} Sessione`;

const isPhoto = (p: any): p is CatalogPhoto => p && typeof p.name === "string" && typeof p.orig === "string" && typeof p.size === "number";
const isCatalog = (c: any): c is Catalog => c && typeof c.id === "string" && typeof c.name === "string" && typeof c.folder === "string" && Array.isArray(c.photos);

export function loadCatalogs(): Catalog[] {
  try {
    const v = JSON.parse(localStorage.getItem(CATALOGS_KEY) || "[]");
    return Array.isArray(v) ? v.filter(isCatalog).map((c) => ({ ...c, photos: c.photos.filter(isPhoto) })) : [];
  } catch { return []; }
}
export function saveCatalogs(list: Catalog[]) {
  try { localStorage.setItem(CATALOGS_KEY, JSON.stringify(list)); } catch { /* storage full */ }
}

/** Returns the catalog with this name (case-insensitive) or creates it; the same name always means the same catalog. */
export function ensureCatalog(list: Catalog[], name: string, now: number): { list: Catalog[]; catalog: Catalog } {
  const clean = name.trim() || "Catalogo";
  const folder = catalogFolder(clean);
  const found = list.find((c) => c.folder.toLowerCase() === folder.toLowerCase());
  if (found) return { list, catalog: found };
  const catalog: Catalog = { id: folder, name: clean, folder, created: now, updated: now, photos: [] };
  return { list: [...list, catalog], catalog };
}

type Identity = { name: string; size: number };
const photoKey = (name: string, size: number) => `${name.toLowerCase()}|${size}`;

/** A photo is already in the catalog when its original name and size match, whatever camera or card it comes from. */
export function inCatalog(c: Catalog | null | undefined, i: Identity): boolean {
  return !!c && c.photos.some((p) => photoKey(p.orig, p.size) === photoKey(i.name, i.size));
}

export function addToCatalog(c: Catalog, photos: CatalogPhoto[], now: number): Catalog {
  const seen = new Set(c.photos.map((p) => photoKey(p.orig, p.size)));
  const add = photos.filter((p) => { const k = photoKey(p.orig, p.size); if (seen.has(k)) return false; seen.add(k); return true; });
  return add.length ? { ...c, updated: now, photos: [...c.photos, ...add] } : c;
}

/** Stores stars / lock / flag changed in the grid; returns the same object when nothing changed. */
export function syncCatalogTags(c: Catalog, items: { name: string; rating: number; locked: boolean; flagged: boolean }[]): Catalog {
  const by = new Map(items.map((i) => [i.name, i]));
  let changed = false;
  const photos = c.photos.map((p) => {
    const i = by.get(p.name);
    if (!i || (i.rating === p.rating && i.locked === p.locked && i.flagged === p.flagged)) return p;
    changed = true;
    return { ...p, rating: i.rating, locked: i.locked, flagged: i.flagged };
  });
  return changed ? { ...c, photos } : c;
}

export const replaceCatalog = (list: Catalog[], c: Catalog) => list.map((x) => (x.id === c.id ? c : x));
export const removeCatalog = (list: Catalog[], id: string) => list.filter((c) => c.id !== id);

export const loadActiveCatalog = () => { try { return localStorage.getItem(ACTIVE_CATALOG_KEY); } catch { return null; } };
export const storeActiveCatalog = (id: string | null) => {
  try { if (id) localStorage.setItem(ACTIVE_CATALOG_KEY, id); else localStorage.removeItem(ACTIVE_CATALOG_KEY); } catch { /* ignore */ }
};
