import type { NextConfig } from "next";

const preview = process.env.VERCEL_ENV === "preview";
const dev = process.env.NODE_ENV === "development";
// Next.js App Router ships small inline scripts (and the theme script runs before paint), so script-src needs
// 'unsafe-inline'. Everything is first party. Preview deployments also load the Vercel toolbar from vercel.live.
const live = preview ? " https://vercel.live" : "";
const csp = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'" + (dev ? " 'unsafe-eval'" : "") + live,
  "style-src 'self' 'unsafe-inline'" + live,
  "img-src 'self' data: blob:" + (preview ? " https://vercel.live https://vercel.com" : ""),
  "font-src 'self'" + (preview ? " https://vercel.live https://assets.vercel.com" : ""),
  "connect-src 'self'" + (preview ? " https://vercel.live wss://ws-us3.pusher.com" : "") + (dev ? " ws:" : ""),
  "frame-src" + (preview ? " https://vercel.live" : " 'none'"),
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "object-src 'none'",
].join("; ");

const nextConfig: NextConfig = {
  poweredByHeader: false,
  async rewrites() {
    return [{ source: "/dual-spark", destination: "/dual-spark.html" }];
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "Content-Security-Policy", value: csp },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(), usb=(), browsing-topics=()" },
          { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "X-Frame-Options", value: "DENY" },
        ],
      },
    ];
  },
};

export default nextConfig;
