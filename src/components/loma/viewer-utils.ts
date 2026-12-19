import { superResolve } from "./detail-ai";
import { densityBytes, type CropRect } from "./crop-output";
import { stripBlob } from "./sanitize";
import { type Adjust, defaultAdjust, developCanvas, isNeutral } from "./develop";
export { type Adjust, defaultAdjust };

/** Redraws pixels on a blank canvas: output carries no EXIF/IPTC/XMP/C2PA/AI chunks. */
export async function renderClean(
  img: HTMLImageElement,
  adjust: Adjust,
  crop: CropRect | null,
  type: "image/png" | "image/jpeg" | "image/webp" = "image/png",
): Promise<Blob> {
  const encode = async (canvas: HTMLCanvasElement) => {
    let final = canvas;
    if (crop?.output) {
      final = document.createElement("canvas");
      final.width = crop.output.width; final.height = crop.output.height;
      const ctx = final.getContext("2d")!;
      ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = "high";
      ctx.drawImage(canvas, 0, 0, final.width, final.height);
    }
    const raw = await new Promise<Blob>((res, rej) => final.toBlob(b => b ? res(b) : rej(new Error("export")), type, 0.97));
    const clean = await stripBlob(raw);
    if (!crop?.output) return clean;
    return new Blob([densityBytes(new Uint8Array(await clean.arrayBuffer()), type, crop.output.ppi) as BlobPart], { type });
  };
  const sx = crop?.x ?? 0, sy = crop?.y ?? 0;
  const sw = Math.round(crop?.w ?? img.naturalWidth), sh = Math.round(crop?.h ?? img.naturalHeight);
  const src = document.createElement("canvas");
  src.width = sw; src.height = sh;
  src.getContext("2d")!.drawImage(img, sx, sy, crop?.w ?? sw, crop?.h ?? sh, 0, 0, sw, sh);
  // Neutral settings: skip the pixel pipeline (big speed-up for Pulisci/Salva).
  const developed = isNeutral(adjust) ? src : developCanvas(src, sw, sh, adjust, 1, false, { fullW: img.naturalWidth, fullH: img.naturalHeight, ox: sx, oy: sy }).canvas;
  // Super Risoluzione is applied only here (export), after development.
  const dev = adjust.srScale > 1 ? superResolve(developed, adjust.srScale, adjust.srProfile).canvas : developed;
  if (dev === src && !adjust.rotation && !adjust.straighten && !adjust.flipH && !adjust.flipV) {
    return encode(src);
  }
  const ang = ((adjust.rotation + adjust.straighten) * Math.PI) / 180;
  const cos = Math.abs(Math.cos(ang)), sin = Math.abs(Math.sin(ang));
  const c = document.createElement("canvas");
  c.width = Math.round(sw * cos + sh * sin);
  c.height = Math.round(sw * sin + sh * cos);
  const ctx = c.getContext("2d")!;
  ctx.translate(c.width / 2, c.height / 2);
  ctx.rotate(ang);
  ctx.scale(adjust.flipH ? -1 : 1, adjust.flipV ? -1 : 1);
  ctx.drawImage(dev, -sw / 2, -sh / 2);
  // Canvas output carries no source metadata; scrub any encoder-added chunks/segments anyway.
  return encode(c);
}

/** Saves a file: Android APK writes it to Pictures/LoMa via the native bridge (shows in Galleria), else browser download. */
export function download(blob: Blob, name: string) {
  const a0 = typeof window !== "undefined" ? (window as any).LomaAndroid : null;
  if (a0?.saveCommit) {
    void import("./android-share").then((m) => m.androidSave(blob, name)).then((ok) => { if (!ok) browserDownload(blob, name); });
    return;
  }
  browserDownload(blob, name);
}

function browserDownload(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export const baseName = (n: string) => n.replace(/\.[^.]+$/, "");

export function formatBytes(b: number) {
  if (b < 1024) return `${b} B`;
  if (b < 1024 ** 2) return `${(b / 1024).toFixed(1)} KB`;
  return `${(b / 1024 ** 2).toFixed(2)} MB`;
}

export function exposure(t?: number) {
  if (!t) return undefined;
  return t >= 1 ? `${t} s` : `1/${Math.round(1 / t)} s`;
}

export function nativeScreenSize() {
  const dpr = window.devicePixelRatio || 1;
  return { w: Math.round(window.screen.width * dpr), h: Math.round(window.screen.height * dpr), dpr };
}
