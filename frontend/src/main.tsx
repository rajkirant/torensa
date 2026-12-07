import React from "react";
import ReactDOM from "react-dom/client";
import { Root } from "./Root";
import { getLanguageFromPath, loadLanguage } from "./utils/language";

import { registerSW } from "virtual:pwa-register";
import { syncBuildFromStaticFile } from "./utils/buildSync";

registerSW({
  immediate: true, // auto-update SW when online
});

// A /de/, /nl/, /es/ or /ru/ page renders once its language has loaded, so it
// never flashes English. English pages render straight away.
const initialLanguage = getLanguageFromPath(window.location.pathname) ?? "en";
loadLanguage(initialLanguage)
  .catch(() => undefined)
  .then(() => {
    ReactDOM.createRoot(document.getElementById("root")!).render(
      <React.StrictMode>
        <Root />
      </React.StrictMode>,
    );
  });

// Check for new build in the background; reloads the page if outdated.
void syncBuildFromStaticFile();
