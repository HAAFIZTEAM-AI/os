/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  webpack: (config, { isServer }) => {
    if (isServer) {
      // node:sqlite is a Node builtin used by the server data layer only.
      // Keep it external so webpack never tries to bundle it.
      config.externals = config.externals || [];
      config.externals.push({ 'node:sqlite': 'commonjs node:sqlite' });
    }
    return config;
  },
};

export default nextConfig;
