import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { loadEnv } from 'vite';
import { defineConfig } from 'vitest/config';

const api = process.env.API_PROXY_TARGET ?? 'http://localhost:4000';

/** Adds a Content-Security-Policy to production builds, matched to the configured services. */
function contentSecurityPolicy({ VITE_API_URL = '', VITE_ADSENSE_CLIENT = '' }) {
  const turnstile = 'https://challenges.cloudflare.com';
  // Google's ad code loads from many hosts and evaluates code, so turning AdSense on costs
  // most of this protection. docs/SECURITY.md explains the trade-off.
  const policy = {
    'default-src': "'self'",
    'script-src': VITE_ADSENSE_CLIENT ? "'self' 'unsafe-inline' 'unsafe-eval' https:" : `'self' ${turnstile}`,
    'connect-src': VITE_ADSENSE_CLIENT ? "'self' https:" : `'self' ${VITE_API_URL}`.trim(),
    'frame-src': VITE_ADSENSE_CLIENT ? 'https:' : turnstile,
    'style-src': "'self' 'unsafe-inline'",
    'img-src': "'self' data: https:", // GIPHY, and advertisers' own images
    'font-src': "'self' data:",
    'object-src': "'none'",
    'base-uri': "'none'",
    'form-action': "'self'",
  };
  const content = Object.entries(policy).map(([key, value]) => `${key} ${value}`).join('; ');
  return {
    name: 'content-security-policy',
    apply: 'build',
    transformIndexHtml: () => [{ tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content }, injectTo: 'head-prepend' }],
  };
}

export default defineConfig(({ mode }) => ({
  plugins: [react(), tailwindcss(), contentSecurityPolicy(loadEnv(mode, import.meta.dirname))],
  server: { port: 5173, strictPort: true, proxy: { '/api': api } },
  preview: { port: 5173, strictPort: true, proxy: { '/api': api } },
  test: {
    environment: 'jsdom',
    include: ['tests/**/*.test.jsx'],
    setupFiles: './tests/setup.js',
    css: false,
  },
}));
