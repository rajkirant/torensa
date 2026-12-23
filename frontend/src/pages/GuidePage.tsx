import { useParams, Link as RouterLink } from "react-router-dom";
import { Helmet } from "react-helmet-async";

import Box from "@mui/material/Box";
import Breadcrumbs from "@mui/material/Breadcrumbs";
import Button from "@mui/material/Button";
import Card from "@mui/material/Card";
import CardContent from "@mui/material/CardContent";
import Divider from "@mui/material/Divider";
import Link from "@mui/material/Link";
import Paper from "@mui/material/Paper";
import Table from "@mui/material/Table";
import TableBody from "@mui/material/TableBody";
import TableCell from "@mui/material/TableCell";
import TableContainer from "@mui/material/TableContainer";
import TableHead from "@mui/material/TableHead";
import TableRow from "@mui/material/TableRow";
import Typography from "@mui/material/Typography";
import ArrowForwardIcon from "@mui/icons-material/ArrowForward";

import GuideText from "../components/guides/GuideText";
import NotFound from "./NotFound";
import seo from "../metadata/seo.json";
import serviceCards from "../metadata/serviceCards.json";
import { findGuide, guides, type GuideBlock } from "../utils/guides";

type Card = { id: string; name: string; path: string; description: string };
const cardsById = new Map((serviceCards as Card[]).map((card) => [card.id, card]));

function formatDate(iso: string) {
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-NZ", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
}

