import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(fileURLToPath(import.meta.url));

// Temporary public tunnel to the local ChentoAI server (update when the tunnel changes).
const backend = (process.env.BACKEND_ORIGIN || 'https://syngo-240e-39b-5ab-7900-994d-50e9-70ff-ec78.free.pinggy.net').replace(/\/+$/, '');

/** @type {import('next').NextConfig} */
const nextConfig = {
  turbopack: { root },
  async rewrites() {
    const paths = ['/health', '/register', '/login', '/me', '/redeem', '/logout', '/launch', '/probe', '/admin.js'];
    return [
      { source: '/admin', destination: `${backend}/` },
      ...paths.map((p) => ({ source: p, destination: `${backend}${p}` })),
      { source: '/admin/:path*', destination: `${backend}/admin/:path*` },
      { source: '/billing/:path*', destination: `${backend}/billing/:path*` },
      { source: '/v1/:path*', destination: `${backend}/v1/:path*` },
    ];
  },
};

export default nextConfig;
