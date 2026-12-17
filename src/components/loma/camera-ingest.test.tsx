import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CameraImport } from "./CameraImport";
import { IMPORT_MODE_KEY, INGEST_BATCH, ingestKey, loadIngest, memoValue, planIngest, saveIngest, type IngestEntry } from "./camera-import";

const HOUR = 3600_000;
const entry = (idx: number, t: number, extra: Partial<IngestEntry> = {}): IngestEntry => ({ idx, name: `IMG_${String(idx).padStart(4, "0")}.CR3`, size: 1000 + idx, t, ...extra });
const base = { read: new Set<number>(), memo: new Map<string, number>(), reuse: true, mode: "stars" as const, stars: 0, done: () => false };

describe("planIngest", () => {
  it("reads the most recent shots first, by shot date and time and not by file number", () => {
    // Second card restarted its numbering: the lowest number is the newest shot.
    const list = [entry(1, 3 * HOUR), entry(2, 1 * HOUR), entry(3, 2 * HOUR)];
    expect(planIngest(list, base).fresh).toEqual([1, 3, 2]);
  });
  it("after 1000 shots read, 300 new ones are the only ones to read", () => {
    const old = Array.from({ length: 1000 }, (_, i) => entry(i, i * 1000 + 1000));
    const memo = new Map(old.map((e) => [ingestKey(e), memoValue(0, false)]));
    const fresh = Array.from({ length: 300 }, (_, i) => entry(1000 + i, 2_000_000 + i * 1000));
    const plan = planIngest([...old, ...fresh], { ...base, memo });
    expect(plan.fresh).toHaveLength(300);
    expect(plan.fresh[0]).toBe(1299);
    expect(plan.known).toEqual([]);
    expect(plan.skipped).toBe(1000);
    expect(plan.newer).toBe(300);
  });
  it("the same file number shot at another time counts as a new photo", () => {
    const first = entry(7, 1 * HOUR);
    const memo = new Map([[ingestKey(first), memoValue(0, false)]]);
    expect(planIngest([{ ...first, t: 5 * HOUR }], { ...base, memo }).fresh).toEqual([7]);
  });
  it("photos read in this session are never read again", () => {
    const list = [entry(1, 3 * HOUR), entry(2, 2 * HOUR), entry(3, 1 * HOUR)];
    expect(planIngest(list, { ...base, read: new Set([1, 2]) }).fresh).toEqual([3]);
  });
  it("a photo found classified earlier and not imported yet comes back; an imported one does not", () => {
    const a = entry(1, 2 * HOUR), b = entry(2, 1 * HOUR);
    const memo = new Map([[ingestKey(a), memoValue(2, false)], [ingestKey(b), memoValue(2, false)]]);
    const plan = planIngest([a, b], { ...base, memo, stars: 2, done: (e) => e.idx === 2 });
    expect(plan.known).toEqual([1]);
    expect(plan.skipped).toBe(1);
  });
  it("re-reading the whole card ignores earlier readings", () => {
    const a = entry(1, 2 * HOUR);
    const memo = new Map([[ingestKey(a), memoValue(0, false)]]);
    expect(planIngest([a], { ...base, memo, reuse: false }).fresh).toEqual([1]);
  });
  it("earlier readings survive closing the app", () => {
    localStorage.clear();
    const a = entry(1, 2 * HOUR);
    saveIngest("Canon EOS R6", new Map([[ingestKey(a), memoValue(3, true)]]));
    expect(loadIngest("Canon EOS R6").get(ingestKey(a))).toBe(11);
    expect(loadIngest("Altra").size).toBe(0);
  });
});

