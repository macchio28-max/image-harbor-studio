// Selective import from camera (USB/PTP) or memory card: pure selection rules shared by the dialog and tests.
export type ImportMode = "locked" | "lockedOrStars" | "all";
export type ImportCandidate = { key: string; name: string; locked: boolean; rating: number };

export const IMPORT_MODE_KEY = "loma.camImport.mode";
export const IMPORT_STARS_KEY = "loma.camImport.minStars";

export const MODE_LABELS: Record<ImportMode, string> = {
  locked: "Solo lucchettate",
  lockedOrStars: "Lucchettate o con stelle",
  all: "Cartella intera",
};

/** Which candidates a filter mode pre-selects. minStars applies only to "lockedOrStars". */
export function pickForImport(items: ImportCandidate[], mode: ImportMode, minStars = 1): Set<string> {
  const min = Math.max(1, Math.min(5, Math.round(minStars)));
  return new Set(
    items
      .filter((i) => mode === "all" || i.locked || (mode === "lockedOrStars" && i.rating >= min))
      .map((i) => i.key),
  );
}

export function loadMode(): ImportMode | null {
  try {
    const v = localStorage.getItem(IMPORT_MODE_KEY);
    return v === "locked" || v === "lockedOrStars" || v === "all" ? v : null;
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

/** Pre-selection: filter mode, then (when skipping) drop photos already imported from this same source. */
export function pickNew<T extends ImportCandidate & ImportIdentity>(items: T[], mode: ImportMode, minStars: number, source: string, imported: Set<string>, skip: boolean): Set<string> {
  const base = pickForImport(items, mode, minStars);
  if (!skip) return base;
  for (const i of items) if (imported.has(importId(source, i))) base.delete(i.key);
  return base;
}
