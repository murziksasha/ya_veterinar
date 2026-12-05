import type { NextConfig } from "next";

const isDev = process.env.NODE_ENV !== "production";

/**
 * Next injects small inline scripts for hydration, so script-src keeps 'unsafe-inline' (a nonce
 * setup would force every page to render dynamically). Everything else is locked to this origin.
 */
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "connect-src 'self'",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "object-src 'none'",
].join("; ");

const securityHeaders = [
  { key: "Content-Security-Policy", value: csp },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=()" },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  ...(isDev ? [] : [{ key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" }]),
];

const nextConfig: NextConfig = {
  transpilePackages: ["@vetsync/shared"],
  poweredByHeader: false,
  // Linting runs as its own step (npm run lint) with the shared flat config.
  eslint: { ignoreDuringBuilds: true },
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
  async redirects() {
    return [
      { source: "/:locale/registration", destination: "/:locale/register", permanent: false },
      { source: "/registration", destination: "/uk/register", permanent: false },
      { source: "/:locale/app/billing", destination: "/:locale/app/invoices", permanent: true },
    ];
  },
};

export default nextConfig;
