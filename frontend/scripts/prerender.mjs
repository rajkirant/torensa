// Writes a static HTML page for every public route in every language, built
// from the app shell (dist/index.html) and the metadata JSON. Search engines,
// AI crawlers and link previews that do not run JavaScript then get the real
// title, description, canonical, hreflang and Open Graph tags, structured
// data, and the page's text and links. Visitors see the page's first screen
// straight away, drawn to look like the app, and the React app replaces it
// once its code has loaded (see "Body content" below).
//
// Run after `vite build`. Output:
//   dist/index.html                     English home page
//   dist/app-shell.html                 the untouched shell, kept for reruns
//   dist/_prerender/<route>.html        every other page, for example
//     dist/_prerender/pdf-merger.html     served at /pdf-merger
//     dist/_prerender/de.html             served at /de
//     dist/_prerender/de/pdf-merger.html  served at /de/pdf-merger
//
// The deploy uploads each _prerender file to the S3 key without ".html", so
// CloudFront serves it for the extension-less URL instead of the SPA fallback.
//
// The head tags must match what src/components/SeoManager.tsx renders: both
// read metadata/seo.json and the serviceCards files and derive the tags the
// same way, and Helmet takes over the tags marked data-rh="true".

import { existsSync, readFileSync } from "node:fs";
import { copyFile, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const metadataDir = join(projectRoot, "src", "metadata");
const distDir = join(projectRoot, "dist");
const outDir = join(distDir, "_prerender");

async function readJson(filePath) {
  const raw = await readFile(filePath, "utf-8");
  return JSON.parse(raw.replace(/^﻿/, ""));
}

const seo = await readJson(join(metadataDir, "seo.json"));
const categories = await readJson(join(metadataDir, "categories.json"));
const guides = await readJson(join(metadataDir, "guides.json"));
const footer = await readJson(join(metadataDir, "footer.json"));
// Banners at the bottom of the footer (src/components/layout/FooterBanners.tsx).
const footerBanners = await readJson(join(metadataDir, "footerBanners.json"));

const SITE_URL = seo.siteUrl;
const LANGUAGES = seo.languages;
const OG_IMAGE = `${SITE_URL}${seo.ogImage}`;
const REPO_URL = "https://github.com/rajkirant/torensa";

const metadataFile = (base, lang) =>
  join(metadataDir, lang === "en" ? `${base}.json` : `${base}.${lang}.json`);

const content = {};
for (const lang of LANGUAGES) {
  content[lang] = {
    cards: await readJson(metadataFile("serviceCards", lang)),
    t: await readJson(metadataFile("translations", lang)),
  };
}

// ── Helpers mirrored from the app (utils/language.tsx, SeoManager.tsx) ──

function withLanguagePrefix(path, lang) {
  if (lang === "en") return path;
  return path === "/" ? `/${lang}` : `/${lang}${path}`;
}

const urlFor = (path, lang) => `${SITE_URL}${withLanguagePrefix(path, lang)}`;

function formatToolTitle(title) {
  return title.toLowerCase().includes("torensa") ? title : `${title} | Torensa`;
}

const isActive = (card) => card?.isActive !== false;

function publicTools(lang) {
  return content[lang].cards.filter(
    (card) =>
      isActive(card) &&
      !card.authRequired &&
      typeof card.path === "string" &&
      card.path.startsWith("/"),
  );
}

// Same rule as getRelatedServiceCards in src/utils/serviceCards.ts.
function relatedTools(lang, current) {
  const candidates = content[lang].cards.filter(
    (card) => isActive(card) && card.id !== current.id && !card.authRequired,
  );
  const pinned = (current.relatedIds ?? [])
    .map((id) => candidates.find((card) => card.id === id))
    .filter(Boolean);
  const sameCategory = candidates.filter(
    (card) =>
      Boolean(card.categoryId) &&
      card.categoryId === current.categoryId &&
      !pinned.includes(card),
  );
  const related = [...pinned, ...sameCategory].slice(0, 6);
  if (related.length < 4) {
    for (const card of candidates) {
      if (related.length >= 4) break;
      if (!related.includes(card)) related.push(card);
    }
  }
  return related;
}

function languagesWithPage(path) {
  if (seo.publicStaticRoutes.includes(path)) return LANGUAGES;
  return LANGUAGES.filter((lang) =>
    publicTools(lang).some((card) => card.path === path),
  );
}

function getText(object, dottedKey) {
  return dottedKey
    .split(".")
    .reduce((value, key) => (value == null ? value : value[key]), object);
}

const t = (lang, key) =>
  getText(content[lang].t, key) ?? getText(content.en.t, key) ?? key;

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

// JSON inside <script> must not be able to close the tag.
const jsonForScript = (data) => JSON.stringify(data).replace(/</g, "\\u003c");

// ── Head tags ───────────────────────────────────────────────────────

function buildHead({ lang, path, title, description, jsonLd, noindex = false }) {
  const canonical = urlFor(path, lang);
  const alternates = noindex ? [] : languagesWithPage(path);
  const tags = [
    `<title data-rh="true">${escapeHtml(title)}</title>`,
    `<meta data-rh="true" name="description" content="${escapeHtml(description)}">`,
    // Same as SeoManager on the app's 404 page.
    ...(noindex ? [`<meta data-rh="true" name="robots" content="noindex,nofollow">`] : []),
    `<link data-rh="true" rel="canonical" href="${escapeHtml(canonical)}">`,
  ];
  if (alternates.includes(lang)) {
    for (const alt of alternates) {
      tags.push(
        `<link data-rh="true" rel="alternate" hreflang="${alt}" href="${escapeHtml(urlFor(path, alt))}">`,
      );
    }
    if (alternates.includes("en")) {
      tags.push(
        `<link data-rh="true" rel="alternate" hreflang="x-default" href="${escapeHtml(urlFor(path, "en"))}">`,
      );
    }
  }
  const meta = [
    ["property", "og:type", "website"],
    ["property", "og:site_name", "Torensa"],
    ["property", "og:title", title],
    ["property", "og:description", description],
    ["property", "og:url", canonical],
    ["property", "og:image", OG_IMAGE],
    ["property", "og:image:width", String(seo.ogImageWidth)],
    ["property", "og:image:height", String(seo.ogImageHeight)],
    ["property", "og:locale", seo.ogLocales[lang]],
    ["name", "twitter:card", "summary_large_image"],
    ["name", "twitter:title", title],
    ["name", "twitter:description", description],
    ["name", "twitter:image", OG_IMAGE],
  ];
  for (const [attr, key, value] of meta) {
    tags.push(
      `<meta data-rh="true" ${attr}="${key}" content="${escapeHtml(value)}">`,
    );
  }
  for (const data of jsonLd) {
    tags.push(
      `<script data-rh="true" type="application/ld+json">${jsonForScript(data)}</script>`,
    );
  }
  return tags.map((tag) => `    ${tag}`).join("\n");
}

function breadcrumbSchema(lang, name, canonical) {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      {
        "@type": "ListItem",
        position: 1,
        name: t(lang, "nav.home"),
        item: urlFor("/", lang),
      },
      { "@type": "ListItem", position: 2, name, item: canonical },
    ],
  };
}

// ── Body content ────────────────────────────────────────────────────
//
// The page is drawn twice: first by this static HTML, then by React when the
// JavaScript has loaded. Visitors see the static page straight away instead
// of a blank screen, so the parts they see first (site header, the home
// page's hero, intro, category chips, search box and cards, and a tool's
// title card) copy the app's markup and styles (App.tsx, pages/Home.tsx,
// components/PageContainer.tsx, styles/appStyles.ts, theme/light.ts). When
// React takes over, those parts look the same, so the swap is not noticed.
// Change them together.
//
// Content that only crawlers need (full tool lists, how-to steps, FAQs,
// other languages) is wrapped in .pr-seo, which is hidden once JavaScript
// runs: React shows that content its own way. Visitors who picked the dark
// or rainbow theme never see the static page (index.html hides it), since it
// only comes in the light theme.

const homeLayout = await readJson(join(metadataDir, "homeLayout.json"));

const LANGUAGE_LABELS = {
  en: "English",
  de: "Deutsch",
  nl: "Nederlands",
  es: "Español",
  ru: "Русский",
};

