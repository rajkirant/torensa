import { Fragment } from "react";
import Link from "@mui/material/Link";
import { Link as RouterLink } from "react-router-dom";
import { parseInline } from "../../utils/guides";

/** Renders a guide string with its [links](/path) and **bold** text. */
export default function GuideText({ text }: { text: string }) {
  return (
    <>
      {parseInline(text).map((part, i) => {
        if (part.kind === "bold") return <strong key={i}>{part.text}</strong>;
        if (part.kind === "link") {
          return part.href.startsWith("/") ? (
            <Link key={i} component={RouterLink} to={part.href}>
              {part.text}
            </Link>
          ) : (
            <Link key={i} href={part.href} target="_blank" rel="noopener noreferrer">
              {part.text}
            </Link>
          );
        }
        return <Fragment key={i}>{part.text}</Fragment>;
      })}
    </>
  );
}
