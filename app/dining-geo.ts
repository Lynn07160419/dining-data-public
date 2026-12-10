export type DiningCampus = "燕园校区" | "学院路校区" | "新燕园校区" | "昌平 200 号校区";
export type GeoPoint = { lat: number; lon: number; accuracy?: number };
export type SearchableOutlet = { hall: string; outlet?: string; campus?: DiningCampus; location?: string; note?: string };
export type DiningPlace = GeoPoint & {
  id: string;
  hall: string;
  campus: DiningCampus;
  osm: string;
  aliases: string[];
  outlet?: string;
  approximate?: boolean;
  mapGroup?: string;
};

export const CAMPUS_MAPS: Record<DiningCampus, { center: [number, number]; zoom: number; aliases: string[] }> = {
  "燕园校区": { center: [39.99171, 116.30399], zoom: 16, aliases: ["燕园", "校本部", "本部"] },
  "学院路校区": { center: [39.982858, 116.352282], zoom: 17, aliases: ["医学部", "北医", "学院路"] },
  "新燕园校区": { center: [40.174975, 116.156922], zoom: 16, aliases: ["新燕园", "昌平新校区", "马池口"] },
  "昌平 200 号校区": { center: [40.246151, 116.183955], zoom: 17, aliases: ["昌平200", "200号", "十三陵", "西山口"] },
};

