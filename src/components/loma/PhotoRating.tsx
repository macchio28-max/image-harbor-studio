import { Flag, Lock, Star } from "lucide-react";
import type { CullItem } from "./culling";

export function PhotoRating({ photo, onChange }: { photo: CullItem; onChange: (change: Partial<CullItem>) => void }) {
  return (
    <div role="group" aria-label="Classificazione foto"
      onPointerDown={(e) => e.stopPropagation()} onPointerUp={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()} onWheel={(e) => e.stopPropagation()}
      className="no-drag absolute bottom-14 left-1/2 z-30 flex -translate-x-1/2 items-center rounded-lg border border-border bg-popover/90 p-1 shadow-lg backdrop-blur">
      {[1, 2, 3, 4, 5].map((n) => (
        <button key={n} aria-label={`Assegna ${n} ${n === 1 ? "stella" : "stelle"}`} aria-pressed={photo.rating === n}
          title={`${n} ${n === 1 ? "stella" : "stelle"} · ripeti per azzerare`}
          onClick={() => onChange({ rating: photo.rating === n ? 0 : n })}
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-md text-chart-3 hover:bg-accent focus-visible:outline-2 focus-visible:outline-primary">
          <Star className={`h-6 w-6 ${n <= photo.rating ? "fill-current" : "opacity-35"}`} />
        </button>
      ))}
      <span className="mx-1 h-6 w-px bg-border" />
      <button aria-label="Lucchetto foto" aria-pressed={photo.locked} onClick={() => onChange({ locked: !photo.locked })}
        className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-md hover:bg-accent focus-visible:outline-2 focus-visible:outline-primary ${photo.locked ? "text-chart-3" : "text-muted-foreground"}`}>
        <Lock className="h-5 w-5" />
      </button>
      <button aria-label="Flag foto" aria-pressed={photo.flagged} onClick={() => onChange({ flagged: !photo.flagged })}
        className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-md hover:bg-accent focus-visible:outline-2 focus-visible:outline-primary ${photo.flagged ? "text-primary" : "text-muted-foreground"}`}>
        <Flag className={`h-5 w-5 ${photo.flagged ? "fill-current" : ""}`} />
      </button>
    </div>
  );
}