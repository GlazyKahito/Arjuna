import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The development badge would cover the map key. Errors still appear.
  devIndicators: false,
  cacheComponents: true,
  partialPrefetching: true,
};

export default nextConfig;
