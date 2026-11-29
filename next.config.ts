import type { NextConfig } from "next";
import { OPTIMIZED_IMAGE_HOSTS } from "./src/lib/image-hosts";

const isDev = process.env.NODE_ENV !== "production";

// Next.js 16.3 emits no `next-server.js.nft.json` when a build adapter is
// active, but the `output: "standalone"` finalize step still reads it —
// crashing builds on Vercel. Only request standalone output for Docker /
// self-hosted builds, never on Vercel.
const isVercel = Boolean(process.env.VERCEL);

// Strict in production; development keeps `unsafe-eval` (React Fast Refresh)
// and localhost/ws origins (HMR + dev asset server).
const contentSecurityPolicy = [
  `default-src 'self'${isDev ? " http://localhost:* ws://localhost:*" : ""}`,
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval' http://localhost:*" : ""}`,
  `style-src 'self' 'unsafe-inline'${isDev ? " http://localhost:*" : ""}`,
  "img-src 'self' data: blob: https: http:",
  "font-src 'self' data:",
  `connect-src 'self' https://*.uploadthing.com https://*.ingest.uploadthing.com${
    isDev ? " ws://localhost:* http://localhost:*" : ""
  }`,
  "frame-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

const nextConfig: NextConfig = {
  output: isVercel ? undefined : "standalone",
  reactStrictMode: true,
  poweredByHeader: false,
  compress: true,
  images: {
    formats: ["image/avif", "image/webp"],
    deviceSizes: [640, 750, 828, 1080, 1200, 1920, 2048],
    imageSizes: [16, 48, 96, 144, 192, 256, 384, 512],
    // Only hosts the site really serves images from: uploads (UploadThing) and the
    // Unsplash placeholder. An open pattern let anyone use the image optimizer as
    // a free proxy on this project's quota.
    remotePatterns: OPTIMIZED_IMAGE_HOSTS.map((host) => ({ ...host })),
  },
  async redirects() {
    return [
      { source: "/dashboard/tenant/units", destination: "/properties", permanent: false },
      {
        source: "/dashboard/tenant/applications",
        destination: "/dashboard/tenant/requests",
        permanent: false,
      },
      {
        source: "/dashboard/tenant/move-requests",
        destination: "/dashboard/tenant/requests",
        permanent: false,
      },
      {
        source: "/dashboard/tenant/complaints",
        destination: "/dashboard/tenant/home",
        permanent: false,
      },
      {
        source: "/dashboard/tenant/chat",
        destination: "/dashboard/tenant/messages",
        permanent: false,
      },
      {
        source: "/dashboard/tenant/announcements",
        destination: "/dashboard/tenant/messages",
        permanent: false,
      },
      { source: "/dashboard/tenant/reports", destination: "/dashboard/tenant", permanent: false },
    ];
  },
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          {
            key: "X-DNS-Prefetch-Control",
            value: "on",
          },
          {
            key: "Strict-Transport-Security",
            value: "max-age=63072000; includeSubDomains; preload",
          },
          {
            key: "X-Content-Type-Options",
            value: "nosniff",
          },
          {
            key: "X-Frame-Options",
            value: "DENY",
          },
          {
            key: "Content-Security-Policy",
            value: contentSecurityPolicy,
          },
          {
            key: "X-XSS-Protection",
            value: "1; mode=block",
          },
          {
            key: "Referrer-Policy",
            value: "strict-origin-when-cross-origin",
          },
          {
            key: "Permissions-Policy",
            value: "camera=(), microphone=(), geolocation=()",
          },
        ],
      },
      // The service worker must always be re-checked, so app updates arrive at once.
      {
        source: "/sw.js",
        headers: [
          { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" },
          { key: "Content-Type", value: "application/javascript; charset=utf-8" },
        ],
      },
      {
        source: "/manifest.webmanifest",
        headers: [{ key: "Cache-Control", value: "public, max-age=0, must-revalidate" }],
      },
      // Private areas are never indexed, even if a link to them leaks.
      ...["/dashboard/:path*", "/api/:path*", "/auth/:path*", "/auth"].map((source) => ({
        source,
        headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow, noarchive" }],
      })),
    ];
  },
};

export default nextConfig;
