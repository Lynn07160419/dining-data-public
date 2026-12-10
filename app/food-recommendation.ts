import type { Dish } from "./dish-search";
import { diversifyRecommendationTier } from "./recommendation-diversity";

export type MenuTraits = { spiciness?: string[]; meatCategory?: string[]; flavor?: string[] };
export type PreferenceCatalog = { schemaVersion: 1; menuDate: string; byId: Record<string, MenuTraits> };
type Dimension = "temperature" | "taste" | "richness" | "spice" | "kind" | "meat" | "broth";
export type Profile = Record<Dimension, string[]> & { ingredients?: string[] };
export type RecommendationDish = Dish & { availability?: { state: string; next?: { start: string } }; distanceMeters?: number };
export type Candidate = { dish: RecommendationDish; profile: Profile };
export type Answer = { question: string; choices: string[] };
type Option = { id: string; label: string; detail: string; values: string[] };
export type Question = { id: string; title: string; dimension: Dimension; options: Option[]; parent?: [string, string]; priority: number };
const option = (id: string, label: string, detail: string, ...values: string[]): Option => ({ id, label, detail, values });

// The question tree follows 今天吃什么: OR within a question, AND between
// roots; a child refines only its own branch. Missing experience tags are not
// invented and cannot become positive match reasons.
export const QUESTIONS: Question[] = [
  { id: "temperature", title: "想吃热乎的，还是凉爽的？", dimension: "temperature", priority: 500, options: [option("hot", "热乎一点", "热菜、热汤或现做主食", "hot"), option("cold", "凉爽一点", "凉菜、冷面或冰品", "cold")] },
  { id: "spice", title: "这顿想吃多辣？", dimension: "spice", priority: 450, options: [option("none", "不辣", "不想吃辣", "none"), option("mild", "微辣", "有一点辣就好", "mild"), option("hot", "辣一点", "中辣或特辣", "medium", "hot")] },
  { id: "taste", title: "想吃哪种口味？", dimension: "taste", priority: 400, options: [option("savory", "咸鲜", "咸香、鲜味", "savory"), option("sweet", "甜口", "想吃点甜的", "sweet"), option("sour", "酸爽", "酸香开胃", "sour")] },
  { id: "richness", title: "清爽一点，还是浓郁一点？", dimension: "richness", priority: 300, options: [option("light", "清爽一点", "清淡、清鲜", "light"), option("rich", "浓郁一点", "浓香、醇厚", "rich")] },
  { id: "family", title: "更想吃哪一类？", dimension: "kind", priority: 250, options: [option("rice", "米饭和菜", "盖饭、炒饭、小炒或炖菜", "rice", "dish", "salad"), option("noodle", "面、粉和面点", "面条、米粉、饺子或包子", "noodle", "pastry"), option("soup", "汤粥和锅物", "汤羹、粥、麻辣烫或火锅", "soup", "pot"), option("snack", "小吃、甜点和饮品", "吃点解馋的，或喝一杯", "snack", "dessert", "drink")] },
  { id: "rice_kind", title: "饭和菜里，再挑一挑？", dimension: "kind", parent: ["family", "rice"], priority: 180, options: [option("rice", "一份饭", "盖饭、炒饭或饭团", "rice"), option("dish", "几道下饭菜", "炒菜、炖菜或蒸菜", "dish"), option("salad", "凉拌菜", "凉菜或沙拉", "salad")] },
  { id: "noodle_kind", title: "面条米粉，还是面点？", dimension: "kind", parent: ["family", "noodle"], priority: 180, options: [option("noodle", "面条和米粉", "汤面、拌面、米线或米粉", "noodle"), option("pastry", "饺子、包子和饼", "面点、汉堡或面包", "pastry")] },
  { id: "soup_kind", title: "一碗汤粥，还是一锅？", dimension: "kind", parent: ["family", "soup"], priority: 180, options: [option("soup", "汤和粥", "一碗汤羹或粥", "soup"), option("pot", "锅物", "麻辣烫、香锅或火锅", "pot")] },
  { id: "snack_kind", title: "想吃一点，还是喝一点？", dimension: "kind", parent: ["family", "snack"], priority: 180, options: [option("snack", "小吃", "现做的小食", "snack"), option("dessert", "甜点", "糕点或甜品", "dessert"), option("drink", "饮品", "喝一杯", "drink")] },
  { id: "broth", title: "想要带汤的吗？", dimension: "broth", priority: 160, options: [option("with", "带汤", "汤面、汤粉或汤粥", "with"), option("without", "不带汤", "酱汁不算汤", "without")] },
  { id: "meat", title: "想吃荤的，还是素的？", dimension: "meat", priority: 100, options: [option("meat", "荤菜", "肉类为主", "meat"), option("mixed", "荤素搭配", "荤素一起吃", "mixed"), option("vegetable", "素菜", "按菜单的荤素分类", "vegetable")] },
];
export const MAX_QUESTIONS = 15;
const unique = (values: string[]) => [...new Set(values)];
export const foodIdentity = (dish: Pick<Dish, "name">) => dish.name.normalize("NFKC").replace(/[（(](?:大|小|中)份[）)]|[\s\p{P}]/gu, "");

