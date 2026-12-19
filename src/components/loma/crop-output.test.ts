import { describe, expect, it } from "vitest";
import { cropTarget, densityBytes, emptyCropSettings, swapCrop } from "./crop-output";
describe("dimensioni esatte del ritaglio", () => {
  it("10 × 15 cm a 300 ppi produce 1181 × 1772 px", () => {
    const target = cropTarget({ mode: "size", width: "10", height: "15", unit: "cm", ppi: "300" });
    expect(target.output).toEqual({ width: 1181, height: 1772, ppi: 300 });
    expect(target.ratio).toBe(1181 / 1772);
  });
  it("pixel restano esatti cambiando ppi", () => {
    expect(cropTarget({ mode: "size", width: "1920", height: "1080", unit: "px", ppi: "240" }).output).toEqual({ width: 1920, height: 1080, ppi: 240 });
  });
  it("accetta centimetri con virgola", () => {
    expect(cropTarget({ mode: "size", width: "21", height: "29,7", unit: "cm", ppi: "300" }).output).toEqual({ width: 2480, height: 3508, ppi: 300 });
  });
  it("rapporto personalizzato non ricampiona", () => {
    expect(cropTarget({ ...emptyCropSettings, width: "16", height: "9" })).toEqual({ ratio: 16 / 9, output: null, error: null });
  });
  it("scambia dimensioni senza cambiare risoluzione", () => {
    expect(swapCrop({ mode: "size", width: "10", height: "15", unit: "cm", ppi: "300" })).toEqual({ mode: "size", width: "15", height: "10", unit: "cm", ppi: "300" });
  });
  it("svuotare campi torna libero", () => {
    expect(cropTarget(emptyCropSettings)).toEqual({ ratio: null, output: null, error: null });
  });
  it("blocca dimensioni incomplete, non valide e troppo grandi", () => {
    for (const width of ["", "-1", "abc", "100000"]) expect(cropTarget({ mode: "size", width, height: "15", unit: "cm", ppi: "300" }).error).toBeTruthy();
    expect(cropTarget({ mode: "size", width: "10", height: "15", unit: "cm", ppi: "0" }).error).toBeTruthy();
  });
  it("JPEG registra solo la densità in punti per pollice", () => {
    const b = densityBytes(new Uint8Array([255, 216, 255, 217]), "image/jpeg", 300);
    expect(b[13]).toBe(1);
    const dv = new DataView(b.buffer);
    expect(dv.getUint16(14)).toBe(300); expect(dv.getUint16(16)).toBe(300);
    expect([...b.slice(-2)]).toEqual([255, 217]);
  });
  it("PNG registra la densità equivalente a 300 ppi", () => {
    const source = new Uint8Array(45); source[44] = 42;
    const b = densityBytes(source, "image/png", 300);
    expect(new TextDecoder().decode(b.subarray(37, 41))).toBe("pHYs");
    expect(new DataView(b.buffer).getUint32(41)).toBe(11811);
    expect(new DataView(b.buffer).getUint32(45)).toBe(11811);
    expect(b[49]).toBe(1); expect(b[b.length - 1]).toBe(42);
  });
});
