export type CropSettings = { mode: "ratio" | "size"; width: string; height: string; unit: "px" | "cm"; ppi: string };
export type CropOutput = { width: number; height: number; ppi: number };
export type CropRect = { x: number; y: number; w: number; h: number; output?: CropOutput; settings?: CropSettings; ratio?: number | null };
export const emptyCropSettings: CropSettings = { mode: "ratio", width: "", height: "", unit: "cm", ppi: "300" };
export const cropNumber = (s: string) => Number(s.trim().replace(",", "."));
export function cropTarget(s: CropSettings): { ratio: number | null; output: CropOutput | null; error: string | null } {
  const w = cropNumber(s.width), h = cropNumber(s.height), ppi = cropNumber(s.ppi);
  if (!s.width && !s.height && s.mode === "ratio") return { ratio: null, output: null, error: null };
  if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) return { ratio: null, output: null, error: "Inserisci larghezza e altezza maggiori di zero." };
  if (s.mode === "ratio") return { ratio: w / h, output: null, error: null };
  if (!Number.isFinite(ppi) || ppi < 1 || ppi > 65535) return { ratio: null, output: null, error: "Inserisci una risoluzione tra 1 e 65535 ppi." };
  const width = Math.round(s.unit === "cm" ? w / 2.54 * ppi : w);
  const height = Math.round(s.unit === "cm" ? h / 2.54 * ppi : h);
  if (width < 1 || height < 1 || width > 16384 || height > 16384 || width * height > 64000000) return { ratio: null, output: null, error: "Dimensioni troppo grandi o troppo piccole: massimo 64 megapixel e 16384 px per lato." };
  return { ratio: width / height, output: { width, height, ppi }, error: null };
}
export function swapCrop(s: CropSettings): CropSettings { return { ...s, width: s.height, height: s.width }; }

/** Only newly requested print density is written; no source EXIF or private metadata. */
export function densityBytes(bytes: Uint8Array, type: string, ppi: number): Uint8Array {
  let insert: Uint8Array, at: number;
  if (type === "image/png") {
    insert = new Uint8Array(21);
    const dv = new DataView(insert.buffer);
    dv.setUint32(0, 9); insert.set([112, 72, 89, 115], 4);
    dv.setUint32(8, Math.round(ppi / 0.0254)); dv.setUint32(12, Math.round(ppi / 0.0254)); insert[16] = 1;
    let crc = 0xffffffff;
    for (const b of insert.subarray(4, 17)) { crc ^= b; for (let k = 0; k < 8; k++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0); }
    dv.setUint32(17, (crc ^ 0xffffffff) >>> 0); at = 33;
  } else if (type === "image/jpeg") {
    insert = new Uint8Array([255, 224, 0, 16, 74, 70, 73, 70, 0, 1, 2, 1, 0, 0, 0, 0, 0, 0]);
    const dv = new DataView(insert.buffer); dv.setUint16(12, Math.round(ppi)); dv.setUint16(14, Math.round(ppi)); at = 2;
  } else return bytes;
  const out = new Uint8Array(bytes.length + insert.length);
  out.set(bytes.subarray(0, at)); out.set(insert, at); out.set(bytes.subarray(at), at + insert.length); return out;
}
