import { beforeEach, describe, expect, it } from "vitest";
import { describePick, forgetSession, loadRecent, loadResume, rememberSession, rootOf, type Recent } from "./recent";

const entry = (id: string, opened = 1): Recent => ({ id, kind: "folder", name: id, count: 2, opened });
const photo = (name: string, rel = "") => {
  const f = new File(["x"], name);
  if (rel) Object.defineProperty(f, "webkitRelativePath", { value: rel });
  return f;
};

describe("recent sessions", () => {
  beforeEach(() => localStorage.clear());

  it("puts the last opened session first, once, and resumes it", () => {
    rememberSession(entry("oasi"));
    rememberSession(entry("stadio"));
    rememberSession(entry("oasi", 3));
    expect(loadRecent().map((r) => r.id)).toEqual(["oasi", "stadio"]);
    expect(loadResume()).toBe("oasi");
  });

  it("keeps the ten newest and can forget one", () => {
    for (let i = 0; i < 12; i++) rememberSession(entry(`s${i}`));
    expect(loadRecent()).toHaveLength(10);
    expect(loadRecent()[0]!.id).toBe("s11");
    forgetSession("s11");
    expect(loadRecent()[0]!.id).toBe("s10");
    expect(loadResume()).toBeNull();
  });

  it("finds the picked folder from a file inside it", () => {
    expect(rootOf("/Volumes/SD/Oasi/sub/a.jpg", "Oasi/sub/a.jpg")).toBe("/Volumes/SD/Oasi");
    expect(rootOf("C:\\Foto\\Oasi\\a.jpg", "Oasi/a.jpg")).toBe("C:\\Foto\\Oasi");
    const r = describePick([photo("a.jpg", "Oasi/a.jpg"), photo("b.jpg", "Oasi/b.jpg")], (f) => `/Foto/Oasi/${f.name}`, 5);
    expect(r).toMatchObject({ kind: "folder", name: "Oasi", dir: "/Foto/Oasi", count: 2 });
  });

  it("remembers the chosen files of a selection, and ignores a single photo", () => {
    const r = describePick([photo("a.jpg"), photo("b.jpg")], (f) => `/Foto/Oasi/${f.name}`, 5);
    expect(r).toMatchObject({ kind: "files", paths: ["/Foto/Oasi/a.jpg", "/Foto/Oasi/b.jpg"] });
    expect(describePick([photo("a.jpg")], () => "", 5)).toBeNull();
  });
});