// WGS84. OSM building/POI positions checked on 2026-11-23.
// OSM-derived location data: © OpenStreetMap contributors, ODbL 1.0.
// https://www.openstreetmap.org/copyright
// Building 2 plan: https://math.pku.edu.cn/docs/2026-03/20260310093250361146.pdf (page 7).
// The four Yanyuan carts are approximate points outside the named building edge.
// Zhongguanyuan building 2 was matched against the university's campus plan.
export const DINING_PLACES: DiningPlace[] = [
  { id: "xueyi", hall: "学一食堂", campus: "燕园校区", lat: 39.9862586, lon: 116.301696, osm: "way/372945805", aliases: ["学一", "学1", "xueyi", "xueyishitang"] },
  { id: "jiayuan", hall: "家园食堂", campus: "燕园校区", lat: 39.987022, lon: 116.3017449, osm: "way/444894329", aliases: ["家园", "jiayuan"] },
  { id: "xuewu", hall: "学五食堂", campus: "燕园校区", lat: 39.9876407, lon: 116.3007818, osm: "way/240832243", aliases: ["学五", "学5", "xuewu", "xuewushitang"] },
  { id: "yannan", hall: "燕南美食", campus: "燕园校区", lat: 39.9892201, lon: 116.3041207, osm: "way/446944417", aliases: ["燕南", "燕南食堂", "yannan"] },
  { id: "yiyuan", hall: "艺园食堂", campus: "燕园校区", lat: 39.9871264, lon: 116.3007382, osm: "way/188712163", aliases: ["艺园", "yiyuan"] },
  { id: "shaoyuan", hall: "勺园食堂", campus: "燕园校区", lat: 39.9903939, lon: 116.2994492, osm: "way/445016203", aliases: ["勺园", "shaoyuan"] },
  { id: "songlin", hall: "松林快餐", campus: "燕园校区", lat: 39.9864764, lon: 116.3020062, osm: "way/444894328", aliases: ["松林", "松林餐厅", "songlin"] },
  { id: "nongyuan", hall: "农园食堂", campus: "燕园校区", lat: 39.9875306, lon: 116.3061422, osm: "relation/21822650", aliases: ["农园", "nongyuan"] },
  { id: "tongyuan", hall: "佟园食堂", campus: "燕园校区", lat: 39.9897559, lon: 116.3007247, osm: "way/445016204", aliases: ["佟园", "清真", "tongyuan"] },
  { id: "zhongguanyuan", hall: "中关园食堂", campus: "燕园校区", lat: 39.9906321, lon: 116.3144688, osm: "way/876428130", aliases: ["中关园", "zhongguanyuan"] },
  { id: "changchunyuan", hall: "畅春园食堂", campus: "燕园校区", lat: 39.9926906, lon: 116.2977259, osm: "way/849765887", aliases: ["畅春园", "changchunyuan"] },
  { id: "chengfuyuan", hall: "成府园食堂", campus: "燕园校区", lat: 39.9954492, lon: 116.3081571, osm: "node/8156964521", aliases: ["成府园", "chengfuyuan"] },
  { id: "shaoyuan-chinese", hall: "勺园中餐厅", campus: "燕园校区", lat: 39.9890991, lon: 116.3000342, osm: "way/240832237", aliases: ["勺中", "正大国际中心", "勺园7号楼", "shaoyuanzhongcanting"] },
  { id: "shaoyuan-western", hall: "勺园西餐厅", campus: "燕园校区", lat: 39.9896124, lon: 116.2998432, osm: "way/240832236", aliases: ["勺西", "勺园6号楼", "shaoyuanxicanting"] },
  { id: "yiyuan-chinese", hall: "怡园中餐厅", campus: "燕园校区", lat: 39.98877855, lon: 116.3116195, osm: "way/264247406", mapGroup: "zhongguan-village-2", aliases: ["怡园", "中关新园2号楼", "yiyuanzhongcanting"] },
  { id: "time-western", hall: "时光西餐厅", campus: "燕园校区", lat: 39.98877855, lon: 116.3116195, osm: "way/264247406", mapGroup: "zhongguan-village-2", aliases: ["时光", "中关新园2号楼", "shiguang"] },
  { id: "heyuan-village", hall: "和园餐厅", campus: "燕园校区", lat: 39.98877855, lon: 116.3116195, osm: "way/264247406", mapGroup: "zhongguan-village-2", aliases: ["和园", "中关新园2号楼", "heyuan"] },
  { id: "cart-erjiao", hall: "校内餐车", outlet: "二教北侧", campus: "燕园校区", lat: 39.9886548, lon: 116.3074195, osm: "way/240825557", approximate: true, aliases: ["二教", "第二教学楼", "erjiao"] },
  { id: "cart-xiaobei", hall: "校内餐车", outlet: "小北餐车", campus: "燕园校区", lat: 39.99089475, lon: 116.3061662, osm: "way/372944573", approximate: true, aliases: ["文史楼东侧", "文史楼", "小北", "xiaobei"] },
  { id: "cart-lijiao", hall: "校内餐车", outlet: "理教西侧", campus: "燕园校区", lat: 39.9902645, lon: 116.3066543, osm: "way/444991872", approximate: true, aliases: ["理教", "理科教学楼", "黄廷方楼", "lijiao"] },
  { id: "cart-east", hall: "校内餐车", outlet: "东门餐车", campus: "燕园校区", lat: 39.9908283, lon: 116.30854225, osm: "relation/13059308", approximate: true, aliases: ["金光楼南侧", "金光生命科学大楼", "东门", "dongmen"] },
  { id: "yuejinting", hall: "跃进厅", campus: "学院路校区", lat: 39.9845109, lon: 116.3549893, osm: "way/543827025", aliases: ["跃进", "yuejinting"] },
  { id: "xueqi", hall: "学7餐厅", campus: "学院路校区", lat: 39.9851421, lon: 116.3551001, osm: "node/12171067057", aliases: ["学七", "学7", "清真餐厅", "回民食堂", "xueqi"] },
  { id: "deyuan", hall: "德园餐厅", campus: "学院路校区", lat: 39.9845633, lon: 116.3556352, osm: "way/543827026", aliases: ["德园", "deyuan"] },
  { id: "heyuan-medical", hall: "禾园食堂", campus: "学院路校区", lat: 39.9842554, lon: 116.3556848, osm: "node/12172349038", aliases: ["禾园", "快乐食间", "好邻居超市", "heyuan"] },
  { id: "cart-nursing", hall: "护理楼餐车", campus: "学院路校区", lat: 39.9815853, lon: 116.3492288, osm: "node/12172339776", aliases: ["护理", "护理学院", "hulilou"] },
  { id: "medical-bakery", hall: "面包房", campus: "学院路校区", lat: 39.9841977, lon: 116.3556126, osm: "node/5257097550", aliases: ["北医面包房", "mianbaofang"] },
  { id: "xinyuan", hall: "馨园食堂", campus: "新燕园校区", lat: 40.178526, lon: 116.1574411, osm: "way/1013065599", aliases: ["馨园", "xinyuan"] },
  { id: "changping-200", hall: "昌平校区 200 号食堂", campus: "昌平 200 号校区", lat: 40.2457615, lon: 116.1812598, osm: "way/1013067823", aliases: ["昌平200", "200号食堂", "changping200"] },
];

export function validGeoPoint(point: GeoPoint | null | undefined): point is GeoPoint {
  return !!point && Number.isFinite(point.lat) && Number.isFinite(point.lon) && Math.abs(point.lat) <= 90 && Math.abs(point.lon) <= 180;
}

