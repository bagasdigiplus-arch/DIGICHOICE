/** @type {import('next').NextConfig} */
const nextConfig = {
  output: "standalone",
  webpack: (config) => {
    config.output = config.output || {};
    config.output.chunkLoadTimeout = 300000;
    return config;
  },
};

export default nextConfig;
