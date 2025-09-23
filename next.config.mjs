// next.config.mjs
/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  images: { unoptimized: true }, // fine for now
  // ⛔️ DO NOT add experimental.appDir
  // ⛔️ DO NOT add output: 'export'
};

export default nextConfig;
