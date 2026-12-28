import { readFile, stat, writeFile } from "node:fs/promises";
import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { promisify } from "node:util";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, "..");
const metadataPath = path.join(
  projectRoot,
  "src",
  "metadata",
  "serviceCards.json",
);
const publicDir = path.join(projectRoot, "public");
const pagesDir = path.join(projectRoot, "src", "pages");
const execFileAsync = promisify(execFile);

let shallowRepoCache = null;
let warnedShallowRepo = false;

const siteUrl = (process.env.SITE_URL || "https://torensa.com").replace(
  /\/+$/,
  "",
);

// ── Language configuration ──────────────────────────────────────────
// To add a new language, append an entry here and create the
// corresponding serviceCards.<code>.json + ui.<code>.json metadata.
const LANGUAGES = [
  { code: "en", isDefault: true },
  { code: "de", isDefault: false },
  { code: "nl", isDefault: false },
  { code: "es", isDefault: false },
  { code: "ru", isDefault: false },
];
const DEFAULT_LANG = LANGUAGES.find((l) => l.isDefault) ?? LANGUAGES[0];

const staticRouteComponents = {
  "/": "Home",
  "/about": "Contact",
  "/privacy": "PrivacyPolicy",
  "/terms": "TermsOfService",
};

// ── XML helpers ─────────────────────────────────────────────────────

function xmlEscape(value) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function normalizePath(routePath) {
  if (!routePath || typeof routePath !== "string") return null;
  const trimmed = routePath.trim();
  if (!trimmed) return null;
  return trimmed.startsWith("/") ? trimmed : `/${trimmed}`;
}

function routeUrl(route, lang) {
  const prefix = lang.isDefault ? "" : `/${lang.code}`;
  const fullPath = route === "/" ? prefix || "/" : `${prefix}${route}`;
  return new URL(fullPath, `${siteUrl}/`).toString();
}

// ── Sitemap XML builders ────────────────────────────────────────────

// PR #28 (6 Dec 2026) changed what every URL serves from an empty app shell
// to prerendered HTML with the page's own text, so no page has been
// unchanged for crawlers since before then.
const PRERENDERED_HTML_SINCE = "2026-12-06";

function laterDate(...dates) {
  return dates.filter(Boolean).sort().at(-1);
}

function buildLanguageSitemapXml(routes, lang, lastmodMap, routesByLang, cardDates) {
  const lines = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"',
    '        xmlns:xhtml="http://www.w3.org/1999/xhtml">',
  ];

  for (const route of routes) {
    const loc = routeUrl(route, lang);
    // A tool page is drawn from its component and from its own entry in
    // serviceCards.<lang>.json, so it changed when either of them did.
    const lastmod = laterDate(
      lastmodMap.get(route),
      cardDates?.get(route),
      PRERENDERED_HTML_SINCE,
    );

    lines.push("  <url>");
    lines.push(`    <loc>${xmlEscape(loc)}</loc>`);
    if (lastmod) lines.push(`    <lastmod>${lastmod}</lastmod>`);

    // hreflang alternates pointing to every language that has this page
    const altLangs = LANGUAGES.filter((altLang) =>
      routesByLang.get(altLang.code).has(route),
    );
    for (const altLang of altLangs) {
      const href = routeUrl(route, altLang);
      lines.push(
        `    <xhtml:link rel="alternate" hreflang="${altLang.code}" href="${xmlEscape(href)}"/>`,
      );
    }
    // x-default points to the default language
    if (altLangs.includes(DEFAULT_LANG)) {
      const defaultHref = routeUrl(route, DEFAULT_LANG);
      lines.push(
        `    <xhtml:link rel="alternate" hreflang="x-default" href="${xmlEscape(defaultHref)}"/>`,
      );
    }

    lines.push("  </url>");
  }

  lines.push("</urlset>");
  return `${lines.join("\n")}\n`;
}

function buildSitemapIndexXml() {
  const now = new Date().toISOString();
  const lines = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
  ];

  for (const lang of LANGUAGES) {
    const loc = `${siteUrl}/sitemap-${lang.code}.xml`;
    lines.push("  <sitemap>");
    lines.push(`    <loc>${xmlEscape(loc)}</loc>`);
    lines.push(`    <lastmod>${now}</lastmod>`);
    lines.push("  </sitemap>");
  }

  lines.push("</sitemapindex>");
  return `${lines.join("\n")}\n`;
}

// ── Date resolution helpers ─────────────────────────────────────────