// ── MUI icons as inline SVG ──
// Reads the path data from @mui/icons-material, so the static page draws the
// same icons as the app.
const iconDir = join(projectRoot, "node_modules", "@mui", "icons-material", "esm");
const iconCache = new Map();

function iconShapes(name) {
  if (iconCache.has(name)) return iconCache.get(name);
  const file = join(iconDir, `${name}.js`);
  if (!existsSync(file)) throw new Error(`Unknown MUI icon "${name}"`);
  const source = readFileSync(file, "utf-8");
  const shapes = [];
  for (const [, tag, body] of source.matchAll(/_jsx\("(\w+)",\s*\{([^}]*)\}/g)) {
    const attrs = [...body.matchAll(/(\w+):\s*("([^"]*)"|[\d.]+)/g)]
      .map(([, key, raw, text]) => {
        const name = key.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
        return `${name}="${escapeHtml(text ?? raw)}"`;
      })
      .join(" ");
    shapes.push(`<${tag} ${attrs}/>`);
  }
  if (shapes.length === 0) throw new Error(`No shapes found in MUI icon "${name}"`);
  const markup = shapes.join("");
  iconCache.set(name, markup);
  return markup;
}

function icon(name, className = "") {
  const cls = className ? ` class="${className}"` : "";
  return `<svg${cls} focusable="false" aria-hidden="true" viewBox="0 0 24 24">${iconShapes(name)}</svg>`;
}

// Tool card icons, from src/metadata/toolIcons.ts (id -> MUI icon name).
const toolIconNames = (() => {
  const source = readFileSync(join(metadataDir, "toolIcons.ts"), "utf-8");
  const imports = Object.fromEntries(
    [...source.matchAll(/import (\w+) from "@mui\/icons-material\/(\w+)"/g)].map(
      ([, local, file]) => [local, file],
    ),
  );
  return Object.fromEntries(
    [...source.matchAll(/"([\w-]+)":\s*(\w+)/g)]
      .filter(([, , local]) => imports[local])
      .map(([, id, local]) => [id, imports[local]]),
  );
})();

// ── Width of a tool's PageContainer card ──
// Tool pages wrap themselves in <PageContainer maxWidth={...}> (default
// 1100). Read the value from the page's source, or from a component it uses.
const pagesDir = join(projectRoot, "src", "pages");
const componentsDir = join(projectRoot, "src", "components");

function pageContainerWidth(component) {
  if (!component) return null;
  const pageFile = join(pagesDir, `${component}.tsx`);
  if (!existsSync(pageFile)) return null;
  const files = [pageFile];
  const source = readFileSync(pageFile, "utf-8");
  for (const [, path] of source.matchAll(/from "(?:\.\.\/)+components\/([^"]+)"/g)) {
    files.push(join(componentsDir, `${path}.tsx`));
  }
  for (const file of files) {
    if (!existsSync(file)) continue;
    const match = readFileSync(file, "utf-8").match(
      /<PageContainer(?:\s+maxWidth=\{(\d+)\})?[\s>]/,
    );
    if (match) return Number(match[1] ?? 1100);
  }
  return null;
}

// MUI sets no letter-spacing when the theme's font is not Roboto (ours is
// Inter), so text here keeps the browser's default spacing too.
const STYLE = `<style>
html:not(.pr-off){-webkit-font-smoothing:antialiased;-moz-osx-font-smoothing:grayscale;box-sizing:border-box;-webkit-text-size-adjust:100%}
html:not(.pr-off) *,html:not(.pr-off) *::before,html:not(.pr-off) *::after{box-sizing:inherit}
html:not(.pr-off) body{color:#0f172a;font-family:"Inter",system-ui,sans-serif;font-weight:400;font-size:1rem;line-height:1.5;background-color:#f1f5f9}
.js .pr-seo{display:none}
.pr-shell{min-height:100svh;display:flex;flex-direction:column}
.pr-head{background:linear-gradient(90deg,#020617,#0f172a,#020617);display:flex;justify-content:space-between;align-items:center;padding:16px;box-shadow:0 8px 30px rgba(0,0,0,.15);color:#fff;flex-wrap:wrap;gap:12px}
.pr-brand{display:inline-flex;align-items:center;gap:8px;font-size:22px;font-weight:900;color:#fff;text-decoration:none;letter-spacing:.8px}
.pr-brand img{display:block}
.pr-nav{display:flex;align-items:center;gap:20px}
.pr-btn{display:inline-flex;align-items:center;justify-content:center;min-width:64px;padding:6px 16px;border-radius:12px;font-family:"Inter",system-ui,sans-serif;font-weight:600;font-size:.95rem;line-height:1.75;color:#6392cb;text-decoration:none;white-space:nowrap}
.pr-btn svg{width:20px;height:20px;fill:currentColor;margin-left:-4px;margin-right:4px;flex-shrink:0}
.pr-btn.pr-on{color:#fff;text-decoration:underline}
.pr-sel{position:relative;display:inline-flex;align-items:center;min-width:120px;height:40px;padding:8.5px 32px 8.5px 14px;border:1px solid rgba(255,255,255,.14);border-radius:4px;font-size:1rem;line-height:1.4375em;color:#fff;white-space:nowrap}
.pr-sel.pr-wide{min-width:170px}
.pr-sel svg{fill:currentColor;flex-shrink:0}
.pr-sel .pr-ic{width:20px;height:20px;margin-right:8px}
.pr-sel .pr-arrow{position:absolute;right:7px;top:calc(50% - 12px);width:24px;height:24px}
.pr-burger{display:none;padding:8px;color:#fff}
.pr-burger svg{display:block;width:35px;height:35px;fill:currentColor}
.pr-main{flex:1;width:100%;padding-bottom:60px;min-height:100vh}
.pr-sec{padding:28px 24px;max-width:1100px;margin:0 auto}
.pr-hero{text-align:center;margin-bottom:8px}
.pr-hero h1{font-size:32px;font-weight:800;line-height:1.25;margin:0 0 8px;letter-spacing:-.3px}
.pr-grad{display:inline-block;color:transparent;background-image:linear-gradient(135deg,#2563eb,#7c3aed,#db2777);background-repeat:no-repeat;background-size:100% 100%;-webkit-background-clip:text;background-clip:text;-webkit-text-fill-color:transparent}
.pr-pills{display:flex;justify-content:center;gap:24px;flex-wrap:wrap;font-size:13px;font-weight:600;color:#475569}
.pr-pills>span{display:inline-flex;align-items:center;gap:5px}
.pr-pills>span>svg{display:inline-block;width:16px;height:16px;fill:#2563eb;flex-shrink:0}
.pr-ai{display:inline-flex;align-items:center;font-size:16px;color:#2563eb;margin-right:6px}
.pr-ai svg{margin-right:2px}
.pr-w{width:min(100%,1016px);margin-left:auto;margin-right:auto}
.pr-intro{margin-top:0;margin-bottom:20px;font-size:14px;line-height:1.7;color:#475569}
.pr-intro p{margin:0}
.pr-chips{margin-top:0;margin-bottom:16px;display:flex;flex-wrap:wrap;justify-content:center;gap:8px}
.pr-chip{padding:6px 14px;border-radius:999px;border:1px solid rgba(0,0,0,.23);background-color:transparent;color:#475569;font-size:13px;font-weight:600;cursor:pointer;line-height:1.4}
.pr-chip.pr-on{background-color:#2563eb;color:#fff;border-color:#2563eb}
.pr-search{margin-top:0;margin-bottom:24px}
.pr-sbox{position:relative;display:flex;align-items:center;height:57px;padding:4px 8px;border:1px solid transparent;border-radius:16px;background:rgba(255,255,255,.9);background-clip:padding-box;font-size:16px;line-height:1.4375em;color:rgba(0,0,0,.4)}
.pr-sbox::before{content:"";position:absolute;inset:-1px;border-radius:17px;padding:1px;background:linear-gradient(135deg,rgba(120,80,220,.3),rgba(60,120,220,.25),rgba(120,80,220,.2));-webkit-mask:linear-gradient(#fff 0 0) content-box,linear-gradient(#fff 0 0);-webkit-mask-composite:xor;mask-composite:exclude;pointer-events:none}
.pr-sbox svg{width:22px;height:22px;fill:currentColor;margin-right:8px;flex-shrink:0}
.pr-sbox span{flex:1;min-width:0;padding:12px 8px;white-space:nowrap;overflow:hidden}
.pr-grid{display:grid;grid-template-columns:repeat(3,minmax(260px,320px));justify-content:center;gap:28px}
.pr-card{display:block;border:1px solid rgba(255,255,255,.1);border-radius:16px;padding:24px;box-shadow:0 18px 36px rgba(0,0,0,.3);cursor:pointer;text-align:center;background:#f8fafc;color:inherit;text-decoration:none}
.pr-card>svg{display:inline-block;width:32px;height:32px;margin-bottom:8px;fill:currentColor;flex-shrink:0}
.pr-card p{color:#475569}
.pr-cta{display:inline-flex;align-items:center;justify-content:center;position:relative;vertical-align:middle;min-width:64px;margin-top:16px;padding:9.6px 20px;border-radius:14px;font-family:"Inter",system-ui,sans-serif;font-weight:600;font-size:.8125rem;line-height:1.75;color:#fff;background:linear-gradient(135deg,#3b82f6,#1e40af)}
.pr-more{margin-top:18px}
.pr-morebtn{display:inline-flex;align-items:center;justify-content:center;width:100%;padding:10px 14px;border-radius:10px;border:1px solid rgba(0,0,0,.23);background-color:rgba(255,255,255,.02);color:#475569;font-family:"Inter",system-ui,sans-serif;font-size:14px;font-weight:600;line-height:1.75;cursor:pointer}
.pr-morebtn svg{width:20px;height:20px;margin-left:8px;margin-right:-4px;fill:currentColor}
.pr-tool{margin:48px auto 0;border-radius:8px;background-color:rgba(255,255,255,.04);border:1px solid rgba(255,255,255,.08);box-shadow:0 8px 30px rgba(0,0,0,.35);overflow:hidden}
.pr-tool-in{padding:24px}
.pr-stack{display:flex;flex-direction:column}
.pr-stack>:not(style)~:not(style){margin-top:24px}
.pr-tool h1{margin:0;font-size:1.5rem;font-weight:700;line-height:1.334;letter-spacing:0;display:flex;align-items:center;width:100%;flex-wrap:wrap;row-gap:8px}
.pr-tool-d{margin:0;font-size:.875rem;line-height:1.43;color:#475569}
.pr-tag{display:inline-flex;align-items:center;height:20px;padding:0 11px;margin-left:auto;border:1px solid;border-radius:16px;font-size:.72rem;font-weight:600;line-height:1;letter-spacing:normal;white-space:nowrap;order:1}
.pr-tag+.pr-tag{margin-left:0}
.pr-tag-ok{color:#2e7d32;border-color:rgba(46,125,50,.7)}
.pr-tag-ai{color:#ed08c3;border-color:#ed08c3}
.pr-adv{display:inline-flex;align-items:center;width:100%;order:2;margin:0;font-size:1rem;font-weight:400;line-height:1.5}
.pr-adv i{width:42px;height:42px;padding:9px;flex-shrink:0}
.pr-adv i::before{content:"";display:block;width:18px;height:18px;margin:3px;border:2px solid #475569;border-radius:2px}
.pr-text{padding-top:28px}
.pr-seo h2{font-size:1.25rem;margin:28px 0 12px}
.pr-seo ul.tools{columns:2 260px;padding-left:18px}
.pr-seo ul.tools li{break-inside:avoid;margin-bottom:6px}
.pr-seo a{color:#1d4ed8}
.pr-foot{width:100%;padding:70px 0;background:linear-gradient(90deg,#020617,#0f172a,#020617);border-top:1px solid rgba(255,255,255,.14);color:#fff;flex-shrink:0;min-height:181px;contain:layout paint}
.pr-foot-in{max-width:1100px;margin:0 auto;padding:0 20px;text-align:center}
.pr-social{display:flex;justify-content:center;align-items:center;gap:14px;margin-bottom:8px}
.pr-social a{color:#fff;text-decoration:none;display:inline-flex;align-items:center}
.pr-social svg{width:24px;height:24px;fill:currentColor}
.pr-flinks{display:flex;gap:20px;flex-wrap:wrap;justify-content:center}
.pr-flinks a,.pr-copy{font-size:13px;color:#6392cb;text-decoration:none}
.pr-copy{margin-top:8px}
.pr-foot .pr-seo{text-align:left;font-size:14px;color:#cbd5e1}
.pr-foot .pr-seo a{color:#93c5fd}
@media (min-width:600px){.pr-tool-in{padding:32px 32px 24px}.pr-tool h1{flex-wrap:nowrap;row-gap:0}.pr-tag,.pr-adv{order:0}.pr-adv{width:auto;margin-left:auto;margin-right:8px}.pr-adv+.pr-tag{margin-left:0}}
@media (max-width:1050px){.pr-w{width:min(100%,668px)}.pr-grid{grid-template-columns:repeat(2,minmax(260px,320px))}}
@media (max-width:900px){.pr-nav>:not(.pr-burger){display:none}.pr-burger{display:inline-flex}}
@media (max-width:700px){.pr-hero h1{font-size:24px}.pr-pills{gap:14px}.pr-w{width:min(100%,320px)}.pr-intro{font-size:13px}.pr-grid{grid-template-columns:minmax(260px,320px)}}
</style>`;

