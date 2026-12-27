import Image from "next/image";
import type { CSSProperties, ReactNode } from "react";

type Props = {
  section: "contact" | "journal";
  image?: { url: string; width: number | null; height: number | null };
  className?: string;
  children: ReactNode;
  footer?: ReactNode;
};

/** The visible stage and both reflected edges use the same image request. */
export function EditorialPage({ section, image, className = "", children, footer }: Props) {
  const aspect = image?.width && image.height ? image.width / image.height : 1.45;
  const reflection = image && (
    section === "journal"
      // Private and published images must use the same gateway URL as the original.
      // eslint-disable-next-line @next/next/no-img-element
      ? <img src={image.url} alt="" decoding="async" />
      : <Image src={image.url} alt="" fill sizes="100vw" />
  );
  return (
    <main id={section} className={`editorial-page ab-${section} ${className}`} style={{ "--art-ratio": aspect } as CSSProperties}>
      <div className="editorial-band" data-tile="upper-light" aria-hidden="true">{reflection}</div>
      {children}
      <footer className="editorial-band" data-tile="lower-light">
        {reflection}
        {footer}
      </footer>
    </main>
  );
}