function toDateString(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function toRepoRelativePath(filePath) {
  return path.relative(projectRoot, filePath).split(path.sep).join("/");
}

async function isShallowRepo() {
  if (shallowRepoCache !== null) return shallowRepoCache;
  try {
    const { stdout } = await execFileAsync(
      "git",
      ["-C", projectRoot, "rev-parse", "--is-shallow-repository"],
      { timeout: 10000 },
    );
    shallowRepoCache = stdout.trim() === "true";
  } catch {
    shallowRepoCache = false;
  }
  return shallowRepoCache;
}

async function getGitLastmodForFile(filePath) {
  if (await isShallowRepo()) {
    if (!warnedShallowRepo) {
      console.warn(
        "Git history is shallow; skipping per-file git lastmod. Consider fetching full history to preserve accurate lastmod dates.",
      );
      warnedShallowRepo = true;
    }
    return null;
  }

  try {
    const relativePath = toRepoRelativePath(filePath);
    const { stdout } = await execFileAsync(
      "git",
      ["-C", projectRoot, "log", "-1", "--format=%cs", "--", relativePath],
      { timeout: 10000 },
    );
    const date = stdout.trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(date)) return date;
  } catch {
    // Fall back to filesystem mtime when git is unavailable or path is untracked.
  }
  return null;
}

async function readExistingSitemapDates() {
  const dates = new Map();

  // Read dates from all existing per-language sitemaps and the legacy single sitemap
  const filesToCheck = [
    path.join(publicDir, "sitemap.xml"),
    ...LANGUAGES.map((l) => path.join(publicDir, `sitemap-${l.code}.xml`)),
  ];

  for (const filePath of filesToCheck) {
    try {
      const xml = await readFile(filePath, "utf-8");
      const urlBlockRegex =
        /<url>\s*<loc>([^<]+)<\/loc>\s*<lastmod>([^<]+)<\/lastmod>/g;
      let match;
      while ((match = urlBlockRegex.exec(xml)) !== null) {
        const loc = match[1].trim();
        const lastmod = match[2].trim();
        try {
          const url = new URL(loc);
          const pathname =
            url.pathname === "/" ? "/" : url.pathname.replace(/\/+$/, "");
          // Strip language prefix to get the canonical route
          const stripped = stripLangPrefix(pathname);
          if (!dates.has(stripped)) dates.set(stripped, lastmod);
        } catch {
          dates.set(loc, lastmod);
        }
      }
    } catch {
      // File doesn't exist yet — skip.
    }
  }

  return dates;
}

function stripLangPrefix(pathname) {
  for (const lang of LANGUAGES) {
    if (lang.isDefault) continue;
    const prefix = `/${lang.code}`;
    if (pathname === prefix) return "/";
    if (pathname.startsWith(`${prefix}/`)) return pathname.slice(prefix.length);
  }
  return pathname;
}

async function getPreferredLastmodForFile(filePath, existingDate) {
  const gitLastmod = await getGitLastmodForFile(filePath);
  if (gitLastmod) return gitLastmod;

  // Prefer the preserved date from the existing sitemap over unreliable filesystem mtime.
  // On Windows, mtime is often set to today on checkout, which would incorrectly
  // mark every URL as modified today.
  if (existingDate) return existingDate;

  const fileStat = await stat(filePath);
  return toDateString(fileStat.mtime);
}

function getComponentCandidates(component) {
  if (!component || typeof component !== "string") return [];
  const trimmed = component.trim();
  if (!trimmed) return [];

  const withExtension = /\.[a-z0-9]+$/i.test(trimmed);
  if (withExtension) {
    return [path.join(pagesDir, trimmed)];
  }

  return [
    path.join(pagesDir, `${trimmed}.tsx`),
    path.join(pagesDir, `${trimmed}.ts`),
    path.join(pagesDir, `${trimmed}.jsx`),
    path.join(pagesDir, `${trimmed}.js`),
    path.join(pagesDir, trimmed, "index.tsx"),
    path.join(pagesDir, trimmed, "index.ts"),
    path.join(pagesDir, trimmed, "index.jsx"),
    path.join(pagesDir, trimmed, "index.js"),
  ];
}

async function resolveLastmod(
  route,
  component,
  fallbackLastmod,
  existingDates,
) {
  const existingDate = existingDates.get(route);
  for (const candidate of getComponentCandidates(component)) {
    try {
      return await getPreferredLastmodForFile(candidate, existingDate);
    } catch {
      // Keep trying candidates until one exists.
    }
  }

  if (component) {
    console.warn(
      `Unable to resolve component file for route "${route}" from component "${component}". Falling back to metadata date.`,
    );
  } else {
    console.warn(
      `No component mapped for route "${route}". Falling back to metadata date.`,
    );
  }

  return existingDate ?? fallbackLastmod;
}

async function readLanguageCards(lang) {
  const fileName = lang.isDefault
    ? "serviceCards.json"
    : `serviceCards.${lang.code}.json`;
  const raw = await readFile(
    path.join(projectRoot, "src", "metadata", fileName),
    "utf-8",
  );
  const cards = JSON.parse(raw.replace(/^\uFEFF/, ""));
  return Array.isArray(cards) ? cards : [];
}

