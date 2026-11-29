import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

// In local dev/build the secrets live in the repo-root .env (Next only
// auto-loads env from the app dir). On Vercel these come from the dashboard,
// where this file simply finds no .env and does nothing.
const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const envPath = join(repoRoot, ".env");
if (existsSync(envPath)) {
  for (const line of readFileSync(envPath, "utf8").split("\n")) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && m[1] && !process.env[m[1]]) {
      process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
    }
  }
}

/** @type {import('next').NextConfig} */
const nextConfig = {
  transpilePackages: ["@wayland/db"],
  // Admin photo uploads go through a server action; phone photos exceed the 1 MB default.
  experimental: { serverActions: { bodySizeLimit: "12mb" } },
  images: {
    remotePatterns: [
      // Ecwid CDN (legacy, being migrated off).
      { protocol: "https", hostname: "d2j6dbq0eux0bg.cloudfront.net" },
      // Supabase Storage (re-hosted product images).
      { protocol: "https", hostname: "bniyrghidaieoeuzzprv.supabase.co" },
    ],
    // Fewer breakpoints = fewer optimization "transformations" (Vercel free tier
    // caps these). A lean set still covers phones through desktop retina.
    deviceSizes: [640, 828, 1200, 1920],
    imageSizes: [48, 96, 256, 384],
    minimumCacheTTL: 86400, // 1 day (cuts re-transforms; re-uploaded photos still refresh next day)
  },
};

export default nextConfig;
