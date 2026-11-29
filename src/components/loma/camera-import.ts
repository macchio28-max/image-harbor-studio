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
