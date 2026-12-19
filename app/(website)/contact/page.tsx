import Image from "next/image";
import { PublicSiteFrame } from "@/components/site/PublicSiteFrame";
import { getPublicSiteSettings } from "@/lib/site/public";
import { contactPortrait } from "@/lib/site/homepage";
import { Address } from "./Address";

export const metadata = { title: "Contact — Arnaud Belec", alternates: { canonical: "/contact" } };
export default async function Contact() {
  const { contactEmail, socialLinks } = await getPublicSiteSettings();
  return (
    <PublicSiteFrame>
      <main id="contact" className="contact-page">
        <section>
          <Image
            src={contactPortrait}
            width={1920}
            height={1273}
            sizes="(max-width:740px) 94vw, 54vw"
            alt="Arnaud Belec offers a bouquet of flowers from the steps of a porch."
            preload
          />
          <div>
            <h1>Arnaud Belec</h1>
            <p>Photography, film, fashion &amp; music</p>
            {contactEmail && <Address email={contactEmail} />}
            <nav aria-label="Social links">
              {socialLinks
                .filter((link) => /^(https:\/\/|mailto:)/i.test(link.url))
                .map((link) => (
                  <a key={link.url} href={link.url} rel="me">
                    {link.label} ↗
                  </a>
                ))}
            </nav>
          </div>
        </section>
        <footer className="contact-label">Contact</footer>
      </main>
    </PublicSiteFrame>
  );
}
