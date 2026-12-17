import { useEffect, useMemo, useRef, useState } from "react";
import { Camera, HardDrive, Lock, Star, X, Check, ImageOff, Loader2, FolderOpen, BookOpen, Square, ChevronsDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import { IMAGE_RE, readCullTags, scanCullBytes } from "./culling";
import { IMPORT_MODE_KEY, IMPORT_STARS_KEY, MODE_LABELS, loadMode, loadStars, type ImportMode, importId, loadImported, rememberImported, loadSkipImported, newForImport, SKIP_IMPORTED_KEY, INGEST_BATCH, ingestKey, loadIngest, memoValue, planIngest, saveIngest, type IngestEntry } from "./camera-import";
import { defaultCatalogName, ensureCatalog, inCatalog, loadCatalogs, saveCatalogs } from "./catalogs";

type Item = { key: string; idx: number; name: string; size: number; locked: boolean; rating: number; thumb: string | null; file?: File; slot?: number | undefined; t?: number | undefined };
type Status = { state: string; error: string; source: string; done: number; total: number; count: number; slots?: string[]; listed?: number; listing?: boolean };

const b64bytes = (s: string) => { const bin = atob(s); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u; };

/** Android meta map read by the shared-file receiver: original name → stars/lock chosen at import. */
export const camMeta = (): Map<string, { locked: boolean; rating: number; size: number }> => {
  const w = window as any;
  if (!w.__lomaCamMeta) w.__lomaCamMeta = new Map();
  return w.__lomaCamMeta;
};

async function thumbFromHead(head: Uint8Array): Promise<string | null> {
  try {
    const exifr = (await import("exifr")).default;
    const t = await exifr.thumbnail(head.buffer as ArrayBuffer);
    return t ? URL.createObjectURL(new Blob([t as BlobPart], { type: "image/jpeg" })) : null;
  } catch { return null; }
}

/** Catalog the photos being imported right now belong to (read when they arrive in the viewer). */
let pendingCatalog: string | null = null;
export const takePendingCatalog = () => { const c = pendingCatalog; pendingCatalog = null; return c; };

const MODE_HINTS: Record<ImportMode, string> = {
  locked: "Solo le foto protette col lucchetto in macchina.",
  lockedOrStars: "Protette oppure con le stelle che scegli.",
  stars: "Solo le foto con esattamente le stelle che scegli.",
  all: "Tutte le foto della scheda.",
};
const NEW_CATALOG = "\u0000new";

export function CameraImport({ onClose, onImportFiles, initialCatalog }: { onClose: () => void; onImportFiles: (f: File[], catalogId: string) => void; initialCatalog?: string | null }) {
  const bridge = (window as any).LomaAndroid;
  const native = !!bridge?.camScan;
  // Staged ingest: list the card first, then read newest shots first in blocks. Old APKs read the whole card in one go.
  const staged = !native || !!bridge?.camAnalyse;
  const [mode, setMode] = useState<ImportMode | null>(loadMode);
  const [stars, setStars] = useState(loadStars);
  const [catalogs, setCatalogs] = useState(loadCatalogs);
  const [catId, setCatId] = useState(() => (initialCatalog && loadCatalogs().some((c) => c.id === initialCatalog) ? initialCatalog : NEW_CATALOG));
  const [newName, setNewName] = useState(() => defaultCatalogName(new Date()));
  const catalog = catId === NEW_CATALOG ? null : catalogs.find((c) => c.id === catId) ?? null;
  const [items, setItems] = useState<Item[]>([]);
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [status, setStatus] = useState<Status>({ state: "idle", error: "", source: "", done: 0, total: 0, count: 0 });
  const [dest, setDest] = useState("");
  const [folderError, setFolderError] = useState("");
  const [receiverRunning, setReceiverRunning] = useState(false);
  const [onlySel, setOnlySel] = useState(false);
  const [slot, setSlot] = useState(0);
  const [skipDone, setSkipDone] = useState(loadSkipImported);
  const [imported, setImported] = useState(loadImported);
  const loaded = useRef(0);
  const [unread, setUnread] = useState(0);
  const touched = useRef(false);
  const dirInput = useRef<HTMLInputElement>(null);
  const [entries, setEntries] = useState<IngestEntry[]>([]);
  const [listed, setListed] = useState(false);
  const [reuse, setReuse] = useState(true);
  const listLoaded = useRef(0);
  const autoStarted = useRef(false);
  const halted = useRef(false);
  const webStop = useRef(false);
  const webFiles = useRef<File[]>([]);
  const dirty = useRef(false);
  const memo = useMemo(() => loadIngest(status.source), [status.source]);
  const memoRef = useRef(memo);
  memoRef.current = memo;
  const sourceRef = useRef(status.source);
  sourceRef.current = status.source;
  const note = (e: IngestEntry, rating: number, isLocked: boolean) => { if (e.t > 0) { memoRef.current.set(ingestKey(e), memoValue(rating, isLocked)); dirty.current = true; } };
  const persist = () => { if (dirty.current && sourceRef.current) { saveIngest(sourceRef.current, memoRef.current); dirty.current = false; } };

  const chooseMode = (m: ImportMode) => { setMode(m); touched.current = false; halted.current = false; localStorage.setItem(IMPORT_MODE_KEY, m); };
  const chooseStars = (n: number) => { setStars(n); touched.current = false; halted.current = false; localStorage.setItem(IMPORT_STARS_KEY, String(n)); };
  const chooseCatalog = (id: string) => { setCatId(id); touched.current = false; };

  // Re-apply the filter whenever the list or filter changes (until the user hand-edits the selection).
  const slots = status.slots ?? [];
  const onCard = useMemo(() => (slot && slots.length > 1 ? items.filter((i) => i.slot === slot) : items), [items, slot, slots.length]);
  const isDone = (i: Item) => imported.has(importId(status.source, i)) || inCatalog(catalog, i);
  const doneCount = useMemo(() => onCard.filter((i) => imported.has(importId(status.source, i)) || inCatalog(catalog, i)).length, [onCard, imported, status.source, catalog]);
  // Only the photos that match the filter (and are new for this catalog) are listed: the rest of the card stays out of sight.
  // Newest shots first, as they are read.
  const shown = useMemo(() => (mode ? newForImport(onCard, mode, stars, status.source, imported, skipDone, (i) => inCatalog(catalog, i)).sort((a, b) => (b.t ?? 0) - (a.t ?? 0)) : []), [onCard, mode, stars, status.source, imported, skipDone, catalog]);
  useEffect(() => { if (mode && !touched.current) setSel(new Set(shown.map((i) => i.key))); }, [shown, mode]);
  const chooseSlot = (n: number) => { setSlot(n); touched.current = false; };
  const toggleSkip = () => { const v = !skipDone; setSkipDone(v); touched.current = false; localStorage.setItem(SKIP_IMPORTED_KEY, v ? "1" : "0"); };
  useEffect(() => () => { items.forEach((i) => i.thumb && URL.revokeObjectURL(i.thumb)); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => { webStop.current = true; persist(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const reset = () => {
    persist();
    loaded.current = 0; listLoaded.current = 0; touched.current = false; autoStarted.current = false; halted.current = false; webStop.current = true;
    setSlot(0); setItems([]); setUnread(0); setEntries([]); setListed(false); setReuse(true);
    if (native) try { bridge.camClose?.(); } catch { /* ignore */ }
  };

  // Android: poll native scan/import progress and pull new items as they are found.
  useEffect(() => {
    if (!native) return;
    try { bridge.camClose?.(); bridge.camStagedMode?.(staged); setDest(bridge.camDest?.() || ""); } catch { /* ignore */ }
    const win = window as typeof window & { __lomaOnFolderPicked?: (display: string, error?: string) => void };
    const previous = win.__lomaOnFolderPicked;
    const onPicked = (display: string, error?: string) => {
      setFolderError(error || "");
      if (!error && display) setDest(display);
    };
    win.__lomaOnFolderPicked = onPicked;
    let stop = false;
    const tick = async () => {
      if (stop) return;
      try {
        const s = JSON.parse(bridge.camStatus()) as Status;
        if (staged && (s.listed ?? 0) > listLoaded.current) {
          const found: IngestEntry[] = [];
          for (;;) {
            const raw = JSON.parse(bridge.camList(listLoaded.current)) as { i: number; name: string; size: number; t?: number; locked?: boolean; slot?: number }[];
            if (!raw.length) break;
            listLoaded.current += raw.length;
            for (const r of raw) found.push({ idx: r.i, name: r.name, size: r.size, t: r.t ?? 0, slot: r.slot, locked: r.locked });
          }
          if (found.length) setEntries((p) => [...p, ...found]);
        }
        if (bridge.ftpStatus) setReceiverRunning(!!JSON.parse(bridge.ftpStatus()).running);
        const currentDest = bridge.camDest?.();
        if (currentDest) setDest(currentDest);
        // Pull everything read so far before showing the new state, so a finished block is never asked for twice.
        while (s.count > loaded.current) {
          const raw = JSON.parse(bridge.camItems(loaded.current)) as { i: number; name: string; size: number; locked: boolean; slot?: number; t?: number; thumb?: string; head?: string; head2?: string }[];
          if (!raw.length) break;
          loaded.current += raw.length;
          const next: Item[] = [];
          let blind = 0;
          for (const r of raw) {
            const head = r.head ? b64bytes(r.head) : null;
            // head2 = XMP block the tablet read separately because it lies beyond the first bytes (CR2 pointer, CR3 box).
            const rating = Math.max(head ? scanCullBytes(head).rating ?? 0 : 0, r.head2 ? scanCullBytes(b64bytes(r.head2)).rating ?? 0 : 0);
            if (!head) blind++;
            let thumb = r.thumb ? URL.createObjectURL(new Blob([b64bytes(r.thumb) as BlobPart], { type: "image/jpeg" })) : null;
            if (!thumb && head) thumb = await thumbFromHead(head);
            next.push({ key: String(r.i), idx: r.i, name: r.name, size: r.size, locked: r.locked, rating, thumb, slot: r.slot, t: r.t });
            if (head) note({ idx: r.i, name: r.name, size: r.size, t: r.t ?? 0, slot: r.slot }, rating, r.locked);
          }
          setItems((p) => { const have = new Set(p.map((i) => i.key)); return [...p, ...next.filter((i) => !have.has(i.key))]; });
          if (blind) setUnread((n) => n + blind);
        }
        setStatus(s);
        setListed(staged && !s.listing && (s.listed ?? 0) > 0 && listLoaded.current === s.listed && (s.state === "ready" || s.state === "scanning"));
      } catch (e) { console.warn("camStatus", e); }
      if (!stop) setTimeout(tick, 400);
    };
    tick();
    return () => {
      stop = true;
      if (win.__lomaOnFolderPicked === onPicked) {
        if (previous) win.__lomaOnFolderPicked = previous;
        else delete win.__lomaOnFolderPicked;
      }
    };
  }, [native]); // eslint-disable-line react-hooks/exhaustive-deps

  const scanUsb = () => {
    reset();
    const r = bridge.camScan();
    if (r === "none") setStatus((s) => ({ ...s, state: "error", error: "Nessuna fotocamera USB trovata. Collegala, accendila e imposta la modalità PC/PTP." }));
  };
  const pickCard = (forcePicker = false) => {
    if (native) {
      reset();
      // Card already authorised: read it straight away, without Android's folder picker.
      if (!forcePicker && bridge.cardScanSaved?.()) return;
      bridge.cardPick();
      return;
    }
    dirInput.current?.click();
  };
  const changeFolder = () => {
    setFolderError("");
    try { bridge.pickFolder(); }
    catch { setFolderError("Impossibile aprire la scelta della cartella. Riprova."); }
  };

  // Web/desktop: folder of the card through the browser picker; locks via read-only attribute on desktop.
  const loadFolder = (list: FileList | null) => {
    if (!list) return;
    reset();
    const files = Array.from(list).filter((f) => IMAGE_RE.test(f.name));
    webFiles.current = files;
    setEntries(files.map((f, idx) => ({ idx, name: f.name, size: f.size, t: f.lastModified })));
    setStatus({ state: "ready", error: "", source: "Scheda / cartella", done: 0, total: 0, count: 0 });
    setListed(files.length > 0);
  };
  const readWeb = async (idxs: number[]) => {
    webStop.current = false;
    setStatus((s) => ({ ...s, state: "scanning", done: 0, total: idxs.length }));
    const out: Item[] = [];
    const flush = (n: number) => { const add = out.splice(0); setItems((p) => [...p, ...add]); setStatus((s) => ({ ...s, done: n })); };
    for (let n = 0; n < idxs.length && !webStop.current; n++) {
      const i = idxs[n]!;
      const f = webFiles.current[i];
      if (!f) continue;
      const t = await readCullTags(f, { light: true }).catch(() => ({ rating: 0, locked: false }));
      const head = new Uint8Array(await f.slice(0, 256 * 1024).arrayBuffer());
      const thumb = /\.(jpe?g|png|webp)$/i.test(f.name) && f.size < 15e6 ? URL.createObjectURL(f) : await thumbFromHead(head);
      out.push({ key: String(i), idx: i, name: f.name, size: f.size, locked: t.locked, rating: t.rating, thumb, file: f, t: f.lastModified });
      note({ idx: i, name: f.name, size: f.size, t: f.lastModified }, t.rating, t.locked);
      if (n % 12 === 11) flush(n + 1);
    }
    flush(idxs.length);
    setStatus((s) => ({ ...s, state: "ready" }));
  };

  // What is still to be read: never a photo twice in a session, and nothing an earlier session already settled.
  const plan = useMemo(() => {
    const read = new Set(items.map((i) => i.idx));
    return planIngest(entries, { read, memo, reuse, mode: mode ?? "all", stars, done: (e) => skipDone && (imported.has(importId(status.source, e)) || inCatalog(catalog, e)) });
  }, [entries, items, memo, reuse, mode, stars, skipDone, imported, status.source, catalog]);
  const pending = plan.known.length + plan.fresh.length;
  const reading = status.state === "scanning";
  const readBlock = (idxs: number[]) => {
    const block = idxs.slice(0, INGEST_BATCH);
    if (!block.length) return;
    if (!native) { void readWeb(block); return; }
    setStatus((s) => ({ ...s, state: "scanning", done: 0, total: block.length }));
    bridge.camAnalyse(block.join(","));
  };
  const goOn = () => { halted.current = false; autoStarted.current = true; readBlock([...plan.known, ...plan.fresh]); };
  const stopReading = () => { halted.current = true; webStop.current = true; if (native) try { bridge.camStop?.(); } catch { /* ignore */ } };
  const readWholeCard = () => { halted.current = false; autoStarted.current = false; setReuse(false); };
  // The first block starts by itself; photos an earlier session found classified come back right away (they are few).
  useEffect(() => {
    if (!listed || !mode || reading || status.state !== "ready" || halted.current) return;
    if (plan.known.length) readBlock(plan.known);
    else if (!autoStarted.current && plan.fresh.length) {
      autoStarted.current = true;
      // Card read before: only the shots taken since start by themselves; going further back is the user's choice.
      if (plan.newer === null) readBlock(plan.fresh); else if (plan.newer > 0) readBlock(plan.fresh.slice(0, plan.newer));
    }
  }, [listed, mode, reading, status.state, plan]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (!reading) persist(); }, [reading]); // eslint-disable-line react-hooks/exhaustive-deps

  const chosen = useMemo(() => shown.filter((i) => sel.has(i.key)), [shown, sel]);
  const doImport = () => {
    if (!chosen.length) return;
    let target = catalog;
    if (!target) {
      const made = ensureCatalog(loadCatalogs(), newName, Date.now());
      saveCatalogs(made.list); setCatalogs(made.list); setCatId(made.catalog.id);
      target = made.catalog;
    }
    pendingCatalog = target.id;
    setImported(rememberImported(status.source, chosen));
    if (native) {
      const meta = camMeta();
      chosen.forEach((i) => meta.set(i.name, { locked: i.locked, rating: i.rating, size: i.size }));
      const csv = chosen.map((i) => i.idx).join(",");
      if (bridge.camImportTo) bridge.camImportTo(csv, target.folder); else bridge.camImport(csv);
      return;
    }
    const files = chosen.map((i) => { const f = i.file!; (f as any).lomaLocked = i.locked; (f as any).lomaRating = i.rating; (f as any).lomaOrig = i.name; (f as any).lomaSrcSize = i.size; return f; });
    onImportFiles(files, target.id);
    onClose();
  };
  useEffect(() => { if (status.state === "imported") onClose(); }, [status.state]); // eslint-disable-line react-hooks/exhaustive-deps

  const toggle = (k: string) => { touched.current = true; setSel((s) => { const n = new Set(s); if (n.has(k)) n.delete(k); else n.add(k); return n; }); };
  const busy = status.state === "scanning" || status.state === "permission" || status.state === "importing";
  const locked = onCard.filter((i) => i.locked).length, rated = onCard.filter((i) => i.rating > 0).length;
  const onCardTotal = listed ? (slot && slots.length > 1 ? entries.filter((e) => e.slot === slot).length : entries.length) : onCard.length;
  const chip = (a: boolean) => `rounded px-2.5 py-1 text-xs whitespace-nowrap ${a ? "bg-primary text-primary-foreground" : "bg-secondary text-secondary-foreground hover:bg-accent"}`;

  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/60 p-3" onPointerDown={(e) => e.stopPropagation()}>
      <div role="dialog" aria-label="Importa da fotocamera o scheda" className="flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-xl border border-border bg-toolbar text-foreground shadow-2xl">
        <div className="flex items-center gap-2 border-b border-border px-4 py-3">
          <Camera className="h-5 w-5 shrink-0 text-primary" />
          <h2 className="min-w-0 flex-1 truncate text-sm font-semibold">Importa da fotocamera / scheda</h2>
          <button aria-label="Chiudi" onClick={onClose} className="rounded p-1 hover:bg-accent"><X className="h-4 w-4" /></button>
        </div>

        {!mode ? (
          <div className="space-y-3 p-5">
            <p className="text-sm">Quale filtro vuoi già pronto ogni volta che importi? Potrai cambiarlo quando vuoi.</p>
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
              {(Object.keys(MODE_LABELS) as ImportMode[]).map((m) => (
                <button key={m} onClick={() => chooseMode(m)} className="rounded-lg border border-border bg-secondary p-4 text-left hover:border-primary">
                  <div className="text-sm font-medium">{MODE_LABELS[m]}</div>
                  <div className="mt-1 text-xs text-muted-foreground">{MODE_HINTS[m]}</div>
                </button>
              ))}
            </div>
          </div>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-2 border-b border-border px-4 py-2">
              {native && <Button size="sm" onClick={scanUsb} disabled={busy}><Camera className="mr-1 h-4 w-4" />Fotocamera USB</Button>}
              <Button size="sm" variant="secondary" onClick={() => pickCard()} disabled={busy}><HardDrive className="mr-1 h-4 w-4" />Scheda SD / lettore</Button>
              {native && bridge.cardScanSaved && <button className={chip(false)} disabled={busy} onClick={() => pickCard(true)}>Cambia scheda</button>}
              <input ref={dirInput} type="file" multiple className="hidden" {...({ webkitdirectory: "" } as any)} onChange={(e) => { loadFolder(e.target.files); e.target.value = ""; }} />
              <span className="mx-1 h-4 w-px bg-border" />
              {(Object.keys(MODE_LABELS) as ImportMode[]).map((m) => <button key={m} className={chip(mode === m)} onClick={() => chooseMode(m)}>{MODE_LABELS[m]}</button>)}
              {(mode === "lockedOrStars" || mode === "stars") && (
                <span className="flex items-center gap-1 text-xs text-muted-foreground">stelle esatte
                  <button className={chip(stars === 0)} aria-pressed={stars === 0} onClick={() => chooseStars(0)}>Qualsiasi</button>
                  {[1, 2, 3, 4, 5].map((n) => <button key={n} className={chip(stars === n)} aria-pressed={stars === n} aria-label={`Esattamente ${n} stelle`} onClick={() => chooseStars(n)}>{n}★</button>)}
                </span>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2 border-b border-border px-4 py-2 text-xs">
              <BookOpen className="h-4 w-4 shrink-0 text-primary" />
              <label htmlFor="cam-catalog" className="text-muted-foreground">Catalogo:</label>
              <select id="cam-catalog" value={catId} onChange={(e) => chooseCatalog(e.target.value)} disabled={busy} className="h-8 max-w-[60vw] rounded border border-border bg-background px-2 text-xs text-foreground">
                {catalogs.map((c) => <option key={c.id} value={c.id}>{c.name} · {c.photos.length} foto</option>)}
                <option value={NEW_CATALOG}>Nuovo catalogo…</option>
              </select>
              {catId === NEW_CATALOG && <input aria-label="Nome del nuovo catalogo" value={newName} onChange={(e) => setNewName(e.target.value)} disabled={busy} maxLength={80} placeholder="Nome del catalogo" className="h-8 min-w-0 flex-1 rounded border border-border bg-background px-2 text-xs text-foreground sm:max-w-xs" />}
              {catalog && <span className="text-muted-foreground">Le foto già presenti in questo catalogo non vengono riproposte.</span>}
            </div>
            {(slots.length > 1 || items.length > 0) && <div className="flex flex-wrap items-center gap-2 border-b border-border px-4 py-2 text-xs">
              {slots.length > 1 && <>
                <span className="text-muted-foreground">Importa da:</span>
                <button className={chip(slot === 0)} onClick={() => chooseSlot(0)}>Tutte le schede</button>
                {slots.map((l, k) => <button key={k} className={chip(slot === k + 1)} onClick={() => chooseSlot(k + 1)}>{l} · {items.filter((i) => i.slot === k + 1).length}</button>)}
                <span className="mx-1 h-4 w-px bg-border" />
              </>}
              <button role="switch" aria-checked={skipDone} onClick={toggleSkip} className="flex items-center gap-2">
                <span className={`relative h-4 w-7 rounded-full transition-colors ${skipDone ? "bg-primary" : "bg-secondary"}`}><span className={`absolute top-0.5 h-3 w-3 rounded-full bg-background transition-all ${skipDone ? "left-3.5" : "left-0.5"}`} /></span>
                Escludi già importate
              </button>
              {doneCount > 0 && <span className="text-muted-foreground">{doneCount} già importate</span>}
            </div>}
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-2 text-xs text-muted-foreground">
              {status.source && <span className="text-foreground">{status.source}</span>}
              {(items.length > 0 || listed) && <span>{onCardTotal} foto sulla scheda{listed ? ` · ${onCard.length} analizzate` : ""} · <Lock className="inline h-3 w-3" /> {locked} · <Star className="inline h-3 w-3" /> {rated}</span>}
              {busy && <span className="flex items-center gap-1 text-primary"><Loader2 className="h-3 w-3 animate-spin" />
                {status.state === "permission" ? "Consenti l'accesso alla fotocamera nella finestra di Android…" : status.state === "importing" ? `Importazione ${status.done}/${status.total}…` : staged && !listed ? `Elenco delle foto sulla scheda… ${status.done}` : listed ? `Analisi ${status.done}/${status.total}, dalle più recenti…` : `Lettura ${status.done}${status.total ? "/" + status.total : ""}…`}</span>}
              {status.error && <span className="text-destructive">{status.error}</span>}
              {unread > 0 && <span role="status" className="text-destructive">Stelle non leggibili per {unread} foto: la fotocamera non ha consegnato i dati. Usa «Cartella intera» o il lettore di schede.</span>}
              {native && <div className="ml-auto flex min-w-0 flex-wrap items-center gap-2">
                <span className="flex min-w-0 items-start gap-1"><FolderOpen className="h-3 w-3 shrink-0" /><span className="break-words">Destinazione: <span aria-label="Cartella di destinazione">{dest || "—"}</span></span></span>
                <Button size="sm" variant="secondary" onClick={changeFolder} disabled={busy || receiverRunning || !bridge.pickFolder} title={receiverRunning ? "Ferma il ricevitore FTP per cambiare cartella" : undefined}><FolderOpen className="mr-1 h-4 w-4" />Cambia cartella</Button>
                {receiverRunning && <span>Ferma il ricevitore FTP per cambiare cartella.</span>}
              </div>}
              {folderError && <span role="alert" className="text-destructive">{folderError}</span>}
            </div>
            {listed && <div role="group" aria-label="Analisi della scheda" className="flex flex-wrap items-center gap-2 border-t border-border px-4 py-2 text-xs">
              {reading
                ? <Button size="sm" variant="secondary" onClick={stopReading}><Square className="mr-1 h-3.5 w-3.5" />Ferma</Button>
                : pending > 0
                  ? <Button size="sm" onClick={goOn} disabled={busy}><ChevronsDown className="mr-1 h-4 w-4" />Prosegui: altri {Math.min(INGEST_BATCH, pending)} scatti</Button>
                  : <span className="text-muted-foreground">Scheda analizzata fino in fondo.</span>}
              {pending > 0 && <span className="text-muted-foreground">{pending} scatti ancora da analizzare</span>}
              {plan.skipped > 0 && <span className="text-muted-foreground">{plan.skipped} già analizzati in precedenza, non riletti</span>}
              {reuse && plan.skipped > 0 && <button className={chip(false)} disabled={busy} onClick={readWholeCard}>Rianalizza intera scheda</button>}
            </div>}
            <div className="min-h-[200px] flex-1 overflow-y-auto p-3">
            <div className="grid gap-2" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(140px, 1fr))", gridAutoRows: "142px" }}>
              {(onlySel ? chosen : shown).map((i) => (
                <button key={i.key} onClick={() => toggle(i.key)} aria-pressed={sel.has(i.key)} style={{ contentVisibility: "auto", containIntrinsicSize: "142px" }} className={`relative flex h-[142px] shrink-0 flex-col overflow-hidden rounded-md border-2 bg-background text-left ${sel.has(i.key) ? "border-primary" : "border-transparent opacity-60"}`}>
                  <div className="relative h-[108px] w-full shrink-0 bg-canvas">
                    {i.thumb ? <img src={i.thumb} alt={i.name} loading="lazy" decoding="async" className="h-full w-full object-contain" draggable={false} /> : <div className="flex h-full items-center justify-center text-muted-foreground"><ImageOff className="h-5 w-5" /></div>}
                    <span className={`absolute bottom-1 left-1 flex h-5 w-5 items-center justify-center rounded-full border-2 ${sel.has(i.key) ? "border-primary bg-primary text-primary-foreground" : "border-foreground/60 bg-background/60 text-transparent"}`}><Check className="h-3 w-3" /></span>
                    {isDone(i) && <span className="absolute left-1 top-1 rounded bg-background/85 px-1 text-[10px] text-muted-foreground">Già importata</span>}
                    {i.locked && <span className="absolute right-1 top-1 rounded bg-background/80 p-0.5 text-chart-3"><Lock className="h-3.5 w-3.5" /></span>}
                  </div>
                  <div className="flex items-center gap-1 px-1.5 py-1">
                    <span className="min-w-0 flex-1 truncate text-[11px]">{i.name}</span>
                    <span className="flex shrink-0 text-chart-3">{[1, 2, 3, 4, 5].map((n) => <Star key={n} className={`h-2.5 w-2.5 ${n <= i.rating ? "fill-current" : "opacity-25"}`} />)}</span>
                  </div>
                </button>
              ))}
              {(items.length > 0 || listed) && !shown.length && !busy && <div className="col-span-full py-10 text-center text-sm text-muted-foreground">{pending > 0 ? (plan.newer === 0 && !items.length ? "Nessuno scatto nuovo dall'ultima analisi. Premi «Prosegui» per andare più indietro." : "Nessuna foto con questo filtro tra gli scatti analizzati finora. Premi «Prosegui» per andare più indietro.") : plan.skipped > 0 && !doneCount ? "Nessuna foto nuova con questo filtro dall'ultima analisi." : doneCount > 0 && skipDone ? "Nessuna foto nuova con questo filtro: quelle classificate sono già state importate." : "Nessuna foto corrisponde a questo filtro."}</div>}
              {!items.length && !busy && !listed && <div className="col-span-full py-10 text-center text-sm text-muted-foreground">{native ? "Collega la fotocamera (USB) oppure scegli la scheda SD / il lettore." : "Scegli la cartella della scheda SD (di solito DCIM)."}</div>}
            </div>
            </div>
            <div className="flex flex-wrap items-center gap-2 border-t border-border px-4 py-3">
              <span className="text-sm">{chosen.length} di {shown.length} selezionate</span>
              <button className={chip(false)} onClick={() => { touched.current = true; setSel(new Set(shown.map((i) => i.key))); }}>Tutte</button>
              <button className={chip(false)} onClick={() => { touched.current = true; setSel(new Set()); }}>Nessuna</button>
              <button className={chip(onlySel)} aria-pressed={onlySel} onClick={() => setOnlySel((v) => !v)}>Mostra solo selezionate</button>
              <Button className="ml-auto" onClick={doImport} disabled={!chosen.length || busy}>Importa {chosen.length} foto</Button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
