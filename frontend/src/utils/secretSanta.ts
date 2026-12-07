// Secret Santa draw and private reveal links. Everything runs in the
// browser: the draw is never sent anywhere, and each person's match travels
// only inside their own link, after the "#" (which browsers never send to a
// server).

export type SecretSantaRule = [string, string];

/** What one person's link carries. */
export type RevealData = {
  giver: string;
  receiver: string;
  event?: string;
  budget?: string;
  date?: string;
};

export const MIN_PEOPLE = 3;
export const MAX_PEOPLE = 100;
export const MAX_NAME_LENGTH = 40;

/** One name per line; blank lines dropped, spaces tidied. */
export function parseNames(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter(Boolean);
}

/** A name that appears more than once (ignoring case), if any. */
export function findDuplicate(names: string[]): string | null {
  const seen = new Set<string>();
  for (const name of names) {
    const key = name.toLocaleLowerCase();
    if (seen.has(key)) return name;
    seen.add(key);
  }
  return null;
}

function shuffled<T>(items: T[], random: () => number): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

/**
 * Picks who gives to whom: nobody draws themselves, and the two people in a
 * rule never draw each other. Returns giver -> receiver, or null when the
 * rules leave no possible draw.
 */
export function drawSecretSanta(
  names: string[],
  rules: SecretSantaRule[] = [],
  random: () => number = Math.random,
): Record<string, string> | null {
  const blocked = new Set<string>();
  for (const [a, b] of rules) {
    blocked.add(`${a}\u0000${b}`);
    blocked.add(`${b}\u0000${a}`);
  }
  const allowed = (giver: string, receiver: string) =>
    giver !== receiver && !blocked.has(`${giver}\u0000${receiver}`);

  // Random shuffles first: every valid draw is equally likely, and with a
  // few rules a valid one turns up within a handful of tries.
  for (let attempt = 0; attempt < 2000; attempt += 1) {
    const receivers = shuffled(names, random);
    if (names.every((giver, i) => allowed(giver, receivers[i]))) {
      return Object.fromEntries(names.map((giver, i) => [giver, receivers[i]]));
    }
  }

  // Many rules: search for any valid draw, most restricted giver first, with
  // a step limit so an impossible set of rules can't freeze the page.
  const options = new Map(
    names.map((giver) => [giver, names.filter((r) => allowed(giver, r))]),
  );
  const givers = shuffled(names, random).sort(
    (a, b) => options.get(a)!.length - options.get(b)!.length,
  );
  const taken = new Set<string>();
  const result: Record<string, string> = {};
  let steps = 0;
  const assign = (index: number): boolean => {
    if (index === givers.length) return true;
    if ((steps += 1) > 200_000) return false;
    const giver = givers[index];
    for (const receiver of shuffled(options.get(giver)!, random)) {
      if (taken.has(receiver)) continue;
      taken.add(receiver);
      result[giver] = receiver;
      if (assign(index + 1)) return true;
      taken.delete(receiver);
      delete result[giver];
    }
    return false;
  };
  return assign(0) ? result : null;
}

// The link hides the names from a casual glance (a WhatsApp message shows
// the whole link), so nobody sees their match by accident. It is not
// encryption: someone determined could decode it.
const MASK = "torensa-secret-santa";

function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  bytes.forEach((byte) => {
    binary += String.fromCharCode(byte);
  });
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(text: string): Uint8Array {
  const base64 = text.replace(/-/g, "+").replace(/_/g, "/");
  const binary = atob(base64 + "=".repeat((4 - (base64.length % 4)) % 4));
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

function mask(bytes: Uint8Array): Uint8Array {
  return bytes.map((byte, i) => byte ^ MASK.charCodeAt(i % MASK.length));
}

export function encodeReveal(data: RevealData): string {
  const payload: Record<string, string | number> = {
    v: 1,
    g: data.giver,
    r: data.receiver,
  };
  if (data.event) payload.e = data.event;
  if (data.budget) payload.b = data.budget;
  if (data.date) payload.d = data.date;
  return toBase64Url(mask(new TextEncoder().encode(JSON.stringify(payload))));
}

const text = (value: unknown, max: number) =>
  typeof value === "string" && value.trim() && value.length <= max
    ? value.trim()
    : undefined;

export function decodeReveal(token: string): RevealData | null {
  try {
    const json = new TextDecoder().decode(mask(fromBase64Url(token)));
    const payload = JSON.parse(json) as Record<string, unknown>;
    const giver = text(payload.g, MAX_NAME_LENGTH);
    const receiver = text(payload.r, MAX_NAME_LENGTH);
    if (payload.v !== 1 || !giver || !receiver) return null;
    return {
      giver,
      receiver,
      event: text(payload.e, 60),
      budget: text(payload.b, 30),
      date: text(payload.d, 30),
    };
  } catch {
    return null;
  }
}

/** The token in a reveal link (#s=...), if the page was opened from one. */
export function revealTokenFromHash(hash: string): string | null {
  const match = hash.match(/(?:^#|&)s=([A-Za-z0-9_-]+)/);
  return match ? match[1] : null;
}
