import Image from "next/image";
import { EditorialPage } from "@/components/site/EditorialPage";
import { PublicSiteFrame } from "@/components/site/PublicSiteFrame";
import { getPublicSiteSettings } from "@/lib/site/public";
import { contactPortrait } from "@/lib/site/homepage";
import { Address } from "./Address";
import "@/components/site/editorial.css";
import "./contact.css";

export const metadata = { title: "Contact — Arnaud Belec", alternates: { canonical: "/contact" } };

const portrait = { url: contactPortrait, width: 1920, height: 1273 };

export default async function Contact() {
  const { contactEmail, socialLinks } = await getPublicSiteSettings();
  const links = socialLinks.filter((link) => /^(https:\/\/|mailto:)/i.test(link.url));
  return (
    <PublicSiteFrame>
      <EditorialPage section="contact" image={portrait}>
        <section className="editorial-spread">
          <Image
            data-tile="portrait"
            src={portrait.url}
            width={portrait.width}
            height={portrait.height}
            sizes="100vw"
            alt="Arnaud Belec offers a bouquet of flowers from the steps of a porch."
            preload
          />
          <div className="editorial-paper" data-tile="contact">
            <div className="contact-information">
              <h1>Arnaud Belec</h1>
              <p>Photography, film, fashion &amp; music</p>
              {contactEmail && <Address email={contactEmail} />}
              {links.length > 0 && (
                <nav aria-label="Social links">
                  {links.map((link) => (
                    <a key={link.url} href={link.url} rel="me">
                      {link.label} ↗
                    </a>
                  ))}
                </nav>
              )}
            </div>
          </div>
        </section>
      </EditorialPage>
    </PublicSiteFrame>
  );
}
