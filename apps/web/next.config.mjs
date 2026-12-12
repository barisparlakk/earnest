import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

// Keys live in one .env at the repo root, shared with the agent. Never committed.
const rootEnv = fileURLToPath(new URL("../../.env", import.meta.url));
if (existsSync(rootEnv)) process.loadEnvFile(rootEnv);

/** @type {import('next').NextConfig} */
const nextConfig = {
  transpilePackages: ["@earnest/core"],
  reactStrictMode: true,
  devIndicators: false,
  agentRules: false,
  experimental: { agentUpgrade: false },
};
export default nextConfig;
