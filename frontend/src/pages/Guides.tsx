import { Link as RouterLink } from "react-router-dom";
import { Helmet } from "react-helmet-async";

import Card from "@mui/material/Card";
import CardActionArea from "@mui/material/CardActionArea";
import CardContent from "@mui/material/CardContent";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";

import seo from "../metadata/seo.json";
import { guides } from "../utils/guides";

export const GUIDES_TITLE = "Guides: Scams, Travel Photos and Documents";
export const GUIDES_DESCRIPTION =
  "Practical, plain-English guides from Torensa: how to check if a website is a scam, passport photo sizes by country, and how to shrink PDFs for email.";

export default function Guides() {
  const url = `${seo.siteUrl}/guides`;
  return (
    <>
      <Helmet>
        <html lang="en" />
        <title>{`${GUIDES_TITLE} | Torensa`}</title>
        <meta name="description" content={GUIDES_DESCRIPTION} />
        <link rel="canonical" href={url} />
        <meta property="og:type" content="website" />
        <meta property="og:title" content={GUIDES_TITLE} />
        <meta property="og:description" content={GUIDES_DESCRIPTION} />
        <meta property="og:url" content={url} />
      </Helmet>
      <Card sx={{ maxWidth: 860, mx: "auto", mt: 6, borderRadius: 2 }}>
        <CardContent sx={{ p: { xs: 3, sm: 5 } }}>
          <Typography variant="h3" component="h1" sx={{ fontWeight: 800, fontSize: { xs: 30, sm: 40 }, mb: 1.5 }}>
            Guides
          </Typography>
          <Typography color="text.secondary" sx={{ mb: 4, lineHeight: 1.7 }}>
            Practical guides to the everyday problems our tools solve, written in plain English and checked against
            official sources.
          </Typography>
          <Stack spacing={2}>
            {guides.map((guide) => (
              <Card key={guide.slug} variant="outlined" sx={{ borderRadius: 2 }}>
                <CardActionArea component={RouterLink} to={`/guides/${guide.slug}`}>
                  <CardContent>
                    <Typography variant="h6" component="h2" sx={{ fontWeight: 700, mb: 0.5 }}>
                      {guide.h1}
                    </Typography>
                    <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
                      {guide.description}
                    </Typography>
                    <Typography variant="caption" color="text.secondary">
                      {guide.readMinutes} min read
                    </Typography>
                  </CardContent>
                </CardActionArea>
              </Card>
            ))}
          </Stack>
        </CardContent>
      </Card>
    </>
  );
}
