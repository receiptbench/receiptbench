import type { Metadata, Viewport } from "next";
import Image from "next/image";
import Link from "next/link";
import { Geist, Geist_Mono } from "next/font/google";
import { Analytics } from "@vercel/analytics/next";
import { EasterEggs } from "@/components/EasterEggs";
import { HeaderSize } from "@/components/HeaderSize";
import { HeaderSubmit } from "@/components/HeaderSubmit";
import { Icon } from "@/components/Icon";
import { Logo } from "@/components/Logo";
import { MobileMenu } from "@/components/MobileMenu";
import { ThemeToggle } from "@/components/ThemeToggle";
import { examplesEnabled } from "@/lib/data";
import { SITE } from "@/lib/site";
import "./globals.css";

const geist = Geist({ subsets: ["latin"], weight: ["400", "600", "700"], variable: "--font-geist", display: "swap" });
const geistMono = Geist_Mono({ subsets: ["latin"], weight: ["400", "600", "700"], variable: "--font-geist-mono", display: "swap" });

const description = "Open local AI inference benchmark standard for GPUs and Apple Silicon. Pinned throughput and tool-use harnesses, signed bundles, and reproducible raw data.";
const title = SITE.name + " · Local AI Inference Benchmark (" + SITE.tagline + ")";

export const metadata: Metadata = {
  metadataBase: new URL(SITE.url),
  title: { default: title, template: "%s · " + SITE.name + " Local AI Benchmark" },
  description,
  keywords: [
    "local AI benchmark",
    "LLM inference benchmark",
    "vLLM benchmark",
    "llama.cpp benchmark",
    "MLX benchmark",
    "tokens per second",
    "signed benchmark receipts",
    "ReceiptBench",
  ],
  icons: {
    icon: [
      { url: "/favicon.ico", sizes: "48x48" },
      { url: "/favicon.svg", type: "image/svg+xml" },
    ],
    apple: { url: "/favicon-180.png", sizes: "180x180" },
  },
  openGraph: {
    type: "website",
    siteName: SITE.name + " (Local AI Inference Benchmark)",
    title,
    description,
    url: "/",
    images: [{ url: "/og-image.png", width: 1200, height: 630, alt: title }],
  },
  twitter: {
    card: "summary_large_image",
    title,
    description,
    images: ["/og-image.png"],
  },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: dark)", color: "#0b0d10" },
    { media: "(prefers-color-scheme: light)", color: "#f4efe4" },
  ],
};

const THEME_SCRIPT = 'try{var t=localStorage.getItem("rb-theme");if(t==="dark"||t==="light"||t==="oled"||t==="white")document.documentElement.setAttribute("data-theme",t)}catch(e){}';

const NAV = [
  { href: "/", label: "Leaderboard" },
  { href: "/standard", label: "Standard" },
  { href: "/credits", label: "Credits" },
  { href: "/about", label: "About" },
];

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={geist.variable + " " + geistMono.variable} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body className="min-h-dvh">
        <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded-lg focus:bg-amber focus:px-4 focus:py-2 focus:font-semibold focus:text-on-amber">
          Skip to content
        </a>
        <header className="site-header">
          <HeaderSize />
          {examplesEnabled() ? (
            <div className="example-banner" role="note">
              Example data. Numbers are invented.
            </div>
          ) : null}
          <div className="wrap header-row flex items-center justify-between gap-2 max-[349px]:h-auto max-[349px]:flex-wrap max-[420px]:px-2">
            <Link href="/" data-logo className="inline-flex min-h-11 shrink-0 items-center" aria-label={SITE.name + " home"}>
              <Logo />
            </Link>
            <nav aria-label="Main" className="hidden md:block">
              <ul className="flex items-center gap-x-1">
                {NAV.map((n) => (
                  <li key={n.href}>
                    <Link href={n.href} className="inline-flex min-h-11 items-center rounded-lg px-2 text-sm font-semibold text-muted hover:text-ink lg:px-3 lg:text-base">
                      {n.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </nav>
            <div className="flex items-center gap-1">
              <HeaderSubmit />
              <span className="header-theme contents"><ThemeToggle /></span>
              <MobileMenu items={NAV} />
            </div>
          </div>
        </header>
        <main id="main" className="wrap min-h-[60vh] py-4">
          {children}
        </main>
        <footer className="border-t border-line">
          <div className="wrap site-footer text-muted">
            <div className="footer-group">
              <span className="font-semibold text-ink">
                <Image src="/favicon.svg" alt="" width={20} height={20} unoptimized className="h-5 w-5" />
                {SITE.name}
              </span>
              <span><Icon name="scale" />CC-BY-4.0 results</span>
              <span>Apache-2.0 code</span>
            </div>
            <div className="footer-group">
              <span><Icon name="palette" />Themes based on <a className="prose-link" href="https://github.com/MiaAI-Lab/sparkDash">SparkDash by Mia</a></span>
              <a className="prose-link" href="https://huggingface.co"><span aria-hidden="true" className="font-semibold">HF</span> Hugging Face</a>
              <a className="prose-link" href={SITE.repo}><Icon name="github" />Source</a>
            </div>
            <div className="footer-group">
              <span>Site created and managed by <a className="prose-link" href="https://randomllama.dev">RandomLlama.dev</a></span>
            </div>
          </div>
        </footer>
        <EasterEggs />
        <Analytics />
      </body>
    </html>
  );
}
