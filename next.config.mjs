import { productionDeploymentErrors, deploymentContext } from "./scripts/validate-deploy-env.mjs";

const productionConfigErrors = productionDeploymentErrors(process.env);
if (productionConfigErrors.length) {
  throw new Error("DIGICHOICE production deployment blocked: " + productionConfigErrors.join(" "));
}

/** @type {import('next').NextConfig} */
const nextConfig = {
  output: "standalone",
  env: { NEXT_PUBLIC_DIGICHOICE_DEPLOYMENT_CONTEXT: deploymentContext(process.env) },
  webpack: (config) => {
    config.output = config.output || {};
    config.output.chunkLoadTimeout = 300000;
    return config;
  },
};

export default nextConfig;
