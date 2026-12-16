import { describe, expect, it } from "vitest";
import { scanCullBytes } from "./culling";

const enc = (s: string) => new TextEncoder().encode(s);

function tiffWithRating(r: number, prefix = 0) {
  const b = new Uint8Array(prefix + 64), dv = new DataView(b.buffer);
  const o = prefix;
  b[o] = 0x49; b[o + 1] = 0x49; dv.setUint16(o + 2, 42, true); dv.setUint32(o + 4, 8, true);
  dv.setUint16(o + 8, 1, true); dv.setUint16(o + 10, 0x4746, true); dv.setUint16(o + 12, 3, true); dv.setUint32(o + 14, 1, true); dv.setUint16(o + 18, r, true);
  return b;
}

describe("scanCullBytes", () => {
  it("reads 4 stars from an XMP attribute with double quotes", () => {
    expect(scanCullBytes(enc('xx <rdf:Description xmp:Rating="4"/>')).rating).toBe(4);
  });
  it("reads 3 stars from Canon-style single quotes (xmp:Rating='3')", () => {
    expect(scanCullBytes(enc("<rdf:Description rdf:about='' xmp:Rating='3'/>")).rating).toBe(3);
  });
  it("reads 5 stars from the element form <xmp:Rating>5</xmp:Rating>", () => {
    expect(scanCullBytes(enc("<xmp:Rating>5</xmp:Rating>")).rating).toBe(5);
  });
  it("reads 2 stars from the old xap: prefix", () => {
    expect(scanCullBytes(enc('xap:Rating="2"')).rating).toBe(2);
  });
  it("reads 3 stars from CR2 IFD0 tag 0x4746", () => {
    expect(scanCullBytes(tiffWithRating(3)).rating).toBe(3);
  });
  it("reads 4 stars from a CR3 CMT1 box", () => {
    const head = enc("....ftypcrx ....moov....uuid....CMT1");
    const tiff = tiffWithRating(4);
    const all = new Uint8Array(head.length + tiff.length);
    all.set(head); all.set(tiff, head.length);
    expect(scanCullBytes(all).rating).toBe(4);
  });
  it("reads 2 stars from the Exif segment of a JPEG", () => {
    const tiff = tiffWithRating(2);
    const head = new Uint8Array([0xff, 0xd8, 0xff, 0xe1, 0, 80, 0x45, 0x78, 0x69, 0x66, 0, 0]);
    const all = new Uint8Array(head.length + tiff.length);
    all.set(head); all.set(tiff, head.length);
    expect(scanCullBytes(all).rating).toBe(2);
  });
  it("reads 5 stars stored in the Exif sub-IFD instead of IFD0", () => {
    const b = new Uint8Array(96), dv = new DataView(b.buffer);
    b[0] = 0x49; b[1] = 0x49; dv.setUint16(2, 42, true); dv.setUint32(4, 8, true);
    dv.setUint16(8, 1, true); dv.setUint16(10, 0x8769, true); dv.setUint16(12, 4, true); dv.setUint32(14, 1, true); dv.setUint32(18, 40, true);
    dv.setUint16(40, 1, true); dv.setUint16(42, 0x4746, true); dv.setUint16(44, 3, true); dv.setUint32(46, 1, true); dv.setUint16(50, 5, true);
    expect(scanCullBytes(b).rating).toBe(5);
  });
  it("reads 3 stars from a CR3 CMT2 box", () => {
    const head = enc("....ftypcrx ....moov....uuid....CMT2");
    const tiff = tiffWithRating(3);
    const all = new Uint8Array(head.length + tiff.length);
    all.set(head); all.set(tiff, head.length);
    expect(scanCullBytes(all).rating).toBe(3);
  });
  it("unrated file stays at 0 stars", () => {
    expect(scanCullBytes(enc("<xmp:Rating>0</xmp:Rating>")).rating).toBe(0);
  });
});
