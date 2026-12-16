import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CameraImport, camMeta, takePendingCatalog } from "./CameraImport";
import { IMPORT_MODE_KEY, IMPORT_STARS_KEY } from "./camera-import";
import { addToCatalog, ensureCatalog, loadCatalogs, saveCatalogs } from "./catalogs";

const win = window as typeof window & { LomaAndroid?: unknown };
// Minimal TIFF header carrying only the Rating tag (0x4746), as the camera writes it.
const head = (stars: number) => btoa(String.fromCharCode(0x49, 0x49, 0x2a, 0, 8, 0, 0, 0, 1, 0, 0x46, 0x47, 3, 0, 1, 0, 0, 0, stars, 0, 0, 0, 0, 0, 0, 0));
let native: Record<string, ReturnType<typeof vi.fn>>;
const open = async (initialCatalog?: string) => {
  render(<CameraImport onClose={vi.fn()} onImportFiles={vi.fn()} initialCatalog={initialCatalog ?? null} />);
  await act(async () => { await vi.dynamicImportSettled(); });
  await act(async () => {});
};

beforeEach(() => {
  vi.useFakeTimers();
  localStorage.clear();
  localStorage.setItem(IMPORT_MODE_KEY, "stars");
  localStorage.setItem(IMPORT_STARS_KEY, "2");
  takePendingCatalog();
  native = {
    camScan: vi.fn(), camClose: vi.fn(), camDest: vi.fn(() => "Scheda SD / Foto"), pickFolder: vi.fn(),
    camStatus: vi.fn(() => JSON.stringify({ state: "ready", error: "", source: "Canon", count: 4, done: 4, total: 4 })),
    camItems: vi.fn(() => JSON.stringify([
      { i: 0, name: "one.cr2", size: 100, locked: false, head: head(1) },
      { i: 1, name: "two-a.cr2", size: 200, locked: false, head: head(2) },
      { i: 2, name: "two-b.cr2", size: 300, locked: false, head: head(2) },
      { i: 3, name: "three.cr2", size: 400, locked: false, head: head(3) },
    ])),
    camImport: vi.fn(), camImportTo: vi.fn(), cardScanSaved: vi.fn(() => true), cardPick: vi.fn(),
    ftpStatus: vi.fn(() => JSON.stringify({ running: false })),
  };
  win.LomaAndroid = native;
});
afterEach(() => { cleanup(); vi.useRealTimers(); delete win.LomaAndroid; });

describe("Camera import into catalogs", () => {
  it("shows only the photos with exactly the chosen stars", async () => {
    await open();
    expect(screen.getByRole("button", { name: /two-a\.cr2/ })).toBeTruthy();
    expect(screen.getByRole("button", { name: /two-b\.cr2/ })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /one\.cr2/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /three\.cr2/ })).toBeNull();
  });
  it("imports the chosen photos into the folder of a new catalog", async () => {
    await open();
    fireEvent.change(screen.getByLabelText("Nome del nuovo catalogo"), { target: { value: "Oasi Racconigi" } });
    fireEvent.click(screen.getByRole("button", { name: "Importa 2 foto" }));
    expect(native["camImportTo"]).toHaveBeenCalledWith("1,2", "Oasi Racconigi");
    expect(loadCatalogs().map((c) => c.name)).toEqual(["Oasi Racconigi"]);
    expect(takePendingCatalog()).toBe("Oasi Racconigi");
    expect(camMeta().get("two-a.cr2")).toMatchObject({ rating: 2, size: 200 });
  });
  it("a second import into the same catalog offers only the new photos", async () => {
    const made = ensureCatalog([], "Oasi Racconigi", 1);
    const cat = addToCatalog(made.catalog, [{ name: "two-a.cr2", orig: "two-a.cr2", size: 200, rating: 2, locked: false, flagged: false }], 2);
    saveCatalogs([cat]);
    await open(cat.id);
    expect(screen.queryByRole("button", { name: /two-a\.cr2/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Importa 1 foto" }));
    expect(native["camImportTo"]).toHaveBeenCalledWith("2", "Oasi Racconigi");
  });
  it("reads the card chosen before without opening Android's picker", async () => {
    await open();
    fireEvent.click(screen.getByRole("button", { name: "Scheda SD / lettore" }));
    expect(native["cardScanSaved"]).toHaveBeenCalledTimes(1);
    expect(native["cardPick"]).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Cambia scheda" }));
    expect(native["cardPick"]).toHaveBeenCalledTimes(1);
  });
});
