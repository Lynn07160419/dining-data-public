import type * as Leaflet from "leaflet";

export type MapSettings = {
  tileUrl: string;
  maxZoom?: number;
  /** 天地图：填入“浏览器端”密钥后自动改用天地图矢量底图 + 中文注记；留空则继续用 OpenStreetMap。 */
  tianditu?: { key?: string; approval?: string };
};
export type MapTileSource = { base: string; label?: string; subdomains?: string[]; maxNativeZoom?: number; attribution: string; preconnect: string };

const TIANDITU_TILE = (layer: string, key: string) => `https://t{s}.tianditu.gov.cn/${layer}_w/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=${layer}&STYLE=default&TILEMATRIXSET=w&FORMAT=tiles&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}&tk=${encodeURIComponent(key)}`;

export function mapTileSource(config: MapSettings): MapTileSource {
  const key = config.tianditu?.key?.trim();
  if (key && /^[0-9a-f]{32}$/i.test(key)) {
    const approval = config.tianditu?.approval?.trim();
    return {
      base: TIANDITU_TILE("vec", key),
      label: TIANDITU_TILE("cva", key),
      subdomains: ["0", "1", "2", "3", "4", "5", "6", "7"],
      maxNativeZoom: 18,
      attribution: `&copy; <a href="https://www.tianditu.gov.cn/" target="_blank" rel="noopener noreferrer">天地图</a>${approval ? ` ${approval.replace(/[<>&"]/g, "")}` : ""}`,
      preconnect: "https://t0.tianditu.gov.cn",
    };
  }
  return { base: config.tileUrl, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap contributors</a>', preconnect: new URL(config.tileUrl).origin };
}
type Resources = { L: typeof Leaflet; config: MapSettings };
let pending: Promise<Resources> | null = null;

// Prepare code/configuration, never unseen OSM tiles. Share in-flight work
// between idle warming, pointer/focus intent and the actual open action.
export function loadMapResources(): Promise<Resources> {
  if (!pending) pending = Promise.all([
    import("leaflet"),
    fetch("/assets/dining-map-settings.json", { signal: AbortSignal.timeout(15_000), cache: "no-cache" }).then(async response => {
      if (!response.ok) throw new Error("map unavailable");
      const config: MapSettings = await response.json();
      if (typeof config.tileUrl !== "string" || !config.tileUrl.startsWith("https://")) throw new Error("map unavailable");
      return config;
    }),
  ]).then(([L, config]) => ({ L, config })).catch(error => { pending = null; throw error; });
  return pending;
}

export function warmMapResources() {
  void loadMapResources().then(({ config }) => {
    if (typeof document === "undefined" || document.querySelector('link[data-dining-map-connection]')) return;
    const link = document.createElement("link");
    link.rel = "preconnect";
    link.href = mapTileSource(config).preconnect;
    link.dataset.diningMapConnection = "true";
    document.head.append(link);
  }).catch(() => { /* Opening the map retries failed speculative work. */ });
}

export function scheduleMapWarmup(target: Element, warm = warmMapResources) {
  const connection = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
  if (connection?.saveData || /(^|-)2g$/.test(connection?.effectiveType ?? "")) return () => {};
  let timer = 0, idle = 0, stopped = false;
  const idleWarmup = () => {
    if (stopped || document.visibilityState === "hidden") return;
    if (typeof window.requestIdleCallback === "function") idle = window.requestIdleCallback(() => { if (!stopped) warm(); }, { timeout: 2000 });
    else timer = window.setTimeout(() => { if (!stopped) warm(); }, 350);
  };
  const prepare = () => {
    if (document.readyState === "complete") idleWarmup();
    else window.addEventListener("load", idleWarmup, { once: true });
  };
  const observer = typeof IntersectionObserver === "undefined" ? null : new IntersectionObserver(entries => {
    if (entries.some(entry => entry.isIntersecting)) { observer?.disconnect(); prepare(); }
  }, { rootMargin: "300px" });
  if (observer) observer.observe(target); else prepare();
  return () => { stopped = true; observer?.disconnect(); window.removeEventListener("load", idleWarmup); window.clearTimeout(timer); if (idle) window.cancelIdleCallback(idle); };
}
