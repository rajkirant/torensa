import React, { startTransition } from "react";
import ReactDOM from "react-dom/client";
import { Root } from "./Root";
import { getLanguageFromPath, prepareLanguage } from "./utils/language";
import { preloadPage } from "./utils/routes";

import { registerSW } from "virtual:pwa-register";
import { syncBuildFromStaticFile } from "./utils/buildSync";

registerSW({
  immediate: true, // auto-update SW when online
});

// The static HTML from scripts/prerender.mjs stays on screen until React's
// first render replaces it. Load the page's code (and, on /de, /nl, /es and
// /ru pages, the language) first, so that render draws the whole page: the
// static content then turns into the app in one step, never into an empty
// page or a spinner, and never into English text first.
//
// The render runs as a transition, which React splits into short slices, so
// the browser can still respond to taps and scrolls while it works instead of
// freezing for the whole first render (most of the page's blocking time on
// phones). The static page stays visible until the render is ready.
const { pathname } = window.location;
const initialLanguage = getLanguageFromPath(pathname) ?? "en";
Promise.all([
  prepareLanguage(initialLanguage).catch(() => undefined),
  preloadPage(pathname),
]).then(() => {
  const root = ReactDOM.createRoot(document.getElementById("root")!);
  startTransition(() => {
    root.render(
      <React.StrictMode>
        <Root />
      </React.StrictMode>,
    );
  });
});

// Check for new build in the background; reloads the page if outdated.
void syncBuildFromStaticFile();