// Date each tool's entry in serviceCards.<lang>.json last changed, from git
// history: walk the file's commits from newest to oldest and record, for
// each route, the newest commit after which its entry no longer matches the
// version before. Translated text lives only in these files, so without this
// a page rewritten in Dutch kept the date its component last changed.
async function readCardChangeDates(lang) {
  const dates = new Map();
  if (await isShallowRepo()) return dates;
  const fileName = lang.isDefault
    ? "serviceCards.json"
    : `serviceCards.${lang.code}.json`;
  const relativePath = `src/metadata/${fileName}`;
  let commits;
  try {
    const { stdout } = await execFileAsync(
      "git",
      ["-C", projectRoot, "log", "--format=%H %cs", "--", relativePath],
      { timeout: 20000, maxBuffer: 4 * 1024 * 1024 },
    );
    commits = stdout.trim().split("\n").filter(Boolean).map((l) => l.split(" "));
  } catch {
    return dates;
  }

  const entriesAt = async (sha) => {
    try {
      const { stdout } = await execFileAsync(
        "git",
        ["-C", projectRoot, "show", `${sha}:frontend/${relativePath}`],
        { timeout: 20000, maxBuffer: 32 * 1024 * 1024 },
      );
      const cards = JSON.parse(stdout.replace(/^\uFEFF/, ""));
      const map = new Map();
      for (const card of Array.isArray(cards) ? cards : []) {
        const route = normalizePath(card?.path);
        if (route) map.set(route, JSON.stringify(card));
      }
      return map;
    } catch {
      return null;
    }
  };

  let newer = await entriesAt(commits[0]?.[0]);
  if (!newer) return dates;
  const pending = new Set(newer.keys());
  for (let i = 0; i < commits.length && pending.size; i++) {
    const older = i + 1 < commits.length ? await entriesAt(commits[i + 1][0]) : new Map();
    if (!older) break;
    for (const route of [...pending]) {
      if (older.get(route) !== newer.get(route)) {
        dates.set(route, commits[i][1]);
        pending.delete(route);
      }
    }
    // Keep comparing against the current text, so a later revert counts.
    newer = new Map([...newer].filter(([route]) => pending.has(route)));
  }
  return dates;
}

// ── Scam Trend Tracker sub-pages ────────────────────────────────────
//
// /scam-trends/nz and a page per finished week (English only). The weeks come
// from scam-weeks.json, which the workflow fetches from the backend. If that
// fetch failed, the weekly URLs of the sitemap now on the site are kept
// (PREVIOUS_SITEMAP_DIR), so a backend hiccup never drops them.

const WEEK_ROUTE_RE = /^\/scam-trends(?:\/nz)?\/week\/\d{4}-\d{2}-\d{2}$/;

async function readScamWeekRoutes() {
  const routes = new Map();
  const weeksFile = process.env.SCAM_WEEKS_FILE || path.join(projectRoot, "scam-weeks.json");
  try {
    const editions = JSON.parse(await readFile(weeksFile, "utf-8"));
    for (const [edition, weeks] of Object.entries(editions)) {
      const base = edition === "nz" ? "/scam-trends/nz" : "/scam-trends";
      for (const week of Array.isArray(weeks) ? weeks : []) {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(week?.week ?? "")) continue;
        // A finished week never changes: date it by its last report.
        const lastmod = String(week.last_updated ?? "").slice(0, 10) || week.week_end;
        routes.set(`${base}/week/${week.week}`, lastmod);
      }
    }
    return routes;
  } catch {
    // No weeks file: fall back to the published sitemap below.
  }

  const previousDir = process.env.PREVIOUS_SITEMAP_DIR;
  if (!previousDir) return routes;
  try {
    const xml = await readFile(path.join(previousDir, "sitemap-en.xml"), "utf-8");
    const urlBlockRegex = /<url>\s*<loc>([^<]+)<\/loc>\s*(?:<lastmod>([^<]+)<\/lastmod>)?/g;
    let match;
    while ((match = urlBlockRegex.exec(xml)) !== null) {
      const pathname = new URL(match[1].trim()).pathname;
      if (WEEK_ROUTE_RE.test(pathname)) routes.set(pathname, (match[2] ?? "").trim());
    }
    console.warn(`No scam-weeks.json: kept ${routes.size} weekly URLs from the published sitemap.`);
  } catch {
    console.warn("No scam-weeks.json and no published sitemap: no weekly Scam Trend Tracker URLs.");
  }
  return routes;
}

// ── Main ────────────────────────────────────────────────────────────

