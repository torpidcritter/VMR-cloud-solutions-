import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import { site } from "@/content/site";
import "./globals.css";

/*
 * Fonts are self-hosted from src/app/fonts (variable woff2, latin subset, SIL OFL),
 * so builds never depend on reaching Google Fonts.
 */
const inter = localFont({
  src: "./fonts/inter-latin-wght-normal.woff2",
  weight: "100 900",
  variable: "--font-inter",
  display: "swap",
});

const manrope = localFont({
  src: "./fonts/manrope-latin-wght-normal.woff2",
  weight: "200 800",
  variable: "--font-manrope",
  display: "swap",
});

/* Public website typography: an editorial serif for headings, a crisp
 * corporate sans for body copy. The admin panel keeps Inter/Manrope. */
const plexSans = localFont({
  src: "./fonts/ibm-plex-sans-latin-wght-normal.woff2",
  weight: "100 700",
  variable: "--font-plex",
  display: "swap",
});

const sourceSerif = localFont({
  src: "./fonts/source-serif-4-latin-wght-normal.woff2",
  weight: "200 900",
  variable: "--font-serif",
  display: "swap",
});

export const metadata: Metadata = {
  metadataBase: new URL(site.url),
  title: {
    default: `${site.name} | SAP Recruitment & SAP Staffing Solutions`,
    template: `%s | ${site.name}`,
  },
  description: site.description,
  applicationName: site.name,
  keywords: [
    "VMR Cloud Solutions",
    "SAP recruitment",
    "SAP recruitment agency",
    "SAP staffing",
    "contract SAP recruitment",
    "permanent SAP recruitment",
    "SAP project staffing",
    "SAP contractors",
    "SAP consultants",
    "S/4HANA recruitment",
    "IT consulting Bengaluru",
    "SAP consulting",
    "Java development",
    "Python development",
    "digital transformation",
    "IT staffing",
    "enterprise software development",
  ],
  openGraph: {
    type: "website",
    locale: "en_IN",
    siteName: site.name,
    url: "/",
    title: `${site.name} | SAP Recruitment & SAP Staffing Solutions`,
    description: site.description,
    images: [{ url: "/brand/og-image.png", width: 1200, height: 630, alt: site.name }],
  },
  twitter: { card: "summary_large_image" },
  robots: { index: true, follow: true },
  formatDetection: { telephone: false },
};

export const viewport: Viewport = {
  themeColor: "#ffffff",
  colorScheme: "light dark",
  width: "device-width",
  initialScale: 1,
};

const themeScript = `(function(){try{var t=localStorage.getItem("theme");var d=t?t==="dark":window.matchMedia("(prefers-color-scheme: dark)").matches;if(d){document.documentElement.classList.add("dark");var m=document.querySelector('meta[name="theme-color"]');if(m)m.setAttribute("content","#0a1226")}}catch(e){}})();`;

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en-IN" className={`${inter.variable} ${manrope.variable} ${plexSans.variable} ${sourceSerif.variable}`} suppressHydrationWarning>
      <head>
        {/* Apply the saved or system theme before first paint to avoid a flash. */}
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body className="min-h-dvh bg-page">{children}</body>
    </html>
  );
}
