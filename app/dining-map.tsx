"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type * as Leaflet from "leaflet";
import { CAMPUS_MAPS, clusterOverlappingLabels, diningMapViewportPoints, mapShortName, type DiningCampus, type DiningPlace, type GeoPoint } from "./dining-geo";
import { loadMapResources, mapTileSource } from "./map-resources";

export type DiningMapEntry = { hall: string; outlet?: string; state: string; stateLabel: string; schedule: string };
export type DiningMapPoint = { place: DiningPlace; entries: DiningMapEntry[] };

export function mapPinState(entries: DiningMapEntry[]) {
  if (entries.some((entry) => entry.state === "open")) return "open";
  if (entries.some((entry) => entry.state === "later")) return "later";
  if (!entries.length || entries.some((entry) => ["unknown", "pending", "uncertain"].includes(entry.state))) return "unknown";
  return "other";
}

// Updating an open popup must not move the map away from where the visitor panned.
export function updateMapPopupWithoutPan(popup: Pick<Leaflet.Popup, "options" | "update">) {
  const autoPan = popup.options.autoPan;
  popup.options.autoPan = false;
  try { popup.update(); } finally { popup.options.autoPan = autoPan; }
}

export function mapCanMeasure(active: boolean, width: number, height: number) {
  return active && Number.isFinite(width) && Number.isFinite(height) && width > 0 && height > 0;
}

export function mapMotionOptions(reducedMotion: boolean) {
  return { animate: !reducedMotion, duration: .24 };
}

export function mapMarkerLayoutKey(points: DiningMapPoint[], campus: DiningCampus | "all", zoom: number, focusKey: string | undefined, size: { width: number; height: number }) {
  return JSON.stringify([campus, zoom, focusKey, size.width, size.height, points.map(({ place, entries }) => [place.mapGroup ?? place.id, place.lat, place.lon, entries.map((entry) => [entry.hall, entry.outlet])])]);
}

export function mapPopupSize(width: number, height: number) {
  return {
    maxWidth: Math.max(120, Math.min(300, width - 64)),
    maxHeight: Math.max(80, Math.min(240, height - 112)),
  };
}

