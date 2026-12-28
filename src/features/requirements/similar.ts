import type { Requirement } from "../../workspace";

function normalize(title: string) {
  return title.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

function pairs(text: string) {
  const result = new Set<string>();
  for (let i = 1; i < text.length; i++) result.add(text.slice(i - 1, i + 1));
  return result;
}

export function similarTitles(items: Requirement[], title: string) {
  const key = normalize(title);
  if (!key) return [];
  const target = pairs(key);
  return items.flatMap((item) => {
    const other = normalize(item.title);
    if (key === other) return [{ item, score: 1 }];
    if (key.length < 5 || other.length < 5) return [];
    const candidate = pairs(other);
    let shared = 0;
    for (const pair of candidate) if (target.has(pair)) shared++;
    const score = 2 * shared / (target.size + candidate.size);
    return score >= 0.78 ? [{ item, score }] : [];
  }).sort((a, b) => b.score - a.score).slice(0, 3);
}