function link(href, text, extra = "") {
  return `<a href="${escapeHtml(href)}"${extra}>${escapeHtml(text)}</a>`;
}

function toolList(lang, cards, withDescription) {
  const items = cards.map((card) => {
    const anchor = link(withLanguagePrefix(card.path, lang), card.name);
    return withDescription
      ? `<li>${anchor}: ${escapeHtml(card.description)}</li>`
      : `<li>${anchor}</li>`;
  });
  return `<ul class="tools">${items.join("")}</ul>`;
}

// ── Site header and footer (App.tsx) ──

function siteHeader(lang, path) {
  const home = withLanguagePrefix("/", lang);
  const navLink = (to, iconName, label, active) =>
    `<a href="${escapeHtml(withLanguagePrefix(to, lang))}" class="pr-btn${active ? " pr-on" : ""}">${icon(iconName)}${escapeHtml(label)}</a>`;
  const arrow = icon("ArrowDropDown", "pr-arrow");
  return [
    `<header class="pr-head">`,
    `<a href="${escapeHtml(home)}" class="pr-brand"><img src="/favicon.svg" alt="Torensa" width="26" height="26"><span>Torensa.com</span></a>`,
    `<nav class="pr-nav">`,
    navLink("/", "Home", t(lang, "nav.home"), path === "/"),
    navLink("/about", "InfoOutlined", t(lang, "nav.about"), path === "/about"),
    navLink("/donate", "Favorite", t(lang, "nav.donate"), path === "/donate"),
    `<span class="pr-sel" aria-hidden="true">${icon("LightMode", "pr-ic")}${escapeHtml(t(lang, "nav.theme_light"))}${arrow}</span>`,
    `<span class="pr-sel" aria-hidden="true">${LANGUAGE_LABELS[lang]}${arrow}</span>`,
    `<span class="pr-sel pr-wide" aria-hidden="true">${escapeHtml(t(lang, "nav.allCategories"))}${arrow}</span>`,
    navLink("/login", "Login", t(lang, "nav.login"), false),
    navLink("/signup", "PersonAdd", t(lang, "nav.signup"), false),
    `<span class="pr-burger" aria-hidden="true">${icon("Menu")}</span>`,
    `</nav></header>`,
  ].join("");
}

// Extra attributes from footer.json and footerBanners.json ("attrs",
// "imgAttrs"); same rules as
// src/utils/footerAttrs.ts. `base` holds the defaults, which "attrs" can
// override ("class" is appended).
function footerAttrs(attrs, base = {}) {
  const out = { ...base };
  for (const [name, value] of Object.entries(attrs ?? {})) {
    const key = name.trim();
    const lower = key.toLowerCase();
    if (!key || lower.startsWith("on") || ["style", "href", "src"].includes(lower)) continue;
    if (!["string", "number", "boolean"].includes(typeof value)) continue;
    if (lower === "class" && out.class) out.class = `${out.class} ${value}`;
    else out[key] = value;
  }
  return Object.entries(out)
    .filter(([, value]) => value !== false)
    .map(([key, value]) => (value === true ? ` ${key}` : ` ${key}="${escapeHtml(String(value))}"`))
    .join("");
}

