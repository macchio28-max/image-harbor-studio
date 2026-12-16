// Selective import from camera (USB/PTP) or memory card: pure selection rules shared by the dialog and tests.
export type ImportMode = "locked" | "lockedOrStars" | "stars" | "all";
export type ImportCandidate = { key: string; name: string; locked: boolean; rating: number };

export const IMPORT_MODE_KEY = "loma.camImport.mode";
/** Exact star count wanted by the star filters; 0 = any rated photo. */
export const IMPORT_STARS_KEY = "loma.camImport.exactStars";

export const MODE_LABELS: Record<ImportMode, string> = {
  locked: "Solo lucchettate",
  lockedOrStars: "Lucchettate o con stelle",
  stars: "Solo con stelle",
  all: "Cartella intera",
};

/** Star filters are exact: 2 means exactly two stars, never "two or more" or "up to two"; 0 means any rating. */
export function matchesImport(i: { locked: boolean; rating: number }, mode: ImportMode, stars = 0): boolean {
  const want = Math.max(0, Math.min(5, Math.round(stars)));
  const starOk = want === 0 ? i.rating > 0 : i.rating === want;
  if (mode === "all") return true;
  if (mode === "locked") return i.locked;
  return mode === "stars" ? starOk : i.locked || starOk;
}

/** Which candidates a filter mode pre-selects. */
export function pickForImport(items: ImportCandidate[], mode: ImportMode, stars = 0): Set<string> {
  return new Set(items.filter((i) => matchesImport(i, mode, stars)).map((i) => i.key));
}

export const loadStars = () => { try { const n = Number(localStorage.getItem(IMPORT_STARS_KEY)); return n >= 0 && n <= 5 ? Math.round(n) : 0; } catch { return 0; } };

export function loadMode(): ImportMode | null {
  try {
    const v = localStorage.getItem(IMPORT_MODE_KEY);
    return v === "locked" || v === "lockedOrStars" || v === "stars" || v === "all" ? v : null;
  } catch { return null; }
}

// ---- Already-imported memory: a photo is identified by source (camera/card), slot, name and size. ----
export const IMPORTED_KEY = "loma.camImport.imported";
export const SKIP_IMPORTED_KEY = "loma.camImport.skipImported";
export type ImportIdentity = { name: string; size: number; slot?: number | undefined };

export const importId = (source: string, i: ImportIdentity) => `${source}|${i.slot ?? 0}|${i.name}|${i.size}`;

export function loadImported(): Set<string> {
  try { const v = JSON.parse(localStorage.getItem(IMPORTED_KEY) || "[]"); return new Set(Array.isArray(v) ? v : []); } catch { return new Set(); }
}
export function rememberImported(source: string, items: ImportIdentity[]): Set<string> {
  const s = loadImported();
  items.forEach((i) => s.add(importId(source, i)));
  const arr = [...s].slice(-20000);
  try { localStorage.setItem(IMPORTED_KEY, JSON.stringify(arr)); } catch { /* full */ }
  return new Set(arr);
}
export const loadSkipImported = () => { try { return localStorage.getItem(SKIP_IMPORTED_KEY) !== "0"; } catch { return true; } };

/** Photos offered for import: they match the filter and (when skipping) are not already imported from this source or present in the chosen catalog. */
export function newForImport<T extends ImportCandidate & ImportIdentity>(items: T[], mode: ImportMode, stars: number, source: string, imported: Set<string>, skip: boolean, already?: (i: T) => boolean): T[] {
  return items.filter((i) => matchesImport(i, mode, stars) && !(skip && (imported.has(importId(source, i)) || already?.(i))));
}

/** Pre-selection: every photo offered for import. */
export function pickNew<T extends ImportCandidate & ImportIdentity>(items: T[], mode: ImportMode, stars: number, source: string, imported: Set<string>, skip: boolean, already?: (i: T) => boolean): Set<string> {
  return new Set(newForImport(items, mode, stars, source, imported, skip, already).map((i) => i.key));
}
