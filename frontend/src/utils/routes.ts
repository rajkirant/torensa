import React, { lazy, type ComponentType } from "react";
import serviceCards from "../metadata/serviceCards.json";

import {
  type ServiceCardConfig,
  getActiveServiceCards,
  getServiceCardsWithComponent,
} from "./serviceCards";
import { stripLanguagePrefix } from "./language";

/* ===================== LAZY PAGES ===================== */

type PageModule = { default: ComponentType<any> };

/**
 * A page whose code loads on demand, like React.lazy, that can also be
 * loaded ahead of time with preload(). Once loaded it renders straight away
 * instead of suspending, so main.tsx can load the current page first and
 * React then draws the whole page in its first render, replacing the static
 * HTML in one step (no empty frame in between).
 */
export type LazyPage = ComponentType<any> & {
  preload: () => Promise<PageModule>;
};

export function lazyPage(load: () => Promise<PageModule>): LazyPage {
  let Loaded: ComponentType<any> | null = null;
  let pending: Promise<PageModule> | null = null;

  const preload = () => {
    pending ??= load().then(
      (module) => {
        Loaded = module.default;
        return module;
      },
      (error) => {
        // Let a later render try again, e.g. after a network blip.
        pending = null;
        throw error;
      },
    );
    return pending;
  };

  const Lazy = lazy(preload);

  function Page(props: Record<string, unknown>) {
    return React.createElement(Loaded ?? Lazy, props);
  }
  Page.preload = preload;
  return Page;
}

/* ===================== APP PAGES ===================== */
export const Home = lazyPage(() => import("../pages/Home"));
export const Contact = lazyPage(() => import("../pages/Contact"));
export const PrivacyPolicy = lazyPage(() => import("../pages/PrivacyPolicy"));
export const TermsOfService = lazyPage(() => import("../pages/TermsOfService"));
export const Login = lazyPage(() => import("../pages/Login"));
export const Signup = lazyPage(() => import("../pages/Signup"));
export const VerifyEmail = lazyPage(() => import("../pages/VerifyEmail"));
export const NotFound = lazyPage(() => import("../pages/NotFound"));
export const ChatbotPlans = lazyPage(() => import("../pages/Chatbot/ChatbotPlans"));
export const ChatbotWindow = lazyPage(() => import("../pages/Chatbot/ChatbotWindow"));
export const Donate = lazyPage(() => import("../pages/Donate"));
export const Guides = lazyPage(() => import("../pages/Guides"));
export const Featured = lazyPage(() => import("../pages/Featured"));
export const GuidePage = lazyPage(() => import("../pages/GuidePage"));
export const AdminDashboard = lazyPage(() => import("../pages/AdminDashboard"));

/** Routes under each language prefix that are not tools. */
export const staticRoutes: { path: string; component: LazyPage }[] = [
  { path: "", component: Home },
  { path: "about", component: Contact },
  { path: "privacy", component: PrivacyPolicy },
  { path: "terms", component: TermsOfService },
  { path: "login", component: Login },
  { path: "signup", component: Signup },
  { path: "verify-email", component: VerifyEmail },
  { path: "chatbot-plans", component: ChatbotPlans },
  { path: "donate", component: Donate },
];

/* ===================== TOOL CONFIG ===================== */
const tools = getActiveServiceCards(serviceCards as ServiceCardConfig[]);
const toolsWithComponent = getServiceCardsWithComponent(tools);

// Grab tool pages under /pages at build time.
// Exclude app-shell pages that are imported through dedicated routes.
const pageModules = import.meta.glob([
  "../pages/**/*.tsx",
  "!../pages/Home.tsx",
  "!../pages/Contact.tsx",
  "!../pages/PrivacyPolicy.tsx",
  "!../pages/TermsOfService.tsx",
  "!../pages/Login.tsx",
  "!../pages/Signup.tsx",
  "!../pages/NotFound.tsx",
  "!../pages/ProtectedRoute.tsx",
  "!../pages/Donate.tsx",
]);

function toModuleKey(component: string) {
  return `../pages/${component}.tsx`;
}

function lazyFrom(component: string): LazyPage {
  const moduleKey = toModuleKey(component);
  const importer = pageModules[moduleKey];

  if (!importer) {
    return lazyPage(async () => {
      throw new Error(
        `routes.ts: Cannot find module "${moduleKey}". ` +
          `Check serviceCards.json component="${component}" and file casing.`,
      );
    });
  }

  return lazyPage(importer as () => Promise<PageModule>);
}

/* ===================== TOOL ROUTES ===================== */
export const toolComponentMap: Record<string, LazyPage> =
  toolsWithComponent.reduce(
    (acc, tool) => {
      acc[tool.id.toLowerCase()] = lazyFrom(tool.component);
      return acc;
    },
    {} as Record<string, LazyPage>,
  );

const toolPageByPath = new Map(
  toolsWithComponent.map((tool) => [
    tool.path.replace(/\/+$/, "") || "/",
    toolComponentMap[tool.id.toLowerCase()],
  ]),
);

/** Tools with routes under their path, such as /scam-trends/nz. */
const toolsWithSubPaths = toolsWithComponent
  .filter((tool) => tool.subPaths?.length)
  .map((tool) => ({
    prefix: `${tool.path.replace(/\/+$/, "")}/`,
    page: toolComponentMap[tool.id.toLowerCase()],
  }));

/**
 * Loads the code of the page at this URL path, so the first render can draw
 * it. Resolves (never rejects) once it has loaded or failed; unknown paths
 * resolve straight away.
 */
export function preloadPage(pathname: string): Promise<void> {
  const path = stripLanguagePrefix(pathname).replace(/\/+$/, "") || "/";
  let page: LazyPage | undefined;
  if (path.startsWith("/chatbot/")) {
    page = ChatbotWindow;
  } else if (pathname === "/guides" || pathname.replace(/\/+$/, "") === "/guides") {
    page = Guides;
  } else if (pathname.replace(/\/+$/, "") === "/featured") {
    page = Featured;
  } else if (pathname.startsWith("/guides/")) {
    page = GuidePage;
  } else {
    page =
      staticRoutes.find((route) => `/${route.path}` === path)?.component ??
      toolPageByPath.get(path) ??
      toolsWithSubPaths.find((tool) => path.startsWith(tool.prefix))?.page;
  }
  if (!page) return Promise.resolve();
  return page.preload().then(
    () => undefined,
    () => undefined,
  );
}
