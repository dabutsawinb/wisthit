/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  experimental: {
    // streaming via ai sdk works with node runtime
  },
};

module.exports = nextConfig;