function siteFooter(lang, path, { listAllTools }) {
  const otherLanguages = languagesWithPage(path)
    .map((alt) =>
      link(
        withLanguagePrefix(path, alt),
        seo.languageNames[alt],
        ` hreflang="${alt}" lang="${alt}"`,
      ),
    )
    .join(" · ");
  const allTools = listAllTools
    ? `<nav aria-label="${escapeHtml(t(lang, "footer.allTools"))}"><h2>${escapeHtml(t(lang, "footer.allTools"))}</h2>${toolList(lang, publicTools(lang), false)}</nav>`
    : "";
  return [
    `<footer${footerAttrs(footer.attrs, { class: "pr-foot" })}><div class="pr-foot-in">`,
    `<div class="pr-social">`,
    footer.social
      .map((item) => `<a href="${escapeHtml(item.href)}"${footerAttrs(item.attrs, { target: "_blank", rel: "noopener noreferrer", "aria-label": item.label })}>${icon(item.icon)}</a>`)
      .join(""),
    `</div>`,
    `<div class="pr-flinks">${footer.links
      .map((item) => {
        const label = item.labelKey ? t(lang, item.labelKey) : item.label;
        const href = item.localized === false ? item.path : withLanguagePrefix(item.path, lang);
        return `<a href="${escapeHtml(href)}"${footerAttrs(item.attrs)}>${escapeHtml(label)}</a>`;
      })
      .join("")}</div>`,
    `<div class="pr-copy">© ${new Date().getFullYear()} Torensa. ${escapeHtml(t(lang, "footer.rights"))}</div>`,
    // Directory badges: home page only (every language), as Raj asked on 29 Dec.
    path === "/"
      ? [
          `<div style="margin-top:12px;display:flex;flex-wrap:wrap;gap:12px;align-items:center;justify-content:center">`,
          footerBanners
            .map((badge) => `<div><a href="${escapeHtml(badge.href)}"${footerAttrs(badge.attrs, { target: "_blank", rel: "noopener" })}><img src="${escapeHtml(badge.src)}"${footerAttrs(badge.imgAttrs, { width: badge.width, alt: badge.alt, loading: "lazy" })} style="height:auto;display:inline-block"></a></div>`)
            .join(""),
          `</div>`,
        ].join("")
      : "",
    `<div class="pr-seo">${allTools}<p>${otherLanguages}</p></div>`,
    `</div></footer>`,
  ].join("");
}

// CloudFront serves index.html (the English home page) for any URL without
// a page of its own, such as /login or a tool that has no page in a
// language. This script runs before the content is drawn and hides it when
// it is not this URL's page, so those visitors don't see the home page
// first; React then draws the right page.
function pathGuard(route) {
  return `<script data-cfasync="false">if((location.pathname.replace(/\\/+$/,"")||"/")!==${JSON.stringify(route)})document.documentElement.classList.add("pr-off")</script>`;
}

function pageFrame(lang, path, main, { listAllTools = true } = {}) {
  return [
    `<div class="pr" data-prerendered>`,
    pathGuard(withLanguagePrefix(path, lang)),
    STYLE,
    `<div class="pr-shell">`,
    siteHeader(lang, path),
    `<div class="container pr-main"><main>${main}</main></div>`,
    siteFooter(lang, path, { listAllTools }),
    `</div></div>`,
  ].join("\n");
}

// ── Home page (pages/Home.tsx) ──

const isActiveCard = (card) => card?.isActive !== false;

// Same order as pinFirst in pages/Home.tsx.
function pinFirst(cards) {
  const pinned = homeLayout.pinnedToolIds;
  const rank = (card) => {
    const index = pinned.indexOf(card.id);
    return index === -1 ? pinned.length : index;
  };
  return [...cards].sort((a, b) => rank(a) - rank(b));
}

// Same as shortDescription in pages/Home.tsx.
function shortDescription(description) {
  const max = 100;
  const firstSentence = description.match(/^.+?[.!?](?=\s|$)/)?.[0] ?? description;
  if (firstSentence.length <= max) return firstSentence;
  const cut = firstSentence.slice(0, max);
  return `${cut.slice(0, cut.lastIndexOf(" ")).replace(/[\s,;:–—-]+$/, "")}…`;
}

const AI_PILLAR_ICON = `<svg width="18" height="18" viewBox="0 0 20 20" fill="none" aria-hidden="true"><circle cx="10" cy="10" r="8" stroke="currentColor" stroke-width="2" fill="none"/><path d="M10 4v4m0 4v4m4-4h-4m-4 0h4" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>`;

function homeMain(lang) {
  const allCards = pinFirst(content[lang].cards.filter(isActiveCard));
  const visible = allCards.slice(0, homeLayout.initialVisibleCards);
  const usedCategories = new Set(allCards.map((card) => (card.categoryId || "").trim()));
  const chipLabels = [
    t(lang, "nav.allCategories"),
    ...categories
      .filter((category) => usedCategories.has(category.id))
      .map((category) => category.label),
  ];
  const chips = chipLabels
    .map(
      (label, i) =>
        `<button type="button" class="pr-chip${i === 0 ? " pr-on" : ""}" aria-pressed="${i === 0}">${escapeHtml(label)}</button>`,
    )
    .join("");
  const intro = (content[lang].t.pages?.home?.seoText ?? [])
    .map((text, i) => `<span>${i > 0 ? "<br><br>" : ""}${escapeHtml(text)}</span>`)
    .join("");
  const cards = visible
    .map((card) => {
      const iconName = toolIconNames[card.id];
      return [
        `<a href="${escapeHtml(withLanguagePrefix(card.path, lang))}" class="card-hover pr-card">`,
        iconName ? icon(iconName) : "",
        `<h3>${escapeHtml(card.name)}</h3>`,
        `<p>${escapeHtml(shortDescription(card.description))}</p>`,
        `<span class="pr-cta" aria-hidden="true">${escapeHtml(card.ctaLabel)}</span>`,
        `</a>`,
      ].join("");
    })
    .join("");
  const loadMore =
    allCards.length > visible.length
      ? `<div class="pr-w pr-more"><button type="button" class="pr-morebtn">${escapeHtml(t(lang, "home.loadMore"))}${icon("KeyboardArrowDownRounded")}</button></div>`
      : "";

  // Every public tool with its description, by category, for crawlers.
  const tools = publicTools(lang);
  const sections = [...categories]
    .filter((category) => category.enabled !== false)
    .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0))
    .map((category) => {
      const inCategory = tools.filter((card) => card.categoryId === category.id);
      if (inCategory.length === 0) return "";
      return `<section><h2>${escapeHtml(category.label)}</h2>${toolList(lang, inCategory, true)}</section>`;
    })
    .join("");
  const uncategorised = tools.filter(
    (card) => !categories.some((category) => category.id === card.categoryId),
  );
  const rest = uncategorised.length ? toolList(lang, uncategorised, true) : "";

  return [
    `<section class="pr-sec">`,
    `<header class="pr-hero">`,
    `<h1>${escapeHtml(t(lang, "home.heroTitle"))} <span class="pr-grad">${escapeHtml(t(lang, "home.heroHighlight"))}</span></h1>`,
    `<div class="pr-pills">`,
    `<span>${icon("ShieldOutlined")}${escapeHtml(t(lang, "home.heroPillars.privacy"))}</span>`,
    `<span>${icon("WifiOffOutlined")}${escapeHtml(t(lang, "home.heroPillars.offline"))}</span>`,
    `<span>${icon("CodeOutlined")}${escapeHtml(t(lang, "home.heroPillars.openSource"))}</span>`,
    `<span><span class="pr-ai">${AI_PILLAR_ICON}</span>${escapeHtml(t(lang, "home.heroPillars.ai"))}</span>`,
    `</div></header>`,
    `<div>`,
    `<div class="pr-w pr-intro"><p>${intro}</p></div>`,
    `<div class="pr-w pr-chips" role="group" aria-label="Categories">${chips}</div>`,
    `<div class="pr-w pr-search"><div class="pr-sbox">${icon("SearchRounded")}<span>${escapeHtml(t(lang, "home.searchPlaceholder"))}</span></div></div>`,
    `<div class="pr-grid">${cards}</div>`,
    loadMore,
    `</div>`,
    `<div class="pr-seo">${sections}${rest}</div>`,
    `</section>`,
  ].join("\n");
}

// ── Tool page (components/PageContainer.tsx) ──

