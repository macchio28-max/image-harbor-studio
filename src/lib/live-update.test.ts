import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { isNativeApp, nav, refreshApp, startLiveUpdates } from "./live-update";

const page = (src: string) => `<html><head><script type="module" src="${src}"></script></head></html>`;
const win = window as Window & { LomaAndroid?: unknown };
const flush = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); };

describe("aggiornamento dell'app sul tablet", () => {
  let replace: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    document.head.innerHTML = '<script src="/assets/index-OLD.js"></script>';
    sessionStorage.clear();
    replace = vi.spyOn(nav, "replace").mockImplementation(() => {});
  });
  afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); delete win.LomaAndroid; document.head.innerHTML = ""; });

  it("riconosce l'app installata dal ponte nativo LomaAndroid", () => {
    expect(isNativeApp()).toBe(false);
    win.LomaAndroid = {};
    expect(isNativeApp()).toBe(true);
  });

  it("Aggiorna ricarica quando è pubblicata una versione nuova", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(page("/assets/index-NEW.js"))));
    expect(await refreshApp()).toBe("updated");
    expect(replace).toHaveBeenCalledTimes(1);
    expect(String(replace.mock.calls[0]?.[0])).toContain("_v=");
  });

  it("Aggiorna ricarica comunque l'ultima versione quando è già quella in uso", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(page("/assets/index-OLD.js"))));
    expect(await refreshApp()).toBe("same");
    expect(replace).toHaveBeenCalledTimes(1);
  });

  it("senza connessione non ricarica, per non perdere la versione in uso", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("offline"); }));
    expect(await refreshApp()).toBe("offline");
    expect(replace).not.toHaveBeenCalled();
  });

  it("fuori dall'app installata non si aggiorna da sola", async () => {
    const fetchMock = vi.fn(async () => new Response(page("/assets/index-NEW.js")));
    vi.stubGlobal("fetch", fetchMock);
    startLiveUpdates()();
    await flush();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(replace).not.toHaveBeenCalled();
  });
});
