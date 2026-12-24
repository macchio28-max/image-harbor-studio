import { BookOpen, FolderOpen, Images, Trash2, X } from "lucide-react";
import type { Recent } from "./recent";

const ICON = { catalog: BookOpen, folder: FolderOpen, files: Images };
const KIND = { catalog: "Catalogo", folder: "Cartella", files: "Foto scelte" };

export function RecentList({ items, onOpen, onForget }: { items: Recent[]; onOpen: (r: Recent) => void; onForget?: (r: Recent) => void }) {
  return (
    <ul className="space-y-1.5 text-left">
      {items.map((r) => {
        const I = ICON[r.kind];
        return (
          <li key={r.id} className="flex items-center gap-1 rounded-lg border border-border bg-secondary">
            <button onClick={() => onOpen(r)} className="flex min-w-0 flex-1 items-center gap-3 rounded-lg px-3 py-2 text-left hover:bg-accent">
              <I className="h-5 w-5 shrink-0 text-primary" />
              <span className="min-w-0">
                <span className="block truncate text-sm font-medium">{r.name}</span>
                <span className="block truncate text-xs text-muted-foreground">{KIND[r.kind]} · {r.count} foto · {new Date(r.opened).toLocaleDateString("it-IT")}</span>
              </span>
            </button>
            {onForget && <button aria-label={`Togli ${r.name} dalle recenti`} onClick={() => onForget(r)} className="mr-1 shrink-0 rounded p-2 text-muted-foreground hover:bg-destructive/15 hover:text-destructive"><Trash2 className="h-4 w-4" /></button>}
          </li>
        );
      })}
    </ul>
  );
}

export function RecentDialog({ items, onOpen, onForget, onClose }: { items: Recent[]; onOpen: (r: Recent) => void; onForget: (r: Recent) => void; onClose: () => void }) {
  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-background/70 p-3" onPointerDown={(e) => { e.stopPropagation(); if (e.target === e.currentTarget) onClose(); }}>
      <div role="dialog" aria-label="Sessioni recenti" className="flex max-h-[90vh] w-full max-w-lg flex-col overflow-hidden rounded-xl border border-border bg-card shadow-2xl">
        <div className="flex items-center gap-2 border-b border-border px-4 py-3">
          <h2 className="min-w-0 flex-1 truncate text-sm font-semibold">Sessioni recenti</h2>
          <button aria-label="Chiudi" onClick={onClose} className="rounded p-1 hover:bg-accent"><X className="h-4 w-4" /></button>
        </div>
        <div className="overflow-y-auto p-3">
          {items.length ? <RecentList items={items} onOpen={onOpen} onForget={onForget} />
            : <p className="py-6 text-center text-sm text-muted-foreground">Ancora nessuna sessione: compare qui dopo aver aperto una cartella, più foto o un catalogo.</p>}
        </div>
      </div>
    </div>
  );
}
