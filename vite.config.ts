import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { randomBytes } from 'node:crypto';
import { createRequire } from 'node:module';
const { contentSecurityPolicy } = createRequire(import.meta.url)('./scripts/security-policy.cjs');
export default defineConfig(({ command }) => {
  const nonce = command === 'serve' ? randomBytes(18).toString('base64') : '';
  return {
    base: './',
    html: { cspNonce: nonce || undefined },
    plugins: [react(), { name: 'llamadeck-csp', transformIndexHtml: () => [{ tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: contentSecurityPolicy(nonce) }, injectTo: 'head-prepend' }] }],
    clearScreen: false, server: { host: '127.0.0.1', port: 1420, strictPort: true },
  };
});
