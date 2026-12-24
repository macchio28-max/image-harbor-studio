// Recent sessions (Lightroom-Classic "Open Recent"): the last folders, photo selections and catalogs,
// so the previous work comes back without looking for the folder again.
import { IMAGE_RE } from "./culling";

export type Recent = {
  id: string;
  kind: "catalog" | "folder" | "files";
  name: string;
  count: number;
  opened: number;
  /** Desktop app: root folder of a folder session. */
  dir?: string;
  /** Desktop app: files of a selection session. */
  paths?: string[];
  /** Browser: a file-system handle is stored under this id. */
  handle?: boolean;
};

export const RECENT_KEY = "loma.recent.v1";
export const RESUME_KEY = "loma.recent.resume";
export const RECENT_MAX = 10;
const PATHS_MAX = 2000;

const isRecent = (r: any): r is Recent =>
  r && typeof r.id === "string" && typeof r.name === "string" && typeof r.count === "number" && typeof r.opened === "number" && ["catalog", "folder", "files"].includes(r.kind);

export function loadRecent(): Recent[] {
  try {
    const v = JSON.parse(localStorage.getItem(RECENT_KEY) || "[]");
    return Array.isArray(v) ? v.filter(isRecent) : [];
  } catch { return []; }
}
function save(list: Recent[]) {
  try { localStorage.setItem(RECENT_KEY, JSON.stringify(list)); } catch { /* storage full */ }
}

export const loadResume = () => { try { return localStorage.getItem(RESUME_KEY); } catch { return null; } };
export const storeResume = (id: string | null) => {
  try { if (id) localStorage.setItem(RESUME_KEY, id); else localStorage.removeItem(RESUME_KEY); } catch { /* ignore */ }
};

/** Puts the session on top, once, keeping the newest RECENT_MAX; it becomes the one resumed at start. */
export function rememberSession(entry: Recent): Recent[] {
  const all = [entry, ...loadRecent().filter((r) => r.id !== entry.id)];
  all.slice(RECENT_MAX).forEach((r) => void deleteHandles(r.id));
  const list = all.slice(0, RECENT_MAX);
  save(list);
  storeResume(entry.id);
  return list;
}

export function forgetSession(id: string): Recent[] {
  const list = loadRecent().filter((r) => r.id !== id);
  save(list);
  if (loadResume() === id) storeResume(null);
  void deleteHandles(id);
  return list;
}

/** Top folder of a folder pick: full disk path minus the part inside the picked folder. */
export function rootOf(path: string, relative: string): string {
  const sep = path.includes("\\") ? "\\" : "/";
  const inside = relative.split("/").filter(Boolean).length - 1;
  const parts = path.split(/[\\/]/);
  return parts.slice(0, parts.length - Math.max(1, inside)).join(sep);
}

const baseOf = (p: string) => p.split(/[\\/]/).filter(Boolean).pop() ?? p;

/** Describes a folder or multi-file pick. `pathOf` returns the disk path (desktop app only, "" elsewhere). */
export function describePick(files: File[], pathOf: (f: File) => string, now: number): Recent | null {
  const photos = files.filter((f) => IMAGE_RE.test(f.name));
  const first = photos[0];
  if (!first || photos.length < 2) return null;
  const rel = (first as File & { webkitRelativePath?: string }).webkitRelativePath ?? "";
  const path = pathOf(first);
  const count = photos.length;
  if (rel.includes("/")) {
    const name = rel.split("/")[0]!;
    const dir = path ? rootOf(path, rel) : "";
    return { id: `folder:${dir || name}`, kind: "folder", name, count, opened: now, ...(dir ? { dir } : {}) };
  }
  const paths = path ? photos.slice(0, PATHS_MAX).map(pathOf).filter(Boolean) : [];
  const parent = path ? baseOf(path.slice(0, path.length - first.name.length)) : "";
  const name = parent ? `${parent} · foto scelte` : `${first.name} e altre ${count - 1}`;
  return { id: `files:${path || first.name}:${count}`, kind: "files", name, count, opened: now, ...(paths.length ? { paths } : {}) };
}

// ---------- Browser file-system handles (Chrome/Edge): stored in IndexedDB, files read lazily ----------
const DB = "loma-recent", STORE = "handles";
function db(): Promise<IDBDatabase> {
  return new Promise((ok, ko) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE);
    r.onsuccess = () => ok(r.result);
    r.onerror = () => ko(r.error);
  });
}
async function tx<T>(mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const d = await db();
  return new Promise<T>((ok, ko) => {
    const t = d.transaction(STORE, mode);
    const r = run(t.objectStore(STORE));
    t.oncomplete = () => { d.close(); ok(r.result); };
    t.onerror = () => { d.close(); ko(t.error); };
  });
}
export const storeHandles = async (id: string, handles: unknown[]) => { await tx("readwrite", (s) => s.put(handles, id)); };
export async function readHandles(id: string): Promise<any[]> {
  try { return ((await tx("readonly", (s) => s.get(id))) as any[] | undefined) ?? []; } catch { return []; }
}
async function deleteHandles(id: string) {
  if (typeof indexedDB === "undefined") return;
  try { await tx("readwrite", (s) => s.delete(id)); } catch { /* ignore */ }
}

/** `ask` must only be true inside a click: the browser shows its permission question. */
export async function canRead(handle: any, ask: boolean): Promise<boolean> {
  const mode = { mode: "read" };
  const now = (await handle.queryPermission?.(mode)) ?? "granted";
  if (now === "granted") return true;
  return ask ? (await handle.requestPermission(mode)) === "granted" : false;
}

const withPath = (f: File, path: string) => {
  try { Object.defineProperty(f, "webkitRelativePath", { value: path, configurable: true }); } catch { /* keep the name */ }
  return f;
};

/** Every photo (and XMP sidecar) under a picked folder. */
export async function filesFromFolder(dir: any, prefix: string = dir.name): Promise<File[]> {
  const out: File[] = [];
  for await (const [name, h] of dir.entries()) {
    if (String(name).startsWith(".")) continue;
    if (h.kind === "directory") out.push(...(await filesFromFolder(h, `${prefix}/${name}`)));
    else if (IMAGE_RE.test(name) || /\.xmp$/i.test(name)) out.push(withPath(await h.getFile(), `${prefix}/${name}`));
  }
  return out;
}
