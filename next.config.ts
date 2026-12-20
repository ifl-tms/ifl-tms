import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Every screen shows live operational data, so pages render on each request.
  experimental: {
    serverActions: { bodySizeLimit: "20mb" },
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