function toolMain(lang, card) {
  const home = withLanguagePrefix("/", lang);
  const seoParts = [
    `<nav class="crumbs" aria-label="Breadcrumb">${link(home, t(lang, "nav.home"))} › <span>${escapeHtml(card.name)}</span></nav>`,
    `<p>${escapeHtml(card.description)}</p>`,
  ];
  if (Array.isArray(card.howTo) && card.howTo.length) {
    seoParts.push(
      `<h2>${escapeHtml(t(lang, "tool.howToUse"))}</h2><ol>${card.howTo.map((step) => `<li>${escapeHtml(step)}</li>`).join("")}</ol>`,
    );
  }
  for (const key of ["useCases", "tips", "limits"]) {
    if (Array.isArray(card[key]) && card[key].length) {
      seoParts.push(
        `<h2>${escapeHtml(t(lang, `tool.${key}`))}</h2><ul>${card[key].map((item) => `<li>${escapeHtml(item)}</li>`).join("")}</ul>`,
      );
    }
  }
  if (typeof card.privacy === "string" && card.privacy.trim()) {
    seoParts.push(`<h2>${escapeHtml(t(lang, "tool.privacy"))}</h2><p>${escapeHtml(card.privacy)}</p>`);
  }
  if (Array.isArray(card.faqs) && card.faqs.length) {
    seoParts.push(
      `<h2>${escapeHtml(t(lang, "tool.faqs"))}</h2>${card.faqs.map((faq) => `<h3>${escapeHtml(faq.q)}</h3><p>${escapeHtml(faq.a)}</p>`).join("")}`,
    );
  }
  if (lang === "en" && card.id === SCAM_TRENDS_ID) seoParts.push(scamTrendsLinks("global"));
  const toolGuides = lang === "en" ? guides.filter((guide) => guide.toolIds.includes(card.id)) : [];
  if (toolGuides.length) {
    seoParts.push(
      `<h2>Read the guide</h2><ul>${toolGuides.map((guide) => `<li>${link(`/guides/${guide.slug}`, guide.h1)}</li>`).join("")}</ul>`,
    );
  }
  const related = relatedTools(lang, card);
  if (related.length) {
    seoParts.push(
      `<nav aria-label="${escapeHtml(t(lang, "tool.relatedTools"))}"><h2>${escapeHtml(t(lang, "tool.relatedTools"))}</h2>${toolList(lang, related, true)}</nav>`,
    );
  }
  const seoBlock = `<div class="pr-seo">${seoParts.join("\n")}</div>`;

  const width = pageContainerWidth(card.component);
  if (width === null) {
    // The page has its own layout: show only the header until React loads.
    return `<div class="pr-text"><h1 class="pr-seo">${escapeHtml(card.name)}</h1>${seoBlock}</div>`;
  }
  const tags = [
    card.advancedOptionsEnabled
      ? `<span class="pr-adv" aria-hidden="true"><i></i>${escapeHtml(t(lang, "tool.showAdvanced"))}</span>`
      : "",
    card.offlineEnabled ? `<span class="pr-tag pr-tag-ok">${escapeHtml(t(lang, "tool.offlineReady"))}</span>` : "",
    card.aiPowered ? `<span class="pr-tag pr-tag-ai">${escapeHtml(t(lang, "tool.aiPowered"))}</span>` : "",
  ].join("");
  return [
    `<div class="pr-tool" style="max-width:${width}px"><div class="pr-tool-in"><div class="pr-stack">`,
    `<h1>${escapeHtml(card.name)}${tags}</h1>`,
    `<p class="pr-tool-d">${escapeHtml(card.detailedDescription ?? "")}</p>`,
    seoBlock,
    `</div></div></div>`,
  ].join("\n");
}

function paragraphs(values) {
  return values
    .flatMap((value) => (Array.isArray(value) ? value : [value]))
    .filter((value) => typeof value === "string" && value.trim())
    .map((value) => `<p>${escapeHtml(value)}</p>`)
    .join("");
}

// About, privacy and terms have their own layouts; their text is for
// crawlers, and visitors see the header until React draws the page.
function staticMain(lang, path) {
  const tr = content[lang].t;
  if (path === "/about") {
    const sections = ["story", "what", "privacy", "funding"]
      .filter((key) => tr.about?.[key])
      .map((key) => `<h2>${escapeHtml(t(lang, `about.${key}Title`))}</h2>${paragraphs([tr.about[key]])}`)
      .join("");
    return `<div class="pr-seo pr-text"><h1>${escapeHtml(t(lang, "about.title"))}</h1>${paragraphs([tr.about?.subtitle, `${t(lang, "about.missionLabel")} ${t(lang, "about.mission")}`])}${sections}</div>`;
  }
  const key = path === "/privacy" ? "privacy" : "terms";
  return `<div class="pr-seo pr-text"><h1>${escapeHtml(t(lang, `${key}.title`))}</h1><p>${escapeHtml(t(lang, `${key}.lastUpdated`))}</p>${paragraphs(Object.values(tr.pages?.[key] ?? {}))}</div>`;
}

// ── Scam Trend Tracker: New Zealand and weekly pages (pages/ScamTrends.tsx) ──
//
// Every finished week of each edition gets a page with a fixed URL, so it can
// be cited. The deploy workflow fetches the weeks from the backend into
// scam-weeks.json; without that file only the New Zealand page is written.

const SCAM_TRENDS_ID = "scam-trends";
const scamText = (await readJson(join(metadataDir, "scamTrends.json"))).editions;
const scamCard = content.en.cards.find((card) => card.id === SCAM_TRENDS_ID && isActive(card));
const scamWeeksFile = process.env.SCAM_WEEKS_FILE || join(projectRoot, "scam-weeks.json");
const scamWeeks = existsSync(scamWeeksFile)
  ? JSON.parse(readFileSync(scamWeeksFile, "utf-8"))
  : null;
if (scamCard && !scamWeeks) {
  console.warn(`No ${scamWeeksFile}: skipping the Scam Trend Tracker's weekly pages.`);
}

function weeksOf(edition) {
  return Array.isArray(scamWeeks?.[edition]) ? scamWeeks[edition] : [];
}

// Same as addDays, formatDay, fill and joinNames in pages/ScamTrends.tsx.
function addDays(isoDay, days) {
  const [year, month, day] = isoDay.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10);
}

function formatDay(isoDay, withYear = true) {
  const [year, month, day] = isoDay.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day)).toLocaleDateString("en-NZ", {
    day: "numeric",
    month: "long",
    ...(withYear ? { year: "numeric" } : {}),
    timeZone: "UTC",
  });
}

const fill = (template, values) =>
  template.replace(/\{(\w+)\}/g, (_, key) => values[key] ?? "");

