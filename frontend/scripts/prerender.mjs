// Writes a static HTML page for every public route in every language, built
// from the app shell (dist/index.html) and the metadata JSON. Search engines,
// AI crawlers and link previews that do not run JavaScript then get the real
// title, description, canonical, hreflang and Open Graph tags, structured
// data, and the page's text and links. When JavaScript runs, index.html hides
// this content and the React app replaces it.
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

import { existsSync } from "node:fs";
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

function buildHead({ lang, path, title, description, jsonLd }) {
  const canonical = urlFor(path, lang);
  const alternates = languagesWithPage(path);
  const tags = [
    `<title data-rh="true">${escapeHtml(title)}</title>`,
    `<meta data-rh="true" name="description" content="${escapeHtml(description)}">`,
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

const STYLE = `<style>
.pr{max-width:960px;margin:0 auto;padding:24px 20px;font:16px/1.6 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:#1f2937}
.pr a{color:#1d4ed8}.pr header,.pr footer{display:flex;flex-wrap:wrap;gap:12px 20px;align-items:center}
.pr header{justify-content:space-between;border-bottom:1px solid #e5e7eb;padding-bottom:12px}
.pr .brand{font-weight:800;font-size:20px;color:#111827;text-decoration:none}
.pr footer{display:block;border-top:1px solid #e5e7eb;margin-top:40px;padding-top:16px;font-size:14px}
.pr ul.tools{columns:2 260px;padding-left:18px}.pr ul.tools li{break-inside:avoid;margin-bottom:6px}
.pr .lead{font-size:18px}.pr .crumbs{font-size:14px;margin-top:16px}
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

function pageFrame(lang, path, main, { listAllTools = true } = {}) {
  const home = withLanguagePrefix("/", lang);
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
    `<div class="pr" data-prerendered>`,
    STYLE,
    `<header>${link(home, "Torensa", ' class="brand"')}<nav>${link(home, t(lang, "nav.home"))} · ${link(withLanguagePrefix("/about", lang), t(lang, "nav.about"))}</nav></header>`,
    `<main>${main}</main>`,
    `<footer>${allTools}`,
    `<p>${otherLanguages}</p>`,
    `<p>${link(withLanguagePrefix("/about", lang), t(lang, "footer.about"))} · ${link(withLanguagePrefix("/privacy", lang), t(lang, "footer.privacy"))} · ${link(withLanguagePrefix("/terms", lang), t(lang, "footer.terms"))} · ${link(REPO_URL, "GitHub")}</p>`,
    `<p><a href="https://twelve.tools" rel="noopener"><img src="https://twelve.tools/badge0-white.svg" alt="Featured on Twelve Tools" width="148" height="40" loading="lazy"></a></p>`,
    `<p>© ${new Date().getFullYear()} Torensa. ${escapeHtml(t(lang, "footer.rights"))}</p>`,
    `</footer></div>`,
  ].join("\n");
}

function homeMain(lang) {
  const tools = publicTools(lang);
  const intro = (content[lang].t.pages?.home?.seoText ?? [])
    .map((text) => `<p class="lead">${escapeHtml(text)}</p>`)
    .join("");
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
  return `<h1>${escapeHtml(`${t(lang, "home.heroTitle")} ${t(lang, "home.heroHighlight")}`)}</h1>${intro}${sections}${rest}`;
}

function toolMain(lang, card) {
  const home = withLanguagePrefix("/", lang);
  const parts = [
    `<nav class="crumbs" aria-label="Breadcrumb">${link(home, t(lang, "nav.home"))} › <span>${escapeHtml(card.name)}</span></nav>`,
    `<h1>${escapeHtml(card.name)}</h1>`,
    `<p class="lead">${escapeHtml(card.description)}</p>`,
  ];
  if (card.detailedDescription) {
    parts.push(`<p>${escapeHtml(card.detailedDescription)}</p>`);
  }
  if (Array.isArray(card.howTo) && card.howTo.length) {
    parts.push(
      `<h2>${escapeHtml(t(lang, "tool.howToUse"))}</h2><ol>${card.howTo.map((step) => `<li>${escapeHtml(step)}</li>`).join("")}</ol>`,
    );
  }
  if (Array.isArray(card.faqs) && card.faqs.length) {
    parts.push(
      `<h2>${escapeHtml(t(lang, "tool.faqs"))}</h2>${card.faqs.map((faq) => `<h3>${escapeHtml(faq.q)}</h3><p>${escapeHtml(faq.a)}</p>`).join("")}`,
    );
  }
  const related = relatedTools(lang, card);
  if (related.length) {
    parts.push(
      `<nav aria-label="${escapeHtml(t(lang, "tool.relatedTools"))}"><h2>${escapeHtml(t(lang, "tool.relatedTools"))}</h2>${toolList(lang, related, true)}</nav>`,
    );
  }
  return parts.join("\n");
}

function paragraphs(values) {
  return values
    .flatMap((value) => (Array.isArray(value) ? value : [value]))
    .filter((value) => typeof value === "string" && value.trim())
    .map((value) => `<p>${escapeHtml(value)}</p>`)
    .join("");
}

function staticMain(lang, path) {
  const tr = content[lang].t;
  if (path === "/about") {
    return `<h1>${escapeHtml(t(lang, "about.title"))}</h1>${paragraphs([tr.about?.subtitle, `${t(lang, "about.missionLabel")} ${t(lang, "about.mission")}`])}`;
  }
  const key = path === "/privacy" ? "privacy" : "terms";
  return `<h1>${escapeHtml(t(lang, `${key}.title`))}</h1><p>${escapeHtml(t(lang, `${key}.lastUpdated`))}</p>${paragraphs(Object.values(tr.pages?.[key] ?? {}))}`;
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
      });
    }
  }
  return pages;
}

function render(shell, page) {
  // Replacer functions, so "$" in page text is never read as a pattern.
  const head = `${buildHead(page.head)}\n  </head>`;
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

console.log(
  `Prerendered ${pages.length} pages (${Object.entries(counts)
    .map(([lang, n]) => `${lang}: ${n}`)
    .join(", ")}).`,
);
