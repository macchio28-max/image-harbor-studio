import { useEffect, useMemo, useRef, useState } from "react";
import { Camera, HardDrive, Lock, Star, X, Check, ImageOff, Loader2, FolderOpen } from "lucide-react";
import { Button } from "@/components/ui/button";
import { IMAGE_RE, readCullTags, scanCullBytes } from "./culling";
import { IMPORT_MODE_KEY, IMPORT_STARS_KEY, MODE_LABELS, loadMode, pickForImport, type ImportMode } from "./camera-import";

type Item = { key: string; idx: number; name: string; size: number; locked: boolean; rating: number; thumb: string | null; file?: File };
type Status = { state: string; error: string; source: string; done: number; total: number; count: number };

const b64bytes = (s: string) => { const bin = atob(s); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u; };

/** Android meta map read by the shared-file receiver: original name → stars/lock chosen at import. */
export const camMeta = (): Map<string, { locked: boolean; rating: number }> => {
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

export function CameraImport({ onClose, onImportFiles }: { onClose: () => void; onImportFiles: (f: File[]) => void }) {
  const bridge = (window as any).LomaAndroid;
  const native = !!bridge?.camScan;
  const [mode, setMode] = useState<ImportMode | null>(loadMode);
  const [minStars, setMinStars] = useState(() => Number(localStorage.getItem(IMPORT_STARS_KEY)) || 1);
  const [items, setItems] = useState<Item[]>([]);
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [status, setStatus] = useState<Status>({ state: "idle", error: "", source: "", done: 0, total: 0, count: 0 });
  const [dest, setDest] = useState("");
  const [folderError, setFolderError] = useState("");
  const [receiverRunning, setReceiverRunning] = useState(false);
  const [onlySel, setOnlySel] = useState(false);
  const loaded = useRef(0);
  const touched = useRef(false);
  const dirInput = useRef<HTMLInputElement>(null);

  const chooseMode = (m: ImportMode) => { setMode(m); touched.current = false; localStorage.setItem(IMPORT_MODE_KEY, m); };
  const chooseStars = (n: number) => { setMinStars(n); touched.current = false; localStorage.setItem(IMPORT_STARS_KEY, String(n)); };

  // Re-apply the filter whenever the list or filter changes (until the user hand-edits the selection).
  useEffect(() => { if (mode && !touched.current) setSel(pickForImport(items, mode, minStars)); }, [items, mode, minStars]);
  useEffect(() => () => { items.forEach((i) => i.thumb && URL.revokeObjectURL(i.thumb)); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const reset = () => { loaded.current = 0; touched.current = false; setItems([]); };

  // Android: poll native scan/import progress and pull new items as they are found.
  useEffect(() => {
    if (!native) return;
    try { bridge.camClose?.(); setDest(bridge.camDest?.() || ""); } catch { /* ignore */ }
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
        setStatus(s);
        if (bridge.ftpStatus) setReceiverRunning(!!JSON.parse(bridge.ftpStatus()).running);
        const currentDest = bridge.camDest?.();
        if (currentDest) setDest(currentDest);
        if (s.count > loaded.current) {
          const raw = JSON.parse(bridge.camItems(loaded.current)) as { i: number; name: string; size: number; locked: boolean; thumb?: string; head?: string }[];
          loaded.current += raw.length;
          const next: Item[] = [];
          for (const r of raw) {
            const head = r.head ? b64bytes(r.head) : null;
            const rating = head ? scanCullBytes(head).rating ?? 0 : 0;
            let thumb = r.thumb ? URL.createObjectURL(new Blob([b64bytes(r.thumb) as BlobPart], { type: "image/jpeg" })) : null;
            if (!thumb && head) thumb = await thumbFromHead(head);
            next.push({ key: String(r.i), idx: r.i, name: r.name, size: r.size, locked: r.locked, rating, thumb });
          }
          setItems((p) => [...p, ...next]);
        }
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
  const pickCard = () => {
    if (native) { reset(); bridge.cardPick(); return; }
    dirInput.current?.click();
  };
  const changeFolder = () => {
    setFolderError("");
    try { bridge.pickFolder(); }
    catch { setFolderError("Impossibile aprire la scelta della cartella. Riprova."); }
  };

  // Web/desktop: folder of the card through the browser picker; locks via read-only attribute on desktop.
  const loadFolder = async (list: FileList | null) => {
    if (!list) return;
    reset();
    const files = Array.from(list).filter((f) => IMAGE_RE.test(f.name));
    setStatus({ state: "scanning", error: "", source: "Scheda / cartella", done: 0, total: files.length, count: 0 });
    const out: Item[] = [];
    for (let i = 0; i < files.length; i++) {
      const f = files[i]!;
      const t = await readCullTags(f, { light: true }).catch(() => ({ rating: 0, locked: false }));
      const head = new Uint8Array(await f.slice(0, 256 * 1024).arrayBuffer());
      const thumb = /\.(jpe?g|png|webp)$/i.test(f.name) && f.size < 15e6 ? URL.createObjectURL(f) : await thumbFromHead(head);
      out.push({ key: String(i), idx: i, name: f.name, size: f.size, locked: t.locked, rating: t.rating, thumb, file: f });
      if (i % 12 === 11) { setItems([...out]); setStatus((s) => ({ ...s, done: i + 1 })); }
    }
    setItems(out);
    setStatus((s) => ({ ...s, state: "ready", done: files.length, count: out.length }));
  };

  const chosen = useMemo(() => items.filter((i) => sel.has(i.key)), [items, sel]);
  const doImport = () => {
    if (!chosen.length) return;
    if (native) {
      const meta = camMeta();
      chosen.forEach((i) => meta.set(i.name, { locked: i.locked, rating: i.rating }));
      bridge.camImport(chosen.map((i) => i.idx).join(","));
      return;
    }
    const files = chosen.map((i) => { const f = i.file!; (f as any).lomaLocked = i.locked; (f as any).lomaRating = i.rating; return f; });
    onImportFiles(files);
    onClose();
  };
  useEffect(() => { if (status.state === "imported") onClose(); }, [status.state]); // eslint-disable-line react-hooks/exhaustive-deps

  const toggle = (k: string) => { touched.current = true; setSel((s) => { const n = new Set(s); if (n.has(k)) n.delete(k); else n.add(k); return n; }); };
  const busy = status.state === "scanning" || status.state === "permission" || status.state === "importing";
  const locked = items.filter((i) => i.locked).length, rated = items.filter((i) => i.rating > 0).length;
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
            <div className="grid gap-2 sm:grid-cols-3">
              {(Object.keys(MODE_LABELS) as ImportMode[]).map((m) => (
                <button key={m} onClick={() => chooseMode(m)} className="rounded-lg border border-border bg-secondary p-4 text-left hover:border-primary">
                  <div className="text-sm font-medium">{MODE_LABELS[m]}</div>
                  <div className="mt-1 text-xs text-muted-foreground">{m === "locked" ? "Solo le foto protette col lucchetto in macchina." : m === "lockedOrStars" ? "Protette oppure con almeno una stella." : "Tutte le foto della scheda."}</div>
                </button>
              ))}
            </div>
          </div>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-2 border-b border-border px-4 py-2">
              {native && <Button size="sm" onClick={scanUsb} disabled={busy}><Camera className="mr-1 h-4 w-4" />Fotocamera USB</Button>}
              <Button size="sm" variant="secondary" onClick={pickCard} disabled={busy}><HardDrive className="mr-1 h-4 w-4" />Scheda SD / lettore</Button>
              <input ref={dirInput} type="file" multiple className="hidden" {...({ webkitdirectory: "" } as any)} onChange={(e) => { loadFolder(e.target.files); e.target.value = ""; }} />
              <span className="mx-1 h-4 w-px bg-border" />
              {(Object.keys(MODE_LABELS) as ImportMode[]).map((m) => <button key={m} className={chip(mode === m)} onClick={() => chooseMode(m)}>{MODE_LABELS[m]}</button>)}
              {mode === "lockedOrStars" && (
                <span className="flex items-center gap-1 text-xs text-muted-foreground">almeno
                  {[1, 2, 3, 4, 5].map((n) => <button key={n} className={chip(minStars === n)} onClick={() => chooseStars(n)}>{n}★</button>)}
                </span>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-2 text-xs text-muted-foreground">
              {status.source && <span className="text-foreground">{status.source}</span>}
              {items.length > 0 && <span>{items.length} foto · <Lock className="inline h-3 w-3" /> {locked} · <Star className="inline h-3 w-3" /> {rated}</span>}
              {busy && <span className="flex items-center gap-1 text-primary"><Loader2 className="h-3 w-3 animate-spin" />
                {status.state === "permission" ? "Consenti l'accesso alla fotocamera nella finestra di Android…" : status.state === "importing" ? `Importazione ${status.done}/${status.total}…` : `Lettura ${status.done}${status.total ? "/" + status.total : ""}…`}</span>}
              {status.error && <span className="text-destructive">{status.error}</span>}
              {native && <div className="ml-auto flex min-w-0 flex-wrap items-center gap-2">
                <span className="flex min-w-0 items-start gap-1"><FolderOpen className="h-3 w-3 shrink-0" /><span className="break-words">Destinazione: <span aria-label="Cartella di destinazione">{dest || "—"}</span></span></span>
                <Button size="sm" variant="secondary" onClick={changeFolder} disabled={busy || receiverRunning || !bridge.pickFolder} title={receiverRunning ? "Ferma il ricevitore FTP per cambiare cartella" : undefined}><FolderOpen className="mr-1 h-4 w-4" />Cambia cartella</Button>
                {receiverRunning && <span>Ferma il ricevitore FTP per cambiare cartella.</span>}
              </div>}
              {folderError && <span role="alert" className="text-destructive">{folderError}</span>}
            </div>
            <div className="min-h-[200px] flex-1 overflow-y-auto p-3">
            <div className="grid gap-2" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(140px, 1fr))", gridAutoRows: "142px" }}>
              {(onlySel ? chosen : items).map((i) => (
                <button key={i.key} onClick={() => toggle(i.key)} aria-pressed={sel.has(i.key)} style={{ contentVisibility: "auto", containIntrinsicSize: "142px" }} className={`relative flex h-[142px] shrink-0 flex-col overflow-hidden rounded-md border-2 bg-background text-left ${sel.has(i.key) ? "border-primary" : "border-transparent opacity-60"}`}>
                  <div className="relative h-[108px] w-full shrink-0 bg-canvas">
                    {i.thumb ? <img src={i.thumb} alt={i.name} loading="lazy" decoding="async" className="h-full w-full object-contain" draggable={false} /> : <div className="flex h-full items-center justify-center text-muted-foreground"><ImageOff className="h-5 w-5" /></div>}
                    <span className={`absolute bottom-1 left-1 flex h-5 w-5 items-center justify-center rounded-full border-2 ${sel.has(i.key) ? "border-primary bg-primary text-primary-foreground" : "border-foreground/60 bg-background/60 text-transparent"}`}><Check className="h-3 w-3" /></span>
                    {i.locked && <span className="absolute right-1 top-1 rounded bg-background/80 p-0.5 text-chart-3"><Lock className="h-3.5 w-3.5" /></span>}
                  </div>
                  <div className="flex items-center gap-1 px-1.5 py-1">
                    <span className="min-w-0 flex-1 truncate text-[11px]">{i.name}</span>
                    <span className="flex shrink-0 text-chart-3">{[1, 2, 3, 4, 5].map((n) => <Star key={n} className={`h-2.5 w-2.5 ${n <= i.rating ? "fill-current" : "opacity-25"}`} />)}</span>
                  </div>
                </button>
              ))}
              {!items.length && !busy && <div className="col-span-full py-10 text-center text-sm text-muted-foreground">{native ? "Collega la fotocamera (USB) oppure scegli la scheda SD / il lettore." : "Scegli la cartella della scheda SD (di solito DCIM)."}</div>}
            </div>
            </div>
            <div className="flex flex-wrap items-center gap-2 border-t border-border px-4 py-3">
              <span className="text-sm">{chosen.length} di {items.length} selezionate</span>
              <button className={chip(false)} onClick={() => { touched.current = true; setSel(new Set(items.map((i) => i.key))); }}>Tutte</button>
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
