import path from 'node:path';
import type { NextConfig } from 'next';

/**
 * En-têtes de sécurité des pages. La CSP n'autorise que ce site : scripts, styles, polices, API et temps réel
 * (même origine). `'unsafe-inline'` reste nécessaire pour les scripts d'amorçage que Next insère dans la page.
 */
const CSP = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self'",
  "connect-src 'self'",
  "worker-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

const SECURITY_HEADERS = [
  { key: 'Content-Security-Policy', value: CSP },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  {
    key: 'Permissions-Policy',
    value: 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
  },
];

const config: NextConfig = {
  reactStrictMode: true,
  // Image Docker minimale (server.js + node_modules tracés).
  output: 'standalone',
  // Racine du monorepo, nécessaire pour tracer @casino/shared dans le build standalone.
  outputFileTracingRoot: path.join(__dirname, '../../'),
  transpilePackages: ['@casino/shared'],
  poweredByHeader: false,
  async headers() {
    // En production seulement (le serveur de développement de Next a besoin d'eval pour le rechargement à chaud).
    if (process.env.NODE_ENV !== 'production') return [];
    return [{ source: '/:path*', headers: SECURITY_HEADERS }];
  },
  async rewrites() {
    // Développement uniquement : en production, le proxy route /api et /ws vers le serveur.
    if (process.env.NODE_ENV === 'production') return [];
    return [{ source: '/api/:path*', destination: 'http://localhost:3001/api/:path*' }];
  },
};

export default config;