export function findDiningPlace(outlet: SearchableOutlet): DiningPlace | undefined {
  return DINING_PLACES.find((place) => place.hall === outlet.hall && place.campus === (outlet.campus ?? "燕园校区") && (!place.outlet || place.outlet === outlet.outlet));
}

export function outletsAtDiningPlace<T extends SearchableOutlet>(items: T[], placeId: string): T[] {
  return items.filter((item) => findDiningPlace(item)?.id === placeId);
}

export function diningMapViewportPoints(places: GeoPoint[], position?: GeoPoint | null): [number, number][] {
  const points: [number, number][] = places.filter(validGeoPoint).map((place) => [place.lat, place.lon]);
  if (validGeoPoint(position)) points.push([position.lat, position.lon]);
  return points;
}

export function distanceMeters(from: GeoPoint, to: GeoPoint): number | undefined {
  if (!validGeoPoint(from) || !validGeoPoint(to)) return undefined;
  const radians = (angle: number) => angle * Math.PI / 180;
  const dLat = radians(to.lat - from.lat), dLon = radians(to.lon - from.lon);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(radians(from.lat)) * Math.cos(radians(to.lat)) * Math.sin(dLon / 2) ** 2;
  return 6_371_000 * 2 * Math.atan2(Math.sqrt(Math.min(1, a)), Math.sqrt(Math.max(0, 1 - a)));
}

export function nearestOutlets<T extends SearchableOutlet>(items: T[], origin: GeoPoint): (T & { distanceMeters?: number })[] {
  return items.map((item, index) => {
    const point = findDiningPlace(item);
    return { item, index, distance: point ? distanceMeters(origin, point) : undefined };
  }).sort((a, b) => (a.distance ?? Infinity) - (b.distance ?? Infinity) || a.index - b.index)
    .map(({ item, distance }) => ({ ...item, distanceMeters: distance }));
}

export function formatDistance(distance?: number): string {
  if (distance === undefined || !Number.isFinite(distance)) return "";
  if (distance < 30) return "约30米内";
  return distance < 1000 ? `约${Math.round(distance / 10) * 10}米` : `约${(distance / 1000).toFixed(1)}公里`;
}

const MAP_SHORT_NAMES: Record<string, string> = { "燕南美食": "燕南", "松林快餐": "松林", "昌平校区 200 号食堂": "200号食堂" };

/** 地图标签用的短名：学五食堂 → 学五；餐车用位置命名。 */
export function mapShortName(hall: string, outlet?: string): string {
  if (hall === "校内餐车" && outlet) return outlet.includes("餐车") ? outlet : `${outlet}餐车`;
  return MAP_SHORT_NAMES[hall] ?? (hall.length > 3 ? hall.replace(/食堂$/, "") : hall);
}

/** 按“标签框会不会互相盖住”来合并：横向比纵向宽松，因为标签是横着的。 */
export function clusterOverlappingLabels<T>(items: T[], project: (item: T) => { x: number; y: number }, width = 84, height = 30): T[][] {
  const coordinates = items.map(project), parents = items.map((_, index) => index);
  const root = (index: number): number => parents[index] === index ? index : (parents[index] = root(parents[index]));
  for (let left = 0; left < items.length; left++) for (let right = left + 1; right < items.length; right++) {
    if (Math.abs(coordinates[left].x - coordinates[right].x) < width && Math.abs(coordinates[left].y - coordinates[right].y) < height) parents[root(right)] = root(left);
  }
  const groups = new Map<number, T[]>();
  items.forEach((item, index) => { const key = root(index), group = groups.get(key) ?? []; group.push(item); groups.set(key, group); });
  return [...groups.values()];
}

export function clusterNearbyPoints<T>(items: T[], project: (item: T) => { x: number; y: number }, radius = 44): T[][] {
  const coordinates = items.map(project), parents = items.map((_, index) => index);
  const root = (index: number): number => parents[index] === index ? index : (parents[index] = root(parents[index]));
  for (let left = 0; left < items.length; left++) for (let right = left + 1; right < items.length; right++) {
    if ((coordinates[left].x - coordinates[right].x) ** 2 + (coordinates[left].y - coordinates[right].y) ** 2 <= radius ** 2) parents[root(right)] = root(left);
  }
  const groups = new Map<number, T[]>();
  items.forEach((item, index) => { const key = root(index), group = groups.get(key) ?? []; group.push(item); groups.set(key, group); });
  return [...groups.values()];
}

