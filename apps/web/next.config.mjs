/** @type {import('next').NextConfig} */
const nextConfig = {
  transpilePackages: ["@earnest/core"],
  reactStrictMode: true,
  devIndicators: false,
  agentRules: false,
  experimental: { agentUpgrade: false },
};
export default nextConfig;
