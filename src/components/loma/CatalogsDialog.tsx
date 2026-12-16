import { useState } from "react";
import { BookOpen, Camera, FolderOpen, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { loadCatalogs, removeCatalog, saveCatalogs, type Catalog } from "./catalogs";

/** List of catalogs (one per shoot): reopen one, import more photos into it, or remove it from the list. */
export function CatalogsDialog({ current, canReopen, reopenHint, root, onChangeRoot, onOpen, onImportInto, onRemoved, onClose }: {
  current: string | null; canReopen: boolean; reopenHint: string; root?: string | undefined; onChangeRoot?: (() => void) | undefined;
  onOpen: (c: Catalog) => void; onImportInto: (id: string | null) => void; onRemoved: (id: string) => void; onClose: () => void;
}) {
  const [list, setList] = useState(loadCatalogs);
  const [asking, setAsking] = useState<string | null>(null);
  const remove = (id: string) => { const next = removeCatalog(loadCatalogs(), id); saveCatalogs(next); setList(next); setAsking(null); onRemoved(id); };
  const sorted = [...list].sort((a, b) => b.updated - a.updated);
  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/60 p-3" onPointerDown={(e) => { e.stopPropagation(); if (e.target === e.currentTarget) onClose(); }}>
      <div role="dialog" aria-label="Cataloghi" className="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-border bg-toolbar text-foreground shadow-2xl">
        <div className="flex items-center gap-2 border-b border-border px-4 py-3">
          <BookOpen className="h-5 w-5 shrink-0 text-primary" />
          <h2 className="min-w-0 flex-1 truncate text-sm font-semibold">Cataloghi</h2>
          <button aria-label="Chiudi" onClick={onClose} className="rounded p-1 hover:bg-accent"><X className="h-4 w-4" /></button>
        </div>
        <div className="flex-1 space-y-2 overflow-y-auto p-3">
          {!sorted.length && <p className="py-8 text-center text-sm text-muted-foreground">Nessun catalogo ancora. Il primo nasce quando importi le foto da fotocamera o scheda.</p>}
          {sorted.map((c) => (
            <div key={c.id} className={`rounded-lg border bg-secondary p-3 ${current === c.id ? "border-primary" : "border-border"}`}>
              <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
                <div className="min-w-0">
                  <div className="truncate text-sm font-medium">{c.name}</div>
                  <div className="text-xs text-muted-foreground">{c.photos.length} foto · ultimo import {new Date(c.updated).toLocaleDateString("it-IT")}{current === c.id ? " · aperto" : ""}</div>
                </div>
                <button aria-label={`Rimuovi ${c.name} dall'elenco`} onClick={() => setAsking(c.id)} className="shrink-0 rounded p-1.5 text-destructive hover:bg-destructive/15"><Trash2 className="h-4 w-4" /></button>
              </div>
              {asking === c.id ? (
                <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
                  <span className="min-w-0 flex-1">Tolgo il catalogo dall'elenco? Le foto restano nella loro cartella.</span>
                  <Button size="sm" variant="destructive" onClick={() => remove(c.id)}>Rimuovi</Button>
                  <Button size="sm" variant="secondary" onClick={() => setAsking(null)}>Annulla</Button>
                </div>
              ) : (
                <div className="mt-2 flex flex-wrap gap-2">
                  <Button size="sm" disabled={!canReopen || !c.photos.length} onClick={() => onOpen(c)}><FolderOpen className="mr-1 h-4 w-4" />Apri</Button>
                  <Button size="sm" variant="secondary" onClick={() => onImportInto(c.id)}><Camera className="mr-1 h-4 w-4" />Importa altre foto</Button>
                </div>
              )}
            </div>
          ))}
          {!canReopen && sorted.length > 0 && <p className="text-xs text-muted-foreground">{reopenHint}</p>}
        </div>
        <div className="flex flex-wrap items-center gap-2 border-t border-border px-4 py-3 text-xs text-muted-foreground">
          {onChangeRoot && <><span className="min-w-0 flex-1 break-words">Cartella dei cataloghi: {root || "da scegliere al primo import"}</span><Button size="sm" variant="secondary" onClick={onChangeRoot}>Cambia cartella</Button></>}
          <Button size="sm" className="ml-auto" onClick={() => onImportInto(null)}><Camera className="mr-1 h-4 w-4" />Nuovo catalogo</Button>
        </div>
      </div>
    </div>
  );
}
