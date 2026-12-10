import type { Dish, DishCatalog } from "./dish-search";

export type CatalogProgress = { catalog: DishCatalog; loaded: number; total: number; complete: boolean };

export async function readDishStream(stream: ReadableStream<Uint8Array>, onProgress: (progress: CatalogProgress) => void, signal?: AbortSignal) {
  const reader = stream.getReader(), decoder = new TextDecoder();
  const abort = () => { void reader.cancel(signal?.reason).catch(() => {}); };
  signal?.addEventListener("abort", abort, { once: true });
  let buffer = "", header: { schemaVersion: 1; menuDate: string; total: number } | null = null, emitted = 0;
  const records: Dish[] = [], ids = new Set<string>();
  const emit = (complete = false) => {
    if (!header) return;
    signal?.throwIfAborted();
    emitted = records.length;
    onProgress({ catalog: { schemaVersion: 1, menuDate: header.menuDate, records: records.slice() }, loaded: records.length, total: header.total, complete });
  };
  const line = (text: string) => {
    if (!text.trim()) return;
    const value = JSON.parse(text);
    if (!header) {
      if (value.schemaVersion !== 1 || typeof value.menuDate !== "string" || !Number.isInteger(value.total) || value.total < 1) throw new Error("invalid catalog header");
      header = value;
      return;
    }
    if (typeof value.id !== "string" || typeof value.name !== "string" || typeof value.hall !== "string" || typeof value.campus !== "string" || !Array.isArray(value.aliases) || !Array.isArray(value.meals) || ids.has(value.id)) throw new Error("invalid catalog record");
    ids.add(value.id); records.push(value);
    if (records.length > header.total) throw new Error("invalid catalog count");
  };
  try {
    while (true) {
      signal?.throwIfAborted();
      const { done, value } = await reader.read();
      signal?.throwIfAborted();
      buffer += done ? decoder.decode() : decoder.decode(value, { stream: true });
      let end: number;
      while ((end = buffer.indexOf("\n")) >= 0) { line(buffer.slice(0, end)); buffer = buffer.slice(end + 1); }
      if (done) break;
      if (records.length && (!emitted || records.length - emitted >= 64)) emit();
    }
    if (buffer.trim()) line(buffer);
    if (!header || records.length !== (header as { total: number }).total) throw new Error("incomplete catalog");
    emit(true);
  } finally { signal?.removeEventListener("abort", abort); await reader.cancel().catch(() => {}); reader.releaseLock(); }
}

export async function loadDishCatalog(onProgress: (progress: CatalogProgress) => void, signal?: AbortSignal) {
  let published = false;
  const report = (progress: CatalogProgress) => { published ||= progress.loaded > 0; onProgress(progress); };
  if (typeof DecompressionStream !== "undefined") try {
    const response = await fetch("/assets/dish-catalog.ndjson.bin", { signal, cache: "no-store" });
    if (!response.ok || !response.body) throw new Error("compressed catalog unavailable");
    await readDishStream(response.body.pipeThrough(new DecompressionStream("gzip")), report, signal);
    return;
  } catch (error) { if (signal?.aborted || published) throw error; }
  const response = await fetch("/assets/dish-catalog.ndjson", { signal, cache: "no-store" });
  if (!response.ok || !response.body) throw new Error("catalog unavailable");
  await readDishStream(response.body, report, signal);
}

export async function loadPreferenceCatalog<T>(signal?: AbortSignal): Promise<T> {
  if (typeof DecompressionStream !== "undefined") try {
    const response = await fetch("/assets/dish-preferences.bin", { signal, cache: "no-store" });
    if (!response.ok || !response.body) throw new Error("compressed preferences unavailable");
    return await new Response(response.body.pipeThrough(new DecompressionStream("gzip"))).json() as T;
  } catch (error) { if (signal?.aborted) throw error; }
  const response = await fetch("/assets/dish-preferences.json", { signal, cache: "no-store" });
  if (!response.ok) throw new Error("preferences unavailable");
  return await response.json() as T;
}