export default function DiningMap({ points, campus, position, onSelectHall, focusKey, viewportKey, onLocate, locating = false, active = true }: {
  points: DiningMapPoint[];
  campus: DiningCampus | "all";
  position: GeoPoint | null;
  onSelectHall: (hall: string) => void;
  focusKey?: string;
  viewportKey?: string;
  onLocate?: () => void;
  locating?: boolean;
  active?: boolean;
}) {
  const container = useRef<HTMLDivElement>(null);
  const map = useRef<Leaflet.Map | null>(null);
  const mapRevision = useRef(0);
  const library = useRef<typeof Leaflet | null>(null);
  const restaurants = useRef<Leaflet.LayerGroup | null>(null);
  const userLayers = useRef<Leaflet.LayerGroup | null>(null);
  const tiles = useRef<Leaflet.TileLayer | null>(null);
  const tileLabels = useRef<Leaflet.TileLayer | null>(null);
  const selectHall = useRef(onSelectHall);
  const fittedViewKey = useRef("");
  const fittedCanvasSize = useRef({ width: 0, height: 0 });
  const activeRef = useRef(active);
  const reducedMotion = useRef(false);
  const resizeActiveMap = useRef<() => void>(() => {});
  const lastPositionKey = useRef("");
  const renderedLayoutKey = useRef("");
  const normalPins = useRef(new Map<string, { marker: Leaflet.Marker; placeIds: string[]; state: string; labels: Map<string, HTMLParagraphElement> }>());
  const [hasOpened, setHasOpened] = useState(active);
  const [loadAttempt, setLoadAttempt] = useState(0);
  // A distinct revision ensures a replacement instance is fitted before its
  // pins are drawn, even if React batches the loading/ready state updates.
  const [ready, setReady] = useState(0);
  const [zoom, setZoom] = useState(16);
  const [maxZoom, setMaxZoom] = useState(19);
  const [mapSize, setMapSize] = useState({ width: 0, height: 0 });
  const [error, setError] = useState("");
  const [tileError, setTileError] = useState(false);
  const [hasTiles, setHasTiles] = useState(false);
  const [tilesLoading, setTilesLoading] = useState(true);
  // New streamed matches can add pins without pulling the visitor away from a
  // location they are inspecting. Intentional filter changes still refit.
  const pointKey = viewportKey === undefined ? points.map((point) => point.place.mapGroup ?? point.place.id).sort().join("|") : `${viewportKey}|${points.length ? "results" : "empty"}`;
  const positionKey = position ? focusKey ? `${position.lat},${position.lon}` : "located" : "none";
  const legendStates = new Set(points.map((point) => mapPinState(point.entries)));

  // Leaflet callbacks can outlive a render; update them after React commits.
  useLayoutEffect(() => {
    selectHall.current = onSelectHall;
    activeRef.current = active;
  }, [onSelectHall, active]);

  useEffect(() => {
    if (!active) map.current?.stop();
    // Wait until the visible canvas has a layout before starting or resizing it.
    const frame = active ? requestAnimationFrame(() => { setHasOpened(true); resizeActiveMap.current(); }) : 0;
    return () => { if (frame) cancelAnimationFrame(frame); };
  }, [active]);

  useEffect(() => {
    const preference = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => {
      reducedMotion.current = preference.matches;
      if (preference.matches) map.current?.stop();
    };
    update();
    preference.addEventListener("change", update);
    return () => preference.removeEventListener("change", update);
  }, []);

  useEffect(() => {
    if (!hasOpened) return;
    let cancelled = false;
    let stopResize = () => {};
    const pins = normalPins.current;
    (async () => {
      try {
        const { L, config } = await loadMapResources();
        if (cancelled || !container.current) return;
        library.current = L;
        const maximumZoom = Math.min(20, Number(config.maxZoom) || 19);
        // Set the actual viewport before attaching tiles. No throwaway Yanyuan
        // requests when opening another campus, a dish location or nearby dining.
        const instance = L.map(container.current, { zoomControl: false, attributionControl: false, scrollWheelZoom: false, trackResize: false, maxZoom: maximumZoom, fadeAnimation: false, zoomAnimation: !reducedMotion.current, markerZoomAnimation: !reducedMotion.current });
        map.current = instance;
        instance.on("zoomend", () => { if (!cancelled) setZoom(instance.getZoom()); });
        instance.on("popupopen", ({ popup }) => {
          popup.getElement()?.querySelector(".leaflet-popup-close-button")?.setAttribute("aria-label", "关闭地图详情");
        });
        L.control.attribution({ prefix: false }).addTo(instance);
        setMaxZoom(maximumZoom);
        // 默认 OpenStreetMap；dining-map-settings.json 里填了天地图密钥后，改用天地图底图 + 中文注记两层。
        const source = mapTileSource(config);
        const tileOptions = {
          maxZoom: maximumZoom,
          ...(source.maxNativeZoom ? { maxNativeZoom: source.maxNativeZoom } : {}),
          ...(source.subdomains ? { subdomains: source.subdomains } : {}),
          updateWhenIdle: true,
          updateWhenZooming: false,
          keepBuffer: 2,
          referrerPolicy: "strict-origin-when-cross-origin" as const,
        };
        let hasLoadedTile = false, failedBeforeFirstTile = 0;
        const wire = (layer: Leaflet.TileLayer, fallback?: () => void) => {
          layer.on("tileload", () => { if (hasLoadedTile || cancelled) return; hasLoadedTile = true; setHasTiles(true); });
          layer.on("loading", () => { if (!cancelled) { setTilesLoading(true); setTileError(false); } });
          layer.on("load", () => { if (!cancelled) setTilesLoading(false); });
          layer.on("tileerror", () => {
            if (cancelled) return;
            // 天地图一张都加载不出来（密钥被拒、白名单不对或网络不通）时，自动退回 OpenStreetMap，不留空白地图。
            if (fallback && !hasLoadedTile && ++failedBeforeFirstTile >= 6) { fallback(); return; }
            setTileError(true);
          });
          return layer;
        };
        const osmSource = mapTileSource({ ...config, tianditu: undefined });
        const useOsm = () => {
          const previous = [tiles.current, tileLabels.current];
          tileLabels.current = null;
          tiles.current = wire(L.tileLayer(osmSource.base, { maxZoom: maximumZoom, updateWhenIdle: true, updateWhenZooming: false, keepBuffer: 2, referrerPolicy: "strict-origin-when-cross-origin" as const, attribution: osmSource.attribution }));
          for (const old of previous) old?.remove();
          if (map.current) tiles.current.addTo(map.current);
        };
        const layer = wire(L.tileLayer(source.base, { ...tileOptions, attribution: source.attribution }), source.label ? useOsm : undefined);
        tileLabels.current = source.label ? L.tileLayer(source.label, { ...tileOptions, className: "dining-map-labels" }) : null;
        tiles.current = layer;
        restaurants.current = L.layerGroup().addTo(instance);
        userLayers.current = L.layerGroup().addTo(instance);
        let resizeFrame = 0;
        const resizeMap = () => {
          const rect = container.current?.getBoundingClientRect();
          if (cancelled || !rect || !mapCanMeasure(activeRef.current, rect.width, rect.height)) return;
          instance.invalidateSize({ animate: false });
          const { x: width, y: height } = instance.getSize();
          setMapSize((previous) => previous.width === width && previous.height === height ? previous : { width, height });
        };
        const scheduleResize = () => {
          if (!activeRef.current) return;
          cancelAnimationFrame(resizeFrame);
          resizeFrame = requestAnimationFrame(resizeMap);
        };
        resizeActiveMap.current = scheduleResize;
        const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(scheduleResize);
        observer?.observe(container.current);
        window.addEventListener("resize", scheduleResize);
        stopResize = () => {
          observer?.disconnect();
          window.removeEventListener("resize", scheduleResize);
          cancelAnimationFrame(resizeFrame);
        };
        resizeMap();
        setReady(++mapRevision.current);
      } catch {
        if (!cancelled) setError("地图暂时无法加载");
      }
    })();
    return () => { cancelled = true; stopResize(); resizeActiveMap.current = () => {}; map.current?.remove(); map.current = null; restaurants.current = null; userLayers.current = null; tiles.current = null; tileLabels.current = null; library.current = null; fittedViewKey.current = ""; lastPositionKey.current = ""; renderedLayoutKey.current = ""; pins.clear(); };
  }, [hasOpened, loadAttempt]);

  useEffect(() => {
    const instance = map.current, L = library.current;
    if (!active || !ready || !instance || !L || !mapCanMeasure(active, mapSize.width, mapSize.height)) return;
    const viewKey = `${campus}|${pointKey}|${focusKey ?? ""}|${positionKey}`;
    const resizedExistingView = fittedViewKey.current === viewKey;
    const canvasResized = fittedCanvasSize.current.width !== mapSize.width || fittedCanvasSize.current.height !== mapSize.height;
    fittedViewKey.current = viewKey;
    fittedCanvasSize.current = mapSize;
    if (resizedExistingView && !canvasResized) return;
    if (resizedExistingView && !focusKey && !(campus === "all" && instance.getZoom() < 13)) return;
    if (position && !focusKey && !lastPositionKey.current) {
      instance.setView([position.lat, position.lon], 17, { animate: false });
    } else if (points.length) {
      const padding: [number, number] = campus === "all" && new Set(points.map((point) => point.place.campus)).size > 1 ? [Math.min(130, Math.max(40, (instance.getSize().x - 120) / 2)), 35] : [35, 35];
      const coordinates = diningMapViewportPoints(points.map((point) => point.place), focusKey ? position : null);
      instance.fitBounds(L.latLngBounds(coordinates), { padding: focusKey ? [55, 55] : padding, maxZoom: points.length === 1 ? 18 : 17, animate: false });
    } else {
      const definition = CAMPUS_MAPS[campus === "all" ? "燕园校区" : campus];
      instance.setView(definition.center, definition.zoom, { animate: false });
    }
    if (tiles.current && !instance.hasLayer(tiles.current)) tiles.current.addTo(instance);
    if (tileLabels.current && !instance.hasLayer(tileLabels.current)) tileLabels.current.addTo(instance);
    // Refit on an actual canvas resize, not on opening-status updates or ordinary map panning.
  }, [active, campus, pointKey, ready, focusKey, positionKey, mapSize, points, position]);

  useEffect(() => {
    const L = library.current, layer = restaurants.current, instance = map.current;
    if (!active || !ready || !L || !layer || !instance || !fittedViewKey.current || !mapCanMeasure(active, mapSize.width, mapSize.height)) return;
    const layoutKey = mapMarkerLayoutKey(points, campus, zoom, focusKey, mapSize);
    if (renderedLayoutKey.current === layoutKey) {
      const currentPoints = new Map(points.map((point) => [point.place.mapGroup ?? point.place.id, point]));
      for (const pin of normalPins.current.values()) {
        const entries = pin.placeIds.flatMap((id) => currentPoints.get(id)?.entries ?? []);
        const state = mapPinState(entries);
        if (pin.state !== state) {
          pin.marker.getElement()?.classList.replace(`pin-${pin.state}`, `pin-${state}`);
          pin.state = state;
        }
        let popupChanged = false;
        for (const entry of entries) {
          const node = pin.labels.get(`${entry.hall}\0${entry.outlet ?? ""}`);
          if (!node) continue;
          const label = [entry.outlet, entry.stateLabel].filter(Boolean).join(" · ");
          if (node.textContent !== label) { node.textContent = label; node.hidden = !label; popupChanged = true; }
        }
        const popup = pin.marker.getPopup();
        if (popupChanged && popup && pin.marker.isPopupOpen()) updateMapPopupWithoutPan(popup);
      }
      return;
    }
    renderedLayoutKey.current = layoutKey;
    let activePopupTitle: string | undefined;
    layer.eachLayer((item) => {
      if (item instanceof L.Marker && item.isPopupOpen()) activePopupTitle = item.options.title;
    });
    let reopenPopup: Leaflet.Marker | undefined;
    layer.clearLayers();
    normalPins.current.clear();
    if (!focusKey && campus === "all" && instance.getZoom() < 13) {
      for (const campusName of Object.keys(CAMPUS_MAPS) as DiningCampus[]) {
        const campusPoints = points.filter((point) => point.place.campus === campusName);
        if (!campusPoints.length) continue;
        const names = new Set(campusPoints.flatMap((point) => point.entries.map((entry) => entry.hall === "校内餐车" ? `${entry.hall}${entry.outlet}` : entry.hall)));
        const label = document.createElement("span");
        const name = document.createElement("b"); name.textContent = campusName.replace("校区", "").replaceAll(" ", "");
        const count = document.createElement("small"); count.textContent = `${names.size}处`;
        label.append(name, count);
        const left = campusName === "燕园校区" || campusName === "新燕园校区";
        const title = `${campusName}，${names.size}处食堂与餐车，点击放大`;
        const width = instance.getSize().x < 350 ? 96 : 116;
        const marker = L.marker(CAMPUS_MAPS[campusName].center, { title, keyboard: true, icon: L.divIcon({ className: "map-campus-marker", html: label, iconSize: [width, 44], iconAnchor: [left ? width + 4 : -4, 22] }) }).addTo(layer);
        marker.getElement()?.setAttribute("aria-label", title);
        marker.on("click", () => map.current?.stop().fitBounds(L.latLngBounds(campusPoints.map((point) => [point.place.lat, point.place.lon])), { padding: [35, 35], maxZoom: 17, ...mapMotionOptions(reducedMotion.current) }));
        L.circleMarker(CAMPUS_MAPS[campusName].center, { radius: 4, color: "#8b3444", weight: 2, fillColor: "white", fillOpacity: 1, interactive: false }).addTo(layer);
      }
      return;
    }
    // 标点直接写名字（“学五”“家园”），挨得太近、名字会叠在一起的才合并成一个。
    const clusters = clusterOverlappingLabels(points, (point) => instance.latLngToLayerPoint([point.place.lat, point.place.lon]));
    const pillWidth = (text: string) => Math.ceil([...text].reduce((sum, char) => sum + (/[\x00-\x7f]/.test(char) ? 7.5 : 13), 0)) + 30;
    for (const cluster of clusters) {
      const point = cluster.length === 1 ? cluster[0] : {
        place: { ...cluster[0].place, lat: cluster.reduce((sum, item) => sum + item.place.lat, 0) / cluster.length, lon: cluster.reduce((sum, item) => sum + item.place.lon, 0) / cluster.length, approximate: cluster.some((item) => item.place.approximate) },
        entries: cluster.flatMap((item) => item.entries),
      };
      const { place, entries } = point;
      if (cluster.length > 1 && zoom < 19) {
        const names = [...new Set(entries.map((entry) => entry.hall === "校内餐车" ? `${entry.hall} · ${entry.outlet}` : entry.hall))];
        const shortNames = [...new Set(entries.map((entry) => mapShortName(entry.hall, entry.outlet)))];
        const title = `${names.join("、")}，点击放大`;
        const text = shortNames.length > 2 ? `${shortNames.slice(0, 2).join("、")}等` : shortNames.join("、");
        const html = document.createElement("span"); html.className = "map-pill map-pill-cluster";
        const count = document.createElement("b"); count.textContent = String(names.length);
        const caption = document.createElement("span"); caption.textContent = text;
        html.append(count, caption);
        const width = pillWidth(text) + 14;
        const marker = L.marker([place.lat, place.lon], { title, keyboard: true, icon: L.divIcon({ className: "map-nearby-cluster map-cluster-pill", html, iconSize: [width, 28], iconAnchor: [14, 14] }) }).addTo(layer);
        marker.getElement()?.setAttribute("aria-label", title);
        marker.on("click", () => map.current?.stop().fitBounds(L.latLngBounds(cluster.map((item) => [item.place.lat, item.place.lon])), { padding: [45, 45], maxZoom: 19, ...mapMotionOptions(reducedMotion.current) }));
        continue;
      }
      const state = mapPinState(entries);
      const halls = [...new Set(entries.map((entry) => entry.hall))];
      const title = halls.join("、") + (place.outlet ? ` · ${place.outlet}` : "");
      const marker = L.marker([place.lat, place.lon], {
        title, alt: title, keyboard: true,
        icon: (() => {
          const name = halls.length > 1 ? `${mapShortName(halls[0])}等${halls.length}家` : mapShortName(halls[0], place.outlet);
          const html = document.createElement("span"); html.className = "map-pill";
          const dot = document.createElement("i"); dot.setAttribute("aria-hidden", "true");
          const text = document.createElement("span"); text.textContent = name;
          html.append(dot, text);
          return L.divIcon({ className: `dining-map-pin pin-${state}`, html, iconSize: [pillWidth(name), 28], iconAnchor: [12, 14], popupAnchor: [0, -12] });
        })(),
      }).addTo(layer);
      marker.getElement()?.setAttribute("aria-label", title);
      const popup = document.createElement("div");
      popup.className = "dining-map-popup";
      const labels = new Map<string, HTMLParagraphElement>();
      for (const hall of halls) {
        const hallEntries = entries.filter((entry) => entry.hall === hall);
        const section = document.createElement("section");
        const heading = document.createElement("h4"); heading.textContent = hall; section.append(heading);
        for (const entry of hallEntries) {
          const label = [entry.outlet, entry.stateLabel].filter(Boolean).join(" · ");
          const status = document.createElement("p"); status.textContent = label; status.hidden = !label; section.append(status);
          labels.set(`${entry.hall}\0${entry.outlet ?? ""}`, status);
        }
        const button = document.createElement("button");
        button.type = "button"; button.textContent = `查看${hall}`;
        button.onclick = () => { selectHall.current(hall); map.current?.closePopup(); };
        section.append(button); popup.append(section);
      }
      if (place.approximate) { const hint = document.createElement("small"); hint.textContent = "餐车按楼宇方位标注附近位置"; popup.append(hint); }
      marker.bindPopup(popup, { ...mapPopupSize(mapSize.width, mapSize.height), autoPanPadding: [12, 12] });
      normalPins.current.set(`${title}:${place.lat}:${place.lon}`, { marker, placeIds: cluster.map((item) => item.place.mapGroup ?? item.place.id), state, labels });
      if (title === activePopupTitle) reopenPopup = marker;
    }
    const reopenedPopup = reopenPopup?.getPopup();
    if (reopenedPopup) {
      const autoPan = reopenedPopup.options.autoPan;
      reopenedPopup.options.autoPan = false;
      reopenPopup?.openPopup();
      reopenedPopup.options.autoPan = autoPan;
    }
  }, [active, points, ready, zoom, campus, focusKey, mapSize]);

  useEffect(() => {
    const L = library.current, layer = userLayers.current, instance = map.current;
    if (!active || !ready || !L || !layer || !instance) return;
    const drawnPositionKey = position ? `${position.lat}|${position.lon}|${position.accuracy ?? ""}` : "none";
    if (lastPositionKey.current === drawnPositionKey) return;
    lastPositionKey.current = drawnPositionKey;
    layer.clearLayers();
    if (!position) return;
    if (Number.isFinite(position.accuracy) && position.accuracy! > 0) L.circle([position.lat, position.lon], { radius: position.accuracy, color: "#426e94", weight: 1, opacity: .5, fillOpacity: .08, interactive: false }).addTo(layer);
    const marker = L.circleMarker([position.lat, position.lon], { radius: 8, color: "white", weight: 3, fillColor: "#426e94", fillOpacity: 1 }).addTo(layer);
    const text = document.createElement("p"); text.textContent = `我的位置${position.accuracy ? ` · 定位精度约${Math.round(position.accuracy)}米` : ""}`;
    marker.bindPopup(text);
    if (!focusKey) instance.setView([position.lat, position.lon], 17, { animate: false });
  }, [active, position, ready, focusKey]);

  return <div className="dining-map-content">
    <div className="map-toolbar">
      <div className="map-legend">{legendStates.has("open") && <span className="legend-open">正在开餐</span>}{legendStates.has("later") && <span className="legend-later">稍后开餐</span>}{legendStates.has("other") && <span className="legend-other">未开餐 / 需预订</span>}{legendStates.has("unknown") && <span className="legend-unknown">餐厅位置</span>}</div>
      <div className="map-actions" role="group" aria-label="地图操作">{position ? <button type="button" className="map-location-button" onClick={() => {
        const instance = map.current, L = library.current;
        if (!instance || !L) return;
        instance.stop();
        if (focusKey) instance.fitBounds(L.latLngBounds(diningMapViewportPoints(points.map((point) => point.place), position)), { padding: [55, 55], maxZoom: 18, ...mapMotionOptions(reducedMotion.current) });
        else instance.setView([position.lat, position.lon], 17, mapMotionOptions(reducedMotion.current));
      }}>{focusKey ? "查看食堂与我" : "我的位置"}</button> : focusKey && onLocate && <button type="button" className="map-location-button" disabled={locating} onClick={onLocate}>{locating ? "定位中……" : "显示我的位置"}</button>}
      <div className="map-zoom-controls"><button type="button" aria-label="缩小地图" disabled={!ready || zoom <= 0} onClick={() => map.current?.stop().zoomOut(1, mapMotionOptions(reducedMotion.current))}><span aria-hidden="true">−</span></button><button type="button" aria-label="放大地图" disabled={!ready || zoom >= maxZoom} onClick={() => map.current?.stop().zoomIn(1, mapMotionOptions(reducedMotion.current))}><span aria-hidden="true">+</span></button></div></div>
    </div>
    <div ref={container} className="dining-map-canvas" role="region" aria-label={`${campus === "all" ? "四个校区" : campus}食堂地图`} aria-busy={!ready && !error} />
    <p className="map-status" role="status">{error ? <>{error}<button type="button" onClick={() => { setReady(0); setError(""); setTileError(false); setHasTiles(false); setTilesLoading(true); setLoadAttempt((attempt) => attempt + 1); }}>重试</button></> : !ready ? "正在打开地图……" : tileError ? <>底图暂未加载完整，餐厅标点与距离仍可查看。<button type="button" onClick={() => { tiles.current?.redraw(); tileLabels.current?.redraw(); }}>重试底图</button></> : !hasTiles || tilesLoading ? "底图加载中，餐厅标点可先查看。" : !points.length ? "当前没有匹配的餐厅标点" : "按上方校区切换地图，点击标点查看餐厅。"}</p>
  </div>;
}
