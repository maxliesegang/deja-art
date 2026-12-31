import { useState, type ReactNode } from "react";
import type { Picture } from "../domain/types";
import { useApp } from "./context";

/** A picture, the text that belongs to it and the credit its licence asks for. */
export function CreditedPicture({ picture, alt, children }: {
  picture: Picture | null | undefined;
  alt: string;
  children: ReactNode;
}) {
  const { t } = useApp();
  // Without the picture, e.g. offline, only the text remains.
  const [broken, setBroken] = useState<string>();
  if (!picture || broken === picture.url) return <div className="pictured">{children}</div>;
  const license = picture.license.toLowerCase() === "public domain" ? t.artist.publicDomain : picture.license;
  return (
    <>
      <img
        src={picture.url} width={picture.width} height={picture.height} alt={alt}
        loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={() => setBroken(picture.url)}
      />
      <div className="pictured">
        {children}
        <p className="credit">
          {t.artist.picture} {picture.author && <><bdi>{picture.author}</bdi>{t.common.separator}</>}
          {picture.licenseUrl
            ? <a href={picture.licenseUrl} target="_blank" rel="noreferrer">{license}</a>
            : license}
          {t.common.separator}<a href={picture.page} target="_blank" rel="noreferrer">Wikimedia Commons</a>
        </p>
      </div>
    </>
  );
}
