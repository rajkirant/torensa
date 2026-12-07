// vite.config.ts
import {
  cpSync,
  existsSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { extname, join, resolve } from "node:path";
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import { VitePWA } from "vite-plugin-pwa";
import serviceCards from "./src/metadata/serviceCards.json";

type ServiceCardConfig = {
  id: string;
  component?: string;
  title: string;
  description: string;
  path: string;
  ctaLabel: string;
  offlineEnabled?: boolean;
  isActive?: boolean;
};

const typedServiceCards = serviceCards as ServiceCardConfig[];

function isCardActive(card: ServiceCardConfig) {
  return card.isActive !== false;
}

const offlinePaths = typedServiceCards
  .filter((card) => isCardActive(card) && card.offlineEnabled)
  .map((card) => card.path.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));

// Always include homepage
offlinePaths.unshift("/");

// Combined RegExp for runtimeCaching urlPattern — must be a serializable RegExp,
// not a closure function. Matches each offline path with optional /de or /nl prefix.
const offlineNavPattern = new RegExp(
  `^(/(de|nl))?(${offlinePaths.join("|")})$`,
);

function componentChunkBase(component?: string) {
  if (!component) return null;
  const parts = component.split("/");
  return parts[parts.length - 1] || null;
}

function collectPageChunkBases(dirPath: string): string[] {
  const chunkBases: string[] = [];
  for (const entry of readdirSync(dirPath)) {
    const fullPath = join(dirPath, entry);
    const stat = statSync(fullPath);
    if (stat.isDirectory()) {
      chunkBases.push(...collectPageChunkBases(fullPath));
      continue;
    }
    if (stat.isFile() && extname(entry) === ".tsx") {
      chunkBases.push(entry.slice(0, -4));
    }
  }
  return chunkBases;
}

const pageChunkBases = collectPageChunkBases(
  resolve(process.cwd(), "src/pages"),
);

const offlineToolChunkBases = typedServiceCards
  .filter((card) => isCardActive(card) && card.offlineEnabled)
  .map((card) => componentChunkBase(card.component))
  .filter((name): name is string => Boolean(name));

const knownRouteChunkBases = new Set(pageChunkBases);

const allowedRouteChunkBases = new Set(["Home", ...offlineToolChunkBases]);

const excludedRouteChunkBases = Array.from(knownRouteChunkBases).filter(
  (base) => !allowedRouteChunkBases.has(base),
);

const workboxGlobIgnores = excludedRouteChunkBases.flatMap((base) => [
  `**/assets/${base}-*.js`,
  `**/assets/${base}-*.css`,
]);

const requiredSharedChunkBases = [
  // Required for app bootstrap and routing
  "index",
  "rolldown-runtime",
  "react-core",
  "react-router",
  // UI libraries required by most offline tools
  "mui-core",
  "mui-icons",
  "emotion",
  // Layout chunk used across route pages
  "PageContainer",
  // PWA register helper chunk
  "workbox-window.prod.es5",
];

function matchesChunkBase(url: string, base: string) {
  return (
    url.startsWith(`assets/${base}-`) &&
    (url.endsWith(".js") || url.endsWith(".css"))
  );
}

function shouldKeepPrecacheUrl(url: string) {
  if (!url.startsWith("assets/")) return true;

  for (const base of knownRouteChunkBases) {
    if (!matchesChunkBase(url, base)) continue;
    return allowedRouteChunkBases.has(base);
  }

  for (const base of requiredSharedChunkBases) {
    if (matchesChunkBase(url, base)) return true;
  }

  // Keep unknown chunks by default to avoid breaking runtime.
  return true;
}

function isInNodeModules(id: string) {
  return id.includes("/node_modules/");
}

function fromPkg(id: string, pkg: string) {
  // Robust match for pnpm/npm/yarn layouts
  // Examples:
  //  - /node_modules/react/
  //  - /node_modules/.pnpm/react@18.2.0/node_modules/react/
  return (
    id.includes(`/node_modules/${pkg}/`) ||
    id.includes(`/node_modules/.pnpm/${pkg}@`) ||
    id.includes(`/node_modules/.pnpm/${pkg.replace("/", "+")}@`)
  );
}

