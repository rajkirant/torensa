import { useMemo, useEffect } from "react";
import { useLocation } from "react-router-dom";
import { Helmet } from "react-helmet-async";
import { useTranslation } from "react-i18next";
import {
  type LanguageCode,
  useLanguage,
  useServiceCards,
  stripLanguagePrefix,
  withLanguagePrefix,
  getServiceCardsForLanguage,
} from "../utils/language";
import {
  type ServiceCardConfig,
  getActiveServiceCards,
} from "../utils/serviceCards";
import seo from "../metadata/seo.json";

// The same tags are written into the static HTML by scripts/prerender.mjs,
// so crawlers that do not run JavaScript see them too. Keep the two in step:
// titles, descriptions and route lists live in metadata/seo.json and the
// serviceCards files, and both places derive the tags from them the same way.

type RouteMeta = {
  title: string;
  description: string;
};

type SeoRoutes = Record<string, Partial<Record<LanguageCode, RouteMeta>>>;

const SITE_URL = seo.siteUrl;
const LANGUAGES = seo.languages as LanguageCode[];
const ROUTES = seo.routes as SeoRoutes;
const PUBLIC_STATIC_ROUTES = new Set(seo.publicStaticRoutes);
const OG_IMAGE = `${SITE_URL}${seo.ogImage}`;
const OG_LOCALES = seo.ogLocales as Record<LanguageCode, string>;

// Pages that set their own title and meta tags.
const SELF_MANAGED_PREFIXES = ["/chatbot/"];

// Utility pages that should not be indexed by search engines or evaluated by ad networks
const NOINDEX_PATHS = new Set(seo.noIndexRoutes);

function normalizePath(pathname: string) {
  if (!pathname) return "/";
  if (pathname === "/") return "/";
  return pathname.replace(/\/+$/, "") || "/";
}

function formatToolTitle(title: string) {
  return title.toLowerCase().includes("torensa") ? title : `${title} | Torensa`;
}

/** A tool page exists in a language when its card there is active and public. */
function findPublicTool(language: LanguageCode, path: string) {
  return getActiveServiceCards(getServiceCardsForLanguage(language)).find(
    (card) => !card.authRequired && normalizePath(card.path) === path,
  );
}

/** Languages that have a real page for this route, for hreflang links. */
function languagesWithPage(path: string) {
  if (PUBLIC_STATIC_ROUTES.has(path)) return LANGUAGES;
  return LANGUAGES.filter((language) => findPublicTool(language, path));
}

declare function gtag(...args: unknown[]): void;

