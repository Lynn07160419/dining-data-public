import { fuzzyDiningField, nearestOutlets, normalizeDiningSearch, type DiningCampus, type GeoPoint, type SearchableOutlet } from "./dining-geo";

export type Dish = {
  id: string;
  name: string;
  aliases: string[];
  campus: DiningCampus;
  hall: string;
  floor: string | null;
  window: string | null;
  meals: string[];
};
export type DishCatalog = { schemaVersion: 1; menuDate: string; records: Dish[] };
export type DishMatch = { items: Dish[]; fuzzy: boolean };

const normalizeDishName = (value: string) => value.normalize("NFKC").toLowerCase().replace(/[\s\p{P}\p{S}]/gu, "");

export function searchDishCatalog(dishes: Dish[], query: string, allowFuzzy = true): DishMatch {
  const terms = query.split(/[\s,，、]+/).map(normalizeDishName).filter(Boolean);
  if (!terms.length) return { items: [], fuzzy: false };
  const candidates = dishes.map((dish) => ({ dish, names: [dish.name, ...dish.aliases].map(normalizeDishName) }));
  const direct = candidates.filter(({ names }) => terms.every((term) => names.some((name) => name.includes(term))));
  if (direct.length) return { items: direct.map(({ dish }) => dish), fuzzy: false };
  if (!allowFuzzy) return { items: [], fuzzy: false };
  // One-character searches need a literal match; fuzzy matching only follows
  // an empty direct search and never changes the catalogue itself.
  const approximate = candidates.map((candidate) => ({
    ...candidate,
    score: terms.reduce((sum, term) => sum + Math.min(...candidate.names.map((name) => name.includes(term) ? 0 : fuzzyDiningField(term, name))), 0),
  })).filter(({ score }) => Number.isFinite(score));
  const best = Math.min(...approximate.map(({ score }) => score));
  return { items: approximate.filter(({ score }) => score === best).map(({ dish }) => dish), fuzzy: approximate.length > 0 };
}

// A direct hit in either collection takes priority over unrelated fuzzy hits.
export function combineDiningSearch<T>(halls: { items: T[]; fuzzy: boolean }, dishes: DishMatch) {
  const direct = (halls.items.length > 0 && !halls.fuzzy) || (dishes.items.length > 0 && !dishes.fuzzy);
  return {
    halls: direct && halls.fuzzy ? [] : halls.items,
    dishes: direct && dishes.fuzzy ? [] : dishes.items,
    fuzzy: !direct && (halls.fuzzy || dishes.fuzzy),
  };
}

const normalizeFloor = (value: string) => normalizeDiningSearch(value).replace(/^地下1层$/, "b1");

export function resolveDishOutlet<T extends SearchableOutlet>(dish: Pick<Dish, "hall" | "campus" | "floor" | "window">, outlets: T[]): T | undefined {
  const hall = outlets.filter((outlet) => outlet.hall === dish.hall && (outlet.campus ?? "燕园校区") === dish.campus);
  if (!hall.length) return undefined;
  // A named window is stronger evidence than a floor-wide schedule.
  if (dish.window) {
    const name = normalizeDiningSearch(dish.window);
    const floorName = dish.floor ? normalizeFloor(dish.floor) + name : null;
    const windowMatches = hall.filter((outlet) => outlet.outlet?.split(/[,，、]/).map(normalizeDiningSearch).some(label => label === name || label === floorName));
    if (windowMatches.length === 1) return windowMatches[0];
  }
  if (dish.floor) {
    const floor = normalizeFloor(dish.floor);
    const sameFloor = hall.filter((outlet) => outlet.outlet && normalizeFloor(outlet.outlet).startsWith(floor));
    const exact = sameFloor.filter((outlet) => normalizeFloor(outlet.outlet!) === floor);
    if (exact.length === 1) return exact[0];
    const ordinary = sameFloor.filter((outlet) => outlet.outlet?.includes("普通食堂"));
    if (ordinary.length === 1) return ordinary[0];
    if (sameFloor.length === 1) return sameFloor[0];
    // 学一 has one regular dining room plus a separate duty-meal service.
    if (dish.hall === "学一食堂" && floor === "1层") return hall.find((outlet) => !outlet.outlet);
    return undefined;
  }
  const general = hall.filter((outlet) => !outlet.outlet);
  return general.length === 1 ? general[0] : hall.length === 1 ? hall[0] : undefined;
}

export function dishPlaceLabel(dish: Dish): string {
  return [dish.hall, dish.floor, dish.window].filter(Boolean).join(" · ");
}

export function dishAvailabilityLabel(result?: { state: string; next?: { start: string } }): string | null {
  if (!result) return null;
  switch (result.state) {
    case "open": return "正在开餐";
    case "later": return result.next ? `${result.next.start} 开始开餐` : "尚未开餐";
    case "finished": return "今日结束";
    case "closed": return "今日休息";
    case "renovation": return "改造停业";
    case "upcoming": return "尚未营业";
    case "reservation": return "需预订";
    default: return null;
  }
}

export function sortDishResults<T extends Dish & { availability?: { state: string }; distanceMeters?: number }>(items: T[], mode: "status" | "distance", position: GeoPoint | null, onlyOpen: boolean): T[] {
  const visible = items.filter((dish) => mode !== "distance" || !onlyOpen || dish.availability?.state === "open");
  if (mode === "distance" && position) return nearestOutlets(visible, position);
  return visible.sort((left, right) => Number(right.availability?.state === "open") - Number(left.availability?.state === "open"));
}