const LANGUAGE_CARD_FILES: Record<string, string> = {
  en: "serviceCards.json",
  de: "serviceCards.de.json",
  nl: "serviceCards.nl.json",
  es: "serviceCards.es.json",
  ru: "serviceCards.ru.json",
};

/**
 * virtual:language-pages lists, per language, the paths of the tool pages
 * that exist there (active and public). The SEO tags need this for every
 * language on every page (hreflang), but the full card files of the other
 * languages now load only when someone uses that language.
 */
function languagePages(): Plugin {
  const publicId = "virtual:language-pages";
  const resolvedId = `\0${publicId}`;
  return {
    name: "language-pages",
    resolveId(source) {
      return source === publicId ? resolvedId : null;
    },
    load(id) {
      if (id !== resolvedId) return null;
      const pages: Record<string, string[]> = {};
      for (const [language, file] of Object.entries(LANGUAGE_CARD_FILES)) {
        const path = resolve(process.cwd(), "src/metadata", file);
        this.addWatchFile(path);
        const cards = JSON.parse(readFileSync(path, "utf8")) as Array<
          ServiceCardConfig & { authRequired?: boolean }
        >;
        pages[language] = cards
          .filter((card) => isCardActive(card) && !card.authRequired)
          .map((card) => card.path.replace(/\/+$/, "") || "/");
      }
      return `export default ${JSON.stringify(pages)};`;
    },
  };
}

/**
 * Copies the TikZJax worker, TeX core, fonts and TeX files used by the TeX
 * Viewer into public/tikzjax (git-ignored). Source maps and the unused
 * bakoma fonts are skipped.
 */
function copyTikzJax(): Plugin {
  return {
    name: "copy-tikzjax",
    buildStart() {
      const pkgDir = resolve(process.cwd(), "node_modules/@drgrice1/tikzjax");
      const from = join(pkgDir, "dist");
      const to = resolve(process.cwd(), "public/tikzjax");
      const version = JSON.parse(readFileSync(join(pkgDir, "package.json"), "utf8")).version;
      const stamp = join(to, "VERSION");
      const copyWorker = () =>
        cpSync(resolve(process.cwd(), "scripts/tikzjax-worker.js"), join(to, "worker.js"));
      if (existsSync(stamp) && readFileSync(stamp, "utf8") === version) {
        copyWorker();
        return;
      }
      rmSync(to, { recursive: true, force: true });
      cpSync(from, to, {
        recursive: true,
        filter: (src) => !src.endsWith(".map") && !src.includes("/bakoma"),
      });
      // TikZJax is GPL-3.0; ship its README (licence and source links) with it.
      cpSync(join(pkgDir, "README.md"), join(to, "README.md"));
      copyWorker();
      writeFileSync(stamp, version);
    },
  };
}

/**
 * Cloudflare Rocket Loader holds back every script it finds in the HTML until
 * its own loader has downloaded and run, which delayed the app on every
 * visit. data-cfasync="false" tells it to leave a script alone, so the app's
 * entry script is fetched and run by the browser straight away.
 */
function skipRocketLoader(): Plugin {
  return {
    name: "skip-rocket-loader",
    transformIndexHtml: {
      order: "post",
      handler(html) {
        return html.replace(
          /<script(?![^>]*data-cfasync)(?=[^>]*\ssrc=)/g,
          '<script data-cfasync="false"',
        );
      },
    },
  };
}