export default function SeoManager() {
  const location = useLocation();
  const { t } = useTranslation();
  const { language } = useLanguage();
  const serviceCards = useServiceCards();

  useEffect(() => {
    if (typeof gtag !== "undefined") {
      gtag("event", "page_view", {
        page_path: location.pathname,
        page_search: location.search,
      });
    }
  }, [location.pathname, location.search]);

  const activeCards = useMemo(
    () => getActiveServiceCards(serviceCards as ServiceCardConfig[]),
    [serviceCards],
  );

  // Let these pages manage their own title/meta
  if (SELF_MANAGED_PREFIXES.some((p) => location.pathname.startsWith(p))) {
    return null;
  }

  const strippedPath = normalizePath(stripLanguagePrefix(location.pathname));
  const currentTool =
    activeCards.find((card) => normalizePath(card.path) === strippedPath) ??
    null;
  const routeEntry = ROUTES[strippedPath];
  const isNotFound = !currentTool && !routeEntry;

  const meta: RouteMeta = currentTool
    ? {
        title: formatToolTitle(currentTool.title),
        description: currentTool.description,
      }
    : routeEntry
      ? (routeEntry[language] ?? routeEntry.en ?? seo.notFound)
      : seo.notFound;

  const canonicalPath = withLanguagePrefix(strippedPath, language);
  const canonical = `${SITE_URL}${canonicalPath}`;
  const homeUrl = `${SITE_URL}${withLanguagePrefix("/", language)}`;

  const isHome = strippedPath === "/";
  const isNoIndex = isNotFound || NOINDEX_PATHS.has(strippedPath);
  const alternateLanguages = isNoIndex ? [] : languagesWithPage(strippedPath);
  const hasAlternates = alternateLanguages.includes(language);

  const organizationSchema = {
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
  };

  const websiteSchema = {
    "@context": "https://schema.org",
    "@type": "WebSite",
    name: "Torensa",
    url: SITE_URL,
    inLanguage: language,
    description: meta.description,
  };

  const toolName = currentTool?.name ?? meta.title.replace(" | Torensa", "");

  const toolSchema = currentTool
    ? {
        "@context": "https://schema.org",
        "@type": "WebApplication",
        name: toolName,
        url: canonical,
        description: meta.description,
        inLanguage: language,
        applicationCategory: "UtilitiesApplication",
        operatingSystem: "All",
        isAccessibleForFree: true,
        offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
      }
    : null;

  const faqSchema =
    currentTool?.faqs && currentTool.faqs.length > 0
      ? {
          "@context": "https://schema.org",
          "@type": "FAQPage",
          mainEntity: currentTool.faqs.map((faq) => ({
            "@type": "Question",
            name: faq.q,
            acceptedAnswer: {
              "@type": "Answer",
              text: faq.a,
            },
          })),
        }
      : null;

  const breadcrumbSchema =
    !isHome && !isNotFound
      ? {
          "@context": "https://schema.org",
          "@type": "BreadcrumbList",
          itemListElement: [
            {
              "@type": "ListItem",
              position: 1,
              name: t("nav.home"),
              item: homeUrl,
            },
            {
              "@type": "ListItem",
              position: 2,
              name: toolName,
              item: canonical,
            },
          ],
        }
      : null;

  return (
    <Helmet>
      <html lang={language} />
      <title>{meta.title}</title>
      <meta name="description" content={meta.description} />
      {isNoIndex && <meta name="robots" content="noindex,nofollow" />}
      <link rel="canonical" href={canonical} />
      {hasAlternates &&
        alternateLanguages.map((alt) => (
          <link
            key={alt}
            rel="alternate"
            hrefLang={alt}
            href={`${SITE_URL}${withLanguagePrefix(strippedPath, alt)}`}
          />
        ))}
      {hasAlternates && alternateLanguages.includes("en") && (
        <link
          rel="alternate"
          hrefLang="x-default"
          href={`${SITE_URL}${withLanguagePrefix(strippedPath, "en")}`}
        />
      )}
      <meta property="og:type" content="website" />
      <meta property="og:site_name" content="Torensa" />
      <meta property="og:title" content={meta.title} />
      <meta property="og:description" content={meta.description} />
      <meta property="og:url" content={canonical} />
      <meta property="og:image" content={OG_IMAGE} />
      <meta property="og:image:width" content={String(seo.ogImageWidth)} />
      <meta property="og:image:height" content={String(seo.ogImageHeight)} />
      <meta property="og:locale" content={OG_LOCALES[language]} />
      <meta name="twitter:card" content="summary_large_image" />
      <meta name="twitter:title" content={meta.title} />
      <meta name="twitter:description" content={meta.description} />
      <meta name="twitter:image" content={OG_IMAGE} />
      {isHome && (
        <script type="application/ld+json">
          {JSON.stringify(organizationSchema)}
        </script>
      )}
      {isHome && (
        <script type="application/ld+json">
          {JSON.stringify(websiteSchema)}
        </script>
      )}
      {toolSchema && (
        <script type="application/ld+json">{JSON.stringify(toolSchema)}</script>
      )}
      {faqSchema && (
        <script type="application/ld+json">{JSON.stringify(faqSchema)}</script>
      )}
      {breadcrumbSchema && (
        <script type="application/ld+json">
          {JSON.stringify(breadcrumbSchema)}
        </script>
      )}
    </Helmet>
  );
}
