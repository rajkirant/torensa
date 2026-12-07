import React from "react";
import {
  Link,
  useNavigate,
  useOutletContext,
  useLocation,
} from "react-router-dom";
import type { CSSProperties } from "react";
import useMediaQuery from "@mui/material/useMediaQuery";
import Button from "@mui/material/Button";
import TextField from "@mui/material/TextField";
import InputAdornment from "@mui/material/InputAdornment";
import IconButton from "@mui/material/IconButton";
import { useTheme } from "@mui/material/styles";
import KeyboardArrowDownRoundedIcon from "@mui/icons-material/KeyboardArrowDownRounded";
import SearchRoundedIcon from "@mui/icons-material/SearchRounded";
import CloseRoundedIcon from "@mui/icons-material/CloseRounded";
import ShieldOutlinedIcon from "@mui/icons-material/ShieldOutlined";
import WifiOffOutlinedIcon from "@mui/icons-material/WifiOffOutlined";
import CodeOutlinedIcon from "@mui/icons-material/CodeOutlined";

import { PrimaryButton } from "../components/buttons/PrimaryButton";
import {
  useLanguage,
  usePageDescriptions,
  useServiceCards,
  withLanguagePrefix,
} from "../utils/language";
import { useOnlineStatus } from "../hooks/useOnlineStatus";
import type { AppOutletContext } from "../App";
import {
  searchBarSx,
  searchBarIconSx,
  searchBarClearIconSx,
  heroBannerStyle,
  heroHeadlineStyle,
  heroGradientTextStyle,
  heroSubtitleStyle,
  heroPillarsRowStyle,
  heroPillarItemStyle,
  heroIconColor,
  seoTextBlockStyle,
} from "../styles/appStyles";
import {
  type ServiceCardConfig,
  getActiveServiceCards,
  getOfflineServiceCards,
  getServiceCardsByCategory,
} from "../utils/serviceCards";
import { toolIcons } from "../metadata/toolIcons";
import homeLayout from "../metadata/homeLayout.json";
import { useTranslation } from "react-i18next";

// scripts/prerender.mjs draws the first screen of this page as static HTML
// (hero, intro, category chips, search box and the first cards), so it shows
// before the JavaScript arrives. It reads homeLayout.json too; if you change
// the layout or styles here, change the static copy there to match.

// The card itself is the link, so its button is drawn as a plain span:
// a real <button> inside an <a> is invalid HTML.
const CardButtonLabel = PrimaryButton as typeof Button;

// "Load more" was the most clicked thing on the home page, so show more at
// first and nearly everything after one click.
const INITIAL_VISIBLE_CARDS = homeLayout.initialVisibleCards;
const LOAD_MORE_STEP = homeLayout.loadMoreStep;

// Tools always listed first on the home page, in this order.
// Tools anyone can use without an account come first, so a visitor arriving
// from a link can try something straight away.
const PINNED_TOOL_IDS = homeLayout.pinnedToolIds;
const SHORT_DESCRIPTION_MAX = 100;

function pinFirst(cards: ServiceCardConfig[]) {
  const rank = (card: ServiceCardConfig) => {
    const index = PINNED_TOOL_IDS.indexOf(card.id);
    return index === -1 ? PINNED_TOOL_IDS.length : index;
  };
  // Array.prototype.sort is stable, so unpinned tools keep their order.
  return [...cards].sort((a, b) => rank(a) - rank(b));
}

/**
 * Card text for the home page: the description's first sentence, cut at a
 * word boundary if it is still long. The full description stays the page's
 * meta description.
 */
function shortDescription(description: string) {
  const firstSentence = description.match(/^.+?[.!?](?=\s|$)/)?.[0] ?? description;
  if (firstSentence.length <= SHORT_DESCRIPTION_MAX) return firstSentence;
  const cut = firstSentence.slice(0, SHORT_DESCRIPTION_MAX);
  return `${cut.slice(0, cut.lastIndexOf(" ")).replace(/[\s,;:\u2013\u2014-]+$/, "")}\u2026`;
}