const digits: Record<string, string> = { "一": "1", "二": "2", "三": "3", "四": "4", "五": "5", "六": "6", "七": "7", "八": "8", "九": "9", "零": "0", "〇": "0" };
export function normalizeDiningSearch(text: string): string {
  return text.normalize("NFKC").toLowerCase().replace(/[一二三四五六七八九零〇]/g, (digit) => digits[digit])
    .replace(/([1-9])楼/g, "$1层").replace(/[\s\p{P}\p{S}]/gu, "");
}

function editDistance(left: string, right: string, limit: number): number {
  const a = Array.from(left), b = Array.from(right);
  if (Math.abs(a.length - b.length) > limit) return limit + 1;
  let previous = b.map((_, index) => index + 1); previous.unshift(0);
  for (let i = 1; i <= a.length; i++) {
    const current = [i];
    for (let j = 1; j <= b.length; j++) current[j] = Math.min(current[j - 1] + 1, previous[j] + 1, previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    previous = current;
  }
  return previous[b.length];
}

export function fuzzyDiningField(term: string, field: string): number {
  const limit = term.length <= 4 ? 1 : 2;
  if (term.length < 2 || (/^[a-z]+$/.test(term) && term.length < 4)) return Infinity;
  let best = Infinity;
  for (let length = Math.max(1, term.length - limit); length <= Math.min(field.length, term.length + limit); length++) {
    for (let start = 0; start + length <= field.length; start++) best = Math.min(best, editDistance(term, field.slice(start, start + length), limit));
  }
  return best <= limit ? best : Infinity;
}

export function searchDiningOutlets<T extends SearchableOutlet>(items: T[], query: string): { items: T[]; fuzzy: boolean } {
  if (!query.trim()) return { items, fuzzy: false };
  const expanded = query.replace(/^跃([二三23])$/, "跃进厅 $1层").replace(/(家园|农园|燕南|艺园|勺园|畅春园|跃进厅)([一二三四五12345])(?:层|楼|f)?$/i, "$1 $2层");
  const terms = expanded.split(/[\s,，、]+/).map(normalizeDiningSearch).filter(Boolean);
  if (!terms.length) return { items: [], fuzzy: false };
  const candidates = items.map((item, index) => {
    const campus = item.campus ?? "燕园校区", place = findDiningPlace(item);
    const fields = [item.hall, item.outlet ?? "", `${item.hall}${item.outlet ?? ""}`, `${item.hall.replace(/食堂|餐厅|美食|快餐/g, "")}${item.outlet ?? ""}`, item.location ?? "", campus, ...CAMPUS_MAPS[campus].aliases, ...(place?.aliases ?? [])].map(normalizeDiningSearch).filter(Boolean);
    const exact = terms.every((term) => fields.some((field) => field.includes(term)));
    return { item, index, fields, exact };
  });
  const exact = candidates.filter((candidate) => candidate.exact);
  if (exact.length) return { items: exact.map((candidate) => candidate.item), fuzzy: false };
  const approximate = candidates.map((candidate) => ({ ...candidate, score: terms.reduce((score, term) => score + (candidate.fields.some((field) => field.includes(term)) ? 0 : Math.min(...candidate.fields.map((field) => fuzzyDiningField(term, field)))), 0) }))
    .filter((candidate) => Number.isFinite(candidate.score)).sort((a, b) => a.score - b.score || a.index - b.index);
  if (!approximate.length) return { items: [], fuzzy: false };
  const best = approximate[0].score;
  return { items: approximate.filter((candidate) => candidate.score === best).map((candidate) => candidate.item), fuzzy: true };
}

export function requestDiningLocation(geolocation?: Pick<Geolocation, "getCurrentPosition">): Promise<GeoPoint> {
  if (!geolocation) return Promise.reject(new Error("当前浏览器不支持定位"));
  return new Promise((resolve, reject) => geolocation.getCurrentPosition((position) => {
    const point = { lat: position.coords.latitude, lon: position.coords.longitude, accuracy: position.coords.accuracy };
    if (!validGeoPoint(point)) return reject(new Error("定位信息无效，请重试"));
    resolve(point);
  }, (error) => reject(new Error(error.code === 1 ? "未获得定位授权，仍可使用食堂检索" : error.code === 3 ? "定位超时，请重试" : "暂时无法定位，请重试")), { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 }));
}
