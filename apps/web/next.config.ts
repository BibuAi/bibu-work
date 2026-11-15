import path from "node:path";
import type { NextConfig } from "next";

const config: NextConfig = {
  output: "standalone",
  compress: false,
  reactStrictMode: true,
  transpilePackages: ["@bibu/shared"],
  outputFileTracingRoot: path.resolve(process.cwd(), "../.."),
  poweredByHeader: false,
};

export default config;