export function menuProfile(dish: Dish, traits: MenuTraits = {}): Profile {
  const p: Profile = { temperature: [], taste: [], richness: [], spice: [], kind: [], meat: [], broth: [] };
  const name = dish.name;
  // Only ingredients literally named by this menu item are used as taste
  // history signals; these are not a complete recipe or allergy inventory.
  p.ingredients = ["牛肉", "羊肉", "猪肉", "鸡肉", "鸭肉", "鱼", "虾", "鸡蛋", "豆腐", "土豆", "茄子", "番茄", "西红柿", "蘑菇", "香菇", "白菜", "南瓜", "红豆", "绿豆"].filter(value => name.includes(value)).map(value => value === "西红柿" ? "番茄" : value);
  const flavors = (traits.flavor ?? []).flatMap(value => value.split(/[\/、,，]/));
  for (const [tag, value] of [["不辣", "none"], ["微辣", "mild"], ["中辣", "medium"], ["特辣", "hot"]]) if (traits.spiciness?.includes(tag)) p.spice.push(value);
  for (const [tag, value] of [["荤", "meat"], ["半荤", "mixed"], ["素", "vegetable"]]) if (traits.meatCategory?.includes(tag)) p.meat.push(value);
  if (flavors.some(v => v === "咸" || v === "鲜")) p.taste.push("savory");
  if (flavors.includes("甜")) p.taste.push("sweet");
  if (flavors.includes("酸")) p.taste.push("sour");
  if (flavors.includes("清淡")) p.richness.push("light");
  if (flavors.includes("浓郁")) p.richness.push("rich");
  // Narrow, visible name evidence only. A recipe from another restaurant is
  // not evidence about this canteen's preparation or ingredients.
  if (!p.taste.length) {
    if (/糖醋|蜜汁|红糖|白糖|甜豆|甜粥|糖水|甜品/.test(name)) p.taste.push("sweet");
    if (/糖醋|酸辣|酸汤|酸菜/.test(name)) p.taste.push("sour");
  }
  if (/凉拌|凉皮|凉粉|冷面|冰粉|冰淇淋|雪糕/.test(name)) p.temperature.push("cold");
  else if (/热汤|热饮|火锅|麻辣烫|砂锅|煲仔|水煮|清蒸|炖|焖|炒/.test(name)) p.temperature.push("hot");
  let kind = "";
  if (/(?:奶茶|咖啡|豆浆|酸奶|牛奶|果汁|柠檬茶|酸梅汤|可乐|雪碧)$/.test(name)) kind = "drink";
  else if (/蛋糕|蛋挞|布丁|糖水|汤圆|冰粉|冰淇淋|雪糕|泡芙|麻薯|糍粑|绿豆糕|红豆糕|双皮奶|西米露/.test(name)) kind = "dessert";
  else if (/饭|寿司/.test(name)) kind = "rice";
  else if (/火锅|麻辣烫|香锅|冒菜|寿喜烧/.test(name)) kind = "pot";
  else if (/饺|馄饨|抄手|云吞|包子|肉包|菜包|汤包|烧麦|烧卖|馒头|花卷|饼|面包|汉堡|肉蛋堡|三明治|披萨|油条|肠粉/.test(name) && !/面$/.test(name)) kind = "pastry";
  else if (/面(?!包|筋)|米线|河粉|米粉|酸辣粉|螺蛳粉|凉粉|凉皮|粉丝/.test(name)) kind = "noodle";
  else if (/粥|汤|羹|米糊/.test(name)) kind = "soup";
  else if (/凉拌|沙拉|冷盘|拍黄瓜/.test(name)) kind = "salad";
  else if (/鸡米花|炸鸡排|薯条|烤串|小酥肉/.test(name)) kind = "snack";
  else if (p.meat.length || /炒|蒸|炖|烧|焖|煮|拌|煎/.test(name)) kind = "dish";
  if (kind) p.kind = [kind];
  if (kind === "soup" || /汤面|汤粉|汤米线|火锅|麻辣烫|酸汤|水煮/.test(name)) p.broth = ["with"];
  else if (["rice", "pastry", "salad"].includes(kind) || /拌面|炒面|炒粉|炒饭|干拌|香锅/.test(name)) p.broth = ["without"];
  return p;
}