function joinNames(names) {
  if (names.length <= 1) return names.join("");
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

const weekPath = (edition, week) => `${scamText[edition].path}/week/${week}`;

function formatPublished(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString("en-NZ", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
}

/** Links to the other edition and to every finished week, for crawlers. */
function scamTrendsLinks(edition, currentWeek = null) {
  const other = edition === "nz" ? "global" : "nz";
  const weeks = weeksOf(edition).filter((week) => week.week !== currentWeek);
  const items = weeks.map((week) => {
    const names = joinNames(week.trends.slice(0, 3).map((trend) => trend.pattern_name));
    return `<li>${link(weekPath(edition, week.week), `Week of ${formatDay(week.week)}`)}${names ? `: ${escapeHtml(names)}` : ""}</li>`;
  });
  return [
    `<p>${link(scamText[other].path, other === "nz" ? "Scams in New Zealand this week" : "Scams worldwide this week")}</p>`,
    items.length ? `<nav aria-label="Past weeks"><h2>Past weeks</h2><ul>${items.join("")}</ul></nav>` : "",
  ].join("");
}

function trendsHtml(trends) {
  const items = trends.map((trend) => {
    const sources = trend.sources
      .map((source) => {
        const date = source.published ? ` (${escapeHtml(formatPublished(source.published))})` : "";
        return `<li><a href="${escapeHtml(source.url)}" rel="noopener">${escapeHtml(source.title || source.url)}</a>${date}</li>`;
      })
      .join("");
    return [
      `<li><h2>${escapeHtml(trend.pattern_name)}</h2>`,
      trend.lure ? `<p>How they hook you: ${escapeHtml(trend.lure)}</p>` : "",
      trend.payload ? `<p>What they want: ${escapeHtml(trend.payload)}</p>` : "",
      trend.victim_profile ? `<p>Typical victim: ${escapeHtml(trend.victim_profile)}</p>` : "",
      sources ? `<h3>Sources</h3><ul>${sources}</ul>` : "",
      `</li>`,
    ].join("");
  });
  return `<ol>${items.join("")}</ol>`;
}

// Same title card as components/PageContainer.tsx with a title and
// description passed in.
function scamMain(heading, intro, seoHtml) {
  const width = pageContainerWidth(scamCard.component) ?? 1100;
  const tags = scamCard.aiPowered ? `<span class="pr-tag pr-tag-ai">AI-powered</span>` : "";
  return [
    `<div class="pr-tool" style="max-width:${width}px"><div class="pr-tool-in"><div class="pr-stack">`,
    `<h1>${escapeHtml(heading)}${tags}</h1>`,
    `<p class="pr-tool-d">${escapeHtml(intro)}</p>`,
    `<div class="pr-seo">${seoHtml}</div>`,
    `</div></div></div>`,
  ].join("\n");
}

function scamCrumbs(lang, trail) {
  const home = link(withLanguagePrefix("/", lang), t(lang, "nav.home"));
  const parts = trail.map(([path, name], i) =>
    i === trail.length - 1 ? `<span>${escapeHtml(name)}</span>` : link(path, name),
  );
  return `<nav class="crumbs" aria-label="Breadcrumb">${[home, ...parts].join(" › ")}</nav>`;
}

function scamBreadcrumbSchema(trail) {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: t("en", "nav.home"), item: urlFor("/", "en") },
      ...trail.map(([path, name], i) => ({
        "@type": "ListItem",
        position: i + 2,
        name,
        item: urlFor(path, "en"),
      })),
    ],
  };
}

function scamTrendsPages() {
  if (!scamCard) return [];
  const lang = "en";
  const preload = [toolPageSource(scamCard)];
  const pages = [];

  const nz = scamText.nz;
  const nzTrail = [[scamCard.path, scamCard.name], [nz.path, nz.label]];
  pages.push({
    lang,
    path: nz.path,
    head: {
      lang,
      path: nz.path,
      title: formatToolTitle(nz.liveTitle),
      description: nz.liveDescription,
      jsonLd: [scamBreadcrumbSchema(nzTrail)],
    },
    main: scamMain(
      nz.liveHeading,
      nz.liveIntro,
      [scamCrumbs(lang, nzTrail), `<p>${escapeHtml(nz.liveDescription)}</p>`, scamTrendsLinks("nz")].join("\n"),
    ),
    listAllTools: true,
    preload,
  });

  for (const edition of ["global", "nz"]) {
    const text = scamText[edition];
    const weeks = weeksOf(edition);
    weeks.forEach((week, index) => {
      const date = formatDay(week.week);
      const path = weekPath(edition, week.week);
      const names = joinNames(week.trends.slice(0, 3).map((trend) => trend.pattern_name));
      const heading = fill(text.weekHeading, { date });
      const trail = [
        [scamCard.path, scamCard.name],
        ...(edition === "nz" ? [[nz.path, nz.label]] : []),
        [path, `Week of ${date}`],
      ];
      const before = weeks[index + 1];
      const after = weeks[index - 1];
      const nav = [
        before ? link(weekPath(edition, before.week), `Week before: ${formatDay(before.week)}`) : "",
        after ? link(weekPath(edition, after.week), `Week after: ${formatDay(after.week)}`) : "",
      ].filter(Boolean);
      pages.push({
        lang,
        path,
        head: {
          lang,
          path,
          title: formatToolTitle(fill(text.weekTitle, { date })),
          description: fill(text.weekDescription, { date, names: names || "the week's top scam patterns" }),
          jsonLd: [scamBreadcrumbSchema(trail)],
        },
        main: scamMain(
          heading,
          fill(text.weekIntro, { start: formatDay(week.week, false), end: formatDay(addDays(week.week, 6)) }),
          [
            scamCrumbs(lang, trail),
            trendsHtml(week.trends),
            nav.length ? `<p>${nav.join(" · ")}</p>` : "",
            scamTrendsLinks(edition, week.week),
          ].join("\n"),
        ),
        listAllTools: true,
        preload,
      });
    });
  }
  return pages;
}

// ── Retired tools (cards with "isActive": false) ──
//
// A retired tool has no route in the app, so its old URL shows the app's 404
// page (pages/NotFound.tsx). Writing that page here, with noindex in the HTML
// itself, tells every crawler the page is gone without running JavaScript;
// otherwise CloudFront answers the URL with the home page.

function notFoundMain(lang) {
  const home = withLanguagePrefix("/", lang);
  return [
    `<div style="min-height:70vh;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;padding:24px">`,
    `<h1 style="font-size:56px;margin-bottom:8px">404</h1>`,
    `<h2 style="margin-bottom:12px">${escapeHtml(t(lang, "notFound.title"))}</h2>`,
    `<p style="opacity:0.7;max-width:420px;margin-bottom:24px">${escapeHtml(t(lang, "notFound.body"))}</p>`,
    `<a href="${escapeHtml(home)}" style="padding:10px 18px;border-radius:6px;background:#1976d2;color:#fff;text-decoration:none;font-weight:500">${escapeHtml(t(lang, "notFound.backHome"))}</a>`,
    `</div>`,
  ].join("\n");
}

function retiredToolPages() {
  const pages = [];
  for (const lang of LANGUAGES) {
    for (const card of content[lang].cards) {
      if (isActive(card) || card.authRequired) continue;
      if (typeof card.path !== "string" || !card.path.startsWith("/")) continue;
      pages.push({
        lang,
        path: card.path,
        head: {
          lang,
          path: card.path,
          title: seo.notFound.title,
          description: seo.notFound.description,
          jsonLd: [],
          noindex: true,
        },
        main: notFoundMain(lang),
        listAllTools: true,
      });
    }
  }
  return pages;
}

// ── App-only routes linked from every page (header and footer) ──
//
// /login, /signup, /donate and the tools that need an account are drawn by
// React. Without a file here CloudFront answers them with 404.html and a 404
// status, so crawlers saw a broken link in the header of every page. These
// small pages return 200; the guard hides them as soon as React runs. All but
// the English donate page are noindex, so they stay out of search results.

function simpleMain(title, body) {
  return `<div class="pr-seo pr-text"><h1>${escapeHtml(title)}</h1>${paragraphs([body])}</div>`;
}

function appRoutePages() {
  const pages = [];
  const donate = {
    title: "Make a one-time donation",
    body: "Torensa is built and maintained by a small team. Every donation helps cover hosting, AI inference costs, and keeps the tools free for everyone.",
  };
  for (const lang of LANGUAGES) {
    for (const path of ["/login", "/signup", "/donate"]) {
      const meta = seo.routes[path]?.[lang] ?? seo.routes[path]?.en;
      const main =
        path === "/donate"
          ? simpleMain(donate.title, donate.body)
          : simpleMain(meta.title.split(" | ")[0], meta.description);
      pages.push({
        lang,
        path,
        head: { lang, path, title: meta.title, description: meta.description, jsonLd: [], noindex: !(path === "/donate" && lang === "en") },
        main,
        listAllTools: false,
      });
    }
    for (const card of content[lang].cards) {
      if (!isActive(card) || !card.authRequired) continue;
      if (typeof card.path !== "string" || !card.path.startsWith("/")) continue;
      pages.push({
        lang,
        path: card.path,
        head: { lang, path: card.path, title: `${card.title} | Torensa`, description: card.description, jsonLd: [], noindex: true },
        main: simpleMain(card.title, card.description),
        listAllTools: false,
      });
    }
  }
  return pages;
}

// ── Guides (pages/Guides.tsx and pages/GuidePage.tsx), English only ──
//
// The same guides.json drives the React pages; keep the block types and the
// inline markup ([text](href) and **bold**) in step with utils/guides.ts.

function guideInline(value) {
  const pattern = /\[([^\]]+)\]\(([^)\s]+)\)|\*\*([^*]+)\*\*/g;
  let out = "";
  let last = 0;
  let match;
  while ((match = pattern.exec(value)) !== null) {
    out += escapeHtml(value.slice(last, match.index));
    if (match[1] !== undefined) {
      const external = !match[2].startsWith("/");
      out += `<a href="${escapeHtml(match[2])}"${external ? ' target="_blank" rel="noopener noreferrer"' : ""}>${escapeHtml(match[1])}</a>`;
    } else {
      out += `<strong>${escapeHtml(match[3])}</strong>`;
    }
    last = pattern.lastIndex;
  }
  return out + escapeHtml(value.slice(last));
}

