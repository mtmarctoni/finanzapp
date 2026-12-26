import { isLocalConnectionString } from './lib/db-host.mjs';

const isDev = process.env.NODE_ENV === 'development';

// Local database support (docs/local-database.md). lib/db-local.ts points the
// Neon driver at the local proxy from instrumentation.ts, which Next.js runs in
// its own bundle. A bundled driver would be a separate copy per bundle, so the
// settings would never reach the route handlers. Loading the driver from
// node_modules instead gives the whole server one shared copy. This applies
// only when POSTGRES_URL names this machine: builds against Neon, production
// included, bundle exactly as before.
const usesLocalDatabase = isLocalConnectionString(
  process.env.POSTGRES_URL ?? '',
);

// Derive the canonical site URL on per-deployment environments (e.g. Vercel
// previews), where NEXTAUTH_URL is unset. This keeps NextAuth's redirect and
// callback URLs on the deployment host and lets the __Secure- session cookie
// be detected over https. NEXTAUTH_URL is a public value, so it is safe to
// surface through `env` below.
if (!process.env.NEXTAUTH_URL && process.env.VERCEL_URL) {
  process.env.NEXTAUTH_URL = `https://${process.env.VERCEL_URL}`;
}

// Baseline Content-Security-Policy. Next.js injects inline bootstrap scripts
// and styles, so 'unsafe-inline' is needed until nonces are wired up; the
// dev server additionally needs 'unsafe-eval' for React Refresh. Images allow
// any https origin because OAuth avatars come from the provider's CDN.
// form-action is left unset on purpose: the NextAuth sign-in form redirects
// to the OAuth provider, which a 'self' form-action would block.
const contentSecurityPolicy = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ''}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https:",
  "font-src 'self' data:",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "frame-ancestors 'none'",
].join('; ');

const securityHeaders = [
  { key: 'Content-Security-Policy', value: contentSecurityPolicy },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  {
    key: 'Strict-Transport-Security',
    value: 'max-age=63072000; includeSubDomains',
  },
];

/** @type {import('next').NextConfig} */
const nextConfig = {
  ...(usesLocalDatabase && {
    serverExternalPackages: ['@neondatabase/serverless'],
  }),
  async headers() {
    return [{ source: '/:path*', headers: securityHeaders }];
  },
  // `/` only ever redirects. app/page.tsx does the same, but as a static page
  // its redirect is cached, and after `revalidatePath('/')` (every entry
  // change) the regenerated response carried the Location header twice.
  // WebKit reads that as the address "/dashboard, /dashboard" and shows a
  // 404. A redirect declared here is answered before any page or cache.
  async redirects() {
    return [
      { source: '/', destination: '/dashboard', permanent: false },
      // The cash page's address until 2026-12-26.
      { source: '/safebox', destination: '/cash', permanent: false },
    ];
  },
  // NOTE: Do NOT add server-only secrets here.
  // Anything declared under `env` is inlined into the client bundle at build
  // time and becomes publicly visible. Only safe public values may live here,
  // and even those should normally use the `NEXT_PUBLIC_` convention so they
  // are surfaced through `process.env.NEXT_PUBLIC_*` automatically.
  env: {
    NEXT_PUBLIC_APP_NAME: process.env.NEXT_PUBLIC_APP_NAME,
    NEXTAUTH_URL: process.env.NEXTAUTH_URL,
  },
  typescript: {
    ignoreBuildErrors: false,
  },
  images: {
    unoptimized: true,
  },
  experimental: {
    webpackBuildWorker: true,
    parallelServerBuildTraces: true,
    parallelServerCompiles: true,
  },
};

export default nextConfig;
