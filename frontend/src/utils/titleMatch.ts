// Title matching for Study Notes search.
//
// A title matches when it contains the search text, or when the first letters
// of consecutive words spell it: "oop" finds "Object-Oriented Programming",
// "sb" finds "StringBuilder", "dp" finds "Advantages of Design Patterns".
// Queries are already trimmed and lower-cased (normalizeQuery).

const SMALL_WORDS = new Set(["a", "an", "and", "of", "the", "to", "in", "on", "for", "vs", "with", "or", "is"]);

type Word = { start: number; initial: string; small: boolean };

/** Words with their start positions; camelCase is split (StringBuilder: String, Builder), acronyms stay whole. */
function words(text: string): Word[] {
  const out: Word[] = [];
  for (const match of text.matchAll(/[\p{L}\p{N}]+(?:'\p{L}+)?/gu)) {
    const base = match.index ?? 0;
    let offset = 0;
    for (const part of match[0].split(/(?<=[\p{Ll}\p{N}])(?=\p{Lu})/u)) {
      out.push({
        start: base + offset,
        initial: part[0].toLocaleLowerCase(),
        small: SMALL_WORDS.has(part.toLocaleLowerCase()),
      });
      offset += part.length;
    }
  }
  return out;
}

export type InitialsMatch = { positions: number[]; whole: boolean };

/** Where the first letters spelling `query` are in `text`, or null. Small words like "of" may be skipped. */
export function initialsMatch(text: string, query: string): InitialsMatch | null {
  if (query.length < 2 || !/^[\p{L}\p{N}]+$/u.test(query)) return null;
  const all = words(text);
  for (const list of [all, all.filter((word) => !word.small)]) {
    const initials = list.map((word) => word.initial).join("");
    const at = initials.indexOf(query);
    if (at !== -1) {
      return {
        positions: list.slice(at, at + query.length).map((word) => word.start),
        whole: initials === query,
      };
    }
  }
  return null;
}

/**
 * How well a title matches, lower is better, or null for no match:
 * 0 the title starts with the text, or its initials are exactly the text;
 * 1 the text starts a word, or spells consecutive initials;
 * 2 the text is inside a word.
 */
export function titleRank(title: string, query: string): number | null {
  if (!query) return null;
  const lower = title.toLocaleLowerCase();
  const initials = initialsMatch(title, query);
  if (lower.startsWith(query) || initials?.whole) return 0;
  let at = lower.indexOf(query);
  let inside = false;
  while (at !== -1) {
    if (at === 0 || !/[\p{L}\p{N}]/u.test(lower[at - 1])) return 1;
    inside = true;
    at = lower.indexOf(query, at + 1);
  }
  if (initials) return 1;
  return inside ? 2 : null;
}
