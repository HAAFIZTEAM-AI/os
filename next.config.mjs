/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // Turbopack is the default bundler in Next 16.
  turbopack: {},
  // NOTE: security headers are added in the security-hardening commit (Part 5.5).
};

export default nextConfig;
