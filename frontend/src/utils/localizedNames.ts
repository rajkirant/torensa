import i18n from "i18next";

/** Names from the browser's own language data, in the page's language. */
function displayName(
  type: "language" | "region",
  code: string,
  fallback: string,
): string {
  if (!code || i18n.language === "en") return fallback;
  try {
    const name = new Intl.DisplayNames([i18n.language], { type }).of(code);
    if (!name || name === code) return fallback;
    return name.charAt(0).toUpperCase() + name.slice(1);
  } catch {
    return fallback;
  }
}

export const languageName = (code: string, fallback: string) =>
  displayName("language", code, fallback);

export const countryName = (code: string, fallback: string) =>
  displayName("region", code, fallback);
