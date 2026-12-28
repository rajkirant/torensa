import bannersData from "../../metadata/footerBanners.json";
import { footerAttrs, type Attrs } from "../../utils/footerAttrs";

// Directory badges in the home page footer (all languages) as one slowly scrolling strip (pauses on
// hover or keyboard focus; stands still for people who turn off motion). The
// same list is on /featured. Edit metadata/footerBanners.json to add, remove
// or change one; scripts/prerender.mjs reads the same file for the static
// footer.
type FooterBanner = {
  name: string;
  href: string;
  src: string;
  alt: string;
  width: number;
  attrs?: Attrs;
  imgAttrs?: Attrs;
};

const banners = bannersData as unknown as FooterBanner[];

const CSS = `
.tb-marquee{margin-top:16px;overflow:hidden;width:100%;
  -webkit-mask-image:linear-gradient(90deg,transparent,#000 8%,#000 92%,transparent);
  mask-image:linear-gradient(90deg,transparent,#000 8%,#000 92%,transparent)}
.tb-track{display:flex;width:max-content;gap:16px;align-items:center;
  animation:tb-scroll 45s linear infinite}
.tb-marquee:hover .tb-track,.tb-marquee:focus-within .tb-track{animation-play-state:paused}
.tb-track img{height:auto;display:block}
@keyframes tb-scroll{from{transform:translateX(0)}to{transform:translateX(calc(-50% - 8px))}}
@media (prefers-reduced-motion: reduce){
  .tb-marquee{-webkit-mask-image:none;mask-image:none}
  .tb-track{animation:none;width:auto;flex-wrap:wrap;justify-content:center}
  .tb-copy{display:none}
}
`;

function Badge({ banner, copy }: { banner: FooterBanner; copy: boolean }) {
  return (
    <a
      {...footerAttrs(banner.attrs, { target: "_blank", rel: "noopener" })}
      href={banner.href}
      className={copy ? "tb-copy" : undefined}
      aria-hidden={copy || undefined}
      tabIndex={copy ? -1 : undefined}
    >
      <img
        {...footerAttrs(banner.imgAttrs, {
          width: banner.width,
          alt: copy ? "" : banner.alt,
          loading: "lazy",
        })}
        src={banner.src}
      />
    </a>
  );
}

export default function FooterBanners() {
  return (
    <div className="tb-marquee">
      <style>{CSS}</style>
      <div className="tb-track">
        {banners.map((banner) => (
          <Badge key={banner.href} banner={banner} copy={false} />
        ))}
        {/* A second copy makes the loop seamless; hidden from screen readers. */}
        {banners.map((banner) => (
          <Badge key={`copy-${banner.href}`} banner={banner} copy />
        ))}
      </div>
    </div>
  );
}