/* ===================== HERO BANNER ===================== */
function HeroBanner({
  isMobile,
  toolCount,
}: {
  isMobile: boolean;
  toolCount: number;
}) {
  const { t } = useTranslation();
  const theme = useTheme();
  const iconSx = { fontSize: 16, color: heroIconColor(theme) };

  return (
    <header style={heroBannerStyle}>
      <h1 style={heroHeadlineStyle(isMobile)}>
        {t("home.heroTitle")}{" "}
        <span style={heroGradientTextStyle(theme)}>
          {t("home.heroHighlight")}
        </span>
      </h1>

      <div style={heroPillarsRowStyle(isMobile, theme)}>
        <span style={heroPillarItemStyle}>
          <ShieldOutlinedIcon sx={iconSx} />
          {t("home.heroPillars.privacy")}
        </span>
        <span style={heroPillarItemStyle}>
          <WifiOffOutlinedIcon sx={iconSx} />
          {t("home.heroPillars.offline")}
        </span>
        <span style={heroPillarItemStyle}>
          <CodeOutlinedIcon sx={iconSx} />
          {t("home.heroPillars.openSource")}
        </span>
        <span style={heroPillarItemStyle}>
          <span
            style={{
              display: "inline-flex",
              alignItems: "center",
              fontSize: 16,
              color: heroIconColor(theme),
              marginRight: 6,
            }}
          >
            <svg
              width="18"
              height="18"
              viewBox="0 0 20 20"
              fill="none"
              xmlns="http://www.w3.org/2000/svg"
              style={{ marginRight: 2 }}
            >
              <circle
                cx="10"
                cy="10"
                r="8"
                stroke="currentColor"
                strokeWidth="2"
                fill="none"
              />
              <path
                d="M10 4v4m0 4v4m4-4h-4m-4 0h4"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
              />
            </svg>
          </span>
          {t("home.heroPillars.ai")}
        </span>
      </div>
    </header>
  );
}