export function sanitizeAnswers(value: unknown): Answer[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  return value.flatMap((item): Answer[] => {
    const q = QUESTIONS.find(q => q.id === item?.question);
    if (!q || seen.has(q.id) || !Array.isArray(item.choices)) return [];
    seen.add(q.id);
    return [{ question: q.id, choices: unique(item.choices.filter((id: unknown) => q.options.some(o => o.id === id))) }];
  }).slice(0, MAX_QUESTIONS);
}

function optionStatus(profile: Profile, q: Question, option: Option): number {
  if (q.dimension === "broth" && profile.kind.some(k => ["dessert", "drink"].includes(k))) return 0;
  const values = profile[q.dimension];
  if (values.some(v => option.values.includes(v))) return 2;
  return values.length || q.dimension === "kind" || q.dimension === "meat" ? 0 : 1;
}

function treeStatus(profile: Profile, q: Question, answers: Answer[]): number {
  const ids = answers.find(a => a.question === q.id)?.choices ?? [];
  if (!ids.length) return 2;
  return Math.max(...q.options.filter(o => ids.includes(o.id)).map(o => {
    let status = optionStatus(profile, q, o);
    const child = QUESTIONS.find(child => child.parent?.[0] === q.id && child.parent[1] === o.id);
    if (child && answers.some(a => a.question === child.id && a.choices.length)) status = Math.min(status, treeStatus(profile, child, answers));
    return status;
  }));
}

export function filterCandidates(candidates: Candidate[], answers: Answer[]) {
  return candidates.filter(({ profile }) => QUESTIONS.filter(q => !q.parent).every(q => treeStatus(profile, q, answers) > 0));
}

export function scopeCandidates(candidates: Candidate[], scope: { campus: string; hall?: string; floor?: string; window?: string; onlyOpen?: boolean }) {
  return candidates.filter(({ dish }) => (scope.campus === "all" || dish.campus === scope.campus) && (!scope.hall || dish.hall === scope.hall) && (!scope.floor || dish.floor === scope.floor) && (!scope.window || dish.window === scope.window) && (!scope.onlyOpen || dish.availability?.state === "open"));
}

export function nextQuestion(candidates: Candidate[], answers: Answer[]): Question | null {
  if (answers.length >= MAX_QUESTIONS || new Set(candidates.map(c => foodIdentity(c.dish))).size <= 4) return null;
  const used = new Set(answers.map(a => a.question));
  const questions = QUESTIONS.flatMap(q => {
    if (used.has(q.id)) return [];
    if (q.parent && !answers.some(a => a.question === q.parent![0] && a.choices.includes(q.parent![1]))) return [];
    if (q.id === "broth" && !used.has("family")) return [];
    const options = q.options.filter(o => candidates.some(c => optionStatus(c.profile, q, o) === 2));
    if (options.length < 2) return [];
    const known = candidates.filter(c => c.profile[q.dimension].length).length;
    if (known / candidates.length < (q.dimension === "richness" ? .1 : .2)) return [];
    if (!options.some(o => candidates.some(c => optionStatus(c.profile, q, o) === 0))) return [];
    const sizes = options.map(o => candidates.filter(c => optionStatus(c.profile, q, o) === 2).length);
    const total = sizes.reduce((a,b) => a+b, 0);
    const entropy = -sizes.reduce((sum,n) => sum + n/total * Math.log2(n/total), 0);
    return [{ q: { ...q, options }, score: q.priority + entropy * known/candidates.length }];
  });
  return questions.sort((a,b) => b.score-a.score)[0]?.q ?? null;
}

export function confirmedReasons(profile: Profile, answers: Answer[]): string[] {
  return answers.flatMap(answer => {
    const q = QUESTIONS.find(q => q.id === answer.question);
    if (!q) return [];
    return q.options.filter(o => answer.choices.includes(o.id) && optionStatus(profile, q, o) === 2).map(o => o.label);
  });
}

