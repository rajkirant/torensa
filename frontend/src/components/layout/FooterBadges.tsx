import { Theme } from "@mui/material/styles";

import { footerBadgesRow, footerLinkStyle } from "../../styles/appStyles";

type FooterBadgesProps = {
  theme: Theme;
};

// Stays visible: directories that list Torensa can check for their badge.
export default function FooterBadges({ theme }: FooterBadgesProps) {
  return (
    <div style={footerBadgesRow}>
      <a
        href="https://twelve.tools"
        target="_blank"
        rel="noopener noreferrer"
        style={footerLinkStyle(theme)}
        aria-label="Torensa featured on Twelve Tools"
      >
        <img
          src="https://twelve.tools/badge0-white.svg"
          alt="Featured on Twelve Tools"
          width={148}
          height={40}
          loading="lazy"
        />
      </a>
    </div>
  );
}
