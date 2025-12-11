/** @type {import('next').NextConfig} */
const nextConfig = {
  output: "standalone",
  experimental: {
    outputFileTracingIncludes: {
      "/app/api/analyze-video/route": ["node_modules/@ffmpeg-installer/**"]
    }
  }
};
module.exports = nextConfig;
