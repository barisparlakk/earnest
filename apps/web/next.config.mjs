/** @type {import('next').NextConfig} */
const nextConfig = {
  transpilePackages: ["@earnest/core"],
  reactStrictMode: true,
  agentRules: false,
  experimental: { agentUpgrade: false },
};
export default nextConfig;