/* ===================== COMPONENT ===================== */
export default function Home() {
  const { t } = useTranslation();
  const {
    secondaryTextColor,
    sectionBase,
    cardStyle,
    selectedCategoryId,
    selectedCategoryLabel,
    setSelectedCategoryId,
    visibleCategoryOptions,
  } = useOutletContext<AppOutletContext>();

  const navigate = useNavigate();
  const location = useLocation();
  const theme = useTheme();
  const isOnline = useOnlineStatus();
  // noSsr: read the real screen size on the first render. Without it the
  // page first drew 3 columns, then jumped to 1 on phones.
  const isMobile = useMediaQuery("(max-width:700px)", { noSsr: true });
  const isTablet = useMediaQuery("(max-width:1050px)", { noSsr: true });
  const { language } = useLanguage();
  const typedServiceCards = useServiceCards();
  const pageDescriptions = usePageDescriptions();
  const columns = isMobile ? 1 : isTablet ? 2 : 3;
  const outlinedBorderColor =
    theme.palette.mode === "dark"
      ? "rgba(255,255,255,0.23)"
      : "rgba(0,0,0,0.23)";

  const secondaryText: CSSProperties = {
    color: secondaryTextColor,
  };
  const cardLinkStyle: CSSProperties = {
    ...cardStyle,
    display: "block",
    color: "inherit",
    textDecoration: "none",
  };
  const cardsGridStyle: CSSProperties = {
    display: "grid",
    gridTemplateColumns: `repeat(${columns}, minmax(260px, 320px))`,
    justifyContent: "center",
    gap: 28,
  };
  const srOnlyHeadingStyle: CSSProperties = {
    position: "absolute",
    width: 1,
    height: 1,
    padding: 0,
    margin: -1,
    overflow: "hidden",
    clip: "rect(0, 0, 0, 0)",
    whiteSpace: "nowrap",
    border: 0,
  };
  const cardsMaxWidth = columns * 320 + (columns - 1) * 28;
  const loadMoreWrapperStyle: CSSProperties = {
    width: `min(100%, ${cardsMaxWidth}px)`,
    margin: "18px auto 0",
  };
  const searchWrapperStyle: CSSProperties = {
    width: `min(100%, ${cardsMaxWidth}px)`,
    margin: "0 auto 24px",
  };
  const categoriesWrapperStyle: CSSProperties = {
    width: `min(100%, ${cardsMaxWidth}px)`,
    margin: "0 auto 16px",
    display: "flex",
    flexWrap: "wrap",
    justifyContent: "center",
    gap: 8,
  };
  const categoryChipBaseStyle: CSSProperties = {
    padding: "6px 14px",
    borderRadius: 999,
    border: `1px solid ${outlinedBorderColor}`,
    backgroundColor: "transparent",
    color: secondaryTextColor,
    fontSize: 13,
    fontWeight: 600,
    cursor: "pointer",
    textTransform: "none",
    lineHeight: 1.4,
  };
  const categoryChipActiveStyle: CSSProperties = {
    ...categoryChipBaseStyle,
    backgroundColor: theme.palette.primary.main,
    color: theme.palette.primary.contrastText,
    borderColor: theme.palette.primary.main,
  };
  const loadMoreButtonStyle: CSSProperties = {
    width: "100%",
    padding: "10px 14px",
    borderRadius: 10,
    border: `1px solid ${outlinedBorderColor}`,
    backgroundColor: "rgba(255, 255, 255, 0.02)",
    color: secondaryTextColor,
    fontSize: 14,
    fontWeight: 600,
    textTransform: "none",
  };

  // Safety guard (never crash)
  const allCards = Array.isArray(typedServiceCards)
    ? pinFirst(getActiveServiceCards(typedServiceCards))
    : [];
  const [searchTerm, setSearchTerm] = React.useState("");
  const normalizedSearchTerm = searchTerm.trim().toLowerCase();
  const cards = getServiceCardsByCategory(allCards, selectedCategoryId);
  const offlineCards = getOfflineServiceCards(cards);
  const matchesSearch = (card: ServiceCardConfig) => {
    if (!normalizedSearchTerm) return true;
    const keywordText = (card.keywords ?? []).join(" ");
    const searchableText =
      `${card.name} ${card.description} ${card.ctaLabel} ${keywordText}`.toLowerCase();
    return searchableText.includes(normalizedSearchTerm);
  };
  const filteredCards = cards.filter((card) => {
    return matchesSearch(card);
  });
  const filteredOfflineCards = offlineCards.filter((card) => {
    return matchesSearch(card);
  });
  const [visibleCount, setVisibleCount] = React.useState(INITIAL_VISIBLE_CARDS);
  const visibleCards = filteredCards.slice(0, visibleCount);
  const visibleOfflineCards = filteredOfflineCards.slice(0, visibleCount);
  const canLoadMoreCards = visibleCount < filteredCards.length;
  const canLoadMoreOfflineCards = visibleCount < filteredOfflineCards.length;

  const [heroHidden, setHeroHidden] = React.useState(false);
  React.useEffect(() => {
    if (normalizedSearchTerm) setHeroHidden(true);
  }, [normalizedSearchTerm]);

  const showHero = !heroHidden && !normalizedSearchTerm;
  const showIntroText = !normalizedSearchTerm;
  const shouldForceEnglishPrefix =
    location.pathname === "/en" || location.pathname.startsWith("/en/");
  const langPath = React.useCallback(
    (path: string) =>
      withLanguagePrefix(path, language, {
        forcePrefix: language === "en" && shouldForceEnglishPrefix,
      }),
    [language, shouldForceEnglishPrefix],
  );

  const handleLoadMore = () => {
    setVisibleCount((prev) => prev + LOAD_MORE_STEP);
  };

  React.useEffect(() => {
    setVisibleCount(INITIAL_VISIBLE_CARDS);
  }, [selectedCategoryId, isOnline, searchTerm]);

  // Google AdSense disabled — account not approved yet.
  // React.useEffect(() => {
  //   if (document.getElementById("adsense-script")) return;
  //   const script = document.createElement("script");
  //   script.id = "adsense-script";
  //   script.async = true;
  //   script.src =
  //     "https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=ca-pub-7466905660040122";
  //   script.crossOrigin = "anonymous";
  //   document.head.appendChild(script);
  //   return () => {
  //     document.getElementById("adsense-script")?.remove();
  //   };
  // }, []);

  React.useEffect(() => {
    const params = new URLSearchParams(location.search);

    if (selectedCategoryId === "all") {
      params.delete("categories");
    } else {
      params.set("categories", selectedCategoryId);
    }

    const nextSearch = params.toString();
    const currentSearch = location.search.startsWith("?")
      ? location.search.slice(1)
      : location.search;

    if (nextSearch !== currentSearch) {
      navigate(
        {
          pathname: location.pathname,
          search: nextSearch ? `?${nextSearch}` : "",
        },
        { replace: true },
      );
    }
  }, [selectedCategoryId, location.pathname, location.search, navigate]);

  const categoryChips = visibleCategoryOptions.length > 0 && (
    <div style={categoriesWrapperStyle} role="group" aria-label="Categories">
      <button
        type="button"
        style={
          selectedCategoryId === "all"
            ? categoryChipActiveStyle
            : categoryChipBaseStyle
        }
        aria-pressed={selectedCategoryId === "all"}
        onClick={() => setSelectedCategoryId("all")}
      >
        {t("nav.allCategories")}
      </button>
      {visibleCategoryOptions.map((category) => {
        const isActive = category.id === selectedCategoryId;
        return (
          <button
            key={category.id}
            type="button"
            style={isActive ? categoryChipActiveStyle : categoryChipBaseStyle}
            aria-pressed={isActive}
            onClick={() => setSelectedCategoryId(category.id)}
          >
            {category.label}
          </button>
        );
      })}
    </div>
  );

  const searchInput = (
    <div style={searchWrapperStyle}>
      <TextField
        fullWidth
        value={searchTerm}
        onChange={(event) => setSearchTerm(event.target.value)}
        placeholder={t("home.searchPlaceholder")}
        aria-label="Search tools"
        InputProps={{
          startAdornment: (
            <InputAdornment position="start">
              <SearchRoundedIcon sx={searchBarIconSx(theme)} />
            </InputAdornment>
          ),
          endAdornment: searchTerm ? (
            <InputAdornment position="end">
              <IconButton
                aria-label="Clear search"
                size="small"
                onClick={() => setSearchTerm("")}
              >
                <CloseRoundedIcon
                  sx={searchBarClearIconSx(theme)}
                  fontSize="small"
                />
              </IconButton>
            </InputAdornment>
          ) : undefined,
        }}
        sx={searchBarSx(theme)}
      />
    </div>
  );

  const toolsSectionTitle: CSSProperties = {
    textAlign: "center",
    margin: "0 0 20px",
    fontSize: showHero ? 28 : undefined,
    fontWeight: showHero ? 700 : undefined,
  };

  // OFFLINE: show message + only offlineEnabled tools
  if (!isOnline) {
    return (
      <section style={sectionBase}>
        <h1 style={{ textAlign: "center", marginBottom: 16 }}>
          {t("home.offlineTitle")}
        </h1>
        <h2 style={srOnlyHeadingStyle}>{t("home.offlineTitle")}</h2>

        <p
          style={{
            ...secondaryText,
            textAlign: "center",
            maxWidth: 480,
            margin: "0 auto 32px",
          }}
        >
          {t("home.offlineBody")}
        </p>

        {categoryChips}

        {searchInput}

        <div style={cardsGridStyle}>
          {visibleOfflineCards.map((card) => {
            const Icon = toolIcons[card.id];
            return (
              // A real link, so search engines can follow it to the tool page.
              <Link
                key={card.id}
                to={langPath(card.path)}
                className="card-hover"
                style={cardLinkStyle}
              >
                {Icon && <Icon sx={{ mb: 1, fontSize: 32 }} />}
                <h3>{card.name}</h3>
                <p style={secondaryText}>{shortDescription(card.description)}</p>
                <CardButtonLabel
                  size="small"
                  component="span"
                  tabIndex={-1}
                  aria-hidden="true"
                >
                  {card.ctaLabel}
                </CardButtonLabel>
              </Link>
            );
          })}

          {filteredOfflineCards.length === 0 && (
            <p
              style={{
                ...secondaryText,
                textAlign: "center",
                gridColumn: "1 / -1",
              }}
            >
              {normalizedSearchTerm
                ? t("home.noOfflineMatch")
                : t("home.noOfflineTools")}
            </p>
          )}
        </div>

        {canLoadMoreOfflineCards && (
          <div style={loadMoreWrapperStyle}>
            <Button
              type="button"
              style={loadMoreButtonStyle}
              onClick={handleLoadMore}
              endIcon={<KeyboardArrowDownRoundedIcon />}
            >
              {t("home.loadMore")}
            </Button>
          </div>
        )}
      </section>
    );
  }

  // ONLINE: show hero + all services
  return (
    <section style={sectionBase}>
      {showHero && (
        <HeroBanner isMobile={isMobile} toolCount={allCards.length} />
      )}

      <div>
        {!showHero && (
          <h2 style={toolsSectionTitle}>{selectedCategoryLabel}</h2>
        )}

        {showHero && (
          <h2 style={srOnlyHeadingStyle}>{selectedCategoryLabel}</h2>
        )}

        {showIntroText && (
          <div
            style={{
              ...searchWrapperStyle,
              ...seoTextBlockStyle(isMobile, secondaryTextColor),
            }}
          >
            <p style={{ margin: 0 }}>
              {pageDescriptions.home.seoText.map((text, i) => (
                <span key={i}>
                  {i > 0 && (
                    <>
                      <br />
                      <br />
                    </>
                  )}
                  {text}
                </span>
              ))}
            </p>
          </div>
        )}

        {categoryChips}

        {searchInput}

        <div style={cardsGridStyle}>
          {visibleCards.map((card) => {
            const Icon = toolIcons[card.id];
            return (
              // A real link, so search engines can follow it to the tool page.
              <Link
                key={card.id}
                to={langPath(card.path)}
                className="card-hover"
                style={cardLinkStyle}
              >
                {Icon && <Icon sx={{ mb: 1, fontSize: 32 }} />}
                <h3>{card.name}</h3>
                <p style={secondaryText}>{shortDescription(card.description)}</p>
                <CardButtonLabel
                  size="small"
                  component="span"
                  tabIndex={-1}
                  aria-hidden="true"
                >
                  {card.ctaLabel}
                </CardButtonLabel>
              </Link>
            );
          })}

          {filteredCards.length === 0 && (
            <p
              style={{
                ...secondaryText,
                textAlign: "center",
                gridColumn: "1 / -1",
              }}
            >
              {normalizedSearchTerm ? (
                t("home.noToolsInCategory")
              ) : (
                <>
                  {t("home.noServicesFound")}{" "}
                  <code>metadata/serviceCards.json</code>.
                </>
              )}
            </p>
          )}
        </div>

        {canLoadMoreCards && (
          <div style={loadMoreWrapperStyle}>
            <Button
              type="button"
              style={loadMoreButtonStyle}
              onClick={handleLoadMore}
              endIcon={<KeyboardArrowDownRoundedIcon />}
            >
              {t("home.loadMore")}
            </Button>
          </div>
        )}
      </div>
    </section>
  );
}
