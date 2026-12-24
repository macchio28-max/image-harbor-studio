import { useEffect, useState, type ReactNode } from "react";

export type RibbonTab = { id: string; label: string; content: ReactNode };
const TAB_KEY = "loma.ribbon.tab";

/** Word-style toolbar: section tabs on the first row, the tools of the chosen section on the second.
 *  On phones every section is listed, with its title, inside the "Altro" sheet. */
export function Ribbon({ brand, tabs, quick, phone, moreOpen, onPicked }: {
  brand: ReactNode; tabs: RibbonTab[]; quick: ReactNode; phone: boolean; moreOpen: boolean; onPicked: () => void;
}) {
  const [active, setActive] = useState(tabs[0]!.id);
  useEffect(() => { const t = localStorage.getItem(TAB_KEY); if (t && tabs.some((x) => x.id === t)) setActive(t); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const pick = (id: string) => { setActive(id); localStorage.setItem(TAB_KEY, id); };
  const current = tabs.find((t) => t.id === active) ?? tabs[0]!;

  if (phone) {
    return (
      <header className="flex shrink-0 items-center border-b border-border bg-toolbar py-1">
        {brand}
        {moreOpen && (
          <div onClick={(e) => { if ((e.target as HTMLElement).closest("button")) onPicked(); }}
            className="no-drag fixed inset-x-2 bottom-16 z-50 max-h-[65vh] space-y-2 overflow-y-auto rounded-xl border border-border bg-card p-2 shadow-2xl">
            <div className="flex flex-wrap gap-1">{quick}</div>
            {tabs.map((t) => (
              <section key={t.id} aria-label={t.label}>
                <h3 className="border-b border-border px-1 pb-1 text-xs font-semibold text-muted-foreground">{t.label}</h3>
                <div className="flex flex-wrap items-stretch gap-1 pt-1">{t.content}</div>
              </section>
            ))}
          </div>
        )}
      </header>
    );
  }

  return (
    <header className="shrink-0 border-b border-border bg-toolbar">
      <div className="drag-region flex items-center gap-2 border-b border-border pr-2">
        {brand}
        <div role="tablist" aria-label="Sezioni strumenti" className="no-drag flex min-w-0 flex-1 items-stretch gap-1 self-stretch overflow-x-auto">
          {tabs.map((t) => (
            <button key={t.id} role="tab" aria-selected={current.id === t.id} onClick={() => pick(t.id)}
              className={`shrink-0 whitespace-nowrap border-b-2 px-3 py-2 text-sm font-medium ${current.id === t.id ? "border-primary bg-accent text-foreground" : "border-transparent text-muted-foreground hover:bg-accent/60 hover:text-foreground"}`}>
              {t.label}
            </button>
          ))}
        </div>
        <div className="no-drag flex shrink-0 items-center gap-0.5">{quick}</div>
      </div>
      <div role="tabpanel" aria-label={current.label} className="no-drag flex items-stretch gap-1 overflow-x-auto px-2 py-1">
        {current.content}
      </div>
    </header>
  );
}

export function Tool({ icon, label, onClick, active, tip }: { icon: ReactNode; label: string; onClick: () => void; active?: boolean; tip?: string }) {
  return (
    <button onClick={onClick} title={tip ?? label}
      className={`no-drag flex min-w-[64px] shrink-0 flex-col items-center justify-start gap-1 rounded px-2 py-1 text-[11px] leading-tight hover:bg-accent ${active ? "bg-accent text-primary" : ""}`}>
      <span className="flex h-6 items-center justify-center [&_svg]:h-[22px] [&_svg]:w-[22px]">{icon}</span>
      <span className="whitespace-nowrap">{label}</span>
    </button>
  );
}

export function Quick({ icon, label, onClick, disabled, tip }: { icon: ReactNode; label: string; onClick: () => void; disabled?: boolean; tip?: string }) {
  return (
    <button onClick={onClick} disabled={disabled} title={tip ?? label} aria-label={label}
      className="no-drag inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded px-2 py-1.5 text-xs hover:bg-accent disabled:opacity-40 [&_svg]:h-4 [&_svg]:w-4">
      {icon}<span className="max-md:inline max-xl:hidden">{label}</span>
    </button>
  );
}
