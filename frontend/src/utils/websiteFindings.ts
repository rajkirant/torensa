import i18n from "i18next";

const K = "tools.websiteFindings.";

/**
 * The website checker's server writes its findings in English. These match
 * each sentence and show it in the page's language; a sentence without a
 * match stays as the server wrote it.
 */
/** "The domain" or "The destination site (example.com)" in the page's language. */
function site(subject: string): string {
  const target = subject.match(/\((.+)\)$/)?.[1];
  return target
    ? i18n.t(K + "destination", { domain: target })
    : i18n.t(K + "domain");
}

const FINDINGS: [RegExp, (m: string[]) => string][] = [
  [/^The link uses a bare IP address/, () => i18n.t(K + "bareIp")],
  [
    /^(.+) was registered only (\d+) days ago/,
    (m) => i18n.t(K + "veryNew", { site: site(m[1]), n: m[2] }),
  ],
  [
    /^(.+) is young: registered (\d+) days ago/,
    (m) => i18n.t(K + "young", { site: site(m[1]), n: m[2] }),
  ],
  [
    /^(.+) has existed for about (\d+) years/,
    (m) => i18n.t(K + "old", { site: site(m[1]), n: m[2] }),
  ],
  [
    /^(.+) is about (\d+) months old/,
    (m) => i18n.t(K + "months", { site: site(m[1]), n: m[2] }),
  ],
  [
    /^Registration details for (.+) are hidden or unavailable/,
    (m) => i18n.t(K + "hidden", { site: site(m[1]) }),
  ],
  [
    /^(.+) is linked from many established websites: Domain Rating ([\d.]+) of 100/,
    (m) => i18n.t(K + "manyLinks", { site: site(m[1]), dr: m[2] }),
  ],
  [
    /^(.+) has some links from other websites: Domain Rating ([\d.]+) of 100/,
    (m) => i18n.t(K + "someLinks", { site: site(m[1]), dr: m[2] }),
  ],
  [
    /^Few or no other websites link to (.+): Domain Rating ([\d.]+) of 100/,
    (m) => i18n.t(K + "fewLinks", { site: site(m[1]), dr: m[2] }),
  ],
  [
    /^The address mentions "(.+)" but is not one of its official sites \((.+)\)/,
    (m) => i18n.t(K + "brand", { brand: m[1], sites: m[2] }),
  ],
  [/^The address uses special characters/, () => i18n.t(K + "punycode")],
  [/^The address is unusually long/, () => i18n.t(K + "longAddress")],
  [
    /^The \.(.+) ending is cheap/,
    (m) => i18n.t(K + "cheapEnding", { ending: m[1] }),
  ],
  [/^This is a link shortener/, () => i18n.t(K + "shortener")],
  [/^The connection is encrypted/, () => i18n.t(K + "https")],
  [
    /^The security certificate was issued in the last week/,
    () => i18n.t(K + "newCert"),
  ],
  [/^No valid HTTPS certificate/, () => i18n.t(K + "noCert")],
  [
    /^The link sends you to a different site: (.+)\.$/,
    (m) => i18n.t(K + "redirect", { site: m[1] }),
  ],
  [/^The domain has no email \(MX\) records/, () => i18n.t(K + "noMx")],
  [/^The domain publishes email anti-spoofing/, () => i18n.t(K + "spf")],
];

export function translateFinding(text: string): string {
  if (i18n.language === "en") return text;
  for (const [pattern, translate] of FINDINGS) {
    const match = text.match(pattern);
    if (match) return translate(match);
  }
  return text;
}
