import { Header } from "@/components/layout/Header";
import { Footer } from "@/components/layout/Footer";
import { Interactions } from "@/components/ui/Interactions";
import { RevealObserver } from "@/components/ui/RevealObserver";
import { organizationJsonLd } from "@/lib/seo";

/** Public website chrome: header, footer, scroll reveal and organisation data. */
export default function SiteLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <div className="site-type contents">
      <Header />
      <main id="main">{children}</main>
      <Footer />
      <RevealObserver />
      <Interactions />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(organizationJsonLd()) }} />
    </div>
  );
}