export default defineConfig({
  plugins: [
    copyTikzJax(),
    languagePages(),
    skipRocketLoader(),
    react(),
    VitePWA({
      registerType: "autoUpdate",

      includeAssets: [
        "favicon.ico",
        "favicon.svg",
        "robots.txt",
        "apple-touch-icon.png",
      ],

      manifest: {
        name: "Torensa Toolbox",
        short_name: "Torensa",
        start_url: "/",
        display: "standalone",
        background_color: "#ffffff",
        theme_color: "#ffffff",
        icons: [
          { src: "/pwa-192x192.png", sizes: "192x192", type: "image/png" },
          { src: "/pwa-512x512.png", sizes: "512x512", type: "image/png" },
        ],
      },

      workbox: {
        // navigateFallback serves /index.html (home page HTML) for SW-intercepted
        // navigations — causing a visible flash. Disabled in favour of NetworkFirst
        // runtimeCaching below, which fetches the correct pre-rendered HTML online
        // and falls back to the cached page when offline.
        navigateFallback: null,
        // TikZJax (~9 MB) is only fetched when a document has a diagram, and
        // the HEIC decoder (~3 MB) only when someone converts a HEIC photo.
        // Anything over 2 MiB left in the glob fails the build.
        globIgnores: [
          ...workboxGlobIgnores,
          "**/tikzjax/**",
          "**/assets/heic-to-*.js",
        ],
        manifestTransforms: [
          async (entries) => ({
            manifest: entries.filter((entry) =>
              shouldKeepPrecacheUrl(entry.url),
            ),
            warnings: [],
          }),
        ],
        cleanupOutdatedCaches: true,
        runtimeCaching: [
          {
            // Network-first for HTML navigations on offline-enabled routes.
            // Online → fetches the correct pre-rendered HTML (no home-page flash).
            // Offline → serves the cached response from a previous visit.
            urlPattern: offlineNavPattern,
            handler: "NetworkFirst",
            options: {
              cacheName: "html-navigations",
              networkTimeoutSeconds: 5,
              cacheableResponse: { statuses: [200] },
            },
          },
          {
            // TikZJax worker, TeX core and fonts (TeX Viewer diagrams) are
            // cached on first use so diagrams also render offline.
            urlPattern: /\/tikzjax\//,
            handler: "CacheFirst",
            options: {
              cacheName: "tikzjax",
              expiration: { maxEntries: 400 },
              cacheableResponse: { statuses: [200] },
            },
          },
          {
            // KaTeX math fonts (TeX Viewer) are cached on first use so the
            // preview still typesets math offline.
            urlPattern: /\/assets\/KaTeX_[^/]+\.woff2$/,
            handler: "CacheFirst",
            options: {
              cacheName: "katex-fonts",
              expiration: { maxEntries: 30 },
              cacheableResponse: { statuses: [200] },
            },
          },
        ],
      },
    }),
  ],

  server: {
    proxy: {
      "/api": {
        target: "http://127.0.0.1:8000",
        changeOrigin: true,
      },
      "/ai": {
        target: "http://127.0.0.1:8000",
        changeOrigin: true,
      },
    },
  },

  build: {
    // keep default minifier (esbuild) – fast & good
    sourcemap: false,
    // dist/.vite/manifest.json maps each page to its chunks, so
    // scripts/prerender.mjs can preload a page's code in its HTML.
    manifest: true,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!isInNodeModules(id)) return;

          // ---- React core ----
          if (
            fromPkg(id, "react") ||
            fromPkg(id, "react-dom") ||
            fromPkg(id, "scheduler")
          ) {
            return "react-core";
          }

          // ---- Router ----
          if (fromPkg(id, "react-router") || fromPkg(id, "react-router-dom")) {
            return "react-router";
          }

          // ---- MUI (split icons separately) ----
          if (fromPkg(id, "@mui/icons-material")) {
            return "mui-icons";
          }

          if (
            fromPkg(id, "@mui/material") ||
            fromPkg(id, "@mui/system") ||
            fromPkg(id, "@mui/base") ||
            fromPkg(id, "@mui/utils") ||
            fromPkg(id, "@mui/private-theming") ||
            fromPkg(id, "@mui/styled-engine")
          ) {
            return "mui-core";
          }

          // ---- Emotion (MUI styling engine) ----
          if (fromPkg(id, "@emotion/react") || fromPkg(id, "@emotion/styled")) {
            return "emotion";
          }

          // Everything else is left to the bundler: libraries used by one
          // tool (PDF, Excel, zip, LaTeX...) then load with that tool instead
          // of with every page, as they did in a catch-all "vendor" chunk.
          return undefined;
        },
      },
    },
  },
});
