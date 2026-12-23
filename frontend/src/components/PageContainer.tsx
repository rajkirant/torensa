import React, {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import Card from "@mui/material/Card";
import CardContent from "@mui/material/CardContent";
import Typography from "@mui/material/Typography";
import Stack from "@mui/material/Stack";
import Checkbox from "@mui/material/Checkbox";
import FormControlLabel from "@mui/material/FormControlLabel";
import Box from "@mui/material/Box";
import Divider from "@mui/material/Divider";
import Accordion from "@mui/material/Accordion";
import AccordionSummary from "@mui/material/AccordionSummary";
import AccordionDetails from "@mui/material/AccordionDetails";
import ExpandMoreIcon from "@mui/icons-material/ExpandMore";
import { Link as RouterLink, useLocation } from "react-router-dom";
import FavoriteIcon from "@mui/icons-material/Favorite";
import Button from "@mui/material/Button";
import { alpha, useTheme } from "@mui/material/styles";
import { useServiceCards, stripLanguagePrefix, withLanguagePrefix, useLanguage } from "../utils/language";
import OfflineChip from "./chips/OfflineChip";
import AiPoweredChip from "./chips/AiPoweredChip";
import BackButton from "./buttons/BackButton";
import {
  type ServiceCardConfig,
  findServiceCardByPath,
  getRelatedServiceCards,
} from "../utils/serviceCards";
import { useTranslation } from "react-i18next";
import ReviewSection from "./ReviewSection";
import { guidesForTool } from "../utils/guides";

// Adsterra banner disabled.
// function HighPerformanceAd() {
//   const containerRef = useRef<HTMLDivElement | null>(null);
//
//   useEffect(() => {
//     const container = containerRef.current;
//     if (!container) return;
//
//     container.innerHTML = "";
//
//     const optionsScript = document.createElement("script");
//     optionsScript.type = "text/javascript";
//     optionsScript.text =
//       "atOptions = { 'key' : '839c1185dae2e1af9bbc18047cea051a', 'format' : 'iframe', 'height' : 60, 'width' : 468, 'params' : {} };";
//
//     const invokeScript = document.createElement("script");
//     invokeScript.type = "text/javascript";
//     invokeScript.src =
//       "https://www.highperformanceformat.com/839c1185dae2e1af9bbc18047cea051a/invoke.js";
//     invokeScript.async = true;
//
//     container.appendChild(optionsScript);
//     container.appendChild(invokeScript);
//
//     return () => {
//       container.innerHTML = "";
//     };
//   }, []);
//
//   return (
//     <Box
//       ref={containerRef}
//       sx={{
//         display: "flex",
//         justifyContent: "center",
//         alignItems: "center",
//         minHeight: 60,
//         width: "100%",
//         overflow: "hidden",
//       }}
//     />
//   );
// }

type PageContainerProps = {
  children: React.ReactNode;
  maxWidth?: number;
  /** Heading and intro in place of the tool card's, for a tool's sub-pages. */
  title?: React.ReactNode;
  description?: React.ReactNode;
  /** Show the tool's how-to steps and FAQs (default true). */
  showGuide?: boolean;
};

type PageOptionsContextValue = {
  showAdvancedOptions: boolean;
  setShowAdvancedOptions: (value: boolean) => void;
  advancedOptionsEnabled: boolean;
};

const PageOptionsContext = createContext<PageOptionsContextValue>({
  showAdvancedOptions: false,
  setShowAdvancedOptions: () => {},
  advancedOptionsEnabled: false,
});

export function usePageOptions() {
  return useContext(PageOptionsContext);
}

export default function PageContainer({
  children,
  maxWidth = 1100,
  title: titleOverride,
  description: descriptionOverride,
  showGuide = true,
}: PageContainerProps) {
  const { t } = useTranslation();
  const location = useLocation();
  const currentPath = location.pathname;
  const serviceCards = useServiceCards();
  const muiTheme = useTheme();
  const { language } = useLanguage();
  const donatePath = withLanguagePrefix("/donate", language);

  const strippedPath = stripLanguagePrefix(currentPath);
  // A sub-page (such as /scam-trends/nz) belongs to the tool it sits under.
  const meta =
    findServiceCardByPath(serviceCards as ServiceCardConfig[], strippedPath) ??
    (serviceCards as ServiceCardConfig[]).find(
      (card) =>
        Boolean(card.subPaths?.length) &&
        strippedPath.startsWith(`${card.path.replace(/\/+$/, "")}/`),
    );

  const title = titleOverride ?? meta?.name;
  const advancedOptionsEnabled = Boolean(meta?.advancedOptionsEnabled);
  const relatedTools = useMemo(
    () =>
      meta
        ? getRelatedServiceCards(serviceCards as ServiceCardConfig[], meta)
        : [],
    [meta, serviceCards],
  );
  const [showAdvancedOptions, setShowAdvancedOptions] = useState(false);

  useEffect(() => {
    setShowAdvancedOptions(false);
  }, [currentPath, advancedOptionsEnabled]);

  return (
    <>
      <Card
        sx={{
          maxWidth,
          mx: "auto",
          mt: 6,
          borderRadius: 2,
          backgroundColor: "rgba(255,255,255,0.04)",
          border: "1px solid rgba(255,255,255,0.08)",
          boxShadow: "0 8px 30px rgba(0,0,0,0.35)",
          transition: "all 0.2s ease-in-out",
        }}
      >
        <CardContent sx={{ p: { xs: 3, sm: 4 } }}>
          <Stack spacing={3}>
            <Typography
              component="h1"
              variant="h5"
              fontWeight={700}
              sx={{
                display: "flex",
                alignItems: "center",
                width: "100%",
                flexWrap: { xs: "wrap", sm: "nowrap" },
                rowGap: { xs: 1, sm: 0 },
              }}
            >
              {title}

              {advancedOptionsEnabled && (
                <FormControlLabel
                  control={
                    <Checkbox
                      checked={showAdvancedOptions}
                      onChange={(e) => setShowAdvancedOptions(e.target.checked)}
                    />
                  }
                  label={t("tool.showAdvanced")}
                  sx={{
                    ml: { xs: 0, sm: "auto" },
                    mr: { xs: 0, sm: 1 },
                    width: { xs: "100%", sm: "auto" },
                    order: { xs: 2, sm: 0 },
                  }}
                />
              )}

              {meta?.offlineEnabled && (
                <OfflineChip
                  sx={{
                    ml: {
                      xs: "auto",
                      sm: advancedOptionsEnabled ? 0 : "auto",
                    },
                    order: { xs: 1, sm: 0 },
                  }}
                />
              )}

              {meta?.aiPowered && (
                <AiPoweredChip
                  sx={{
                    ml: {
                      xs: meta?.offlineEnabled ? 0 : "auto",
                      sm:
                        advancedOptionsEnabled || meta?.offlineEnabled
                          ? 0
                          : "auto",
                    },
                    order: { xs: 1, sm: 0 },
                  }}
                />
              )}
            </Typography>
            <Typography variant="body2" color="text.secondary">
              {descriptionOverride ?? meta?.detailedDescription}
            </Typography>
            {/* {meta?.showAds !== false && <HighPerformanceAd />} */}
            <PageOptionsContext.Provider
              value={{
                showAdvancedOptions,
                setShowAdvancedOptions,
                advancedOptionsEnabled,
              }}
            >
              {children}
            </PageOptionsContext.Provider>
            {showGuide && (meta?.howTo?.length || meta?.faqs?.length) && (
              <Box
                component="section"
                sx={{ mt: 2 }}
                aria-label={t("tool.howToUse")}
              >
                <Divider sx={{ mb: 3, opacity: 0.2 }} />

                {meta?.howTo && meta.howTo.length > 0 && (
                  <Box sx={{ mb: 4 }}>
                    <Typography
                      variant="h6"
                      fontWeight={700}
                      gutterBottom
                      sx={{ fontSize: "1rem", letterSpacing: 0.3 }}
                    >
                      {t("tool.howToUse")}
                    </Typography>
                    <Box
                      component="ol"
                      sx={{
                        m: 0,
                        pl: "1.4em",
                        display: "flex",
                        flexDirection: "column",
                        gap: 1,
                      }}
                    >
                      {(meta.howTo as string[]).map((step, i) => (
                        <Typography
                          key={i}
                          component="li"
                          variant="body2"
                          color="text.secondary"
                          sx={{ lineHeight: 1.7 }}
                        >
                          {step}
                        </Typography>
                      ))}
                    </Box>
                  </Box>
                )}

                {(
                  [
                    ["tool.useCases", meta?.useCases],
                    ["tool.tips", meta?.tips],
                    ["tool.limits", meta?.limits],
                  ] as [string, string[] | undefined][]
                )
                  .filter(([, items]) => items && items.length > 0)
                  .map(([key, items]) => (
                    <Box key={key} sx={{ mb: 4 }}>
                      <Typography
                        variant="h6"
                        component="h2"
                        fontWeight={700}
                        gutterBottom
                        sx={{ fontSize: "1rem", letterSpacing: 0.3 }}
                      >
                        {t(key)}
                      </Typography>
                      <Box
                        component="ul"
                        sx={{ m: 0, pl: "1.4em", display: "flex", flexDirection: "column", gap: 1 }}
                      >
                        {items!.map((item, i) => (
                          <Typography
                            key={i}
                            component="li"
                            variant="body2"
                            color="text.secondary"
                            sx={{ lineHeight: 1.7 }}
                          >
                            {item}
                          </Typography>
                        ))}
                      </Box>
                    </Box>
                  ))}

                {meta?.privacy && (
                  <Box sx={{ mb: 4 }}>
                    <Typography
                      variant="h6"
                      component="h2"
                      fontWeight={700}
                      gutterBottom
                      sx={{ fontSize: "1rem", letterSpacing: 0.3 }}
                    >
                      {t("tool.privacy")}
                    </Typography>
                    <Typography variant="body2" color="text.secondary" sx={{ lineHeight: 1.7 }}>
                      {meta.privacy}
                    </Typography>
                  </Box>
                )}

                {meta?.faqs && meta.faqs.length > 0 && (
                  <Box>
                    <Typography
                      variant="h6"
                      fontWeight={700}
                      gutterBottom
                      sx={{ fontSize: "1rem", letterSpacing: 0.3, mb: 1.5 }}
                    >
                      {t("tool.faqs")}
                    </Typography>
                    {(meta.faqs as { q: string; a: string }[]).map((faq, i) => (
                      <Accordion
                        key={i}
                        disableGutters
                        elevation={0}
                        sx={{
                          background: "transparent",
                          border: "none",
                          borderBottom: "1px solid rgba(255,255,255,0.07)",
                          "&:before": { display: "none" },
                          "&:last-child": { borderBottom: "none" },
                        }}
                      >
                        <AccordionSummary
                          expandIcon={
                            <ExpandMoreIcon
                              sx={{ fontSize: 18, opacity: 0.6 }}
                            />
                          }
                          sx={{ px: 0, minHeight: 44 }}
                        >
                          <Typography variant="body2" fontWeight={600}>
                            {faq.q}
                          </Typography>
                        </AccordionSummary>
                        <AccordionDetails sx={{ px: 0, pt: 0, pb: 1.5 }}>
                          <Typography
                            variant="body2"
                            color="text.secondary"
                            sx={{ lineHeight: 1.75 }}
                          >
                            {faq.a}
                          </Typography>
                        </AccordionDetails>
                      </Accordion>
                    ))}
                  </Box>
                )}
              </Box>
            )}
            {language === "en" && guidesForTool(meta?.id).length > 0 && (
              <Box component="aside" aria-label="Guides" sx={{ mb: 3 }}>
                <Typography
                  variant="h6"
                  component="h2"
                  fontWeight={700}
                  gutterBottom
                  sx={{ fontSize: "1rem", letterSpacing: 0.3, mb: 1 }}
                >
                  Read the guide
                </Typography>
                {guidesForTool(meta?.id).map((guide) => (
                  <Typography key={guide.slug} variant="body2" sx={{ mb: 0.5 }}>
                    <Box
                      component={RouterLink}
                      to={`/guides/${guide.slug}`}
                      sx={{ color: "primary.main", fontWeight: 600 }}
                    >
                      {guide.h1}
                    </Box>
                    {` (${guide.readMinutes} min read)`}
                  </Typography>
                ))}
              </Box>
            )}
            {relatedTools.length > 0 && (
              <Box component="nav" aria-label={t("tool.relatedTools")}>
                <Typography
                  variant="h6"
                  component="h2"
                  fontWeight={700}
                  gutterBottom
                  sx={{ fontSize: "1rem", letterSpacing: 0.3, mb: 1.5 }}
                >
                  {t("tool.relatedTools")}
                </Typography>
                <Box
                  sx={{
                    display: "grid",
                    gridTemplateColumns: {
                      xs: "1fr",
                      sm: "1fr 1fr",
                      md: "1fr 1fr 1fr",
                    },
                    gap: 1.5,
                  }}
                >
                  {relatedTools.map((tool) => (
                    <Box
                      key={tool.id}
                      component={RouterLink}
                      to={withLanguagePrefix(tool.path, language)}
                      sx={{
                        display: "block",
                        p: 1.5,
                        borderRadius: 2,
                        border: "1px solid",
                        borderColor: "divider",
                        color: "inherit",
                        textDecoration: "none",
                        transition: "border-color 0.2s ease, background 0.2s ease",
                        "&:hover": {
                          borderColor: "primary.main",
                          background: alpha(muiTheme.palette.primary.main, 0.06),
                        },
                      }}
                    >
                      <Typography variant="body2" fontWeight={700}>
                        {tool.name}
                      </Typography>
                      <Typography
                        variant="caption"
                        color="text.secondary"
                        sx={{
                          display: "-webkit-box",
                          WebkitLineClamp: 2,
                          WebkitBoxOrient: "vertical",
                          overflow: "hidden",
                        }}
                      >
                        {tool.description}
                      </Typography>
                    </Box>
                  ))}
                </Box>
              </Box>
            )}
            {meta && (
              <ReviewSection toolPath={stripLanguagePrefix(currentPath)} />
            )}
            {stripLanguagePrefix(currentPath) !== "/donate" && (
              <Box
                sx={{
                  mt: 1,
                  p: 2,
                  borderRadius: 2,
                  display: "flex",
                  flexDirection: { xs: "column", sm: "row" },
                  alignItems: { xs: "stretch", sm: "center" },
                  justifyContent: "space-between",
                  gap: 1.5,
                  background: alpha(muiTheme.palette.error.main, 0.08),
                  border: `1px solid ${alpha(muiTheme.palette.error.main, 0.25)}`,
                }}
              >
                <Box sx={{ display: "flex", alignItems: "center", gap: 1.2 }}>
                  <FavoriteIcon sx={{ color: muiTheme.palette.error.main }} />
                  <Box>
                    <Typography variant="body2" fontWeight={700}>
                      Enjoying Torensa?
                    </Typography>
                    <Typography variant="caption" color="text.secondary">
                      A one-time donation keeps these tools free and ad-light for everyone.
                    </Typography>
                  </Box>
                </Box>
                <Button
                  component={RouterLink}
                  to={donatePath}
                  variant="contained"
                  color="error"
                  startIcon={<FavoriteIcon />}
                  sx={{ borderRadius: "10px", fontWeight: 800, whiteSpace: "nowrap" }}
                >
                  Donate
                </Button>
              </Box>
            )}
            <Stack direction="row" justifyContent="flex-end">
              <BackButton />
            </Stack>
          </Stack>
        </CardContent>
      </Card>
    </>
  );
}