const englishCardById = new Map(content.en.cards.map((card) => [card.id, card]));

function guideBlock(block) {
  switch (block.type) {
    case "h2":
    case "h3":
      return `<${block.type}>${escapeHtml(block.text)}</${block.type}>`;
    case "p":
      return `<p>${guideInline(block.text)}</p>`;
    case "ul":
    case "ol":
      return `<${block.type}>${block.items.map((item) => `<li>${guideInline(item)}</li>`).join("")}</${block.type}>`;
    case "table":
      return `<table><thead><tr>${block.head.map((cell) => `<th>${escapeHtml(cell)}</th>`).join("")}</tr></thead><tbody>${block.rows
        .map((row) => `<tr>${row.map((cell) => `<td>${guideInline(cell)}</td>`).join("")}</tr>`)
        .join("")}</tbody></table>`;
    case "tool": {
      const card = englishCardById.get(block.toolId);
      return card ? `<p><strong>${escapeHtml(block.text)}</strong> ${link(card.path, `Open ${card.name}`)}</p>` : "";
    }
    default:
      return "";
  }
}

function formatGuideDate(iso) {
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-NZ", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
}

function guideMain(guide) {
  const tools = guide.toolIds.map((id) => englishCardById.get(id)).filter(Boolean);
  const others = guides.filter((g) => g.slug !== guide.slug);
  return [
    `<div class="pr-seo pr-text"><article>`,
    `<nav class="crumbs" aria-label="Breadcrumb">${link("/", "Home")} › ${link("/guides", "Guides")} › <span>${escapeHtml(guide.h1)}</span></nav>`,
    `<h1>${escapeHtml(guide.h1)}</h1>`,
    `<p>Updated ${escapeHtml(formatGuideDate(guide.updated))} · ${guide.readMinutes} min read · By the Torensa team</p>`,
    `<p>${guideInline(guide.intro)}</p>`,
    guide.blocks.map(guideBlock).join("\n"),
    `<h2>Frequently asked questions</h2>${guide.faqs.map((faq) => `<h3>${escapeHtml(faq.q)}</h3><p>${escapeHtml(faq.a)}</p>`).join("")}`,
    `<h2>Tools mentioned in this guide</h2><ul>${tools.map((card) => `<li>${link(card.path, card.name)}: ${escapeHtml(card.description)}</li>`).join("")}</ul>`,
    `<h2>Sources</h2><ul>${guide.sources.map((source) => `<li><a href="${escapeHtml(source.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(source.label)}</a></li>`).join("")}</ul>`,
    others.length ? `<h2>More guides</h2><ul>${others.map((g) => `<li>${link(`/guides/${g.slug}`, g.h1)}</li>`).join("")}</ul>` : "",
    `</article></div>`,
  ].join("\n");
}

const GUIDES_TITLE = "Guides: Scams, Travel Photos and Documents";
const GUIDES_DESCRIPTION =
  "Practical, plain-English guides from Torensa: how to check if a website is a scam, passport photo sizes by country, and how to shrink PDFs for email.";

// Featured on: the directory badges (English only). They used to be in the
// footer of every page; the same file feeds src/pages/Featured.tsx.
const FEATURED_TITLE = "Featured On: Where Torensa Is Listed";
const FEATURED_DESCRIPTION =
  "See the launch platforms and software directories where Torensa, the free collection of private browser tools, is listed, reviewed and featured.";
const FEATURED_INTRO =
  "Torensa is a free collection of 60+ browser tools for PDFs, images, video and data. These launch platforms and software directories list it, so you can read what others say, compare it with similar tools, or leave a review.";

function featuredPage() {
  const badges = footerBanners
    .map(
      (badge) =>
        `<div style="text-align:center"><a href="${escapeHtml(badge.href)}"${footerAttrs(badge.attrs, { target: "_blank", rel: "noopener" })}><img src="${escapeHtml(badge.src)}"${footerAttrs(badge.imgAttrs, { width: badge.width, alt: badge.alt, loading: "lazy" })} style="height:auto;display:inline-block"></a><p>${escapeHtml(badge.name)}</p></div>`,
    )
    .join("");
  return {
    lang: "en",
    path: "/featured",
    head: { lang: "en", path: "/featured", title: `${FEATURED_TITLE} | Torensa`, description: FEATURED_DESCRIPTION, jsonLd: [] },
    main: `<div class="pr-seo pr-text"><h1>Featured on</h1><p>${escapeHtml(FEATURED_INTRO)}</p><div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(200px,1fr));gap:20px;align-items:center">${badges}</div></div>`,
    listAllTools: false,
    preload: ["src/pages/Featured.tsx"],
  };
}

function guidePages() {
  const pages = [
    {
      lang: "en",
      path: "/guides",
      head: { lang: "en", path: "/guides", title: `${GUIDES_TITLE} | Torensa`, description: GUIDES_DESCRIPTION, jsonLd: [] },
      main: `<div class="pr-seo pr-text"><h1>Guides</h1><p>Practical guides to the everyday problems our tools solve, written in plain English and checked against official sources.</p>${guides
        .map((g) => `<h2>${link(`/guides/${g.slug}`, g.h1)}</h2><p>${escapeHtml(g.description)} (${g.readMinutes} min read)</p>`)
        .join("")}</div>`,
      listAllTools: true,
      preload: ["src/pages/Guides.tsx"],
    },
  ];
  for (const guide of guides) {
    const path = `/guides/${guide.slug}`;
    const url = `${SITE_URL}${path}`;
    pages.push({
      lang: "en",
      path,
      head: {
        lang: "en",
        path,
        title: `${guide.title} | Torensa`,
        description: guide.description,
        jsonLd: [
          {
            "@context": "https://schema.org",
            "@type": "Article",
            headline: guide.h1,
            description: guide.description,
            datePublished: guide.updated,
            dateModified: guide.updated,
            mainEntityOfPage: url,
            inLanguage: "en",
            author: { "@type": "Organization", name: "Torensa", url: SITE_URL },
            publisher: { "@type": "Organization", name: "Torensa", logo: { "@type": "ImageObject", url: `${SITE_URL}/favicon.svg` } },
          },
          {
            "@context": "https://schema.org",
            "@type": "FAQPage",
            mainEntity: guide.faqs.map((faq) => ({ "@type": "Question", name: faq.q, acceptedAnswer: { "@type": "Answer", text: faq.a } })),
          },
          {
            "@context": "https://schema.org",
            "@type": "BreadcrumbList",
            itemListElement: [
              { "@type": "ListItem", position: 1, name: "Home", item: `${SITE_URL}/` },
              { "@type": "ListItem", position: 2, name: "Guides", item: `${SITE_URL}/guides` },
              { "@type": "ListItem", position: 3, name: guide.h1, item: url },
            ],
          },
        ],
      },
      main: guideMain(guide),
      listAllTools: true,
      preload: ["src/pages/GuidePage.tsx"],
    });
  }
  return pages;
}

// ── Code preloading ─────────────────────────────────────────────────
//
// main.tsx loads the current page's code (and a non-English page's language
// pack) before React's first render. Each page's HTML lists those chunks as
// modulepreload links, so the browser fetches them alongside the app's entry
// chunks instead of after them. dist/.vite/manifest.json (vite build) maps
// each source file to its chunk and the chunks it imports.

const manifestPath = join(distDir, ".vite", "manifest.json");
const manifest = existsSync(manifestPath)
  ? JSON.parse(readFileSync(manifestPath, "utf-8"))
  : null;
if (!manifest) {
  console.warn("No dist/.vite/manifest.json: pages will not preload their code.");
}

const STATIC_PAGE_SOURCES = {
  "/": "src/pages/Home.tsx",
  "/about": "src/pages/Contact.tsx",
  "/privacy": "src/pages/PrivacyPolicy.tsx",
  "/terms": "src/pages/TermsOfService.tsx",
};

const englishCardsById = new Map(content.en.cards.map((card) => [card.id, card]));

