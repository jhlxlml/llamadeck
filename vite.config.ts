import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { randomBytes } from 'node:crypto';
import { createRequire } from 'node:module';

const { contentSecurityPolicy } = createRequire(import.meta.url)('./scripts/security-policy.cjs');

function localCjsDevPlugin() {
  return {
    name: 'llamadeck-local-cjs-dev',
    apply: 'serve' as const,
    transform(code: string, id: string, options?: { ssr?: boolean }) {
      if (process.env.VITEST || options?.ssr) return null;
      const cleanId = id.split('?')[0].replace(/\\/g, '/');
      if (!/\/electron\/(?:command-core|services\/startup-diagnostics)\.cjs$/.test(cleanId)) return null;
      return {
        code: `const module = { exports: {} }; const exports = module.exports;\n${code}\nexport default module.exports;\n`,
        map: null,
      };
    },
  };
}

export default defineConfig(({ command }) => {
  const nonce = command === 'serve' ? randomBytes(18).toString('base64') : '';
  return {
    base: './',
    build: { chunkSizeWarningLimit: 700 },
    html: { cspNonce: nonce || undefined },
    plugins: [
      localCjsDevPlugin(),
      react(),
      {
        name: 'llamadeck-csp',
        transformIndexHtml: () => [
          {
            tag: 'meta',
            attrs: { 'http-equiv': 'Content-Security-Policy', content: contentSecurityPolicy(nonce) },
            injectTo: 'head-prepend',
          },
        ],
      },
    ],
    clearScreen: false,
    server: {
      host: '127.0.0.1',
      port: 1420,
      strictPort: true,
      watch: {
        ignored: ['**/LlamaDeck-data/**', '**/release/**', '**/vendor/**', '**/.cache/**'],
      },
    },
  };
});
