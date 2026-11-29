import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CameraImport } from "./CameraImport";
import { IMPORT_MODE_KEY } from "./camera-import";

type NativeWindow = typeof window & {
  LomaAndroid?: unknown;
  __lomaOnFolderPicked?: (display: string, error?: string) => void;
};
const win = window as NativeWindow;
let destination: string;
let state: string;
let running: boolean;
let native: { camScan: ReturnType<typeof vi.fn>; camClose: ReturnType<typeof vi.fn>; camDest: ReturnType<typeof vi.fn>; camStatus: ReturnType<typeof vi.fn>; camItems: ReturnType<typeof vi.fn>; camImport: ReturnType<typeof vi.fn>; ftpStatus: ReturnType<typeof vi.fn>; pickFolder: ReturnType<typeof vi.fn> };
const open = async () => {
  const view = render(<CameraImport onClose={vi.fn()} onImportFiles={vi.fn()} />);
  await act(async () => {});
  return view;
};

beforeEach(() => {
  vi.useFakeTimers();
  localStorage.clear();
  localStorage.setItem(IMPORT_MODE_KEY, "locked");
  destination = "Memoria interna / Immagini / LoMa FTP";
  state = "ready";
  running = false;
  native = {
    camScan: vi.fn(), camClose: vi.fn(), camDest: vi.fn(() => destination),
    camStatus: vi.fn(() => JSON.stringify({ state, error: "", source: "Canon", count: 2, done: 2, total: 2 })),
    camItems: vi.fn(() => JSON.stringify([
      { i: 0, name: "locked.cr2", size: 100, locked: true },
      { i: 1, name: "other.cr2", size: 100, locked: false },
    ])),
    camImport: vi.fn(), ftpStatus: vi.fn(() => JSON.stringify({ running })), pickFolder: vi.fn(),
  };
  win.LomaAndroid = native;
});
afterEach(() => {
  cleanup(); vi.useRealTimers(); delete win.LomaAndroid; delete win.__lomaOnFolderPicked;
});

describe("Camera import destination", () => {
  it("opens the native picker and keeps the chosen photos for import", async () => {
    await open();
    fireEvent.click(screen.getByRole("button", { name: "Cambia cartella" }));
    expect(native.pickFolder).toHaveBeenCalledTimes(1);
    destination = "Scheda SD / Foto";
    act(() => win.__lomaOnFolderPicked?.(destination));
    expect(screen.getByLabelText("Cartella di destinazione").textContent).toBe(destination);
    fireEvent.click(screen.getByRole("button", { name: "Importa 1 foto" }));
    expect(native.camImport).toHaveBeenCalledWith("0");
  });
  it("reads the persisted native destination after reopening", async () => {
    const first = await open();
    destination = "Scheda SD / Foto";
    first.unmount();
    await open();
    expect(screen.getByLabelText("Cartella di destinazione").textContent).toBe(destination);
  });
  it("keeps the destination on cancellation or permission failure", async () => {
    await open();
    act(() => win.__lomaOnFolderPicked?.(""));
    expect(screen.getByLabelText("Cartella di destinazione").textContent).toBe(destination);
    act(() => win.__lomaOnFolderPicked?.("", "Permesso negato"));
    expect(screen.getByRole("alert").textContent).toBe("Permesso negato");
    expect(screen.getByLabelText("Cartella di destinazione").textContent).toBe(destination);
  });
  it.each(["scanning", "permission", "importing"])("blocks folder changes while %s", async (value) => {
    state = value;
    await open();
    fireEvent.click(screen.getByRole("button", { name: "Cambia cartella" }));
    expect(native.pickFolder).not.toHaveBeenCalled();
  });
  it("blocks changes during FTP reception and restores the previous callback on close", async () => {
    running = true;
    const previous = vi.fn();
    win.__lomaOnFolderPicked = previous;
    const view = await open();
    fireEvent.click(screen.getByRole("button", { name: "Cambia cartella" }));
    expect(native.pickFolder).not.toHaveBeenCalled();
    view.unmount();
    expect(win.__lomaOnFolderPicked).toBe(previous);
  });
});