export type FoodHistory = { favorites: string[]; chosen: string[] };
export function cleanHistory(value: unknown, candidates: Candidate[]): FoodHistory {
  const raw = value && typeof value === "object" ? value as Partial<FoodHistory> : {};
  const ids = new Set(candidates.map(c => c.dish.id));
  const clean = (v: unknown) => Array.isArray(v) ? unique(v.filter(id => typeof id === "string" && ids.has(id))).slice(-300) : [];
  return { favorites: clean(raw.favorites), chosen: clean(raw.chosen) };
}
export function restoreHistory(stored: string, candidates: Candidate[], menuComplete: boolean): FoodHistory {
  try {
    const value: unknown = stored ? JSON.parse(stored) : null;
    if (menuComplete) return cleanHistory(value, candidates);
    const raw = value && typeof value === "object" ? value as Partial<FoodHistory> : {};
    // A partial menu cannot prove that a saved ID is missing.
    const keepIds = (ids: unknown) => Array.isArray(ids) ? unique(ids.filter((id): id is string => typeof id === "string")).slice(-300) : [];
    return { favorites: keepIds(raw.favorites), chosen: keepIds(raw.chosen) };
  } catch { return { favorites: [], chosen: [] }; }
}
export function similarity(a: Profile, b: Profile): number {
  const same = (d: Dimension) => a[d].some(value => b[d].includes(value));
  return (same("kind") ? 3 : 0) + (a.ingredients?.some(value => b.ingredients?.includes(value)) ? 2 : 0) + ["temperature", "taste", "richness", "broth"].reduce((sum, d) => sum + Number(same(d as Dimension)), 0);
}

export function recommend(candidates: Candidate[], answers: Answer[], history: FoodHistory, all: Candidate[] = candidates): Candidate[] {
  const byId = new Map(all.map(c => [c.dish.id, c]));
  const signals = ([['favorites', 2], ['chosen', 3]] as const).flatMap(([kind, weight]) => {
    const seen = new Set<string>();
    return history[kind].flatMap(id => {
      const c = byId.get(id);
      if (!c || seen.has(foodIdentity(c.dish))) return [];
      seen.add(foodIdentity(c.dish)); return [{ ...c, weight }];
    });
  });
  const profileKey = (p: Profile) => JSON.stringify([p.kind, p.ingredients ?? [], p.temperature, p.taste, p.richness, p.broth]);
  const weightedProfiles = new Map<string, { profile: Profile; weight: number }>();
  for (const signal of signals) {
    const key = profileKey(signal.profile);
    const saved = weightedProfiles.get(key);
    if (saved) saved.weight += signal.weight;
    else weightedProfiles.set(key, { profile: signal.profile, weight: signal.weight });
  }
  const scoreCache = new Map<string, number>();
  const historyScore = (profile: Profile) => {
    const key = profileKey(profile);
    if (!scoreCache.has(key)) scoreCache.set(key, [...weightedProfiles.values()].reduce((sum, signal) => sum + similarity(profile, signal.profile) * signal.weight, 0));
    return scoreCache.get(key)!;
  };
  const ranked = filterCandidates(candidates, answers).map(c => ({
    ...c, confirmed: confirmedReasons(c.profile, answers).length,
    score: historyScore(c.profile),
  })).sort((a,b) => b.confirmed-a.confirmed || Number(b.dish.availability?.state === "open")-Number(a.dish.availability?.state === "open") || b.score-a.score || (a.dish.distanceMeters ?? Infinity)-(b.dish.distanceMeters ?? Infinity) || a.dish.name.localeCompare(b.dish.name, "zh-CN") || a.dish.id.localeCompare(b.dish.id));
  const seen = new Set<string>();
  const deduplicated = ranked.filter(c => { const key = foodIdentity(c.dish); if (seen.has(key)) return false; seen.add(key); return true; });
  const familiarNames = new Set(signals.map(signal => foodIdentity(signal.dish)));
  // Spread each group of four without ever moving a weaker preference match
  // or closed location ahead of its tier. The helper also preserves the
  // two-familiar/two-discovery rhythm and keeps plain accompaniments behind
  // prepared dishes within each pool.
  const mixed: Candidate[] = [];
  for (let start = 0; start < deduplicated.length;) {
    const first = deduplicated[start];
    let end = start + 1;
    while (end < deduplicated.length && deduplicated[end].confirmed === first.confirmed && (deduplicated[end].dish.availability?.state === "open") === (first.dish.availability?.state === "open")) end++;
    const tier = deduplicated.slice(start, end);
    const familiarIds = new Set(tier.filter(c => familiarNames.has(foodIdentity(c.dish))).map(c => c.dish.id));
    mixed.push(...diversifyRecommendationTier(tier, familiarIds));
    start = end;
  }
  return mixed;
}
