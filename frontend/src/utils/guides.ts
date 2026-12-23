import guidesData from "../metadata/guides.json";

// Long-form guides, English only, at /guides and /guides/<slug>. The same
// JSON is turned into static HTML by scripts/prerender.mjs, so keep the
// block types and the inline markup ([text](href) and **bold**) in step.

export type GuideBlock =
  | { type: "h2" | "h3" | "p"; text: string }
  | { type: "ul" | "ol"; items: string[] }
  | { type: "table"; head: string[]; rows: string[][] }
  | { type: "tool"; toolId: string; text: string };

export type Guide = {
  slug: string;
  title: string;
  h1: string;
  description: string;
  updated: string;
  readMinutes: number;
  toolIds: string[];
  intro: string;
  blocks: GuideBlock[];
  faqs: { q: string; a: string }[];
  sources: { label: string; url: string }[];
};

export const guides = guidesData as Guide[];

export function findGuide(slug: string | undefined) {
  return guides.find((guide) => guide.slug === slug);
}

export function guidesForTool(toolId: string | undefined) {
  if (!toolId) return [];
  return guides.filter((guide) => guide.toolIds.includes(toolId));
}

export type InlinePart =
  | { kind: "text"; text: string }
  | { kind: "bold"; text: string }
  | { kind: "link"; text: string; href: string };

/** Splits "[text](href)" links and "**bold**" out of a guide string. */
export function parseInline(value: string): InlinePart[] {
  const parts: InlinePart[] = [];
  const pattern = /\[([^\]]+)\]\(([^)\s]+)\)|\*\*([^*]+)\*\*/g;
  let last = 0;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(value)) !== null) {
    if (match.index > last) parts.push({ kind: "text", text: value.slice(last, match.index) });
    if (match[1] !== undefined) parts.push({ kind: "link", text: match[1], href: match[2] });
    else parts.push({ kind: "bold", text: match[3] });
    last = pattern.lastIndex;
  }
  if (last < value.length) parts.push({ kind: "text", text: value.slice(last) });
  return parts;
}

export const GUIDES_SITE_URL = "https://torensa.com";
