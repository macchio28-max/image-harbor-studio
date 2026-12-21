import type { CullItem } from "./culling";
import { sidecarName, xmpSidecar } from "./ratings";

export type XmpExport = { count: number; where: string } | { count: 0; error: string } | null;

const sideText = async (i: CullItem): Promise<string | null> => {
  const s = (i.file as unknown as { lomaSidecar?: File }).lomaSidecar;
  try { return s ? await s.text() : null; } catch { return null; }
};

/**
 * Writes one .xmp per classified photo: next to the originals on the desktop app, into a folder chosen
 * by the user where the browser allows it, otherwise as a single ZIP. null = cancelled by the user.
 */
export async function exportSidecars(items: CullItem[]): Promise<XmpExport> {
  const list = items.filter((i) => i.rating > 0 || i.flagged);
  if (!list.length) return { count: 0, error: "Nessuna foto con stelle o flag da esportare." };
  const w = window as any;
  const desk = w.lomaDesktop;
  if (desk?.writeSidecar) {
    let count = 0;
    for (const i of list) {
      const p: string = (i.file as any).lomaPath || desk.getPathForFile?.(i.file) || "";
      if (!p) continue;
      const old: string | null = await desk.readSidecar(p).catch(() => null);
      if (await desk.writeSidecar(p, xmpSidecar(i, old)).catch(() => false)) count++;
    }
    if (count) return { count, where: "accanto alle foto" };
  }
  if (!w.LomaAndroid && typeof w.showDirectoryPicker === "function") {
    let dir: any;
    try { dir = await w.showDirectoryPicker({ id: "loma-xmp", mode: "readwrite" }); }
    catch (e: any) { if (e?.name === "AbortError") return null; }
    if (dir) {
      let count = 0;
      for (const i of list) {
        const name = sidecarName(i.file.name);
        let old: string | null = null;
        try { old = await (await (await dir.getFileHandle(name)).getFile()).text(); } catch { old = await sideText(i); }
        const h = await dir.getFileHandle(name, { create: true });
        const out = await h.createWritable();
        await out.write(xmpSidecar(i, old));
        await out.close();
        count++;
      }
      return { count, where: `nella cartella ${dir.name}` };
    }
  }
  const { zipSync, strToU8 } = await import("fflate");
  const files: Record<string, Uint8Array> = {};
  for (const i of list) files[sidecarName(i.file.name)] = strToU8(xmpSidecar(i, await sideText(i)));
  const blob = new Blob([zipSync(files) as BlobPart], { type: "application/zip" });
  const count = Object.keys(files).length;
  if (w.LomaAndroid?.saveCommit) {
    const { androidSave } = await import("./android-share");
    return (await androidSave(blob, "LoMa-XMP.zip"))
      ? { count, where: "in Download/LoMa (LoMa-XMP.zip)" }
      : { count: 0, error: "Per salvare i file XMP sul tablet serve la nuova APK." };
  }
  const { download } = await import("./viewer-utils");
  download(blob, "LoMa-XMP.zip");
  return { count, where: "nel file LoMa-XMP.zip" };
}
