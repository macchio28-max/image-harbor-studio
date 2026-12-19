import { cropTarget, emptyCropSettings, swapCrop, type CropSettings } from "./crop-output";
const PRESETS = [
  { label: "10 × 15 cm · 300 ppi", width: "10", height: "15", unit: "cm" },
  { label: "13 × 18 cm · 300 ppi", width: "13", height: "18", unit: "cm" },
  { label: "20 × 30 cm · 300 ppi", width: "20", height: "30", unit: "cm" },
  { label: "30 × 40 cm · 300 ppi", width: "30", height: "40", unit: "cm" },
  { label: "30 × 45 cm · 300 ppi", width: "30", height: "45", unit: "cm" },
  { label: "A4 · 300 ppi", width: "21", height: "29,7", unit: "cm" },
  { label: "A3 · 300 ppi", width: "29,7", height: "42", unit: "cm" },
  { label: "1920 × 1080 px · 72 ppi", width: "1920", height: "1080", unit: "px" },
  { label: "2560 × 1440 px · 72 ppi", width: "2560", height: "1440", unit: "px" },
  { label: "3840 × 2160 px · 72 ppi", width: "3840", height: "2160", unit: "px" },
] as const;
export function CropDimensions({ value, onChange }: { value: CropSettings; onChange: (v: CropSettings) => void }) {
  const target = cropTarget(value);
  const cls = "w-full min-w-0 rounded border border-border bg-secondary px-2 py-1.5 text-sm";
  return <div className="space-y-2">
    <label className="block text-xs">Modalità ritaglio<select aria-label="Modalità ritaglio" className={cls} value={value.mode} onChange={e => onChange({ ...value, mode: e.target.value as CropSettings["mode"] })}><option value="ratio">Rapporto</option><option value="size">L × A × Risoluzione</option></select></label>
    {value.mode === "size" && <label className="block text-xs">Formati rapidi<select aria-label="Formati rapidi" className={cls} value="" onChange={e => { const p = PRESETS[Number(e.target.value)]; if (p) onChange({ mode: "size", width: p.width, height: p.height, unit: p.unit, ppi: p.unit === "cm" ? "300" : "72" }); }}><option value="">Scegli un formato…</option>{PRESETS.map((p, i) => <option key={p.label} value={i}>{p.label}</option>)}</select></label>}
    <div className="grid grid-cols-2 gap-2">
      <label className="min-w-0 text-xs">Larghezza<input aria-label="Larghezza ritaglio" inputMode="decimal" className={cls} value={value.width} onChange={e => onChange({ ...value, width: e.target.value })} /></label>
      <label className="min-w-0 text-xs">Altezza<input aria-label="Altezza ritaglio" inputMode="decimal" className={cls} value={value.height} onChange={e => onChange({ ...value, height: e.target.value })} /></label>
      {value.mode === "size" && <><label className="min-w-0 text-xs">Unità L / A<select aria-label="Unità dimensioni ritaglio" className={cls} value={value.unit} onChange={e => onChange({ ...value, unit: e.target.value as CropSettings["unit"] })}><option value="cm">cm</option><option value="px">px</option></select></label><label className="min-w-0 text-xs">Risoluzione (ppi)<input aria-label="Risoluzione ritaglio (ppi)" inputMode="decimal" className={cls} value={value.ppi} onChange={e => onChange({ ...value, ppi: e.target.value })} /></label></>}
    </div>
    <div className="flex gap-2"><button className="rounded bg-secondary px-2 py-1 text-xs" onClick={() => onChange(swapCrop(value))}>Scambia L / A</button><button className="rounded bg-secondary px-2 py-1 text-xs" onClick={() => onChange({ ...emptyCropSettings })}>Svuota campi</button></div>
    {target.error ? <p role="status" className="text-xs text-destructive">{target.error}</p> : target.output ? <p role="status" className="text-xs text-muted-foreground">{value.width} × {value.height} {value.unit} · {value.ppi} ppi → {target.output.width} × {target.output.height} px</p> : <p className="text-xs text-muted-foreground">Solo proporzioni, senza ricampionamento.</p>}
  </div>;
}
