// Extra HTML attributes for footer elements, set in metadata/footer.json
// ("attrs" on the footer, a link or a social icon) and
// metadata/footerBanners.json ("attrs" on a banner link, "imgAttrs" on its
// image). scripts/prerender.mjs applies the same rules to the static
// footer, so keep the two in step. Event handlers (on*), style, href and src
// are ignored: href and src have their own fields.

export type AttrValue = string | number | boolean;
export type Attrs = Record<string, AttrValue> | undefined;

const BLOCKED = new Set(["style", "href", "src", "dangerouslysetinnerhtml"]);
const RENAMED: Record<string, string> = { class: "className", for: "htmlFor" };

export function footerAttrs(attrs: Attrs, base?: Record<string, unknown>) {
  const out: Record<string, unknown> = { ...(base ?? {}) };
  for (const [name, value] of Object.entries(attrs ?? {})) {
    const key = name.trim();
    const lower = key.toLowerCase();
    if (!key || lower.startsWith("on") || BLOCKED.has(lower)) continue;
    if (!["string", "number", "boolean"].includes(typeof value)) continue;
    const prop = RENAMED[lower] ?? key;
    if (prop === "className" && out.className) {
      out.className = `${out.className} ${value}`;
    } else {
      out[prop] = value;
    }
  }
  return out;
}
