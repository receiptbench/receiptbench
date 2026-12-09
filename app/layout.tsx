import type { Metadata, Viewport } from "next";
import Link from "next/link";
import { Geist, Geist_Mono } from "next/font/google";
import { Analytics } from "@vercel/analytics/next";
import { HeaderSize } from "@/components/HeaderSize";
import { Logo } from "@/components/Logo";
import { MobileMenu } from "@/components/MobileMenu";
import { ThemeToggle } from "@/components/ThemeToggle";
import { examplesEnabled } from "@/lib/data";
import { SITE } from "@/lib/site";
import "./globals.css";

const geist = Geist({ subsets: ["latin"], weight: ["400", "500", "600"], variable: "--font-geist", display: "swap" });
const geistMono = Geist_Mono({ subsets: ["latin"], weight: ["400", "500"], variable: "--font-geist-mono", display: "swap" });

const description = "An open, certified benchmark standard for local AI. Only runs that pass a strict, pinned harness get ranked.";

export const metadata: Metadata = {
  metadataBase: new URL(SITE.url),
  title: { default: `${SITE.name}: ${SITE.tagline}`, template: `%s · ${SITE.name}` },
  description,
  icons: {
    icon: [
      { url: "/favicon.ico", sizes: "48x48" },
      { url: "/favicon.svg", type: "image/svg+xml" },
    ],
    apple: { url: "/favicon-180.png", sizes: "180x180" },
  },
  openGraph: {
    type: "website",
    siteName: SITE.name,
    title: `${SITE.name}: ${SITE.tagline}`,
    description,
    url: "/",
    images: [{ url: "/og-image.png", width: 1200, height: 630, alt: `${SITE.name}: ${SITE.tagline}` }],
  },
  twitter: {
    card: "summary_large_image",
    title: `${SITE.name}: ${SITE.tagline}`,
    description,
    images: ["/og-image.png"],
  },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: dark)", color: "#0b0d10" },
    { media: "(prefers-color-scheme: light)", color: "#f5f5f2" },
  ],
};

const THEME_SCRIPT = `try{var t=localStorage.getItem("rb-theme");if(t==="dark"||t==="light"||t==="oled"||t==="white")document.documentElement.setAttribute("data-theme",t)}catch(e){}`;

const NAV = [
  { href: "/", label: "Leaderboard" },
  { href: "/standard", label: "Standard" },
  { href: "/credits", label: "Credits" },
  { href: "/about", label: "About" },
];

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${geist.variable} ${geistMono.variable}`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body className="min-h-dvh">
        <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded-lg focus:bg-amber focus:px-4 focus:py-2 focus:font-semibold focus:text-on-amber">
          Skip to content
        </a>
        <header className="site-header relative">
          <HeaderSize />
          {examplesEnabled() ? (
            <div className="example-banner" role="note">
              Example data. Numbers are invented.
            </div>
          ) : null}
          <div className="mx-auto flex h-[60px] md:h-[72px] max-w-6xl items-center justify-between gap-3 px-4">
            <Link href="/" className="inline-flex min-h-11 items-center" aria-label={`${SITE.name} home`}>
              <Logo />
            </Link>
            <nav aria-label="Main" className="hidden md:block">
              <ul className="flex items-center gap-x-1">
                {NAV.map((n) => (
                  <li key={n.href}>
                    <Link href={n.href} className="inline-flex min-h-11 items-center rounded-lg px-3 text-[15px] font-medium text-muted hover:text-ink">
                      {n.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </nav>
            <div className="flex items-center gap-1">
              <Link href="/submit" className="inline-flex h-10 items-center rounded-[10px] bg-amber px-4 text-[15px] font-semibold text-on-amber hover:bg-[#ffc457] md:border md:border-line-strong md:bg-transparent md:text-ink md:hover:border-muted md:hover:bg-transparent">
                Submit
              </Link>
              <MobileMenu items={NAV} />
            </div>
          </div>
        </header>
        <main id="main" className="mx-auto max-w-6xl px-4 py-5 sm:py-10">
          {children}
        </main>
        <footer className="border-t border-line">
          <div className="mx-auto flex max-w-6xl flex-col gap-3 px-4 py-6 text-sm text-muted md:flex-row md:items-center md:justify-between">
            <p>{SITE.tagline} Results are CC-BY-4.0. Code is Apache-2.0.</p>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
              <p>Themes based on <a className="prose-link" href="https://github.com/MiaAI-Lab/sparkDash">SparkDash by Mia</a></p>
              <p>
                Models and results hosted on <a className="prose-link" href="https://huggingface.co">Hugging Face</a>.{" "}
                <a className="prose-link" href={SITE.repo}>Source on GitHub</a>
              </p>
              <ThemeToggle />
            </div>
          </div>
        </footer>
        <Analytics />
      </body>
    </html>
  );
}
