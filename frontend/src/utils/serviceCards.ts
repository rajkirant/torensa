export type Faq = {
  q: string;
  a: string;
};

export type ServiceCardConfig = {
  id: string;
  component?: string;
  name: string;
  title: string;
  description: string;
  path: string;
  ctaLabel: string;
  offlineEnabled: boolean;
  isActive?: boolean;
  authRequired?: boolean;
  categoryId?: string;
  /** Tools to list first under "Related tools", by id. */
  relatedIds?: string[];
  keywords?: string[];
  detailedDescription?: string;
  advancedOptionsEnabled?: boolean;
  aiPowered?: boolean;
  howTo?: string[];
  useCases?: string[];
  tips?: string[];
  limits?: string[];
  privacy?: string;
  faqs?: Faq[];
  showAds?: boolean;
  /**
   * Extra routes under the tool's path that render the same page, such as
   * "nz" and "week/:week" for the Scam Trend Tracker.
   */
  subPaths?: string[];
};

type ActiveFlag = {
  isActive?: boolean;
};

export function isCardActive(card: ActiveFlag) {
  return card?.isActive !== false;
}

export function getActiveServiceCards(cards: ServiceCardConfig[]) {
  return cards.filter(isCardActive);
}

export function getServiceCardsWithComponent(cards: ServiceCardConfig[]) {
  return cards.filter(
    (card): card is ServiceCardConfig & { component: string } =>
      typeof card.component === "string" && card.component.trim().length > 0,
  );
}

export function findServiceCardByPath(
  cards: ServiceCardConfig[],
  path: string,
) {
  const normalize = (value: string) => {
    const trimmed = (value || "").trim();
    if (trimmed.length > 1 && trimmed.endsWith("/")) {
      return trimmed.slice(0, -1);
    }
    return trimmed;
  };

  const target = normalize(path);
  if (!target) return undefined;

  const exact = cards.find((card) => normalize(card.path) === target);
  if (exact) return exact;

  return cards.find((card) => target.endsWith(normalize(card.path)));
}

const RELATED_MAX = 6;
const RELATED_MIN = 4;

/**
 * Tools to link from a tool page: public tools from the same category first,
 * topped up from the rest of the list when the category is small.
 * scripts/prerender.mjs picks them the same way for the static HTML.
 */
export function getRelatedServiceCards(
  cards: ServiceCardConfig[],
  current: ServiceCardConfig,
) {
  const candidates = getActiveServiceCards(cards).filter(
    (card) => card.id !== current.id && !card.authRequired,
  );
  const pinned = (current.relatedIds ?? [])
    .map((id) => candidates.find((card) => card.id === id))
    .filter((card): card is ServiceCardConfig => Boolean(card));
  const sameCategory = candidates.filter(
    (card) =>
      Boolean(card.categoryId) &&
      card.categoryId === current.categoryId &&
      !pinned.includes(card),
  );
  const related = [...pinned, ...sameCategory].slice(0, RELATED_MAX);
  if (related.length < RELATED_MIN) {
    for (const card of candidates) {
      if (related.length >= RELATED_MIN) break;
      if (!related.includes(card)) related.push(card);
    }
  }
  return related;
}

export function getServiceCardsByCategory(
  cards: ServiceCardConfig[],
  categoryId: string,
) {
  if (categoryId === "all") return cards;
  return cards.filter((card) => card.categoryId === categoryId);
}

export function getOfflineServiceCards(cards: ServiceCardConfig[]) {
  return cards.filter((card) => card.offlineEnabled);
}
