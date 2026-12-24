import bannersData from "../../metadata/footerBanners.json";
import { footerAttrs, type Attrs } from "../../utils/footerAttrs";

// Banner images shown at the bottom of the site footer (listing sites such as
// Fazier, Twelve Tools, Startup Fame, Nick Launches, PeerPush, SaaSearch,
// NexusAi, OpenHunts and AppRater),
// in one wrapping row. Edit metadata/footerBanners.json to add, remove or
// change one; scripts/prerender.mjs reads the same file for the static footer.
type FooterBanner = {
  href: string;
  src: string;
  alt: string;
  width: number;
  attrs?: Attrs;
  imgAttrs?: Attrs;
};

const banners = bannersData as unknown as FooterBanner[];

export default function FooterBanners() {
  return (
    <div
      style={{
        marginTop: 12,
        display: "flex",
        flexWrap: "wrap",
        gap: 12,
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      {banners.map((banner) => (
        <div key={banner.href}>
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
        </div>
      ))}
    </div>
  );
}
