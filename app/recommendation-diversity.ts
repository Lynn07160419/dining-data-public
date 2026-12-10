import type { Candidate } from "./food-recommendation";

const PAGE_SIZE = 4;
const LOOK_AHEAD = 32;
const PLAIN_BASES = new Set(["米饭", "白米饭", "白饭", "大米饭", "汤底", "锅底", "清汤锅底", "麻辣锅底"]);
const LOOSE_INGREDIENTS = new Set([
  "鹌鹑蛋", "鸡蛋", "豆皮", "腐竹", "千张", "油豆腐", "冻豆腐", "豆腐", "土豆", "土豆片", "藕片", "莲藕",
  "海带", "海带丝", "海带结", "木耳", "黑木耳", "银耳", "金针菇", "香菇", "白玉菇", "生菜", "油麦菜",
  "娃娃菜", "白菜", "菠菜", "茼蒿", "西兰花", "油菜", "豆芽", "牛肉", "羊肉", "猪肉", "鸡肉", "鱼片",
  "虾", "虾仁", "虾滑", "鱼丸", "牛肉丸", "蟹棒", "午餐肉", "火腿肠", "面筋", "牛百叶", "毛肚", "鸭血",
  "安井蛋饺", "蛋饺", "粉丝", "宽粉", "米粉", "米线", "河粉",
]);

function compactName(name: string): string {
  return name.normalize("NFKC").replace(/\((?:大|中|小)份\)|[\s\p{P}]/gu, "");
}

// Only explicit side staples, or bare ingredients in a self-select/topping
// window, are deprioritized. Nothing is removed from the menu or results.
function isAccompaniment(candidate: Candidate): boolean {
  const name = compactName(candidate.dish.name);
  return PLAIN_BASES.has(name) || (LOOSE_INGREDIENTS.has(name)
    && /麻辣烫|香锅|火锅|自选|称重|冒菜|麻辣拌|米粉|米线/.test(candidate.dish.window ?? ""));
}

type Entry<T extends Candidate> = { candidate: T; index: number; namePairs: Set<string>; accompaniment: boolean };

function entry<T extends Candidate>(candidate: T, index: number): Entry<T> {
  const chars = Array.from(compactName(candidate.dish.name));
  return { candidate, index, accompaniment: isAccompaniment(candidate), namePairs: new Set(chars.slice(1).map((char, i) => chars[i] + char)) };
}

function overlap(a: readonly string[], b: readonly string[]): boolean {
  return a.some(value => b.includes(value));
}

function repetitionPenalty<T extends Candidate>(candidate: Entry<T>, selected: Entry<T>[]): number {
  let penalty = 0;
  for (const previous of selected) {
    const shared = [...candidate.namePairs].filter(pair => previous.namePairs.has(pair)).length;
    const smaller = Math.min(candidate.namePairs.size, previous.namePairs.size);
    if (shared >= 2 && shared / smaller >= .5) penalty += 48;
    if (overlap(candidate.candidate.profile.ingredients ?? [], previous.candidate.profile.ingredients ?? [])) penalty += 14;
    if (overlap(candidate.candidate.profile.kind, previous.candidate.profile.kind)) penalty += 6;
    if (candidate.candidate.dish.hall === previous.candidate.dish.hall) penalty += 2;
  }
  return penalty;
}

/**
 * Arrange one already-ranked preference/open-state tier into distinct groups
 * of four. Callers retain hard filters and tier ordering. A bounded look-ahead
 * preserves relevance, stable results and fast full-menu paging.
 */
export function diversifyRecommendationTier<T extends Candidate>(tier: readonly T[], familiarIds: ReadonlySet<string> = new Set()): T[] {
  const ordered = tier.map(entry).sort((a, b) => Number(a.accompaniment) - Number(b.accompaniment) || a.index - b.index);
  const familiar = ordered.filter(item => familiarIds.has(item.candidate.dish.id));
  const discoveries = ordered.filter(item => !familiarIds.has(item.candidate.dish.id));
  const result: T[] = [];

  const take = (queue: Entry<T>[], page: Entry<T>[]) => {
    let best = 0;
    let bestScore = Infinity;
    // Do not replace a complete dish with a plain ingredient for variety.
    const accompaniment = queue[0].accompaniment;
    for (let i = 0; i < Math.min(queue.length, LOOK_AHEAD); i++) {
      if (queue[i].accompaniment !== accompaniment) break;
      const score = i + repetitionPenalty(queue[i], page);
      if (score < bestScore) { best = i; bestScore = score; }
    }
    const [picked] = queue.splice(best, 1);
    page.push(picked);
    result.push(picked.candidate);
  };

  while (familiar.length || discoveries.length) {
    const page: Entry<T>[] = [];
    // Preserve the existing two-familiar/two-discovery rhythm when both
    // pools have enough choices; fill remaining slots from the other pool.
    const familiarSlots = Math.min(2, familiar.length);
    for (let i = 0; i < familiarSlots; i++) take(familiar, page);
    while (page.length < PAGE_SIZE && discoveries.length) take(discoveries, page);
    while (page.length < PAGE_SIZE && familiar.length) take(familiar, page);
  }
  return result;
}