describe("Staged ingest on the tablet", () => {
  const win = window as typeof window & { LomaAndroid?: unknown };
  const head = (stars: number) => btoa(String.fromCharCode(0x49, 0x49, 0x2a, 0, 8, 0, 0, 0, 1, 0, 0x46, 0x47, 3, 0, 1, 0, 0, 0, stars, 0, 0, 0, 0, 0, 0, 0));
  const TOTAL = 700;
  let list: { i: number; name: string; size: number; t: number; locked: boolean }[];
  let read: number[];
  let state: string;
  let native: Record<string, ReturnType<typeof vi.fn>>;
  const settle = async () => { for (let k = 0; k < 6; k++) { await act(async () => { await vi.advanceTimersByTimeAsync(450); }); await act(async () => { await vi.dynamicImportSettled(); }); } };

  beforeEach(() => {
    vi.useFakeTimers();
    localStorage.clear();
    localStorage.setItem(IMPORT_MODE_KEY, "stars");
    // File numbers grow with time here: index 699 is the latest shot; only it and number 10 have stars.
    list = Array.from({ length: TOTAL }, (_, i) => ({ i, name: `IMG_${i}.CR2`, size: 5000 + i, t: 1_700_000_000_000 + i * 1000, locked: false }));
    read = []; state = "idle";
    native = {
      camScan: vi.fn(() => { state = "ready"; return "usb"; }), camClose: vi.fn(), camDest: vi.fn(() => "Scheda SD / Foto"), pickFolder: vi.fn(), camStagedMode: vi.fn(),
      camStatus: vi.fn(() => JSON.stringify({ state, error: "", source: "Canon EOS R6", count: read.length, done: 0, total: 0, listed: state === "idle" ? 0 : TOTAL, listing: false })),
      camList: vi.fn((from: number) => JSON.stringify(list.slice(from, from + 1000))),
      camAnalyse: vi.fn((csv: string) => { read.push(...csv.split(",").map(Number)); }),
      camItems: vi.fn((from: number) => JSON.stringify(read.slice(from, from + 40).map((i) => ({ ...list[i], head: head(i === 699 || i === 10 ? 2 : 0) })))),
      camStop: vi.fn(), camImport: vi.fn(), camImportTo: vi.fn(), cardScanSaved: vi.fn(() => true), cardPick: vi.fn(),
      ftpStatus: vi.fn(() => JSON.stringify({ running: false })),
    };
    win.LomaAndroid = native;
  });
  afterEach(() => { cleanup(); vi.useRealTimers(); delete win.LomaAndroid; });

  const start = async () => {
    render(<CameraImport onClose={vi.fn()} onImportFiles={vi.fn()} initialCatalog={null} />);
    await settle();
    fireEvent.click(screen.getByRole("button", { name: "Fotocamera USB" }));
    await settle();
  };

  it("reads only the latest 300 shots, then goes on by 300 while keeping what was read", async () => {
    await start();
    expect(native["camAnalyse"]).toHaveBeenCalledTimes(1);
    const first = (native["camAnalyse"]!.mock.calls[0]![0] as string).split(",").map(Number);
    expect(first).toHaveLength(INGEST_BATCH);
    expect(first[0]).toBe(699);
    expect(first[299]).toBe(400);
    expect(screen.getByRole("button", { name: /IMG_699\.CR2/ })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /IMG_10\.CR2/ })).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Prosegui: altri 300 scatti" }));
    await settle();
    fireEvent.click(screen.getByRole("button", { name: "Prosegui: altri 100 scatti" }));
    await settle();
    expect(native["camAnalyse"]).toHaveBeenCalledTimes(3);
    expect(new Set(read).size).toBe(TOTAL);
    expect(read).toHaveLength(TOTAL);
    // The photo found in the first block is still listed, next to the one found going back.
    expect(screen.getByRole("button", { name: /IMG_699\.CR2/ })).toBeTruthy();
    expect(screen.getByRole("button", { name: /IMG_10\.CR2/ })).toBeTruthy();
    expect(screen.getByText("Scheda analizzata fino in fondo.")).toBeTruthy();
  });

  it("the next time the card is connected only the shots taken since are read", async () => {
    await start();
    cleanup();
    // 20 more shots, then the camera is connected again.
    for (let i = TOTAL; i < TOTAL + 20; i++) list.push({ i, name: `IMG_${i}.CR2`, size: 5000 + i, t: 1_700_000_000_000 + i * 1000, locked: false });
    native["camStatus"]!.mockImplementation(() => JSON.stringify({ state, error: "", source: "Canon EOS R6", count: read.length, done: 0, total: 0, listed: state === "idle" ? 0 : list.length, listing: false }));
    read = []; state = "idle"; native["camAnalyse"]!.mockClear();
    await start();
    // New shots first, then IMG_699: classified earlier but not imported yet, so it is shown again.
    const asked = native["camAnalyse"]!.mock.calls.flatMap((c) => (c[0] as string).split(",").map(Number));
    expect(asked.filter((i) => i >= TOTAL)).toHaveLength(20);
    expect(asked).toHaveLength(21);
    expect(screen.getByRole("button", { name: "Prosegui: altri 300 scatti" })).toBeTruthy();
    expect(asked.filter((i) => i >= 400 && i < TOTAL)).toEqual([699]);
    expect(screen.getByText("299 già analizzati in precedenza, non riletti")).toBeTruthy();
  });
});
