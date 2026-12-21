import { beforeEach, describe, expect, it } from "vitest";
import { readCullTags, scanXmpText } from "./culling";
import { RATINGS_KEY, attachSidecars, pruneRatings, rememberRating, resetRatings, savedRating, sidecarName, xmpSidecar } from "./ratings";

// jsdom's Blob has no text()/arrayBuffer(): read through FileReader, as a browser would return.
const read = (b: Blob, how: "readAsText" | "readAsArrayBuffer") => new Promise<any>((res, rej) => {
  const r = new FileReader(); r.onload = () => res(r.result); r.onerror = () => rej(r.error); r[how](b);
});
if (!Blob.prototype.text) Blob.prototype.text = function (this: Blob) { return read(this, "readAsText"); };
if (!Blob.prototype.arrayBuffer) Blob.prototype.arrayBuffer = function (this: Blob) { return read(this, "readAsArrayBuffer"); };

beforeEach(() => { localStorage.clear(); resetRatings(); });

describe("Remembered stars", () => {
  it("gives back the stars, lock and flag when the same photo is opened again", async () => {
    const first = new File(["raw-bytes"], "IMG_0001.CR3");
    expect((await readCullTags(first)).rating).toBe(0);
    rememberRating(first, { rating: 4, locked: true, flagged: true }, 1000);
    resetRatings(); // as after closing and reopening the app
    const again = new File(["raw-bytes"], "img_0001.cr3");
    expect(await readCullTags(again)).toEqual({ rating: 4, locked: true, flagged: true });
  });
  it("does not give them to a different photo with the same name", () => {
    rememberRating({ name: "IMG_0001.CR3", size: 100 }, { rating: 5, locked: false, flagged: false }, 1);
    expect(savedRating({ name: "IMG_0001.CR3", size: 101 })).toBeNull();
  });
  it("remembers stars removed by the user", async () => {
    const f = new File([`<x xmp:Rating="3"/>`], "a.jpg");
    expect((await readCullTags(f)).rating).toBe(3);
    rememberRating(f, { rating: 0, locked: false, flagged: false }, 5);
    expect((await readCullTags(f)).rating).toBe(0);
  });
  it("keeps the most recent entries when the list is full and ignores damaged data", () => {
    const kept = pruneRatings({ a: [1, 0, 0, 10], b: [2, 0, 0, 30], c: [3, 0, 0, 20] }, 2);
    expect(Object.keys(kept).sort()).toEqual(["b", "c"]);
    localStorage.setItem(RATINGS_KEY, "{broken");
    resetRatings();
    expect(savedRating({ name: "a", size: 1 })).toBeNull();
  });
});

describe("XMP sidecars", () => {
  it("names the sidecar after the photo and writes stars other programs read", () => {
    expect(sidecarName("IMG_0001.CR3")).toBe("IMG_0001.xmp");
    const x = xmpSidecar({ rating: 3, flagged: true });
    expect(x).toContain(`xmp:Rating="3"`);
    expect(x).toContain(`xmlns:xmp="http://ns.adobe.com/xap/1.0/"`);
    expect(scanXmpText(x)).toEqual({ rating: 3, flagged: true });
  });
  it("updates an existing sidecar without losing its other settings", () => {
    const old = `<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF><rdf:Description rdf:about="" xmlns:xmp="http://ns.adobe.com/xap/1.0/" xmlns:crs="http://ns.adobe.com/camera-raw-settings/1.0/" xmp:Rating="1" crs:Exposure2012="+0.50"/></rdf:RDF></x:xmpmeta>`;
    const x = xmpSidecar({ rating: 5, flagged: false }, old);
    expect(x).toContain(`crs:Exposure2012="+0.50"`);
    expect(x).toContain(`xmp:Rating="5"`);
    expect(x).not.toContain(`xmp:Rating="1"`);
    expect(x.match(/xmlns:xmp=/g)).toHaveLength(1);
    const bare = xmpSidecar({ rating: 2, flagged: false }, `<rdf:RDF><rdf:Description rdf:about="" crs:Exposure2012="0"/></rdf:RDF>`);
    expect(scanXmpText(bare).rating).toBe(2);
    expect(bare).toContain(`crs:Exposure2012="0"`);
  });
  it("reads the stars from the sidecar next to a photo, and the newer of sidecar and in-app stars wins", async () => {
    const photo = new File(["raw"], "IMG_7.CR3");
    const side = new File([xmpSidecar({ rating: 2, flagged: false })], "IMG_7.xmp", { lastModified: 2000 });
    attachSidecars([photo, side]);
    expect((await readCullTags(photo)).rating).toBe(2);
    rememberRating(photo, { rating: 5, locked: false, flagged: false }, 1000); // older than the sidecar
    expect((await readCullTags(photo)).rating).toBe(2);
    rememberRating(photo, { rating: 4, locked: false, flagged: false }, 3000); // newer than the sidecar
    expect((await readCullTags(photo)).rating).toBe(4);
  });
});
