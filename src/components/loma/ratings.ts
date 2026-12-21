// Stars / lock / flag given in the viewer are remembered per photo (name + exact size), so they come back
// when the same folder, disk or card is opened again. The original files are never rewritten.
export type Tags = { rating: number; locked: boolean; flagged: boolean };
type Row = [number, number, number, number]; // rating, locked, flagged, time (ms)
type Store = Record<string, Row>;
type Identity = { name: string; size: number };

export const RATINGS_KEY = "loma.ratings.v1";
export const RATINGS_MAX = 20000;

export const ratingKey = (i: Identity) => `${i.name.toLowerCase()}|${i.size}`;

const isRow = (r: unknown): r is Row => Array.isArray(r) && r.length === 4 && r.every((n) => typeof n === "number" && Number.isFinite(n));

let cache: Store | null = null;
/** Drops the in-memory copy (tests, or another tab changed the storage). */
export const resetRatings = () => { cache = null; };

export function loadRatings(): Store {
  if (cache) return cache;
  const out: Store = {};
  try {
    const v: unknown = JSON.parse(localStorage.getItem(RATINGS_KEY) || "{}");
    if (v && typeof v === "object" && !Array.isArray(v)) for (const [k, r] of Object.entries(v)) if (isRow(r)) out[k] = r;
  } catch { /* unreadable: start empty */ }
  cache = out;
  return out;
}

/** Keeps the most recently changed entries. */
export function pruneRatings(store: Store, max = RATINGS_MAX): Store {
  const keys = Object.keys(store);
  if (keys.length <= max) return store;
  keys.sort((a, b) => (store[b]?.[3] ?? 0) - (store[a]?.[3] ?? 0));
  const out: Store = {};
  for (const k of keys.slice(0, max)) { const r = store[k]; if (r) out[k] = r; }
  return out;
}

export function rememberRating(i: Identity, t: Tags, now: number) {
  const store = loadRatings();
  store[ratingKey(i)] = [Math.max(0, Math.min(5, Math.round(t.rating))), t.locked ? 1 : 0, t.flagged ? 1 : 0, now];
  cache = pruneRatings(store);
  try { localStorage.setItem(RATINGS_KEY, JSON.stringify(cache)); } catch { /* storage full: kept for this session */ }
}

export function savedRating(i: Identity): (Tags & { at: number }) | null {
  const r = loadRatings()[ratingKey(i)];
  return r ? { rating: r[0], locked: r[1] === 1, flagged: r[2] === 1, at: r[3] } : null;
}

// ---------- XMP sidecars (Lightroom Classic, Capture One, Bridge, Photo Mechanic) ----------
const NS: Record<string, string> = { xmp: "http://ns.adobe.com/xap/1.0/", xmpDM: "http://ns.adobe.com/xmp/1.0/DynamicMedia/" };

/** IMG_0001.CR3 → IMG_0001.xmp, the name those programs look for next to the photo. */
export const sidecarName = (photo: string) => photo.replace(/\.[^./\\]+$/, "") + ".xmp";

function setProp(doc: string, prefix: string, name: string, value: string): string {
  const q = `${prefix}:${name}`;
  const attr = new RegExp(`(\\b${q}\\s*=\\s*)(["'])[^"']*\\2`);
  if (attr.test(doc)) return doc.replace(attr, `$1$2${value}$2`);
  const el = new RegExp(`(<${q}>)[^<]*(</${q}>)`);
  if (el.test(doc)) return doc.replace(el, `$1${value}$2`);
  const ns = doc.includes(`xmlns:${prefix}=`) ? "" : ` xmlns:${prefix}="${NS[prefix] ?? ""}"`;
  return doc.replace(/<rdf:Description\b/, `<rdf:Description${ns} ${q}="${value}"`);
}

/** Sidecar text for these tags. An existing sidecar keeps everything else it holds (develop settings, keywords). */
export function xmpSidecar(t: { rating: number; flagged: boolean }, existing?: string | null): string {
  let doc = existing && /<rdf:Description\b/.test(existing) ? existing : [
    `<?xpacket begin="\uFEFF" id="W5M0MpCehiHzreSzNTczkc9d"?>`,
    `<x:xmpmeta xmlns:x="adobe:ns:meta/" x:xmptk="LoMa Viewer">`,
    ` <rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">`,
    `  <rdf:Description rdf:about=""/>`,
    ` </rdf:RDF>`,
    `</x:xmpmeta>`,
    `<?xpacket end="w"?>`,
  ].join("\n");
  doc = setProp(doc, "xmp", "Rating", String(Math.max(0, Math.min(5, Math.round(t.rating)))));
  if (t.flagged || /\bxmpDM:pick\b/.test(doc)) doc = setProp(doc, "xmpDM", "pick", t.flagged ? "1" : "0");
  return doc;
}

const stem = (f: File) => ((f as { webkitRelativePath?: string }).webkitRelativePath || f.name).replace(/\.[^./\\]+$/, "").toLowerCase();

/** Pairs each photo of an opened folder with the .xmp lying next to it, so its stars are read too. */
export function attachSidecars(all: File[]) {
  const by = new Map<string, File>();
  for (const f of all) if (/\.xmp$/i.test(f.name)) by.set(stem(f), f);
  if (!by.size) return;
  for (const f of all) {
    if (/\.xmp$/i.test(f.name)) continue;
    const s = by.get(stem(f));
    if (s) (f as unknown as { lomaSidecar?: File }).lomaSidecar = s;
  }
}
