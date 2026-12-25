import { productionDeploymentErrors } from "./scripts/validate-deploy-env.mjs";

const productionConfigErrors = productionDeploymentErrors(process.env);
if (productionConfigErrors.length) {
  throw new Error("DIGICHOICE production deployment blocked: " + productionConfigErrors.join(" "));
}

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
