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

// ---- Staged ingest: the card is listed first (cheap), then photos are read newest shot first, a block at a time. ----
/** Photos read per block before the user is asked whether to go on. */
export const INGEST_BATCH = 300;
export const INGEST_KEY = "loma.camImport.ingest";
/** A photo as listed on the card, before any of its bytes are read. `t` = shot date and time (ms). */
export type IngestEntry = { idx: number; name: string; size: number; t: number; slot?: number | undefined; locked?: boolean | undefined };
/** What an earlier reading found, per photo: stars (0-5) plus 8 when locked. */
export type IngestMemo = Map<string, number>;

/** Identity of a shot across sessions: shot date/time first, because numbering can repeat across cards and counter resets. */
export const ingestKey = (e: IngestEntry) => `${Math.round(e.t / 1000).toString(36)}|${e.name}|${e.size.toString(36)}|${e.slot ?? 0}`;
export const memoValue = (rating: number, locked: boolean) => Math.max(0, Math.min(5, Math.round(rating))) + (locked ? 8 : 0);

export type IngestPlan = {
  /** Read before: they match the filter and only need their thumbnail again. */
  known: number[];
  /** Never read (or to be read again), newest shot first. */
  fresh: number[];
  /** Read in an earlier session and left alone: not classified, outside the filter or already imported. */
  skipped: number;
  /** How many of `fresh` were shot after the latest photo read in an earlier session; null when this card was never read. */
  newer: number | null;
};

/**
 * Decides what still has to be read from the card. Photos read in this session are never read again;
 * photos read in an earlier session are left alone unless the current filter would list them.
 */
export function planIngest(entries: IngestEntry[], o: {
  read: Set<number>; memo: IngestMemo; reuse: boolean; mode: ImportMode; stars: number; done: (e: IngestEntry) => boolean;
}): IngestPlan {
  const known: IngestEntry[] = [], fresh: IngestEntry[] = [];
  let skipped = 0, last = -1;
  for (const e of entries) {
    const v = o.reuse ? o.memo.get(ingestKey(e)) : undefined;
    if (v !== undefined && e.t > last) last = e.t;
    if (o.read.has(e.idx)) continue;
    if (v === undefined) { fresh.push(e); continue; }
    if (o.done(e) || !matchesImport({ rating: v & 7, locked: e.locked ?? (v & 8) !== 0 }, o.mode, o.stars)) { skipped++; continue; }
    // "Cartella intera" lists everything, so earlier readings give no shortcut: read in blocks like the rest.
    (o.mode === "all" ? fresh : known).push(e);
  }
  const newest = (a: IngestEntry, b: IngestEntry) => b.t - a.t || (a.name < b.name ? 1 : a.name > b.name ? -1 : 0);
  return { known: known.sort(newest).map((e) => e.idx), fresh: fresh.sort(newest).map((e) => e.idx), skipped, newer: last < 0 ? null : fresh.filter((e) => e.t > last).length };
}

type IngestStore = Record<string, { at: number; m: Record<string, number> }>;
const readIngestStore = (): IngestStore => {
  try { const v = JSON.parse(localStorage.getItem(INGEST_KEY) || "{}"); return v && typeof v === "object" && !Array.isArray(v) ? v : {}; } catch { return {}; }
};
export function loadIngest(source: string): IngestMemo {
  const m = readIngestStore()[source]?.m;
  const out: IngestMemo = new Map();
  if (m && typeof m === "object") for (const [k, v] of Object.entries(m)) if (typeof v === "number") out.set(k, v);
  return out;
}
/** Keeps the readings of the last 4 cameras/cards, 15000 shots each. */
export function saveIngest(source: string, memo: IngestMemo, now = Date.now()) {
  if (!source) return;
  const store = readIngestStore();
  store[source] = { at: now, m: Object.fromEntries([...memo].slice(-15000)) };
  const keep = Object.entries(store).sort((a, b) => b[1].at - a[1].at).slice(0, 4);
  for (let n = keep.length; n > 0; n--) {
    try { localStorage.setItem(INGEST_KEY, JSON.stringify(Object.fromEntries(keep.slice(0, n)))); return; } catch { /* full: drop the oldest source */ }
  }
}
