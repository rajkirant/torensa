import React, {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { useLocation } from "react-router-dom";
import i18n from "i18next";
import { initReactI18next } from "react-i18next";
import serviceCardsEn from "../metadata/serviceCards.json";
import translationsEn from "../metadata/translations.json";
import languagePages from "virtual:language-pages";
import type { ServiceCardConfig } from "./serviceCards";

export type LanguageCode = "en" | "de" | "nl" | "es" | "ru";

// English ships with every page. The other languages' tool cards and UI
// text (about 175 KB compressed together) load only when someone uses that
// language: before the first render for a /de/, /nl/, /es/ or /ru/ page
// (see main.tsx), or when switching language.
type LanguagePack = {
  cards: ServiceCardConfig[];
  translations: typeof translationsEn;
};

const loadedPacks: Partial<Record<LanguageCode, LanguagePack>> = {
  en: {
    cards: serviceCardsEn as ServiceCardConfig[],
    translations: translationsEn,
  },
};

const PACK_LOADERS: Record<
  Exclude<LanguageCode, "en">,
  () => Promise<[{ default: unknown }, { default: unknown }]>
> = {
  de: () =>
    Promise.all([
      import("../metadata/serviceCards.de.json"),
      import("../metadata/translations.de.json"),
    ]),
  nl: () =>
    Promise.all([
      import("../metadata/serviceCards.nl.json"),
      import("../metadata/translations.nl.json"),
    ]),
  es: () =>
    Promise.all([
      import("../metadata/serviceCards.es.json"),
      import("../metadata/translations.es.json"),
    ]),
  ru: () =>
    Promise.all([
      import("../metadata/serviceCards.ru.json"),
      import("../metadata/translations.ru.json"),
    ]),
};

const pendingPacks = new Map<LanguageCode, Promise<void>>();

export function isLanguageLoaded(language: LanguageCode) {
  return Boolean(loadedPacks[language]);
}

/** Loads a language's cards and UI text once; resolves when they're ready. */
export function loadLanguage(language: LanguageCode): Promise<void> {
  if (language === "en" || loadedPacks[language]) return Promise.resolve();
  let pending = pendingPacks.get(language);
  if (!pending) {
    pending = PACK_LOADERS[language]()
      .then(([cards, translations]) => {
        const pack: LanguagePack = {
          cards: cards.default as ServiceCardConfig[],
          translations: translations.default as typeof translationsEn,
        };
        loadedPacks[language] = pack;
        i18n.addResourceBundle(language, "translation", pack.translations, true, true);
      })
      .catch((error) => {
        pendingPacks.delete(language);
        throw error;
      });
    pendingPacks.set(language, pending);
  }
  return pending;
}

/**
 * Before the app's first render: loads the page's language and switches the
 * UI text to it, so that render is in that language. LanguageProvider would
 * otherwise switch i18n in an effect, after a first render in English.
 */
export async function prepareLanguage(language: LanguageCode): Promise<void> {
  await loadLanguage(language);
  if (i18n.language !== language) await i18n.changeLanguage(language);
}

function packFor(language: LanguageCode): LanguagePack {
  return loadedPacks[language] ?? (loadedPacks.en as LanguagePack);
}

/** Whether a public tool page exists at this path in this language. */
export function languageHasPublicPage(language: LanguageCode, path: string) {
  return languagePages[language].includes(path);
}

i18n.use(initReactI18next).init({
  resources: {
    en: { translation: translationsEn },
  },
  lng: "en",
  fallbackLng: "en",
  interpolation: {
    escapeValue: false,
  },
});

const LANGUAGE_STORAGE_KEY = "language";
const DEFAULT_LANGUAGE: LanguageCode = "en";

type LanguageContextValue = {
  language: LanguageCode;
  setLanguage: (language: LanguageCode) => void;
};

const LanguageContext = createContext<LanguageContextValue>({
  language: DEFAULT_LANGUAGE,
  setLanguage: () => {},
});

export function LanguageProvider({ children }: { children: React.ReactNode }) {
  const location = useLocation();
  const derivedLanguage = useMemo<LanguageCode>(() => {
    const fromPath = getLanguageFromPath(location.pathname);
    return fromPath ?? DEFAULT_LANGUAGE;
  }, [location.pathname]);

  const [language, setLanguageState] = useState<LanguageCode>(() =>
    isLanguageLoaded(derivedLanguage) ? derivedLanguage : DEFAULT_LANGUAGE,
  );

  // Follow the URL's language once its cards and text have loaded.
  useEffect(() => {
    if (language === derivedLanguage) return;
    let cancelled = false;
    loadLanguage(derivedLanguage).then(
      () => {
        if (!cancelled) setLanguageState(derivedLanguage);
      },
      () => {
        // Couldn't load it (offline?): stay on the current language.
      },
    );
    return () => {
      cancelled = true;
    };
  }, [derivedLanguage, language]);

  useEffect(() => {
    localStorage.setItem(LANGUAGE_STORAGE_KEY, language);
    if (i18n.language !== language) {
      void i18n.changeLanguage(language);
    }
  }, [language]);

  const setLanguage = (nextLanguage: LanguageCode) => {
    if (isLanguageLoaded(nextLanguage)) {
      setLanguageState(nextLanguage);
      return;
    }
    loadLanguage(nextLanguage).then(
      () => setLanguageState(nextLanguage),
      () => {},
    );
  };

  const value = useMemo(
    () => ({
      language,
      setLanguage,
    }),
    [language],
  );

  return (
    <LanguageContext.Provider value={value}>
      {children}
    </LanguageContext.Provider>
  );
}

export function useLanguage() {
  return useContext(LanguageContext);
}

export function getLanguageFromPath(pathname: string): LanguageCode | null {
  if (!pathname) return null;
  const trimmed = pathname.trim();
  if (trimmed === "/de" || trimmed.startsWith("/de/")) return "de";
  if (trimmed === "/nl" || trimmed.startsWith("/nl/")) return "nl";
  if (trimmed === "/es" || trimmed.startsWith("/es/")) return "es";
  if (trimmed === "/ru" || trimmed.startsWith("/ru/")) return "ru";
  if (trimmed === "/en" || trimmed.startsWith("/en/")) return "en";
  return null;
}

export function stripLanguagePrefix(pathname: string) {
  if (!pathname) return "/";
  const trimmed = pathname.trim();
  if (
    trimmed === "/de" ||
    trimmed === "/en" ||
    trimmed === "/nl" ||
    trimmed === "/es" ||
    trimmed === "/ru"
  )
    return "/";
  if (trimmed.startsWith("/de/")) return `/${trimmed.slice(4)}`;
  if (trimmed.startsWith("/nl/")) return `/${trimmed.slice(4)}`;
  if (trimmed.startsWith("/es/")) return `/${trimmed.slice(4)}`;
  if (trimmed.startsWith("/ru/")) return `/${trimmed.slice(4)}`;
  if (trimmed.startsWith("/en/")) return `/${trimmed.slice(4)}`;
  return trimmed;
}

export function withLanguagePrefix(
  pathname: string,
  language: LanguageCode,
  options: { forcePrefix?: boolean } = {},
) {
  const normalized = pathname.startsWith("/") ? pathname : `/${pathname}`;
  if (
    language !== "de" &&
    language !== "nl" &&
    language !== "es" &&
    language !== "ru" &&
    !options.forcePrefix
  ) {
    return stripLanguagePrefix(normalized);
  }
  const stripped = stripLanguagePrefix(normalized);
  return stripped === "/" ? `/${language}` : `/${language}${stripped}`;
}

/** Cards for a language, or English until that language has loaded. */
export function getServiceCardsForLanguage(language: LanguageCode) {
  return packFor(language).cards;
}

export function useServiceCards() {
  const { language } = useLanguage();
  return useMemo(() => getServiceCardsForLanguage(language), [language]);
}

export function getPageDescriptionsForLanguage(language: LanguageCode) {
  return packFor(language).translations.pages;
}

export function usePageDescriptions() {
  const { language } = useLanguage();
  return useMemo(() => getPageDescriptionsForLanguage(language), [language]);
}
