import type { Metadata, Viewport } from "next";
import Link from "next/link";
import { Geist, Geist_Mono } from "next/font/google";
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
          <div className="mx-auto flex h-[60px] max-[349px]:h-auto max-[349px]:flex-wrap md:h-[72px] max-w-[1392px] items-center justify-between gap-1.5 px-2 min-[421px]:gap-3 min-[421px]:px-4">
            <Link href="/" className="inline-flex min-h-11 shrink-0 items-center" aria-label={`${SITE.name} home`}>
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
              <Link href="/submit" className="inline-flex h-10 items-center rounded-[10px] bg-amber px-2 min-[421px]:px-4 text-[15px] font-semibold text-on-amber hover:bg-[#ffc457] md:border md:border-line-strong md:bg-transparent md:text-ink md:hover:border-muted md:hover:bg-transparent">
                Submit
              </Link>
              <ThemeToggle />
              <MobileMenu items={NAV} />
            </div>
          </div>
        </header>
        <main id="main" className="mx-auto max-w-[1392px] px-4 py-5 sm:py-10">
          {children}
        </main>
        <footer className="border-t border-line">
          <div className="site-footer mx-auto max-w-[1392px] px-4 py-6 text-sm text-muted">
            <div className="footer-brand">
              <p>{SITE.tagline}</p>
              <p>Results are CC-BY-4.0. Code is Apache-2.0.</p>
              <p className="min-[360px]:whitespace-nowrap">Site created and managed by <a className="prose-link whitespace-nowrap" href="https://randomllama.dev">RandomLlama.dev</a></p>
            </div>
            <div className="footer-links">
              <p>Themes based on <a className="prose-link" href="https://github.com/MiaAI-Lab/sparkDash">SparkDash by Mia</a></p>
              <p>
                Models and results hosted on <a className="prose-link" href="https://huggingface.co">Hugging Face</a>.{" "}
                <a className="prose-link whitespace-nowrap" href={SITE.repo}>Source on GitHub</a>
              </p>
            </div>
          </div>
        </footer>
      </body>
    </html>
  );
}
