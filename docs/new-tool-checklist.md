# New tool checklist

What to get right every time a tool is added to Torensa. Written 27 Dec 2026 from issues found in Bing, Google Search Console and AdSense reviews.

## 1. Page text (frontend/src/metadata/serviceCards*.json)
- Add the tool to **all five files**: serviceCards.json (en), .de, .nl, .es, .ru. A language without an entry returns 404 at /<lang>/<tool> (this happened to PDF to Image in de and nl until PR #124).
- **title**: at most 60 characters, so with " | Torensa" it stays within 70. Longer titles get cut off in search results, and Bing Site Scan flags them as "Title too long" (7 warnings fixed in PR #128). Check every language, as German and Russian run longest.
- **description**: 110 to 155 characters in every language. Over 160 gets cut off; under about 70 and Google writes its own snippet.
- Fill in **detailedDescription, howTo, faqs, useCases, tips, limits and privacy** in every language. Thin pages were the main reason for AdSense's "low value content" rejections and for "Crawled - currently not indexed" in Search Console.
- Set **categoryId**, **keywords** (include the words people actually search in that language, such as "bild zuschneiden" or "recortar imagen"), **relatedIds**, **offlineEnabled** and **aiPowered** where they apply.
- No em or en dashes in copy (Raj's rule), and no invented facts. Rules, sizes or official requirements must come from official sources, with the date they were checked.
- When editing these JSON files, change only the lines you mean to. Rewriting a whole file reformats other tools' entries, and their sitemap lastmod dates then change for no reason.

## 2. Interface text (the tool's buttons, labels and messages)
- Put every visible string in translations*.json under **tools.<toolName>** in all five languages, and use it from the page with `const K = "tools.<toolName>.";` and `t(K + "key")`. `node scripts/check-translations.mjs` fails the build if a key is missing in any language.
- Reuse **tools.common** for shared words (clear, download, dropFiles). FileDropZone already uses them by default.
- Use plural keys for counts (key_one and key_other; Russian also needs key_few and key_many).
- Server messages that users see should be translated too, or kept neutral. The Website Checker's findings come from the backend in English, so its page can't be fully translated yet.
- Don't name a callback parameter `t` inside the component; it hides the translate function.
- As of 27 Dec, translated tools are: Secret Santa, Resolution Jar, Image Crop Tool, Image Compressor, Background Editor and Birthday Cake Generator. Others still show English buttons in every language.

## 3. Indexing and SEO
- **Avoid needing a login** if the tool can work without one. Tools that need a login are served noindex in every language (to-do, bulk-email, habit-tracker), so they get no search traffic.
- The page should prerender its first screen like the app does (scripts/prerender.mjs). Pages that prerender only the header (About, Donate) are slow on mobile, because the text waits for JavaScript.
- Sitemaps update and IndexNow (Bing, Yandex) is pinged automatically by the Post Frontend Deploy workflow. Google needs a manual Request indexing in Search Console for each language URL: 5 requests out of roughly 12 a day.
- If the tool solves a common problem, add or link a guide (frontend/src/metadata/guides.json). Guides list their tools in toolIds and appear on the tool page as "Read the guide".
- Optional: pin it on the homepage (homeLayout.json pinnedToolIds) while it's new.

## 4. Before merging
- `pnpm run build` (includes the translation check) and `node scripts/prerender.mjs` must pass. `npx tsc --noEmit` should show no new errors; one older EasyShare error is known.
- Open the page in headless Chrome in at least one non-English language and check the text and layout.
- Merge once tested (Raj's standing rule), then check the live page after the deploy, about 3 to 5 minutes.

## 5. After it's live
- Post it on Facebook, LinkedIn and X (standing rule), with a result screenshot and a QR code to the tool. Add it to the Peerlist schedule too.
- Product Hunt: book a launch without asking first (standing rule), and never ask for upvotes in the copy.
- Request Google indexing for the five language URLs and log them in search-console-indexing.md.
- If the tool relies on facts that change (visa rules, photo sizes, fees), set up a scheduled recheck as was done for the Transit Visa Checker.
