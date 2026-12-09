import type { Metadata, Viewport } from "next";
import Link from "next/link";
import { Logo } from "@/components/Logo";
import { examplesEnabled } from "@/lib/data";
import { SITE } from "@/lib/site";
import "./globals.css";

const description = "An open, certified benchmark standard for local AI. Only runs that pass a strict, pinned harness get ranked.";

export const metadata: Metadata = {
  metadataBase: new URL(SITE.url),
  title: { default: `${SITE.name}: ${SITE.tagline}`, template: `%s · ${SITE.name}` },
  description,
  icons: {
    icon: [
      { url: "/favicon.svg", type: "image/svg+xml" },
      { url: "/favicon-32.png", sizes: "32x32", type: "image/png" },
      { url: "/favicon-16.png", sizes: "16x16", type: "image/png" },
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
  themeColor: "#0b0d10",
  colorScheme: "dark",
};

const NAV = [
  { href: "/", label: "Leaderboard" },
  { href: "/standard", label: "Standard" },
  { href: "/credits", label: "Credits" },
  { href: "/about", label: "About" },
];

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-dvh">
        <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded-lg focus:bg-amber focus:px-4 focus:py-2 focus:font-semibold focus:text-bg">
          Skip to content
        </a>
        <header className="border-b border-line">
          {examplesEnabled() ? (
            <div className="bg-amber px-4 py-2 text-center text-sm font-semibold text-bg" role="note">
              Example data. These numbers are invented and are not benchmark results.
            </div>
          ) : null}
          <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-x-6 gap-y-2 px-4 py-3">
            <Link href="/" className="inline-flex min-h-11 items-center" aria-label={`${SITE.name} home`}>
              <Logo />
            </Link>
            <nav aria-label="Main">
              <ul className="flex flex-wrap items-center gap-x-1 gap-y-1">
                {NAV.map((n) => (
                  <li key={n.href}>
                    <Link href={n.href} className="inline-flex min-h-11 items-center rounded-lg px-3 text-[15px] font-medium text-muted hover:text-ink">
                      {n.label}
                    </Link>
                  </li>
                ))}
                <li>
                  <Link href="/submit" className="ml-1 inline-flex min-h-11 items-center rounded-lg border border-line px-3 text-[15px] font-semibold text-ink hover:border-muted">
                    Submit
                  </Link>
                </li>
              </ul>
            </nav>
          </div>
        </header>
        <main id="main" className="mx-auto max-w-6xl px-4 py-8 sm:py-10">
          {children}
        </main>
        <footer className="border-t border-line">
          <div className="mx-auto flex max-w-6xl flex-col gap-2 px-4 py-6 text-sm text-muted sm:flex-row sm:justify-between">
            <p>{SITE.tagline} Results are CC-BY-4.0. Code is Apache-2.0.</p>
            <p>
              Models and results hosted on <a className="prose-link" href="https://huggingface.co">Hugging Face</a>.{" "}
              <a className="prose-link" href={SITE.repo}>Source on GitHub</a>
            </p>
          </div>
        </footer>
      </body>
    </html>
  );
}
