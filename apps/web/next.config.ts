import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  transpilePackages: ["@voice-agent/db", "@voice-agent/shared"],
};

export default nextConfig;
