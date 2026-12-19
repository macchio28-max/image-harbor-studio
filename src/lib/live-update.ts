/** Live-bridge APK: detect a newer published build and reload without reinstalling. */
type NativeWindow = Window & { LomaAndroid?: unknown; Capacitor?: { isNativePlatform?: () => boolean } };

/** True inside the installed tablet app: the page is the published site with the native bridge injected. */
export function isNativeApp() {
  if (typeof window === "undefined") return false;
  const w = window as NativeWindow;
  return !!w.LomaAndroid || !!w.Capacitor?.isNativePlatform?.();
}
const isNativeLive = () => isNativeApp() && location.protocol === "https:" && !location.hostname.includes("localhost");

const PAGES_CACHE = "loma-pages"; // same cache the service worker falls back to for pages
const RELOADED_KEY = "loma.liveUpdate.reloadedFor";
/** Navigation is a seam so tests can observe reloads. */
export const nav = { replace: (url: string) => location.replace(url) };

function scriptsOf(html: string) {
  return [...html.matchAll(/<script[^>]+src="([^"]+)"/g)].map((m) => m[1]).sort().join("|");
}
function currentScripts() {
  return [...document.querySelectorAll<HTMLScriptElement>("script[src]")].map((s) => new URL(s.src).pathname).sort().join("|");
}

/** The published page as the server sends it now, or null when it cannot be reached. */
async function fetchLatest() {
  try {
    const r = await fetch(`/?_v=${Date.now()}`, { cache: "no-store" });
    if (!r.ok) return null;
    const html = await r.text();
    const scripts = scriptsOf(html);
    return scripts ? { html, scripts } : null;
  } catch { return null; }
}

/** Reloads on a fresh address; the fetched page is stored first so a slow network cannot serve the old one. */
async function reloadWith(html: string) {
  const u = new URL(location.href); u.searchParams.set("_v", String(Date.now()));
  try {
    const cache = await caches.open(PAGES_CACHE);
    for (const k of await cache.keys()) if (new URL(k.url).searchParams.has("_v")) await cache.delete(k);
    await cache.put(u.toString(), new Response(html, { headers: { "content-type": "text/html; charset=utf-8" } }));
    void navigator.serviceWorker?.getRegistration().then((r) => r?.update()).catch(() => {});
  } catch { /* no cache storage: the plain reload still reaches the network */ }
  nav.replace(u.toString());
}

/** True when the server publishes different entry scripts than the ones running now. */
export async function hasUpdate() {
  const latest = await fetchLatest();
  return !!latest && latest.scripts !== currentScripts();
}

/**
 * Button "Aggiorna": reloads the latest published version. Offline it does nothing, because a reload
 * without network would drop the tablet onto the old copy bundled in the APK.
 */
export async function refreshApp(): Promise<"updated" | "same" | "offline"> {
  const latest = await fetchLatest();
  if (!latest) return "offline";
  const changed = latest.scripts !== currentScripts();
  await reloadWith(latest.html);
  return changed ? "updated" : "same";
}

/** Checks on start and every time the app returns to foreground; reloads when a new version exists. */
export function startLiveUpdates() {
  if (!isNativeLive()) return () => {};
  let busy = false;
  const check = async () => {
    if (busy || document.visibilityState !== "visible") return;
    busy = true;
    try {
      const latest = await fetchLatest();
      if (!latest || latest.scripts === currentScripts()) return;
      // One automatic reload per published version: never loop if the page keeps reporting old scripts.
      if (sessionStorage.getItem(RELOADED_KEY) === latest.scripts) return;
      sessionStorage.setItem(RELOADED_KEY, latest.scripts);
      await reloadWith(latest.html);
    } finally { busy = false; }
  };
  void check();
  document.addEventListener("visibilitychange", check);
  return () => document.removeEventListener("visibilitychange", check);
}