// Routes use the English card's component for every language (utils/routes.ts).
function toolPageSource(card) {
  const component = englishCardsById.get(card.id)?.component ?? card.component;
  return component ? `src/pages/${component}.tsx` : null;
}

function languagePackSources(lang) {
  if (lang === "en") return [];
  return [
    `src/metadata/serviceCards.${lang}.json`,
    `src/metadata/translations.${lang}.json`,
  ];
}

function chunkClosure(keys) {
  const files = new Set();
  const visit = (key) => {
    const chunk = manifest?.[key];
    if (!chunk || files.has(chunk.file)) return;
    files.add(chunk.file);
    for (const imported of chunk.imports ?? []) visit(imported);
  };
  keys.forEach(visit);
  return files;
}

// Chunks index.html already loads.
const entryChunks = chunkClosure(["index.html"]);

function preloadTags(sources) {
  const files = [...chunkClosure(sources.filter(Boolean))].filter(
    (file) => !entryChunks.has(file),
  );
  return files
    .map((file) => `    <link rel="modulepreload" crossorigin href="/${file}">`)
    .join("\n");
}

// ── Page assembly ───────────────────────────────────────────────────

function buildPages() {
  const pages = [];
  for (const lang of LANGUAGES) {
    for (const path of seo.publicStaticRoutes) {
      const entry = seo.routes[path];
      const meta = entry[lang] ?? entry.en;
      const canonical = urlFor(path, lang);
      const jsonLd =
        path === "/"
          ? [
              {
                "@context": "https://schema.org",
                "@type": "Organization",
                name: "Torensa",
                url: SITE_URL,
                logo: `${SITE_URL}/favicon.svg`,
                contactPoint: {
                  "@type": "ContactPoint",
                  email: "admin@torensa.com",
                  contactType: "customer support",
                },
                sameAs: [
                  "https://github.com/rajkirant/torensa",
                  "https://www.facebook.com/tryTorensa",
                  "https://www.linkedin.com/company/torensa",
                ],
              },
              {
                "@context": "https://schema.org",
                "@type": "WebSite",
                name: "Torensa",
                url: SITE_URL,
                inLanguage: lang,
                description: meta.description,
              },
            ]
          : [
              breadcrumbSchema(
                lang,
                meta.title.replace(" | Torensa", ""),
                canonical,
              ),
            ];
      pages.push({
        lang,
        path,
        head: { lang, path, title: meta.title, description: meta.description, jsonLd },
        main: path === "/" ? homeMain(lang) : staticMain(lang, path),
        listAllTools: path !== "/",
        preload: [STATIC_PAGE_SOURCES[path], ...languagePackSources(lang)],
      });
    }

    for (const card of publicTools(lang)) {
      const canonical = urlFor(card.path, lang);
      const description = card.description;
      const jsonLd = [
        {
          "@context": "https://schema.org",
          "@type": "WebApplication",
          name: card.name,
          url: canonical,
          description,
          inLanguage: lang,
          applicationCategory: "UtilitiesApplication",
          operatingSystem: "All",
          isAccessibleForFree: true,
          offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
        },
      ];
      if (Array.isArray(card.faqs) && card.faqs.length) {
        jsonLd.push({
          "@context": "https://schema.org",
          "@type": "FAQPage",
          mainEntity: card.faqs.map((faq) => ({
            "@type": "Question",
            name: faq.q,
            acceptedAnswer: { "@type": "Answer", text: faq.a },
          })),
        });
      }
      jsonLd.push(breadcrumbSchema(lang, card.name, canonical));
      pages.push({
        lang,
        path: card.path,
        head: {
          lang,
          path: card.path,
          title: formatToolTitle(card.title),
          description,
          jsonLd,
        },
        main: toolMain(lang, card),
        listAllTools: true,
        preload: [
          toolPageSource(card),
          ...languagePackSources(lang),
        ],
      });
    }
  }
  pages.push(...scamTrendsPages());
  pages.push(...retiredToolPages());
  pages.push(...appRoutePages());
  pages.push(...guidePages());
  pages.push(featuredPage());
  return pages;
}

function render(shell, page) {
  // Replacer functions, so "$" in page text is never read as a pattern.
  const preloads = preloadTags(page.preload ?? []);
  const head = `${buildHead(page.head)}${preloads ? `\n${preloads}` : ""}\n  </head>`;
  const body = `<div id="root">${pageFrame(page.lang, page.path, page.main, page)}</div>`;
  const html = shell
    .replace(/<title>[\s\S]*?<\/title>\s*/i, "")
    .replace(/<meta\s+name="description"[^>]*>\s*/i, "")
    .replace(/<html lang="[^"]*"/, () => `<html lang="${page.lang}"`)
    .replace("</head>", () => head)
    .replace('<div id="root"></div>', () => body);
  if (!html.includes("data-prerendered")) {
    throw new Error(`Could not place content for ${page.lang} ${page.path}`);
  }
  return html;
}

const shellPath = join(distDir, "app-shell.html");
if (!existsSync(shellPath)) {
  await copyFile(join(distDir, "index.html"), shellPath);
}
const shell = await readFile(shellPath, "utf-8");
for (const marker of ['<div id="root"></div>', "</head>", '<html lang="']) {
  if (shell.split(marker).length !== 2) {
    throw new Error(`dist/app-shell.html must contain "${marker}" exactly once`);
  }
}

await rm(outDir, { recursive: true, force: true });
const pages = buildPages();
const counts = {};
for (const page of pages) {
  const html = render(shell, page);
  const route = withLanguagePrefix(page.path, page.lang);
  const filePath =
    route === "/"
      ? join(distDir, "index.html")
      : join(outDir, `${route.replace(/^\//, "")}.html`);
  await mkdir(dirname(filePath), { recursive: true });
  await writeFile(filePath, html, "utf-8");
  counts[page.lang] = (counts[page.lang] ?? 0) + 1;
}

// Old URLs that moved. S3 has no server-side redirects, so these small pages
// redirect with an instant meta refresh, which Google treats like a permanent
// redirect, plus a canonical to the new URL. Without them the old URLs get a
// 404 (Search Console showed Cover Letter Tailor as "Page with redirect"
// while React still handled it).
const MOVED = { "/cover-letter-tailor": "/cover-letter-builder" };
for (const [from, to] of Object.entries(MOVED)) {
  for (const lang of LANGUAGES) {
    const fromRoute = withLanguagePrefix(from, lang);
    const toUrl = `${SITE_URL}${withLanguagePrefix(to, lang)}`;
    const html = `<!DOCTYPE html>
<html lang="${lang}"><head><meta charset="utf-8">
<title>Moved</title>
<link rel="canonical" href="${toUrl}">
<meta http-equiv="refresh" content="0; url=${toUrl}">
</head><body><p>This page has moved to <a href="${toUrl}">${toUrl}</a>.</p>
<script>location.replace(${JSON.stringify(toUrl)})</script></body></html>
`;
    const filePath = join(outDir, `${fromRoute.replace(/^\//, "")}.html`);
    await mkdir(dirname(filePath), { recursive: true });
    await writeFile(filePath, html, "utf-8");
  }
}

// dist/404.html: CloudFront answers every URL that has no file in S3 with
// this page and a real 404 status. The static content is the app's 404 page
// (with noindex), for crawlers that don't run JavaScript. The guard below
// hides it as soon as JavaScript runs, because routes without a prerendered
// file (such as /login or /chatbot/:id) are still drawn by React.
{
  const notFoundPage = {
    lang: "en",
    path: "/404",
    head: {
      lang: "en",
      path: "/404",
      title: seo.notFound.title,
      description: seo.notFound.description,
      jsonLd: [],
      noindex: true,
    },
    main: notFoundMain("en"),
    listAllTools: false,
  };
  const html = render(shell, notFoundPage)
    .replace(/\s*<link data-rh="true" rel="canonical"[^>]*>/, "")
    .replace(
      pathGuard("/404"),
      () => `<script data-cfasync="false">document.documentElement.classList.add("pr-off")</script>`,
    );
  if (html.includes('rel="canonical"') || !html.includes("noindex,nofollow")) {
    throw new Error("dist/404.html must have noindex and no canonical link");
  }
  await writeFile(join(distDir, "404.html"), html, "utf-8");
}

console.log(
  `Prerendered ${pages.length} pages (${Object.entries(counts)
    .map(([lang, n]) => `${lang}: ${n}`)
    .join(", ")}).`,
);