async function main() {
  const [metadataRaw, existingDates] = await Promise.all([
    readFile(metadataPath, "utf-8").then((s) => s.replace(/^\uFEFF/, "")),
    readExistingSitemapDates(),
  ]);
  const metadata = JSON.parse(metadataRaw);
  const routeToComponent = new Map(Object.entries(staticRouteComponents));

  // Sub-pages with a fixed path (such as /scam-trends/nz) share their tool's
  // component; they only exist in English.
  const englishOnlyRoutes = new Set();
  if (Array.isArray(metadata)) {
    for (const item of metadata) {
      if (!item || typeof item !== "object") continue;
      if (item.authRequired === true) continue;
      if (item.isActive === false) continue;

      const normalized = normalizePath(item.path);
      if (normalized) routeToComponent.set(normalized, item.component);
      for (const sub of Array.isArray(item.subPaths) ? item.subPaths : []) {
        if (!normalized || sub.includes(":")) continue;
        const subRoute = `${normalized}/${sub}`;
        routeToComponent.set(subRoute, item.component);
        englishOnlyRoutes.add(subRoute);
      }
    }
  }
  const weekRoutes = await readScamWeekRoutes();

  // Guides (English only), dated by each guide's "updated" field.
  const guides = JSON.parse(
    await readFile(path.join(projectRoot, "src", "metadata", "guides.json"), "utf-8"),
  );
  const guideDates = new Map();
  for (const guide of guides) {
    guideDates.set(`/guides/${guide.slug}`, guide.updated);
  }
  if (guides.length) {
    guideDates.set("/guides", guides.map((g) => g.updated).sort().at(-1));
  }
  for (const route of guideDates.keys()) {
    routeToComponent.set(route, route === "/guides" ? "Guides" : "GuidePage");
    englishOnlyRoutes.add(route);
  }

  // Donate: indexable in English only (prerender.mjs keeps the translated
  // copies noindex because the page text is English).
  routeToComponent.set("/donate", "Donate");
  englishOnlyRoutes.add("/donate");

  // Featured on (directory badges): English only.
  routeToComponent.set("/featured", "Featured");
  englishOnlyRoutes.add("/featured");

  const sortedRoutes = [...routeToComponent.keys(), ...weekRoutes.keys()].sort((a, b) => {
    if (a === "/") return -1;
    if (b === "/") return 1;
    return a.localeCompare(b);
  });

  const fallbackLastmod = await getPreferredLastmodForFile(
    metadataPath,
    existingDates.get("/"),
  );

  // Resolve lastmod once per canonical route (shared across languages)
  const lastmodMap = new Map();
  await Promise.all(
    sortedRoutes.map(async (route) => {
      if (guideDates.has(route)) {
        lastmodMap.set(route, guideDates.get(route));
        return;
      }
      if (weekRoutes.has(route)) {
        lastmodMap.set(route, weekRoutes.get(route) || fallbackLastmod);
        return;
      }
      const lastmod = await resolveLastmod(
        route,
        routeToComponent.get(route),
        fallbackLastmod,
        existingDates,
      );
      lastmodMap.set(route, lastmod);
    }),
  );

  // A tool is listed for a language only when that language has it: the app
  // shows a 404 page for tools missing from serviceCards.<lang>.json.
  const routesByLang = new Map();
  for (const lang of LANGUAGES) {
    const available = new Set(Object.keys(staticRouteComponents));
    if (lang.isDefault) {
      for (const route of englishOnlyRoutes) available.add(route);
      for (const route of weekRoutes.keys()) available.add(route);
    }
    for (const item of await readLanguageCards(lang)) {
      if (!item || typeof item !== "object") continue;
      if (item.authRequired === true || item.isActive === false) continue;
      const normalized = normalizePath(item.path);
      if (normalized && routeToComponent.has(normalized)) available.add(normalized);
    }
    routesByLang.set(lang.code, available);
  }

  // Generate per-language sitemaps
  const writes = [];
  for (const lang of LANGUAGES) {
    const routes = sortedRoutes.filter((route) =>
      routesByLang.get(lang.code).has(route),
    );
    const cardDates = await readCardChangeDates(lang);
    const xml = buildLanguageSitemapXml(routes, lang, lastmodMap, routesByLang, cardDates);
    const filePath = path.join(publicDir, `sitemap-${lang.code}.xml`);
    writes.push(writeFile(filePath, xml, "utf-8"));
    console.log(`Generated sitemap-${lang.code}.xml with ${routes.length} URLs`);
  }

  // Generate sitemap index
  const indexXml = buildSitemapIndexXml();
  writes.push(
    writeFile(path.join(publicDir, "sitemap.xml"), indexXml, "utf-8"),
  );
  console.log(
    `Generated sitemap.xml index referencing ${LANGUAGES.length} language sitemaps`,
  );

  await Promise.all(writes);
}

main().catch((error) => {
  console.error("Failed to generate sitemap:", error);
  process.exit(1);
});