function Block({ block }: { block: GuideBlock }) {
  switch (block.type) {
    case "h2":
      return (
        <Typography variant="h5" component="h2" sx={{ fontWeight: 700, mt: 4, mb: 1.5 }}>
          {block.text}
        </Typography>
      );
    case "h3":
      return (
        <Typography variant="h6" component="h3" sx={{ fontWeight: 700, mt: 3, mb: 1 }}>
          {block.text}
        </Typography>
      );
    case "p":
      return (
        <Typography sx={{ mb: 2, lineHeight: 1.75 }}>
          <GuideText text={block.text} />
        </Typography>
      );
    case "ul":
    case "ol":
      return (
        <Box component={block.type} sx={{ pl: 3, mb: 2, "& li": { mb: 1, lineHeight: 1.7 } }}>
          {block.items.map((item, i) => (
            <li key={i}>
              <GuideText text={item} />
            </li>
          ))}
        </Box>
      );
    case "table":
      return (
        <TableContainer component={Paper} variant="outlined" sx={{ mb: 3, borderRadius: 2 }}>
          <Table size="small">
            <TableHead>
              <TableRow>
                {block.head.map((cell) => (
                  <TableCell key={cell} sx={{ fontWeight: 700 }}>
                    {cell}
                  </TableCell>
                ))}
              </TableRow>
            </TableHead>
            <TableBody>
              {block.rows.map((row, i) => (
                <TableRow key={i}>
                  {row.map((cell, j) => (
                    <TableCell key={j} sx={{ verticalAlign: "top" }}>
                      <GuideText text={cell} />
                    </TableCell>
                  ))}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>
      );
    case "tool": {
      const card = cardsById.get(block.toolId);
      if (!card) return null;
      return (
        <Paper
          variant="outlined"
          sx={{ p: 2.5, my: 3, borderRadius: 2, borderColor: "primary.main", display: "flex", gap: 2, alignItems: { sm: "center" }, flexDirection: { xs: "column", sm: "row" } }}
        >
          <Typography variant="body2" sx={{ flex: 1 }}>
            {block.text}
          </Typography>
          <Button component={RouterLink} to={card.path} variant="contained" endIcon={<ArrowForwardIcon />} sx={{ textTransform: "none", fontWeight: 600, whiteSpace: "nowrap" }}>
            Open {card.name}
          </Button>
        </Paper>
      );
    }
    default:
      return null;
  }
}

export default function GuidePage() {
  const { slug } = useParams();
  const guide = findGuide(slug);
  if (!guide) return <NotFound />;

  const url = `${seo.siteUrl}/guides/${guide.slug}`;
  const tools = guide.toolIds.map((id) => cardsById.get(id)).filter(Boolean) as Card[];
  const others = guides.filter((g) => g.slug !== guide.slug);
  const jsonLd = [
    {
      "@context": "https://schema.org",
      "@type": "Article",
      headline: guide.h1,
      description: guide.description,
      datePublished: guide.updated,
      dateModified: guide.updated,
      mainEntityOfPage: url,
      inLanguage: "en",
      author: { "@type": "Organization", name: "Torensa", url: seo.siteUrl },
      publisher: { "@type": "Organization", name: "Torensa", logo: { "@type": "ImageObject", url: `${seo.siteUrl}/favicon.svg` } },
    },
    {
      "@context": "https://schema.org",
      "@type": "FAQPage",
      mainEntity: guide.faqs.map((faq) => ({ "@type": "Question", name: faq.q, acceptedAnswer: { "@type": "Answer", text: faq.a } })),
    },
    {
      "@context": "https://schema.org",
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "Home", item: `${seo.siteUrl}/` },
        { "@type": "ListItem", position: 2, name: "Guides", item: `${seo.siteUrl}/guides` },
        { "@type": "ListItem", position: 3, name: guide.h1, item: url },
      ],
    },
  ];

  return (
    <>
      <Helmet>
        <html lang="en" />
        <title>{`${guide.title} | Torensa`}</title>
        <meta name="description" content={guide.description} />
        <link rel="canonical" href={url} />
        <meta property="og:type" content="article" />
        <meta property="og:title" content={guide.title} />
        <meta property="og:description" content={guide.description} />
        <meta property="og:url" content={url} />
        <meta property="og:image" content={`${seo.siteUrl}${seo.ogImage}`} />
        <script type="application/ld+json">{JSON.stringify(jsonLd)}</script>
      </Helmet>
      <Card sx={{ maxWidth: 860, mx: "auto", mt: 6, borderRadius: 2 }}>
        <CardContent component="article" sx={{ p: { xs: 3, sm: 5 } }}>
          <Breadcrumbs sx={{ mb: 2, fontSize: 14 }}>
            <Link component={RouterLink} to="/" underline="hover" color="inherit">
              Home
            </Link>
            <Link component={RouterLink} to="/guides" underline="hover" color="inherit">
              Guides
            </Link>
            <Typography color="text.primary" sx={{ fontSize: 14 }}>
              {guide.h1}
            </Typography>
          </Breadcrumbs>
          <Typography variant="h3" component="h1" sx={{ fontWeight: 800, fontSize: { xs: 30, sm: 40 }, mb: 1.5 }}>
            {guide.h1}
          </Typography>
          <Typography variant="body2" color="text.secondary" sx={{ mb: 3 }}>
            Updated {formatDate(guide.updated)} · {guide.readMinutes} min read · By the Torensa team
          </Typography>
          <Typography sx={{ fontSize: 18, lineHeight: 1.75, mb: 2 }}>
            <GuideText text={guide.intro} />
          </Typography>

          {guide.blocks.map((block, i) => (
            <Block key={i} block={block} />
          ))}

          <Typography variant="h5" component="h2" sx={{ fontWeight: 700, mt: 5, mb: 1.5 }}>
            Frequently asked questions
          </Typography>
          {guide.faqs.map((faq) => (
            <Box key={faq.q} sx={{ mb: 2 }}>
              <Typography component="h3" sx={{ fontWeight: 700, mb: 0.5 }}>
                {faq.q}
              </Typography>
              <Typography sx={{ lineHeight: 1.7 }}>{faq.a}</Typography>
            </Box>
          ))}

          <Divider sx={{ my: 4 }} />
          <Typography variant="h6" component="h2" sx={{ fontWeight: 700, mb: 1 }}>
            Tools mentioned in this guide
          </Typography>
          <Box component="ul" sx={{ pl: 3, mb: 3 }}>
            {tools.map((card) => (
              <li key={card.id}>
                <Link component={RouterLink} to={card.path}>
                  {card.name}
                </Link>
                : {card.description}
              </li>
            ))}
          </Box>

          <Typography variant="h6" component="h2" sx={{ fontWeight: 700, mb: 1 }}>
            Sources
          </Typography>
          <Box component="ul" sx={{ pl: 3, mb: 3, "& li": { mb: 0.5 } }}>
            {guide.sources.map((source) => (
              <li key={source.url}>
                <Link href={source.url} target="_blank" rel="noopener noreferrer">
                  {source.label}
                </Link>
              </li>
            ))}
          </Box>

          {others.length > 0 && (
            <>
              <Typography variant="h6" component="h2" sx={{ fontWeight: 700, mb: 1 }}>
                More guides
              </Typography>
              <Box component="ul" sx={{ pl: 3 }}>
                {others.map((g) => (
                  <li key={g.slug}>
                    <Link component={RouterLink} to={`/guides/${g.slug}`}>
                      {g.h1}
                    </Link>
                  </li>
                ))}
              </Box>
            </>
          )}
        </CardContent>
      </Card>
    </>
  );
}
