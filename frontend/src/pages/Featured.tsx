import { Helmet } from "react-helmet-async";

import Card from "@mui/material/Card";
import CardContent from "@mui/material/CardContent";
import Typography from "@mui/material/Typography";

import seo from "../metadata/seo.json";
import bannersData from "../metadata/footerBanners.json";
import { footerAttrs, type Attrs } from "../utils/footerAttrs";

// Badges from the launch platforms and directories that list Torensa. They
// used to sit in the footer of every page; now they live here only, linked
// from the footer. scripts/prerender.mjs builds the same list into the
// static HTML, so the badges are there without JavaScript.
type Banner = {
  name: string;
  href: string;
  src: string;
  alt: string;
  width: number;
  attrs?: Attrs;
  imgAttrs?: Attrs;
};

const banners = bannersData as unknown as Banner[];

export const FEATURED_TITLE = "Featured On: Where Torensa Is Listed";
export const FEATURED_DESCRIPTION =
  "See the launch platforms and software directories where Torensa, the free collection of private browser tools, is listed, reviewed and featured.";
export const FEATURED_INTRO =
  "Torensa is a free collection of 60+ browser tools for PDFs, images, video and data. These launch platforms and software directories list it, so you can read what others say, compare it with similar tools, or leave a review.";

export default function Featured() {
  const url = `${seo.siteUrl}/featured`;
  return (
    <>
      <Helmet>
        <html lang="en" />
        <title>{`${FEATURED_TITLE} | Torensa`}</title>
        <meta name="description" content={FEATURED_DESCRIPTION} />
        <link rel="canonical" href={url} />
        <meta property="og:type" content="website" />
        <meta property="og:title" content={FEATURED_TITLE} />
        <meta property="og:description" content={FEATURED_DESCRIPTION} />
        <meta property="og:url" content={url} />
      </Helmet>
      <Card sx={{ maxWidth: 860, mx: "auto", mt: 6, borderRadius: 2 }}>
        <CardContent sx={{ p: { xs: 3, sm: 5 } }}>
          <Typography variant="h3" component="h1" sx={{ fontWeight: 800, fontSize: { xs: 30, sm: 40 }, mb: 1.5 }}>
            Featured on
          </Typography>
          <Typography color="text.secondary" sx={{ mb: 4, lineHeight: 1.7 }}>
            {FEATURED_INTRO}
          </Typography>
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fill, minmax(200px, 1fr))",
              gap: 20,
              alignItems: "center",
            }}
          >
            {banners.map((banner) => (
              <div key={banner.href} style={{ textAlign: "center" }}>
                <a
                  {...footerAttrs(banner.attrs, { target: "_blank", rel: "noopener" })}
                  href={banner.href}
                >
                  <img
                    {...footerAttrs(banner.imgAttrs, {
                      width: banner.width,
                      alt: banner.alt,
                      loading: "lazy",
                    })}
                    src={banner.src}
                    style={{ height: "auto", display: "inline-block" }}
                  />
                </a>
                <Typography variant="body2" color="text.secondary" sx={{ mt: 0.75 }}>
                  {banner.name}
                </Typography>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>
    </>
  );
}
